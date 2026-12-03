/** CARD: a payment card number (credit or debit). */
export type DataType = "CARD" | "CLABE" | "CURP" | "RFC";

/**
 * One detection. Holds positions and metadata only, never the matched value,
 * so findings can be logged or reported without leaking data (principle 2).
 * Positions are UTF-16 indices into the scanned text: `text.slice(start, end)`.
 */
export interface Finding {
  readonly type: DataType;
  readonly start: number;
  readonly end: number;
  /** 0..1 */
  readonly confidence: number;
  readonly checksumValid: boolean;
  /** Short machine-readable reasons, e.g. "checksum", "bank-known", "context-local". */
  readonly signals: readonly string[];
}

export type RiskLevel = "none" | "medium" | "high";

export interface Risk {
  readonly level: RiskLevel;
  /** 0..1 */
  readonly score: number;
  /** Distinct data types found, sorted. */
  readonly types: readonly DataType[];
}
