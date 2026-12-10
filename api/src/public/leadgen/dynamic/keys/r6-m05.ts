import type { KeyDef } from "./index";

// Storage keys added by full-editor slice M05: ids "KR6-M05-NN" (01, 02, …), owner = the spec lane that binds them.
export const KEYS_R6_M05: readonly KeyDef[] = [
  // Checkout › Style › Width "Narrow card on desktop" (catalogue 60-offers.js:178). Absent = "Fits the screen".
  // Validated and drawn by dynamic/r6-m05/index.ts (option group "checkout_width", Checkout only).
  {
    id: "KR6-M05-01",
    record: "part-type:Checkout",
    path: "props.dyn.checkout_width",
    type: "enum: narrow_desktop",
    owner: "9a",
    status: "new",
    backs: ["part-checkout/style/width"],
  },
];
