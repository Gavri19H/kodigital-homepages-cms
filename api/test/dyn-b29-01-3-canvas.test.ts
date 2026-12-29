import { expect,it } from "vitest";
import { renderStory } from "../src/public/leadgen/dynamic/story/render";
import { miniDocument } from "./helpers/mini-dom";

const slides=[{text:"Start here",time:3},{text:"Walk today",time:3}];
it("Two Stories with identical times keep the card rows off big text",()=>{
  const section = (["card","big_text"] as const).map(look=>'<div data-lg-dyn="Story">'+renderStory({look,slides},undefined,{},true)+'</div>').join("");
  const marks=miniDocument(section).querySelectorAll("[data-lg-story-preview]").map(el=>el.getAttribute("data-lg-story-preview"));
  expect(marks).toHaveLength(2);
  expect(section).toContain("grid-template-rows:");
  expect(marks[0]).not.toBe(marks[1]);
});
const browser=it.runIf(process.env.B29_BROWSER==="1");
for(const width of [390,1280] as const){
  browser("Story card and big text keep their own rows "+width, async()=>{
    const {startBoth,next}=await import("./helpers/dyn-look-editor-page");
    const both=await startBoth();
    try {
      await both.show([...["card","big_text"].map(look=>({type:"Story",question_id:"q_"+look,props:{slides,look}})),next()]);
      const rows=await both.measure("canvas",width,()=>{
        const w=globalThis as any;
        const decks=[...w.document.querySelectorAll('[data-lg-dyn="Story"]')];
        return decks.length===2 ? decks.map(el=>w.getComputedStyle(el).gridTemplateRows.split(" ").length) : null;
      },undefined);
      expect(rows).toEqual([3,1]);
    } finally {await both.stop();}
  },120000);
  for(const entry of ["part-slides","part-checkout","part-tick-box"]) browser(entry+" matches the visitor "+width, async()=>{
    const {alone,onCanvas,onPage,openPart,openVisitor}=await import("./helpers/dyn-t335-same");
    const {phone}=await import("./helpers/dyn-t308-page");
    await alone(entry,async(w,one)=>{
      const p=await openPart(w,one),v=await openVisitor(w,width);
      const a=await onCanvas(p,one,width),b=await onPage(v,one,width);
      if(entry==="part-tick-box"){
        const square=(el:any)=>{const style=el.ownerDocument.defaultView.getComputedStyle(el);return [style.width,style.height,style.accentColor];};
        const live=await v.locator("[data-l2-tick]:visible").first().evaluate(square);
        expect(await p.frameLocator(phone).locator("[data-l2-tick]:visible").first().evaluate(square)).toEqual(live);
      }else expect(Math.abs(a.height-b.height)).toBeLessThanOrEqual(1);
    });
  },150000);
}
