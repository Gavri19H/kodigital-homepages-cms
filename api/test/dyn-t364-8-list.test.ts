import { describe } from "vitest";
import { N, phone, picsDir, readRow, type Ed } from "./helpers/dyn-t226-page";
import type { Row } from "./helpers/dyn-t309-table";
import { reset, undo } from "./helpers/dyn-t317-pieces";
import { action, arrange, besideControl, canvas, leave, positions, setting } from "./helpers/dyn-t331-pieces";
import { choose as loop, drawing, read, show, side, target } from "./helpers/dyn-t364-a";
import { byName, check, choose, dot, each, entry, field, picked, settle, tab, toTop, trial, widths } from "./helpers/dyn-t364-b";
import { canvas as frame, visitor, type Page } from "./helpers/t41-stage";

async function shot(r:Row, name:string) {
  if(picsDir()) await r.p.screenshot({path:picsDir()+"/list-"+name+"-"+r.part+"-"+r.size+".png"});
}
const entrance=(r:Row)=>side(r).locator("select").filter({visible:true,has:r.p.locator("option",{hasText:/^Fade up$/})});
const selected=(r:Row)=>entrance(r).evaluate((e:any)=>e.selectedOptions[0].text.trim());
async function enter(r:Row, pattern:RegExp) {
  const names=await entrance(r).locator("option").allTextContents();
  const name=names.find(n=>pattern.test(n));
  check(name,"entrance "+pattern,names);
  await entrance(r).selectOption({label:name}); await settle(r.p);
  check(await selected(r)===name,"picked entrance",await selected(r));
  return name;
}
async function waitBox(r:Row, value?:string) {
  const p=r.p as Ed;
  await side(r).locator("[data-part-timing]").filter({visible:true}).click();
  const box=side(r).locator("[data-part-start] input").filter({visible:true}).first();
  await box.waitFor(); await settle(p);
  if(value) { await box.fill(value); await p.keyboard.press("Tab"); await p.waitForTimeout(400); await settle(p); }
  const row=await readRow(p);
  check(row.whose===r.f.q,"Timing of "+r.f.q,row);
  await r.open(); await show(r,"Animation");
  return row.value;
}
async function choices(r:Row) {
  const enter=await selected(r), loop=(await read(r,"Animation")).picked;
  return {enter,loop,wait:await waitBox(r)};
}
function kept(got:Awaited<ReturnType<typeof choices>>, enter:string, loop:string) {
  return got.enter===enter && got.wait==="1.5" && got.loop===loop;
}
async function resetTrial(r:Row, back:boolean) {
  await show(r,"Animation");
  const initial=await selected(r), original=(await read(r,"Animation")).picked;
  const want=await enter(r,initial==="Fade up"?/^Fade down$/:/^Fade up$/);
  const wait=await waitBox(r,"1.5");
  await loop(r,"Animation","Pulse");
  const before={enter:await selected(r),loop:(await read(r,"Animation")).picked,wait};
  check(kept(before,want,"Pulse"),"edits before Reset",before);
  const box=await entrance(r).elementHandle();
  check(box,"visible Entrance",before);
  const plant=(name:string)=>box.evaluate((e:any,v)=>e.selectedIndex=[...e.options].findIndex(o=>o.text.trim()===v),name);
  await plant(initial);
  const planted={...before,enter:await selected(r)};
  await plant(want);
  check(planted.enter===initial&&!kept(planted,want,"Pulse"),"lost Entrance detected",planted);
  await reset(r.p,"Loop");
  if(back) await undo(r.p);
  await show(r,"Animation"); await shot(r,back?"5-undo":"5-reset");
  const dirty=await dot(r.p,true), after=await choices(r), expected=back?"Pulse":original;
  console.log("before Save",N({before,planted,back,after,dirty}));
  await r.save(false); await r.reload(); await show(r,"Animation");
  const reload=await choices(r);
  return {back,before,after,dirty:dirty||"one dot",reload,ok:!dirty&&kept(after,want,expected)&&kept(reload,want,expected)};
}

// Start observing before the document draws. A finite entrance can already be
// gone from getAnimations() by the time the editor has selected the part.
function observe(r:Row, editor:boolean) {
  return `if(window===top) {
    let last, seen=new Map();
    function sample(){
      const d=${editor?`document.querySelector("${phone}")?.contentDocument`:"document"};
      const parts=[...(d?.querySelectorAll(${N(target(r))})||[])].filter(e=>e.checkVisibility()&&e.offsetHeight);
      if(parts.length) {
        if(last!==d) { last=d; seen.clear(); }
        for(const a of d.getAnimations()) {
          const t=a.effect?.target, name=a.animationName||a.id||a.transitionProperty||"unnamed";
          if(!name||a.startTime==null||a.playState!=="running"||!parts.some(e=>e.contains(t)||t?.contains(e)))continue;
          const {duration,delay,iterations}=a.effect.getComputedTiming();
          const loop=iterations===Infinity;
          const transforms=loop?undefined:a.effect.getKeyframes().map(k=>k.transform).filter(Boolean);
          seen.set(a,{name,start:a.startTime,delay,duration,loop,transforms,css:!!a.animationName});
        }
        window.__order=[...seen.values()];
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  }`;
}
type Motion={name:string,start:number,delay:number,duration:number,loop:boolean,transforms?:string[],css:boolean};
const isEntry=(x:Motion)=>!x.loop&&(/enter|fade|zoom|pop|slide|unnamed|opacity/i.test(x.name)||!!x.transforms?.length);
const isPulse=(x:Motion)=>x.loop&&/pulse/i.test(x.name);
// A zero-duration failsafe can appear before the visitor's actual entrance.
const visitorEntry=(x:Motion)=>x.duration>0&&isEntry(x);
async function trace(p:Page, side:"canvas"|"visitor", probe=false) {
  const read=()=>p.evaluate<Motion[]>("window.__order||[]").then(a=>a.filter(x=>!probe||x.name.startsWith("probe-")));
  const ready=(a:Motion[])=>side==="visitor" ? a.filter(isPulse).length>=(probe?2:1)&&a.some(visitorEntry) : a.some(probe?isEntry:isPulse);
  let a=await read();
  for(const end=Date.now()+4000;Date.now()<end&&!ready(a);) {
    await p.waitForTimeout(60); a=await read();
  }
  return a;
}
function gapMs(a:Motion[]) {
  const enter=a.find(visitorEntry), pulse=a.find(isPulse);
  if(!enter || !pulse) return null;
  return (pulse.start+pulse.delay)-(enter.start+enter.delay+enter.duration);
}
// Two browser clock readings can differ by one frame. Negative means early.
const ordered=(gap:number|null)=>gap!==null && gap>=-17;
const noEntrance=(a:Motion[])=>!a.some(isEntry);
async function order(r:Row, pattern:RegExp) {
  await show(r,"Animation");
  const name=await enter(r,pattern);
  await loop(r,"Animation","Pulse"); await r.save(false);
  await r.p.addInitScript(observe(r,true)); await r.reload();
  const f=await frame(r.p,r.size,target(r));
  const part=f.locator(target(r)).filter({visible:true}).first();
  await toTop(part);
  await trace(r.p,"canvas");
  const {loops}=await drawing(f,r);
  const box=await part.evaluate((e:any)=>{
    const w=e.ownerDocument.defaultView, b=e.getBoundingClientRect();
    let opacity=1;
    const offsets=[];
    for(let el=e;el;el=el.parentElement) {
      const s=w.getComputedStyle(el);
      opacity*=Number(s.opacity);
      const m=new w.DOMMatrixReadOnly(s.transform==="none"?undefined:s.transform);
      if(Math.abs(m.m41)>=1||Math.abs(m.m42)>=1) offsets.push([m.m41,m.m42]);
    }
    return {opacity,offsets,visible:e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}),
      left:b.left,top:b.top,right:w.innerWidth-b.right,bottom:w.innerHeight-b.bottom};
  });
  await shot(r,"6-"+name);
  const v=await visitor(r.w.s,r.f.slug,r.size);
  try {
    await v.addInitScript(observe(r,false)); await v.reload();
    await v.locator(target(r)).first().waitFor({state:"attached"});
    const live=await trace(v,"visitor");
    const editor=await trace(r.p,"canvas");
    await part.evaluate((e:any)=>{
      e.animate([{transform:"translateY(24px)"},{transform:"none"}],{id:"probe-enter",duration:1000});
    });
    const plantedCanvas=await trace(r.p,"canvas",true);
    await v.locator(target(r)).filter({visible:true}).first().evaluate((e:any)=>{
      const start=e.ownerDocument.timeline.currentTime;
      const frames=[{opacity:1},{opacity:0.98}];
      e.animate(frames,{id:"probe-enter",duration:400}).startTime=start;
      for(const early of [400,40]) e.animate(frames,
        {id:"probe-pulse-"+early,duration:1000,delay:400-early,iterations:Infinity}).startTime=start;
    });
    const plantedVisitor=await trace(v,"visitor",true);
    const gap=gapMs(live);
    const probes=[400,40].map(early=>({early,gapMs:gapMs(plantedVisitor.filter(x=>isEntry(x)||x.name==="probe-pulse-"+early))}));
    const seen={name,gapMs:gap,probes,canvas:{editor,loops,box},visitor:live,plantedCanvas,plantedVisitor};
    console.log(N(seen));
    check(!noEntrance(plantedCanvas),"canvas entrance detected",seen);
    for(const probe of probes) check(probe.gapMs!==null && Math.abs(probe.gapMs+probe.early)<1 && !ordered(probe.gapMs),
      "visitor Pulse "+probe.early+" ms early detected",seen);
    check(noEntrance(editor)&&editor.some(x=>isPulse(x)&&x.css&&loops.includes(x.name)),"canvas plays CSS Pulse without entrance",seen);
    check(box.visible&&box.opacity===1&&!box.offsets.length&&Math.min(box.left,box.top,box.right,box.bottom)>=-1,
      "whole part in sight on canvas",seen);
    check(ordered(gap),"visitor Pulse starts at most 17 ms before entrance ends",seen);
    return seen;
  } finally { await v.context().close(); }
}

async function layout(r:Row) {
  return {beside:await picked(besideControl(r)),row:await field(r,setting.slug).allInnerTexts(),
    leave:await entry(r).locator(action).filter({visible:true}).allInnerTexts()};
}
const alone=(x:Awaited<ReturnType<typeof layout>>)=>x.beside.join()==="No"&&!x.row.length&&!x.leave.length;
async function no(r:Row) {
  await choose(r,besideControl(r),"No"); await r.p.waitForTimeout(400); await settle(r.p);
  const after=await layout(r); await shot(r,"7-no");
  const first=await canvas(r,r.size,"12");
  // Yes followed by No can restore the clean state. Give Save a real change.
  if(!await dot(r.p,false)) await r.p.locator("#lg-section-name").fill("Two parts");
  const saved=await r.save(false), rows=saved.content_json.components.slice(1,3).map((c:any)=>c.layout?.row);
  await r.reload(); await tab(r,"Style");
  const reload=await layout(r), second=await canvas(r,r.size,"12");
  const v=await r.visit(r.size);
  const seen={after,rows,reload,canvas:[first,second].map(x=>x.inside.slice(1,3)),visitor:v.inside.slice(1,3)};
  const plant=await entry(r).evaluateHandle((e:any,slug)=>{
    const d=e.ownerDocument.createElement("div"); d.setAttribute("data-insp-control","test/"+slug);
    d.textContent="Row layout"; e.prepend(d); return d;
  },setting.slug);
  const broken=await layout(r); await plant.evaluate((e:any)=>e.remove());
  check(broken.row.includes("Row layout")&&!alone(broken),"planted Row layout detected",broken);
  check(alone(after)&&alone(reload)&&!rows.some(Boolean)&&positions(v,"12"),"both alone without Row layout",seen);
  return seen;
}
async function focus(r:Row) {
  return side(r).evaluate((panel:any)=>{
    const d=panel.ownerDocument,e=d.activeElement,b=e.getBoundingClientRect();
    const hit=d.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
    return {tag:e.tagName,text:(e.innerText||e.getAttribute("aria-label")||e.value||"").slice(0,40),
      inPanel:panel.contains(e),visible:e.matches("button,input,textarea,select,summary,a[href],[role=button],[tabindex]")&&
        e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&!!hit&&e.contains(hit)};
  });
}
async function keyboard(r:Row) {
  const button=entry(r).locator(action).filter({visible:true});
  await byName(entry(r),leave);
  const here=()=>button.evaluate((e:any)=>e===e.ownerDocument.activeElement);
  for(let i=0;i<80&&!await here();i++) await r.p.keyboard.press("Shift+Tab");
  check(await here(),"Tabbed to Leave the row",await focus(r));
  await r.p.keyboard.press("Enter"); await button.waitFor({state:"hidden",timeout:4000});
  await settle(r.p); await shot(r,"7-focus");
  const after=await focus(r), previous=await r.p.evaluateHandle("document.activeElement");
  await r.p.keyboard.press("Tab"); await settle(r.p);
  const next=await focus(r), moved=await previous.evaluate((e:any)=>e!==e.ownerDocument.activeElement);
  await r.p.evaluate("document.activeElement.blur()");
  const planted=await focus(r), seen={after,next,moved,planted};
  const good=(x:typeof after)=>x.visible&&x.inPanel;
  check(!good(planted),"lost focus detected",seen);
  check(good(after)&&moved&&next.visible,"focus after Enter and next Tab",seen);
  return seen;
}

for(const width of widths) describe(width+"px",()=>{
  for(const part of ["car","contact","plan-cards"]) trial("T364.1-1","list 5 "+part,width,async()=>{
    const results:Awaited<ReturnType<typeof resetTrial>>[]=[];
    for(const back of [false,true]) await each([part],width,async r=>{ results.push(await resetTrial(r,back)); });
    check(results.every(x=>x.ok),"Reset keeps Entrance and Wait",results);
    return N(results);
  });
  for(const [name,pattern] of [["Fade up",/^Fade up$/],["Pop",/^Pop$/],["Slide in",/^Slide in$/]] as const)
    trial("T364.1-1","list 6 "+name,width,async()=>{
      let result="";
      await each(["car"],width,async r=>{ result=N(await order(r,pattern)); });
      return result;
    });
  for(const kind of ["no","focus"]) trial("T364.2-7","list 7 "+kind,width,async()=>{
    let result="";
    await each(["address"],width,async r=>{
      await tab(r,"Style",false);
      if(!await besideControl(r).count()) await entry(r).locator("summary").filter({visible:true,hasText:/^\s*More\b/}).last().click();
      await settle(r.p);
      const start=await layout(r); check(alone(start),"two parts alone",start);
      await choose(r,besideControl(r),"Yes");
      await entry(r).locator(action).filter({visible:true}).waitFor();
      result=N(kind==="no"?await no(r):await keyboard(r));
    },(_,body)=>{arrange(body,"pair");for(const c of body.content_json.components.slice(1,3)) delete c.layout;});
    return result;
  });
});
