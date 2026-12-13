import { KEYS_FB3_CONTENT } from "../../../../../public/leadgen/dynamic/keys/fb3-content";
import { TEXT_SIZE_PX } from "../../../../../public/leadgen/components/typography";
import type { ScalarBinding } from "../../types";
import { bodyWeights } from "../typography";

export function contentField(id: string, options: Partial<ScalarBinding>): ScalarBinding {
  const key = KEYS_FB3_CONTENT.find(def => def.id === "KFB3-C-" + id);
  if (!key) throw new Error("Unknown content key " + id);
  const forTypes = key.record.startsWith("part-type:") ? [key.record.slice("part-type:".length)] : undefined;
  return { kind: "scalar", owner: "part", key: key.id, path: key.path, forTypes, pruneEmpty: true, ...options };
}
export const localColour = { colour: "theme-role", absentOption: "Automatic" } as const;
export const exactSize = { number: { ...TEXT_SIZE_PX, step: 0.5 }, absentOption: "" };
export const localWeight = { absentOption: "Automatic", valueMap: bodyWeights };
export function pixels(min: number, max: number) {
  return { number: { min, max, step: 1 }, absentOption: "" };
}
