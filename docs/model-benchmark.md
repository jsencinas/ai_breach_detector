# On-device model feasibility benchmark (phase 4, step 1)

Date: 2026-12-02. Goal: decide whether an on-device PII model is light and good
enough to ship as an optional language pack, *before* fine-tuning anything.
All text is synthetic (`src/bench/corpus.ts`); nothing left the browser.

## Candidates

| Id | Source (pinned) | Base | Langs | License | ONNX file | Tokenizer |
|---|---|---|---|---|---|---|
| `alf-pii-nano` | `AtomicoLabs/ALF-pii-nano` @a223ecf, converted by us (`scripts/models/convert_alf.py`), dynamic int8 | DeBERTa-v3-xsmall | EN, ES | MIT | 87 MB | 8.3 MB |
| `nym-small-int8` | `Wismut/nym-pii-multilingual-small` @4348999, `int8/` | mmBERT-small | 22 incl. ES | MIT | 139 MB | 12.4 MB |
| `nym-small-edge-int8` | same, `edge-int8/` | mmBERT-small | 22 incl. ES | MIT | 108 MB | 12.4 MB |

Larger multilingual options (XLM-R / mDeBERTa base: Bastion, piiranha, multilang-pii-ner)
are 280–320 MB quantized and were ruled out on size before measuring.

Conversion check (ALF): fp32 ONNX matches PyTorch exactly at 4, 32 and 242 tokens;
dynamic int8 agrees with PyTorch on 95–100% of token labels.

**License caveat:** nym's training data includes ai4privacy (see CLAUDE.md: check
the license before commercial use). ALF's model card should be checked the same way.

## Method

- **Build:** `npm run build:bench` → `dist/bench/` (dev-only extension; its own manifest
  with `offscreen` + `'wasm-unsafe-eval'`; the shipped manifest is unchanged).
  Transformers.js 4.3.2, ONNX Runtime Web 1.31 (asyncify WASM, 26 MB, bundled; no CDN).
- **Chrome:** Playwright Chromium (build 1248), headless, inference in the **offscreen
  document**. Cross-origin isolation is on (manifest COOP/COEP) so 4-thread WASM works.
- **Firefox:** stock Firefox 160 via WebDriver BiDi, page served on localhost, inference
  in the page (same engine as the Firefox background page; not the extension context).
- **Machine:** i7-12700H (14 cores / 20 threads), 32 GB, Linux. This is a **high-end
  laptop**. "Low-end proxy" = browser pinned to 2 cores with `taskset`, 1 WASM thread.
  It limits cores only, not clock speed or RAM: a real low-end machine will be slower.
- **Latency:** short (≈17 tokens), medium (≈93), long (512, the single-pass cap; the
  product would chunk longer text). 20 timed runs after a warm-up; p95 reported.
  Time includes tokenizing, inference and mapping tokens back to text.
- **Memory:** RSS of the browser's processes sampled every 200 ms: the extension
  process peak and the total increase over the idle bench page.
- **Quality:** 32 labelled synthetic sentences (ES, EN, mixed; 8 with no personal data).
  Entity-level: a prediction counts if same category and covers ≥ 50% of the gold span.
  This is a **small smoke set** to compare candidates, not the evaluation CLAUDE.md
  requires before trusting a detector.

## Results

### Speed and memory, Chrome (offscreen document, WASM)

| Model | Threads | Load | short p95 | medium p95 | long p95 (512 tok) | Ext. process RSS: idle → loaded (peak) |
|---|---|---|---|---|---|---|
| alf-pii-nano | 1 | 2.7 s | 48 ms | 190 ms | 1.39 s | 214 → 503 MB (658) |
| alf-pii-nano | 4 | 2.7 s | 36 ms | 74 ms | 0.46 s | (667) |
| alf-pii-nano | 1, 2-core proxy | 4.8 s | 175 ms | 376 ms | 1.40 s | (660) |
| nym-small-int8 | 1 | 3.3 s | 60 ms | 347 ms | 2.07 s | 216 → 507 MB (649) |
| nym-small-int8 | 4 | 3.3 s | 30 ms | 112 ms | 0.61 s | (866) |
| nym-small-int8 | 1, 2-core proxy | 5.8 s | 273 ms | 326 ms | 1.92 s | (639) |
| nym-small-edge-int8 | 1 | 2.9 s | 41 ms | 227 ms | 1.50 s | 213 → 537 MB (707) |
| nym-small-edge-int8 | 4 | 3.0 s | 25 ms | 81 ms | 0.43 s | (722) |
| nym-small-edge-int8 | 1, 2-core proxy | 5.4 s | 136 ms | 366 ms | 1.39 s | (705) |

Memory stays flat while the model runs (≈ +300 MB over an idle extension page);
the peak is a short spike when the model is released at the end of a run.

**WebGPU:** this headless Chromium has no GPU and fell back to a software adapter:
first inference ≈ 3 s, 512 tokens ≈ 12 s, +1.2 GB. That is not a WebGPU result;
WebGPU on a real GPU is **untested**. WASM is the baseline and must stay the fallback.

### Speed and memory, Firefox 160 (page, WASM, 1 thread; no cross-origin isolation)

| Model | Load | short p95 | medium p95 | long p95 (512 tok) | Browser RSS increase |
|---|---|---|---|---|---|
| alf-pii-nano | 2.2 s | 55 ms | 223 ms | 1.51 s | +639 MB |
| nym-small-int8 | 2.5 s | 59 ms | 371 ms | 2.18 s | +595 MB |
| nym-small-edge-int8 | 2.2 s | 44 ms | 240 ms | 1.55 s | +665 MB |
| nym-small-edge-int8, 2-core proxy | 3.4 s | 47 ms | 271 ms | 1.81 s | +786 MB |

### Quality (smoke set, Chrome; Firefox gave the same detections for nym-edge)

> **Update:** the full evaluation set (720 documents) is now in `eval/`; its results in
> `eval/results/model.md` supersede this smoke set and confirm the ranking.

Precision / recall per category, all languages:

| Model | PERSON | ADDRESS | ORG | EMAIL | PHONE | No-PII sentences flagged |
|---|---|---|---|---|---|---|
| alf-pii-nano | 70% / 100% | 62% / 83% | 80% / 44% | 100% / 100% | 100% / 40% | 2 / 8 |
| nym-small-int8 | 100% / 100% | 71% / 83% | 100% / 89% | 100% / 100% | 100% / 100% | 0 / 8 |
| nym-small-edge-int8 | 100% / 100% | 83% / 83% | 100% / 89% | 100% / 100% | 100% / 100% | 0 / 8 |

Spanish is the weakest language for every model (ALF found no Spanish organization;
nym missed one of four). With 32 sentences, one sentence moves a cell by 10–50 points:
treat these as a ranking, not as accuracy figures.

## Conclusion

**Feasible as an opt-in pack, not as a default.** The leading candidate is
**`nym-small-edge-int8`**: best quality on the smoke set, no false positives on ordinary
text, Spanish + English + mixed in one model, 108 MB model + 12 MB tokenizer
(≈ 120 MB download). Short prompts take < 50 ms, a full 512-token pass 0.4–1.5 s.

The cost is **memory**: ≈ +300 MB steady in Chrome (spikes to ≈ 700 MB) and
+600–800 MB in Firefox. That rules out turning it on by default and argues for:

- Offering the pack only when `navigator.deviceMemory` ≥ 8 (warn at 4), and unloading
  the model after a few idle minutes.
- Running it after the rules, with a timeout, as CLAUDE.md already requires.

ALF-pii-nano is smaller (95 MB) but clearly worse here, especially in Spanish.

### Open before committing to nym

1. **License:** nym is MIT, but it was trained partly on ai4privacy data, whose license
   (`other`, some mirrors CC BY-NC) must be checked before commercial use.
2. **Evaluation:** build the real labelled set (hundreds of samples, realistic documents)
   that CLAUDE.md requires; this smoke set only ranks candidates.
3. **Memory reduction:** try ORT session options (disable the CPU memory arena),
   freeing the fetched model buffer after session creation, and smaller chunks.
4. **Long text:** chunk input over 512 tokens (with overlap) instead of truncating.
5. **Real low-end hardware, real WebGPU, and the Firefox extension context**
   (background page) are still unmeasured.
6. **Fine-tuning** may not be needed for names/orgs/addresses; decide after step 2.
