import { afterAll, describe, expect, it } from "vitest";
import { animation, frames, js, N, openEditor, PAGE, panel, phone, timing, type, choose, readRow, readLine, reload, save, toPanel, vis, words, quiet, type Ed, type One } from "./helpers/dyn-t226-page";
import { world436, watch, type World436 } from "./helpers/dyn-t436-stage";
import { design, PART, SECTION } from "./helpers/dyn-t436-design";
import { ALL, LISTS, NAMES, pickIn, readLists, visit, wrongVisit } from "./helpers/dyn-t235-pieces";

const widths=[390,1280] as const;
const check=(bad:string[])=>{if(bad.length) throw Error(bad.join(" | ").replace(/\s+/g," "))};
const desktop=(p:Ed)=>vis(p,"[data-timing-desktop]").first();
const enter=async(p:Ed,one:One)=>{
  if(one.entry==="part-create-account"||one.entry==="part-sticky"){
    const view=p.locator('[data-outline-view="'+one.entry+'"]').first();
    if(await view.isVisible())await view.click();
    else await p.locator('[data-outline-qid="'+one.q+'"] [data-outline-row]').first().click();
    await vis(p,'[data-insp-tab-btn="Animation"]').first().click();
    await quiet(p);await toPanel(p);
  }else await animation(p,one.q);
};
const act=async(p:Ed,one:One,entrance:string,loop:string)=>{
  await pickIn(p,"Entrance",entrance);
  await pickIn(p,"Loop",loop);
  await save(p);await reload(p);await enter(p,one);
  const back=await readLists(p);
  expect([back.Entrance?.picked,back.Loop?.picked],"Save and reopen both lists").toEqual([entrance,loop]);
};
// Each group owns its stage. Within a part the two list checks, Slide in and Timing use one editor.
function piece(number:number,entries:string[],kind=""){
 describe("piece "+number,()=>{
   const stages=new Map<number,Promise<World436>>();
   const get=(width:number)=>{if(!stages.has(width))stages.set(width,world436(kind));return stages.get(width)!};
   afterAll(async()=>{for(const stage of stages.values())await stage.then(w=>w.close(),()=>{})},60000);
   for(const entry of entries)for(const width of widths){
     const name=" "+entry+" "+kind+" "+width;
     let opened:Promise<{w:World436;one:One;p:Ed}>|undefined;
     const open=()=>opened??=(async()=>{
       const w=await get(width),one=await w.part(entry),p=await openEditor(w.s,one,width);
       return {w,one,p};
     })();
     const row=(id:string,what:string,body:(p:Ed,one:One,w:World436)=>Promise<void>)=>{
       it(id+" "+what+name,async()=>{
         try{const {p,one,w}=await open();await body(p,one,w)}
         catch(e){throw Error(what+" "+entry+" "+String(e).replace(/\s+/g," ").slice(0,950))}
       },90000);
     };
     const forms=["from_to","radial","search"].includes(kind);
     const special = /part-(sticky|create-account)$/.test(entry);
     if(!forms&&!special&&!kind){
       let first:ReturnType<typeof readLists>|undefined;
       const lists=async(p:Ed,one:One)=>first??=(async()=>{await enter(p,one);return readLists(p)})();
       row("T436.3-11 S0:MOTION-DEFAULT-SHADE","Open untouched Animation, Funnel default in the same ink",async(p,one)=>{
         const x=(await lists(p,one)).Entrance;
         expect([x?.picked,x?.ink],"Funnel default in the finished long list").toEqual(["Funnel default","#1a1f36"]);
       });
       row("T436.3-12 S0:MOTION-LISTS-DIFFER","Compare both lists, save Fade and Wiggle",async(p,one,w)=>{
         const seen=await lists(p,one),bad:string[]=[];
         for(const l of LISTS)if(N(seen[l]?.names)!==N(NAMES.long[l]))bad.push(l+" showed "+N(seen[l]?.names)+" expected "+N(NAMES.long[l]));
         if(!bad.length){
           await act(p,one,"Fade","Wiggle");
           const v=await visit(w.s,one,width);
           if(v.ins.length!==1||v.ins[0]?.[0]!=="none"||v.ins[0]?.[1]!=="0"||v.loop!=="wiggle"||v.anim==="none")bad.push("visitor expected Fade + Wiggle, saw "+N([v.ins,v.loop,v.anim]));
           await act(p,one,"Funnel default","No");
         }
         check(bad);
       });
       if(["part-choice","part-button","part-slider"].includes(entry))row("T436.3-12 S0:MOTION-LISTS-DIFFER","Design Animation",async(p,one)=>{
         await enter(p,one);const bad:string[]=[];await design(p,bad,"animation-"+entry,PART,entry==="part-button");check(bad)
       });
       row("T436.3-13 S0:SLIDE-IN-PAST-PAGE","Save Slide in, no overflow in any frame",async(p,one,w)=>{
         await enter(p,one);
         const before=await visit(w.s,one,width);
         await pickIn(p,"Entrance","Slide in");await save(p);
         const v=await visit(w.s,one,width);
         expect([v.there,v.ins.length,v.way,v.wide],"Slide in widest frame, settled, old width "+before.way).toEqual([true,1,0,0]);
       });
       row("T436.4-18 S0:TIMING-DESKTOP-SOME","After previous 1.5, Desktop With screen 0, Save and reopen",async(p,one,w)=>{
         await enter(p,one);await timing(p);
         await choose(p,"After previous");await type(p,"1.5");
         expect(await desktop(p).isVisible(),"Timing needs Desktop").toBe(true);
         await desktop(p).click();await quiet(p);await choose(p,"With screen");await type(p,"0");
         await save(p);await reload(p);await enter(p,one);await timing(p);
         const base=await readRow(p);
         expect([base.picked,Number(base.value)]).toEqual(["After previous",1.5]);
         await desktop(p).click();await quiet(p);const d=await readRow(p);
         expect([d.picked,d.value,d.dotStarts>0,d.dotWait>0,d.says.match(/Reset/g)?.length],"Desktop overrides both have marks and Reset").toEqual(["With screen","0",true,true,2]);
         if(entry==="part-button"){
           const v=await watch(w,one,width);
           expect(v.first,"Button first visible").not.toBeNull();
           expect(v.first!).toBeGreaterThanOrEqual(width===390?1.8:0);
           expect(v.first!).toBeLessThanOrEqual(width===390?2.1:.15);
         }
       });
     }
     if(forms)row("T436.3-15 S0:MOTION-KINDS","Slide and Pulse to Grow and Zoom to default",async(p,one,w)=>{
       await enter(p,one);
       const old=await visit(w.s,one,width);
       expect([old.ins[0]?.[0],old.loop]).toEqual([expect.stringMatching(/translate/),"pulse"]);
       await act(p,one,"Grow","Zoom");
       const v=await visit(w.s,one,width);
       const bad=[...wrongVisit("Entrance","Grow",v,old),...wrongVisit("Loop","Zoom",v,old)];
       await act(p,one,"Funnel default","No");
       const back=await visit(w.s,one,width);
       if(back.ins.length||back.loop)bad.push("reset left "+N([back.ins,back.loop]));check(bad)
     });
     const account=entry==="part-create-account",two=["part-car","part-contact","part-sticky"].includes(entry);
     if(!forms&&(account||two||["part-number","part-date","part-choice","part-email","part-question-group"].includes(entry))){
       row(account?"T436.3-10 S0:ACCOUNT-STARTS":two?"T436.3-14 S0:START-TWO-BOXES":"T436.3-16 S0:MOTION-WHOLE-PART","After previous and Wait 1.5 hide the whole part",async(p,one,w)=>{
         await enter(p,one);
         if(account){
           const top=await words(p);
           expect(top,"Starts and Wait before Entrance").toMatch(/Starts.*Wait.*Entrance/);
           expect((await readRow(p)).names).toEqual(["With screen","After previous","At time","On scroll"]);
         }else if(!special)await timing(p);
         else if(await vis(p,"[data-part-timing]").count())await vis(p,"[data-part-timing]").first().click();
         await choose(p,"After previous");await type(p,"1.5");await save(p);await reload(p);await enter(p,one);
         if(!special)await timing(p);
         else if(!account&&await vis(p,"[data-part-timing]").count())await vis(p,"[data-part-timing]").first().click();
         expect(await readRow(p)).toMatchObject({picked:"After previous",value:"1.5"});
         const v=await watch(w,account?{...one,q:one.q.replace(/131$/,"132")}:one,width);
         expect([v.there,v.soon,v.early,v.seen,v.eye],"all extras wait, then first seen 1.8–2.1 s after title").toEqual([true,0,[],1,expect.any(Number)]);
         expect(v.eye!).toBeGreaterThanOrEqual(1.8);expect(v.eye!).toBeLessThanOrEqual(2.1);
       });
     }
     // Release the page when this entry's last test completes, including after a red.
     afterAll(async()=>{if(opened)await opened.then(x=>x.p.context().close(),()=>{}).catch(()=>{})});
   }
 });
}
for(let i=0;i<ALL.length;i+=2)piece(3+i/2,ALL.slice(i,i+2));
piece(33,["part-slider"],"from_to");piece(34,["part-slider"],"radial");piece(35,["part-dropdown"],"search");
piece(36,["part-car"],"dropdown");piece(37,["part-car"],"models");piece(38,["part-car"],"cards");
piece(39,["part-create-account","part-sticky"]);


import { world as saveWorld } from "./helpers/dyn-t226-page";
// Exercise the actual section PATCH. A staged look plan alone is not a Save.
for(const [i,width] of widths.entries())describe("piece "+(46+i),()=>{
 for(const mode of ["refused","offline","stored answer lost","other window","double press","copy and A/B"] as const){
  it("T436.3-12 S0:MOTION-LISTS-DIFFER Save "+mode+" "+width,async()=>{
   const w=await saveWorld(["part-text"]);
   try{
    const one=w.parts.get("part-text")!,p=await openEditor(w.s,one,width);
    await animation(p,one.q);
    const section=new URL(one.edit).pathname.split("/").at(-2)!;
    const stored=()=>JSON.parse((w.s.db as any).prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(section).content_json).components as any[];
    const value=()=>stored().find(n=>n.question_id===one.q);
    const previous=N(value());
    await pickIn(p,"Entrance","Grow");await pickIn(p,"Loop","Zoom");
    const sent:string[]=[];let block=true;
    await p.route("**/*",async route=>{
      const req=route.request(),url=new URL(req.url());
      if(!url.pathname.endsWith("/sections/"+section))return route.fallback();
      const method=req.method();sent.push(method);
      if(block&&mode==="offline"&&["PATCH","GET"].includes(method))return route.abort();
      if(method!=="PATCH")return route.fallback();
      if(block&&mode==="refused")return route.fulfill({status:422,json:{error:"zebra"}});
      if(block&&mode==="stored answer lost"){await route.fetch();return route.abort()}
      return route.fallback();
    });
    const press=async()=>{
      const b=p.locator("#lg-section-save");
      if(mode==="double press")await b.dblclick();else await b.click();
      const all=p.locator("[data-insp-save-all]").filter({visible:true}).first();
      if(await all.waitFor({timeout:1500}).then(()=>true,()=>false))await all.click();
      await quiet(p);await p.waitForTimeout(900);
    };
    if(mode==="other window"){
      const second=await openEditor(w.s,one,width);
      await animation(second,one.q);await pickIn(second,"Entrance","Pop");await save(second);
      const intervening=N(value());expect(intervening).not.toEqual(previous);
      await press();expect(N(value()),"stale Save cannot silently replace Pop").toEqual(intervening);
      expect(await p.locator("body").innerText()).toMatch(/changed|newer|reload|not saved/i);return;
    }
    await press();
    const writes=()=>sent.filter(m=>m==="PATCH").length;
    expect(writes(),"exactly one initial section write").toBe(1);
    if(mode==="refused"||mode==="offline"){
      expect(N(value())).toEqual(previous);
      const status=await p.locator("body").innerText();
      expect(status).toContain(mode==="refused"?"Not saved. Try again.":"Save not confirmed. Try again.");
      expect(status).not.toContain("zebra");
      const draft=await readLists(p);expect([draft.Entrance?.picked,draft.Loop?.picked]).toEqual(["Grow","Zoom"]);
      block=false;const start=sent.length;await press();
      if(mode==="offline")expect(sent.slice(start)[0],"retry reads before writing").toBe("GET");
      expect(writes()).toBe(2);
    }
    if(mode==="stored answer lost"){
      block=false;
      if((await p.locator("body").innerText()).includes("Save not confirmed."))await press();
      expect(writes(),"already stored, never write twice").toBe(1);
      expect(await p.locator("body").innerText()).not.toContain("Save not confirmed.");
    }
    await reload(p);await animation(p,one.q);
    const back=await readLists(p);
    expect([back.Entrance?.picked,back.Loop?.picked]).toEqual(["Grow","Zoom"]);
    if(mode==="copy and A/B"){
      const original=value(),count=stored().length;
      await p.locator('[data-outline-qid="'+one.q+'"] [data-outline-row]').first().click();
      await p.keyboard.press("ControlOrMeta+d");await quiet(p);await save(p);
      expect(stored().length).toBe(count+1);
      const both=stored().filter(x=>x.type===original.type);
      expect(both.some(x=>x.question_id!==one.q&&N(x.look)===N(original.look)&&N(x.props?.dyn?.motion)===N(original.props?.dyn?.motion)),"copy carries both choices").toBe(true);
      const variant=await w.s.send("POST","/funnels/"+one.funnel+"/variants",{});
      const id=variant.public_id??variant.variant.public_id;
      await w.s.pages(id,[section]);
      expect(N(await w.s.send("GET","/variants/"+id))).toContain(section);
      expect(value().look).toEqual(original.look);
      expect(value().props?.dyn?.motion).toEqual(original.props?.dyn?.motion);
    }
   }finally{await w.close()}
  },90000)
 }
});

