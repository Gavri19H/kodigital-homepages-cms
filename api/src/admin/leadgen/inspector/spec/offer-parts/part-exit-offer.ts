import type { Binding, ControlId } from "../../types";
import { FUNNEL_TOKEN_ROLE_LABELS } from "../../../../../public/leadgen/designs/theme";
import { popupPanels } from "../../../../../public/leadgen/dynamic/l7/popups-model";
import { allControlsOf } from "../../engine";
import { exitOffer, exitAction, onScreens, opensWhen, onlyWhen } from "./shared";
import { mechanismRows } from "../pending/mechanisms";
import { part as popupPart } from "../motion/part-popup";
import { P09_RULE_WIDGET } from "../../widgets/r6/p09-ids";

export const entry = exitOffer;

const exitContent = exitOffer + "/content/";
const exitStyle = exitOffer + "/style/";
const popupOwner = "quote-area:popups";

// openPopupRule resolves the rule id AND section id, then passes its row to the binder.
export const bindings: Record<string, Binding> = {
  [opensWhen]: {
    kind: "widget", widget: "rules", owner: popupOwner, covers: [opensWhen, onlyWhen],
    owns: ["rules.$row.trigger", "rules.$row.show_when"], config: { use: "popup-rule" },
  },
  [onScreens]: {
    kind: "widget", widget: "list", owner: popupOwner, covers: [onScreens], owns: ["rules.$row.where"],
    config: { mode: "values", path: "rules.$row.where" },
  },
  [exitAction + "never-right-after-another-pop-up-was-declined"]: {
    kind: "scalar", owner: popupOwner, path: "rules.$row.exit.never_right_after", key: "K9a-28",
  },
  [exitStyle + "shape"]: {
    kind: "scalar", owner: popupOwner, path: "rules.$row.shape", key: "existing:rules[].shape",
    absentOption: "Theme pop-up frame", valueMap: [
      { option: "Card over dimmed page", stored: "card" }, { option: "Sheet from bottom", stored: "sheet" },
      { option: "Full screen", stored: "full" }, { option: "Sheet on phones, card on desktop", stored: "sheet_card" },
      { option: "Small toast", stored: "toast" }, { option: "Side drawer", stored: "side_drawer" },
    ],
  },
  [exitStyle + "panel-colour"]: {
    kind: "scalar", owner: popupOwner, path: "rules.$row.panel", key: "existing:rules[].panel",
    colour: "theme-role", absentOption: "Theme: Cards and pop-ups",
    valueMap: popupPanels.map(role => ({ option: FUNNEL_TOKEN_ROLE_LABELS[role], stored: role })),
  },
  [exitAction + "how-often"]: {
    kind: "scalar", owner: popupOwner, path: "rules.$row.once", key: "existing:rules[].once",
    absentOption: "Once per visitor", valueMap: [
      { option: "Once per visitor", stored: true }, { option: "Once per screen visit", stored: "screen_visit" },
      { option: "Every time", stored: false },
    ],
  },
  // P13 (R6) addressing: the Exit offer view edits the pop-up rule row (primary owner) and the pop-up section the
  // Studio has open. Section columns and section dyn go through the section owner; the claim and decline buttons
  // (ContinueButton with a price_list / other button_action, as in walk's exit pop-ups) are edited in place in the
  // Studio's content by the r6-p13 widget (widgets/r6/p13.ts), which marks the section changed for the Studio Save.
  [exitContent + "small-line-on-top"]: {
    kind: "scalar", owner: "section", path: "subheadline_text", key: "existing:subheadline_text", absentOption: "",
  },
  [exitContent + "headline"]: { kind: "scalar", owner: "section", path: "headline_text", key: "existing:headline_text" },
  [exitContent + "when-an-answer-is-empty-show"]: {
    kind: "widget", widget: "r6-p13", owner: "section", covers: [exitContent + "when-an-answer-is-empty-show"],
    owns: ["dyn.vars_section"], config: { use: "fallback" },
  },
  // K9a-26 / K9a-24 live on the paywall's Checkout (the rule's "On screens"); r6-p13-2 reads and saves that section.
  [exitContent + "show-the-old-and-new-price-of-the-picked-plan"]: {
    kind: "widget", widget: "r6-p13-2", owner: "quote-area:p13-paywall-checkout",
    covers: [exitContent + "show-the-old-and-new-price-of-the-picked-plan", exitOffer + "/animation/new-price"],
    owns: ["summary_look.show_old_new", "summary_look.new_price"], config: {},
  },
  [exitContent + "claim-button"]: {
    kind: "widget", widget: "r6-p13", owner: "section", covers: [exitContent + "claim-button"], owns: [],
    config: { use: "label", target: "claim" },
  },
  [exitContent + "decline-text"]: {
    kind: "widget", widget: "r6-p13", owner: "section", covers: [exitContent + "decline-text"], owns: [],
    config: { use: "label", target: "decline" },
  },
  [exitContent + "price-list-claim-applies"]: {
    kind: "widget", widget: "r6-p13", owner: "section", covers: [exitContent + "price-list-claim-applies"], owns: [],
    config: { use: "list" },
  },
  [exitContent + "offers-in-the-split-without-this-price-list"]: {
    kind: "readonly", source: "computed", describe: "p13-exit-gaps", owner: popupOwner,
  },
  [exitContent + "advanced/part-id"]: { kind: "readonly", source: "computed", describe: "p13-exit-id", owner: popupOwner },
  [exitContent + "advanced/raw-part-data"]: {
    kind: "widget", widget: "r6-p13", owner: popupOwner, covers: [exitContent + "advanced/raw-part-data"], owns: ["rules"],
    config: { use: "raw" },
  },
  [exitStyle + "decline-as"]: {
    kind: "widget", widget: "r6-p13", owner: "section", covers: [exitStyle + "decline-as"], owns: [],
    config: { use: "decline-as" },
  },
  // Section dyn.exit_offer (dynamic/r6-p13/index.ts), drawn by the r6-p13 pack when the pop-up opens and closes.
  [exitOffer + "/animation/how-it-appears"]: {
    kind: "scalar", owner: "section", path: "dyn.exit_offer.appear", key: "KR6-P13-12", absentOption: "Funnel default",
    valueMap: [
      { option: "Funnel default", stored: "default" }, { option: "None", stored: "none" },
      { option: "Fade up", stored: "fade_up" }, { option: "Rise from the bottom", stored: "rise" }, { option: "Pop", stored: "pop" },
    ],
  },
  [exitOffer + "/animation/how-it-leaves"]: {
    kind: "scalar", owner: "section", path: "dyn.exit_offer.leave", key: "KR6-P13-13", absentOption: "Fade out",
    valueMap: [{ option: "Fade out", stored: "fade" }, { option: "Drop down", stored: "drop" }],
  },
  [exitAction + "claim-does"]: {
    kind: "widget", widget: "r6-p13", owner: "section", covers: [exitAction + "claim-does"], owns: [],
    config: { use: "does", target: "claim" },
  },
  [exitAction + "decline-does"]: {
    kind: "widget", widget: "r6-p13", owner: "section", covers: [exitAction + "decline-does"], owns: [],
    config: { use: "does", target: "decline" },
  },
  [exitStyle + "more-placement/fine-tune-position-up-to-48-px-each-way"]: {
    kind: "widget", widget: "r6-p13", owner: "section", covers: [exitStyle + "more-placement/fine-tune-position-up-to-48-px-each-way"],
    // The first press also removes the older pop-up move from this section.
    owns: ["dyn.exit_offer.nudge", "dyn.popup_part.nudge"], config: { use: "nudge" },
  },
  // The pop-up look (rule shape + panel colour) for every exit offer of the funnel, or back to the theme's.
  [exitStyle + "look-for-the-whole-funnel"]: {
    kind: "widget", widget: "r6-p13", owner: popupOwner, covers: [exitStyle + "look-for-the-whole-funnel"], owns: ["rules"],
    config: { use: "funnel-look" },
  },
  [exitAction + "name-in-reports"]: {
    kind: "scalar", owner: "section", path: "dyn.exit_offer.name", key: "KR6-P13-14", absentOption: "",
  },
};

// Ruling C-17b: the Exit offer is a pop-up section, so its placement, saved looks and Show when use the pop-up's own
// store and widgets (P09): section dyn.popup_part (KR6-P09-06…11, drawn by the r6-p09 visitor pack on the pop-up panel)
// and the r6-p09-3 look widget. One store per pop-up section: the Pop-up view and the Exit offer view edit the same
// fields. Show when is the open rule row's show_when (the same field as "Only when"), edited by the P09 rule widget.
const popupPlacement = "part-popup/style/more-placement/";
for (const [from, to] of [
  [popupPlacement + "width-in-its-row", exitStyle + "more-placement/width-in-its-row"],
  [popupPlacement + "height", exitStyle + "more-placement/height"],
  [popupPlacement + "side-by-side-with-the-next-part", exitStyle + "more-placement/side-by-side-with-the-next-part"],
  [popupPlacement + "pull-up-over-the-part-above", exitStyle + "more-placement/pull-up-over-the-part-above"],
  [popupPlacement + "space-above-and-below-overrides-the-section-gap",
    exitStyle + "more-placement/space-above-and-below-overrides-the-section-gap"],
  ["part-popup/content/advanced/saved-looks", exitContent + "advanced/saved-looks"],
] as const) {
  const shared = popupPart.bindings[from];
  if (!shared || (shared.kind !== "scalar" && shared.kind !== "widget")) throw new Error(`P09 no longer binds ${from}`);
  bindings[to] = shared.kind === "widget" ? { ...shared, covers: [to] } : shared;
}
bindings[exitAction + "show-when"] = {
  kind: "widget", widget: P09_RULE_WIDGET, owner: popupOwner, covers: [exitAction + "show-when"],
  owns: ["rules.$row.show_when"], config: { use: "show-when" },
};

const reasons: Record<ControlId, string> = {};
const noNode = "NEEDS: a part node. The Exit offer is a pop-up rule and its pop-up section; this part control acts on a " +
  "stored part (the M01–M05 mechanisms and std() placement) and has no target here.";
for (const id of allControlsOf([exitOffer])) {
  if ((id.startsWith(exitStyle + "more-placement/") || id === exitStyle + "look-for-the-whole-funnel" ||
      id === exitContent + "advanced/saved-looks" || id === exitAction + "show-when") && !Object.hasOwn(bindings, id)) {
    reasons[id] = noNode;
  }
}

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, reasons, "INLINE");
