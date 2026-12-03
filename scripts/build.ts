// Builds the extension for each browser into dist/<target>/.
//   node scripts/build.ts            -> chrome (also used for Edge) and firefox
//   node scripts/build.ts firefox    -> one target
// Output is not minified so store reviewers (AMO) can read it.
import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { buildManifest, type Target } from "../src/extension/manifest.ts";

const root = new URL("..", import.meta.url);
const src = new URL("src/extension/", root);
const { version } = JSON.parse(await readFile(new URL("package.json", root), "utf8")) as { version: string };
const all: Target[] = ["chrome", "firefox"];
const targets = process.argv.length > 2 ? (process.argv.slice(2) as Target[]) : all;

for (const target of targets) {
  if (!all.includes(target)) throw new Error(`unknown target: ${target}`);
  const out = new URL(`dist/${target}/`, root);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await build({
    entryPoints: {
      content: new URL("isolated.ts", src).pathname,
      "main-world": new URL("main-world.ts", src).pathname,
      popup: new URL("popup/popup.ts", src).pathname,
      dashboard: new URL("dashboard/dashboard.ts", src).pathname,
    },
    outdir: out.pathname,
    bundle: true,
    format: "iife",
    target: target === "chrome" ? "chrome111" : "firefox128",
    minify: false,
    legalComments: "none",
    logLevel: "warning",
  });
  // pdf.js reader: an ES module the content script imports on first PDF (src/extension/pdf/).
  await build({
    entryPoints: { "pdf-reader": new URL("pdf/reader.ts", src).pathname, "pdf-redact": new URL("pdf/frame.ts", src).pathname },
    external: ["module", "node:fs"], // MuPDF's Node-only branches, never reached in the browser
    outdir: out.pathname,
    bundle: true,
    format: "esm",
    target: target === "chrome" ? "chrome111" : "firefox128",
    minify: false,
    legalComments: "eof",
    logLevel: "warning",
  });
  // MuPDF: redact.html loads pdf-redact.js, which fetches its WebAssembly next to itself.
  await cp(new URL("pdf/redact.html", src), new URL("redact.html", out));
  await cp(new URL("node_modules/mupdf/dist/mupdf-wasm.wasm", root), new URL("mupdf-wasm.wasm", out));
  await writeFile(new URL("manifest.json", out), JSON.stringify(buildManifest(target, version), null, 2) + "\n");
  await cp(new URL("_locales/", src), new URL("_locales/", out), { recursive: true });
  await cp(new URL("icons/", src), new URL("icons/", out), { recursive: true });
  for (const f of ["popup.html", "popup.css"]) await cp(new URL(`popup/${f}`, src), new URL(f, out));
  for (const f of ["dashboard.html", "dashboard.css"]) await cp(new URL(`dashboard/${f}`, src), new URL(f, out));
  console.log(`built dist/${target}`);
}
