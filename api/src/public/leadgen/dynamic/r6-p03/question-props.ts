import { FREE_TEXT_CUSTOM_PATTERN_MAX_LENGTH, isCatastrophicRegexShape } from "../../../../leadgen/payload";
import type { DynIssue } from "../registry";

// Classic questions store these three settings directly on props, outside the option-group registry.
export function validateTypedQuestionProps(type: unknown, props: Record<string, unknown>): DynIssue[] {
  const issues: DynIssue[] = [];
  function invalid(key: string, message: string) {
    issues.push({ path: "props." + key, code: "invalid_field_prop", message });
  }
  if (type === "NumberRangeQuestion") {
    for (const key of ["defaultValue", "default"]) {
      const value = props[key];
      if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value) ||
        (typeof props.min === "number" && value < props.min) || (typeof props.max === "number" && value > props.max))) {
        invalid(key, "Choose a starting number between Lowest and Highest.");
      }
    }
  }
  if (type !== "FreeTextQuestion") return issues;
  if (props.pattern_preset !== undefined && (typeof props.pattern_preset !== "string" ||
      !["none", "letters", "digits", "custom"].includes(props.pattern_preset))) {
    invalid("pattern_preset", "Choose one of the Allowed options.");
  }
  const pattern = props.pattern;
  if (pattern !== undefined) {
    if (typeof pattern !== "string" || pattern.length > FREE_TEXT_CUSTOM_PATTERN_MAX_LENGTH || isCatastrophicRegexShape(pattern)) {
      invalid("pattern", "Enter a valid custom rule of at most " + FREE_TEXT_CUSTOM_PATTERN_MAX_LENGTH + " characters.");
    } else {
      try { new RegExp(pattern); }
      catch { invalid("pattern", "Enter a valid regular expression."); }
    }
  }
  return issues;
}
