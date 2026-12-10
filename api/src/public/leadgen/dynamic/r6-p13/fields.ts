// P13 (R6): inspector bindings for the Checkout settings this slice adds (keys/r6-p13.ts). Pure data, no imports
// beyond the key list, so the spec files can use it without touching the widget registry.
import type { ScalarBinding } from "../../../../admin/leadgen/inspector/types";
import { KEYS_R6_P13 } from "../keys/r6-p13";

export function p13Field(
  key: string, options: Partial<Pick<ScalarBinding, "absentOption" | "colour" | "valueMap">> = {},
): ScalarBinding {
  const field = KEYS_R6_P13.find(item => item.id === key);
  if (!field) throw new Error(`Unknown P13 key ${key}`);
  return { kind: "scalar", owner: "part", forTypes: ["Checkout"], key, path: field.path, ...options };
}
