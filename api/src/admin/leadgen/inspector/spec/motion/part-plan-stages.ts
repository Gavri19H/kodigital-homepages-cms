import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { std } from "../../engine";
import type { ScalarBinding, WidgetBinding } from "../../types";
import type { EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-plan-stages";
const values = entry + "/content/values-from-answers";
// content-schema.ts:2495–2504,4166–4179 validates width and report name on the registered part.
// dynamic/l3/options.ts:643–648 restricts the standard pull-up control to containers.
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("PlanStages")));
const types = ["PlanStages"];
const native = "props.dyn.plan_stage.";
const shared = "props.dyn.show_as.";

function stageSetting(suffix: string, field: string, sharedField: string, label: string, type: string,
  fallback: string | number | boolean): WidgetBinding {
  return { kind: "widget", widget: "r6-p08", forTypes: types, owner: "part", covers: [entry + "/" + suffix],
    owns: sharedField ? [native + field, shared + sharedField] : [native + field], config: { mode: "stage-" + field, field, sharedField, label, type, fallback } };
}

function planKey(id: string): ScalarBinding {
  const key = KEYS_7A.find(def => def.id === id);
  if (!key || key.record !== "part-type:PlanStages") throw new Error("Missing PlanStages key " + id);
  return { kind: "scalar", owner: "part", forTypes: ["PlanStages"], key: key.id, path: key.path,
    ...(key.drawnStart !== undefined && { seed: "drawn" }) };
}

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    [entry + "/content/stages"]: {
      kind: "widget", widget: "r6-p08", owner: "part", forTypes: types, covers: [entry + "/content/stages"],
      owns: ["props.stages"], config: { mode: "stage-rows" },
    },
    [entry + "/style/picture-shape"]: stageSetting("style/picture-shape", "picture_shape", "", "Picture shape", "chips", "wide"),
    [entry + "/style/card"]: stageSetting("style/card", "card", "", "Card", "chips", "filled"),
    [entry + "/action/tapping-a-tab-jumps-to-that-stage"]: stageSetting("action/tapping-a-tab-jumps-to-that-stage",
      "tap_tabs", "", "Tapping a tab jumps to that stage", "toggle", true),
    [entry + "/animation/stage-change"]: stageSetting("animation/stage-change", "transition", "transition", "Stage change", "chips", "across"),
    [entry + "/animation/stage-change-takes"]: stageSetting("animation/stage-change-takes", "duration_s", "transition_s", "Stage change takes", "number", 0.4),
    [entry + "/animation/auto-play"]: stageSetting("animation/auto-play", "autoplay_s", "autoplay_s", "Auto-play", "number", 0),
    [entry + "/animation/next-stage-peeks-in"]: stageSetting("animation/next-stage-peeks-in", "peek", "peek", "Next stage peeks in", "toggle", false),
    [entry + "/action/continue-goes-through-the-stages-first"]: stageSetting("action/continue-goes-through-the-stages-first",
      "continue_through", "continue_through", "Continue goes through the stages first", "toggle", true),
    [entry + "/action/button-on-the-last-stage"]: stageSetting("action/button-on-the-last-stage", "last_label", "last_label", "Button on the last stage", "text", "Continue"),
    // dynamic/plan-stages/model.ts:50–53 accepts either boolean.
    [entry + "/content/a-small-bar-fills-by-stage-25-50"]: planKey("K7a-61"),
    // dynamic/l1/vars-option.ts:73–85 accepts the part's picked spans on every type.
    [values]: { kind: "widget", widget: "values", owns: ["props.dyn.vars"], covers: [values] },
    // dynamic/plan-stages/model.ts:4,45–49 accepts these four stored tab looks.
    [entry + "/style/tabs-look"]: {
      ...planKey("K7a-74"), valueMap: [
        { option: "Pills", stored: "pills" }, { option: "Underline", stored: "underline" },
        { option: "Numbers", stored: "numbers" }, { option: "Dots", stored: "dots" },
      ],
    },
    // dynamic/plan-stages/model.ts:55–58 accepts an optional button label of up to 80 characters.
    [entry + "/action/button-on-the-stages-before-the-last"]: { ...planKey("K7a-62"), absentOption: "" },
  },
  pendingReasons: mechanismRows(entry, {}, "INLINE"),
  typeMap: { PlanStages: entry },
};
