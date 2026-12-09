import { cardLookShapesOption } from "../../../../admin/leadgen/dynamic/l5/card-look-ui";
import { numberLookShapesOption, toastThemeSection } from "../../../../admin/leadgen/dynamic/l5/looks-ui";
import { motionInspectorGroup } from "../../../../admin/leadgen/dynamic/l5/motion-inspector";
import { motionThemeTab } from "../../../../admin/leadgen/dynamic/l5/theme-tab";
import { timelineInspectorGroup } from "../../../../admin/leadgen/dynamic/l5/timeline";
import {
  registerDynInspectorGroup, registerDynThemeShapesOption, registerDynThemeTab, registerDynThemeTabSection,
} from "../../../../admin/leadgen/dynamic/slots";
import { registerDynOptionGroup, registerDynSectionField, registerDynThemeGroup, type DynIssue } from "../registry";
import { cardLookGroup } from "./card-look";
import { numberLookGroup, toastGroup } from "./looks";
import { motionOptionGroup } from "./motion-option";
import { motionThemeGroup } from "./theme-motion";

function validateSectionReveal(value: unknown): DynIssue[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return [{ path: "", code: "invalid_section_reveal", message: "Choose how the parts appear." }];
  }
  const settings = value as Record<string, unknown>;
  const issues: DynIssue[] = [];
  if (settings.reveal !== "one_by_one" || !Object.hasOwn(settings, "reveal")) {
    issues.push({ path: "reveal", code: "invalid_section_reveal", message: "Choose One after another." });
  }
  if (Object.hasOwn(settings, "gap_s")) {
    const gap = settings.gap_s;
    if (typeof gap !== "number" || !Number.isFinite(gap) || gap < 0.1 || gap > 5) {
      issues.push({ path: "gap_s", code: "invalid_reveal_gap", message: "Enter a gap from 0.1 to 5 seconds." });
    }
  }
  for (const key of Object.keys(settings)) {
    if (key !== "reveal" && key !== "gap_s") {
      issues.push({ path: key, code: "unknown_reveal_setting", message: "Choose Parts appear or Gap between parts." });
    }
  }
  return issues;
}

export function register(): void {
  registerDynSectionField({
    lane: "l5", key: "reveal", packs: ["l5"],
    validate: validateSectionReveal,
    project: value => validateSectionReveal(value).length ? undefined : value,
  });
  registerDynThemeGroup(motionThemeGroup);
  registerDynThemeGroup(cardLookGroup);
  registerDynThemeGroup(toastGroup);
  registerDynThemeGroup(numberLookGroup);
  registerDynThemeTab(motionThemeTab);
  registerDynThemeTabSection(toastThemeSection);
  registerDynThemeShapesOption(cardLookShapesOption);
  registerDynThemeShapesOption(numberLookShapesOption);
  registerDynOptionGroup(motionOptionGroup);
  registerDynInspectorGroup(motionInspectorGroup);
  registerDynInspectorGroup(timelineInspectorGroup);
}
