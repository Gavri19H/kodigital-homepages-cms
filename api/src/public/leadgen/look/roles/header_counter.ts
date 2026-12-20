// Step words sit on the counter itself. The numeric ::before inherits its text style from the same host.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "header_counter", label: "Header counter", owner: "S5",
  elements: [{ part: "frame", selector: ".lg-frame-header-counter" }],
};
