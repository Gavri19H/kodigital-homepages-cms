import { allControlsOf } from "../engine";
import type { SpecFile } from "../types";

const entries = [
  "theme-colours",
  "theme-fonts",
  "theme-header",
  "theme-progress",
  "theme-frame",
  "theme-templates",
  "theme-popups",
  "theme-charts",
  "theme-library",
  "part-defaults",
] as const;

export const spec: SpecFile = {
  lane: "8b",
  entries,
  bindings: {},
  pending: allControlsOf(entries),
};
