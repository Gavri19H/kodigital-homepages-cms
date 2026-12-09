import { L2_KEYS } from "../../../../../public/leadgen/dynamic/l2/shared/types";
import type { EntrySpecPart } from "./shared";

export const part: EntrySpecPart = {
  entry: "part-tick-box",
  bindings: {},
  pendingReasons: {
    "part-tick-box/action/name-in-reports": "Bound when a stored tick box opens this panel (tick-box routing, L3-16).",
  },
  typeMap: { [`TwoButtonYesNo?props.dyn.${L2_KEYS.tickBox}`]: "part-tick-box" },
};
