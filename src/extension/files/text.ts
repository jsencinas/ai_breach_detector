// Plain-text files (TXT, CSV, TSV, JSON...). UTF-8, with a Windows-1252
// fallback (Excel's "CSV" on Spanish Windows). Masking keeps the encoding.

export interface DecodedText {
  readonly text: string;
  readonly encoding: "utf-8" | "windows-1252";
}

export function decodeText(bytes: Uint8Array): DecodedText {
  try {
    // ignoreBOM keeps a BOM in the string, so re-encoding writes it back.
    return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes), encoding: "utf-8" };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(bytes), encoding: "windows-1252" };
  }
}

/**
 * Encodes masked text back. Windows-1252 is single-byte, so the original
 * bytes are spliced: characters map 1:1 to bytes and placeholders are ASCII.
 */
export function encodeMasked(original: Uint8Array, decoded: DecodedText, masked: string, edits: readonly { start: number; end: number; label: string }[]): Uint8Array {
  if (decoded.encoding === "utf-8") return new TextEncoder().encode(masked);
  const parts: number[] = [];
  let pos = 0;
  for (const e of [...edits].sort((a, b) => a.start - b.start)) {
    for (let i = pos; i < e.start; i++) parts.push(original[i]!);
    for (const ch of e.label) parts.push(ch.charCodeAt(0));
    pos = e.end;
  }
  for (let i = pos; i < original.length; i++) parts.push(original[i]!);
  return Uint8Array.from(parts);
}
