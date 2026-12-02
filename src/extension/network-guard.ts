// Request-body inspection for the network hook. Pure (no DOM), unit-tested in Node.
import { assessRisk, maskText, type Finding, type Risk } from "../engine/index.ts";
import { analyze, findingKeys, needsPrompt, countByType, type AckSet, type Counts } from "./guard.ts";

/** Bodies larger than this are not inspected (file uploads, images). */
export const MAX_BODY_CHARS = 1_000_000;

/**
 * JSON-escaped control characters (`\n`, and `\\n` in double-encoded JSON) sit
 * right before the text and would glue to it ("\nGODE..."), hiding matches from
 * the word-boundary rules. Replace them with spaces of the same length so that
 * positions in the scan text equal positions in the raw body.
 */
export function scanText(raw: string): string {
  return raw.replace(/\\+[nrtfb]/g, (m) => " ".repeat(m.length));
}

export type Body = string | URLSearchParams;

/** A body that needs the user's decision. `null` from inspect() means: send it untouched. */
export interface Inspection {
  readonly risk: Risk;
  readonly counts: Counts;
  /** Values found, for the ack set if the user sends anyway. */
  readonly keys: readonly string[];
  /** Same body with every finding replaced by a placeholder. */
  mask(): Body;
}

const isUrlEncoded = (contentType: string | null | undefined): boolean =>
  /application\/x-www-form-urlencoded/i.test(contentType ?? "");

export function inspect(body: unknown, contentType: string | null | undefined, ack: AckSet): Inspection | null {
  if (typeof body === "string") {
    if (body.length > MAX_BODY_CHARS) return null;
    if (isUrlEncoded(contentType)) return inspectParams(new URLSearchParams(body), true, ack);
    return inspectString(body, ack);
  }
  if (body instanceof URLSearchParams) return inspectParams(body, false, ack);
  return null; // Blob, FormData, streams, ArrayBuffer: not inspected yet
}

function inspectString(raw: string, ack: AckSet): Inspection | null {
  const scan = scanText(raw);
  const a = analyze(scan, ack);
  if (!needsPrompt(a)) return null;
  return {
    risk: a.risk,
    counts: a.counts,
    keys: findingKeys(scan, a.findings),
    // Placeholders contain no JSON-special characters, so raw replacement stays valid JSON.
    mask: () => maskText(raw, a.findings),
  };
}

function inspectParams(params: URLSearchParams, asString: boolean, ack: AckSet): Inspection | null {
  const hits: { key: string; value: string; findings: readonly Finding[] }[] = [];
  for (const [key, value] of params) {
    if (value.length > MAX_BODY_CHARS) continue;
    const scan = scanText(value);
    const a = analyze(scan, ack);
    if (a.findings.length) hits.push({ key, value, findings: a.findings });
  }
  const all = hits.flatMap((h) => h.findings);
  const risk = assessRisk(all);
  if (risk.level === "none") return null;
  return {
    risk,
    counts: countByType(all),
    keys: hits.flatMap((h) => findingKeys(scanText(h.value), h.findings)),
    mask: () => {
      const out = new URLSearchParams(params);
      for (const h of hits) out.set(h.key, maskText(h.value, h.findings));
      return asString ? out.toString() : out;
    },
  };
}

/** Requests the hook looks at: writes to the page's own host or its subdomains. */
export function isInspectable(method: string, url: URL, pageHost: string): boolean {
  if (!/^(POST|PUT|PATCH)$/i.test(method)) return false;
  return url.hostname === pageHost || url.hostname.endsWith("." + pageHost);
}
