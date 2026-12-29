import { afterAll, beforeAll, describe } from "vitest";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, text, holds, type Both } from "./helpers/dyn-look-editor-page";
import { call } from "./helpers/x06-a2-sqlite";
import { row, widths, verdict } from "./helpers/dyn-t426-cases";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { rowsFor } from "../src/public/leadgen/look/map/index";

function frameRead(_:null){
  const w=globalThis as any,d=w.document;
  const visible=(e:any)=>e&&e.checkVisibility({checkVisibilityCSS:true})&&e.getBoundingClientRect().height>0;
  const region=(id:string)=>[...d.querySelectorAll('[data-frame-region="'+id+'"]')].find(visible);
  const progress=region("progress");
  if(!progress||![...d.querySelectorAll("button")].some(visible))return null;
  return {back:!!region("back"),footer:!!region("footer"),top:progress.getBoundingClientRect().top+w.scrollY,
    label:progress.innerText.trim(),named:!!progress.querySelector('[data-lg-dyn-progress=dyn_sections]')};
}

describe("piece 5",()=>{
  let both:Both;
  const setFrame=(config:object)=>both.db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run(JSON.stringify(config),FUNNEL);
  const plain={progress:{style:"bar",position:"under_header"}};
  beforeAll(async()=>{
    both=await startBoth();
    await both.show([text("q_words","Some words"),next()]);
    const second=await call(both.db,"PATCH","/api/admin/leadgen/sections/"+SEC.b,{content_json:{components:[text("q_second","Second screen"),next("q_on")]}});
    if(second.status!==200)throw Error("expected middle screen saved, got "+second.status);
  },120000);
  afterAll(async()=>{await both?.stop();});
  for(const width of widths){
    // Capture the first painted section, including the time before the async funnel menu resolves.
    const start=async()=>{
      both.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=61 AND area='progress'").run();
      setFrame(plain);
      const p=both.editor;
      await p.setViewportSize({width,height:width===390?844:900});
      await p.addInitScript(`(()=>{
        if(window!==top)return;
        window.firstPaints=[];
        window.unmasked=false;
        new MutationObserver((_,observer)=>{
          const f=document.querySelector("#lg-studio-canvas-frame");
          if(!f)return;
          window.unmasked=f.style.visibility!=="hidden";
          observer.disconnect();
        }).observe(document,{childList:true,subtree:true});
        function sample(){
          const frame=document.querySelector("#lg-studio-canvas-frame"),d=frame?.contentDocument;
          const part=d?.querySelector('[data-question-id="q_words"]');
          if(part&&part.getBoundingClientRect().height&&frame.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})){
            const progress=d.querySelector('[data-frame-region="progress"]');
            window.firstPaints.push(!!progress?.getBoundingClientRect().height);
          }
          if(window.firstPaints.length<120)requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
      })()`);
      const visitor=await both.measure("page",width,frameRead,null);
      const canvas=await both.measure("canvas",width,frameRead,null,true);
      return {visitor,canvas,paints:await p.evaluate("window.firstPaints") as boolean[]};
    };
    let result:ReturnType<typeof start>|undefined;
    const first=()=>result??=start();
    row(1,width,"open first section, inspect first visible frame",async()=>{
      const {paints}=await first();
      if(!paints[0])throw Error("first frame "+(paints.length?"plain":"missing")+" expected funnel progress from first paint");
    });
    row(1,width,"the frame is masked from insertion, even before editor styles arrive",async()=>{
      const {paints}=await first();
      if(await both.editor.evaluate("window.unmasked")||!paints.length||paints.some(ok=>!ok))
        throw Error("plain section exposed during opening "+JSON.stringify(paints));
    });
    row(5,width,"open first screen, check Back",async()=>{
      const {visitor,canvas}=await first();
      if(visitor.back||canvas.back)throw Error("Back canvas "+canvas.back+" visitor "+visitor.back+" expected hidden on both");
    });
    row(4,width,"Phone progress at the top",async()=>{
      await first();
      const visitor=await both.measure("page",390,frameRead,null);
      const canvas=await both.measure("canvas",390,frameRead,null,true);
      if(Math.abs(visitor.top-canvas.top)>1)throw Error("progress top "+canvas.top+" expected "+visitor.top);
    });
    for(const show_on of ["first","final"]){
      row(23,width,"Preview middle screen with "+show_on+" footer",async()=>{
        setFrame({...plain,footer:{enabled:true,show_on}});
        const a=await both.measure("page",width,frameRead,null);
        await both.page.locator('[data-question-id="q_next"]:visible').click();
        await both.page.locator('[data-question-id="q_on"]:visible').waitFor();
        const b=await both.page.evaluate(frameRead,null);
        const preview=await both.measure("preview",width,frameRead,null,false,SEC.b);
        if(a.footer!==(show_on==="first")||!b||b.footer||preview.footer!==b.footer)
          throw Error("first "+a.footer+" middle "+b?.footer+" Preview "+preview.footer+" expected "+(show_on==="first")+", false, false");
      });
    }
    row(22,width,"Named steps, switch label off",async()=>{
      const old={progress:{style:"dyn_sections",position:"under_header",show_label:true}};
      both.db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id,area,json) VALUES (61,'progress',?)").run(JSON.stringify({
        sections:{segments:[{label:"Start",screens:[SEC.a]},{label:"Details",screens:[SEC.b,SEC.c]}],hide_unmapped:false,hide_on:[]}
      }));
      setFrame(old);
      const on=await both.measure("page",width,frameRead,null);
      setFrame(markupRecord(old,{progress_label:{"place.variant":"no_label"}},rowsFor("theme-progress")));
      const errors:string[]=[];
      if(!on.named||!on.label)errors.push("expected named steps visible before switch, got "+JSON.stringify(on));
      for(const place of ["page","canvas","preview","play"] as const){
        const got=await both.measure(place,width,frameRead,null,true);
        if(!got.named||got.label)errors.push(place+" "+JSON.stringify(got)+" expected named steps without label");
      }
      verdict(errors);
    });
  }
});

describe("piece 13",()=>{
  let both:Both;
  beforeAll(async()=>{both=await startBoth();},120000);
  afterAll(async()=>{await both?.stop();});
  for(const width of widths){
    row(2,width,"open text with Today, hover the canvas variable",async()=>{
      await both.editor.setViewportSize({width,height:width===390?844:900});
      await both.show([text("q_words","Your appointment is scheduled for {{v:s1}}.",{dyn:{vars:{spans:{s1:{var:"ready:today",format:"weekday"}}}}}),next()]);
      const measure=(_:null)=>{
        const w=globalThis as any,d=w.document,e=d.querySelector('[data-question-id=q_words]');
        if(!e?.getBoundingClientRect().height)return null;
        const r=d.createRange();r.selectNodeContents(e);
        return {words:e.innerText,lines:new Set([...r.getClientRects()].map((a:any)=>Math.round(a.top/10))).size};
      };
      const v=await both.measure("page",width,measure,null);
      const c=await both.measure("canvas",width,measure,null,true);
      const f=both.editor.frameLocator("#lg-studio-canvas-frame"),chip=f.locator("[data-l1-chip],[data-l1-sample-chip]").first();
      await chip.hover();
      const tip=await chip.getAttribute("title")||await f.locator('[role=tooltip]:visible').allTextContents().then(a=>a.join(" "));
      if(!tip||!/Today/i.test(tip)||!/weekday|day of (the )?week|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/i.test(tip)||c.lines!==v.lines||/Today\s*·/.test(c.words))
        throw Error(JSON.stringify({c,tip})+" expected short chip, Today and weekday on hover, visitor "+JSON.stringify(v));
    });
    row(20,width,"Show when hides an entire Group",async()=>{
      await both.editor.setViewportSize({width,height:width===390?844:900});
      const gate={type:"TwoButtonYesNo",question_id:"q_gate",question_key:"ready",internal_field:"ready",answer_type:"boolean",required:true,props:{label:"Ready?",yesLabel:"Yes",noLabel:"No",auto_advance:false}};
      const group={...holds("Stack","q_group",[text("q_inside","Only when ready")]),conditional:{when:"ready",op:"eq",value:true}};
      await both.show([gate,group,next()]);
      const check=(_:null)=>{
        const d=(globalThis as any).document;
        return d.querySelector('[data-question-id=q_gate]')?{hidden:!d.body.innerText.includes("Only when ready")}:null;
      };
      const page=await both.measure("page",width,check,null);
      const canvas=await both.measure("canvas",width,check,null,true);
      if(!page.hidden||!canvas.hidden)throw Error(JSON.stringify({page,canvas})+" expected hidden before Yes");
    });
    row(19,width,"check four places for a stored heading, field and button",async()=>{
      await both.stored([text("q_words","Account details",{role:"heading"}),
        {type:"FreeTextQuestion",question_id:"q_secret",answer_type:"string",internal_field:"password",
          props:{label:"Password",dyn:{secret:true,hidden_typing:{min_length:8}}}},next()]);
      const read=(_:null)=>{
        const w=globalThis as any,d=w.document;
        const find=(id:string)=>d.querySelector('[data-question-id="'+id+'"]');
        if(!find("q_next")?.getBoundingClientRect().height)return null;
        return ["q_words","q_secret","q_next"].map(id=>{
          const e=find(id);
          if(!e)return null;
          const s=w.getComputedStyle(e),r=e.getBoundingClientRect();
          return [e.innerText.trim(),e.querySelector("input")?.type,s.fontSize,s.color,Math.round(r.width),Math.round(r.height)];
        });
      };
      const v=await both.measure("page",width,read,null),errors:string[]=[];
      for(const place of ["canvas","preview","play"] as const){
        const got=await both.measure(place,width,read,null,true);
        got.forEach((part,i)=>{if(!v[i]||JSON.stringify(part)!==JSON.stringify(v[i]))errors.push(place+" "+JSON.stringify(part)+" expected "+JSON.stringify(v[i]));});
      }
      verdict(errors);
    });
  }
});
