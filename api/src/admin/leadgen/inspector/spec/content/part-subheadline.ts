import type { Binding, ControlId } from "../../types";
import { partKey } from "./shared";
import { titleBindings } from "./part-headline";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-subheadline";

export const bindings: Record<ControlId, Binding> = {
  ...titleBindings(entry, "Theme: Muted text"),
  "part-subheadline/content/subheadline": {
    kind: "scalar", owner: "section", path: "subheadline_text", key: "existing:subheadline_text", absentOption: "",
  },
  "part-subheadline/style/look": {
    ...partKey("K6a-04", "Subheadline"), forTypes: ["Subheadline"], absentOption: "Muted line",
    valueMap: [
      { option: "Muted line", stored: "plain" }, { option: "Small capitals", stored: "small_caps" },
      { option: "Strong", stored: "strong" },
    ],
  },
};

export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
