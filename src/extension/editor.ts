// Reading and writing chatbot composers: plain <textarea> or a rich
// contenteditable editor (ProseMirror on ChatGPT/Claude, Quill on Gemini).
import type { Site } from "./sites.ts";
import { GENERIC_SITE } from "./sites.ts";

export type Editable = HTMLTextAreaElement | HTMLElement;

export function editableFrom(target: EventTarget | null): Editable | null {
  if (!(target instanceof Element)) return null;
  if (target instanceof HTMLTextAreaElement) return target;
  const el = target.closest<HTMLElement>('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
  return el;
}

const firstMatch = (root: ParentNode, selectors: readonly string[]): HTMLElement | null => {
  for (const s of selectors) {
    const el = root.querySelector<HTMLElement>(s);
    if (el) return el;
  }
  return null;
};

const composerSelectors = (site: Site): string[] => [...site.composer, ...GENERIC_SITE.composer];

/** The page's message composer, if one is found with the site's selectors. */
export function findComposer(site: Site): Editable | null {
  return firstMatch(document, composerSelectors(site));
}

/** True if `el` is (inside) the site's message composer. */
export function isComposer(el: Element, site: Site): boolean {
  return composerSelectors(site).some((s) => el.matches(s) || el.closest(s) !== null);
}

/** The composer that a send button belongs to: same form first, then the page. */
export function composerFor(button: Element, site: Site): Editable | null {
  const form = button.closest("form");
  return (form && firstMatch(form, composerSelectors(site))) ?? firstMatch(document, composerSelectors(site));
}

export function sendButtonFrom(target: EventTarget | null, site: Site): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  for (const s of [...site.send, ...GENERIC_SITE.send]) {
    const b = target.closest<HTMLElement>(s);
    if (b) return b;
  }
  return null;
}

export function findSendButton(composer: Editable, site: Site): HTMLElement | null {
  const form = composer.closest("form");
  const selectors = [...site.send, ...GENERIC_SITE.send];
  return (form && firstMatch(form, selectors)) ?? firstMatch(document, site.send);
}

export function readText(el: Editable): string {
  return el instanceof HTMLTextAreaElement ? el.value : el.innerText;
}

/**
 * The composer's text before and after the current selection (what a paste would sit
 * between). Empty strings if the selection isn't inside `el`.
 */
export function textAround(el: Editable): { before: string; after: string } {
  if (el instanceof HTMLTextAreaElement) return { before: el.value.slice(0, el.selectionStart), after: el.value.slice(el.selectionEnd) };
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return { before: "", after: "" };
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return { before: "", after: "" };
  const head = document.createRange();
  head.selectNodeContents(el);
  head.setEnd(range.startContainer, range.startOffset);
  const tail = document.createRange();
  tail.selectNodeContents(el);
  tail.setStart(range.endContainer, range.endOffset);
  return { before: head.toString(), after: tail.toString() };
}

/** Caret/selection inside an editable, saved before the modal takes focus. */
export type SavedSelection = { kind: "textarea"; start: number; end: number } | { kind: "range"; range: Range } | null;

export function saveSelection(el: Editable): SavedSelection {
  if (el instanceof HTMLTextAreaElement) return { kind: "textarea", start: el.selectionStart, end: el.selectionEnd };
  const sel = window.getSelection();
  return sel && sel.rangeCount ? { kind: "range", range: sel.getRangeAt(0).cloneRange() } : null;
}

export function restoreSelection(el: Editable, saved: SavedSelection): void {
  el.focus();
  if (!saved) return;
  if (saved.kind === "textarea" && el instanceof HTMLTextAreaElement) {
    el.setSelectionRange(saved.start, saved.end);
  } else if (saved.kind === "range") {
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(saved.range);
    syncEditorSelection();
  }
}

/**
 * Rich editors (ProseMirror on Claude and ChatGPT, Quill on Gemini) copy the DOM selection
 * into their own state on `selectionchange`, which the browser fires later, asynchronously.
 * Fire it now so an insert right after a selection change lands on the new selection, not
 * on the old caret (which appended the masked text and left the original in place).
 */
function syncEditorSelection(): void {
  document.dispatchEvent(new Event("selectionchange"));
}

/**
 * Insert text at the current selection the way a real paste would.
 * Rich editors handle a synthetic paste event themselves (multi-line safe);
 * if nobody handles it, fall back to execCommand("insertText"), which also
 * works on textareas and keeps undo history and React state in sync.
 */
export function insertText(el: Editable, text: string): void {
  if (!(el instanceof HTMLTextAreaElement)) {
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
    // Firefox keeps no data in a script-made paste event, and ProseMirror then waits for a real
    // paste into a hidden box (the text later landed at the wrong place). Only dispatch it when
    // the data is readable; otherwise use insertText, which every editor takes from the selection.
    if (ev.clipboardData?.getData("text/plain") === text) {
      el.dispatchEvent(ev);
      if (ev.defaultPrevented) return;
    }
  }
  if (!document.execCommand("insertText", false, text) && el instanceof HTMLTextAreaElement) {
    el.setRangeText(text, el.selectionStart, el.selectionEnd, "end");
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
  }
}

const selectAllIn = (el: HTMLElement): void => {
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  syncEditorSelection();
};

/**
 * Replace the whole composer content. Rich editors get a moment between the selection and the
 * insert: Firefox's ProseMirror only takes the selection from the browser's own (asynchronous)
 * `selectionchange`, and inserting before that put the text at the old caret.
 */
export async function replaceAll(el: Editable, text: string): Promise<void> {
  el.focus();
  if (el instanceof HTMLTextAreaElement) {
    el.select();
    insertText(el, text);
    return;
  }
  selectAllIn(el);
  await new Promise((r) => setTimeout(r, 40));
  el.focus();
  selectAllIn(el); // again, in case the editor restored its own selection while we waited
  insertText(el, text);
}
