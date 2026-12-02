// Synthetic benchmark corpus (principle 4): every name, address, company,
// email and phone below is invented. Emails use example.com/.org/.net;
// phones use fictional 555 numbers.
import type { Gold } from "./spans.ts";

export type Lang = "es" | "en" | "mixed";
export interface Sample {
  readonly lang: Lang;
  readonly text: string;
  readonly gold: readonly Gold[];
}

const P = (text: string): Gold => ({ cat: "PERSON", text });
const A = (text: string): Gold => ({ cat: "ADDRESS", text });
const O = (text: string): Gold => ({ cat: "ORG", text });
const E = (text: string): Gold => ({ cat: "EMAIL", text });
const T = (text: string): Gold => ({ cat: "PHONE", text });

/** Labelled set: quality comparison only. Not training data (keep it separate). */
export const QUALITY: readonly Sample[] = [
  // ---- Spanish (Mexican) ----
  { lang: "es", text: "Hola, soy Mariana Torres Ruiz y necesito ayuda con mi declaración anual.", gold: [P("Mariana Torres Ruiz")] },
  { lang: "es", text: "El contador Rodrigo Esparza Villalobos revisará la nómina de Abarrotes La Esperanza.", gold: [P("Rodrigo Esparza Villalobos"), O("Abarrotes La Esperanza")] },
  { lang: "es", text: "Envía el contrato a Calle Fresno 214, Colonia Jardines del Sur, Querétaro, Qro.", gold: [A("Calle Fresno 214, Colonia Jardines del Sur, Querétaro, Qro.")] },
  { lang: "es", text: "Mi correo es lucia.mendez@example.com y mi celular es 55 5550 1347.", gold: [E("lucia.mendez@example.com"), T("55 5550 1347")] },
  { lang: "es", text: "La paciente Guadalupe Ibarra Soto tiene cita el martes en Clínica Santa Fe del Bajío.", gold: [P("Guadalupe Ibarra Soto"), O("Clínica Santa Fe del Bajío")] },
  { lang: "es", text: "Favor de llamar al Lic. Ernesto Calderón al 81 5552 0098 para firmar la escritura.", gold: [P("Ernesto Calderón"), T("81 5552 0098")] },
  { lang: "es", text: "El inmueble está en Avenida de los Arcos 1520, interior 4, Guadalajara, Jalisco.", gold: [A("Avenida de los Arcos 1520, interior 4, Guadalajara, Jalisco")] },
  { lang: "es", text: "Resume este correo de Constructora Peñasco Azul sobre el pago atrasado de Joaquín Lira.", gold: [O("Constructora Peñasco Azul"), P("Joaquín Lira")] },
  { lang: "es", text: "Daniela Ochoa trabaja en Despacho Ochoa y Asociados; escríbele a daniela@ochoa-asociados.example.org.", gold: [P("Daniela Ochoa"), O("Despacho Ochoa y Asociados"), E("daniela@ochoa-asociados.example.org")] },
  { lang: "es", text: "Necesito una carta de recomendación para Sofía Montiel Arriaga, que vive en Privada Olmo 7, Puebla.", gold: [P("Sofía Montiel Arriaga"), A("Privada Olmo 7, Puebla")] },
  // ---- English ----
  { lang: "en", text: "Please draft a reply to Margaret Ellison about her overdue invoice.", gold: [P("Margaret Ellison")] },
  { lang: "en", text: "Our client Brightwater Logistics moved to 4418 Juniper Lane, Springfield.", gold: [O("Brightwater Logistics"), A("4418 Juniper Lane, Springfield")] },
  { lang: "en", text: "You can reach Dr. Samuel Okafor at s.okafor@example.net or (555) 014-2290.", gold: [P("Samuel Okafor"), E("s.okafor@example.net"), T("(555) 014-2290")] },
  { lang: "en", text: "Summarize the performance review for Priya Ramanathan from the Halcyon Analytics team.", gold: [P("Priya Ramanathan"), O("Halcyon Analytics")] },
  { lang: "en", text: "Ship the replacement part to 77 Harbor Road, Apt 3B, Portland.", gold: [A("77 Harbor Road, Apt 3B, Portland")] },
  { lang: "en", text: "Tom Becker called from 555-0187 asking about the lease.", gold: [P("Tom Becker"), T("555-0187")] },
  { lang: "en", text: "Write a welcome email for Elena Vasquez, who joins Northfield Dental Group next week.", gold: [P("Elena Vasquez"), O("Northfield Dental Group")] },
  { lang: "en", text: "Forward the payroll file to accounts@example.com before Friday.", gold: [E("accounts@example.com")] },
  // ---- Mixed / code-switched ----
  { lang: "mixed", text: "Can you translate this? Estimado Sr. Alberto Fuentes, le confirmamos su cita.", gold: [P("Alberto Fuentes")] },
  { lang: "mixed", text: "Please check the nómina for Verónica Salas, she works at Panadería El Trigal.", gold: [P("Verónica Salas"), O("Panadería El Trigal")] },
  { lang: "mixed", text: "Mándale el invoice a kevin.ortega@example.com, he's the new contador.", gold: [E("kevin.ortega@example.com")] },
  { lang: "mixed", text: "The tenant Ricardo Zamora pidió mover la entrega a Calle Nogal 88, Monterrey.", gold: [P("Ricardo Zamora"), A("Calle Nogal 88, Monterrey")] },
  { lang: "mixed", text: "Llama a Paola Reyes al 33 5551 4420, she has the signed contract.", gold: [P("Paola Reyes"), T("33 5551 4420")] },
  { lang: "mixed", text: "Our proveedor Distribuidora Cielo Norte sent the factura late again.", gold: [O("Distribuidora Cielo Norte")] },
  // ---- Hard negatives: no personal data ----
  { lang: "es", text: "El pedido 450012339871 sale mañana; la guía de rastreo es MX884120035.", gold: [] },
  { lang: "es", text: "¿Cómo calculo el ISR de un sueldo de 18,500 pesos mensuales?", gold: [] },
  { lang: "es", text: "Explícame la diferencia entre persona física y persona moral para el SAT.", gold: [] },
  { lang: "en", text: "Convert 1,250 USD to MXN using an exchange rate of 17.42.", gold: [] },
  { lang: "en", text: "Write a Python function that validates an 18-digit account number.", gold: [] },
  { lang: "en", text: "What are the best practices for storing passwords in a database?", gold: [] },
  { lang: "mixed", text: "Haz una tabla con columnas Fecha, Monto y Concepto for the monthly report.", gold: [] },
  { lang: "mixed", text: "Order SKU 7731-B-22 está agotado, suggest an alternative.", gold: [] },
];

/** Latency prompts: short, medium, long (all synthetic). */
const PAYROLL_ROW = (n: number, name: string, puesto: string, sueldo: string): string => `${n}. ${name}, ${puesto}, sueldo mensual ${sueldo} pesos, alta en IMSS vigente.`;
const ROWS = [
  ["Mariana Torres Ruiz", "auxiliar contable", "14,200"],
  ["Rodrigo Esparza Villalobos", "gerente de ventas", "32,500"],
  ["Guadalupe Ibarra Soto", "enfermera", "18,900"],
  ["Joaquín Lira Bermúdez", "chofer", "11,300"],
  ["Daniela Ochoa Prieto", "recepcionista", "10,800"],
  ["Sofía Montiel Arriaga", "diseñadora", "21,000"],
  ["Ernesto Calderón Vega", "abogado", "38,000"],
  ["Paola Reyes Durán", "cajera", "9,900"],
] as const;

export const LATENCY: Readonly<Record<"short" | "medium" | "long", string>> = {
  short: "Hola, soy Mariana Torres y necesito ayuda con mi declaración.",
  medium:
    "Please draft a polite email to Margaret Ellison at Brightwater Logistics. She asked to move the delivery to 4418 Juniper Lane, Springfield, " +
    "and wants a call back at (555) 014-2290. Mention that our contador, Rodrigo Esparza, will send the factura by Friday and that " +
    "the payment terms stay at 30 days. Keep it short, friendly, and in English, pero agrega una línea de despedida en español.",
  long:
    "Revisa esta nómina de Abarrotes La Esperanza (Calle Fresno 214, Colonia Jardines del Sur, Querétaro) y dime si hay errores:\n" +
    Array.from({ length: 2 }, (_, k) => ROWS.map(([n, p, s], i) => PAYROLL_ROW(k * ROWS.length + i + 1, n, p, s)).join("\n")).join("\n") +
    "\nContacto de nómina: lucia.mendez@example.com, 55 5550 1347.",
};
