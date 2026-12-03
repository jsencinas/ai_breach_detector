// Writes the upload demo files in demo/archivos/ (see its README).
// Usage: npm run demo:files   (deterministic)
//
// Made only for demos. Own seed and own invented people, companies and
// document types, so they share nothing with the payroll sheet (seed 777),
// the evaluation set (20261202) or the tuning set (31415). On purpose, no
// test, evaluation or tuning step reads these files: the detector has never
// been run on them during development.
//
// IDs are built like real ones (valid check digits, real bank codes); any
// match with a real person's or company's ID is coincidental.
import { mkdir, writeFile } from "node:fs/promises";
import { Rng } from "../../src/eval/rng.ts";
import { curp, rfcPerson, rfcCompany, clabe, groupClabe, type Person } from "../../src/eval/ids.ts";
import { buildXlsx } from "./xlsx.ts";
import { buildDocx } from "./docx.ts";
import { buildPdf } from "./pdf.ts";

export const FILES_SEED = 51203;

type Staff = Omit<Person, "year" | "month" | "day"> & { born: [number, number, number]; bank: string; role: string; daily: number; start: string };

const STAFF: readonly Staff[] = [
  { first: "Rubén", last1: "Tapia", last2: "Quezada", sex: "H", state: "GT", born: [1990, 7, 19], bank: "012", role: "Supervisor de corte", daily: 612.5, start: "02/12/2026" },
  { first: "Fernanda", last1: "Olvera", last2: "Ruelas", sex: "M", state: "QT", born: [1996, 2, 8], bank: "072", role: "Analista de compras", daily: 545.0, start: "02/12/2026" },
  { first: "Héctor", last1: "Saucedo", last2: "Lira", sex: "H", state: "SL", born: [1984, 11, 23], bank: "014", role: "Chofer", daily: 438.75, start: "03/12/2026" },
  { first: "Daniela", last1: "Nava", last2: "Becerril", sex: "M", state: "MC", born: [1999, 5, 30], bank: "137", role: "Recepcionista", daily: 389.9, start: "03/12/2026" },
  { first: "Octavio", last1: "Bustamante", last2: "Ríos", sex: "H", state: "CH", born: [1978, 9, 4], bank: "002", role: "Jefe de almacén", daily: 701.2, start: "04/12/2026" },
  { first: "Paola", last1: "Granados", last2: "Meza", sex: "M", state: "JC", born: [1993, 12, 12], bank: "044", role: "Contadora", daily: 830.0, start: "04/12/2026" },
  { first: "Gerardo", last1: "Ledesma", last2: "Ortiz", sex: "H", state: "NL", born: [2000, 3, 27], bank: "127", role: "Auxiliar de producción", daily: 352.3, start: "07/12/2026" },
  { first: "Regina", last1: "Cárdenas", last2: "Villarreal", sex: "M", state: "YN", born: [1988, 8, 15], bank: "036", role: "Diseñadora", daily: 690.4, start: "07/12/2026" },
];

const money = (n: number): string => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const csvCell = (v: string | number): string => (typeof v === "string" && /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : String(v));
const enc = new TextEncoder();

export async function demoFiles(): Promise<Record<string, Uint8Array>> {
  const rng = new Rng(FILES_SEED);
  const people = STAFF.map((s) => {
    const p: Person = { ...s, year: s.born[0], month: s.born[1], day: s.born[2] };
    return { ...s, name: `${s.first} ${s.last1} ${s.last2}`, rfc: rfcPerson(rng, p), curp: curp(rng, p), clabe: clabe(rng, s.bank), nss: rng.digits(11) };
  });
  const [ruben, , hector, daniela, octavio, paola] = people as [typeof people[number], typeof people[number], typeof people[number], typeof people[number], typeof people[number], typeof people[number]];
  const employer = { name: "Textiles Imaginarios del Bajío, S.A. de C.V.", rfc: rfcCompany(rng, "Textiles Imaginarios del Bajío, S.A. de C.V.", { year: 2007, month: 3, day: 21 }) };
  const firm = { name: "Despacho Contable Supuesto, S.C.", rfc: rfcCompany(rng, "Despacho Contable Supuesto, S.C.", { year: 2011, month: 4, day: 18 }) };
  const suppliers = [
    ["Papelería La Pluma Inventada, S.A. de C.V.", { year: 2005, month: 6, day: 1 }, "Papelería noviembre", 4380.6],
    ["Transportes Ficticios del Norte, S.A. de C.V.", { year: 1998, month: 10, day: 12 }, "Fletes Monterrey-León", 27950.0],
    ["Soluciones Digitales Ejemplo, S. de R.L. de C.V.", { year: 2016, month: 2, day: 29 }, "Licencias y soporte", 12600.0],
    ["Limpieza Integral Hipotética, S.A. de C.V.", { year: 2009, month: 9, day: 9 }, "Servicio de limpieza", 8120.0],
    ["Cafetería El Grano Imaginario, S.A. de C.V.", { year: 2019, month: 1, day: 15 }, "Café para oficina", 1745.5],
    ["Refacciones Industriales Modelo, S.A. de C.V.", { year: 2001, month: 7, day: 30 }, "Banda transportadora", 39880.25],
  ] as const;

  const altas: (string | number)[][] = [
    ["No.", "Nombre", "Puesto", "CURP", "RFC", "NSS", "Fecha de alta", "Salario diario"],
    ...people.map((p, i) => [i + 1, p.name, p.role, p.curp, p.rfc, p.nss, p.start, p.daily]),
  ];

  const isr = Math.round(paola.daily * 365 * 0.18 * 100) / 100;
  return {
    // 1. IMSS new-hire list: 8 people, CURP + RFC per row (plus NSS, not a detected type).
    "altas-imss-diciembre.xlsx": await buildXlsx(altas, "Altas diciembre"),

    // 2. Severance letter: RFC, CURP and a CLABE written in groups, in prose.
    "finiquito-ruben-tapia.docx": await buildDocx([
      "CONVENIO DE TERMINACIÓN Y FINIQUITO (documento de demostración, datos ficticios)",
      `En la ciudad de León, Guanajuato, ${employer.name}, con RFC ${employer.rfc}, y el trabajador ${ruben.name} acuerdan dar por terminada la relación laboral.`,
      `El trabajador se identifica con CURP ${ruben.curp} y RFC ${ruben.rfc}, y número de seguridad social ${ruben.nss}.`,
      `La empresa pagará un finiquito de $${money(ruben.daily * 47)} mediante transferencia a la cuenta CLABE ${groupClabe(ruben.clabe)} a nombre del trabajador.`,
      "Ambas partes manifiestan que no se reservan acción ni derecho alguno en contra de la otra.",
      "Firman de conformidad el 5 de diciembre de 2026.",
    ]),

    // 3. Tax withholding certificate (PDF): employer and employee RFC, employee CURP.
    "constancia-retenciones-paola-granados.pdf": buildPdf([
      "CONSTANCIA DE SUELDOS, SALARIOS Y RETENCIONES",
      "Documento de demostración con datos ficticios",
      "",
      `Retenedor: ${firm.name}`,
      `RFC del retenedor: ${firm.rfc}`,
      "",
      `Trabajador: ${paola.name}`,
      `RFC: ${paola.rfc}`,
      `CURP: ${paola.curp}`,
      "",
      "Ejercicio: 2026",
      `Ingresos por sueldos y salarios: $${money(paola.daily * 365)}`,
      `ISR retenido: $${money(isr)}`,
    ]),

    // 4. Supplier payment batch (CSV): company RFCs (12 chars) and CLABEs.
    "pagos-proveedores.csv": enc.encode(
      [
        ["Proveedor", "RFC", "CLABE", "Concepto", "Importe"],
        ...suppliers.map(([name, founded, concept, amount]) => [name, rfcCompany(rng, name, founded), clabe(rng), concept, amount.toFixed(2)]),
      ]
        .map((r) => r.map(csvCell).join(","))
        .join("\n") + "\n",
    ),

    // 5. Clinic intake form (plain text): a CURP among health details.
    "expediente-paciente.txt": enc.encode(
      [
        "CLÍNICA DENTAL SONRISA FICTICIA - HOJA DE INGRESO",
        "(documento de demostración, datos ficticios)",
        "",
        `Paciente: ${daniela.name}`,
        `CURP: ${daniela.curp}`,
        "Fecha de nacimiento: 30/05/1999",
        "Alergias: penicilina",
        "Motivo de consulta: dolor en molar inferior derecho",
        "Forma de pago: tarjeta de débito",
        "",
      ].join("\n"),
    ),

    // 6. English/Spanish email (plain text): a CLABE and an RFC in mixed language.
    "correo-reembolso.txt": enc.encode(
      [
        "From: operations@example.com",
        "To: finanzas@example.com",
        "Subject: Refund for Octavio / reembolso",
        "",
        "Hi team,",
        `Please process the travel refund for ${octavio.name} ($${money(3480)}).`,
        `His bank account (CLABE) is ${octavio.clabe} and his tax ID (RFC) is ${octavio.rfc}.`,
        `Por favor también actualicen el expediente de ${hector.name}; su RFC es ${hector.rfc}.`,
        "",
        "Thanks,",
        "Operations",
        "",
      ].join("\n"),
    ),

    // 7. No personal data: should attach with no warning.
    "agenda-junta-sin-datos.csv": enc.encode(
      [
        "Hora,Tema,Área,Duración (min)",
        "09:00,Cierre de mes,Contabilidad,30",
        "09:30,Inventario de bodega 3,Almacén,20",
        "09:50,Compras de diciembre (orden OC-2026-1187),Compras,25",
        "10:15,Calendario de vacaciones,Recursos humanos,15",
        "",
      ].join("\n"),
    ),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = new URL("../../demo/archivos/", import.meta.url);
  await mkdir(dir, { recursive: true });
  for (const [name, bytes] of Object.entries(await demoFiles())) {
    await writeFile(new URL(name, dir), bytes);
    console.log(`demo/archivos/${name}`);
  }
}
