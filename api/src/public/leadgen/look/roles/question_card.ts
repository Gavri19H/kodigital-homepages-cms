import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "question_card", label: "Question card", owner: "S2",
  elements: [{ part: "frame", selector: ".lg-question-card" }],
};
