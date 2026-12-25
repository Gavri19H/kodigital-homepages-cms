// Look role "body_text" (draw-api v1 §5): running text. Selectors verified in today's code:
// - part-text: a Text part's body paragraph `p.lg-text-body` (components/presets.ts renderTextBlockBody :5223). The
//   icon-list form of the same paragraph (`p.lg-text-body.lg-text-list`, :5220) is part-iconlist, so it is left out
//   here; otherwise a theme box value would be drawn on the list and again on each of its lines.
// - part-iconlist (TextBlock + props.dyn.icon_list): each line `span.lg-text-li` (presets.ts iconListText), drawn by
//   the server for typed lines and for items alike; no script redraws it. The line's words inherit from it.
// - part-table: dynamic/table/render.ts:37-41 — body cells `td`, row heads `th[scope="row"]`, column heads
//   `thead th[scope="col"]` (no header-text role in the shape, so the column heads are body text too).
// - part-trust (TrustBar, LogoStrip, TextBlock reassurance / secure_badge): the trust message `span.lg-trustbar-text`
//   (presets.ts renderTrustBar :4971; LogoStrip extra badges dynamic/r6-p06/trust-display.ts:31) and the badge texts
//   `span.lg-badge-text` (presets.ts :5319, plain form :5294 via :5312) and `span.lg-secure-badge-text` (:5343, :5336).
// No states: none of these elements has one.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "body_text", label: "Body text", owner: "S3",
  elements: [
    { part: "part-text", selector: "p.lg-text-body:not(.lg-text-list)" },
    { part: "part-iconlist", selector: "span.lg-text-li" },
    { part: "part-table", selector: "table.lg-dyn-table td" },
    { part: "part-table", selector: 'table.lg-dyn-table th[scope="row"]' },
    { part: "part-table", selector: 'table.lg-dyn-table thead th[scope="col"]' },
    { part: "part-trust", selector: "span.lg-trustbar-text" },
    { part: "part-trust", selector: "span.lg-badge-text" },
    // The badge around the words, so its icon follows their size and weight. Its place and box stay the words' own.
    { part: "part-trust", selector: "div.lg-badge", only: ["text.size", "text.weight", "text.line_height", "text.colour"] },
    { part: "part-trust", selector: "span.lg-secure-badge-text" },
  ],
};
