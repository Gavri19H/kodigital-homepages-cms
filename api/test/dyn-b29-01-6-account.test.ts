import { it,expect,vi } from "vitest";
import { miniDocument } from "./helpers/mini-dom";
import { installForm } from "../src/public/leadgen/dynamic/r6-p14/client/studio";

it("Create account at 390, drag from 52 to 76 even when only the release reaches the field",async()=>{
  const doc=miniDocument('<body><input data-question-id="password"></body>');
  const page=miniDocument('<body><iframe id="lg-studio-canvas-frame"></iframe><section></section></body>');
  Object.assign(doc,{defaultView:{scrollX:0,scrollY:0,innerWidth:390,addEventListener(){}},removeEventListener:doc.root.removeEventListener.bind(doc.root)});
  Object.assign(page.querySelector("iframe")!,{contentDocument:doc});
  const box=doc.querySelector("input")!;
  Object.assign(box,{getBoundingClientRect:()=>({height:52,left:12,bottom:104,width:280})});
  const password={question_id:"password",design_overrides:{size:{height:"medium"}}};
  let form:any;
  vi.stubGlobal("document",page);
  vi.stubGlobal("CSS",{escape:(s:string)=>s});
  try {
    installForm({widget(_id:string,w:any){form=w;},studio:{afterModelChange(){}}} as any,()=>({password}) as any);
    await Promise.resolve();
    form.populate({},page.querySelector("section"),{config:{field:"height"}});
    page.querySelectorAll("button").find(b=>b.textContent.startsWith("Custom"))!.click();
    const edge=doc.querySelector("[data-account-height-handle]")!;
    edge.fire("pointerdown",{clientY:104} as any);
    edge.fire("pointerup",{clientY:128} as any);
    expect(password.design_overrides.size.height).toEqual({custom_px:76});
  }finally{vi.unstubAllGlobals();}
});

for(const width of [390,1280] as const) it.runIf(process.env.B29_BROWSER==="1")("Create account drag 52 to 76 "+width,async()=>{
  const {part,open,toStyle,choose,look,boxes,readRow,closeAll}=await import("./helpers/dyn-t335-late");
  const {phone}=await import("./helpers/dyn-t308-page");
  const {w,one}=await part("part-create-account");
  const p=await open(w,one);
  try{
    await p.setViewportSize({width,height:width===390?844:900});
    await toStyle(p,one);
    await choose(p,"h","Medium");
    await choose(p,"h",(await readRow(p,"h")).names.find(x=>x.startsWith("Custom"))!);
    await look(p,one,width);
    const edge=p.frameLocator(phone).locator("[data-account-height-handle]").first();
    await edge.scrollIntoViewIfNeeded();
    const rect=(await edge.boundingBox())!;
    const scale=await p.locator(phone).evaluate((e:any)=>e.getBoundingClientRect().width/e.offsetWidth);
    const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
    await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x,y+24*scale,{steps:4});await p.mouse.up();
    await look(p,one,width);
    expect(await boxes(p,true)).toEqual([76,76,76,76,76]);
  }finally{await p.context().close();await closeAll();}
},150000);
