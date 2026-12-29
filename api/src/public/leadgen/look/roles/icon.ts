import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "icon", label: "Icon", owner: "S4",
  elements: [
    { part: "part-button", selector: ".lg-l4-icon" },
    { part: "part-email", selector: ".lg-field-icon" },
    { part: "part-phone", selector: ".lg-field-icon" },
    { part: "part-free-text", selector: ".lg-field-icon" },
    { part: "part-trust", selector: ".lg-badge-icon" },
    { part: "part-trust", selector: ".lg-secure-badge-icon" },
  ],
};
