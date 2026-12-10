import { allControlsOf, std } from "../../engine";
import type { ControlId, ScalarBinding } from "../../types";
import { WIDGET_ID as offerMapWidget } from "../../widgets/offer-map";
import { drawnLabel, type EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-email";
const controls = allControlsOf([entry]);

function control(leaf: string): ControlId {
  const matches = controls.filter(id => id.endsWith("/" + leaf));
  if (matches.length !== 1) throw new Error(`Expected one Email control named "${leaf}".`);
  return matches[0]!;
}

function existing(path: string, source: string, options: Pick<ScalarBinding, "absentOption" | "valueMap" | "lock"> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

const values = control("values-from-answers");
const labelOnPage = control("question-label-on-the-page");
const requiredWhen = control("must-be-answered-only-when");
const offerMap = control("where-the-answer-goes");
const afterAnswer = control("after-the-answer");

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...std(entry),
    [control("question-label")]: {
      ...drawnLabel("props.label"), key: "existing:props.label (ui-section-studio.ts:3012)", absentOption: "",
    },
    [control("placeholder")]: existing("props.placeholder", "ui-section-studio.ts:502", { absentOption: "" }),
    [control("help-line-under-the-box")]: existing("props.helper", "ui-section-studio.ts:502", { absentOption: "" }),
    [control("if-the-answer-is-wrong-say")]: existing("props.error_text", "ui-section-studio.ts:10706", { absentOption: "" }),
    [control("suggest-a-fix-for-common-typos-gmial-com-gmail-com")]: {
      kind: "scalar", owner: "part", path: "props.dyn.email_check.suggest_fix_common", key: "K5b-20", seed: "drawn",
    },
    [control("if-this-email-already-has-an-app-account")]: {
      kind: "readonly", source: "check", owner: "quote-area:connectors", describe: "plan[].cells[op=register].rules.on_existing",
    },
    [control("personal-data-store-it-scrambled-hashed")]: existing("props.pii", "ui-section-studio.ts:3025"),
    [values]: { kind: "widget", widget: "values", covers: [values], owns: ["props.dyn.vars"] },
    [control("saved-looks")]: { kind: "action", action: "look-apply" },

    [control("box-height")]: existing("design_overrides.size.height", "components/content-schema.ts:592", {
      valueMap: [
        { option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }, { option: "Large", stored: "large" },
      ],
    }),
    [control("corners")]: existing("design_overrides.corners", "components/content-schema.ts:561", {
      absentOption: "Funnel default",
      valueMap: [
        { option: "Square", stored: "sharp" }, { option: "Rounded", stored: "rounded" }, { option: "Pill", stored: "pill" },
      ],
    }),
    [control("border")]: existing("design_overrides.border_color", "components/content-schema.ts:565", {
      absentOption: "Theme",
      valueMap: [
        { option: "Neutral", stored: "neutral" }, { option: "Brand", stored: "brand" }, { option: "Accent", stored: "accent" },
      ],
    }),
    [control("text-in-the-box")]: {
      kind: "scalar", owner: "part", path: "props.dyn.input_look.text_box", key: "K5b-05", seed: "drawn",
      absentOption: "Left", valueMap: [{ option: "Left", stored: "left" }, { option: "Centre", stored: "centre" }],
    },
    // On Email the existing group shows just the label selector. On Show it clears an otherwise empty group.
    [labelOnPage]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "choice_look" },
      covers: [labelOnPage], owns: ["props.dyn.choice_look"],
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
      kind: "widget", widget: offerMapWidget, owner: "section", config: { use: offerMapWidget },
      covers: [offerMap], owns: ["answer_maps"],
    },
    // Its collector clears the destination map on Wait for Continue and preserves independent settings.
    [afterAnswer]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" },
      covers: [afterAnswer], owns: ["props.dyn.after_answer"],
    },
  },
  pendingReasons: mechanismRows("part-email", {
    [control("kind-of-answer")]: "NEEDS: L1-X05 conformance support for the Studio's eight format choices on a catalogue select with no enumerated options.",
    [control("icon-in-the-box")]: "NEEDS: the Studio leading-icon picker for props.icon. This catalogue select supplies no icon options.",
    [control("emails-that-are-never-accepted")]: "NEEDS: L4-03 list support for clearing K5b-21. Removing the last domain must delete blocked_domains because its validator requires 1–50 domains when present.",
    [control("style/look")]: "NEEDS: a stored Email look for Label above, Label inside, Box only and Underline.",
    [control("icon-colour")]: "NEEDS: a theme-role setting the Email leading icon reads. Studio limits design_overrides.iconColor to card grids (ui-section-studio.ts:5225).",
  }, "INLINE"),
  typeMap: {},
};
