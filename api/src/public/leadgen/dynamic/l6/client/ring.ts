import { mediaUrl } from "../../../../view-models/media-url";
import { registerDrawer, targetFraction, visualRoot } from "./core";

registerDrawer("ring", ctx => {
  const { props, svg, color } = ctx;
  const root = visualRoot(ctx.host);
  const settings = props.ring;
  // Old empty settings select the centre grid. A look or end style alone uses the plain layout.
  const centre = settings && (Object.keys(settings).length === 0 ||
    "emoji" in settings || "picture" in settings || "word" in settings) ? settings : undefined;
  const half = settings?.look === "half";
  const mid = 110;
  const radius = 96;
  const strokeWidth = 12;
  // Include the round caps at the two open ends in the half-ring viewport.
  const height = half ? mid + strokeWidth / 2 : 220;
  const ring = svg("svg", {
    viewBox: `0 0 220 ${height}`, width: 220, height,
    style: `grid-area:${centre && !half ? "1 / 1 / 6" : "1 / 1"};max-width:100%;height:auto`,
  });
  root.style.display = "grid";
  root.style.placeItems = "center";
  if (half) {
    // Release the full-height space reserved by the server, including on narrow screens.
    root.style.minHeight = "0";
    root.style.gridTemplateColumns = "minmax(0, 1fr)";
  }
  const count = root.querySelector<HTMLElement>("[data-lg-dyn-count]");
  if (count) count.style.gridArea = centre ? "3 / 1" : half ? "2 / 1" : "1 / 1";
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

  const target = props.fill.mode === "value" ? targetFraction(ctx) : 1;
  return {
    frame(t) {
      const fraction = t * target;
      arc.setAttribute("stroke-dashoffset", String(length * (1 - fraction)));
      if (dot) {
        const angle = 2 * Math.PI * fraction;
        dot.setAttribute("cx", String(mid + radius * Math.sin(angle)));
        dot.setAttribute("cy", String(mid - radius * Math.cos(angle)));
      }
      return fraction;
    },
  };
});
