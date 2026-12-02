// Writes the synthetic evaluation set to eval/dataset.jsonl (one document per line).
// Usage: node scripts/eval/generate.ts
import { writeFile } from "node:fs/promises";
import { generateDataset } from "../../src/eval/generate.ts";
import { gold } from "../../src/eval/doc.ts";

const docs = generateDataset();
await writeFile(new URL("../../eval/dataset.jsonl", import.meta.url), docs.map((d) => JSON.stringify(d)).join("\n") + "\n");
const counts: Record<string, number> = {};
for (const d of docs) for (const s of gold(d)) counts[s.type] = (counts[s.type] ?? 0) + 1;
console.log(`${docs.length} documents; gold spans:`, counts);
