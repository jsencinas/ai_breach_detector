// Unit tests for the extension's pure logic. Synthetic data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze, AckSet, valueKey, findingKeys, maskedExcerpt } from "../src/extension/guard.ts";
import { inspect, scanText, isInspectable } from "../src/extension/network-guard.ts";
import { buildManifest, ICONS } from "../src/extension/manifest.ts";
import { SITES, siteFor, matchPatterns, GENERIC_SITE } from "../src/extension/sites.ts";
import { maskText, detect } from "../src/engine/index.ts";

const RFC = "GODE561231GR8";
const CLABE = "002010077777777771";

test("valueKey normalizes separators and case", () => {
  assert.equal(valueKey("002-010-07777777777-1"), CLABE);
  assert.equal(valueKey("gode561231gr8"), RFC);
});

test("acknowledged values stop prompting", () => {
  const text = `Mi RFC es ${RFC} y mi CLABE ${CLABE}`;
  const first = analyze(text);
  assert.equal(first.risk.level, "high");
  const ack = new AckSet();
  ack.add(findingKeys(text, first.findings));
  assert.equal(analyze(text, ack).risk.level, "none");
  assert.equal(analyze(`otra vez: ${RFC}`, ack).findings.length, 0);
});

test("analyze counts by type", () => {
  assert.deepEqual(analyze(`RFC ${RFC}, RFC IMS421231I45, CLABE ${CLABE}`).counts, { RFC: 2, CLABE: 1 });
});

test("maskedExcerpt shows placeholders and trims long text", () => {
  const short = `Mi RFC es ${RFC}`;
  assert.equal(maskedExcerpt(short, detect(short)), "Mi RFC es [RFC_1]");
  const long = "texto de relleno ".repeat(40) + `RFC ${RFC} ` + "más relleno ".repeat(40);
  const ex = maskedExcerpt(long, detect(long), 120);
  assert.ok(ex.includes("[RFC_1]"));
  assert.ok(ex.startsWith("…") && ex.endsWith("…"));
  assert.ok(ex.length <= 122);
});

test("maskText accepts a custom placeholder format", () => {
  const text = `RFC ${RFC}`;
  assert.equal(maskText(text, detect(text), (type, n) => `<${type.toLowerCase()}${n}>`), "RFC <rfc1>");
});

test("scanText keeps positions while unglueing JSON escapes", () => {
  const raw = String.raw`{"text":"Mi RFC:\n${RFC}"}`;
  assert.equal(scanText(raw).length, raw.length);
  assert.equal(detect(raw).length, 0, "without scanText the escape hides the RFC");
  assert.equal(detect(scanText(raw)).length, 1);
});

test("network: JSON body is flagged and masked as valid JSON", () => {
  const raw = JSON.stringify({ action: "next", messages: [{ content: { parts: [`Mi RFC:\n${RFC}\nCLABE ${CLABE}`] } }] });
  const insp = inspect(raw, "application/json", new AckSet());
  assert.ok(insp);
  assert.equal(insp.risk.level, "high");
  assert.deepEqual(insp.keys.sort(), [CLABE, RFC]);
  const masked = JSON.parse(String(insp.mask()));
  assert.equal(masked.messages[0].content.parts[0], "Mi RFC:\n[RFC_1]\nCLABE [CLABE_1]");
});

test("network: double-encoded urlencoded body (Gemini-like) is flagged and masked", () => {
  const inner = JSON.stringify([[`hola\n${RFC} es mi rfc`, 0, null]]);
  const body = new URLSearchParams({ "f.req": JSON.stringify([null, inner]), at: "token123" }).toString();
  const insp = inspect(body, "application/x-www-form-urlencoded;charset=UTF-8", new AckSet());
  assert.ok(insp);
  const out = new URLSearchParams(String(insp.mask()));
  assert.equal(out.get("at"), "token123");
  const decoded = JSON.parse(JSON.parse(out.get("f.req")!)[1]);
  assert.equal(decoded[0][0], "hola\n[RFC_1] es mi rfc");
});

test("network: clean or acknowledged bodies pass untouched", () => {
  const ack = new AckSet();
  assert.equal(inspect(JSON.stringify({ text: "hola, ¿cómo estás?" }), "application/json", ack), null);
  const raw = JSON.stringify({ text: `RFC ${RFC}` });
  ack.add([RFC]);
  assert.equal(inspect(raw, "application/json", ack), null);
  assert.equal(inspect(new Blob(["x"]), null, ack), null, "binary bodies are not inspected");
});

test("network: only writes to the page's own host are inspected", () => {
  const u = (s: string) => new URL(s);
  assert.equal(isInspectable("POST", u("https://chatgpt.com/backend-api/conversation"), "chatgpt.com"), true);
  assert.equal(isInspectable("post", u("https://api.claude.ai/x"), "claude.ai"), true);
  assert.equal(isInspectable("GET", u("https://chatgpt.com/x"), "chatgpt.com"), false);
  assert.equal(isInspectable("POST", u("https://telemetry.example.com/x"), "chatgpt.com"), false);
  assert.equal(isInspectable("POST", u("https://evilchatgpt.com/x"), "chatgpt.com"), false);
});

test("sites: lookup and fallback", () => {
  assert.equal(siteFor("claude.ai").id, "claude");
  assert.equal(siteFor("chat.openai.com").id, "chatgpt");
  assert.equal(siteFor("localhost"), GENERIC_SITE);
  // Copilot dropped 2026-12-03 (user decision): no host permission, no content script there.
  assert.equal(siteFor("copilot.com"), GENERIC_SITE);
  assert.ok(!matchPatterns().some((p) => p.includes("copilot")));
  assert.deepEqual(SITES.map((s) => s.id), ["chatgpt", "claude", "gemini"]);
});

for (const target of ["chrome", "firefox"] as const) {
  test(`manifest (${target}): minimal permissions only (principle 3)`, () => {
    const m = buildManifest(target, "1.2.3");
    const json = JSON.stringify(m);
    assert.equal(m["manifest_version"], 3);
    assert.equal(m["version"], "1.2.3");
    assert.deepEqual(m["host_permissions"], matchPatterns());
    assert.deepEqual(m["permissions"], ["storage"], "storage is the only API permission");
    assert.equal("optional_permissions" in m, false);
    assert.equal("background" in m, false, "no background script in phase 2");
    assert.ok(!json.includes("<all_urls>") && !json.includes("*://*/*"));
    for (const p of matchPatterns()) assert.match(p, /^https:\/\/[a-z.]+\/\*$/);
    const scripts = m["content_scripts"] as { js: string[]; world?: string; matches: string[] }[];
    assert.deepEqual(scripts.map((s) => s.js[0]), ["main-world.js", "content.js"]);
    assert.equal(scripts[0]!.world, "MAIN");
    assert.ok(scripts.every((s) => JSON.stringify(s.matches) === JSON.stringify(matchPatterns())));
  });
}

test("manifest: browser-specific keys", () => {
  const ff = buildManifest("firefox", "0.1.0") as { browser_specific_settings: { gecko: { id: string; strict_min_version: string } } };
  assert.match(ff.browser_specific_settings.gecko.id, /^\{[0-9a-f-]{36}\}$/);
  assert.equal(ff.browser_specific_settings.gecko.strict_min_version, "128.0");
  const chrome = buildManifest("chrome", "0.1.0");
  assert.equal("browser_specific_settings" in chrome, false);
  assert.equal(chrome["minimum_chrome_version"], "111");
});

test("locales: es and en define the same keys", async () => {
  const { readFile } = await import("node:fs/promises");
  const load = async (l: string) => Object.keys(JSON.parse(await readFile(new URL(`../src/extension/_locales/${l}/messages.json`, import.meta.url), "utf8"))).sort();
  assert.deepEqual(await load("es"), await load("en"));
});

// ---- Binary (protobuf-in-base64) bodies, as Gemini sends them -------------------

/** Minimal protobuf-like frame: field 1, length-delimited, UTF-8 text. */
function frame(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return String.fromCharCode(0x0a, bytes.length, ...bytes);
}
const toB64url = (bin: string) => btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

test("network: RFC inside base64url protobuf form field is flagged", () => {
  const field = toB64url(String.fromCharCode(0x12, 0x17, 0x08, 0x01) + frame(`Mi RFC es ${RFC}, ¿me ayudas?`));
  const body = new URLSearchParams({ count: "1", ofs: "0", req0___data__: field }).toString();
  const insp = inspect(body, null, new AckSet()); // Gemini-like: no content type on the XHR
  assert.ok(insp);
  assert.deepEqual(insp.keys, [RFC]);
});

test("network: binary masking keeps byte length, so protobuf prefixes stay valid", () => {
  const original = frame(`CLABE ${CLABE} y RFC ${RFC}`);
  const field = toB64url(original);
  const insp = inspect(`count=1&req0___data__=${field}`, null, new AckSet());
  assert.ok(insp);
  const out = new URLSearchParams(String(insp.mask())).get("req0___data__")!;
  assert.ok(!/[+/=]/.test(out), "keeps the base64url alphabet and no padding");
  const decoded = atob(out.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (out.length % 4)) % 4));
  assert.equal(decoded.length, original.length);
  assert.equal(decoded.charCodeAt(1), original.charCodeAt(1), "length prefix unchanged");
  assert.ok(decoded.includes("[CLABE_1]") && decoded.includes("[RFC_1]"));
  assert.ok(!decoded.includes(RFC) && !decoded.includes(CLABE));
});

test("network: random base64 fields without IDs pass", () => {
  const field = toB64url(String.fromCharCode(...Array.from({ length: 300 }, (_, i) => (i * 37 + 11) % 256)));
  assert.equal(inspect(`count=1&req0___data__=${field}`, null, new AckSet()), null);
});

test("network: site API hosts are inspected (Gemini)", () => {
  const gemini = siteFor("gemini.google.com");
  const url = new URL("https://geminiweb-pa.clients6.google.com/v1/processSession");
  assert.equal(isInspectable("POST", url, "gemini.google.com"), false);
  assert.equal(isInspectable("POST", url, "gemini.google.com", gemini.apiHosts), true);
  assert.equal(isInspectable("POST", new URL("https://play.google.com/log"), "gemini.google.com", gemini.apiHosts), false);
});

test("indicator: sits above the composer's right edge", async () => {
  const { placeIndicator } = await import("../src/extension/layout.ts");
  const vp = { width: 1280, height: 900 };
  const size = { width: 240, height: 34 };
  // Room above: right-aligned, 8px over the composer.
  assert.deepEqual(placeIndicator({ top: 700, left: 300, right: 980, bottom: 780 }, size, vp), { top: 658, left: 740 });
  // No room above (composer at the top): goes below.
  assert.deepEqual(placeIndicator({ top: 10, left: 300, right: 980, bottom: 90 }, size, vp), { top: 98, left: 740 });
  // No room either way (composer fills the viewport): inside its top-right corner.
  assert.deepEqual(placeIndicator({ top: 0, left: 0, right: 1280, bottom: 900 }, size, vp), { top: 8, left: 1032 });
  // Narrow composer near the left edge: kept inside the viewport.
  assert.deepEqual(placeIndicator({ top: 500, left: 0, right: 100, bottom: 560 }, size, vp).left, 8);
});

test("indicator: typed data is flagged as it appears, and masking clears it", () => {
  const partial = analyze("Mi CURP es HEGG560427MVZR");
  assert.equal(partial.risk.level, "none");
  const full = analyze("Mi CURP es HEGG560427MVZRRL04");
  assert.equal(full.risk.level, "high");
  assert.deepEqual(full.counts, { CURP: 1 });
  assert.equal(analyze(maskText("Mi CURP es HEGG560427MVZRRL04", full.findings)).risk.level, "none");
});

test("manifest: only the PDF reader and the redaction frame are web-accessible, for chatbot pages only", () => {
  for (const target of ["chrome", "firefox"] as const) {
    const war = buildManifest(target, "0.1.0")["web_accessible_resources"];
    assert.deepEqual(war, [{ resources: ["pdf-reader.js", "redact.html"], matches: matchPatterns() }]);
  }
});

test("manifest: the CSP only adds WebAssembly compilation for extension pages (MuPDF)", () => {
  for (const target of ["chrome", "firefox"] as const) {
    assert.deepEqual(buildManifest(target, "0.1.0")["content_security_policy"], {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
    });
  }
});

test("manifest: the logo is set for the extension and the toolbar, and every icon file exists at its size", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const target of ["chrome", "firefox"] as const) {
    const m = buildManifest(target, "0.1.0") as { icons: Record<string, string>; action: { default_icon: Record<string, string> } };
    assert.deepEqual(m.icons, ICONS);
    assert.deepEqual(m.action.default_icon, { "16": ICONS["16"], "32": ICONS["32"] });
  }
  for (const [size, path] of Object.entries(ICONS)) {
    const png = await readFile(new URL(`../src/extension/${path}`, import.meta.url));
    assert.equal(png.toString("latin1", 1, 4), "PNG", path);
    // IHDR width and height (big-endian at bytes 16 and 20).
    assert.equal(png.readUInt32BE(16), Number(size), `${path} width`);
    assert.equal(png.readUInt32BE(20), Number(size), `${path} height`);
  }
});

test("network: a card in a binary field is masked as [TARJETA_n] at the same length", () => {
  const original = frame("mi tarjeta 4111111111111111 gracias");
  const insp = inspect(`count=1&req0___data__=${toB64url(original)}`, null, new AckSet());
  assert.ok(insp);
  const out = new URLSearchParams(String(insp.mask())).get("req0___data__")!;
  const decoded = atob(out.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (out.length % 4)) % 4));
  assert.equal(decoded.length, original.length);
  assert.ok(decoded.includes("[TARJETA_1]") && !decoded.includes("4111111111111111"));
});

test("modal preview: card placeholders are found by the excerpt", () => {
  const text = `${"texto de relleno ".repeat(30)}mi tarjeta 4111 1111 1111 1111 ${"más relleno ".repeat(30)}`;
  const excerpt = maskedExcerpt(text, analyze(text).findings);
  assert.ok(excerpt.includes("[TARJETA_1]"), "the excerpt is centred on the first placeholder");
});

test("paste in context: words typed before the caret count, as they will on send", async () => {
  const { analyzeInContext } = await import("../src/extension/guard.ts");
  const CARD = "4111111111111111"; // public test number
  // Bare, it warns; after a typed "pedido:" it doesn't (same verdict as the send check).
  assert.equal(analyzeInContext(CARD, "", "").risk.level, "medium");
  assert.equal(analyzeInContext(CARD, "pedido: ", "").risk.level, "none");
  assert.equal(analyze(`pedido: ${CARD}`).risk.level, "none", "the send check agrees");
  // Context after the caret counts too, and positive words raise it.
  assert.equal(analyzeInContext(CARD, "", " es el número de pedido").risk.level, "none");
  assert.equal(analyzeInContext(CARD, "mi tarjeta es ", "").risk.level, "high");
  // Findings are relative to the pasted text, so masking it is unchanged.
  const a = analyzeInContext(`RFC ${RFC}`, "Hola, ", " gracias");
  assert.deepEqual(a.findings.map((f) => [f.start, f.end]), [[4, 4 + RFC.length]]);
  assert.equal(maskText(`RFC ${RFC}`, a.findings), "RFC [RFC_1]");
  // IDs already in the composer aren't counted as pasted; approved values stay approved.
  assert.deepEqual(analyzeInContext("gracias", `CLABE ${CLABE} `, "").findings, []);
  const ack = new AckSet();
  ack.add([RFC]);
  assert.deepEqual(analyzeInContext(RFC, "RFC ", "", ack).findings, []);
  // A value split between typed and pasted text is left to the send check.
  assert.deepEqual(analyzeInContext(CLABE.slice(9), `CLABE ${CLABE.slice(0, 9)}`, "").findings, []);
});

test("network: a request agrees with the composer's verdict for the same values, without approving them", async () => {
  const { quietInComposer } = await import("../src/extension/guard.ts");
  // A draft save of "Pedido: <RFC>" (the body no longer has "Pedido" next to it): the composer didn't warn.
  assert.equal(quietInComposer(`Pedido: ${RFC}`, [RFC]), true);
  // The composer itself would warn: the request warns too.
  assert.equal(quietInComposer(`Mi RFC es ${RFC}`, [RFC]), false);
  // A value that isn't in the composer: that's what the safety net is for.
  assert.equal(quietInComposer(`Pedido: ${RFC}`, [RFC, CLABE]), false);
  assert.equal(quietInComposer("", [RFC]), false);
  assert.equal(quietInComposer(`Pedido: ${RFC}`, []), false);
  // Separators don't matter (keys are normalized).
  assert.equal(quietInComposer("Pedido: 4111 1111 1111 1111", ["4111111111111111"]), true);
});
