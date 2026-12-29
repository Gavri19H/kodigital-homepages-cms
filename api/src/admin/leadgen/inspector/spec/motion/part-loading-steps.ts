import { visualSettings } from "../../../../../public/leadgen/dynamic/r6-p10/bindings";
import { ALL_KEYS } from "../../../../../public/leadgen/dynamic/keys";
import { std } from "../../engine";
import type { ScalarBinding, ValueMapEntry } from "../../types";
import type { EntrySpecPart } from "./shared";
import { partScalar, partWidget, choices } from "../../../../../public/leadgen/dynamic/r6-p12/inspector-bindings";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-loading-steps";
const steps = entry + "/content/steps-one-per-line-an-emoji-at-the-start-becomes-the-icon";
const more = entry + "/style/more-style/";
const pause = entry + "/action/pause-and-ask";
const events = entry + "/action/events-it-sends";

const loading = (path: string, settings?: Parameters<typeof partScalar>[2]) => partScalar("LoadingSteps", path, settings);
const messages = entry + "/content/words-under-the-steps/changing-messages-while-it-fills-up-to-8";
const values = entry + "/content/words-under-the-steps/values-from-answers";
const times = entry + "/animation/different-time-per-step";
const status = entry + "/style/while-filling-when-done";

const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) => binding.kind !== "scalar" ||
  !binding.forTypes || binding.forTypes.includes("LoadingSteps")));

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
    [entry + "/style/backdrop"]: loading("props.backdrop", choices("None", { None: "none", "World map": "world_map" })),
    ...visualSettings(entry, { "style/bar-end-colour": { colour: "theme-role", absentOption: "Same as bar colour" } }),
    [messages]: { kind: "widget", owner: "part", widget: "list", covers: [messages], owns: ["props.fill.messages"],
      config: { mode: "values", path: "props.fill.messages", max: 8, row: "text" } },
    [values]: { kind: "widget", owner: "part", widget: "values", covers: [values], owns: ["props.dyn.vars"] },
    [entry + "/content/accessibility/described-for-screen-readers-as"]: loading("props.title", { absentOption: "" }),
    [entry + "/style/bar-thickness"]: loading("props.bars.thickness", { ...choices("Medium", { Thin: "thin", Medium: "medium", Thick: "thick" }), overruledBy: ["props.bars.height_px"] }),
    [status]: partWidget(status, "r6-p12-2", "status", ["props.fill.show", "props.bars.tick"]),
    // Wins over the thickness; empty = the thickness. The ring and the tick circle have no bar.
    [entry + "/style/exact-bar-height"]: loading("props.bars.height_px", { number: { min: 1, max: 40, step: 1 }, absentOption: "", clears: ["props.bars.thickness"],
      showIf: { control: entry + "/style/look", equals: ["Bar under label"] } }),
    // Only the look with a bar has a place under it. Above = nothing stored.
    [entry + "/style/words-and-percent"]: loading("props.bars.words", { ...choices("Above the bar", { "Under the bar": "under" }),
      clears: { "Above the bar": ["props.bars.words"] }, showIf: { control: entry + "/style/look", equals: ["Bar under label"] } }),
    [entry + "/style/percent"]: loading("props.bars.percent", { ...choices("Like the words", { "Bold and dark": "bold_dark" }),
      clears: { "Like the words": ["props.bars.percent"] } }),
    [entry + "/style/bar-colour"]: loading("design_overrides.featureColor", { pruneEmpty: true, colour: "theme-role", absentOption: "Theme: Success" }),
    [more + "label-size"]: loading("props.label_size", choices("Medium", { Small: "small", Medium: "medium" })),
    [more + "pull-up-over-the-part-above"]: loading("props.dyn.pull_up.step", {
      ...choices("None", { Small: "sm", Medium: "md", Large: "lg" }), clears: { None: ["props.dyn.pull_up"] },
    }),
    [more + "alignment"]: loading("props.align", choices("Left", { Left: "left", Centre: "center" })),
    [entry + "/animation/bars-fill"]: loading("props.bars.order", choices("One after another", { "All together": "together", "One after another": "sequence" })),
    [entry + "/animation/each-bar-takes"]: loading("props.fill.seconds", { number: { min: 0.2, max: 60, step: 0.1 }, absentOption: "4" }),
    [entry + "/animation/speed"]: loading("props.fill.curve", choices("Steady", {
      Steady: "steady", "Slows at the end": "slows_end", "Stops and starts like real loading": "stops_starts_like_real",
    })),
    [times]: partWidget(times, "r6-p12-2", "times", ["props.step_seconds"]),
    [entry + "/animation/the-counts"]: loading("props.fill.counts", choices("With the bar", { "With the bar": "with_bar", Off: "off" })),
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
  pendingReasons: mechanismRows(entry, {}, "INLINE"),
  // dynamic/loading-steps/index.ts:10 registers the component under its own type.
  typeMap: { LoadingSteps: entry },
};
