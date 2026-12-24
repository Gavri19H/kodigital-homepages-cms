// Look kind "size" (PLAN-P07 §3.2). Owner after merge M1: P03. Until then it draws the built-in field.
import type { LookKind } from "./index";

export const size: LookKind = {
  kind: "size",
  label: "Size",
  render: function (ctx) { ctx.helpers.field(ctx); },
  summary: function () { return ""; },
};
