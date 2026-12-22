// Look role "divider" (draw-api v1 §5, S5-4b). Owner: "the sections are, in the CMS logic, a designless card, and the
// theme define the design language" — the divider is a designless line; the theme draws it, nothing here is a default.
// part-divider = a Spacer drawn as a line (components/presets.ts renderSpacer): div.lg-spacer.lg-spacer-line (the part
// root; Height is its inline height) > span (the line itself: inline border-top from the card border). Today's Line,
// Line width and Line colour controls draw on that span (dynamic/l3/client/parts.ts dividerLookStyle /
// dividerColourStyle: border-top width/style/colour, width). With a word in the middle the span becomes
// .lg-divider-row (border-top:0) and the line is drawn by its two .lg-divider-stroke children instead.
// No states: a divider is never picked or hovered.
// CR-S5-3: none of the built-in `#lg-funnel-root …!important` rules targets these elements (the divider's own
// !important rules in l3/client/parts.ts are unscoped, so a look rule beats them).
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "divider", label: "Divider", owner: "S5",
  elements: [
    { part: "part-divider", selector: ".lg-spacer.lg-spacer-line" },
    { part: "part-divider", selector: ".lg-spacer.lg-spacer-line > span:not(.lg-divider-row)", sizedItem: "shrink" },
    { part: "part-divider", selector: ".lg-spacer-line > .lg-divider-row > .lg-divider-stroke" },
  ],
};
