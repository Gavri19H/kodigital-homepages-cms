import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "price", label: "Price", owner: "S4",
  elements: [
    { part: "part-plan-cards", selector: "[data-l9-price]" },
    { part: "part-checkout", selector: "[data-l9-price]" },
    { part: "part-addon-offer", selector: "[data-l9-price]" },
  ],
};
