import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { gapChoices, choices, existing, containerBindings } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

import { columnGridControls } from "./part-columns";

export const entry = "part-grid";

export const bindings: Record<ControlId, Binding> = {
  ...std("part-grid"),
  ...containerBindings("part-grid", "GridContainer"),
  ...columnGridControls(entry, "GridContainer"),
  "part-grid/style/columns-on-phones": {
    kind: "scalar",
    owner: "part",
    path: "props.columnsMobile",
    key: "existing:props.columnsMobile", // content-schema.ts:2007, renderer default at presets.ts:5421
    forTypes: ["GridContainer"],
    absentOption: "1",
    valueMap: [
      { option: "1", stored: 1 },
      { option: "2", stored: 2 },
      { option: "3", stored: 3 },
    ],
  },
  // content-schema.ts:2005–2007 accepts integer counts. presets.ts:5419–5421 supplies the breakpoints' defaults.
  // No page ever drew props.columnsTablet, so saved Grids keep the desktop number on tablets until this is pressed.
  "part-grid/style/columns-on-tablets": {
    ...existing("GridContainer", "props.dyn.tablet_columns", {
      valueMap: choices({ "1": 1, "2": 2, "3": 3, "4": 4 }),
    }), key: "KR6-P07-04", absentFrom: { path: "props.columnsDesktop", missing: 3 }, pruneEmpty: true,
  },
  "part-grid/style/columns-on-desktop": existing("GridContainer", "props.columnsDesktop", {
    absentOption: "3", valueMap: choices({ "2": 2, "3": 3, "4": 4, "5": 5 }),
  }),
  // content-schema.ts:2008 and presets.ts:5291–5299,5422.
  "part-grid/style/space-between-tiles": existing("GridContainer", "props.gap", {
    absentOption: "Medium", valueMap: gapChoices,
  }),
  // content-schema.ts:2009 and presets.ts:5415.
  "part-grid/style/tile-sizes": existing("GridContainer", "props.sizing", {
    absentOption: "All the same", valueMap: choices({ "All the same": "equal", "Fit their content": "auto" }),
  }),
};

export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
