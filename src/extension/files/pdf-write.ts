// Writes plain text as a simple PDF (Helvetica, WinAnsi), wrapped and paged.
// Used for the masked copy of a PDF: the text survives, the layout doesn't.

const WINANSI_EXTRA: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a,
  "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97,
  "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};

/** Byte for a character in WinAnsi; "?" for anything Helvetica can't show. */
function winAnsi(ch: string): number {
  const c = ch.codePointAt(0)!;
  if (WINANSI_EXTRA[ch] !== undefined) return WINANSI_EXTRA[ch];
  if ((c >= 0x20 && c < 0x7f) || (c >= 0xa0 && c <= 0xff)) return c;
  return 0x3f;
}

const CHARS_PER_LINE = 100;
const LINES_PER_PAGE = 58;

function wrap(text: string): string[] {
  const lines: string[] = [];
  for (const raw of text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n")) {
    let line = raw.replace(/[\u0000-\u001f]/g, " ");
    while (line.length > CHARS_PER_LINE) {
      let cut = line.lastIndexOf(" ", CHARS_PER_LINE);
      if (cut <= 0) cut = CHARS_PER_LINE;
      lines.push(line.slice(0, cut));
      line = line.slice(cut).replace(/^ /, "");
    }
    lines.push(line);
  }
  while (lines.length > 1 && lines.at(-1) === "") lines.pop();
  return lines;
}

export function textToPdf(text: string): Uint8Array {
  const lines = wrap(text);
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += LINES_PER_PAGE) pages.push(lines.slice(i, i + LINES_PER_PAGE));
  if (!pages.length) pages.push([""]);

  // Objects: 1 catalog, 2 pages, 3 font, then per page: page + content.
  const objs: string[] = [];
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
  objs.push("<< /Type /Catalog /Pages 2 0 R >>");
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const str = (s: string): string => "(" + [...s].map((ch) => String.fromCharCode(winAnsi(ch))).join("").replace(/[()\\]/g, "\\$&") + ")";
  pages.forEach((page, i) => {
    const stream = `BT /F1 9.5 Tf 50 750 Td 12 TL ${page.map((l) => `${str(l)} Tj T*`).join(" ")} ET`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // Every character is already a single byte (WinAnsi), so offsets are byte offsets.
  return Uint8Array.from(out, (c) => c.charCodeAt(0) & 0xff);
}
