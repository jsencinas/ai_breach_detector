// Pure scoring for the evaluation set: span matching and tallies.
import type { Doc, Span } from "./doc.ts";

export interface Pred {
  readonly type: string;
  readonly start: number;
  readonly end: number;
}

const overlap = (a: { start: number; end: number }, b: { start: number; end: number }): number => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));

/** Same type and the prediction covers at least half of the gold span. */
export const hit = (p: Pred, g: Span): boolean => p.type === g.type && overlap(p, g) * 2 >= g.end - g.start;

export interface DocMatch {
  readonly found: Span[];
  readonly missed: Span[];
  /** Predictions that match no gold span of their type, with the decoy they hit (if any). */
  readonly falsePositives: { pred: Pred; decoy: string }[];
}

export function matchDoc(doc: Doc, preds: readonly Pred[], types: readonly string[]): DocMatch {
  const gold = doc.spans.filter((s) => types.includes(s.type));
  const found: Span[] = [], missed: Span[] = [];
  for (const g of gold) (preds.some((p) => hit(p, g)) ? found : missed).push(g);
  const falsePositives = collapse(preds.filter((p) => types.includes(p.type) && !gold.some((g) => g.type === p.type && overlap(p, g) > 0)), doc.text)
    .map((pred) => {
      const d = doc.spans.find((s) => s.type === "DECOY" && overlap(pred, s) > 0);
      const other = doc.spans.find((s) => s.type !== "DECOY" && overlap(pred, s) > 0);
      return { pred, decoy: d?.decoy ?? (other ? `inside-${other.type}` : "unexplained") };
    });
  return { found, missed, falsePositives };
}

/**
 * Joins same-type predictions separated by at most 3 non-letter characters, so one
 * wrongly tagged amount ("72,907.50", split digit by digit) counts as one false positive.
 */
export function collapse(preds: readonly Pred[], text: string): Pred[] {
  const out: Pred[] = [];
  for (const p of [...preds].sort((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last && last.type === p.type && p.start >= last.end && p.start - last.end <= 3 && !/\p{L}/u.test(text.slice(last.end, p.start))) {
      out[out.length - 1] = { type: p.type, start: last.start, end: Math.max(last.end, p.end) };
    } else out.push(p);
  }
  return out;
}

export interface Tally {
  tp: number;
  fn: number;
  fp: number;
}
export const newTally = (): Tally => ({ tp: 0, fn: 0, fp: 0 });
export const prec = (t: Tally): number | null => (t.tp + t.fp ? t.tp / (t.tp + t.fp) : null);
export const rec = (t: Tally): number | null => (t.tp + t.fn ? t.tp / (t.tp + t.fn) : null);
export const pct = (x: number | null): string => (x === null ? "–" : `${(x * 100).toFixed(1)}%`);

/** Increments a nested counter map. */
export function bump<K>(m: Map<K, Tally>, k: K, f: (t: Tally) => void): void {
  let t = m.get(k);
  if (!t) m.set(k, (t = newTally()));
  f(t);
}
