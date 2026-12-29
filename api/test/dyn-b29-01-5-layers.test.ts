import { expect,it } from "vitest";
import { renderSectionStudio,renderStudioCanvas } from "../src/admin/leadgen/ui-section-studio";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { module as layers } from "../src/admin/leadgen/studio/outline";
import { builderStyles } from "../src/admin/leadgen/builder-design";
import { miniDocument } from "./helpers/mini-dom";

it("Not on the page at the start is outside the phone, below the canvas",()=>{
  const document=miniDocument(renderStudioCanvas({components:[]},getFunnelDesign(),undefined,undefined,false,true));
  const html=renderSectionStudio.toString();
  expect(document.querySelector("[data-canvas-hidden]")).toBeNull();
  expect(html.indexOf("data-canvas-hidden")).toBeGreaterThan(html.indexOf('class="studio-cell-canvas"'));
});
it("Layers warnings have amber on cream and blocks have red on white",()=>{
  expect(layers.css).toMatch(/\[data-outline-issue\]\{[^}]*color:#8A5A00;background:#FBF1DC/);
  expect(layers.css).toMatch(/\[data-outline-issue\]\[data-block\]\{[^}]*color:#C0392B;background:white/);
});
it("Desktop is in a separate row above the phone",()=>{
  expect(builderStyles).toContain(".studio-canvas-controls{position:relative;width:100%;flex:none");
  const html=renderSectionStudio.toString();
  expect(html.indexOf("studio-canvas-controls")).toBeGreaterThan(-1);
  expect(html.indexOf("studio-canvas-controls")).toBeLessThan(html.indexOf('class="studio-cell-canvas"'));
});
for(const width of [390,1280] as const) it.runIf(process.env.B29_BROWSER==="1")("Layers, hidden names and Yes / No label "+width,async()=>{
  const {openStage,yesNo,editSection,next,go}=await import("./helpers/t39-stage");
  const stage=await openStage();
  try {
    const items=Array.from({length:20},(_,i)=>({type:"TextBlock",question_id:"q_line"+i,props:{role:"body",text:"Go for a walk today"}}));
    const section=await stage.section("Walking",[yesNo("Are you ready?","ready"),
      {type:"TextBlock",question_id:"q_later",conditional:{when:"ready",op:"eq",value:true},props:{role:"body",text:"Your plan is ready"}},...items,next(1)]);
    const funnel=await stage.funnel("Walking",section,[]);
    const p=await stage.open();
    await p.setViewportSize({width,height:width===390?844:900});
    await go(p,editSection(section,funnel.id));
    const list=p.locator("[data-canvas-hidden]");
    await list.waitFor();
    expect(await list.innerText()).toContain("Not on the page at the start");
    expect(await list.innerText()).toContain("Your plan is ready");
    const port=p.locator(".studio-cell-canvas");
    const desktop=await p.locator('[data-canvas-switch=desktop]').boundingBox();
    expect(desktop!.y+desktop!.height).toBeLessThanOrEqual((await port.boundingBox())!.y);
    const frame=p.frameLocator("#lg-studio-canvas-frame");
    const question=frame.locator('[data-question-id="q_ready"]').first();
    await question.click();
    const name=frame.locator('[data-canvas-name][data-name-visible]').first();
    await name.waitFor();
    const gap=await name.evaluate((tag:any)=>{
      const r=tag.getBoundingClientRect(), d=tag.ownerDocument;
      const walker=d.createTreeWalker(d.body,4),range=d.createRange();
      let node;
      let min=Infinity;
      while(node=walker.nextNode()){
        if(!node.data.trim()||node.parentElement.closest("[data-canvas-name],style,script")) continue;
        range.selectNodeContents(node);
        for(const b of range.getClientRects()) if(b.width&&b.height) min=Math.min(min,Math.max(b.left-r.right,r.left-b.right,b.top-r.bottom,r.top-b.bottom));
      }
      return min;
    });
    expect(gap).toBeGreaterThanOrEqual(3);
    await port.evaluate((e:any)=>{e.scrollTop=e.scrollHeight;});
    await name.waitFor({state:"hidden",timeout:3000});
  } finally {await stage.close();}
},120000);
