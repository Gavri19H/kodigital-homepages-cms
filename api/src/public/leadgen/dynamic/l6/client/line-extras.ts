import type { VisualCtx } from "./core";

type Point = { x: number; y: number };
type Bounds = { left: number; right: number; top: number; bottom: number };

interface LinePlot {
  group: SVGElement;
  frame: HTMLElement;
  width: number;
  height: number;
  right: number;
  zoneHeight: number;
}

export const zoneStart = 0.85;
const popDistance = 6;

export function popIn(el: HTMLElement | SVGElement): void {
  const transform = el.style.transform;
  el.animate?.([
    { opacity: 0, transform: `${transform ? transform + " " : ""}translateY(${popDistance}px)` },
    { opacity: 1, transform: transform || "none" },
  ], { duration: 250, easing: "ease-out" });
}

export function linePointIndex(anchor: number | "end" | undefined, count: number): number {
  if (anchor === "end") return count - 1;
  return typeof anchor === "number" && Number.isInteger(anchor) && anchor >= 0 && anchor < count ? anchor : -1;
}

function drawZone(ctx: VisualCtx, point: Point, plot: LinePlot, rawLabel: string) {
  const { svg } = ctx;
  const { x, y } = point;
  const width = plot.right - x;
  const height = plot.zoneHeight;
  const color = ctx.color("good");
  const zone = plot.group.appendChild(svg("g", { "data-lg-dyn-line-zone": "", opacity: 0, visibility: "hidden" }));
  zone.appendChild(svg("rect", { x, y, width, height, fill: color, "fill-opacity": 0.09 }));
  zone.appendChild(svg("line", { x1: x, x2: plot.right, y1: y, y2: y, stroke: color, "stroke-width": 2.5 }));
  const labelBox = zone.appendChild(svg("svg", { x, y, width, height, overflow: "hidden" }));
  const inset = Math.min(6, width * 0.1);
  const available = width - 2 * inset;
  const label = labelBox.appendChild(svg("text", {
    x: width - inset, y: height / 2, fill: color, "text-anchor": getComputedStyle(labelBox).direction === "rtl" ? "start" : "end",
    "dominant-baseline": "middle", "font-weight": 700, "font-size": "0.8em",
  })) as SVGTextElement;
  const text = ctx.text(rawLabel);
  label.textContent = text;
  function fitLabel() {
    label.removeAttribute("textLength");
    label.removeAttribute("lengthAdjust");
    // A chart prepared off-screen may have no text metrics until it is revealed.
    const naturalWidth = label.getComputedTextLength?.() ?? text.length * 8;
    if (naturalWidth > available) {
      label.setAttribute("textLength", String(available));
      label.setAttribute("lengthAdjust", "spacingAndGlyphs");
    }
  }
  return { zone, fitLabel };
}

function bubbleLook(ctx: VisualCtx) {
  return { background: ctx.color("highlight"), ink: ctx.color("button_primary_text"), radius: 12 };
}

export function drawPointBubble(ctx: VisualCtx, words: SVGElement, edge: string, pointY: number, labelY: number) {
  const look = bubbleLook(ctx);
  const tag = ctx.effects?.lineColour(ctx.chart?.point_tag_colour);
  if (tag) {
    look.background = edge = tag;
    look.radius = 4;
  }
  const group = words.appendChild(ctx.svg("g", { "data-lg-dyn-line-point-bubble": "", fill: look.ink }));
  const body = group.appendChild(ctx.svg("rect", { rx: look.radius, fill: look.background, stroke: edge }));
  const arrow = group.appendChild(ctx.svg("path", { fill: look.background, stroke: edge, "stroke-linejoin": "round" }));

  function fit(el: SVGTextElement, glyphs: DOMRect | undefined, pointX: number, textLeft: number,
    textWidth: number, chartHeight: number, callout?: Bounds) {
    // Horizontal fitting belongs to the chart's text layer. Pad that fitted run in screen pixels.
    const left = textLeft - 5;
    const width = textWidth + 10;
    const ascent = glyphs?.height ? Number(el.getAttribute("y")) - glyphs.y : 11;
    const height = (glyphs?.height || 14) + 6;
    const preferred = labelY - ascent - 3;
    const tip = 4;
    const gap = tip + 4;
    const above = Math.min(preferred, pointY - gap - height);
    const obstacle = callout && left <= callout.right && left + width >= callout.left ? callout : undefined;
    const below = labelY > pointY || above < 1 ||
      (obstacle && above <= obstacle.bottom && above + height + tip >= obstacle.top);
    let top = below ? Math.max(preferred, pointY + gap) : above;
    if (below && obstacle && top - tip <= obstacle.bottom && top + height >= obstacle.top) {
      top = obstacle.bottom + tip + 1;
    }
    top = Math.max(1, Math.min(top, chartHeight - height - 1));
    body.setAttribute("x", String(left));
    body.setAttribute("y", String(top));
    body.setAttribute("width", String(width));
    body.setAttribute("height", String(height));
    el.setAttribute("y", String(top + 3 + ascent));
    const inset = Math.min(8, width / 2);
    const baseX = Math.max(left + inset, Math.min(pointX, left + width - inset));
    const baseY = below ? top : top + height;
    arrow.setAttribute("d", `M${baseX - 3} ${baseY} L${pointX} ${baseY + (below ? -tip : tip)} L${baseX + 3} ${baseY}`);
  }
  return { group, fit };
}

function drawCallout(ctx: VisualCtx, point: Point, plot: LinePlot, rawText: string) {
  ctx.host.style.position = "relative";
  const left = Math.min(92, Math.max(8, 100 * point.x / plot.width));
  const look = bubbleLook(ctx);
  const arrowHeight = 9;
  const bubble = plot.frame.appendChild(document.createElement("div"));
  bubble.setAttribute("data-lg-dyn-line-callout", "");
  Object.assign(bubble.style, {
    position: "absolute", left: `${left}%`, top: `${100 * point.y / plot.height}%`, visibility: "hidden",
    // Use the same fraction of the frame and bubble widths to keep both edges inside.
    transform: `translate(-${left}%, calc(-100% - ${arrowHeight}px))`,
    width: "max-content", maxWidth: "min(16em, 92%)", boxSizing: "border-box",
    backgroundColor: look.background, color: look.ink, borderRadius: `${look.radius}px`, padding: "6px 10px",
    textAlign: "center", fontSize: "0.875em", fontWeight: "700", lineHeight: "1.25", pointerEvents: "none",
  });
  const text = bubble.appendChild(document.createElement("span"));
  text.textContent = ctx.text(rawText);
  Object.assign(text.style, { overflowWrap: "anywhere", whiteSpace: "pre-wrap" });
  const arrow = bubble.appendChild(document.createElement("div"));
  arrow.setAttribute("aria-hidden", "true");
  Object.assign(arrow.style, {
    position: "absolute", left: `${left}%`, top: "100%", transform: "translateX(-50%)",
    width: "0", height: "0", borderLeft: "6px solid transparent", borderRight: "6px solid transparent",
    borderTop: `${arrowHeight}px solid ${look.background}`,
  });

  function place() {
    const height = bubble.offsetHeight;
    if (height > 0) {
      // offsetHeight rounds to the nearest pixel. Reserve room for the entire bubble.
      plot.frame.style.marginTop = `${Math.max(0, height + arrowHeight + 1 - point.y)}px`;
    }
  }
  function bounds(frameWidth: number): Bounds {
    // The callout is measurable while hidden. Reserve its pointer and both bubbles' entrance motion.
    const width = bubble.offsetWidth;
    const x = frameWidth * left / 100;
    const start = x - width * left / 100;
    return {
      left: Math.min(start, x - 6) - 1, right: Math.max(start + width, x + 6) + 1,
      top: point.y - arrowHeight - bubble.offsetHeight - popDistance - 1, bottom: point.y + popDistance + 1,
    };
  }
  return { bubble, place, bounds };
}

export function drawLineExtras(ctx: VisualCtx, points: readonly Point[], plot: LinePlot) {
  const { zone, callout, callout_timing } = ctx.props.line ?? {};
  const after = points[linePointIndex(zone?.after, points.length)];
  const point = points[linePointIndex(callout?.point, points.length)];
  const band = zone && after && after.x < plot.right ? drawZone(ctx, after, plot, zone.label) : undefined;
  const drawnCallout = callout && point ? drawCallout(ctx, point, plot, callout.text) : undefined;
  let zoneVisible = false;
  let calloutVisible = false;
  function frame(t: number, refreshing?: boolean, edge = 0) {
    if (band) {
      const visible = t > zoneStart;
      band.zone.setAttribute("opacity", String(Math.max(0, (t - zoneStart) / (1 - zoneStart))));
      if (visible !== zoneVisible) {
        band.zone.setAttribute("visibility", visible ? "visible" : "hidden");
        if (visible) band.fitLabel();
        zoneVisible = visible;
      }
    }
    const visible = t === 1 || (callout_timing === "with_line" && point !== undefined && point.x <= edge);
    if (drawnCallout && visible !== calloutVisible) {
      const { bubble, place } = drawnCallout;
      calloutVisible = visible;
      bubble.style.visibility = visible ? "visible" : "hidden";
      if (visible) {
        place();
        if (!refreshing && !ctx.reduced) popIn(bubble);
      }
    }
  }
  return {
    frame, bubble: drawnCallout?.bubble, calloutBounds: drawnCallout?.bounds,
    fit() {
      band?.fitLabel();
      drawnCallout?.place();
    },
  };
}
