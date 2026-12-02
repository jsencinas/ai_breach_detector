// Synthetic RFC / CURP / CLABE built the way SAT and RENAPO build them (initials from
// the invented name, birth date, state), with correct check digits from the engine's
// own functions (pinned by the public test vectors). Generated at random: any match
// with a real person's ID is coincidental.
import { rfcCheckChar, curpCheckDigit, clabeCheckDigit, BANXICO_BANK_CODES } from "../engine/index.ts";
import type { Rng } from "./rng.ts";

export interface Person {
  readonly first: string;
  readonly last1: string;
  readonly last2: string | null;
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly sex: "H" | "M";
  readonly state: string; // CURP state code
}

const plain = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^A-Z]/g, "");
const VOWELS = "AEIOU";
const innerVowel = (w: string): string => [...w.slice(1)].find((c) => VOWELS.includes(c)) ?? "X";
const innerConsonant = (w: string): string => [...w.slice(1)].find((c) => !VOWELS.includes(c)) ?? "X";
const pad2 = (n: number): string => String(n).padStart(2, "0");
const yymmdd = (p: { year: number; month: number; day: number }): string => pad2(p.year % 100) + pad2(p.month) + pad2(p.day);
/** Compound first names ("María Guadalupe", "José Luis") use the second name, as RENAPO does. */
const givenForId = (first: string): string => {
  const parts = first.split(" ");
  return plain(parts.length > 1 && ["MARIA", "JOSE", "MA", "J"].includes(plain(parts[0]!)) ? parts[1]! : parts[0]!);
};

export function curp(rng: Rng, p: Person): string {
  const l1 = plain(p.last1), l2 = p.last2 ? plain(p.last2) : "", f = givenForId(p.first);
  const head = l1[0]! + innerVowel(l1) + (l2[0] ?? "X") + f[0]!;
  const diff = p.year < 2000 ? String(rng.int(0, 9)) : rng.chars(1, "ABCDEFGHIJ");
  const first17 = head + yymmdd(p) + p.sex + p.state + innerConsonant(l1) + (l2 ? innerConsonant(l2) : "X") + innerConsonant(f) + diff;
  return first17 + curpCheckDigit(first17);
}

const HOMOCLAVE = "123456789ABCDEFGHIJKLMNPQRSTUVWXYZ";

export function rfcPerson(rng: Rng, p: Person): string {
  const l1 = plain(p.last1), l2 = p.last2 ? plain(p.last2) : "", f = givenForId(p.first);
  const first12 = l1[0]! + innerVowel(l1) + (l2[0] ?? "X") + f[0]! + yymmdd(p) + rng.chars(2, HOMOCLAVE);
  return first12 + rfcCheckChar(first12 + "0"); // full length tells it "person"
}

const COMPANY_STOP = new Set(["DE", "DEL", "LA", "LOS", "LAS", "Y", "SA", "CV", "SC", "S", "A", "C", "V", "EL"]);

export function rfcCompany(rng: Rng, name: string, founded: { year: number; month: number; day: number }): string {
  const words = name.split(/[\s.,]+/).map(plain).filter((w) => w && !COMPANY_STOP.has(w));
  const letters = (words.length >= 3 ? words.slice(0, 3).map((w) => w[0]).join("") : (words.join("") + "XXX").slice(0, 3)).padEnd(3, "X");
  const first11 = letters + yymmdd(founded) + rng.chars(2, HOMOCLAVE);
  return first11 + rfcCheckChar(first11 + "0"); // 12 chars: "company" (left-padded)
}

const BANKS = [...BANXICO_BANK_CODES].sort();

export function clabe(rng: Rng, bank: string = rng.pick(BANKS)): string {
  const first17 = bank + rng.digits(14);
  return first17 + clabeCheckDigit(first17);
}

/** "002 010 07777777777 1" (one of the formats people paste). */
export const groupClabe = (c: string, sep = " "): string => [c.slice(0, 3), c.slice(3, 6), c.slice(6, 17), c.slice(17)].join(sep);

/** Breaks the check digit/char so the checksum fails but the format stays valid. */
export function typo(rng: Rng, id: string, kind: "RFC" | "CURP" | "CLABE"): string {
  const last = id.slice(-1);
  const pool = kind === "RFC" ? "0123456789A" : "0123456789";
  let next = last;
  while (next === last) next = rng.pick([...pool]);
  return id.slice(0, -1) + next;
}

/** Random date between two years (inclusive), always a real calendar date. */
export function date(rng: Rng, fromYear: number, toYear: number): { year: number; month: number; day: number } {
  const year = rng.int(fromYear, toYear), month = rng.int(1, 12);
  return { year, month, day: rng.int(1, new Date(Date.UTC(year, month, 0)).getUTCDate()) };
}
