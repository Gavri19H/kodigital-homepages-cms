import { funnelColourCss } from "../../../designs/colour";
import type { VisualCtx } from "../../l6/client/core";
import type { VisualChartOptions } from "../visuals";

function roleColour(role: VisualChartOptions["line_start_colour"]): string | undefined {
  return role && funnelColourCss(role);
}

export const visualEffects = {
  lineColour: roleColour,

  styleScale(chart: VisualChartOptions, track: HTMLElement, labels: HTMLElement) {
    const thickness = chart.scale_thickness;
    if (thickness) track.style.height = { thin: "6px", medium: "10px", thick: "16px" }[thickness];
    if (chart.zone_labels === "hidden") labels.style.display = "none";
  },

  styleRing(ctx: VisualCtx, root: HTMLElement, track: SVGElement, count: HTMLElement | null, captionRow: number) {
    const chart = ctx.chart;
    if (!chart) return;
    const colour = roleColour(chart.ring_track_colour);
    if (colour) track.setAttribute("stroke", colour);
    if (count && chart.number_size) {
      // A legacy ring inherits its number size. Large is the catalogue default.
      count.style.fontSize = { medium: "0.8em", large: "1em", extra_large: "1.5em" }[chart.number_size];
    }
    if (count && chart.number_px) count.style.fontSize = chart.number_px + "px";
    if (count && chart.number_weight) count.style.fontWeight = String(chart.number_weight);
    if (count && chart.number_colour) count.style.color = funnelColourCss(chart.number_colour);
    const text = chart.ring_caption && ctx.text(chart.ring_caption);
    let caption = ctx.host.querySelector<HTMLElement>("[data-lg-ring-caption]");
    if (!text) {
      if (caption) caption.parentNode?.removeChild(caption);
      return;
    }
    // The chart is exposed as one image. Its caption is readable below it and survives redraws.
    if (!caption) {
      caption = ctx.host.appendChild(document.createElement("div"));
      caption.setAttribute("data-lg-ring-caption", "");
      caption.dir = "auto";
      Object.assign(caption.style, {
        maxWidth: "100%", textAlign: "center", overflowWrap: "anywhere", whiteSpace: "pre-wrap",
      });
      if (root === ctx.host) caption.style.gridArea = `${captionRow} / 1`;
    }
    caption.style.color = ctx.color("labels");
    if (caption.textContent !== text) caption.textContent = text;
  },
};
