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

test("docx: text split across runs, tracked deletions and headers are read and masked, formatting kept", async () => {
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
  const masked = await readZip((await scan.mask!())!);
  const out = dec.decode(masked.find((e) => e.name === "word/document.xml")!.data);
  // The RFC was split over two runs: the label goes in the first, the rest is removed from the second.
  assert.match(out, /<w:r><w:t xml:space="preserve">Mi RFC es \[RFC_1\]<\/w:t><\/w:r><w:r><w:t xml:space="preserve"><\/w:t><\/w:r>/);
  assert.match(out, /<w:delText xml:space="preserve">CLABE \[CLABE_1\]<\/w:delText>/);
  assert.match(dec.decode(masked.find((e) => e.name === "word/header1.xml")!.data), /CURP \[CURP_1\]/);
  assert.equal(readDocx(masked).includes(RFC) || readDocx(masked).includes(CURP) || readDocx(masked).includes(CLABE), false);
});

test("docx: values outside the body text are found and masked too (alt text, field codes, embedded workbook); authors cleared", async () => {
  const { archiveStrings } = await import("../src/extension/files/sweep.ts");
  const doc = `<w:document xmlns:w="w" xmlns:wp="wp"><w:body>` +
    `<w:p><w:r><w:t>Contrato de servicios</w:t></w:r></w:p>` +
    `<w:p><w:r><wp:docPr id="1" name="Foto" descr="Credencial con CURP ${CURP}"/></w:r></w:p>` +
    `<w:p><w:r><w:instrText xml:space="preserve"> HYPERLINK "https://example.com/?rfc=${RFC}" </w:instrText></w:r></w:p>` +
    `</w:body></w:document>`;
  const core = `<cp:coreProperties xmlns:cp="cp" xmlns:dc="dc"><dc:title>Contrato</dc:title><dc:creator>Persona Inventada</dc:creator><cp:lastModifiedBy>Otra Persona</cp:lastModifiedBy></cp:coreProperties>`;
  const embedded = await buildXlsx([["Banco", "Cuenta CLABE"], ["BBVA", CLABE]], "Pagos");
  const entries = [
    { name: "word/document.xml", data: enc.encode(doc) },
    { name: "docProps/core.xml", data: enc.encode(core) },
    { name: "word/embeddings/hoja.xlsx", data: embedded },
  ];
  const scan = await scanFile({ name: "contrato.docx", type: "", bytes: await writeZip(entries) });
  assert.ok(scan.status === "read");
  if (scan.status !== "read") return;
  // None of the three is in the body text, and the warning still counts them.
  assert.deepEqual(scan.analysis.counts, { CURP: 1, RFC: 1, CLABE: 1 });
  const masked = await readZip((await scan.mask!())!);
  const everything = await archiveStrings(masked);
  for (const v of [RFC, CURP, CLABE]) assert.ok(!everything.includes(v), v);
  assert.match(everything, /Credencial con CURP \[CURP_1\]/);
  assert.match(everything, /Contrato de servicios/);
  const props = dec.decode(masked.find((e) => e.name === "docProps/core.xml")!.data);
  assert.match(props, /<dc:creator><\/dc:creator>/);
  assert.match(props, /<cp:lastModifiedBy><\/cp:lastModifiedBy>/);
  assert.match(props, /<dc:title>Contrato<\/dc:title>/, "non-author fields stay");
  // The embedded workbook is still a valid archive, with the cell masked.
  const inner = await readZip(masked.find((e) => e.name === "word/embeddings/hoja.xlsx")!.data);
  assert.match(readXlsx(inner).text, /\[CLABE_1\]/);
});

test("xlsx: chart caches and attribute values are swept; a clean result is required", async () => {
  const { archiveStrings } = await import("../src/extension/files/sweep.ts");
  const base = await readZip(await buildXlsx([["Nombre", "RFC"], ["Persona Inventada", RFC]], "Nomina"));
  const chart = `<c:chartSpace xmlns:c="c"><c:title><c:v>RFC ${RFC}</c:v></c:title><c:pt idx="0" v="CURP ${CURP}"/></c:chartSpace>`;
  const entries = [...base, { name: "xl/charts/chart1.xml", data: enc.encode(chart) }];
  const scan = await scanFile(xlsxFile(await writeZip(entries)));
  assert.ok(scan.status === "read");
  if (scan.status !== "read") return;
  assert.deepEqual(scan.analysis.counts, { RFC: 1, CURP: 1 });
  const masked = await readZip((await scan.mask!())!);
  const everything = await archiveStrings(masked);
  assert.ok(!everything.includes(RFC) && !everything.includes(CURP));
  // The same RFC gets the same label in the cell and in the chart.
  assert.match(everything, /RFC \[RFC_1\]/);
  assert.match(readXlsx(masked).text, /\[RFC_1\]/);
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

test("pdf: read through the injected reader; masking offered as a text-only copy", async () => {
  assert.deepEqual(await scanFile({ name: "a.pdf", type: "application/pdf", bytes: new Uint8Array(4) }), { status: "unreadable", reason: "unsupported" });
  const scan = await scanFile({ name: "a.pdf", type: "", bytes: new Uint8Array(4) }, undefined, async () => `CLABE ${CLABE}`);
  assert.ok(scan.status === "read" && scan.kind === "pdf" && scan.analysis.counts.CLABE === 1 && typeof scan.mask === "function" && scan.textOnly === true);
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

test("pdf: pdf.js reads the text; IDs found; masked copy is a text-only PDF", async () => {
  const { readPdfText } = await import("../src/extension/pdf/reader.ts");
  const bytes = makePdf(["Contrato de servicios", `RFC del cliente: ${RFC}`, `Cuenta CLABE ${CLABE}`]);
  const { text, truncated } = await readPdfText(bytes);
  assert.match(text, new RegExp(`RFC del cliente: ${RFC}`));
  assert.equal(truncated, false);
  const scan = await scanFile({ name: "contrato.pdf", type: "application/pdf", bytes }, undefined, async (b) => (await readPdfText(b)).text);
  assert.ok(scan.status === "read");
  if (scan.status !== "read") return;
  assert.deepEqual(scan.analysis.counts, { RFC: 1, CLABE: 1 });
  assert.equal(scan.textOnly, true);
  const masked = await scan.mask!();
  assert.ok(masked);
  const back = (await readPdfText(masked!)).text;
  assert.match(back, /Contrato de servicios/);
  assert.match(back, /RFC del cliente: \[RFC_1\]/);
  assert.match(back, /Cuenta CLABE \[CLABE_1\]/);
  assert.ok(!back.includes(RFC) && !back.includes(CLABE));
});

test("pdf redaction (MuPDF): IDs removed from the page content, labels written, rest of the layout kept", async () => {
  const mupdf = await import("mupdf");
  const { redactPdf, pdfText } = await import("../src/extension/pdf/redact.ts");
  const { readPdfText } = await import("../src/extension/pdf/reader.ts");
  const { analyze } = await import("../src/extension/guard.ts");
  const bytes = makePdf(["Contrato de servicios", `RFC del cliente: ${RFC}`, `Cuenta CLABE ${CLABE}`, `Otra vez el RFC ${RFC}`]);
  const where = (b: Uint8Array, needle: string) => {
    const doc = mupdf.Document.openDocument(b, "application/pdf");
    const q = doc.loadPage(0).search(needle, "");
    doc.destroy();
    return q;
  };
  const out = redactPdf(bytes, (t) => analyze(t).findings);
  assert.ok(out);
  const text = (await readPdfText(out!)).text;
  assert.ok(!text.includes(RFC) && !text.includes(CLABE) && !pdfText(out!).includes(RFC));
  // Neighbouring lines (14 pt apart, 12 pt text) lose nothing, and stay exactly where they were.
  for (const line of ["Contrato de servicios", "RFC del cliente:", "Cuenta CLABE", "Otra vez el RFC"]) {
    assert.ok(text.includes(line), line);
    assert.deepEqual(where(out!, line), where(bytes, line), line);
  }
  // Each label is written where its value was; the same value keeps the same label.
  const near = (label: string, value: string) => {
    const a = where(out!, label).map((h) => h[0]![1]!);
    const b = where(bytes, value).map((h) => h[0]![1]!);
    assert.equal(a.length, b.length, label);
    a.forEach((y, i) => assert.ok(Math.abs(y - b[i]!) <= 6, `${label} at ${y}, value was at ${b[i]}`));
  };
  near("[RFC_1]", RFC);
  near("[CLABE_1]", CLABE);
  assert.equal(where(out!, "[RFC_2]").length, 0);
  // Nothing of the removed values is left anywhere in the file, not even in unused objects.
  const raw = mupdf.Document.openDocument(out!, "application/pdf").asPDF()!.saveToBuffer("decompress").asUint8Array();
  const latin = new TextDecoder("latin1").decode(raw);
  assert.ok(!latin.includes(RFC) && !latin.includes(CLABE));
});

/** A PDF with IDs hidden outside the visible text: document info, a bookmark, an attached file,
 *  a link, a hidden layer, accessibility text and a marked-content ActualText. */
function makeHostilePdf(): Uint8Array {
  const stream = `BT /F1 12 Tf 72 720 Td (Contrato de servicios) Tj ET\n` +
    `/OC /oc1 BDC BT /F1 12 Tf 72 690 Td (CURP oculta ${CURP}) Tj ET EMC\n` +
    `/Span << /ActualText (RFC del cliente IMS421231I45) >> BDC BT /F1 12 Tf 72 660 Td (Cliente) Tj ET EMC`;
  const file = `Cuenta CLABE ${CLABE}`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R /Outlines 6 0 R /Names << /EmbeddedFiles << /Names [(datos.txt) 8 0 R] >> >> /OCProperties << /OCGs [10 0 R] /D << /OFF [10 0 R] >> >> /StructTreeRoot 11 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> /Properties << /oc1 10 0 R >> >> /Annots [12 0 R] >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Outlines /First 7 0 R /Last 7 0 R /Count 1 >>",
    `<< /Title (CURP ${CURP}) /Parent 6 0 R /Dest [3 0 R /Fit] >>`,
    "<< /Type /Filespec /F (datos.txt) /EF << /F 9 0 R >> >>",
    `<< /Type /EmbeddedFile /Length ${file.length} >>\nstream\n${file}\nendstream`,
    "<< /Type /OCG /Name (oculto) >>",
    `<< /Type /StructTreeRoot /K << /S /Figure /Alt (RFC ${RFC}) >> >>`,
    `<< /Type /Annot /Subtype /Link /Rect [72 600 300 620] /A << /S /URI /URI (https://example.com/?clabe=${CLABE}) >> >>`,
    `<< /Title (RFC ${RFC}) /Author (Persona Inventada) >>`,
  ];
  let out = "%PDF-1.5\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 13 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return enc.encode(out);
}

test("pdf redaction: nothing is left outside the page either (info, bookmarks, attachments, links, hidden layer, accessibility text)", async () => {
  const { redactPdf, pdfText, pdfStrings } = await import("../src/extension/pdf/redact.ts");
  const { analyze } = await import("../src/extension/guard.ts");
  const bytes = makeHostilePdf();
  // The final check sees every one of them in the original.
  const before = pdfStrings(bytes);
  for (const v of [RFC, CURP, CLABE, "IMS421231I45"]) assert.ok(before.includes(v), `check sees ${v}`);
  const out = redactPdf(bytes, (t) => analyze(t).findings);
  assert.ok(out);
  const after = `${pdfText(out!)}\n${pdfStrings(out!)}`;
  for (const v of [RFC, CURP, CLABE, "IMS421231I45", "Persona Inventada"]) assert.ok(!after.includes(v), `${v} left in the file`);
  assert.equal(analyze(after).risk.level, "none");
  assert.match(pdfText(out!), /Contrato de servicios/);
  assert.match(pdfText(out!), /\[CURP_1\]/, "the hidden layer's text was redacted and labelled");
});

test("pdf: masking prefers MuPDF redaction and falls back to text-only when the copy isn't clean", async () => {
  const { redactPdf, pdfText } = await import("../src/extension/pdf/redact.ts");
  const { readPdfText } = await import("../src/extension/pdf/reader.ts");
  const readPdf = async (b: Uint8Array) => (await readPdfText(b)).text;
  const bytes = makePdf(["Contrato de servicios", `RFC del cliente: ${RFC}`]);
  const file = { name: "contrato.pdf", type: "application/pdf", bytes };
  const good = await scanFile(file, undefined, readPdf, async (b, find) => {
    const out = redactPdf(b, find);
    return out && { bytes: out, text: pdfText(out) };
  });
  assert.ok(good.status === "read");
  const redacted = await good.mask!();
  assert.ok(redacted && redacted.length > 0);
  assert.match((await readPdfText(redacted!)).text, /\[RFC_1\]/);
  // A redactor that hands back the original (still holding the RFC) is ignored.
  const bad = await scanFile(file, undefined, readPdf, async (b) => ({ bytes: b, text: "" }));
  assert.ok(bad.status === "read");
  const fallback = await bad.mask!();
  assert.ok(fallback);
  const back = await readPdf(fallback!);
  assert.match(back, /RFC del cliente: \[RFC_1\]/);
  assert.notDeepEqual(fallback, bytes);
});

test("pdf writer: long text wraps and pages; accents and WinAnsi punctuation survive", async () => {
  const { textToPdf } = await import("../src/extension/files/pdf-write.ts");
  const { readPdfText } = await import("../src/extension/pdf/reader.ts");
  const long = Array.from({ length: 130 }, (_, i) => `Línea ${i + 1}: Peña “cotización” — ${"texto ".repeat(25)}`).join("\n");
  const bytes = textToPdf(long);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: bytes.slice(), useWasm: false, verbosity: 0 });
  const doc = await task.promise;
  assert.ok(doc.numPages >= 5, `pages: ${doc.numPages}`);
  await task.destroy();
  const text = (await readPdfText(bytes)).text;
  assert.match(text, /Línea 1: Peña “cotización” —/);
  assert.match(text, /Línea 130:/);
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

test("cards in files: XLSX cells and DOCX-style sweep get [TARJETA_n], numbered once per value", async () => {
  const CARD = "4111 1111 1111 1111"; // public test number
  const bytes = await buildXlsx([["Cliente", "Tarjeta", "Tarjeta 2"], ["Persona Inventada", CARD, "5555555555554444"], ["Otra Persona", CARD, ""]]);
  const s = await scanFile(xlsxFile(bytes));
  assert.ok(s.status === "read");
  if (s.status !== "read") return;
  assert.deepEqual(s.analysis.counts, { CARD: 3 });
  const text = await readMasked((await s.mask!())!);
  assert.ok(!text.includes("4111") && !text.includes("5555555555554444"), text);
  assert.ok(text.includes("[TARJETA_1]") && text.includes("[TARJETA_2]"), text);
  assert.ok(!text.includes("[CARD_"), "the label uses the placeholder name, not the type id");
});
