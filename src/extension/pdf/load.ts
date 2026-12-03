// Loads pdf-reader.js on first use (content script). Any failure to load is
// reported as "unsupported", so the user is asked before attaching.
// pdf-redact.js (MuPDF, about 10 MB of WebAssembly) loads only when the user
// masks a PDF; if it fails, the caller falls back to a text-only copy.
import { ext } from "../api.ts";
import { PdfError, pdfErrorFrom, type PdfReader, type PdfRedactor } from "../files/scan.ts";

type Module = typeof import("./reader.ts");
let mod: Promise<Module> | undefined;

export const readPdf: PdfReader = async (bytes) => {
  if (!ext?.runtime) throw new PdfError("unsupported");
  mod ??= import(ext.runtime.getURL("pdf-reader.js")) as Promise<Module>;
  const m = await mod.catch(() => {
    mod = undefined;
    throw new PdfError("unsupported");
  });
  try {
    return (await m.readPdfText(bytes)).text;
  } catch (e) {
    throw pdfErrorFrom(e);
  }
};

const REDACT_TIMEOUT_MS = 30_000;

/**
 * Runs MuPDF in redact.html, embedded for this one job and removed after it.
 * `find` runs here, in the content script, so the acknowledged values stay here.
 */
export const redactPdf: PdfRedactor = (bytes, find) =>
  new Promise((resolve) => {
    if (!ext?.runtime) return resolve(null);
    const frame = document.createElement("iframe");
    frame.src = ext.runtime.getURL("redact.html");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
    const channel = new MessageChannel();
    const done = (out: { bytes: Uint8Array; text: string } | null): void => {
      clearTimeout(timer);
      removeEventListener("message", onReady, true);
      channel.port1.close();
      frame.remove();
      resolve(out);
    };
    const timer = setTimeout(() => done(null), REDACT_TIMEOUT_MS);
    const onReady = (e: MessageEvent): void => {
      if (e.source !== frame.contentWindow || e.data !== "ai-guard-redact-ready") return;
      removeEventListener("message", onReady, true);
      frame.contentWindow!.postMessage("ai-guard-redact", new URL(frame.src).origin, [channel.port2]);
      channel.port1.postMessage({ op: "open", bytes });
    };
    channel.port1.onmessage = (m: MessageEvent) => {
      const r = m.data as { texts?: string[]; bytes?: Uint8Array; text?: string; error?: string };
      if (r.texts) channel.port1.postMessage({ op: "apply", spans: r.texts.map((t) => find(t).map(({ start, end, type }) => ({ start, end, type }))) });
      else if (r.bytes && typeof r.text === "string") done({ bytes: new Uint8Array(r.bytes), text: r.text });
      else done(null);
    };
    addEventListener("message", onReady, true);
    frame.addEventListener("error", () => done(null));
    (document.body ?? document.documentElement).append(frame);
  });
