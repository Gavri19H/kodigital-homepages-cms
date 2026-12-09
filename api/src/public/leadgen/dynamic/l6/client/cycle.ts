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
function onCircle(angle: number, radius: number): Point {
  return { x: 150 + radius * Math.cos(angle), y: 150 + radius * Math.sin(angle) };
}

function arrowEndpoint(node: Point, control: Point): Point {
  // Leave space for the pill while keeping the arrowhead pointed at its centre.
  const dx = control.x - node.x;
  const dy = control.y - node.y;
  const inset = 32 / Math.hypot(dx, dy);
  return { x: node.x + dx * inset, y: node.y + dy * inset };
}

function between(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function curvePath(start: Point, control: Point, end: Point, fraction = 1): string {
  if (fraction < 1) {
    // Split the quadratic at its moving tip. The visible path keeps its own dashes and marker.
    const right = between(control, end, fraction);
    control = between(start, control, fraction);
    end = between(control, right, fraction);
  }
  return `M${start.x} ${start.y} Q${control.x} ${control.y} ${end.x} ${end.y}`;
}

let markerNumber = 0;
registerDrawer("cycle", ctx => {
  const cycle = ctx.props.cycle;
  if (!cycle?.nodes.length) return { frame() {} };
  const { nodes, reveal } = cycle;
  const { svg, color } = ctx;
  const chart = visualRoot(ctx.host).appendChild(document.createElement("div"));
  chart.style.position = "relative";
  const arrows = chart.appendChild(svg("svg", {
    viewBox: "0 0 300 300", width: "100%", style: "display:block;height:auto", "aria-hidden": "true",
  }));
  const line = color("line");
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
      width: "max-content", maxWidth: "28%", maxHeight: "28%", boxSizing: "border-box",
      textAlign: "center", color: labels, fontSize: "0.875em", lineHeight: "1.2",
      whiteSpace: "normal", overflowWrap: "anywhere", overflow: "auto",
    });
  }
  const highlight = color("highlight");
  const track = color("track");
  // Probe with a literal colour. A var() in the probe can defer validation.
  const canMix = typeof CSS !== "undefined" && CSS.supports?.("background-color", "color-mix(in srgb, currentColor 15%, transparent)");
  const step = 2 * Math.PI / nodes.length;
  const drawBetween = cycle.lines_appear === "draw_between" && reveal === "one_by_one";
  const gapTimes = reveal === "one_by_one" && cycle.gap_between_words !== undefined
    ? revealTimes(drawBetween ? nodes.length + 1 : nodes.length, cycle.gap_between_words) : undefined;
  const wordTime = (index: number) => gapTimes ? gapTimes[index]! / 1000 : (index + 1) / (nodes.length + 1);
  const duration = gapTimes ? ctx.props.fill.seconds : 1;
  const parts = nodes.map((node, i) => {
    const angle = i * step - Math.PI / 2;
    const position = onCircle(angle, 120);
    const previous = onCircle(angle - step, 120);
    const control = onCircle(angle - step / 2, 75);
    const start = arrowEndpoint(previous, control);
    const end = arrowEndpoint(position, control);
    const arrow = arrows.appendChild(svg("path", {
      d: curvePath(start, control, end), fill: "none", stroke: line, "stroke-width": 2,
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
        if (fraction > 0) arrow.setAttribute("d", curvePath(start, control, end, fraction));
      };
    }
    const lit = isLit(node.lit);
    const pill = chart.appendChild(document.createElement("span"));
    const left = position.x / 3;
    // A centred pill can use twice its distance to the nearer edge.
    const maxWidth = Math.min(28, 2 * left, 2 * (100 - left));
    pill.dir = "auto";
    pill.textContent = ctx.text(node.label);
    Object.assign(pill.style, {
      position: "absolute", left: `${left}%`, top: `${position.y / 3}%`, transform: "translate(-50%, -50%)",
      width: "max-content", maxWidth: `${maxWidth}%`,
      boxSizing: "border-box", textAlign: "center", fontSize: "0.875em",
      lineHeight: "1.2", whiteSpace: "normal", overflowWrap: "anywhere", padding: "var(--lg-space-xs)",
      borderRadius: "var(--lg-radius-full)", border: "1px solid", borderColor: lit ? highlight : track,
      color: lit && !canMix ? highlight : labels, opacity: lit ? "1" : "0.6",
    });
    if (middle) {
      // A 28%-wide, 28%-tall label fits clear of the middle on the 40% radius.
      pill.style.maxHeight = "28%";
      pill.style.overflow = "auto";
    }
    if (lit && canMix) pill.style.backgroundColor = `color-mix(in srgb, ${highlight} 15%, transparent)`;
    return { pill, arrow, threshold: wordTime(i), drawLine };
  });

  let glowPending = cycle.repeat === "glow_keeps_travelling_round";
  return {
    frame(t) {
      const complete = ctx.reduced || t === 1;
      // Explicit gaps use seconds. The original thresholds use a fraction of the fill.
      const progress = (complete ? 1 : t) * duration;
      for (const { pill, arrow, threshold, drawLine } of parts) {
        const visible = complete || (reveal === "all" ? t > 0 : progress >= threshold);
        const visibility = visible ? "visible" : "hidden";
        if (pill.style.visibility !== visibility) {
          pill.style.visibility = visibility;
          if (!drawLine) arrow.style.visibility = visibility;
          if (middle && pill === parts[0]!.pill) middle.style.visibility = visibility;
        }
        drawLine?.(progress);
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
