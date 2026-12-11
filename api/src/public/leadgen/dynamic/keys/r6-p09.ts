import type { KeyDef } from "./index";

// Storage keys added by full-editor slice P09: ids "KR6-P09-NN" (01, 02, …), owner = the spec lane that binds them.
// GetApp keys live on the part (validated by dynamic/get-app/model.ts readProps). The pop-up keys live on the pop-up
// SECTION (display_mode popup) in dyn_json.popup_part, validated by dynamic/r6-p09/model.ts validatePopupPart. Every key
// is absent by default: an untouched part or pop-up keeps its bytes and today's drawing.
const popup = (n: string, field: string, type: string, backs: string, drawnStart?: string): KeyDef => ({
  id: `KR6-P09-${n}`, record: "section", path: `dyn.popup_part.${field}`, type, owner: "4", status: "new",
  ...(drawnStart !== undefined && { drawnStart }), backs: [`part-popup/${backs}`],
});

export const KEYS_R6_P09: readonly KeyDef[] = [
  {
    id: "KR6-P09-01", record: "part-type:GetApp", path: "props.open_link_text", type: "string (1–60 characters)",
    owner: "9a", status: "new", backs: ["part-get-app/content/open-the-app-link-text"],
  },
  {
    id: "KR6-P09-02", record: "part-type:GetApp", path: "props.arrange", type: "enum: stacked (absent = side by side)",
    owner: "9a", status: "new", drawnStart: "Side by side", backs: ["part-get-app/style/arrange"],
  },
  popup("03", "buttons", "enum: stacked / row (absent = as the parts are placed)", "style/buttons-in-the-pop-up"),
  popup("04", "button_look", "enum: outline / soft / text_link (absent = filled)", "style/button-look", "Filled"),
  popup("05", "close", "enum: none / top_right (absent = the theme's pop-up frame)", "style/close-button"),
  popup("06", "width", "enum: s / m / l / full (absent = auto)", "style/more-placement/width-in-its-row", "Auto"),
  popup("07", "height", "enum: s / m / l, or number 120–900 (px, dragged edge) (absent = auto)",
    "style/more-placement/height", "Auto"),
  popup("08", "side_by_side", "boolean true (absent = no)", "style/more-placement/side-by-side-with-the-next-part", "No"),
  popup("09", "nudge", "object { x?: -48…48; y?: -48…48 } in 4 px steps", "style/more-placement/fine-tune-position-up-to-48-px-each-way"),
  popup("10", "pull_up", "enum: sm / md / lg (absent = none)", "style/more-placement/pull-up-over-the-part-above", "None"),
  popup("11", "space", "enum: none / xs / s / m / l / xl (absent = section gap)",
    "style/more-placement/space-above-and-below-overrides-the-section-gap", "Section gap"),
  {
    // FULL-FD (C-18, step 16): the pop-up's funnel look is M02's quote area part_looks, entry "part-popup"
    // ({ "dyn.popup_part.<look field>": value }), drawn into each pop-up of the funnel that sets none of its own.
    id: "KR6-P09-12", record: "quote-area:part_looks", path: "part-popup", owner: "4", status: "new",
    type: "object (dyn.popup_part.<look field> -> value)", backs: ["part-popup/style/look-for-the-whole-funnel"],
  },
  popup("13", "appear", "enum: none / fade_up / rise / pop (absent = funnel default)", "animation/how-it-appears", "Funnel default"),
  popup("14", "leave", "enum: drop (absent = fade out)", "animation/how-it-leaves", "Fade out"),
  popup("15", "go_to", "string: section public id of a screen (absent = close and carry on)", "action/after-an-answer",
    "Close and carry on"),
  popup("16", "name", "string (1–80 characters): the pop-up's name in reports", "action/name-in-reports"),
  {
    // FULL-FD (C-18, step 16): "Apply a saved look" writes the look fields of popup_part; the named looks themselves
    // are M01's component-presets list (KV lg-component-presets, component_type "part-popup", look { field: value }).
    id: "KR6-P09-17", record: "section", path: "dyn.popup_part", owner: "4", status: "new",
    type: "the look fields of popup_part, written by Apply a saved look", backs: ["part-popup/content/advanced/saved-looks"],
  },
];
