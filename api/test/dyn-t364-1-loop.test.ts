import { appendFileSync } from "node:fs";
import { describe } from "vitest";
import { atPart, check, choose, drawing, drawings, field, history, keep, parts, read, record, show, side, snap, target, trial } from "./helpers/dyn-t364-a";
import { N, phone, picsDir, type World } from "./helpers/dyn-t226-page";
import { type Row } from "./helpers/dyn-t309-table";
import { canvas } from "./helpers/t41-stage";
import { undo } from "./helpers/dyn-t317-pieces";

// FIND on 44786ac7a. Both widths gave the same vocabulary for each part.
const extended="button text email dropdown number date phone zip free-text question-group subheadline picture beforeafter divider legal card group foldout headline sticky".split(" ");
const noLoop=["slides","answer-toast","popup","exit-offer"];
const common=["No","Pulse","Shine","Float"];
type Loop=Awaited<ReturnType<typeof read>>;
function loopFault(obs:Loop,choices:string[]) {
  if(N(obs.choices)!==N(choices)) return "expected "+N(choices);
  if(!choices.includes(obs.picked)) return "expected exactly one choice picked";
  if(!obs.fit) return "expected whole choices in one row";
  const list=choices.length<2||choices.length>5||obs.needed>obs.width+1;
  if(obs.list!==list) return list?"expected list":"expected one bar";
  return "";
}

// Give both wrong forms room for a bar, even in the narrow desktop panel.
async function plantForm(r:Row,choices:string[]) {
  const list=r.part==="car";
  const restore=await side(r).evaluateHandle((panel:any,{choices,list})=>{
    const d=panel.ownerDocument, box=d.createElement(list?"select":"div");
    box.style.cssText="position:fixed!important;top:8px!important;left:8px!important;width:368px!important;z-index:99999!important;display:"+(list?"block":"flex")+"!important";
    for(const name of choices) {
      const item=d.createElement(list?"option":"button");
      item.textContent=name;
      if(list) item.selected=name==="No";
      else {
        item.setAttribute("aria-pressed",String(name==="No"));
        item.style.cssText="font:600 10.5px Inter!important;white-space:nowrap!important;padding:0 4px!important;border:0!important;flex:auto!important";
      }
      box.append(item);
    }
    // Removing a bar exposes its backing list. Hide the original controls together
    // and keep the test select outside the editor's automatic bar conversion.
    const host=d.createElement("div"), style=d.createElement("style");
    host.attachShadow({mode:"open"}).append(box);
    style.textContent="[data-loop-probe] :is(select,button,[role=radio]) { display:none!important }";
    panel.setAttribute("data-loop-probe","");
    panel.append(style,host);
    return ()=>{ host.remove(); style.remove(); panel.removeAttribute("data-loop-probe"); };
  },{choices,list});
  try {
    const planted=await read(r,"Animation"), fault=loopFault(planted,choices);
    check(planted.list===list&&planted.needed<=planted.width+1&&fault===(list?"expected one bar":"expected list"),
      "Controls must reject the wrong Loop form even when the bar fits",{planted,fault});
    const dir=picsDir();
    if(dir) appendFileSync(dir+"/BROKEN.md",`Controls | ${r.part} Loop ${r.size}, fitting ${list?"list of four":"bar of seven"} | red: ${fault} saw ${N(planted)}\n`);
    else record(N([r.part,r.size,"planted",planted,fault]));
  } finally { await restore.evaluate(undo=>undo()); await restore.dispose(); }
}

async function inspect(r:Row,forms:Map<string,boolean>) {
  await show(r,"Animation");
  if(noLoop.includes(r.part)&&!await field(r,"Animation").count()) {
    const more=side(r).locator("details:not([open]) > summary").filter({visible:true,hasText:/^More$/}).first();
    if(await more.count()) await more.click();
    if(!await field(r,"Animation").count()) {
      record(N([r.part,r.size,"no Loop",await side(r).innerText()]));
      return;
    }
  }
  const obs=await read(r,"Animation");
  const choices=[...common,...extended.includes(r.part)?["Zoom","Wiggle","Marquee"]:[]];
  if(r.part==="sticky") choices.splice(1,0,"None");
  record(N([r.part,r.size,obs]));
  const key=N(choices);
  const fault=loopFault(obs,choices)||(forms.has(key)&&forms.get(key)!==obs.list?"expected the same form for "+key:"");
  if(!fault) forms.set(key,obs.list);
  if(fault&&["text","email","button","car","contact","plan-cards"].includes(r.part)) await snap(r,"loop-"+r.part);
  if(r.part==="car"||r.part==="text") await plantForm(r,choices);
  if(fault) throw new Error(r.part+" "+fault+" saw "+N(obs));
}

// T318's Pulse setup, without an entrance or a width override. Read before selecting
// the part too, so a selection that stops motion is distinguishable from a missing loop.
async function plainPulse(w:World,part:string,width:number) {
  const sample=async (r:Row,when:string)=>{
    await r.p.frameLocator(phone).locator(target(r)).first().waitFor({state:"attached",timeout:20000});
    const f=await canvas(r.p,width,target(r));
    await r.p.waitForTimeout(1200);
    const seen=await drawing(f,r);
    console.log(part,width,"stored Pulse alone",when,N(seen));
    if(!seen.loops.length) {
      const evidence=await f.locator(target(r)).first().evaluate((el:any)=>{
        const win=el.ownerDocument.defaultView, path=[];
        for(let e=el;e;e=e.parentElement) {
          const style=win.getComputedStyle(e);
          path.push([e.tagName,style.animationName,style.animationPlayState,
            e.getAttributeNames().filter((k:string)=>/loop|motion/.test(k)).map((k:string)=>[k,e.getAttribute(k)])]);
        }
        return {path,reduced:win.matchMedia("(prefers-reduced-motion: reduce)").matches};
      });
      console.log(part,width,when,"canvas animation styles",N(evidence));
    }
    if(part==="button"&&when==="selected") {
      // Prove the reader against a known moving target in this same canvas.
      const probe=await f.locator(target(r)).first().evaluateHandle((el:any)=>
        el.animate([{opacity:1},{opacity:0.5}],{id:"reader-probe",duration:600,iterations:Infinity}));
      try {
        await probe.evaluate((a:any)=>a.ready.then(()=>true));
        const positive=await drawing(f,r);
        check(positive.loops.includes("reader-probe"),"reader recognizes planted motion",positive);
      } finally { await probe.evaluate((a:any)=>a.cancel()); await probe.dispose(); }
      const restored=await drawing(f,r);
      check(!restored.loops.includes("reader-probe"),"reader loses cancelled motion",restored);
      console.log(part,width,"reader detected planted motion and its removal");
    }
    return seen.loops.some(x=>/pulse/i.test(x));
  };
  let played=false;
  await atPart(w,part,width,async r=>{
    await show(r,"Animation");
    const now=await read(r,"Animation");
    check(now.picked==="Pulse","stored Pulse alone",now);
    played=await sample(r,"selected")||played;
  },(c,body)=>{
    // setup inserts a trailing text after Button and Plan cards on each opening.
    const parts=body.content_json.components;
    if(parts[2]?.question_id==="after_part"&&parts[3]?.question_id==="after_part") parts.splice(2,1);
    delete c.layout; (c.props.dyn??={}).motion={loop:"pulse"};
  },
  async r=>{ played=await sample(r,"before selection"); });
  return played;
}

for(const width of [390,1280]) describe(width+"px",()=>{
  for(let i=0;i<parts.length;i+=10) {
    const group=parts.slice(i,i+10);
    trial(1,"after 1 parts "+i,width,group,async w=>{
      const errors:string[]=[];
      const forms=new Map<string,boolean>();
      for(const part of group) {
        try { await atPart(w,part,width,r=>inspect(r,forms)); }
        catch(e) { errors.push(part+" "+String(e)); }
      }
      if(errors.length) throw new Error(errors.join(" | "));
      return group.join(", ");
    });
  }
  trial(1,"after 2 button reference",width,["button"],async w=>{
    let plays=false;
    await atPart(w,"button",width,async r=>{
      await show(r,"Animation");
      await keep(r,"Animation","Pulse");
      const views=await drawings(r,"Pulse",true);
      console.log("Button",width,"Pulse after reload",N(views));
      plays=views.canvas!.loops.some(x=>/pulse/i.test(x));
      for(const where of ["visitor","preview"]) check(views[where]!.loops.some(x=>/pulse/i.test(x)),where+" Pulse",views);
      await show(r,"Animation"); await snap(r,"loop-reference-button");
    },c=>{ (c.props.dyn??={}).motion={enter:"fade_up",loop:"float"}; });
    const plain=await plainPulse(w,"button",width);
    if(!plays&&!plain) console.log("OLD Button canvas static despite working motion probe",width);
    return "canvas Pulse with Fade up "+plays+", Pulse alone "+plain+", visitor and preview play";
  });
  for(const part of ["car","contact","plan-cards"]) trial(part==="plan-cards"?2:1,"after 2 "+part,width,[part],async w=>{
    const faults:string[]=[];
    await atPart(w,part,width,async r=>{
      await show(r,"Animation");
      const first=await read(r,"Animation");
      check(first.picked==="Float","stored Float",first);
      const entrance=async()=>side(r).locator("select").filter({visible:true,has:r.p.locator("option",{hasText:/^Fade up$/})}).evaluateAll((es:any[])=>es.map(e=>e.selectedOptions[0]?.text));
      const original=await entrance();
      for(const name of ["Pulse","Shine","Float","No"]) {
        const saved=await keep(r,"Animation",name);
        const savedLoop=saved.props.dyn?.motion?.loop;
        if(name==="No"?![undefined,"none","no",""].includes(savedLoop):savedLoop!==name.toLowerCase()) faults.push(name+" stored as "+N(savedLoop));
        if(N(await entrance())!==N(original)) faults.push("Entrance changed at "+name);
        const views=await drawings(r,name,name==="Pulse");
        console.log(part,width,name,"reloaded",savedLoop,N(views));
        for(const [where,view] of Object.entries(views)) {
          const plays=view.loops.some(x=>x.toLowerCase().includes(name.toLowerCase()));
          if(name==="No"?view.loops.length:!plays) {
            if(where==="canvas"&&name!=="Pulse"&&view.loops.length===0) console.log("OLD",part,width,where,name,"static",N(view));
            else faults.push(where+" at "+name+" saw "+N(view));
          }
        }
      }
      await show(r,"Animation");
      await choose(r,"Animation","Pulse");
      await snap(r,"loop-history-"+part);
      await undo(r.p); await show(r,"Animation");
      const back=await read(r,"Animation");
      console.log(part,width,"Undo Pulse picked",back.picked);
      check(back.picked==="No","Undo Pulse",back);
      const reset=await history(r,"Animation","No","Pulse");
      console.log(part,width,reset?"Reset":"manual No","→ No, Undo → Pulse, Redo → No");
      if(!reset) faults.push(part+" no Reset beside Loop after Pulse");
    },c=>{ (c.props.dyn??={}).motion={enter:"fade_up",loop:"float"}; });
    if(faults.some(x=>x.startsWith("canvas at Pulse"))) {
      const plain=await plainPulse(w,part,width);
      console.log(part,width,"Pulse alone plays on canvas",plain);
    }
    check(!faults.length,"Loop "+part,faults);
    return "all four stored once, reloaded, drawn, Reset, Undo and Redo";
  });
});
