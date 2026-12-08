import { allControlsOf } from "../engine";
import type { SpecFile } from "../types";

const entries = [
  "fn-ab",
  "fn-analytics",
  "fn-board",
  "fn-popups",
  "fn-publish",
  "fn-routing",
  "fn-values",
  "fn-values-picker",
  "fn-visits",
] as const;

export const spec: SpecFile = {
  lane: "10",
  entries,
  bindings: {},
  pending: allControlsOf(entries),
};
