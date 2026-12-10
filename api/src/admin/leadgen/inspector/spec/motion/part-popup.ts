import { flattenComponents, type LeadgenSectionContent } from "../../../../../public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../../../../../public/leadgen/components/registry";
import { KEYS_7B } from "../../../../../public/leadgen/dynamic/keys/7b";
import type { Binding, ScalarBinding, ValueMapEntry, WidgetBinding } from "../../types";
import { POPUP_RULE_OWNER, P09_LOOK_WIDGET, P09_RULE_WIDGET, P09_SECTION_WIDGET } from "../../widgets/r6/p09-ids";
import type { EntrySpecPart } from "./shared";

const entry = "part-popup";
const content = `${entry}/content/`;
const style = `${entry}/style/`;
const placement = `${style}more-placement/`;
const motion = `${entry}/animation/`;
const action = `${entry}/action/`;

// The saved theme's pop-up settings these rows name in the key index (K7b-23 and K7b-24 back them).
// dynamic/l7/theme-popups.ts popupThemeValues keeps takes 0.1–2 s and page_behind dims / dims_blurs; absent = Dims, no set time.
function themeKey(id: string, rest: Partial<ScalarBinding>): ScalarBinding {
  const key = KEYS_7B.find(item => item.id === id);
  if (!key || key.record !== "theme") throw new Error(`Missing theme key ${id}`);
  return { kind: "scalar", owner: "theme", key: key.id, path: key.path, ...rest };
}

// P09: the view opens on the pop-up SECTION (display_mode popup; outline.ts openView(..., { owner: "section" })).
// Settings without a field of their own are stored on that section in dyn_json.popup_part (KR6-P09-03…17,
// dynamic/r6-p09/model.ts validatePopupPart; absent by default). The question text is the section's own headline.
function popupField(n: string, field: string, rest: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "section", path: `dyn.popup_part.${field}`, key: `KR6-P09-${n}`, ...rest };
}
const map = (pairs: Record<string, unknown>): ValueMapEntry[] =>
  Object.entries(pairs).map(([option, stored]) => ({ option, stored }));

// One widget id per behaviour family; config.use names the control it draws (widgets/r6/p09.ts).
function sectionWidget(id: string, use: string, owns: readonly string[] = []): WidgetBinding {
  return { kind: "widget", widget: P09_SECTION_WIDGET, owner: "section", covers: [id], owns, config: { use } };
}
// C-9: the rule whose popup is this section, found through the opened funnel, else the funnels that use the section.
function ruleWidget(id: string, use: string, owns: readonly string[] = ["rule"]): WidgetBinding {
  return { kind: "widget", widget: P09_RULE_WIDGET, owner: POPUP_RULE_OWNER, covers: [id], owns, config: { use } };
}
function lookWidget(id: string, use: string): WidgetBinding {
  return { kind: "widget", widget: P09_LOOK_WIDGET, owner: "section", covers: [id], owns: ["dyn.popup_part"], config: { use } };
}

const bindings: Record<string, Binding> = {
  [`${entry}/animation/takes`]: themeKey("K7b-23", { number: { min: 0.1, max: 2, step: 0.1 } }),
  [`${entry}/animation/page-behind`]: themeKey("K7b-24", {
    absentOption: "Dims", valueMap: [{ option: "Dims and blurs", stored: "dims_blurs" }],
  }),
  // Content: the pop-up's question is the section headline (QuestionHeadline binds section_headline); its answers
  // are the section's answer buttons or the question part's choices, edited on their own part in the Studio.
  [content + "question"]: { kind: "scalar", owner: "section", path: "headline_text", key: "existing:headline_text" },
  [content + "answers"]: sectionWidget(content + "answers", "answers"),
  [content + "save-the-answer-as"]: sectionWidget(content + "save-the-answer-as", "save-as"),
  [content + "other-parts-in-the-pop-up"]: sectionWidget(content + "other-parts-in-the-pop-up", "add-part"),
  // Bound titles take their values from the section's dyn.vars_section (dynamic/l1/section-vars.ts).
  [content + "values-from-answers"]: {
    kind: "widget", widget: "dyn-group", owner: "section", covers: [content + "values-from-answers"],
    owns: ["dyn.vars_section"], config: { groupKey: "vars_section" },
  },
  [content + "advanced/part-id"]: { kind: "readonly", source: "computed", owner: "section", describe: "r6-p09:popup-id" },
  [content + "advanced/raw-part-data"]: sectionWidget(content + "advanced/raw-part-data", "raw", ["dyn.popup_part"]),
  [content + "advanced/saved-looks"]: lookWidget(content + "advanced/saved-looks", "saved"),
  // Style
  [style + "buttons-in-the-pop-up"]: sectionWidget(style + "buttons-in-the-pop-up", "buttons", ["dyn.popup_part.buttons"]),
  [style + "button-look"]: popupField("04", "button_look", {
    absentOption: "Filled", valueMap: map({ Outline: "outline", Soft: "soft", "Text link": "text_link" }),
  }),
  [style + "shape"]: ruleWidget(style + "shape", "shape"),
  [style + "panel-colour"]: ruleWidget(style + "panel-colour", "panel"),
  // Absent = the theme's pop-up frame decides (K7b-27); neither chip is pressed until the person picks one.
  [style + "close-button"]: popupField("05", "close", { valueMap: map({ Hidden: "none", "× top right": "top_right" }) }),
  [placement + "width-in-its-row"]: popupField("06", "width", {
    absentOption: "Auto", valueMap: map({ Small: "s", Medium: "m", Large: "l", Full: "full" }),
  }),
  [placement + "height"]: lookWidget(placement + "height", "height"),
  [placement + "side-by-side-with-the-next-part"]: popupField("08", "side_by_side", {
    absentOption: "No", valueMap: map({ "Yes (up to 3 in a row)": true }),
  }),
  [placement + "fine-tune-position-up-to-48-px-each-way"]: lookWidget(placement + "fine-tune-position-up-to-48-px-each-way", "nudge"),
  [placement + "pull-up-over-the-part-above"]: popupField("10", "pull_up", {
    absentOption: "None", valueMap: map({ Small: "sm", Medium: "md", Large: "lg" }),
  }),
  [placement + "space-above-and-below-overrides-the-section-gap"]: popupField("11", "space", {
    absentOption: "Section gap",
    valueMap: map({ None: "none", "Extra small": "xs", Small: "s", Medium: "m", Large: "l", "Extra large": "xl" }),
  }),
  [style + "look-for-the-whole-funnel"]: lookWidget(style + "look-for-the-whole-funnel", "funnel-look"),
  // Animation
  [motion + "how-it-appears"]: popupField("13", "appear", {
    absentOption: "Funnel default", valueMap: map({ None: "none", "Fade up": "fade_up", "Rise from the bottom": "rise", Pop: "pop" }),
  }),
  [motion + "how-it-leaves"]: popupField("14", "leave", { absentOption: "Fade out", valueMap: map({ "Drop down": "drop" }) }),
  // Action
  [action + "opens-when"]: ruleWidget(action + "opens-when", "trigger"),
  [action + "how-often"]: ruleWidget(action + "how-often", "once"),
  [action + "pauses-while-open"]: ruleWidget(action + "pauses-while-open", "pauses", []),
  [action + "after-an-answer"]: sectionWidget(action + "after-an-answer", "after", ["dyn.popup_part.go_to"]),
  [action + "if-another-pop-up-is-open"]: ruleWidget(action + "if-another-pop-up-is-open", "overlap"),
  [action + "show-when"]: ruleWidget(action + "show-when", "show-when"),
  [action + "events-it-sends"]: sectionWidget(action + "events-it-sends", "events"),
  [action + "name-in-reports"]: popupField("16", "name", { absentOption: "" }),
};

export const part: EntrySpecPart = {
  entry,
  // l7/show-as.ts:23–34 stores display_mode on the section. Its children keep their ordinary part entries.
  bindings,
  pendingReasons: {},
  typeMap: {},
};

export function popupQuestionOf(content: LeadgenSectionContent): { qid: string; type: string } | null {
  const question = flattenComponents(content.components).find(
    part => part && COMPONENT_CATALOG[part.type]?.category === "question",
  );
  return question ? { qid: question.question_id, type: question.type } : null;
}
