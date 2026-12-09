import { VEHICLE_SOURCE_TYPES } from "../../../../leadgen/vehicles/props";
import { getFunnelDesign } from "../../../../public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../../../../public/leadgen/dynamic";
import { L2_KEYS } from "../../../../public/leadgen/dynamic/l2/shared/types";
import { dynOptionGroups } from "../../../../public/leadgen/dynamic/registry";
import { ADD_PART_TYPES } from "../../studio/add-part";
import { CATALOGUE } from "../catalogue.generated";
import { allControlsOf, std } from "../engine";
import type { Binding, ControlId, LinkBinding, ScalarBinding, SpecFile, WidgetBinding } from "../types";
import { WIDGET_ID as offerMapWidget } from "../widgets/offer-map";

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
const answerLayout = choiceId("on-phones");
const requiredWhen = choiceId("must-be-answered-only-when");
const offerMap = choiceId("where-the-answer-goes");
const afterAnswer = choiceId("after-an-answer");
const spacing = getFunnelDesign(null).spacing; // The Studio's curatedTokenOptions (ui-section-studio.ts:1849).

const choiceBindings: Record<ControlId, Binding> = {
  ...std("part-choice"),
  [answers]: {
    kind: "widget", widget: "answers-table", covers: [answers], owns: ["choices"], config: { use: "answers" },
  },
  [otherList]: {
    kind: "widget", widget: "answers-table", owns: ["props.other"], covers: [otherList, otherLabel],
    config: { use: "other", rows: { [otherLabel]: "[data-other-label]" } },
  },
  [choiceId("help-line-under-the-answers")]: choiceField("props.helper", "ui-section-studio.ts:474–476", { absentOption: "" }),
  // An inherited order remains absent; an explicit As listed is valid even on a previously shuffled question.
  [choiceId("answer-order")]: choiceField("props.dyn.answer_order.order", "K5a-01", {
    valueMap: choices({ "As listed": "as_listed", "Shuffled for each visitor": "shuffled" }), seed: "drawn",
  }),
  [values]: { kind: "widget", widget: "values", covers: [values], owns: ["props.dyn.vars"] },
  [choiceId("advanced/saved-looks")]: { kind: "action", action: "look-apply" },
  [choiceId("answers-per-row")]: choiceField("design_overrides.columns", "components/presets.ts:1774", {
    valueMap: choices({ "1": 1, "2": 2, "3": 3, "4": 4, "5": 5 }),
  }),
  // Clearing the last setting must remove choice_look. Its validator refuses a saved empty group.
  [answerLayout]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "choice_look" }, owns: ["props.dyn.choice_look"],
    covers: [answerLayout],
  },
  [choiceId("answer-height")]: choiceField("design_overrides.size.height", "components/content-schema.ts:592", {
    valueMap: choices({ Small: "small", Medium: "medium", Large: "large" }),
  }),
  [choiceId("style/corners")]: choiceField("design_overrides.corners", "components/content-schema.ts:561", {
    absentOption: "Funnel default", valueMap: choices({ Square: "sharp", Rounded: "rounded", Pill: "pill" }),
  }),
  [choiceId("style/gap-between-answers")]: choiceField("design_overrides.gridGap", "ui-section-studio.ts:1849", {
    valueMap: choices({ "Extra small": spacing.xs, Small: spacing.sm, Medium: spacing.md, Large: spacing.lg, "Extra large": spacing.xl }),
  }),
  [choiceId("style/border")]: choiceField("design_overrides.border_color", "components/content-schema.ts:565", {
    absentOption: "Theme", valueMap: choices({ Neutral: "neutral", Brand: "brand", Accent: "accent" }),
  }),
  [choiceId("picked-answer-colour")]: choiceField("design_overrides.buttonBackground", "components/presets.ts:1714", {
    colour: "theme-role", absentOption: "Theme: Brand", forTypes: ["ButtonAnswerGroup"],
  }),
  [choiceId("answer-text")]: choiceField("props.choice_text.align", "components/content-schema.ts:839", {
    valueMap: choices({ Left: "left", Centre: "center", Right: "right" }),
  }),
  [choiceId("answer-text-weight")]: choiceField("props.choice_text.emphasis", "components/content-schema.ts:831", {
    valueMap: choices({ Regular: "normal", Bold: "strong" }),
  }),
  [choiceId("answer-text-size")]: choiceField("props.choice_text.size", "components/content-schema.ts:846", {
    valueMap: choices({ Small: "s", Medium: "m", Large: "l" }),
  }),
  [choiceId("more-style/icon-colour")]: choiceField("design_overrides.iconColor", "components/presets.ts:1958", {
    colour: "theme-role", absentOption: "Theme: Brand", forTypes: ["IconCardAnswerGrid"],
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
  [offerMap]: {
    kind: "widget", widget: offerMapWidget, owner: "section", covers: [offerMap], owns: ["answer_maps"], config: { use: offerMapWidget },
  },
  // The mode, delay, pop-up and answer-specific messages are collected together. Some modes require a companion field.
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

const mediaReason = "Needs a widget over the answer_media group. A first edit needs both place and size, and answer buttons also need a media item.";
const revealReason = "On Choice, switching to All together must remove the reveal and its gap together. A single field leaves an invalid limit group, and the current Limits editor also offers container-only settings.";
const unitsReason = "The Choice units editor must preserve saved labels for retired answers, inactive custom units and an absent country list when editing another field (L3-10 follow-up).";
const layoutRowReason = "Available inside On phones. A dedicated catalogue row needs the dynamic group adapter to forward edits to the corresponding choice_look input.";
const afterAnswerRowReason = "Available inside After an answer. A dedicated catalogue row needs the dynamic group adapter to forward edits to the corresponding after_answer input.";
const choicePendingReasons: Record<ControlId, string> = {
  [otherToggle]: "Use the checkbox inside Other list. Its Studio change handler creates the required first answer; the separate toggle needs to run that handler on enable.",
  [choiceId("keep-only-this-answer-answers-and-other-last-when-shuffled")]: "A missing keep_special_last means On. This toggle needs support for default-on booleans without catalogue option labels (K5a-02).",
  [choiceId("pre-picked-answer")]: "The picker must list this question’s answers and clear the legacy default on edit. The answers-table widget needs a use for the Studio’s choice default control.",
  [choiceId("units-for-these-answers/units")]: unitsReason,
  [choiceId("custom-pair-first-unit-saved-second-unit")]: unitsReason,
  [choiceId("follow-the-unit-picked-on")]: unitsReason,
  [choiceId("units-for-these-answers/start-in")]: unitsReason,
  [choiceId("countries-that-start-in-the-second-unit")]: unitsReason,
  [choiceId("style/look")]: "Picking Buttons, Tall cards or Icon cards needs a part type switch in the same picture picker as the saved answer looks (lane 1).",
  [choiceId("style/width")]: "Custom width needs the measured width from the canvas drag. It has no fixed chip value.",
  [choiceId("picked-answer-looks")]: "The part stores a wash or a mark. Outline is a theme setting and has no picked-answer override.",
  [choiceId("pictures-and-icons-on-the-answers/place")]: mediaReason,
  [choiceId("pictures-and-icons-on-the-answers/size")]: mediaReason,
  [choiceId("picture-reaches-the-card-edge")]: mediaReason,
  [choiceId("picture-fit")]: "The visitor reads props.image_fit on native picture grids. Neither Choice type uses it for answer media.",
  [choiceId("answer-text-colour")]: "A role selection must replace any existing props.choice_text.text_color_hex. The section validator rejects a role and a hex together.",
  [choiceId("question-label-on-the-page")]: layoutRowReason,
  [choiceId("show-each-answer-s-small-line-under-its-label")]: layoutRowReason,
  [choiceId("more-style/height")]: "Custom height needs its measured pixel value. It has no fixed chip value.",
  [choiceId("side-by-side-with-the-next-part")]: "Pairing writes a shared row ID on adjacent parts and checks the three-part limit. It needs the Studio’s placement action.",
  [choiceId("answers-come-in")]: revealReason,
  [choiceId("animation/gap-between-answers")]: revealReason,
  [choiceId("wait-before-moving-on")]: afterAnswerRowReason,
  [choiceId("pop-up-to-open")]: afterAnswerRowReason,
  [choiceId("only-after-these-answers")]: afterAnswerRowReason,
  [choiceId("message-per-answer")]: afterAnswerRowReason,
  [choiceId("next-screen-per-answer")]: "The After an answer editor offers Go to a screen. It needs a destination picker for each of this question’s saved answer values.",
};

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
const switchReason = "L5a-06b must validate and project this units switch setting on both Choice types. Their unit pairs currently use choice_units.";
bindChoiceEnum(choiceId("switch-sits"), choiceField("props.dyn.units.switch_place", "K5a-03", {
  valueMap: choices({ "Above the answers": "above_answers", "Under the headline": "under_headline" }), seed: "drawn",
}), switchReason);
bindChoiceEnum(choiceId("unit-switch-on-the-page"), choiceField("props.dyn.units.switch_look", "K5a-04", {
  valueMap: choices({ Hidden: "hidden", Segmented: "segmented", "Text links": "text_links" }),
}), switchReason);
bindChoiceEnum(choiceId("when-an-answer-is-picked"), choiceField("props.dyn.answer_motion.picked", "K5a-08", {
  valueMap: choices({ None: "none", Pop: "pop", "Tick draws in": "tick_draws", Glow: "glow" }), seed: "drawn",
}), "L5a-06a must validate and project the picked motion on Choice.");
bindChoiceEnum(choiceId("when-the-answer-is-wrong"), choiceField("props.dyn.answer_motion.wrong", "K5a-10", {
  valueMap: choices({ None: "none", Shake: "shake" }), seed: "drawn",
}), "L5a-07 must validate and project the wrong-answer motion on Choice.");

const dropdownAnswers = "part-dropdown/content/answers";
const rangeGroup = "part-dropdown/content/fill-answers-from-a-number-range";

const fullAnswersTable = { kind: "link", to: "view:part-answers-table", label: "Full answers table ›" } as const;
// The catalogue draws this link below the rows, independently of their editing widget.
export const questionAnswersLinks: Readonly<Partial<Record<ControlId, LinkBinding & { label: string }>>> = {
  "part-choice/content/answers": fullAnswersTable,
  "part-picture-answers/content/answers": fullAnswersTable,
  "part-multi-select/content/answers": fullAnswersTable,
  [dropdownAnswers]: fullAnswersTable,
};

// The visitor reads these fields in public/leadgen/components/presets.ts:3590 and :3937–3938.
const bindings: Record<ControlId, Binding> = {
  ...choiceBindings,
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
  if (entry === "part-choice") continue; // The Choice spec already includes the full std() group.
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
    ...choicePendingReasons,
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
