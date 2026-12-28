import { describe } from "vitest";
import { judge, labels, twice, breakIt, noteBreak, type Region } from "./helpers/cms-design";
import { panel, phone, type Tab } from "./helpers/dyn-t226-page";
import { check, controls, each, entry, settle, shot, tab, toTop, trial, widths, withoutMessages } from "./helpers/dyn-t364-b";
const bar = [".studio-back","#lg-section-name","[data-studio-status]","[data-studio-validation-chip]","[data-preview-show]","#lg-section-save"];
const tabs=["Content","Style","Animation","Show when"];
const tabButtons=panel+" [data-insp-tab-btn]";
const canvas=".studio-cell-canvas", library=".studio-cell-library";
async function layout(p:Tab) {
  return p.evaluate(({regions,bar})=>{
    const w=globalThis as any, d=w.document;
    const box=(css:string)=>{
      const e=[...d.querySelectorAll(css)].find((e:any)=>e.checkVisibility() && e.offsetHeight);
      if(!e) return null;
      const {x,y,right,bottom,width,height}=e.getBoundingClientRect();
      return {x,y,right,bottom,width,height,scroll:e.scrollTop};
    };
    const [left,mid,right]=regions.map(box), wide=w.innerWidth===1280;
    const cells=bar.map(css=>box("[data-studio-topbar] "+css));
    const full=cells.every(e=>e && e.x>=-1 && e.right<=w.innerWidth+1 && e.y>=-1 && e.bottom<=70 &&
      cells.every(f=>f && Math.min(e.bottom,f.bottom)>Math.max(e.y,f.y)));
    const ordered=left&&mid&&right&&(wide ?
      left.width===230 && right.width===270 && left.right<=mid.x+1 && mid.right<=right.x+1 :
      left.bottom<=mid.y+1 && mid.bottom<=right.y+1);
    const mobile=box('[data-canvas-switch=mobile][aria-pressed=true]');
    return ordered&&full&&mobile ? [] : [{left,mid,right,cells,mobile,scroll:w.scrollY}];
  },{regions:[library,canvas,panel],bar});
}
async function names(p:Tab,empty=false) {
  return p.locator(phone).evaluate((frame:any,empty)=>{
    const d=frame.contentDocument,w=frame.contentWindow;
    const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().height;
    const tags=[...d.querySelectorAll(".studio-container-chip,[data-part-name],[data-canvas-label],.studio-part-name,[data-t309-tag]")].filter(visible);
    const hits:string[]=[];
    const words=[...d.querySelectorAll("input,button,select,textarea")].filter(visible).map((e:any)=>e.getBoundingClientRect());
    const walker=d.createTreeWalker(d.body,4);
    for(let n;(n=walker.nextNode());){
      if(!n.data.trim()||!visible(n.parentElement)||tags.some(t=>t.contains(n))) continue;
      const range=d.createRange(); range.selectNodeContents(n); words.push(...range.getClientRects());
    }
    for(const t of tags) {
      const a=t.getBoundingClientRect();
      if(empty || words.some((b:any)=>Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y)>=1 && Math.min(a.right,b.right)-Math.max(a.x,b.x)>=1))
        hits.push(JSON.stringify({name:t.innerText,box:a,scroll:w.scrollY}));
    }
    return hits;
  },empty);
}
async function red(rule:string,where:string,what:string,read:()=>Promise<unknown[]>,put:()=>Promise<unknown>,undo:()=>Promise<unknown>,p:Tab) {
  const before=await read();
  await put();
  try {
    await settle(p);
    const after=await read(), added=after.filter(a=>!before.some(b=>JSON.stringify(a)===JSON.stringify(b)));
    check(added.length,where+" missed "+rule+" "+what,{before,after});
    noteBreak(rule,where+" "+what,JSON.stringify(added));
  } finally { await undo(); await settle(p); }
  if(before.length) console.log("OLD",rule,where,JSON.stringify(before));
}

const faults=[
  ["Side panel","extra tab",'<div data-insp-tab-btn role="tab">Surplus</div>'],
  ["Look","magenta words",'<div style="color:#ff00ff!important">Ink</div>'],
  ["Words","six-word label","<label>Choose where the next part stands</label>"],
  ["Controls","unapproved slider",'<input type="range" style="display:block!important">'],
  ["Phone and computer","cut text",'<div style="position:fixed!important;right:-30px!important;top:200px!important">Outside</div>'],
  ["Minimal","common setting below window",'<div style="position:fixed!important;top:110vh!important">Below</div>']
] as const;
const side:Region={root:panel,tabs,tabsAt:tabButtons,panelSpacing:true};
async function inventory(p:Tab) {
  const ids:string[]=[], seen:string[]=[], missing:string[]=[];
  for(const name of tabs) {
    const button=p.locator(tabButtons+'[data-insp-tab-btn="'+name+'"]').filter({visible:true});
    if(!await button.count()) { missing.push(name); continue; }
    await button.click(); await settle(p);
    await p.locator(panel+" details").evaluateAll((ds:any[])=>ds.forEach(d=>d.open=true));
    await settle(p);
    const stored=await p.locator(panel+" [data-insp-control]").filter({visible:true}).evaluateAll((es:any[])=>es.map(e=>e.dataset.inspControl));
    const live=await p.locator(panel+" :is(input,textarea,select,button):not([data-insp-tab-btn])").filter({visible:true}).count();
    if(!live) missing.push(name);
    ids.push(...stored);
    seen.push(...(await labels(p as never,panel)).map(s=>name+" / "+s));
  }
  return {missing,duplicates:[...twice(ids),...twice(seen)]};
}

// The four inspections share the Section editor. No Funnel editor is open.
// Clear remains a human judgement. Its automated check catches an unnamed action.
const screens = [
  ["T364.2-7","panel-beside","address","Style",/Beside next part/i],
  ["T364.2-8","panel-address-animation","address","Animation",/One by one|After lookup/i],
  ["T364.2-6","panel-names-address","address","Style",/Question label/i],
  ["T364.4-11","panel-text","text","Content",/Format/]
] as const;
for (const width of widths) describe(width+"px",()=>{
  for(const [id,screen,part,name,match] of screens) trial(id,"Design "+screen,width,async()=>{
    const where=screen+" "+width;
    await each([part],width,async r=>{
      const {p}=r;
      const here=screen==="panel-beside"?entry(r).locator('[data-insp-control$="/side-by-side-with-the-next-part"]').filter({visible:true}):controls(r).filter({hasText:match}).first();
      await tab(r,name);
      await shot(r,screen,here);
      await toTop(p.locator(panel));
      await red("Layout",where,"hide Save",()=>layout(p),
        ()=>r.saveButton.evaluate((e:any)=>{e.dataset.original=e.style.cssText;e.style.setProperty("display","none","important");}),
        ()=>r.saveButton.evaluate((e:any)=>{e.style.cssText=e.dataset.original;delete e.dataset.original;}),p);
      await here.evaluate((e:any)=>e.setAttribute("data-t364",""));
      if(width===390) {
        const style=await p.addStyleTag({content:panel+" * {letter-spacing:0.45px!important}"});
        const handle=await here.elementHandle();
        check(handle,"open control",where);
        // Fill out the caption line, leaving the actual control at its measured width.
        await handle.evaluate((e:any)=>{
          const walker=e.ownerDocument.createTreeWalker(e,4);
          for(let t;(t=walker.nextNode());){
            if(!t.data.trim()||!t.parentElement.checkVisibility()||t.parentElement.closest("button,option,textarea,svg")) continue;
            const mark=e.ownerDocument.createElement("span");
            mark.dataset.t364Marks="";
            mark.textContent="  ●  Required  Reset";
            t.after(mark);
            break;
          }
        });
        try {
          await toTop(p.locator(panel));
          const issues=await withoutMessages(p,async()=> (await judge(p as never,{root:"[data-t364]"})).filter(x=>x.rule==="Phone and computer"));
          if(issues.length) console.log("OLD wide letters and marks",where,JSON.stringify(issues));
        } finally {
          await handle.evaluate((e:any)=>e.querySelector("[data-t364-marks]")?.remove());
          await style.evaluate((e:any)=>e.remove());
          await settle(p);
        }
      }
      for (const [rule,what,html] of faults) {
        if(rule==="Minimal") {
          await r.reload(); await tab(r,"Content",false);
        }
        await toTop(p.locator(panel));
        if(rule==="Minimal"&&width===390) {
          await p.locator(panel).evaluate((e:any)=>e.scrollIntoView({block:"start"})); await settle(p);
        }
        const at:Region=rule==="Minimal"?{...side,fits:true}:rule==="Side panel"?side:{root:"[data-t364]"};
        const found=(await judge(p as never,at)).filter(f=>f.rule===rule);
        const put=`document.querySelector(${JSON.stringify(at.root)}).insertAdjacentHTML("afterbegin",${JSON.stringify('<div id="t364-bad">'+html+'</div>')})`;
        check(await breakIt(p as never,at,rule,where+" "+what,put,'document.getElementById("t364-bad").remove()'),where+" missed "+what,found);
        if(found.length) console.log("OLD Design",rule,where,JSON.stringify(found));
      }
      await red("One place",where,"duplicate setting",async()=>{
        const {duplicates,missing}=await inventory(p); return [...duplicates,...missing];
      },async()=>{
        await tab(r,name);
        await here.evaluate((e:any)=>{const c=e.cloneNode(true);c.id="t364-copy";e.after(c);});
      },()=>p.evaluate('document.getElementById("t364-copy")?.remove()'),p);
      await tab(r,name);
      const unnamed=()=>here.locator("button").filter({visible:true}).evaluateAll((es:any[])=>es.filter(b=>
        !(b.innerText.trim()||b.title||b.getAttribute("aria-label"))).map(b=>b.outerHTML));
      await red("Clear",where,"blank action",unnamed,
        ()=>here.evaluate((e:any)=>e.insertAdjacentHTML("beforeend",'<button id="blank" style="display:block!important;width:20px;height:20px"></button>')),
        ()=>p.evaluate('document.getElementById("blank").remove()'),p);
      const own=`[data-question-id="${r.f.q}"],[data-lg-dyn-id="${r.f.q}"]`;
      await p.frameLocator(phone).locator(own).first().waitFor({state:"attached"});
      await red("Canvas",where,"name over text",()=>names(p),()=>p.locator(phone).evaluate((f:any)=>{
        const d=f.contentDocument, walker=d.createTreeWalker(d.body,4);
        for(let t;(t=walker.nextNode());) {
          if(!t.data.trim()||!t.parentElement.checkVisibility()||t.parentElement.closest("svg,style,script")) continue;
          const range=d.createRange();range.selectNodeContents(t);
          const b=range.getBoundingClientRect(); if(!b.height||!b.width) continue;
          const n=d.createElement("div");n.dataset.t309Tag="";n.innerText="Part name";
          n.style.cssText="position:fixed!important;z-index:2147483647!important;left:"+b.x+"px!important;top:"+b.y+"px!important;width:"+b.width+"px!important";
          d.body.append(n); break;
        }
      }),()=>p.locator(phone).evaluate((f:any)=>f.contentDocument.querySelector("[data-t309-tag]")?.remove()),p);
      const v=await r.visit(width), c=await r.canvas(width);
      if(![v,c].every(a=>a.part.y>=a.above.y+a.above.h-1 && a.below.y>=a.part.y+a.part.h-1))
        console.log("OLD Canvas order",where,JSON.stringify({v,c}));
    });
    return "Layout, Side panel, One place, Words, Controls, Look, Canvas, Minimal, Phone and computer, Clear (unnamed action only). Funnel editor absent.";
  });
});
