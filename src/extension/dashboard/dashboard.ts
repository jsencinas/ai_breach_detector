// Local dashboard: weekly report + recent events. Reads chrome.storage.local only.
import type { DataType } from "../../engine/index.ts";
import { t, isSpanish, typeLabel, type MessageKey } from "../i18n.ts";
import { SITES } from "../sites.ts";
import { ACTIONS, DATA_TYPES, toCsv, weeklyReport, type Action, type GuardEvent, type Layer, type Mode } from "../events.ts";
import { clearEvents, getSettings, onEventsChange, pruneAndLoad, setMode, updateSettings } from "../store.ts";
import { formatCounts } from "../notice.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const lang = isSpanish() ? "es-MX" : "en-US";
const num = new Intl.NumberFormat(lang);
const ACTION_KEY: Record<Action, MessageKey> = { masked: "actionMasked", cancelled: "actionCancelled", sent: "actionSent", monitored: "actionMonitored" };
const LAYER_KEY: Record<Layer, MessageKey> = { paste: "layerPaste", typing: "layerTyping", send: "layerSend", network: "layerNetwork", upload: "layerUpload" };
const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const TYPE_HINT: Record<DataType, MessageKey> = { RFC: "typeHintRFC", CURP: "typeHintCURP", CLABE: "typeHintCLABE", CARD: "typeHintCARD" };
const siteName = (id: string): string => SITES.find((s) => s.id === id)?.name ?? t("siteOther");

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ---- Tooltip (hover + keyboard focus) -------------------------------------------

const tip = $("tooltip");
function attachTip(target: HTMLElement, text: string): void {
  target.tabIndex = 0;
  target.setAttribute("role", "listitem");
  target.setAttribute("aria-label", text);
  const show = (): void => {
    tip.textContent = text;
    tip.hidden = false;
    const r = target.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    tip.style.top = `${Math.max(8, r.top - tip.offsetHeight - 8)}px`;
  };
  const hide = (): void => void (tip.hidden = true);
  target.addEventListener("mouseenter", show);
  target.addEventListener("focus", show);
  target.addEventListener("mouseleave", hide);
  target.addEventListener("blur", hide);
}

// ---- Rendering ---------------------------------------------------------------------

function renderTiles(r: ReturnType<typeof weeklyReport>): void {
  const diff = r.detections - r.previousDetections;
  const delta = diff === 0 ? t("dashSame") : t("dashVsPrev", `${diff > 0 ? "+" : "−"}${num.format(Math.abs(diff))}`);
  const tiles: [string, string, string?][] = [
    [num.format(r.detections), t("dashTileDetections"), delta],
    [num.format(r.events), t("dashTileMessages")],
    [num.format(r.byAction.masked), t("dashTileMasked")],
    [num.format(r.byAction.sent), t("dashTileSent")],
  ];
  $("tiles").replaceChildren(
    ...tiles.map(([value, label, sub]) => {
      const tile = el("div", "tile");
      tile.append(el("div", "value", value), el("div", "label", label));
      if (sub) tile.append(el("div", "delta", sub));
      return tile;
    }),
  );
}

function renderDaily(r: ReturnType<typeof weeklyReport>): void {
  const max = Math.max(1, ...r.daily.map((d) => d.detections));
  const peak = r.daily.reduce((best, d) => (d.detections > best.detections ? d : best), r.daily[0]!);
  const weekday = new Intl.DateTimeFormat(lang, { weekday: "short" });
  const full = new Intl.DateTimeFormat(lang, { weekday: "long", day: "numeric", month: "long" });
  const bars = $("daily");
  bars.replaceChildren();
  const days = el("div", "days");
  for (const d of r.daily) {
    const col = el("div", "bar-col");
    // Direct label on the peak day only; the rest are in the tooltip.
    if (d === peak && d.detections > 0) col.append(el("span", "peak", num.format(d.detections)));
    const bar = el("div", "bar");
    bar.style.height = `${(d.detections / max) * 100}%`;
    col.append(bar);
    attachTip(col, `${full.format(d.day)}: ${num.format(d.detections)}`);
    bars.append(col);
    days.append(el("span", undefined, weekday.format(d.day)));
  }
  $("daily").parentElement!.querySelector(".days")?.remove();
  bars.after(days);
}

function renderHBars(id: string, rows: readonly { name: string; value: number; hint?: string }[]): void {
  const max = Math.max(1, ...rows.map((r) => r.value));
  $(id).replaceChildren(
    ...rows.map(({ name, value, hint }) => {
      const row = el("div", "hrow");
      const track = el("div", "track");
      const fill = el("div", "fill");
      fill.style.width = `${(value / max) * 100}%`;
      track.append(fill);
      row.append(el("span", "name", name), el("span", "num", num.format(value)), track);
      attachTip(row, `${hint ? `${name} (${hint})` : name}: ${num.format(value)}`);
      return row;
    }),
  );
}

function renderEvents(events: readonly GuardEvent[]): void {
  const fmt = new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const recent = [...events].sort((a, b) => b.ts - a.ts).slice(0, 50);
  const body = $("events");
  if (!recent.length) {
    const td = el("td", "none", t("dashNoEvents"));
    td.colSpan = 5;
    const tr = el("tr");
    tr.append(td);
    body.replaceChildren(tr);
    return;
  }
  body.replaceChildren(
    ...recent.map((e) => {
      const tr = el("tr");
      for (const text of [fmt.format(e.ts), siteName(e.site), t(LAYER_KEY[e.layer]), formatCounts(e.counts), t(ACTION_KEY[e.action])]) {
        tr.append(el("td", undefined, text));
      }
      return tr;
    }),
  );
}

async function render(): Promise<void> {
  const events = await pruneAndLoad();
  const r = weeklyReport(events, Date.now());
  const range = new Intl.DateTimeFormat(lang, { day: "numeric", month: "long", year: "numeric" });
  $("range").textContent = `${range.format(r.start)} – ${range.format(r.end - 1)}`;
  renderTiles(r);
  $("empty").hidden = r.detections > 0;
  renderDaily(r);
  renderHBars("by-type", DATA_TYPES.map((k) => ({ name: capitalize(typeLabel(k, 2)), value: r.byType[k], hint: t(TYPE_HINT[k]) })));
  const sites = [...r.bySite].map(([id, v]) => ({ name: siteName(id), value: v }));
  renderHBars("by-site", sites.length ? sites : SITES.map((s) => ({ name: s.name, value: 0 })));
  renderHBars("by-action", ACTIONS.map((a) => ({ name: t(ACTION_KEY[a]), value: r.byAction[a] })));
  renderEvents(events);
}

async function renderMode(): Promise<void> {
  const { mode } = await getSettings();
  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="mode"]')) input.checked = input.value === mode;
  $("mode-hint").textContent = t(mode === "monitor" ? "modeMonitorHint" : "modeWarnHint");
}

// ---- Wiring --------------------------------------------------------------------------

document.documentElement.lang = isSpanish() ? "es" : "en";
document.title = `${t("dashTitle")}: ${t("extName")}`;
for (const node of document.querySelectorAll<HTMLElement>("[data-i18n]")) node.textContent = t(node.dataset["i18n"] as MessageKey);

for (const input of document.querySelectorAll<HTMLInputElement>('input[name="mode"]')) {
  input.addEventListener("change", () => void setMode(input.value as Mode).then(renderMode));
}
$("export").addEventListener("click", async () => {
  const blob = new Blob([toCsv(await pruneAndLoad())], { type: "text/csv;charset=utf-8" });
  const a = el("a");
  a.href = URL.createObjectURL(blob);
  a.download = `ai-guard-events-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$("print").addEventListener("click", () => window.print());
$("clear").addEventListener("click", async () => {
  if (window.confirm(t("dashClearConfirm"))) {
    await clearEvents();
    await render();
  }
});
onEventsChange(() => void render());

void renderMode();

// ---- Performance settings ----
const typingBox = $("set-typing") as HTMLInputElement;
const pdfBox = $("set-pdf") as HTMLInputElement;
async function renderPerf(): Promise<void> {
  const s = await getSettings();
  typingBox.checked = s.typingBadge;
  pdfBox.checked = s.pdfLayout;
}
typingBox.addEventListener("change", () => void updateSettings({ typingBadge: typingBox.checked }));
pdfBox.addEventListener("change", () => void updateSettings({ pdfLayout: pdfBox.checked }));
void renderPerf();
void render();
