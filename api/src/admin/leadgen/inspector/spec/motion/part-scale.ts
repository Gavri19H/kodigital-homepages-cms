import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { std } from "../../engine";
import type { ScalarBinding, WidgetBinding } from "../../types";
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
    "part-scale/content/show-the-title-on-the-page": "NEEDS: L7a-26 to validate K7a-34.",
    "part-scale/content/zones-2-to-6": "NEEDS: L4-03b to edit 2–6 zone rows with numeric upper limits, labels and optional tones.",
    // dynamic/l6/visual-model.ts:335–338,407 accepts an absent scale, but requires its zones when present.
    "part-scale/content/you-label": "NEEDS: a binding that enables the marker label when the optional Scale settings contain zones. Writing the label alone on a Scale without settings fails validation.",
    "part-scale/content/reference-mark": "NEEDS: L7a-25 to validate K7a-35.",
    "part-scale/content/numbers-under-the-zone-edges": "NEEDS: L7a-26 to validate K7a-36.",
    "part-scale/content/message-for-the-visitor-s-zone": "NEEDS: L7a-27 to validate K7a-37 and L4-03b to edit zone and message fields.",
    "part-scale/content/advanced/saved-looks": "NEEDS: Studio actions for applying and saving a Scale look.",
    "part-scale/style/track": "NEEDS: L7a-25 to validate K7a-41.",
    "part-scale/style/marker": "NEEDS: L7a-25 to validate K7a-73.",
    "part-scale/style/zone-labels": "NEEDS: a stored Scale setting for hiding zone labels. The renderer always draws them under the track.",
    "part-scale/style/visitor-s-zone-label": "NEEDS: L7a-26 to validate K7a-38.",
    "part-scale/style/grid-lines-behind": "NEEDS: L7a-10 to validate K7a-13.",
    "part-scale/style/thickness": "NEEDS: a stored Scale track thickness. The renderer fixes the height at 10 px.",
    "part-scale/style/card-around-it": "NEEDS: a Studio binding for wrapping and unwrapping the parent Card.",
    "part-scale/style/more-placement/height": "NEEDS: a placement editor for the custom height measured by dragging the edge.",
    "part-scale/style/more-placement/side-by-side-with-the-next-part": "NEEDS: a Studio placement action to group the adjacent parts in the same row.",
    // dynamic/l3/options.ts:12,567 restricts pull_up to containers.
    "part-scale/style/more-placement/pull-up-over-the-part-above": "NEEDS: a pull-up setting that the Visual validator accepts. The existing group applies only to containers.",
    "part-scale/style/look-for-the-whole-funnel": "NEEDS: a Scale entry in FUNNEL_DEFAULT_TARGETS for the funnel look actions.",
    "part-scale/animation/marker": "NEEDS: L7a-24 to validate K7a-40.",
    "part-scale/animation/bubble": "NEEDS: L7a-24 to validate K7a-39.",
    "part-scale/action/when-it-finishes": "NEEDS: a Scale finish action and destination binding. The visitor emits a finish event and section timing controls Continue.",
    "part-scale/action/moves-at-once-when-an-answer-on-this-screen-changes": "NEEDS: a stored opt-out for the Visual’s automatic refresh when an answer changes.",
    "part-scale/action/events-it-sends": "NEEDS: a quote-aware list link to the selected funnel’s Event plan in its Connectors tab.",
  },
  typeMap: { "Visual:scale": entry },
};
