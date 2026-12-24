import type { LookCssContext, LookCssDecl } from "../css";

const X = "place.offset_x";
const Y = "place.offset_y";
const CARD_PAD = "var(--lg-l2-side-pad,var(--lg-space-md))";

/** Elements that always stand beside or inside another one: a line of their own is nothing they can have. */
export const NEVER_ALONE: ReadonlySet<string> = new Set(["answer_tick", "unit_switch", "slider_fill", "slider_handle"]);
// What stands side by side, by the names the page gives it (designs/default-funnel/styles.ts, designs/frame.ts, dynamic/l1, l2, r6-p05).
const within = (boxes: string) => `:is(${boxes}) *`;
const oneColumn = '[data-btn-layout="list"],[data-btn-layout="card"],[data-multi-buttons="stack"],[style*="--lg-cols:1;"],[style$="--lg-cols:1"],' +
  '[data-l2-look]:not([data-l2-look="side_by_side"],[data-l2-look="pills"],[data-l2-look="logo_tiles"])';
/** The answers of a group in columns, and what is in them. An error under them has a line of its own. */
const answers = (group: string) => `${group}:not(${oneColumn}) > [data-lg-choice],${group}:not(${oneColumn}) > [data-lg-choice] *`;
// These become one column on a phone, so there each part stands alone.
const STACKS = within('.lg-el-row:not([data-mobile="keep"]),.lg-columns[data-mobile="stack"],.lg-stack[data-direction="horizontal"]') +
  "," + answers(".lg-card-grid");
const ROWS = within('.lg-el-row[data-mobile="keep"],.lg-columns:not([data-mobile="stack"]),.lg-grid-container,[data-lg-slide-track="peek"],' +
  '[data-l1-name-layout="side_by_side"],[data-p05-list-look="tiles"],.lg-frame-progress--with-back,.lg-frame-header--back,.lg-card-multi,' +
  ':is([data-l2-place="left"],[data-l2-place="right"]) > [data-lg-choice]') + "," + answers(".lg-answer-group");

/** "Edge to edge: Yes" with the elements it is for, those alone in their row: [what the selector gets, the declarations, only on a phone].
 *  Beside something the choice writes nothing, so the element stays where it is without it (S0, REQUESTS line 3113). */
export function writeEdge(c: LookCssContext): [where: string, decls: LookCssDecl[], phone: boolean][] {
  if (!c.has("place.bleed") || c.get("place.bleed") !== true || c.role === "answer_picture" || NEVER_ALONE.has(c.role)) return [];
  const decls = edge(c);
  // The handle and the invisible field reach half a handle past the track, which would make the page wider than the screen.
  if (c.role === "slider") decls.push(["overflow-x", "clip"]);
  // Under answers in columns the error stands in the first column's cell. Its own line is the whole width.
  if (c.role === "error_text") decls.push(["grid-column", "1 / -1"]);
  return [
    [`:where(:not(${ROWS},${STACKS}))`, decls, false],
    [`:where(${STACKS}):where(:not(${ROWS}))`, decls, true],
  ];
}

/** The two values of place.bleed as declarations. */
function edge(c: LookCssContext): LookCssDecl[] {
  const bleed = c.get("place.bleed") === true;
  // Split the excess width between the two edges. A fixed sibling or gap in a flex row
  // must not shrink that width back inside the container. Restore normal shrink on reset.
  return [["width", bleed ? "100cqi" : "100%"], ["max-width", bleed ? "none" : "100%"],
    ["margin-inline", bleed ? "calc(50% - 50cqi)" : "0"], ["flex-shrink", bleed ? "0" : "1"], ...edgePad(c, bleed)];
}

/** Cancel built-in padding only. Explicit box padding still owns its side (X29/X30). */
function edgePad(c: LookCssContext, bleed: boolean): LookCssDecl[] {
  const pad = bleed ? "0" : "revert";
  const left = c.get("box.pad.left") === undefined;
  const right = c.get("box.pad.right") === undefined;
  return left && right ? [["padding-inline", pad]] : left || right ? [[left ? "padding-left" : "padding-right", pad]] : [];
}

/** `sheet`: the look sheet writes "Edge to edge: Yes" as a rule of its own (writeEdge). */
export function write(c: LookCssContext, sheet = false): LookCssDecl[] {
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
        ["min-width", bleed && order !== "before" && order !== "after" ? `calc(100% + 2 * ${CARD_PAD})` : "0"], ...edgePad(c, bleed));
    } else if (!bleed || !sheet) out.push(...edge(c));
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
