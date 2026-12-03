// Live typing indicator: a small badge next to the composer that says what
// personal data the message holds right now, with a one-click "Mask". It never
// blocks; the warning sheet on send stays the last check. Closed shadow root,
// DOM APIs only (Trusted Types).
import type { RiskLevel } from "../engine/index.ts";
import type { Counts } from "./guard.ts";
import { t } from "./i18n.ts";
import { formatCounts } from "./notice.ts";
import { placeIndicator } from "./layout.ts";

const CSS = `
:host { all: initial; }
.badge {
  --surface: #FFFFFF; --ink: #1B2430; --line: #E3E6EB; --jade: #0F766E; --jade-ink: #FFFFFF;
  --high: #B42318; --medium: #B54708;
  position: fixed; z-index: 2147483646;
  display: flex; gap: 10px; align-items: center;
  padding: 5px 5px 5px 12px; border-radius: 999px;
  background: var(--surface); color: var(--ink); border: 1px solid var(--line);
  font: 13.5px/1.3 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  box-shadow: 0 8px 20px -10px rgb(15 23 32 / 0.35);
  animation: in 160ms ease-out;
  white-space: nowrap;
}
@media (prefers-color-scheme: dark) {
  .badge { --surface: #16181D; --ink: #E8EAEE; --line: #2C313A; --jade: #2DD4BF; --jade-ink: #06201D; --high: #F97066; --medium: #FDB022; }
}
@keyframes in { from { opacity: 0; transform: translateY(4px); } }
@media (prefers-reduced-motion: reduce) { .badge { animation: none; } }
.glyph { flex: none; width: 16px; height: 16px; }
.glyph.high { color: var(--high); } .glyph.medium { color: var(--medium); }
.text { font-variant-numeric: tabular-nums; }
button {
  font: inherit; font-weight: 600; cursor: pointer;
  border: 0; border-radius: 999px; padding: 5px 12px;
  background: var(--jade); color: var(--jade-ink);
}
button:focus-visible { outline: 2px solid var(--jade); outline-offset: 2px; }
`;

export interface IndicatorView {
  readonly level: RiskLevel;
  readonly counts: Counts;
  readonly onMask: () => void;
}

const SVG = "http://www.w3.org/2000/svg";

function glyph(level: RiskLevel): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", `glyph ${level === "high" ? "high" : "medium"}`);
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("fill", "currentColor");
  // Shield with an exclamation mark.
  path.setAttribute("d", "M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Zm-1 6h2v6h-2V8Zm0 8h2v2h-2v-2Z");
  svg.append(path);
  return svg;
}

let host: HTMLElement | null = null;
let badge: HTMLDivElement | null = null;
let textEl: HTMLSpanElement | null = null;
let anchorEl: HTMLElement | null = null;
let onMask: (() => void) | null = null;
let shownKey = "";
let frame = 0;

function build(): void {
  host = document.createElement("ai-guard-indicator");
  const root = host.attachShadow({ mode: "closed" });
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
  } catch {
    const style = document.createElement("style");
    style.textContent = CSS;
    root.append(style);
  }
  badge = document.createElement("div");
  badge.className = "badge";
  textEl = document.createElement("span");
  textEl.className = "text";
  textEl.setAttribute("role", "status");
  textEl.setAttribute("aria-live", "polite");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = t("indicatorMask");
  // Keep focus and caret in the composer.
  button.addEventListener("mousedown", (e) => e.preventDefault());
  button.addEventListener("click", () => onMask?.());
  badge.append(textEl, button);
  root.append(badge);
}

function position(): void {
  frame = 0;
  if (!badge || !anchorEl) return;
  const r = anchorEl.getBoundingClientRect();
  const { top, left } = placeIndicator(r, { width: badge.offsetWidth, height: badge.offsetHeight }, { width: innerWidth, height: innerHeight });
  badge.style.top = `${top}px`;
  badge.style.left = `${left}px`;
}

const schedule = (): void => {
  if (!frame) frame = requestAnimationFrame(position);
};

export function showIndicator(anchor: HTMLElement, view: IndicatorView): void {
  if (!host) build();
  anchorEl = anchor;
  onMask = view.onMask;
  const key = `${view.level}|${JSON.stringify(view.counts)}`;
  if (key !== shownKey) {
    // Only touch the live region when something changed, so screen readers
    // aren't re-told on every keystroke.
    shownKey = key;
    textEl!.replaceChildren(t("indicatorFound", formatCounts(view.counts)));
    badge!.querySelector(".glyph")?.remove();
    badge!.prepend(glyph(view.level));
  }
  if (!host!.isConnected) {
    (document.body ?? document.documentElement).append(host!);
    addEventListener("scroll", schedule, true);
    addEventListener("resize", schedule);
  }
  schedule();
}

export function hideIndicator(): void {
  if (!host?.isConnected) return;
  host.remove();
  removeEventListener("scroll", schedule, true);
  removeEventListener("resize", schedule);
  anchorEl = null;
  onMask = null;
  shownKey = "";
}

export const indicatorVisible = (): boolean => host?.isConnected ?? false;
