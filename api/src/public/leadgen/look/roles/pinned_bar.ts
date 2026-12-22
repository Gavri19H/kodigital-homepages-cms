// Look role "pinned_bar" (draw-api v1 §5, S5-2). Owner: "the sections are, in the CMS logic, a designless card, and the
// theme define the design language" — a pinned bar is a designless surface; the theme draws it, nothing here is a default.
// Every pinned surface: a pinned group (a Stack / GridContainer / Columns / CardPanel with dyn.stick; the newer-engine
// client sets data-lg-stick on it in dynamic/l3/client/stick.ts decorateComponent, and parts-layout maps those
// containers to part-sticky), a continue button stuck to the top or bottom (components/presets.ts renderContinueButton,
// decorated the same way) and the sticky progress row (designs/frame.ts renderProgressRegion). stick.ts marks an
// active edge only after the part's wait. The frame uses its own sticky class.
// CR-S5-3: stick.ts `[data-lg-stick-fixed]{margin:0!important;width:…!important}` is attribute-level, so a stored
// place.* (margin) or size.width / size.max_width beats it and moves or resizes a fixed pinned group or button.
// CR-S5-3: default-funnel/styles.ts pinnedButtonCss `:is(#lg-funnel-root,.lg-preview) …[data-lg-pin-sizing]{left, right,
// margin-inline, width, max-width, bottom !important}` (and its [data-l4-width="fit"] width) out-weighs the button's
// place.left / place.right / size.width / size.max_width when the pinned button has a pin sizing.
import type { RoleDef } from "../roles";

const STICKY_PROGRESS = ".lg-frame-progress.lg-frame-progress--sticky";
// The fade belongs to the section or preview, outside the pinned button (default-funnel/styles.ts:814,829).
const BOTTOM_BUTTON = ':is([data-lg-pin="bottom"],[data-lg-pin][data-lg-stick-fixed="bottom"])';
const VISIBLE_FADE = '[data-lg-pin-fade]:not([hidden],[data-lg-stick-hidden],[data-l4-wait-hidden],[data-l4-answer-hidden],[data-lg-motion="pending"])';

export const role: RoleDef = {
  id: "pinned_bar", label: "Pinned bar", owner: "S5",
  elements: [
    { part: "part-sticky", selector: ".lg-stack[data-lg-stick]" },
    { part: "part-sticky", selector: ".lg-grid-container[data-lg-stick]" },
    { part: "part-sticky", selector: ".lg-columns[data-lg-stick]" },
    { part: "part-sticky", selector: ".lg-card-panel[data-lg-stick]" },
    { part: "part-button", selector: ".lg-continue[data-lg-stick]" },
    {
      part: "page",
      selector: `:is([data-lg-section],.lg-preview:not(#lg-funnel-root)):has(${BOTTOM_BUTTON}${VISIBLE_FADE})`,
      pseudo: "::before",
      only: ["box.overlay.height", "box.overlay.stop", "box.overlay.colour"],
    },
    { part: "frame", selector: STICKY_PROGRESS },
  ],
  states: {
    stuck: `&[data-lg-stick-active], ${STICKY_PROGRESS}`,
  },
};
