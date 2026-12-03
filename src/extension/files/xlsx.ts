// XLSX: read the cells as tab-separated text (like copying the sheet), and
// write a copy with the flagged cells replaced by placeholders.
import { detect, defaultPlaceholder, type DataType, type Finding } from "../../engine/index.ts";
import { attr, decodeXml, escapeXml } from "./xml.ts";
import type { ZipEntry } from "./zip.ts";

const SST = "xl/sharedStrings.xml";
const SHEET = /^xl\/worksheets\/sheet(\d+)\.xml$/;

/** Where a cell's text lives, so it can be rewritten. */
type Target =
  | { readonly kind: "sst"; readonly index: number }
  | { readonly kind: "cell"; readonly part: string; readonly from: number; readonly to: number; readonly attrs: string };

interface Span {
  readonly start: number;
  readonly end: number;
  readonly target: Target;
}

export interface SheetText {
  /** Every sheet as rows of tab-separated cells, then unreferenced shared strings. */
  readonly text: string;
  readonly spans: readonly Span[];
}

const dec = new TextDecoder();
const enc = new TextEncoder();

/** Text of a <si> or <is> element: its <t> runs, skipping phonetic hints. */
const richText = (xml: string): string =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*?(?:\/>|>([^<]*)<\/t>)/g)].map((m) => decodeXml(m[1] ?? "")).join("");

function sharedStrings(entries: readonly ZipEntry[]): { texts: string[]; ranges: [number, number][]; xml: string } {
  const e = entries.find((x) => x.name === SST);
  const xml = e ? dec.decode(e.data) : "";
  const texts: string[] = [];
  const ranges: [number, number][] = [];
  for (const m of xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) {
    texts.push(richText(m[1] ?? ""));
    ranges.push([m.index, m.index + m[0].length]);
  }
  return { texts, ranges, xml };
}

const sheetsOf = (entries: readonly ZipEntry[]): ZipEntry[] =>
  entries.filter((e) => SHEET.test(e.name)).sort((a, b) => Number(SHEET.exec(a.name)![1]) - Number(SHEET.exec(b.name)![1]));

export function readXlsx(entries: readonly ZipEntry[]): SheetText {
  const sst = sharedStrings(entries);
  const used = new Set<number>();
  const spans: Span[] = [];
  let text = "";
  const add = (value: string, target: Target, sep: string): void => {
    text += sep;
    spans.push({ start: text.length, end: text.length + value.length, target });
    text += value;
  };
  for (const sheet of sheetsOf(entries)) {
    const xml = dec.decode(sheet.data);
    let first = true;
    for (const m of xml.matchAll(/<row\b[^>]*>|<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      if (m[0].startsWith("<row")) {
        if (text) text += "\n";
        first = true;
        continue;
      }
      const attrs = m[1] ?? "";
      const inner = m[2] ?? "";
      const type = attr(attrs, "t");
      const v = /<v>([^<]*)<\/v>/.exec(inner)?.[1];
      let value: string | undefined;
      let target: Target = { kind: "cell", part: sheet.name, from: m.index, to: m.index + m[0].length, attrs };
      if (type === "s" && v !== undefined) {
        const i = Number(v);
        value = sst.texts[i];
        used.add(i);
        target = { kind: "sst", index: i };
      } else if (type === "inlineStr") value = richText(/<is>([\s\S]*?)<\/is>/.exec(inner)?.[1] ?? "");
      else if ((type === undefined || type === "n" || type === "str") && v !== undefined) value = decodeXml(v);
      if (value === undefined) continue;
      add(value, target, first ? "" : "\t");
      first = false;
    }
    text += "\n";
  }
  // Shared strings no cell points to still travel inside the file.
  sst.texts.forEach((s, i) => {
    if (!used.has(i)) add(s, { kind: "sst", index: i }, "\n");
  });
  return { text, spans };
}

/**
 * Copy of the workbook entries with every finding replaced by a numbered
 * placeholder (same numbering as maskText over the text). A shared string
 * takes the masked text of its first occurrence. Returns null if a finding
 * crosses cells (can't happen with tab-separated cells, but never guess).
 */
export function maskXlsx(entries: readonly ZipEntry[], sheet: SheetText, findings: readonly Finding[]): ZipEntry[] | null {
  const counters = new Map<DataType, number>();
  const bySpan = new Map<Span, { f: Finding; label: string }[]>();
  for (const f of [...findings].sort((a, b) => a.start - b.start)) {
    const span = sheet.spans.find((s) => f.start >= s.start && f.end <= s.end);
    if (!span) return null;
    const n = (counters.get(f.type) ?? 0) + 1;
    counters.set(f.type, n);
    const list = bySpan.get(span) ?? [];
    list.push({ f, label: defaultPlaceholder(f.type, n) });
    bySpan.set(span, list);
  }
  const sstNew = new Map<number, string>();
  const cellEdits = new Map<string, { from: number; to: number; xml: string }[]>();
  for (const [span, list] of bySpan) {
    let out = "";
    let pos = span.start;
    for (const { f, label } of list) {
      out += sheet.text.slice(pos, f.start) + label;
      pos = f.end;
    }
    out += sheet.text.slice(pos, span.end);
    const t = span.target;
    if (t.kind === "sst") {
      if (!sstNew.has(t.index)) sstNew.set(t.index, out);
    } else {
      // Rewrite as an inline string, keeping the reference and style.
      const keep = t.attrs.replace(/\s+t="[^"]*"/, "");
      const xml = `<c${keep} t="inlineStr"><is><t xml:space="preserve">${escapeXml(out)}</t></is></c>`;
      const edits = cellEdits.get(t.part) ?? [];
      edits.push({ from: t.from, to: t.to, xml });
      cellEdits.set(t.part, edits);
    }
  }
  return entries.map((e) => {
    if (e.name === SST && sstNew.size) {
      const { ranges, xml } = sharedStrings(entries);
      let out = xml;
      for (const [i, s] of [...sstNew].sort((a, b) => b[0] - a[0])) {
        const [from, to] = ranges[i]!;
        out = out.slice(0, from) + `<si><t xml:space="preserve">${escapeXml(s)}</t></si>` + out.slice(to);
      }
      return { name: e.name, data: enc.encode(out) };
    }
    const edits = cellEdits.get(e.name);
    if (!edits) return e;
    let out = dec.decode(e.data);
    for (const ed of edits.sort((a, b) => b.from - a.from)) out = out.slice(0, ed.from) + ed.xml + out.slice(ed.to);
    return { name: e.name, data: enc.encode(out) };
  });
}

/** Detection over a workbook (exported for tests). */
export const detectXlsx = (entries: readonly ZipEntry[]): Finding[] => detect(readXlsx(entries).text);
