// Look kind "states" (PLAN-P07 §3.2). Owner after merge M1: P04. Until then it draws the built-in field.
import type { LookKind } from "./index";

export const states: LookKind = {
  kind: "states",
  label: "States",
  render: function (ctx) { ctx.helpers.field(ctx); },
  summary: function () { return ""; },
};
