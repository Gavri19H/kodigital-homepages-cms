import { allControlsOf } from "../engine";
import type { SpecFile } from "../types";

const entries = ["fn-ai-pictures"] as const;

export const spec: SpecFile = {
  lane: "6b",
  entries,
  bindings: {},
  pending: allControlsOf(entries),
};
