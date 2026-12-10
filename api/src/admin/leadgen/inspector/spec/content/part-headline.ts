import type { Binding, ControlId } from "../../types";
import { headlineBindings, partKey, countUpDetails } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-headline";

export const bindings: Record<ControlId, Binding> = {
  ...headlineBindings("part-headline", "Theme: Text"),
  // ui-section-studio.ts SAVE_FIELD_CONTROL_IDS: a bound headline node renders the section's own text column, edited
  // through the strip input that the section save reads. The required headline has no absent value; an empty
  // subheadline is saved as null (sections.ts validateSection).
  "part-headline/content/headline": { kind: "scalar", owner: "section", path: "headline_text", key: "existing:headline_text" },
  // dynamic/l3/options.ts:873–876 accepts weight on QuestionHeadline.
  "part-headline/style/weight": {
    ...partKey("K6a-03", "QuestionHeadline"), absentOption: "Theme",
    valueMap: [
      { option: "Theme", stored: "theme" }, { option: "Regular", stored: "regular" },
      { option: "Bold", stored: "bold" }, { option: "Extra bold", stored: "extra_bold" },
    ],
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  "part-headline/content/values-from-answers/btns-1":
    "NEEDS: L1-G4-8 / section-aware values widget. Bound titles use section dyn.vars_section. The values widget collects part props.dyn.vars.",
  "part-headline/content/values-from-answers/values-used":
    "NEEDS: L1-G4-8 / section-aware values widget. Bound titles use section dyn.vars_section. The values widget collects part props.dyn.vars.",
  "part-headline/content/highlight-words/btns-1":
    "NEEDS: L1-G4-21. The highlight validator accepts headlines, but the selected-text editor targets TextBlock (dynamic/l3/text-image.ts:498).",
  "part-headline/content/highlight-words/highlighted":
    "NEEDS: L1-G4-21. The highlight validator accepts headlines, but the selected-text editor targets TextBlock (dynamic/l3/text-image.ts:498).",
  "part-headline/content/hide-on-this-screen-the-text-is-kept":
    "NEEDS: a Studio action to remove the bound node and keep the section text.",
  "part-headline/style/size":
    "NEEDS: a stored per-part text size for the catalogue choices.",
  "part-headline/animation/count-up-time":
    "NEEDS: L1-G4-21. Editing this field must require an enabled count_up group and preserve its untouched siblings.",
  "part-headline/style/look": "NEEDS: a stored value for With a line under. K6a-04 declares plain and band.",
  "part-headline/animation/count-up-from": countUpDetails,
  "part-headline/animation/several-numbers": countUpDetails,
}, "INLINE");
