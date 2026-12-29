import { exactTextSize } from "../typography";
import { choiceUnitsBinding, pickedAnswerLookBinding } from "../../widgets/r6/p01-ids";
import { getFunnelDesign } from "../../../../../public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../../../../../public/leadgen/dynamic";
import { dynOptionGroups } from "../../../../../public/leadgen/dynamic/registry";
import { allControlsOf, std } from "../../engine";
import type { Binding, ControlId, ScalarBinding } from "../../types";
import { answerEdges, vehicleSource, type EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const choiceIds = allControlsOf(["part-choice"]);

function choiceId(name: string): ControlId {
  const matches = choiceIds.filter(id => id.endsWith("/" + name));
  if (matches.length !== 1) throw new Error(`Expected one Choice control named "${name}".`);
  return matches[0]!;
}

function choiceField(path: string, key: string, options: Partial<Omit<ScalarBinding, "kind" | "path" | "key">> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: key.startsWith("K") ? key : `existing:${path} (${key})`, ...options };
}

function choices(values: Record<string, string | number | boolean>): NonNullable<ScalarBinding["valueMap"]> {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}

const answers = choiceId("content/answers");
const otherList = choiceId("other-list-1-50-answers");
const otherToggle = choiceId("add-an-other-answer-that-opens-a-longer-list");
const otherLabel = choiceId("other-label");
const values = choiceId("values-from-answers");
const unitPair = choiceId("units-for-these-answers/units");
const answerLayout = choiceId("on-phones");
const prePicked = choiceId("pre-picked-answer");
const keepSpecial = choiceId("keep-only-this-answer-answers-and-other-last-when-shuffled");
const questionLabel = choiceId("question-label-on-the-page");
const requiredWhen = choiceId("must-be-answered-only-when");
const mapping = choiceId("where-the-answer-goes");
const afterAnswer = choiceId("after-an-answer");
const spacing = getFunnelDesign(null).spacing; // The Studio's curatedTokenOptions (ui-section-studio.ts:1849).
const mediaPlace = choiceId("pictures-and-icons-on-the-answers/place");
const mediaRows = [mediaPlace, choiceId("pictures-and-icons-on-the-answers/size"), choiceId("picture-reaches-the-card-edge")];

// R5-A4: circle_side is valid only beside look list_circles; a write on a part with no layout group stores both.
const circleParent = { path: "props.dyn.choice_look", value: { look: "list_circles" } };
const choiceBindings: Record<ControlId, Binding> = {
  // The Choice spec already includes the full std() group.
  ...std("part-choice"),
  [unitPair]: choiceUnitsBinding("part-choice"),
  [answers]: {
    kind: "widget", widget: "answers-table", covers: [answers], owns: ["choices"], config: { use: "answers" },
  },
  [otherList]: {
    kind: "widget", widget: "answers-table", owns: ["props.other"], covers: [otherList, otherLabel],
    config: { use: "other", rows: { [otherLabel]: "[data-other-label]" } },
  },
  [otherToggle]: {
    kind: "widget", widget: "r6-p01", covers: [otherToggle], owns: ["props.other"], config: { use: "other" },
  },
  [mapping]: {
    kind: "widget", widget: "offer-map", owner: "section", covers: [mapping], owns: ["answer_maps"], config: { use: "offer-map" },
  },
  // WC-3. The Studio answer_media editor (dynamic/l2/media.ts) saves place, size, edge and answer items together.
  [mediaPlace]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "answer_media" }, owns: ["props.dyn.answer_media"], covers: mediaRows,
  },
  // P01: Look draws the catalogue's six pictures. The Studio swap rule (studio.swapType) still changes the part type
  // and K5a-13 look; Tall cards is plain Buttons plus props.dyn.answer_style.look (KR6-P01-06, r6-p01 lane).
  [choiceId("style/look")]: {
    kind: "widget", widget: "r6-p01", covers: [choiceId("style/look")], owns: ["props.dyn.answer_style"], config: { use: "choice-look" },
  },
  // CRB-006 (INT §21): what kind of part the answers are is content, not a look. The Studio's swap rule changes the
  // type; the setting stores nothing of its own and writes no look key.
  [choiceId("answer-type")]: { kind: "widget", widget: "r6-p01", covers: [choiceId("answer-type")], owns: [], config: { use: "choice-type" } },
  // R5-A4 (owner 2026-12-10): Circle side on List with circles. Left = no setting; the validator refuses
  // circle_side on any other look, so the row shows only while Look reads "List with circles".
  [choiceId("style/circle-side")]: choiceField("props.dyn.choice_look.circle_side", "dynamic/l2/choice-look.ts:76", {
    absentOption: "Left", valueMap: choices({ Right: "right" }), forTypes: ["ButtonAnswerGroup", "IconCardAnswerGrid"], parent: circleParent,
    showIf: { control: choiceId("style/look"), equals: ["List with circles"] },
  }),
  [choiceId("question-label")]: choiceField("props.label", "presets.ts labelLine", { absentOption: "" }),
  [choiceId("help-line-under-the-answers")]: choiceField("props.helper", "ui-section-studio.ts:474–476", { absentOption: "" }),
  // An inherited order remains absent; an explicit As listed is valid even on a previously shuffled question.
  [choiceId("answer-order")]: choiceField("props.dyn.answer_order.order", "K5a-01", {
    valueMap: choices({ "As listed": "as_listed", "Shuffled for each visitor": "shuffled" }), seed: "drawn",
  }),
  [values]: { kind: "widget", widget: "values", covers: [values], owns: ["props.dyn.vars"] },
  [choiceId("answers-per-row")]: choiceField("design_overrides.columns", "components/presets.ts:1774", {
    valueMap: choices({ "1": 1, "2": 2, "3": 3, "4": 4, "5": 5 }),
  }),
  // C-12: the catalogue's On phones chips. Clearing the last setting removes choice_look (its validator refuses {}).
  [answerLayout]: {
    kind: "widget", widget: "r6-p01", config: { use: "phone-cols" }, owns: ["props.dyn.choice_look"], covers: [answerLayout],
  },
  [prePicked]: {
    kind: "widget", widget: "r6-p01", covers: [prePicked], owns: ["props.defaultValue", "props.default"], config: { use: "default" },
  },
  [keepSpecial]: {
    kind: "widget", widget: "r6-p01", covers: [keepSpecial], owns: ["props.dyn.answer_order.keep_special_last"], config: { use: "keep-special" },
  },
  [questionLabel]: {
    kind: "widget", widget: "r6-p01", covers: [questionLabel], owns: ["props.dyn.choice_look"], config: { use: "question-label" },
  },
  [choiceId("picked-answer-looks")]: pickedAnswerLookBinding(choiceId("picked-answer-looks")),
  [choiceId("show-each-answer-s-small-line-under-its-label")]: {
    kind: "widget", widget: "r6-p01", covers: [choiceId("show-each-answer-s-small-line-under-its-label")],
    owns: ["props.dyn.choice_look", "props.dyn.answer_style"], config: { use: "subtitles" },
  },
  // KR6-P01-08: absent = Fill and crop, today's drawing of answer pictures.
  [choiceId("picture-fit")]: choiceField("props.dyn.answer_style.fit", "KR6-P01-08", {
    absentOption: "Fill and crop", valueMap: choices({ "Show whole picture": "contain" }), forTypes: ["ButtonAnswerGroup", "IconCardAnswerGrid"],
  }),
  [choiceId("answer-text-colour")]: choiceField("props.choice_text.text_color_role", "components/content-schema.ts:2740", {
    colour: "theme-role", absentOption: "Theme: Text", clears: ["props.choice_text.text_color_hex"],
  }),
  [choiceId("answer-height")]: choiceField("design_overrides.size.height", "components/content-schema.ts:592", {
    valueMap: choices({ Small: "small", Medium: "medium", Large: "large" }),
  }),
  [choiceId("style/corners")]: choiceField("design_overrides.corners", "components/content-schema.ts:561", {
    absentOption: "Funnel default", valueMap: choices({ Square: "sharp", Rounded: "rounded", Pill: "pill" }),
  }),
  [choiceId("style/gap-between-answers")]: choiceField("design_overrides.gridGap", "ui-section-studio.ts:1849", {
    valueMap: choices({ None: "0px", "Extra small": spacing.xs, Small: spacing.sm, Medium: spacing.md, Large: spacing.lg, "Extra large": spacing.xl }),
  }),
  ...answerEdges(choiceId, true),
  [choiceId("picked-answer-colour")]: choiceField("design_overrides.buttonBackground", "components/presets.ts:1714", {
    colour: "theme-role", absentOption: "Theme: Brand",
  }),
  [choiceId("answer-text")]: choiceField("props.choice_text.align", "components/content-schema.ts:839", {
    valueMap: choices({ Left: "left", Centre: "center", Right: "right" }),
  }),
  [choiceId("answer-text-weight")]: choiceField("props.choice_text.emphasis", "components/content-schema.ts:831", {
    valueMap: choices({ Regular: "normal", "Semi-bold": "semi_bold", Bold: "strong" }),
  }),
  [choiceId("exact-answer-text-size")]: exactTextSize("props.choice_text.size_px"),
  [choiceId("answer-text-size")]: choiceField("props.choice_text.size", "components/content-schema.ts:846", { absentOption: "Not set", pruneEmpty: true,
    valueMap: choices({ Small: "s", Medium: "m", Large: "l" }),
  }),
  [choiceId("more-style/icon-colour")]: choiceField("design_overrides.iconColor", "components/presets.ts:1958", {
    colour: "theme-role", absentOption: "Theme: Brand", forTypes: ["IconCardAnswerGrid", "ButtonAnswerGroup"],
  }),
  [choiceId("more-style/alignment")]: choiceField("layout.align", "components/content-schema.ts:2476", {
    valueMap: choices({ Left: "start", Centre: "center", Right: "end" }),
  }),
  [choiceId("when-it-sits-in-a-row-with-other-parts")]: { kind: "action", action: "remove-from-row" },
  [choiceId("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
  [choiceId("save-the-answer-as")]: choiceField("internal_field", "ui-section-studio.ts:10658", {
    absentOption: "", lock: { fields: ["internal_field"], when: "live" },
  }),
  [choiceId("must-be-answered")]: choiceField("required", "ui-section-studio.ts:10655"),
  [requiredWhen]: {
    kind: "widget", widget: "rules", covers: [requiredWhen], owns: ["props.requiredWhen"], config: { use: "required-when" },
  },
  [choiceId("if-it-is-not-answered-say")]: choiceField("props.dyn.messages.if_not_answered", "K5b-04", { absentOption: "" }),
  // The mode, delay, pop-up and answer-specific messages are collected together. Some modes require a companion field.
  // F8 (CONTRACT §8): "When picked, set" — newer-engine funnels only, new editor only.
  [choiceId("when-picked-set")]: { kind: "widget", widget: "dyn-group", config: { groupKey: "answer_sets" }, owns: ["props.dyn.answer_sets"], covers: [choiceId("when-picked-set")] },
  [afterAnswer]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" }, owns: ["props.dyn.after_answer"],
    covers: [afterAnswer],
  },
  [choiceId("message-after-an-answer/message-look")]: choiceField("dyn.toast.style", "dynamic/l5/looks.ts:32", {
    owner: "theme", absentOption: "Soft", valueMap: choices({ Soft: "soft", Solid: "solid", Outline: "outline" }),
  }),
  [choiceId("message-after-an-answer/corners")]: choiceField("dyn.toast.corner", "dynamic/l5/looks.ts:33", {
    owner: "theme", absentOption: "Rounded", valueMap: choices({ Rounded: "rounded", Pill: "pill", Square: "square" }),
  }),
  [choiceId("message-after-an-answer/where-it-shows")]: choiceField("dyn.toast.place", "dynamic/l5/looks.ts:34", {
    owner: "theme", absentOption: "Under the answers",
    valueMap: choices({ "Under the answers": "inline", "Top of the screen": "top", "Bottom of the screen": "bottom" }),
  }),
  [choiceId("message-after-an-answer/stays-for")]: choiceField("dyn.popups.toast_seconds", "dynamic/l7/theme-popups.ts:37", {
    owner: "theme", number: { min: 2, max: 10, step: 0.1 },
  }),
};
const choicePendingReasons: Record<ControlId, string> = {};

// The registered key alone does not guarantee the choice validator or visitor projection has landed.
// Keep an unsupported setting out of the form and the new-part seed until both stored types accept it.
function bindChoiceEnum(id: ControlId, binding: ScalarBinding, reason: string): void {
  const [, , groupKey, field] = binding.path.split(".");
  const group = dynOptionGroups().find(def => def.key === groupKey);
  const supported = group && field && ["ButtonAnswerGroup", "IconCardAnswerGrid"].every(type => {
    if (group.forTypes !== "*" && !group.forTypes.includes(type)) return false;
    let projectsOption = false;
    const acceptsOptions = binding.valueMap?.every(({ stored }) => {
      const value = { [field]: stored };
      const node = { type, props: { dyn: { [group.key]: value } } };
      if (group.validate(value, node).length) return false;
      const projected = group.project(value, node);
      // A neutral choice may be omitted from public config, but a validator that ignores every option cannot back a picker.
      if (typeof projected === "object" && projected !== null && Reflect.get(projected, field) === stored) projectsOption = true;
      return true;
    });
    return acceptsOptions && projectsOption;
  });
  if (supported) choiceBindings[id] = binding;
  else choicePendingReasons[id] = reason;
}

ensureDynamicRegistered();
bindChoiceEnum(choiceId("when-an-answer-is-picked"), choiceField("props.dyn.answer_motion.picked", "K5a-08", {
  valueMap: choices({ None: "none", Pop: "pop", "Tick draws in": "tick_draws", Glow: "glow" }), seed: "drawn",
}), "NEEDS: L5a-06a to validate and project the picked motion on Choice.");
bindChoiceEnum(choiceId("when-the-answer-is-wrong"), choiceField("props.dyn.answer_motion.wrong", "K5a-10", {
  valueMap: choices({ None: "none", Shake: "shake" }), seed: "drawn",
}), "NEEDS: L5a-07 to validate and project the wrong-answer motion on Choice.");

export const part: EntrySpecPart = {
  entry: "part-choice",
  bindings: {
    ...choiceBindings,
    [choiceId("answers-come-from")]: vehicleSource("part-choice"),
  },
  pendingReasons: mechanismRows("part-choice", choicePendingReasons, "INLINE"),
  typeMap: { IconCardAnswerGrid: "part-choice" },
};
