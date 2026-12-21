// Look role "answer_picture" (draw-api v1 §5): the picture or icon of an answer card. Selectors verified in today's
// code (components/presets.ts, renderCardGrid): the picture `.lg-card-img` :2099 and its "Image" slot before one is
// picked `.lg-card-img-placeholder` :2096 (ImageCardAnswerGrid → part-picture-answers), the icon `.lg-card-icon` :2058
// (IconCardAnswerGrid → part-choice; an image card without an image falls back to it, :2098). Vehicle cards draw
// their own logo (`.lg-card-logo` :2635), not one of these. No states.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "answer_picture", label: "Answer picture", owner: "S2",
  elements: [
    { part: "part-choice", selector: ".lg-card-icon" },
    { part: "part-picture-answers", selector: ".lg-card-img" },
    { part: "part-picture-answers", selector: ".lg-card-img-placeholder" },
    { part: "part-picture-answers", selector: ".lg-card-icon" },
  ],
};
