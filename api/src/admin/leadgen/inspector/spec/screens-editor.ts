import { allControlsOf } from "../engine";
import type { SpecFile } from "../types";

const entries = [
  "fn-outline",
  "fn-add-part",
  "fn-library",
  "fn-preview",
  "screen-settings",
  "section-settings",
] as const;

export const spec: SpecFile = {
  lane: "2",
  entries,
  bindings: {},
  pending: allControlsOf(entries),
};
