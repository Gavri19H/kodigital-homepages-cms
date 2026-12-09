import { allControlsOf, std } from "../../engine";
import type { Binding, ControlId, ScalarBinding } from "../../types";
import { WIDGET_ID as offerMapWidget } from "../../widgets/offer-map";
import type { EntrySpecPart } from "./shared";

const entry = "part-amount";
const controls = allControlsOf([entry]);

function control(leaf: string): ControlId {
  const matches = controls.filter(id => id.endsWith("/" + leaf));
  if (matches.length !== 1) throw new Error(`Expected one Amount control named "${leaf}".`);
  return matches[0]!;
}

function existing(path: string, source: string, options: Pick<ScalarBinding, "absentOption" | "valueMap" | "lock"> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

const labelVisibility = control("question-label-on-the-page");
const requiredWhen = control("must-be-answered-only-when");
const offerMap = control("where-the-answer-goes");
const afterAnswer = control("after-the-answer");

const bindings: Record<ControlId, Binding> = {
  ...std(entry),
  [control("question-label")]: existing("props.label", "ui-section-studio.ts:3012", { absentOption: "" }),
  [control("placeholder")]: existing("props.placeholder", "ui-section-studio.ts:501", { absentOption: "" }),
  [control("help-line-under-the-box")]: existing("props.helper", "ui-section-studio.ts:501", { absentOption: "" }),
  [control("if-the-answer-is-wrong-say")]: existing("props.error_text", "ui-section-studio.ts:3120", { absentOption: "" }),
  [control("show-thousands-separators-while-typing")]: {
    kind: "scalar", owner: "part", path: "props.dyn.input_look.format", key: "K5b-30",
    absentOption: "No", valueMap: [{ option: "Yes", stored: "thousands" }], seed: "drawn",
  },
  [control("box-height")]: existing("design_overrides.size.height", "components/content-schema.ts:592", {
    valueMap: [
      { option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }, { option: "Large", stored: "large" },
    ],
  }),
  [control("corners")]: existing("design_overrides.corners", "components/content-schema.ts:561", {
    absentOption: "Funnel default", valueMap: [
      { option: "Square", stored: "sharp" }, { option: "Rounded", stored: "rounded" }, { option: "Pill", stored: "pill" },
    ],
  }),
  [control("border")]: existing("design_overrides.border_color", "components/content-schema.ts:565", {
    absentOption: "Theme", valueMap: [
      { option: "Neutral", stored: "neutral" }, { option: "Brand", stored: "brand" }, { option: "Accent", stored: "accent" },
    ],
  }),
  [control("text-in-the-box")]: {
    kind: "scalar", owner: "part", path: "props.dyn.input_look.text_box", key: "K5b-05",
    // A new Amount stores the drawn Left. Picking Left on a saved part clears its override.
    absentOption: "Left", valueMap: [{ option: "Left", stored: "left" }, { option: "Centre", stored: "centre" }], seed: { value: "left" },
  },
  // The Studio collector removes the group on Show when label was its last field.
  [labelVisibility]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "choice_look" },
    covers: [labelVisibility], owns: ["props.dyn.choice_look"],
  },
  [control("alignment")]: existing("layout.align", "components/content-schema.ts:747", {
    valueMap: [
      { option: "Left", stored: "start" }, { option: "Centre", stored: "center" }, { option: "Right", stored: "end" },
    ],
  }),
  [control("when-it-sits-in-a-row-with-other-parts")]: { kind: "action", action: "remove-from-row" },
  [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
  [control("save-the-answer-as")]: existing("internal_field", "ui-section-studio.ts:10658", {
    absentOption: "", lock: { fields: ["internal_field"], when: "live" },
  }),
  [control("must-be-answered")]: existing("required", "ui-section-studio.ts:10655"),
  [requiredWhen]: {
    kind: "widget", widget: "rules", config: { use: "required-when" }, covers: [requiredWhen], owns: ["props.requiredWhen"],
  },
  [control("if-it-is-not-answered-say")]: {
    kind: "scalar", owner: "part", path: "props.dyn.messages.if_not_answered", key: "K5b-04", absentOption: "",
  },
  [offerMap]: {
    kind: "widget", widget: offerMapWidget, owner: "section", config: { use: offerMapWidget }, covers: [offerMap], owns: ["answer_maps"],
  },
  // dynamic/l2/after-answer.ts:313–318 clears the destination on Wait and retains independent message settings.
  [afterAnswer]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" },
    covers: [afterAnswer], owns: ["props.dyn.after_answer"],
  },
};

const numericBound = "NEEDS: a numeric bound editor that deletes an emptied limit. The shared scalar ignores a blank, and the date widget can leave its numeric input hidden after selecting a Date part.";
const amountIcon = "NEEDS: Amount leading-icon support. The currency renderer uses the prefix for the sign and the Studio hides its icon picker on this type.";

export const part: EntrySpecPart = {
  entry,
  bindings,
  pendingReasons: {
    [control("kind-of-answer")]: "NEEDS: L1-G3-10 follow-up. This select has no catalogue options for conformance to match. The swap must also recognise a stored type without props.format and preserve validity with an explicit answer_type.",
    [control("icon-in-the-box")]: amountIcon,
    [control("currency-sign")]: "NEEDS: a currency picker that accepts a typed sign for Other… and stores it in props.currency.",
    [control("lowest")]: numericBound,
    [control("highest")]: numericBound,
    [control("saved-looks")]: "NEEDS: Studio actions for applying and saving a part look.",
    [control("look")]: "NEEDS: storage for Label above independent of label visibility. K5b-09 supports Big number, but the default currency box already renders the authored label above it.",
    [control("width")]: "NEEDS: the canvas width measurement for Custom (drag the edge). The fixed chips have stored widths, but the custom choice needs the measured pixels.",
    [control("icon-colour")]: amountIcon,
    [control("height")]: "NEEDS: the canvas height measurement for Custom (drag the edge). An existing custom height must keep its measured pixels.",
    [control("side-by-side-with-the-next-part")]: "NEEDS: a row action that updates the adjacent parts together and enforces the three-part limit.",
    [control("when-the-answer-is-valid")]: "NEEDS: L5a-09 validation and projection of K5a-21 on Amount.",
    [control("when-the-answer-is-wrong")]: "NEEDS: L5a-07 validation and projection of K5a-10 on Amount.",
    [control("then-go-to")]: "NEEDS: a screen picker for K5a-11 that lists the funnel's screens and edits the typed answer's wildcard destination.",
    [control("message-when-the-answer-is-valid")]: "NEEDS: L5a-10 validation and projection of K5a-20 and a message editor that preserves variable spans.",
  },
  // The shared question tile already maps CurrencyInputQuestion to this entry.
  typeMap: {},
};
