// Layers 1 (deterministic validators) and 2 (context scoring) of the detection strategy.
import { validateCard } from "./card.ts";
import { validateClabe } from "./clabe.ts";
import { validateCurp } from "./curp.ts";
import { validateRfc } from "./rfc.ts";
import { hasKeyword, hasNegativeKeyword } from "./context.ts";
import type { DataType, Finding } from "./types.ts";

export interface DetectOptions {
  /** Findings below this confidence are dropped. Default 0.3. */
  readonly minConfidence?: number;
  /** Characters on each side of a match searched for local context keywords. Default 50. */
  readonly contextWindow?: number;
}

// Token boundaries: a match must not be glued to other letters or digits.
const B = "(?<![\\p{L}\\p{N}])";
const E = "(?![\\p{L}\\p{N}])";

const PATTERNS: Readonly<Record<DataType, RegExp>> = {
  // 18 contiguous digits, or 3-3-11-1 groups with one consistent separator.
  CLABE: new RegExp(`${B}\\d{3}([ -]?)\\d{3}\\1\\d{11}\\1\\d${E}`, "gu"),
  CURP: new RegExp(`${B}[A-ZÑ]{4}\\d{6}[A-Z]{6}[A-Z\\d]\\d${E}`, "giu"),
  RFC: new RegExp(`${B}[A-ZÑ&]{3,4}\\d{6}[A-Z\\d]{3}${E}`, "giu"),
  // 13-19 contiguous digits, 4-4-4-4(-1..3) groups, or 4-6-4/5 groups (Amex, Diners), one consistent separator.
  CARD: new RegExp(`${B}(?:\\d{4}([ -])\\d{4}\\1\\d{4}\\1\\d{4}(?:\\1\\d{1,3})?|\\d{4}([ -])\\d{6}\\2\\d{4,5}|\\d{13,19})${E}`, "gu"),
};

interface Candidate {
  readonly type: DataType;
  readonly start: number;
  readonly end: number;
  readonly base: number;
  readonly checksumValid: boolean;
  readonly signals: string[];
}

/** Base score from the validator alone, or null if the match is not this type at all. */
function score(type: DataType, value: string): Omit<Candidate, "type" | "start" | "end"> | null {
  switch (type) {
    case "CLABE": {
      const r = validateClabe(value);
      // ~10% of random 18-digit strings pass the checksum, so a failed one is discarded.
      if (!r.checksumValid) return null;
      return r.bankKnown
        ? { base: 0.55, checksumValid: true, signals: ["checksum", "bank-known"] }
        : { base: 0.2, checksumValid: true, signals: ["checksum", "bank-unknown"] };
    }
    case "CURP": {
      const r = validateCurp(value);
      if (!r.formatValid) return null;
      // A failed checksum lowers confidence but does not discard (spec).
      return r.checksumValid
        ? { base: 0.8, checksumValid: true, signals: ["checksum"] }
        : { base: 0.5, checksumValid: false, signals: ["checksum-failed"] };
    }
    case "CARD": {
      const r = validateCard(value);
      // Like CLABE: ~10% of random digit strings pass Luhn, so a failed one is discarded,
      // and so is a number with no card network's prefix and length.
      if (!r.luhnValid || !r.network) return null;
      return /[\s-]/.test(value)
        ? { base: CARD_BASE.grouped, checksumValid: true, signals: ["luhn", r.network, "grouped"] }
        : { base: CARD_BASE.plain, checksumValid: true, signals: ["luhn", r.network] };
    }
    case "RFC": {
      const r = validateRfc(value);
      if (!r.formatValid) return null;
      if (r.generic) return { base: 0.1, checksumValid: true, signals: ["generic"] };
      return r.checksumValid
        ? { base: 0.7, checksumValid: true, signals: ["checksum", r.kind ?? "person"] }
        : { base: 0.35, checksumValid: false, signals: ["checksum-failed", r.kind ?? "person"] };
    }
  }
}

/** Card base scores: written in groups ("4111 1111 1111 1111") is how people write card numbers. */
const CARD_BASE = { grouped: 0.6, plain: 0.5 } as const;

const CONTEXT_BOOST: Readonly<Record<DataType, { local: number; document: number; none: number }>> = {
  CARD: { local: 0.3, document: 0.1, none: -0.1 },
  CLABE: { local: 0.3, document: 0.1, none: -0.1 }, // a bare number with no context lowers it
  CURP: { local: 0.15, document: 0.05, none: 0 },
  RFC: { local: 0.2, document: 0.1, none: 0 },
};

/**
 * Ceiling when a word like "pedido", "lote" or "tracking" is near a match and no positive keyword
 * is: still masked (≥ 0.3) if the user masks the message, but never enough to prompt on its own.
 */
const NEGATIVE_CAP = 0.35;

const clamp = (n: number): number => Math.round(Math.min(0.99, Math.max(0, n)) * 100) / 100;

/** Find RFC, CURP, CLABE and payment card numbers in `text`. Returns findings sorted by position. */
export function detect(text: string, options: DetectOptions = {}): Finding[] {
  const minConfidence = options.minConfidence ?? 0.3;
  const window = options.contextWindow ?? 50;
  const candidates: Candidate[] = [];

  for (const type of Object.keys(PATTERNS) as DataType[]) {
    for (const m of text.matchAll(PATTERNS[type])) {
      const s = score(type, m[0]);
      if (s) candidates.push({ type, start: m.index, end: m.index + m[0].length, ...s });
    }
  }
  // An 18-digit number that is a valid CLABE of a known bank is a CLABE, not a card: CLABEs of
  // brokerages and STP (bank codes 6xx) share Maestro's and Discover's leading 6.
  const isClabe = (c: Candidate): boolean =>
    candidates.some((k) => k.type === "CLABE" && k.signals.includes("bank-known") && k.start === c.start && k.end === c.end);
  for (let i = candidates.length - 1; i >= 0; i--) if (candidates[i]!.type === "CARD" && isClabe(candidates[i]!)) candidates.splice(i, 1);

  const docContext = new Map<DataType, boolean>();
  const findings: Finding[] = [];
  for (const c of candidates) {
    const before = text.slice(Math.max(0, c.start - window), c.start);
    const after = text.slice(c.end, c.end + window);
    const boost = CONTEXT_BOOST[c.type];
    let confidence = c.base;
    const signals = [...c.signals];
    if (hasKeyword(c.type, before) || hasKeyword(c.type, after)) {
      confidence += boost.local;
      signals.push("context-local");
    } else if (hasNegativeKeyword(before) || hasNegativeKeyword(after)) {
      confidence = Math.min(confidence + boost.none, NEGATIVE_CAP);
      signals.push("context-negative");
    } else {
      if (!docContext.has(c.type)) docContext.set(c.type, hasKeyword(c.type, text));
      if (docContext.get(c.type)) {
        confidence += boost.document;
        signals.push("context-document");
      } else {
        confidence += boost.none;
        signals.push("no-context");
      }
    }
    if (signals.includes("generic")) confidence = Math.min(confidence, 0.2); // public code, not personal data
    findings.push({ type: c.type, start: c.start, end: c.end, confidence: clamp(confidence), checksumValid: c.checksumValid, signals });
  }

  return resolveOverlaps(findings.filter((f) => f.confidence >= minConfidence));
}

/** Keep the highest-confidence finding where matches overlap. */
function resolveOverlaps(findings: Finding[]): Finding[] {
  const kept: Finding[] = [];
  for (const f of [...findings].sort((a, b) => b.confidence - a.confidence)) {
    if (!kept.some((k) => f.start < k.end && k.start < f.end)) kept.push(f);
  }
  return kept.sort((a, b) => a.start - b.start);
}
