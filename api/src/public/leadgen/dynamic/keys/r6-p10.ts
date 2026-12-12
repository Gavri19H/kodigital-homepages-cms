import type { KeyDef } from "./index";

function chart(number: number, field: string, type: string, ...backs: string[]): KeyDef {
  return {
    id: "KR6-P10-" + String(number).padStart(2, "0"), record: "part-type:Visual",
    path: "props.dyn.chart." + field, type, owner: "4", status: "new", backs,
  };
}

const bars = "part-bars-chart/";
const line = "part-line-chart/";
const scale = "part-scale/";
const ring = "part-ring-loader/";

export const KEYS_R6_P10: readonly KeyDef[] = [
  chart(1, "bar_grow", "together / one_by_one", bars + "animation/bars-grow"),
  chart(2, "bar_seconds", "seconds", bars + "animation/each-bar-takes"),
  chart(3, "bar_gap", "seconds", bars + "animation/gap-between-bars"),
  chart(4, "bar_answer", "answer reference", bars + "content/answer-whose-taps-set-the-order"),
  chart(5, "bar_max", "integer 1–8", bars + "content/show-at-most"),
  chart(6, "bar_min", "integer 1–8", bars + "content/show-at-least-fills-with-the-first-hidden-bars"),
  chart(7, "bar_colour", "one / position / per_bar", bars + "style/colour"),
  chart(8, "bar_ends", "{ first?, last? } theme roles", bars + "style/first-last"),
  chart(9, "bar_thickness", "thin / medium / thick", bars + "style/bar-thickness"),
  chart(10, "lit_colour", "theme role", "part-cycle/style/lit-words"),
  { id: "KR6-P10-11", record: "part-type:Visual", path: "props.bars.items[].colour", type: "theme role", owner: "4", status: "new", backs: [bars + "style/colour"] },
  { id: "KR6-P10-12", record: "part-type:Visual", path: "props.bars.items[].tap_value", type: "choice value", owner: "4", status: "new", backs: [bars + "content/answer-whose-taps-set-the-order"] },
  chart(16, "axis_labels", "months / weeks / none", line + "content/along-the-bottom"),
  chart(17, "line_start_colour", "theme role", line + "style/start-colour"),
  chart(18, "line_end_colour", "theme role", line + "style/end-colour"),
  chart(19, "line_draws", "left_to_right / instant", line + "animation/line-draws"),
  chart(20, "redraw", "boolean", line + "action/redraws-at-once-when-an-answer-on-this-screen-changes", scale + "action/moves-at-once-when-an-answer-on-this-screen-changes"),
  chart(21, "zone_labels", "under / hidden", scale + "style/zone-labels"),
  chart(22, "scale_thickness", "thin / medium / thick", scale + "style/thickness"),
  chart(23, "ring_caption", "visitor text", ring + "content/line-under-the-ring"),
  chart(24, "ring_track_colour", "theme role", ring + "style/track-colour"),
  chart(25, "number_size", "medium / large / extra_large", ring + "style/number-size"),
  chart(26, "number_counts", "with_ring / off", ring + "animation/number-counts"),
  chart(27, "ring_repeat", "once / loop", ring + "animation/repeat"),
  { id: "KR6-P10-31", record: "part-type:Rating", path: "props.dyn.button_action", type: "popup_open / link", owner: "4", status: "shared:button_action", backs: ["part-rating/action/on-tap"] },
  chart(32, "pill_fill", "theme role", "part-cycle/style/pill-fill"),
  chart(33, "pill_border", "theme role", "part-cycle/style/pill-border"),
  chart(34, "cycle_line_colour", "theme role", "part-cycle/style/line-colour"),
  chart(35, "cycle_line_px", "0.5–6 px", "part-cycle/style/line-thickness"),
  chart(36, "line_end_marker_colour", "theme or own colour", line + "style/end-marker-colour"),
];
