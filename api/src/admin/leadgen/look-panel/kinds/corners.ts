// Look kind "corners" (PLAN-P07 §3.2). Owner after merge M1: P02. Until then it draws the built-in field.
import type { LookKind } from "./index";

export const corners: LookKind = {
  kind: "corners",
  label: "Corners",
  render: function (ctx) { ctx.helpers.field(ctx); },
  summary: function () { return ""; },
};
