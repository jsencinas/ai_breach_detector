// chrome.storage.local access: settings and events. Data never leaves the browser.
// Each event is its own key ("ev:<ts>:<rand>") so tabs writing at the same time
// can't overwrite each other.
import { ext } from "./api.ts";
import { isGuardEvent, keysToPrune, type GuardEvent, type Mode } from "./events.ts";

const SETTINGS = "settings";
const EVENT_PREFIX = "ev:";

interface Settings {
  mode: Mode;
}
const DEFAULTS: Settings = { mode: "warn" };

const local = () => ext?.storage?.local;

export async function getSettings(): Promise<Settings> {
  const raw = (await local()?.get(SETTINGS))?.[SETTINGS] as Partial<Settings> | undefined;
  return { mode: raw?.mode === "monitor" ? "monitor" : DEFAULTS.mode };
}

export async function setMode(mode: Mode): Promise<void> {
  await local()?.set({ [SETTINGS]: { ...(await getSettings()), mode } });
}

export function onSettingsChange(cb: (s: Settings) => void): void {
  ext?.storage?.onChanged.addListener((changes, area) => {
    if (area === "local" && SETTINGS in changes) void getSettings().then(cb);
  });
}

export function onEventsChange(cb: () => void): void {
  ext?.storage?.onChanged.addListener((changes, area) => {
    if (area === "local" && Object.keys(changes).some((k) => k.startsWith(EVENT_PREFIX))) cb();
  });
}

export async function recordEvent(e: GuardEvent): Promise<void> {
  const key = `${EVENT_PREFIX}${e.ts}:${Math.random().toString(36).slice(2, 8)}`;
  await local()?.set({ [key]: e });
}

export async function loadEvents(): Promise<[string, GuardEvent][]> {
  const all = (await local()?.get(null)) ?? {};
  return Object.entries(all).filter((kv): kv is [string, GuardEvent] => kv[0].startsWith(EVENT_PREFIX) && isGuardEvent(kv[1]));
}

/** Applies retention (90 days, 5000 events). Returns the events that remain. */
export async function pruneAndLoad(now = Date.now()): Promise<GuardEvent[]> {
  const entries = await loadEvents();
  const drop = keysToPrune(entries, now);
  if (drop.length) await local()?.remove(drop);
  const dropped = new Set(drop);
  return entries.filter(([k]) => !dropped.has(k)).map(([, e]) => e);
}

export async function clearEvents(): Promise<void> {
  const keys = (await loadEvents()).map(([k]) => k);
  if (keys.length) await local()?.remove(keys);
}
