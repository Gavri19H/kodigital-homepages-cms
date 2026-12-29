import { exactTextSize } from "../typography";
import { iconColour, questionField } from "../../widgets/r6/p04-ids";
import { VEHICLE_CARD_TYPES, VEHICLE_SOURCE_TYPES } from "../../../../../leadgen/vehicles/props";
import { getFunnelDesign } from "../../../../../public/leadgen/designs/registry";
import { L2_CHOICE_TYPES } from "../../../../../public/leadgen/dynamic/l2/shared/types";
import { allControlsOf, std } from "../../engine";
import type { Binding, ControlId, ScalarBinding } from "../../types";
import { WIDGET_ID as offerMap } from "../../widgets/offer-map";
import { answerCardSettings, vehicleSource, type EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-car";
const ids = allControlsOf([entry]);
function control(suffix: string): ControlId {
  const matches = ids.filter(id => id.endsWith("/" + suffix));
  if (matches.length !== 1) throw new Error(`Expected one car control ending in "${suffix}".`);
  return matches[0]!;
}

function existing(path: string, source: string,
  options: Partial<Omit<ScalarBinding, "kind" | "path" | "key">> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

function choices(values: Record<string, string | number>) {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}

const source = control("answers-come-from");
const vehicle = vehicleSource(entry);
// These are the same two Studio roots and controls used by populateVehicleSource.
// The two Try it pickers only change the preview in that editor.
const vehicleRows = {
  [control("this-question-asks-for")]: "[data-vehicle-asks-group]",
  [control("the-make-comes-from")]: '[data-vehicle-link="make"]',
  [control("the-year-comes-from")]: '[data-vehicle-link="year"]',
  [control("featured-makes-shown-first-required")]: "[data-vehicle-featured-wrap]",
  [control("show-the-newest-years-as-cards")]: "[data-vehicle-year-cards]",
  [control("other-card-label")]: "#lg-vehicle-other-label",
  [control("look-up-a-make")]: "[data-vehicle-lookup]",
  [control("try-it/year")]: "[data-vehicle-lookup-year]",
};

const layout = control("on-phones");
const picked = control("picked-answer-looks");
const marker = questionField(picked, "car-marker", "props.dyn.field_appearance", ["props.selected_marker"]);
const requiredWhen = control("must-be-answered-only-when");
const mapping = control("where-the-answer-goes");
const sendAs = control("send-the-make-to-offers-as");
const after = control("after-an-answer");
// Studio gates columns/gap and answer typography on the question's capabilities
// (ui-section-studio.ts:10308 and :13661). Entry routing supplies the vehicle predicate.
const answerTextTypes = [...L2_CHOICE_TYPES, "TwoButtonYesNo"];
const spacing = getFunnelDesign(null).spacing; // Studio's curatedTokenOptions, ui-section-studio.ts:1849.
const bindings: Record<ControlId, Binding> = {
  ...std(entry),
  ...answerCardSettings(control),
  // The bootstrap is shared with classic funnels. P04 applies forTypes to the newer Studio's binding before selection.
  [picked]: { ...marker, config: { ...marker.config, forTypes: [...VEHICLE_CARD_TYPES] } },
  [control("question-label-on-the-page")]: questionField(control("question-label-on-the-page"), "car-label", "props.dyn.choice_look"),
  [control("show-each-answer-s-small-line-under-its-label")]: questionField(control("show-each-answer-s-small-line-under-its-label"), "car-subtitles",
    "props.dyn.field_appearance", ["props.dyn.choice_look"]),
  [control("icon-colour")]: iconColour(control("icon-colour"), "Theme: Brand"),
  [control("answer-text-colour")]: existing("props.choice_text.text_color_role", "components/content-schema.ts:2831", {
    colour: "theme-role", absentOption: "Theme: Text", clears: ["props.choice_text.text_color_hex"],
    // Card answers store the existing choice_text role (same types as the answer-text rows below); the two dropdowns
    // store theirs in field_appearance.
    forTypes: answerTextTypes,
    typePaths: { DropdownQuestion: "props.dyn.field_appearance.text_colour", SearchableDropdownQuestion: "props.dyn.field_appearance.text_colour" },
  }),
  [source]: { ...vehicle, covers: [source, ...Object.keys(vehicleRows)], config: { ...vehicle.config, rows: vehicleRows } },

  [control("style/look")]: {
    kind: "scalar", owner: "part", path: "props.dyn.choice_look.car_look", key: "K5a-22", seed: "drawn",
    valueMap: choices({ "Logo tiles": "logo_tiles", Buttons: "buttons", Dropdown: "dropdown", "List with circles": "list_circles" }),
  },
  [control("answers-per-row")]: existing("design_overrides.columns", "components/content-schema.ts:2371", {
    valueMap: choices({ "1": 1, "2": 2, "3": 3, "4": 4, "5": 5 }), forTypes: L2_CHOICE_TYPES,
  }),
  // This collector preserves car_look and removes choice_look if its last field is cleared.
  [layout]: { kind: "widget", widget: "dyn-group", config: { groupKey: "choice_look" }, covers: [layout], owns: ["props.dyn.choice_look"] },
  [control("answer-height")]: existing("design_overrides.size.height", "components/content-schema.ts:592", {
    valueMap: choices({ Small: "small", Medium: "medium", Large: "large" }),
  }),
  [control("style/corners")]: existing("design_overrides.corners", "components/content-schema.ts:561", {
    absentOption: "Funnel default", valueMap: choices({ Square: "sharp", Rounded: "rounded", Pill: "pill" }),
  }),
  [control("style/gap-between-answers")]: existing("design_overrides.gridGap", "ui-section-studio.ts:1849", {
    forTypes: L2_CHOICE_TYPES,
    valueMap: choices({ None: "0px", "Extra small": spacing.xs, Small: spacing.sm, Medium: spacing.md, Large: spacing.lg, "Extra large": spacing.xl }),
  }),
  [control("border")]: existing("design_overrides.border_color", "components/content-schema.ts:565", {
    absentOption: "Theme", valueMap: choices({ Neutral: "neutral", Brand: "brand", Accent: "accent" }),
  }),
  [control("picked-answer-colour")]: existing("design_overrides.buttonBackground", "components/presets.ts:1714", {
    colour: "theme-role", absentOption: "Theme: Brand", forTypes: ["ButtonAnswerGroup", "TwoButtonYesNo"], // Studio:10291.
  }),
  [control("answer-text")]: existing("props.choice_text.align", "components/content-schema.ts:839", {
    valueMap: choices({ Left: "left", Centre: "center", Right: "right" }), forTypes: answerTextTypes,
  }),
  [control("answer-text-weight")]: existing("props.choice_text.emphasis", "components/content-schema.ts:830", {
    valueMap: choices({ Regular: "normal", "Semi-bold": "semi_bold", Bold: "strong" }), forTypes: answerTextTypes,
  }),
  [control("exact-answer-text-size")]: exactTextSize("props.choice_text.size_px", answerTextTypes),
  [control("answer-text-size")]: existing("props.choice_text.size", "components/content-schema.ts:846", { absentOption: "Not set", pruneEmpty: true,
    valueMap: choices({ Small: "s", Medium: "m", Large: "l" }), forTypes: answerTextTypes,
  }),
  [control("alignment")]: existing("layout.align", "components/content-schema.ts:2481", {
    valueMap: choices({ Left: "start", Centre: "center", Right: "end" }),
  }),
  [control("when-it-sits-in-a-row-with-other-parts")]: { kind: "action", action: "remove-from-row" },
  [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
  [control("when-an-answer-is-picked")]: {
    kind: "scalar", owner: "part", path: "props.dyn.answer_motion.picked", key: "K5a-08", forTypes: L2_CHOICE_TYPES,
    valueMap: choices({ None: "none", Pop: "pop", "Tick draws in": "tick_draws", Glow: "glow" }), seed: "drawn",
  },

  [control("save-the-answer-as")]: existing("internal_field", "ui-section-studio.ts:10656", {
    absentOption: "", lock: { when: "live", fields: ["internal_field"] },
  }),
  [control("must-be-answered")]: existing("required", "ui-section-studio.ts:10655"),
  [requiredWhen]: { kind: "widget", widget: "rules", config: { use: "required-when" }, covers: [requiredWhen], owns: ["props.requiredWhen"] },
  [control("if-it-is-not-answered-say")]: {
    kind: "scalar", owner: "part", path: "props.dyn.messages.if_not_answered", key: "K5b-04", absentOption: "",
  },
  [mapping]: {
    kind: "widget", widget: offerMap, owner: "section", owns: ["answer_maps"], covers: [mapping, sendAs],
    // Each button already identifies its offer, field and answer key (ui-section-studio.ts:12193–12196).
    // X3: with several mapped offers each Name/ID pair is captioned with its offer (ui-section-studio.ts:20740).
    config: { use: offerMap, rows: { [sendAs]: "[data-quickmap-sendas]" },
      captions: { [sendAs]: { from: "[data-inspector-map-offer]", name: ":scope > span" } } },
  },
  [after]: { kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" }, covers: [after], owns: ["props.dyn.after_answer"] },
  [control("message-look")]: existing("dyn.toast.style", "dynamic/l5/looks.ts:32", {
    owner: "theme", absentOption: "Soft", valueMap: choices({ Soft: "soft", Solid: "solid", Outline: "outline" }),
  }),
  [control("message-after-an-answer/corners")]: existing("dyn.toast.corner", "dynamic/l5/looks.ts:33", {
    owner: "theme", absentOption: "Rounded", valueMap: choices({ Rounded: "rounded", Pill: "pill", Square: "square" }),
  }),
  [control("where-it-shows")]: existing("dyn.toast.place", "dynamic/l5/looks.ts:34", {
    owner: "theme", absentOption: "Under the answers",
    valueMap: choices({ "Under the answers": "inline", "Top of the screen": "top", "Bottom of the screen": "bottom" }),
  }),
  [control("stays-for")]: existing("dyn.popups.toast_seconds", "dynamic/l7/theme-popups.ts:37", {
    owner: "theme", number: { min: 2, max: 10, step: 0.1 },
  }),
  // W3 + P04 (FULL-INT merge): "Question label on the page" is P04's car-label row above (one binding per row).
};

const pendingReasons: Record<ControlId, string> = {};

export const part: EntrySpecPart = {
  entry, bindings, pendingReasons: mechanismRows("part-car", pendingReasons, "INLINE"),
  typeMap: Object.fromEntries(Array.from(VEHICLE_SOURCE_TYPES, type => [`${type}?props.choice_source=vehicle`, entry])),
};
