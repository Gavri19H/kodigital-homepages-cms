import { allControlsOf } from "../engine";
import type { SpecFile } from "../types";

const entries = [
  "part-loading-steps",
  "part-ring-loader",
  "part-line-chart",
  "part-bars-chart",
  "part-cycle",
  "part-scale",
  "part-rating",
  "part-reviews",
  "part-timer",
  "part-in-page-progress",
  "part-answer-toast",
  "part-scratch",
  "part-popup",
  "part-plan-stages",
  "part-story",
] as const;

export const spec: SpecFile = {
  lane: "4",
  entries,
  bindings: {},
  pending: allControlsOf(entries),
};

export const typeMap: Readonly<Record<string, string>> = {};
