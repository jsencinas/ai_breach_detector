// File scanning (uploads): ZIP, XLSX, DOCX, text, PDF hook. Synthetic data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readZip, writeZip, crc32, type ZipEntry } from "../src/extension/files/zip.ts";
import { readXlsx } from "../src/extension/files/xlsx.ts";
import { readDocx } from "../src/extension/files/docx.ts";
import { scanFile, kindOf, MAX_FILE_BYTES, PdfError, pdfErrorFrom } from "../src/extension/files/scan.ts";
import { AckSet, findingKeys } from "../src/extension/guard.ts";
import { demoXlsx } from "../scripts/demo/generate.ts";
import { buildXlsx } from "../scripts/demo/xlsx.ts";

const RFC = "GODE561231GR8";
const CLABE = "002010077777777771";
const CURP = "HEGG560427MVZRRL04";
const enc = new TextEncoder();
const dec = new TextDecoder();
const xlsxFile = (bytes: Uint8Array, name = "nomina.xlsx") => ({ name, type: "", bytes });

async function readMasked(bytes: Uint8Array): Promise<string> {
  return readXlsx(await readZip(bytes)).text;
}

test("zip round trip keeps names and bytes; crc32 matches the reference value", async () => {
  assert.equal(crc32(enc.encode("123456789")), 0xcbf43926);
  const entries: ZipEntry[] = [
    { name: "a.txt", data: enc.encode("hola ".repeat(100)) },
    { name: "dir/ñ.xml", data: enc.encode("<x/>") },
  ];
  const back = await readZip(await writeZip(entries));
  assert.deepEqual(back.map((e) => [e.name, dec.decode(e.data)]), entries.map((e) => [e.name, dec.decode(e.data)]));
});

test("demo spreadsheet matches its generator (run `node scripts/demo/generate.ts` after changing it)", async () => {
  const onDisk = readFileSync(new URL("../demo/nomina-demo.xlsx", import.meta.url));
  assert.deepEqual(new Uint8Array(onDisk), await demoXlsx());
});

test("demo spreadsheet: 15 IDs found, high risk, masked copy keeps names and amounts", async () => {
  const bytes = new Uint8Array(readFileSync(new URL("../demo/nomina-demo.xlsx", import.meta.url)));
  const scan = await scanFile(xlsxFile(bytes));
  assert.equal(scan.status, "read");
  if (scan.status !== "read") return;
  assert.equal(scan.kind, "xlsx");
  assert.deepEqual(scan.analysis.counts, { RFC: 5, CURP: 5, CLABE: 5 });
  assert.equal(scan.analysis.risk.level, "high");
  const masked = await scan.mask!();
  assert.ok(masked);
  const text = await readMasked(masked!);
  assert.match(text, /Mariana Esparza Villalobos\tContadora\t\[RFC_1\]\t\[CURP_1\]\t\[CLABE_1\]\t28500/);
  assert.match(text, /\[RFC_5\]\t\[CURP_5\]\t\[CLABE_5\]/);
  assert.doesNotMatch(text, /\d{18}|EAVM910314/);
  // Nothing left anywhere in the archive.
  const all = (await readZip(masked!)).map((e) => dec.decode(e.data)).join("\n");
  assert.doesNotMatch(all, /EAVM910314|012163276778165952/);
  const again = await scanFile(xlsxFile(masked!));
  assert.ok(again.status === "read" && again.analysis.risk.level === "none");
});

test("xlsx: inline strings and numeric cells are masked as inline strings, style kept", async () => {
  const base = await readZip(await buildXlsx([["Cuenta CLABE"], ["x"]]));
  const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` +
    `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="3" t="inlineStr"><is><t>RFC ${RFC}</t></is></c></row>` +
    `<row r="2"><c r="A2" s="2"><v>${CLABE}</v></c></row></sheetData></worksheet>`;
  const entries = base.map((e) => (e.name === "xl/worksheets/sheet1.xml" ? { name: e.name, data: enc.encode(sheet) } : e));
  const scan = await scanFile(xlsxFile(await writeZip(entries)));
  assert.ok(scan.status === "read");
  if (scan.status !== "read") return;
  assert.deepEqual(scan.analysis.counts, { RFC: 1, CLABE: 1 });
  const out = dec.decode((await readZip((await scan.mask!())!)).find((e) => e.name === "xl/worksheets/sheet1.xml")!.data);
  assert.match(out, /<c r="B1" s="3" t="inlineStr"><is><t xml:space="preserve">RFC \[RFC_1\]<\/t><\/is><\/c>/);
  assert.match(out, /<c r="A2" s="2" t="inlineStr"><is><t xml:space="preserve">\[CLABE_1\]<\/t><\/is><\/c>/);
});

test("xlsx: a shared string no cell uses is still scanned and masked", async () => {
  const entries = (await readZip(await buildXlsx([["Hola"]]))).map((e) =>
    e.name === "xl/sharedStrings.xml" ? { name: e.name, data: enc.encode(dec.decode(e.data).replace("</sst>", `<si><t>CURP ${CURP}</t></si></sst>`)) } : e,
  );
  const scan = await scanFile(xlsxFile(await writeZip(entries)));
  assert.ok(scan.status === "read" && scan.analysis.counts.CURP === 1);
  if (scan.status !== "read") return;
  const sst = dec.decode((await readZip((await scan.mask!())!)).find((e) => e.name === "xl/sharedStrings.xml")!.data);
  assert.ok(sst.includes("[CURP_1]") && !sst.includes(CURP));
});

test("xlsx: values the user already approved are not flagged and stay", async () => {
  const bytes = await buildXlsx([["RFC", "CLABE"], [RFC, CLABE]]);
  const first = await scanFile(xlsxFile(bytes));
  assert.ok(first.status === "read");
  if (first.status !== "read") return;
  const ack = new AckSet();
  ack.add(findingKeys(first.text, first.analysis.findings.filter((f) => f.type === "RFC")));
  const second = await scanFile(xlsxFile(bytes), ack);
  assert.ok(second.status === "read");
  if (second.status !== "read") return;
  assert.deepEqual(second.analysis.counts, { CLABE: 1 });
  const text = await readMasked((await second.mask!())!);
  assert.ok(text.includes(RFC) && text.includes("[CLABE_1]"));
});

test("docx: text split across runs, tracked deletions and headers are read; no masking", async () => {
  const doc = `<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>Mi RFC es GODE56</w:t></w:r><w:r><w:t xml:space="preserve">1231GR8</w:t></w:r></w:p>` +
    `<w:p><w:del><w:r><w:delText>CLABE ${CLABE}</w:delText></w:r></w:del></w:p></w:body></w:document>`;
  const header = `<w:hdr xmlns:w="w"><w:p><w:r><w:t>CURP ${CURP}</w:t></w:r></w:p></w:hdr>`;
  const entries = [
    { name: "word/document.xml", data: enc.encode(doc) },
    { name: "word/header1.xml", data: enc.encode(header) },
  ];
  assert.match(readDocx(entries), new RegExp(`Mi RFC es ${RFC}`));
  const scan = await scanFile({ name: "contrato.docx", type: "", bytes: await writeZip(entries) });
  assert.ok(scan.status === "read");
  if (scan.status !== "read") return;
  assert.deepEqual(scan.analysis.counts, { RFC: 1, CURP: 1, CLABE: 1 });
  assert.equal(scan.mask, null);
});

test("text files: UTF-8 masked; Windows-1252 keeps its bytes", async () => {
  const utf = await scanFile({ name: "nomina.csv", type: "text/csv", bytes: enc.encode(`Nombre,RFC\nPeña,${RFC}\n`) });
  assert.ok(utf.status === "read");
  if (utf.status !== "read") return;
  assert.equal(dec.decode((await utf.mask!())!), "Nombre,RFC\nPeña,[RFC_1]\n");

  const latin = Uint8Array.from([...enc.encode("Nombre;RFC\nPe"), 0xf1, ...enc.encode(`a;${RFC}\n`)]);
  const scan = await scanFile({ name: "NOMINA.CSV", type: "", bytes: latin });
  assert.ok(scan.status === "read");
  if (scan.status !== "read") return;
  assert.equal(scan.text, `Nombre;RFC\nPeña;${RFC}\n`);
  assert.deepEqual([...(await scan.mask!())!], [...enc.encode("Nombre;RFC\nPe"), 0xf1, ...enc.encode("a;[RFC_1]\n")]);
});

test("unreadable files are reported with a reason, never guessed", async () => {
  assert.deepEqual(await scanFile({ name: "foto.png", type: "image/png", bytes: new Uint8Array(10) }), { status: "unreadable", reason: "unsupported" });
  assert.deepEqual(await scanFile({ name: "viejo.xls", type: "", bytes: new Uint8Array(10) }), { status: "unreadable", reason: "unsupported" });
  assert.deepEqual(await scanFile({ name: "roto.xlsx", type: "", bytes: enc.encode("PK no es un zip") }), { status: "unreadable", reason: "damaged" });
  assert.deepEqual(await scanFile({ name: "big.csv", type: "", bytes: new Uint8Array(MAX_FILE_BYTES + 1) }), { status: "unreadable", reason: "too-big" });
  const zip = await writeZip([{ name: "xl/worksheets/sheet1.xml", data: enc.encode("<x/>") }]);
  zip[6] = 1; // local header flag
  zip[zip.length - 22 - 46 - "xl/worksheets/sheet1.xml".length + 8] = 1; // central directory flag: encrypted
  assert.deepEqual(await scanFile(xlsxFile(zip)), { status: "unreadable", reason: "encrypted" });
});

test("pdf: read through the injected reader, detection only", async () => {
  assert.deepEqual(await scanFile({ name: "a.pdf", type: "application/pdf", bytes: new Uint8Array(4) }), { status: "unreadable", reason: "unsupported" });
  const scan = await scanFile({ name: "a.pdf", type: "", bytes: new Uint8Array(4) }, undefined, async () => `CLABE ${CLABE}`);
  assert.ok(scan.status === "read" && scan.kind === "pdf" && scan.analysis.counts.CLABE === 1 && scan.mask === null);
  const locked = await scanFile({ name: "a.pdf", type: "", bytes: new Uint8Array(4) }, undefined, async () => {
    throw new PdfError("encrypted");
  });
  assert.deepEqual(locked, { status: "unreadable", reason: "encrypted" });
});

test("kindOf picks the reader by extension or MIME type", () => {
  assert.equal(kindOf("Nómina.XLSX", ""), "xlsx");
  assert.equal(kindOf("x.docx", ""), "docx");
  assert.equal(kindOf("x", "application/pdf"), "pdf");
  assert.equal(kindOf("datos.tsv", ""), "text");
  assert.equal(kindOf("notas", "text/plain"), "text");
  assert.equal(kindOf("foto.jpg", "image/jpeg"), null);
  assert.equal(kindOf("viejo.doc", ""), null);
});

/** A one-page PDF with Helvetica text lines (hand-built, valid xref). */
function makePdf(lines: readonly string[]): Uint8Array {
  const stream = `BT /F1 12 Tf 72 720 Td 14 TL ${lines.map((l) => `(${l.replace(/[()\\]/g, "\\$&")}) Tj T*`).join(" ")} ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return enc.encode(out);
}

test("pdf: pdf.js reads the text; IDs found, no masking offered", async () => {
  const { readPdfText } = await import("../src/extension/pdf/reader.ts");
  const bytes = makePdf(["Contrato de servicios", `RFC del cliente: ${RFC}`, `Cuenta CLABE ${CLABE}`]);
  const { text, truncated } = await readPdfText(bytes);
  assert.match(text, new RegExp(`RFC del cliente: ${RFC}`));
  assert.equal(truncated, false);
  const scan = await scanFile({ name: "contrato.pdf", type: "application/pdf", bytes }, undefined, async (b) => (await readPdfText(b)).text);
  assert.ok(scan.status === "read");
  if (scan.status !== "read") return;
  assert.deepEqual(scan.analysis.counts, { RFC: 1, CLABE: 1 });
  assert.equal(scan.mask, null);
});

test("pdf: a file that isn't a PDF is reported as damaged; pdf.js password errors as encrypted", async () => {
  const { readPdfText } = await import("../src/extension/pdf/reader.ts");
  const reader = async (b: Uint8Array) => {
    try {
      return (await readPdfText(b)).text;
    } catch (e) {
      throw pdfErrorFrom(e);
    }
  };
  assert.deepEqual(await scanFile({ name: "falso.pdf", type: "", bytes: enc.encode("no soy un pdf") }, undefined, reader), { status: "unreadable", reason: "damaged" });
  assert.equal(pdfErrorFrom(Object.assign(new Error("x"), { name: "PasswordException" })).reason, "encrypted");
});

test("pdf: works with the Firefox stream fallback (MiniReadableStream) in place of the native one", async () => {
  const { MiniReadableStream } = await import("../src/extension/pdf/streams.ts");
  const { readPdfText } = await import("../src/extension/pdf/reader.ts");
  const native = globalThis.ReadableStream;
  (globalThis as { ReadableStream: unknown }).ReadableStream = MiniReadableStream;
  try {
    const { text } = await readPdfText(makePdf([`CURP ${CURP}`, `RFC ${RFC}`]));
    assert.match(text, new RegExp(`CURP ${CURP}`));
    assert.match(text, new RegExp(`RFC ${RFC}`));
  } finally {
    globalThis.ReadableStream = native;
  }
});

test("MiniReadableStream: queues, pulls on demand, closes and errors", async () => {
  const { MiniReadableStream } = await import("../src/extension/pdf/streams.ts");
  let n = 0;
  const s = new MiniReadableStream<number>({ pull(c) { n++; if (n <= 3) c.enqueue(n); else c.close(); } }, { highWaterMark: 1 });
  const r = s.getReader();
  const got: number[] = [];
  for (;;) {
    const x = await r.read();
    if (x.done) break;
    got.push(x.value);
  }
  assert.deepEqual(got, [1, 2, 3]);
  const bad = new MiniReadableStream({ start(c) { c.error(new Error("boom")); } });
  await assert.rejects(bad.getReader().read(), /boom/);
  let cancelled: unknown;
  const c = new MiniReadableStream({ cancel(reason) { cancelled = reason; } });
  await c.getReader().cancel("stop");
  assert.equal(cancelled, "stop");
});
