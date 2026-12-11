import { isFunnelTokenRole } from "../../designs/theme";

const line = ["line"] as const;
const ring = ["ring"] as const;
const scale = ["scale"] as const;

function oneOf<T extends string>(...values: T[]) {
  return (value: unknown): value is T => values.some(item => item === value);
}

export const visualFields = {
  axis_labels: { kinds: line, valid: oneOf("months", "weeks", "none") },
  line_start_colour: { kinds: line, valid: isFunnelTokenRole },
  line_end_colour: { kinds: line, valid: isFunnelTokenRole },
  line_draws: { kinds: line, valid: oneOf("left_to_right", "instant") },
  redraw: { kinds: ["line", "scale"] as const, valid: (value: unknown): value is boolean => typeof value === "boolean" },
  zone_labels: { kinds: scale, valid: oneOf("under", "hidden") },
  scale_thickness: { kinds: scale, valid: oneOf("thin", "medium", "thick") },
  ring_caption: { kinds: ring, valid: (value: unknown): value is string => typeof value === "string" && value.length <= 500 },
  ring_track_colour: { kinds: ring, valid: isFunnelTokenRole },
  number_size: { kinds: ring, valid: oneOf("medium", "large", "extra_large") },
  number_counts: { kinds: ring, valid: oneOf("with_ring", "off") },
  ring_repeat: { kinds: ring, valid: oneOf("once", "loop") },
};

type ValidValue<T> = T extends (value: unknown) => value is infer V ? V : never;
export type VisualChartOptions = {
  [K in keyof typeof visualFields]?: ValidValue<typeof visualFields[K]["valid"]>;
};
