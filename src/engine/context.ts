// Context keywords (Spanish + English). Matched case- and accent-insensitively
// on whole words. Keep entries lowercase and without accents.
import type { DataType } from "./types.ts";

export const CONTEXT_KEYWORDS: Readonly<Record<DataType, readonly string[]>> = {
  CARD: [
    "tarjeta", "tarjetas", "tdc", "tdd", "credito", "debito", "plastico", "visa", "mastercard", "master card",
    "amex", "american express", "carnet", "cvv", "cvc", "vence", "vencimiento", "expira", "expiracion",
    "card", "cards", "credit", "debit", "expiry", "expiration", "expires", "cardholder",
  ],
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

/**
 * Words that say a nearby code is an order, product or shipment reference, not personal data
 * (any type). They only count when no positive keyword is near the same match.
 */
export const NEGATIVE_KEYWORDS: readonly string[] = [
  "pedido", "pedidos", "orden", "ordenes", "lote", "lotes", "serie", "sku", "guia", "rastreo",
  "modelo", "inventario", "numero de parte", "codigo de barras", "ticket",
  "order", "orders", "batch", "serial", "tracking", "model", "inventory", "part number", "barcode",
  // Added with card detection (2026-12-03, tuned on the dev set): payment references and
  // confirmation numbers are often long digit strings that pass Luhn.
  "referencia", "folio", "confirmacion", "imei", "reference", "confirmation",
];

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

const NEGATIVE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${NEGATIVE_KEYWORDS.map(escape).join("|")})(?![\\p{L}\\p{N}])`,
  "u",
);

/** True if a word that marks order/product/shipment codes appears in `text` (raw). */
export function hasNegativeKeyword(text: string): boolean {
  return NEGATIVE_RE.test(normalize(text));
}

/** True if a keyword for `type` appears in `text` (raw, not yet normalized). */
export function hasKeyword(type: DataType, text: string): boolean {
  return KEYWORD_RE[type].test(normalize(text));
}
