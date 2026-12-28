import { afterAll, beforeAll } from "vitest";
import { editor, text, unfold, type Obj } from "./t41-stage";
import { phone, picsDir, world, type World } from "./dyn-t226-page";
import { check, dot, line, settle } from "./dyn-t247-pieces";
import { Row, setup, type View } from "./dyn-t309-table";
import { findRow, positions, saveRow, setting } from "./dyn-t331-pieces";

// As in T309, load the fixture once and seed a clean copy for each editor.
export function sections(width:number) {
  let w:World, base:Awaited<ReturnType<typeof setup>>;
  beforeAll(async()=>{
    w=await world(["part-email"]);
    base=await setup(w,"email");
  },60000);
  afterAll(async()=>{await w?.close();},30000);
  return (name:string,order:string,run:(r:Row,members:Obj[])=>Promise<void>)=>
    section(width,w,{...base,clean:structuredClone(base.clean)},name,order,run);
}

async function section(width:number,w:World,f:Row["f"],name:string,order:string,run:(r:Row,members:Obj[])=>Promise<void>) {
  const p=await editor(w.s,width);
  const cs:Obj[]=f.clean.content_json.components;
  f.clean.section_name="All parts: part-email";
  f.clean.headline_text="Sample headline";
  const members:Obj[]=[...order].map((letter,i)=>letter==="E"?cs[1]!:letter==="H"?cs[0]!:
    letter==="S"?{type:"Subheadline",question_id:"subtitle",bind:"section_subheadline"}:
    text("neighbour_"+i,["River","Lake","Sea","Tree","Hill"][i]!));
  for(const member of members) delete member.layout;
  if(order.includes("S")) f.clean.subheadline_text="Your options";
  cs.splice(0,2,...members);
  const r=new Row(w,"email",{...setting,prepare:undefined},f,p);
  try {
    await r.start(false);
    p.setDefaultTimeout(20000);
    p.setDefaultNavigationTimeout(20000);
    await p.locator("[data-outline-current-section]").first().waitFor({state:"attached"});
    await settle(p);
    await run(r,members);
  } catch(error) {
    if(picsDir()) await p.screenshot({path:picsDir()+"/"+name+"-"+width+".png"});
    throw error;
  } finally {
    await Promise.all([p,...r.visitors.values()].map(page=>page.context().close()));
  }
}

export async function content({p}:Row) {
  await p.locator("[data-outline-row=section]:visible").first().click();
  const tab=p.locator("[data-insp-entry=section-settings] [data-insp-tab-btn=Content]:visible").first();
  if(await tab.getAttribute("aria-selected")!=="true") await tab.click();
  await settle(p);
}
export const show=({p}:Row, subtitle=false)=>p.locator(`[data-bound-toggle=section_${subtitle?"subheadline":"headline"}]:visible`).first();

export async function besideControl({p}:Row,member:Obj) {
  await p.locator(`[data-outline-qid="${member.question_id}"] [data-outline-row]:visible`).first().click();
  const entry=p.locator("[data-insp-entry]:visible").filter({has:p.locator('[data-insp-tab-btn="Style"]:visible')});
  const style=entry.locator('[data-insp-tab-btn="Style"]:visible');
  if(await style.getAttribute("aria-selected")!=="true") await style.click();
  await settle(p);
  const control=entry.locator('[data-insp-control$="/side-by-side-with-the-next-part"]');
  const id=await control.getAttribute("data-insp-control");
  check(id,"Beside next part",await entry.innerText());
  await unfold(p,id);
  await control.waitFor({state:"visible"});
  return control;
}

export async function beside(r:Row,member:Obj,choice:string) {
  const {p}=r, control=await besideControl(r,member);
  const select=control.locator("select").filter({visible:true});
  if(await select.count()) await select.selectOption({label:choice});
  else await line(control,choice).click();
  await settle(p);
  const mark=await dot(p,true);
  check(!mark,"edited Beside next part",{choice,mark});
}

// Watch the live preview, without switching canvas size or prompting another render.
export async function press(r:Row, button:Awaited<ReturnType<typeof findRow>>, before:View, lines:string, alternative?:string) {
  const ids:string[]=r.body.content_json.components.map((c:Obj)=>c.question_id);
  await button.evaluate((b:any)=>b.addEventListener("click",()=>{
    b.ownerDocument.defaultView.t352Pressed=performance.now();
  },{once:true}));
  await button.click();
  const read=()=>r.p.locator(phone).evaluate((frame:any,ids)=>{
    const d=frame.contentDocument;
    const inside=ids.flatMap(id=>{
      const el=[...d.querySelectorAll(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`)]
        .find(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height);
      if(!el) return [];
      const {x,y,width:w,height:h}=el.getBoundingClientRect();
      return [{x,y,w,h}];
    });
    return {ms:performance.now()-frame.ownerDocument.defaultView.t352Pressed,inside};
  },ids);
  let seen=await read();
  const matches=(pattern:string)=>positions({...before,inside:seen.inside,slots:[]},pattern);
  const ready=()=>seen.inside.length===ids.length && (matches(lines) || (alternative && matches(alternative)));
  while(!ready() && seen.ms<20000) {
    await r.p.evaluate("new Promise(done=>requestAnimationFrame(()=>done(true)))");
    seen=await read();
  }
  check(ready() && seen.ms<=20000,"canvas "+lines+" within 20 seconds of press",seen);
  return matches(lines)?lines:alternative!;
}

export function same(start:View, end:View, width:number) {
  const a=start.inside,b=end.inside;
  check(a.length===b.length && a.every((box,i)=>(["x","y","w","h"] as const)
    .every(k=>Math.abs(box[k]-b[i]![k])<1)),width+" all parts in their original places",{a,b});
}

export function alone(part:Obj) {
  const place=part.look?.slot?.["place.row"];
  return part.layout?.row===undefined && part.layout?.mobile===undefined && (place===undefined || place==="own");
}

export async function rename(r:Row) {
  const box=r.p.locator("#lg-section-name");
  await box.fill("Morning plan");
  await box.press("Tab");
  const mark=await dot(r.p,true,20000);
  check(!mark,"unsaved name",mark);
  const saved=await saveRow(r,"with a new name");
  await r.reload();
  const title=await box.inputValue();
  check(title==="Morning plan","unrelated setting persisted",title);
  return saved;
}

export async function pictureOf(r:Row,name:string) {
  if(picsDir()) {
    await r.p.locator(phone).first().scrollIntoViewIfNeeded();
    await r.p.screenshot({path:picsDir()+"/"+name+"-"+r.size+".png"});
  }
}
