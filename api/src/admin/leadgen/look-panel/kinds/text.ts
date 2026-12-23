// Look kind "text" (PLAN-P07 §3.2). Owner after merge M1: P02. Until then it draws the built-in field.
import type { LookKind } from "./index";

export const text: LookKind = {
  kind: "text",
  label: "Text",
  render: function (ctx) { ctx.helpers.field(ctx); },
  summary: function () { return ""; },
};
