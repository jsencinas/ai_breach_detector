// Benchmark helpers (src/bench/spans.ts) and corpus sanity. Synthetic data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { alignPieces, cleanPiece, mergeSpans, goldSpans, tally, matches, percentile, type Span } from "../src/bench/spans.ts";
import { QUALITY, LATENCY } from "../src/bench/corpus.ts";
import { BENCH_MODELS, stripBio } from "../src/bench/models.ts";
import { detect } from "../src/engine/index.ts";

test("cleanPiece strips SentencePiece/BPE markers", () => {
  assert.equal(cleanPiece("▁Torres"), "Torres");
  assert.equal(cleanPiece("Ġcorreo"), "correo");
  assert.equal(cleanPiece("##ez"), "ez");
  assert.equal(cleanPiece("[CLS]".replace(/.*/, "")), "");
});

test("alignPieces places pieces left to right and skips what it can't place", () => {
  const text = "Soy Mariana Torres.";
  const r = alignPieces(text, ["", "▁Soy", "▁Mari", "ana", "▁Torres", ".", "<byte>", ""]);
  assert.deepEqual(r, [null, [0, 3], [4, 8], [8, 11], [12, 18], [18, 19], null, null]);
});

test("alignPieces never jumps far ahead for an unplaceable piece", () => {
  const text = "ab cd ef gh ij kl mn op qr st uv wx Ana";
  assert.equal(alignPieces(text, ["Ana"])[0], null);
});

test("mergeSpans joins same-category tokens separated by whitespace only", () => {
  const text = "Mariana Torres, Calle Fresno 214";
  const toks: Span[] = [
    { cat: "PERSON", start: 0, end: 7 },
    { cat: "PERSON", start: 8, end: 14 },
    { cat: "ADDRESS", start: 16, end: 21 },
    { cat: "ADDRESS", start: 22, end: 28 },
    { cat: "ADDRESS", start: 29, end: 32 },
  ];
  assert.deepEqual(mergeSpans(text, toks), [
    { cat: "PERSON", start: 0, end: 14 },
    { cat: "ADDRESS", start: 16, end: 32 },
  ]);
});

test("mergeSpans joins address parts across commas, but not names", () => {
  const text = "Ana Ruiz, Luis Paz en Calle Nogal 88, Monterrey";
  const toks: Span[] = [
    { cat: "PERSON", start: 0, end: 8 },
    { cat: "PERSON", start: 10, end: 18 },
    { cat: "ADDRESS", start: 22, end: 36 },
    { cat: "ADDRESS", start: 38, end: 47 },
  ];
  assert.deepEqual(mergeSpans(text, toks).map((s) => text.slice(s.start, s.end)), ["Ana Ruiz", "Luis Paz", "Calle Nogal 88, Monterrey"]);
});

test("scoring: half-overlap match, misses and false positives", () => {
  const text = "Hola Mariana Torres Ruiz, soy de Acme.";
  const gold = goldSpans(text, [{ cat: "PERSON", text: "Mariana Torres Ruiz" }]);
  const partial: Span = { cat: "PERSON", start: 5, end: 19 }; // "Mariana Torres"
  assert.ok(matches(partial, gold[0]!));
  assert.ok(!matches({ cat: "ORG", start: 5, end: 24 }, gold[0]!));
  const t = tally([partial, { cat: "ORG", start: 33, end: 37 }, { cat: "OTHER", start: 0, end: 4 }], gold);
  assert.deepEqual(t.get("PERSON"), { tp: 1, fn: 0, fp: 0 });
  assert.deepEqual(t.get("ORG"), { tp: 0, fn: 0, fp: 1 });
  const miss = tally([], gold);
  assert.deepEqual(miss.get("PERSON"), { tp: 0, fn: 1, fp: 0 });
});

test("percentile (nearest rank)", () => {
  assert.equal(percentile([5, 1, 3, 2, 4], 50), 3);
  assert.equal(percentile(Array.from({ length: 20 }, (_, i) => i + 1), 95), 19);
});

test("corpus: gold entities exist, every language has positives and negatives", () => {
  for (const s of QUALITY) goldSpans(s.text, s.gold); // throws if missing
  for (const lang of ["es", "en", "mixed"] as const) {
    assert.ok(QUALITY.some((s) => s.lang === lang && s.gold.length));
    assert.ok(QUALITY.some((s) => s.lang === lang && !s.gold.length));
  }
  assert.ok(LATENCY.short.length < LATENCY.medium.length && LATENCY.medium.length < LATENCY.long.length);
});

test("corpus has no valid RFC/CURP/CLABE (that's the rule engine's job, not the model's)", () => {
  for (const text of [...QUALITY.map((s) => s.text), ...Object.values(LATENCY)]) {
    assert.deepEqual(detect(text).filter((f) => f.checksumValid), [], text);
  }
});

test("model label maps", () => {
  assert.equal(stripBio("B-PERSON"), "PERSON");
  const nym = BENCH_MODELS.find((m) => m.id === "nym-small-int8")!;
  assert.equal(nym.category("SURNAME"), "PERSON");
  assert.equal(nym.category("CVV"), "OTHER");
});
