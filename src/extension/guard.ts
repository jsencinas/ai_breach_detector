// Pure decision logic shared by the content script (DOM layer) and the
// MAIN-world network hook. No DOM access here, so it is unit-tested in Node.
import { detect, assessRisk, maskText, PLACEHOLDER_RE, type DataType, type Finding, type Risk } from "../engine/index.ts";

export type Decision = "mask" | "cancel" | "send";
export type Counts = Partial<Record<DataType, number>>;

export interface Analysis {
  readonly findings: readonly Finding[];
  readonly risk: Risk;
  readonly counts: Counts;
}

/** Comparable key for a detected value: no separators, uppercase. Never leaves the page. */
export const valueKey = (raw: string): string => raw.replace(/[\s-]/g, "").toUpperCase();

/**
 * Values the user already chose to send unmasked during this page's life.
 * Stops the same value from prompting twice (paste, then send, then network).
 */
export class AckSet {
  readonly #keys = new Set<string>();
  add(keys: Iterable<string>): void {
    for (const k of keys) this.#keys.add(k);
  }
  has(key: string): boolean {
    return this.#keys.has(key);
  }
}

export function analyze(text: string, ack?: AckSet): Analysis {
  const all = detect(text);
  const findings = ack ? all.filter((f) => !ack.has(valueKey(text.slice(f.start, f.end)))) : all;
  return { findings, risk: assessRisk(findings), counts: countByType(findings) };
}

/**
 * Analyze pasted text in the context of what the composer already holds around the caret
 * (`before` / `after`), so context words typed earlier count the same way they will on send
 * ("pedido: " typed, then a card number pasted). Only findings entirely inside the pasted text
 * are returned, with positions relative to it: the paste inserts nothing else. A value split
 * across typed and pasted text is left to the send check, which reads the whole composer.
 */
export function analyzeInContext(text: string, before: string, after: string, ack?: AckSet): Analysis {
  if (!before && !after) return analyze(text, ack);
  const lo = before.length;
  const hi = lo + text.length;
  const all = detect(before + text + after)
    .filter((f) => f.start >= lo && f.end <= hi)
    .map((f) => ({ ...f, start: f.start - lo, end: f.end - lo }));
  const findings = ack ? all.filter((f) => !ack.has(valueKey(text.slice(f.start, f.end)))) : all;
  return { findings, risk: assessRisk(findings), counts: countByType(findings) };
}

/**
 * True if every value a network request carries is in the composer and the composer, read
 * with its full context, doesn't prompt. The network hook then agrees with the verdict the
 * user already got (e.g. a draft save of "Pedido: GODE561231GR8" when they return to the tab,
 * where the request body no longer has "Pedido" next to the RFC). Values not in the composer
 * still prompt: that's what the safety net is for.
 */
export function quietInComposer(composerText: string, keys: readonly string[], ack?: AckSet): boolean {
  if (!keys.length || !composerText) return false;
  if (needsPrompt(analyze(composerText, ack))) return false;
  const inComposer = new Set(findingKeys(composerText, detect(composerText)));
  return keys.every((k) => inComposer.has(k) || ack?.has(k));
}

export function countByType(findings: readonly Finding[]): Counts {
  const counts: Counts = {};
  for (const f of findings) counts[f.type] = (counts[f.type] ?? 0) + 1;
  return counts;
}

export function findingKeys(text: string, findings: readonly Finding[]): string[] {
  return findings.map((f) => valueKey(text.slice(f.start, f.end)));
}

export const needsPrompt = (a: Analysis): boolean => a.risk.level !== "none";

/**
 * Short excerpt of the masked text around the first placeholder, for the
 * modal preview. Whitespace is collapsed; cut ends get an ellipsis.
 */
export function maskedExcerpt(text: string, findings: readonly Finding[], max = 220): string {
  const masked = maskText(text, findings).replace(/\s+/g, " ").trim();
  if (masked.length <= max) return masked;
  const first = masked.search(PLACEHOLDER_RE);
  const start = Math.max(0, Math.min(first - Math.floor(max / 3), masked.length - max));
  const end = start + max;
  return (start > 0 ? "…" : "") + masked.slice(start, end).trim() + (end < masked.length ? "…" : "");
}
