import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { iconList, partKey } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-iconlist";

export const bindings: Record<ControlId, Binding> = {
  ...std(iconList),
  // l3/options.ts:769–792 reads these fields from a body TextBlock's existing icon_list group.
  [iconList + "/style/columns-on-phones"]: {
    ...partKey("K6b-18", "TextBlock"), valueMap: [{ option: "1", stored: 1 }, { option: "2", stored: 2 }],
  },
  [iconList + "/style/icon-size"]: {
    ...partKey("K6b-19", "TextBlock"), absentOption: "Medium", valueMap: [
      { option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }, { option: "Large", stored: "large" },
    ],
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
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  // presets.ts:5012–5021 draws one item per props.text line until explicit K6b-21 rows are supplied.
  [iconList + "/content/items"]: "NEEDS: L4-03b / L1-G4-22. Edit K6b-21 title and line with the K6b-22 icon object, and preserve legacy text lines.",
  [iconList + "/content/icon-for-every-item"]: "NEEDS: an icon_list setting for a shared tick, dot or numbered marker.",
  [iconList + "/style/look"]: "NEEDS: an icon_list setting for the four list and card looks.",
  [iconList + "/style/text-size"]: "NEEDS: an icon_list text size setting. K6b-19 sizes the icon.",
  [iconList + "/style/alignment"]: "NEEDS: an icon_list text alignment setting.",
  // l3/options.ts:502–503 restricts limit to containers and choices. iconlist/client/pack.ts:89–94 times only the ticks.
  [iconList + "/animation/items-appear"]: "NEEDS: a TextBlock item reveal setting.",
  [iconList + "/animation/gap-between-items"]: "NEEDS: a TextBlock item reveal interval.",
  [iconList + "/action/show-at-most"]: "NEEDS: a TextBlock item count limit.",
}, "INLINE");
