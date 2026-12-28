import { liveCalculation, liveText, questionField } from "../../widgets/r6/p03-ids";
import { allControlsOf, std } from "../../engine";
import type { ControlId, ScalarBinding } from "../../types";
import { WIDGET_IDS } from "../../widgets";
import { numberSettings, switchSettings, type EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-number";
const ids = allControlsOf([entry]);

function control(leaf: string): ControlId {
  const matches = ids.filter(id => id.endsWith("/" + leaf));
  if (matches.length !== 1) throw new Error(`Expected one Number control named "${leaf}".`);
  return matches[0]!;
}

function existing(path: string, source: string,
  options: Pick<ScalarBinding, "absentOption" | "valueMap" | "number" | "lock" | "colour"> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

function choices(values: Record<string, string>): NonNullable<ScalarBinding["valueMap"]> {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}

const units = "part-number/content/units/";
const pair = units + "units";
const rows = {
  [units + "custom-pair-first-unit-saved-second-unit-1-first-second"]: '[data-l2="units-custom"]',
  [units + "follow-the-unit-picked-on"]: '[data-l2="units-follow-row"]',
  [units + "start-in"]: '[data-l2="units-start-row"]',
  [units + "countries-that-start-in-the-second-unit"]: '[data-l2="units-countries"]',
};

const labelVisibility = control("question-label-on-the-page");
const requiredWhen = control("must-be-answered-only-when");
const offerMap = control("where-the-answer-goes");
const afterAnswer = control("after-the-answer");
const hasOfferMap = WIDGET_IDS.includes("offer-map");

export const part: EntrySpecPart = {
  entry,
  bindings: {
    [pair]: { kind: "widget", widget: "units", owns: ["props.dyn.units"], covers: [pair, ...Object.keys(rows)], config: { rows } },
    ...std(entry),
    ...numberSettings(control),
    ...switchSettings(control),
    [control("show-live-value-above-the-number-field")]: {
      kind: "scalar", owner: "part", path: "props.dyn.live_value", key: "KFB3-I-28", presence: { on: true },
    },
    [control("live-value-size")]: {
      kind: "scalar", owner: "part", path: "props.dyn.field_appearance.live_value_size", key: "KFB3-I-31",
      number: { min: 8, max: 160, step: 1 }, absentOption: "", pruneEmpty: true,
    },
    [control("live-value-colour")]: {
      kind: "scalar", owner: "part", path: "props.dyn.field_appearance.live_value_colour", key: "KFB3-I-32",
      colour: "theme-role", absentOption: "Theme: Muted text", pruneEmpty: true,
    },
    [control("space-above-live-value")]: {
      kind: "scalar", owner: "part", path: "props.dyn.field_appearance.live_value_above", key: "KFB3-I-33",
      number: { min: 0, max: 320, step: 1 }, absentOption: "", pruneEmpty: true,
    },
    [control("space-below-live-value")]: {
      kind: "scalar", owner: "part", path: "props.dyn.field_appearance.live_value_below", key: "KFB3-I-34",
      number: { min: 0, max: 320, step: 1 }, absentOption: "", pruneEmpty: true,
    },
    [control("kind-of-answer")]: questionField(control("kind-of-answer"), "kind", ["type", "props.format"]),
    [control("icon-in-the-box")]: questionField(control("icon-in-the-box"), "icon", ["props.icon"]),
    [control("shows")]: liveCalculation(control("shows"), "shows"),
    [control("band-from-funnel-values")]: liveCalculation(control("band-from-funnel-values"), "band"),
    [control("line")]: liveText(control("line"), "line"),
    [control("title")]: liveText(control("title"), "title"),
    [control("shows-when")]: {
      kind: "scalar", owner: "part", path: "props.dyn.live_line.live_line_under.shows_when",
      key: "existing:props.dyn.live_line.live_line_under.shows_when (dynamic/l1/inputs.ts)", absentOption: "As soon as the answer is valid",
      valueMap: choices({ "As soon as the answer is valid": "as_soon_as_the_answer_is_valid", "After Continue": "after_continue" }),
    },
    [control("icon")]: questionField(control("icon"), "lineIcon", ["props.dyn.field_appearance.live_line_icon"]),
    [control("values-from-answers")]: {
      kind: "widget", widget: "r6-p03-3", covers: [control("values-from-answers")], owns: ["props.dyn.vars"], config: { groupKey: "vars" },
    },
    [control("underline-weight")]: existing("props.dyn.field_appearance.underline_weight", "r6-p03", {
      number: { min: 1, max: 8, step: 1 }, absentOption: "",
    }),
    [control("underline-colour")]: existing("props.dyn.field_appearance.underline_colour", "r6-p03", {
      colour: "theme-role", absentOption: "Theme",
    }),
    [control("unit-label-position")]: existing("props.dyn.field_appearance.unit_position", "r6-p03", {
      absentOption: "Funnel default", valueMap: choices({ Beside: "beside", Below: "below" }),
    }),
    [control("unit-label-size")]: existing("props.dyn.field_appearance.unit_size", "r6-p03", {
      number: { min: 10, max: 48, step: 1 }, absentOption: "", clears: ["props.dyn.field_appearance.switch_size"],
    }),
    [control("unit-label-colour")]: existing("props.dyn.field_appearance.unit_colour", "r6-p03", {
      colour: "theme-role", absentOption: "Theme",
    }),
    [control("unit-switch")]: {
      kind: "scalar", owner: "part", path: "props.dyn.units.switch_look", key: "K5a-04", absentOption: "Segmented",
      valueMap: choices({ Segmented: "segmented", "Text links": "text_links", Hidden: "hidden" }),
    },
    [control("question-label")]: existing("props.label", "ui-section-studio.ts:3013", { absentOption: "" }),
    [control("placeholder")]: existing("props.placeholder", "ui-section-studio.ts:501", { absentOption: "" }),
    [control("help-line-under-the-box")]: existing("props.helper", "ui-section-studio.ts:501", { absentOption: "" }),
    [control("lowest")]: existing("props.min", "ui-section-studio.ts:10707", { number: {}, absentOption: "" }),
    [control("highest")]: existing("props.max", "ui-section-studio.ts:10707", { number: {}, absentOption: "" }),
    [control("step")]: existing("props.step", "ui-section-studio.ts:10707", { number: {}, absentOption: "" }),
    [control("if-the-answer-is-wrong-say")]: existing("props.error_text", "ui-section-studio.ts:10707", { absentOption: "" }),
    [control("screen-reader-label")]: existing("props.ariaLabel", "components/presets.ts:3730", { absentOption: "" }),

    [control("box-height")]: existing("design_overrides.size.height", "components/content-schema.ts:592", {
      valueMap: choices({ Small: "small", Medium: "medium", Large: "large" }),
    }),
    [control("corners")]: existing("design_overrides.corners", "components/content-schema.ts:561", {
      absentOption: "Funnel default", valueMap: choices({ Square: "sharp", Rounded: "rounded", Pill: "pill" }),
    }),
    [control("border")]: existing("design_overrides.border_color", "components/content-schema.ts:565", {
      absentOption: "Theme", valueMap: choices({ Neutral: "neutral", Brand: "brand", Accent: "accent" }),
    }),
    [control("text-in-the-box")]: {
      kind: "scalar", owner: "part", path: "props.dyn.input_look.text_box", key: "K5b-05",
      // K5b-05 starts new parts at Left. The Number illustration shows a centred example.
      seed: { value: "left" }, absentOption: "Left", valueMap: choices({ Left: "left", Centre: "centre" }),
    },
    // Show clears the group if label was its last field. The group collector preserves siblings.
    [labelVisibility]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "choice_look" },
      owns: ["props.dyn.choice_look"], covers: [labelVisibility],
    },
    [control("icon-colour")]: existing("design_overrides.iconColor", "components/content-schema.ts:200", {
      colour: "theme-role", absentOption: "Theme: Muted text",
    }),
    [control("alignment")]: existing("layout.align", "components/content-schema.ts:747", {
      valueMap: choices({ Left: "start", Centre: "center", Right: "end" }),
    }),
    [control("when-it-sits-in-a-row-with-other-parts")]: { kind: "action", action: "remove-from-row" },
    [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
    // A new Number has no live_line_under. The visitor applies these choices only to an authored line.
    [control("look")]: {
      kind: "scalar", owner: "part", path: "props.dyn.number_look.look", key: "K5b-09",
      valueMap: [
        { option: "Big number", stored: "big" }, { option: "Stepper − 3 +", stored: "stepper" },
        { option: "Underline", stored: "underline", path: "props.dyn.field_appearance.look" },
        { option: "Box", stored: "box", path: "props.dyn.field_appearance.look" },
        { option: "Label above", stored: "label_above", path: "props.dyn.field_appearance.look" },
      ],
      // number_look has only one valid member. Clear its empty group when changing to a boxed field.
      clears: { Underline: ["props.dyn.number_look"], Box: ["props.dyn.number_look"], "Label above": ["props.dyn.number_look"] },
    },
    [control("live-line-look")]: {
      kind: "scalar", owner: "part", key: "K5b-07", path: "props.dyn.live_line.live_line_look",
      valueMap: choices({ Banner: "banner", Card: "card", "Plain text": "plain_text" }),
    },
    [control("when-the-live-line-appears")]: {
      kind: "scalar", owner: "part", key: "K5b-08", path: "props.dyn.live_line.live_line_appears",
      valueMap: choices({ None: "none", "Fade up": "fade_up", "Slide down": "slide_down", "Count up": "count_up" }),
    },

    [control("save-the-answer-as")]: existing("internal_field", "ui-section-studio.ts:10659", {
      absentOption: "", lock: { fields: ["internal_field"], when: "live" },
    }),
    [control("must-be-answered")]: existing("required", "ui-section-studio.ts:10656"),
    [requiredWhen]: {
      kind: "widget", widget: "rules", config: { use: "required-when" },
      owns: ["props.requiredWhen"], covers: [requiredWhen],
    },
    [afterAnswer]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" }, covers: [afterAnswer], owns: ["props.dyn.after_answer"],
    },
    [control("if-it-is-not-answered-say")]: {
      kind: "scalar", owner: "part", key: "K5b-04", path: "props.dyn.messages.if_not_answered", absentOption: "",
    },
    ...(hasOfferMap && { [offerMap]: {
      kind: "widget", widget: "offer-map", owner: "section", config: { use: "offer-map" },
      owns: ["answer_maps"], covers: [offerMap],
    } as const }),
  },
  pendingReasons: mechanismRows("part-number", {
    ...(!hasOfferMap && { [offerMap]: "NEEDS: L3-39 integrator registration of offer-map" }),
  }, "INLINE"),
  // The Number tile in parts-questions.ts supplies the NumberInputQuestion mapping.
  typeMap: {},
};
