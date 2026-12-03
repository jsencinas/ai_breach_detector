// redact.html: a hidden extension page that runs MuPDF for the content script.
// Protocol over a private MessagePort (the page can't read it):
//   → {op: "open", bytes}            ← {texts} | {error}
//   → {op: "apply", spans}           ← {bytes, text} | {error}
// The port is closed after "apply"; the content script then removes the frame.
import { openRedaction, pdfText, pdfStrings, type Redaction } from "./redact.ts";
import type { DataType } from "../../engine/index.ts";

addEventListener("message", (e: MessageEvent) => {
  const port = e.ports[0];
  if (e.data !== "ai-guard-redact" || !port) return;
  let doc: Redaction | null = null;
  port.onmessage = (m: MessageEvent) => {
    const req = m.data as { op: "open"; bytes: Uint8Array } | { op: "apply"; spans: { start: number; end: number; type: DataType }[][] };
    try {
      if (req.op === "open") {
        doc = openRedaction(req.bytes);
        port.postMessage(doc ? { texts: doc.texts } : { error: "unsupported" });
      } else if (doc) {
        const out = doc.apply(req.spans);
        doc.close();
        doc = null;
        // `text` is what the content script checks: the page text plus every string stored in the file.
        port.postMessage(out ? { bytes: out, text: `${pdfText(out)}\n${pdfStrings(out)}` } : { error: "unsupported" });
        port.close();
      }
    } catch {
      port.postMessage({ error: "failed" });
    }
  };
});

// MuPDF is loaded (top-level await in its module): tell the content script.
parent.postMessage("ai-guard-redact-ready", "*");
