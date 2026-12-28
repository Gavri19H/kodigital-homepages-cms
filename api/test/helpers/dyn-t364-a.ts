import type { Locator, Page } from "playwright";
type At = Page | Locator;
const N = JSON.stringify;
export function check(ok: unknown, what: string, saw: unknown): asserts ok { if (!ok) throw new Error(what + " — saw " + N(saw)); }
// 1 OPEN
export const settle = (p: Page) => p.evaluate(`(async () => { await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); })()`);
// 2 NAMES
export async function byName(area: At, name: string, css = "button, a, summary, [role=button], [role=tab], [role=menuitem]") {
  const all = area.locator(css), names = await all.evaluateAll((es: any[]) => es.map(e => {
    const out: string[] = [], walker = e.ownerDocument.createTreeWalker(e, 4);
    for (let n; (n = walker.nextNode());) if (n.data.trim() && !n.parentElement.closest("svg, [aria-hidden=true]") &&
      n.parentElement.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) out.push(n.data);
    return out.join(" ").replace(/\s+/g, " ").trim(); })); const hit = names.flatMap((n, i) => n === name ? [i] : []);
  check(hit.length === 1, `one "${name}" in sight`, names.filter(Boolean)); return all.nth(hit[0]!); }
import { toTop } from "./dyn-t247-pieces";
import { appendFileSync, readFileSync } from "node:fs";
import { it } from "vitest";
import { panel, picsDir, world, type World } from "./dyn-t226-page";
import { canvas, closePreview, editor, preview, tab, visitor, type Frame, type Obj } from "./t41-stage";
import { all, carrier, Row, setup } from "./dyn-t309-table";
import { picture } from "./cms-design";
import { reset, row, undo } from "./dyn-t317-pieces";
import { differ } from "./dyn-t318-boxes";

export const parts = ["car","contact","plan-cards","button","text","email", ...all.filter(x=>!["car","contact","plan-cards","button","text","email"].includes(x))];
export const record = (message: string) => {
  const dir = picsDir();
  if (dir) appendFileSync(dir + (message.startsWith("Design")?"/T364-design.txt":/Stuck|After the parts|Offer ·/.test(message)?"/T364-names.txt":"/T364-loop.txt"), message + "\n");
  else console.log(message);
};
export async function atPart(w: World, part: string, width: number, action: (r: Row)=>Promise<void>, prepare?: (c:Obj,body:Obj)=>void, idle?: (r:Row)=>Promise<void>) {
  const f = await setup(w,part), p = await editor(w.s,width);
  const r = new Row(w,part,{ task:"T364.1", name:"Loop", slug:"loop", parts:[part], keepToastPosition:true, run:action },f,p);
  try {
    await p.setViewportSize({width,height:width===390?844:900});
    if (prepare) {
      prepare(f.clean.content_json.components[1],f.clean);
      await r.start(!idle);
      if(idle) { await idle(r); await r.open(); }
    }
    else { r.body = f.clean; await p.goto(f.edit); await r.open(); }
    p.setDefaultTimeout(20000); p.setDefaultNavigationTimeout(20000);
    try { await action(r); }
    catch(e) {
      if(picsDir()) await p.screenshot({path:picsDir()+"/red-"+part+"-"+width+".png"});
      throw e;
    }
  } finally { await p.context().close(); }
}
export async function anotherOffer(w:World) {
  const copy = JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json",import.meta.url),"utf8")).offers.plans;
  copy.name="Other plans";
  for(const product of copy.products) product.regular_cents=2800;
  return (await w.s.send("POST","/dyn/l8/offers",copy)).id as string;
}
export const target = (r:Row)=>`[data-question-id="${r.f.q}"],[data-lg-dyn-id="${r.f.q}"]`;
export async function drawing(frame:Frame|Page, r:Row) {
  const matches=frame.locator(target(r)), item=matches.first();
  await item.waitFor({state:"attached",timeout:20000});
  await frame.evaluate("document.fonts.ready.then(()=>true)");
  return matches.evaluateAll(async (els:any[])=>{
    const visible=els.filter(e=>e.checkVisibility({checkVisibilityCSS:true})&&e.getBoundingClientRect().height);
    const el=visible[0]??els[0], doc=el.ownerDocument, win=doc.defaultView;
    const animations:any[]=doc.getAnimations(), start=animations.map(a=>a.currentTime);
    await new Promise(done=>win.requestAnimationFrame(()=>win.requestAnimationFrame(done)));
    const area=el.getBoundingClientRect(), scrollTop=doc.scrollingElement.scrollTop;
    const motion=animations.filter(a=>a.effect?.getTiming().iterations===Infinity).map(a=>{
      const t=a.effect.target, own=visible.some(e=>e.contains(t)||t?.contains(e));
      return {name:String(a.animationName??a.id),own,state:a.playState,advances:a.currentTime>start[animations.indexOf(a)]};
    });
    const loops=motion.filter(a=>a.own&&a.advances&&a.state==="running").map(a=>a.name);
    const pins:string[]=[];
    for(let e=el;e;e=e.parentElement) {
      const s=win.getComputedStyle(e);
      if(["fixed","sticky"].includes(s.position)) pins.push([s.position,s.top,s.bottom].join(" "));
    }
    return {loops,motion,pins,scrollTop,top:Math.round(area.top),below:Math.round(win.innerHeight-area.bottom),
      text:el.innerText?.replace(/\s+/g," ").slice(0,320),height:Math.round(area.height)};
  });
}
export type Drawn = Awaited<ReturnType<typeof drawing>>;
export async function drawings(r:Row,choice:string,withPreview:boolean) {
  const {p,size}=r;
  const v=await visitor(r.w.s,r.f.slug,size);
  try {
    const f=await canvas(p,size);
    await f.locator(target(r)).first().waitFor({state:"attached",timeout:20000});
    await p.waitForTimeout(1000);
    if(choice==="Stuck after scrolling"){
      for(const frame of [v,f]) {
        const before=await drawing(frame,r);
        const scrolled=await frame.evaluate(`(async()=>{
          const areas=[document.scrollingElement,...document.querySelectorAll("*")].filter(e=>e.scrollHeight>e.clientHeight+200);
          for(const e of areas)e.scrollTop=e.scrollHeight;
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
          return areas.map(e=>[e.tagName,e.scrollTop]);
        })()`);
        record(N([choice,before,scrolled]));
      }
      await p.waitForTimeout(600);
    }
    const views:Record<string,Drawn>={canvas:await drawing(f,r),visitor:await drawing(v,r)};
    if(withPreview) {
      const pr=await preview(p,size,844,target(r));
      await p.waitForTimeout(1000);
      views.preview=await drawing(pr,r); await closePreview(p);
    }
    record(N([r.part,size,choice,views]));
    return views;
  } finally { await v.context().close(); }
}
export const side = (r: Row) => r.p.locator(panel).filter({visible:true}).first();
export async function show(r: Row, name: string) {
  await tab(r.p,name); await settle(r.p); await toTop(side(r));
  if (r.size===390) await side(r).evaluate((e:any)=>e.scrollIntoView({block:"start",behavior:"instant"}));
  await settle(r.p);
}
export type Setting = "Animation"|"Style"|"Content";
const token = {Animation:"Pulse",Style:"After the parts",Content:"Offer · Sample plans"};
export function field(r:Row,k:Setting) {
  const scope=side(r);
  const exact = new RegExp("^"+token[k]+"$");
  const list=scope.locator("select").filter({visible:true,has:r.p.locator("option",{hasText:exact})});
  const first=scope.locator("button,[role=radio]").filter({visible:true,hasText:exact});
  return list.or(first.locator(".."));
}
export async function read(r:Row,k:Setting) {
  const el=field(r,k);
  check(await el.count()===1,r.part+" one "+k+" field",await side(r).innerText());
  return el.evaluate((e:any)=>{
    const list=e.matches("select"), win=e.ownerDocument.defaultView;
    const items:any[]=list?[...e.options]:[...e.querySelectorAll("button,[role=radio]")].filter(x=>x.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));
    const on=(x:any)=>list?x.selected:x.matches("[aria-pressed=true],[aria-checked=true]")||win.getComputedStyle(x).backgroundColor==="rgb(27, 58, 92)";
    const name=(x:any)=>x.textContent.trim();
    const box=e.getBoundingClientRect(), bounds=items.map(x=>x.getBoundingClientRect());
    const fit=list||items.every((x,i)=>Math.abs(bounds[i].top-bounds[0].top)<1 && x.scrollWidth<=x.clientWidth+1 && bounds[i].right<=box.right+1);
    const ctx=e.ownerDocument.createElement("canvas").getContext("2d");
    ctx.font="600 10.5px Inter";
    const needed=items.reduce((sum,x)=>sum+ctx.measureText(name(x)).width+13,2);
    return {list,fit,choices:items.map(name),picked:items.filter(on).map(name).join("+"),width:box.width,needed};
  });
}
export async function choose(r:Row,k:Setting,name:string) {
  const obs=await read(r,k);
  check(obs.choices.includes(name),"choice "+name,obs);
  if(obs.list) await field(r,k).selectOption({label:name});
  else await (await byName(field(r,k),name,"button,[role=radio]")).click();
  await r.p.waitForTimeout(370); await settle(r.p);
  const now=await read(r,k);
  check(now.picked===name,"picked "+name,now);
}
export async function snap(r:Row,title:string) {
  await field(r,title.includes("offer")?"Content":title.includes("stick")?"Style":"Animation").scrollIntoViewIfNeeded();
  await picture(r.p,title);
}
export const storedPart = (body:Obj)=>body.content_json.components[1] as Obj;
export async function keep(r:Row,k:Setting,name:string) {
  const before=await r.f.read();
  await choose(r,k,name);
  const after=await r.save(false);
  const diff=differ(before,after);
  record(N([r.part,r.size,name,diff]));
  await r.reload(); await show(r,k);
  const now=await read(r,k);
  check(now.picked===name,"after reload "+name,{now,diff});
  const key={Style:"stick",Animation:"loop",Content:"offer"}[k];
  const writes=diff.map(x=>x.split(":")[0]!).filter(x=>x.split(".").includes(key));
  check(new Set(writes.map(x=>x.split("."+key)[0])).size===1,"one storage location for "+key,diff);
  return storedPart(after);
}
export async function history(r:Row,k:Setting,first:string,other:string) {
  const p=r.p, label=k==="Animation"?"Loop":k==="Content"?"Offer from":"Stick to screen";
  await choose(r,k,other);
  const resetHere=(await row(p,label)).tools.includes("Reset");
  if(k==="Animation") console.log(r.part,r.size,"Pulse label and tools",N(await row(p,label)));
  if(resetHere) await reset(p,label);
  else await choose(r,k,first);
  const verify=async (what:string,want:string)=>{
    await show(r,k);
    const got=await read(r,k);
    check(got.picked===want,what+" expected "+want,got);
  };
  await verify("back",first); await undo(p); await verify("Undo",other);
  await p.evaluate("document.activeElement?.blur()"); await p.keyboard.press("ControlOrMeta+Shift+z");
  await p.waitForTimeout(400); await settle(p); await verify("Redo",first);
  return resetHere;
}
export function trial(n:number, name:string, width:number, names:string[], test:(w:World)=>Promise<string>) {
  const id="T364.1-"+n;
  it(id+" "+name+" "+width, async()=>{
    let result="RED", note="";
    try {
      const w=await world(names.map(carrier));
      try { note=await test(w); result="RIGHT"; } finally { await w.close(); }
    } catch(e) { note=String(e); throw e; }
    finally { console.log("CASE "+id+" "+width+" "+result+": "+name+" "+note); }
  },240000);
}
