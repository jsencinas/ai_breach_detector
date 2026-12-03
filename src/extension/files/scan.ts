// Scans an attached file with the same rules as typed text, and builds a
// masked copy when the format allows it. Pure (no DOM, no extension APIs):
// it runs in the content script and in Node tests.
import { defaultPlaceholder, type DataType, type Finding } from "../../engine/index.ts";
import { analyze, findingKeys, type AckSet, type Analysis } from "../guard.ts";
import { decodeText, encodeMasked } from "./text.ts";
import { readZip, writeZip, ZipError, type ZipEntry } from "./zip.ts";
import { readXlsx, maskXlsx } from "./xlsx.ts";
import { readDocx, readDocxNodes, maskDocx } from "./docx.ts";
import { textToPdf } from "./pdf-write.ts";
import { Labeler, sweepArchive, archiveStrings } from "./sweep.ts";

export type FileKind = "text" | "xlsx" | "docx" | "pdf";
export type Unreadable = "unsupported" | "too-big" | "damaged" | "encrypted";

/** Files larger than this aren't read (time and memory in the page). */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

const TEXT_EXT = /\.(txt|csv|tsv|tab|md|markdown|json|jsonl|ndjson|xml|html?|ya?ml|sql|log|ini|env)$/i;

export function kindOf(name: string, type: string): FileKind | null {
  if (/\.xlsx$|\.xlsm$/i.test(name)) return "xlsx";
  if (/\.docx$/i.test(name)) return "docx";
  if (/\.pdf$/i.test(name) || type === "application/pdf") return "pdf";
  if (TEXT_EXT.test(name) || type.startsWith("text/") || type === "application/json") return "text";
  return null;
}

export type FileScan =
  | { readonly status: "unreadable"; readonly reason: Unreadable }
  | {
      readonly status: "read";
      readonly kind: FileKind;
      /** Extracted text, for the preview. Never stored or sent anywhere. */
      readonly text: string;
      readonly analysis: Analysis;
      /** Builds the masked file; null when this format can't be masked or masking didn't verify. */
      readonly mask: (() => Promise<Uint8Array | null>) | null;
      /** The masked copy keeps only the text (PDF): the layout is lost. */
      readonly textOnly?: boolean;
    };

/** Extracts the text of a PDF (pdf.js in the extension; injected so tests can stub it). */
export type PdfReader = (bytes: Uint8Array) => Promise<string>;
/** Redacts the spans `find` returns on each page; resolves to the copy and the text MuPDF reads back from it, or null. */
export type PdfRedactor = (
  bytes: Uint8Array,
  find: (text: string) => readonly { start: number; end: number; type: DataType }[],
) => Promise<{ bytes: Uint8Array; text: string } | null>;

export class PdfError extends Error {
  readonly reason: "damaged" | "encrypted" | "unsupported";
  constructor(reason: "damaged" | "encrypted" | "unsupported") {
    super(`pdf: ${reason}`);
    this.reason = reason;
  }
}

/** Maps an error thrown by pdf.js to a reason (pdf.js names its password error). */
export const pdfErrorFrom = (e: unknown): PdfError =>
  e instanceof PdfError ? e : new PdfError((e as { name?: string } | null)?.name === "PasswordException" ? "encrypted" : "damaged");

/** Numbered placeholders in text order, same as maskText. */
export function labels(findings: readonly Finding[]): { start: number; end: number; label: string }[] {
  const counters = new Map<DataType, number>();
  return [...findings]
    .sort((a, b) => a.start - b.start)
    .map((f) => {
      const n = (counters.get(f.type) ?? 0) + 1;
      counters.set(f.type, n);
      return { start: f.start, end: f.end, label: defaultPlaceholder(f.type, n) };
    });
}

function applyLabels(text: string, edits: readonly { start: number; end: number; label: string }[]): string {
  let out = "";
  let pos = 0;
  for (const e of edits) {
    out += text.slice(pos, e.start) + e.label;
    pos = e.end;
  }
  return out + text.slice(pos);
}

/** True when nothing anywhere in the archive (every part, attribute and nested file) would still prompt. */
async function archiveClean(entries: readonly ZipEntry[], ack?: AckSet): Promise<boolean> {
  const text = await archiveStrings(entries).catch(() => null);
  return text !== null && analyze(text, ack).risk.level === "none";
}

/**
 * Text from places the format reader doesn't show (attributes, embedded files,
 * chart caches...) that holds values the main text doesn't: added to the scan
 * so the warning counts them. One line per string that holds a new value.
 */
async function extraText(entries: readonly ZipEntry[], main: string, ack?: AckSet): Promise<string> {
  const all = await archiveStrings(entries).catch(() => "");
  const known = new Set(findingKeys(main, analyze(main, ack).findings));
  const lines = new Set<string>();
  for (const f of analyze(all, ack).findings) {
    if (known.has(findingKeys(all, [f])[0]!)) continue;
    const from = all.lastIndexOf("\n", f.start) + 1;
    const to = all.indexOf("\n", f.end);
    lines.add(all.slice(from, to < 0 ? undefined : to));
  }
  return [...lines].join("\n");
}

const withExtra = (main: string, extra: string): string => (extra ? `${main}\n\n${extra}` : main);

/** Main-pass labels as {value, label} pairs, to seed the sweep's numbering. */
const seed = (text: string, edits: readonly { start: number; end: number; label: string }[]) =>
  edits.map((e) => ({ value: text.slice(e.start, e.end), label: e.label }));

export async function scanFile(file: { name: string; type: string; bytes: Uint8Array }, ack?: AckSet, readPdf?: PdfReader, redactPdf?: PdfRedactor): Promise<FileScan> {
  const kind = kindOf(file.name, file.type);
  if (!kind || (kind === "pdf" && !readPdf)) return { status: "unreadable", reason: "unsupported" };
  if (file.bytes.length > MAX_FILE_BYTES) return { status: "unreadable", reason: "too-big" };
  try {
    if (kind === "text") {
      const decoded = decodeText(file.bytes);
      const analysis = analyze(decoded.text, ack);
      const mask = async (): Promise<Uint8Array | null> => {
        const edits = labels(analysis.findings);
        return encodeMasked(file.bytes, decoded, applyLabels(decoded.text, edits), edits);
      };
      return { status: "read", kind, text: decoded.text, analysis, mask };
    }
    if (kind === "pdf") {
      const text = await readPdf!(file.bytes);
      const analysis = analyze(text, ack);
      const clean = async (out: Uint8Array): Promise<boolean> => {
        const check = await readPdf!(out).catch(() => null);
        return check !== null && analyze(check, ack).risk.level === "none";
      };
      const mask = async (): Promise<Uint8Array | null> => {
        // First choice: redact in place with MuPDF, keeping the layout.
        const red = await redactPdf?.(file.bytes, (t) => analyze(t, ack).findings).catch(() => null);
        if (red && analyze(red.text, ack).risk.level === "none" && (await clean(red.bytes))) return red.bytes;
        // Fallback: a new text-only PDF with the labels.
        const out = textToPdf(applyLabels(text, labels(analysis.findings)));
        return (await clean(out)) ? out : null;
      };
      return { status: "read", kind, text, analysis, mask, textOnly: true };
    }
    const entries = await readZip(file.bytes);
    const find = (t: string) => analyze(t, ack).findings;
    if (kind === "docx") {
      const doc = readDocxNodes(entries);
      const text = withExtra(doc.text, await extraText(entries, doc.text, ack));
      const analysis = analyze(text, ack);
      const mask = async (): Promise<Uint8Array | null> => {
        const edits = labels(analysis.findings.filter((f) => f.end <= doc.text.length));
        const masked = await sweepArchive(maskDocx(entries, doc, edits), find, new Labeler(seed(doc.text, edits)));
        // Check the document text (runs joined) and every string in the archive.
        if (analyze(readDocx(masked), ack).risk.level !== "none" || !(await archiveClean(masked, ack))) return null;
        return writeZip(masked);
      };
      return { status: "read", kind, text, analysis, mask };
    }
    const sheet = readXlsx(entries);
    const text = withExtra(sheet.text, await extraText(entries, sheet.text, ack));
    const analysis = analyze(text, ack);
    const mask = async (): Promise<Uint8Array | null> => {
      const inSheet = analysis.findings.filter((f) => f.end <= sheet.text.length);
      const cells = maskXlsx(entries, sheet, inSheet);
      if (!cells) return null;
      const masked = await sweepArchive(cells, find, new Labeler(seed(sheet.text, labels(inSheet))));
      // Never hand over a "masked" file that still holds data the user didn't approve.
      if (!(await archiveClean(masked, ack))) return null;
      return writeZip(masked);
    };
    return { status: "read", kind, text, analysis, mask };
  } catch (e) {
    if (e instanceof ZipError) return { status: "unreadable", reason: e.reason === "too-big" ? "too-big" : e.reason };
    if (e instanceof PdfError) return { status: "unreadable", reason: e.reason };
    return { status: "unreadable", reason: "damaged" };
  }
}
