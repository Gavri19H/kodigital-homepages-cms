import { allControlsOf, std } from "../../engine";
import type { ControlId, ScalarBinding } from "../../types";
import { WIDGET_ID as offerMapWidget } from "../../widgets/offer-map";
import type { EntrySpecPart } from "./shared";

const entry = "part-free-text";
const controls = allControlsOf([entry]);

function control(leaf: string): ControlId {
  const matches = controls.filter(id => id.endsWith("/" + leaf));
  if (matches.length !== 1) throw new Error(`Expected one Free text control named "${leaf}".`);
  return matches[0]!;
}

function existing(path: string, source: string, options: Partial<Pick<ScalarBinding,
  "absentOption" | "valueMap" | "colour" | "lock" | "number">> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

const hideTyping = control("hide-typing");
const pageLabel = control("question-label-on-the-page");
const requiredWhen = control("must-be-answered-only-when");
const offerMap = control("where-the-answer-goes");
const afterAnswer = control("after-the-answer");
const passwordRow = "NEEDS: hidden_typing widget row forwarding. This field is available inside Hide typing. Its validator requires the companion secret setting.";
const patternEditor = "NEEDS: Studio pattern editor. Changing the preset must clear an obsolete props.pattern, and selecting Custom rule again must keep the operator’s expression.";
const customSize = "NEEDS: canvas size picker. Custom (drag the edge) stores the measured custom_px value.";

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...std(entry),
    [control("question-label")]: existing("props.label", "ui-section-studio.ts:3012", { absentOption: "" }),
    [control("placeholder")]: existing("props.placeholder", "ui-section-studio.ts:499", { absentOption: "" }),
    [control("help-line-under-the-box")]: existing("props.helper", "ui-section-studio.ts:499", { absentOption: "" }),
    // WC-3. Studio's Max length field (ui-section-studio.ts:3111, vprop maxLen); presets.ts:3621 reads it.
    [control("longest-answer")]: existing("props.maxLen", "ui-section-studio.ts:3111", {
      number: { min: 1, step: 1 }, absentOption: "",
    }),
    [control("if-the-answer-is-wrong-say")]: existing("props.error_text", "ui-section-studio.ts:3120", { absentOption: "" }),
    [control("box-size")]: {
      kind: "scalar", owner: "part", key: "K5b-29", path: "props.dyn.input_look.box_size",
      absentOption: "One line", seed: { value: "one_line" },
      valueMap: [{ option: "One line", stored: "one_line" }, { option: "Several lines", stored: "several_lines" }],
    },
    // The Studio enables and clears the password options and secret flag together (dynamic/l2/hidden-typing.ts:90–115).
    [hideTyping]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "hidden_typing" },
      covers: [hideTyping], owns: ["props.dyn.hidden_typing", "props.dyn.secret"],
    },
    [control("personal-data-store-it-scrambled-hashed")]: existing("props.pii", "ui-section-studio.ts:3025"),
    [control("saved-looks")]: { kind: "action", action: "look-apply" },
    [control("box-height")]: existing("design_overrides.size.height", "components/content-schema.ts:592", {
      valueMap: [
        { option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }, { option: "Large", stored: "large" },
      ],
    }),
    [control("corners")]: existing("design_overrides.corners", "components/content-schema.ts:561", {
      absentOption: "Funnel default",
      valueMap: [{ option: "Square", stored: "sharp" }, { option: "Rounded", stored: "rounded" }, { option: "Pill", stored: "pill" }],
    }),
    [control("border")]: existing("design_overrides.border_color", "components/content-schema.ts:565", {
      absentOption: "Theme",
      valueMap: [{ option: "Neutral", stored: "neutral" }, { option: "Brand", stored: "brand" }, { option: "Accent", stored: "accent" }],
    }),
    [control("text-in-the-box")]: {
      kind: "scalar", owner: "part", key: "K5b-05", path: "props.dyn.input_look.text_box",
      absentOption: "Left", seed: { value: "left" },
      valueMap: [{ option: "Left", stored: "left" }, { option: "Centre", stored: "centre" }],
    },
    // Showing the label again can remove the last choice_look setting. The group handles that reset.
    [pageLabel]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "choice_look" }, covers: [pageLabel], owns: ["props.dyn.choice_look"],
    },
    [control("icon-colour")]: existing("design_overrides.iconColor", "components/content-schema.ts:200", {
      colour: "theme-role", absentOption: "Theme: Muted text",
    }),
    [control("alignment")]: existing("layout.align", "ui-section-studio.ts:12225", {
      valueMap: [{ option: "Left", stored: "start" }, { option: "Centre", stored: "center" }, { option: "Right", stored: "end" }],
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
      kind: "scalar", owner: "part", key: "K5b-04", path: "props.dyn.messages.if_not_answered", absentOption: "",
    },
    [offerMap]: {
      kind: "widget", widget: offerMapWidget, owner: "section", config: { use: offerMapWidget },
      covers: [offerMap], owns: ["answer_maps"],
    },
    // Returning to Wait for Continue clears both the mode (K5a-12) and its old destinations (K5a-11).
    [afterAnswer]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" }, covers: [afterAnswer], owns: ["props.dyn.after_answer"],
    },
  },
  pendingReasons: {
    [control("kind-of-answer")]: "NEEDS: conformance support for the eight Studio type-swap choices. This catalogue select supplies a drawn value only.",
    [control("icon-in-the-box")]: "NEEDS: Studio leading-icon picker. The select has no catalogue options and needs the registered icon names for props.icon.",
    [control("allowed")]: patternEditor,
    [control("custom-rule")]: patternEditor,
    [control("show-a-show-hide-button")]: passwordRow,
    [control("at-least")]: passwordRow,
    [control("message-when-it-is-too-short")]: passwordRow,
    [control("must-match")]: passwordRow,
    [control("message-when-they-don-t-match")]: passwordRow,
    [control("look")]: "NEEDS: a FreeTextQuestion look setting for Label inside, Box only and Underline. The stored group looks apply to composite parts.",
    [control("width")]: customSize,
    [control("height")]: customSize,
    [control("side-by-side-with-the-next-part")]: "NEEDS: Studio row placement action to set the shared row ID on both neighbours and enforce the three-part limit.",
    [control("when-the-answer-is-valid")]: "NEEDS: L5a-09 validator and projection for K5a-21.",
    [control("when-the-answer-is-wrong")]: "NEEDS: L5a-07 validator and projection for K5a-10.",
    [control("then-go-to")]: "NEEDS: a screen picker for the current funnel that writes the selected public ID to K5a-11 under the any-answer key (*).",
    [control("message-when-the-answer-is-valid")]: "NEEDS: L5a-10 validator, projection and SpanText editor for K5a-20.",
  },
  typeMap: {},
};
