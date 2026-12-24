import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { defaultVisualProps } from "../../../../../public/leadgen/dynamic/l6/visual-model";
import { visualSettings, cardBinding, chartField as authoredField, chartWidget, pullUpBinding } from "../../../../../public/leadgen/dynamic/r6-p10/bindings";
import { std } from "../../engine";
import type { ScalarBinding, WidgetBinding } from "../../types";
import type { EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-line-chart";
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("Visual")));

// visual-model.ts:270–280,299–321,532: line is optional, but a stored line needs shape, points, labels, area and
// gradient. A first write under props.line on a Visual without one stores the complete neutral default around it.
const line = { path: "props.line", value: defaultVisualProps("line").line };

function existing(
  path: string, options: Pick<ScalarBinding, "valueMap" | "absentOption" | "number" | "showIf"> = {},
): ScalarBinding {
  return { kind: "scalar", owner: "part", forTypes: ["Visual"], key: "existing:" + path, path, ...options,
    ...(path.startsWith(line.path + ".") && { parent: line }) };
}

function valueRef(id: string, path: string): WidgetBinding {
  return { kind: "widget", owner: "part", widget: "value-ref", covers: [id], owns: [path], config: { path } };
}

const start = entry + "/content/starts-at";
const end = entry + "/content/ends-at";
const values = entry + "/content/values-from-answers";
const axis = entry + "/content/labels-along-the-bottom/";
const labels = entry + "/content/labels-on-the-points";
const shape = entry + "/style/line-shape";
const shapes = [
  { option: "Eases out", stored: "ease_out" }, { option: "Straight", stored: "straight" }, { option: "Steps", stored: "steps" },
];
const labelModes = [
  { option: "Start and end", stored: "ends" }, { option: "Every point", stored: "every" },
  { option: "None", stored: "none" }, { option: "Words at start and end", stored: "words" },
];

// visual-model.ts:270–280,405: line is optional. When present, both shape and labels are required.
// Use the other stored choice to show each picker without creating a partial line on an older chart.
const hasShape = { control: shape, equals: shapes.map(choice => choice.option) };
const hasLabels = { control: labels, equals: labelModes.map(choice => choice.option) };

function chartField(id: string, choices?: Record<string, string>): ScalarBinding {
  const key = KEYS_7A.find(def => def.id === id);
  if (!key || key.record !== "part-type:Visual") throw new Error("Missing line chart key " + id);
  return {
    kind: "scalar", owner: "part", forTypes: ["Visual"], key: key.id, path: key.path,
    ...(key.drawnStart !== undefined && { seed: "drawn" }),
    ...(choices ? { valueMap: Object.entries(choices).map(([option, stored]) => ({ option, stored })) } : { absentOption: "" }),
    ...(key.path.startsWith("props.line.") && { showIf: hasShape, parent: line }),
  };
}
// visual-model.ts:314–319: a zone is { after, label } and a callout { point, text }; both fields are required, and a
// point is "end" or a zero-based index. The classic Studio offers Off / end / Point N and starts Point N at the
// first point, index 0 (admin/leadgen/dynamic/l6/inspector-kinds-script.ts:170–190).
function anchor(object: "callout" | "zone", key: "point" | "after", text: "text" | "label", last: string, numbered: string): ScalarBinding {
  const path = "props.line." + object;
  return {
    ...existing(path + "." + key, {
      absentOption: "Off", showIf: hasShape,
      valueMap: [{ option: last, stored: "end" }, { option: numbered, stored: 0 }],
    }),
    clears: { Off: [path] },
    parent: [line, { path, value: { [key]: "end", [text]: "" } }],
  };
}
const calloutPoint = entry + "/content/callout-on-a-point";
const zoneAfter = entry + "/content/zone-after-a-point";
// The text belongs to its annotation (visual-model.ts:314–319). Off deletes the whole annotation; typing text while it
// is off stores it at the last point, the classic Studio's first choice after Off (inspector-kinds.ts:84–86).
function annotationText(object: "callout" | "zone", key: "point" | "after", text: "text" | "label"): ScalarBinding {
  const path = "props.line." + object;
  return {
    ...existing(path + "." + text, { showIf: hasShape }),
    parent: [line, { path, value: { [key]: "end", [text]: "" } }],
  };
}
export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    ...visualSettings(entry, {
      "content/point-unit": { absentOption: "" },
      "content/fixed-bottom-labels": { absentOption: "" },
      "style/smooth-through-evenly-spaced-values": { presence: { on: true } },
      "style/middle-colour": { colour: "theme-role", absentOption: "Blend start and end" },
      "style/fill-start-colour": { colour: "theme-role", absentOption: "Theme: Fill" },
      "style/fill-end-colour": { colour: "theme-role", absentOption: "Theme: Fill" },
      "style/point-tag-colour": { colour: "theme-role", absentOption: "Theme: Highlight" },
      "style/running-value-position": { absentOption: "Follow dot", valueMap: [{ option: "Below chart", stored: "below" }] },
      "style/running-value-size": { absentOption: "", number: { min: 8, max: 128, step: 1 } },
      "animation/hide-running-value-after": { absentOption: "", number: { min: 0.1, max: 120, step: 0.1 } },
    }),
    // dynamic/l6/visual-model.ts:198–216,400–401 accepts a literal number or a picked, optionally formatted value.
    [start]: valueRef(start, "props.start"),
    [end]: valueRef(end, "props.end"),
    // dynamic/l6/visual-model.ts:274–275 stores a count, and client/line.ts:17–24 generates that many points.
    [entry + "/content/points-on-the-line"]: existing("props.line.points", {
      number: { min: 2, max: 12, step: 1 }, showIf: hasShape,
    }),
    // dynamic/l6/visual-model.ts:276
    [labels]: existing("props.line.labels", { valueMap: labelModes, showIf: hasShape }),
    // dynamic/l6/visual-model.ts:414–419 and admin/leadgen/dynamic/l6/inspector-script.ts:53–64 (blank clears).
    [axis + "start-label"]: existing("props.axis_ticks.start_label", { absentOption: "" }),
    [axis + "goal-label"]: existing("props.axis_ticks.goal_label", { absentOption: "" }),
    [axis + "week-word"]: existing("props.axis_ticks.week_word", { absentOption: "" }),
    // dynamic/l6/visual-model.ts:539–543. These fields also work on a chart without an explicit line.
    [entry + "/content/note-under-the-chart"]: chartField("K7a-06"),
    [entry + "/style/height"]: chartField("K7a-11", { Short: "short", Medium: "medium", Tall: "tall" }),
    [entry + "/style/grid-lines"]: chartField("K7a-12", { None: "none", Light: "light", Dashed: "dashed" }),
    [values]: { kind: "widget", owner: "part", widget: "values", covers: [values], owns: ["props.dyn.vars"] },
    // admin/leadgen/dynamic/l6/inspector-script.ts:346–348 clears a blank accessible title.
    [entry + "/content/accessibility/described-for-screen-readers-as"]: existing("props.title", { absentOption: "" }),
    // dynamic/l6/visual-model.ts:273,279–280 requires all three fields to remain explicit on an authored line.
    [shape]: existing("props.line.shape", { valueMap: shapes, showIf: hasLabels }),
    // visual-model.ts:306–309,320–321. The classic collector merges edits into the saved line
    // (admin/leadgen/dynamic/l6/inspector-kinds-script.ts:738–752).
    [entry + "/style/point-labels"]: chartField("K7a-07", { Bubble: "bubble", "Plain text": "plain_text" }),
    [entry + "/style/point-markers"]: chartField("K7a-08", { Dot: "dot", Ring: "ring", None: "none" }),
    [entry + "/style/middle-points"]: chartField("K7a-09", { "Line colour": "line_colour", Grey: "grey" }),
    [entry + "/style/side-label"]: chartField("K7a-10"),
    [entry + "/animation/points-and-labels"]: chartField("K7a-15", {
      "Pop in as the line reaches them": "with_line", "All at the end": "at_end",
    }),
    [entry + "/animation/callout"]: chartField("K7a-14", { "Pops in after the line": "after_line", "With the line": "with_line" }),
    // W2-G (owner 2026-12-10 ruling on obvious additions): visual-model.ts Line.travelling_dot / running_value and
    // client/line.ts. Absent = off (today's drawing); on stores true, off removes the key.
    [entry + "/animation/a-dot-travels-along-the-line"]: {
      ...existing("props.line.travelling_dot", { showIf: hasShape }), presence: { on: true },
    },
    [entry + "/animation/running-value-label"]: {
      ...existing("props.line.running_value", { showIf: hasShape }), presence: { on: true },
    },
    [entry + "/style/fill-under-the-line"]: existing("props.line.area", { showIf: hasShape }),
    [entry + "/style/colour-changes-from-start-to-end"]: existing("props.line.gradient", { showIf: hasShape }),
    // dynamic/l6/visual-model.ts:262–263 validates seconds. client/core.ts:340 uses the part's duration.
    // client/line.ts:53–81 draws dated labels from from_date to to_date; 262 draws Week 1..N under the points instead.
    // "From today" is the classic Studio's ready:today value (walk screens 18 and 38). A number of weeks drops the dates.
    [entry + "/content/runs-across"]: {
      ...existing("props.line.from_date", {
        showIf: hasShape,
        valueMap: [
          { option: "From today to a date", stored: { var: "ready:today" } },
          { option: "A number of weeks", stored: true, path: "props.axis_ticks.weeks" },
        ],
      }),
      clears: { "A number of weeks": ["props.line.to_date"] },
    },
    // visual-model.ts:300–301 accepts a literal or a picked value; the walk screens pick their goal date (calc:c8).
    [entry + "/content/to-date"]: {
      kind: "widget", owner: "part", widget: "value-ref", covers: [entry + "/content/to-date"],
      owns: ["props.line.to_date", line.path], config: { path: "props.line.to_date", parent: line },
    },
    [calloutPoint]: anchor("callout", "point", "text", "Last point", "Point number…"),
    [zoneAfter]: anchor("zone", "after", "label", "After the last point", "After point…"),
    [entry + "/content/callout-text"]: annotationText("callout", "point", "text"),
    [entry + "/content/zone-label"]: annotationText("zone", "after", "label"),
    [entry + "/animation/takes"]: existing("props.fill.seconds", { number: { min: 0.2, max: 60, step: 0.1 } }),
    // dynamic/l6/visual-model.ts:267 and client/core.ts:78–85. Absent and explicit steady both use elapsed time.
    [entry + "/animation/speed"]: existing("props.fill.curve", {
      absentOption: "Steady",
      valueMap: [{ option: "Steady", stored: "steady" }, { option: "Slows at the end", stored: "slows_end" }],
    }),
    [entry + "/content/along-the-bottom"]: chartWidget(entry + "/content/along-the-bottom", "axis",
      ["props.dyn.chart.axis_labels"], { path: "props.dyn.chart.axis_labels" }),
    [axis + "label-every-month"]: chartWidget(axis + "label-every-month", "toggle",
      ["props.axis_ticks.every_month"], { path: "props.axis_ticks.every_month", fallback: true }),
    [entry + "/style/start-colour"]: authoredField("KR6-P10-17", "line_start_colour", {
      // Nothing stored: a line of one colour is the theme's line colour, one that changes colour starts in its "bad" colour (line.ts).
      colour: "theme-role", absentOption: "Theme",
    }),
    [entry + "/style/end-colour"]: authoredField("KR6-P10-18", "line_end_colour", {
      colour: "theme-role", absentOption: "Theme: Success",
    }),
    [entry + "/style/end-marker-colour"]: authoredField("KR6-P10-36", "line_end_marker_colour", {
      colour: "theme-role", absentOption: "Follow the line",
    }),
    [entry + "/style/card-around-it"]: cardBinding(entry),
    [entry + "/style/more-placement/pull-up-over-the-part-above"]: pullUpBinding,
    [entry + "/animation/line-draws"]: authoredField("KR6-P10-19", "line_draws", {
      absentOption: "Left to right", valueMap: [
        { option: "Left to right", stored: "left_to_right" }, { option: "Appears at once", stored: "instant" },
      ],
    }),
    [entry + "/action/redraws-at-once-when-an-answer-on-this-screen-changes"]: chartWidget(
      entry + "/action/redraws-at-once-when-an-answer-on-this-screen-changes", "toggle",
      ["props.dyn.chart.redraw"], { path: "props.dyn.chart.redraw", fallback: true }),
  },
  pendingReasons: mechanismRows(entry, {}, "INLINE"),
  typeMap: { "Visual:line": entry },
};
