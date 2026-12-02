// Pure helpers for the model benchmark: align model tokens back to the text,
// merge them into entity spans, and score spans against a labelled set.
// No DOM, no extension APIs: tested in Node (test/bench.test.ts).

/** Coarse categories we compare models on (the ML layer's job: unstructured data). */
export type Category = "PERSON" | "ADDRESS" | "ORG" | "EMAIL" | "PHONE" | "OTHER";
export const CATEGORIES: readonly Category[] = ["PERSON", "ADDRESS", "ORG", "EMAIL", "PHONE"];

export interface Span {
  readonly cat: Category;
  readonly start: number;
  readonly end: number;
}

/** Strips SentencePiece/BPE word markers so a decoded piece can be found in the text. */
export function cleanPiece(piece: string): string {
  return piece.replace(/^(▁|Ġ|##)+/u, "").replace(/▁/gu, " ").trim();
}

/**
 * Locates each token piece in `text`, left to right. Returns [start, end) per
 * piece, or null for pieces that can't be placed (special tokens, byte
 * fallback). Never moves backwards, so a missed piece can't scramble the rest.
 */
export function alignPieces(text: string, pieces: readonly string[]): ([number, number] | null)[] {
  let cursor = 0;
  return pieces.map((raw) => {
    const piece = cleanPiece(raw);
    if (!piece) return null;
    const at = text.indexOf(piece, cursor);
    // Only accept a match close to the cursor (skipped whitespace/punctuation),
    // otherwise an unplaceable piece could jump far ahead.
    if (at < 0 || at - cursor > 8) return null;
    cursor = at + piece.length;
    return [at, cursor];
  });
}

/**
 * Merges labelled token spans of the same category separated only by whitespace,
 * or (addresses only) by a comma: "Calle Fresno 214, Colonia Jardines" is one address.
 */
export function mergeSpans(text: string, tokens: readonly Span[]): Span[] {
  const sorted = [...tokens].sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  for (const t of sorted) {
    const last = out.at(-1);
    const gap = text.slice(last?.end ?? 0, t.start);
    const joinable = /^\s*$/u.test(gap) || (t.cat === "ADDRESS" && /^\s*,\s*$/u.test(gap));
    if (last && last.cat === t.cat && t.start >= last.end && joinable) {
      out[out.length - 1] = { cat: last.cat, start: last.start, end: Math.max(last.end, t.end) };
    } else {
      out.push(t);
    }
  }
  return out;
}

export interface Gold {
  readonly cat: Category;
  readonly text: string;
}

/** Turns gold entity strings into spans (first occurrence after the previous one). */
export function goldSpans(text: string, gold: readonly Gold[]): Span[] {
  let from = 0;
  return gold.map((g) => {
    const start = text.indexOf(g.text, from);
    if (start < 0) throw new Error(`gold entity not in text: ${g.text}`);
    from = start + g.text.length;
    return { cat: g.cat, start, end: start + g.text.length };
  });
}

const overlap = (a: Span, b: Span): number => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));

/** A prediction matches gold if same category and it covers at least half of the gold span. */
export const matches = (pred: Span, gold: Span): boolean => pred.cat === gold.cat && overlap(pred, gold) * 2 >= gold.end - gold.start;

export interface Tally {
  tp: number;
  fn: number;
  fp: number;
}

/** Entity-level tallies per category. OTHER predictions are ignored (not scored). */
export function tally(pred: readonly Span[], gold: readonly Span[], into: Map<Category, Tally> = new Map()): Map<Category, Tally> {
  const get = (c: Category): Tally => into.get(c) ?? (into.set(c, { tp: 0, fn: 0, fp: 0 }), into.get(c)!);
  for (const g of gold) (pred.some((p) => matches(p, g)) ? get(g.cat).tp++ : get(g.cat).fn++);
  for (const p of pred) if (p.cat !== "OTHER" && !gold.some((g) => matches(p, g) || (p.cat === g.cat && overlap(p, g) > 0))) get(p.cat).fp++;
  return into;
}

export const precision = (t: Tally): number | null => (t.tp + t.fp ? t.tp / (t.tp + t.fp) : null);
export const recall = (t: Tally): number | null => (t.tp + t.fn ? t.tp / (t.tp + t.fn) : null);

/** Nearest-rank percentile of a sample. */
export function percentile(values: readonly number[], p: number): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]!;
}
