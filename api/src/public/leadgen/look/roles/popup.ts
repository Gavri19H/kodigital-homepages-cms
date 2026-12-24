// Look role "popup" (draw-api v1 §5, S5-4). Owner: "the sections are, in the CMS logic, a designless card, and the
// theme define the design language" — a pop-up is a designless surface; the theme draws it, nothing here is a default.
// Page-level surfaces, theme scope only in v1 (draw-api §10 CR-S5-2). The pop-up box: the section moved into the
// fixed host inside #lg-funnel-root (dynamic/l7/client/popup.ts open: its corners, shadow and Panel colour are drawn on
// this section, dynamic/l7/theme-popups.ts too); the host itself is a see-through full-screen layer and the backdrop
// is not the box. The exit offer is a pop-up section in the same host (dynamic/r6-p13/client/pack.ts). The answer
// toast (dynamic/l2/client/after-answer.ts); the r6-p11 toast copy ([data-r6-toast], r6-p11/client/pack.ts) carries
// data-l2-toast too. An open sheet moves the bottom toast to the top (after-answer.ts:384).
// CR-S5-3: none of the built-in `#lg-funnel-root …!important` rules (default-funnel/styles.ts, l9,
// dyn-legacy.generated.ts) targets these elements.
import type { RoleDef } from "../roles";

// A message draws its fill and its words from its own two variables (after-answer.ts css): at the top or the bottom of the screen
// the fill is a layer over the card's colour, which a background-color would stay under. A question's own bar colour or look sets
// the same variables on its message (r6-p11/toast-model.ts toastStyle) and so counts before this one.
// A look's two-colour fill is a picture over both, so it stays off a message that sets them.
const message = { asVars: { "background-color": "--lg-dyn-toast-bg", color: "--lg-dyn-toast-fg" }, ownColour: '[style*="--lg-dyn-toast-bg:"]' } as const;

export const role: RoleDef = {
  id: "popup", label: "Pop-up", owner: "S5",
  elements: [
    // The mark the pop-up's script sets when its rule has a Panel colour (l7/client/popup.ts): that colour counts before a look.
    { part: "page", selector: ".lg-dyn-popup-host > [data-lg-section]", ownColour: "[data-lg-dyn-panel]" },
    { part: "page", selector: ".lg-dyn-popup-host > .lg-dyn-popup-backdrop", only: ["box.backdrop_blur"] },
    { part: "page", selector: "[data-l2-toast=bottom]:not(:has(> .lg-dyn-popup--sheet[data-lg-dyn-popup-open]) > *)", fixedEdge: "bottom", ...message },
    { part: "page", selector: "[data-l2-toast=top]", fixedEdge: "top", ...message },
    { part: "page", selector: "[data-l2-toast=inline]", ...message },
  ],
};
