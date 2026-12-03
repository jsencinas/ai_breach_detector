// Detection events: metadata only (principle 2). An event records WHAT KIND of
// data was found, how many, where and what happened. Never text or values.
// Pure module (no extension APIs) so it is unit-tested in Node.
import type { DataType, RiskLevel } from "../engine/index.ts";
import type { Counts } from "./guard.ts";

export type Mode = "warn" | "monitor";
export type Layer = "paste" | "typing" | "send" | "network" | "upload";
export type Action = "masked" | "cancelled" | "sent" | "monitored";

export interface GuardEvent {
  readonly v: 1;
  /** Epoch ms. */
  readonly ts: number;
  /** Site id from sites.ts, or "other". */
  readonly site: string;
  readonly layer: Layer;
  readonly action: Action;
  readonly level: Exclude<RiskLevel, "none">;
  readonly counts: Counts;
}

export const DATA_TYPES: readonly DataType[] = ["RFC", "CURP", "CLABE", "CARD"];
export const ACTIONS: readonly Action[] = ["masked", "cancelled", "sent", "monitored"];
export const RETENTION_DAYS = 90;
export const MAX_EVENTS = 5000;
const DAY = 86_400_000;

/** Builds an event, copying only known fields so nothing else can slip in. */
export function makeEvent(e: { ts: number; site: string; layer: Layer; action: Action; level: RiskLevel; counts: Counts }): GuardEvent {
  const counts: Counts = {};
  for (const t of DATA_TYPES) {
    const n = e.counts[t];
    if (typeof n === "number" && n > 0) counts[t] = Math.floor(n);
  }
  return { v: 1, ts: e.ts, site: e.site, layer: e.layer, action: e.action, level: e.level === "high" ? "high" : "medium", counts };
}

export const detections = (e: GuardEvent): number => DATA_TYPES.reduce((s, t) => s + (e.counts[t] ?? 0), 0);

/** Local midnight of the day containing `ts`. */
export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export interface WeeklyReport {
  /** Local midnight of the first day and of the day after the last (exclusive). */
  readonly start: number;
  readonly end: number;
  readonly events: number;
  readonly detections: number;
  readonly previousDetections: number;
  readonly byType: Record<DataType, number>;
  readonly bySite: ReadonlyMap<string, number>;
  readonly byAction: Record<Action, number>;
  /** 7 entries, oldest first: detections per local day. */
  readonly daily: readonly { readonly day: number; readonly detections: number }[];
}

/** The 7 local days ending today (inclusive), plus the 7 days before for comparison. */
export function weeklyReport(events: readonly GuardEvent[], now: number): WeeklyReport {
  const end = startOfDay(now) + DAY;
  const start = end - 7 * DAY;
  const prevStart = start - 7 * DAY;
  const inWeek = events.filter((e) => e.ts >= start && e.ts < end);
  const byType = { RFC: 0, CURP: 0, CLABE: 0, CARD: 0 } as Record<DataType, number>;
  const byAction = { masked: 0, cancelled: 0, sent: 0, monitored: 0 } as Record<Action, number>;
  const bySite = new Map<string, number>();
  const daily = Array.from({ length: 7 }, (_, i) => ({ day: start + i * DAY, detections: 0 }));
  for (const e of inWeek) {
    const n = detections(e);
    for (const t of DATA_TYPES) byType[t] += e.counts[t] ?? 0;
    byAction[e.action] += 1;
    bySite.set(e.site, (bySite.get(e.site) ?? 0) + n);
    // Day index by local midnight (robust to DST: compare midnights, not ms offsets).
    const i = daily.findIndex((d) => startOfDay(e.ts) === startOfDay(d.day + DAY / 2));
    if (i >= 0) daily[i]!.detections += n;
  }
  const previousDetections = events.filter((e) => e.ts >= prevStart && e.ts < start).reduce((s, e) => s + detections(e), 0);
  return {
    start,
    end,
    events: inWeek.length,
    detections: inWeek.reduce((s, e) => s + detections(e), 0),
    previousDetections,
    byType,
    bySite: new Map([...bySite].sort((a, b) => b[1] - a[1])),
    byAction,
    daily,
  };
}

/** CSV of events (metadata only), newest first. */
export function toCsv(events: readonly GuardEvent[]): string {
  const header = ["timestamp", "site", "layer", "action", "level", ...DATA_TYPES].join(",");
  const rows = [...events]
    .sort((a, b) => b.ts - a.ts)
    .map((e) => [new Date(e.ts).toISOString(), e.site, e.layer, e.action, e.level, ...DATA_TYPES.map((t) => e.counts[t] ?? 0)].join(","));
  return [header, ...rows].join("\n") + "\n";
}

/** Storage keys of events to delete: older than the retention window, or beyond the cap. */
export function keysToPrune(entries: readonly (readonly [key: string, event: GuardEvent])[], now: number): string[] {
  const cutoff = now - RETENTION_DAYS * DAY;
  const sorted = [...entries].sort((a, b) => b[1].ts - a[1].ts);
  return sorted.filter(([, e], i) => e.ts < cutoff || i >= MAX_EVENTS).map(([k]) => k);
}

export function isGuardEvent(x: unknown): x is GuardEvent {
  const e = x as Partial<GuardEvent> | null;
  return !!e && e.v === 1 && typeof e.ts === "number" && typeof e.site === "string" && typeof e.counts === "object";
}
