// DOCX: read the text of the body, headers, footers, notes and comments
// (including tracked deletions, which still travel inside the file), and
// write a copy with the flagged text replaced by placeholders, keeping the
// formatting. Word often splits one ID across several runs (<w:t> nodes):
// the placeholder goes in the node where the ID starts, and the rest of the
// ID is removed from the following nodes.
import { decodeXml, escapeXml } from "./xml.ts";
import type { ZipEntry } from "./zip.ts";

const PART = /^word\/(document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/;
const TOKEN = /<w:p\b[^>]*>|<w:tab\/>|<w:(?:br|cr)\b[^>]*\/>|<w:(t|delText)\b([^>]*?)(?:\/>|>([^<]*)<\/w:(?:t|delText)>)/g;
const dec = new TextDecoder();
const enc = new TextEncoder();

/** A text node: where its text sits in the combined text and in its part's XML. */
interface Node {
  readonly part: string;
  readonly tag: string;
  readonly from: number;
  readonly to: number;
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface DocText {
  readonly text: string;
  readonly nodes: readonly Node[];
}

export function readDocxNodes(entries: readonly ZipEntry[]): DocText {
  let text = "";
  const nodes: Node[] = [];
  for (const e of entries.filter((x) => PART.test(x.name))) {
    const xml = dec.decode(e.data);
    for (const m of xml.matchAll(TOKEN)) {
      const tok = m[0];
      if (tok.startsWith("<w:p")) text += "\n";
      else if (tok === "<w:tab/>") text += "\t";
      else if (tok.startsWith("<w:br") || tok.startsWith("<w:cr")) text += "\n";
      else {
        const value = decodeXml(m[3] ?? "");
        nodes.push({ part: e.name, tag: m[1]!, from: m.index, to: m.index + tok.length, start: text.length, end: text.length + value.length, text: value });
        text += value;
      }
    }
    text += "\n";
  }
  return { text, nodes };
}

export const readDocx = (entries: readonly ZipEntry[]): string => readDocxNodes(entries).text;

/** Copy of the entries with each finding replaced by its label (labels in text order). */
export function maskDocx(entries: readonly ZipEntry[], doc: DocText, edits: readonly { start: number; end: number; label: string }[]): ZipEntry[] {
  // New text per node: walk each node's characters and drop/replace the flagged ranges.
  const newText = new Map<Node, string>();
  for (const node of doc.nodes) {
    const hits = edits.filter((f) => f.start < node.end && f.end > node.start);
    if (!hits.length) continue;
    let out = "";
    let pos = node.start;
    for (const f of hits) {
      const a = Math.max(f.start, node.start);
      out += node.text.slice(pos - node.start, a - node.start);
      if (f.start >= node.start) out += f.label; // the node where the ID starts carries the label
      pos = Math.min(f.end, node.end);
    }
    out += node.text.slice(pos - node.start);
    newText.set(node, out);
  }
  const byPart = new Map<string, Node[]>();
  for (const node of newText.keys()) byPart.set(node.part, [...(byPart.get(node.part) ?? []), node]);
  return entries.map((e) => {
    const nodes = byPart.get(e.name);
    if (!nodes) return e;
    let xml = dec.decode(e.data);
    for (const node of nodes.sort((a, b) => b.from - a.from)) {
      xml = xml.slice(0, node.from) + `<w:${node.tag} xml:space="preserve">${escapeXml(newText.get(node)!)}</w:${node.tag}>` + xml.slice(node.to);
    }
    return { name: e.name, data: enc.encode(xml) };
  });
}
