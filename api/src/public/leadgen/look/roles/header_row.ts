// Look role "header_row" (draw-api v1 §5, S5-1). Owner: "the sections are, in the CMS logic, a designless card, and the
// theme define the design language" — the header is a frame element; the theme draws it, nothing here is a default.
// Band: the frame's header region (designs/frame.ts renderHeaderRegion). Row: the logo row inside it
// (components/presets.ts renderHeaderLogo; the no-logo fallback in frame.ts writes the same markup). No states: the
// header is never picked or hovered. The progress row and the step counter belong to other roles.
// CR-S5-3: none of the 7 built-in `#lg-funnel-root …!important` rules targets the band or the row (the header ones in
// default-funnel/styles.ts set max-height on .lg-logo-img only).
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "header_row", label: "Header row", owner: "S5",
  elements: [
    { part: "frame", selector: ".lg-frame-region.lg-frame-header" },
    { part: "frame", selector: ".lg-frame-header > .lg-header > .lg-header-inner" },
  ],
};
