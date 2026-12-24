import type { LookCssContext, LookCssDecl } from "../css";

/** The ring of a busy element, drawn after its words (RQ-P04-05, G12). It is the old pay button's ring
 *  (dynamic/l10/client/ui.ts whilePaying). The look player turns it. */
export function spinnerRing(shown: boolean): LookCssDecl[] {
  if (!shown) return [["content", "none"]];
  return [["content", '""'], ["display", "inline-block"], ["box-sizing", "border-box"], ["inline-size", "1em"], ["block-size", "1em"],
    ["vertical-align", "-.15em"], ["margin-inline-start", "var(--lg-space-xs)"], ["border", "2px solid currentColor"],
    ["border-inline-end-color", "transparent"], ["border-radius", "50%"]];
}

export function write(c: LookCssContext, state: string): LookCssDecl[] {
  const out: LookCssDecl[] = [];
  const effect = `state.${state}.effect`;
  if (c.has(effect)) out.push(["--lg-look-effect", String(c.get(effect))]);
  if (c.has(`state.${state}.spinner`)) out.push(["--lg-look-spinner", String(c.get(`state.${state}.spinner`))]);
  const visible = `state.${state}.visible`;
  if (c.has(visible)) {
    if (c.get(visible) === false) return [...out, ["display", "none"]];
    // An explicit true can undo a base false. Keep the stored layout when one is set.
    const layout = c.get("place.layout");
    return [...out, ["display", layout === "grid" ? "grid" : layout ? "flex" : "revert"]];
  }
  if (state !== "stuck") return out;

  // Match the pinned row in designs/dyn-frame.ts, including its sizing when any dimension is set.
  if (c.has("state.stuck.above")) out.push(["margin-top", `${c.get("state.stuck.above")}px`]);
  if (c.has("state.stuck.min_height")) {
    out.push(["min-height", `${c.get("state.stuck.min_height")}px`], ["align-content", "center"], ["box-sizing", "border-box"]);
  }
  if (c.has("state.stuck.pad_y")) out.push(["padding-block", `${c.get("state.stuck.pad_y")}px`]);
  const rowSize = c.has("state.stuck.above") || c.has("state.stuck.min_height") || c.has("state.stuck.pad_y");
  if (rowSize) out.push(["flex-shrink", "0"]);
  // A fixed bar with a fixed width ignores its trailing inset. Let the two edges size it.
  if (c.has("state.stuck.left")) out.push(["left", `${c.get("state.stuck.left")}px`]);
  if (c.has("state.stuck.right")) out.push(["right", `${c.get("state.stuck.right")}px`]);
  if (rowSize || c.has("state.stuck.left") || c.has("state.stuck.right")) {
    const inset = c.get("state.stuck.left") !== undefined || c.get("state.stuck.right") !== undefined;
    out.push(["width", !inset ? "100%" : c.get("size.width") === "fit" ? "fit-content" : "auto"]);
  }
  if (c.has("state.stuck.max_width")) out.push(["max-width", `${c.get("state.stuck.max_width")}px`], ["margin-inline", "auto"]);
  if (c.has("state.stuck.below")) {
    out.push(["bottom", `calc(var(--lg-stick-offset,0px) + ${c.get("state.stuck.below")}px + env(safe-area-inset-bottom,0px))`]);
  }
  return out;
}
