// Look kind "colour" (PLAN-P07 §3.2). Owner after merge M1: P02. Until then it draws the built-in field.
import type { LookKind } from "./index";

export const colour: LookKind = {
  kind: "colour",
  label: "Colour",
  render: function (ctx) { ctx.helpers.field(ctx); },
  summary: function () { return ""; },
};
