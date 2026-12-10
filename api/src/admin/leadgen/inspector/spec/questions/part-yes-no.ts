import { ensureDynamicRegistered } from "../../../../../public/leadgen/dynamic";
import { dynOptionGroups } from "../../../../../public/leadgen/dynamic/registry";
import { allControlsOf, std } from "../../engine";
import type { Binding, ControlId, ScalarBinding } from "../../types";
import type { EntrySpecPart } from "./shared";

const entry = "part-yes-no";
const ids = allControlsOf([entry]);

function control(suffix: string): ControlId {
  const matches = ids.filter(id => id.endsWith("/" + suffix));
  if (matches.length !== 1) throw new Error(`Expected one Yes / No control matching "${suffix}".`);
  return matches[0]!;
}

function choices(options: Record<string, string>) {
  return Object.entries(options).map(([option, stored]) => ({ option, stored }));
}

function existing(path: string, source: string, options: Partial<Pick<ScalarBinding,
  "owner" | "valueMap" | "absentOption" | "number" | "lock" | "colour" | "clears">> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

const values = control("values-from-answers");
const requiredWhen = control("must-be-answered-only-when");
const afterAnswer = control("after-an-answer");
const mapping = control("where-the-answer-goes");
const sizes = choices({ Small: "s", Medium: "m", Large: "l" });

const bindings: Record<ControlId, Binding> = {
  ...std(entry),
  [control("yes-label")]: existing("props.yesLabel", "ui-section-studio.ts:475", { absentOption: "" }),
  [control("no-label")]: existing("props.noLabel", "ui-section-studio.ts:475", { absentOption: "" }),
  [control("help-line")]: existing("props.helper", "ui-section-studio.ts:475", { absentOption: "" }),
  [control("saved-as")]: existing("answer_type", "components/registry.ts:95", {
    valueMap: choices({ "Yes / No": "boolean" }),
  }),
  [values]: { kind: "widget", widget: "values", owns: ["props.dyn.vars"], covers: [values] },
  [control("advanced/saved-looks")]: { kind: "action", action: "look-apply" },

  // L3-19. An explicit side_by_side reopens on the same picture as the inherited two columns.
  [control("style/look")]: {
    kind: "scalar", owner: "part", path: "props.dyn.choice_look.look", key: "K5a-13",
    absentOption: "Side by side", seed: "drawn",
    valueMap: choices({ "Side by side": "side_by_side", Stacked: "stacked", "Big cards": "big_cards", Pills: "pills" }),
  },
  // Studio's setYesNoStyle writes these bags independently (ui-section-studio.ts:13605).
  [control("yes-button/size")]: existing("props.yesStyle.size", "components/content-schema.ts:823", { valueMap: sizes }),
  [control("no-button/size")]: existing("props.noStyle.size", "components/content-schema.ts:823", { valueMap: sizes }),
  // WC-3. One of the 14 theme roles (content-schema.ts:805-814). Picking one supersedes the same axis's off-theme hex,
  // which content-schema rejects next to a role; Studio's buildStyleColorAxis deletes it the same way (ui-section-studio.ts:15418).
  [control("yes-button/colour")]: existing("props.yesStyle.color_role", "components/content-schema.ts:810", {
    colour: "theme-role", absentOption: "Theme: Brand", clears: ["props.yesStyle.color_hex"],
  }),
  [control("yes-button/text-colour")]: existing("props.yesStyle.text_color_role", "components/content-schema.ts:810", {
    colour: "theme-role", absentOption: "Theme: Button text", clears: ["props.yesStyle.text_color_hex"],
  }),
  [control("no-button/colour")]: existing("props.noStyle.color_role", "components/content-schema.ts:810", {
    colour: "theme-role", absentOption: "Theme: Brand", clears: ["props.noStyle.color_hex"],
  }),
  [control("yes-button/text")]: existing("props.yesStyle.emphasis", "components/content-schema.ts:830", {
    valueMap: choices({ Regular: "normal", Bold: "strong" }),
  }),
  [control("style/corners")]: existing("design_overrides.corners", "components/content-schema.ts:561", {
    absentOption: "Funnel default", valueMap: choices({ Square: "sharp", Rounded: "rounded", Pill: "pill" }),
  }),
  [control("style/width")]: existing("design_overrides.size.width", "components/content-schema.ts:588", {
    valueMap: choices({ Small: "s", Medium: "m", Large: "l", Full: "full" }),
  }),
  [control("style/alignment")]: existing("layout.align", "components/content-schema.ts:747", {
    valueMap: choices({ Left: "start", Centre: "center", Right: "end" }),
  }),
  [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },

  [control("save-the-answer-as")]: existing("internal_field", "ui-section-studio.ts:10658", {
    absentOption: "", lock: { fields: ["internal_field"], when: "live" },
  }),
  [control("must-be-answered")]: existing("required", "ui-section-studio.ts:10655"),
  [requiredWhen]: {
    kind: "widget", widget: "rules", owns: ["props.requiredWhen"], covers: [requiredWhen], config: { use: "required-when" },
  },
  [control("if-it-is-not-answered-say")]: {
    kind: "scalar", owner: "part", path: "props.dyn.messages.if_not_answered", key: "K5b-04", absentOption: "",
  },
  [mapping]: {
    kind: "widget", widget: "offer-map", owner: "section", config: { use: "offer-map" }, covers: [mapping], owns: ["answer_maps"],
  },
  // The mode owns its companion fields. The Studio collector validates a timed move, message or pop-up as a group.
  [afterAnswer]: {
    kind: "widget", widget: "dyn-group", owns: ["props.dyn.after_answer"], covers: [afterAnswer],
    config: { groupKey: "after_answer" },
  },
  [control("message-look")]: existing("dyn.toast.style", "dynamic/l5/looks.ts:32", {
    owner: "theme", absentOption: "Soft", valueMap: choices({ Soft: "soft", Solid: "solid", Outline: "outline" }),
  }),
  [control("message-after-an-answer/corners")]: existing("dyn.toast.corner", "dynamic/l5/looks.ts:33", {
    owner: "theme", absentOption: "Rounded", valueMap: choices({ Rounded: "rounded", Pill: "pill", Square: "square" }),
  }),
  [control("where-it-shows")]: existing("dyn.toast.place", "dynamic/l5/looks.ts:34", {
    owner: "theme", absentOption: "Under the answers",
    valueMap: choices({ "Under the answers": "inline", "Top of the screen": "top", "Bottom of the screen": "bottom" }),
  }),
  [control("stays-for")]: existing("dyn.popups.toast_seconds", "dynamic/l7/theme-popups.ts:37", {
    owner: "theme", number: { min: 2, max: 10, step: 0.1 },
  }),
};

const media = "NEEDS: L5a-12 and an answer_media editor for the two boolean answers. The group requires place, size and a complete media item.";
const buttonLook = "NEEDS: a per-answer fill setting. The Yes / No style validator has no field for Filled, Outline, Soft or Text link.";
const afterAnswerRow = "NEEDS: L1-G3-11. The after_answer editor collects this setting with its mode. Its separate catalogue row needs to forward edits to that editor.";
const pendingReasons: Record<ControlId, string> = {
  [control("icon-on-each-answer")]: media,
  [control("icon-for-yes-icon-for-no")]: "NEEDS: L5a-12 and a paired media picker. This single row edits two complete answer_media items.",
  [control("icon-place")]: media,
  [control("pre-picked-answer")]: "NEEDS: the Studio Yes / No default picker. It must save a boolean in props.defaultValue and clear the legacy props.default on edit.",
  [control("yes-button/look")]: buttonLook,
  [control("no-button/look")]: buttonLook,
  [control("picked-answer-looks")]: "NEEDS: a part-level Outline override. The selected_marker validator accepts only wash and mark.",
  [control("more-style/height")]: "NEEDS: the measured canvas height for Custom (drag the edge). This chip has no fixed pixel value.",
  [control("side-by-side-with-the-next-part")]: "NEEDS: the Studio row placement action to assign a shared row ID to contiguous parts and enforce the three-part limit.",
  [control("wait-before-moving-on")]: afterAnswerRow,
  [control("pop-up-to-open")]: afterAnswerRow,
  [control("only-after-these-answers")]: afterAnswerRow,
  [control("message-per-answer")]: afterAnswerRow,
  [control("next-screen-per-answer")]: "NEEDS: L1-G3-11 destination picker for K5a-11. It must map true and false to screen public IDs.",
};

// The key registry can arrive before the visitor validator. In particular choice_look
// already validates other fields. Check this field in isolation before offering or seeding it.
function bindVisitorEnum(id: ControlId, key: string, groupKey: string, field: string,
  options: Record<string, string>, prerequisite: string): void {
  const group = dynOptionGroups().find(def => def.key === groupKey);
  const valueMap = choices(options);
  let projected = false;
  const supported = group && (group.forTypes === "*" || group.forTypes.includes("TwoButtonYesNo")) &&
    valueMap.every(({ stored }) => {
      const value = { [field]: stored };
      const node = { type: "TwoButtonYesNo", props: { dyn: { [groupKey]: value } } };
      if (group.validate(value, node).length) return false;
      const result = group.project(value, node);
      if (result && typeof result === "object" && Reflect.get(result, field) === stored) projected = true;
      return true;
    });
  if (supported && projected) {
    bindings[id] = { kind: "scalar", owner: "part", path: `props.dyn.${groupKey}.${field}`, key, valueMap, seed: "drawn" };
  } else {
    pendingReasons[id] = prerequisite;
  }
}

ensureDynamicRegistered();
bindVisitorEnum(control("style/order"), "K5a-17", "choice_look", "order", { "No first": "no_first", "Yes first": "yes_first" },
  "NEEDS: L5a-12 to validate and project K5a-17 on Yes / No.");
bindVisitorEnum(control("when-an-answer-is-picked"), "K5a-08", "answer_motion", "picked", { None: "none", Pop: "pop", Glow: "glow" },
  "NEEDS: L5a-06a to validate and project K5a-08 on Yes / No.");

export const part: EntrySpecPart = { entry, bindings, pendingReasons, typeMap: {} };
