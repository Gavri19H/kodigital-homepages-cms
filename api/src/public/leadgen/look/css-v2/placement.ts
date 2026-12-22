import type { LookCssContext, LookCssDecl } from "../css";

const X = "place.offset_x";
const Y = "place.offset_y";
const CARD_PAD = "var(--lg-l2-side-pad,var(--lg-space-md))";

export function write(c: LookCssContext): LookCssDecl[] {
  const out: LookCssDecl[] = [];
  // State scale owns transform. Only desktop inherits the other axis from the base translation.
  if (c.has(X) || c.has(Y)) {
    const axis = (key: string) => c.phone && !c.has(key) ? 0 : c.get(key) ?? 0;
    out.push(["translate", `${axis(X)}px ${axis(Y)}px`]);
  } else if (c.phone && (c.get(X) !== undefined || c.get(Y) !== undefined)) {
    out.push(["translate", "none"]);
  }

  if (c.has("place.self")) {
    const self = String(c.get("place.self"));
    out.push(["justify-self", self], ["align-self", self]);
  }
  if (c.has("place.content_align") || (c.has("place.layout") && c.get("place.content_align") !== undefined)) {
    const text = String(c.get("place.content_align"));
    const flex = text === "left" ? "flex-start" : text === "right" ? "flex-end" : "center";
    // Cards stack their children, buttons lay them out in a row. The answer_card role covers both.
    const layout = c.get("place.layout");
    const stack = layout === "stack" || (layout === undefined && c.role.endsWith("_card"));
    if (!stack || (layout === undefined && c.role === "answer_card")) out.push(["justify-content", flex]);
    if (stack) out.push(["align-items", flex]);
    if (c.has("place.content_align")) out.push(["text-align", text]);
  }

  const order = c.get("place.order");
  const bleed = c.get("place.bleed") === true;
  const picture = c.role === "answer_picture";
  if (c.has("place.bleed") || (picture && bleed && c.has("place.order"))) {
    if (picture) {
      // Use the card's media inset (or the theme spacing) on the outside of a row item.
      // The other margin keeps the picture against that edge when the row has room.
      const edge = `calc(-1 * ${CARD_PAD})`;
      const margin = order === "before" ? `${edge} auto` : order === "after" ? `auto ${edge}` : edge;
      out.push(["margin-inline", bleed ? margin : "0"],
        ["min-width", bleed && order !== "before" && order !== "after" ? `calc(100% + 2 * ${CARD_PAD})` : "0"]);
    } else {
      // Split the excess width between the two edges. A fixed sibling or gap in a flex row
      // must not shrink that width back inside the container. Restore normal shrink on reset.
      out.push(["width", bleed ? "100cqi" : "100%"], ["max-width", bleed ? "none" : "100%"],
        ["margin-inline", bleed ? "calc(50% - 50cqi)" : "0"], ["flex-shrink", bleed ? "0" : "1"]);
    }
    // Cancel built-in padding only. Explicit box padding still owns its side (X29/X30).
    const pad = bleed ? "0" : "revert";
    const left = c.get("box.pad.left") === undefined;
    const right = c.get("box.pad.right") === undefined;
    if (left && right) out.push(["padding-inline", pad]);
    else if (left || right) out.push([left ? "padding-left" : "padding-right", pad]);
  }
  if (c.has("place.order")) {
    // Clear the other kind of ordering when a responsive value switches between flow and layering.
    if (order === "before" || order === "after") {
      out.push(["order", order === "before" ? "-1" : "1"], ["z-index", "auto"]);
    } else {
      out.push(["order", "0"], ["position", "relative"], ["z-index", order === "behind" ? "-1" : "1"]);
    }
  }
  return out;
}
