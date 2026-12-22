// X29/X30 proof (S0 ruling X30, CONTRACT §22): "stored N → structural spacing 0 on that side", measured on the page as
// drawn. Not shipped to any page: the drawing is CSS only (look/css.ts lookSideCss zeroes our built-in spacing on a side
// a look sets), so a stored space must measure as exactly N here.
// Gap above = the element's top − the bottom of the box before it: the nearest earlier in-flow sibling that ends above
// it; with none, the same one level up (through the wrappers it opens), or the inside edge of a box around it that
// draws (a fill, border or shadow: a question card) or is a box role (an answer card). The neighbour's own padding is inside its box (X30(b): that is the neighbour's own, which the proposer stores).
// An element that draws nothing itself (no text, picture, fill, border or shadow) starts where its first in-flow
// content starts. Gap below = the mirror. None before (after) it on the page: no gap (null). Column inset = the
// column's padding plus the margin, border and padding of every wrapper its content opens (closes) on that side, down
// to the first drawn box (its margin counts, its own border and padding are inside it) (left/right: border and padding;
// an auto margin centres, it is no space). Out of the flow (fixed, absolute, display:none, no height) is never a
// neighbour; a sticky bar keeps its place in the flow.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Doc = any;
type El = any;
export interface GapEntry { el: El; kind: string; got: number | null; anchor: El }
export type FixedEdge = "top" | "bottom";

/** In the page: reports the gap above ("margin-top"), the gap below ("margin-bottom") and the inset of each side
 *  ("padding-*") of every drawn element of `els`. `boxes`: the box roles' elements (the climb stops at their inside
 *  edge). A declared fixed edge measures against the viewport. Self-contained (sent to the page as text). */
export function visibleGaps(doc: Doc, els: El[], report: (entry: GapEntry) => void, boxes = "",
  fixedEdges?: ReadonlyMap<El, FixedEdge>): void {
  const win = doc.defaultView;
  const cs = (e: El) => win.getComputedStyle(e);
  const px = (e: El, k: string) => parseFloat(cs(e).getPropertyValue(k)) || 0;
  const rect = (e: El) => e.getBoundingClientRect();
  const isBox = (e: El) => !!boxes && e.matches(boxes);
  const page = (e: El) => e === doc.documentElement || e === doc.body || e.matches("#lg-funnel-root,.lg-preview");
  const floating = (e: El) => {
    for (let x = e; x && x !== doc.body; x = x.parentElement) if (/^(fixed|absolute)$/.test(cs(x).position)) return true;
    return false;
  };
  const inFlow = (e: El) => !/^(script|style|template)$/.test(e.localName) && cs(e).display !== "none" &&
    !/^(fixed|absolute)$/.test(cs(e).position) && rect(e).height > 0;
  const kids = (e: El) => Array.from(e.children as ArrayLike<El>).filter(inFlow);
  const alpha = (c: string) => {
    if (!c || c === "transparent") return 0;
    const m = /rgba?\(([^)]*)\)/.exec(c);
    if (!m) return 1;
    const p = m[1]!.split(/[\s,/]+/).filter(Boolean);
    return p.length > 3 ? parseFloat(p[3]!) : 1;
  };
  const draws = (e: El): boolean => {
    const s = cs(e);
    if (/^(img|svg|video|canvas|input|select|textarea|iframe|picture)$/.test(e.localName)) return true;
    for (const n of Array.from(e.childNodes as ArrayLike<El>)) if (n.nodeType === 3 && (n.textContent ?? "").trim()) return true;
    if (alpha(s.backgroundColor) > 0 || s.backgroundImage !== "none") return true;
    for (const side of ["top", "right", "bottom", "left"]) {
      if (px(e, `border-${side}-width`) > 0 && !/none|hidden/.test(s.getPropertyValue(`border-${side}-style`)) &&
        alpha(s.getPropertyValue(`border-${side}-color`)) > 0) return true;
    }
    const shadow = s.boxShadow;
    return !!shadow && shadow !== "none" && (!/rgba?\([^)]*\)/.test(shadow) || alpha(/rgba?\([^)]*\)/.exec(shadow)![0]) > 0);
  };
  // Where an element starts (ends) to the eye: its own edge when it draws, else its first (last) in-flow content's.
  const edgeOf = (e: El, s: "top" | "bottom"): number => {
    const k = kids(e);
    if (draws(e) || isBox(e) || !k.length) return rect(e)[s];
    return s === "top" ? Math.min(...k.map(c => edgeOf(c, s))) : Math.max(...k.map(c => edgeOf(c, s)));
  };
  // Inside a flex or grid box, the room its items do not fill (stretched rows, centred items) is layout, not spacing.
  const slack = (p: El, s: "top" | "bottom") => {
    if (!/flex|grid/.test(cs(p).display)) return 0;
    const k = kids(p);
    if (!k.length) return 0;
    const r = rect(p);
    if (s === "top") {
      const start = r.top + px(p, "border-top-width") + px(p, "padding-top");
      return Math.max(0, Math.min(...k.map(c => rect(c).top - px(c, "margin-top"))) - start);
    }
    const end = r.bottom - px(p, "border-bottom-width") - px(p, "padding-bottom");
    return Math.max(0, end - Math.max(...k.map(c => rect(c).bottom + px(c, "margin-bottom"))));
  };
  let anchor: El = null; // the box the last gap was measured against
  const gap = (el: El, s: "top" | "bottom"): number | null => {
    anchor = null;
    if (fixedEdges?.get(el) === s) {
      if (cs(el).position !== "fixed") return null;
      return s === "top" ? rect(el).top : win.innerHeight - rect(el).bottom;
    }
    if (floating(el)) return null;
    const at = edgeOf(el, s);
    for (let x = el; ;) {
      for (let p = s === "top" ? x.previousElementSibling : x.nextElementSibling; p;
        p = s === "top" ? p.previousElementSibling : p.nextElementSibling) {
        if (!inFlow(p)) continue;
        const r = rect(p);
        if (s === "top" ? r.bottom <= at + 1 : r.top >= at - 1) { anchor = p; return s === "top" ? at - r.bottom : r.top - at; }
      }
      const w = x.parentElement;
      if (!w || page(w)) return null;
      if (isBox(w) || draws(w)) {
        anchor = w;
        const r = rect(w);
        return s === "top" ? at - (r.top + px(w, "border-top-width")) - slack(w, "top")
          : r.bottom - px(w, "border-bottom-width") - slack(w, "bottom") - at;
      }
      x = w;
    }
  };
  const side = { "padding-top": "top", "padding-right": "right", "padding-bottom": "bottom", "padding-left": "left" } as const;
  const inset = (el: El, k: keyof typeof side): number => {
    const s = side[k];
    let sum = px(el, k);
    for (let x = el; ;) {
      const k2 = kids(x);
      if (!k2.length) break;
      const next = s === "bottom" ? k2[k2.length - 1] : k2[0];
      if (s === "top" || s === "bottom") sum += px(next, `margin-${s}`);
      if (isBox(next) || draws(next) || !kids(next).length) break; // a drawn box is where the content starts
      sum += px(next, `border-${s}-width`) + px(next, `padding-${s}`);
      x = next;
    }
    return sum;
  };
  for (const el of els) {
    if (!(rect(el).height > 0 || rect(el).width > 0)) continue; // not drawn on this screen: nothing to measure
    report({ el, kind: "margin-top", got: gap(el, "top"), anchor });
    report({ el, kind: "margin-bottom", got: gap(el, "bottom"), anchor });
    for (const k of Object.keys(side) as (keyof typeof side)[]) report({ el, kind: k, got: floating(el) ? null : inset(el, k), anchor: null });
  }
}

/** Page text that defines window.__lgVisibleGaps (bundlers that keep function names wrap inner ones in `__name`). */
export function visibleGapSource(): string {
  return `window.__lgVisibleGaps=(function(__name){return ${visibleGaps.toString()}})(function(f){return f});`;
}
