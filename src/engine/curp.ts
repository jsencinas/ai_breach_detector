// CURP: 18 chars.
//   1-4   initials (2nd char is the first inner vowel, or X)
//   5-10  birth date YYMMDD
//   11    sex: H, M or X
//   12-13 state code (NE = born abroad)
//   14-16 inner consonants
//   17    differentiator: digit if born before 2000, letter if 2000 or later
//   18    check digit
// Check digit: sum of value(char) * (18 - position) over the first 17 chars, using
// the dictionary 0-9A-ZÑ (Ñ between N and O); check = (10 - sum mod 10) mod 10.
import { isRealDate } from "./date.ts";

const DICT = "0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ";

export const CURP_STATES: ReadonlySet<string> = new Set([
  "AS", "BC", "BS", "CC", "CL", "CM", "CS", "CH", "DF", "DG", "GT", "GR", "HG", "JC", "MC", "MN",
  "MS", "NT", "NL", "OC", "PL", "QT", "QR", "SP", "SL", "SR", "TC", "TS", "TL", "VZ", "YN", "ZS", "NE",
]);

const CURP_RE = /^[A-ZÑ][AEIOUX][A-ZÑ]{2}(\d{2})(\d{2})(\d{2})[HMX]([A-Z]{2})[B-DF-HJ-NP-TV-ZÑ]{3}([A-Z\d])(\d)$/u;

export interface CurpResult {
  /** Structure, birth date and state code are valid. Independent of the checksum. */
  readonly formatValid: boolean;
  readonly checksumValid: boolean;
}

export function curpCheckDigit(first17: string): number {
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    const v = DICT.indexOf(first17[i] ?? "");
    if (v < 0) throw new RangeError("invalid CURP character");
    sum += v * (18 - i);
  }
  return (10 - (sum % 10)) % 10;
}

export function validateCurp(input: string): CurpResult {
  const s = input.toUpperCase();
  const m = CURP_RE.exec(s);
  if (!m) return { formatValid: false, checksumValid: false };
  const [, yy, mm, dd, state, diff, check] = m as unknown as [string, string, string, string, string, string, string];
  const century = /\d/.test(diff) ? 1900 : 2000;
  const formatValid = CURP_STATES.has(state) && isRealDate(century + Number(yy), Number(mm), Number(dd));
  if (!formatValid) return { formatValid: false, checksumValid: false };
  return { formatValid, checksumValid: curpCheckDigit(s.slice(0, 17)) === Number(check) };
}
