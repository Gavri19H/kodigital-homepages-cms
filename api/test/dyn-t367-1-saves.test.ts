import { describe, it } from "vitest";
import type { Page, Request } from "playwright";
import { startWorld } from "./helpers/dyn-t121-world";
import { openThemes, openAccent, typeExact, closeBox, fold, quiet } from "./helpers/dyn-t121-themes";
import { enter, startWorld as cedar, stored } from "./helpers/dyn-t127-page";
import { namedSteps, look, flip } from "./helpers/dyn-t344-steps";
import { settle } from "./helpers/dyn-t229-pieces";
import { accent, finger, library, showAccent, topSave, typeColour } from "./helpers/dyn-t367-page";
import { covered, failures, Rows, save, widths, type Width } from "./helpers/dyn-t367-rows";

type Place = "theme"|"themes"|"tpl";
const other="#774422";
async function bench(place:Place,width:Width,buttons=false) {
  if(place==="theme") {
    const w=await library(width), p=w.page;
    return {w,p,variant:w.mainA,kit:w.kit,
      change:async(value=accent)=>typeColour(p,value),
      read:async()=>String((await w.kit.send("GET","/themes/"+w.themeId)).item.roles.accent).toUpperCase(),
      draft:async()=> (await (await showAccent(p)).inputValue()).toUpperCase(),
      reload:()=>w.open(), target:accent, rival:other,
      second:async()=>{
        const q=await w.window();
        await w.open(q); await typeColour(q,other);
        await topSave(q).press("Enter"); await quiet(w,q);
      }};
  }
  if(place==="themes") {
    const w=await startWorld(width),p=w.page;
    const open=async(q:Page)=>{await openThemes(w,false,q); if(buttons) await fold(q,"buttons");};
    const change=async(value=accent,q=p)=>{
      await openAccent(q); await typeExact(q,value); await closeBox(q);
      if(buttons) await fold(q,"buttons");
    };
    await open(p);
    return {w,p,variant:w.mainA,kit:w.kit,change,
      read:async()=>String(w.theme(w.a).palette?.accent).toUpperCase(),
      draft:async()=>{
        const row=p.locator("[data-theme-role=accent]");
        await row.evaluate((e:any)=>{ for(let a=e.parentElement;a;a=a.parentElement) if(a.tagName==="DETAILS") a.open=true; });
        await row.locator("summary").first().click();
        const input=p.locator('[data-theme-role=accent] .lg-pick-menu input:not([type=color]):visible').first();
        const value=await input.inputValue({timeout:1800});
        await closeBox(p); return value.toUpperCase();
      },
      reload:()=>open(p),target:accent,rival:other,
      second:async()=>{
        const q=await w.window(); await open(q); await change(other,q);
        await topSave(q).press("Enter"); await quiet(w,q);
      }};
  }
  const w=await cedar(width),p=w.page;
  await enter(w); await namedSteps(w,true); await enter(w);
  // Named steps have their own switch, on when absent (progress-panel.ts).
  const read=async()=>String(stored(w)["progress.show_step_names"] ?? true);
  return {w,p,variant:w.variant,kit:w.kit,change:async()=>flip(w,0),read,
    draft:async()=> (await look(w)).on===0?"false":"true",reload:()=>enter(w),target:"false",rival:"true",
    second:async()=>{
      // Independent client changes the frame after the first editor read it.
      const frame=JSON.parse(JSON.stringify(w.row().frame));
      frame.progress={...frame.progress,show_step_names:true,thickness:"s"};
      await w.kit.send("PUT","/funnels/"+w.funnel+"/frame",{frame_config_json:frame});
    }};
}
function writing(req:Request) {
  return /POST|PUT|PATCH|DELETE/.test(req.method()) && /\/api\//.test(req.url()) &&
    !/preview|checks?|validate|compare|\/plan\b/.test(req.url()) && !/"dry_run":\s*true/.test(req.postData()??"");
}
async function run(place:Place,width:Width,way:number,buttons=false,offline=false) {
  const b=await bench(place,width,buttons),{p,w}=b,r=new Rows();
  try {
    const initial=await b.read();
    const saveButton=topSave(p);
    const sent:string[]=[],order:string[]=[];
    let broken=offline,pending=0;
    const done=(req:Request)=>{if(writing(req)) pending--;};
    p.on("request",req=>{
      if(writing(req)) { sent.push(req.url()); order.push("write"); pending++; }
      else if(req.method()==="GET" && /\/api\//.test(req.url())) order.push("read");
    });
    p.on("requestfinished",done); p.on("requestfailed",done);
    const idle=async()=>{
      await settle(p);
      for(let i=0,still=0;i<60 && still<3;i++) {
        const n=order.length; await p.waitForTimeout(80);
        still=pending===0 && order.length===n?still+1:0;
      }
    };
    const expectStored=async(value:string,pressed:string)=>{
      const seen=await b.read();
      r.check(pressed,seen,"stored "+value,seen===value);
    };
    const expectDraft=async()=>{
      const seen=await b.draft();
      r.check("read edited field",seen,b.target,seen===b.target);
    };
    if(way===5) {
      await b.change();
      await settle(p);
      if(place==="themes" && sent.length) {
        await idle(); await expectStored(b.target,"autosaved before leaving");
        await b.reload(); await expectDraft(); return;
      }
      const dialogs:string[]=[];
      p.removeAllListeners("dialog");
      p.on("dialog",d=>{dialogs.push(d.type());void d.dismiss();});
      await p.reload({timeout:3000}).catch(()=>{});
      r.check("leave before Save",dialogs,"warning before losing work",dialogs.includes("beforeunload"));
      await expectDraft(); await expectStored(initial,"stay");
      return;
    }
    if(way===3) {
      await b.second(); await expectStored(b.rival,"save in second window");
    }
    let firstRetry=()=>{};
    if(way===1 || way===2) {
      let first=true; firstRetry=()=>{first=false;};
      await p.route("**/*",async route=>{
        const req=route.request();
        if(broken && /\/api\//.test(req.url())) return route.abort("connectionreset");
        if(!writing(req)||!first) return route.fallback();
        first=false;
        if(way===1) return route.fulfill({status:400,json:{error:"zebra_internal",message:"Zebra database failure"}});
        const response=await b.kit.ask(new URL(req.url()).pathname+new URL(req.url()).search,
          {method:req.method(),headers:req.headers(),body:req.postData()});
        if(!response.ok) throw Error("lost reply fixture failed "+response.status);
        return route.abort("connectionreset");
      });
    }
    await b.change();
    await settle(p);
    // The rail commits the edit itself. A manual Save after a refused
    // autosave would already be the retry.
    if(place==="themes" && (way===1 || way===2) && !offline) {
      if(!sent.length) await p.waitForRequest(writing,{timeout:3000});
    } else if(way===0) await finger(p,saveButton,r);
    else if(way===4) await saveButton.evaluate((e:any)=>{e.click();e.click();});
    else await saveButton.press("Enter",{timeout:3000});
    await idle();
    const body=()=>p.locator("body").innerText();
    if(way===1 || offline) {
      const line=offline?"Save not confirmed. Try again.":"Not saved. Try again.";
      const text=await body();
      r.check("Save",text.slice(0,190),line+" without server detail",text.includes(line)&&!/zebra/i.test(text));
      await expectStored(initial,"unsuccessful Save"); await expectDraft();
      broken=false; firstRetry(); order.length=0;
      await saveButton.press("Enter",{timeout:2500}); await idle();
      if(offline) r.check("retry offline",order,"read before write",order[0]==="read" && order.includes("write"));
    } else if(way===2) {
      await expectStored(b.target,"answer lost after store");
      if(await saveButton.isEnabled()) {await saveButton.press("Enter");await idle();}
      r.check("retry after lost reply",sent,"one write and no stale warning",sent.length===1 && !/Save not confirmed|Not saved/.test(await body()));
    } else if(way===3) {
      await expectStored(b.rival,"stale Save");
      if(place==="tpl") r.check("stale Save",stored(w as Awaited<ReturnType<typeof cedar>>),"other thickness preserved",stored(w as Awaited<ReturnType<typeof cedar>>)["progress.thickness"]==="s");
      await expectDraft();
      return;
    } else r.check("Save "+way,sent,"one write",sent.length===1);
    await expectStored(b.target,"Save");
    await b.reload(); await expectDraft();
    if(way===6) {
      const fork=await b.kit.send("POST","/variants/"+b.variant+"/fork",{arm:{start:true,share_bp:0}});
      r.check("fork saved version",fork.public_id,"independent copy",!!fork.public_id && fork.public_id!==b.variant);
      const db=b.kit.database;
      const frame=(id:string)=>db.prepare("SELECT frame_overrides_json AS data FROM leadgen_funnel_variants WHERE public_id=?").get(id) as {data:string};
      const a=frame(b.variant),copy=frame(fork.public_id);
      r.check("inspect A/B copy",copy,"same saved overrides",!!copy && copy.data===a.data);
      const destination=new URL(p.url());
      destination.searchParams.set("variant",fork.public_id);
      await p.goto(destination.href);
      await settle(p); await expectDraft();
    }
  } finally {await w.close();}
  r.finish();
}
for(const [i,place] of (["theme","themes","tpl"] as const).entries()) for(const width of widths)
  describe("piece "+(6+i*2+Number(width===1280))+" "+place,()=>{
    const id=place==="theme"?save:place==="themes"?covered:"T367-save-tpl";
    it(id+" "+width+" Save and reopen",()=>run(place,width,0),60000);
    if(place==="themes") it(covered+" "+width+" Buttons",()=>run(place,width,0,true),60000);
    for(const [index,label] of failures.entries())
      it("T367-save-"+place+"-"+(index+1)+" "+width+" "+label,()=>run(place,width,index+1),65000);
    it("T367-save-"+place+"-2 "+width+" offline including next read",()=>run(place,width,2,false,true),65000);
  });
