// The live-demo payroll sheet (demo/nomina-demo.txt): invented people, valid check digits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { demoSheet } from "../scripts/demo/generate.ts";
import { detect, assessRisk, maskText, validateRfc, validateCurp, validateClabe } from "../src/engine/index.ts";

const text = readFileSync(new URL("../demo/nomina-demo.txt", import.meta.url), "utf8");

test("demo sheet matches its generator (run `node scripts/demo/generate.ts` after changing it)", () => {
  assert.equal(text, demoSheet());
});

test("every ID in the demo sheet has valid check digits", () => {
  const rows = text.split("\n").filter((l) => l.split("\t").length === 8).slice(1);
  assert.equal(rows.length, 5);
  for (const r of rows) {
    const [, , rfc, curp, clabe] = r.split("\t") as [string, string, string, string, string];
    assert.ok(validateRfc(rfc).checksumValid, rfc);
    assert.ok(validateCurp(curp).checksumValid, curp);
    assert.ok(validateClabe(clabe).checksumValid && validateClabe(clabe).bankKnown, clabe);
  }
});

test("the extension catches all 15 IDs, rates the sheet high risk and masks them all", () => {
  const fs = detect(text);
  assert.equal(fs.length, 15);
  assert.equal(assessRisk(fs).level, "high");
  const masked = maskText(text, fs);
  assert.match(masked, /\[RFC_5\]\t\[CURP_5\]\t\[CLABE_5\]/);
  assert.doesNotMatch(masked, /\d{18}/);
});
