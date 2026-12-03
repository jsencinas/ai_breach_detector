// Evaluation document model. Gold spans are recorded while the text is built, so
// offsets are exact by construction. DECOY spans are look-alikes that are NOT
// personal data (order numbers, tracking codes...): they're not gold, they only
// explain where false positives come from.
export type Lang = "es" | "en" | "mixed";
export type RuleType = "RFC" | "CURP" | "CLABE" | "CARD";
export type ModelType = "PERSON" | "ADDRESS" | "ORG" | "EMAIL" | "PHONE";
export type EntityType = RuleType | ModelType;
export const RULE_TYPES: readonly RuleType[] = ["RFC", "CURP", "CLABE", "CARD"];
export const MODEL_TYPES: readonly ModelType[] = ["PERSON", "ADDRESS", "ORG", "EMAIL", "PHONE"];

/** How an ID was written. "typo" = checksum broken (still someone's data). */
export type Variant = "typo" | "company" | "grouped" | "lowercase";
export type DecoyKind =
  | "order-number"
  | "order-number-checksum-valid"
  | "tracking"
  | "uuid"
  | "sku-rfc-shaped"
  | "serial-curp-shaped"
  | "generic-rfc"
  | "order-number-luhn-valid"
  | "reference-luhn-valid"
  | "imei"
  | "card-last-digits"
  | "timestamp-ms";

export type Kind =
  | "chat-id"
  | "chat-id-nocontext"
  | "payroll"
  | "invoice-email"
  | "support-chat"
  | "hr-form"
  | "clinic"
  | "notary"
  | "names-only"
  | "negative-numeric"
  | "negative-plain"
  | "chat-card"
  | "chat-card-nocontext"
  | "payment-email"
  | "card-table"
  | "negative-card";

export interface Span {
  readonly type: EntityType | "DECOY";
  readonly start: number;
  readonly end: number;
  readonly variant?: Variant;
  readonly decoy?: DecoyKind;
}

export interface Doc {
  readonly id: string;
  readonly lang: Lang;
  readonly kind: Kind;
  readonly text: string;
  readonly spans: readonly Span[];
}

export class Builder {
  text = "";
  readonly spans: Span[] = [];
  t(s: string): this {
    this.text += s;
    return this;
  }
  e(type: EntityType, s: string, variant?: Variant): this {
    const start = this.text.length;
    this.text += s;
    this.spans.push(variant ? { type, start, end: this.text.length, variant } : { type, start, end: this.text.length });
    return this;
  }
  d(decoy: DecoyKind, s: string): this {
    const start = this.text.length;
    this.text += s;
    this.spans.push({ type: "DECOY", start, end: this.text.length, decoy });
    return this;
  }
}

export const gold = (d: Doc): Span[] => d.spans.filter((s) => s.type !== "DECOY");
