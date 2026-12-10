import type { ControlId } from "../../types";

// Shared reason rows of part-iconlist (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-iconlist/content/items": "NEEDS: L4-03b / L1-G4-22. Edit K6b-21 title and line with the K6b-22 icon object, and preserve legacy text lines.",
  "part-iconlist/content/icon-for-every-item": "NEEDS: an icon_list setting for a shared tick, dot or numbered marker.",
  "part-iconlist/style/look": "NEEDS: an icon_list setting for the four list and card looks.",
  "part-iconlist/style/text-size": "NEEDS: an icon_list text size setting. K6b-19 sizes the icon.",
  "part-iconlist/style/alignment": "NEEDS: an icon_list text alignment setting.",
  "part-iconlist/animation/items-appear": "NEEDS: a TextBlock item reveal setting.",
  "part-iconlist/animation/gap-between-items": "NEEDS: a TextBlock item reveal interval.",
  "part-iconlist/action/show-at-most": "NEEDS: a TextBlock item count limit.",
};
