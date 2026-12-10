import type { Binding, ControlId } from "../../types";
import { headlineBindings, partKey } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-subheadline";

export const bindings: Record<ControlId, Binding> = {
  ...headlineBindings("part-subheadline", "Theme: Muted text"),
  "part-subheadline/content/subheadline": {
    kind: "scalar", owner: "section", path: "subheadline_text", key: "existing:subheadline_text", absentOption: "",
  },
  // dynamic/l3/options.ts:854–860,896–898. An unstyled Subheadline uses the muted line.
  "part-subheadline/style/look": {
    ...partKey("K6a-04", "Subheadline"), forTypes: ["Subheadline"], absentOption: "Muted line",
    valueMap: [
      { option: "Muted line", stored: "plain" }, { option: "Small capitals", stored: "small_caps" },
      { option: "Strong", stored: "strong" },
    ],
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  "part-subheadline/content/values-from-answers/btns-1":
    "NEEDS: L1-G4-8 / section-aware values widget. Bound titles use section dyn.vars_section. The values widget collects part props.dyn.vars.",
  "part-subheadline/content/values-from-answers/values-used":
    "NEEDS: L1-G4-8 / section-aware values widget. Bound titles use section dyn.vars_section. The values widget collects part props.dyn.vars.",
  "part-subheadline/content/highlight-words/btns-1":
    "NEEDS: L1-G4-21. The highlight validator accepts headlines, but the selected-text editor targets TextBlock (dynamic/l3/text-image.ts:498).",
  "part-subheadline/content/highlight-words/highlighted":
    "NEEDS: L1-G4-21. The highlight validator accepts headlines, but the selected-text editor targets TextBlock (dynamic/l3/text-image.ts:498).",
  "part-subheadline/content/hide-on-this-screen-the-text-is-kept":
    "NEEDS: a Studio action to remove the bound node and keep the section text.",
  "part-subheadline/style/size":
    "NEEDS: a stored per-part text size for the catalogue choices.",
  "part-subheadline/animation/count-up-time":
    "NEEDS: L1-G4-21. Editing this field must require an enabled count_up group and preserve its untouched siblings.",
}, "INLINE");
