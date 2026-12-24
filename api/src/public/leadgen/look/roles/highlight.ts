// Look role "highlight" (draw-api v1 §5; §10 CR-S3-2 (2)): the picked words inside a text. Selectors verified in
// today's code (components/presets.ts highlightedText :5126): a highlighted word `strong.lg-text-hl` :5145 and a struck
// word `s.lg-text-strike` :5153, drawn inside the headline `h1.lg-headline` :1292 (renderQuestionHeadline), the
// sub-line `p.lg-subheadline` :1314 (renderSubheadline), a Text part's heading `h2.lg-text-heading` :5200 and body
// `p.lg-text-body` :5225, and the lines `span.lg-text-li` :5181 of the icon-list form of that body (part-iconlist; the
// same split as body_text.ts, so the part-text body skips `.lg-text-list`). Word styles: on a Text part (and its icon
// list) they draw class-less `<strong>` / `<u>` / `<strong><u>` (:5148-5150, TextBlock only), mapped here as look
// (CR-S3-2); on the headline and sub-line the
// word keeps `strong.lg-text-hl` and only its inline style changes (dynamic/r6-p06/title-appearance.ts:78, browser
// dynamic/r6-p06/client/pack.ts:33), so the class-less hooks are not declared there (nothing draws them).
// Every look declaration is !important, so it beats the inline colour these renderers write. No states.
import type { RoleDef } from "../roles";

const WORD = "strong.lg-text-hl";
const STRUCK = "s.lg-text-strike";
const PLAIN_BOLD = "strong:not([class])";
const UNDERLINED = "u";
const BODY = "p.lg-text-body:not(.lg-text-list)";
const LIST_LINE = "span.lg-text-li";

export const role: RoleDef = {
  id: "highlight", label: "Highlight", owner: "S3",
  elements: [
    { part: "part-headline", selector: `h1.lg-headline ${WORD}` },
    { part: "part-headline", selector: `h1.lg-headline ${STRUCK}` },
    { part: "part-subheadline", selector: `p.lg-subheadline ${WORD}` },
    { part: "part-subheadline", selector: `p.lg-subheadline ${STRUCK}` },
    { part: "part-text", selector: `h2.lg-text-heading ${WORD}` },
    { part: "part-text", selector: `h2.lg-text-heading ${STRUCK}` },
    { part: "part-text", selector: `h2.lg-text-heading ${PLAIN_BOLD}` },
    { part: "part-text", selector: `h2.lg-text-heading ${UNDERLINED}` },
    { part: "part-text", selector: `${BODY} ${WORD}` },
    { part: "part-text", selector: `${BODY} ${STRUCK}` },
    { part: "part-text", selector: `${BODY} ${PLAIN_BOLD}` },
    { part: "part-text", selector: `${BODY} ${UNDERLINED}` },
    { part: "part-iconlist", selector: `${LIST_LINE} ${WORD}` },
    { part: "part-iconlist", selector: `${LIST_LINE} ${STRUCK}` },
    { part: "part-iconlist", selector: `${LIST_LINE} ${PLAIN_BOLD}` },
    { part: "part-iconlist", selector: `${LIST_LINE} ${UNDERLINED}` },
    // The Highlight part's own box (dynamic/highlight/render.ts:73): its look, the tiles per row on its tile row, and its colour.
    { part: "part-highlight", selector: "figure.lg-dyn-highlight", only: ["place.variant"] },
    { part: "part-highlight", selector: "figure.lg-dyn-highlight [data-hl-tile-row]", only: ["place.columns"] },
    // Panel colour is drawn on a solid panel only, with a text colour that reads on it (render.ts:56).
    { part: "part-highlight", selector: "figure.lg-dyn-highlight[data-hl-look=solid_panel]", only: ["box.fill.colour", "text.colour"] },
  ],
};
