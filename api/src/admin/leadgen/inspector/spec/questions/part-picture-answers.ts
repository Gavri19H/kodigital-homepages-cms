import { getFunnelDesign } from "../../../../../public/leadgen/designs/registry";
import { dynOptionGroups } from "../../../../../public/leadgen/dynamic/registry";
import { allControlsOf, std } from "../../engine";
import type { Binding, ControlId, ScalarBinding, WidgetBinding } from "../../types";
import { WIDGET_ID as offerMap } from "../../widgets/offer-map";
import { vehicleSource, type EntrySpecPart } from "./shared";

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

const pictures = control("content/pictures");
const answers = control("content/answers");
const other = control("add-an-other-answer-that-opens-a-longer-list");
const upload = control("upload-several");
const matches = control("match-pictures-to-answers");
const imageFields = ["choices.$row.imageMediaId", "choices.$row.image_alt"];
const values = control("values-from-answers");
const unitPair = control("units-for-these-answers/units");
const layout = control("on-phones");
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
  [control("help-line-under-the-answers")]: field("props.helper", "ui-section-studio.ts:477", { absentOption: "" }),
  [control("answer-order")]: field("props.dyn.answer_order.order", "K5a-01", {
    valueMap: choices({ "As listed": "as_listed", "Shuffled for each visitor": "shuffled" }), seed: "drawn",
  }),
  [values]: widget(values, "values", ["props.dyn.vars"]),
  [unitPair]: widget(unitPair, "units", ["props.dyn.choice_units"]),
  [control("saved-looks")]: { kind: "action", action: "look-apply" },

  [control("answers-per-row")]: field("design_overrides.columns", "components/presets.ts:1941", {
    valueMap: choices({ "1": 1, "2": 2, "3": 3, "4": 4, "5": 5 }),
  }),
  // The layout collector also removes the group when the last override is cleared.
  [layout]: widget(layout, "dyn-group", ["props.dyn.choice_look"], { groupKey: "choice_look" }),
  // W3: the label field of the same group. Show removes the field, and the engine drops a group it leaves empty.
  [control("question-label-on-the-page")]: field("props.dyn.choice_look.label", "dynamic/l2/choice-look.ts:36", {
    absentOption: "Show above the answers", valueMap: choices({ Hide: "hidden" }),
  }),
  // W3 (walk-fit 07). Photo with label bar = no answer look. Picture on the right (catalogue C-8) is the Choice look the
  // grid already validates and draws (dynamic/l2/choice-look.ts:24, shared/choice-look-css.ts picture_right on .lg-card-grid).
  // The other compositions have no part-level storage: the photo shape and label style are theme rows below.
  [control("style/look")]: field("props.dyn.choice_look.look", "dynamic/l2/choice-look.ts:24", {
    absentOption: "Photo with label bar", valueMap: choices({ "Picture on the right": "picture_right" }),
    unavailable: ["Round photo rising above", "Label on the photo", "Label under the photo", "Small icon"],
  }),
  // W3. The card grid takes design_overrides.size.width as its max-width (presets.ts renderCardGrid). Custom needs the
  // canvas drag measurement.
  [control("style/width")]: field("design_overrides.size.width", "components/content-schema.ts:598", {
    valueMap: choices({ Small: "s", Medium: "m", Large: "l", Full: "full" }), unavailable: ["Custom (drag the edge)"],
  }),
  [control("answer-height")]: field("design_overrides.size.height", "components/content-schema.ts:592", {
    valueMap: choices({ Small: "small", Medium: "medium", Large: "large" }),
  }),
  [control("style/corners")]: field("design_overrides.corners", "components/content-schema.ts:561", {
    absentOption: "Funnel default", valueMap: choices({ Square: "sharp", Rounded: "rounded", Pill: "pill" }),
  }),
  [control("style/gap-between-answers")]: field("design_overrides.gridGap", "ui-section-studio.ts:1849", {
    valueMap: choices({ "Extra small": space.xs, Small: space.sm, Medium: space.md, Large: space.lg, "Extra large": space.xl }),
  }),
  [control("style/border")]: field("design_overrides.border_color", "components/content-schema.ts:565", {
    absentOption: "Theme", valueMap: choices({ Neutral: "neutral", Brand: "brand", Accent: "accent" }),
  }),
  [control("answer-text")]: field("props.choice_text.align", "components/content-schema.ts:839", {
    valueMap: choices({ Left: "left", Centre: "center", Right: "right" }),
  }),
  [control("answer-text-weight")]: field("props.choice_text.emphasis", "components/content-schema.ts:831", {
    valueMap: choices({ Regular: "normal", Bold: "strong" }),
  }),
  [control("answer-text-size")]: field("props.choice_text.size", "components/content-schema.ts:846", {
    valueMap: choices({ Small: "s", Medium: "m", Large: "l" }),
  }),
  [control("tile-size")]: field("props.dyn.answer_media.tile_size", "K6b-01", {
    valueMap: choices({ Small: "small", Medium: "medium", Large: "large", "Fill the row": "fill_row" }), seed: "drawn",
  }),
  [control("style/picture-shape")]: field("dyn.card_look.picture", "dynamic/l5/card-look.ts:5", {
    owner: "theme", absentOption: "Square",
    valueMap: choices({ Square: "square", Rounded: "rounded", Round: "round", "Round, rising above": "round_pop" }),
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

const aiSetRows = "NEEDS: L6b matching-set controls in the part inspector. The shared Pictures dialog owns the set editor.";
const units = "NEEDS: units widget row placement for choice_units so this field can use the unit pair editor’s draft.";
const reveal = "NEEDS: K5a-05/K5a-06 choice reveal editor. All together must clear the group and its gap. A gap alone fails validation.";
const afterRows = "NEEDS: L1-G3-11 to connect this catalogue row to the after_answer editor and its answer or screen choices.";
const pendingReasons: Record<ControlId, string> = {
  [control("picture-description-for-screen-readers")]: "NEEDS: a selected-answer control for the image_alt field of the active picture row.",
  [control("describe-the-set")]: aiSetRows,
  [control("one-picture-per-answer-changing-only")]: aiSetRows,
  [control("create-with-ai-a-matching-set/picture-shape")]: "NEEDS: L6b matching-set aspect ratios. The AI dialog currently fixes the shape to square.",
  [control("ai-style")]: aiSetRows,
  [control("create-with-ai-a-matching-set/background")]: "NEEDS: L6b-22 to connect Keep and Remove (cut-out) to the AI set request.",
  [control("create-with-ai-a-matching-set/btns-8")]: aiSetRows,
  [control("keep-only-this-answer-answers-and-other-last-when-shuffled")]:
    "NEEDS: K5a-02 default-on toggle support for a catalogue switch without labelled options. An absent setting keeps special answers last.",
  [control("add-a-search-box-above-the-pictures")]: "NEEDS: Picture grid search setting and visitor filter. The Studio search switch applies to dropdowns.",
  [control("pre-picked-answer")]: "NEEDS: L3-07 use for the Studio default picker. It lists this grid's saved answers and clears the legacy props.default on edit.",
  [control("custom-pair-first-unit-saved-second-unit")]: units,
  [control("follow-the-unit-picked-on")]: units,
  [control("units-for-these-answers/start-in")]: units,
  [control("countries-that-start-in-the-second-unit")]: units,
  [control("picked-answer-looks")]: "NEEDS: Picture grid picked-look override for Outline. The part supports wash and mark.",
  [control("picked-answer-colour")]: "NEEDS: Picture grid selected colour. The visitor reads buttonBackground on answer buttons and ignores it on this grid.",
  [control("show-each-answer-s-small-line-under-its-label")]: "NEEDS: choice_look.subtitles on picture grids. The validator only accepts it on ButtonAnswerGroup.",
  [control("label-band-colour")]: "NEEDS: A stored role for the resting label band. card_look uses the theme Brand colour for this band.",
  [control("answer-text-colour")]: "NEEDS: A role picker that replaces a saved props.choice_text.text_color_hex. The validator rejects a hex and a role together.",
  [control("more-style/height")]: "NEEDS: Studio canvas height for Custom (drag the edge).",
  [control("side-by-side-with-the-next-part")]: "NEEDS: Studio placement action to assign the same layout.row to the adjacent parts.",
  [control("answers-come-in")]: reveal,
  [control("animation/gap-between-answers")]: reveal,
  [control("wait-before-moving-on")]: afterRows,
  [control("pop-up-to-open")]: afterRows,
  [control("only-after-these-answers")]: afterRows,
  [control("next-screen-per-answer")]: "NEEDS: L1-G3-11 destination picker for K5a-11. The group already accepts saved answer-to-screen mappings.",
  [control("message-per-answer")]: afterRows,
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

bindWhenSupported(control("switch-sits"), field("props.dyn.units.switch_place", "K5a-03", {
  valueMap: choices({ "Above the answers": "above_answers", "Under the headline": "under_headline" }), seed: "drawn",
}), "NEEDS: L5a-06b to validate and project K5a-03 on ImageCardAnswerGrid, whose unit pairs use choice_units.");
bindWhenSupported(control("unit-switch-on-the-page"), field("props.dyn.units.switch_look", "K5a-04", {
  valueMap: choices({ Hidden: "hidden", Segmented: "segmented", "Text links": "text_links" }),
}), "NEEDS: L5a-06b to validate and project K5a-04, including Text links, on ImageCardAnswerGrid.");
bindWhenSupported(control("when-an-answer-is-picked"), field("props.dyn.answer_motion.picked", "K5a-08", {
  valueMap: choices({ None: "none", Pop: "pop", "Tick draws in": "tick_draws", "Zoom the photo": "zoom_the_photo" }), seed: "drawn",
}), "NEEDS: L5a-06a to validate and project K5a-08, including Zoom the photo.");
bindWhenSupported(control("when-the-answer-is-wrong"), field("props.dyn.answer_motion.wrong", "K5a-10", {
  valueMap: choices({ None: "none", Shake: "shake" }), seed: "drawn",
}), "NEEDS: L5a-07 to validate and project K5a-10 on picture answers.");

export const part: EntrySpecPart = { entry, bindings, pendingReasons, typeMap: {} };
