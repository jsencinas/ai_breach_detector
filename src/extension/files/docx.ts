// DOCX: read the text of the body, headers, footers, notes and comments
// (including tracked deletions, which still travel inside the file).
// Detection only: Word splits text into runs, so masking would need a rewrite
// of the run structure. The user can cancel or attach anyway.
import { decodeXml } from "./xml.ts";
import type { ZipEntry } from "./zip.ts";

const PART = /^word\/(document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/;
const dec = new TextDecoder();

export function readDocx(entries: readonly ZipEntry[]): string {
  let text = "";
  for (const e of entries.filter((x) => PART.test(x.name))) {
    const xml = dec.decode(e.data);
    for (const m of xml.matchAll(/<w:p\b[^>]*>|<w:tab\/>|<w:(?:br|cr)\b[^>]*\/>|<w:(?:t|delText)\b[^>]*?(?:\/>|>([^<]*)<\/w:(?:t|delText)>)/g)) {
      const tag = m[0];
      if (tag.startsWith("<w:p")) text += "\n";
      else if (tag === "<w:tab/>") text += "\t";
      else if (tag.startsWith("<w:br") || tag.startsWith("<w:cr")) text += "\n";
      else text += decodeXml(m[1] ?? "");
    }
    text += "\n";
  }
  return text;
}
