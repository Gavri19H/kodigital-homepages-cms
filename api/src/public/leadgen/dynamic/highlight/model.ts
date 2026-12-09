import type { LgConditional } from "../../runtime/state";
import { FORMAT_DEFS } from "../l1/formats";
import type { ValueRef } from "../l6/visual-model";
import { parseVarRef, type VarSpan } from "../shared/variables";

export const HIGHLIGHT_LOOKS = ["plain", "card", "soft_tint", "circle", "solid_panel", "tiles_row", "number_and_tiles"] as const;
export const HIGHLIGHT_TILES_PER_ROW = [1, 2, 3, 4] as const;

export type BigNumberProps = {
  number: ValueRef;
  before?: string;
  after?: string;
  label?: string;
  small_line?: string;
  number_mode?: "one" | "range";
  number_to?: ValueRef;
  tiles_under_number?: {
    label: string;
    value: string;
    spans?: Record<string, VarSpan>;
    icon?: string;
    rule?: LgConditional;
  }[];
  inside_tile?: "value_over_label" | "label_above_value_icon";
  look?: (typeof HIGHLIGHT_LOOKS)[number];
  tiles_per_row?: (typeof HIGHLIGHT_TILES_PER_ROW)[number];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function storedProps(node: Record<string, unknown>): Record<string, unknown> {
  return isRecord(node.props) ? node.props : {};
}

// Match the Visual ValueRef reader: pick exactly one source, with a picker
// format available only on the variable branch.
export function readValueRef(value: unknown): ValueRef | undefined {
  if (!isRecord(value)) return;
  const keys = Object.keys(value);
  if (Object.hasOwn(value, "num")) {
    if (keys.length === 1 && typeof value.num === "number" && Number.isFinite(value.num)) return { num: value.num };
    return;
  }
  if (!Object.hasOwn(value, "var") || typeof value.var !== "string" || !parseVarRef(value.var)) return;
  if (keys.length === 1) return { var: value.var };
  if (keys.length === 2 && Object.hasOwn(value, "format")) {
    const format = FORMAT_DEFS.find(option => option.id === value.format);
    if (format) return { var: value.var, format: format.id };
  }
}
