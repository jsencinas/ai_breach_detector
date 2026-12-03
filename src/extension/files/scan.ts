// Scans an attached file with the same rules as typed text, and builds a
// masked copy when the format allows it. Pure (no DOM, no extension APIs):
// it runs in the content script and in Node tests.
import type { DataType, Finding } from "../../engine/index.ts";
import { analyze, type AckSet, type Analysis } from "../guard.ts";
import { decodeText, encodeMasked } from "./text.ts";
import { readZip, writeZip, ZipError, type ZipEntry } from "./zip.ts";
import { readXlsx, maskXlsx } from "./xlsx.ts";
import { readDocx, readDocxNodes, maskDocx } from "./docx.ts";
import { textToPdf } from "./pdf-write.ts";
import { allText } from "./xml.ts";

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
  find: (text: string) => readonly { start: number; end: number; type: string }[],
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
      return { start: f.start, end: f.end, label: `[${f.type}_${n}]` };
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

/** True when no text inside the archive's XML parts would still prompt. */
function zipIsClean(entries: readonly ZipEntry[], ack?: AckSet): boolean {
  const dec = new TextDecoder();
  const text = entries.filter((e) => /\.(xml|rels)$/i.test(e.name)).map((e) => allText(dec.decode(e.data))).join("\n");
  return analyze(text, ack).risk.level === "none";
}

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
    if (kind === "docx") {
      const doc = readDocxNodes(entries);
      const analysis = analyze(doc.text, ack);
      const mask = async (): Promise<Uint8Array | null> => {
        const masked = maskDocx(entries, doc, labels(analysis.findings));
        // Check both the document text (runs joined) and every XML part on its own.
        if (analyze(readDocx(masked), ack).risk.level !== "none" || !zipIsClean(masked, ack)) return null;
        return writeZip(masked);
      };
      return { status: "read", kind, text: doc.text, analysis, mask };
    }
    const sheet = readXlsx(entries);
    const analysis = analyze(sheet.text, ack);
    const mask = async (): Promise<Uint8Array | null> => {
      const masked = maskXlsx(entries, sheet, analysis.findings);
      // Never hand over a "masked" file that still holds data the user didn't approve.
      if (!masked || !zipIsClean(masked, ack)) return null;
      return writeZip(masked);
    };
    return { status: "read", kind, text: sheet.text, analysis, mask };
  } catch (e) {
    if (e instanceof ZipError) return { status: "unreadable", reason: e.reason === "too-big" ? "too-big" : e.reason };
    if (e instanceof PdfError) return { status: "unreadable", reason: e.reason };
    return { status: "unreadable", reason: "damaged" };
  }
}
