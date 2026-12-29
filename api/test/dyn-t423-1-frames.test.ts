// T335.7's T308 catalogue and story, one shared fixture per group.
// A computed border is insufficient. Chromium's hit testing respects evenodd
// clip paths, so sample the painted stroke with pointer events enabled briefly.
import { describe } from "vitest";
import { PARTS, world, openEditor, style, phone, type Ed } from "./helpers/dyn-t308-page";
import { settle } from "./helpers/dyn-t308-pieces";
import { onCanvas } from "./helpers/dyn-t335-same";
import { cases as c, scenario } from "./helpers/dyn-t423-cases";
import { judge, picture } from "./helpers/cms-design";

async function frameEdges(p:Ed) {
  const result=await p.frameLocator(phone).locator("body").evaluate((body:any)=>{
    const doc=body.ownerDocument,win=doc.defaultView;
    const selected=body.querySelector(".studio-selected-node[data-question-id]");
    const wrap=body.querySelector("[data-selection-wrap]");
    const stroke=wrap?.firstElementChild || selected;
    if(!stroke||!selected)return {missing:"selection"};
    const s=win.getComputedStyle(stroke);
    // alignSelection paints a border straddling the wrap. A CSS outline
    // instead paints outside its box. Probe the stroke centre, but measure
    // clearance to the edge facing the part, excluding the paint itself.
    const outline=parseFloat(s.borderTopWidth) ? 0 : parseFloat(s.outlineWidth)||0;
    const offset=(side:string)=>outline ? parseFloat(s.outlineOffset)+outline/2 : -parseFloat(s["border"+side+"Width"])/2;
    const r=stroke.getBoundingClientRect(), target=selected.getBoundingClientRect();
    const box={l:r.left-offset("Left"),t:r.top-offset("Top"),b:r.bottom+offset("Bottom"),r:r.right+offset("Right")};
    const missing:string[]=[];
    if(!stroke.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) missing.push("hidden");
    const save=stroke.style.cssText;
    try {
      stroke.style.setProperty("pointer-events","auto","important");
      for(const side of ["Top","Bottom","Left","Right"]){
        const horizontal=side==="Top"||side==="Bottom";
        if(!outline && (!parseFloat(s["border"+side+"Width"])||s["border"+side+"Color"]==="rgba(0, 0, 0, 0)")){
          missing.push(side+" no border"); continue;
        }
        const edge=side==="Top"?box.t:side==="Bottom"?box.b:side==="Left"?box.l:box.r;
        const a=horizontal?box.l:box.t,b=horizontal?box.r:box.b;
        const expected=target[side.toLowerCase()];
        const limit=horizontal?win.innerHeight:win.innerWidth;
        if(expected < 0 || expected > limit)continue; // The opposite end of a long part can be offscreen.
        const thickness=outline || parseFloat(s["border"+side+"Width"]);
        const gap=(side==="Top"||side==="Left" ? expected-edge : edge-expected)-thickness/2;
        if(Math.abs(gap)>6) missing.push(side+" gap "+gap);
        const opposite=side==="Top"?"bottom":side==="Left"?"right":null;
        if(opposite && target[opposite]<=limit && Math.abs((horizontal?box.t+box.b:box.l+box.r)-expected-target[opposite])>2)
          missing.push(side+" off centre");
        let probes=0,paint=0;
        for(let k=Math.max(1,a+5);k<Math.min(b-5,horizontal?win.innerWidth:win.innerHeight);k+=2){
          probes++;
          const x=horizontal?k:edge,y=horizontal?edge:k;
          if(outline ? s.outlineColor!=="rgba(0, 0, 0, 0)" :
            doc.elementsFromPoint(x,y).includes(stroke))paint++;
        }
        if(probes && !paint)missing.push(side+" entirely cut");
      }
    } finally {stroke.style.cssText=save;}
    return {missing:missing.join(", "),id:selected.dataset.questionId,box};
  });
  if(result.missing)throw Error(JSON.stringify(result)+" expected all four painted sides");
}

async function inSight(p:Ed,id:string) {
  const b=await p.frameLocator(phone).locator('[data-question-id="'+id+'"]').first().boundingBox();
  const pane=await p.locator(".studio-cell-canvas").boundingBox(),win=p.viewportSize()!;
  if(!b||!pane||Math.min(win.height,pane.y+pane.height,b.y+b.height)<=Math.max(0,pane.y,b.y)||
    Math.min(win.width,pane.x+pane.width,b.x+b.width)<=Math.max(0,pane.x,b.x))
    throw Error(JSON.stringify({id,b,pane,win})+" expected selected part visible with settings open");
}
async function grip(p:Ed){
  const found=await p.frameLocator(phone).locator("body").evaluate((body:any)=>{
    const rect=(e:any)=>e.getBoundingClientRect();
    const g=body.querySelector("[data-m04-height-handle]"),a=g&&rect(g);
    const dots=[...body.querySelectorAll("[data-lg-story-preview-dots]")].map(rect).filter(b=>b.width&&b.height);
    const visible=dots.filter(b=>b.top<body.ownerDocument.defaultView.innerHeight&&b.bottom>0);
    return {grip:a?.toJSON(), dots:visible.map(b=>b.toJSON()), covers:a&&visible.some(b=>a.bottom>b.top&&a.top<b.bottom&&a.right>b.left&&a.left<b.right)};
  });
  if(!found.grip?.width||!found.grip.height||!found.dots.length||found.covers)
    throw Error(JSON.stringify(found)+" expected visible grip clear of story dots");
}

const focus=["part-story","part-car","part-tick-box","part-yes-no"];
// Popup and Exit offer are screen settings, not selectable parts.
const entries=PARTS.filter(x=>!["part-popup","part-exit-offer"].includes(x));
for(const [i,width] of ([390,1280] as const).entries()) for(let start=0;start<entries.length;start+=6){
  const keys=entries.slice(start,start+6);
  describe("piece "+(12+i*Math.ceil(entries.length/6)+start/6),()=>{
    const label=(entry:string)=>c[12]+" "+entry;
    const names=keys.map(label);
    if(keys.some(x=>focus.includes(x)))names.push(c[10]!);
    if(keys.includes("part-story"))names.push(c[13]!);
    scenario(width,names,async record=>{
      const w=await world(keys);
      try {
        for(const entry of keys){
          const one=w.parts.get(entry);
          let p:Ed|undefined;
          await record(label(entry),"pick "+entry,async()=>{
            if(!one)throw Error("expected fixture "+entry);
            if(entry==="part-story"){
              const s=await w.s.send("GET","/sections/"+one.id);
              const content=typeof s.content_json==="string"?JSON.parse(s.content_json):s.content_json;
              for(const x of content.components)if(x.type==="Story")for(const y of x.props.slides)y.picture="allparts/right.webp";
              await w.s.send("PATCH","/sections/"+one.id,{content_json:content});
            }
            p=await openEditor(w.s,one,width);
            const partRow=p.locator('[data-outline-qid="'+one.q+'"] [data-outline-row]').first();
            if(await partRow.count())await partRow.click();
            else await p.locator('[data-outline-view="'+entry+'"]').first().click();
            await p.mouse.move(2,2);await settle(p);
            await p.frameLocator(phone).locator(".studio-selected-node").first().waitFor();
            await frameEdges(p);
          });
          const page=p as Ed|undefined;
          if(focus.includes(entry))await record(c[10]!,entry+" → Style",async()=>{
            if(!page||!one)throw Error("expected open "+entry);
            await style(page,one.q,false);
            await inSight(page,one.q);
          });
          if(entry==="part-story")await record(c[13]!,"Story slides → full-screen photo",async()=>{
            if(!page||!one)throw Error("expected Story");
            await onCanvas(page,one,width);
            await grip(page);
          });
          if(page && entry==="part-address")await record(label(entry),"Address design",async()=>{
            await picture(page,"t423-address");
            const issues=await judge(page,{root:".studio-cell-inspector",tabsAt:".studio-cell-inspector [data-insp-tab-btn]",tabs:["Content","Style","Animation","Show when"],panelSpacing:true});
            if(issues.length)throw Error(JSON.stringify(issues));
          });
          await page?.close();
        }
      } finally { await w.close(); }
    });
  });
}
