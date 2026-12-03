// Evaluates the on-device model candidates (layer 3) on eval/dataset.jsonl, in Node
// with Transformers.js + onnxruntime-node and the same ONNX files the browser bench uses
// (.models/, gitignored). Text longer than one pass is split on line breaks.
// Usage: node scripts/eval/model.ts [modelId ...]   -> eval/results/model.md
import { writeFile } from "node:fs/promises";
import { env, AutoTokenizer, AutoModelForTokenClassification, type Tensor } from "@huggingface/transformers";
import { BENCH_MODELS, stripBio } from "../../src/bench/models.ts";
import { alignPieces, mergeSpans, type Span as BenchSpan } from "../../src/bench/spans.ts";
import { MODEL_TYPES, RULE_TYPES, type Doc, type Lang } from "../../src/eval/doc.ts";
import { matchDoc, bump, prec, rec, pct, newTally, collapse, type Pred, type Tally } from "../../src/eval/score.ts";
import { loadDataset } from "./load.ts";

env.allowRemoteModels = false;
env.localModelPath = new URL("../../.models/", import.meta.url).pathname;

const MAX_TOKENS = 512;

/** Generic plausibility checks a product would apply to model output (not fitted to this set). */
function sane(p: Pred, text: string): boolean {
  const v = text.slice(p.start, p.end);
  if (p.type === "ADDRESS") return /\p{L}{2,}/u.test(v);
  if (p.type === "PHONE") return (v.match(/\d/g) ?? []).length >= 7;
  return true;
}
const docs = await loadDataset();
const ids = process.argv.slice(2).length ? process.argv.slice(2) : BENCH_MODELS.map((m) => m.id);
const LANGS: Lang[] = ["es", "en", "mixed"];
const out: string[] = [];
const line = (s = ""): void => void out.push(s);

for (const id of ids) {
  const spec = BENCH_MODELS.find((m) => m.id === id);
  if (!spec) throw new Error(`unknown model ${id}`);
  const tok = await AutoTokenizer.from_pretrained(id);
  const model = await AutoModelForTokenClassification.from_pretrained(id, { dtype: "q8" });
  const id2label = (model.config as unknown as { id2label: Record<string, string> }).id2label;
  const pieceCache = new Map<number, string>();
  const piece = (t: number): string => pieceCache.get(t) ?? (pieceCache.set(t, tok.decode([t], { skip_special_tokens: true })), pieceCache.get(t)!);

  async function predictChunk(text: string, offset: number): Promise<BenchSpan[]> {
    const enc = tok(text, { truncation: true, max_length: MAX_TOKENS });
    const logits = ((await model(enc)) as { logits: Tensor }).logits;
    const [, seq, n] = logits.dims as [number, number, number];
    const data = logits.data as Float32Array;
    const tokIds = (enc.input_ids.tolist() as bigint[][])[0]!.map(Number);
    const places = alignPieces(text, tokIds.map(piece));
    const spans: BenchSpan[] = [];
    for (let t = 0; t < seq; t++) {
      let best = 0;
      for (let k = 1; k < n; k++) if (data[t * n + k]! > data[t * n + best]!) best = k;
      const label = stripBio(id2label[String(best)] ?? "O");
      const pl = places[t];
      if (label !== "O" && pl) spans.push({ cat: spec!.category(label), start: pl[0] + offset, end: pl[1] + offset });
    }
    return spans;
  }

  /** Splits on line breaks so no pass exceeds the model's window. */
  async function predict(text: string): Promise<BenchSpan[]> {
    const lines = text.split(/(?<=\n)/);
    const spans: BenchSpan[] = [];
    let chunk = "", start = 0, pos = 0;
    for (const l of lines) {
      if (chunk && tok(chunk + l).input_ids.dims.at(-1)! > MAX_TOKENS - 8) {
        spans.push(...(await predictChunk(chunk, start)));
        chunk = "";
        start = pos;
      }
      chunk += l;
      pos += l.length;
    }
    if (chunk) spans.push(...(await predictChunk(chunk, start)));
    return mergeSpans(text, spans);
  }

  let ms = 0;
  const predictions = new Map<string, BenchSpan[]>();
  for (const d of docs as Doc[]) {
    const t0 = performance.now();
    predictions.set(d.id, await predict(d.text));
    ms += performance.now() - t0;
  }
  await model.dispose();
  line(`### ${id}`);
  line();
  line(`Source: ${spec.source}. ${docs.length} documents in ${(ms / 1000).toFixed(1)} s (Node, native ONNX Runtime; browser timings are in docs/model-benchmark.md).`);
  line();
  for (const filtered of [false, true]) {
  const byTypeLang = new Map<string, Tally>();
  const fpSources = new Map<string, number>();
  let negDocs = 0, negFlagged = 0, idSpans = 0, idSpansTagged = 0;
  for (const d of docs as Doc[]) {
    const spans = predictions.get(d.id)!;
    const preds: Pred[] = collapse(spans.filter((s) => s.cat !== "OTHER").map((s) => ({ type: s.cat, start: s.start, end: s.end })), d.text)
      .filter((p) => !filtered || sane(p, d.text));
    const m = matchDoc(d, preds, MODEL_TYPES);
    for (const g of m.found) for (const k of [d.lang, "all"]) bump(byTypeLang, `${g.type}|${k}`, (t) => t.tp++);
    for (const g of m.missed) for (const k of [d.lang, "all"]) bump(byTypeLang, `${g.type}|${k}`, (t) => t.fn++);
    for (const fp of m.falsePositives) {
      for (const k of [d.lang, "all"]) bump(byTypeLang, `${fp.pred.type}|${k}`, (t) => t.fp++);
      const key = `${fp.pred.type} ← ${fp.decoy}`;
      fpSources.set(key, (fpSources.get(key) ?? 0) + 1);
    }
    if (d.kind === "negative-plain" || d.kind === "negative-numeric" || d.kind === "negative-card") {
      negDocs++;
      if (preds.length) negFlagged++;
    }
    // Does the model also tag the RFC/CURP/CLABE spans (with any label)? Informational.
    for (const g of d.spans.filter((s) => RULE_TYPES.includes(s.type as never))) {
      idSpans++;
      if (spans.some((s) => s.start < g.end && g.start < s.end)) idSpansTagged++;
    }
  }
  line(filtered ? "**With sanity filters** (address spans must contain a word; phone spans need ≥ 7 digits):" : "**Raw model output:**");
  line();
  line(`| Type | ${LANGS.join(" | ")} | all | TP / FN / FP (all) |`);
  line(`|---|${LANGS.map(() => "---|").join("")}---|---|`);
  for (const t of MODEL_TYPES) {
    const cell = (k: string): string => {
      const x = byTypeLang.get(`${t}|${k}`) ?? newTally();
      return `${pct(prec(x))} / ${pct(rec(x))}`;
    };
    const a = byTypeLang.get(`${t}|all`) ?? newTally();
    line(`| ${t} | ${LANGS.map(cell).join(" | ")} | **${cell("all")}** | ${a.tp} / ${a.fn} / ${a.fp} |`);
  }
  line();
  line(`- Documents with no personal data where the model flagged something: ${negFlagged}/${negDocs} (${pct(negFlagged / negDocs)}).`);
  line(`- RFC/CURP/CLABE/card spans the model also tagged (any label): ${idSpansTagged}/${idSpans} (${pct(idSpansTagged / idSpans)}). The rules stay authoritative for these.`);
  line(`- Top false-positive sources: ${[...fpSources].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${k} (${n})`).join(", ") || "none"}.`);
  line();
  }
  console.error(`done ${id}`);
}

const md = `# Model evaluation (layer 3 candidates)\n\nDataset: \`eval/dataset.jsonl\` (${docs.length} synthetic documents). Generated by \`node scripts/eval/model.ts\`.\nPrecision / recall, entity level: a prediction counts if it has the same type and covers at least half of the labelled span.\n\n${out.join("\n")}`;
await writeFile(new URL("../../eval/results/model.md", import.meta.url), md);
console.log(md);
