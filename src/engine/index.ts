// Public API of the rule engine. No runtime dependencies; runs in browsers and Node.
export type { DataType, Finding, Risk, RiskLevel } from "./types.ts";
export { detect, type DetectOptions } from "./detect.ts";
export { assessRisk, RISK_THRESHOLDS } from "./risk.ts";
export { maskText, defaultPlaceholder, PLACEHOLDER_NAME, PLACEHOLDER_RE, type PlaceholderFormat } from "./mask.ts";
export { validateClabe, clabeCheckDigit, type ClabeResult } from "./clabe.ts";
export { validateCard, luhnValid, type CardResult, type CardNetwork } from "./card.ts";
export { validateCurp, curpCheckDigit, CURP_STATES, type CurpResult } from "./curp.ts";
export { validateRfc, rfcCheckChar, GENERIC_RFCS, type RfcResult } from "./rfc.ts";
export { BANXICO_INSTITUTIONS, BANXICO_BANKS, BANXICO_BANK_CODES } from "./banks.ts";
export { CONTEXT_KEYWORDS } from "./context.ts";
