import { iconColour, questionField, questionTool } from "../../widgets/r6/p04-ids";
import { allControlsOf, std } from "../../engine";
import type { ScalarBinding, ValueMapEntry } from "../../types";
import { WIDGET_IDS } from "../../widgets/ids";
import { vehicleSource, type EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-dropdown";
const ids = allControlsOf([entry]);

function control(name: string): string {
  const matches = ids.filter(id => id.endsWith("/" + name));
  if (matches.length !== 1) throw new Error(`Expected one Dropdown control named "${name}".`);
  return matches[0]!;
}

function existing(path: string, source: string,
  options: Partial<Pick<ScalarBinding, "owner" | "valueMap" | "absentOption" | "number" | "lock" | "colour">> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

function valueMap(values: Record<string, string>): ValueMapEntry[] {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}

export const dropdownAnswers = control("content/answers");
const labelOnPage = control("question-label-on-the-page");
const requiredWhen = control("must-be-answered-only-when");
const mapping = control("where-the-answer-goes");
// Read lazily: widgets/index.ts reaches this module through a circular import, so WIDGET_IDS is not initialised at load.
function hasOfferMap(): boolean { return WIDGET_IDS.includes("offer-map"); }
const afterAnswer = control("after-an-answer");

export const part: EntrySpecPart = {
  entry,
  get bindings() { return buildBindings(hasOfferMap()); },
  get pendingReasons() { return mechanismRows("part-dropdown", buildPendingReasons(hasOfferMap()), "INLINE"); },
  typeMap: { SearchableDropdownQuestion: entry },
};

function buildBindings(hasOfferMap: boolean): EntrySpecPart["bindings"] {
  return {
    ...std(entry),
    [control("search-inside-the-list")]: questionTool(control("search-inside-the-list"), "search"),
    [control("pre-picked-answer")]: questionField(control("pre-picked-answer"), "default", "props.defaultValue", ["props.default"]),
    [control("style/look")]: questionField(control("style/look"), "dropdown-look", "props.dyn.field_appearance", ["props.dyn.choice_look"]),
    [control("icon-colour")]: iconColour(control("icon-colour"), "Theme: Muted text"),
    [control("when-the-list-opens")]: { kind: "scalar", owner: "part", key: "K5a-18", path: "props.dyn.answer_motion.list_opens", absentOption: "None",
      pruneEmpty: true, // None clears the key; an empty answer_motion left behind is refused by the save check
      valueMap: valueMap({ None: "none", "Slide down": "slide_down", Fade: "fade" }) },
    [control("question-label")]: existing("props.label", "ui-section-studio.ts:3012", { absentOption: "" }),
    [control("placeholder")]: existing("props.placeholder", "ui-section-studio.ts:488", { absentOption: "" }),
    [dropdownAnswers]: {
      kind: "widget", widget: "answers-table", owns: ["choices"], config: { use: "range" },
      covers: [dropdownAnswers, control("from"), control("to"), control("step"), control("order")],
    },
    [control("answers-come-from")]: vehicleSource(entry),
    [control("help-line")]: existing("props.helper", "ui-section-studio.ts:488", { absentOption: "" }),
    [control("box-fill")]: existing("props.dyn.field_appearance.box_fill", "r6-p04", { colour: "theme-role", absentOption: "Theme" }),
    [control("box-text-size")]: existing("props.dyn.field_appearance.text_size", "r6-p04", {
      number: { min: 16, max: 64, step: 1 }, absentOption: "",
    }),
    [control("box-text-weight")]: existing("props.dyn.field_appearance.text_weight", "r6-p04", {
      absentOption: "Funnel default", valueMap: [
        { option: "Regular", stored: 400 }, { option: "Medium", stored: 500 }, { option: "Bold", stored: 700 },
      ],
    }),
    [control("box-height")]: existing("design_overrides.size.height", "components/content-schema.ts:592", {
      valueMap: valueMap({ Small: "small", Medium: "medium", Large: "large" }),
    }),
    [control("style/corners")]: existing("design_overrides.corners", "components/content-schema.ts:561", {
      absentOption: "Funnel default", valueMap: valueMap({ Square: "sharp", Rounded: "rounded", Pill: "pill" }),
    }),
    [control("style/border")]: existing("design_overrides.border_color", "components/content-schema.ts:565", {
      absentOption: "Theme", valueMap: valueMap({ Neutral: "neutral", Brand: "brand", Accent: "accent" }),
    }),
    [control("text-in-the-box")]: {
      kind: "scalar", owner: "part", path: "props.dyn.input_look.text_box", key: "K5b-05",
      valueMap: valueMap({ Left: "left", Centre: "centre" }), seed: "drawn",
    },
    // Show clears label. The Studio group also removes choice_look when this was its last field.
    [labelOnPage]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "choice_look" },
      owns: ["props.dyn.choice_look"], covers: [labelOnPage],
    },
    [control("more-style/alignment")]: existing("layout.align", "components/content-schema.ts:747", {
      valueMap: valueMap({ Left: "start", Centre: "center", Right: "end" }),
    }),
    [control("when-it-sits-in-a-row-with-other-parts")]: { kind: "action", action: "remove-from-row" },
    [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
    [control("save-the-answer-as")]: existing("internal_field", "ui-section-studio.ts:10658", {
      absentOption: "", lock: { fields: ["internal_field"], when: "live" },
    }),
    [control("must-be-answered")]: existing("required", "ui-section-studio.ts:10655"),
    [requiredWhen]: {
      kind: "widget", widget: "rules", owns: ["props.requiredWhen"], covers: [requiredWhen], config: { use: "required-when" },
    },
    [control("if-it-is-not-answered-say")]: {
      kind: "scalar", owner: "part", path: "props.dyn.messages.if_not_answered", key: "K5b-04", absentOption: "",
    },
    ...(hasOfferMap && { [mapping]: {
      kind: "widget", widget: "offer-map", owner: "section", owns: ["answer_maps"], covers: [mapping], config: { use: "offer-map" },
    } as const }),
    // Timed moves, messages and pop-ups require companion fields in the same validated group.
    // F8 (CONTRACT §8): "When picked, set" — newer-engine funnels only, new editor only.
    [control("when-picked-set")]: { kind: "widget", widget: "dyn-group", config: { groupKey: "answer_sets" }, owns: ["props.dyn.answer_sets"], covers: [control("when-picked-set")] },
    [afterAnswer]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" },
      owns: ["props.dyn.after_answer"], covers: [afterAnswer],
    },
    [control("message-look")]: existing("dyn.toast.style", "dynamic/l5/looks.ts:32", {
      owner: "theme", absentOption: "Soft", valueMap: valueMap({ Soft: "soft", Solid: "solid", Outline: "outline" }),
    }),
    [control("message-after-an-answer/corners")]: existing("dyn.toast.corner", "dynamic/l5/looks.ts:33", {
      owner: "theme", absentOption: "Rounded", valueMap: valueMap({ Rounded: "rounded", Pill: "pill", Square: "square" }),
    }),
    [control("where-it-shows")]: existing("dyn.toast.place", "dynamic/l5/looks.ts:34", {
      owner: "theme", absentOption: "Under the answers",
      valueMap: valueMap({ "Under the answers": "inline", "Top of the screen": "top", "Bottom of the screen": "bottom" }),
    }),
    [control("stays-for")]: existing("dyn.popups.toast_seconds", "dynamic/l7/theme-popups.ts:37", {
      owner: "theme", number: { min: 2, max: 10, step: 0.1 },
    }),
  };
}

function buildPendingReasons(hasOfferMap: boolean): EntrySpecPart["pendingReasons"] {
  return {
    ...(!hasOfferMap && { [mapping]: "NEEDS: L3-39 integrator registration of offer-map in inspector/widgets/index.ts." }),
  };
}
