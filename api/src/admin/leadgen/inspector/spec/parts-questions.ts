import { L2_KEYS } from "../../../../public/leadgen/dynamic/l2/shared/types";
import { CATALOGUE } from "../catalogue.generated";
import { allControlsOf } from "../engine";
import type { ScalarBinding, SpecFile } from "../types";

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

// The visitor reads these fields in public/leadgen/components/presets.ts:3590 and :3937–3938.
const bindings = {
  "part-email/content/question-label": drawnLabel("props.label"),
  "part-phone/content/question-label": drawnLabel("props.label"),
  "part-name/content/first-name/label": drawnLabel("props.firstLabel"),
  "part-name/content/last-name/label": drawnLabel("props.lastLabel"),
};

export const spec: SpecFile = {
  lane: "3",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !Object.hasOwn(bindings, id)),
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
  "part-choice": { defaultType: "ButtonAnswerGroup" },
  "part-picture-answers": { defaultType: "ImageCardAnswerGrid" },
  "part-multi-select": { defaultType: "MultiChoiceCardGroup" },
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
};

// These tiles share a stored type with another part. Identifying them after
// insertion needs the vehicle source, tick-box setting or Contact children (L1-G3-9).
const tileDefaults: Readonly<Record<string, TileDefaults>> = {
  ...tilesWithOwnType,
  "part-car": { defaultType: "DropdownQuestion", defaultProps: { choice_source: "vehicle", vehicle_asks: "make" } },
  "part-tick-box": { defaultType: "TwoButtonYesNo", defaultProps: { dyn: { [L2_KEYS.tickBox]: { must_tick: true } } } },
  "part-contact": { defaultType: "Stack", childTypes: ["NameFieldsGroup", "EmailInputQuestion", "PhoneInputQuestion"] },
};

export const QUESTION_TILES: readonly QuestionTile[] = CATALOGUE.flatMap(({ id, name, find, inside }) => {
  const defaults = tileDefaults[id];
  return defaults && !inside ? [{ entryId: id, label: name, find, ...defaults }] : [];
});
