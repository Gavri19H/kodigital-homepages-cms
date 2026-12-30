import { expect, it, vi } from "vitest";
import { panel } from "./helpers/dyn-t320-panel";
import { part } from "./helpers/dyn-look-p01-drawn";
import { sectionViewCss } from "../src/admin/leadgen/studio/section-view";
import { miniDocument } from "./helpers/mini-dom";
import { visualHooks } from "../src/public/leadgen/dynamic/l6/client/core";
import "../src/public/leadgen/dynamic/l6/client/ring";

it("T320.1-11 Card accepts eight digits in the border control", () => {
  const p = panel(part("part-card"), "part-card", "Style", "info_card");
  const key = "box.border.colour", ink = "#1B3A5C80";
  const input = p.root.querySelectorAll('[data-look-key="'+key+'"] input[type=text]').find(p.visible)!;
  input.value = ink;
  input.fire("change");
  expect(p.changes[key], "border input refused eight digits").toBe(ink);
  expect(p.stored().look.info_card[key]).toBe(ink);
});

it("T320.1-After-3 Email Reset then Small", () => {
  const id = "part-email/style/box-height";
  const p = panel(part("part-email",{"design_overrides.size.height":"large"}),"part-email","Style","input",
    { input: { "size.height": "48px" } });
  expect(p.picked(id)).toEqual(["Large"]);
  const row = p.root.querySelector('[data-look-preset="'+id+'"]')!;
  const reset = row.querySelectorAll("[data-look-reset]").filter(p.visible);
  expect(reset.length,"missing Reset on Email height").toBe(1);
  reset[0]!.click();
  expect(p.picked(id),"Reset left an active height").toEqual([]);
  const unit = row.querySelector('select[aria-label="Unit"]')!;
  expect(p.visible(unit)).toBe(true);
  expect(unit.value).toBe("");
  expect(unit.children.find(o=>o.value===unit.value)?.textContent,"inherited height on Reset").toMatch(/Theme: 48 ?px/);
  expect(row.querySelectorAll("[data-look-reset]").filter(p.visible)).toHaveLength(0);
  p.press(id,"Small");
  expect(p.stored().look.input["size.min_height"]).toBe(44);
});

it("T320.2-14 Picture cards offer the Large height chip", () => {
  const id = "part-picture-answers/style/answer-height";
  const p = panel(part("part-picture-answers"),"part-picture-answers","Style","answer_card");
  p.press(id,"Large");
  expect(p.picked(id)).toEqual(["Large"]);
  expect(p.stored().look.answer_card["size.min_height"]).toBe(96);
});

it("T320.1-4 Ring count inherits the label colour", () => {
  const document = miniDocument('<head></head><body><div data-lg-dyn="Visual" data-lg-dyn-id="ring"></div></body>');
  const root = document.querySelector("div")!;
  Object.assign(root.style,{getPropertyValue:()=>""});
  Object.assign(document,{createElementNS:(_:string,tag:string)=>document.createElement(tag)});
  const theme:Record<string,string> = {"--lg-dyn-visuals-labels":"#264782","--lg-dyn-visuals-highlight":"#905060"};
  vi.stubGlobal("document",document);
  vi.stubGlobal("window",{__LG_DYN__:{l6Text:{format:String}}});
  vi.stubGlobal("getComputedStyle",()=>({getPropertyValue:(k:string)=>theme[k]??""}));
  vi.stubGlobal("matchMedia",()=>({matches:true}));
  try {
    const hooks = visualHooks({vars:()=>{},emit(){}} as never);
    const props = {kind:"ring",fill:{mode:"value",seconds:1,show:"percent"},end:{num:100},max:{num:100}};
    hooks.renderComponent!({type:"Visual",question_id:"ring",props} as never, root as never);
    expect(root.querySelector("[data-lg-dyn-count]")!.style.color).toBe(theme["--lg-dyn-visuals-labels"]);
  } finally { vi.unstubAllGlobals(); }
});

// Offline companions to 3-longest. Check the matching Studio rules and the
// actual fold groups. Only the browser cases measure rectangles and wrapping.
it("T320-longest-panel-folds Size and Spacing can stay open together", () => {
  const p = panel(part("part-text"),"part-text","Style","body_text");
  const groups = ["Size","Spacing"].map(name=>{
    const fold = p.root.querySelector('[data-insp-tab="Style"] [data-part-fold="'+name+'"]')!;
    expect(p.visible(fold)).toBe(true);
    return fold.getAttribute("name") || (fold as any).name;
  });
  expect(groups[0] && groups[0] === groups[1], "exclusive folds").toBeFalsy();
});

for (const [which,entry,face,selector] of [
  ["style","card",'<details open data-part-fold="Size"><span class="form-label">Element height</span></details>',".form-label"],
  ["button-lists","button",'<select data-here-role><option selected value="button_text">Button text</option></select><div data-look-key="text.size"><span data-part-caption>Label size</span></div>',"[data-part-caption]"],
  ["text","choice",'<div data-picked-answer="Which of these plans would you like to follow with your whole family"></div>',"[data-picked-answer]"]
]) it("T320-longest-panel-"+which+" visible caption",()=>{
  const doc = miniDocument('<div data-builder-studio><div data-insp-root><div data-insp-entry="part-'+entry+'">'+face+'</div></div></div>');
  const caption = doc.querySelector(selector!)!;
  const styles = new Map<string,string>();
  for (const [,rule,body] of sectionViewCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/max-width|overflow|color:|white-space/.test(body!) || !/data-part-caption|form-label|data-picked-answer/.test(rule!)) continue;
    if (rule!.endsWith("::after") !== (which==="text")) continue;
    if (!doc.querySelectorAll(rule!.replace(/::after$/,"")).includes(caption)) continue;
    for (const decl of body!.split(";")) {
      const [k,v] = decl.split(":").map(s=>s.trim());
      if (k && v && (v.endsWith("!important") || !styles.get(k)?.endsWith("!important"))) styles.set(k,v);
    }
  }
  const value = (k:string)=>styles.get(k)?.replace(/!important$/,"");
  if (which==="text") {
    expect(value("content")).toContain("data-picked-answer");
    expect(value("color")).not.toBe("transparent");
  } else if (value("overflow")==="hidden" && value("white-space")==="nowrap" && value("max-width")?.endsWith("px")) {
    expect(parseFloat(value("max-width")!),"clipped caption").toBeGreaterThan(caption.textContent.length * 4);
  }
});
