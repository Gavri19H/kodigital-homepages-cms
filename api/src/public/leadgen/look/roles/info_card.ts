// Look role "info_card" (draw-api v1 §5): a designless card the theme gives its look — the Card part's panel. Selector
// verified in today's code (public/leadgen/ unless named): `<div class="lg-card-panel">` (components/presets.ts
// renderCardPanel :5713, element :5728, its children :5737; CardPanel → part-card, admin/leadgen/studio/add-part.ts:95,
// dynamic/r6-m02/looks.ts:61). The card controls style this same element, no extra wrapper: card_detail / card_border /
// card_colour are serverAttrs styles on the part root (dynamic/r6-p08/containers.ts:61 / :76, dynamic/l3/options.ts:834);
// base rule designs/default-funnel/styles.ts:2925. Not dynamic/l5/card-look.ts card_look (answer cards `.lg-card`), not
// plan cards (answer_card, CR-S4-3). The panel is block flow (its children spaced by styles.ts:1097), drawn wherever the
// author puts it, so no `list`. No state: the panel has no picked / hover / pressed / off markup.
// Built-in `!important` on it: only display (dynamic/l3/section-layout.ts:49, an empty card stays hidden).
// Inline `!important` on it (CR-S5-3 names): the card's own "pull up" option writes margin-block-start inline
// (dynamic/l3/options.ts:707); it is a part setting, so it beats a theme place.above (part > theme, draw-api §3).
import type { RoleDef } from "../roles";

const PANEL = ".lg-card-panel";

export const role: RoleDef = {
  id: "info_card", label: "Info card", owner: "S4",
  elements: [
    { part: "part-card", selector: PANEL },
    // Price summaries draw only their presentation on this surface.
    { part: "part-checkout", selector: "[data-l9-summary]", only: ["place.variant"] },
    { part: "part-addon-offer", selector: "[data-l9-plan]", only: ["place.variant"] },
  ],
};
