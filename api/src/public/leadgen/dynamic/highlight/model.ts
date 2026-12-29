import type { LgConditionGroup } from "../../runtime/dependencies";
import type { LgConditional } from "../../runtime/state";
import { isFunnelColour, type FunnelColour } from "../../designs/colour";
import { FORMAT_DEFS } from "../l1/formats";
import { varsOption } from "../l1/vars-option";
import type { ValueRef } from "../l6/visual-model";
import type { DynIssue } from "../registry";
import { parseVarRef, type VarSpan } from "../shared/variables";

export const HIGHLIGHT_LOOKS = ["plain", "card", "soft_tint", "circle", "solid_panel", "tiles_row", "number_and_tiles"] as const;
export const HIGHLIGHT_TILES_PER_ROW = [1, 2, 3, 4] as const;

export type HighlightTile = {
  label: string;
  value: string;
  spans?: Record<string, VarSpan>;
  icon?: string;
  rule?: LgConditional | LgConditionGroup;
};

export type BigNumberProps = {
  number: ValueRef;
  before?: string;
  after?: string;
  label?: string;
  small_line?: string;
  number_mode?: "one" | "range";
  number_to?: ValueRef;
  tiles_under_number?: HighlightTile[];
  inside_tile?: "value_over_label" | "label_above_value_icon";
  look?: (typeof HIGHLIGHT_LOOKS)[number];
  tiles_per_row?: (typeof HIGHLIGHT_TILES_PER_ROW)[number];
  // W2-F (conductor ruling C-7): Style › Panel colour, a theme colour. Absent = Brand.
  panel_colour?: FunnelColour;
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
  "number", "number_mode", "number_to", "tiles_under_number", "inside_tile", "look", "tiles_per_row", "panel_colour", "dyn",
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
    } else if (text && typeof value === "string") {
      // The inner edge belongs to the number, e.g. "Over " + 36 + " million".
      // Preserve a separator even on an eight-character unit. Keep the old trim for pasted line breaks.
      const prefix = key === "before";
      const affix = prefix ? value.trimStart() : key === "after" ? value.trimEnd() : text;
      const gap = prefix ? affix.slice(text.length) : affix.slice(0, affix.length - text.length);
      const separator = /^[ \u00a0]+$/.test(gap) ? gap.slice(0, Math.max(1, field.limit - [...text].length)) : "";
      props[key] = prefix ? text + separator : separator + text;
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

function issue(issues: DynIssue[] | undefined, path: string, message: string): void {
  issues?.push({ path, code: "invalid_highlight_setting", message });
}

// Match the part rule shape in components/content-schema.ts validateConditional.
// L1 also accepts a calculation bound stored as text and normalizes it at boot.
function isTileRule(rule: unknown): rule is NonNullable<HighlightTile["rule"]> {
  if (!isRecord(rule)) return false;
  if (Array.isArray(rule.conditions)) {
    return (rule.match === undefined || rule.match === "all" || rule.match === "any") && rule.conditions.every(isTileRule);
  }
  if (typeof rule.when !== "string" || !rule.when.trim()) return false;
  switch (rule.op) {
    case "eq": case "neq": case "lt": case "lte": case "gt": case "gte":
      return true;
    case "in": case "not_in":
      return Array.isArray(rule.values);
    case "range":
      return Number.isFinite(rule.from) && Number.isFinite(rule.to);
    default:
      return false;
  }
}

function readTileSpans(spans: unknown, path: string, issues?: DynIssue[]): HighlightTile["spans"] {
  if (isRecord(spans)) {
    for (const [key, pick] of Object.entries(spans)) {
      if (!isRecord(pick)) continue;
      const extra = Object.keys(pick).find(field => field !== "var" && field !== "format");
      if (extra !== undefined) {
        issue(issues, `${path}.spans.${key}.${extra}`, "Choose a value and, optionally, its format.");
        return;
      }
    }
    if (!Object.keys(spans).length) return {};
  }
  const option = { spans };
  if (issues) {
    for (const problem of varsOption.validate(option, {})) issues.push({ ...problem, path: path + "." + problem.path });
  }
  const picked = varsOption.project(option, {}) as Pick<HighlightTile, "spans"> | undefined;
  return picked?.spans;
}

function readTile(raw: unknown, path: string, issues?: DynIssue[]): HighlightTile | undefined {
  if (!isRecord(raw)) {
    issue(issues, path, "Enter a label and a value for this tile.");
    return;
  }
  const { label, value, spans, icon, rule } = raw;
  if (typeof label !== "string") issue(issues, path + ".label", "Enter text for the tile label.");
  if (typeof value !== "string") issue(issues, path + ".value", "Enter text or pick an answer for the tile value.");
  if (icon !== undefined && typeof icon !== "string") issue(issues, path + ".icon", "Choose an icon or leave it empty.");
  if (issues) {
    for (const key of Object.keys(raw)) {
      if (!["label", "value", "spans", "icon", "rule"].includes(key)) {
        issue(issues, path + "." + key, `A tile has no setting named '${key}'.`);
      }
    }
  }
  const picked = spans === undefined ? undefined : readTileSpans(spans, path, issues);
  if (rule !== undefined && !isTileRule(rule)) {
    issue(issues, path + ".rule", "Choose a field, a comparison and its value in the Show-when rule builder.");
    return; // A malformed show rule must never turn its tile into an unconditional tile.
  }
  if (typeof label !== "string" || typeof value !== "string") return;
  const tile: HighlightTile = { label, value };
  if (typeof icon === "string") tile.icon = icon;
  if (rule !== undefined) tile.rule = rule;
  if (picked) tile.spans = picked;
  return tile;
}

export function projectHighlightProps(node: Record<string, unknown>, issues?: DynIssue[]): Partial<BigNumberProps> {
  const props = storedProps(node, issues);
  const number = readValueRef(props.number);
  const result: Partial<BigNumberProps> = {};
  if (number) result.number = number;
  else if (props.number !== null) issues?.push({
    path: "number", code: "invalid_highlight_number",
    message: "Enter a number or pick a value from the list. You can also choose a format for a picked value.",
  });
  for (const { key } of textFields) {
    const text = props[key];
    if (typeof text === "string") result[key] = text;
  }
  const { number_mode, number_to, tiles_under_number, inside_tile, panel_colour } = props;
  if (number_mode === "one" || number_mode === "range") result.number_mode = number_mode;
  else if (number_mode !== undefined) issue(issues, "number_mode", "Choose One number or A range.");
  if (number_to !== undefined) {
    if (number_mode === "range") {
      const far = readValueRef(number_to);
      if (far) result.number_to = far;
      else issue(issues, "number_to", "Enter the number at the end of the range or pick a value from the list.");
    } else issue(issues, "number_to", "Choose A range to set its second number.");
  }
  if (tiles_under_number !== undefined) {
    if (!Array.isArray(tiles_under_number) || tiles_under_number.length < 1 || tiles_under_number.length > 6) {
      issue(issues, "tiles_under_number", "Add between 1 and 6 tiles under the number.");
    } else {
      const tiles: HighlightTile[] = [];
      for (const [index, raw] of tiles_under_number.entries()) {
        const tile = readTile(raw, `tiles_under_number[${index}]`, issues);
        if (tile) tiles.push(tile);
      }
      if (tiles.length) result.tiles_under_number = tiles;
    }
  }
  if (inside_tile === "value_over_label" || inside_tile === "label_above_value_icon") result.inside_tile = inside_tile;
  else if (inside_tile !== undefined) issue(issues, "inside_tile", "Choose Value over label or Label above, value with icon.");
  if (isFunnelColour(panel_colour)) result.panel_colour = panel_colour;
  else if (panel_colour !== undefined) issue(issues, "panel_colour", "Pick a theme colour for the panel.");
  return result;
}
