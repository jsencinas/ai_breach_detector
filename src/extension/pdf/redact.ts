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

export interface Span {
  readonly start: number;
  readonly end: number;
  readonly type: string;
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
        label = `[${s.type}_${n}]`;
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
  pdf.getTrailer().delete("Info");
  pdf.getTrailer().get("Root").delete("Metadata");
  return pdf.saveToBuffer("garbage=4,compress").asUint8Array().slice();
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
