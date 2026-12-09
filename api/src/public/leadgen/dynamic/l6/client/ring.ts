import { mediaUrl } from "../../../../view-models/media-url";
import { registerDrawer, targetFraction, visualRoot } from "./core";

registerDrawer("ring", ctx => {
  const { props, svg, color } = ctx;
  const root = visualRoot(ctx.host);
  const settings = props.ring;
  // Legacy empty ring settings select the centre grid. An end style alone uses the plain ring.
  const centre = settings?.ring_ends && Object.keys(settings).length === 1 ? undefined : settings;
  const ring = svg("svg", {
    viewBox: "0 0 220 220", width: 220, height: 220,
    style: `grid-area:${centre ? "1 / 1 / 6" : "1 / 1"};max-width:100%;height:auto`,
  });
  root.style.display = "grid";
  root.style.placeItems = "center";
  const count = root.querySelector<HTMLElement>("[data-lg-dyn-count]");
  if (count) count.style.gridArea = centre ? "3 / 1" : "1 / 1";
  const radius = 96;
  const length = 2 * Math.PI * radius;
  const circle = { cx: 110, cy: 110, r: radius, fill: "none", "stroke-width": 12 };
  ring.appendChild(svg("circle", { ...circle, stroke: color("track") }));
  const arc = svg("circle", {
    ...circle, stroke: color("line"), "stroke-linecap": settings?.ring_ends === "square" ? "butt" : "round",
    "stroke-dasharray": length, transform: "rotate(-90 110 110)",
  });
  ring.appendChild(arc);
  root.appendChild(ring);

  if (centre) {
    // Live screen 03: emoji above the number, a small word under it, all
    // inside the ring. Rows 1 and 5 share the space the ring leaves free.
    root.style.gridTemplateRows = "1fr auto auto auto 1fr";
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
      return fraction;
    },
  };
});
