// Evaluation set integrity. If the generator changes, regenerate with
// `npm run eval:generate` and re-run the evaluations; never edit eval/dataset.jsonl by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateDataset } from "../src/eval/generate.ts";
import { gold, RULE_TYPES, type Doc } from "../src/eval/doc.ts";
import { matchDoc, collapse } from "../src/eval/score.ts";
import { validateRfc, validateCurp, validateClabe, GENERIC_RFCS } from "../src/engine/index.ts";

const docs = generateDataset();

test("generator is deterministic and matches the committed dataset", () => {
  assert.deepEqual(generateDataset(), docs);
  const committed = readFileSync(new URL("../eval/dataset.jsonl", import.meta.url), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Doc);
  assert.deepEqual(committed, docs, "eval/dataset.jsonl is stale: run npm run eval:generate");
});

test("size and balance: three languages, positives and negatives in each", () => {
  assert.ok(docs.length >= 700);
  for (const lang of ["es", "en", "mixed"] as const) {
    const ds = docs.filter((d) => d.lang === lang);
    assert.ok(ds.filter((d) => d.kind.startsWith("negative")).length >= 50, lang);
    for (const t of RULE_TYPES) assert.ok(ds.flatMap(gold).filter((s) => s.type === t).length >= 100, `${lang} ${t}`);
  }
});

test("spans are inside the text and gold spans don't overlap", () => {
  for (const d of docs) {
    const g = gold(d).sort((a, b) => a.start - b.start);
    for (const s of d.spans) assert.ok(s.start >= 0 && s.end <= d.text.length && s.start < s.end, d.id);
    for (let i = 1; i < g.length; i++) assert.ok(g[i]!.start >= g[i - 1]!.end, `${d.id} overlap`);
  }
});

test("gold IDs validate exactly as labelled (typos fail the checksum, others pass)", () => {
  for (const d of docs)
    for (const s of gold(d)) {
      const v = d.text.slice(s.start, s.end);
      const typo = s.variant === "typo";
      if (s.type === "RFC") {
        const r = validateRfc(v);
        assert.ok(r.formatValid && r.checksumValid !== typo && !r.generic, `${d.id} ${v}`);
        assert.equal(r.kind === "company", s.variant === "company" || (typo && v.length === 12), `${d.id} ${v}`);
      } else if (s.type === "CURP") {
        const r = validateCurp(v);
        assert.ok(r.formatValid && r.checksumValid !== typo, `${d.id} ${v}`);
      } else if (s.type === "CLABE") {
        const r = validateClabe(v);
        assert.ok(r.formatValid && r.bankKnown && r.checksumValid !== typo, `${d.id} ${v}`);
      }
    }
});

test("decoys are not personal data in disguise", () => {
  for (const d of docs)
    for (const s of d.spans.filter((x) => x.type === "DECOY")) {
      const v = d.text.slice(s.start, s.end);
      if (s.decoy === "generic-rfc") assert.ok(GENERIC_RFCS.has(v));
      if (s.decoy === "order-number-checksum-valid") assert.ok(validateClabe(v).checksumValid);
    }
});

test("emails use reserved example domains only", () => {
  for (const d of docs) for (const s of gold(d).filter((x) => x.type === "EMAIL")) assert.match(d.text.slice(s.start, s.end), /@(correo\.)?example\.(com|org|net)$/);
});

test("scoring: half-overlap hits, misses, collapsed false positives with their source", () => {
  const doc: Doc = {
    id: "t", lang: "es", kind: "payroll",
    text: "Ana Ruiz, pedido 123456789012345678, 72,907.50",
    spans: [{ type: "PERSON", start: 0, end: 8 }, { type: "DECOY", start: 17, end: 35, decoy: "order-number" }],
  };
  const m = matchDoc(doc, [
    { type: "PERSON", start: 0, end: 4 },
    { type: "CLABE", start: 17, end: 35 },
    { type: "PHONE", start: 37, end: 39 }, { type: "PHONE", start: 40, end: 43 }, { type: "PHONE", start: 44, end: 46 },
  ], ["PERSON", "CLABE", "PHONE"]);
  assert.equal(m.found.length, 1);
  assert.deepEqual(m.falsePositives.map((f) => [f.pred.type, f.decoy]), [["CLABE", "order-number"], ["PHONE", "unexplained"]]);
  assert.deepEqual(collapse([{ type: "X", start: 0, end: 2 }, { type: "X", start: 3, end: 5 }, { type: "X", start: 9, end: 10 }], "ab,cd abc e"), [
    { type: "X", start: 0, end: 5 },
    { type: "X", start: 9, end: 10 },
  ]);
});
