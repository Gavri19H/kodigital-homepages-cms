import { getFunnelDesign } from "../../../../../public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../../../../../public/leadgen/dynamic";
import { dynOptionGroups } from "../../../../../public/leadgen/dynamic/registry";
import { allControlsOf, std } from "../../engine";
import type { Binding, ControlId, ScalarBinding } from "../../types";
import { vehicleSource, type EntrySpecPart } from "./shared";

const choiceIds = allControlsOf(["part-choice"]);

function choiceId(name: string): ControlId {
  const matches = choiceIds.filter(id => id.endsWith("/" + name));
  if (matches.length !== 1) throw new Error(`Expected one Choice control named "${name}".`);
  return matches[0]!;
}

function choiceField(path: string, key: string, options: Partial<Omit<ScalarBinding, "kind" | "path" | "key">> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: key.startsWith("K") ? key : `existing:${path} (${key})`, ...options };
}

function choices(values: Record<string, string | number | boolean>): NonNullable<ScalarBinding["valueMap"]> {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}

const answers = choiceId("content/answers");
const otherList = choiceId("other-list-1-50-answers");
const otherToggle = choiceId("add-an-other-answer-that-opens-a-longer-list");
const otherLabel = choiceId("other-label");
const values = choiceId("values-from-answers");
const unitPair = choiceId("units-for-these-answers/units");
const answerLayout = choiceId("on-phones");
const requiredWhen = choiceId("must-be-answered-only-when");
const afterAnswer = choiceId("after-an-answer");
const spacing = getFunnelDesign(null).spacing; // The Studio's curatedTokenOptions (ui-section-studio.ts:1849).
const mediaPlace = choiceId("pictures-and-icons-on-the-answers/place");
const mediaRows = [mediaPlace, choiceId("pictures-and-icons-on-the-answers/size"), choiceId("picture-reaches-the-card-edge")];

// R5-A4: circle_side is valid only beside look list_circles; a write on a part with no layout group stores both.
const circleParent = { path: "props.dyn.choice_look", value: { look: "list_circles" } };
const choiceBindings: Record<ControlId, Binding> = {
  // The Choice spec already includes the full std() group.
  ...std("part-choice"),
  [unitPair]: { kind: "widget", widget: "units", covers: [unitPair], owns: ["props.dyn.choice_units"] },
  [answers]: {
    kind: "widget", widget: "answers-table", covers: [answers], owns: ["choices"], config: { use: "answers" },
  },
  [otherList]: {
    kind: "widget", widget: "answers-table", owns: ["props.other"], covers: [otherList, otherLabel],
    config: { use: "other", rows: { [otherLabel]: "[data-other-label]" } },
  },
  // WC-3. The Studio answer_media editor (dynamic/l2/media.ts) saves place, size, edge and answer items together.
  [mediaPlace]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "answer_media" }, owns: ["props.dyn.answer_media"], covers: mediaRows,
  },
  // WC-3. The Studio hook (studio.swapType, WC-1b in ui-section-studio.ts) switches Buttons <-> Icon cards through
  // setCardStyle and applies the K5a-13 look. Until WC-1b is merged the hook refuses and the row repaints unchanged.
  [choiceId("style/look")]: {
    kind: "swap", unavailable: ["Tall cards"],
    options: [
      { option: "Buttons", type: "ButtonAnswerGroup" },
      { option: "List with circles", type: "ButtonAnswerGroup", look: "list_circles" },
      { option: "Icon cards", type: "IconCardAnswerGrid" },
      { option: "Picture on the right", type: "ButtonAnswerGroup", look: "picture_right" },
      { option: "Pills", type: "ButtonAnswerGroup", look: "pills" },
    ],
  },
  // R5-A4 (owner 2026-12-10): Circle side on List with circles. Left = no setting; the validator refuses
  // circle_side on any other look, so the row shows only while Look reads "List with circles".
  [choiceId("style/circle-side")]: choiceField("props.dyn.choice_look.circle_side", "dynamic/l2/choice-look.ts:76", {
    absentOption: "Left", valueMap: choices({ Right: "right" }), forTypes: ["ButtonAnswerGroup"], parent: circleParent,
    showIf: { control: choiceId("style/look"), equals: ["List with circles"] },
  }),
  [choiceId("help-line-under-the-answers")]: choiceField("props.helper", "ui-section-studio.ts:474–476", { absentOption: "" }),
  // An inherited order remains absent; an explicit As listed is valid even on a previously shuffled question.
  [choiceId("answer-order")]: choiceField("props.dyn.answer_order.order", "K5a-01", {
    valueMap: choices({ "As listed": "as_listed", "Shuffled for each visitor": "shuffled" }), seed: "drawn",
  }),
  [values]: { kind: "widget", widget: "values", covers: [values], owns: ["props.dyn.vars"] },
  [choiceId("advanced/saved-looks")]: { kind: "action", action: "look-apply" },
  [choiceId("answers-per-row")]: choiceField("design_overrides.columns", "components/presets.ts:1774", {
    valueMap: choices({ "1": 1, "2": 2, "3": 3, "4": 4, "5": 5 }),
  }),
  // Clearing the last setting must remove choice_look. Its validator refuses a saved empty group.
  [answerLayout]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "choice_look" }, owns: ["props.dyn.choice_look"],
    covers: [answerLayout],
  },
  // W3: the label field of the same group. Show removes the field, and the engine drops a group it leaves empty.
  [choiceId("question-label-on-the-page")]: choiceField("props.dyn.choice_look.label", "dynamic/l2/choice-look.ts:36", {
    absentOption: "Show above the answers", valueMap: choices({ Hide: "hidden" }),
  }),
  [choiceId("answer-height")]: choiceField("design_overrides.size.height", "components/content-schema.ts:592", {
    valueMap: choices({ Small: "small", Medium: "medium", Large: "large" }),
  }),
  [choiceId("style/corners")]: choiceField("design_overrides.corners", "components/content-schema.ts:561", {
    absentOption: "Funnel default", valueMap: choices({ Square: "sharp", Rounded: "rounded", Pill: "pill" }),
  }),
  [choiceId("style/gap-between-answers")]: choiceField("design_overrides.gridGap", "ui-section-studio.ts:1849", {
    valueMap: choices({ "Extra small": spacing.xs, Small: spacing.sm, Medium: spacing.md, Large: spacing.lg, "Extra large": spacing.xl }),
  }),
  [choiceId("style/border")]: choiceField("design_overrides.border_color", "components/content-schema.ts:565", {
    absentOption: "Theme", valueMap: choices({ Neutral: "neutral", Brand: "brand", Accent: "accent" }),
  }),
  [choiceId("picked-answer-colour")]: choiceField("design_overrides.buttonBackground", "components/presets.ts:1714", {
    colour: "theme-role", absentOption: "Theme: Brand", forTypes: ["ButtonAnswerGroup"],
  }),
  [choiceId("answer-text")]: choiceField("props.choice_text.align", "components/content-schema.ts:839", {
    valueMap: choices({ Left: "left", Centre: "center", Right: "right" }),
  }),
  [choiceId("answer-text-weight")]: choiceField("props.choice_text.emphasis", "components/content-schema.ts:831", {
    valueMap: choices({ Regular: "normal", Bold: "strong" }),
  }),
  [choiceId("answer-text-size")]: choiceField("props.choice_text.size", "components/content-schema.ts:846", {
    valueMap: choices({ Small: "s", Medium: "m", Large: "l" }),
  }),
  [choiceId("more-style/icon-colour")]: choiceField("design_overrides.iconColor", "components/presets.ts:1958", {
    colour: "theme-role", absentOption: "Theme: Brand", forTypes: ["IconCardAnswerGrid"],
  }),
  [choiceId("more-style/alignment")]: choiceField("layout.align", "components/content-schema.ts:2476", {
    valueMap: choices({ Left: "start", Centre: "center", Right: "end" }),
  }),
  [choiceId("when-it-sits-in-a-row-with-other-parts")]: { kind: "action", action: "remove-from-row" },
  [choiceId("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
  [choiceId("save-the-answer-as")]: choiceField("internal_field", "ui-section-studio.ts:10658", {
    absentOption: "", lock: { fields: ["internal_field"], when: "live" },
  }),
  [choiceId("must-be-answered")]: choiceField("required", "ui-section-studio.ts:10655"),
  [requiredWhen]: {
    kind: "widget", widget: "rules", covers: [requiredWhen], owns: ["props.requiredWhen"], config: { use: "required-when" },
  },
  [choiceId("if-it-is-not-answered-say")]: choiceField("props.dyn.messages.if_not_answered", "K5b-04", { absentOption: "" }),
  // The mode, delay, pop-up and answer-specific messages are collected together. Some modes require a companion field.
  [afterAnswer]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" }, owns: ["props.dyn.after_answer"],
    covers: [afterAnswer],
  },
  [choiceId("message-after-an-answer/message-look")]: choiceField("dyn.toast.style", "dynamic/l5/looks.ts:32", {
    owner: "theme", absentOption: "Soft", valueMap: choices({ Soft: "soft", Solid: "solid", Outline: "outline" }),
  }),
  [choiceId("message-after-an-answer/corners")]: choiceField("dyn.toast.corner", "dynamic/l5/looks.ts:33", {
    owner: "theme", absentOption: "Rounded", valueMap: choices({ Rounded: "rounded", Pill: "pill", Square: "square" }),
  }),
  [choiceId("message-after-an-answer/where-it-shows")]: choiceField("dyn.toast.place", "dynamic/l5/looks.ts:34", {
    owner: "theme", absentOption: "Under the answers",
    valueMap: choices({ "Under the answers": "inline", "Top of the screen": "top", "Bottom of the screen": "bottom" }),
  }),
  [choiceId("message-after-an-answer/stays-for")]: choiceField("dyn.popups.toast_seconds", "dynamic/l7/theme-popups.ts:37", {
    owner: "theme", number: { min: 2, max: 10, step: 0.1 },
  }),
};

const revealReason = "NEEDS: a Choice editor for K5a-05 and K5a-06. All together must clear both reveal and gap. The current Limits editor also offers container-only settings.";
const unitsReason = "NEEDS: units widget row placement for choice_units so this field can use the unit pair editor’s draft.";
const layoutRowReason = "NEEDS: choice_look row support in the dynamic group adapter. On phones already exposes this setting.";
const afterAnswerRowReason = "NEEDS: after_answer row support in the dynamic group adapter. After an answer already exposes this setting.";
const choicePendingReasons: Record<ControlId, string> = {
  [otherToggle]: "NEEDS: answers-table support for forwarding this toggle to the Other list checkbox. Its Studio change handler creates the required first answer.",
  [choiceId("keep-only-this-answer-answers-and-other-last-when-shuffled")]: "NEEDS: default-on toggles for K5a-02. A missing keep_special_last means On, and the catalogue supplies no option labels.",
  [choiceId("pre-picked-answer")]: "NEEDS: answers-table support for the Studio’s choice default picker. It must list this question’s answers and clear the legacy default on edit.",
  [choiceId("custom-pair-first-unit-saved-second-unit")]: unitsReason,
  [choiceId("follow-the-unit-picked-on")]: unitsReason,
  [choiceId("units-for-these-answers/start-in")]: unitsReason,
  [choiceId("countries-that-start-in-the-second-unit")]: unitsReason,
  [choiceId("style/width")]: "NEEDS: measured width from the canvas drag for the Custom chip.",
  [choiceId("picked-answer-looks")]: "NEEDS: a picked-answer override for Outline. The part stores a wash or a mark, and Outline is a theme setting.",
  [choiceId("picture-fit")]: "NEEDS: visitor support for picture fit on Choice answer media. The visitor reads props.image_fit on native picture grids.",
  [choiceId("answer-text-colour")]: "NEEDS: a theme-role picker that clears any saved props.choice_text.text_color_hex. The section validator rejects a role and a hex together.",
  [choiceId("show-each-answer-s-small-line-under-its-label")]: layoutRowReason,
  [choiceId("more-style/height")]: "NEEDS: measured height in pixels for the Custom chip.",
  [choiceId("side-by-side-with-the-next-part")]: "NEEDS: the Studio’s placement action to assign a shared row ID to adjacent parts and check the three-part limit.",
  [choiceId("answers-come-in")]: revealReason,
  [choiceId("animation/gap-between-answers")]: revealReason,
  [choiceId("where-the-answer-goes")]: "NEEDS: lane 1 — section-owned record read from the open Studio section, no request on open or on a blocked Save (fbc-1-w0f-6-live-lock)",
  [choiceId("wait-before-moving-on")]: afterAnswerRowReason,
  [choiceId("pop-up-to-open")]: afterAnswerRowReason,
  [choiceId("only-after-these-answers")]: afterAnswerRowReason,
  [choiceId("message-per-answer")]: afterAnswerRowReason,
  [choiceId("next-screen-per-answer")]: "NEEDS: K5a-11 destination picker for each saved answer value. After an answer already offers Go to a screen.",
};

// The registered key alone does not guarantee the choice validator or visitor projection has landed.
// Keep an unsupported setting out of the form and the new-part seed until both stored types accept it.
function bindChoiceEnum(id: ControlId, binding: ScalarBinding, reason: string): void {
  const [, , groupKey, field] = binding.path.split(".");
  const group = dynOptionGroups().find(def => def.key === groupKey);
  const supported = group && field && ["ButtonAnswerGroup", "IconCardAnswerGrid"].every(type => {
    if (group.forTypes !== "*" && !group.forTypes.includes(type)) return false;
    let projectsOption = false;
    const acceptsOptions = binding.valueMap?.every(({ stored }) => {
      const value = { [field]: stored };
      const node = { type, props: { dyn: { [group.key]: value } } };
      if (group.validate(value, node).length) return false;
      const projected = group.project(value, node);
      // A neutral choice may be omitted from public config, but a validator that ignores every option cannot back a picker.
      if (typeof projected === "object" && projected !== null && Reflect.get(projected, field) === stored) projectsOption = true;
      return true;
    });
    return acceptsOptions && projectsOption;
  });
  if (supported) choiceBindings[id] = binding;
  else choicePendingReasons[id] = reason;
}

ensureDynamicRegistered();
const switchReason = "NEEDS: L5a-06b to validate and project this units switch setting on both Choice types. Their unit pairs currently use choice_units.";
bindChoiceEnum(choiceId("switch-sits"), choiceField("props.dyn.units.switch_place", "K5a-03", {
  valueMap: choices({ "Above the answers": "above_answers", "Under the headline": "under_headline" }), seed: "drawn",
}), switchReason);
bindChoiceEnum(choiceId("unit-switch-on-the-page"), choiceField("props.dyn.units.switch_look", "K5a-04", {
  valueMap: choices({ Hidden: "hidden", Segmented: "segmented", "Text links": "text_links" }),
}), switchReason);
bindChoiceEnum(choiceId("when-an-answer-is-picked"), choiceField("props.dyn.answer_motion.picked", "K5a-08", {
  valueMap: choices({ None: "none", Pop: "pop", "Tick draws in": "tick_draws", Glow: "glow" }), seed: "drawn",
}), "NEEDS: L5a-06a to validate and project the picked motion on Choice.");
bindChoiceEnum(choiceId("when-the-answer-is-wrong"), choiceField("props.dyn.answer_motion.wrong", "K5a-10", {
  valueMap: choices({ None: "none", Shake: "shake" }), seed: "drawn",
}), "NEEDS: L5a-07 to validate and project the wrong-answer motion on Choice.");

export const part: EntrySpecPart = {
  entry: "part-choice",
  bindings: {
    ...choiceBindings,
    [choiceId("answers-come-from")]: vehicleSource("part-choice"),
  },
  pendingReasons: choicePendingReasons,
  typeMap: { IconCardAnswerGrid: "part-choice" },
};
