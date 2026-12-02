import type { DataType, Finding } from "./types.ts";

/** Renders the placeholder for the n-th finding of a type. */
export type PlaceholderFormat = (type: DataType, n: number) => string;

export const defaultPlaceholder: PlaceholderFormat = (type, n) => `[${type}_${n}]`;

/**
 * Replace each finding with a numbered placeholder per type, in text order:
 * "RFC GODE561231GR8" -> "RFC [RFC_1]". Findings must not overlap (detect() guarantees it).
 */
export function maskText(text: string, findings: readonly Finding[], format: PlaceholderFormat = defaultPlaceholder): string {
  const counters = new Map<DataType, number>();
  let out = "";
  let pos = 0;
  for (const f of [...findings].sort((a, b) => a.start - b.start)) {
    const n = (counters.get(f.type) ?? 0) + 1;
    counters.set(f.type, n);
    out += text.slice(pos, f.start) + format(f.type, n);
    pos = f.end;
  }
  return out + text.slice(pos);
}
