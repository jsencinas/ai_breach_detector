// PDF text extraction with pdf.js (Mozilla, Apache-2.0), approved 2026-12-03.
// Built as its own file (pdf-reader.js) and imported by the content script only
// when a PDF is attached, so chatbot pages don't load ~3 MB on every visit.
// Runs on the content script's thread (pdf.js "fake worker"): no Worker, no
// eval, no WebAssembly, no network. Text only; nothing is rendered.
import * as worker from "pdfjs-dist/legacy/build/pdf.worker.mjs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { installStreamsIfNeeded } from "./streams.ts";

(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
// Firefox content scripts: the page's ReadableStream rejects our sources.
installStreamsIfNeeded();

/** Pages read at most; text past this is ignored (reported in the result). */
export const MAX_PAGES = 300;

export interface PdfText {
  readonly text: string;
  readonly truncated: boolean;
}

/** Throws an Error whose name is "PasswordException" for protected files. */
export async function readPdfText(bytes: Uint8Array): Promise<PdfText> {
  const task = getDocument({
    data: bytes.slice(), // pdf.js takes ownership of the buffer
    useWasm: false,
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    stopAtErrors: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    const pages = Math.min(doc.numPages, MAX_PAGES);
    let text = "";
    for (let i = 1; i <= pages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      let line = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        // Separate items with a space unless one side already has whitespace.
        if (line && item.str && !/\s$/.test(line) && !/^\s/.test(item.str)) line += " ";
        line += item.str;
        if (item.hasEOL) {
          text += line + "\n";
          line = "";
        }
      }
      text += line + "\n\n";
      page.cleanup();
    }
    return { text, truncated: doc.numPages > MAX_PAGES };
  } finally {
    await task.destroy();
  }
}
