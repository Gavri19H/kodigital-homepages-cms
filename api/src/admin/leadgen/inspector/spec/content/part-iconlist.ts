import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { iconList, partKey, textLookField } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-iconlist";

export const bindings: Record<ControlId, Binding> = {
  ...std(iconList),
  [iconList + "/content/items"]: {
    kind: "widget", owner: "part", widget: "r6-p05-3", forTypes: ["TextBlock"],
    covers: [iconList + "/content/items"], owns: ["props.dyn.icon_list.items"],
  },
  [iconList + "/content/icon-for-every-item"]: {
    ...partKey("KR6-P05-20", "TextBlock"), forTypes: ["TextBlock"], absentOption: "Each its own",
    valueMap: [{ option: "Each its own", stored: "each" }, { option: "Tick ✓", stored: "tick" },
      { option: "Dot", stored: "dot" }, { option: "Number", stored: "number" }],
  },
  [iconList + "/style/look"]: {
    kind: "widget", owner: "part", widget: "r6-p05-3", forTypes: ["TextBlock"], covers: [iconList + "/style/look"],
    owns: ["props.dyn.icon_list_style.look"],
    config: { path: "props.dyn.icon_list_style.look", fallback: "tiles", pictures: true, options: [
      { option: "Tick list", stored: "tick_list", mini: "m-col" },
      { option: "Tiles, 2 across", stored: "tiles", mini: "m-g2" },
      { option: "Cards", stored: "cards", mini: "m-card" },
      { option: "Rows with lines", stored: "lines", mini: "m-radio" },
    ] },
  },
  [iconList + "/style/text-size"]: textLookField("size", {
    forTypes: ["TextBlock"], absentOption: "Medium",
    valueMap: [{ option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }, { option: "Large", stored: "large" }],
  }),
  // r6-p05/iconlist.ts readStyle: the row cap, reveal and centring are this list's own settings (KR6-P05-22..25),
  // drawn by its serverAttrs on the visitor page, Studio canvas and Play. Absent = all rows, All at once, Left.
  [iconList + "/action/show-at-most"]: {
    ...partKey("KR6-P05-22", "TextBlock"), forTypes: ["TextBlock"], number: { min: 1, max: 50, step: 1 },
  },
  [iconList + "/animation/items-appear"]: {
    ...partKey("KR6-P05-23", "TextBlock"), forTypes: ["TextBlock"], absentOption: "All at once",
    valueMap: [{ option: "One by one", stored: "one_by_one" }],
    clears: { "All at once": [partKey("KR6-P05-24", "TextBlock").path] },
  },
  [iconList + "/animation/gap-between-items"]: {
    ...partKey("KR6-P05-24", "TextBlock"), forTypes: ["TextBlock"], absentOption: "0.3", number: { min: 0.1, max: 5, step: 0.05 },
    showIf: { control: iconList + "/animation/items-appear", equals: ["One by one"] },
  },
  [iconList + "/style/alignment"]: {
    ...partKey("KR6-P05-25", "TextBlock"), forTypes: ["TextBlock"], absentOption: "Left",
    valueMap: [{ option: "Centre", stored: "center" }],
  },
  // l3/options.ts:769–792 reads these fields from a body TextBlock's existing icon_list group.
  [iconList + "/style/columns-on-phones"]: {
    ...partKey("K6b-18", "TextBlock"), valueMap: [{ option: "1", stored: 1 }, { option: "2", stored: 2 }],
  },
  [iconList + "/style/icon-size"]: {
    ...partKey("K6b-19", "TextBlock"), absentOption: "Medium", valueMap: [
      { option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }, { option: "Large", stored: "large" },
    ],
  },
  [iconList + "/style/space-between-icon-and-words"]: {
    ...partKey("KR6-P05-26", "TextBlock"), absentOption: "", number: { min: 0, max: 60, step: 1 },
  },
  [iconList + "/style/icon-colour"]: {
    ...partKey("K6b-23", "TextBlock"), colour: "theme-role", absentOption: "Theme: Success",
  },
  [iconList + "/animation/ticks"]: {
    ...partKey("K6b-20", "TextBlock"), absentOption: "Shown",
    valueMap: [{ option: "Shown", stored: "shown" }, { option: "Tick in one by one", stored: "tick_one_one" }],
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
