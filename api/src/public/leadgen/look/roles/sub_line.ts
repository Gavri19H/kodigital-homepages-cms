// Look role "sub_line" (draw-api v1 §5): the line under the screen headline. Selector verified in today's code
// (components/presets.ts renderSubheadline :1316, `<p class="lg-subheadline">`, stored type Subheadline).
// No states: the sub-line has none.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "sub_line", label: "Sub-line", owner: "S3",
  elements: [{ part: "part-subheadline", selector: "p.lg-subheadline" }],
};
