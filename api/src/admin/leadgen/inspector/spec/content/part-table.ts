import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { table, partKey, columnHeadings, columnsPath, tableRows, rowsPath } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-table";

export const bindings: Record<ControlId, Binding> = {
  ...std(table),
  // table/model.ts:29–39,68–87. The label column counts toward the stored width.
  [columnHeadings]: {
    kind: "widget", owner: "part", widget: "list", covers: [columnHeadings], owns: [columnsPath],
    config: { mode: "values", path: columnsPath, max: 5, row: "text" },
  },
  // table/model.ts:42–87. The list uses the saved headings and edits each cell's text in place, preserving its spans.
  [tableRows]: {
    kind: "widget", widget: "list", covers: [tableRows], owns: [rowsPath],
    config: { mode: "values", path: rowsPath, max: 30, row: { fields: [] } },
  },
  // table/model.ts:119–137 accepts these explicit styles. Their KeyDefs seed newly added Tables.
  [table + "/style/look"]: {
    ...partKey("K6b-16", "Table"), valueMap: [
      { option: "Lines", stored: "lines" }, { option: "Striped", stored: "striped" }, { option: "Card", stored: "card" },
    ],
  },
  [table + "/style/text-size"]: {
    ...partKey("K6b-32", "Table"), valueMap: [{ option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }],
  },
  [table + "/style/alignment"]: {
    ...partKey("K6b-33", "Table"), valueMap: [{ option: "Left", stored: "left" }, { option: "Centre", stored: "centre" }],
  },
  [table + "/animation/rows-appear"]: {
    ...partKey("K6b-17", "Table"), absentOption: "All at once", valueMap: [{ option: "One by one", stored: "one_by_one" }],
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  [table + "/content/values-from-answers"]: "NEEDS: L1-G4-22 / K6b-15. The values picker must edit the selected cell's spans. The part values widget owns props.dyn.vars.",
  [table + "/style/last-column"]: "NEEDS: a theme-role picker for the K6b-41 choice Bold, in a theme colour.",
}, "INLINE");
