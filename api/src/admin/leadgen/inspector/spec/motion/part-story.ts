import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { std } from "../../engine";
import type { ScalarBinding, ValueMapEntry } from "../../types";
import type { EntrySpecPart } from "./shared";

const entry = "part-story";
const values = entry + "/content/values-from-answers";
// content-schema.ts:2495–2504,4166–4179 accepts width and report name on Story.
// The pull-up group in dynamic/l3/options.ts:643–648 only applies to containers.
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("Story")));
const deck = "NEEDS: L1-G4-21. Story accepts show_as, but its library tile has no group. The first edit must supply mode=slides (l3/options.ts:461–466).";

function storyKey(id: string, valueMap: ValueMapEntry[], absentOption?: string): ScalarBinding {
  const key = KEYS_7A.find(def => def.id === id);
  if (!key || key.record !== "part-type:Story") throw new Error("Missing Story key " + id);
  return { kind: "scalar", owner: "part", forTypes: ["Story"], key: key.id, path: key.path, valueMap, absentOption,
    ...(key.drawnStart !== undefined && { seed: "drawn" }) };
}

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    // dynamic/l1/vars-option.ts:73–85 accepts this part's picked spans.
    [values]: { kind: "widget", widget: "values", owns: ["props.dyn.vars"], covers: [values] },
    // dynamic/story/model.ts:40–43.
    [entry + "/style/look"]: storyKey("K7a-69", [
      { option: "Big text", stored: "big_text" }, { option: "Full-screen photo", stored: "full_screen_photo" },
      { option: "Card", stored: "card" },
    ]),
    // dynamic/story/model.ts:47–50 and render.ts:13. An absent logo setting hides the logo.
    [entry + "/style/logo-on-photo-slides"]: storyKey("K7a-64", [
      { option: "Shown", stored: "shown" }, { option: "Hidden", stored: "hidden" },
    ], "Hidden"),
    // dynamic/story/model.ts:51–54 and client/pack.ts:242. Only fades_up_after delays the caption.
    [entry + "/animation/text-comes-in"]: storyKey("K7a-65", [
      { option: "With the slide", stored: "slide" }, { option: "Fades up after it", stored: "fades_up_after" },
    ], "With the slide"),
    // dynamic/story/model.ts:55–58. The Story photo uses K7a-66. Picture's timeline owns K7b-03.
    [entry + "/animation/photo"]: storyKey("K7a-66", [
      { option: "Still", stored: "still" }, { option: "Slow zoom", stored: "slow_zoom" },
    ]),
  },
  pendingReasons: {
    [entry + "/content/slides"]: "NEEDS: L7a-40 / L1-G4-22. K7a-68 names seconds in keys/7a.ts:431, while story/model.ts:84–90 requires time from SLIDE_TIMES. The Picture cell needs a media picker for the selected row.",
    [entry + "/content/advanced/saved-looks"]: "NEEDS: apply and save handlers for Story looks (L1-G4-2).",
    [entry + "/style/shows-progress-with"]: "NEEDS: L1-G4-21. K7a-70 stores only bars (story/model.ts:44–46). Dots and bars can both be selected and use separate settings.",
    [entry + "/style/text-size"]: "NEEDS: a Story text size setting. story/render.ts:19 fixes the caption size.",
    [entry + "/style/more-placement/height"]: "NEEDS: the pixel height measured by the Studio edge-drag editor.",
    [entry + "/style/more-placement/side-by-side-with-the-next-part"]: "NEEDS: a Studio action that places both neighbouring parts in one row.",
    [entry + "/style/more-placement/pull-up-over-the-part-above"]: "NEEDS: pull_up support for Story.",
    [entry + "/style/look-for-the-whole-funnel"]: "NEEDS: L8b-07 funnel-default target for Story.",
    [entry + "/animation/each-slide-stays"]: "NEEDS: a Story default slide duration. story/model.ts:88 requires time on every row and story/index.ts:12 uses those values.",
    [entry + "/animation/slide-change"]: deck + " Funnel default also clears transition_s.",
    [entry + "/animation/slide-change-takes"]: deck + " transition_s requires a transition and one of SLIDE_CHANGE_TIMES.",
    [entry + "/animation/wait-before-the-first-slide"]: deck + " start_s requires a stepped deck without peek and one of SLIDE_START_TIMES.",
    [entry + "/animation/at-the-last-slide"]: "NEEDS: a Story stop/loop setting. story/model.ts:66–68 rejects unlisted fields.",
    [entry + "/action/when-it-finishes"]: "NEEDS: a stored Story completion action. story/model.ts:66–68 accepts no finish setting.",
    [entry + "/action/visitor-can"]: "NEEDS: L1-G4-21. The gesture set (K7a-67, story/model.ts:59–65) and Pause while touched (K6a-24, l3/options.ts:537) must coexist on independent paths.",
    [entry + "/action/events-it-sends"]: "NEEDS: the selected funnel's Event plan destination. widgets/list.ts:506–511 uses a literal URL.",
  },
  typeMap: { Story: entry },
};
