// Look role "footer_row" (draw-api v1 §5, S5-4b). Owner: "the sections are, in the CMS logic, a designless card, and
// the theme define the design language" — the footer is a frame element; the theme draws it, nothing here is a default.
// Band: the frame's footer region. Both footer paths draw the same outer box: the older one (designs/frame.ts
// renderFooterRegion → region("footer", "lg-frame-footer …")) and the newer block footer (renderFooterV2, classes
// "lg-frame-footer lg-frame-footer2 …"). Today's footer Style controls (background, text, font, text size) are drawn
// on this box (default-funnel/styles.ts `.lg-frame-footer2` rule reading footerScopeStyle's --lg-footer-* values).
// No states: the footer is never picked or hovered.
// CR-S5-3: none of the built-in `#lg-funnel-root …!important` rules (default-funnel/styles.ts, dynamic/l9,
// dyn-legacy.generated.ts) targets the footer region.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "footer_row", label: "Footer row", owner: "S5",
  elements: [{ part: "frame", selector: ".lg-frame-region.lg-frame-footer" }],
};
