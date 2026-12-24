// Look kind "align" (PLAN-P07 §3.2). Owner after merge M1: P03. Until then it draws the built-in field.
import type { LookKind } from "./index";

export const align: LookKind = {
  kind: "align",
  label: "Align",
  render: function (ctx) { ctx.helpers.field(ctx); },
  summary: function () { return ""; },
};
