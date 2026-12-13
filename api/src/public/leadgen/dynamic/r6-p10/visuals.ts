import { isFunnelColour } from "../../designs/colour";
import { fixedPointLabels } from "../l6/line-labels";

const line = ["line"] as const;
const ring = ["ring"] as const;
const scale = ["scale"] as const;
const cycle = ["cycle"] as const;

function oneOf<T extends string>(...values: T[]) {
  return (value: unknown): value is T => values.some(item => item === value);
}

function numberSize(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 8 && v <= 128;
}
function fixedLabels(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 744) return false;
  const labels = fixedPointLabels(v);
  return labels.length <= 12 && labels.every(label => label.length <= 60);
}

export const visualFields = {
  smooth_values: { kinds: line, valid: (v: unknown): v is true => v === true },
  running_position: { kinds: line, valid: oneOf("below") },
  running_px: { kinds: line, valid: numberSize },
  running_hide_s: { kinds: line, valid: (v: unknown): v is number => typeof v === "number" && v >= 0.1 && v <= 120 },
  point_unit: { kinds: line, valid: (v: unknown): v is string => typeof v === "string" && v.length <= 24 },
  fixed_labels: { kinds: line, valid: fixedLabels },
  line_middle_colour: { kinds: line, valid: isFunnelColour },
  fill_start_colour: { kinds: line, valid: isFunnelColour },
  fill_end_colour: { kinds: line, valid: isFunnelColour },
  point_tag_colour: { kinds: line, valid: isFunnelColour },
  number_px: { kinds: ring, valid: numberSize },
  number_weight: { kinds: ring, valid: (v: unknown): v is 400 | 700 | 800 | 900 => v === 400 || v === 700 || v === 800 || v === 900 },
  number_colour: { kinds: ring, valid: isFunnelColour },
  axis_labels: { kinds: line, valid: oneOf("months", "weeks", "none") },
  line_start_colour: { kinds: line, valid: isFunnelColour },
  line_end_colour: { kinds: line, valid: isFunnelColour },
  line_end_marker_colour: { kinds: line, valid: isFunnelColour },
  line_draws: { kinds: line, valid: oneOf("left_to_right", "instant") },
  pill_fill: { kinds: cycle, valid: isFunnelColour },
  pill_border: { kinds: cycle, valid: isFunnelColour },
  cycle_line_colour: { kinds: cycle, valid: isFunnelColour },
  cycle_line_px: { kinds: cycle, valid: (v: unknown): v is number => typeof v === "number" && v >= 0.5 && v <= 6 },
  redraw: { kinds: ["line", "scale"] as const, valid: (value: unknown): value is boolean => typeof value === "boolean" },
  zone_labels: { kinds: scale, valid: oneOf("under", "hidden") },
  scale_thickness: { kinds: scale, valid: oneOf("thin", "medium", "thick") },
  ring_caption: { kinds: ring, valid: (value: unknown): value is string => typeof value === "string" && value.length <= 500 },
  ring_track_colour: { kinds: ring, valid: isFunnelColour },
  number_size: { kinds: ring, valid: oneOf("medium", "large", "extra_large") },
  number_counts: { kinds: ring, valid: oneOf("with_ring", "off") },
  ring_repeat: { kinds: ring, valid: oneOf("once", "loop") },
};

type ValidValue<T> = T extends (value: unknown) => value is infer V ? V : never;
export type VisualChartOptions = {
  [K in keyof typeof visualFields]?: ValidValue<typeof visualFields[K]["valid"]>;
};
