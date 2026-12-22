// Look role "chart_drawing" (draw-api v1 §5; §10 CR-S3-1): the marks a chart part draws (lines, areas, bars, tracks,
// arcs, arrows). Selectors verified in today's code (paths under api/src/public/leadgen/dynamic). Charts are drawn in
// the browser (drawers registered by l6/client/core.ts:75) inside the server's `div.lg-dyn-visual.lg-dyn-visual--<kind>`
// box (l6/visual-def.ts:37; kinds l6/visual-model.ts:10; part ids r6-m02/looks.ts:66-70). The element is that HOST box,
// not the marks: the drawers paint every mark from the `--lg-dyn-visuals-*` tokens (themeColor, l6/client/core.ts:25,
// via ctx.color :210), and look/css.ts writes this role's colours as `--lg-dyn-visuals-fill` / `--lg-dyn-visuals-line`
// in the host's rule. CR-S3-3 (open, S2) makes the drawers read the tokens from this host and stops css.ts painting a
// background on it. No states (a lit or picked mark is styled inline only), no list, no within.
// Which drawn marks read which token (for check 7), files under l6/client:
// - line: path stroke = line (line.ts:293; gradient bad→good same line), area fill = fill (line.ts:296, path :306),
//   points = the path's stroke, middle points track when grey (line.ts:396-400); grid = track (line.ts:222).
// - bars: bar fill = fill, or line when the fill is the automatic one / unreadable on the track (bars.ts:10-16, :237,
//   :248); several bars = tones good/mid/line/highlight (bars.ts:5, :238); track = track (bars.ts:175, :206).
// - scale: track = track (scale.ts:259, :263); zones = their tone, or good/mid/bad blended (scale.ts:15-21, :296);
//   marker = line (scale.ts:105); marker pill = fill (scale.ts:85).
// - cycle: arrows and arrowheads = line (cycle.ts:116, :125, :217); lit node = highlight (:143); pills track (:144).
// - ring: track = track (ring.ts:62), arc and dot = line (ring.ts:65-72); done tick = good (ring.ts:118).
import type { RoleDef } from "../roles";

const host = (kind: string) => `div.lg-dyn-visual--${kind}`;

export const role: RoleDef = {
  id: "chart_drawing", label: "Chart drawing", owner: "S3",
  elements: [
    { part: "part-line-chart", selector: host("line") },
    { part: "part-bars-chart", selector: host("bars") },
    { part: "part-scale", selector: host("scale") },
    { part: "part-cycle", selector: host("cycle") },
    { part: "part-ring-loader", selector: host("ring") },
  ],
};
