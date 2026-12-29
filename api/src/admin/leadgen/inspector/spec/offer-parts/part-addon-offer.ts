import type { Binding, ControlId } from "../../types";
import { std } from "../../engine";
import { addon, addonMessageTable, messagePaths, addonContent } from "./shared";
import { mechanismRows } from "../pending/mechanisms";
import { visualSettings } from "../../../../../public/leadgen/dynamic/r6-p10/bindings";
import { p13Field } from "../../../../../public/leadgen/dynamic/r6-p13/fields";

export const entry = addon;

const addonStyle = addon + "/style/";
const addonAction = addon + "/action/";
export const bindings: Record<string, Binding> = {
  ...std(addon),
  ...visualSettings(entry, {
    "style/button-colour": { colour: "theme-role", absentOption: "Theme: Primary button" },
    "style/button-width": { absentOption: "", number: { min: 1, max: 2048, step: 1 } },
    "style/button-height": { absentOption: "", number: { min: 1, max: 256, step: 1 } },
    "style/button-corners": { absentOption: "Funnel default", valueMap: [{ option: "Pill", stored: true }] },
    "style/skip-position": { absentOption: "Below", valueMap: [{ option: "Above", stored: "above" }] },
    "style/skip-size": { absentOption: "", number: { min: 8, max: 128, step: 1 } },
    "style/skip-colour": { colour: "theme-role", absentOption: "Theme: Muted" },
    "action/value-multiplier-if-bought": { absentOption: "", number: { min: 0.01, max: 100, step: 0.01 } },
  }),
  [addonAction + "finalize-here-from-raw-plan-value"]: {
    kind: "widget", widget: "value-ref", owner: "part", forTypes: ["Checkout"],
    covers: [addonAction + "finalize-here-from-raw-plan-value"], owns: ["props.final_value_base"], config: { path: "props.final_value_base" },
  },
  [addonContent + "offer-from"]: {
    kind: "widget", widget: "checkout",
    covers: [addonContent + "offer-from", addonContent + "add-on", addonContent + "visitor-picks", addonContent + "compare-at-price", addonMessageTable],
    owns: ["props.source", "props.products", "previousAddons", "props.items", "props.picked_first", "props.most_popular", "props.picked_first_by_variant",
      ...messagePaths(true), "props.dyn.vars.spans",
      "props.show.plans", "props.show.summary", "props.show.payment", "props.show.guarantee",],
  },
  // dynamic/l9/inspector.ts:25–26 and l9/client/onetap.ts:131–133 use these two overrides.
  [addonContent + "button-text"]: {
    kind: "scalar", owner: "part", path: "props.texts.button", key: "existing:props.texts.button", absentOption: "",
  },
  [addonContent + "skip-text"]: {
    kind: "scalar", owner: "part", path: "props.texts.skip", key: "existing:props.texts.skip", absentOption: "",
  },
  [addonStyle + "steps-on-top"]: {
    kind: "scalar", owner: "part", path: "props.addon_look.steps_shown", key: "K9a-29", seed: "drawn",
    valueMap: [{ option: "Hidden", stored: "hidden" }, { option: "Shown", stored: "shown" }],
  },
  // P13 (R6): read from the selected offer (GET /dyn/l8/offers/:id) by the r6-p13 widget's readonly providers.
  [addonContent + "price-lines"]: { kind: "readonly", source: "computed", describe: "p13-addon-price-lines" },
  [addonAction + "how-it-charges-from-the-offer"]: { kind: "readonly", source: "computed", describe: "p13-addon-charges" },
  // P13 (R6): one-tap settings stored on the Checkout (l9/model.ts addon_look; drawn by l9/client/onetap.ts).
  [addonContent + "line-under-the-button"]: p13Field("KR6-P13-06", { absentOption: "" }),
  [addonStyle + "price-lines-look"]: p13Field("KR6-P13-07", { absentOption: "Boxed", valueMap: [
    { option: "Boxed", stored: "boxed" }, { option: "Plain lines", stored: "plain" }] }),
  [addonStyle + "badge-colour"]: {
    ...p13Field("KR6-P13-04", { colour: "theme-role", absentOption: "Theme: Accent" }), pruneEmpty: true,
  },
  [addonStyle + "badge-text-colour"]: {
    kind: "scalar", owner: "part", forTypes: ["Checkout"], key: "KR7-Y2-03", path: "props.plan_cards_look.badge_text_colour",
    colour: "theme-role", absentOption: "Automatic", pruneEmpty: true,
  },
  [addonStyle + "whole-amounts"]: {
    kind: "scalar", owner: "part", forTypes: ["Checkout"], key: "KR7-Y2-04", path: "props.plan_cards_look.hide_zero_decimals",
    absentOption: "Show decimals", valueMap: [{ option: "Hide decimals", stored: true }], pruneEmpty: true,
  },
  [addonStyle + "skip-as"]: p13Field("KR6-P13-08", { absentOption: "Text link", valueMap: [
    { option: "Text link", stored: "text_link" }, { option: "Button", stored: "button" }] }),
  // The screen pickers list this funnel's screens (or, on the Sections list, the screens of the funnels using the section).
  [addonAction + "after-buying"]: {
    kind: "widget", widget: "r6-p13", covers: [addonAction + "after-buying"], owns: ["props.addon_look.after_buy"],
    forTypes: ["Checkout"], config: { use: "screen", path: "props.addon_look.after_buy" },
  },
  [addonAction + "after-skipping"]: {
    kind: "widget", widget: "r6-p13", covers: [addonAction + "after-skipping"], owns: ["props.addon_look.after_skip"],
    forTypes: ["Checkout"], config: { use: "screen", path: "props.addon_look.after_skip" },
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
