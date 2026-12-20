import type { RoleDef } from "../roles";

const CONTROL = "[data-lg-slide-nav] > button";

export const role: RoleDef = {
  id: "slide_control", label: "Slide control", owner: "S5",
  elements: [
    { part: "part-slides", selector: CONTROL },
    { part: "part-reviews", selector: CONTROL },
    { part: "part-story", selector: CONTROL },
  ],
  // Earlier dashes stay filled. Only the current indicator or selected tab is picked.
  states: { picked: '&[aria-selected="true"], &[aria-current="true"]' },
};
