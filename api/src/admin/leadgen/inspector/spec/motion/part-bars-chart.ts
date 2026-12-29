import { visualSettings, cardBinding, chartField, pullUpBinding } from "../../../../../public/leadgen/dynamic/r6-p10/bindings";
import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { defaultVisualProps } from "../../../../../public/leadgen/dynamic/l6/visual-model";
import { std } from "../../engine";
import type { ScalarBinding, WidgetBinding } from "../../types";
import type { ListConfig } from "../../widgets/list";
import type { EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-bars-chart";
const visual = { kind: "scalar", owner: "part", forTypes: ["Visual"] } as const;
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("Visual")));
const values = entry + "/content/values-from-answers";
const barsList = entry + "/content/bars-1-to-8";
const messages = entry + "/content/changing-messages-under-it-up-to-8";
// l6/visual-model.ts:51,367–369: 1 to 8 bars, each { label, value: ValueRef, icon?, conditional? }. Icon is a Button
// icon name or one emoji (visual-model.ts:320–332). A number value is typed in the row; a picked variable is kept.
// Show when: Always deletes the bar's rule; an authored rule is kept (its editor is K7a-76, NEEDS L7a-34).
const barsConfig = {
  mode: "values", path: "props.bars.items", min: 1, max: 8,
  // An older Visual can omit bars (visual-model.ts:532–536); its first rows are saved inside the neutral default.
  parent: { path: "props.bars", value: defaultVisualProps("bars").bars },
  row: { fields: [
    { key: "icon", label: "Icon", kind: "text", optional: true },
    { key: "label", label: "Label", kind: "text" },
    { key: "value", label: "Value", kind: "num-ref" },
    { key: "conditional", label: "Show when", kind: "choice", optional: true, absent: "Always", options: [] },
  ] },
} as const satisfies ListConfig;

function existing(path: string): ScalarBinding {
  return { ...visual, path, key: "existing:" + path };
}

function barKey(id: string): ScalarBinding {
  const key = KEYS_7A.find(row => row.id === id);
  if (!key || (key.record !== "part-type:Visual" && key.record !== "part")) throw new Error("Expected a Visual key for " + id);
  return { ...visual, key: key.id, path: key.path, ...(key.drawnStart !== undefined && { seed: "drawn" }) };
}

function barPicker(suffix: string, mode: string, ...owns: string[]): WidgetBinding {
  return { kind: "widget", owner: "part", forTypes: ["Visual"], widget: "r6-p10-2", covers: [entry + suffix], owns, config: { mode } };
}

const order = entry + "/content/order";
const answer = "/content/answer-whose-taps-set-the-order";
const colour = "/style/colour";
const ends = "/style/first-last";
const limitNumber = { min: 1, max: 8, step: 1 };
const look = entry + "/style/look";
// The reader requires all three fields together, even when the first edit is a gap or corner.
const segments = { path: "props.bars.segments", value: { count: 10, gap_px: 2, corner_px: 2 } };
function segmentField(field: keyof typeof segments.value): ScalarBinding {
  return {
    ...existing(segments.path + "." + field), parent: [barsConfig.parent, segments],
    showIf: { control: look, equals: ["Segments"] },
    ...(field === "count"
      ? { number: { min: 2, max: 20, step: 1 }, absentOption: "", clears: { "": [segments.path] } }
      : { number: { min: 0, max: 24 }, absentOption: String(segments.value[field]) }),
  };
}

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    [entry + "/content/kind"]: {
      ...visual, key: "existing:props.bars.chart", path: "props.bars.chart", parent: barsConfig.parent,
      absentOption: "Bars", valueMap: [{ option: "Pie", stored: "pie" }, { option: "Donut", stored: "donut" }],
    },
    ...visualSettings(entry, { "style/gradient-inside-each-bar": { presence: { on: true } } }),
    [order]: {
      ...barKey("K7a-24"), absentOption: "As built", parent: barsConfig.parent,
      valueMap: [
        { option: "Biggest first", stored: "biggest_first" },
        { option: "By tap order of an answer", stored: "tap_order" },
      ],
    },
    [entry + answer]: barPicker(answer, "bar-answer", "props.dyn.chart.bar_answer", "props.bars.items"),
    [entry + "/content/show-at-most"]: chartField("KR6-P10-05", "bar_max", { number: limitNumber, absentOption: "5" }),
    [entry + "/content/show-at-least-fills-with-the-first-hidden-bars"]:
      chartField("KR6-P10-06", "bar_min", { number: limitNumber, absentOption: "3" }),
    [entry + colour]: barPicker(colour, "bar-colour", "props.dyn.chart.bar_colour", "props.bars.items"),
    [entry + ends]: barPicker(ends, "bar-ends", "props.dyn.chart.bar_ends"),
    [entry + "/style/bar-thickness"]: chartField("KR6-P10-09", "bar_thickness", {
      absentOption: "Medium", valueMap: [
        { option: "Thin", stored: "thin" }, { option: "Medium", stored: "medium" }, { option: "Thick", stored: "thick" },
      ],
    }),
    [look]: {
      ...existing("props.bars.look"), parent: barsConfig.parent, absentOption: "Continuous",
      valueMap: [{ option: "Continuous", stored: "continuous" }, { option: "Segments", stored: "segments" }],
      clears: { Continuous: [segments.path] },
    },
    [entry + "/style/segment-count"]: segmentField("count"),
    [entry + "/style/segment-gap"]: segmentField("gap_px"),
    [entry + "/style/segment-corners"]: segmentField("corner_px"),
    [entry + "/style/card-around-it"]: cardBinding(entry),
    [entry + "/style/more-placement/pull-up-over-the-part-above"]: pullUpBinding,
    [entry + "/animation/bars-grow"]: chartField("KR6-P10-01", "bar_grow", {
      absentOption: "One after another", valueMap: [
        { option: "All together", stored: "together" }, { option: "One after another", stored: "one_by_one" },
      ],
    }),
    [entry + "/animation/each-bar-takes"]:
      chartField("KR6-P10-02", "bar_seconds", { number: { min: 0.1, max: 60, step: 0.05 }, absentOption: "0.8" }),
    [entry + "/animation/gap-between-bars"]:
      chartField("KR6-P10-03", "bar_gap", { number: { min: 0, max: 5, step: 0.05 }, absentOption: "0.15" }),
    // l6/visual-model.ts:306 requires a boolean even when shares are off.
    [entry + "/content/show-as-shares-of-100"]: existing("props.bars.shares"),
    // l6/visual-model.ts:264 requires an explicit display choice in fill.
    [entry + "/content/value-shown"]: {
      ...existing("props.fill.show"),
      valueMap: [
        { option: "%", stored: "percent" }, { option: "Number", stored: "number" }, { option: "None", stored: "none" },
      ],
    },
    [entry + "/content/number-in-the-headline-follows-the-bars-shown"]: barKey("K7a-16"),
    // The fill's own words, seconds and pause draw on every chart kind (l6/client/core.ts visual). The seconds count until
    // Bars grow, Each bar takes or Gap between bars is stored (r6-p10/client/bars.ts barTiming).
    [messages]: { kind: "widget", owner: "part", widget: "list", covers: [messages], owns: ["props.fill.messages"],
      config: { mode: "values", path: "props.fill.messages", max: 8, row: "text" } },
    [entry + "/animation/all-bars-take"]: { ...existing("props.fill.seconds"), number: { min: 0.2, max: 60, step: 0.1 } },
    [entry + "/action/pause-while-any-pop-up-is-open"]: existing("props.fill.pause_for_popup"),
    [values]: { kind: "widget", owner: "part", widget: "values", covers: [values], owns: ["props.dyn.vars"] },
    [barsList]: {
      kind: "widget", owner: "part", widget: "list", covers: [barsList], owns: [barsConfig.path, barsConfig.parent.path], config: barsConfig,
    } satisfies WidgetBinding,
    // l6/inspector-script.ts:347–348 clears a blank screen-reader title.
    [entry + "/content/accessibility/described-for-screen-readers-as"]: { ...existing("props.title"), absentOption: "" },
    // K7a-22 adds a value to the required direction field (l6/visual-model.ts:301).
    [entry + "/style/direction"]: {
      ...barKey("K7a-22"),
      valueMap: [
        { option: "Across", stored: "across" }, { option: "Up", stored: "up" }, { option: "Bar behind label", stored: "behind_label" },
      ],
    },
    [entry + "/style/value-position"]: {
      ...barKey("K7a-17"),
      valueMap: [
        { option: "End of the row", stored: "end_row" },
        { option: "Inside the bar", stored: "inside_bar" },
        { option: "Above the bar", stored: "above_bar" },
      ],
    },
    [entry + "/style/icon"]: {
      ...barKey("K7a-18"), absentOption: "None",
      valueMap: [{ option: "None", stored: "none" }, { option: "Plain", stored: "plain" }, { option: "In a circle", stored: "circle" }],
    },
    // l6/visual-model.ts:307 accepts both stored booleans and an absent tick.
    [entry + "/style/tick-when-a-bar-is-full"]: existing("props.bars.tick"),
    // l6/visual-model.ts:267 also accepts the loader curve. Bars has no chip for it.
    [entry + "/animation/speed"]: {
      ...existing("props.fill.curve"), absentOption: "Steady",
      valueMap: [{ option: "Steady", stored: "steady" }, { option: "Slows at the end", stored: "slows_end" }],
    },
    // l3/options.ts:162–174 accepts an authored {} and preserves options such as from and seconds.
    [entry + "/animation/numbers-count-up-with-the-bars"]: { ...barKey("K7a-19"), presence: { on: {} } },
  },
  pendingReasons: mechanismRows(entry, {}, "INLINE"),
  typeMap: { "Visual:bars": entry },
};
