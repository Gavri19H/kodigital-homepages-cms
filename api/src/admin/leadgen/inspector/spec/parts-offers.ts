import { allControlsOf } from "../engine";
import type { SpecFile } from "../types";

const entries = [
  "part-addon-offer",
  "part-checkout",
  "part-create-account",
  "part-exit-offer",
  "part-get-app",
  "part-plan-cards",
] as const;

export const spec: SpecFile = {
  lane: "9a",
  entries,
  bindings: {},
  pending: allControlsOf(entries),
};
