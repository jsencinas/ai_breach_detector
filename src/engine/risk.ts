import type { DataType, Finding, Risk } from "./types.ts";

/** Thresholds for actions: none -> pass, medium -> warn, high -> mask or block. */
export const RISK_THRESHOLDS = { medium: 0.4, high: 0.75 } as const;

/**
 * Combine findings into one risk level. Several data types together
 * (e.g. RFC + CURP + CLABE) raise risk more than each alone.
 */
export function assessRisk(findings: readonly Finding[]): Risk {
  if (findings.length === 0) return { level: "none", score: 0, types: [] };
  const types = [...new Set(findings.map((f) => f.type))].sort() as DataType[];
  const max = Math.max(...findings.map((f) => f.confidence));
  const raw = max + 0.1 * (types.length - 1) + 0.03 * Math.min(findings.length - 1, 5);
  const score = Math.round(Math.min(1, raw) * 100) / 100;
  const level = score >= RISK_THRESHOLDS.high ? "high" : score >= RISK_THRESHOLDS.medium ? "medium" : "none";
  return { level, score, types };
}
