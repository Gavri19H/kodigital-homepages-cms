// Look role "answer_picture" (draw-api v1 §5): the picture or icon of an answer card. Selectors verified in today's
// code (components/presets.ts, renderCardGrid): the picture `.lg-card-img` :2099 and its "Image" slot before one is
// picked `.lg-card-img-placeholder` :2096 (ImageCardAnswerGrid → part-picture-answers), the icon `.lg-card-icon` :2058
// (IconCardAnswerGrid → part-choice; an image card without an image falls back to it, :2098). Vehicle cards draw
// their own logo (`.lg-card-logo` :2635), not one of these. No states.
import type { RoleDef } from "../roles";
import { WRONG_ANSWER } from "./answer_card";

export const role: RoleDef = {
  id: "answer_picture", label: "Answer picture", owner: "S2",
  elements: [
    { part: "part-choice", selector: ".lg-l2-media" },
    { part: "part-multi-select", selector: ".lg-l2-media" },
    { part: "part-yes-no", selector: ".lg-l2-media" },
    { part: "part-tick-box", selector: ".lg-l2-media" },

    { part: "part-choice", selector: ".lg-card-icon", outOfFlowBefore: ".lg-card-check,.lg-card-badge" },
    { part: "part-picture-answers", selector: ".lg-card-img", outOfFlowBefore: ".lg-card-check,.lg-card-badge" },
    { part: "part-picture-answers", selector: ".lg-card-img-placeholder", outOfFlowBefore: ".lg-card-check,.lg-card-badge" },
    { part: "part-picture-answers", selector: ".lg-card-icon", outOfFlowBefore: ".lg-card-check,.lg-card-badge" },
  ],
  states: {
    pressed: "[data-lg-choice]:active &",
    wrong: WRONG_ANSWER,
  },
};
