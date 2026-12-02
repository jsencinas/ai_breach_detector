// Builds the DEV-ONLY model benchmark extension into dist/bench/ (Chrome/Edge).
// Not shipped. It has its own manifest with the extra permission and CSP the
// benchmark needs ("offscreen", 'wasm-unsafe-eval'); the product manifest
// (src/extension/manifest.ts) is unchanged and still enforced by tests.
//
//   node scripts/models/fetch-nym.ts                  # once: download nym ONNX into .models/
//   venv/bin/python scripts/models/convert_alf.py     # once: convert ALF into .models/
//   node scripts/build-bench.ts
import { build } from "esbuild";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";

const root = new URL("..", import.meta.url);
const src = new URL("src/bench/", root);
const out = new URL("dist/bench/", root);
const { version } = JSON.parse(await readFile(new URL("package.json", root), "utf8")) as { version: string };

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({
  entryPoints: { bench: new URL("bench.ts", src).pathname, offscreen: new URL("offscreen.ts", src).pathname },
  outdir: out.pathname,
  bundle: true,
  format: "esm",
  target: "chrome116",
  minify: false,
  legalComments: "none",
  logLevel: "warning",
  // Transformers.js references Node-only modules behind runtime checks.
  external: ["onnxruntime-node", "sharp", "fs", "path", "url", "node:*"],
});
for (const f of ["bench.html", "offscreen.html"]) await cp(new URL(f, src), new URL(f, out));

// ONNX Runtime Web: bundled, never loaded from a CDN (MV3 forbids remote code).
const ort = new URL("node_modules/onnxruntime-web/dist/", root);
await mkdir(new URL("ort/", out), { recursive: true });
for (const f of ["ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"]) await cp(new URL(f, ort), new URL(`ort/${f}`, out));

// Models staged in .models/ (gitignored). Copy whatever is present and list sizes.
const sizes: Record<string, Record<string, number>> = {};
const models = new URL(".models/", root);
for (const id of await readdir(models).catch(() => [] as string[])) {
  await cp(new URL(`${id}/`, models), new URL(`models/${id}/`, out), { recursive: true });
  const files: Record<string, number> = {};
  for (const f of ["config.json", "tokenizer.json", "tokenizer_config.json", "onnx/model_quantized.onnx"]) {
    files[f] = (await stat(new URL(`${id}/${f}`, models)).catch(() => ({ size: 0 }))).size;
  }
  sizes[id] = files;
}
await writeFile(new URL("models/sizes.json", out), JSON.stringify(sizes, null, 2));

await writeFile(
  new URL("manifest.json", out),
  JSON.stringify(
    {
      manifest_version: 3,
      name: "AI Guard model benchmark (dev only)",
      version,
      description: "Measures on-device PII models with synthetic text. Not for distribution.",
      minimum_chrome_version: "116",
      permissions: ["offscreen"],
      content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
      // Cross-origin isolation enables SharedArrayBuffer, i.e. multi-threaded WASM.
      cross_origin_embedder_policy: { value: "require-corp" },
      cross_origin_opener_policy: { value: "same-origin" },
    },
    null,
    2,
  ) + "\n",
);
console.log("built dist/bench", Object.keys(sizes));
