import { CHOICE_UNITS_KEY, L2_KEYS } from "../../../../../public/leadgen/dynamic/l2/shared/types";
import { allControlsOf } from "../../engine";
import { WIDGET_IDS } from "../../widgets";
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

const dateRule = "NEEDS: selected-answer date editor that updates the value_calc carrier through Studio's mode, unit and amount handlers and preserves mixed offers.";
const rowStyle = "NEEDS: selected-answer style editor that preserves selected_marker on sibling style edits (ui-section-studio.ts:15359).";
const media = "NEEDS: selected-answer media picker for native card cells and answer_media items on answer buttons.";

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
    // Both Studio editors key their labelled inputs by saved answer value.
    [secondUnit]: {
      kind: "widget", widget: "units", covers: [secondUnit], owns: [`props.dyn.${CHOICE_UNITS_KEY}`],
    },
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
  return {
    [control("picture-or-icon")]: media,
    [control("btns-6")]: media,
    [control("clears-the-other-answers-multi-select")]: "NEEDS: selected-answer only_this.values toggle restricted to MultiChoiceCardGroup.",
    [control("value-sent-to-each-offer")]: "NEEDS: L3-39 section-owned offer-map cells for the selected saved value.",
    [control("date-rule")]: dateRule,
    [control("how-many")]: dateRule,
    [control("next-screen-after-this-answer")]: "NEEDS: K5a-11/K5a-12 picker that writes the selected answer's destination and go_to mode together.",
    [control("size")]: rowStyle,
    [control("colour")]: rowStyle,
    [control("text-colour")]: rowStyle,
    [control("text")]: rowStyle,
    [control("text-alignment")]: rowStyle,
    [control("picked-look")]: "NEEDS: selected-answer editor for choices.$row.style.selected_marker.",
    [control("btns-7")]: "NEEDS: selected-answer style reset. Studio supplies resets for individual axes.",
    [control("row-tools")]: "NEEDS: selected-answer row tools that include the Studio toolbar's Duplicate alongside Move and Remove.",
    [control("show-which-offer-each-answer-reaches-editor-only")]: "NEEDS: editor-only binding to Studio's offer mapping overlay.",
    ...(!hasOfferMap && { [mapping]: "NEEDS: L3-39 integrator registration of offer-map" }),
    // L9b-08 returns the Auction href for each matching bucket (auction-buckets-handlers.ts:326).
    [control("answers-drive-routing")]: "NEEDS: quote-aware list of read-only Auction links from L9b-08 answer-buckets for the selected field and values.",
  };
}
