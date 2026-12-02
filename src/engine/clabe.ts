// CLABE: 18 digits = bank (3) + plaza (3) + account (11) + check digit (1).
// Check digit: weights 3, 7, 1 repeated over the first 17 digits, keep the units
// digit of each product, check = (10 - sum mod 10) mod 10.
import { BANXICO_BANK_CODES } from "./banks.ts";

const WEIGHTS = [3, 7, 1] as const;

export interface ClabeResult {
  /** 18 digits after removing spaces and dashes. */
  readonly formatValid: boolean;
  readonly checksumValid: boolean;
  readonly bankCode: string | null;
  /** Bank code is in the official Banxico list. */
  readonly bankKnown: boolean;
}

/** Check digit for the first 17 digits of a CLABE. Throws on malformed input. */
export function clabeCheckDigit(first17: string): number {
  if (!/^\d{17}$/.test(first17)) throw new RangeError("expected 17 digits");
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    sum += (Number(first17[i]) * WEIGHTS[i % 3]!) % 10;
  }
  return (10 - (sum % 10)) % 10;
}

export function validateClabe(input: string): ClabeResult {
  const s = input.replace(/[\s-]/g, "");
  if (!/^\d{18}$/.test(s)) {
    return { formatValid: false, checksumValid: false, bankCode: null, bankKnown: false };
  }
  const bankCode = s.slice(0, 3);
  return {
    formatValid: true,
    checksumValid: clabeCheckDigit(s.slice(0, 17)) === Number(s[17]),
    bankCode,
    bankKnown: BANXICO_BANK_CODES.has(bankCode),
  };
}
