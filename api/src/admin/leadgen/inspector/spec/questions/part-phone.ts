import { fieldInk, fieldLook, questionField } from "../../widgets/r6/p03-ids";
import { allControlsOf, std } from "../../engine";
import type { ControlId, ScalarBinding, ValueMapEntry } from "../../types";
import { WIDGET_IDS } from "../../widgets/ids";
import { drawnLabel, type EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-phone";
const ids = allControlsOf([entry]);

function control(leaf: string): ControlId {
  const matches = ids.filter(id => id.endsWith("/" + leaf));
  if (matches.length !== 1) throw new Error(`Expected one Phone control named "${leaf}".`);
  return matches[0]!;
}

function existing(
  path: string, source: string, options: Pick<ScalarBinding, "absentOption" | "valueMap" | "lock"> = {},
): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

function choices(values: Record<string, string>): ValueMapEntry[] {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}

const labelOnPage = control("question-label-on-the-page");
const requiredWhen = control("must-be-answered-only-when");
const mapping = control("where-the-answer-goes");
const hasOfferMap = WIDGET_IDS.includes("offer-map");
const afterAnswer = control("after-the-answer");

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...std(entry),
    [control("kind-of-answer")]: questionField(control("kind-of-answer"), "kind", ["type", "props.format"]),
    [control("icon-in-the-box")]: questionField(control("icon-in-the-box"), "icon", ["props.icon"]),
    [control("typing-pattern")]: {
      ...questionField(control("typing-pattern"), "phone", ["props.phone_format", "props.error_text"]),
      covers: [control("typing-pattern"), control("custom-pattern"), control("if-the-answer-is-wrong-say")],
    },
    [control("starts-in")]: {
      kind: "scalar", owner: "part", key: "existing:props.dyn.phone_country.country.starts_in (dynamic/l1/inputs.ts)",
      path: "props.dyn.phone_country.country.starts_in", absentOption: "The visitor’s country",
      valueMap: choices({ "United States": "united_states", "The visitor’s country": "visitors_country" }),
    },
    // The picker saves with its country list (the phone_country validator refuses Flag and code without one).
    [control("countries-offered")]: {
      ...questionField(control("countries-offered"), "countries",
        ["props.dyn.phone_country.country.countries_offered", "props.dyn.phone_country.country.picker"]),
      covers: [control("countries-offered"), control("country-picker")],
    },
    [control("look")]: fieldLook,
    [control("icon-colour")]: fieldInk("Theme: Muted text"),
    [control("question-label")]: {
      ...drawnLabel("props.label"), key: "existing:props.label (ui-section-studio.ts:3013)", absentOption: "",
    },
    [control("placeholder")]: existing("props.placeholder", "ui-section-studio.ts:504", { absentOption: "" }),
    [control("help-line-under-the-box")]: existing("props.helper", "ui-section-studio.ts:504", { absentOption: "" }),
    [control("personal-data-store-it-scrambled-hashed")]: existing("props.pii", "ui-section-studio.ts:3026"),
    [control("saved-looks")]: { kind: "action", action: "look-apply" },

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
      // Left is the stored start for a new part. Picking Left on an existing part clears its override.
      seed: { value: "left" }, absentOption: "Left", valueMap: choices({ Left: "left", Centre: "centre" }),
    },
    [labelOnPage]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "choice_look" },
      covers: [labelOnPage], owns: ["props.dyn.choice_look"],
    },
    [control("alignment")]: existing("layout.align", "components/content-schema.ts:747", {
      valueMap: choices({ Left: "start", Centre: "center", Right: "end" }),
    }),
    [control("when-it-sits-in-a-row-with-other-parts")]: { kind: "action", action: "remove-from-row" },
    [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },

    [control("save-the-answer-as")]: existing("internal_field", "ui-section-studio.ts:10659", {
      absentOption: "", lock: { fields: ["internal_field"], when: "live" },
    }),
    [control("must-be-answered")]: existing("required", "ui-section-studio.ts:10656"),
    [requiredWhen]: {
      kind: "widget", widget: "rules", config: { use: "required-when" }, covers: [requiredWhen], owns: ["props.requiredWhen"],
    },
    [control("if-it-is-not-answered-say")]: {
      kind: "scalar", owner: "part", path: "props.dyn.messages.if_not_answered", key: "K5b-04", absentOption: "",
    },
    ...(hasOfferMap && { [mapping]: {
      kind: "widget", widget: "offer-map", owner: "section", config: { use: "offer-map" }, covers: [mapping], owns: ["answer_maps"],
    } as const }),
    [afterAnswer]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" },
      covers: [afterAnswer], owns: ["props.dyn.after_answer"],
    },
  },
  pendingReasons: mechanismRows("part-phone", {
    ...(!hasOfferMap && { [mapping]: "NEEDS: L3-39 integrator registration of offer-map" }),
  }, "INLINE"),
  // The Phone tile already maps PhoneInputQuestion to this entry.
  typeMap: {},
};
