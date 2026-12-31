import { describe, it } from "vitest";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { put } from "./helpers/t39-stage";
import { alone, openVisitor } from "./helpers/dyn-t335-same";
import { openEditor, panel, quiet } from "./helpers/dyn-t308-page";
import { stablePaint } from "./helpers/dyn-t336";
import { action, inspect, panelDesign, seed, see, select, visitor, widths } from "./helpers/dyn-t461-screen";

describe("piece 13",()=>{
  for(const width of widths) it("T461.2-10 S0:VIDEO-WINDOW-WORDS -longest- "+width,()=>alone("part-picture",async(w,one)=>{
    const p=await openEditor(w.s,one,width);
    await select(p,one,"Content");
    await put(p,"Show","Video");
    await quiet(p);
    const button=p.locator(panel).getByRole("button",{name:"Choose video",exact:true,includeHidden:true}).and(p.locator("button:not([hidden], [hidden] *, [aria-hidden=true] *)"));
    const depths=await button.evaluateAll((buttons:any[])=>buttons.map(b=>{
      let n=0;
      for(let a=b.parentElement;a;a=a.parentElement) if(a.matches("details:not([open])")) n++;
      return n;
    }));
    see(depths.length===1 && depths[0]!<=1,"Picture → Show → Video",depths,"one Choose video behind at most one fold");
    await action("Video controls",()=>panelDesign(p,one,"video-choice-longest-"+width,true));
    if(!depths.length) throw Error("Show Video → no Choose video, expected the library button");
    // Even when the depth is wrong, test the title on that same page.
    const pick=button.first();
    for(let i=0;i<depths[0]! && !await pick.isVisible();i++){
      const fold=pick.locator("xpath=ancestor::details[not(@open)]").first();
      if(!await fold.count()) throw Error("Show Video → hidden Choose video, expected visible control");
      await fold.locator(":scope > summary").click();
    }
    await pick.click();
    const dialog=p.locator("#lg-media-picker:visible");
    await dialog.waitFor();
    const title=await dialog.locator(".studio-events-head .form-label").innerText();
    for(const label of [title,await dialog.getAttribute("aria-label")??""])
      see(/\bvideos?\b/i.test(label) && !/pictures/i.test(label),"Choose video",label,"video title");
    await inspect(p,"video-picker-longest-"+width,{root:"#lg-media-picker .lg-media-picker-panel",content:"#lg-media-picker-grid"});
  }),100_000);
});

describe("piece 14",()=>{
  for(const width of widths) it("T461.2-8 S0:MANY-CHARTS-SLOW "+width,()=>alone("part-line-chart",async(w,one)=>{
    const count=10;
    await seed(w,one,(_,parts)=>{
      const charts=Array.from({length:count},(_,i)=>{
        const props=defaultVisualProps("line");
        return {type:"Visual",question_id:"palette_"+i,props:{...props,fill:{...props.fill,seconds:0.2}}};
      });
      parts.splice(1,1,...charts);
    });
    const v=await openVisitor(w,width);
    // Count live reads on a real chart root, separating the page fallback and inline values.
    // Measure a single static drawing. Do not pool colours across different roots.
    await v.addInitScript(()=>{
      const win=globalThis as any, computed=win.getComputedStyle, get=win.CSSStyleDeclaration.prototype.getPropertyValue;
      const owners=new WeakMap<object,any>(), reads=new Map<any,Record<string,number>>();
      win.paletteReads=reads;
      win.getComputedStyle=function(el:any,...args:any[]){
        const style=computed.call(win,el,...args);
        if(el.closest?.('[data-question-id^="palette_"]')) owners.set(style,el);
        return style;
      };
      win.CSSStyleDeclaration.prototype.getPropertyValue=function(key:string){
        const root=owners.get(this);
        if(root && /^--lg-dyn-visual(s-|\-line$)/.test(key)){
          const totals=reads.get(root)??{};
          totals[key]=(totals[key]??0)+1;
          reads.set(root,totals);
        }
        return get.call(this,key);
      };
      win.document.addEventListener("readystatechange",()=>{
        const style=win.document.createElement("style");
        style.textContent='[data-question-id="palette_0"]{--lg-dyn-visual-line:#137953!important}[data-question-id="palette_1"]{--lg-dyn-visual-line:#aa2366!important}';
        win.document.head.append(style);
      },{once:true});
    });
    await v.emulateMedia({reducedMotion:"reduce"});
    await v.setViewportSize({width,height:5000});
    const start=Date.now();
    await v.goto("https://one.test/lg/"+one.slug,{waitUntil:"domcontentloaded"});
    const painted=()=>v.evaluate(()=>{
      const w=globalThis as any;
      return [...w.document.querySelectorAll('[data-question-id^="palette_"]')].filter(e=>e.querySelector("svg path")).length;
    });
    const n=await stablePaint(v,"line charts",painted,n=>n===count);
    const elapsed=Date.now()-start;
    const report=await v.evaluate(()=>{
      const win=globalThis as any, rows:{q:string;reads:Record<string,number>}[]=[];
      for(const [el,reads] of win.paletteReads) rows.push({q:el.closest("[data-question-id]")?.dataset.questionId,reads});
      const strokes=[0,1].map(i=>[...win.document.querySelectorAll('[data-question-id="palette_'+i+'"] svg [stroke]')].map(e=>win.getComputedStyle(e).stroke));
      return {rows,strokes};
    });
    console.log("T461.2-8",width,n,"charts",elapsed,"ms to stable paint",report.rows.length,"roots");
    see(new Set(report.rows.map(r=>r.q)).size===count,"Draw charts",report.rows.map(r=>r.q),"palette read on all ten charts");
    for(const row of report.rows) see(Object.values(row.reads).every(v=>v===1),"Draw "+row.q,row.reads,"each token read once");
    for(const [i,color] of ["rgb(19, 121, 83)","rgb(170, 35, 102)"].entries())
      see(report.strokes[i]!.includes(color),"Inherit line "+i,report.strokes[i],color);
  }),100_000);
});

// Local prerequisite only. The two cards, glow and numbered steps must be judged against live Walk 35.
describe("piece 15",()=>{
  for(const width of widths) it("T461.1-7 P06:R7-008 Walk 35 letter avatar "+width,()=>alone("part-rating",async(w,one)=>{
    await seed(w,one,props=>{props.show="stars_avatar";props.avatar={letter:"A"};});
    const v=await visitor(w,one,width);
    const avatar=v.locator("[data-lg-rating-avatar]:visible").first();
    const letter=await avatar.evaluate((el:any)=>{
      const r=el.getBoundingClientRect();
      return {text:el.innerText.trim(),width:r.width,height:r.height,radius:el.ownerDocument.defaultView.getComputedStyle(el).borderRadius};
    });
    see(letter.text==="A" && letter.height>0 && Math.abs(letter.width-letter.height)<1 &&
      (letter.radius==="50%" || parseFloat(letter.radius)>=letter.height/2),"Open letter avatar",letter,"A in a circle");
  }),100_000);
});
