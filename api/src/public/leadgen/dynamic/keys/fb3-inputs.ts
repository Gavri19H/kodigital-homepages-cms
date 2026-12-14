import type { KeyDef } from "./index";

// Optional overrides only. Reusing the native label, icon and iconColor
// fields requires no extra keys or values in an untouched question.
const answers = ["choice", "picture-answers", "multi-select"];
const inputs = ["email", "free-text"];
const colour = "theme role or own colour";
const inputWeight = "400 / 500 / 600 / 700";
function part(id: string, parts: string[], path: string, type: string, name: string): KeyDef {
  return { id: "KFB3-I-" + id, record: "part", owner: "3", path: "props.dyn." + path, type, status: "new",
    backs: parts.map(entry => "part-" + entry + "/style/" + name) };
}
function sheet(id: string, path: string, name: string, type = "0–5000 ms"): KeyDef {
  return { id: "KFB3-I-" + id, record: "section", owner: "2", path: "dyn.popup_sheet." + path, type, status: "new",
    backs: ["screen-settings/look/" + name] };
}

export const KEYS_FB3_INPUTS: readonly KeyDef[] = [
  part("01", answers, "choice_look.min_height", "24–320 px", "minimum-answer-height"),
  part("02", answers, "choice_look.picture_width", "8–320 px", "side-picture-width"),
  part("03", answers, "choice_look.picture_height", "8–320 px", "side-picture-height"),
  part("04", inputs, "field_appearance.box_fill", colour, "box-fill"),
  part("05", inputs, "field_appearance.box_height", "32–320 px", "exact-box-height"),
  part("06", inputs, "field_appearance.box_radius", "0–64 px", "box-corner-radius"),
  part("07", inputs, "field_appearance.border_width", "0–12 px", "border-width"),
  part("08", inputs, "field_appearance.border_colour", colour, "border-colour"),
  part("09", inputs, "field_appearance.border_opacity", "0–100%", "border-opacity"),
  part("10", inputs, "field_appearance.label_colour", colour, "label-colour"),
  part("11", inputs, "field_appearance.label_size", "8–48 px", "label-size"),
  part("12", inputs, "field_appearance.label_weight", inputWeight, "label-weight"),
  part("13", ["number"], "units.height_input", "inches", "height-in-the-second-unit"),
  part("14", ["number"], "units.switch_order", "ba", "switch-order"),
  part("15", ["number"], "units.switch_label_b", "1–24 characters", "second-unit-switch-label"),
  part("16", ["number"], "field_appearance.switch_fill", colour, "switch-background"),
  part("17", ["number"], "field_appearance.switch_active", colour, "selected-unit-background"),
  part("18", ["number"], "field_appearance.switch_size", "8–48 px", "switch-text-size"),
  part("19", ["number"], "field_appearance.switch_weight", inputWeight, "switch-text-weight"),
  part("20", ["button"], "button_look.disabled_fill", colour, "disabled-fill"),
  { id: "KFB3-I-21", record: "section", owner: "5b", path: "dyn.continue_delay_s", type: "0–120 s, step 0.1", status: "new",
    backs: ["part-button/action/wait-after-the-button-appears", "section-settings/order-and-timing/wait-after-the-button-appears"] },
  sheet("22", "font", "sheet-font", "lexend / roboto / poppins"),
  sheet("23", "backdrop_ms", "backdrop-fade"),
  sheet("24", "enter_ms", "sheet-slides-up"),
  sheet("25", "exit_ms", "sheet-slides-down"),
  { id: "KFB3-I-26", record: "theme", owner: "8b", path: "typography.body_follows_heading", type: "boolean", status: "new",
    backs: ["theme-fonts/fonts/body-font"] },
  { id: "KFB3-I-27", record: "quote-area:progress", owner: "6a", path: "counter.bar_hide_on", type: "section ids", status: "new",
    backs: ["screen-settings/look/progress", "screen-settings/look/counter"] },
  part("28", ["number"], "live_value", "true", "show-live-value-above-the-number-field"),
  part("29", ["picture-answers"], "answer_media.tile_width", "8–640 px", "exact-tile-width"),
  part("30", ["picture-answers"], "answer_media.tile_height", "8–640 px", "exact-tile-height"),
  part("31", ["number"], "field_appearance.live_value_size", "8–160 px", "live-value-size"),
  part("32", ["number"], "field_appearance.live_value_colour", colour, "live-value-colour"),
  part("33", ["number"], "field_appearance.live_value_above", "0–320 px", "space-above-live-value"),
  part("34", ["number"], "field_appearance.live_value_below", "0–320 px", "space-below-live-value"),
];
