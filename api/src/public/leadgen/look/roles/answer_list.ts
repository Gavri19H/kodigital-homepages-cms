// The answer containers (draw-api v2 §12, CR-S4-6). The items and their row spacing stay in answer_card.
import type { RoleDef } from "../roles";

const CARD_LIST = ".lg-card-grid";
const BUTTON_LIST = ".lg-answer-group";
const PLAN_LIST = ".l9-plans";

export const role: RoleDef = {
  id: "answer_list", label: "Answer list", owner: "S4",
  elements: [
    { part: "part-choice", selector: CARD_LIST },
    { part: "part-choice", selector: BUTTON_LIST },
    { part: "part-picture-answers", selector: CARD_LIST },
    { part: "part-multi-select", selector: CARD_LIST },
    { part: "part-yes-no", selector: BUTTON_LIST },
    { part: "part-car", selector: BUTTON_LIST },
    { part: "part-car", selector: CARD_LIST },
    { part: "part-plan-cards", selector: PLAN_LIST },
    { part: "part-checkout", selector: PLAN_LIST },
  ],
  // A car question drawn as a dropdown list (presets.ts renderVehicleDropdown): every Model, and a Make or Year asked as a list.
  partElements: [".lg-vehicle-dropdown", ".lg-searchable-dropdown[data-lg-vehicle]"].map(selector => ({ part: "part-car", selector })),
};
