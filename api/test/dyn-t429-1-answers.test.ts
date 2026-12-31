import { afterAll, describe, expect, it } from "vitest";
import { ROOT, WIDTHS, closePages, counts, differences, measure, onPage, part, put, valuesOf, type Drawing } from "./helpers/dyn-look-p05-draw";
import { PLACES } from "./helpers/dyn-look-check7-pages";
import { lookFixture } from "./helpers/dyn-look-places";
import { rowsFor } from "../src/public/leadgen/look/map/index";
import { oldFieldOf } from "../src/public/leadgen/look/project";
import { role } from "../src/public/leadgen/look/roles/answer_card";
import { check } from "./helpers/dyn-t429-stage";
type Obj = Record<string,any>;
const PIC="part-picture-answers", CHOICE="part-choice", MULTI="part-multi-select";
const card=".lg-card[data-lg-choice]", button=".lg-btn-answer[data-lg-choice]";
function make(entry:string, index:number) {
  const n=part(entry,index);
  if(entry===PIC) for(const c of n.choices) c.imageMediaId="hero.webp";
  if(entry===CHOICE) n.type="ButtonAnswerGroup";
  return n;
}
type Image = Record<string,(Drawing|null)[]>;
async function compare(old:Obj[], mapped:Obj[]) {
  const roots=old.map(n=>ROOT(n.question_id));
  const draw=(parts:Obj[])=>measure(roots,lookFixture({parts})) as Promise<Image>;
  return [await draw(old),await draw(mapped)] as const;
}
// Four places by two widths. A single pair of documents holds all presses for this writer.
function matrix(id:string, entries:string[], columns=false) {
  let batch: ReturnType<typeof compare> | undefined;
  const old:Obj[]=[], mapped:Obj[]=[], labels:string[]=[], missing:string[]=[];
  function prepare() {
    for(const entry of entries) {
      const control=entry+"/style/"+(columns?"answers-per-row":"look");
      const row=rowsFor(entry).find(r=>r.control===control)!;
      const options=valuesOf(row);
      if(typeof options==="string") throw Error(control+" saw "+options+" expected legacy presses");
      for(const {option,writes} of options) {
        const active=writes.find(w=>w.value!=null);
        if(!active || (!columns && active.path==="design_overrides.columns")) continue;
        const node=make(entry,old.length+1), saved=structuredClone(node);
        for(const w of writes) put(node,w.path,w.value);
        const key=columns?"place.columns":"place.variant";
        const value=columns?active.value:oldFieldOf(row,node)?.look[key];
        const label=entry+" "+option;
        if(value==null) { missing.push(label); continue; }
        saved.look={ [columns?"answer_list":"answer_card"]:{[key]:value} };
        labels.push(label); old.push(node); mapped.push(saved);
      }
    }
    if(!old.length) return Promise.resolve([{},{}] as const as readonly [Image,Image]);
    return compare(old,mapped);
  }
  for(const width of WIDTHS) for(const place of PLACES) it(id+" "+place+" "+width,{timeout:120_000},async()=>{
    const [before,after]=await (batch??=Promise.resolve().then(prepare));
    const where=place+" "+width;
    const faults=[...missing.map(m=>m+" missing variant")];
    for(const [i,label] of labels.entries()) {
      const a=before[where]?.[i], b=after[where]?.[i];
      if(!a||!b||!Object.keys(a).length) faults.push(label+" absent");
      else for(const d of [...counts(a,b),...differences(a,b)]) faults.push(label+" "+JSON.stringify(d));
    }
    check(where+" old → saved "+id,faults.slice(0,5),[]);
  });
}
describe("piece 2",()=>{
 afterAll(closePages);
 matrix("T429.1-6 P03:ST-171 Columns",[CHOICE,MULTI,PIC],true);
 matrix("T429.1-8 P05:CP-A04 Car and Yes/No",["part-car","part-yes-no"]);
 matrix("T429.1-10 P05:OL-46 Multi-select",[MULTI]);
 matrix("T429.1-11 P05:TR-102 Picture answers",[PIC]);
});
describe("piece 3",()=>{
 afterAll(closePages);
 for(const width of WIDTHS) {
  it("T429.1-1 P06:R7-128 Signal icons "+width,{timeout:120_000},async()=>{
    const node=make(CHOICE,1);
    node.type="IconCardAnswerGrid";
    node.choices=[1,3,5].map(n=>({...node.choices[0],label:"Level "+n,value:"level"+n,analytics_id:"level"+n,icon:"signal-5-"+n}));
    await onPage([ROOT(node.question_id)],lookFixture({parts:[node]}),width,async p=>{
      const bars=await p.locator(".lg-card-icon svg[data-signal]").evaluateAll(gs=>gs.map(g=>{
        const rects=Array.from(g.querySelectorAll("rect"));
        return [rects.length,rects.filter(r=>(globalThis as any).getComputedStyle(r).opacity==="1").length];
      }));
      check("Signal levels 1, 3, 5",bars,[[5,1],[5,3],[5,5]]);
    });
  });
  it("T429.1-2 order:82 Height Padding Letters "+width,{timeout:120_000},async()=>{
    const parts=[make(CHOICE,1),make(PIC,2)];
    const roots=parts.map(n=>ROOT(n.question_id));
    const draw=(funnelLooks: Record<string,Record<string,number|string>>)=>onPage(roots,lookFixture({parts,funnelLooks}),width,
      p=>p.locator(button+", "+card).evaluateAll(els=>els.map(e=>{
        const s=(globalThis as any).getComputedStyle(e), text=e.querySelector(".lg-card-title,.lg-btn-label,.lg-answer-label")??e;
        return {button:e.matches(".lg-btn-answer"),min:s.minHeight,pad:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft],letters:(globalThis as any).getComputedStyle(text).textTransform};
      })));
    const old=await draw({});
    const after=await draw({answer_card:{"size.min_height.button":67,"box.pad.top.button":11,"box.pad.right.button":12,
      "box.pad.bottom.button":13,"box.pad.left.button":14},answer_text:{"text.case.button":"upper"}});
    const grid=old.filter(x=>!x.button);
    check("grid present",grid.length,"at least one",grid.length>0);
    check("grid after button settings",after.filter(x=>!x.button),grid);
    const buttons=after.filter(x=>x.button);
    check("answer button",buttons,"67px minimum, 11/12/13/14px padding, uppercase",buttons.length>0 && buttons.every(x=>
      x.min==="67px" && x.pad.join()==="11px,12px,13px,14px" && x.letters==="uppercase"));
  });
  it("T429.1-12 P06:ST-123 Picture right keeps title alignment "+width,{timeout:120_000},async()=>{
    const parts=[make(PIC,1),make(MULTI,2),make(CHOICE,3)];
    for(const n of parts) {
      n.props={...n.props,dyn:{...n.props?.dyn,choice_look:{look:"picture_right"}}};
      if(n.type!=="ImageCardAnswerGrid") n.props.dyn.answer_media={place:"right",size:"m",items:Object.fromEntries(n.choices.map((c:Obj)=>[c.value,{kind:"emoji",emoji:"🍎"}]))};
      n.props.choice_text={align:"left"};
    }
    const roots=parts.map(n=>ROOT(n.question_id));
    await onPage(roots,lookFixture({parts}),width,async p=>{
      const tiles=role.elements.filter(e=>e.part===PIC);
      expect.soft(tiles.some(e=>e.ownLayout) && tiles.some(e=>!e.ownLayout),"Picture answers expected own and flow targets").toBe(true);
      for(const root of roots) {
        const title=p.locator(root).locator("[data-lg-choice]").first();
        const result=await title.evaluate(e=>{
          const b=e, image=b.querySelector(".lg-card-img,.lg-card-icon,.lg-l2-media");
          const doc=e.ownerDocument, walker=doc.createTreeWalker(e,4);
          let first=Infinity,last=0;
          for(let t=walker.nextNode();t;t=walker.nextNode()) {
            if(!t.textContent?.trim()||image?.contains(t)) continue;
            const range=doc.createRange(); range.selectNodeContents(t);
            for(const r of Array.from(range.getClientRects()) as any[]) { first=Math.min(first,r.left); last=Math.max(last,r.right); }
          }
          const style=(globalThis as any).getComputedStyle(e), box=e.getBoundingClientRect();
          const cols:string=style.gridTemplateColumns.split("[label]")[0]!;
          const sizes=Array.from(cols.matchAll(/([0-9.]+)px/g),m=>Number(m[1]));
          const left=box.left+parseFloat(style.borderLeftWidth)+parseFloat(style.paddingLeft)+sizes.reduce((a,v)=>a+v+(parseFloat(style.columnGap)||0),0);
          return [Math.abs(first-left)<2?"left":String(first-left),image && image.getBoundingClientRect().left>=last-1];
        });
        expect.soft(result,root+" Picture right saw "+result+" expected left title beside image").toEqual(["left",true]);
      }
    });
  });
 }
});

describe("piece 11",()=>{
 afterAll(closePages);
 for(const width of WIDTHS) {
  it("T429.1-9 P05:ST-210 Brand strip saved row/grid "+width,{timeout:120_000},async()=>{
    const n=make(CHOICE,1);
    for(const layout of ["row","grid"]) {
      const logos={enabled:true,slot:"above_section",items:["Alpha","Beta","Gamma"].map(alt=>({url:"/media/logo.png",alt}))};
      const read=(saved:boolean)=>onPage([ROOT(n.question_id)],lookFixture({parts:[n],
        frame:{brand_logos:{...logos,layout:saved?"row":layout}},
        ...(saved?{funnelLooks:{brand_strip:{"place.variant":layout}}}:{})}),width,async p=>{
          const strip=p.locator(".lg-frame-brand-logos:visible").first();
          return [await strip.getAttribute("class"),await strip.locator("img").evaluateAll(images=>images.map(e=>{
            const r=e.getBoundingClientRect(); return [r.left,r.top,r.width,r.height];
          }))];
        });
      const legacy=await read(false), saved=await read(true);
      check(layout+" saved brand strip",saved,legacy);
    }
  });
  it("T429.1-13 P09:TR-117 answer widths including 375 and 360 "+width,{timeout:120_000},async()=>{
    const n=make(PIC,1);
    n.choices[0].label="A long answer beside a picture that must fit even on the narrowest phone";
    await onPage([ROOT(n.question_id)],lookFixture({parts:[n]}),width,async p=>{
      const original=p.viewportSize()!;
      try {
        for(const w of width===390?[390,375,360]:[1280,1024,900,768,641]) {
          await p.setViewportSize({...original,width:w});
          const own=p.locator('[data-question-id="'+n.question_id+'"] .lg-card[data-lg-choice]:visible');
          expect(await own.count()).toBeGreaterThan(0);
          const issues=await own.evaluateAll((els,limit)=>els.filter(e=>{
            const r=e.getBoundingClientRect();return r.width===0||r.left< -1||r.right>limit+1||e.scrollWidth>e.clientWidth+1;
          }).map(e=>e.textContent),w);
          expect.soft(await p.locator(card).count(),"Picture answers present "+w).toBeGreaterThan(0);
          check("Answer width "+w,issues,[]);
        }
      } finally { await p.setViewportSize(original); }
    });
  });
 }
});
