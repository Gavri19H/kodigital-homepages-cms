import { FORMAT_DEFS, SLIDER_FORMAT_IDS } from "../../../../../public/leadgen/dynamic/l1/formats";
import { allControlsOf, std } from "../../engine";
import type { ScalarBinding } from "../../types";
import { WIDGET_IDS } from "../../widgets/ids";
import type { EntrySpecPart } from "./shared";

const entry = "part-slider";
const ids = allControlsOf([entry]);

function control(leaf: string): string {
  const matches = ids.filter(id => id.endsWith("/" + leaf));
  if (matches.length !== 1) throw new Error(`Expected one Slider control named "${leaf}".`);
  return matches[0]!;
}

function existing(path: string, source: string, options: Pick<ScalarBinding,
  "absentOption" | "valueMap" | "number" | "presence" | "colour" | "lock"> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

const formatOptions = FORMAT_DEFS.filter(format => SLIDER_FORMAT_IDS.includes(format.id))
  .map(({ label, id }) => ({ option: label, stored: id }));
const sliderType = "props.slider_type"; // setSliderType, ui-section-studio.ts:6243
const requiredWhen = control("must-be-answered-only-when");
const afterAnswer = control("after-the-answer");
const offerMap = control("where-the-answer-goes");
const hasOfferMap = WIDGET_IDS.includes("offer-map");

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...std(entry),
    [control("question-label")]: existing("props.label", "ui-section-studio.ts:3013", { absentOption: "" }),
    [control("lowest")]: existing("props.min", "ui-section-studio.ts:10707", { number: {}, absentOption: "" }),
    [control("highest")]: existing("props.max", "ui-section-studio.ts:10707", { number: {}, absentOption: "" }),
    [control("step")]: existing("props.step", "ui-section-studio.ts:10707", { number: {}, absentOption: "" }),
    [control("label-at-the-low-end")]: existing("props.minLabel", "ui-section-studio.ts:474", { absentOption: "" }),
    [control("label-at-the-high-end")]: existing("props.maxLabel", "ui-section-studio.ts:474", { absentOption: "" }),
    [control("show-a-currency-sign-before-the-number")]: existing("props.currency_affix", "ui-section-studio.ts:6255", {
      presence: { on: true },
    }),
    [control("number-format")]: {
      kind: "scalar", owner: "part", key: "K5b-10", path: "props.dyn.slider_look.number_format",
      valueMap: formatOptions, seed: "drawn",
    },
    [control("help-line")]: existing("props.helper", "ui-section-studio.ts:474", { absentOption: "" }),
    [control("style/look")]: {
      kind: "scalar", owner: "part", key: "K5b-14", path: "props.dyn.slider_look.look",
      absentOption: "One handle",
      valueMap: [
        { option: "Ruler", stored: "ruler" },
        { option: "One handle", path: sliderType, stored: "single" },
        { option: "Two handles (range)", path: sliderType, stored: "dual_range" },
        { option: "Stepper − 3 +", path: sliderType, stored: "stepper" },
        { option: "From – To boxes", path: sliderType, stored: "from_to" },
        { option: "Dial", path: sliderType, stored: "radial" },
      ],
    },
    // A new Slider starts with the drawn values. Picking either inherited style on a saved Slider clears its override.
    [control("value-shown")]: {
      kind: "scalar", owner: "part", key: "K5b-11", path: "props.dyn.slider_look.value_shown",
      absentOption: "Big above", seed: { value: "big_above" },
      valueMap: [
        { option: "Big above", stored: "big_above" }, { option: "Bubble over the handle", stored: "bubble_over_handle" },
        { option: "Hidden", stored: "hidden" },
      ],
    },
    [control("track-thickness")]: {
      kind: "scalar", owner: "part", key: "K5b-12", path: "props.dyn.slider_look.track_thickness",
      absentOption: "Medium", seed: { value: "medium" },
      valueMap: [{ option: "Thin", stored: "thin" }, { option: "Medium", stored: "medium" }, { option: "Thick", stored: "thick" }],
    },
    [control("filled-part-of-the-track")]: existing("design_overrides.rangeColor", "components/presets.ts:1331", {
      colour: "theme-role", absentOption: "Theme: Brand",
    }),
    [control("alignment")]: existing("layout.align", "components/content-schema.ts:747", {
      valueMap: [{ option: "Left", stored: "start" }, { option: "Centre", stored: "center" }, { option: "Right", stored: "end" }],
    }),
    [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
    [control("while-dragging")]: {
      kind: "scalar", owner: "part", key: "K5b-13", path: "props.dyn.slider_look.while_dragging",
      absentOption: "None", seed: "drawn",
      valueMap: [
        { option: "None", stored: "none" }, { option: "Number counts", stored: "number_counts" },
        { option: "Handle grows", stored: "handle_grows" },
      ],
    },
    [control("save-the-answer-as")]: existing("internal_field", "ui-section-studio.ts:10659", {
      absentOption: "", lock: { fields: ["internal_field"], when: "live" },
    }),
    [control("must-be-answered")]: existing("required", "ui-section-studio.ts:10656"),
    [requiredWhen]: {
      kind: "widget", widget: "rules", config: { use: "required-when" }, owns: ["props.requiredWhen"], covers: [requiredWhen],
    },
    [control("if-it-is-not-answered-say")]: {
      kind: "scalar", owner: "part", key: "K5b-04", path: "props.dyn.messages.if_not_answered", absentOption: "",
    },
    ...(hasOfferMap && { [offerMap]: {
      kind: "widget", widget: "offer-map", owner: "section", config: { use: "offer-map" }, owns: ["answer_maps"], covers: [offerMap],
    } as const }),
    [afterAnswer]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" }, owns: ["props.dyn.after_answer"], covers: [afterAnswer],
    },
  },
  pendingReasons: {
    [control("starts-at")]: "NEEDS: a Starts at editor that writes props.defaultValue and props.default together as Studio's collectDefaultControl does (ui-section-studio.ts:13693).",
    [control("saved-looks")]: "NEEDS: L1-G3-6 handlers for Apply a saved look and Save this look.",
    [control("handle-and-icon-colour")]: "NEEDS: a part theme-role override that the Slider handle consumes. rangeHandle reads the design's thumbBackground (components/presets.ts:1291).",
    [control("width")]: "NEEDS: the width measured by the canvas for Custom (drag the edge) in design_overrides.size.width.",
    [control("height")]: "NEEDS: the height measured by the canvas for Custom (drag the edge) in design_overrides.size.height.",
    [control("side-by-side-with-the-next-part")]: "NEEDS: the Studio row action that updates adjacent parts together and enforces the three-part limit.",
    ...(!hasOfferMap && { [offerMap]: "NEEDS: L3-39 integrator registration of offer-map" }),
    [control("then-go-to")]: "NEEDS: a K5a-11 screen picker that stores the screen public ID at the wildcard in after_answer.go_to.",
    [control("message-when-the-answer-is-valid")]: "NEEDS: L5a-10 (K5a-20) validation and a message editor that preserves variable spans.",
  },
  // The shared Slider tile maps NumberRangeQuestion to this entry.
  typeMap: {},
};
