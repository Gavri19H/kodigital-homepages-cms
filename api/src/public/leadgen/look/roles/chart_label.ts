// Look role "chart_label" (draw-api v1 §5; §10 CR-S3-1): the words a chart or step part draws. Selectors verified in
// today's code (paths under api/src/public/leadgen/dynamic). Charts are drawn in the browser inside the server's
// `div.lg-dyn-visual.lg-dyn-visual--<kind>` box (l6/visual-def.ts:37; drawers registered by l6/client/core.ts:75):
// - All five visuals share the message caption (l6/client/core.ts:237). Line, bars, scale and cycle also use the
//   count caption (:236). The ring's count is big_number's.
// - part-line-chart: the SVG words — axis labels and side label in the words layer (l6/client/line.ts:233, :243, :258)
//   and the zone label (l6/client/line-extras.ts:43) — each a direct `text` child of an `svg`, so a point bubble's
//   words (a `text` inside its own coloured `g`, line-extras.ts:73) keep the bubble's ink. The running value and note
//   are divs (line.ts:345, :383). The callout's text span inherits from its div (line-extras.ts:115).
// - part-bars-chart: the bars box `div[data-lg-dyn-bars]` (l6/client/bars.ts:166) holds the label colour today; the
//   row names (unmarked divs, bars.ts:185) and the values `[data-lg-dyn-bar-value]` (:255) take their words from it.
// - part-scale: ticks `[data-lg-dyn-scale-ticks] > span` (l6/client/scale.ts:277), zone names
//   `[data-lg-dyn-scale-zone]` (:310), the marker pill `[data-lg-dyn-scale-pill]` (:76), title `[data-lg-dyn-scale-title]`
//   (:223), reference mark `[data-lg-dyn-scale-reference-mark]` (:229) and zone message
//   `[data-lg-dyn-scale-zone-message]` (:164). The active zone's emphasis is inline only (no marker), so no state.
// - part-cycle: the node words and the middle word, spans that are direct children of the chart div
//   (l6/client/cycle.ts:239, :132). A lit word is styled inline only (no marker), so no state.
// - part-ring-loader: the centre word `span[data-lg-ring-word]` (l6/client/ring.ts:100) and the caption below it
//   (r6-p10/client/visuals.ts:39).
// - part-plan-stages: each tab `button[role="tab"]` (plan-stages/render.ts:62; its number `span.lg-plan-number` :60
//   takes its words from it; the dots look's `span.lg-plan-dot-label` :61 is visually hidden). Picked = the active tab,
//   `aria-selected="true"` (render.ts:11, client/pack.ts:46). No hover style exists, so no hover state.
// - part-loading-steps: `span[data-lg-step-label]` and `span[data-lg-step-status]` (loading-steps/render.ts:49-50). A
//   finished step has no state name in the shape (its tick is coloured inline, client/pack.ts:80), so no state.
import type { RoleDef } from "../roles";
import { LOOK_SHAPE, lookKeyOffered } from "../shape";

// The scale's bubble keeps the ink that reads on its own fill, so a label colour stops at the words around it.
const BUBBLE = Object.keys(LOOK_SHAPE.values).filter(key => key !== "text.colour" && lookKeyOffered("chart_label", key));

const count = (kind: string) => `div.lg-dyn-visual--${kind} > div[data-lg-dyn-count]`;

export const role: RoleDef = {
  id: "chart_label", label: "Chart label", owner: "S3",
  elements: [
    { part: "part-line-chart", selector: "div.lg-dyn-visual--line svg > text",
      only: ["box.visible", "text.font", "text.size", "text.scale", "text.weight", "text.letter_spacing",
        "text.case", "text.italic", "text.decoration", "text.smoothing", "place.offset_x", "place.offset_y"] },
    { part: "part-line-chart", selector: "div[data-lg-dyn-line-note]" },
    { part: "part-line-chart", selector: "div[data-lg-dyn-line-running]" },
    { part: "part-line-chart", selector: "div[data-lg-dyn-line-callout]" },
    { part: "part-line-chart", selector: count("line") },
    { part: "part-line-chart", selector: "div[data-lg-dyn-message]" },
    { part: "part-bars-chart", selector: "div[data-lg-dyn-bars]" },
    { part: "part-bars-chart", selector: count("bars") },
    { part: "part-bars-chart", selector: "div[data-lg-dyn-message]" },
    // Ticks sit at coordinates on the track. Zone names share one row beneath them.
    { part: "part-scale", selector: "div[data-lg-dyn-scale-ticks] > span",
      only: ["box.visible", "text.font", "text.size", "text.scale", "text.weight", "text.colour", "text.letter_spacing",
        "text.line_height", "text.align", "text.case", "text.italic", "text.decoration", "text.smoothing",
        "place.offset_x", "place.offset_y"] },
    { part: "part-scale", selector: "div[data-lg-dyn-scale-zone]", list: "div[data-lg-dyn-scale-labels]" },
    { part: "part-scale", selector: "div[data-lg-dyn-scale-pill]", only: BUBBLE },
    // A pin or a line has no bubble: its words stand on the page like the others.
    { part: "part-scale", selector: "div[data-lg-dyn-scale-pill][data-lg-dyn-scale-plain]", only: ["text.colour"] },
    // renderCardPanel (components/presets.ts) can hold a scale whose marker label is drawn by drawMarker (l6/client/scale.ts).
    { part: "part-card", selector: "div[data-lg-dyn-scale-pill]", within: "info_card", only: BUBBLE },
    { part: "part-card", selector: "div[data-lg-dyn-scale-pill][data-lg-dyn-scale-plain]", within: "info_card", only: ["text.colour"] },
    { part: "part-scale", selector: "div[data-lg-dyn-scale-title]" },
    { part: "part-scale", selector: "div[data-lg-dyn-scale-reference-mark]" },
    { part: "part-scale", selector: "div[data-lg-dyn-scale-zone-message]" },
    { part: "part-scale", selector: count("scale") },
    { part: "part-scale", selector: "div[data-lg-dyn-message]" },
    { part: "part-cycle", selector: "div.lg-dyn-visual--cycle > div > span" },
    { part: "part-cycle", selector: count("cycle") },
    { part: "part-cycle", selector: "div[data-lg-dyn-message]" },
    { part: "part-ring-loader", selector: "span[data-lg-ring-word]" },
    { part: "part-ring-loader", selector: "div[data-lg-ring-caption]" },
    { part: "part-ring-loader", selector: "div[data-lg-dyn-message]" },
    { part: "part-plan-stages", selector: 'div.lg-plan-tabs > button[role="tab"]' },
    { part: "part-loading-steps", selector: "span[data-lg-step-label]", sizedItem: "share" },
    { part: "part-loading-steps", selector: "span[data-lg-step-status]" },
    // CR-S3-3 (S2 answer): the chart host too, where css.ts writes --lg-dyn-visuals-labels for the drawers to read.
    ...(["line", "bars", "scale", "cycle", "ring"] as const).map(kind =>
      ({ part: `part-${kind === "ring" ? "ring-loader" : kind === "line" || kind === "bars" ? `${kind}-chart` : kind}`, selector: `div.lg-dyn-visual--${kind}`,
        // The scale host holds the whole track. Its size belongs to the drawing.
        ...(kind === "scale" && { only: ["text.colour"] }) })),
  ],
  states: {
    picked: '&[aria-selected="true"]',
  },
};
