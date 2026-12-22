// Look kind "layout" (PLAN-P07 §3.2). Owner after merge M1: P03. Until then it draws the built-in field.
import type { LookKind } from "./index";

export const layout: LookKind = {
  kind: "layout",
  label: "Layout",
  render: function (ctx) { ctx.helpers.field(ctx); },
  summary: function () { return ""; },
};
