// Look role "chart_drawing" (draw-api v1 §5). Each Visual kind draws inside its own host.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "chart_drawing",
  label: "Chart drawing",
  owner: "S3",
  elements: [
    { part: "part-line-chart", selector: "div.lg-dyn-visual--line" },
    { part: "part-bars-chart", selector: "div.lg-dyn-visual--bars" },
    { part: "part-scale", selector: "div.lg-dyn-visual--scale" },
    { part: "part-cycle", selector: "div.lg-dyn-visual--cycle" },
    { part: "part-ring-loader", selector: "div.lg-dyn-visual--ring" },
  ],
};
