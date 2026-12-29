import { describe, it, expect } from "vitest";
import { runInNewContext } from "node:vm";
import { module as play } from "../src/admin/leadgen/studio/play";
import { previewOverlayCss, previewOverlayScript } from "../src/admin/leadgen/studio/preview-overlay";
import { miniDocument } from "./helpers/mini-dom";

const button=(label:string,popup:string)=>({type:"ContinueButton",question_id:label,props:{label,dyn:{button_action:{do:"popup_open",popup}}}});
it.each(["library","quote"])("%s Preview opens Gift then Help, retaining their shapes",async place=>{
  const draft={content:{components:[button("Show","Gift")]}};
  const rows:any={Gift:[button("Details","Help")],Help:[button("Again","Gift")]};
  const rules=Object.keys(rows).map(popup=>({popup,shape:popup==="Help"?"card":"sheet",trigger:{kind:"manual"},where:[]}));
  const script=play.script.slice(play.script.indexOf("function buildPage("),play.script.indexOf("window.__LG_INSPECTOR__.visitorPage ="));
  const build=runInNewContext(script+";buildPage",{
    studio:{state:()=>({public_id:"Welcome"}),draftSection:()=>draft},mode:"start",preview:null,answersForPlay:()=>({}),
    read:async(path:string)=>{
      if(path.startsWith("/variants")) return {config:{quote_id:"q",sections:[{section_public_id:"Welcome"}]}};
      if(path.startsWith("/dyn/l7")) return {rules,popups:rules.map(r=>({section_public_id:r.popup}))};
      if(path.startsWith("/dyn/l1")) return {settings:{}};
      return {status:"active",display_mode:"popup",content_json:{components:rows[path.split("/").pop()!]}};
    },
    quoteVariables:()=>({}),ownPopupRule:async(id:string)=>rules.find(r=>r.popup===id),funnelPopupLook:async()=>({}),withPopupLook:(v:any)=>v,
    screenDocument:async(id:string,row:any)=>({doc:miniDocument("<html><body></body></html>"),section:{section_public_id:id,components:row.content.components}}),
    assemble:(units:any[],quote:any)=>({names:units.map(x=>x.section.section_public_id),rules:quote.popups?.rules})
  });
  const result=await build({alone:true,funnel:place==="quote"?"East":"",variant:"A",signal:new AbortController().signal});
  expect(result.names).toEqual(["Welcome","Gift","Help"]);
  expect(result.rules.map((r:any)=>r.shape)).toEqual(["sheet","card"]);
});

it("Preview Theme and Close share the house box height",()=>{
  for(const selector of ["label select:not([multiple])","button.studio-pv-close"])
    expect(previewOverlayCss.split(selector+"{")[1].split("}")[0]).toContain("height:30px");
});
it("Preview aligns Close with the phone column",()=>{
  expect(previewOverlayCss).toMatch(/studio-pv-close\{position:absolute;[^}]*right:10px/);
});
it.each([true,false])("late themes cannot change a reopened preview (refused %s)",async refused=>{
  let finish!:()=>void;
  const first=new Promise((yes,no)=>{finish=()=>refused?no(Error()):yes({items:["Old"]})});
  const result:string[]=[];
  const run=previewOverlayScript.slice(previewOverlayScript.indexOf("function openOverlay()"),previewOverlayScript.indexOf("function closeOverlay()"));
  let reads=0;
  const open=runInNewContext(run+";openOverlay",{opening:0,overlay:{querySelector:()=>({}),focus(){},setAttribute(){},removeAttribute(){}},
    document:miniDocument("<body></body>"),holdPages(){},choicesLoaded:Promise.resolve([[],[]]),read:()=>reads++?Promise.resolve({items:["New"]}):first,
    fill:(_:any,b:any,items:string[])=>result.push(...items),draw(){},list:{appendChild:()=>({})},nameList(){},say:(s:string)=>result.push(s)});
  open(); open(); await new Promise(r=>setImmediate(r)); finish(); await new Promise(r=>setImmediate(r));
  expect(result).toEqual(["New"]);
});


import { readFileSync } from "node:fs";
it("A second screen uses its own sticky bar, not the edited screen's timer",()=>{
  const source=readFileSync("src/admin/leadgen/inspector/widgets/r6/p07.ts","utf8");
  const call=source.match(/undo.push\(paint\(review.contentDocument,.+/)?.[0];
  expect(call).toContain("screen.value");
});
it("The visitor's below-unit slot reaches the one-screen drawing",()=>{
  expect(play.script).toContain("below_unit");
});
it("Skip can reach the next screen in Preview",()=>{
  expect(play.script.slice(play.script.indexOf("function buildPage("))).toContain("'skip'");
});
describe.skipIf(process.env.B29_BROWSER!=="1").each([390,1280])("Preview %i",width=>{
  it("Skip stands inside the card, Continue below, Skip opens Next",async()=>{
    const {stage,overlay,pageIn,shown}=await import("./helpers/dyn-t215-rig");
    const t=await stage(width);
    try {
      await t.s.send("PUT","/funnels/"+t.f.funnel+"/frame",{frame_config_json:{version:1,template:"centered",section_slot:{continue_placement:"below_unit"},progress:{style:"bar"}}});
      t.s.db.prepare("UPDATE leadgen_sections SET content_json=json_set(content_json,'$.components[2].children[0].props.label','Skip') WHERE public_id=?").run(t.first);
      await t.load(); await t.preview();
      const frame=pageIn(t.p,0), skip=frame.getByRole("button",{name:"Skip"});
      const next=frame.locator(".lg-continue-slot").getByRole("button",{name:"Continue"});
      await next.waitFor();
      expect((await skip.boundingBox())!.y).toBeLessThan((await next.boundingBox())!.y);
      await skip.click();
      await frame.getByText("Next",{exact:true}).first().waitFor();
    } finally {await t.s.close();}
  },90000);
  it("A long Preview keeps Close visible and aligned",async()=>{
    const {stage,overlay,pageIn,shown}=await import("./helpers/dyn-t215-rig");
    const t=await stage(width,"plain");
    try {
      await t.load(); await t.preview();
      const box=overlay(t.p), close=box.getByRole("button",{name:"Close"});
      await box.evaluate(e=>e.scrollTop=e.scrollHeight);
      const b=(await box.boundingBox())!,x=(await close.boundingBox())!;
      expect(x.y).toBeGreaterThanOrEqual(b.y);
      expect(Math.abs(b.x+b.width-x.x-x.width-10)).toBeLessThan(2);
      expect(x.height).toBe(30);
      expect((await box.locator("[data-overlay-theme]").boundingBox())!.height).toBeGreaterThanOrEqual(30);
    } finally {await t.s.close();}
  },90000);
  it("Tab from the last page returns to Theme",async()=>{
    const {stage,overlay,pageIn,shown}=await import("./helpers/dyn-t215-rig");
    const t=await stage(width);
    try{
      await t.load();await t.make();await t.preview();
      const last=shown(pageIn(t.p,1).getByRole("button")).last();
      await last.focus(); await t.p.keyboard.press("Tab");
      await expect.poll(()=>overlay(t.p).locator("[data-overlay-theme]").evaluate(e=>e===document.activeElement)).toBe(true);
    }finally{await t.s.close();}
  },120000);
});
