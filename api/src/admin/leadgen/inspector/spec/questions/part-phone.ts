import { allControlsOf, std } from "../../engine";
import type { ControlId, ScalarBinding, ValueMapEntry } from "../../types";
import { WIDGET_IDS } from "../../widgets/ids";
import { drawnLabel, type EntrySpecPart } from "./shared";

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
const phoneFormat = "NEEDS: lossless phone-format collect: a message-only edit must keep a stored preset (e164_intl, il, nanp) or custom regex (collectPhoneFormat, ui-section-studio.ts:12694); conductor fix task";
const country = "NEEDS: K5b-22 Phone validator and country fields";

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...std(entry),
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
  pendingReasons: {
    [control("kind-of-answer")]: "NEEDS: L1-G3-10 support for the Studio's eight type-swap choices on a catalogue select with no option list.",
    [control("icon-in-the-box")]: "NEEDS: Studio leading-icon picker for props.icon. The catalogue select has no icon options.",
    [control("if-the-answer-is-wrong-say")]: phoneFormat,
    [control("typing-pattern")]: phoneFormat,
    [control("custom-pattern")]: phoneFormat,
    [control("country-picker")]: country,
    [control("starts-in")]: country,
    [control("countries-offered")]: country,

    [control("look")]: "NEEDS: a stored Phone look for Label above, Label inside, Box only and Underline.",
    [control("style/width")]: "NEEDS: canvas width picker for the measured design_overrides.size.width.custom_px.",
    [control("icon-colour")]: "NEEDS: a theme colour the Phone leading icon reads. Studio limits design_overrides.iconColor to card grids.",
    [control("more-style/height")]: "NEEDS: canvas height picker for the measured design_overrides.size.height.custom_px.",
    [control("side-by-side-with-the-next-part")]: "NEEDS: Studio row placement on both adjacent parts with its three-part limit.",

    [control("when-the-answer-is-valid")]: "NEEDS: K5a-21 Phone visitor projection",
    [control("when-the-answer-is-wrong")]: "NEEDS: K5a-10 Phone visitor projection",
    ...(!hasOfferMap && { [mapping]: "NEEDS: L3-39 integrator registration of offer-map" }),
    [control("then-go-to")]: "NEEDS: L1-G3-11 destination picker",
    [control("message-when-the-answer-is-valid")]: "NEEDS: K5a-20 Phone visitor projection",
  },
  // The Phone tile already maps PhoneInputQuestion to this entry.
  typeMap: {},
};
