import type { KeyDef } from "./index";

function visualKey(id: number, part: string, path: string, type: string, control: string): KeyDef {
  const checkout = part === "addon-offer";
  const steps = part === "loading-steps";
  return {
    id: "KFB3-V-" + String(id).padStart(2, "0"), status: "new", type,
    record: checkout ? "part-type:Checkout" : steps ? "part-type:LoadingSteps" : "part-type:Visual",
    owner: checkout ? "9a" : steps ? "7b" : "4",
    path: (checkout || steps ? "props." : "props.dyn.chart.") + path,
    backs: ["part-" + part + "/" + control],
  };
}

const colour = "theme or own colour";
const line = "line-chart";
const addon = "addon-offer";
export const KEYS_FB3_VISUALS: readonly KeyDef[] = [
  visualKey(1, "ring-loader", "number_px", "8–128 px", "style/exact-number-size"),
  visualKey(2, "ring-loader", "number_weight", "400 / 700 / 800 / 900", "style/number-weight"),
  visualKey(3, "ring-loader", "number_colour", colour, "style/number-colour"),
  visualKey(4, line, "running_position", "below", "style/running-value-position"),
  visualKey(5, line, "running_px", "8–128 px", "style/running-value-size"),
  visualKey(6, line, "running_hide_s", "0.1–120 s from screen entry", "animation/hide-running-value-after"),
  visualKey(7, line, "smooth_values", "true", "style/smooth-through-evenly-spaced-values"),
  visualKey(8, line, "line_middle_colour", colour, "style/middle-colour"),
  visualKey(9, line, "fill_start_colour", colour, "style/fill-start-colour"),
  visualKey(10, line, "fill_end_colour", colour, "style/fill-end-colour"),
  visualKey(11, line, "point_tag_colour", colour, "style/point-tag-colour"),
  visualKey(12, line, "point_unit", "unit for literal numbers", "content/point-unit"),
  visualKey(13, line, "fixed_labels", "one literal label per point", "content/fixed-bottom-labels"),
  visualKey(14, "bars-chart", "bar_gradient", "true", "style/gradient-inside-each-bar"),
  visualKey(15, "loading-steps", "bar_end_colour", colour, "style/bar-end-colour"),
  visualKey(16, addon, "addon_look.button_colour", colour, "style/button-colour"),
  visualKey(17, addon, "addon_look.button_width_px", "1–2048 px", "style/button-width"),
  visualKey(18, addon, "addon_look.button_height_px", "1–256 px", "style/button-height"),
  visualKey(19, addon, "addon_look.button_pill", "true", "style/button-corners"),
  visualKey(20, addon, "addon_look.skip_position", "above", "style/skip-position"),
  visualKey(21, addon, "addon_look.skip_size_px", "8–128 px", "style/skip-size"),
  visualKey(22, addon, "addon_look.skip_colour", colour, "style/skip-colour"),
  visualKey(23, addon, "value_multiplier", "0.01–100", "action/value-multiplier-if-bought"),
  visualKey(24, addon, "final_value_base", "number or raw value reference", "action/finalize-here-from-raw-plan-value"),
];
