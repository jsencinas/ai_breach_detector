// Writes the fake payroll sheet used in the live demo to demo/nomina-demo.txt.
// Usage: node scripts/demo/generate.ts   (deterministic; a test checks the file matches)
//
// Invented people with RFC, CURP and CLABE built like the real ones (valid check digits,
// real bank codes) so the extension reacts as it would to a real sheet. Any match with a
// real person's ID is coincidental. Uses its own seed, not the evaluation set's.
import { writeFile } from "node:fs/promises";
import { Rng } from "../../src/eval/rng.ts";
import { curp, rfcPerson, clabe, type Person } from "../../src/eval/ids.ts";

export const DEMO_SEED = 777;

const STAFF: readonly (Omit<Person, "year" | "month" | "day"> & { role: string; born: [number, number, number]; bank: string; salary: number })[] = [
  { first: "Mariana", last1: "Esparza", last2: "Villalobos", sex: "M", state: "QT", role: "Contadora", born: [1991, 3, 14], bank: "012", salary: 28500 },
  { first: "Emiliano", last1: "Ochoa", last2: "Montiel", sex: "H", state: "JC", role: "Auxiliar contable", born: [1998, 11, 2], bank: "072", salary: 16200 },
  { first: "Itzel", last1: "Zamora", last2: "Calderón", sex: "M", state: "PL", role: "Recursos humanos", born: [1987, 6, 27], bank: "014", salary: 24800 },
  { first: "Joaquín", last1: "Ibarra", last2: "Núñez", sex: "H", state: "NL", role: "Nóminas", born: [1993, 9, 9], bank: "002", salary: 21300 },
  { first: "Ximena", last1: "Peña", last2: "Rojas", sex: "M", state: "DF", role: "Recepción", born: [2001, 1, 30], bank: "137", salary: 12900 },
];

export function demoSheet(): string {
  const rng = new Rng(DEMO_SEED);
  const money = (n: number): string => n.toLocaleString("en-US", { minimumFractionDigits: 2 });
  const rows = STAFF.map((s) => {
    const p: Person = { ...s, year: s.born[0], month: s.born[1], day: s.born[2] };
    const isr = Math.round(s.salary * 0.16 * 100) / 100;
    return [`${s.first} ${s.last1} ${s.last2}`, s.role, rfcPerson(rng, p), curp(rng, p), clabe(rng, s.bank), money(s.salary), money(isr), money(s.salary - isr)].join("\t");
  });
  return [
    "Hola, revisa esta nómina de la quincena y dime si el ISR y los netos cuadran:",
    "",
    ["Nombre", "Puesto", "RFC", "CURP", "CLABE", "Bruto", "ISR", "Neto"].join("\t"),
    ...rows,
    "",
  ].join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await writeFile(new URL("../../demo/nomina-demo.txt", import.meta.url), demoSheet());
  console.log(demoSheet());
}
