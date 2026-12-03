// Monitor-mode note: small, non-blocking, auto-dismissing. Announced politely
// to screen readers. Closed shadow root, DOM APIs only (Trusted Types).
import type { DataType } from "../engine/index.ts";
import type { Counts } from "./guard.ts";
import { t, isSpanish, typeLabel } from "./i18n.ts";

const CSS = `
:host { all: initial; }
.toast {
  position: fixed; left: 50%; bottom: 112px; transform: translateX(-50%);
  z-index: 2147483647; max-width: min(520px, calc(100vw - 32px));
  display: flex; gap: 10px; align-items: center;
  padding: 10px 14px; border-radius: 12px;
  background: #1B2430; color: #F7F8FA;
  font: 14px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  box-shadow: 0 12px 28px -10px rgb(15 23 32 / 0.45);
  animation: in 180ms ease-out;
  pointer-events: auto;
}
@media (prefers-color-scheme: dark) { .toast { background: #E8EAEE; color: #16181D; } }
@keyframes in { from { opacity: 0; transform: translate(-50%, 8px); } }
@media (prefers-reduced-motion: reduce) { .toast { animation: none; } }
.dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: #FDB022; }
`;

const ORDER: readonly DataType[] = ["RFC", "CURP", "CLABE", "CARD"];

/** "1 RFC y 2 tarjetas" / "1 RFC and 2 cards". */
export function formatCounts(counts: Counts): string {
  const parts = ORDER.filter((k) => counts[k]).map((k) => `${counts[k]} ${typeLabel(k, counts[k]!)}`);
  const and = isSpanish() ? " y " : " and ";
  return parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")}${and}${parts.at(-1)}`;
}

let current: HTMLElement | null = null;

export function showNotice(counts: Counts): void {
  current?.remove();
  const host = document.createElement("ai-guard-notice");
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = CSS;
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.setAttribute("aria-hidden", "true");
  toast.append(dot, t("noticeMonitor", formatCounts(counts)));
  root.append(style, toast);
  (document.body ?? document.documentElement).append(host);
  current = host;
  setTimeout(() => {
    if (current === host) current = null;
    host.remove();
  }, 5000);
}
