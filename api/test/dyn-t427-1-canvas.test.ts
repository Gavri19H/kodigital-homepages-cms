// @ts-nocheck -- T156 and T334 stages, T200 design regions.
import { describe,it,afterAll } from "vitest";
import { newStage,heading,panel as sectionPanel,TITLE } from "./helpers/dyn-t156-title";
import { canvasDress,canvasReady,frameScreens,sectionUrl,regionLook,localStyle,screenStore,
  saveFrame,staleSave,frameBox,next,progressBorder,frameSpacing } from "./helpers/dyn-t427-frame";
import { setup,edit } from "./helpers/dyn-t334-page";
import { settle } from "./helpers/dyn-t229-pieces";
import { saveSection } from "./helpers/dyn-look-section-save";
import { judge,type Region } from "./helpers/cms-design";
const top = "[data-studio-topbar]", rail = ".studio-cell-library", canvas = ".studio-cell-canvas", inspector = ".studio-cell-inspector";
const frame = "#lg-studio-canvas-frame", section = "[data-outline-current-section]", tiles = "#lg-add-parts-panel [data-part-id]";
const tab = "[data-rail-tab]", size = "[data-canvas-switch]", tags = "[data-canvas-name],[data-container-chip],.studio-container-chip,[data-part-tag],[data-canvas-tag],[data-part-chip]";
const mainBar: Region = { root: top, fits: true, content: "#lg-section-name,[data-full-section-name]" };
const panelTabs = inspector + " [data-frame-panel] [data-frame-tab]";
const side: Region = { root: inspector, tabsAt: panelTabs, tabs: ["Content", "Style"] };
const list: Region = { root: rail, content: "[data-outline-words]", tabs: ["Layers", "Add"], tabsAt: tab };
const desk: Region = { root: canvas, content: frame };
const T={timeout:120000};
const assertSame=(action,got,want)=>{
 if(JSON.stringify(got)!==JSON.stringify(want))throw Error(action+" → "+JSON.stringify(got)+", expected "+JSON.stringify(want));
};
async function design(p){
 const issues=[];
 for(const region of [mainBar,list,desk,side,{root:".builder-desk .studio-canvas-controls"}]){
   if(await p.locator(region.root).first().isVisible()) issues.push(...await judge(p,region));
 }
 return issues.map(x=>x.rule+" "+x.says);
}
async function alone(run){
 const stage=await newStage();
 try{await run(stage);}finally{await stage.close();}
}
for(const [i,width] of [390,1280].entries())describe("piece "+(13+i),()=>{
 let room;
 afterAll(async()=>{await room?.close();},60000);
 for(const chosen of [true,false])it("T427.1-1 S0:CANVAS-OTHER-DRESS-AFTER-SAVE "+(chosen?"funnel chosen ":"quote_id only ")+width,T,()=>alone(async stage=>{
   const {id,f}=await frameScreens(stage,true),p=await stage.open(width,width===390?844:900);
   await p.goto(sectionUrl(id,f,chosen));await canvasReady(p,width);
   const storedTitle=()=>stage.db.prepare("SELECT headline_text FROM leadgen_sections WHERE public_id = ?").get(id).headline_text;
   const title=p.locator(heading);
   if(!await title.isVisible())await p.locator(section).first().click();
   if(!await title.isVisible())await p.locator(sectionPanel+' [data-insp-tab-btn="Content"]').click();
   const editing=p.sent.length;
   await title.fill(TITLE);await title.press("Tab");
   const read=async(from)=>{
     await p.frameLocator(frame).getByText(TITLE,{exact:true}).first().waitFor();
     await canvasReady(p,width,from);
     // Selecting the section clears the editor's outline and radius on the default answer.
     await p.locator(section).first().click();
     await p.mouse.move(2,2);
     await settle(p);
     return canvasDress(p);
   };
   const before=await read(editing);
   assertSame("Before Save, stored headline",storedTitle(),"Welcome");
   const saving=p.sent.length;
   const [patch]=await Promise.all([
     p.waitForResponse(r=>r.request().method()==="PATCH"&&new URL(r.url()).pathname.endsWith("/sections/"+id)),
     p.waitForResponse(r=>new URL(r.url()).pathname.endsWith("/sections/"+id+"/usage")),saveSection(p)
   ]);
   if(!patch.ok())throw Error("Section Save failed → "+patch.status());
   assertSame("After Save, stored headline",storedTitle(),TITLE);
   const after=await read(saving);
   const reloading=p.sent.length;
   await p.reload();const again=await read(reloading);
   if(!again.address.length||!again.card.length)throw Error("Reload, expected Address and a card → "+JSON.stringify(again));
   assertSame("Save and reload",after,again);
   if(chosen||before.slot.length||before.head.length||before.progress.length){
     const missing=Object.keys(before).filter(key=>!before[key].length);
     if(missing.length)throw Error("Before Save, missing "+missing.join(", ")+" → "+JSON.stringify(before));
     assertSame("Before Save and after Save",after,before);
   }
 }));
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
 const open=async stage=>{
   const screens=await frameScreens(stage,false),p=await stage.open(width,width===390?844:900);
   await p.goto(sectionUrl(screens.id,screens.f));await canvasReady(p,width);
   return {p,...screens};
 };
 it("T427.2-22 P06:ST-049 canvas design "+width,T,()=>alone(async stage=>{
   const {p}=await open(stage);
   await localStyle(p,"progress");
   await p.locator('[data-frame-panel][data-frame-element="progress"] [data-frame-here]').getByText("Different here",{exact:true}).waitFor();
   assertSame("Progress, Different here",await design(p),[]);
 }));
 for(const name of ["header","progress","footer"])it("T427.2-22 P06:ST-049 Different here "+name+" "+width,T,()=>alone(async stage=>{
   const {p,id,second,f}=await open(stage);
   const other=await stage.open(width,width===390?844:900);
   await other.goto(sectionUrl(second,f));await canvasReady(other,width);
   const before=await regionLook(p,name),neighbour=await regionLook(other,name);
   if(!before.length||!neighbour.length)throw Error(name+" absent before edit → "+JSON.stringify({before,neighbour}));
   const otherChoice=await (await localStyle(other,name)).read();
   const saved=()=>screenStore(stage,id,f.id),original=saved();
   const here=await localStyle(p,name),initial=await here.read();
   await here.change();await canvasReady(p,width);
   const picked=await here.read(),draft=await regionLook(p,name);
   if(JSON.stringify(picked)===JSON.stringify(initial))throw Error(name+" unchanged in Style → "+JSON.stringify(picked));
   await saveFrame(p,r=>r.request().method()==="PUT"&&new URL(r.url()).pathname.endsWith("/dyn/l12/flow"));
   if(saved()===original)throw Error(name+" not stored after Save → "+JSON.stringify(picked));
   await p.reload();await canvasReady(p,width);
   const drawn=await regionLook(p,name);
   await other.reload();await canvasReady(other,width);
   assertSame(name+" on Details after reload",await regionLook(other,name),neighbour);
   assertSame(name+" choice on Details after reload",await (await localStyle(other,name)).read(),otherChoice);
   if(!drawn.length||JSON.stringify(drawn)===JSON.stringify(before))throw Error(name+" look not drawn on Welcome → "+JSON.stringify({picked,before,drawn}));
   assertSame(name+" on Welcome after reload",drawn,draft);
   const reopened=await localStyle(p,name);
   assertSame(name+" saved choice",await reopened.read(),picked);
 }));
 it("T427.2-22 two windows P06:ST-049 "+width,T,()=>alone(async stage=>{
   const {p,id,f}=await open(stage);
   const other=await stage.open(width,width===390?844:900);
   await other.goto(sectionUrl(id,f));await canvasReady(other,width);
   const first=await frameBox(p,"header"),second=await frameBox(other,"header");
   const key="box.fill.colour",blue="#3a7bd5",red="#bd3456";
   await first.set(key,blue);await second.set(key,red);
   const saved=()=>{
     const state=screenStore(stage,id,f.id).toLowerCase();
     return [blue,red].filter(colour=>state.includes(colour));
   };
   await saveFrame(p);
   assertSame("First Save stores Fill colour",saved(),[blue]);
   const told=await staleSave(other);
   const field=second.input(key);
   const kept=await field.isVisible()?(await field.inputValue()).toLowerCase():"Fill colour missing";
   assertSame("Second Save warns, preserves the first save and keeps the draft",
     {told,stored:saved(),kept},{told:true,stored:[blue],kept:red});
 }));
 it("T427.2-22 border P06:ST-049 "+width,T,()=>alone(async stage=>{
   const {p,f}=await open(stage);
   stage.link("one",f.id,"frame");
   const read=async()=>{
     await saveFrame(p);
     await p.reload();await canvasReady(p,width);
     const visitor=await stage.open(width,width===390?844:900);
     await visitor.goto("https://one.test/lg/frame");
     await next(visitor);
     await visitor.getByText("Welcome",{exact:true}).filter({visible:true}).first().waitFor();await settle(visitor);
     return {canvas:await progressBorder(p.frameLocator(frame)),visitor:await progressBorder(visitor)};
   };
   const box=await frameBox(p,"progress");
   await box.set("box.border.width","3");
   await box.set("box.border.colour","#3a7bd5");
   const painted=await read();
   const again=await frameBox(p,"progress");
   await again.reset("box.border.width");
   await again.reset("box.border.colour");
   const cleared=await read();
   const line=Array(4).fill("3px solid rgb(58, 123, 213)"),none=Array(4).fill("");
   assertSame("Progress after Save and after both resets",{painted,cleared},
     {painted:{canvas:line,visitor:line},cleared:{canvas:none,visitor:none}});
 }));
 it("T427.2-22 spacing P06:ST-049 "+width,T,()=>alone(async stage=>{
   const {p}=await open(stage);
   const issues=[];
   const fill=["box.fill.colour","#3a7bd5"] as const;
   const border=[["box.border.width","3"],["box.border.colour","#bd3456"]] as const;
   for(const name of ["progress","header","footer"] as const){
     const box=await frameBox(p,name);
     const field=name==="progress"?"box.border.width":"box.fill.colour";
     await box.reveal(field);
     for(const issue of await frameSpacing(box.here))issues.push(name+" untouched: "+issue);
     const changes=name==="progress"?[fill,...border]:[fill];
     for(const [key,value] of changes)await box.set(key,value);
     await box.reveal(field);
     for(const issue of await frameSpacing(box.here,changes.map(([key])=>key)))issues.push(name+" changed: "+issue);
   }
   assertSame("Style settings, gaps and screen icons",issues,[]);
 }));
 it("T427.2-15 order:190 frame migration "+width,T,()=>alone(async stage=>{
   const p=await stage.open(width,width===390?844:900);
   const legacy=await stage.section("Legacy",[{type:"ProgressBar",question_id:"oldprogress",props:{mode:"percent",percent:40}},{type:"ContinueButton",question_id:"go",props:{label:"Continue"}}]);
   const start=await stage.section("Start",[{type:"ContinueButton",question_id:"start",props:{label:"Continue"}}]);
   const f=await stage.funnel("Old",start,[legacy]);
   await p.goto(sectionUrl(legacy,f));await canvasReady(p,width);
   const inside=p.frameLocator(frame);
   await inside.locator('[data-question-id="oldprogress"]').first().waitFor();
   const count=await inside.locator("[data-frame-badge]:visible").count()+await p.locator(".studio-cell-canvas [data-frame-badge]:visible").count();
   assertSame("Open legacy ProgressBar, overlays",count,0);
   const row=p.locator('[data-outline-qid="oldprogress"] [data-outline-row]').first();
   if(!await row.isVisible())await p.getByRole("button",{name:"Layers",exact:true}).first().click();
   await row.click();
   await settle(p);
   assertSame("Select legacy ProgressBar, migration action",await p.locator('[data-frame-move="oldprogress"]:visible').count(),1);
 }));
});
