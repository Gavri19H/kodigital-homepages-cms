import { TEXT_SIZE_PX } from "../../../../public/leadgen/components/typography";
import { KEYS_R7_K2 } from "../../../../public/leadgen/dynamic/keys/r7-k2";
import type { ScalarBinding } from "../types";

// A blank exact size leaves the selected preset (or the role) in charge.
type SizeKey = Exclude<typeof KEYS_R7_K2[number], { record: "section" }>;
export function exactTextSize(path: SizeKey["path"], forTypes?: readonly string[]): ScalarBinding {
  const key = KEYS_R7_K2.find(def => def.path === path)!;
  return {
    kind: "scalar", owner: "part", path, key: key.id, forTypes,
    number: { ...TEXT_SIZE_PX, step: 0.5 }, absentOption: "",
  };
}

export const textWeights = {
  Regular: "regular", "Semi-bold": "semi_bold", Bold: "bold", "Extra bold": "extra_bold", Black: "black",
};
export const weightOptions = Object.entries(textWeights).map(([option, stored]) => ({ option, stored }));
export const bodyWeights = [{ option: "Light", stored: "light" }, ...weightOptions];
