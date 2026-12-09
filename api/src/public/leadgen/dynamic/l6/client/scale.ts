import type { ValueRef } from "../visual-model";
import { registerDrawer, visualRoot, type VisualCtx } from "./core";

function part(name: string): HTMLDivElement {
  const el = document.createElement("div");
  el.setAttribute(`data-lg-dyn-scale-${name}`, "");
  return el;
}

const tones = ["good", "mid", "bad"] as const;
function automaticColor(ctx: VisualCtx, index: number, count: number): string {
  const point = 2 * index / Math.max(1, count - 1);
  const lower = Math.floor(point);
  const from = ctx.color(tones[lower]!);
  if (point === lower) return from;
  return `color-mix(in srgb, ${from}, ${ctx.color(tones[lower + 1]!)} ${100 * (point - lower)}%)`;
}

function drawMarker(ctx: VisualCtx, chart: HTMLElement, bar: HTMLElement, caption: string, target: number) {
  const pill = chart.appendChild(part("pill"));
  pill.textContent = caption;
  pill.dir = "auto";
  Object.assign(pill.style, {
    position: "relative", width: "max-content", maxWidth: "100%", boxSizing: "border-box",
    overflowWrap: "anywhere", textAlign: "center", fontWeight: "700",
    backgroundColor: `var(--lg-dyn-ink-scale-fill,${ctx.color("fill")})`, color: "var(--lg-dyn-ink-on-scale-fill,inherit)",
    borderRadius: "var(--lg-radius-full)", padding: "var(--lg-space-xs) var(--lg-space-sm)",
    marginBottom: "var(--lg-space-xs)",
  });
  const dot = bar.appendChild(part("marker"));
  Object.assign(dot.style, {
    position: "absolute", top: "50%", transform: "translate(-50%, -50%)", boxSizing: "border-box",
    width: "14px", height: "14px", borderRadius: "50%", border: "2px solid var(--lg-card)", backgroundColor: ctx.color("line"),
  });
  return (t: number) => {
    const progress = ctx.reduced ? 1 : 1 - (1 - t) ** 3;
    const position = target * progress;
    const left = `${position}%`;
    dot.style.left = left;
    pill.style.left = left;
    // Keep the pill above the dot and inside the scale at both ends.
    pill.style.transform = `translateX(-${left})`;
    return position / 100;
  };
}

registerDrawer("scale", ctx => {
  const { props } = ctx;
  const scale = props.scale;
  if (!scale?.zones.length) return { frame: () => 0 };
  const { zones } = scale;
  const min = ctx.value(props.min) ?? 0;
  const max = ctx.value(props.max) ?? zones[zones.length - 1]!.upto;
  const span = max - min;
  function percent(n: number): number {
    if (n <= min || max <= min) return 0;
    if (n >= max) return 100;
    if (Number.isFinite(span)) return 100 * ((n - min) / span);
    // Opposite finite endpoints can have an infinite difference.
    return 100 * ((n / 2 - min / 2) / (max / 2 - min / 2));
  }
  const value = ctx.value(props.start);
  const scaleRef = [props.start, props.min, props.max].find(ref => ref && "var" in ref);
  const bounded = value === undefined ? undefined : Math.min(max, Math.max(min, value));
  const active = bounded === undefined ? -1 : zones.findIndex(zone => zone.upto > min && bounded <= zone.upto);

  const chart = visualRoot(ctx.host).appendChild(part("chart"));
  chart.dir = "ltr";
  Object.assign(chart.style, {
    color: ctx.color("labels"), fontSize: "0.875em", lineHeight: "1.25", marginInline: "var(--lg-space-sm)",
  });
  const bar = part("bar");
  let frame: (t: number) => number = () => 0;
  if (value !== undefined) {
    const marker = ctx.format(value, scaleRef, undefined, String(Number(value.toFixed(1))));
    frame = drawMarker(ctx, chart, bar, `${ctx.text(scale.you_label)} ${marker}`, percent(value));
  }
  chart.appendChild(bar);
  const track = ctx.color("track");
  Object.assign(bar.style, { position: "relative", height: "10px", borderRadius: "var(--lg-radius-full)", backgroundColor: track });
  const ticks = chart.appendChild(part("ticks"));
  Object.assign(ticks.style, { position: "relative", height: "1.4em", fontSize: "0.85em", marginTop: "var(--lg-space-xs)" });
  const labels = chart.appendChild(part("labels"));
  Object.assign(labels.style, { display: "flex", textAlign: "center" });

  function tick(boundary: number, left: number, bound?: ValueRef) {
    const el = ticks.appendChild(document.createElement("span"));
    el.textContent = ctx.format(boundary, bound && "var" in bound ? bound : scaleRef);
    const align = left === 0 ? 0 : left === 100 ? -100 : -50;
    Object.assign(el.style, { position: "absolute", left: `${left}%`, transform: `translateX(${align}%)` });
  }
  tick(min, 0, props.min);
  const stops: string[] = [];
  let left = 0;
  zones.forEach((zone, index) => {
    const right = percent(zone.upto);
    if (right <= left) return;
    const color = zone.tone ? ctx.color(zone.tone) : automaticColor(ctx, index, zones.length);
    if (!stops.length) stops.push(`${color} 0%`);
    stops.push(`${color} ${(left + right) / 2}%`);
    const label = labels.appendChild(part("zone"));
    label.dir = "auto";
    label.textContent = ctx.text(zone.label);
    Object.assign(label.style, {
      width: `${right - left}%`, flex: "none", overflowWrap: "anywhere",
      opacity: index === active ? "1" : "0.55", fontWeight: index === active ? "700" : "400",
    });
    tick(Math.min(max, zone.upto), right, right === 100 ? props.max : undefined);
    // A picked maximum can extend beyond the last authored zone.
    if (index === zones.length - 1 && right < 100) stops.push(`${color} ${right}%`, `${track} ${right}%`);
    left = right;
  });
  if (left < 100 && max > min) tick(max, 100, props.max);
  if (stops.length) bar.style.backgroundImage = `linear-gradient(to right, ${stops.join(", ")})`;
  return { frame };
});
