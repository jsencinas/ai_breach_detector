// Event model and weekly report. Synthetic events only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEvent, weeklyReport, toCsv, keysToPrune, startOfDay, RETENTION_DAYS, MAX_EVENTS, type GuardEvent } from "../src/extension/events.ts";

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 1, 15, 30).getTime(); // 1 Dec 2026, 15:30 local

const ev = (daysAgo: number, over: Partial<Parameters<typeof makeEvent>[0]> = {}): GuardEvent =>
  makeEvent({ ts: NOW - daysAgo * DAY, site: "gemini", layer: "send", action: "masked", level: "high", counts: { RFC: 1 }, ...over });

test("makeEvent keeps only known metadata fields (principle 2)", () => {
  const e = makeEvent({
    ts: 1, site: "chatgpt", layer: "paste", action: "sent", level: "medium",
    counts: { RFC: 2, CLABE: 0, NOPE: 5, text: "GODE561231GR8" } as never,
  });
  assert.deepEqual(Object.keys(e).sort(), ["action", "counts", "layer", "level", "site", "ts", "v"]);
  assert.deepEqual(e.counts, { RFC: 2 });
  assert.ok(!JSON.stringify(e).includes("GODE"), "no values in events");
});

test("weekly report: totals, breakdowns and comparison", () => {
  const events = [
    ev(0, { counts: { RFC: 1, CLABE: 1 } }),
    ev(1, { site: "chatgpt", action: "sent", counts: { CURP: 1 } }),
    ev(6, { action: "cancelled" }),
    ev(7, { counts: { RFC: 3 } }), // previous week
    ev(20), // outside both
  ];
  const r = weeklyReport(events, NOW);
  assert.equal(r.events, 3);
  assert.equal(r.detections, 4);
  assert.equal(r.previousDetections, 3);
  assert.deepEqual(r.byType, { RFC: 2, CURP: 1, CLABE: 1, CARD: 0 });
  assert.deepEqual(r.byAction, { masked: 1, cancelled: 1, sent: 1, monitored: 0 });
  assert.deepEqual([...r.bySite], [["gemini", 3], ["chatgpt", 1]]);
  assert.equal(r.daily.length, 7);
  assert.equal(r.daily.at(-1)!.detections, 2, "today");
  assert.equal(r.daily.at(-2)!.detections, 1, "yesterday");
  assert.equal(r.daily[0]!.detections, 1, "six days ago");
  assert.equal(r.end, startOfDay(NOW) + DAY);
});

test("weekly report of nothing", () => {
  const r = weeklyReport([], NOW);
  assert.equal(r.detections, 0);
  assert.ok(r.daily.every((d) => d.detections === 0));
});

test("CSV has a header, newest first, and metadata only", () => {
  const csv = toCsv([ev(2), ev(0, { site: "claude", layer: "network", action: "monitored", counts: { CLABE: 2 } })]);
  const lines = csv.trim().split("\n");
  assert.equal(lines[0], "timestamp,site,layer,action,level,RFC,CURP,CLABE,CARD");
  assert.match(lines[1]!, /^\d{4}-\d\d-\d\dT.*,claude,network,monitored,high,0,0,2,0$/);
  assert.match(lines[2]!, /,gemini,send,masked,high,1,0,0,0$/);
});

test("retention: drop events older than 90 days and beyond the cap", () => {
  const entries: [string, GuardEvent][] = [
    ["ev:old", ev(RETENTION_DAYS + 1)],
    ["ev:new", ev(1)],
  ];
  assert.deepEqual(keysToPrune(entries, NOW), ["ev:old"]);
  const many: [string, GuardEvent][] = Array.from({ length: MAX_EVENTS + 3 }, (_, i) => [`ev:${i}`, makeEvent({ ts: NOW - i * 1000, site: "x", layer: "send", action: "sent", level: "high", counts: { RFC: 1 } })]);
  assert.deepEqual(keysToPrune(many, NOW), [`ev:${MAX_EVENTS}`, `ev:${MAX_EVENTS + 1}`, `ev:${MAX_EVENTS + 2}`]);
});

test("settings: defaults fill anything missing or malformed; performance features start on", async () => {
  const { normalizeSettings, DEFAULTS } = await import("../src/extension/store.ts");
  assert.deepEqual(DEFAULTS, { mode: "warn", typingBadge: true, pdfLayout: true });
  assert.deepEqual(normalizeSettings(undefined), DEFAULTS);
  assert.deepEqual(normalizeSettings({ mode: "monitor" }), { ...DEFAULTS, mode: "monitor" }, "settings saved before these options existed");
  assert.deepEqual(normalizeSettings({ mode: "x", typingBadge: "no", pdfLayout: 0 }), DEFAULTS);
  assert.deepEqual(normalizeSettings({ typingBadge: false, pdfLayout: false }), { mode: "warn", typingBadge: false, pdfLayout: false });
});
