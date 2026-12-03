// Warning sheet. Rendered in a closed shadow root so the chatbot's CSS can't
// reach it and it can't leak styles into the page. Built with DOM APIs only
// (no innerHTML): some sites enforce Trusted Types.
import { PLACEHOLDER_RE, type DataType, type RiskLevel } from "../engine/index.ts";
import type { Counts, Decision } from "./guard.ts";
import { t, uiLanguage, typeLabel, type MessageKey } from "./i18n.ts";

export type Context = "paste" | "send" | "network" | "upload";

export type UnreadableReason = "unsupported" | "too-big" | "damaged" | "encrypted" | "mask-failed";

export interface ModalRequest {
  readonly context: Context;
  readonly level: RiskLevel;
  readonly counts: Counts;
  /** Masked text preview; omitted for network-layer prompts (raw bodies aren't readable). */
  readonly excerpt?: string;
  /** Uploads: names of the files with personal data (shown only here, never stored). */
  readonly files?: readonly string[];
  /** Uploads: false when the format can't be masked (DOCX, PDF). Default true. */
  readonly canMask?: boolean;
  /** Uploads: the masked copy of at least one file keeps only its text (PDF). */
  readonly textOnly?: boolean;
  /** Uploads: the PDF copy tries to keep the layout (MuPDF) before falling back to text only. */
  readonly pdfLayout?: boolean;
  /** Uploads: files that couldn't be checked, and why. */
  readonly unreadable?: readonly { readonly name: string; readonly reason: UnreadableReason }[];
}

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.backdrop {
  --paper: #F7F8FA; --surface: #FFFFFF; --ink: #1B2430; --muted: #5B6573; --line: #E3E6EB;
  --jade: #0F766E; --jade-ink: #FFFFFF; --pill-bg: #CCFBF1; --pill-ink: #134E4A;
  --high: #B42318; --medium: #B54708; --focus: #0F766E;
  position: fixed; inset: 0; z-index: 2147483647;
  display: flex; align-items: flex-end; justify-content: center;
  padding: 16px 16px 24px;
  background: rgb(15 23 32 / 0.38);
  font: 15px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  color: var(--ink);
  -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) {
  .backdrop {
    --paper: #1F232A; --surface: #16181D; --ink: #E8EAEE; --muted: #A0A8B4; --line: #2C313A;
    --jade: #2DD4BF; --jade-ink: #06201D; --pill-bg: #134E4A; --pill-ink: #99F6E4;
    --high: #F97066; --medium: #FDB022; --focus: #2DD4BF;
    background: rgb(0 0 0 / 0.55);
  }
}
.sheet {
  width: min(600px, 100%);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 22px 22px 18px;
  box-shadow: 0 24px 48px -12px rgb(15 23 32 / 0.35);
  animation: rise 220ms cubic-bezier(.2,.8,.2,1);
}
@keyframes rise { from { transform: translateY(16px); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .sheet { animation: none; } }
.head { display: flex; gap: 12px; align-items: flex-start; }
.shield { flex: none; width: 28px; height: 28px; margin-top: 1px; }
.shield.high { color: var(--high); } .shield.medium, .shield.none { color: var(--medium); }
h2 { margin: 0; font-size: 19px; line-height: 1.3; font-weight: 650; letter-spacing: -0.01em; }
.types { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 0; padding: 0; list-style: none; }
.types li { font-size: 13.5px; color: var(--muted); padding: 3px 10px 3px 8px; border: 1px solid var(--line); border-radius: 999px; }
.types b { color: var(--ink); font-weight: 650; font-variant-numeric: tabular-nums; margin-right: 4px; }
.preview { margin: 18px 0 0; }
.preview-label { font-size: 13px; color: var(--muted); margin: 0 0 6px; }
.excerpt {
  margin: 0; padding: 12px 14px; background: var(--paper); border-radius: 10px;
  font-size: 14.5px; line-height: 1.6; overflow-wrap: anywhere; max-height: 9.6em; overflow: auto;
}
.pill {
  display: inline-block; padding: 0 6px; border-radius: 6px; background: var(--pill-bg); color: var(--pill-ink);
  font-weight: 600; font-size: 13px; line-height: 1.55; white-space: nowrap;
}
.note { margin: 14px 0 0; font-size: 13px; color: var(--muted); }
.files { margin: 12px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
.files li { font-size: 14px; display: flex; gap: 8px; align-items: baseline; overflow-wrap: anywhere; }
.files b { font-weight: 600; }
.files span { color: var(--muted); font-size: 13px; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 18px; }
.spacer { flex: 1 1 auto; }
button {
  font: inherit; font-size: 14.5px; font-weight: 600; cursor: pointer;
  border-radius: 10px; padding: 9px 16px; border: 1px solid transparent; color: var(--ink); background: transparent;
}
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.anyway { padding-left: 4px; padding-right: 4px; color: var(--muted); font-weight: 500; text-decoration: underline; text-underline-offset: 3px; }
.anyway:hover { color: var(--ink); }
.cancel { border-color: var(--line); }
.cancel:hover { background: var(--paper); }
.mask { background: var(--jade); color: var(--jade-ink); }
.mask:hover { filter: brightness(1.08); }
@media (max-width: 480px) {
  .actions { flex-direction: column-reverse; align-items: stretch; }
  .spacer { display: none; }
}
`;

const TYPE_ORDER: readonly DataType[] = ["RFC", "CURP", "CLABE", "CARD"];
const HINT: Record<DataType, MessageKey> = { RFC: "typeHintRFC", CURP: "typeHintCURP", CLABE: "typeHintCLABE", CARD: "typeHintCARD" };
const REASON: Record<UnreadableReason, MessageKey> = {
  unsupported: "unreadableUnsupported",
  "too-big": "unreadableTooBig",
  damaged: "unreadableDamaged",
  encrypted: "unreadableEncrypted",
  "mask-failed": "unreadableMaskFailed",
};

function title(req: ModalRequest): string {
  const found = TYPE_ORDER.some((k) => req.counts[k]);
  if (req.context === "upload") {
    if (!found) return t("modalTitleUnreadable");
    return t(req.level === "high" ? "modalTitleFileHigh" : "modalTitleFileMedium");
  }
  return t(req.level === "high" ? "modalTitleHigh" : "modalTitleMedium");
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function shield(level: RiskLevel): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", `shield ${level}`);
  const body = document.createElementNS(ns, "path");
  body.setAttribute("d", "M12 2.5 4 5.6v6.1c0 4.9 3.4 8.7 8 9.8 4.6-1.1 8-4.9 8-9.8V5.6L12 2.5Z");
  body.setAttribute("fill", "currentColor");
  body.setAttribute("opacity", "0.14");
  const outline = document.createElementNS(ns, "path");
  outline.setAttribute("d", body.getAttribute("d")!);
  outline.setAttribute("fill", "none");
  outline.setAttribute("stroke", "currentColor");
  outline.setAttribute("stroke-width", "1.6");
  outline.setAttribute("stroke-linejoin", "round");
  const mark = document.createElementNS(ns, "path");
  mark.setAttribute("d", "M12 8v4.5M12 15.6v.1");
  mark.setAttribute("stroke", "currentColor");
  mark.setAttribute("stroke-width", "2");
  mark.setAttribute("stroke-linecap", "round");
  svg.append(body, outline, mark);
  return svg;
}

/** Excerpt with [TYPE_n] placeholders rendered as pills. */
function renderExcerpt(text: string): HTMLParagraphElement {
  const p = el("p", "excerpt");
  let last = 0;
  for (const m of text.matchAll(PLACEHOLDER_RE)) {
    p.append(text.slice(last, m.index));
    p.append(el("span", "pill", m[1]));
    last = m.index + m[0].length;
  }
  p.append(text.slice(last));
  return p;
}

function attachStyles(root: ShadowRoot): void {
  try {
    // Constructable sheets aren't subject to the page's style-src CSP.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
  } catch {
    // Firefox content scripts may refuse sheets from their own global.
    root.append(el("style", undefined, CSS));
  }
}

let queue: Promise<unknown> = Promise.resolve();

/** Show the warning sheet. Calls are queued so only one sheet is visible at a time. */
export function askUser(req: ModalRequest): Promise<Decision> {
  const next = queue.then(() => render(req));
  queue = next.catch(() => undefined);
  return next;
}

function render(req: ModalRequest): Promise<Decision> {
  return new Promise((resolve) => {
    const host = document.createElement("ai-guard-dialog");
    const root = host.attachShadow({ mode: "closed" });
    attachStyles(root);

    const backdrop = el("div", "backdrop");
    backdrop.lang = uiLanguage().startsWith("es") ? "es" : "en";
    const sheet = el("div", "sheet");
    sheet.setAttribute("role", "alertdialog");
    sheet.setAttribute("aria-modal", "true");
    sheet.setAttribute("aria-labelledby", "ag-title");
    sheet.setAttribute("aria-describedby", "ag-types");

    const head = el("div", "head");
    const heading = el("h2", undefined, title(req));
    heading.id = "ag-title";
    const titleBox = el("div");
    const types = el("ul", "types");
    types.id = "ag-types";
    for (const type of TYPE_ORDER) {
      const n = req.counts[type];
      if (!n) continue;
      const li = el("li");
      li.title = t(HINT[type]);
      li.append(el("b", undefined, String(n)), typeLabel(type, n));
      types.append(li);
    }
    titleBox.append(heading, types);
    head.append(shield(req.level), titleBox);
    sheet.append(head);

    const upload = req.context === "upload";
    const canMask = req.canMask !== false && TYPE_ORDER.some((k) => req.counts[k]);
    if (upload && (req.files?.length || req.unreadable?.length)) {
      const list = el("ul", "files");
      for (const name of req.files ?? []) {
        const li = el("li");
        li.append(el("b", undefined, name));
        list.append(li);
      }
      for (const u of req.unreadable ?? []) {
        const li = el("li");
        li.append(el("b", undefined, u.name), el("span", undefined, t(REASON[u.reason])));
        list.append(li);
      }
      sheet.append(list);
    }

    if (req.excerpt) {
      const preview = el("div", "preview");
      preview.append(el("p", "preview-label", t("modalPreviewLabel")), renderExcerpt(req.excerpt));
      sheet.append(preview);
    }
    const found = TYPE_ORDER.some((k) => req.counts[k]);
    let note = found || !upload ? t("modalLocalNote") : t("modalNothingSent");
    if (req.context === "network") note = `${t("modalNetworkNote")} ${note}`;
    else if (upload && canMask) note = `${t(!req.textOnly ? "modalFileMaskNote" : req.pdfLayout === false ? "modalFileMaskTextOnlyNote" : "modalFileMaskPdfNote")} ${note}`;
    else if (upload && found) note = `${t("modalFileNoMask")} ${note}`;
    sheet.append(el("p", "note", note));

    const paste = req.context === "paste";
    const anyway = el("button", "anyway", t(upload ? "actionAttachAnyway" : paste ? "actionPasteAnyway" : "actionSendAnyway"));
    const cancel = el("button", "cancel", t("actionCancel"));
    const mask = el("button", "mask", t(upload ? "actionMaskAttach" : paste ? "actionMaskPaste" : "actionMaskSend"));
    for (const b of [anyway, cancel, mask]) b.type = "button";
    const actions = el("div", "actions");
    actions.append(anyway, el("span", "spacer"), cancel);
    if (canMask) actions.append(mask);
    sheet.append(actions);
    backdrop.append(sheet);
    root.append(backdrop);

    const buttons = canMask ? [anyway, cancel, mask] : [anyway, cancel];
    const close = (d: Decision): void => {
      document.removeEventListener("keydown", onKey, true);
      host.remove();
      resolve(d);
    };
    const onKey = (e: KeyboardEvent): void => {
      e.stopPropagation(); // keep the chatbot's shortcuts out while the sheet is open
      if (e.key === "Escape") {
        e.preventDefault();
        close("cancel");
      } else if (e.key === "Tab") {
        // Focus trap. Inside a closed shadow root, activeElement is read from the root.
        e.preventDefault();
        const i = buttons.indexOf(root.activeElement as HTMLButtonElement);
        const next = (i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
        buttons[next]!.focus();
      }
    };
    anyway.addEventListener("click", () => close("send"));
    cancel.addEventListener("click", () => close("cancel"));
    mask.addEventListener("click", () => close("mask"));
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) close("cancel");
    });
    document.addEventListener("keydown", onKey, true);

    (document.body ?? document.documentElement).append(host);
    (canMask ? mask : cancel).focus();
  });
}
