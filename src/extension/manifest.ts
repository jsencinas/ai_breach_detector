// Generates manifest.json per browser. Host permissions are derived from SITES;
// the only API permission is "storage". Principle 3 (minimal permissions);
// test/extension.test.ts enforces it.
import { matchPatterns } from "./sites.ts";

export type Target = "chrome" | "firefox";

/** Stable add-on id for Firefox (AMO). Do not change once published. */
export const GECKO_ID = "{12ce8cc1-7f78-46ce-a697-ed53e2b6e344}";

/** The logo (src/extension/icons/): PNGs for every browser; 16 and 32 px are pixel-aligned drawings. */
export const ICONS = { "16": "icons/icon-16.png", "32": "icons/icon-32.png", "48": "icons/icon-48.png", "128": "icons/icon-128.png" } as const;

export function buildManifest(target: Target, version: string): Record<string, unknown> {
  const matches = matchPatterns();
  const manifest: Record<string, unknown> = {
    manifest_version: 3,
    name: "__MSG_extName__",
    description: "__MSG_extDescription__",
    version,
    default_locale: "es",
    // storage: events and settings, kept in this browser only (phase 3).
    permissions: ["storage"],
    host_permissions: matches,
    icons: ICONS,
    action: { default_popup: "popup.html", default_title: "__MSG_extName__", default_icon: { "16": ICONS["16"], "32": ICONS["32"] } },
    content_scripts: [
      // Network hook: must run in the page's own world, before the page grabs fetch.
      { matches, js: ["main-world.js"], run_at: "document_start", world: "MAIN" },
      // DOM layer + warning modal: isolated world, has the i18n API.
      { matches, js: ["content.js"], run_at: "document_start" },
    ],
    // pdf.js, imported by the content script only when a PDF is attached;
    // Not a permission; it lets these chatbot pages load the file.
    // redact.html (MuPDF) is embedded as a hidden frame only while the user masks a PDF.
    web_accessible_resources: [{ resources: ["pdf-reader.js", "redact.html"], matches }],
    // MuPDF is WebAssembly: let extension pages compile it (approved 2026-12-03).
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
  };
  if (target === "chrome") {
    manifest["minimum_chrome_version"] = "111"; // content_scripts world: MAIN
  } else {
    manifest["browser_specific_settings"] = {
      gecko: {
        id: GECKO_ID,
        strict_min_version: "128.0", // content_scripts world: MAIN
        data_collection_permissions: { required: ["none"] },
      },
    };
  }
  return manifest;
}
