import { allControlsOf } from "../engine";
import type { SpecFile } from "../types";

const entries = [
  "part-divider",
  "part-card",
  "part-group",
  "part-columns",
  "part-grid",
  "part-slides",
  "part-foldout",
  "part-sticky",
] as const;

export const spec: SpecFile = {
  lane: "4",
  entries,
  bindings: {},
  pending: allControlsOf(entries),
};

export const typeMap: Readonly<Record<string, string>> = {};
