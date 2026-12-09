import { ADD_PART_TYPES } from "../../studio/add-part";
import { CATALOGUE } from "../catalogue.generated";
import { allControlsOf, std } from "../engine";
import type { Binding, ControlId, LinkBinding, SpecFile } from "../types";
import type { EntrySpecPart } from "./questions/shared";
import { part as choice } from "./questions/part-choice";
import { part as pictureAnswers } from "./questions/part-picture-answers";
import { part as multiSelect } from "./questions/part-multi-select";
import { part as yesNo } from "./questions/part-yes-no";
import { dropdownAnswers, part as dropdown } from "./questions/part-dropdown";
import { part as number } from "./questions/part-number";
import { part as slider } from "./questions/part-slider";
import { part as date } from "./questions/part-date";
import { part as email } from "./questions/part-email";
import { part as phone } from "./questions/part-phone";
import { part as name } from "./questions/part-name";
import { part as address } from "./questions/part-address";
import { part as zip } from "./questions/part-zip";
import { part as freeText } from "./questions/part-free-text";
import { part as amount } from "./questions/part-amount";
import { part as car } from "./questions/part-car";
import { part as tickBox } from "./questions/part-tick-box";
import { part as answersTable } from "./questions/part-answers-table";
import { part as questionGroup } from "./questions/part-question-group";
import { part as contact } from "./questions/part-contact";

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

const questionParts: readonly EntrySpecPart[] = [
  choice, pictureAnswers, multiSelect, yesNo, dropdown, number, slider, date, email, phone, name,
  address, zip, freeText, amount, car, tickBox, answersTable, questionGroup, contact,
];

const fullAnswersTable = { kind: "link", to: "view:part-answers-table", label: "Full answers table ›" } as const;
// The catalogue draws this link below the rows, independently of their editing widget.
export const questionAnswersLinks: Readonly<Partial<Record<ControlId, LinkBinding & { label: string }>>> = {
  "part-choice/content/answers": fullAnswersTable,
  "part-picture-answers/content/answers": fullAnswersTable,
  "part-multi-select/content/answers": fullAnswersTable,
  [dropdownAnswers]: fullAnswersTable,
};

export function assembleQuestionParts(parts: readonly EntrySpecPart[]) {
  const bindings: Record<ControlId, Binding> = {};
  const pendingReasons: Record<ControlId, string> = {};
  const ownedIds = new Set<ControlId>();
  for (const [index, part] of parts.entries()) {
    const expected = entries[index];
    if (part.entry !== expected) {
      throw new Error(`Unexpected question entry "${part.entry}" at index ${index} (expected "${expected ?? "end of list"}").`);
    }
    const ids = new Set(Object.keys(part.pendingReasons));
    for (const [id, binding] of Object.entries(part.bindings)) {
      ids.add(id);
      if (binding.kind === "widget") for (const covered of binding.covers) ids.add(covered);
    }
    for (const id of ids) {
      if (ownedIds.has(id)) throw new Error(`Duplicate question control "${id}" in "${part.entry}".`);
      if (!id.startsWith(part.entry + "/")) throw new Error(`Question control "${id}" belongs outside "${part.entry}".`);
      ownedIds.add(id);
    }
    for (const [type, entry] of Object.entries(part.typeMap)) {
      if (entry !== part.entry) throw new Error(`Question type "${type}" maps to "${entry}" outside "${part.entry}".`);
    }
    Object.assign(bindings, part.bindings);
    Object.assign(pendingReasons, part.pendingReasons);
  }
  if (parts.length < entries.length) throw new Error(`Missing question entry "${entries[parts.length]}".`);

  for (const entry of entries) {
    const id = `${entry}/action/name-in-reports`;
    if (ownedIds.has(id)) continue;
    const reportName = std(entry)[id];
    if (reportName) bindings[id] = reportName;
  }
  return { bindings, pendingReasons };
}

const { bindings, pendingReasons } = assembleQuestionParts(questionParts);
const claimed = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

export const spec: SpecFile = {
  lane: "3",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !claimed.has(id)),
  pendingReasons,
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
  // resolveEntry keeps the first predicate on a tie. The tick-box row precedes the vehicle predicates.
  ...Object.fromEntries(questionParts.filter(part => part !== car).flatMap(part => Object.entries(part.typeMap))),
  ...car.typeMap,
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
