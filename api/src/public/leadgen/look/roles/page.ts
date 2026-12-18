// Look role "page" (draw-api v1 §5 G1 selectors; S2-R6): the shared scope root itself — the visitor page / preview /
// Play root (#lg-funnel-root) and the editor canvas root (.lg-preview). The literal equals LOOK_SCOPE (look/css.ts);
// it is written out because css.ts imports this registry. lookCss writes it as the root, not below it.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "page", label: "Page", owner: "S2",
  elements: [{ part: "page", selector: ":is(#lg-funnel-root,.lg-preview)" }],
};
