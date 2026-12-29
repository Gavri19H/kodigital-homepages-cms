import { CHOICE_UNITS_KEY, L2_KEYS } from "../../../../../public/leadgen/dynamic/l2/shared/types";
import { allControlsOf } from "../../engine";
import { WIDGET_IDS } from "../../widgets";
import type { WidgetBinding } from "../../types";
import type { EntrySpecPart } from "./shared";

const entry = "part-answers-table";
const ids = allControlsOf([entry]);
function control(suffix: string): string {
  const matches = ids.filter(id => id.endsWith("/" + suffix));
  if (matches.length !== 1) throw new Error(`Expected one Answers table control ending in "${suffix}".`);
  return matches[0]!;
}

const answers = control("content/answers");
const secondUnit = control("label-in-the-second-unit");
const message = control("message-after-this-answer");
const preview = control("show-saved-values-on-the-preview-editor-only");
const mapping = control("where-each-answer-goes");

// Studio marks the chosen row by position, including when two answers have the same value.
// Its own renderer decides which cells a particular question type supports.
function selected(...selectors: string[]): string {
  return selectors.map(selector => "[data-inspector-choices] .studio-choice-row-current " + selector).join(", ");
}
const rows = {
  [control("title")]: selected('[data-choice-field="title"]'),
  [control("small-line-under-the-label")]: selected('[data-choice-field="subtitle"]'),
  [control("longer-description")]: selected('[data-choice-field="description"]'),
  [control("badge")]: selected('[data-choice-field="badge"]'),
  [control("picture-description")]: selected('[data-choice-field="image_alt"]'),
  [control("screen-reader-label")]: selected('[data-choice-field="aria_label"]'),
  [control("turned-off-shown-can-t-be-picked")]: selected("[data-choice-disabled]"),
  // Forward to L3-42's individual Unlock buttons. Each button keeps its own field, row and usage report.
  [control("saved-value-name-in-reports-and-saved-as-name")]: selected(
    '[data-choice-cell="value"] .lg-choice-cell-label', '[data-choice-cell="value"] [data-insp-lock]',
    '[data-choice-cell="analytics_id"] .lg-choice-cell-label', '[data-choice-cell="analytics_id"] [data-insp-lock]',
  ),
};

const styleTypes = ["ButtonAnswerGroup", "MultiChoiceCardGroup", "ImageCardAnswerGrid", "IconCardAnswerGrid"];
const allChoiceTypes = [...styleTypes, "DropdownQuestion", "SearchableDropdownQuestion"];

function editor(use: string, suffixes: string[], owns: string[], options: Pick<WidgetBinding, "forTypes" | "owner"> = {}) {
  const covers = suffixes.map(control);
  const binding: WidgetBinding = { kind: "widget", widget: "r6-p02-2", config: { use }, owns, covers, ...options };
  return { [covers[0]!]: binding };
}

export const part: EntrySpecPart = {
  entry,
  // Match the Dropdown's lazy offer-map lookup during widget registration.
  get bindings() { return buildBindings(WIDGET_IDS.includes("offer-map")); },
  get pendingReasons() { return buildPendingReasons(WIDGET_IDS.includes("offer-map")); },
  typeMap: {},
};

function buildBindings(hasOfferMap: boolean): EntrySpecPart["bindings"] {
  return {
    [answers]: {
      kind: "widget", widget: "answers-table", config: { use: "answers", rows },
      covers: [answers, ...Object.keys(rows)], owns: ["choices"],
    },
    ...editor("style", ["this-answer-s-own-style/size", "this-answer-s-own-style/colour", "this-answer-s-own-style/text-colour",
      "this-answer-s-own-style/text", "this-answer-s-own-style/text-alignment", "this-answer-s-own-style/picked-look",
      "this-answer-s-own-style/btns-7"], ["choices.$row.style"], { forTypes: styleTypes }),
    ...editor("media", ["picture-or-icon", "btns-6"],
      ["choices.$row.icon", "choices.$row.emoji", "choices.$row.imageMediaId", "choices.$row.image_alt", "props.dyn.answer_media",
        "props.dyn.hidden_answer_media"], { forTypes: styleTypes }),
    ...editor("date", ["date-rule", "how-many"], ["choices.$row.value_calc"], { forTypes: allChoiceTypes }),
    ...editor("exclusive", ["clears-the-other-answers-multi-select"], ["props.dyn.only_this"], { forTypes: ["MultiChoiceCardGroup"] }),
    ...editor("offers", ["value-sent-to-each-offer"], ["answer_maps"], { owner: "section" }),
    ...editor("destination", ["next-screen-after-this-answer"], ["props.dyn.after_answer"]),
    ...editor("tools", ["row-tools"], ["choices", "props.defaultValue", "props.default", "props.dyn.hidden_answer_media", "props.dyn.only_this", "props.dyn.answer_media",
      "props.dyn.after_answer", "props.dyn.choice_units", "props.dyn.answer_sets"]),
    ...editor("overlay", ["show-which-offer-each-answer-reaches-editor-only"], []),
    ...editor("routing", ["answers-drive-routing"], []),
    // Both Studio editors key their labelled inputs by saved answer value.
    [secondUnit]: {
      kind: "widget", widget: "units", covers: [secondUnit], owns: [`props.dyn.${CHOICE_UNITS_KEY}`],
    },
    [control("when-picked-set")]: { kind: "widget", widget: "dyn-group", config: { groupKey: "answer_sets" }, owns: ["props.dyn.answer_sets"], covers: [control("when-picked-set")] },
    [message]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: L2_KEYS.afterAnswer },
      covers: [message], owns: ["props.dyn.after_answer"],
    },
    [preview]: {
      kind: "widget", widget: "saved-values", covers: [preview], owns: [],
    },
    ...(hasOfferMap && { [mapping]: {
      kind: "widget", widget: "offer-map", owner: "section", config: { use: "offer-map" }, covers: [mapping], owns: ["answer_maps"],
    } as const }),
  };
}

function buildPendingReasons(hasOfferMap: boolean): EntrySpecPart["pendingReasons"] {
  return hasOfferMap ? {} : { [mapping]: "NEEDS: L3-39 integrator registration of offer-map" };
}
