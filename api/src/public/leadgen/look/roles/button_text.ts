// Look role "button_text" (draw-api v1 §5): the words on the funnel's primary button. Selector verified in today's code
// (public/leadgen/): the label `<span class="lg-btn-label">` inside the Continue button (components/presets.ts
// renderContinueButton :4707, label :4740; ContinueButton → part-button). Scripts that swap the label keep the class
// (dynamic/l3/client/slides.ts:177, dynamic/plan-stages/client/pack.ts:100, dynamic/l4/client/link-copy.ts:98).
// Hover is the button's own (designs/default-funnel/styles.ts:1866): an ancestor state on the label.
import type { RoleDef } from "../roles";

const LABEL = ".lg-btn-label";

export const role: RoleDef = {
  id: "button_text", label: "Button text", owner: "S4",
  elements: [
    { part: "part-button", selector: LABEL },
  ],
  states: {
    hover: `.lg-btn:hover > ${LABEL}`,
  },
};
