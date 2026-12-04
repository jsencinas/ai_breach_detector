// Content script (isolated world): the DOM layer.
// Intercepts paste and send (Enter key, send button, form submit) in the capture
// phase, before the chatbot sees them, and shows the warning sheet when needed.
// It also answers the MAIN-world network hook's requests (bridge.ts).
import { maskText } from "../engine/index.ts";
import { analyze, analyzeInContext, quietInComposer, valueKey, findingKeys, maskedExcerpt, needsPrompt, AckSet, type Analysis, type Decision } from "./guard.ts";
import { askUser } from "./modal.ts";
import { onBridge, post } from "./bridge.ts";
import { siteFor, GENERIC_SITE } from "./sites.ts";
import { makeEvent, type Action, type Layer, type Mode } from "./events.ts";
import { getSettings, onSettingsChange, recordEvent } from "./store.ts";
import { showNotice } from "./notice.ts";
import { showIndicator, hideIndicator, indicatorVisible } from "./indicator.ts";
import { installUploadGuard, guardPastedFiles, type UploadHooks } from "./uploads.ts";
import { readPdf, redactPdf } from "./pdf/load.ts";
import type { Counts } from "./guard.ts";
import type { RiskLevel } from "../engine/index.ts";
import {
  editableFrom, isComposer, composerFor, sendButtonFrom, findSendButton,
  readText, textAround, findComposer, saveSelection, restoreSelection, insertText, replaceAll, type Editable,
} from "./editor.ts";

const site = siteFor(location.hostname);
const ack = new AckSet();

// Policy mode. "warn" until storage answers (a few ms after document_start).
let mode: Mode = "warn";
let typingBadge = true;
let pdfLayout = true;
void getSettings().then((s) => ({ mode, typingBadge, pdfLayout } = s));
onSettingsChange((s) => {
  ({ mode, typingBadge, pdfLayout } = s);
  if (mode === "monitor" || !typingBadge) hideIndicator();
});

const ACTION: Record<Decision, Action> = { mask: "masked", cancel: "cancelled", send: "sent" };

/** Saves a metadata-only event (principle 2). Fire-and-forget. */
function record(layer: Layer, action: Action, level: RiskLevel, counts: Counts): void {
  const event = makeEvent({ ts: Date.now(), site: site === GENERIC_SITE ? "other" : site.id, layer, action, level, counts });
  void recordEvent(event).catch(() => undefined);
}

/** Monitor mode: count, show a short note, never block. */
function monitor(layer: Layer, text: string, a: Analysis): void {
  acknowledge(text, a); // so the network hook doesn't count the same values again
  record(layer, "monitored", a.risk.level, a.counts);
  showNotice(a.counts);
}

function acknowledge(text: string, a: Analysis): void {
  const keys = findingKeys(text, a.findings);
  ack.add(keys);
  post({ kind: "ack", keys }); // tell the network hook these were approved
}

// ---- Uploads (file picker, drop, pasted files) ------------------------------

const uploads: UploadHooks = {
  ack,
  mode: () => mode,
  record: (d, level, counts) => record("upload", d === "monitored" ? "monitored" : ACTION[d], level, counts),
  acknowledge,
  notice: showNotice,
  readPdf,
  // Performance setting: without it, a masked PDF is a text-only copy and MuPDF never loads.
  redactPdf: (bytes, find) => (pdfLayout ? redactPdf(bytes, find) : Promise.resolve(null)),
  pdfLayout: () => pdfLayout,
};
installUploadGuard(uploads);

const block = (e: Event): void => {
  e.preventDefault();
  e.stopImmediatePropagation();
};

// Only real user events are intercepted. Our own re-dispatched paste and send
// events are untrusted (isTrusted === false), so they pass straight through.

// ---- Paste ---------------------------------------------------------------

window.addEventListener(
  "paste",
  (e: ClipboardEvent) => {
    if (!e.isTrusted) return;
    if (guardPastedFiles(e, uploads)) return;
    const target = editableFrom(e.target);
    const text = e.clipboardData?.getData("text/plain") ?? "";
    if (!target || !text) return;
    // Score the pasted text with what's already typed around the caret, as send will.
    const { before, after } = textAround(target);
    const a = analyzeInContext(text, before, after, ack);
    if (!needsPrompt(a)) return;
    if (mode === "monitor") return monitor("paste", text, a);
    block(e);
    const selection = saveSelection(target);
    void askUser({ context: "paste", level: a.risk.level, counts: a.counts, excerpt: maskedExcerpt(text, a.findings) }).then(
      (d: Decision) => {
        restoreSelection(target, selection);
        record("paste", ACTION[d], a.risk.level, a.counts);
        if (d === "cancel") return;
        if (d === "send") acknowledge(text, a);
        insertText(target, d === "mask" ? maskText(text, a.findings) : text);
      },
    );
  },
  true,
);

// ---- Send ----------------------------------------------------------------

async function guardSend(e: Event, composer: Editable, resend: () => void): Promise<void> {
  const text = readText(composer);
  const a = analyze(text, ack);
  if (!needsPrompt(a)) return;
  if (mode === "monitor") return monitor("send", text, a);
  block(e);
  const d = await askUser({ context: "send", level: a.risk.level, counts: a.counts, excerpt: maskedExcerpt(text, a.findings) });
  composer.focus();
  record("send", ACTION[d], a.risk.level, a.counts);
  if (d === "cancel") return;
  if (d === "send") acknowledge(text, a);
  else if (!(await replaceMasked(composer, text, a))) return; // never send while the originals are still in the box
  // Let the editor commit the new content (and the ack reach the hook) before sending.
  setTimeout(resend, 60);
}

function resendFrom(composer: Editable): () => void {
  return () => {
    const button = findSendButton(composer, site);
    if (button && !(button as HTMLButtonElement).disabled) {
      button.click();
    } else {
      composer.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true, cancelable: true }));
    }
  };
}

window.addEventListener(
  "keydown",
  (e: KeyboardEvent) => {
    if (!e.isTrusted || e.key !== "Enter" || e.shiftKey || e.altKey || e.isComposing) return;
    const target = editableFrom(e.target);
    if (!target || !isComposer(target, site)) return;
    // A <textarea> outside a form with no site rule (e.g. a search box) is not a composer we know.
    void guardSend(e, target, resendFrom(target));
  },
  true,
);

window.addEventListener(
  "click",
  (e: MouseEvent) => {
    if (!e.isTrusted) return;
    const button = sendButtonFrom(e.target, site);
    const composer = button && composerFor(button, site);
    if (!composer) return;
    void guardSend(e, composer, () => button.click());
  },
  true,
);

window.addEventListener(
  "submit",
  (e: SubmitEvent) => {
    if (!e.isTrusted || !(e.target instanceof HTMLFormElement)) return;
    const form = e.target;
    const composer = [...form.querySelectorAll<HTMLElement>("textarea, [contenteditable]")].find((c) => isComposer(c, site));
    if (!composer) return;
    void guardSend(e, composer, () => form.requestSubmit());
  },
  true,
);

// ---- Live typing indicator -------------------------------------------------
// While the user types, a badge next to the composer shows what it holds right
// now, with a one-click mask. Read-only until clicked; never blocks. Hidden in
// monitor mode (measure without changing behaviour).

let live: Editable | null = null;
let liveTimer = 0;
let livePoll = 0;

function refreshLive(): void {
  liveTimer = 0;
  const composer = live;
  if (!composer || !composer.isConnected || mode === "monitor" || !typingBadge) return stopLive();
  const a = analyze(readText(composer), ack);
  if (!needsPrompt(a)) return stopLive();
  showIndicator(composer, { level: a.risk.level, counts: a.counts, onMask: () => maskLive(composer) });
  // Editors clear or rewrite the composer without input events (after send, for
  // example), so re-check every so often while the badge is up.
  if (!livePoll) livePoll = window.setInterval(refreshLive, 700);
}

function stopLive(): void {
  hideIndicator();
  if (livePoll) clearInterval(livePoll);
  livePoll = 0;
}

/**
 * Replace the composer with the masked text, then check that the original values are really
 * gone (an editor can insert at a stale caret instead of replacing). Retries once after the
 * editor has caught up. Returns false if they're still there.
 */
async function replaceMasked(composer: Editable, text: string, a: Analysis): Promise<boolean> {
  const keys = findingKeys(text, a.findings);
  const gone = (): boolean => {
    const now = valueKey(readText(composer));
    return keys.every((k) => !now.includes(k));
  };
  await replaceAll(composer, maskText(text, a.findings));
  if (gone()) return true;
  // A failed attempt may have added text elsewhere; replacing everything again also cleans that up.
  await new Promise((r) => setTimeout(r, 80));
  await replaceAll(composer, maskText(text, a.findings));
  return gone();
}

function maskLive(composer: Editable): void {
  const text = readText(composer);
  const a = analyze(text, ack);
  stopLive();
  if (!needsPrompt(a)) return;
  void replaceMasked(composer, text, a).then((ok) => {
    if (ok) record("typing", "masked", a.risk.level, a.counts);
    else void refreshLive(); // still there: keep the badge up
  });
}

window.addEventListener(
  "input",
  (e: Event) => {
    const target = editableFrom(e.target);
    if (!target || !isComposer(target, site)) return;
    live = target;
    if (liveTimer) clearTimeout(liveTimer);
    // Rules take well under a millisecond; the delay only avoids flicker mid-word.
    liveTimer = window.setTimeout(refreshLive, indicatorVisible() ? 120 : 250);
  },
  true,
);

// ---- Network hook bridge ---------------------------------------------------

onBridge((m) => {
  if (m.kind !== "guard-request") return;
  post({ kind: "guard-received", id: m.id });
  // The composer already judged these values with their context and didn't warn: agree.
  const composer = live ?? findComposer(site);
  if (composer && quietInComposer(readText(composer), m.keys ?? [], ack)) {
    post({ kind: "guard-response", id: m.id, decision: "pass" });
    return;
  }
  if (mode === "monitor") {
    record("network", "monitored", m.level, m.counts);
    showNotice(m.counts);
    post({ kind: "guard-response", id: m.id, decision: "send" });
    return;
  }
  void askUser({ context: "network", level: m.level, counts: m.counts }).then((decision) => {
    record("network", ACTION[decision], m.level, m.counts);
    post({ kind: "guard-response", id: m.id, decision });
  });
});
