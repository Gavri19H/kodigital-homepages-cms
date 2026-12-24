import type { KeyDef } from "./index";

// Drawn inspector defaults are supplied by the bindings. None of these
// catalogue settings should create a key when a part is inserted or opened.
function partKey(
  id: string, record: KeyDef["record"], path: string, type: string, control: string, status: KeyDef["status"] = "new",
): KeyDef {
  return { id: "KR6-P05-" + id, record, path, type, owner: "4", status, backs: [control] };
}

const highlight = "part-type:BigNumber";
const picture = "part-type:ImageBlock";

export const KEYS_R6_P05: readonly KeyDef[] = [
  partKey("01", highlight, "props.dyn.highlight_style.number_size", "enum: large / extra_large / huge", "part-highlight/style/number-size"),
  partKey("02", highlight, "props.dyn.highlight_style.number_weight", "enum: regular / semi_bold / bold / extra_bold / black", "part-highlight/style/number-weight"),
  partKey("03", highlight, "props.dyn.highlight_style.label_position", "enum: under / above / beside", "part-highlight/style/label-position"),
  partKey("04", highlight, "props.dyn.highlight_style.tile_labels", "enum: normal / caps_spaced", "part-highlight/style/tile-labels"),
  partKey("05", highlight, "props.dyn.highlight_style.number_colour", "theme colour role", "part-highlight/style/number-colour"),
  partKey("11", highlight, "props.dyn.highlight_style.tiles_appear", "enum: one_by_one (absent = All at once)", "part-highlight/animation/tiles-appear"),
  partKey("12", highlight, "props.dyn.highlight_style.tile_gap_s", "number 0.1–5 s, only with One by one (absent = 0.15)", "part-highlight/animation/gap-between-tiles"),
  partKey("06", picture, "props.dyn.picture_ai.make", "enum: one / set", "part-picture/content/create-with-ai/make"),
  partKey("07", picture, "props.dyn.picture_ai.count", "integer 1–8", "part-picture/content/create-with-ai/pictures-in-the-set"),
  partKey("08", picture, "props.dyn.picture_ai.shape", "enum: square / 4_3 / 16_9 / tall_3_4", "part-picture/content/create-with-ai/shape"),
  partKey("09", picture, "props.dyn.button_action", "picture tap action with target", "part-picture/action/on-tap", "value"),
  partKey("10", picture, "props.dyn.picture_playback", "boolean: play automatically with sound off", "part-picture/content/video-and-moving-picture/sound-off-plays-by-itself"),
  partKey("20", "part", "props.dyn.icon_list_style.marker", "enum: each / tick / dot / number", "part-iconlist/content/icon-for-every-item"),
  partKey("21", "part", "props.dyn.icon_list_style.look", "enum: tick_list / tiles / cards / lines", "part-iconlist/style/look"),
  partKey("22", "part", "props.dyn.icon_list_style.max", "integer 1–50 (absent = all)", "part-iconlist/action/show-at-most"),
  partKey("23", "part", "props.dyn.icon_list_style.items_appear", "enum: one_by_one (absent = All at once)", "part-iconlist/animation/items-appear"),
  partKey("24", "part", "props.dyn.icon_list_style.gap_s", "number 0.1–5 s, only with One by one (absent = 0.3)", "part-iconlist/animation/gap-between-items"),
  partKey("25", "part", "props.dyn.icon_list_style.align", "enum: center (absent = Left)", "part-iconlist/style/alignment"),
  partKey("26", "part", "props.dyn.icon_list.icon_gap_px", "integer 0–60 px (absent = 0.5em)", "part-iconlist/style/space-between-icon-and-words"),
];
