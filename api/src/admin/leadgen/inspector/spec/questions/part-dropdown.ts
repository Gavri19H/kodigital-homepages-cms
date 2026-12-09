import { allControlsOf, std } from "../../engine";
import type { ScalarBinding, ValueMapEntry } from "../../types";
import { WIDGET_IDS } from "../../widgets/ids";
import { vehicleSource, type EntrySpecPart } from "./shared";

const entry = "part-dropdown";
const ids = allControlsOf([entry]);

function control(name: string): string {
  const matches = ids.filter(id => id.endsWith("/" + name));
  if (matches.length !== 1) throw new Error(`Expected one Dropdown control named "${name}".`);
  return matches[0]!;
}

function existing(path: string, source: string,
  options: Partial<Pick<ScalarBinding, "owner" | "valueMap" | "absentOption" | "number" | "lock">> = {}): ScalarBinding {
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
const afterAnswerRow = "NEEDS: after_answer widget support for forwarding this catalogue row to its editor inside After an answer.";

export const part: EntrySpecPart = {
  entry,
  get bindings() { return buildBindings(hasOfferMap()); },
  get pendingReasons() { return buildPendingReasons(hasOfferMap()); },
  typeMap: { SearchableDropdownQuestion: entry },
};

function buildBindings(hasOfferMap: boolean): EntrySpecPart["bindings"] {
  return {
    ...std(entry),
    [control("question-label")]: existing("props.label", "ui-section-studio.ts:3012", { absentOption: "" }),
    [control("placeholder")]: existing("props.placeholder", "ui-section-studio.ts:488", { absentOption: "" }),
    [dropdownAnswers]: {
      kind: "widget", widget: "answers-table", owns: ["choices"], config: { use: "range" },
      covers: [dropdownAnswers, control("from"), control("to"), control("step"), control("order")],
    },
    [control("answers-come-from")]: vehicleSource(entry),
    [control("help-line")]: existing("props.helper", "ui-section-studio.ts:488", { absentOption: "" }),
    [control("saved-looks")]: { kind: "action", action: "look-apply" },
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
    [control("search-inside-the-list")]: "NEEDS: a toggle swap that calls toggleSearchableDropdown. The Studio swap binding accepts only an Accept format.",
    [control("pre-picked-answer")]: "NEEDS: a record-backed default picker over this part’s choices that reads props.default and clears it when editing props.defaultValue.",
    [control("style/look")]: "NEEDS: L5a-08 (K5a-19) and a stored distinction between Closed box and Box with arrow.",
    [control("style/width")]: "NEEDS: the canvas drag’s measured width for the Custom chip.",
    [control("icon-colour")]: "NEEDS: a Dropdown arrow that consumes the icon colour role. Studio gates design_overrides.iconColor to card grids.",
    [control("more-style/height")]: "NEEDS: the canvas drag’s measured height for the Custom chip.",
    [control("side-by-side-with-the-next-part")]: "NEEDS: the Studio placement operation that sets a shared row ID on adjacent parts and enforces the three-part limit.",
    [control("when-the-list-opens")]: "NEEDS: L5a-07 (K5a-18) to validate and project list_opens on Dropdown.",
    [control("when-the-answer-is-wrong")]: "NEEDS: L5a-07 (K5a-10) to validate and project wrong on Dropdown.",
    [control("wait-before-moving-on")]: afterAnswerRow,
    [control("pop-up-to-open")]: afterAnswerRow,
    [control("only-after-these-answers")]: afterAnswerRow,
    [control("next-screen-per-answer")]: "NEEDS: a K5a-11 destination picker for the question’s saved answer values and the funnel’s screens.",
    [control("message-per-answer")]: afterAnswerRow,
  };
}
