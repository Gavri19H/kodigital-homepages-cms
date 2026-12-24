// Look kind "font" (PLAN-P07 §3.2). Owner after merge M1: P09. Until then it draws the built-in field.
import type { LookKind } from "./index";

export const font: LookKind = {
  kind: "font",
  label: "Font",
  render: function (ctx) { ctx.helpers.field(ctx); },
  summary: function () { return ""; },
};
