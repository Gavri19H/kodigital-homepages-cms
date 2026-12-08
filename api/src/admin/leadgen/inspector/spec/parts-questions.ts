import { allControlsOf } from "../engine";
import type { SpecFile } from "../types";

const entries = [
  "part-choice",
  "part-picture-answers",
  "part-multi-select",
  "part-yes-no",
  "part-dropdown",
  "part-number",
  "part-slider",
  "part-date",
  "part-email",
  "part-phone",
  "part-name",
  "part-address",
  "part-zip",
  "part-free-text",
  "part-amount",
  "part-car",
  "part-tick-box",
  "part-answers-table",
  "part-question-group",
  "part-contact",
] as const;

export const spec: SpecFile = {
  lane: "3",
  entries,
  bindings: {},
  pending: allControlsOf(entries),
};

export const typeMap: Readonly<Record<string, string>> = {};
