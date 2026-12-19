import type { LookCssContext, LookCssDecl } from "../css";

export function write(c: LookCssContext, state: string): LookCssDecl[] {
  if (state === "no_step" && c.has("state.no_step.visible")) {
    if (c.get("state.no_step.visible") === false) return [["display", "none"]];
    // An explicit true can undo a base false. Keep the stored layout when one is set.
    const layout = c.get("place.layout");
    return [["display", layout === "grid" ? "grid" : layout ? "flex" : "revert"]];
  }
  if (state !== "stuck") return [];

  // Match the pinned row in designs/dyn-frame.ts, including its sizing when any dimension is set.
  const out: LookCssDecl[] = [];
  if (c.has("state.stuck.above")) out.push(["margin-top", `${c.get("state.stuck.above")}px`]);
  if (c.has("state.stuck.min_height")) {
    out.push(["min-height", `${c.get("state.stuck.min_height")}px`], ["align-content", "center"], ["box-sizing", "border-box"]);
  }
  if (c.has("state.stuck.pad_y")) out.push(["padding-block", `${c.get("state.stuck.pad_y")}px`]);
  if (out.length) out.push(["flex-shrink", "0"], ["width", "100%"]);
  return out;
}
