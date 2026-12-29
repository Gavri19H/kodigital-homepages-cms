import { runInNewContext } from "node:vm";
import { describe, it } from "vitest";
import { observePair } from "../scripts/looks-copy/observe";
import { call, INVENTORY } from "../scripts/looks-copy/runner/lib";
import { observeCopyPair } from "../scripts/looks-copy/to-v1";
import type { Inv, InvRow } from "../scripts/looks-copy/types";
import { card, check, widths } from "./helpers/dyn-t466-capture";

// dyn-look-s6-stored-index's VM runs the shipped recorder. Change only the
// computed property on the label, independently of the button's own value.
function footer(w: number, span: boolean, sm: string) {
  const width = w - (span ? 60 : 40);
  const rect = { x: (w-width)/2, y: 715, width, height: 55 };
  const text = { nodeType: 3, textContent: "Continue" };
  const button = {
    tagName: "BUTTON", childNodes: span ? [] : [text], className: "lg-btn lg-continue",
    attributes: [
      { name: "data-component-type", value: "ContinueButton" },
      { name: "data-lg-part", value: "ContinueButton:1" },
      { name: "data-lg-pin", value: "bottom" },
      { name: "data-lg-section-id", value: "quote" },
    ],
    getAttribute: () => null, getBoundingClientRect: () => rect,
  };
  const label = { ...button, tagName: "SPAN", parentElement: button, attributes: [], className: "",
    childNodes: [text], getBoundingClientRect: () => ({ x: w/2-40, y: 730, width: 80, height: 22 }) };
  const inv: Inv = runInNewContext(call(INVENTORY), {
    document: { querySelectorAll: () => span ? [button,label] : [button], body: { scrollHeight: 800 },
      documentElement: { scrollHeight: 800, scrollWidth: w },
      createRange: () => ({ selectNodeContents() {}, getClientRects: () => [{ left:w/2-40, right:w/2+40, top:730, bottom:752, width:80, height:22 }] }) },
    scrollY: 0, innerWidth: w, innerHeight: 800, location: { href: "" },
    getComputedStyle: (el: unknown) => {
      const smoothing = el === (span ? label : button) ? sm : "auto";
      return { webkitFontSmoothing: smoothing, getPropertyValue: (k: string) => k === "-webkit-font-smoothing" ? smoothing : "",
        position: el === button ? "fixed" : "static", backgroundColor: el === button ? "#134877" : "none",
        backgroundImage:"none", fontFamily:"Arial", fontSize:"16px", boxShadow:"none", transitionDuration:"0s",
        transform:"none", filter:"none", animationName:"none" };
    },
  });
  return { ...card(w, []), inv };
}

describe("piece 1", () => {
  for (const w of widths) {
    it(`T466.1-18 P10:ST-030 record smoothing and pair pinned Continue with its label ${w}`, () => {
      const a = footer(w, false, "antialiased"), b = footer(w, true, "subpixel-antialiased");
      const rows = observePair(a,b,w);
      const values = (prop: string) => rows.filter(r => r.prop === prop && r.item === "Continue").map(r => [r.orig,r.ours]);
      check("pair Continue button with span, measure enclosing controls", values("pin.width"), [[w-40+"px",w-60+"px"]]);
      const pair = ["antialiased","subpixel-antialiased"];
      check("record Continue button and child span styles", [a,b].map(c => c.inv.rows.find(r => r.t === "Continue")?.sm), pair);
      check("compare Continue smoothing", values("text.smoothing"), [pair]);
    });

    it(`T466.1-11 P10:CP-R04 self box, tap, pseudo marks and pictures ${w}`, () => {
      function sample(ours: boolean) {
        const answer = (picked: boolean): InvRow[] => [
          { tag:"div", box:[10,300,w-20,100], bg:"#FF00FF" },
          { tag:"span", box:[20,320,200,50], t:"Walking", self:1, br:"8",
            bg:picked ? (ours ? "#FF3333" : "#113399") : undefined },
          { tag:"span::after", pseudo:1, box:[20,320,200,50], bg: picked ? (ours ? "#999999" : "#222222") : "#FFFFFF" },
        ];
        return { ...card(w, [
          {tag:"img", src:"portrait", box:[15,20,90,90]},
          {tag:"img", src:"plan", box:[15,140,ours ? 128 : 110,100]}, ...answer(false)
        ]), picks:[{what:"click Walking",inv:card(w,answer(true)).inv!}] };
      }
      const rows = observeCopyPair(sample(false),sample(true),w);
      const values = (prop: string) => rows.filter(r => r.prop === prop).map(r => [r.item,r.orig,r.ours]);
      check("exclude enclosing magenta panel for self-painted Walking", values("box.fill"), [["Walking","none","none"]]);
      check("tap Walking", values("state.picked.fill"), [["Walking","#113399","#FF3333"]]);
      check("compare Walking ::after", values("state.picked.marks"), [["Walking","after #222222","after #999999"]]);
      check("pair both pictures after resizing only plan", values("picture.size"), [
        ["portrait↔portrait","90x90","90x90"],["plan↔plan","110x100","128x100"]
      ]);
    });
  }
});
