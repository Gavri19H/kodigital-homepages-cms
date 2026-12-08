import { allControlsOf } from "../engine";
import type { SpecFile } from "../types";

const entries = ["part-button"] as const;

export const spec: SpecFile = {
  lane: "3",
  entries,
  bindings: {},
  pending: allControlsOf(entries),
};

export const typeMap: Readonly<Record<string, string>> = {};
