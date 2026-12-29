import { exactTextSize } from "../typography";
import { recipeFields, recipePaths } from "../../../../../public/leadgen/dynamic/r6-p01/recipe";
import { choiceUnitsBinding, pickedAnswerLookBinding } from "../../widgets/r6/p01-ids";
import { getFunnelDesign } from "../../../../../public/leadgen/designs/registry";
import { dynOptionGroups } from "../../../../../public/leadgen/dynamic/registry";
import { allControlsOf, std } from "../../engine";
import type { Binding, ControlId, ScalarBinding, WidgetBinding } from "../../types";
import { WIDGET_ID as offerMap } from "../../widgets/offer-map";
import { answerEdges, vehicleSource, type EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-picture-answers";
const type = "ImageCardAnswerGrid";
const ids = allControlsOf([entry]);

function control(suffix: string): ControlId {
  const matches = ids.filter(id => id.endsWith("/" + suffix));
  if (matches.length !== 1) throw new Error(`Expected one Picture answers control ending in "${suffix}".`);
  return matches[0]!;
}

function field(path: string, source: string, options: Partial<Omit<ScalarBinding, "kind" | "path" | "key">> = {}): ScalarBinding {
  const key = source.startsWith("K") ? source : `existing:${path} (${source})`;
  return { kind: "scalar", owner: "part", path, key, ...options };
}

function choices(values: Record<string, string | number>) {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}

function widget(id: ControlId, name: string, owns: string[], config?: WidgetBinding["config"]): WidgetBinding {
  return { kind: "widget", widget: name, covers: [id], owns, ...(config && { config }) };
}

const mediaPlace = control("pictures-and-icons-on-the-answers/place");
const pictures = control("content/pictures");
const answers = control("content/answers");
const other = control("add-an-other-answer-that-opens-a-longer-list");
const upload = control("upload-several");
const matches = control("match-pictures-to-answers");
const imageFields = ["choices.$row.imageMediaId", "choices.$row.image_alt"];
const values = control("values-from-answers");
const unitPair = control("units-for-these-answers/units");
const layout = control("on-phones");
const prePicked = control("pre-picked-answer");
const keepSpecial = control("keep-only-this-answer-answers-and-other-last-when-shuffled");
const imageAlt = control("picture-description-for-screen-readers");
const makeSet = control("create-with-ai-a-matching-set/btns-8");
const questionLabel = control("question-label-on-the-page");
const requiredWhen = control("must-be-answered-only-when");
const mapping = control("where-the-answer-goes");
const afterAnswer = control("after-an-answer");
const space = getFunnelDesign(null).spacing; // The gap choices in ui-section-studio.ts:1847.

const bindings: Record<ControlId, Binding> = {
  ...std(entry),
  [answers]: widget(answers, "answers-table", ["choices"], { use: "answers" }),
  [other]: widget(other, "answers-table", ["props.other"], { use: "other" }),
  // ai-pictures mounts the row picker, drop zone and matching table in these three separate slots.
  [pictures]: widget(pictures, "ai-pictures", imageFields),
  [upload]: widget(upload, "ai-pictures", imageFields),
  [matches]: widget(matches, "ai-pictures", imageFields),
  [control("answers-come-from")]: vehicleSource(entry),
  [control("question-label")]: field("props.label", "presets.ts labelLine", { absentOption: "" }),
  [control("help-line-under-the-answers")]: field("props.helper", "ui-section-studio.ts:477", { absentOption: "" }),
  [control("answer-order")]: field("props.dyn.answer_order.order", "K5a-01", {
    valueMap: choices({ "As listed": "as_listed", "Shuffled for each visitor": "shuffled" }), seed: "drawn",
  }),
  [values]: widget(values, "values", ["props.dyn.vars"]),
  [unitPair]: choiceUnitsBinding(entry),

  [control("answers-per-row")]: field("design_overrides.columns", "components/presets.ts:1941", {
    valueMap: choices({ "1": 1, "2": 2, "3": 3, "4": 4, "5": 5 }),
  }),
  // The layout collector also removes the group when the last override is cleared.
  // C-12: the catalogue's On phones chips (r6-p01 widget); clearing the last setting removes choice_look.
  [layout]: widget(layout, "r6-p01", ["props.dyn.choice_look"], { use: "phone-cols" }),
  [prePicked]: widget(prePicked, "r6-p01", ["props.defaultValue", "props.default"], { use: "default" }),
  [keepSpecial]: widget(keepSpecial, "r6-p01", ["props.dyn.answer_order.keep_special_last"], { use: "keep-special" }),
  [imageAlt]: widget(imageAlt, "r6-p01", ["choices.$row.image_alt"], { use: "alt" }),
  [makeSet]: {
    kind: "widget", widget: "r6-p01-2",
    covers: [makeSet, ...Object.keys(recipeFields).map(name => control("create-with-ai-a-matching-set/" + name))],
    owns: ["choices", ...recipePaths],
  },
  [questionLabel]: widget(questionLabel, "r6-p01", ["props.dyn.choice_look"], { use: "question-label" }),
  // Picture on the right is K5a-13 choice_look.look; the five tile looks are props.dyn.answer_style.look (KR6-P01-06).
  [control("style/look")]: widget(control("style/look"), "r6-p01", ["props.dyn.choice_look", "props.dyn.answer_style"], { use: "picture-look" }),
  [control("picked-answer-looks")]: pickedAnswerLookBinding(control("picked-answer-looks")),
  [control("show-each-answer-s-small-line-under-its-label")]: widget(control("show-each-answer-s-small-line-under-its-label"), "r6-p01",
    ["props.dyn.choice_look", "props.dyn.answer_style"], { use: "subtitles" }),
  [control("add-a-search-box-above-the-pictures")]: field("props.dyn.answer_style.search", "KR6-P01-10", { presence: { on: true } }),
  [control("picked-answer-colour")]: field("props.dyn.answer_style.picked_colour", "KR6-P01-11", {
    colour: "theme-role", absentOption: "Theme: Brand",
  }),
  [control("label-band-colour")]: field("props.dyn.answer_style.band_colour", "KR6-P01-12", {
    colour: "theme-role", absentOption: "Theme: Brand",
  }),
  [control("answer-text-colour")]: field("props.choice_text.text_color_role", "components/content-schema.ts:2740", {
    colour: "theme-role", absentOption: "Theme: Text", clears: ["props.choice_text.text_color_hex"],
  }),
  // W3 + M05 (FULL-INT): Style › Width is the M05 width widget from std() (Small / Medium / Large / Full and Custom (drag
  // the edge) = the measured custom_px); the card grid takes design_overrides.size.width as its max-width (presets.ts
  // renderCardGrid). W3's own preset-only binding (Custom 'Not available yet') is dropped.
  [control("answer-height")]: field("design_overrides.size.height", "components/content-schema.ts:592", {
    valueMap: choices({ Small: "small", Medium: "medium", Large: "large" }),
  }),
  [control("style/corners")]: field("design_overrides.corners", "components/content-schema.ts:561", {
    absentOption: "Funnel default", valueMap: choices({ Square: "sharp", Rounded: "rounded", Pill: "pill" }),
  }),
  [control("style/gap-between-answers")]: field("design_overrides.gridGap", "ui-section-studio.ts:1849", {
    valueMap: choices({ None: "0px", "Extra small": space.xs, Small: space.sm, Medium: space.md, Large: space.lg, "Extra large": space.xl }),
  }),
  ...answerEdges(control, false),
  [control("answer-text")]: field("props.choice_text.align", "components/content-schema.ts:839", {
    valueMap: choices({ Left: "left", Centre: "center", Right: "right" }),
  }),
  [control("answer-text-weight")]: field("props.choice_text.emphasis", "components/content-schema.ts:831", {
    valueMap: choices({ Regular: "normal", "Semi-bold": "semi_bold", Bold: "strong" }),
  }),
  [control("exact-answer-text-size")]: exactTextSize("props.choice_text.size_px"),
  [control("answer-text-size")]: field("props.choice_text.size", "components/content-schema.ts:846", { absentOption: "Not set", pruneEmpty: true,
    valueMap: choices({ Small: "s", Medium: "m", Large: "l" }),
  }),
  [mediaPlace]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "answer_media" }, owns: ["props.dyn.answer_media"],
    covers: [mediaPlace, control("pictures-and-icons-on-the-answers/size"), control("picture-reaches-the-card-edge")],
  },
  [control("tile-size")]: field("props.dyn.answer_media.tile_size", "K6b-01", { absentOption: "Not set", pruneEmpty: true,
    valueMap: choices({ Small: "small", Medium: "medium", Large: "large", "Fill the row": "fill_row" }), seed: "drawn",
  }),
  [control("exact-tile-width")]: field("props.dyn.answer_media.tile_width", "KFB3-I-29", {
    number: { min: 8, max: 640, step: 1 }, absentOption: "", pruneEmpty: true,
  }),
  [control("exact-tile-height")]: field("props.dyn.answer_media.tile_height", "KFB3-I-30", {
    number: { min: 8, max: 640, step: 1 }, absentOption: "", pruneEmpty: true,
  }),
  [control("style/picture-shape")]: field("dyn.card_look.picture", "dynamic/l5/card-look.ts:5", {
    owner: "theme", absentOption: "Square",
    valueMap: choices({ Square: "square", Rounded: "rounded", Round: "round", Raised: "round_pop" }),
  }),
  [control("label-style")]: field("dyn.card_look.label", "dynamic/l5/card-look.ts:6", {
    owner: "theme", absentOption: "Plain", valueMap: choices({ Plain: "plain", Pill: "pill", Band: "band" }),
  }),
  [control("band-colour-when-picked")]: field("dyn.card_look.selected_band", "dynamic/l5/card-look.ts:13", {
    owner: "theme", colour: "theme-role", absentOption: "Same as the band",
  }),
  [control("tick-on-the-picked-tile")]: field("dyn.card_look.selected_tick", "dynamic/l5/card-look.ts:14", { owner: "theme" }),
  [control("picture-fit")]: field("props.image_fit", "ui-section-studio.ts:1999", {
    valueMap: choices({ "Fill and crop": "cover", "Show whole picture": "contain" }),
  }),
  [control("icon-colour")]: field("design_overrides.iconColor", "components/presets.ts:1958", {
    colour: "theme-role", absentOption: "Theme: Brand",
  }),
  [control("more-style/alignment")]: field("layout.align", "components/content-schema.ts:2479", {
    valueMap: choices({ Left: "start", Centre: "center", Right: "end" }),
  }),
  [control("when-it-sits-in-a-row-with-other-parts")]: { kind: "action", action: "remove-from-row" },
  [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },

  [control("save-the-answer-as")]: field("internal_field", "ui-section-studio.ts:10656", {
    absentOption: "", lock: { fields: ["internal_field"], when: "live" },
  }),
  [control("must-be-answered")]: field("required", "ui-section-studio.ts:10655"),
  [requiredWhen]: widget(requiredWhen, "rules", ["props.requiredWhen"], { use: "required-when" }),
  [control("if-it-is-not-answered-say")]: field("props.dyn.messages.if_not_answered", "K5b-04", { absentOption: "" }),
  [mapping]: { ...widget(mapping, offerMap, ["answer_maps"], { use: offerMap }), owner: "section" },
  // F8 (CONTRACT §8): "When picked, set" — newer-engine funnels only, new editor only.
  [control("when-picked-set")]: { kind: "widget", widget: "dyn-group", config: { groupKey: "answer_sets" }, owns: ["props.dyn.answer_sets"], covers: [control("when-picked-set")] },
  [afterAnswer]: widget(afterAnswer, "dyn-group", ["props.dyn.after_answer"], { groupKey: "after_answer" }),
  [control("message-look")]: field("dyn.toast.style", "dynamic/l5/looks.ts:32", {
    owner: "theme", absentOption: "Soft", valueMap: choices({ Soft: "soft", Solid: "solid", Outline: "outline" }),
  }),
  [control("message-after-an-answer/corners")]: field("dyn.toast.corner", "dynamic/l5/looks.ts:33", {
    owner: "theme", absentOption: "Rounded", valueMap: choices({ Rounded: "rounded", Pill: "pill", Square: "square" }),
  }),
  [control("where-it-shows")]: field("dyn.toast.place", "dynamic/l5/looks.ts:34", {
    owner: "theme", absentOption: "Under the answers",
    valueMap: choices({ "Under the answers": "inline", "Top of the screen": "top", "Bottom of the screen": "bottom" }),
  }),
  [control("stays-for")]: field("dyn.popups.toast_seconds", "dynamic/l7/theme-popups.ts:38", {
    owner: "theme", number: { min: 2, max: 10, step: 1 },
  }),
};

const pendingReasons: Record<ControlId, string> = {
};

// Some keys reach the registry before their option group can save them on a picture grid.
function bindWhenSupported(id: ControlId, binding: ScalarBinding, reason: string): void {
  const [, , groupKey, name] = binding.path.split(".");
  const group = dynOptionGroups().find(def => def.key === groupKey);
  if (group && name && (group.forTypes === "*" || group.forTypes.includes(type)) && binding.valueMap?.every(({ stored }) => {
    const value = { [name]: stored };
    const node = { type, props: { dyn: { [group.key]: value } } };
    if (group.validate(value, node).length) return false;
    const projected = group.project(value, node);
    return stored === "none" || (typeof projected === "object" && projected !== null && Reflect.get(projected, name) === stored);
  })) bindings[id] = binding;
  else pendingReasons[id] = reason;
}

bindWhenSupported(control("when-an-answer-is-picked"), field("props.dyn.answer_motion.picked", "K5a-08", {
  valueMap: choices({ None: "none", Pop: "pop", "Tick draws in": "tick_draws", "Zoom the photo": "zoom_the_photo" }), seed: "drawn",
}), "NEEDS: L5a-06a to validate and project K5a-08, including Zoom the photo.");
bindWhenSupported(control("when-the-answer-is-wrong"), field("props.dyn.answer_motion.wrong", "K5a-10", {
  valueMap: choices({ None: "none", Shake: "shake" }), seed: "drawn",
}), "NEEDS: L5a-07 to validate and project K5a-10 on picture answers.");

export const part: EntrySpecPart = { entry, bindings, pendingReasons: mechanismRows("part-picture-answers", pendingReasons, "INLINE"), typeMap: {} };
