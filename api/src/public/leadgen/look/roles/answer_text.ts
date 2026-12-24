// Look role "answer_text" (draw-api v1 §5): the words of an answer. Selectors verified in today's code
// (components/presets.ts): a card's title `.lg-card-title` :2148 (renderCardGrid: part-choice icon cards,
// part-picture-answers, part-car logo/year cards) and :2311 (part-multi-select); a card-layout answer button's title
// `.lg-tscard-title` :898 (buttonInnerContent, from :1859 part-choice / part-car and :1959 part-yes-no); a plain answer
// button's words are a bare text node (:894), so its text element is the button itself — the answer group of a plain
// layout has no data-btn-layout="card" (buttonStyleAttrs :1807, the same switch as the button's lg-tscard class).
// answer_card comes before this role (shape order), so on that shared button these text values win.
// States: the title's picked / hover are the card's (ancestor-state parts first); "&" parts serve the plain button.
import type { RoleDef } from "../roles";

const CARD_TITLE = ".lg-card-title";
const BUTTON_TITLE = ".lg-tscard-title";
const PLAIN_BUTTON = '.lg-answer-group:not([data-btn-layout="card"]) > .lg-btn.lg-btn-answer[data-lg-choice]';

export const role: RoleDef = {
  id: "answer_text", label: "Answer text", owner: "S2",
  elements: [
    { part: "part-choice", selector: CARD_TITLE },
    { part: "part-choice", selector: BUTTON_TITLE },
    { part: "part-choice", selector: PLAIN_BUTTON },
    { part: "part-picture-answers", selector: CARD_TITLE },
    { part: "part-multi-select", selector: CARD_TITLE },
    { part: "part-yes-no", selector: BUTTON_TITLE },
    { part: "part-yes-no", selector: PLAIN_BUTTON },
    { part: "part-car", selector: CARD_TITLE },
    { part: "part-car", selector: BUTTON_TITLE },
    { part: "part-car", selector: PLAIN_BUTTON },
  ],
  // The words of a plain "Other" button; on a card its title is named above already.
  partElements: ["part-choice", "part-car"].map(part => ({ part, selector: PLAIN_BUTTON.replace("[data-lg-choice]", "[data-lg-other-trigger]") })),
  states: {
    picked: `.lg-card.lg-selected ${CARD_TITLE}, .lg-card[aria-checked="true"] ${CARD_TITLE}, ` +
      `.lg-btn-answer.lg-selected ${BUTTON_TITLE}, .lg-btn-answer[aria-checked="true"] ${BUTTON_TITLE}, ` +
      '&.lg-selected, &[aria-checked="true"]',
    hover: `.lg-card:hover ${CARD_TITLE}, .lg-btn-answer:hover ${BUTTON_TITLE}, &:hover`,
  },
};
