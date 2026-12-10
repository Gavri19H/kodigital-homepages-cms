import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { alignment, groupFields, countUpControls, statField, tileRows, statStyle } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-highlight";

export const bindings: Record<ControlId, Binding> = {
  ...std("part-highlight"),
  // highlight/model.ts:38–69 accepts plain text in these four optional fields.
  "part-highlight/content/before-the-number": { ...statField("K6b-34"), absentOption: "" },
  "part-highlight/content/after-the-number": { ...statField("K6b-35"), absentOption: "" },
  "part-highlight/content/label": { ...statField("K6b-36"), absentOption: "" },
  "part-highlight/content/small-line": { ...statField("K6b-37"), absentOption: "" },
  // W2-B: highlight/model.ts readValueRef. props.number (K6b-06) holds one typed number or one picked value; the
  // value-ref widget writes only that path, so a stored range keeps its far end (K6b-30 props.number_to) and its mode.
  "part-highlight/content/the-number": {
    kind: "widget", owner: "part", widget: "value-ref", covers: ["part-highlight/content/the-number"],
    owns: [statField("K6b-06").path], config: { path: statField("K6b-06").path }, forTypes: ["BigNumber"],
  },
  "part-highlight/style/look": {
    ...statField("K6b-07"), valueMap: [
      { option: "Plain", stored: "plain" }, { option: "In a card", stored: "card" },
      { option: "Soft tint", stored: "soft_tint" }, { option: "Circle", stored: "circle" },
      { option: "Solid panel", stored: "solid_panel" }, { option: "Tiles row", stored: "tiles_row" },
      { option: "Number and tiles", stored: "number_and_tiles" },
    ],
  },
  "part-highlight/style/alignment": alignment,
  // highlight/model.ts panel_colour and render.ts panelColour. Absent = the Brand panel drawn today.
  "part-highlight/style/panel-colour": {
    kind: "scalar", owner: "part", path: "props.panel_colour", key: "existing:props.panel_colour", forTypes: ["BigNumber"],
    colour: "theme-role", absentOption: "Theme: Brand",
  },
  // content-schema.ts:2491–2503 and ui-section-studio.ts:12329–12341. All four are explicit width presets.
  "part-highlight/style/width": {
    kind: "scalar", owner: "part", path: "layout.width", key: "existing:layout.width",
    valueMap: [
      { option: "Small", stored: "s" }, { option: "Medium", stored: "m" },
      { option: "Large", stored: "l" }, { option: "Full", stored: "full" },
    ],
  },
  "part-highlight/style/tiles-per-row": {
    ...statField("K6b-38"), valueMap: [
      { option: "1 (stacked rows)", stored: 1 }, { option: "2", stored: 2 },
      { option: "3", stored: 3 }, { option: "4", stored: 4 },
    ],
  },
  "part-highlight/style/inside-a-tile": {
    ...statField("K6b-04"), valueMap: [
      { option: "Value over label", stored: "value_over_label" },
      { option: "Label above, value with icon", stored: "label_above_value_icon" },
    ],
  },
  ...groupFields("part-highlight", "count_up", countUpControls),
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  // highlight/model.ts:177–185 rejects a stored number_to when switching a populated range to one.
  "part-highlight/content/number": "NEEDS: a range editor for K6b-02 and K6b-30. Switching to One number must also clear the far endpoint.",
  "part-highlight/content/or-a-value": "NEEDS: L1-G4-32. The value-ref picker needs a format action and the selected range endpoint.",
  "part-highlight/content/written-as": "NEEDS: L1-G4-32. A format belongs only to the variable branch of the selected ValueRef.",
  "part-highlight/content/tiles-under-the-number": tileRows,
  "part-highlight/action/show-a-tile-only-when": tileRows,
  "part-highlight/style/number-size": statStyle,
  "part-highlight/style/number-weight": statStyle,
  "part-highlight/style/label-position": statStyle,
  "part-highlight/style/tile-labels": statStyle,
  "part-highlight/style/number-colour": statStyle,
  "part-highlight/animation/speed": "NEEDS: L1-G4-21. K6a-08 must follow the count_up widget's enabled state. Creating the group to store speed also turns count-up on.",
  "part-highlight/animation/tiles-appear": "NEEDS: a BigNumber tile reveal setting.",
  "part-highlight/animation/gap-between-tiles": "NEEDS: a BigNumber tile reveal interval.",
  "part-highlight/content/several-stats":
    "NEEDS: a grouped-stat insertion action. Chips emit data-insp-option (render.ts:233). X04 dispatches actions from data-insp-action buttons (engine.ts:1329). " +
    "Studio insert applies defaultProps only to the Stack (ui-section-studio.ts:7046–7054). " +
    "BigNumber children need a number seed (highlight/model.ts:170, conductor register row).",
}, "INLINE");
