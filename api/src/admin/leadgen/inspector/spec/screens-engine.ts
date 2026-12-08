import { allControlsOf } from "../engine";
import type { SpecFile } from "../types";

const entries = ["existing-funnels", "fn-check"] as const;

export const spec: SpecFile = {
  lane: "1",
  entries,
  bindings: {},
  pending: allControlsOf(entries),
};
