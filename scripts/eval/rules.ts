// Evaluates the rule engine (layers 1+2) on eval/dataset.jsonl.
// Usage: node scripts/eval/rules.ts         -> prints and writes eval/results/rules.md
//        node scripts/eval/rules.ts --dev   -> same on the dev set (another seed, generated in memory)
//                                              -> eval/results/rules-dev.md. Tune on this one.
import { writeFile } from "node:fs/promises";
import { detect, assessRisk, RISK_THRESHOLDS } from "../../src/engine/index.ts";
import { RULE_TYPES, type Lang } from "../../src/eval/doc.ts";
import { matchDoc, bump, prec, rec, pct, newTally, type Tally } from "../../src/eval/score.ts";
import { generateDataset } from "../../src/eval/generate.ts";
import { loadDataset } from "./load.ts";

/** Seed of the dev set used for tuning. The evaluation set (eval/dataset.jsonl) keeps EVAL_SEED. */
export const DEV_SEED = 31415;
const dev = process.argv.includes("--dev");
const docs = dev ? generateDataset(DEV_SEED) : await loadDataset();
const LANGS: Lang[] = ["es", "en", "mixed"];
const out: string[] = [];
const line = (s = ""): void => void out.push(s);

const CLEAN = (v?: string): boolean => v !== "typo"; // typos are reported separately

for (const [label, min] of [
  ["masked (confidence ≥ 0.3, engine default)", 0.3],
  [`prompt-level (confidence ≥ ${RISK_THRESHOLDS.medium})`, RISK_THRESHOLDS.medium],
] as const) {
  const byTypeLang = new Map<string, Tally>();
  const byVariant = new Map<string, Tally>();
  const fpSources = new Map<string, number>();
  for (const d of docs) {
    const preds = detect(d.text).filter((f) => f.confidence >= min);
    const m = matchDoc(d, preds, RULE_TYPES);
    for (const g of m.found) {
      if (CLEAN(g.variant)) bump(byTypeLang, `${g.type}|${d.lang}`, (t) => t.tp++), bump(byTypeLang, `${g.type}|all`, (t) => t.tp++);
      bump(byVariant, `${g.type}|${g.variant ?? "plain"}`, (t) => t.tp++);
    }
    for (const g of m.missed) {
      if (CLEAN(g.variant)) bump(byTypeLang, `${g.type}|${d.lang}`, (t) => t.fn++), bump(byTypeLang, `${g.type}|all`, (t) => t.fn++);
      bump(byVariant, `${g.type}|${g.variant ?? "plain"}`, (t) => t.fn++);
    }
    for (const fp of m.falsePositives) {
      bump(byTypeLang, `${fp.pred.type}|${d.lang}`, (t) => t.fp++);
      bump(byTypeLang, `${fp.pred.type}|all`, (t) => t.fp++);
      const k = `${fp.pred.type} ← ${fp.decoy}`;
      fpSources.set(k, (fpSources.get(k) ?? 0) + 1);
    }
  }
  line(`### Findings ${label}`);
  line();
  line("Precision / recall per type and language (IDs written correctly; typos are in the next table).");
  line();
  line(`| Type | ${LANGS.join(" | ")} | all | TP / FN / FP (all) |`);
  line(`|---|${LANGS.map(() => "---|").join("")}---|---|`);
  for (const t of RULE_TYPES) {
    const cell = (k: string): string => {
      const x = byTypeLang.get(`${t}|${k}`) ?? newTally();
      return `${pct(prec(x))} / ${pct(rec(x))}`;
    };
    const a = byTypeLang.get(`${t}|all`) ?? newTally();
    line(`| ${t} | ${LANGS.map(cell).join(" | ")} | **${cell("all")}** | ${a.tp} / ${a.fn} / ${a.fp} |`);
  }
  line();
  line("Recall by how the ID was written:");
  line();
  line("| Type | plain | grouped | lowercase | company | typo (bad check digit) |");
  line("|---|---|---|---|---|---|");
  for (const t of RULE_TYPES) {
    const cell = (v: string): string => {
      const x = byVariant.get(`${t}|${v}`);
      return x ? `${pct(rec(x))} (${x.tp}/${x.tp + x.fn})` : "–";
    };
    line(`| ${t} | ${cell("plain")} | ${cell("grouped")} | ${cell("lowercase")} | ${cell("company")} | ${cell("typo")} |`);
  }
  line();
  line("False positives by source:");
  line();
  if (!fpSources.size) line("None.");
  else for (const [k, n] of [...fpSources].sort((a, b) => b[1] - a[1])) line(`- ${k}: ${n}`);
  line();
}

// Document level: does the extension prompt? (risk level ≥ medium, as guard.needsPrompt)
const byKind = new Map<string, { n: number; prompted: number; hasId: boolean }>();
const docLevel = new Map<string, { pos: number; posPrompted: number; neg: number; negPrompted: number }>();
for (const d of docs) {
  const prompted = assessRisk(detect(d.text)).level !== "none";
  const hasId = d.spans.some((s) => RULE_TYPES.includes(s.type as never) && s.variant !== "typo");
  const k = byKind.get(d.kind) ?? { n: 0, prompted: 0, hasId };
  k.n++;
  if (prompted) k.prompted++;
  byKind.set(d.kind, k);
  for (const key of [d.lang, "all"]) {
    const x = docLevel.get(key) ?? { pos: 0, posPrompted: 0, neg: 0, negPrompted: 0 };
    if (hasId) (x.pos++, prompted && x.posPrompted++);
    else if (!d.spans.some((s) => s.variant === "typo")) (x.neg++, prompted && x.negPrompted++);
    docLevel.set(key, x);
  }
}
line("### Documents: does the extension prompt?");
line();
line("| Language | Docs with an ID → prompted | Docs without IDs → prompted (false alarm) |");
line("|---|---|---|");
for (const k of [...LANGS, "all"]) {
  const x = docLevel.get(k)!;
  line(`| ${k} | ${pct(x.posPrompted / x.pos)} (${x.posPrompted}/${x.pos}) | ${pct(x.negPrompted / x.neg)} (${x.negPrompted}/${x.neg}) |`);
}
line();
line("| Document kind | Docs | Prompted |");
line("|---|---|---|");
for (const [k, x] of [...byKind].sort()) line(`| ${k} | ${x.n} | ${pct(x.prompted / x.n)} |`);

const source = dev
  ? `dev set (seed ${DEV_SEED}, generated in memory; ${docs.length} synthetic documents). Generated by \`node scripts/eval/rules.ts --dev\``
  : `\`eval/dataset.jsonl\` (${docs.length} synthetic documents). Generated by \`node scripts/eval/rules.ts\``;
const md = `# Rule engine evaluation${dev ? " (dev set)" : ""}\n\nDataset: ${source}.\n\n${out.join("\n")}\n`;
await writeFile(new URL(`../../eval/results/${dev ? "rules-dev" : "rules"}.md`, import.meta.url), md);
console.log(md);
