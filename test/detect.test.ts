// Detection tests on synthetic text (ES, EN, mixed). No real personal data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { detect, assessRisk, maskText, clabeCheckDigit, type Finding } from "../src/engine/index.ts";

const CLABE = "002010077777777771";
const CURP = "HEGG560427MVZRRL04";
const RFC = "GODE561231GR8";

const types = (fs: readonly Finding[]) => fs.map((f) => f.type).sort();

test("Spanish: CLABE with context is high risk", () => {
  const text = `Hola, mi CLABE es ${CLABE} para la transferencia.`;
  const fs = detect(text);
  assert.deepEqual(types(fs), ["CLABE"]);
  assert.equal(text.slice(fs[0]!.start, fs[0]!.end), CLABE);
  assert.equal(assessRisk(fs).level, "high");
});

test("English: CLABE with context is high risk", () => {
  const fs = detect(`Please wire the payment to account ${CLABE}, thanks.`);
  assert.deepEqual(types(fs), ["CLABE"]);
  assert.equal(assessRisk(fs).level, "high");
});

test("Mixed language: RFC + CURP", () => {
  const fs = detect(`Mi RFC es ${RFC} and my CURP is ${CURP}, can you fill the form?`);
  assert.deepEqual(types(fs), ["CURP", "RFC"]);
  assert.equal(assessRisk(fs).level, "high");
});

test("Bare valid CLABE without context is only medium risk", () => {
  const fs = detect(`${CLABE}`);
  assert.equal(fs.length, 1);
  assert.equal(assessRisk(fs).level, "medium");
});

test("Grouped CLABE (3-3-11-1) is detected", () => {
  const text = "Cuenta CLABE: 002-010-07777777777-1";
  const fs = detect(text);
  assert.deepEqual(types(fs), ["CLABE"]);
  assert.equal(text.slice(fs[0]!.start, fs[0]!.end), "002-010-07777777777-1");
});

test("Hard negative: 18-digit order id with bad checksum", () => {
  assert.deepEqual(detect("Order #123456789012345678 shipped yesterday"), []);
});

test("Hard negative: valid checksum but unknown bank and no context", () => {
  const first17 = "99912345678901234";
  const id = first17 + String(clabeCheckDigit(first17));
  assert.deepEqual(detect(`Tracking: ${id}`), []);
});

test("Hard negative: ordinary text and long numbers", () => {
  const text =
    "The meeting is on 2026-12-01 at 10:00. Call 5512345678. " +
    "Ticket 4000123412341234 is closed. La reunión es el lunes, total $12,345.67 MXN.";
  // Since card detection, the ticket number (a Luhn-valid Visa shape) is found, but "Ticket"
  // caps it below the prompt threshold, like a CLABE-shaped order number: masked only if the
  // user masks the message for other data, never a warning on its own.
  const found = detect(text);
  assert.deepEqual(types(found), ["CARD"]);
  assert.ok(found[0]!.signals.includes("context-negative"));
  assert.equal(assessRisk(found).level, "none");
  assert.deepEqual(detect(text.replace("4000123412341234", "4000123412341235")), [], "with a bad Luhn digit: nothing");
});

test("Generic RFC is not reported by default", () => {
  assert.deepEqual(detect("Factura a público en general, RFC XAXX010101000"), []);
});

test("CURP with failed checksum is kept at lower confidence", () => {
  const good = detect(`CURP: ${CURP}`)[0]!;
  const bad = detect("CURP: HEGG560427MVZRRL05")[0]!;
  assert.equal(bad.type, "CURP");
  assert.equal(bad.checksumValid, false);
  assert.ok(bad.confidence < good.confidence);
});

test("Lowercase CURP is detected", () => {
  assert.deepEqual(types(detect(`mi curp es ${CURP.toLowerCase()}`)), ["CURP"]);
});

test("IDs embedded in longer tokens are ignored", () => {
  assert.deepEqual(detect(`ID${RFC}X and A${CURP}`), []);
  assert.deepEqual(detect(`9${CLABE}`), []);
});

test("Payroll sheet: several types together", () => {
  const sheet = [
    "Nombre\tRFC\tCURP\tCLABE",
    `Empleado Uno\t${RFC}\t${CURP}\t${CLABE}`,
    `Empleado Dos\tIMS421231I45\tHEGG560427MVZRRL05\t002010077777777772`,
  ].join("\n");
  const fs = detect(sheet);
  assert.deepEqual(types(fs), ["CLABE", "CURP", "CURP", "RFC", "RFC"]);
  const risk = assessRisk(fs);
  assert.equal(risk.level, "high");
  assert.deepEqual(risk.types, ["CLABE", "CURP", "RFC"]);
});

test("Findings carry positions and metadata only, never the value", () => {
  const [f] = detect(`RFC ${RFC}`);
  assert.deepEqual(Object.keys(f!).sort(), ["checksumValid", "confidence", "end", "signals", "start", "type"]);
});

test("maskText replaces findings with numbered placeholders", () => {
  const text = `RFC ${RFC}, CLABE ${CLABE}, otro RFC IMS421231I45`;
  assert.equal(maskText(text, detect(text)), "RFC [RFC_1], CLABE [CLABE_1], otro RFC [RFC_2]");
});

test("No findings means no risk", () => {
  assert.deepEqual(assessRisk([]), { level: "none", score: 0, types: [] });
});

// Negative context: words that mark order, product or shipment codes. Phrasings here are
// deliberately not the evaluation templates' ("Lote", "pedido número", "número de serie").

test("Negative context: a checksum-valid code next to a part number does not prompt", () => {
  const fs = detect(`Necesito 4 piezas del número de parte ${RFC} para el inventario.`);
  assert.equal(fs.length, 1);
  assert.ok(fs[0]!.signals.includes("context-negative"));
  assert.ok(fs[0]!.confidence < 0.4 && fs[0]!.confidence >= 0.3); // masked if the user masks, no prompt
  assert.equal(assessRisk(fs).level, "none");
});

test("Negative context: an 18-digit barcode with a real bank prefix does not prompt", () => {
  const fs = detect(`Scan barcode ${CLABE} at the warehouse dock.`);
  assert.equal(assessRisk(fs).level, "none");
});

test("Negative context loses to a positive keyword near the same match", () => {
  const fs = detect(`El pedido 4471 se paga por transferencia a la CLABE ${CLABE}.`);
  assert.ok(fs[0]!.signals.includes("context-local"));
  assert.equal(assessRisk(fs).level, "high");
});

test("Negative context: a list of model codes does not add up to a prompt", () => {
  const codes = ["GODE561231GR8", "SAT970701NN3", "IMS421231I45", "BBA830831LJ2"];
  const fs = detect(codes.map((c) => `Modelo ${c}: en stock`).join("\n"));
  assert.equal(fs.length, 4);
  assert.equal(assessRisk(fs).level, "none");
});

test("RFC with a failed checksum and no context is masked but does not prompt alone", () => {
  const fs = detect("GODE561231GR9");
  assert.equal(fs.length, 1);
  assert.equal(fs[0]!.confidence, 0.35);
  assert.equal(assessRisk(fs).level, "none");
  assert.equal(assessRisk(detect("Mi RFC es GODE561231GR9")).level, "medium"); // context still prompts
});

test("Card: grouped with context is high risk; bare prompts; label is [TARJETA_n]", () => {
  const text = "Pagué con mi tarjeta de débito 4111 1111 1111 1111 y me cobraron dos veces.";
  const f = detect(text);
  assert.deepEqual(types(f), ["CARD"]);
  assert.equal(assessRisk(f).level, "high");
  assert.equal(maskText(text, f), "Pagué con mi tarjeta de débito [TARJETA_1] y me cobraron dos veces.");
  // A bare 16-digit card number still warns (medium): that's what a pasted card looks like.
  assert.equal(assessRisk(detect("4111111111111111")).level, "medium");
  assert.equal(assessRisk(detect("My card is 5555-5555-5555-4444, exp 08/29")).level, "high");
  assert.equal(assessRisk(detect("Amex 3782 822463 10005")).level, "high"); // 4-6-5 groups
});

test("Card: no Luhn, no network, or order context means no warning", () => {
  assert.deepEqual(detect("tarjeta 4111111111111112"), []);
  assert.deepEqual(detect("tarjeta 9111111111111110"), []);
  assert.equal(assessRisk(detect("Pedido 4111111111111111 enviado")).level, "none");
  assert.deepEqual(detect("timestamp 1764633600000"), []); // 13 digits starting with 1
  assert.deepEqual(detect("1234 5678 9012 3456 7890 1234"), [], "a longer digit run is not cut into a card");
});

test("Card vs CLABE: an 18-digit valid CLABE of a known bank stays a CLABE", () => {
  // Build CLABEs of brokerage/STP-style codes (6xx), whose leading 6 is also Maestro/Discover's,
  // and keep the ones that also pass Luhn: they must still be reported as CLABE.
  const both: string[] = [];
  for (const bank of ["600", "601", "646", "659"]) {
    for (let i = 0; both.length < 8 && i < 400; i++) {
      const first17 = bank + String(10_000_000_000_000 + i * 7919).padStart(14, "0");
      const c = first17 + clabeCheckDigit(first17);
      const sum = [...c].reverse().reduce((s, d, k) => s + (k % 2 ? ((+d * 2) % 10) + Math.floor((+d * 2) / 10) : +d), 0);
      if (sum % 10 === 0) both.push(c);
    }
  }
  assert.ok(both.length >= 4);
  for (const c of both) assert.deepEqual(types(detect(`tarjeta o cuenta ${c}`)), ["CLABE"], c);
});
