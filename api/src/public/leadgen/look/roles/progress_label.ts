// Look role "progress_label" (X34): the progress row's step labels — the classic .lg-progress-label and the
// named-steps labels ([data-lg-progress-label]). picked = the active and completed steps ([data-lg-step-on], the
// same steps Theme › Progress "Active and completed steps" colours).
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "progress_label", label: "Progress label", owner: "S2",
  elements: [
    { part: "frame", selector: ".lg-progress-label", within: "progress_row" },
    { part: "frame", selector: "[data-lg-progress-label]", within: "progress_row" },
  ],
  states: { picked: "&[data-lg-step-on]", upcoming: "&[data-lg-progress-label]:not([data-lg-step-on])" },
};
