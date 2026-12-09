import { VEHICLE_SOURCE_TYPES } from "../../../../leadgen/vehicles/props";
import { L2_KEYS } from "../../../../public/leadgen/dynamic/l2/shared/types";
import { ADD_PART_TYPES } from "../../studio/add-part";
import { CATALOGUE } from "../catalogue.generated";
import { allControlsOf, std } from "../engine";
import type { Binding, ControlId, ScalarBinding, SpecFile, WidgetBinding } from "../types";

const entries = [
  "part-choice",
  "part-picture-answers",
  "part-multi-select",
  "part-yes-no",
  "part-dropdown",
  "part-number",
  "part-slider",
  "part-date",
  "part-email",
  "part-phone",
  "part-name",
  "part-address",
  "part-zip",
  "part-free-text",
  "part-amount",
  "part-car",
  "part-tick-box",
  "part-answers-table",
  "part-question-group",
  "part-contact",
] as const;

function drawnLabel(path: string): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path}`, seed: "drawn" };
}

function vehicleSource(entry: string): WidgetBinding {
  return {
    kind: "widget",
    widget: "vehicle",
    config: { use: "vehicle" },
    covers: [`${entry}/content/answers-come-from`],
    // setChoiceSource parks/restores this whole group (ui-section-studio.ts:11689).
    owns: [
      "props.choice_source", "props.vehicle_asks", "props.vehicle_make_field", "props.vehicle_year_field",
      "props.vehicle_featured_makes", "props.vehicle_year_cards", "props.vehicle_other_label",
    ],
  };
}

const dropdownAnswers = "part-dropdown/content/answers";
const rangeGroup = "part-dropdown/content/fill-answers-from-a-number-range";

// The visitor reads these fields in public/leadgen/components/presets.ts:3590 and :3937–3938.
const bindings: Record<ControlId, Binding> = {
  [dropdownAnswers]: {
    kind: "widget", widget: "answers-table", owns: ["choices"], config: { use: "range" },
    covers: [dropdownAnswers, ...["from", "to", "step", "order"].map(name => `${rangeGroup}/${name}`)],
  },
  "part-answers-table/style/show-saved-values-on-the-preview-editor-only": {
    kind: "widget", widget: "saved-values", covers: ["part-answers-table/style/show-saved-values-on-the-preview-editor-only"], owns: [],
  },
  "part-email/content/question-label": drawnLabel("props.label"),
  "part-phone/content/question-label": drawnLabel("props.label"),
  "part-name/content/first-name/label": drawnLabel("props.firstLabel"),
  "part-name/content/last-name/label": drawnLabel("props.lastLabel"),
  "part-yes-no/style/look": {
    kind: "scalar", owner: "part", path: "props.dyn.choice_look.look", key: "K5a-13",
    // renderTwoButtonYesNo uses the theme's two columns by default (presets.ts:1870).
    absentOption: "Side by side",
    valueMap: [
      { option: "Side by side", stored: "side_by_side" },
      { option: "Stacked", stored: "stacked" },
      { option: "Big cards", stored: "big_cards" },
      { option: "Pills", stored: "pills" },
    ],
    seed: "drawn",
  },
  "part-choice/content/answers-come-from": vehicleSource("part-choice"),
  "part-picture-answers/content/answers-come-from": vehicleSource("part-picture-answers"),
  "part-dropdown/content/answers-come-from": vehicleSource("part-dropdown"),
  "part-car/content/answers-come-from": vehicleSource("part-car"),
};

const pendingReportNames = {
  "part-car/action/name-in-reports": "Bound with the car part once conformance can build a valid car sample without the live copy (Vehicle database needs “This question asks for”; lane 1 conformance).",
  "part-tick-box/action/name-in-reports": "Bound when a stored tick box opens this panel (tick-box routing, L3-16).",
  "part-contact/action/name-in-reports": "Bound when a stored Contact group opens this panel (Contact routing, lane 1 L1-G3-9).",
};
for (const entry of entries) {
  const id = `${entry}/action/name-in-reports`;
  if (Object.hasOwn(pendingReportNames, id)) continue;
  const reportName = std(entry)[id];
  if (reportName) bindings[id] = reportName;
}

const claimed = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

const vehiclePendingReason = "Set in the car database editor under “Answers come from” until covered rows can drive a Studio editor (lane 1).";

export const spec: SpecFile = {
  lane: "3",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !claimed.has(id)),
  pendingReasons: {
    ...pendingReportNames,
    "part-choice/style/look": "Picking Buttons, Tall cards or Icon cards needs a part type switch in the same picture picker as the saved answer looks (lane 1).",
    "part-multi-select/style/look": "The picture picker needs to switch part types, save answer looks and share the column count with Answers per row (lane 1).",
    "part-car/content/this-question-asks-for": vehiclePendingReason,
    "part-car/content/the-make-comes-from": vehiclePendingReason,
    "part-car/content/the-year-comes-from": vehiclePendingReason,
    "part-car/content/featured-makes-shown-first-required": vehiclePendingReason,
    "part-car/content/show-the-newest-years-as-cards": vehiclePendingReason,
    "part-car/content/other-card-label": vehiclePendingReason,
    "part-car/content/try-it/look-up-a-make": vehiclePendingReason,
    "part-car/content/try-it/year": vehiclePendingReason,
  },
};

interface QuestionTile {
  entryId: string;
  label: string;
  find: string;
  defaultType: string;
  defaultProps?: Record<string, unknown>;
  childTypes?: readonly string[];
}

type TileDefaults = Pick<QuestionTile, "defaultType" | "defaultProps" | "childTypes">;

const tilesWithOwnType = {
  "part-choice": { defaultType: "ButtonAnswerGroup", defaultProps: ADD_PART_TYPES["part-choice"]!.defaultProps },
  "part-picture-answers": { defaultType: "ImageCardAnswerGrid" },
  "part-multi-select": { defaultType: "MultiChoiceCardGroup", defaultProps: ADD_PART_TYPES["part-multi-select"]!.defaultProps },
  "part-yes-no": { defaultType: "TwoButtonYesNo" },
  "part-dropdown": { defaultType: "DropdownQuestion" },
  "part-number": { defaultType: "NumberInputQuestion" },
  // makeNode supplies these range bounds in ui-section-studio.ts:6766.
  "part-slider": { defaultType: "NumberRangeQuestion", defaultProps: { min: 0, max: 100 } },
  "part-date": { defaultType: "DateQuestion" },
  "part-email": { defaultType: "EmailInputQuestion" },
  "part-phone": { defaultType: "PhoneInputQuestion" },
  "part-name": { defaultType: "NameFieldsGroup" },
  "part-address": { defaultType: "AddressAutocompleteQuestion" },
  "part-zip": { defaultType: "ZIPInputQuestion" },
  "part-free-text": { defaultType: "FreeTextQuestion" },
  "part-amount": { defaultType: "CurrencyInputQuestion" },
  // insertQuestionsOnOneScreen seeds the pair in ui-section-studio.ts:16859.
  "part-question-group": { defaultType: "QuestionGrid", childTypes: ["TwoButtonYesNo", "TwoButtonYesNo"] },
} satisfies Partial<Record<(typeof entries)[number], TileDefaults>>;

export const typeMap: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(tilesWithOwnType).map(([entryId, tile]) => [tile.defaultType, entryId])),
  IconCardAnswerGrid: "part-choice",
  SearchableDropdownQuestion: "part-dropdown",
  [`TwoButtonYesNo?props.dyn.${L2_KEYS.tickBox}`]: "part-tick-box",
  ...Object.fromEntries(Array.from(VEHICLE_SOURCE_TYPES, type => [`${type}?props.choice_source=vehicle`, "part-car"])),
};

// These tiles share a stored type with another part.
const tileDefaults: Readonly<Record<string, TileDefaults>> = {
  ...tilesWithOwnType,
  "part-car": { defaultType: "DropdownQuestion", defaultProps: { choice_source: "vehicle", vehicle_asks: "make" } },
  "part-tick-box": { defaultType: "TwoButtonYesNo", defaultProps: ADD_PART_TYPES["part-tick-box"]!.defaultProps },
  "part-contact": { defaultType: "Stack", childTypes: ["NameFieldsGroup", "EmailInputQuestion", "PhoneInputQuestion"] },
};

export const QUESTION_TILES: readonly QuestionTile[] = CATALOGUE.flatMap(({ id, name, find, inside }) => {
  const defaults = tileDefaults[id];
  return defaults && !inside ? [{ entryId: id, label: name, find, ...defaults }] : [];
});
