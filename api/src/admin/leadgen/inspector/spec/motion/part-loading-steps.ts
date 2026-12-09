import { ALL_KEYS } from "../../../../../public/leadgen/dynamic/keys";
import { std } from "../../engine";
import type { ScalarBinding, ValueMapEntry } from "../../types";
import type { EntrySpecPart } from "./shared";

const entry = "part-loading-steps";
const steps = entry + "/content/steps-one-per-line-an-emoji-at-the-start-becomes-the-icon";
const more = entry + "/style/more-style/";
const pause = entry + "/action/pause-and-ask";
const events = entry + "/action/events-it-sends";

// conformance.ts:202–229 supplies a bare LoadingSteps. Its validator requires at least one step.
// Width and name can use the standard bindings once that sample includes the tile's required labels.
const sample = "NEEDS: L1-G4-11. The LoadingSteps conformance sample needs props.steps from its library tile.";
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) => binding.kind !== "scalar" ||
  (binding.path !== "layout.width" && binding.path !== "question_key" && (!binding.forTypes || binding.forTypes.includes("LoadingSteps")))));

function stepKey(id: string, absentOption: string, valueMap: ValueMapEntry[]): ScalarBinding {
  const key = ALL_KEYS.find(def => def.id === id);
  if (!key || key.record !== "part-type:LoadingSteps") throw new Error(`Missing LoadingSteps key ${id}`);
  return {
    kind: "scalar", owner: "part", forTypes: ["LoadingSteps"], key: key.id, path: key.path,
    absentOption, valueMap, ...(key.drawnStart !== undefined && { seed: "drawn" }),
  };
}

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    // loading-steps/model.ts:25–33 stores the original text (including the leading emoji) of each step.
    [steps]: { kind: "widget", owner: "part", widget: "list", covers: [steps], owns: ["props.steps"],
      config: { mode: "values", path: "props.steps", max: 8, row: "text" } },
    // loading-steps/model.ts:48–60 and render.ts:11,25,28. Explicit and absent defaults draw alike.
    [entry + "/style/look"]: stepKey("K7b-09", "Bar under label", [
      { option: "Checklist", stored: "checklist" }, { option: "Bar under label", stored: "bar_under_label" },
      { option: "Ring", stored: "ring" },
    ]),
    [more + "steps-not-started-yet"]: stepKey("K7b-06", "Shown, dimmed", [
      { option: "Shown, dimmed", stored: "shown_dimmed" }, { option: "Hidden until their turn", stored: "hidden_until_their_turn" },
    ]),
    [more + "bar-ends"]: stepKey("K7a-01", "Round", [
      { option: "Round", stored: "round" }, { option: "Square", stored: "square" },
    ]),
    // loading-steps/client/pack.ts:69–73 animates only an explicit pops or fades.
    [entry + "/animation/tick-appears"]: stepKey("K7b-08", "Instantly", [
      { option: "Pops in", stored: "pops" }, { option: "Fades in", stored: "fades" },
      { option: "Instantly", stored: "instantly" },
    ]),
    // loading-steps/model.ts:61–64 and client/pack.ts:119. A missing pause flag keeps filling.
    [entry + "/action/while-a-pop-up-is-open"]: stepKey("K7b-32", "Keep filling", [
      { option: "Pause the loader", stored: true }, { option: "Keep filling", stored: false },
    ]),
    // L4-03 link destinations. K7b-10 belongs to the funnel's pop-up rules.
    [pause]: { kind: "widget", widget: "list", covers: [pause], owns: [], config: { mode: "link", to: "#popups" } },
    [events]: { kind: "widget", widget: "list", covers: [events], owns: [], config: { mode: "link", to: "#event-plan" } },
  },
  pendingReasons: {
    [entry + "/content/words-under-the-steps/changing-messages-while-it-fills-up-to-8"]:
      "NEEDS: LoadingSteps message storage and rendering. Only Visual accepts fill.messages.",
    [entry + "/content/words-under-the-steps/values-from-answers"]:
      "NEEDS: a LoadingSteps message field that accepts picked values.",
    [entry + "/content/accessibility/described-for-screen-readers-as"]:
      "NEEDS: an accessible title on LoadingSteps. The renderer supplies a fixed list label.",
    [entry + "/content/advanced/saved-looks"]: "NEEDS: Studio actions to apply and save a LoadingSteps look.",
    [entry + "/style/bar-thickness"]: "NEEDS: a LoadingSteps bar thickness setting. The track has a fixed height.",
    [entry + "/style/while-filling-when-done"]: "NEEDS: LoadingSteps display settings for the percentage and the completion tick.",
    [entry + "/style/bar-colour"]: "NEEDS: a part colour override consumed by LoadingSteps. Its fill reads the theme success colour.",
    [more + "label-size"]: "NEEDS: a LoadingSteps label size setting.",
    [more + "alignment"]: "NEEDS: a LoadingSteps label alignment setting.",
    [more + "width-in-its-row"]: sample,
    [more + "height"]: "NEEDS: the custom pixel height from the Studio edge-drag editor.",
    [more + "side-by-side-with-the-next-part"]: "NEEDS: a Studio layout action that groups both neighbouring parts.",
    [more + "pull-up-over-the-part-above"]: "NEEDS: pull_up support for LoadingSteps. The option group accepts containers.",
    [entry + "/style/look-for-the-whole-funnel"]: "NEEDS: a LoadingSteps entry in FUNNEL_DEFAULT_TARGETS.",
    [entry + "/animation/bars-fill"]: "NEEDS: a LoadingSteps fill-order setting. The visitor fills the steps in sequence.",
    [entry + "/animation/each-bar-takes"]: "NEEDS: a shared step duration setting. K7b-07 stores one number per step.",
    [entry + "/animation/speed"]: "NEEDS: a LoadingSteps speed setting. K7a-03 belongs to Visual.",
    [entry + "/animation/different-time-per-step"]: "NEEDS: a K7b-07 numeric list editor with one time for each step.",
    [entry + "/animation/the-counts"]: "NEEDS: a LoadingSteps setting to switch off the percentage.",
    [entry + "/action/when-it-finishes"]: "NEEDS: a completion action with a screen or pop-up destination. Continue timing belongs to the section.",
    [entry + "/action/name-in-reports"]: sample,
  },
  // dynamic/loading-steps/index.ts:10 registers the component under its own type.
  typeMap: { LoadingSteps: entry },
};
