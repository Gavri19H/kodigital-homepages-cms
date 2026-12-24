// Look kind "motion" (PLAN-P07 §3.2). Owner after merge M1: P04. Until then it draws the built-in field.
import type { LookKind } from "./index";

export const motion: LookKind = {
  kind: "motion",
  label: "Motion",
  render: function (ctx) { ctx.helpers.field(ctx); },
  summary: function () { return ""; },
};
