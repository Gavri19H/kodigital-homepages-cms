import { mediaUrl } from "../../../../view-models/media-url";
import { registerDrawer, targetFraction, visualRoot } from "./core";

const diameters = { small: 132, medium: 176, large: 220 };
const strokeWidths = { thin: 8, medium: 12, thick: 16 };

function pulseWhenFull(root: HTMLElement, full: boolean): void {
  // The root survives redraws at the same value, so the animation runs once per fill.
  const marker = "data-lg-ring-pulse";
  if (root.hasAttribute(marker) === full) return;
  if (!full) {
    root.removeAttribute(marker);
    return;
  }
  if (!document.getElementById("lg-dyn-ring-pulse")) {
    const style = document.createElement("style");
    style.setAttribute("id", "lg-dyn-ring-pulse");
    // l5/theme-motion.ts:102,107. A ring can use the pulse without a motion theme.
    style.textContent = `@media (prefers-reduced-motion:no-preference){
      @keyframes lg-dyn-pulse{50%{transform:scale(1.04)}}
      [${marker}]{animation:lg-dyn-pulse 1.6s ease-in-out 1}
    }`;
    document.head.appendChild(style);
  }
  root.setAttribute(marker, "");
}

registerDrawer("ring", ctx => {
  const { props, svg, color } = ctx;
  const root = visualRoot(ctx.host);
  const settings = props.ring;
  // Old empty settings select the centre grid. Presentation settings alone use the plain layout.
  const centre = settings && (Object.keys(settings).length === 0 ||
    "emoji" in settings || "picture" in settings || "word" in settings) ? settings : undefined;
  const half = settings?.look === "half";
  const width = diameters[settings?.size ?? "large"];
  const viewWidth = diameters.large;
  const mid = viewWidth / 2;
  const radius = 96;
  const strokeWidth = strokeWidths[settings?.thickness ?? "medium"];
  // Include the round caps at the two open ends in the half-ring viewport.
  const viewHeight = half ? mid + strokeWidth / 2 : viewWidth;
  const ring = svg("svg", {
    viewBox: `0 0 ${viewWidth} ${viewHeight}`, width, height: viewHeight * width / viewWidth,
    style: `grid-area:${centre && !half ? "1 / 1 / 6" : "1 / 1"};max-width:100%;height:auto`,
  });
  // Keep the default layout below the chart look's display rule, including on a fallback host.
  if (document.head && !document.getElementById("lg-dyn-ring-layout")) {
    const style = document.createElement("style");
    style.setAttribute("id", "lg-dyn-ring-layout");
    style.textContent = "[data-lg-ring-grid]{display:grid;place-items:center}";
    document.head.appendChild(style);
  }
  root.setAttribute("data-lg-ring-grid", "");
  // The server reserves space for a full, large ring.
  if (half || width < viewWidth) root.style.minHeight = "0";
  if (half) root.style.gridTemplateColumns = "minmax(0, 1fr)";
  const count = root.querySelector<HTMLElement>("[data-lg-dyn-count]");
  const countArea = centre ? "3 / 1" : half ? "2 / 1" : "1 / 1";
  if (count) count.style.gridArea = countArea;
  const length = (half ? 1 : 2) * Math.PI * radius;
  const shape = half ? "path" : "circle";
  const geometry: Record<string, string | number> = half
    ? { d: `M${mid - radius} ${mid} A${radius} ${radius} 0 0 1 ${mid + radius} ${mid}` }
    : { cx: mid, cy: mid, r: radius };
  const outline = { ...geometry, fill: "none", "stroke-width": strokeWidth };
  const lineCap = settings?.ring_ends === "square" ? "butt" : "round";
  const track = svg(shape, { ...outline, stroke: color("track") });
  if (half) track.setAttribute("stroke-linecap", lineCap);
  ring.appendChild(track);
  const lineColor = color("line");
  const arc = svg(shape, {
    ...outline, stroke: lineColor, "stroke-linecap": lineCap, "stroke-dasharray": length,
  });
  if (!half) arc.setAttribute("transform", `rotate(-90 ${mid} ${mid})`);
  ring.appendChild(arc);
  const dot = settings?.look === "dot"
    ? svg("circle", { "data-lg-ring-dot": "", r: strokeWidth / 2 + 2, fill: lineColor })
    : undefined;
  if (dot) ring.appendChild(dot);
  root.appendChild(ring);

  if (centre) {
    // Full rings overlay the centre rows. The half ring sits in its own row above them.
    if (!half) root.style.gridTemplateRows = "1fr auto auto auto 1fr";
    const place = (el: HTMLElement, row: number, attr: string) => {
      el.setAttribute(attr, "");
      el.setAttribute("aria-hidden", "true");
      el.style.gridArea = `${row} / 1`;
      root.appendChild(el);
      return el;
    };
    if (centre.picture) {
      const img = place(document.createElement("img"), 2, "data-lg-ring-icon");
      img.setAttribute("src", mediaUrl(centre.picture)!);
      img.setAttribute("alt", "");
      Object.assign(img.style, { width: "3em", height: "3em", objectFit: "contain" });
    } else if (centre.emoji) {
      const icon = place(document.createElement("span"), 2, "data-lg-ring-icon");
      icon.textContent = centre.emoji;
      icon.style.fontSize = "3em";
      icon.style.lineHeight = "1";
    }
    const text = centre.word ? ctx.text(centre.word) : "";
    if (text) {
      const word = place(document.createElement("span"), 4, "data-lg-ring-word");
      word.textContent = text;
      Object.assign(word.style, {
        fontSize: ".6875em", textTransform: "uppercase", letterSpacing: ".1em",
        color: "var(--lg-dyn-role-text_muted,var(--lg-role-text_muted,currentColor))",
      });
    }
  }

  ctx.effects?.styleRing(ctx, root, track, count, centre ? 6 : half && count ? 3 : 2);

  const completion = settings?.pulse_tick;
  const tick = completion === "tick_replaces_number" ? document.createElement("span") : undefined;
  if (tick) {
    // Same decorative tick and theme role as client/bars.ts:180–185.
    tick.setAttribute("data-lg-ring-tick", "");
    tick.setAttribute("aria-hidden", "true");
    tick.textContent = "✓";
    tick.style.color = color("good");
    tick.style.gridArea = countArea;
    tick.hidden = true;
    root.appendChild(tick);
    // core.prepare reuses the count and checks its visibility before updating its text.
    if (count) count.hidden = false;
  }

  const toValue = props.fill.mode === "value";
  const target = toValue ? targetFraction(ctx) : 1;
  const start = toValue && props.start ? ctx.value(props.start) : undefined;
  const initial = start === undefined ? 0 : targetFraction(ctx, start);
  // W2-G "Ring starts full, only the number counts" (walk 03 source): the arc is whole from the first frame.
  const startsFull = settings?.animation === "starts_full";
  if (startsFull) arc.setAttribute("stroke-dashoffset", "0");
  return {
    frame(t) {
      const fraction = initial + (target - initial) * t;
      if (!startsFull) arc.setAttribute("stroke-dashoffset", String(length * (1 - fraction)));
      if (dot) {
        const angle = 2 * Math.PI * fraction;
        dot.setAttribute("cx", String(mid + radius * Math.sin(angle)));
        dot.setAttribute("cy", String(mid - radius * Math.cos(angle)));
      }
      if (tick) {
        tick.hidden = fraction !== 1;
        if (count) count.hidden = !tick.hidden;
      }
      if (completion === "pulse_once") pulseWhenFull(root, fraction === 1 && !ctx.reduced);
      return fraction;
    },
  };
});
