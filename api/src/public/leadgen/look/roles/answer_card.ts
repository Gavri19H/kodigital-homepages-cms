// Look role "answer_card" (draw-api v1 §5; §10 CR-S4-3): one answer the visitor picks — a card of a card grid, an
// answer button of an answer group, a plan of the plan cards / checkout. Selectors verified in today's code
// (components/presets.ts unless named): card grid `.lg-card-grid` :2185 / :2320 > `.lg-card[data-lg-choice]` :2139
// (renderCardGrid: IconCardAnswerGrid :2238 → part-choice, ImageCardAnswerGrid :2246 → part-picture-answers, vehicle
// logo/year cards :2733 / :2794 → part-car) and :2304 (MultiChoiceCardGroup → part-multi-select); answer group
// `.lg-answer-group` :1900 / :1964 > `.lg-btn.lg-btn-answer[data-lg-choice]` :1859 (ButtonAnswerGroup → part-choice,
// vehicle buttons :2725 / :2793 → part-car) and :1957 (TwoButtonYesNo → part-yes-no); plans `[data-l9-plan]`
// (dynamic/l9/client/plans.ts:241, dynamic/l9/model.ts:716; Checkout → part-checkout, part-plan-cards). Entries per
// type: dynamic/r6-m02/looks.ts:142 and :83. Picked: runtime/render.ts:21 + :132 (`.lg-selected`, aria-checked);
// plans: plans.ts:154 + :243 (aria-checked, or aria-selected when shown as tabs).
import type { RoleDef } from "../roles";

const CARD = ".lg-card-grid > .lg-card[data-lg-choice]";
const BUTTON = ".lg-answer-group > .lg-btn.lg-btn-answer[data-lg-choice]";
// choice-look-css.ts supplies the picture-right grid. media-markup.ts stacks only tiles with a visible photo.
const OWN = ":where([data-l2-look=picture_right] > button,[data-l2-tile] > :is(:has(> [data-l2-media=picture]),:has(> .lg-card-img):not(:has(> .lg-l2-media))))";
const FLOW = `:not(${OWN})`;
const PLAN = "[data-l9-plan]";
// R-k (fix1e): the row-based containers the cards sit in (designs/default-funnel/styles.ts `.lg-card-grid` and
// `.lg-answer-group`: display grid; r6-p02/multi-css.ts: the stacked flex column; l9/plan-css.ts `.l9-plans`: flex wrap,
// and the editor preview's plans row, l9/model.ts), so the gap between cards spaces rows, never cards of one row.
const CARD_LIST = ".lg-card-grid";
const BUTTON_LIST = ".lg-answer-group";
const PLAN_LIST = ".l9-plans";
// X56: the picked tick of a picture answer is drawn after its label, as the saved theme's card look draws it
// (dynamic/l5/card-look.ts selectedCss), on the picture-answer grid only.
const PICTURE_LABEL = ':where([data-component-type="ImageCardAnswerGrid"] > *) > .lg-card-img + .lg-card-title';

export const role: RoleDef = {
  id: "answer_card", label: "Answer card", owner: "S2",
  elements: [
    { part: "part-choice", selector: CARD + FLOW, list: CARD_LIST },
    { part: "part-choice", selector: CARD + OWN, list: CARD_LIST, ownLayout: true },
    { part: "part-choice", selector: BUTTON + FLOW, list: BUTTON_LIST },
    { part: "part-choice", selector: BUTTON + OWN, list: BUTTON_LIST, ownLayout: true },
    { part: "part-picture-answers", selector: CARD + FLOW, tick: PICTURE_LABEL, list: CARD_LIST },
    { part: "part-picture-answers", selector: CARD + OWN, tick: PICTURE_LABEL, list: CARD_LIST, ownLayout: true },
    { part: "part-multi-select", selector: CARD + FLOW, list: CARD_LIST },
    { part: "part-multi-select", selector: CARD + OWN, list: CARD_LIST, ownLayout: true },
    { part: "part-yes-no", selector: BUTTON + FLOW, list: BUTTON_LIST },
    { part: "part-yes-no", selector: BUTTON + OWN, list: BUTTON_LIST, ownLayout: true },
    { part: "part-car", selector: BUTTON + FLOW, list: BUTTON_LIST },
    { part: "part-car", selector: BUTTON + OWN, list: BUTTON_LIST, ownLayout: true },
    { part: "part-car", selector: CARD + FLOW, list: CARD_LIST },
    { part: "part-car", selector: CARD + OWN, list: CARD_LIST, ownLayout: true },
    { part: "part-plan-cards", selector: PLAN, list: PLAN_LIST },
    { part: "part-checkout", selector: PLAN, list: PLAN_LIST },
  ],
  states: {
    picked: '&.lg-selected, &[aria-checked="true"], &[aria-selected="true"]',
    hover: "&:hover",
  },
};
