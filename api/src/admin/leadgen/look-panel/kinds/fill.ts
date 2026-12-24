// Look kind "fill" (PLAN-P07 §3.2). Owner after merge M1: P02. Until then it draws the built-in field.
import type { LookKind } from "./index";

export const fill: LookKind = {
  kind: "fill",
  label: "Fill",
  render: function (ctx) { ctx.helpers.field(ctx); },
  summary: function () { return ""; },
};
