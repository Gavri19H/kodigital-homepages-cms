import type { EntrySpecPart } from "./shared";

const units = "part-number/content/units/";
const pair = units + "units";
const rows = {
  [units + "custom-pair-first-unit-saved-second-unit-1-first-second"]: '[data-l2="units-custom"]',
  [units + "follow-the-unit-picked-on"]: '[data-l2="units-follow-row"]',
  [units + "start-in"]: '[data-l2="units-start-row"]',
  [units + "countries-that-start-in-the-second-unit"]: '[data-l2="units-countries"]',
};

export const part: EntrySpecPart = {
  entry: "part-number",
  bindings: {
    [pair]: { kind: "widget", widget: "units", owns: ["props.dyn.units"], covers: [pair, ...Object.keys(rows)], config: { rows } },
  },
  pendingReasons: {},
  typeMap: {},
};
