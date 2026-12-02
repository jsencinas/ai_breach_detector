// Benchmark page (dev only). Runs each config in the offscreen document when
// chrome.offscreen exists, else in this page (Firefox, or ?host=page).
// Results are printed as JSON in #out for the driver script and shown in a table.
import { BENCH_MODELS } from "./models.ts";
import { runBench, type RunConfig, type RunResult } from "./runner.ts";
import { precision, recall, CATEGORIES, type Tally } from "./spans.ts";

interface ChromeLike {
  runtime: { getURL(p: string): string; sendMessage(m: unknown): Promise<unknown> };
  offscreen?: { createDocument(o: { url: string; reasons: string[]; justification: string }): Promise<void>; hasDocument?(): Promise<boolean> };
}
const chromeApi = (globalThis as unknown as { chrome?: ChromeLike; browser?: ChromeLike }).chrome ?? (globalThis as unknown as { browser?: ChromeLike }).browser;
const params = new URLSearchParams(location.search);
const usePage = params.get("host") === "page" || !chromeApi?.offscreen;
const base = chromeApi ? chromeApi.runtime.getURL("/") : new URL("./", location.href).href;

async function ensureOffscreen(): Promise<void> {
  const off = chromeApi!.offscreen!;
  if (off.hasDocument && (await off.hasDocument())) return;
  await off.createDocument({ url: "offscreen.html", reasons: ["WORKERS"], justification: "Run the on-device PII model benchmark." });
}

async function runOne(config: RunConfig): Promise<RunResult> {
  if (usePage) return runBench(base, config, "page");
  await ensureOffscreen();
  return (await chromeApi!.runtime.sendMessage({ target: "bench-offscreen", config })) as RunResult;
}

const fmt = (x: number | null): string => (x === null ? "–" : `${Math.round(x * 100)}%`);
function summarize(r: RunResult): string {
  if (r.error) return `${r.config.model}: ERROR ${r.error.split("\n")[0]}`;
  const all: Record<string, Tally> = {};
  for (const byCat of Object.values(r.quality)) for (const [c, t] of Object.entries(byCat)) {
    const a = (all[c] ??= { tp: 0, fn: 0, fp: 0 });
    a.tp += t.tp; a.fn += t.fn; a.fp += t.fp;
  }
  const q = CATEGORIES.map((c) => `${c} P${fmt(all[c] ? precision(all[c]) : null)} R${fmt(all[c] ? recall(all[c]) : null)}`).join(" · ");
  const l = Object.entries(r.latency).map(([k, v]) => `${k}(${v.tokens}t) p95 ${v.p95.toFixed(0)}ms`).join(", ");
  return `${r.config.model} [${r.config.device}, ${r.config.threads}t, ${r.host}] load ${r.loadMs.toFixed(0)}ms, first ${r.firstInferenceMs.toFixed(0)}ms, ${l}; ${q}; negatives flagged ${r.negatives.flagged}/${r.negatives.total}`;
}

const out = document.getElementById("out")!;
const log = document.getElementById("log")!;
const results: RunResult[] = [];

async function runAll(configs: RunConfig[]): Promise<void> {
  out.textContent = "";
  document.body.dataset["state"] = "running";
  for (const c of configs) {
    log.textContent += `running ${c.model} (${c.device}, ${c.threads} threads)…\n`;
    let r: RunResult;
    try {
      r = await runOne(c);
    } catch (e) {
      r = { config: c, error: String(e) } as RunResult;
    }
    results.push(r);
    log.textContent += summarize(r) + "\n";
  }
  out.textContent = JSON.stringify(results);
  document.body.dataset["state"] = "done";
}

const models = (params.get("models")?.split(",") ?? BENCH_MODELS.map((m) => m.id)).filter(Boolean);
const threads = Number(params.get("threads") ?? 1);
const device = (params.get("device") ?? "wasm") as RunConfig["device"];
const runs = Number(params.get("runs") ?? 20);
document.getElementById("run")!.addEventListener("click", () => void runAll(models.map((model) => ({ model, device, threads, runs }))));
if (params.get("auto") === "1") void runAll(models.map((model) => ({ model, device, threads, runs })));
