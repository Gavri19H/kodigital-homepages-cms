import { leadgenIconSvg } from "../../components/icons.generated";
import { LEADGEN_FIELD_LEADING_ICONS } from "../../components/content-schema";
import { isFunnelTokenRole } from "../../designs/theme";
import type { DynIssue } from "../registry";
import type { FieldAppearancePart } from "../shared/field-appearance";
import { questionPreview } from "./preview";
import { appearanceCss, fieldLooks, p03FieldTypes, textInputs as textInputTypes, type Appearance } from "./appearance";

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
    if (key === "look") {
      const look = fieldLooks.find(item => item === value);
      if (look && (textInputs.includes(type) || (type === "NumberInputQuestion" && (look === "box" || look === "label_above")))) result.look = look;
      else invalid(key, "Choose a look available for this question.");
    } else if (key === "icon_colour" && supportsColour.includes(type) && isFunnelTokenRole(value)) {
      result.icon_colour = value;
    } else if (key === "live_line_icon" && type === "NumberInputQuestion" && typeof value === "string" &&
        (value === "☝️" || LEADGEN_FIELD_LEADING_ICONS.some(icon => icon === value))) {
      result.live_line_icon = value;
    } else {
      invalid(key, "Choose a setting available for this question.");
    }
  }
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
    if (style?.look) attrs["data-p03-look"] = style.look;
    if (style?.icon_colour) attrs["data-p03-ink"] = style.icon_colour;
    return attrs;
  },
  previewMarkup(value, node, html) {
    return appearance(value, node, []) ? questionPreview(node, html) + '<style data-p03-appearance>' + appearanceCss + '</style>' : html;
  },
};

export function register(): void {
  // field_appearance is registered once, with P04's field questions, by r6-p04 (one stored group per key).
}
