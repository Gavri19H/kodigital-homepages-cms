import { std } from "../../engine";
import type { Binding, ControlId, WidgetBinding } from "../../types";
import { columnsAlign, columnsGap, gapChoices, alignChoices, choices, existing, containerBindings } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-columns";

// Some display choices are discriminated by several keys. Their inspector writes are
// ordered with ordinary scalar edits and preserve every unrelated leaf in the group.
export function layoutWidget(id: string, widget: string, setting: string, owns: string[], config = {}): WidgetBinding {
  return { kind: "widget", widget, covers: [id], owns: owns.map(path => "props.dyn." + path), config: { setting, ...config } };
}

export function columnGridControls(entry: "part-columns" | "part-grid", type: "Columns" | "GridContainer"): Record<ControlId, Binding> {
  const mode = entry + "/content/show-the-parts-as";
  const settings = entry + "/content/settings-for-the-chosen-way/";
  const appear = entry + (type === "Columns" ? "/animation/columns-appear" : "/animation/tiles-appear");
  const rank = settings + "ranked-list-order";
  const answer = settings + "ranked-list-multi-choice-answer";
  const scratch = { control: mode, equals: ["Scratch to reveal"] };
  const over = { control: mode, equals: ["Over picture"] };
  const parent = { path: "props.dyn.scratch", value: { cover: "brand_primary" } };
  return {
    [mode]: layoutWidget(mode, "r6-p07", "display", ["steps", "limit", "over_picture", "scratch"]),
    [settings + "over-picture-place"]: {
      ...existing(type, "props.dyn.over_picture.place", {
        absentOption: "Top", valueMap: choices({ Top: "top", Middle: "middle", Bottom: "bottom" }),
      }), showIf: over, parent: { path: "props.dyn.over_picture", value: { picture: "first" } },
    },
    [settings + "over-picture-backing"]: {
      ...existing(type, "props.dyn.over_picture.backing", {
        absentOption: "None", valueMap: choices({ None: "none", "Theme card": "card" }),
      }), showIf: over, parent: { path: "props.dyn.over_picture", value: { picture: "first" } },
    },
    [rank]: { ...layoutWidget(rank, "r6-p07-2", "rank", ["limit.tap_order", "limit.tap_rows"]), covers: [rank, answer] },
    [settings + "ranked-list-colour-by-position"]: {
      ...existing(type, "props.dyn.limit.colour_by_position", {}), showIf: { control: mode, equals: ["Ranked list"] },
      parent: { path: "props.dyn.limit", value: { ranked: true } },
    },
    [settings + "scratch-text-on-the-cover"]: {
      ...existing(type, "props.dyn.scratch.text", { absentOption: "" }), showIf: scratch, parent,
    },
    [settings + "scratch-cover"]: layoutWidget(settings + "scratch-cover", "r6-p07", "cover", ["scratch.cover"]),
    [settings + "scratch-hand-hint-until-the-first-touch"]: {
      ...existing(type, "props.dyn.scratch.hint", {}), showIf: scratch, parent,
    },
    [settings + "scratch-confetti-on-reveal"]: {
      ...existing(type, "props.dyn.scratch.confetti", {}), showIf: scratch, parent,
    },
    [settings + "scratch-when-revealed-open"]: layoutWidget(settings + "scratch-when-revealed-open", "r6-p07-2", "popup", ["scratch.popup"]),
    [appear]: layoutWidget(appear, "r6-p07", "reveal", ["limit"]),
    ...(type === "GridContainer" && {
      [entry + "/animation/gap-between-them"]: {
        ...existing(type, "props.dyn.limit.gap_s", { number: { min: 0.1, max: 5, step: 0.01 }, absentOption: "0.4" }),
        showIf: { control: appear, equals: ["One by one"] }, parent: { path: "props.dyn.limit", value: { reveal: "one_by_one" } },
      },
    }),
  };
}

export const bindings: Record<ControlId, Binding> = {
  ...std("part-columns"),
  ...containerBindings("part-columns", "Columns"),
  ...columnGridControls(entry, "Columns"),
  "part-columns/style/split": {
    kind: "scalar",
    owner: "part",
    path: "props.ratio",
    key: "existing:props.ratio", // content-schema.ts:2012 (LEADGEN_COLUMN_RATIOS)
    forTypes: ["Columns"],
    absentOption: "50 / 50", // renderColumns falls back to 50/50 (presets.ts:5442).
    valueMap: [
      { option: "50 / 50", stored: "50/50" },
      { option: "60 / 40", stored: "60/40" },
      { option: "40 / 60", stored: "40/60" },
      { option: "70 / 30", stored: "70/30" },
    ],
  },
  // content-schema.ts:2013 and presets.ts:5444. Explicit stack and an absent mobile prop draw alike.
  "part-columns/style/on-phones": existing("Columns", "props.mobile", {
    absentOption: "Stack", valueMap: choices({ Stack: "stack", "Keep side by side": "keep" }),
  }),
  // content-schema.ts:2014–2015 accepts the Stack vocabulary. The plain grid stretches its children
  // and uses columns.gap (default-funnel/styles.ts:2793–2797), the medium step in tokens.ts:165–167.
  "part-columns/style/align-parts": {
    kind: "scalar", owner: "part", key: columnsAlign.id, path: columnsAlign.path,
    forTypes: [columnsAlign.record.slice("part-type:".length)], seed: "drawn",
    absentOption: "Stretch", valueMap: alignChoices,
  },
  "part-columns/style/space-between-parts": {
    kind: "scalar", owner: "part", key: columnsGap.id, path: columnsGap.path,
    // The drawn Medium is also the reset option. Seed its registered value only on a new part.
    forTypes: [columnsGap.record.slice("part-type:".length)], seed: { value: columnsGap.drawnStart },
    absentOption: "Medium", valueMap: gapChoices,
  },
};

export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
