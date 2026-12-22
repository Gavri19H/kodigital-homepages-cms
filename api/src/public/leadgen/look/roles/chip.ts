// Look role "chip" (draw-api v1 §5): a small pill label. Selectors verified in today's code (at c49b65c1):
// - the kicker / category label `.lg-category`: components/presets.ts:5236 (renderTextBlockCategoryLabel, the TextBlock
//   role "category_label" :5358 → part-text); the same markup as renderCategoryLabel :1238 (type CategoryLabel, catalogue
//   part-older: not declared). Built-in rules: designs/default-funnel/styles.ts:1343, :1400, :3181. Known residue
//   (CR-S5-3): a kicker inside a timer-bar sticky area keeps `letter-spacing:.12em!important` from the id-level rule
//   dynamic/l3/timer-bar.ts:27 (`#lg-funnel-root [data-lg-section-id] [data-question-id] > .lg-category`).
// - the plan badge `[data-l9-badge]` (pill: dynamic/l9/plan-css.ts:72; square tag / text only: dynamic/l9/client/style.ts
//   :56-59): drawn by the page script inside the plan's `.l9-info` (dynamic/l9/client/plans.ts:316, buy mode → part-
//   plan-cards, part-checkout) and, in one-tap mode, as a direct child of the `.l9-ribbons` flex row (plans.ts:274 + :282;
//   editor preview dynamic/l9/model.ts:708-710; plan-css.ts:107-108 → part-addon-offer = Checkout mode one_tap).
// Picked: the plan holding the badge (plans.ts aria-checked, or aria-selected as tabs); style.ts:58-59 greys the badge
// of a plan not picked.
import type { RoleDef } from "../roles";

const KICKER = ".lg-category";
const BADGE = "[data-l9-badge]";
const RIBBON_BADGE = ".l9-ribbons > [data-l9-badge]";
const RIBBONS = ".l9-ribbons";

export const role: RoleDef = {
  id: "chip", label: "Chip", owner: "S4",
  elements: [
    { part: "part-text", selector: KICKER },
    { part: "part-plan-cards", selector: BADGE },
    { part: "part-checkout", selector: BADGE },
    { part: "part-addon-offer", selector: RIBBON_BADGE, list: RIBBONS },
  ],
  states: {
    picked: [
      `[data-l9-plan][aria-checked="true"] ${BADGE}`, `[data-l9-plan][aria-selected="true"] ${BADGE}`,
      `[data-l9-plan][aria-checked="true"] ${RIBBON_BADGE}`,
    ].join(", "),
  },
};
