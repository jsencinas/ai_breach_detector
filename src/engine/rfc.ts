// RFC: 13 chars for a person (4 letters) or 12 for a company (3 letters),
// followed by a date YYMMDD and a 3-char homoclave whose last char is a check digit.
// Check digit: mod 11 over the first 12 chars (company: left-pad with a space),
// weights 13 down to 2, SAT dictionary; 11 - (sum mod 11): 11 -> "0", 10 -> "A".
import { isRealDate } from "./date.ts";

const DICT = "0123456789ABCDEFGHIJKLMN&OPQRSTUVWXYZ Ñ";

/** Generic RFCs published by SAT: national (XAXX...) and foreign (XEXX...). */
export const GENERIC_RFCS: ReadonlySet<string> = new Set(["XAXX010101000", "XEXX010101000"]);

const RFC_RE = /^([A-ZÑ&]{3,4})(\d{2})(\d{2})(\d{2})[A-Z\d]{2}[A\d]$/u;

export interface RfcResult {
  /** Structure and date are valid. Independent of the checksum. */
  readonly formatValid: boolean;
  /** Check digit matches, or the RFC is a generic SAT code. */
  readonly checksumValid: boolean;
  readonly kind: "person" | "company" | null;
  /** XAXX010101000 or XEXX010101000: public codes, not personal data. */
  readonly generic: boolean;
}

export function rfcCheckChar(rfc: string): string {
  const base = (rfc.length === 12 ? " " + rfc : rfc).slice(0, 12);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const v = DICT.indexOf(base[i] ?? "");
    if (v < 0) throw new RangeError("invalid RFC character");
    sum += v * (13 - i);
  }
  const r = 11 - (sum % 11);
  return r === 11 ? "0" : r === 10 ? "A" : String(r);
}

const INVALID: RfcResult = { formatValid: false, checksumValid: false, kind: null, generic: false };

export function validateRfc(input: string): RfcResult {
  const s = input.toUpperCase();
  const m = RFC_RE.exec(s);
  if (!m) return INVALID;
  const [, letters, yy, mm, dd] = m as unknown as [string, string, string, string, string];
  const y = Number(yy), mo = Number(mm), d = Number(dd);
  // The century is not encoded; accept the date if it exists in either one.
  if (!isRealDate(1900 + y, mo, d) && !isRealDate(2000 + y, mo, d)) return INVALID;
  const kind = letters.length === 4 ? "person" : "company";
  const generic = GENERIC_RFCS.has(s);
  // XAXX010101000 fails mod 11 by design; it is accepted as a special case.
  const checksumValid = generic || rfcCheckChar(s) === s.slice(-1);
  return { formatValid: true, checksumValid, kind, generic };
}
