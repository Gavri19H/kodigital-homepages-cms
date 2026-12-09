import { std } from "../../engine";
import type { EntrySpecPart } from "./shared";

const entry = "part-plan-stages";
const values = entry + "/content/values-from-answers";
const stages = "NEEDS: L7a-14 (PlanStages validator).";
const slides = "NEEDS: L7a-14 and show_as support for PlanStages (dynamic/l3/options.ts:460–469).";
// Width and report name need a registered component for conformance check 4.
// The other existing scalar, pull_up, accepts containers only (dynamic/l3/options.ts:643–649).
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || (!binding.key.startsWith("existing:") &&
    (!binding.forTypes || binding.forTypes.includes("PlanStages")))));

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    // dynamic/l1/vars-option.ts:73–85 accepts the part's picked spans on every type.
    [values]: { kind: "widget", widget: "values", owns: ["props.dyn.vars"], covers: [values] },
  },
  pendingReasons: {
    [entry + "/content/stages"]: stages + " K7a-63 requires the selected row's picture picker (L1-G4-22).",
    [entry + "/content/a-small-bar-fills-by-stage-25-50"]: "NEEDS: L7a-13 / L7a-14 (K7a-61).",
    [entry + "/content/advanced/saved-looks"]: "NEEDS: apply and save handlers for Plan stages looks (L1-G4-2).",
    [entry + "/style/tabs-look"]: "NEEDS: L7a-14 / L7a-15 (K7a-74).",
    [entry + "/style/picture-shape"]: stages + " The three picture shapes need a stored setting.",
    [entry + "/style/card"]: stages + " The three card looks need a stored setting.",
    [entry + "/style/more-placement/width-in-its-row"]: stages,
    [entry + "/style/more-placement/height"]: "NEEDS: the pixel height measured by the Studio edge-drag editor.",
    [entry + "/style/more-placement/side-by-side-with-the-next-part"]: "NEEDS: a Studio action that places both neighbouring parts in one row.",
    [entry + "/style/more-placement/pull-up-over-the-part-above"]: "NEEDS: pull_up support for PlanStages.",
    [entry + "/style/look-for-the-whole-funnel"]: "NEEDS: L8b-07 funnel-default target for Plan stages.",
    [entry + "/animation/stage-change"]: slides,
    [entry + "/animation/stage-change-takes"]: slides,
    [entry + "/animation/auto-play"]: slides,
    [entry + "/animation/next-stage-peeks-in"]: slides,
    [entry + "/action/continue-goes-through-the-stages-first"]: slides,
    [entry + "/action/button-on-the-stages-before-the-last"]: "NEEDS: L7a-13 / L7a-14 (K7a-62).",
    [entry + "/action/button-on-the-last-stage"]: slides,
    [entry + "/action/tapping-a-tab-jumps-to-that-stage"]: stages + " Tapping a tab needs a stored choice.",
    [entry + "/action/when-it-finishes"]: stages + " The three completion actions need a stored choice.",
    [entry + "/action/events-it-sends"]: stages + " Stage events need their Event plan editor.",
    [entry + "/action/name-in-reports"]: stages,
  },
  typeMap: { PlanStages: entry },
};
