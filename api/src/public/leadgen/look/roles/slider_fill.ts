// renderRange, renderStepperRange and renderDualTrackRange draw the fill inside the slider track.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "slider_fill", label: "Slider fill", owner: "S4",
  elements: [{ part: "part-slider", selector: ".lg-range-fill" }],
};
