// Request-body inspection for the network hook. Pure (no DOM), unit-tested in Node.
import { assessRisk, maskText, defaultPlaceholder, type Finding, type Risk } from "../engine/index.ts";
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

/** `a=1&b=2` shape, for string bodies sent without a content type. */
const looksUrlEncoded = (body: string): boolean => /^[\w.%*-]+=[^&\s]*(?:&[\w.%*-]+=[^&\s]*)*$/.test(body);

/** Base64 / base64url blobs (e.g. protobuf in Gemini's `req0___data__` fields). */
const BASE64_RE = /^[A-Za-z0-9+/_-]{16,}={0,2}$/;

/** Decode base64(url) to a binary string (1 char per byte), or null. */
export function decodeBase64(value: string): string | null {
  if (!BASE64_RE.test(value)) return null;
  const std = value.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  try {
    return atob(std + "=".repeat((4 - (std.length % 4)) % 4));
  } catch {
    return null;
  }
}

/** Encode a binary string with the same alphabet and padding style as `like`. */
export function encodeBase64Like(binary: string, like: string): string {
  let out = btoa(binary);
  if (/[-_]/.test(like) || !/[+/]/.test(like)) out = out.replace(/\+/g, "-").replace(/\//g, "_");
  if (!like.endsWith("=")) out = out.replace(/=+$/, "");
  return out;
}

/**
 * Bytes as scannable text: control bytes (protobuf tags, length prefixes) and
 * non-ASCII bytes become spaces, one per byte, so positions stay byte offsets.
 */
export const binaryScanText = (binary: string): string => binary.replace(/[\x00-\x1f\x7f-\xff]/g, " ");

/**
 * Mask without changing length: "[RFC_1]" padded with spaces to the original
 * width. Needed inside binary formats whose length prefixes must stay valid.
 */
export function maskSameLength(text: string, findings: readonly Finding[]): string {
  let out = text;
  for (const f of [...findings].sort((a, b) => b.start - a.start)) {
    const width = f.end - f.start;
    const n = findings.filter((g) => g.type === f.type && g.start <= f.start).length;
    const ph = defaultPlaceholder(f.type, n);
    out = out.slice(0, f.start) + (ph.length <= width ? ph.padEnd(width, " ") : "X".repeat(width)) + out.slice(f.end);
  }
  return out;
}

export function inspect(body: unknown, contentType: string | null | undefined, ack: AckSet): Inspection | null {
  if (typeof body === "string") {
    if (body.length > MAX_BODY_CHARS) return null;
    if (isUrlEncoded(contentType) || (!contentType && looksUrlEncoded(body))) {
      return inspectParams(new URLSearchParams(body), true, ack);
    }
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

interface ParamHit {
  readonly key: string;
  readonly findings: readonly Finding[];
  readonly keys: readonly string[];
  readonly masked: () => string;
}

function inspectParam(key: string, value: string, ack: AckSet): ParamHit | null {
  const binary = decodeBase64(value);
  if (binary !== null) {
    const scan = binaryScanText(binary);
    const a = analyze(scan, ack);
    if (!a.findings.length) return null;
    return {
      key,
      findings: a.findings,
      keys: findingKeys(scan, a.findings),
      masked: () => encodeBase64Like(maskSameLength(binary, a.findings), value),
    };
  }
  const scan = scanText(value);
  const a = analyze(scan, ack);
  if (!a.findings.length) return null;
  return { key, findings: a.findings, keys: findingKeys(scan, a.findings), masked: () => maskText(value, a.findings) };
}

function inspectParams(params: URLSearchParams, asString: boolean, ack: AckSet): Inspection | null {
  const hits: ParamHit[] = [];
  for (const [key, value] of params) {
    if (value.length > MAX_BODY_CHARS) continue;
    const hit = inspectParam(key, value, ack);
    if (hit) hits.push(hit);
  }
  const all = hits.flatMap((h) => h.findings);
  const risk = assessRisk(all);
  if (risk.level === "none") return null;
  return {
    risk,
    counts: countByType(all),
    keys: hits.flatMap((h) => h.keys),
    mask: () => {
      const out = new URLSearchParams(params);
      for (const h of hits) out.set(h.key, h.masked());
      return asString ? out.toString() : out;
    },
  };
}

/**
 * Requests the hook looks at: writes to the page's own host, its subdomains,
 * or the site's known API hosts (sites.ts `apiHosts`).
 */
export function isInspectable(method: string, url: URL, pageHost: string, apiHosts: readonly string[] = []): boolean {
  if (!/^(POST|PUT|PATCH)$/i.test(method)) return false;
  const h = url.hostname;
  return h === pageHost || h.endsWith("." + pageHost) || apiHosts.includes(h);
}
