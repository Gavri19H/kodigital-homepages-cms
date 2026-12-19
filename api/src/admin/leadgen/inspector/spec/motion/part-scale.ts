import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { defaultVisualProps } from "../../../../../public/leadgen/dynamic/l6/visual-model";
import { cardBinding, chartField, chartWidget, pullUpBinding } from "../../../../../public/leadgen/dynamic/r6-p10/bindings";
import { std } from "../../engine";
import type { ScalarBinding, WidgetBinding } from "../../types";
import type { ListConfig } from "../../widgets/list";
import type { EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-scale";
const visual = { kind: "scalar", owner: "part", forTypes: ["Visual"] } as const;
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("Visual")));

function scaleKey(id: string, seed = true): ScalarBinding {
  const key = KEYS_7A.find(def => def.id === id);
  if (!key || (key.record !== "part" && key.record !== "part-type:Visual")) throw new Error(`Missing Visual key ${id}`);
  return { ...visual, key: key.id, path: key.path, ...(seed && key.drawnStart !== undefined && { seed: "drawn" }) };
}

function valueRef(id: string, path: string): WidgetBinding {
  return { kind: "widget", owner: "part", widget: "value-ref", covers: [id], owns: [path], config: { path } };
}

// dynamic/l6/visual-model.ts:399 stores the title used for the accessible name in dynamic/l6/visual-def.ts:31.
const title = { ...visual, key: "existing:props.title", path: "props.title", absentOption: "" };
const scaleParent = { path: "props.scale", value: defaultVisualProps("scale").scale };
const track = entry + "/style/track";
// Blocks without geometry retain the original zone drawing. Clearing the count restores it.
const blocks = { path: "props.scale.blocks", value: { count: 10, gap_px: 2, corner_px: 2 } };
function blockField(field: keyof typeof blocks.value): ScalarBinding {
  const path = blocks.path + "." + field;
  return {
    ...visual, key: "existing:" + path, path, parent: [scaleParent, blocks],
    showIf: { control: track, equals: ["Blocks"] },
    ...(field === "count"
      ? { number: { min: 2, max: 20, step: 1 }, absentOption: "", clears: { "": [blocks.path] } }
      : { number: { min: 0, max: 24 }, absentOption: String(blocks.value[field]) }),
  };
}

function scaleChoice(key: string, absentOption: string, options: Record<string, string>): ScalarBinding {
  return {
    ...scaleKey(key, false), parent: scaleParent, absentOption,
    valueMap: Object.entries(options).map(([option, stored]) => ({ option, stored })),
  };
}

const zones = "part-scale/content/zones-2-to-6";
// visual-model.ts:64,388–407: 2 to 6 zones { upto, label, tone? } with rising upper limits, so rows keep their order.
// zone_messages point at zones by index (visual-model.ts:409–425): a referenced zone and those before it stay.
const zonesConfig = {
  mode: "values", path: "props.scale.zones", min: 2, max: 6, move: false,
  guard: { path: "props.scale.zone_messages", key: "zone" },
  parent: { path: "props.scale", value: defaultVisualProps("scale").scale },
  row: { fields: [
    { key: "upto", label: "Up to", kind: "num" },
    { key: "label", label: "Label", kind: "text" },
    { key: "tone", label: "Colour", kind: "choice", optional: true, options: [
      { label: "Good", stored: "good" }, { label: "Middle", stored: "mid" }, { label: "Bad", stored: "bad" },
      { label: "Highlight", stored: "highlight" },
    ] },
  ] },
} as const satisfies ListConfig;

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    "part-scale/content/title": title,
    // dynamic/l6/visual-model.ts:400,402–403 accept {num} or {var, format?}; client/scale.ts:81–92 reads them.
    "part-scale/content/value": valueRef("part-scale/content/value", "props.start"),
    "part-scale/content/lowest": valueRef("part-scale/content/lowest", "props.min"),
    "part-scale/content/highest": valueRef("part-scale/content/highest", "props.max"),
    "part-scale/content/values-from-answers": {
      kind: "widget", owner: "part", widget: "values", covers: ["part-scale/content/values-from-answers"], owns: ["props.dyn.vars"],
    },
    "part-scale/content/accessibility/described-for-screen-readers-as": title,
    [zones]: {
      kind: "widget", owner: "part", widget: "list", covers: [zones], owns: [zonesConfig.path, zonesConfig.parent.path], config: zonesConfig,
    },
    // visual-model.ts:439 requires the marker label (40 characters). An older Visual can omit scale (visual-model.ts:437–447,534),
    // so the first label edit stores the neutral default scale (zones and label) around it.
    "part-scale/content/you-label": {
      ...visual, key: "existing:props.scale.you_label", path: "props.scale.you_label",
      parent: { path: "props.scale", value: defaultVisualProps("scale").scale },
    },
    // W2-I (walk-fit 40 BMI summary): the title row above the track (client/scale.ts:212–232). Both settings are
    // stored inside the optional scale object, so a first edit on an older Visual stores the neutral default scale too.
    "part-scale/content/show-the-title-on-the-page": { ...scaleKey("K7a-34"), parent: scaleParent },
    "part-scale/content/reference-mark": { ...scaleKey("K7a-35"), absentOption: "", parent: scaleParent },
    // dynamic/l6/visual-model.ts:553–556. This setting is stored outside the optional scale object.
    "part-scale/style/grid-lines-behind": { ...scaleKey("K7a-13"), valueMap: [
      { option: "None", stored: "none" }, { option: "Dashed", stored: "dashed" },
    ] },
    // dynamic/l6/visual-model.ts:262–263 and admin/leadgen/dynamic/l6/inspector-script.ts:339.
    "part-scale/animation/takes": {
      ...visual, key: "existing:props.fill.seconds", path: "props.fill.seconds", number: { min: 0.2, max: 60, step: 0.1 },
    },
    // dynamic/l6/client/core.ts:78–85 gives an absent curve and "steady" the same fill progress.
    "part-scale/animation/speed": {
      ...scaleKey("K7a-03"), absentOption: "Steady",
      valueMap: [{ option: "Steady", stored: "steady" }, { option: "Slows at the end", stored: "slows_end" }],
    },
    // dynamic/l3/options.ts:161–170: an empty object enables count-up, and an authored object carries its settings.
    "part-scale/animation/number-counts-up-with-the-marker": { ...scaleKey("K7a-19"), presence: { on: {} } },
    [entry + "/content/numbers-under-the-zone-edges"]: chartWidget(entry + "/content/numbers-under-the-zone-edges", "toggle",
      ["props.scale.numbers_under_zone", scaleParent.path], { path: "props.scale.numbers_under_zone", fallback: true, parent: scaleParent }),
    [entry + "/content/message-for-the-visitor-s-zone"]: chartWidget(entry + "/content/message-for-the-visitor-s-zone", "zone-messages",
      ["props.scale.zone_messages", scaleParent.path], { path: "props.scale.zone_messages", parent: scaleParent }),
    [track]: {
      ...scaleChoice("K7a-41", "Smooth colours", {
        "Smooth colours": "smooth", Blocks: "blocks", "One colour": "one_colour",
      }),
      clears: { "Smooth colours": [blocks.path], "One colour": [blocks.path] },
    },
    [entry + "/style/segment-count"]: blockField("count"),
    [entry + "/style/segment-gap"]: blockField("gap_px"),
    [entry + "/style/segment-corners"]: blockField("corner_px"),
    [entry + "/style/marker"]: scaleChoice("K7a-73", "Dot and bubble", {
      "Dot and bubble": "dot_bubble", Pin: "pin", Line: "line",
    }),
    [entry + "/style/zone-labels"]: chartField("KR6-P10-21", "zone_labels", {
      absentOption: "Under the scale", valueMap: [
        { option: "Under the scale", stored: "under" }, { option: "Hidden", stored: "hidden" },
      ],
    }),
    [entry + "/style/visitor-s-zone-label"]: scaleChoice("K7a-38", "Bold", {
      Bold: "bold", "Same as the others": "same_as_others",
    }),
    [entry + "/style/thickness"]: chartField("KR6-P10-22", "scale_thickness", {
      absentOption: "Medium", valueMap: [
        { option: "Thin", stored: "thin" }, { option: "Medium", stored: "medium" }, { option: "Thick", stored: "thick" },
      ],
    }),
    [entry + "/style/card-around-it"]: cardBinding(entry),
    [entry + "/style/more-placement/pull-up-over-the-part-above"]: pullUpBinding,
    [entry + "/animation/marker"]: scaleChoice("K7a-40", "Slides from the lowest end to the value", {
      "Slides from the lowest end to the value": "slides", "Appears at the value": "at_value",
    }),
    [entry + "/animation/bubble"]: scaleChoice("K7a-39", "With the marker", {
      "Pops in when the marker stops": "after_marker", "With the marker": "with_marker",
    }),
    [entry + "/action/moves-at-once-when-an-answer-on-this-screen-changes"]: chartWidget(
      entry + "/action/moves-at-once-when-an-answer-on-this-screen-changes", "toggle",
      ["props.dyn.chart.redraw"], { path: "props.dyn.chart.redraw", fallback: true }),
  },
  pendingReasons: mechanismRows(entry, {}, "INLINE"),
  typeMap: { "Visual:scale": entry },
};
