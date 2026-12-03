// Test vectors from CLAUDE.md ("Test vectors"). All public or invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { validateClabe, validateCurp, validateRfc, validateCard, luhnValid, BANXICO_INSTITUTIONS, BANXICO_BANK_CODES } from "../src/engine/index.ts";

test("CLABE vectors", () => {
  const ok = validateClabe("002010077777777771");
  assert.equal(ok.formatValid, true);
  assert.equal(ok.checksumValid, true);
  assert.equal(ok.bankCode, "002");
  assert.equal(ok.bankKnown, true);

  assert.equal(validateClabe("002010077777777772").checksumValid, false);
  assert.equal(validateClabe("123456789012345678").checksumValid, false);
});

test("CLABE format checks", () => {
  assert.equal(validateClabe("00201007777777777").formatValid, false); // 17 digits
  assert.equal(validateClabe("0020100777777777710").formatValid, false); // 19 digits
  assert.equal(validateClabe("00201007777777777A").formatValid, false);
  assert.equal(validateClabe("002 010 07777777777 1").checksumValid, true); // grouped
});

test("Banxico list: 3-digit bank codes are unique", () => {
  assert.equal(BANXICO_BANK_CODES.size, BANXICO_INSTITUTIONS.length);
  assert.equal(BANXICO_BANK_CODES.has("012"), true); // BBVA MEXICO (40012)
  assert.equal(BANXICO_BANK_CODES.has("999"), false);
});

test("CURP vectors", () => {
  const ok = validateCurp("HEGG560427MVZRRL04");
  assert.equal(ok.formatValid, true);
  assert.equal(ok.checksumValid, true);

  const bad = validateCurp("HEGG560427MVZRRL05");
  assert.equal(bad.formatValid, true, "a failed checksum must not reject the format");
  assert.equal(bad.checksumValid, false);
});

test("CURP structure checks", () => {
  assert.equal(validateCurp("HEGG561327MVZRRL04").formatValid, false); // month 13
  assert.equal(validateCurp("HEGG560230MVZRRL04").formatValid, false); // Feb 30
  assert.equal(validateCurp("HEGG560427MQQRRL04").formatValid, false); // state QQ
  assert.equal(validateCurp("HEGG560427ZVZRRL04").formatValid, false); // sex Z
  assert.equal(validateCurp("HEGG560427MVZRRL0").formatValid, false); // 17 chars
  assert.equal(validateCurp("hegg560427mvzrrl04").checksumValid, true); // lowercase input
});

test("RFC vectors", () => {
  for (const v of ["GODE561231GR8", "SAT970701NN3", "IMS421231I45", "BBA830831LJ2", "XEXX010101000"]) {
    const r = validateRfc(v);
    assert.equal(r.formatValid, true, `${v} format`);
    assert.equal(r.checksumValid, true, `${v} checksum`);
  }
  assert.equal(validateRfc("GODE561231GR8").kind, "person");
  assert.equal(validateRfc("SAT970701NN3").kind, "company");
  assert.equal(validateRfc("GODE561231GR9").checksumValid, false);
});

test("RFC generic codes are special-cased", () => {
  const national = validateRfc("XAXX010101000");
  assert.equal(national.generic, true);
  assert.equal(national.checksumValid, true, "special case: accepted despite failing mod 11");
  assert.equal(validateRfc("XEXX010101000").generic, true);
  assert.equal(validateRfc("GODE561231GR8").generic, false);
});

test("RFC structure checks", () => {
  assert.equal(validateRfc("GODE561331GR8").formatValid, false); // month 13
  assert.equal(validateRfc("GODE560231GR8").formatValid, false); // Feb 31
  assert.equal(validateRfc("GO1E561231GR8").formatValid, false);
  assert.equal(validateRfc("GODE561231GR").formatValid, false);
});

test("Card vectors: public test numbers from payment processors' docs", () => {
  const cases: [string, string][] = [
    ["4111111111111111", "visa"],
    ["4242424242424242", "visa"],
    ["5555555555554444", "mastercard"],
    ["2223003122003222", "mastercard"], // 2-series
    ["378282246310005", "amex"],
    ["6011111111111117", "discover"],
    ["3566002020360505", "jcb"],
    ["30569309025904", "diners"],
    ["6200000000000005", "unionpay"],
  ];
  for (const [n, network] of cases) assert.deepEqual(validateCard(n), { formatValid: true, luhnValid: true, network }, n);
  assert.equal(validateCard("4111 1111 1111 1111").luhnValid, true); // grouped
  assert.equal(validateCard("4111111111111112").luhnValid, false); // altered check digit
});

test("Card: Luhn and prefix rules", () => {
  assert.equal(luhnValid("79927398713"), true); // the classic Luhn example
  assert.equal(luhnValid("79927398710"), false);
  assert.equal(validateCard("9111111111111110").network, null); // passes Luhn, no network starts with 9
  assert.equal(validateCard("411111111111111").network, null); // Visa has no 15-digit numbers
  assert.equal(validateCard("37828224631000").network, null); // Amex is 15 digits only
  assert.equal(validateCard("411111111111").formatValid, false); // 12 digits
  assert.equal(validateCard("41111111111111111111").formatValid, false); // 20 digits
});
