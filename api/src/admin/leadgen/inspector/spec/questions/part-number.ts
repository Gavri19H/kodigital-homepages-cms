import { allControlsOf, std } from "../../engine";
import type { ControlId, ScalarBinding } from "../../types";
import { WIDGET_IDS } from "../../widgets";
import type { EntrySpecPart } from "./shared";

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
const liveLine = "NEEDS: L5b-22 (K5b-06) and L1-G3-15 live-line editor for the picked calculation, band and text spans.";

export const part: EntrySpecPart = {
  entry,
  bindings: {
    [pair]: { kind: "widget", widget: "units", owns: ["props.dyn.units"], covers: [pair, ...Object.keys(rows)], config: { rows } },
    ...std(entry),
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
    // WC-3. K5b-09 (dynamic/l2/units.ts:96 accepts big and stepper on Number). Box and Label above have no storage yet.
    [control("look")]: {
      kind: "scalar", owner: "part", path: "props.dyn.number_look.look", key: "K5b-09",
      valueMap: choices({ "Big number": "big", "Stepper − 3 +": "stepper" }), unavailable: ["Box", "Label above"],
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
  pendingReasons: {
    [control("kind-of-answer")]: "NEEDS: L1-G3-10 support for the Studio format choices on a catalogue select with no options.",
    [control("shows")]: liveLine,
    [control("title")]: liveLine,
    [control("line")]: liveLine,
    [control("band-from-funnel-values")]: liveLine,
    [control("shows-when")]: liveLine,
    [control("icon")]: liveLine,
    [control("icon-in-the-box")]: "NEEDS: the Studio leading-icon picker for props.icon. The catalogue select has no icon options.",
    [control("values-from-answers")]: "NEEDS: L3-09 lossless span edits. Editing a format can clear another span's saved as_is format and discard unreferenced spans (studio-vars.ts:519,550).",
    [control("saved-looks")]: "NEEDS: L1-G3-6 actions for applying and saving a part look.",
    [control("unit-switch")]: "NEEDS: L3-43",
    [control("width")]: "NEEDS: canvas width picker for the measured custom_px value of Custom (drag the edge).",
    [control("height")]: "NEEDS: canvas height picker for the measured custom_px value of Custom (drag the edge).",
    [control("side-by-side-with-the-next-part")]: "NEEDS: Studio row placement that groups adjacent parts and enforces the three-part limit.",
    [control("when-the-answer-is-wrong")]: "NEEDS: L5a-07 (K5a-10) Number wrong-answer motion validator and projection.",
    ...(!hasOfferMap && { [offerMap]: "NEEDS: L3-39 integrator registration of offer-map" }),
    [control("then-go-to")]: "NEEDS: L1-G3-11 screen picker for the wildcard destination in K5a-11.",
    [control("message-when-the-answer-is-valid")]: "NEEDS: L5a-10 (K5a-20) and L1-G3-15 editor for the message and its variable spans.",
  },
  // The Number tile in parts-questions.ts supplies the NumberInputQuestion mapping.
  typeMap: {},
};
