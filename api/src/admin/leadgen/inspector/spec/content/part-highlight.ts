import { exactTextSize, textWeights } from "../typography";
import { std } from "../../engine";
import type { Binding, ControlId, WidgetBinding } from "../../types";
import { alignment, groupFields, countUpControls, statField, partKey } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-highlight";

function widget(control: string, owns: string[], otherControls: string[] = [], config?: WidgetBinding["config"]): WidgetBinding {
  return {
    kind: "widget", owner: "part", widget: "r6-p05", forTypes: ["BigNumber"], owns,
    covers: [control, ...otherControls].map(id => entry + "/" + id), config,
  };
}

function appearance(control: string, keyId: string, choices: Record<string, string>, fallback: string): WidgetBinding {
  const { path } = partKey(keyId, "BigNumber");
  return widget(control, [path], [], { path, choices, fallback });
}

/** The named sizes in px: 2, 2.5 and 3 rem (dynamic/r6-p05/highlight.ts). */
export const NUMBER_SIZE_PX = { large: 32, extra_large: 40, huge: 48 };
const exactSize = exactTextSize("props.dyn.highlight_style.number_size_px", ["BigNumber"]);

export const bindings: Record<ControlId, Binding> = {
  ...std("part-highlight"),
  "part-highlight/content/number": widget("content/number", ["props.number_mode", "props.number", "props.number_to"],
    ["content/or-a-value", "content/written-as"]),
  "part-highlight/content/several-stats": widget("content/several-stats", []),
  "part-highlight/content/tiles-under-the-number": widget("content/tiles-under-the-number", ["props.tiles_under_number"],
    ["action/show-a-tile-only-when"]),
  // A typed exact size is drawn before the named one, so a press on a named size takes it away: the last size given wins.
  // Stored as a look the two are one value, shown by both: the press then only types its size into the box (an emptied
  // box would reset the look).
  "part-highlight/style/number-size": widget("style/number-size", [partKey("KR6-P05-01", "BigNumber").path, exactSize.path], [], {
    path: partKey("KR6-P05-01", "BigNumber").path, exact: { path: exactSize.path, control: "style/exact-number-size", look: ["big_number", "text.size"], px: NUMBER_SIZE_PX },
    choices: { Large: "large", "Extra large": "extra_large", Huge: "huge" }, fallback: "Huge",
  }),
  "part-highlight/style/exact-number-size": { ...exactSize, clears: ["props.dyn.highlight_style.number_size"] },
  "part-highlight/style/number-weight": appearance("style/number-weight", "KR6-P05-02", textWeights, "Bold"),
  "part-highlight/style/label-position": appearance("style/label-position", "KR6-P05-03",
    { "Under the number": "under", "Above the number": "above", "Beside it": "beside" }, "Under the number"),
  "part-highlight/style/tile-labels": appearance("style/tile-labels", "KR6-P05-04",
    { Aa: "normal", "CAPITALS, spaced": "caps_spaced" }, "CAPITALS, spaced"),
  "part-highlight/style/number-colour": {
    ...partKey("KR6-P05-05", "BigNumber"), colour: "theme-role", absentOption: "Theme: Text",
  },
  "part-highlight/animation/speed": widget("animation/speed", ["props.dyn.count_up.speed"], [], {
    path: "props.dyn.count_up.speed", choices: { Steady: "steady", "Slows at the end": "slows_end" }, fallback: "Slows at the end",
  }),
  // r6-p05/highlight.ts readStyle: absent = All at once (today's drawing). All at once also clears the gap, which the
  // validator accepts only with One by one; the gap's absent value is the drawn 0.15 s (tileRevealRow).
  "part-highlight/animation/tiles-appear": {
    ...partKey("KR6-P05-11", "BigNumber"), absentOption: "All at once", valueMap: [{ option: "One by one", stored: "one_by_one" }],
    clears: { "All at once": [partKey("KR6-P05-12", "BigNumber").path] },
  },
  "part-highlight/animation/gap-between-tiles": {
    ...partKey("KR6-P05-12", "BigNumber"), absentOption: "0.15", number: { min: 0.1, max: 5, step: 0.05 },
    showIf: { control: "part-highlight/animation/tiles-appear", equals: ["One by one"] },
  },
  // highlight/model.ts:38–69 accepts plain text in these four optional fields.
  "part-highlight/content/before-the-number": { ...statField("K6b-34"), absentOption: "" },
  "part-highlight/content/after-the-number": { ...statField("K6b-35"), absentOption: "" },
  "part-highlight/content/label": { ...statField("K6b-36"), absentOption: "" },
  "part-highlight/content/small-line": { ...statField("K6b-37"), absentOption: "" },
  // W2-B: highlight/model.ts readValueRef. props.number (K6b-06) holds one typed number or one picked value; the
  // value-ref widget writes only that path, so a stored range keeps its far end (K6b-30 props.number_to) and its mode.
  "part-highlight/content/the-number": {
    kind: "widget", owner: "part", widget: "value-ref", covers: ["part-highlight/content/the-number"],
    owns: [statField("K6b-06").path], config: { path: statField("K6b-06").path }, forTypes: ["BigNumber"],
  },
  "part-highlight/style/look": {
    ...statField("K6b-07"), valueMap: [
      { option: "Plain", stored: "plain" }, { option: "In a card", stored: "card" },
      { option: "Soft tint", stored: "soft_tint" }, { option: "Circle", stored: "circle" },
      { option: "Solid panel", stored: "solid_panel" }, { option: "Tiles row", stored: "tiles_row" },
      { option: "Number and tiles", stored: "number_and_tiles" },
    ],
  },
  "part-highlight/style/alignment": alignment,
  // highlight/model.ts panel_colour and render.ts panelColour. Absent = the Brand panel drawn today.
  "part-highlight/style/panel-colour": {
    kind: "scalar", owner: "part", path: "props.panel_colour", key: "existing:props.panel_colour", forTypes: ["BigNumber"],
    colour: "theme-role", absentOption: "Theme: Brand",
  },
  // content-schema.ts:2491–2503 and ui-section-studio.ts:12329–12341. All four are explicit width presets.
  "part-highlight/style/width": {
    kind: "scalar", owner: "part", path: "layout.width", key: "existing:layout.width",
    valueMap: [
      { option: "Small", stored: "s" }, { option: "Medium", stored: "m" },
      { option: "Large", stored: "l" }, { option: "Full", stored: "full" },
    ],
  },
  "part-highlight/style/tiles-per-row": {
    ...statField("K6b-38"), valueMap: [
      { option: "1 (stacked rows)", stored: 1 }, { option: "2", stored: 2 },
      { option: "3", stored: 3 }, { option: "4", stored: 4 },
    ],
  },
  "part-highlight/style/inside-a-tile": {
    ...statField("K6b-04"), valueMap: [
      { option: "Value over label", stored: "value_over_label" },
      { option: "Label above, value with icon", stored: "label_above_value_icon" },
    ],
  },
  ...groupFields("part-highlight", "count_up", countUpControls),
};

export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
