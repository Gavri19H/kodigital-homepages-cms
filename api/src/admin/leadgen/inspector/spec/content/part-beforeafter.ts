import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { beforeAfter, imageKey, imageField, imageAlt, imageCorners, mediaPicker, leftPicture, rightPicture, compareTextFields, compareTextControls, compareChips } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-beforeafter";

export const bindings: Record<ControlId, Binding> = {
  ...std(beforeAfter),
  [leftPicture]: mediaPicker("props.logoMediaId", [leftPicture]),
  // dynamic/l3/options.ts:338–342 requires the right picture's storage key.
  [rightPicture]: mediaPicker("props.dyn.compare.right", [rightPicture]),
  // text-image.ts:378–440 reconciles the four text fields with the shared spans checked by dynamic/l3/options.ts:343–364.
  [compareTextControls[0]!]: {
    kind: "widget", owner: "part", widget: "dyn-group", config: { groupKey: "compare" }, covers: compareTextControls,
    owns: [...compareTextFields.map(field => "props.dyn.compare." + field), "props.dyn.compare.spans"],
  },
  [beforeAfter + "/content/left-chips-up-to-3"]: compareChips("left"),
  [beforeAfter + "/content/right-chips-up-to-3"]: compareChips("right"),
  [beforeAfter + "/content/descriptions-for-screen-readers"]: imageAlt,
  [beforeAfter + "/style/look"]: {
    ...imageKey("K6a-13"), absentOption: "Drag handle",
    valueMap: [{ option: "Drag handle", stored: "slider" }, { option: "Side by side", stored: "side_by_side" }],
  },
  // dynamic/l3/options.ts:359,364–366 checks the switch and the integer percentage.
  [beforeAfter + "/style/handle-starts-at"]: imageField("props.dyn.compare.start", {
    absentOption: "50", number: { min: 5, max: 95, step: 1 },
  }),
  [beforeAfter + "/style/dark-shade-behind-the-text"]: imageField("props.dyn.compare.gradient"),
  [beforeAfter + "/style/shape"]: {
    ...imageKey("K6a-10"), valueMap: [
      { option: "Square", stored: "square" }, { option: "4:3", stored: "4_3" }, { option: "Tall 3:4", stored: "tall_3_4" },
    ],
  },
  [beforeAfter + "/style/corners"]: imageCorners,
  // ui-section-studio.ts:11227–11237 stores the part's width preset separately from its width within a row.
  [beforeAfter + "/style/width"]: imageField("design_overrides.size.width", {
    valueMap: [{ option: "Medium", stored: "m" }, { option: "Large", stored: "l" }, { option: "Full", stored: "full" }],
  }),
  [beforeAfter + "/style/handle-colour"]: { ...imageKey("K6a-11"), colour: "theme-role" },
  [beforeAfter + "/animation/handle-hint"]: {
    ...imageKey("K6a-12"), absentOption: "None", valueMap: [
      { option: "None", stored: "none" }, { option: "Slides once to show it moves", stored: "slides_once_show_moves" },
      { option: "Wiggles until first touch", stored: "wiggles_until_first_touch" },
    ],
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  [beforeAfter + "/content/values-from-answers/btns-1"]: "NEEDS: L3-09 actions for the active comparison text and its variable format.",
  [beforeAfter + "/content/values-from-answers/values-used"]: "NEEDS: a values widget for props.dyn.compare.spans. The part values widget edits props.dyn.vars.",
  [beforeAfter + "/content/rows-under-the-pictures"]: "NEEDS: L1-G4-22 / K6a-09. Rows need a Shown as picker and cells for either text, a 0–5 level, or a picked variable (dynamic/l3/options.ts:283–322).",
}, "INLINE");
