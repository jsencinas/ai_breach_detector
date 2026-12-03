// Loads pdf-reader.js on first use (content script). Any failure to load is
// reported as "unsupported", so the user is asked before attaching.
import { ext } from "../api.ts";
import { PdfError, pdfErrorFrom, type PdfReader } from "../files/scan.ts";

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
