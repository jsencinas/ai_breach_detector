import { readFile } from "node:fs/promises";
import type { Doc } from "../../src/eval/doc.ts";
export async function loadDataset(): Promise<Doc[]> {
  const raw = await readFile(new URL("../../eval/dataset.jsonl", import.meta.url), "utf8");
  return raw.trim().split("\n").map((l) => JSON.parse(l) as Doc);
}
