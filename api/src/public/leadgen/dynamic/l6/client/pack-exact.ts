// Optional companion to the stock drawers. Keep their content-addressed files
// stable, even on pages which contain a mixture of styled and plain charts.
import type { Drawer, VisualCtx } from "./core";
import type { VisualKind } from "../visual-model";

type Drawing = ReturnType<Drawer>;
type Decorate = (ctx: VisualCtx, root: HTMLElement, drawing: Drawing) => void;

function bars(ctx: VisualCtx, root: HTMLElement) {
  const direction = ctx.props.bars?.direction;
  root.querySelectorAll<HTMLElement>("[data-lg-dyn-bars] > div").forEach(item => {
    const tip = item.querySelector("[data-lg-dyn-bar-position],[data-lg-dyn-bar-value]") ??
      (direction === "behind_label" && ctx.props.fill.show === "percent" ? item.lastElementChild : null);
    // Only behind-label bars with an external value have an inner row.
    const position = tip?.getAttribute("data-lg-dyn-bar-position");
    const nested = direction === "behind_label" && (position === "above_bar" || position === "end_row");
    const body = nested ? Array.from(item.children).find(el => el !== tip) : item;
    if (!body) return;
    const cells = Array.from(body.children).filter(el => el !== tip);
    const [track, name] = direction === "up" ? cells : cells.reverse();
    name?.setAttribute("data-lg-bar-label", "");
    track?.setAttribute("data-lg-bar-track", "");
    // Without an explicit position a percentage is the fill's sibling.
    (tip ?? (ctx.props.fill.show === "percent" ? track?.children[1] : null))?.setAttribute("data-lg-bar-tip", "");
  });
}

function scale(ctx: VisualCtx, root: HTMLElement) {
  const zones = ctx.props.scale?.zones;
  if (!zones?.length) return;
  const min = ctx.value(ctx.props.min) ?? 0;
  const max = ctx.value(ctx.props.max) ?? zones[zones.length - 1]!.upto;
  const value = ctx.value(ctx.props.start);
  const labels = root.querySelectorAll<HTMLElement>("[data-lg-dyn-scale-zone]");
  if (ctx.host.hasAttribute("data-lg-exact-zones")) labels.forEach(label => label.style.opacity = "1");
  if (value === undefined) return;
  // The drawer omits zones clipped entirely outside the visible range.
  const active = zones.filter(zone => zone.upto > min).findIndex(zone => zone.upto >= Math.min(max, value));
  labels[active]?.setAttribute("data-lg-active", "");
  root.querySelectorAll("[data-lg-dyn-scale-block]")[active]?.setAttribute("data-lg-active", "");
}

function cycle(ctx: VisualCtx, root: HTMLElement, drawing: Drawing) {
  const arrows = root.querySelector<SVGSVGElement>(":scope > div > svg");
  const chart = arrows?.parentElement;
  if (!chart || !arrows) return;
  chart.setAttribute("data-lg-cycle", "");
  if (ctx.host.hasAttribute("data-lg-exact-cycle")) {
    chart.style.aspectRatio = "1";
    arrows.style.height = "100%";
    arrows.setAttribute("preserveAspectRatio", "none");
    root.style.minHeight = "0";
  }
  const words = Array.from(chart.querySelectorAll<HTMLElement>(":scope > span"));
  if (words.length > (ctx.props.cycle?.nodes.length ?? 0)) words.shift()?.setAttribute("data-lg-cycle-middle", "");
  // Compare CSSOM serializations (e.g. #abc and rgb(170, 187, 204)).
  const sample = root.ownerDocument.createElement("span");
  sample.style.color = ctx.color("labels");
  function lights() {
    for (const word of words) {
      // Plain words and circles brighten. Opaque pills change ink instead.
      const lit = word.style.fontWeight === "600" ? word.style.color !== sample.style.color : word.style.opacity === "1";
      if (lit && !word.hasAttribute("data-lg-lit")) word.setAttribute("data-lg-lit", "");
    }
  }
  words.forEach(word => word.setAttribute("data-lg-cycle-word", ""));
  lights();
  if (ctx.props.cycle?.lit_words === "last_one_by_one") {
    const frame = drawing.frame;
    drawing.frame = (...args) => { const result = frame(...args); lights(); return result; };
  }
}

const observers = new WeakMap<HTMLElement, ResizeObserver>();
function line(ctx: VisualCtx, root: HTMLElement, drawing: Drawing) {
  const plot = root.querySelector<SVGGElement>("[data-lg-dyn-plot]");
  const chart = plot?.ownerSVGElement;
  const words = chart?.nextElementSibling;
  if (!chart || !words || !plot) return;
  const { width, height } = chart.viewBox.baseVal;
  const labels = Array.from(words.querySelectorAll("text"), el => {
    const y = Number(el.getAttribute("y"));
    if (!el.hasAttribute("data-lg-dyn-line-side-label")) {
      // The axis baseline is nine units above the SVG bottom (line.ts).
      el.setAttribute(y === height - 9 ? "data-lg-line-axis" : "data-lg-line-value", "");
    }
    return { el: el.closest<SVGGElement>("[data-lg-dyn-line-point-bubble]") ?? el, y };
  });
  observers.get(ctx.host)?.disconnect();
  if (!ctx.host.hasAttribute("data-lg-exact-plot")) return;
  root.style.minHeight = "0";
  const running = root.querySelector<HTMLElement>("[data-lg-dyn-line-running]");
  const follows = running?.style.position === "absolute" ? running : undefined;
  // Side labels and callouts already provide a containing block. Keep
  // captions, counters and notes outside it when we supply our own.
  let frame = chart.parentElement!;
  if (frame === root) {
    frame = root.insertBefore(root.ownerDocument.createElement("div"), chart);
    frame.style.position = "relative";
    frame.append(chart, words);
    if (follows) frame.append(follows);
  }
  frame.setAttribute("data-lg-line-frame", "");
  frame.style.height = height + "px";
  chart.setAttribute("height", "100%");
  words.setAttribute("height", "100%");
  const dots = plot.querySelectorAll<SVGCircleElement>(":scope > circle");
  const riders = words.querySelectorAll<SVGCircleElement>(":scope > circle");
  const resize = () => {
    const bounds = chart.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    // Stretch geometry, leaving text and point diameters in CSS pixels.
    for (const { el, y } of labels) el.style.translate = "0 " + y * (bounds.height / height - 1) + "px";
    dots.forEach(dot => {
      dot.style.transformOrigin = "center";
      dot.style.transformBox = "fill-box";
      dot.style.scale = width / bounds.width + " " + height / bounds.height;
    });
  };
  resize();
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(resize);
    observer.observe(chart);
    observers.set(ctx.host, observer);
  }
  if (riders.length) {
    const draw = drawing.frame;
    drawing.frame = (...args) => {
      const result = draw(...args);
      riders.forEach(dot => {
        const y = 100 * Number(dot.getAttribute("cy")) / height + "%";
        dot.setAttribute("cy", y);
        if (follows) follows.style.top = "max(20px, calc(" + y + " - 10px))";
      });
      return result;
    };
  }
}

// The drawer animates the original stroke via its dash offset. A decorative
// pattern must never replace that geometry, even when the arc is only 25% full.
let nextMask = 0;
function pattern(ctx: VisualCtx, root: HTMLElement) {
  const stroke = root.querySelector<SVGGeometryElement>(ctx.props.kind === "ring"
    ? ":scope > svg > :nth-child(2)" : "[data-lg-dyn-plot] > path[fill=none]");
  if (!stroke?.ownerSVGElement) return;
  const style = getComputedStyle(stroke);
  const dashes = style.getPropertyValue("--lg-progress-pattern").trim();
  if (dashes !== "6 4" && dashes !== "1 3") return;
  const id = "lg-progress-pattern-" + ++nextMask;
  const mask = ctx.svg("mask", { id, maskUnits: "userSpaceOnUse", x: "-50%", y: "-50%", width: "200%", height: "200%" });
  const ink = stroke.cloneNode(false) as SVGGeometryElement;
  for (const name of ["pathLength", "transform", "stroke-dashoffset", "id"]) ink.removeAttribute(name);
  ink.setAttribute("stroke", "white");
  ink.setAttribute("stroke-dasharray", dashes);
  ink.setAttribute("stroke-linecap", "butt");
  ink.setAttribute("stroke-width", style.strokeWidth);
  mask.append(ink);
  stroke.ownerSVGElement.append(mask);
  stroke.setAttribute("mask", "url(#" + id + ")");
}

function install() {
  const runtime = (window as Window & { __LG_DYN__?: {
    l6Drawers?: Map<VisualKind, Drawer>; exactCharts?: boolean;
  } }).__LG_DYN__;
  const drawers = runtime?.l6Drawers;
  if (!runtime || !drawers || runtime.exactCharts) return;
  runtime.exactCharts = true;
  const extend = (kind: VisualKind, decorate: Decorate) => {
    const draw = drawers.get(kind);
    if (!draw) return;
    drawers.set(kind, ctx => {
      const drawing = draw(ctx);
      if (ctx.host.hasAttribute("data-lg-exact-chart")) {
        const root = ctx.host.querySelector<HTMLElement>(".lg-dyn-visual");
        if (root) decorate(ctx, root, drawing);
      }
      return drawing;
    });
  };
  extend("bars", bars);
  extend("scale", scale);
  extend("cycle", cycle);
  extend("ring", pattern);
  extend("line", (ctx, root, drawing) => { line(ctx, root, drawing); pattern(ctx, root); });
}

// Visitor scripts are deferred. Inline Play packs can precede the engine.
// The helper frame in Studio already has all its drawers when this runs.
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install, { capture: true, once: true });
else install();
