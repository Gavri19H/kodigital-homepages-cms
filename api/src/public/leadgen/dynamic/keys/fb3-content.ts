import type { KeyDef } from "./index";

// No drawn starts. A blank override restores the part's preset.
function contentKey(id: string, record: KeyDef["record"], path: string, type: string, ...backs: string[]): KeyDef {
  return { id: "KFB3-C-" + id, record, path: "props." + path, type, backs, owner: "4", status: "new" };
}
const image = "part-type:ImageBlock";
const card = "part-type:CardPanel";
const review = "part-type:Reviews";
const colour = "theme role or own colour";
const size = "8–144 px";
const contentWeight = "light / regular / semi_bold / bold / extra_bold / black";
const compare = "part-beforeafter/style/";
const stars = "part-reviews/style/more-style/";
const rankEntries = ["part-card", "part-group", "part-columns", "part-grid"];

export const KEYS_FB3_CONTENT: readonly KeyDef[] = [
  contentKey("01", image, "dyn.picture_radius_px", "0–200 px", "part-picture/style/corner-radius"),
  contentKey("02", card, "dyn.card_detail.gradient_to", colour, "part-card/style/gradient-end-colour"),
  contentKey("03", card, "dyn.card_detail.width_px", "1–2000 px", "part-card/style/exact-width"),
  contentKey("04", card, "dyn.card_detail.height_px", "1–2000 px", "part-card/style/exact-height"),
  contentKey("05", card, "dyn.card_detail.border_colour", colour, "part-card/style/border-colour"),
  contentKey("06", card, "dyn.card_detail.edge", "left / right / top / bottom", "part-card/style/border-edge"),
  contentKey("07", card, "dyn.card_detail.border_px", "1–24 px", "part-card/style/border-width"),
  ...[1, 2, 3, 4, 5].map(n => contentKey("1" + n, "part", "dyn.limit.rank_colours.p" + n, colour,
    ...rankEntries.map(entry => entry + "/content/settings-for-the-chosen-way/rank-" + n + "-colour"))),
  contentKey("20", "part", "dyn.show_as.tab_track_colour", colour, "part-slides/style/tab-track-colour"),
  contentKey("21", "part", "dyn.show_as.tab_border", "none", "part-slides/style/tab-track-border"),
  contentKey("22", "part", "dyn.show_as.fade_rise_px", "0–200 px", "part-slides/animation/fade-rise"),
  contentKey("23", "part", "dyn.display_details.title_size_px", size, "part-foldout/style/exact-title-size"),
  contentKey("24", "part", "dyn.display_details.title_weight", contentWeight, "part-foldout/style/title-weight"),
  contentKey("30", image, "dyn.compare.height_px", "1–2000 px", compare + "exact-height"),
  contentKey("31", image, "dyn.compare.label_size_px", size, compare + "label-size"),
  contentKey("32", image, "dyn.compare.label_weight", contentWeight, compare + "label-weight"),
  contentKey("33", image, "dyn.compare.caption_size_px", size, compare + "caption-size"),
  contentKey("34", image, "dyn.compare.caption_weight", contentWeight, compare + "caption-weight"),
  contentKey("35", image, "dyn.compare.overlay_colour", colour, compare + "overlay-colour"),
  contentKey("36", image, "dyn.compare.chip_position", "bottom", compare + "chip-position"),
  contentKey("40", review, "star_colour", colour, stars + "star-colour"),
  contentKey("41", review, "star_place", "inline", stars + "star-position"),
  contentKey("42", review, "star_style", "unboxed", stars + "star-style"),
  contentKey("43", "part", "dyn.legal.decoration", "none", "part-legal/style/link-decoration"),
  contentKey("44", "part-type:TextBlock", "dyn.highlight.word_styles", "highlighted words and bold / underlined / both",
    "part-text/content/highlight-words/btns-1"),
  contentKey("45", "part", "dyn.motion.pulse_s", "0.5–30 seconds", "part-button/animation/pulse-period"),
];
