import { allControlsOf } from "../engine";
import type { SpecFile } from "../types";

const entries = [
  "part-headline",
  "part-subheadline",
  "part-text",
  "part-highlight",
  "part-picture",
  "part-beforeafter",
  "part-table",
  "part-iconlist",
  "part-trust",
  "part-legal",
  "part-older",
] as const;

export const spec: SpecFile = {
  lane: "4",
  entries,
  bindings: {},
  pending: allControlsOf(entries),
};

export const typeMap: Readonly<Record<string, string>> = {};
