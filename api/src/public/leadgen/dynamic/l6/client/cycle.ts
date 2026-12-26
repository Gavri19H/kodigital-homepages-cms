import type { LgDynRuntime } from "../../client/hooks";
import { revealTimes } from "../../l3/client/limit";
import type { VisualCond } from "../visual-model";
import { registerDrawer, visualRoot } from "./core";

const DYN_RUNTIME = "__LG_DYN__";
declare const window: Window & { [DYN_RUNTIME]: LgDynRuntime };

function isLit(condition: VisualCond): boolean {
  // Always lights the node; Never (G-J3) leaves it unlit.
  if (!("var" in condition)) return "always" in condition;
  const answer = window[DYN_RUNTIME].vars(condition.var);
  const { op, value } = condition;
  switch (op) {
    case "eq": return String(answer) === String(value);
    case "neq": return String(answer) !== String(value);
    case "gt": return Number(answer) > Number(value);
    case "lt": return Number(answer) < Number(value);
    case "in":
    case "has_any": {
      if (!Array.isArray(value)) return false;
      const choices = value.map(String);
      if (op === "in") return choices.includes(String(answer));
      if (Array.isArray(answer)) return answer.some(item => choices.includes(String(item)));
      return typeof answer === "string" && choices.includes(answer);
    }
  }
}

type Point = { x: number; y: number };
type WordBox = { width: number; height: number };
function onCircle(angle: number, radius: number): Point {
  return { x: 150 + radius * Math.cos(angle), y: 150 + radius * Math.sin(angle) };
}

const rowLeft = 48;
const rowSpan = 300 - 2 * rowLeft;
function onRows(index: number, count: number): Point {
  const topCount = Math.ceil(count / 2);
  const top = index < topCount;
  const rowCount = top ? topCount : count - topCount;
  const column = top ? index : count - 1 - index;
  return { x: rowCount === 1 ? 150 : rowLeft + rowSpan * column / (rowCount - 1), y: top ? 66 : 234 };
}

function arrowEndpoint(node: Point, control: Point, inset: number | WordBox): Point {
  // Leave space for the word while keeping the arrowhead pointed at its centre.
  const dx = control.x - node.x;
  const dy = control.y - node.y;
  const fraction = typeof inset === "number" ? inset / Math.hypot(dx, dy)
    : Math.min(inset.width / (2 * Math.abs(dx)), inset.height / (2 * Math.abs(dy)));
  return { x: node.x + dx * fraction, y: node.y + dy * fraction };
}

function between(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function linePath(start: Point, control: Point | undefined, end: Point, fraction = 1): string {
  if (!control) {
    const tip = fraction < 1 ? between(start, end, fraction) : end;
    return `M${start.x} ${start.y} L${tip.x} ${tip.y}`;
  }
  if (fraction < 1) {
    // Split the quadratic at its moving tip. The visible path keeps its own dashes and marker.
    const right = between(control, end, fraction);
    control = between(start, control, fraction);
    end = between(control, right, fraction);
  }
  return `M${start.x} ${start.y} Q${control.x} ${control.y} ${end.x} ${end.y}`;
}

const circleLineHeight = 1.1;
function fittedFontSize(label: string, width: number, height: number, lineHeight: number): string {
  const columns = Math.max(1, Math.ceil(Math.sqrt(label.length * width / height)));
  let rows = 0;
  let used = columns;
  for (const word of label.match(/\S+/g) ?? []) {
    if (used + 1 + word.length <= columns) {
      used += 1 + word.length;
    } else {
      const wordRows = Math.ceil(word.length / columns);
      rows += wordRows;
      used = word.length - (wordRows - 1) * columns;
    }
  }
  return `min(0.875em, ${Math.min(width / columns, height / (rows * lineHeight))}cqi)`;
}

let markerNumber = 0;
registerDrawer("cycle", ctx => {
  const cycle = ctx.props.cycle;
  if (!cycle?.nodes.length) return { frame() {} };
  const { nodes, reveal } = cycle;
  const { svg, color } = ctx;
  const plain = cycle.words_sit === "plain_text";
  const circles = cycle.words_sit === "circles";
  const style = ctx.chart;
  const pills = !plain && !circles && !!(style?.pill_fill || style?.pill_border || style?.cycle_line_colour || style?.cycle_line_px);
  const twoRows = cycle.shape === "two_lines";
  const straight = twoRows || cycle.shape === "corners";
  const scale = cycle.size === "small" ? 0.8 : cycle.size === "large" ? 1.1 : 1;
  const fitted = straight || scale !== 1;
  // Zoom the SVG and its HTML labels about the same centre inside the responsive square.
  const side = 300 / scale;
  const origin = (300 - side) / 2;
  const unitsPerPercent = side / 100;
  const chart = visualRoot(ctx.host).appendChild(document.createElement("div"));
  chart.style.position = "relative";
  if (circles || fitted || pills) chart.style.containerType = "inline-size";
  if (pills) Object.assign(chart.style, { maxWidth: "300px", marginInline: "auto" });
  if (scale !== 1) chart.style.fontSize = `${scale}em`;
  const arrows = chart.appendChild(svg("svg", {
    viewBox: `${origin} ${origin} ${side} ${side}`, width: "100%", style: "display:block;height:auto", "aria-hidden": "true",
  }));
  const line = style?.cycle_line_colour && ctx.effects ? ctx.effects.roleColour(style.cycle_line_colour) : color("line");
  const markerId = `lg-dyn-cycle-arrow-${++markerNumber}`;
  const hasArrowheads = cycle.arrows !== false;
  if (hasArrowheads) {
    const defs = arrows.appendChild(svg("defs", {}));
    const marker = defs.appendChild(svg("marker", {
      id: markerId, viewBox: "0 0 8 8", refX: 8, refY: 4, markerWidth: 8, markerHeight: 8,
      markerUnits: "userSpaceOnUse", orient: "auto",
    }));
    marker.appendChild(svg("polygon", { points: "0,0 8,4 0,8", fill: line }));
  }

  const labels = color("labels");
  const middleText = cycle.word_middle && ctx.text(cycle.word_middle);
  let middle: HTMLSpanElement | undefined;
  if (middleText?.trim()) {
    middle = chart.appendChild(document.createElement("span"));
    middle.dir = "auto";
    middle.textContent = middleText;
    Object.assign(middle.style, {
      position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%)",
      width: "max-content", maxWidth: `${28 * scale}%`, maxHeight: `${28 * scale}%`, boxSizing: "border-box",
      textAlign: "center", color: labels, fontSize: "0.875em", lineHeight: "1.2",
      whiteSpace: "normal", overflowWrap: "anywhere", overflow: "auto",
    });
  }
  const picked = ctx.chart?.lit_colour;
  const highlight = picked && ctx.effects ? ctx.effects.roleColour(picked) : color("highlight");
  const track = color("track");
  // Probe with a literal colour. A var() in the probe can defer validation.
  const canMix = typeof CSS !== "undefined" && CSS.supports?.("background-color", "color-mix(in srgb, currentColor 15%, transparent)");
  const paper = color("card_background");
  const litStyle = pills ? {
    color: canMix ? `color-mix(in srgb, ${highlight} 80%, black)` : highlight,
    backgroundColor: canMix ? `color-mix(in srgb, ${highlight} 12%, ${paper})` : paper,
    borderColor: highlight,
  } : {
    ...(plain ? {} : { borderColor: highlight }),
    color: plain || !canMix ? highlight : labels, opacity: "1",
    ...(!plain && canMix ? { backgroundColor: `color-mix(in srgb, ${highlight} 15%, transparent)` } : {}),
  };
  const step = 2 * Math.PI / nodes.length;
  const circleDiameter = 75;
  const radius = circles ? 150 - circleDiameter / 2 : 120;
  // Twice the original inset fits between neighbours on even an eight-word polygon.
  const wordSide = circles ? circleDiameter : 64;
  // Keep room for the arrow shaft and head between words in the same row.
  const wordWidth = twoRows ? Math.min(wordSide, rowSpan / (Math.ceil(nodes.length / 2) - 1) - 14) : wordSide;
  function wordBox(position: Point): WordBox {
    const width = Math.min(wordWidth, side - 2 * Math.abs(position.x - 150));
    const height = Math.min(wordSide, side - 2 * Math.abs(position.y - 150));
    const diameter = Math.min(width, height);
    return circles ? { width: diameter, height: diameter } : { width, height };
  }
  function lineInset(box?: WordBox): number | WordBox {
    if (circles) return (box?.width ?? circleDiameter) / 2 + 2;
    return straight && box ? box : 32;
  }
  const drawBetween = cycle.lines_appear === "draw_between" && reveal === "one_by_one";
  const delayed = cycle.lit_words === "last_one_by_one" ? nodes.map(node => isLit(node.lit)) : undefined;
  const lightCount = delayed?.filter(Boolean).length ?? 0;
  const gap = reveal === "one_by_one" ? cycle.gap_between_words : undefined;
  const gapTimes = gap === undefined ? undefined : revealTimes(drawBetween ? nodes.length + 1 : nodes.length, gap);
  const duration = gapTimes ? ctx.props.fill.seconds : 1;
  const beats = nodes.length + Math.max(1, lightCount);
  const revealTime = (index: number) => gapTimes ? gapTimes[index]! / 1000 : (index + 1) / beats;
  const lastReveal = reveal === "all" ? 0 : revealTime(nodes.length - 1);
  // Leave at least one 60 Hz frame per highlight, even for eight matches on a 0.2 s fill.
  const latestReveal = duration * (1 - lightCount / (60 * ctx.props.fill.seconds));
  let revealScale = 1;
  if (lightCount && lastReveal > latestReveal) {
    const wordBeats = gapTimes ? nodes.length - 1 : nodes.length;
    const evenlySpacedEnd = duration * wordBeats / (wordBeats + lightCount);
    revealScale = Math.min(evenlySpacedEnd, latestReveal) / lastReveal;
  }
  const wordTime = (index: number) => revealTime(index) * revealScale;
  const lastWordTime = lastReveal * revealScale;
  const lightInterval = lightCount ? (duration - lastWordTime) / lightCount : 0;
  const pendingLights: HTMLSpanElement[] = [];
  // Keep short names on one line. Move the outer centres in to reserve half a
  // pill on either side, and leave a gap between words on the same row.
  const pillWidth = twoRows ? Math.min(40, 94 / Math.ceil(nodes.length / 2)) : nodes.length >= 7 ? 29 : 40;
  function centre(index: number): Point {
    const point = twoRows ? onRows(index, nodes.length) : onCircle(index * step - Math.PI / 2, radius);
    if (!pills) return point;
    const inset = pillWidth * unitsPerPercent / 2;
    if (twoRows) point.x = 150 + (point.x - 150) * (side / 2 - inset) / (rowSpan / 2);
    point.x = Math.max(origin + inset, Math.min(300 - origin - inset, point.x));
    point.y = Math.max(origin + side * .1, Math.min(300 - origin - side * .1, point.y));
    return point;
  }
  const parts = nodes.map((node, i) => {
    const angle = i * step - Math.PI / 2;
    const position = centre(i);
    const previous = pills || twoRows ? centre((i + nodes.length - 1) % nodes.length) : onCircle(angle - step, radius);
    const control = straight ? undefined : onCircle(angle - step / 2, 75);
    const box = fitted ? wordBox(position) : undefined;
    // Opaque pills mask the ends of the stroke at their actual rounded edges.
    const start = pills ? previous : arrowEndpoint(previous, control ?? position, lineInset(fitted ? wordBox(previous) : undefined));
    const end = pills && !hasArrowheads ? position : arrowEndpoint(position, control ?? previous, lineInset(box));
    const arrow = arrows.appendChild(svg("path", {
      d: linePath(start, control, end), fill: "none", stroke: line, "stroke-width": style?.cycle_line_px ?? 2,
      ...(style?.cycle_line_px && { "vector-effect": "non-scaling-stroke" }),
    }));
    if (cycle.line_style !== "solid") arrow.setAttribute("stroke-dasharray", "4 3");
    if (hasArrowheads) arrow.setAttribute("marker-end", `url(#${markerId})`);
    let drawLine: ((progress: number) => void) | undefined;
    if (drawBetween) {
      // Path zero closes the loop one word interval after the last word, or at the end of the fill.
      const destination = i === 0 ? nodes.length : i;
      const from = wordTime(destination - 1);
      const until = Math.min(wordTime(destination), duration);
      let lastFraction = -1;
      drawLine = progress => {
        const fraction = progress >= until ? 1
          : progress <= from ? 0 : (progress - from) / (until - from);
        if (fraction === lastFraction) return;
        lastFraction = fraction;
        arrow.style.visibility = fraction > 0 ? "visible" : "hidden";
        if (fraction > 0) arrow.setAttribute("d", linePath(start, control, end, fraction));
      };
    }
    const lit = delayed ? delayed[i] : isLit(node.lit);
    const word = chart.appendChild(document.createElement("span"));
    const left = (position.x - origin) / unitsPerPercent;
    const top = (position.y - origin) / unitsPerPercent;
    // A centred label can use twice its distance to the nearer edge.
    const maxWidth = box ? box.width / unitsPerPercent : Math.min(28, 2 * left, 2 * (100 - left));
    word.dir = "auto";
    word.textContent = ctx.text(node.label);
    Object.assign(word.style, {
      position: "absolute", left: `${left}%`, top: `${top}%`, transform: "translate(-50%, -50%)",
      width: "max-content", maxWidth: `${maxWidth}%`,
      boxSizing: "border-box", textAlign: "center", fontSize: "0.875em",
      lineHeight: "1.2", whiteSpace: "normal", overflowWrap: "anywhere",
      ...(plain ? {} : { padding: "var(--lg-space-xs)", borderRadius: "var(--lg-radius-full)", border: "1px solid", borderColor: track }),
      color: labels, opacity: "0.6",
    });
    if (pills) {
      Object.assign(word.style, {
        maxWidth: `${pillWidth}%`, minHeight: "44px", maxHeight: "20%", padding: "2px min(3cqi, 10px)",
        display: "grid", placeItems: "center", fontSize: "min(14px, 4.7cqi)", fontWeight: "600",
        overflowWrap: "normal", wordBreak: "normal", overflow: "auto", opacity: "1",
        border: "2px solid", borderRadius: "999px",
        borderColor: style?.pill_border && ctx.effects ? ctx.effects.roleColour(style.pill_border) : track,
        backgroundColor: style?.pill_fill && ctx.effects ? ctx.effects.roleColour(style.pill_fill) : paper,
      });
    } else if (circles) {
      const diameter = (box?.width ?? circleDiameter) / unitsPerPercent;
      // Keep the text inside an inscribed square, with room for the padding and border.
      const inner = diameter * 0.64;
      Object.assign(word.style, {
        width: `${diameter}%`, height: `${diameter}%`, borderRadius: "50%", display: "grid", placeItems: "center",
        padding: `${diameter * 0.12}%`, lineHeight: String(circleLineHeight),
        fontSize: fittedFontSize(word.textContent, inner, inner, circleLineHeight),
      });
    } else if (box) {
      const maxHeight = box.height / unitsPerPercent;
      const paddingLimit = plain ? 0 : Math.min(maxWidth, maxHeight) * 0.08;
      // Allow for padding on both sides and the two border strokes when fitting the text.
      const clearance = 3 * paddingLimit;
      word.style.maxHeight = `${maxHeight}%`;
      word.style.fontSize = fittedFontSize(word.textContent, maxWidth - clearance, maxHeight - clearance, 1.2);
      if (!plain) word.style.padding = `min(calc(var(--lg-space-xs) * ${scale}), ${paddingLimit}cqi)`;
      word.style.overflow = "auto";
    } else if (middle) {
      // A 28%-wide, 28%-tall label fits clear of the middle on the 40% radius.
      word.style.maxHeight = "28%";
      word.style.overflow = "auto";
    }
    if (lit) {
      if (delayed) pendingLights.push(word);
      else Object.assign(word.style, litStyle);
    }
    return { word, arrow, threshold: wordTime(i), drawLine };
  });

  let nextLight = 0;
  let glowPending = cycle.repeat === "glow_keeps_travelling_round";
  return {
    frame(t) {
      const complete = ctx.reduced || t === 1;
      // Explicit gaps use seconds. The original thresholds use a fraction of the fill.
      const progress = (complete ? 1 : t) * duration;
      for (const { word, arrow, threshold, drawLine } of parts) {
        const visible = complete || (reveal === "all" ? t > 0 : progress >= threshold);
        const visibility = visible ? "visible" : "hidden";
        if (word.style.visibility !== visibility) {
          word.style.visibility = visibility;
          if (!drawLine) arrow.style.visibility = visibility;
          if (middle && word === parts[0]!.word) middle.style.visibility = visibility;
        }
        drawLine?.(progress);
      }
      while (nextLight < pendingLights.length && (complete || progress >= lastWordTime + (nextLight + 1) * lightInterval)) {
        Object.assign(pendingLights[nextLight]!.style, litStyle);
        nextLight++;
      }
      if (glowPending && t === 1 && !ctx.reduced) {
        glowPending = false;
        // Each arrow brightens and fades in one beat. Hiding the screen ends its CSS animations.
        const beatMs = 600;
        const beatPercent = 100 / parts.length;
        const name = `${markerId}-glow`;
        arrows.style.setProperty("--lg-dyn-cycle-line", line);
        arrows.style.setProperty("--lg-dyn-cycle-glow", highlight);
        arrows.appendChild(svg("style", {})).textContent = `@media (prefers-reduced-motion: no-preference) {
          @keyframes ${name} {
            0%, ${beatPercent}%, 100% { stroke: var(--lg-dyn-cycle-line); filter: none; }
            ${beatPercent / 2}% { stroke: var(--lg-dyn-cycle-glow); filter: drop-shadow(0 0 4px var(--lg-dyn-cycle-glow)); }
          }
        }`;
        parts.forEach(({ arrow }, i) => Object.assign(arrow.style, {
          animationName: name, animationDuration: `${beatMs * parts.length}ms`,
          animationDelay: `${beatMs * i}ms`, animationIterationCount: "infinite",
        }));
      }
    },
  };
});
