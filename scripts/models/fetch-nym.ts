// Downloads Wismut/nym-pii-multilingual-small (MIT) ONNX variants into .models/
// (gitignored) in the layout Transformers.js expects for dtype "q8".
// Benchmark tooling only (phase 4). Usage: node scripts/models/fetch-nym.ts
import { mkdir, writeFile, stat } from "node:fs/promises";

const REPO = "Wismut/nym-pii-multilingual-small";
const REVISION = process.env["NYM_REVISION"] ?? "4348999cd3c2e20c49615e9af7c6bbb45b64cd85"; // pinned for reproducibility
const VARIANTS = { "nym-small-int8": "int8", "nym-small-edge-int8": "edge-int8" } as const;

async function download(path: string, to: string): Promise<void> {
  try {
    await stat(to);
    return; // already there
  } catch {}
  const res = await fetch(`https://huggingface.co/${REPO}/resolve/${REVISION}/${path}`);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  await writeFile(to, new Uint8Array(await res.arrayBuffer()));
  console.log(`${to}  ${((await stat(to)).size / 1e6).toFixed(1)} MB`);
}

for (const [id, dir] of Object.entries(VARIANTS)) {
  const out = new URL(`../../.models/${id}/`, import.meta.url).pathname;
  await mkdir(`${out}onnx`, { recursive: true });
  await download(`${dir}/config.json`, `${out}config.json`);
  await download(`${dir}/tokenizer.json`, `${out}tokenizer.json`);
  await download("tokenizer_config.json", `${out}tokenizer_config.json`);
  await download(`${dir}/model_int8.onnx`, `${out}onnx/model_quantized.onnx`);
}
