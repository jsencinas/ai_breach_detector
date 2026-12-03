// Minimal ZIP reader/writer for Office files (XLSX, DOCX). Uses the browser's
// own DecompressionStream / CompressionStream ("deflate-raw"); no dependencies.
// Supports stored and deflated entries; rejects ZIP64, encryption and
// archives that would expand past MAX_UNZIPPED (zip bombs).

export interface ZipEntry {
  readonly name: string;
  /** Uncompressed bytes. */
  readonly data: Uint8Array;
}

export class ZipError extends Error {
  readonly reason: "damaged" | "encrypted" | "too-big";
  constructor(reason: "damaged" | "encrypted" | "too-big") {
    super(`zip: ${reason}`);
    this.reason = reason;
  }
}

/** Upper bound for the sum of uncompressed entry sizes. */
export const MAX_UNZIPPED = 200 * 1024 * 1024;

const u16 = (b: Uint8Array, o: number): number => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number): number => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;

async function transform(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function readZip(buf: Uint8Array): Promise<ZipEntry[]> {
  // End of central directory: last 22 bytes + up to 64 KiB of comment.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (u32(buf, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError("damaged");
  const count = u16(buf, eocd + 10);
  let p = u32(buf, eocd + 16);
  if (count === 0xffff || p === 0xffffffff) throw new ZipError("too-big"); // ZIP64
  const entries: ZipEntry[] = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || u32(buf, p) !== 0x02014b50) throw new ZipError("damaged");
    const flags = u16(buf, p + 8);
    const method = u16(buf, p + 10);
    const compSize = u32(buf, p + 20);
    const size = u32(buf, p + 24);
    const nameLen = u16(buf, p + 28);
    const local = u32(buf, p + 42);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + u16(buf, p + 30) + u16(buf, p + 32);
    if (flags & 1) throw new ZipError("encrypted");
    total += size;
    if (total > MAX_UNZIPPED) throw new ZipError("too-big");
    if (local + 30 > buf.length || u32(buf, local) !== 0x04034b50) throw new ZipError("damaged");
    const start = local + 30 + u16(buf, local + 26) + u16(buf, local + 28);
    const raw = buf.subarray(start, start + compSize);
    if (raw.length !== compSize) throw new ZipError("damaged");
    let data: Uint8Array;
    if (method === 0) data = raw.slice();
    else if (method === 8) {
      try {
        data = await transform(raw, new DecompressionStream("deflate-raw"));
      } catch {
        throw new ZipError("damaged");
      }
    } else throw new ZipError("damaged");
    if (data.length !== size) throw new ZipError("damaged");
    entries.push({ name, data });
  }
  return entries;
}

let crcTable: Uint32Array | undefined;
export function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[i] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Writes a ZIP with every entry deflated, in the given order. */
export async function writeZip(entries: readonly ZipEntry[]): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = new TextEncoder().encode(e.name);
    const comp = await transform(e.data, new CompressionStream("deflate-raw"));
    const crc = crc32(e.data);
    const head = new Uint8Array(30 + name.length);
    const h = new DataView(head.buffer);
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x0800, true); // UTF-8 names
    h.setUint16(8, 8, true);
    h.setUint16(12, 0x21, true); // 1980-01-01 (fixed date: reproducible output)
    h.setUint32(14, crc, true);
    h.setUint32(18, comp.length, true);
    h.setUint32(22, e.data.length, true);
    h.setUint16(26, name.length, true);
    head.set(name, 30);
    const dir = new Uint8Array(46 + name.length);
    const d = new DataView(dir.buffer);
    d.setUint32(0, 0x02014b50, true);
    d.setUint16(4, 20, true);
    d.setUint16(6, 20, true);
    d.setUint16(8, 0x0800, true);
    d.setUint16(10, 8, true);
    d.setUint16(14, 0x21, true);
    d.setUint32(16, crc, true);
    d.setUint32(20, comp.length, true);
    d.setUint32(24, e.data.length, true);
    d.setUint16(28, name.length, true);
    d.setUint32(42, offset, true);
    dir.set(name, 46);
    parts.push(head, comp);
    central.push(dir);
    offset += head.length + comp.length;
  }
  const dirSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, entries.length, true);
  v.setUint16(10, entries.length, true);
  v.setUint32(12, dirSize, true);
  v.setUint32(16, offset, true);
  const out = new Uint8Array(offset + dirSize + 22);
  let o = 0;
  for (const part of [...parts, ...central, end]) {
    out.set(part, o);
    o += part.length;
  }
  return out;
}
