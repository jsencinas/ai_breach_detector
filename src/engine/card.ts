// Payment card numbers (PAN): 13 to 19 digits whose last digit is a Luhn check
// digit, starting with a card network's prefix (IIN ranges per ISO/IEC 7812, as
// published by the networks; see the table in CLAUDE.md). About 10% of random
// digit strings pass Luhn alone, so the prefix and length rules matter.

export type CardNetwork = "amex" | "diners" | "discover" | "jcb" | "maestro" | "mastercard" | "mir" | "unionpay" | "visa";

export interface CardResult {
  /** 13 to 19 digits after removing spaces and dashes. */
  readonly formatValid: boolean;
  readonly luhnValid: boolean;
  /** Network whose prefix and allowed lengths match, or null. */
  readonly network: CardNetwork | null;
}

/** Luhn (mod 10) check over a digit string, check digit included. */
export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

const between = (s: string, n: number, lo: number, hi: number): boolean => {
  const p = Number(s.slice(0, n));
  return p >= lo && p <= hi;
};

/** Order matters: the more specific ranges come first (e.g. Discover's 622126–622925 inside UnionPay's 62). */
const NETWORKS: readonly { network: CardNetwork; prefix: (s: string) => boolean; lengths: readonly number[] }[] = [
  { network: "amex", prefix: (s) => s.startsWith("34") || s.startsWith("37"), lengths: [15] },
  { network: "diners", prefix: (s) => between(s, 3, 300, 305) || s.startsWith("36") || s.startsWith("38") || s.startsWith("39"), lengths: [14, 15, 16, 17, 18, 19] },
  { network: "jcb", prefix: (s) => between(s, 4, 3528, 3589), lengths: [16, 17, 18, 19] },
  { network: "discover", prefix: (s) => s.startsWith("6011") || between(s, 3, 644, 649) || s.startsWith("65") || between(s, 6, 622126, 622925), lengths: [16, 17, 18, 19] },
  { network: "unionpay", prefix: (s) => s.startsWith("62"), lengths: [16, 17, 18, 19] },
  { network: "mir", prefix: (s) => between(s, 4, 2200, 2204), lengths: [16, 17, 18, 19] },
  { network: "mastercard", prefix: (s) => between(s, 2, 51, 55) || between(s, 4, 2221, 2720), lengths: [16] },
  { network: "maestro", prefix: (s) => s.startsWith("50") || between(s, 2, 56, 69), lengths: [13, 14, 15, 16, 17, 18, 19] },
  { network: "visa", prefix: (s) => s.startsWith("4"), lengths: [13, 16, 19] },
];

export function validateCard(input: string): CardResult {
  const s = input.replace(/[\s-]/g, "");
  if (!/^\d{13,19}$/.test(s)) return { formatValid: false, luhnValid: false, network: null };
  const n = NETWORKS.find((x) => x.prefix(s) && x.lengths.includes(s.length));
  return { formatValid: true, luhnValid: luhnValid(s), network: n?.network ?? null };
}
