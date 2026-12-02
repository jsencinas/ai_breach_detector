// Content script (isolated world): the DOM layer.
// Intercepts paste and send (Enter key, send button, form submit) in the capture
// phase, before the chatbot sees them, and shows the warning sheet when needed.
// It also answers the MAIN-world network hook's requests (bridge.ts).
import { maskText } from "../engine/index.ts";
import { analyze, findingKeys, maskedExcerpt, needsPrompt, AckSet, type Analysis, type Decision } from "./guard.ts";
import { askUser } from "./modal.ts";
import { onBridge, post } from "./bridge.ts";
import { siteFor } from "./sites.ts";
import {
  editableFrom, isComposer, composerFor, sendButtonFrom, findSendButton,
  readText, saveSelection, restoreSelection, insertText, replaceAll, type Editable,
} from "./editor.ts";

const site = siteFor(location.hostname);
const ack = new AckSet();

function acknowledge(text: string, a: Analysis): void {
  const keys = findingKeys(text, a.findings);
  ack.add(keys);
  post({ kind: "ack", keys }); // tell the network hook these were approved
}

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
    const target = editableFrom(e.target);
    const text = e.clipboardData?.getData("text/plain") ?? "";
    if (!target || !text) return; // files and images: not scanned yet (phase 5)
    const a = analyze(text, ack);
    if (!needsPrompt(a)) return;
    block(e);
    const selection = saveSelection(target);
    void askUser({ context: "paste", level: a.risk.level, counts: a.counts, excerpt: maskedExcerpt(text, a.findings) }).then(
      (d: Decision) => {
        restoreSelection(target, selection);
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
  block(e);
  const d = await askUser({ context: "send", level: a.risk.level, counts: a.counts, excerpt: maskedExcerpt(text, a.findings) });
  composer.focus();
  if (d === "cancel") return;
  if (d === "send") acknowledge(text, a);
  else replaceAll(composer, maskText(text, a.findings));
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

// ---- Network hook bridge ---------------------------------------------------

onBridge((m) => {
  if (m.kind !== "guard-request") return;
  post({ kind: "guard-received", id: m.id });
  void askUser({ context: "network", level: m.level, counts: m.counts }).then((decision) =>
    post({ kind: "guard-response", id: m.id, decision }),
  );
});
