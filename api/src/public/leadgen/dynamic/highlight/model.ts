import type { LgConditional } from "../../runtime/state";
import { FORMAT_DEFS } from "../l1/formats";
import type { ValueRef } from "../l6/visual-model";
import type { DynIssue } from "../registry";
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

const textFields = [
  { key: "before", label: "Before the number", limit: 8 },
  { key: "after", label: "After the number", limit: 8 },
  { key: "label", label: "Label", limit: 120 },
  { key: "small_line", label: "Small line", limit: 160 },
] as const;

const otherProps = new Set([
  "number", "number_mode", "number_to", "tiles_under_number", "inside_tile", "look", "tiles_per_row", "dyn",
]);

// The section HTML reads stored nodes directly. Give it the same text as the
// public projection while preserving other settings used by the renderer.
export function storedProps(node: Record<string, unknown>, issues?: DynIssue[]): Record<string, unknown> {
  const raw = isRecord(node.props) ? node.props : {};
  const props: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const field = textFields.find(option => option.key === key);
    if (!field) {
      if (otherProps.has(key)) props[key] = value;
      else issues?.push({ path: key, code: "unknown_highlight_field", message: `The Highlight has no setting named '${key}'.` });
      continue;
    }
    const text = typeof value === "string" ? value.trim() : undefined;
    if (text === undefined || [...text].length > field.limit) {
      issues?.push({
        path: key, code: "invalid_highlight_text",
        message: `Enter plain text of ${field.limit} characters or fewer for “${field.label}”.`,
      });
    } else if (text) {
      props[key] = text;
    }
  }
  return props;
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

export function projectHighlightProps(node: Record<string, unknown>, issues?: DynIssue[]): Partial<BigNumberProps> {
  const props = storedProps(node, issues);
  const number = readValueRef(props.number);
  const result: Partial<BigNumberProps> = {};
  if (number) result.number = number;
  else issues?.push({
    path: "number", code: "invalid_highlight_number",
    message: "Enter a number or pick a value from the list. You can also choose a format for a picked value.",
  });
  for (const { key } of textFields) {
    const text = props[key];
    if (typeof text === "string") result[key] = text;
  }
  return result;
}
