// Context keywords (Spanish + English). Matched case- and accent-insensitively
// on whole words. Keep entries lowercase and without accents.
import type { DataType } from "./types.ts";

export const CONTEXT_KEYWORDS: Readonly<Record<DataType, readonly string[]>> = {
  CLABE: [
    "clabe", "cuenta", "cta", "banco", "bancaria", "interbancaria", "transferencia", "transferir",
    "deposito", "depositar", "spei", "pago", "nomina",
    "account", "bank", "transfer", "wire", "deposit", "payment", "payroll", "routing",
  ],
  CURP: [
    "curp", "clave unica", "registro de poblacion", "renapo", "identificacion",
    "population registry", "national id", "personal id",
  ],
  RFC: [
    "rfc", "sat", "registro federal", "contribuyente", "contribuyentes", "factura", "facturacion",
    "cfdi", "homoclave", "fiscal", "tax id", "taxpayer", "invoice", "tax",
  ],
};

/** Lowercase and strip diacritics. Keeps string length (1:1 per UTF-16 unit) for ASCII + Latin-1 letters. */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const KEYWORD_RE: Readonly<Record<DataType, RegExp>> = Object.fromEntries(
  Object.entries(CONTEXT_KEYWORDS).map(([type, words]) => [
    type,
    new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "u"),
  ]),
) as Record<DataType, RegExp>;

/** True if a keyword for `type` appears in `text` (raw, not yet normalized). */
export function hasKeyword(type: DataType, text: string): boolean {
  return KEYWORD_RE[type].test(normalize(text));
}
