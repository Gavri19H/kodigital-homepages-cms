import { registerDrawer, targetFraction, visualRoot } from "./core";

registerDrawer("ring", ctx => {
  const { props, svg, color } = ctx;
  const root = visualRoot(ctx.host);
  const ring = svg("svg", {
    viewBox: "0 0 220 220", width: 220, height: 220,
    style: "grid-area:1 / 1;max-width:100%;height:auto",
  });
  root.style.display = "grid";
  root.style.placeItems = "center";
  const count = root.querySelector<HTMLElement>("[data-lg-dyn-count]");
  if (count) count.style.gridArea = "1 / 1";
  const radius = 96;
  const length = 2 * Math.PI * radius;
  const circle = { cx: 110, cy: 110, r: radius, fill: "none", "stroke-width": 12 };
  ring.appendChild(svg("circle", { ...circle, stroke: color("track") }));
  const arc = svg("circle", {
    ...circle, stroke: color("line"), "stroke-linecap": "round",
    "stroke-dasharray": length, transform: "rotate(-90 110 110)",
  });
  ring.appendChild(arc);
  root.appendChild(ring);

  const target = props.fill.mode === "value" ? targetFraction(ctx) : 1;
  return {
    frame(t) {
      const fraction = t * target;
      arc.setAttribute("stroke-dashoffset", String(length * (1 - fraction)));
      return fraction;
    },
  };
});
