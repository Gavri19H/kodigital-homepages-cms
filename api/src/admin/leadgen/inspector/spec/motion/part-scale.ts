import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { defaultVisualProps } from "../../../../../public/leadgen/dynamic/l6/visual-model";
import { std } from "../../engine";
import type { ScalarBinding, WidgetBinding } from "../../types";
import type { ListConfig } from "../../widgets/list";
import type { EntrySpecPart } from "./shared";

const entry = "part-scale";
const visual = { kind: "scalar", owner: "part", forTypes: ["Visual"] } as const;
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("Visual")));

function scaleKey(id: string): ScalarBinding {
  const key = KEYS_7A.find(def => def.id === id);
  if (!key || (key.record !== "part" && key.record !== "part-type:Visual")) throw new Error(`Missing Visual key ${id}`);
  return { ...visual, key: key.id, path: key.path, ...(key.drawnStart !== undefined && { seed: "drawn" }) };
}

function valueRef(id: string, path: string): WidgetBinding {
  return { kind: "widget", owner: "part", widget: "value-ref", covers: [id], owns: [path], config: { path } };
}

// dynamic/l6/visual-model.ts:399 stores the title used for the accessible name in dynamic/l6/visual-def.ts:31.
const title = { ...visual, key: "existing:props.title", path: "props.title", absentOption: "" };
// visual-model.ts:437–447,534. A valid saved Visual can omit scale. Its first scale edit then needs both required fields.
const scaleSettings = "NEEDS: L1-G4-21. Initialize the optional scale with zones and you_label before writing a nested setting on an older Visual.";

const scaleParent = { path: "props.scale", value: defaultVisualProps("scale").scale };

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
  },
  pendingReasons: {
    "part-scale/content/numbers-under-the-zone-edges": scaleSettings,
    "part-scale/content/message-for-the-visitor-s-zone": "NEEDS: L1-G4-22. Pick a zone by name for each distinct stored zone index (visual-model.ts:421–427).",
    "part-scale/content/advanced/saved-looks": "NEEDS: Studio actions for applying and saving a Scale look.",
    "part-scale/style/track": scaleSettings,
    "part-scale/style/marker": scaleSettings,
    "part-scale/style/zone-labels": "NEEDS: a stored Scale setting for hiding zone labels. The renderer always draws them under the track.",
    "part-scale/style/visitor-s-zone-label": scaleSettings,
    "part-scale/style/thickness": "NEEDS: a stored Scale track thickness. The renderer fixes the height at 10 px.",
    "part-scale/style/card-around-it": "NEEDS: a Studio binding for wrapping and unwrapping the parent Card.",
    "part-scale/style/more-placement/height": "NEEDS: a placement editor for the custom height measured by dragging the edge.",
    "part-scale/style/more-placement/side-by-side-with-the-next-part": "NEEDS: a Studio placement action to group the adjacent parts in the same row.",
    // dynamic/l3/options.ts:12,567 restricts pull_up to containers.
    "part-scale/style/more-placement/pull-up-over-the-part-above": "NEEDS: a pull-up setting that the Visual validator accepts. The existing group applies only to containers.",
    "part-scale/style/look-for-the-whole-funnel": "NEEDS: a Scale entry in FUNNEL_DEFAULT_TARGETS for the funnel look actions.",
    "part-scale/animation/marker": scaleSettings,
    "part-scale/animation/bubble": scaleSettings,
    "part-scale/action/when-it-finishes": "NEEDS: a Scale finish action and destination binding. The visitor emits a finish event and section timing controls Continue.",
    "part-scale/action/moves-at-once-when-an-answer-on-this-screen-changes": "NEEDS: a stored opt-out for the Visual’s automatic refresh when an answer changes.",
    "part-scale/action/events-it-sends": "NEEDS: a quote-aware list link to the selected funnel’s Event plan in its Connectors tab.",
  },
  typeMap: { "Visual:scale": entry },
};
