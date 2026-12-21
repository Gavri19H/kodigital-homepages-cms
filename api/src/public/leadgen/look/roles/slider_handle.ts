// rangeHandle gives both ends of a two-handle slider the same base class as a single handle.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "slider_handle", label: "Slider handle", owner: "S4",
  elements: [{ part: "part-slider", selector: ".lg-range-handle" }],
};
