import type { LgDynRuntime } from "../../client/hooks";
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

function arrowEndpoint(node: Point, control: Point): string {
  // Leave space for the pill while keeping the arrowhead pointed at its centre.
  const dx = control.x - node.x;
  const dy = control.y - node.y;
  const inset = 32 / Math.hypot(dx, dy);
  return `${node.x + dx * inset} ${node.y + dy * inset}`;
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
  const defs = arrows.appendChild(svg("defs", {}));
  const marker = defs.appendChild(svg("marker", {
    id: markerId, viewBox: "0 0 8 8", refX: 8, refY: 4, markerWidth: 8, markerHeight: 8,
    markerUnits: "userSpaceOnUse", orient: "auto",
  }));
  marker.appendChild(svg("polygon", { points: "0,0 8,4 0,8", fill: line }));

  const labels = color("labels");
  const highlight = color("highlight");
  const track = color("track");
  // Probe with a literal colour. A var() in the probe can defer validation.
  const canMix = typeof CSS !== "undefined" && CSS.supports?.("background-color", "color-mix(in srgb, currentColor 15%, transparent)");
  const step = 2 * Math.PI / nodes.length;
  const parts = nodes.map((node, i) => {
    const angle = i * step - Math.PI / 2;
    const position = onCircle(angle, 120);
    const previous = onCircle(angle - step, 120);
    const control = onCircle(angle - step / 2, 75);
    const arrow = arrows.appendChild(svg("path", {
      d: `M${arrowEndpoint(previous, control)} Q${control.x} ${control.y} ${arrowEndpoint(position, control)}`,
      fill: "none", stroke: line, "stroke-width": 2, "stroke-dasharray": "4 3", "marker-end": `url(#${markerId})`,
    }));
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
    if (lit && canMix) pill.style.backgroundColor = `color-mix(in srgb, ${highlight} 15%, transparent)`;
    return { pill, arrow, threshold: (i + 1) / (nodes.length + 1) };
  });

  return {
    frame(t) {
      const reduced = ctx.reduced;
      for (const { pill, arrow, threshold } of parts) {
        const visible = reduced || (reveal === "all" ? t > 0 : t >= threshold);
        const visibility = visible ? "visible" : "hidden";
        if (pill.style.visibility !== visibility) {
          pill.style.visibility = visibility;
          arrow.style.visibility = visibility;
        }
      }
    },
  };
});
