import { allControlsOf, std } from "../../engine";
import type { Binding, ControlId, ScalarBinding } from "../../types";
import { WIDGET_ID as offerMapWidget } from "../../widgets/offer-map";
import type { EntrySpecPart } from "./shared";

const entry = "part-name";
const ids = allControlsOf([entry]);
function control(suffix: string): ControlId {
  const matches = ids.filter(id => id.endsWith("/" + suffix));
  if (matches.length !== 1) throw new Error(`Expected one Name fields control for "${suffix}".`);
  return matches[0]!;
}

function existing(path: string, source: string, options: Pick<ScalarBinding, "valueMap" | "absentOption" | "colour" | "seed"> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}
function choices(values: Readonly<Record<string, string>>) {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}

// Both name blocks use inspectorFieldValue and collectInspectorField (ui-section-studio.ts:10193,10519,10665).
const copy = { absentOption: "" };
const label = { ...copy, seed: "drawn" } as const; // L3-04 seeds just the two labels on new Name parts.
const requiredWhen = control("must-be-answered-only-when");
const offerMap = control("where-the-answer-goes");
const afterAnswer = control("action/after-the-answer");
const rawData = control("advanced/raw-part-data");
const sharedBindings = { ...std(entry) };
// Advanced owns all of props. Its live guard (widgets/advanced.ts:34) cannot see the two
// Name answer keys while their guided editor is pending.
delete sharedBindings[rawData];
const bindings: Record<ControlId, Binding> = {
  ...sharedBindings,
  [control("first-name/label")]: existing("props.firstLabel", "ui-section-studio.ts:2977", label),
  [control("first-name/placeholder")]: existing("props.firstPlaceholder", "ui-section-studio.ts:2981", copy),
  [control("first-name/help-line")]: existing("props.firstHelper", "ui-section-studio.ts:2985", copy),
  [control("last-name/label")]: existing("props.lastLabel", "ui-section-studio.ts:2995", label),
  [control("last-name/placeholder")]: existing("props.lastPlaceholder", "ui-section-studio.ts:2999", copy),
  [control("last-name/help-line")]: existing("props.lastHelper", "ui-section-studio.ts:3003", copy),
  [control("if-a-name-is-missing-say")]: existing("props.error_text", "ui-section-studio.ts:3121", copy),
  [control("personal-data-store-it-scrambled-hashed")]: existing("props.pii", "ui-section-studio.ts:3026"),
  [control("saved-looks")]: { kind: "action", action: "look-apply" },
  [control("style/layout")]: {
    kind: "scalar", owner: "part", path: "props.dyn.input_look.name_layout", key: "K5b-25", seed: "drawn",
    valueMap: choices({ "Side by side": "side_by_side", Stacked: "stacked" }),
  },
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
    absentOption: "Left", valueMap: choices({ Left: "left", Centre: "centre" }), seed: "drawn",
  },
  [control("icon-colour")]: existing("design_overrides.iconColor", "components/content-schema.ts:200", {
    colour: "theme-role", absentOption: "Theme: Muted text",
  }),
  [control("alignment")]: existing("layout.align", "components/content-schema.ts:747", {
    valueMap: choices({ Left: "start", Centre: "center", Right: "end" }),
  }),
  [control("when-it-sits-in-a-row-with-other-parts")]: { kind: "action", action: "remove-from-row" },
  [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
  [control("must-be-answered")]: existing("required", "ui-section-studio.ts:10656"),
  [requiredWhen]: {
    kind: "widget", widget: "rules", config: { use: "required-when" }, covers: [requiredWhen], owns: ["props.requiredWhen"],
  },
  [control("if-it-is-not-answered-say")]: {
    kind: "scalar", owner: "part", path: "props.dyn.messages.if_not_answered", key: "K5b-04", absentOption: "",
  },
  [offerMap]: {
    kind: "widget", widget: offerMapWidget, owner: "section", config: { use: offerMapWidget }, covers: [offerMap], owns: ["answer_maps"],
  },
  // Returning to Wait for Continue must clear the old go_to map and keep independent settings such as the icon.
  [afterAnswer]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" }, covers: [afterAnswer], owns: ["props.dyn.after_answer"],
  },
};

const iconPicker = "NEEDS: the Studio leading-icon picker for props.firstIcon and props.lastIcon (ui-section-studio.ts:2989,3007). The catalogue selects have no enumerated choices.";
const pendingReasons: Record<ControlId, string> = {
  [control("boxes")]: "NEEDS: L5b-20 (K5b-24) for Full name in one box, and a First only setting. Changing props.fields renames answers and the renderer still draws both inputs.",
  [control("first-name/icon-in-the-box")]: iconPicker,
  [control("last-name/icon-in-the-box")]: iconPicker,
  [control("letters-only-the-cms-letters-rule")]: "NEEDS: a part binding for the CMS letters rule. free_text_pattern belongs to the offer payload. L5b-19's visitor pattern_preset is a separate setting.",
  [rawData]: "NEEDS: L1-12 live protection for NameFieldsGroup.props.fields in Raw part data. The widget owns props, including both answer keys.",
  [control("style/look")]: "NEEDS: a NameFieldsGroup look setting for Label above, Label inside, Box only and Underline. K5b-32 applies to QuestionGrid and Stack.",
  [control("style/width")]: "NEEDS: a width picker that uses the canvas measurement for Custom (drag the edge).",
  [control("question-label-on-the-page")]: "NEEDS: NameFieldsGroup label visibility. The choice_look validator excludes this type.",
  [control("more-style/height")]: "NEEDS: a height picker that uses the canvas measurement for Custom (drag the edge).",
  [control("side-by-side-with-the-next-part")]: "NEEDS: the Studio row-pairing action to update both adjacent parts and enforce the three-part limit.",
  [control("when-the-answer-is-valid")]: "NEEDS: L5a-09 (K5a-21) to validate and project answer_motion.valid on NameFieldsGroup.",
  [control("when-the-answer-is-wrong")]: "NEEDS: L5a-07 (K5a-10) to validate and project answer_motion.wrong on NameFieldsGroup.",
  [control("save-the-answer-as")]: "NEEDS: a live-locked editor for both answer keys in props.fields. NameFieldsGroup has no single internal_field.",
  [control("then-go-to")]: "NEEDS: a funnel screen picker for K5a-11 that writes the chosen screen under go_to['*']. The after_answer editor only supplies the mode for a typed answer.",
  [control("message-when-the-answer-is-valid")]: "NEEDS: L5a-10 (K5a-20) and a SpanText editor that preserves message_valid's variable spans.",
};

export const part: EntrySpecPart = { entry, bindings, pendingReasons, typeMap: {} };
