// Second pass over an Office archive (DOCX, XLSX) after the format-specific
// masking: every piece of character data and every attribute value in every
// XML part, in any Office file embedded in it (recursively), is scanned and
// masked. This catches what the readers don't show: image alt text, link
// targets, field codes, chart and pivot caches, sheet headers, custom
// properties... The author fields of the document properties are cleared.
// `archiveStrings` is the matching final check: the same places, as text.
import { PLACEHOLDER_NAME, type DataType, type Finding } from "../../engine/index.ts";
import { valueKey } from "../guard.ts";
import { decodeXml, escapeXml } from "./xml.ts";
import { readZip, writeZip, type ZipEntry } from "./zip.ts";

const XML = /\.(xml|rels|vml)$/i;
const NESTED = /\.(docx|docm|xlsx|xlsm)$/i;
const MAX_DEPTH = 2;
// Character data between tags, and attribute values (both quote styles).
const PIECE = />([^<]+)<|(\s[\w:.-]+=)"([^"]*)"|(\s[\w:.-]+=)'([^']*)'/g;
const dec = new TextDecoder();
const enc = new TextEncoder();
const escapeAttr = (s: string): string => escapeXml(s).replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** Hands out one label per value, continuing the numbering of the main pass. */
export class Labeler {
  private readonly byKey = new Map<string, string>();
  private readonly counters = new Map<string, number>();
  constructor(seed: readonly { value: string; label: string }[] = []) {
    for (const { value, label } of seed) {
      this.byKey.set(valueKey(value), label);
      const m = /^\[(\w+)_(\d+)\]$/.exec(label);
      if (m) this.counters.set(m[1]!, Math.max(this.counters.get(m[1]!) ?? 0, Number(m[2])));
    }
  }
  label(type: DataType, value: string): string {
    const key = valueKey(value);
    let l = this.byKey.get(key);
    if (!l) {
      // Counters are keyed by the name in the label ("TARJETA" for CARD), as the seed parses them.
      const name = PLACEHOLDER_NAME[type];
      const n = (this.counters.get(name) ?? 0) + 1;
      this.counters.set(name, n);
      l = `[${name}_${n}]`;
      this.byKey.set(key, l);
    }
    return l;
  }
}

/** Author and company fields: personal data that rules can't recognise, cleared in every masked copy. */
function clearAuthors(name: string, xml: string): string {
  if (name === "docProps/core.xml") return xml.replace(/(<(dc:creator|cp:lastModifiedBy)\b[^>]*>)[^<]*(<\/\2>)/g, "$1$3");
  if (name === "docProps/app.xml") return xml.replace(/(<(Company|Manager)\b[^>]*>)[^<]*(<\/\2>)/g, "$1$3");
  return xml;
}

function maskPiece(raw: string, find: (text: string) => readonly Finding[], labels: Labeler): string | null {
  const text = decodeXml(raw);
  const fs = [...find(text)].sort((a, b) => a.start - b.start);
  if (!fs.length) return null;
  let out = "";
  let pos = 0;
  for (const f of fs) {
    if (f.start < pos) continue;
    out += text.slice(pos, f.start) + labels.label(f.type, text.slice(f.start, f.end));
    pos = f.end;
  }
  return out + text.slice(pos);
}

export async function sweepArchive(entries: readonly ZipEntry[], find: (text: string) => readonly Finding[], labels: Labeler, depth = 0): Promise<ZipEntry[]> {
  const out: ZipEntry[] = [];
  for (const e of entries) {
    if (XML.test(e.name)) {
      const xml = clearAuthors(e.name, dec.decode(e.data)).replace(PIECE, (whole, text?: string, a1?: string, v1?: string, a2?: string, v2?: string) => {
        if (text !== undefined) {
          const m = maskPiece(text, find, labels);
          return m === null ? whole : `>${escapeXml(m)}<`;
        }
        const m = maskPiece((v1 ?? v2)!, find, labels);
        return m === null ? whole : `${a1 ?? a2}"${escapeAttr(m)}"`;
      });
      out.push({ name: e.name, data: enc.encode(xml) });
    } else if (NESTED.test(e.name) && depth < MAX_DEPTH) {
      const inner = await readZip(e.data);
      out.push({ name: e.name, data: await writeZip(await sweepArchive(inner, find, labels, depth + 1)) });
    } else {
      out.push(e);
    }
  }
  return out;
}

/** Every string the sweep looks at, one per line: the final "nothing left" check. */
export async function archiveStrings(entries: readonly ZipEntry[], depth = 0): Promise<string> {
  const parts: string[] = [];
  for (const e of entries) {
    if (XML.test(e.name)) {
      for (const m of dec.decode(e.data).matchAll(PIECE)) parts.push(decodeXml((m[1] ?? m[3] ?? m[5])!));
    } else if (NESTED.test(e.name)) {
      // Nested deeper than the sweep reaches: can't be masked, so the check fails.
      if (depth >= MAX_DEPTH) throw new Error("nested too deep");
      parts.push(await archiveStrings(await readZip(e.data), depth + 1));
    }
  }
  return parts.join("\n");
}
