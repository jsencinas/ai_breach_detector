// Generates the synthetic evaluation set (principle 4: everything is invented).
// Deterministic for a given seed. NEVER use this set (or this seed) for training:
// it must stay separate from training data (CLAUDE.md, Evaluation).
import { Builder, type Doc, type Kind, type Lang, type RuleType } from "./doc.ts";
import { Rng } from "./rng.ts";
import { card, clabe, curp, date, groupCard, groupClabe, rfcCompany, rfcPerson, typo, withLuhn, type Person } from "./ids.ts";
import * as V from "./vocab.ts";

export const EVAL_SEED = 20261202;
export const DOCS_PER_LANG = 240;
/** Card documents per language, appended after the others from their own random stream (added 2026-12-03). */
export const CARD_DOCS_PER_LANG = 110;

interface Who {
  readonly person: Person;
  readonly name: string;
  readonly first: string;
}

class Ctx {
  readonly rng: Rng;
  readonly lang: Lang;
  constructor(rng: Rng, lang: Lang) {
    this.rng = rng;
    this.lang = lang;
  }
  /** Picks the Spanish or English phrasing; mixed text switches at random per phrase. */
  L(es: string | readonly string[], en: string | readonly string[]): string {
    const useEs = this.lang === "es" || (this.lang === "mixed" && this.rng.chance(0.5));
    const v = useEs ? es : en;
    return typeof v === "string" ? v : this.rng.pick(v);
  }
  get spanishish(): boolean {
    return this.lang !== "en" || this.rng.chance(0.4); // Mexican names are common in English docs too
  }
  who(): Who {
    const r = this.rng;
    const sex = r.chance(0.5) ? "M" : "H";
    const d = date(r, 1955, 2004);
    if (this.spanishish) {
      const firstPool = sex === "M" ? V.ES_FIRST_F : V.ES_FIRST_M;
      const first = r.chance(0.15) ? `${sex === "M" ? "María" : "José"} ${r.pick(firstPool)}` : r.pick(firstPool);
      const last1 = r.pick(V.ES_SURNAMES), last2 = r.pick(V.ES_SURNAMES);
      const person: Person = { first, last1, last2, ...d, sex, state: r.pick(V.MX_CITIES)[2] };
      const name = r.chance(0.6) ? `${first} ${last1} ${last2}` : `${first} ${last1}`;
      return { person, name, first };
    }
    const first = r.pick(V.EN_FIRST), last1 = r.pick(V.EN_LAST);
    // A foreign-born person working in Mexico still gets a CURP/RFC (state "NE").
    const person: Person = { first, last1, last2: null, ...d, sex, state: "NE" };
    return { person, name: `${first} ${last1}`, first };
  }
  company(): string {
    const r = this.rng;
    if (this.lang === "en" && r.chance(0.5)) return r.pick(V.EN_COMPANY_PATTERNS)(r.pick(V.EN_COMPANY_WORDS), r.pick(V.EN_LAST));
    return r.pick(V.ES_COMPANY_PATTERNS)(r.pick(V.ES_COMPANY_WORDS), r.pick(V.ES_SURNAMES));
  }
  address(): string {
    const r = this.rng;
    if (this.lang === "en" && r.chance(0.5)) {
      const [city, st] = r.pick(V.EN_CITIES);
      return `${r.int(10, 9800)} ${r.pick(V.EN_STREETS)}${r.chance(0.3) ? `, Apt ${r.int(1, 30)}${r.pick(["A", "B", "C"])}` : ""}, ${city}, ${st} ${r.digits(5)}`;
    }
    const [city, st] = r.pick(V.MX_CITIES);
    const parts = [`${r.pick(V.ES_STREETS)} ${r.int(1, 2500)}`];
    if (r.chance(0.3)) parts.push(`interior ${r.int(1, 12)}`);
    parts.push(`${r.chance(0.5) ? "Col." : "Colonia"} ${r.pick(V.ES_COLONIAS)}`);
    if (r.chance(0.5)) parts.push(`C.P. ${r.digits(5)}`);
    parts.push(`${city}, ${st}`);
    return parts.join(", ");
  }
  email(w: Who): string {
    const user = w.name.split(" ").slice(0, 2).join(".").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    return `${this.rng.chance(0.7) ? user : user.replace(".", "")}@${this.rng.pick(["example.com", "example.org", "example.net", "correo.example.com"])}`;
  }
  phone(): string {
    const r = this.rng;
    if (this.lang === "en" && r.chance(0.4)) return r.pick([`(555) 01${r.digits(1)}-${r.digits(4)}`, `555-01${r.digits(2)}`]);
    const area = r.pick(["55", "33", "81", "442", "222", "999"]);
    const local = area.length === 2 ? `5${r.digits(3)} ${r.digits(4)}` : `55${r.digits(1)} ${r.digits(4)}`;
    return r.pick([`${area} ${local}`, `+52 ${area} ${local}`, `(${area}) ${local.replace(" ", "-")}`, `${area}${local.replace(" ", "")}`]);
  }

  // ---- IDs with realistic variants ----
  private id(b: Builder, type: RuleType, value: string, opts: { allowLower?: boolean } = {}): void {
    const r = this.rng;
    if (r.chance(0.08)) return void b.e(type, typo(r, value, type), "typo");
    if (type === "CLABE" && r.chance(0.2)) return void b.e(type, groupClabe(value, r.pick([" ", "-"])), "grouped");
    if (opts.allowLower !== false && type !== "CLABE" && r.chance(0.08)) return void b.e(type, value.toLowerCase(), "lowercase");
    b.e(type, value);
  }
  rfc(b: Builder, w: Who): void {
    this.id(b, "RFC", rfcPerson(this.rng, w.person));
  }
  rfcCo(b: Builder, name: string): void {
    const v = rfcCompany(this.rng, name, date(this.rng, 1975, 2022));
    if (this.rng.chance(0.08)) return void b.e("RFC", typo(this.rng, v, "RFC"), "typo");
    b.e("RFC", v, "company");
  }
  curp(b: Builder, w: Who): void {
    this.id(b, "CURP", curp(this.rng, w.person));
  }
  clabe(b: Builder): void {
    this.id(b, "CLABE", clabe(this.rng));
  }
  /** A card number: grouped like people write it most of the time, sometimes with a broken check digit. */
  card(b: Builder): void {
    const r = this.rng;
    const { value } = card(r);
    if (r.chance(0.08)) return void b.e("CARD", typo(r, value, "CARD"), "typo");
    if (r.chance(0.55)) return void b.e("CARD", groupCard(value, r.chance(0.8) ? " " : "-"), "grouped");
    b.e("CARD", value);
  }
  expiry(): string {
    return `${String(this.rng.int(1, 12)).padStart(2, "0")}/${this.rng.int(27, 32)}`;
  }
  /** A card-shaped number (network prefix, valid Luhn) that is not a card. */
  cardShaped(): string {
    return withLuhn(this.rng.pick(["4", "5", "6"]) + this.rng.digits(14));
  }
  money(): string {
    return `${this.rng.int(3, 95)},${this.rng.int(100, 999)}.${this.rng.pick(["00", "50", "75"])}`;
  }
  uuid(): string {
    const h = "0123456789ABCDEF";
    return [8, 4, 4, 4, 12].map((n) => this.rng.chars(n, h)).join("-");
  }
}

type Template = (b: Builder, c: Ctx) => void;

// ---------------------------------------------------------------------------------
const T: Partial<Record<Kind, Template>> = {
  "chat-id": (b, c) => {
    const w = c.who();
    const type = c.rng.pick(["RFC", "CURP", "CLABE"] as const);
    b.t(c.L(["Hola, ", "Buenas tardes. ", ""], ["Hi, ", "Hello! ", ""]));
    if (type === "RFC") {
      b.t(c.L(["mi RFC es ", "este es mi RFC: ", "tengo el RFC "], ["my RFC is ", "my Mexican tax ID (RFC) is ", "here's my tax ID: "]));
      c.rfc(b, w);
      b.t(c.L([". ¿Cómo hago una factura para mi cliente?", ". ¿Me ayudas a llenar la declaración anual?", " y necesito saber mi régimen fiscal."], [". How do I issue an invoice to my client?", ". Can you help me file my annual return?", ", what tax regime am I in?"]));
    } else if (type === "CURP") {
      b.t(c.L(["mi CURP es ", "te paso mi CURP: ", "la CURP de mi hijo es "], ["my CURP is ", "my national ID (CURP) is ", "here's the CURP: "]));
      c.curp(b, w);
      b.t(c.L([". ¿Está bien escrita?", ", ¿qué trámites puedo hacer con ella?", ". ¿Cómo la imprimo?"], [". Is it written correctly?", ". What can I do with it?", ". How do I print it?"]));
    } else {
      b.t(c.L(["mi CLABE es ", "para la transferencia usa la cuenta CLABE ", "deposítame a la CLABE "], ["my CLABE is ", "please wire it to bank account ", "send the payment to CLABE "]));
      c.clabe(b);
      b.t(c.L([". ¿Me redactas el mensaje para mi cliente?", ", gracias.", ". Escribe un recordatorio de pago amable."], [". Can you write the message to my client?", ", thanks.", ". Write a polite payment reminder."]));
    }
  },

  "chat-id-nocontext": (b, c) => {
    const w = c.who();
    const type = c.rng.pick(["RFC", "CURP", "CLABE"] as const);
    b.t(c.L(["Revisa si esto está bien escrito: ", "Corrige el formato: ", "¿Esto es válido? "], ["Check if this is written right: ", "Fix the formatting: ", "Is this valid? "]));
    if (type === "RFC") c.rfc(b, w);
    else if (type === "CURP") c.curp(b, w);
    else c.clabe(b);
  },

  payroll: (b, c) => {
    const n = c.rng.int(3, 8);
    const pipe = c.rng.chance(0.4);
    const cols = c.L(["Nombre,RFC,CURP,CLABE,Sueldo", "Empleado,RFC,CURP,Cuenta CLABE,Sueldo mensual"], ["Name,RFC,CURP,CLABE,Salary", "Employee,Tax ID (RFC),CURP,CLABE,Monthly pay"]);
    b.t(c.L(["Revisa esta nómina y dime si hay errores:\n", "Calcula el ISR de cada empleado:\n", "Ordena por sueldo:\n"], ["Check this payroll for errors:\n", "Compute the withholding for each employee:\n", "Sort by salary:\n"]));
    const sep = pipe ? " | " : ",";
    b.t(cols.split(",").join(sep) + "\n");
    for (let i = 0; i < n; i++) {
      const w = c.who();
      b.e("PERSON", w.name).t(sep);
      c.rfc(b, w);
      b.t(sep);
      c.curp(b, w);
      b.t(sep);
      c.clabe(b);
      b.t(`${sep}${pipe ? c.money() : `"${c.money()}"`}\n`); // quote: amounts contain commas
    }
  },

  "invoice-email": (b, c) => {
    const client = c.who(), sender = c.who(), co = c.company();
    b.t(c.L("Asunto: Factura ", "Subject: Invoice ")).t(`${c.rng.pick(["A", "F", "B"])}-${c.rng.int(100, 9999)}\n\n`);
    b.t(c.L("Estimado(a) ", "Dear ")).e("PERSON", client.name).t(":\n\n");
    b.t(c.L("Le enviamos la factura emitida por ", "Attached is the invoice issued by ")).e("ORG", co).t(c.L(", RFC ", ", tax ID (RFC) "));
    c.rfcCo(b, co);
    if (c.rng.chance(0.25)) {
      b.t(c.L(", a público en general con RFC ", ", to the general public, RFC ")).d("generic-rfc", c.rng.pick(["XAXX010101000", "XEXX010101000"]));
    } else {
      b.t(c.L(", a su nombre con RFC ", ", to your name with RFC "));
      c.rfc(b, client);
    }
    b.t(c.L(". Folio fiscal: ", ". Fiscal folio (UUID): ")).d("uuid", c.uuid());
    b.t(c.L(`. Total: $${c.money()} MXN.\n\n`, `. Total: $${c.money()} MXN.\n\n`));
    b.t(c.L("Puede pagar por transferencia a la CLABE ", "You can pay by bank transfer to CLABE "));
    c.clabe(b);
    b.t(c.L(" a nombre de la empresa.\n\nSaludos,\n", " in the company's name.\n\nBest regards,\n")).e("PERSON", sender.name).t("\n");
    if (c.rng.chance(0.6)) b.t(c.L("Tel. ", "Phone ")).e("PHONE", c.phone()).t("\n");
    b.t(c.L("Ayúdame a responder este correo confirmando el pago.", "Help me reply confirming the payment."));
  },

  "support-chat": (b, c) => {
    const w = c.who();
    b.t(c.L("Resume esta conversación de soporte:\n", "Summarize this support chat:\n"));
    b.t(c.L("Agente: Buen día, ¿con quién tengo el gusto?\nCliente: Soy ", "Agent: Good morning, who am I speaking with?\nCustomer: I'm ")).e("PERSON", w.name).t(".\n");
    b.t(c.L("Agente: ¿Me confirma su CURP para validar su identidad?\nCliente: Claro, es ", "Agent: Can you confirm your CURP to verify your identity?\nCustomer: Sure, it's "));
    c.curp(b, w);
    b.t(c.L(".\nAgente: Gracias. ¿Un correo de contacto?\nCliente: ", ".\nAgent: Thanks. A contact email?\nCustomer: ")).e("EMAIL", c.email(w));
    if (c.rng.chance(0.6)) b.t(c.L(" y mi celular es ", " and my cell is ")).e("PHONE", c.phone());
    b.t(c.L(".\nAgente: Listo, su reembolso llegará en 5 días hábiles.", ".\nAgent: Done, your refund will arrive in 5 business days."));
    if (c.rng.chance(0.4)) {
      b.t(c.L("\nCliente: Deposítenlo a mi cuenta CLABE ", "\nCustomer: Please deposit it to my CLABE "));
      c.clabe(b);
      b.t(".");
    }
  },

  "hr-form": (b, c) => {
    const w = c.who();
    b.t(c.L("Llena el contrato con estos datos del nuevo empleado:\n", "Fill in the contract with the new hire's details:\n"));
    b.t(c.L("Nombre completo: ", "Full name: ")).e("PERSON", w.name).t("\n");
    b.t("CURP: ");
    c.curp(b, w);
    b.t("\nRFC: ");
    c.rfc(b, w);
    b.t(c.L("\nDomicilio: ", "\nAddress: ")).e("ADDRESS", c.address()).t("\n");
    b.t(c.L("Teléfono: ", "Phone: ")).e("PHONE", c.phone()).t("\n");
    b.t(c.L("Cuenta CLABE para nómina: ", "Payroll bank account (CLABE): "));
    c.clabe(b);
    b.t(c.L(`\nPuesto: ${c.rng.pick(["auxiliar contable", "recepcionista", "chofer", "gerente"])}`, `\nRole: ${c.rng.pick(["accounting clerk", "receptionist", "driver", "manager"])}`));
  },

  clinic: (b, c) => {
    const w = c.who(), clinic = c.company();
    b.t(c.L("Redacta un resumen de la consulta:\n", "Write a visit summary:\n"));
    b.t(c.L("Paciente: ", "Patient: ")).e("PERSON", w.name).t(c.L(", CURP ", ", CURP "));
    c.curp(b, w);
    b.t(c.L("\nDomicilio: ", "\nHome address: ")).e("ADDRESS", c.address());
    b.t(c.L("\nTel: ", "\nPhone: ")).e("PHONE", c.phone());
    b.t(c.L("\nAtendido en ", "\nSeen at ")).e("ORG", clinic);
    b.t(c.L(". Motivo: dolor de espalda de 3 semanas, sin fiebre.", ". Reason: back pain for 3 weeks, no fever."));
  },

  notary: (b, c) => {
    const a = c.who(), z = c.who();
    b.t(c.L("Revisa la redacción de esta escritura: ", "Proofread this deed: "));
    b.t(c.L("Comparecen ", "Appearing: ")).e("PERSON", a.name).t(c.L(", con RFC ", ", tax ID (RFC) "));
    c.rfc(b, a);
    b.t(c.L(", en su carácter de vendedor, y ", ", as seller, and ")).e("PERSON", z.name).t(c.L(", con CURP ", ", CURP "));
    c.curp(b, z);
    b.t(c.L(", como comprador, respecto del inmueble ubicado en ", ", as buyer, regarding the property at ")).e("ADDRESS", c.address());
    b.t(c.L(`, por la cantidad de $${c.money()} pesos.`, `, for $${c.money()} pesos.`));
  },

  "names-only": (b, c) => {
    const w = c.who(), co = c.company();
    switch (c.rng.int(0, 3)) {
      case 0:
        b.t(c.L("Escribe una carta de recomendación para ", "Write a recommendation letter for ")).e("PERSON", w.name).t(c.L(", que trabajó 4 años en ", ", who worked 4 years at ")).e("ORG", co).t(".");
        break;
      case 1:
        b.t(c.L("Envía el contrato a ", "Send the contract to ")).e("PERSON", w.name).t(c.L(" a la dirección ", " at ")).e("ADDRESS", c.address()).t(".");
        break;
      case 2:
        b.t(c.L("Contacta a ", "Reach out to ")).e("PERSON", w.name).t(c.L(" en ", " at ")).e("EMAIL", c.email(w)).t(c.L(" o al ", " or ")).e("PHONE", c.phone()).t(c.L(" sobre el adeudo de ", " about the balance owed by ")).e("ORG", co).t(".");
        break;
      default:
        b.t(c.L("Resume el correo de ", "Summarize the email from ")).e("ORG", co).t(c.L(" sobre el pago atrasado de ", " about the late payment from ")).e("PERSON", w.name).t(".");
    }
  },

  "negative-numeric": (b, c) => {
    const r = c.rng;
    switch (r.int(0, 5)) {
      case 0:
        b.t(c.L("El pedido ", "Order ")).d("order-number", r.digits(18)).t(c.L(" sale mañana; la guía de rastreo es ", " ships tomorrow; tracking number ")).d("tracking", `1Z${r.chars(16, "0123456789ABCDEFGHJKLMNPRSTUVWXYZ")}`).t(".");
        break;
      case 1:
        // A checksum-valid 18-digit number with a real bank prefix, used as an order id.
        b.t(c.L("¿Por qué no llegó el pedido número ", "Why hasn't order number ")).d("order-number-checksum-valid", clabe(r)).t(c.L("? Ya pasaron 10 días.", " arrived? It's been 10 days."));
        break;
      case 2:
        b.t(c.L("Haz una tabla con estos productos:\n", "Make a table with these products:\n"));
        for (let i = 0; i < r.int(3, 6); i++) {
          const d = date(r, 1990, 2025);
          const code = `${r.chars(4, "ABCDEFGHJKLMNPRSTUVWXYZ")}${String(d.year % 100).padStart(2, "0")}${String(d.month).padStart(2, "0")}${String(d.day).padStart(2, "0")}${r.chars(3, "0123456789ABCDEFGHJKLMNPRSTUVWXYZ")}`;
          b.t(c.L("Lote ", "Batch ")).d("sku-rfc-shaped", code).t(`, ${r.int(1, 500)} ${c.L("piezas", "units")}, $${c.money()}\n`);
        }
        break;
      case 3:
        b.t(c.L("Convierte $", "Convert $")).t(`${r.int(100, 99999)}`).t(c.L(" pesos a dólares con un tipo de cambio de 17.", " pesos to USD at an exchange rate of 17.")).t(`${r.int(10, 99)}.`);
        break;
      case 4:
        b.t(c.L("Valida el folio fiscal ", "Validate the fiscal folio ")).d("uuid", c.uuid()).t(c.L(" de la factura del mes pasado.", " of last month's invoice."));
        break;
      default: {
        const d = date(r, 1990, 2025);
        const serial = `${r.chars(4, "ABCDEFGHJKLMNPRSTUVWXYZ")}${String(d.year % 100).padStart(2, "0")}${String(d.month).padStart(2, "0")}${String(d.day).padStart(2, "0")}${r.pick(["H", "M"])}${r.pick(["NL", "JC", "DF"])}${r.chars(3, "BCDFGHJKLMNPRSTVWXZ")}${r.digits(2)}`;
        b.t(c.L("El número de serie del equipo es ", "The device serial number is ")).d("serial-curp-shaped", serial).t(c.L(". ¿Sigue en garantía?", ". Is it still under warranty?"));
      }
    }
  },

  "negative-plain": (b, c) => {
    b.t(
      c.L(
        [
          "¿Cómo calculo el ISR de un sueldo mensual de 18,500 pesos?",
          "Explícame la diferencia entre persona física y persona moral para el SAT.",
          "¿Qué documentos necesito para tramitar mi CURP por primera vez?",
          "¿Cuánto tarda una transferencia SPEI entre bancos?",
          "Dame una receta de enchiladas verdes para 6 personas.",
          "¿Qué es una cuenta CLABE y para qué sirve?",
          "Escribe un correo para pedir vacaciones la próxima semana.",
          "¿Cómo se calcula el aguinaldo según la Ley Federal del Trabajo?",
        ],
        [
          "How do I calculate income tax on a monthly salary of 18,500 pesos?",
          "Explain the difference between an individual and a company for Mexican taxes.",
          "What documents do I need to get a CURP for the first time?",
          "How long does a bank transfer between Mexican banks take?",
          "Give me a recipe for green enchiladas for 6 people.",
          "What is a CLABE account number and what is it for?",
          "Write an email asking for next week off.",
          "Write a Python function that validates an 18-digit account number.",
        ],
      ),
    );
  },
};

const CARD_T: Partial<Record<Kind, Template>> = {
  "chat-card": (b, c) => {
    b.t(c.L(["Hola, ", "Buenas tardes. ", ""], ["Hi, ", "Hello! ", ""]));
    b.t(c.L(["pagué con mi tarjeta ", "me cobraron dos veces en mi tarjeta de débito ", "mi tarjeta de crédito es la ", "quiero cancelar el cargo a la tarjeta "],
      ["I paid with my card ", "I was charged twice on my debit card ", "my credit card number is ", "I want to dispute the charge on card "]));
    c.card(b);
    b.t(c.L([". ¿Cómo hago la aclaración con el banco?", ", ¿me ayudas a redactar la queja?", `, vence el ${c.expiry()}. ¿Qué hago si me la clonaron?`],
      [". How do I file a dispute with the bank?", ". Can you help me write the complaint?", `, it expires ${c.expiry()}. What do I do if it was cloned?`]));
  },

  "chat-card-nocontext": (b, c) => {
    b.t(c.L(["Revisa si esto está bien escrito: ", "Corrige el formato: ", "¿Esto es válido? "], ["Check if this is written right: ", "Fix the formatting: ", "Is this valid? "]));
    c.card(b);
  },

  "payment-email": (b, c) => {
    const w = c.who();
    b.t(c.L(["Llena este formulario de pago con mis datos:\n", "Pasa a una tabla estos datos del cliente:\n"], ["Fill in this payment form with my details:\n", "Put this customer's details in a table:\n"]));
    b.t(c.L("Titular: ", "Cardholder: ")).e("PERSON", w.name).t("\n");
    b.t(c.L(["Número de tarjeta: ", "Tarjeta: ", "No. de tarjeta de crédito: "], ["Card number: ", "Credit card: ", "Card: "]));
    c.card(b);
    b.t(c.L(`\nVencimiento: ${c.expiry()}\n`, `\nExpiration: ${c.expiry()}\n`));
    if (c.rng.chance(0.5)) b.t(c.L("Correo: ", "Email: ")).e("EMAIL", c.email(w)).t("\n");
    if (c.rng.chance(0.3)) {
      b.t(c.L("Para reembolsos, CLABE: ", "For refunds, bank account (CLABE): "));
      c.clabe(b);
      b.t("\n");
    }
  },

  "card-table": (b, c) => {
    const n = c.rng.int(3, 6);
    const pipe = c.rng.chance(0.4);
    const sep = pipe ? " | " : ",";
    b.t(c.L(["Ordena esta lista de clientes por monto:\n", "Revisa si falta algún dato en estos cargos domiciliados:\n"], ["Sort these customers by amount:\n", "Check these recurring charges for missing data:\n"]));
    b.t(c.L(`Cliente${sep}Tarjeta${sep}Vence${sep}Monto\n`, `Customer${sep}Card${sep}Expires${sep}Amount\n`));
    for (let i = 0; i < n; i++) {
      b.e("PERSON", c.who().name).t(sep);
      c.card(b);
      b.t(`${sep}${c.expiry()}${sep}${pipe ? c.money() : `"${c.money()}"`}\n`);
    }
  },

  "negative-card": (b, c) => {
    const r = c.rng;
    switch (r.int(0, 4)) {
      case 0:
        b.t(c.L(["El pedido ", "Mi orden número ", "El número de guía "], ["Order ", "My order number ", "Tracking number "])).d("order-number-luhn-valid", c.cardShaped()).t(c.L(" no ha llegado, ¿qué hago?", " hasn't arrived, what should I do?"));
        break;
      case 1:
        b.t(c.L(["Referencia de pago: ", "Número de referencia: ", "Folio de la operación: "], ["Payment reference: ", "Reference number: ", "Confirmation number: "])).d("reference-luhn-valid", c.cardShaped()).t(c.L(". ¿Ya se reflejó mi pago?", ". Has my payment gone through?"));
        break;
      case 2:
        b.t(c.L("El IMEI de mi celular es ", "My phone's IMEI is ")).d("imei", withLuhn(r.pick(["35", "86"]) + r.digits(12))).t(c.L(". ¿Cómo lo reporto como robado?", ". How do I report it stolen?"));
        break;
      case 3:
        b.t(c.L("Me cobraron con la tarjeta con terminación ", "I was charged on the card ending in ")).d("card-last-digits", r.digits(4)).t(c.L(", ¿cómo pido la aclaración?", ", how do I dispute it?"));
        break;
      default:
        b.t(c.L("Convierte este timestamp a fecha: ", "Convert this timestamp to a date: ")).d("timestamp-ms", `17${r.digits(11)}`).t(".");
    }
  },
};

const CARD_WEIGHTS: readonly (readonly [Kind, number])[] = [["chat-card", 10], ["chat-card-nocontext", 4], ["payment-email", 8], ["card-table", 8], ["negative-card", 14]];

const WEIGHTS: readonly (readonly [Kind, number])[] = [
  ["chat-id", 12], ["chat-id-nocontext", 6], ["payroll", 8], ["invoice-email", 8], ["support-chat", 8],
  ["hr-form", 7], ["clinic", 6], ["notary", 5], ["names-only", 12], ["negative-numeric", 16], ["negative-plain", 12],
];

function pickKind(rng: Rng, weights = WEIGHTS): Kind {
  const total = weights.reduce((s, [, w]) => s + w, 0);
  let x = rng.next() * total;
  for (const [k, w] of weights) if ((x -= w) < 0) return k;
  return weights.at(-1)![0];
}

export function generateDataset(seed = EVAL_SEED, perLang = DOCS_PER_LANG): Doc[] {
  const rng = new Rng(seed);
  const docs: Doc[] = [];
  for (const lang of ["es", "en", "mixed"] as const) {
    for (let i = 0; i < perLang; i++) {
      const kind = pickKind(rng);
      const b = new Builder();
      T[kind]!(b, new Ctx(rng, lang));
      docs.push({ id: `${lang}-${String(i).padStart(3, "0")}`, lang, kind, text: b.text, spans: b.spans });
    }
  }
  // Card documents come last, from their own stream, so the documents above stay unchanged.
  const cardRng = new Rng(seed ^ 0x0c4d);
  for (const lang of ["es", "en", "mixed"] as const) {
    for (let i = 0; i < Math.round((perLang * CARD_DOCS_PER_LANG) / DOCS_PER_LANG); i++) {
      const kind = pickKind(cardRng, CARD_WEIGHTS);
      const b = new Builder();
      CARD_T[kind]!(b, new Ctx(cardRng, lang));
      docs.push({ id: `${lang}-card-${String(i).padStart(2, "0")}`, lang, kind, text: b.text, spans: b.spans });
    }
  }
  return docs;
}
