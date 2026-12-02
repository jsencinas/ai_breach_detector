// Loads one model with Transformers.js and measures it. Runs in the inference
// host: the Chrome offscreen document, or the page itself where there is no
// offscreen API (Firefox). Never sends anything over the network: models and
// the ONNX runtime are loaded from the extension's own files.
import { env, AutoTokenizer, AutoModelForTokenClassification, type PreTrainedTokenizer, type PreTrainedModel, type Tensor } from "@huggingface/transformers";
import { BENCH_MODELS, stripBio, type BenchModel } from "./models.ts";
import { alignPieces, mergeSpans, goldSpans, tally, percentile, type Category, type Span, type Tally } from "./spans.ts";
import { QUALITY, LATENCY, type Lang } from "./corpus.ts";

export interface RunConfig {
  readonly model: string;
  readonly device: "wasm" | "webgpu";
  readonly threads: number;
  readonly runs: number;
}

export interface RunResult {
  readonly config: RunConfig;
  readonly host: string;
  readonly crossOriginIsolated: boolean;
  readonly hardwareConcurrency: number;
  readonly deviceMemory: number | null;
  readonly loadMs: number;
  readonly firstInferenceMs: number;
  readonly latency: Record<string, { tokens: number; truncated: boolean; p50: number; p95: number; max: number }>;
  readonly quality: Record<Lang, Record<Category, Tally>>;
  readonly negatives: { total: number; flagged: number };
  readonly jsHeapMB: number | null;
  /** Wall-clock (epoch ms) end of each phase, to line up with external memory samples. */
  readonly marks: Record<string, number>;
  readonly error?: string;
}

function configure(base: string, cfg: RunConfig): void {
  env.allowRemoteModels = false; // principle 1: nothing fetched from the network here
  env.allowLocalModels = true;
  // An http(s) URL would count as "remote" (and is disabled above), so plain pages
  // (Firefox run on localhost) use a same-origin path; extension pages use their URL.
  env.localModelPath = /^https?:/.test(base) ? new URL("models/", base).pathname : `${base}models/`;
  env.useBrowserCache = false;
  env.useWasmCache = false;
  const wasm = env.backends.onnx.wasm!;
  wasm.wasmPaths = { mjs: `${base}ort/ort-wasm-simd-threaded.asyncify.mjs`, wasm: `${base}ort/ort-wasm-simd-threaded.asyncify.wasm` };
  wasm.numThreads = cfg.threads;
}

class Predictor {
  private readonly pieces = new Map<number, string>();
  private readonly spec: BenchModel;
  private readonly tokenizer: PreTrainedTokenizer;
  private readonly model: PreTrainedModel;
  constructor(spec: BenchModel, tokenizer: PreTrainedTokenizer, model: PreTrainedModel) {
    this.spec = spec;
    this.tokenizer = tokenizer;
    this.model = model;
  }

  private piece(id: number): string {
    let p = this.pieces.get(id);
    if (p === undefined) this.pieces.set(id, (p = this.tokenizer.decode([id], { skip_special_tokens: true })));
    return p;
  }

  /** Returns merged entity spans plus the token count. */
  async predict(text: string): Promise<{ spans: Span[]; tokens: number; truncated: boolean }> {
    const enc = this.tokenizer(text, { truncation: true, max_length: this.spec.maxTokens });
    const full = this.tokenizer(text).input_ids.dims.at(-1)!;
    const out = (await this.model(enc)) as { logits: Tensor };
    const [, seq, n] = out.logits.dims as [number, number, number];
    const logits = out.logits.data as Float32Array;
    const ids = (enc.input_ids.tolist() as bigint[][])[0]!.map(Number);
    const id2label = (this.model.config as unknown as { id2label: Record<string, string> }).id2label;
    const labels: string[] = [];
    for (let t = 0; t < seq; t++) {
      let best = 0;
      for (let k = 1; k < n; k++) if (logits[t * n + k]! > logits[t * n + best]!) best = k;
      labels.push(stripBio(id2label[String(best)] ?? "O"));
    }
    const places = alignPieces(text, ids.map((id) => this.piece(id)));
    const tokenSpans: Span[] = [];
    places.forEach((pl, t) => {
      if (!pl || labels[t] === "O") return;
      tokenSpans.push({ cat: this.spec.category(labels[t]!), start: pl[0], end: pl[1] });
    });
    return { spans: mergeSpans(text, tokenSpans), tokens: seq, truncated: full > seq };
  }
}

export async function runBench(base: string, cfg: RunConfig, host: string): Promise<RunResult> {
  const spec = BENCH_MODELS.find((m) => m.id === cfg.model);
  if (!spec) throw new Error(`unknown model ${cfg.model}`);
  configure(base, cfg);

  const marks: Record<string, number> = { start: Date.now() };
  const t0 = performance.now();
  const tokenizer = await AutoTokenizer.from_pretrained(spec.id);
  const model = await AutoModelForTokenClassification.from_pretrained(spec.id, { dtype: "q8", device: cfg.device });
  const loadMs = performance.now() - t0;
  marks["loaded"] = Date.now();
  const p = new Predictor(spec, tokenizer, model);

  const t1 = performance.now();
  await p.predict(LATENCY.short);
  const firstInferenceMs = performance.now() - t1;
  marks["first"] = Date.now();

  const latency: RunResult["latency"] = {};
  for (const [size, text] of Object.entries(LATENCY)) {
    await p.predict(text); // warm-up for this length
    const times: number[] = [];
    let info = { tokens: 0, truncated: false };
    for (let i = 0; i < cfg.runs; i++) {
      const s = performance.now();
      const r = await p.predict(text);
      times.push(performance.now() - s);
      info = { tokens: r.tokens, truncated: r.truncated };
    }
    marks[`latency-${size}`] = Date.now();
    latency[size] = { ...info, p50: percentile(times, 50), p95: percentile(times, 95), max: Math.max(...times) };
  }

  const quality = { es: new Map(), en: new Map(), mixed: new Map() } as Record<Lang, Map<Category, Tally>>;
  let negatives = 0;
  let flagged = 0;
  for (const s of QUALITY) {
    const { spans } = await p.predict(s.text);
    const scored = spans.filter((x) => x.cat !== "OTHER");
    tally(scored, goldSpans(s.text, s.gold), quality[s.lang]);
    if (!s.gold.length) {
      negatives++;
      if (scored.length) flagged++;
    }
  }
  marks["quality"] = Date.now();
  await model.dispose();

  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    config: cfg,
    host,
    crossOriginIsolated: globalThis.crossOriginIsolated === true,
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemory: nav.deviceMemory ?? null,
    loadMs,
    firstInferenceMs,
    latency,
    quality: Object.fromEntries(Object.entries(quality).map(([l, m]) => [l, Object.fromEntries(m)])) as RunResult["quality"],
    negatives: { total: negatives, flagged },
    jsHeapMB: mem ? mem.usedJSHeapSize / 1e6 : null,
    marks,
  };
}
