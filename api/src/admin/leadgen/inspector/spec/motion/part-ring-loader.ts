import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import type { ScalarBinding } from "../../types";
import type { EntrySpecPart } from "./shared";

const entry = "part-ring-loader";

function ringKey(id: string): ScalarBinding {
  const key = KEYS_7A.find(def => def.id === id);
  if (!key || key.record !== "part-type:Visual") throw new Error(`Missing Visual key ${id}`);
  return {
    kind: "scalar", owner: "part", forTypes: ["Visual"], key: key.id, path: key.path,
    ...(key.drawnStart !== undefined && { seed: "drawn" }),
  };
}

export const part: EntrySpecPart = {
  entry,
  bindings: {
    // dynamic/l6/visual-model.ts:77,385 accepts ring / dot / half; dynamic/l6/client/ring.ts:11,46 draws an absent
    // look as today's plain ring, so "Ring" is the absent option (a stored "ring" also reads Ring; picking it removes the path).
    "part-ring-loader/style/look": {
      ...ringKey("K7a-75"), absentOption: "Ring",
      valueMap: [
        { option: "Ring", stored: "ring" }, { option: "Ring with dot", stored: "dot" }, { option: "Half ring", stored: "half" },
      ],
    },
  },
  pendingReasons: {},
  // dynamic/l6/visual-model.ts:8 — the ring loader is the Visual whose props.kind is "ring".
  typeMap: { "Visual:ring": entry },
};
