// True PDF redaction with MuPDF (AGPL-3.0; the project is AGPL since this was
// added). Runs in redact.html (frame.ts), an extension page the content script
// embeds only while masking a PDF: Chrome doesn't let content scripts compile
// WebAssembly.
//
// For each page: find the flagged values in MuPDF's own text, cover them with
// redaction annotations, apply them (the text is removed from the content
// stream, not just hidden), then write each label as a FreeText annotation and
// bake it into the page, so the label is real text the chatbot can read. The
// rest of the page is left as it was. Metadata is dropped and unused objects
// are collected, so the removed text doesn't survive in the file.
//
// Returns null when the copy can't be made safely (password, a value MuPDF's
// search can't locate, e.g. split across lines); the caller falls back to a
// text-only PDF and re-checks whatever it hands over.
import * as mupdf from "mupdf";
import { defaultPlaceholder, type DataType } from "../../engine/index.ts";

export interface Span {
  readonly start: number;
  readonly end: number;
  readonly type: DataType;
}

/** An open PDF: the text of each page, then `apply` with the spans to redact per page. */
export interface Redaction {
  readonly texts: readonly string[];
  apply(spans: readonly (readonly Span[])[]): Uint8Array | null;
  close(): void;
}

/** Null when the file needs a password or isn't a PDF MuPDF can edit. */
export function openRedaction(bytes: Uint8Array): Redaction | null {
  const doc = mupdf.Document.openDocument(bytes, "application/pdf");
  const pdf = doc.needsPassword() ? null : doc.asPDF();
  if (!pdf) {
    doc.destroy();
    return null;
  }
  // Hidden layers are made visible, so their text is read (and redacted) too.
  for (let i = 0; i < pdf.countLayers(); i++) pdf.setLayerVisible(i, true);
  const pages = Array.from({ length: pdf.countPages() }, (_, i) => pdf.loadPage(i) as mupdf.PDFPage);
  const texts = pages.map((p) => p.toStructuredText("preserve-whitespace").asText());
  return {
    texts,
    apply: (spans) => apply(pdf, pages, texts, spans),
    close: () => doc.destroy(),
  };
}

function apply(pdf: mupdf.PDFDocument, pages: readonly mupdf.PDFPage[], texts: readonly string[], spansPerPage: readonly (readonly Span[])[]): Uint8Array | null {
  const labels = new Map<string, string>();
  const counters = new Map<string, number>();
  for (const [i, page] of pages.entries()) {
    const text = texts[i]!;
    const spans = [...(spansPerPage[i] ?? [])].sort((a, b) => a.start - b.start);
    if (!spans.length) continue;
    const toLabel: { rect: mupdf.Rect; text: string }[] = [];
    const done = new Set<string>();
    for (const s of spans) {
      const value = text.slice(s.start, s.end);
      const key = value.replace(/[\s-]/g, "").toUpperCase();
      let label = labels.get(key);
      if (!label) {
        const n = (counters.get(s.type) ?? 0) + 1;
        counters.set(s.type, n);
        label = defaultPlaceholder(s.type, n);
        labels.set(key, label);
      }
      if (done.has(key)) continue; // search already returned every hit on this page
      done.add(key);
      const hits = page.search(value, "");
      if (!hits.length) return null;
      for (const quads of hits) {
        quads.forEach((q, j) => {
          const rect: mupdf.Rect = [Math.min(q[0], q[4]), Math.min(q[1], q[3]), Math.max(q[2], q[6]), Math.max(q[5], q[7])];
          // Redact only the middle band of the line: a full-height box can reach
          // glyphs of the lines above and below when lines are tightly spaced.
          const mid = (rect[1] + rect[3]) / 2;
          const band = (rect[3] - rect[1]) * 0.2;
          page.createAnnotation("Redact").setRect([rect[0], mid - band, rect[2], mid + band]);
          if (j === 0) toLabel.push({ rect, text: label });
        });
      }
    }
    page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
    for (const l of toLabel) {
      const h = l.rect[3] - l.rect[1];
      const size = Math.max(4, h * 0.8);
      const width = Math.max(l.rect[2] - l.rect[0], size * 0.6 * l.text.length);
      const a = page.createAnnotation("FreeText");
      a.setRect([l.rect[0], l.rect[1], l.rect[0] + width, l.rect[1] + Math.max(h, size * 1.2)]);
      a.setDefaultAppearance("Helv", size, [0, 0, 0]);
      a.setContents(l.text);
      a.update();
    }
  }
  // Annotations (comments, form fields, our labels) become page content;
  // their hidden text (e.g. a comment's /Contents) goes away with them.
  pdf.bake(true, true);
  strip(pdf, pages);
  return pdf.saveToBuffer("garbage=4,compress").asUint8Array().slice();
}

/** Catalog entries that can carry text outside the page content. */
const CATALOG_DROP = [
  "Metadata", // XMP
  "Outlines", // bookmarks
  "Names", // attached files, named JavaScript, named destinations
  "Dests",
  "OpenAction",
  "AA",
  "AcroForm", // form data (fields are already baked into the pages)
  "StructTreeRoot", // accessibility tree: alternative text, ActualText
  "PieceInfo",
  "Threads",
  "SpiderInfo",
  "Perms",
  "Legal",
  "URI",
  "Collection", // PDF portfolios
];
/** Page entries that can carry text or a picture of the page. */
const PAGE_DROP = ["Annots", "Thumb", "PieceInfo", "Metadata", "AA", "B", "StructParents"];

/**
 * Drops everything outside the page content that could still hold a value:
 * document info, metadata, bookmarks, attachments, scripts, the accessibility
 * tree, page thumbnails and any annotation left after baking (links).
 */
function strip(pdf: mupdf.PDFDocument, pages: readonly mupdf.PDFPage[]): void {
  pdf.getTrailer().delete("Info");
  const root = pdf.getTrailer().get("Root");
  for (const k of CATALOG_DROP) root.delete(k);
  for (const page of pages) {
    const obj = page.getObject();
    for (const k of PAGE_DROP) obj.delete(k);
    const contents = obj.get("Contents");
    const streams = contents.isArray() ? Array.from({ length: contents.length }, (_, i) => contents.get(i)) : [contents];
    for (const st of streams) if (st.isStream()) blankMarkedText(st);
  }
}

// Text attached to marked content inside the page's drawing instructions:
// /ActualText (replacement text), /Alt (alternative text), /E (expansion).
const MARKED_TEXT = /\/(ActualText|Alt|E)(\s*)(\((?:\\[\s\S]|[^\\()])*\)|<[0-9A-Fa-f\s]*>)/g;

function blankMarkedText(stream: mupdf.PDFObject): void {
  const bytes = stream.readStream().asUint8Array();
  const src = latin1.decode(bytes);
  const out = src.replace(MARKED_TEXT, "/$1$2()");
  if (out !== src) stream.writeStream(Uint8Array.from(out, (c) => c.charCodeAt(0)));
}

/** One-shot form, for tests: `find(pageText)` returns the spans to redact on that page. */
export function redactPdf(bytes: Uint8Array, find: (text: string) => readonly Span[]): Uint8Array | null {
  const r = openRedaction(bytes);
  if (!r) return null;
  try {
    return r.apply(r.texts.map(find));
  } finally {
    r.close();
  }
}

/** All text MuPDF sees in the file, pages joined: used to re-check the copy. */
export function pdfText(bytes: Uint8Array): string {
  const doc = mupdf.Document.openDocument(bytes, "application/pdf");
  try {
    const out: string[] = [];
    for (let i = 0; i < doc.countPages(); i++) out.push(doc.loadPage(i).toStructuredText("preserve-whitespace").asText());
    return out.join("\n");
  } finally {
    doc.destroy();
  }
}

const latin1 = new TextDecoder("latin1");
const utf16 = new TextDecoder("utf-16be");
const MAX_STRING = 8192;

/** A PDF string's bytes as text: UTF-16BE with a byte-order mark, else Latin-1 (close to PDFDocEncoding). */
const decodeString = (b: Uint8Array): string => (b[0] === 0xfe && b[1] === 0xff ? utf16.decode(b.subarray(2)) : latin1.decode(b));

/**
 * Everything stored in the file, for the final check: the decompressed file
 * itself, plus every literal and hex string in it decoded (strings in
 * dictionaries, content streams, anything left anywhere).
 */
export function pdfStrings(bytes: Uint8Array): string {
  const doc = mupdf.Document.openDocument(bytes, "application/pdf");
  let raw: Uint8Array;
  try {
    raw = doc.asPDF()!.saveToBuffer("decompress").asUint8Array().slice();
  } finally {
    doc.destroy();
  }
  const out: string[] = [latin1.decode(raw)];
  const n = raw.length;
  for (let i = 0; i < n; i++) {
    const c = raw[i]!;
    if (c === 0x28) {
      // ( literal string ), with nesting and escapes
      const buf: number[] = [];
      let depth = 1;
      let j = i + 1;
      for (; j < n && depth > 0 && buf.length < MAX_STRING; j++) {
        let b = raw[j]!;
        if (b === 0x5c && j + 1 < n) {
          const e = raw[++j]!;
          if (e >= 0x30 && e <= 0x37) {
            let v = e - 0x30;
            for (let k = 0; k < 2 && j + 1 < n && raw[j + 1]! >= 0x30 && raw[j + 1]! <= 0x37; k++) v = v * 8 + (raw[++j]! - 0x30);
            buf.push(v & 0xff);
          } else if (e === 0x0a || e === 0x0d) {
            // line continuation
          } else {
            buf.push({ 0x6e: 10, 0x72: 13, 0x74: 9, 0x62: 8, 0x66: 12 }[e] ?? e);
          }
          continue;
        }
        if (b === 0x28) depth++;
        else if (b === 0x29 && --depth === 0) break;
        buf.push(b);
      }
      if (depth === 0) {
        out.push(decodeString(Uint8Array.from(buf)));
        i = j;
      }
    } else if (c === 0x3c && raw[i + 1] !== 0x3c) {
      // <hex string>
      const end = raw.indexOf(0x3e, i + 1);
      if (end > i && end - i < MAX_STRING * 2) {
        const hex = latin1.decode(raw.subarray(i + 1, end)).replace(/\s+/g, "");
        if (/^[0-9a-fA-F]*$/.test(hex)) {
          const b = new Uint8Array(Math.ceil(hex.length / 2));
          for (let k = 0; k < b.length; k++) b[k] = parseInt((hex.slice(k * 2, k * 2 + 2) + "0").slice(0, 2), 16);
          out.push(decodeString(b));
          i = end;
        }
      }
    } else if (c === 0x3c) {
      i++; // << dictionary
    }
  }
  return out.join("\n");
}
