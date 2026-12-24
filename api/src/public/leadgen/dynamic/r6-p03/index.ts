import { leadgenIconSvg } from "../../components/icons.generated";
import { LEADGEN_FIELD_LEADING_ICONS } from "../../components/content-schema";
import { isFunnelColour, type FunnelColour } from "../../designs/colour";
import type { DynIssue } from "../registry";
import { readNumberStyle, type NumberStyle, type FieldAppearancePart } from "../shared/field-appearance";
import { numberAppearance } from "../l2/shared/number-appearance";
import { questionPreview } from "./preview";
import { appearanceCss, fieldLooks, whole, textWeight, numberAppearanceCss, ownIconCss, p03FieldTypes, textInputs as textInputTypes, type Appearance as FieldAppearance } from "./appearance";

// The server emits the live value rules with the resolved design.
type Appearance = FieldAppearance & NumberStyle & {
  live_value_size?: number; live_value_colour?: FunnelColour; live_value_above?: number; live_value_below?: number;
};

const textInputs: readonly string[] = textInputTypes;
const supportsColour = ["EmailInputQuestion", "PhoneInputQuestion", "NumberRangeQuestion"];

function appearance(raw: unknown, node: Record<string, unknown>, issues: DynIssue[]): Appearance | undefined {
  const invalid = (path: string, message: string) => issues.push({ path, code: "invalid_field_appearance", message });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    invalid("", "Choose a field appearance.");
    return;
  }
  const result: Appearance = {};
  for (const [key, value] of Object.entries(raw)) {
    const type = String(node.type);
    const digits = (type === "NumberInputQuestion" || type === "NumberRangeQuestion") && readNumberStyle(key, value);
    if (digits) Object.assign(result, digits);
    else if (key === "look") {
      const look = fieldLooks.find(item => item === value);
      if (look && (textInputs.includes(type) || (type === "NumberInputQuestion" && (look === "box" || look === "label_above" || look === "underline")))) result.look = look;
      else invalid(key, "Choose a look available for this question.");
    } else if (textInputs.includes(type) && (key === "box_fill" || key === "border_colour" || key === "label_colour") && isFunnelColour(value)) {
      result[key] = value;
    } else if (textInputs.includes(type) && key === "box_height" && whole(value, 32, 320)) {
      result.box_height = value;
    } else if (textInputs.includes(type) && key === "box_radius" && whole(value, 0, 64)) {
      result.box_radius = value;
    } else if (textInputs.includes(type) && key === "border_width" && whole(value, 0, 12)) {
      result.border_width = value;
    } else if (textInputs.includes(type) && key === "border_opacity" && whole(value, 0, 100)) {
      result.border_opacity = value;
    } else if (textInputs.includes(type) && key === "label_weight" && textWeight(value)) {
      result.label_weight = value;
    } else if (textInputs.includes(type) && key === "label_size" && whole(value, 8, 48)) {
      result.label_size = value;
    } else if (type === "NumberInputQuestion" && key === "live_value_size" && whole(value, 8, 160)) {
      result[key] = value;
    } else if (type === "NumberInputQuestion" && key === "live_value_colour" && isFunnelColour(value)) {
      result[key] = value;
    } else if (type === "NumberInputQuestion" && (key === "live_value_above" || key === "live_value_below") && whole(value, 0, 320)) {
      result[key] = value;
    } else if (type === "NumberInputQuestion" && (key === "switch_fill" || key === "switch_active") && isFunnelColour(value)) {
      result[key] = value;
    } else if (type === "NumberInputQuestion" && key === "switch_weight" && textWeight(value)) {
      result.switch_weight = value;
    } else if (type === "NumberInputQuestion" && key === "switch_size" && whole(value, 8, 48)) {
      result.switch_size = value;
    } else if (type === "NumberInputQuestion" && (key === "unit_colour" || key === "underline_colour") && isFunnelColour(value)) {
      result[key] = value;
    } else if (type === "NumberInputQuestion" && key === "unit_position" && (value === "beside" || value === "below")) {
      result.unit_position = value;
    } else if (type === "NumberInputQuestion" && key === "unit_size" && typeof value === "number" && Number.isInteger(value) && value >= 10 && value <= 48) {
      result.unit_size = value;
    } else if (type === "NumberInputQuestion" && key === "underline_weight" && typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 8) {
      result.underline_weight = value;
    } else if (key === "icon_colour" && supportsColour.includes(type) && isFunnelColour(value)) {
      result.icon_colour = value;
    } else if (key === "live_line_icon" && type === "NumberInputQuestion" && typeof value === "string" &&
        (value === "☝️" || LEADGEN_FIELD_LEADING_ICONS.some(icon => icon === value))) {
      result.live_line_icon = value;
    } else {
      invalid(key, "Choose a setting available for this question.");
    }
  }
  // Keep the default out of the stored part. Canvas and visitor both build
  // their converted inputs and unit labels from this projected appearance.
  if (node.type === "NumberInputQuestion" && result.look === "underline") result.unit_position ??= "beside";
  return !issues.length && Object.keys(result).length ? result : undefined;
}

// P03's half of the shared props.dyn.field_appearance group (shared/field-appearance.ts, registered once by r6-p04).
export const fieldAppearanceP03: FieldAppearancePart = {
  lane: "r6-p03", types: p03FieldTypes,
  packs: ["r6-p03"],
  validate(value, node) {
    const issues: DynIssue[] = [];
    appearance(value, node, issues);
    return issues;
  },
  project(value, node) {
    const result = appearance(value, node, []);
    const icon = result?.live_line_icon;
    if (!icon || icon === "none" || icon === "☝️") return result;
    return { ...result, icon_image: "data:image/svg+xml," + encodeURIComponent(leadgenIconSvg(icon, 20)) };
  },
  serverAttrs(value, node) {
    const style = appearance(value, node, []);
    const attrs: Record<string, string> = {};
    if (style && node.type === "NumberInputQuestion") return numberAppearance(style);
    if (style?.look) attrs["data-p03-look"] = style.look;
    if (style?.icon_colour) attrs["data-p03-ink"] = style.icon_colour;
    return attrs;
  },
  previewMarkup(value, node, html, preview) {
    const style = appearance(value, node, []);
    return style ? questionPreview(node, html, preview?.studio === true) + '<style data-p03-appearance>' + appearanceCss +
      (node.type === "NumberInputQuestion" ? numberAppearanceCss : "") + ownIconCss(style.icon_colour) + '</style>' : html;
  },
};

export function register(): void {
  // field_appearance is registered once, with P04's field questions, by r6-p04 (one stored group per key).
}
