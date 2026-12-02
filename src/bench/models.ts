// Models under evaluation (phase 4 feasibility). Weights live in .models/ (gitignored)
// and are copied into dist/bench/models/ by scripts/build-bench.ts.
import type { Category } from "./spans.ts";

export interface BenchModel {
  readonly id: string;
  readonly source: string;
  readonly license: string;
  /** Max tokens per pass (longer input is truncated in the benchmark; the product would chunk). */
  readonly maxTokens: number;
  /** Maps a model label (without B-/I- prefix) to a comparison category. */
  readonly category: (label: string) => Category;
}

const ALF: Record<string, Category> = { PERSON: "PERSON", ADDRESS: "ADDRESS", ORG: "ORG", EMAIL: "EMAIL", PHONE: "PHONE" };
const NYM: Record<string, Category> = {
  GIVEN_NAME: "PERSON", SURNAME: "PERSON",
  STREET_ADDRESS: "ADDRESS", STREET_NAME: "ADDRESS", BUILDING_NUMBER: "ADDRESS", SECONDARY_ADDRESS: "ADDRESS",
  CITY: "ADDRESS", STATE: "ADDRESS", ZIP_CODE: "ADDRESS",
  COMPANY_NAME: "ORG", EMAIL: "EMAIL", PHONE: "PHONE", FAX_NUMBER: "PHONE",
};

export const BENCH_MODELS: readonly BenchModel[] = [
  { id: "alf-pii-nano", source: "AtomicoLabs/ALF-pii-nano @a223ecf, converted locally, dynamic int8", license: "MIT", maxTokens: 512, category: (l) => ALF[l] ?? "OTHER" },
  { id: "nym-small-int8", source: "Wismut/nym-pii-multilingual-small @4348999, int8/", license: "MIT", maxTokens: 512, category: (l) => NYM[l] ?? "OTHER" },
  { id: "nym-small-edge-int8", source: "Wismut/nym-pii-multilingual-small @4348999, edge-int8/", license: "MIT", maxTokens: 512, category: (l) => NYM[l] ?? "OTHER" },
];

export const stripBio = (label: string): string => label.replace(/^[BIES]-/, "");
