import { exactTextSize } from "../typography";
import { getFunnelDesign } from "../../../../../public/leadgen/designs/registry";
import { allControlsOf, std } from "../../engine";
import type { Binding, ControlId, ScalarBinding } from "../../types";
import { answerEdges, type EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-multi-select";
const ids = allControlsOf([entry]);

function control(suffix: string): ControlId {
  const matches = ids.filter(id => id.endsWith("/" + suffix));
  if (matches.length !== 1) throw new Error(`Expected one Multi-select control matching "${suffix}".`);
  return matches[0]!;
}

function existing(path: string, source: string, options: Partial<Omit<ScalarBinding, "kind" | "path" | "key">> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

function options(map: Record<string, string | number>): NonNullable<ScalarBinding["valueMap"]> {
  return Object.entries(map).map(([option, stored]) => ({ option, stored }));
}

const spacing = getFunnelDesign(null).spacing;
const values = control("values-from-answers");
const phoneColumns = control("on-phones");
const requiredWhen = control("must-be-answered-only-when");
const afterAnswer = control("after-an-answer");
const mapping = control("where-the-answer-goes");
const unitPair = control("units-for-these-answers/units");
const answers = control("content/answers");
const keepLast = control("keep-only-this-answer-answers-and-other-last-when-shuffled");
const look = control("style/look");
const marker = control("picked-answer-looks");
const label = control("question-label-on-the-page");
const subtitles = control("show-each-answer-s-small-line-under-its-label");
const unitRows = {
  [control("custom-pair-first-unit-saved-second-unit")]: "custom",
  [control("follow-the-unit-picked-on")]: "follow-row",
  [control("units-for-these-answers/start-in")]: "start-row",
  [control("countries-that-start-in-the-second-unit")]: "countries",
};
const switchLook = control("unit-switch-on-the-page");
const switchPlace = control("switch-sits");
const mediaPlace = control("pictures-and-icons-on-the-answers/place");
const mediaRows = [mediaPlace, control("pictures-and-icons-on-the-answers/size"), control("picture-reaches-the-card-edge")];
const bindings: Record<ControlId, Binding> = {
  ...std(entry),
  // W3 + P02 (FULL-INT merge): "Question label on the page" is one of the rows the r6-p02 look widget covers (below),
  // so it is not bound a second time here (C-15: one control per catalogue row).
  [control("pre-picked-answers")]: {
    kind: "widget", widget: "r6-p02", config: { use: "default" }, covers: [control("pre-picked-answers")],
    owns: ["props.defaultValue", "props.default"],
  },
  // WC-3: Studio's answer rows plus the catalogue's "Clears the others" column (only_this.values).
  [answers]: {
    kind: "widget", widget: "answers-table", covers: [answers], owns: ["choices", "props.dyn.only_this"], config: { use: "multi" },
  },
  // WC-3. The Studio answer_media editor (dynamic/l2/media.ts) saves place, size, edge and answer items together.
  [mediaPlace]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "answer_media" }, owns: ["props.dyn.answer_media"], covers: mediaRows,
  },
  [control("least-picks")]: existing("props.min", "ui-section-studio.ts:10706", { absentOption: "", number: { min: 0, step: 1 } }),
  [control("most-picks")]: existing("props.max", "ui-section-studio.ts:10706", { absentOption: "", number: { min: 0, step: 1 } }),
  [control("if-the-answer-is-wrong-too-few-picked-say")]: existing("props.error_text", "components/content-schema.ts:2819", { absentOption: "" }),
  [control("question-label")]: existing("props.label", "presets.ts labelLine", { absentOption: "" }),
  [control("help-line-under-the-answers")]: existing("props.helper", "ui-section-studio.ts:478", { absentOption: "" }),
  [control("answer-order")]: {
    kind: "scalar", owner: "part", key: "K5a-01", path: "props.dyn.answer_order.order", seed: "drawn",
    valueMap: options({ "As listed": "as_listed", "Shuffled for each visitor": "shuffled" }),
  },
  [values]: { kind: "widget", widget: "values", covers: [values], owns: ["props.dyn.vars"] },
  [unitPair]: {
    kind: "widget", widget: "r6-p02", owns: ["props.dyn.choice_units"],
    covers: [unitPair, ...Object.keys(unitRows), switchLook, switchPlace],
    config: { use: "units", unitRows, switchLook, switchPlace },
  },
  [keepLast]: {
    // C-12: catalogue On phones chips (Same as above = no choice_look.phone_cols). Clearing the last
    // choice_look setting removes the group.
    kind: "widget", widget: "r6-p02", covers: [keepLast, look, marker, label, subtitles, phoneColumns],
    owns: ["props.dyn.answer_order", "props.dyn.choice_look", "props.dyn.multi_style", "props.selected_marker", "design_overrides.columns"],
    config: { use: "multi", look, marker, label, subtitles, phones: phoneColumns },
  },
  [control("picked-answer-colour")]: {
    kind: "scalar", owner: "part", path: "props.dyn.multi_style.picked_colour", key: "KR6-P02-12",
    colour: "theme-role", absentOption: "Theme: Brand",
  },
  [control("more-style/icon-colour")]: {
    kind: "scalar", owner: "part", path: "props.dyn.multi_style.icon_colour", key: "KR6-P02-13", olderColour: "design_overrides.iconColor",
    colour: "theme-role", absentOption: "Theme: Brand",
  },
  [control("answer-text-colour")]: existing("props.choice_text.text_color_role", "components/content-schema.ts:839", {
    colour: "theme-role", absentOption: "Theme: Text", clears: ["props.choice_text.text_color_hex"],
  }),

  // R5-A4 (owner 2026-12-10): Circle side on List with circles. Left = no setting; the validator refuses
  // circle_side on any other look, so the row shows only while Look reads "List with circles".
  [control("style/circle-side")]: existing("props.dyn.choice_look.circle_side", "dynamic/l2/choice-look.ts:76", {
    absentOption: "Left", valueMap: options({ Right: "right" }), parent: { path: "props.dyn.choice_look", value: { look: "list_circles" } },
    showIf: { control: control("style/look"), equals: ["List with circles"] },
  }),
  [control("answers-per-row")]: existing("design_overrides.columns", "components/presets.ts:2197", {
    valueMap: options({ "1": 1, "2": 2, "3": 3, "4": 4, "5": 5 }),
  }),
  [control("answer-height")]: existing("design_overrides.size.height", "components/content-schema.ts:592", {
    valueMap: options({ Small: "small", Medium: "medium", Large: "large" }),
  }),
  [control("style/corners")]: existing("design_overrides.corners", "components/content-schema.ts:561", {
    absentOption: "Funnel default", valueMap: options({ Square: "sharp", Rounded: "rounded", Pill: "pill" }),
  }),
  [control("style/gap-between-answers")]: existing("design_overrides.gridGap", "ui-section-studio.ts:1849", {
    valueMap: options({ None: "0px", "Extra small": spacing.xs, Small: spacing.sm, Medium: spacing.md, Large: spacing.lg, "Extra large": spacing.xl }),
  }),
  ...answerEdges(control, true),
  [control("answer-text")]: existing("props.choice_text.align", "components/content-schema.ts:839", {
    valueMap: options({ Left: "left", Centre: "center", Right: "right" }),
  }),
  [control("answer-text-weight")]: existing("props.choice_text.emphasis", "components/content-schema.ts:831", {
    valueMap: options({ Regular: "normal", "Semi-bold": "semi_bold", Bold: "strong" }),
  }),
  [control("exact-answer-text-size")]: exactTextSize("props.choice_text.size_px"),
  [control("answer-text-size")]: existing("props.choice_text.size", "components/content-schema.ts:846", { absentOption: "Not set", pruneEmpty: true,
    valueMap: options({ Small: "s", Medium: "m", Large: "l" }),
  }),
  [control("more-style/alignment")]: existing("layout.align", "components/content-schema.ts:2476", {
    valueMap: options({ Left: "start", Centre: "center", Right: "end" }),
  }),
  [control("when-it-sits-in-a-row-with-other-parts")]: { kind: "action", action: "remove-from-row" },
  [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
  [control("when-an-answer-is-picked")]: {
    kind: "scalar", owner: "part", path: "props.dyn.answer_motion.picked", key: "K5a-08", seed: "drawn",
    valueMap: options({ None: "none", Pop: "pop", "Tick draws in": "tick_draws", Glow: "glow" }),
  },

  [control("save-the-answer-as")]: existing("internal_field", "ui-section-studio.ts:10656", {
    absentOption: "", lock: { when: "live", fields: ["internal_field"] },
  }),
  [control("must-be-answered")]: existing("required", "ui-section-studio.ts:10655"),
  [requiredWhen]: {
    kind: "widget", widget: "rules", config: { use: "required-when" }, owns: ["props.requiredWhen"], covers: [requiredWhen],
  },
  [control("if-it-is-not-answered-say")]: {
    kind: "scalar", owner: "part", path: "props.dyn.messages.if_not_answered", key: "K5b-04", absentOption: "",
  },
  // F8 (CONTRACT §8): "When picked, set" — newer-engine funnels only, new editor only.
  [control("when-picked-set")]: { kind: "widget", widget: "dyn-group", config: { groupKey: "answer_sets" }, owns: ["props.dyn.answer_sets"], covers: [control("when-picked-set")] },
  [afterAnswer]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" },
    owns: ["props.dyn.after_answer"], covers: [afterAnswer],
  },
  [mapping]: {
    kind: "widget", widget: "offer-map", owner: "section", config: { use: "offer-map" }, covers: [mapping], owns: ["answer_maps"],
  },
  [control("message-look")]: existing("dyn.toast.style", "dynamic/l5/looks.ts:32", {
    owner: "theme", absentOption: "Soft", valueMap: options({ Soft: "soft", Solid: "solid", Outline: "outline" }),
  }),
  [control("message-after-an-answer/corners")]: existing("dyn.toast.corner", "dynamic/l5/looks.ts:33", {
    owner: "theme", absentOption: "Rounded", valueMap: options({ Rounded: "rounded", Pill: "pill", Square: "square" }),
  }),
  [control("where-it-shows")]: existing("dyn.toast.place", "dynamic/l5/looks.ts:34", {
    owner: "theme", absentOption: "Under the answers",
    valueMap: options({ "Under the answers": "inline", "Top of the screen": "top", "Bottom of the screen": "bottom" }),
  }),
  [control("stays-for")]: existing("dyn.popups.toast_seconds", "dynamic/l7/theme-popups.ts:37", {
    owner: "theme", number: { min: 2, max: 10, step: 0.1 }, absentOption: "",
  }),
};

export const part: EntrySpecPart = {
  entry,
  bindings,
  pendingReasons: mechanismRows("part-multi-select", {}, "INLINE"),
  // The Multi-select tile already maps MultiChoiceCardGroup in parts-questions.ts.
  typeMap: {},
};
