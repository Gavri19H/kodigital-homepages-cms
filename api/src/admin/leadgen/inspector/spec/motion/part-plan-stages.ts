import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { std } from "../../engine";
import type { ScalarBinding } from "../../types";
import type { EntrySpecPart } from "./shared";

const entry = "part-plan-stages";
const values = entry + "/content/values-from-answers";
// content-schema.ts:2495–2504,4166–4179 validates width and report name on the registered part.
// dynamic/l3/options.ts:643–648 restricts the standard pull-up control to containers.
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("PlanStages")));
const slides = "NEEDS: PlanStages slide settings. dynamic/l3/options.ts:461 excludes PlanStages from show_as.";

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
  pendingReasons: {
    [entry + "/content/stages"]: "NEEDS: L1-G4-22. K7a-63 has 2–8 tab, picture, title and text rows (plan-stages/model.ts:59–89). The table's Picture cell needs a media picker for the selected row.",
    [entry + "/content/advanced/saved-looks"]: "NEEDS: apply and save handlers for Plan stages looks (L1-G4-2).",
    [entry + "/style/picture-shape"]: "NEEDS: a PlanStages picture shape. plan-stages/model.ts:39–42 rejects unlisted fields.",
    [entry + "/style/card"]: "NEEDS: a PlanStages card style. plan-stages/render.ts:10 fixes the panel style.",
    [entry + "/style/more-placement/height"]: "NEEDS: the pixel height measured by the Studio edge-drag editor.",
    [entry + "/style/more-placement/side-by-side-with-the-next-part"]: "NEEDS: a Studio action that places both neighbouring parts in one row.",
    [entry + "/style/more-placement/pull-up-over-the-part-above"]: "NEEDS: pull_up support for PlanStages.",
    [entry + "/style/look-for-the-whole-funnel"]: "NEEDS: L8b-07 funnel-default target for Plan stages.",
    [entry + "/animation/stage-change"]: slides,
    [entry + "/animation/stage-change-takes"]: slides,
    [entry + "/animation/auto-play"]: slides,
    [entry + "/animation/next-stage-peeks-in"]: slides,
    [entry + "/action/continue-goes-through-the-stages-first"]: slides,
    [entry + "/action/button-on-the-last-stage"]: "NEEDS: a final-stage label on PlanStages. plan-stages/client/pack.ts:116–120 restores the section's Continue label after the last stage.",
    [entry + "/action/tapping-a-tab-jumps-to-that-stage"]: "NEEDS: a stored tab-tapping setting. plan-stages/client/pack.ts:57 always selects the tapped stage.",
    [entry + "/action/when-it-finishes"]: "NEEDS: a stored PlanStages completion action. plan-stages/model.ts:39–42 accepts no finish setting.",
    [entry + "/action/events-it-sends"]: "NEEDS: the selected funnel's Event plan destination. widgets/list.ts:506–511 uses a literal URL.",
  },
  typeMap: { PlanStages: entry },
};
