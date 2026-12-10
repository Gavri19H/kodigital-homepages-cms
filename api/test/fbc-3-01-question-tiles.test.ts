import { afterAll, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode } from "../src/admin/leadgen/inspector/engine";
import { QUESTION_TILES, spec, typeMap } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { componentSeedTemplates } from "../src/admin/leadgen/ui-section-studio";
import { REQUIRED_FIELDS, validateSectionContent, type RequiredSpec } from "../src/public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../src/public/leadgen/components/registry";
import { MEDIA_PENDING_REF } from "../src/public/view-models/media-url";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

it.each([
  ["NumberInputQuestion", "Number"],
  ["EmailInputQuestion", "Email"],
  ["FreeTextQuestion", "Free text"],
  ["CurrencyInputQuestion", "Amount"],
  ["ZIPInputQuestion", "ZIP code"],
  ["DateQuestion", "Date"],
])("adds and opens %s as %s", (type, name) => {
  const entryId = typeMap[type];
  expect(CATALOGUE.find(entry => entry.id === entryId)?.name).toBe(name);
  expect(entryForNode({ type })).toBe(entryId);
  expect(QUESTION_TILES.find(tile => tile.entryId === entryId)).toMatchObject({ defaultType: type, label: name });
});

it("maps every stored question and question group to an owned entry", () => {
  const types = Object.entries(COMPONENT_CATALOG)
    .filter(([, def]) => def.category === "question" || def.category === "question_group")
    .map(([type]) => type);
  // predicate keys (L3-06, contract part-car) route stored nodes, not bare types
  const bareTypes = Object.keys(typeMap).filter(key => !key.includes("?"));
  expect(bareTypes.sort()).toEqual(types.sort());
  for (const type of bareTypes) {
    const entryId = typeMap[type]!;
    expect(spec.entries).toContain(entryId);
    expect(entryForNode({ type })).toBe(entryId);
  }
  expect(typeMap).toMatchObject({
    ButtonAnswerGroup: "part-choice", IconCardAnswerGrid: "part-choice",
    DropdownQuestion: "part-dropdown", SearchableDropdownQuestion: "part-dropdown",
    TwoButtonYesNo: "part-yes-no", NumberRangeQuestion: "part-slider",
  });
});

it("offers each addable entry once with the catalogue name, search terms and order", () => {
  const addable = CATALOGUE.filter(entry => spec.entries.includes(entry.id) && !entry.inside);
  expect(QUESTION_TILES.map(({ entryId, label, find }) => [entryId, label, find]))
    .toEqual(addable.map(({ id, name, find }) => [id, name, find]));
});

it("inserts the vehicle source, tick-box setting and children that distinguish the starter parts", () => {
  const tiles = Object.fromEntries(QUESTION_TILES.map(tile => [tile.entryId, tile]));
  expect(tiles).toMatchObject({
    "part-car": { defaultType: "DropdownQuestion", defaultProps: { choice_source: "vehicle", vehicle_asks: "make" } },
    "part-tick-box": { defaultType: "TwoButtonYesNo", defaultProps: { dyn: { tick_box: { must_tick: true } } } },
    "part-contact": { defaultType: "Stack", childTypes: ["NameFieldsGroup", "EmailInputQuestion", "PhoneInputQuestion"] },
    "part-question-group": { defaultType: "QuestionGrid", childTypes: ["TwoButtonYesNo", "TwoButtonYesNo"] },
  });
});

const seeds = componentSeedTemplates();
const requiredFields: Readonly<Record<string, RequiredSpec>> = REQUIRED_FIELDS;

// makeNode supplies identities and sample answers on insertion (ui-section-studio.ts:6699, 6744).
// All question props in the section below come directly from the tile.
function newPart(type: string, id: string): Record<string, unknown> {
  const part: Record<string, unknown> = { ...seeds[type], type, question_id: id };
  const required = requiredFields[type];
  if (required?.internalField) part.internal_field = "field_" + id;
  if (required?.choices) {
    part.choices = [1, 2].map(n => ({
      label: `Option ${n}`, value: `option_${n}`, analytics_id: `option_${n}`,
      ...(required.choiceIcon && { icon: "★" }),
      ...(required.choiceImage && { imageMediaId: MEDIA_PENDING_REF, image_alt: `Option ${n}` }),
    }));
  }
  return part;
}

it.each(QUESTION_TILES)("accepts the $label tile in a one-part section", ({ defaultType, defaultProps, childTypes }) => {
  const part = newPart(defaultType, "q_tile");
  if (defaultProps) part.props = defaultProps;
  if (childTypes) part.children = childTypes.map((type, index) => newPart(type, "q_child_" + index));
  expect(validateSectionContent({ components: [part] })).toMatchObject({ ok: true, errors: [] });
});
