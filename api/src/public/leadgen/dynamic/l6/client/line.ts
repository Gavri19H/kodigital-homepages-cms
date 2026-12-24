import { fixedPointLabels } from "../line-labels";
import { registerDrawer, visualRoot, type VisualCtx } from "./core";
import { drawLineExtras, drawPointBubble, linePointIndex, popIn, zoneStart } from "./line-extras";

const width = 340;
const padding = 16;
const plotWidth = width - 2 * padding;
const plotRight = width - padding;
const labelObservers = new WeakMap<HTMLElement, ResizeObserver>();
let drawingId = 0;

function plotBaseline(ctx: VisualCtx): number {
  return ctx.props.height === "short" ? 120 : ctx.props.height === "tall" ? 232 : 168;
}

export function linePoints(ctx: VisualCtx, baseline = plotBaseline(ctx)): Array<{ x: number; y: number; value: number }> {
  const { start, end, line } = ctx.props;
  const from = ctx.value(start) ?? 0;
  const to = ctx.value(end) ?? 0;
  const count = line?.points ?? 4;
  const zoneAtEnd = linePointIndex(line?.zone?.after, count) === count - 1;
  const span = zoneAtEnd ? plotWidth * 0.58 : plotWidth;
  // Higher values sit higher on screen. Equal endpoints share the midline.
  const top = 26;
  const bottom = baseline - 18;
  const middle = (top + bottom) / 2;
  const verticalSpan = Math.sign(from - to) * (bottom - top);
  return Array.from({ length: count }, (_, i) => {
    const x = i / (count - 1);
    const fraction = !ctx.chart?.smooth_values && (line?.shape ?? "ease_out") === "ease_out" ? 1 - (1 - x) ** 3 : x;
    return {
      x: padding + span * x,
      y: middle + verticalSpan * (fraction - 0.5),
      value: from === to ? from : ctx.chart?.smooth_values
        ? from + (to - from) * i / (count - 1) : from * (1 - fraction) + to * fraction,
    };
  });
}

type PlotPoint = { x: number; y: number };

// Ease into and out of the fixed samples without changing their values. Adjacent
// cubic segments share the same tangent at a join and stay between the samples.
function smoothSegments(points: readonly PlotPoint[]) {
  return points.slice(1).map((end, i) => {
    const start = points[i]!;
    const dx = (end.x - start.x) / 3;
    const dy = (end.y - start.y) / 3;
    const a = { x: start.x + dx, y: start.y + dy * (i === 0 ? 1.8 : 0.75) };
    const b = { x: end.x - dx, y: end.y - dy * (i === points.length - 2 ? 0 : 0.75) };
    return { start, a, b, end };
  });
}

// W2-G: the drawn line as a polyline in plot units, so a rider can follow the stroke's dash progress by length.
function lineTrack(shape: string, points: readonly PlotPoint[], segments?: ReturnType<typeof smoothSegments>): Array<{ x: number; y: number; at: number }> {
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const span = last.x - first.x;
  let track: PlotPoint[];
  if (segments) {
    track = [first];
    for (const { start, a, b, end } of segments) {
      for (let i = 1; i <= 32; i++) {
        const t = i / 32, u = 1 - t;
        track.push({ x: start.x + (end.x - start.x) * t,
          y: u ** 3 * start.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t ** 3 * end.y });
      }
    }
  } else if (shape === "ease_out") {
    // The same cubic as the drawn path (control x's at thirds, both control y's at the end).
    track = Array.from({ length: 65 }, (_, i) => {
      const s = i / 64;
      const u = 1 - s;
      const y = u ** 3 * first.y + (3 * u * u * s + 3 * u * s * s + s ** 3) * last.y;
      return { x: first.x + span * s, y };
    });
  } else if (shape === "steps") {
    track = [first];
    for (const p of points.slice(1)) track.push({ x: p.x, y: track[track.length - 1]!.y }, p);
  } else track = [first, last];
  let at = 0;
  return track.map((p, i) => {
    if (i) at += Math.hypot(p.x - track[i - 1]!.x, p.y - track[i - 1]!.y);
    return { ...p, at };
  });
}

export function pointAlong(track: ReadonlyArray<{ x: number; y: number; at: number }>, progress: number): { x: number; y: number } {
  const total = track[track.length - 1]!.at;
  const goal = Math.max(0, Math.min(1, progress)) * total;
  const i = track.findIndex(p => p.at >= goal);
  if (i <= 0) return track[i < 0 ? track.length - 1 : 0]!;
  const a = track[i - 1]!;
  const b = track[i]!;
  const f = b.at === a.at ? 1 : (goal - a.at) / (b.at - a.at);
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}

function calendarDate(stamp: number | undefined): Date | undefined {
  if (stamp === undefined) return;
  const date = new Date(stamp);
  // An ISO day is UTC midnight. For a time of day use the visitor's calendar
  // date, then measure the whole axis in UTC days (including across DST).
  if (stamp % 86400000 !== 0) {
    date.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
    date.setUTCHours(0, 0, 0, 0);
  }
  if (Number.isFinite(date.getTime())) return date;
}

type TextAnchor = "start" | "middle" | "end";
type Label = (x: number, y: number, text: string, anchor: TextAnchor) => SVGElement;
function monthAxis(ctx: VisualCtx, startX: number, endX: number, y: number, label: Label): void {
  const { from_date, to_date } = ctx.props.line ?? {};
  const from = calendarDate(ctx.value(from_date));
  const to = calendarDate(ctx.value(to_date));
  const ticks = ctx.props.axis_ticks;
  // Explicit endpoint captions need no calendar. A configured but unresolved
  // date range still waits for its answers before showing the axis.
  if (!from_date && !to_date && ticks) {
    if (ticks.start_label) label(startX, y, ctx.text(ticks.start_label), "start");
    if (ticks.goal_label) label(endX, y, ctx.text(ticks.goal_label), "end");
    return;
  }
  if (!from || !to) return;
  const monthly = ticks?.every_month ?? true;
  const span = endX - startX;
  const elapsed = to.getTime() - from.getTime();
  const months = 12 * (to.getUTCFullYear() - from.getUTCFullYear()) + to.getUTCMonth() - from.getUTCMonth();
  // On very long date ranges, several month boundaries occupy the same plot pixel.
  const intervals = monthly ? Math.min(plotWidth, Math.max(1, Math.abs(months))) : 1;
  const now = new Date();
  const today = from.getUTCFullYear() === now.getFullYear() && from.getUTCMonth() === now.getMonth() && from.getUTCDate() === now.getDate();
  const month = new Intl.DateTimeFormat(document.documentElement.lang || undefined, { month: "short", timeZone: "UTC" });
  const tick = new Date(from.getTime());
  const fromFormat = from_date && "var" in from_date && from_date.format;
  const toFormat = to_date && "var" in to_date && to_date.format;
  // A shared endpoint format also describes the interior. When they disagree,
  // keep the automatic month name between the two independently formatted ends.
  const monthRef = fromFormat && toFormat && fromFormat !== toFormat ? undefined
    : fromFormat ? from_date : toFormat ? to_date : undefined;
  for (let i = 0; i <= intervals; i++) {
    const first = i === 0;
    const last = i === intervals;
    const caption = first ? ticks?.start_label : last ? ticks?.goal_label : undefined;
    if (!first && !last) tick.setUTCFullYear(from.getUTCFullYear(), from.getUTCMonth() + Math.round(months * i / intervals), 1);
    const date = first ? from : last ? to : tick;
    const fraction = first ? 0 : last ? 1 : (date.getTime() - from.getTime()) / elapsed;
    const ref = first ? from_date : last ? to_date : monthRef;
    const text = caption ? ctx.text(caption)
      : ctx.format(date.toISOString().slice(0, 10), ref, "as_is", first && today ? "Now" : month.format(date));
    label(startX + span * fraction, y, text, first ? "start" : last ? "end" : "middle");
  }
}

registerDrawer("line", ctx => {
  const { svg, color } = ctx;
  const {
    shape = "ease_out", area, gradient, labels = "ends", zone, callout, start_word, end_word,
    point_labels, point_markers, middle_points, side_label, travelling_dot, running_value,
  } = ctx.props.line ?? {};
  const sideText = side_label ? ctx.text(side_label) : "";
  const hasSideLabel = !!sideText.trim();
  const baseline = plotBaseline(ctx);
  const zoneHeight = (baseline - padding) * 0.2;
  const points = linePoints(ctx, baseline);
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const span = last.x - first.x;
  const zonePoint = points[linePointIndex(zone?.after, points.length)];
  const calloutIndex = linePointIndex(callout?.point, points.length);
  // A word is wider than a number: it goes on the side of its dot the line
  // does not pass, below the end when the line falls into it.
  const wordLabels = labels === "words";
  const endBelow = wordLabels && points[points.length - 2]!.y < last.y;
  const goalY = calloutIndex === points.length - 1 || endBelow ? last.y + 14 : last.y - 9;
  // The callout sits above its dot. A goal label in the maintenance band
  // gets a separate row below it, with room left for both date-axis rows.
  const stackedGoalY = zonePoint && zone?.label && labels !== "none" &&
    goalY + 4 > zonePoint.y && goalY - 14 < zonePoint.y + zoneHeight
    ? zonePoint.y + zoneHeight + 16 : undefined;
  // A callout can force both adjacent point badges below the line. Leave
  // a full row for the fixed captions even at the low end of the plot.
  const fixed = ctx.chart?.fixed_labels;
  const axisGap = fixed?.trim() && point_labels === "bubble" && calloutIndex >= 0 ? 36 : 23;
  const axisBaseline = Math.max(baseline + axisGap, (stackedGoalY ?? 0) + 36);
  const height = axisBaseline + 9;
  const segments = ctx.chart?.smooth_values ? smoothSegments(points) : undefined;
  let d = `M${first.x} ${first.y}`;
  if (segments) {
    for (const { a, b, end } of segments) d += ` C${a.x} ${a.y} ${b.x} ${b.y} ${end.x} ${end.y}`;
  } else if (shape === "ease_out") {
    // With equally spaced control x's and both control y's at the end,
    // this cubic traces exactly the same easing function as the sampled points.
    d += ` C${first.x + span / 3} ${last.y} ${last.x - span / 3} ${last.y} ${last.x} ${last.y}`;
  } else if (shape === "steps") {
    for (const p of points.slice(1)) d += ` H${p.x} V${p.y}`;
  } else {
    d += ` L${last.x} ${last.y}`;
  }

  const root = visualRoot(ctx.host);
  if (ctx.props.height === "short") root.style.minHeight = `${height}px`;
  // The numeric endpoint already labels the last dot. Keep a separate count when it supplies other information.
  const count = root.querySelector<HTMLElement>("[data-lg-dyn-count]");
  if (count) count.hidden = (!!running_value && ctx.chart?.running_position === "below") ||
    (ctx.props.fill.show === "number" && (!!running_value || labels === "ends" || labels === "every"));
  // Contain the chart's top margin without overriding the chart look's display rule.
  if (calloutIndex >= 0) {
    if (document.head && !document.getElementById("lg-dyn-line-layout")) {
      const style = document.createElement("style");
      style.setAttribute("id", "lg-dyn-line-layout");
      style.textContent = "[data-lg-line-flow]{display:flow-root}";
      document.head.appendChild(style);
    }
    root.setAttribute("data-lg-line-flow", "");
  } else root.removeAttribute("data-lg-line-flow");
  // The callout's containing block ends with the chart, above shared captions.
  let frame = root;
  if (calloutIndex >= 0 || hasSideLabel) {
    frame = root.appendChild(document.createElement("div"));
  }
  frame.style.position = "relative";
  const chart = frame.appendChild(svg("svg", {
    width: "100%", height, viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "none", style: "display:block",
  }));
  const plot = chart.appendChild(svg("g", { "data-lg-dyn-plot": "" }));
  const grid = ctx.props.grid_lines;
  if (grid === "light" || grid === "dashed") {
    const stroke = color("track");
    for (let row = 0; row < 4; row++) {
      const y = padding + (baseline - padding) * row / 3;
      plot.appendChild(svg("line", {
        x1: padding, x2: plotRight, y1: y, y2: y, stroke, "stroke-width": 1, "stroke-opacity": 0.65,
        "vector-effect": "non-scaling-stroke", ...(grid === "dashed" ? { "stroke-dasharray": "4 4" } : {}),
      }));
    }
  }
  // A separate viewport stretches the text positions with the plot, but keeps
  // the glyphs at their inherited font size and aspect ratio.
  const words = frame.appendChild(svg("svg", {
    width: "100%", height, fill: color("labels"), "font-size": "0.8em",
    style: "position:absolute;top:0;left:0;pointer-events:none",
  }));
  const rtl = getComputedStyle(words).direction === "rtl";
  let side: SVGTextElement | undefined;
  if (hasSideLabel) {
    // The text layer uses 0.8em. Its vertical label occupies one 1.25-line-height gutter.
    frame.style.marginInlineStart = "1em";
    words.style.overflow = "visible";
    side = words.appendChild(svg("text", {
      "data-lg-dyn-line-side-label": "", x: rtl ? "100%" : "0%", dx: rtl ? "0.625em" : "-0.625em",
      y: (baseline + padding) / 2, "text-anchor": "middle", "dominant-baseline": "central", "writing-mode": "vertical-rl",
    })) as SVGTextElement;
    side.style.lineHeight = "1.25";
    side.textContent = sideText;
  }
  const labelsToFit: Array<{
    el: SVGTextElement; x: number; axis: boolean; anchor: TextAnchor; bubble?: ReturnType<typeof drawPointBubble>;
  }> = [];
  function logicalAnchor(anchor: TextAnchor): TextAnchor {
    return rtl && anchor !== "middle" ? (anchor === "start" ? "end" : "start") : anchor;
  }
  function label(x: number, y: number, text: string, anchor: TextAnchor, point?: { y: number; paint: string }): SVGElement {
    const bubble = point && text.trim() ? drawPointBubble(ctx, words, point.paint, point.y, y) : undefined;
    const el = (bubble?.group ?? words).appendChild(svg("text", {
      x: `${100 * x / width}%`, y, "text-anchor": logicalAnchor(anchor),
    })) as SVGTextElement;
    el.textContent = text;
    labelsToFit.push({ el, x, axis: y === axisBaseline, anchor, bubble });
    return bubble?.group ?? el;
  }

  const part = ctx.comp.dyn_id ?? ctx.host.getAttribute("data-lg-dyn-id") ?? "line";
  // A generated ID such as p0 can recur on a different screen in the same DOM.
  const prefix = `${part}-line-${++drawingId}`;
  function localUrl(id: string): string {
    // Preserve the authored ID and escape URL and CSS delimiters in its references.
    const fragment = encodeURIComponent(id).replace(/['()]/g, c => "%" + c.charCodeAt(0).toString(16));
    return `url(#${fragment})`;
  }
  const defs = chart.appendChild(svg("defs", {}));
  function paint(name: string, attrs: Record<string, string | number>, start: string, end: string,
    fromOpacity = 1, toOpacity = 1, middle?: string) {
    const id = `${prefix}-${name}`;
    const grad = defs.appendChild(svg("linearGradient", { id, ...attrs }));
    grad.appendChild(svg("stop", { offset: 0, "stop-color": start, "stop-opacity": fromOpacity }));
    if (middle) grad.appendChild(svg("stop", { offset: 0.5, "stop-color": middle }));
    grad.appendChild(svg("stop", { offset: 1, "stop-color": end, "stop-opacity": toOpacity }));
    return localUrl(id);
  }

  // User-space gradients also paint horizontal lines, whose bounding box has no height.
  // Point bubbles share the paint from a viewport in CSS pixels, so express its endpoints in both viewports' proportions.
  const gradientX = (x: number) => point_labels === "bubble" ? `${100 * x / width}%` : x;
  const startColour = ctx.effects?.lineColour(ctx.chart?.line_start_colour);
  const endColour = ctx.effects?.lineColour(ctx.chart?.line_end_colour);
  const endMarker = ctx.effects?.lineColour(ctx.chart?.line_end_marker_colour) ?? endColour;
  const stroke = gradient ? paint("stroke", {
    gradientUnits: "userSpaceOnUse", x1: gradientX(first.x), x2: gradientX(last.x), y1: 0, y2: 0,
  }, startColour ?? color("bad"), endColour ?? color("good"), 1, 1, ctx.effects?.lineColour(ctx.chart?.line_middle_colour)) : startColour ?? color("line");
  let clipRect: SVGElement | undefined;
  if (area) {
    const fill = color("fill");
    const left = ctx.effects?.lineColour(ctx.chart?.fill_start_colour);
    const right = ctx.effects?.lineColour(ctx.chart?.fill_end_colour);
    const areaPaint = left || right
      ? paint("fill", { x1: 0, x2: 1, y1: 0, y2: 0 }, left ?? fill, right ?? fill)
      : paint("fill", { x1: 0, x2: 0, y1: 0, y2: 1 }, fill, fill, 0.35, 0.02);
    const id = `${prefix}-clip`;
    const clip = defs.appendChild(svg("clipPath", { id }));
    clipRect = clip.appendChild(svg("rect", { x: 0, y: 0, width: 0, height }));
    plot.appendChild(svg("path", {
      d: `${d} V${baseline} H${first.x} Z`, fill: areaPaint, "clip-path": localUrl(id),
    }));
  }
  const goal = travelling_dot && endColour ? plot.appendChild(svg("line", {
    x1: first.x, x2: last.x, y1: last.y, y2: last.y, stroke: endColour, "stroke-width": 1,
  })) : undefined;
  // SVG maps one author unit to the entire measured path, including step risers.
  const path = plot.appendChild(svg("path", {
    d, fill: "none", stroke, "stroke-width": 3, "stroke-linejoin": "round",
    pathLength: 1, "stroke-dasharray": 1,
  }));
  const extras = drawLineExtras(ctx, points, { group: plot, frame, width, height, right: plotRight, zoneHeight });
  // The rider sits above the point markers. Paint its final state in the end colour too.
  const track = travelling_dot || running_value ? lineTrack(shape, points, segments) : undefined;
  const riderColour = startColour ?? color("line");
  const halo = travelling_dot && endMarker ? words.appendChild(svg("circle", {
    r: 10, fill: riderColour, "fill-opacity": .15,
  })) : undefined;
  const rider = travelling_dot ? words.appendChild(svg("circle", {
    "data-lg-dyn-line-dot": "", r: halo ? 5.5 : 5, fill: riderColour,
    stroke: halo ? riderColour : color("card_background"), "stroke-width": halo ? 1 : 2,
  })) : undefined;
  const runningFrom = ctx.value(ctx.props.start) ?? 0;
  const runningTo = ctx.value(ctx.props.end) ?? 0;
  const runningRef = ctx.props.end && "var" in ctx.props.end ? ctx.props.end
    : ctx.props.start && "var" in ctx.props.start ? ctx.props.start : undefined;
  const runningWhole = Number.isInteger(runningFrom) && Number.isInteger(runningTo);
  const followsDot = rider && ctx.chart?.running_position !== "below";
  const hideAt = running_value && ctx.chart?.running_hide_s;
  // The shared frame clock starts on screen entry. Reserve any authored entry
  // delay and hold the last value until the handoff, on that same pausable clock.
  const motion = (ctx.comp.dyn as { motion?: { start?: string; delay_s?: number } } | undefined)?.motion;
  const delay = hideAt && motion?.start === "delay" ? motion.delay_s ?? 0 : 0;
  const drawSeconds = ctx.props.fill.seconds;
  const drawEnd = delay + drawSeconds;
  const seconds = hideAt ? Math.max(hideAt, drawEnd) : drawSeconds;
  let running: HTMLElement | undefined;
  if (running_value) {
    running = (followsDot ? frame : root).appendChild(document.createElement("div"));
    running.setAttribute("data-lg-dyn-line-running", "");
    running.setAttribute("aria-hidden", "true");
    Object.assign(running.style, {
      color: riderColour, fontWeight: "700", lineHeight: "1.2", textAlign: "center", fontVariantNumeric: "tabular-nums",
      ...(followsDot ? { position: "absolute", pointerEvents: "none", fontSize: "1em", width: "min(8em,100%)",
        transform: "translate(-50%,-100%)", textShadow: "0 0 3px " + color("card_background") }
        : { marginTop: "var(--lg-space-xs)", fontSize: "1.75em" }),
    });
    // Its own size counts before a size for all words of the chart, which is a look and written as !important.
    if (ctx.chart?.running_px) running.style.setProperty("font-size", ctx.chart.running_px + "px", "important");
  }
  let runningShown: number | undefined;
  function ride(progress: number, time: number) {
    if (!track) return;
    const at = pointAlong(track, progress);
    const x = `${100 * at.x / width}%`;
    rider?.setAttribute("cx", x);
    rider?.setAttribute("cy", String(at.y));
    halo?.setAttribute("cx", x);
    halo?.setAttribute("cy", String(at.y));
    if (rider && endMarker) rider.setAttribute("fill", progress >= 1 ? endMarker : riderColour);
    goal?.setAttribute("visibility", progress >= 1 ? "visible" : "hidden");
    if (!running) return;
    running.hidden = hideAt ? time >= hideAt : progress >= 1;
    if (followsDot) {
      running.style.left = `clamp(min(4em,50%),${x},max(50%,100% - 4em))`;
      running.style.top = `${Math.max(20, at.y - 10)}px`;
    }
    const raw = progress >= 1 || last.y === first.y ? (progress >= 1 ? runningTo : runningFrom)
      : runningFrom + (runningTo - runningFrom) * (at.y - first.y) / (last.y - first.y);
    const value = runningWhole ? Math.round(raw) : Number(raw.toFixed(1));
    if (value === runningShown) return;
    runningShown = value;
    running.textContent = ctx.nonnumericLabel(progress >= 1 ? ctx.props.end : ctx.props.start)
      ?? ctx.format(value, runningRef, "unit_visitor", String(value));
  }
  const noteText = ctx.props.note_under_chart && ctx.text(ctx.props.note_under_chart);
  if (noteText?.trim()) {
    const note = root.appendChild(document.createElement("div"));
    note.setAttribute("data-lg-dyn-line-note", "");
    note.textContent = noteText;
    Object.assign(note.style, {
      color: color("labels"), fontSize: "0.75em", textAlign: "center", marginTop: "var(--lg-space-xs)", overflowWrap: "anywhere",
    });
  }
  const { start, end } = ctx.props;
  const seriesRef = start && "var" in start ? start : end;
  const unit = ctx.chart?.point_unit && start && "num" in start && end && "num" in end
    ? ctx.text(ctx.chart.point_unit).trim() : undefined;
  const marks = points.map(({ x, y, value }, i) => {
    const ends = i === 0 || i === points.length - 1;
    const endpointColour = i === 0 ? startColour : i === points.length - 1 ? endColour : undefined;
    const pointPaint = endpointColour ?? (!ends && middle_points === "grey" ? color("track") : stroke);
    const markerPaint = i === points.length - 1 ? endMarker ?? pointPaint : pointPaint;
    const dot = point_markers === "none" ? undefined : plot.appendChild(svg("circle", {
      cx: x, cy: y, r: 3.5, ...(point_markers === "ring"
        ? { fill: color("card_background"), stroke: markerPaint, "stroke-width": 1.5 } : { fill: markerPaint }),
    }));
    const labelled = labels === "every" || ((labels === "ends" || labels === "words") && ends);
    const anchor = i === 0 ? "start" : i === points.length - 1 ? "end" : "middle";
    const valueY = i === points.length - 1 ? stackedGoalY ?? goalY
      : i === calloutIndex || (wordLabels && !i && points[1]!.y < y) ? y + 14 : y - 9;
    const endpoint = i === 0 ? start : i === points.length - 1 ? end : undefined;
    const ref = endpoint && "var" in endpoint ? endpoint : seriesRef;
    // "Words at start and end": the operator's two words replace the numbers.
    let text: SVGElement | undefined;
    if (labelled) {
      const caption = labels === "words" ? ctx.text(i ? end_word : start_word)
        : ctx.nonnumericLabel(endpoint) ?? ctx.format(value, ref, "unit_visitor", String(Number(value.toFixed(1))));
      const withUnit = unit && !wordLabels ? caption + " " + unit : caption;
      text = label(x, valueY, withUnit, anchor, point_labels === "bubble" ? { y, paint: pointPaint } : undefined);
    }
    return { x, dot, text };
  });
  const axis = ctx.chart?.axis_labels ?? (ctx.props.axis_ticks?.weeks ? "weeks" : "months");
  if (fixed?.trim()) {
    const ticks = fixedPointLabels(fixed);
    points.forEach(({ x }, i) => {
      const caption = ctx.text(ticks[i]).trim();
      if (caption) label(x, axisBaseline, caption, i === 0 ? "start" : i === points.length - 1 ? "end" : "middle");
    });
  } else if (axis === "weeks") {
    // "Weeks (Week 1...N)": one tick under each point; set start/goal labels still name the ends.
    // The operator's week word replaces "Week"; empty keeps it.
    const { start_label, goal_label, week_word } = ctx.props.axis_ticks ?? {};
    const week = (week_word && ctx.text(week_word)) || "Week";
    points.forEach(({ x }, i) => {
      const last = i === points.length - 1;
      const caption = i ? last ? goal_label : undefined : start_label;
      label(x, axisBaseline, caption ? ctx.text(caption) : `${week} ${i + 1}`, i ? last ? "end" : "middle" : "start");
    });
  } else if (axis === "months") monthAxis(ctx, first.x, last.x, axisBaseline, label);
  function fitLabels() {
    const scale = words.getBoundingClientRect().width / width;
    if (!scale) return false;
    extras.fit();
    const obstacle = point_labels === "bubble" ? extras.calloutBounds?.(width * scale) : undefined;
    if (side) {
      side.removeAttribute("textLength");
      side.removeAttribute("lengthAdjust");
      if ((side.getComputedTextLength?.() ?? 0) > baseline - padding) {
        side.setAttribute("textLength", String(baseline - padding));
        side.setAttribute("lengthAdjust", "spacingAndGlyphs");
      }
    }
    // Measure the unclamped glyphs together before positioning either axis row.
    for (const { el } of labelsToFit) el.removeAttribute("textLength");
    const measured = labelsToFit.map(({ el, bubble }) => ({
      length: el.getComputedTextLength?.() ?? 0, glyphs: bubble && el.getBBox?.(),
    }));
    const available = plotWidth * scale;
    const ticks: { el: SVGTextElement; left: number; right: number }[] = [];
    labelsToFit.forEach(({ el, x, axis, anchor, bubble }, index) => {
      const { length: natural, glyphs } = measured[index]!;
      const length = Math.min(natural, available);
      if (natural > available) {
        el.setAttribute("textLength", String(available));
        el.setAttribute("lengthAdjust", "spacingAndGlyphs");
      }
      const position = (x - padding) * scale;
      // Turn a near-edge month label inward while retaining its actual date's x.
      let align = anchor;
      if (align === "middle") {
        if (position < length / 2) align = "start";
        else if (available - position < length / 2) align = "end";
      }
      el.setAttribute("text-anchor", logicalAnchor(align));
      const left = position - (align === "start" ? 0 : align === "middle" ? length / 2 : length);
      const inside = Math.max(0, Math.min(left, available - length));
      el.setAttribute("dx", String(inside - left));
      bubble?.fit(el, glyphs, x * scale, padding * scale + inside, length, height, obstacle);
      if (axis) ticks.push({ el, left: inside, right: inside + length });
    });
    const start = ticks.shift();
    const goal = ticks.pop();
    if (start && goal) {
      // Reserve both endpoint captions before fitting any month between them.
      const gap = 2;
      const goalRow = start.right + gap <= goal.left ? 0 : 1;
      goal.el.setAttribute("dy", goalRow ? "-1.2em" : "0");
      const rowEnds = [start.right, -Infinity];
      for (const { el, left, right } of ticks) {
        const row = rowEnds.findIndex((end, i) => left >= end + gap && (i !== goalRow || right + gap <= goal.left));
        el.setAttribute("visibility", row < 0 ? "hidden" : "visible");
        if (row < 0) continue;
        el.setAttribute("dy", row ? "-1.2em" : "0");
        rowEnds[row] = right;
      }
    }
    return true;
  }
  // screenEnter prepares the drawing just before the engine unhides its
  // screen. Refit after that synchronous toggle, also for reduced motion.
  if (!fitLabels()) void Promise.resolve().then(() => { if (words.isConnected) fitLabels(); });
  labelObservers.get(ctx.host)?.disconnect();
  labelObservers.delete(ctx.host);
  if ((labelsToFit.length || side || zonePoint || extras.bubble) && typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(() => {
      if (words.isConnected) fitLabels();
      else {
        observer.disconnect();
        if (labelObservers.get(ctx.host) === observer) labelObservers.delete(ctx.host);
      }
    });
    observer.observe(words);
    if (extras.bubble) observer.observe(extras.bubble, { box: "border-box" });
    labelObservers.set(ctx.host, observer);
  }
  if (document.fonts?.status === "loading") {
    void document.fonts.ready.then(() => { if (words.isConnected) fitLabels(); });
  }

  const allAtEnd = ctx.props.line?.points_appear === "at_end";
  const calloutWithLine = calloutIndex >= 0 && ctx.props.line?.callout_timing === "with_line";
  let pointsShownAtEnd = false;
  return {
    seconds,
    frame(t, refreshing = false, elapsed = t) {
      const time = elapsed * seconds;
      if (hideAt) {
        const fraction = time >= drawEnd ? 1 : Math.max(0, (time - delay) / drawSeconds);
        t = ctx.ease?.(fraction) ?? fraction;
      }
      if ((allAtEnd || calloutWithLine) && ctx.reduced) t = 1;
      // With an explicit handoff, use the hold for the maintenance band.
      // The stroke then gets its full authored duration.
      const progress = zonePoint && !hideAt ? Math.min(1, t / zoneStart) : t;
      const edge = zonePoint ? first.x + progress * span : progress * width;
      path.setAttribute("stroke-dashoffset", String(1 - progress));
      clipRect?.setAttribute("width", String(edge));
      const showAtEnd = allAtEnd && t === 1;
      const popPoints = showAtEnd && !pointsShownAtEnd && !refreshing && !ctx.reduced;
      for (const mark of marks) {
        const visible = allAtEnd ? showAtEnd : mark.x <= edge;
        const visibility = visible ? "visible" : "hidden";
        mark.dot?.setAttribute("visibility", visibility);
        mark.text?.setAttribute("visibility", visibility);
        if (popPoints) {
          if (mark.dot) popIn(mark.dot);
          if (mark.text) popIn(mark.text);
        }
      }
      pointsShownAtEnd = showAtEnd;
      const extrasTime = zonePoint && hideAt && seconds > drawEnd
        ? zoneStart * t + (1 - zoneStart) * Math.max(0, (time - drawEnd) / (seconds - drawEnd))
        : t;
      extras.frame(extrasTime, refreshing, edge);
      ride(progress, time);
    },
  };
});
