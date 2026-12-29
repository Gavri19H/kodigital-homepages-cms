// @ts-nocheck -- T156 and T334 stages, T200 design regions.
import { describe,it,afterAll } from "vitest";
import { newStage,inlet,openSection } from "./helpers/dyn-t156-title";
import { editSection } from "./helpers/t39-stage";
import { setup,edit } from "./helpers/dyn-t334-page";
import { settle } from "./helpers/dyn-t229-pieces";
import { saveSection } from "./helpers/dyn-look-section-save";
import { judge,type Region } from "./helpers/cms-design";
const top = "[data-studio-topbar]", rail = ".studio-cell-library", canvas = ".studio-cell-canvas", inspector = ".studio-cell-inspector";
const frame = "#lg-studio-canvas-frame", section = "[data-outline-current-section]", tiles = "#lg-add-parts-panel [data-part-id]";
const tab = "[data-rail-tab]", size = "[data-canvas-switch]", tags = "[data-canvas-name],[data-container-chip],.studio-container-chip,[data-part-tag],[data-canvas-tag],[data-part-chip]";
const mainBar: Region = { root: top, fits: true, content: "#lg-section-name,[data-full-section-name]" };
const panelTabs = inspector + " [data-insp-tab-btn]";
const side: Region = { root: inspector, tabsAt: panelTabs, tabs: ["Content", "Style", "Animation", "Show when"] };
const list: Region = { root: rail, content: "[data-outline-words]", tabs: ["Layers", "Add"], tabsAt: tab };
const desk: Region = { root: canvas, content: frame };
const T={timeout:120000};
const assertSame=(action,got,want)=>{
 if(JSON.stringify(got)!==JSON.stringify(want))throw Error(action+" → "+JSON.stringify(got).slice(0,500)+", expected "+JSON.stringify(want).slice(0,500));
};
async function design(p){
 const issues=[];
 for(const region of [mainBar,list,desk,side,{root:".builder-desk .studio-canvas-controls"}]){
   if(await p.locator(region.root).first().isVisible()) issues.push(...await judge(p,region));
 }
 return issues.map(x=>x.rule+" "+x.says);
}
async function readCanvas(p){
 await settle(p);
 return p.frameLocator(frame).locator("body").evaluate(b=>{
   const read=s=>[...b.querySelectorAll(s)].filter(e=>e.getBoundingClientRect().width).map(e=>{
     const r=e.getBoundingClientRect(),css=getComputedStyle(e);
     return [Math.round(r.width),Math.round(r.x),css.backgroundColor,css.color,css.borderRadius];
   });
   return ["[data-frame-region]","[data-lg-back]",".lg-question-card",".lg-frame-slot","[data-question-id]"].map(read);
 });
}
for(const [i,width] of [390,1280].entries())describe("piece "+(13+i),()=>{
 let stage,room;
 afterAll(async()=>{await stage?.close();await room?.close();},60000);
 it("T427.1-1 S0:CANVAS-OTHER-DRESS-AFTER-SAVE "+width,T,async()=>{
   stage=await newStage();const stored=await inlet(stage);
   const {page,title}=await openSection(stage,width,"stored",stored);
   await title.fill("Along the lake");await title.press("Tab");
   await page.frameLocator(frame).getByText("Along the lake",{exact:true}).first().waitFor();
   const before=await readCanvas(page);
   if(!before[0].length)throw Error("Open by quote_id → no frame regions before Save, expected framed canvas");
   await saveSection(page);
   const after=await readCanvas(page);
   await page.reload();await page.frameLocator(frame).getByText("Along the lake",{exact:true}).first().waitFor();
   if(width===1280&&await page.locator('[data-canvas-switch="desktop"]').getAttribute("aria-pressed")!=="true")await page.locator('[data-canvas-switch="desktop"]').click();
   const again=await readCanvas(page);
   assertSame("Save by quote_id",after,before);assertSame("Reload",again,before);
 });
 it("T427.1-2 S0:PREVIEW-STICKY-AS-TIMER "+width,T,async()=>{
   room=await newStage();const r=await setup(room,"part-sticky",width);
   for(const name of ["first","second"]){
     const path="/sections/"+r.sections[name],row=await room.send("GET",path);
     const c=typeof row.content_json==="string"?JSON.parse(row.content_json):row.content_json;
     c.components[1].props.dyn.stick.to="top";
     await room.send("PATCH",path,{content_json:JSON.stringify(c)});
   }
   await room.send("PUT","/dyn/l12/flow?quote_id="+r.quote,{v:1,screens:[{section:r.sections.first,keep_on_top:"timer_bar"}]});
   const p=await edit(r),pick=p.locator("[data-preview-screen]");
   await p.waitForFunction(id=>[...document.querySelector("[data-preview-screen]").options].some(o=>o.value===id),r.sections.second);
   await pick.selectOption(r.sections.second,{force:true});
   const other=p.frameLocator(".studio-preview-canvas").locator('[data-question-id="second"]').first();
   await other.waitFor({state:"attached"});await settle(p);
   const timer=e=>{const s=getComputedStyle(e);return s.display==="grid"&&s.padding==="8px 16px"&&s.gap==="2px 12px";};
   assertSame("Jump to second, ordinary sticky",await other.evaluate(timer),false);
   await pick.selectOption(r.sections.first,{force:true});
   const actual=p.frameLocator(".studio-preview-canvas").locator('[data-question-id="first"]').first();
   await actual.waitFor({state:"attached"});await settle(p);
   assertSame("Edited screen keeps timer",await actual.evaluate(timer),true);
 });
});
for(const [i,width] of [390,1280].entries())describe("piece "+(15+i),()=>{
 let stage,ready;
 afterAll(async()=>{await stage?.close();},60000);
 const open=()=>ready??=(async()=>{
   stage=await newStage();
   const next={type:"ContinueButton",question_id:"next",props:{label:"Continue"}};
   const id=await stage.section("Welcome",[{type:"QuestionHeadline",question_id:"heading",bind:"section_headline"},next]);
   const second=await stage.section("Details",[next]),f=await stage.funnel("Frame",id,[second]);
   await stage.send("PUT","/funnels/"+f.funnel+"/frame",{frame_config_json:{version:1,template:"centered",progress:{style:"bar"},footer:{enabled:true,blocks:[{type:"about",text:"Footer words"}]}}});
   const page=await stage.open(width,width===390?844:900);
   await page.goto(editSection(id,f.id));
   await page.locator("[data-outline-current-section]").first().waitFor();
   if(width===1280)await page.locator('[data-canvas-switch="desktop"]').click();
   await page.frameLocator(frame).getByText("Continue",{exact:true}).first().waitFor();
   await settle(page);return page;
 })();
 it("T427.2-22 P06:ST-049 canvas design "+width,T,async()=>{
   const p=await open();assertSame("Open canvas",await design(p),[]);
 });
 for(const name of ["header","progress","footer"])it("T427.2-22 P06:ST-049 Different here "+name+" "+width,T,async()=>{
   const p=await open();
   const region=p.frameLocator(frame).locator(name==="header"?'[data-frame-region="header"],[data-frame-region="logo"]':'[data-frame-region="'+name+'"]').first();
   await region.click();
   const panel=p.locator('[data-frame-panel][data-frame-element="'+name+'"]');
   await panel.waitFor();
   await panel.locator('[data-frame-tab="Style"]').click();
   const controls=panel.locator('[data-frame-here] :is(select,input,button,[role=radio]):visible:not([data-frame-screen])');
   if(!await controls.count()) throw Error("Pick "+name+" Style → "+(await panel.innerText()).replace(/\s+/g," ")+", expected an editable local look");
 });
 it("T427.2-15 order:190 frame migration "+width,T,async()=>{
   const p=await open();
   const legacy=await stage.section("Legacy",[{type:"ProgressBar",question_id:"oldprogress",props:{mode:"percent"}},{type:"ContinueButton",question_id:"go",props:{label:"Continue"}}]);
   const f=await stage.funnel("Old",legacy,[await stage.section("End",[{type:"ContinueButton",question_id:"end",props:{label:"Continue"}}])]);
   await p.goto(editSection(legacy,f.id));await p.locator("[data-outline-current-section]").first().waitFor();await settle(p);
   const inside=p.frameLocator(frame);
   const count=await inside.locator("[data-frame-badge]:visible").count()+await p.locator(".studio-cell-canvas [data-frame-badge]:visible").count();
   assertSame("Open legacy ProgressBar, overlays",count,0);
   const row=p.locator('[data-outline-qid="oldprogress"] [data-outline-row]').first();
   if(!await row.isVisible())await p.getByRole("button",{name:"Layers",exact:true}).first().click();
   await row.click();
   assertSame("Select legacy ProgressBar, migration action",await p.getByText("Move to funnel layout",{exact:true}).filter({visible:true}).count(),1);
 });
});
