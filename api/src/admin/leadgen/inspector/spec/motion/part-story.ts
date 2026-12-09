import { std } from "../../engine";
import type { EntrySpecPart } from "./shared";

const entry = "part-story";
const values = entry + "/content/values-from-answers";
const story = "NEEDS: L7a-30 (Story validator).";
const slides = "NEEDS: L7a-30 and show_as support for Story (dynamic/l3/options.ts:460–469).";
// Width and report name require a registered Story for conformance check 4.
// pull_up accepts containers only (dynamic/l3/options.ts:643–649).
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || (!binding.key.startsWith("existing:") &&
    (!binding.forTypes || binding.forTypes.includes("Story")))));

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    // dynamic/l1/vars-option.ts:73–85 accepts this part's picked spans.
    [values]: { kind: "widget", widget: "values", owns: ["props.dyn.vars"], covers: [values] },
  },
  pendingReasons: {
    [entry + "/content/slides"]: story + " K7a-68 names seconds, while L7a-30 validates time. The selected row also needs its picture picker (L1-G4-22).",
    [entry + "/content/advanced/saved-looks"]: "NEEDS: apply and save handlers for Story looks (L1-G4-2).",
    [entry + "/style/look"]: "NEEDS: L7a-29 / L7a-30 (K7a-69).",
    [entry + "/style/shows-progress-with"]: "NEEDS: L7a-28 / L7a-30 and a stored Dots choice. K7a-70 is the Story bars boolean.",
    [entry + "/style/text-size"]: story + " Large and Extra large need a stored text size.",
    [entry + "/style/logo-on-photo-slides"]: "NEEDS: L7a-28 / L7a-30 (K7a-64).",
    [entry + "/style/more-placement/width-in-its-row"]: story,
    [entry + "/style/more-placement/height"]: "NEEDS: the pixel height measured by the Studio edge-drag editor.",
    [entry + "/style/more-placement/side-by-side-with-the-next-part"]: "NEEDS: a Studio action that places both neighbouring parts in one row.",
    [entry + "/style/more-placement/pull-up-over-the-part-above"]: "NEEDS: pull_up support for Story.",
    [entry + "/style/look-for-the-whole-funnel"]: "NEEDS: L8b-07 funnel-default target for Story.",
    [entry + "/animation/each-slide-stays"]: slides,
    [entry + "/animation/slide-change"]: slides,
    [entry + "/animation/slide-change-takes"]: slides,
    [entry + "/animation/wait-before-the-first-slide"]: slides,
    [entry + "/animation/text-comes-in"]: "NEEDS: L7a-30 / L7a-32 (K7a-65).",
    [entry + "/animation/photo"]: "NEEDS: L7a-30 / L7a-31 (K7a-66).",
    [entry + "/animation/at-the-last-slide"]: story + " Stop and Loop need a stored choice.",
    [entry + "/action/when-it-finishes"]: story + " The three completion actions need a stored choice.",
    [entry + "/action/visitor-can"]: "NEEDS: L7a-30 / L7a-31 and a multi-select editor for K7a-67 and K6a-24 together (L1-G4-21).",
    [entry + "/action/events-it-sends"]: story + " Story events need their Event plan editor.",
    [entry + "/action/name-in-reports"]: story,
  },
  typeMap: { Story: entry },
};
