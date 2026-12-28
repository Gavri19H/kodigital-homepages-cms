import {describe} from "vitest";
import type {Page} from "playwright";
import {EDITOR,type World} from "./helpers/dyn-t121-world";
import {j,openThemes,quiet,reload,until,save} from "./helpers/dyn-t121-themes";
import {widths,row,check,themes,old,change,sizes,state,box,settle,drawing,saved,line,gone,phone} from "./helpers/dyn-t364-c";

const height=sizes[0], corners=sizes[1], refusal="Not saved. Try again.", lost="Save not confirmed. Try again.";
const marker="UNSAFE_SERVER_WORD".repeat(12);
const value=(w:World)=>w.theme(w.a).button_defaults?.min_height;
const selected=async(p:Page)=>(await box(p,height)).list.inputValue();
function observe(ok:unknown,expected:string,actual:unknown){if(!ok)old(expected,actual);}
const endpoints=(w:World)=>w.writes.map(x=>[x.method,x.path,x.status]);
async function mark(w:World,screen:string){
  const p=w.page;
  await settle(p);
  const words=(await p.locator("body").innerText()).split("\n");
  const notices=words.filter(s=>/saved|confirm|window|again|error|fail|UNSAFE/i.test(s));
  console.log(screen,j({notices,writes:endpoints(w),db:value(w),dialogs:w.asked}));
  observe(!words.join().includes("UNSAFE_SERVER_WORD"),"server text visible",notices);
  if(!/^refused-(unknown|empty|text|broken)$/.test(screen))await state(p,screen);
  return notices.join(" ");
}
type Mode="field"|"unknown"|"empty"|"text"|"broken"|"500"|"offline"|"lost"|"pass";
async function gate(w:World){
  const p=w.page, path="/funnels/"+w.a.public_id+"/theme";
  const log:{mode:Mode;match:string;body:string}[]=[], history:string[]=[];
  const control={mode:"pass" as Mode,blind:false,log,history,beforeWrite:async()=>{}};
  await p.route(u=>u.origin===EDITOR,async r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.method()==="GET"&&u.pathname.includes("/leadgen/")&&/quotes|funnels/.test(u.pathname)&&!u.pathname.includes("preview")){
      history.push("read "+u.pathname);
      if(control.blind)return r.abort();
    }
    if(!u.pathname.endsWith(path)||req.method()!=="PUT")return r.fallback();
    const {mode}=control,body=req.postData()??"",headers=await req.allHeaders();
    log.push({mode,match:headers["if-match"]??"",body});history.push("write "+mode);
    if(mode==="pass"){await control.beforeWrite();return r.fallback();}
    if(mode==="offline"||mode==="lost"||mode==="500")control.blind=true;
    if(mode==="offline")return r.abort();
    const cut=mode==="lost"||mode==="broken";
    const response=mode==="lost"?await w.kit.ask(u.pathname,{method:"PUT",headers,body}):null;
    const words=response?await response.text():mode==="empty"?"":mode==="text"?marker:j({error:marker,
      code:mode==="field"?"validation_error":"unknown",field:"button_defaults.min_height",message:marker});
    await r.fulfill({status:response?.status??(mode==="500"?503:422),body:cut?words.slice(0,1):words,
      headers:{"content-type":"application/json",...(cut?{"x-test-cut":"1","content-length":String(Buffer.byteLength(words))}:{})}});
  });
  return control;
}
async function attempt(w:World,g:Awaited<ReturnType<typeof gate>>,v:string){
  const n=g.log.length;
  await change(w.page,height,v);
  await quiet(w);
  if(g.log.length===n)await save(w);
  check(g.log.length>n,"a theme request after the press",{mode:g.mode,v,log:g.log,history:g.history,requests:w.all.slice(-12),writes:endpoints(w),page:await w.page.locator("body").innerText()});
  await quiet(w);
}
for(const width of widths)describe(width+"px",()=>{
  function path(n:number,task:string,run:(w:World)=>Promise<string>){
    row("T364-save-themes-"+n,task,width,async()=>{
      let saw="";
      await themes(width,async w=>{saw=await run(w)});
      return saw;
    });
  }
  path(1,"refused",async w=>{
    const p=w.page,g=await gate(w);
    for(const mode of ["field","unknown","empty","text","broken"] as const){
      g.mode=mode;
      const v=g.log.length%2?"s":"l";
      await attempt(w,g,v);
      const words=await mark(w,"refused-"+mode);
      observe(words.includes(refusal),"refusal wording",{mode,words});
      observe(!value(w)&&await selected(p)===v,"refused edit stays unsaved",{words,db:value(w),shown:await selected(p)});
    }
    g.mode="pass";await attempt(w,g,"m");
    await reload(w);
    observe(value(w)==="m"&&await selected(p)==="m","normal correction",w.theme(w.a));
    return "five refusals exercised, corrected and reloaded";
  });
  path(2,"lost then Save",async w=>{
    const p=w.page,g=await gate(w);
    for(const mode of ["lost","500","offline"] as const){
      const start=g.history.length;g.mode=mode;g.blind=false;
      const v=mode==="500"?"s":mode==="offline"?"m":"l";
      await attempt(w,g,v);
      const words=await mark(w,"unconfirmed-"+mode);
      observe(words.includes(lost)&&await selected(p)===v,"unconfirmed line and change",{words,v,db:value(w)});
      if(mode==="lost")check(value(w)===v,"stored before answer cut",w.theme(w.a));
      const n=g.history.length;
      g.blind=false;g.mode="pass";
      await save(w);await quiet(w);
      const next=g.history.slice(n);
      const shown=await selected(p),notice=await mark(w,"retry-"+mode);
      console.log("Save again",width,j({mode,first:g.history.slice(start,n),words,next,notice,v,shown,stored:value(w)}));
      observe(next[0]?.startsWith("read")&&next.filter(x=>x.startsWith("write")).length===(mode==="lost"?0:1)&&value(w)===v,
        "read first, write only missing change",{next,db:value(w)});
      observe(!(await gone(line(p,lost))),"unconfirmed line gone",next);
      await reload(w);
      observe(await selected(p)===v&&shown===v,"retried value kept",{v,shown,db:value(w)});
    }
    const before=await selected(p),v=before==="s"?"l":"s";
    g.mode="lost";await attempt(w,g,v);
    g.blind=false;g.mode="unknown";
    await change(p,height,before);await quiet(w);
    if(g.log.at(-1)?.mode!=="unknown")await save(w);
    observe(value(w)===v&&await selected(p)===before,"refused correction preserved",{db:value(w),before,v});
    g.mode="pass";await save(w);await reload(w);
    observe(value(w)===before||(!value(w)&&!before),"correction saved",{before,db:value(w)});
    return "stored cut, 503, disconnection, retries and correction checked";
  });
  path(3,"other window",async w=>{
    const g=await gate(w);
    for(const same of [true,false]){
      const other=await w.window();
      try{
        await openThemes(w,false,other);
        // This tab reads the latest version before writing. Only a change
        // between that read and its PUT exercises the stale If-Match.
        let stored:Promise<void>|undefined;
        g.beforeWrite=()=>stored=(async()=>{
          g.beforeWrite=async()=>{};
          const n=w.writes.length;
          await change(other,same?height:corners,same?"s":"xl");
          await quiet(w,other);
          if(w.writes.length===n)await save({...w,page:other});
          await saved(w,n);
        })();
        await attempt(w,g,same?"l":"m");
        check(stored,"another write while request held",g.history);
        await stored;await quiet(w);
      } finally { await other.close(); }
      const words=await mark(w,same?"same-setting":"different-setting");
      const match=g.log.at(-1)!.match;
      if(match)observe(words.includes("another window")||(!same&&value(w)==="m"),"conflict with If-Match",{words,match});
      else console.log("No If-Match",j({same,words,stored:w.theme(w.a)}));
      if(!same)observe(w.theme(w.a).button_defaults?.radius==="xl","unrelated change kept",w.theme(w.a));
      await reload(w);
    }
    return g.log.some(x=>x.match)?"concurrent edits compared":"NOT HERE: two windows wrote without If-Match";
  });
  path(4,"double press and edit during Save",async w=>{
    const p=w.page,g=await gate(w);
    w.hold.write=path=>path.includes("/theme");
    const press=p.getByRole("button",{name:"Save",exact:true}).filter({visible:true}).first();
    await change(p,height,"l");await quiet(w);
    if(!w.held.length)await press.click();
    const held=await until(p,async()=>w.held.length,n=>n>0,20000);
    check(held,"first answer held",endpoints(w));
    w.hold.write=undefined;
    try{
      await mark(w,"during-save");
      if(await press.isEnabled())await press.click();
      await quiet(w);
      observe(g.log.length===1,"one write while held",g.log);
      if(await (await box(p,height)).list.isEnabled()){
        await change(p,height,"s");await mark(w,"edited-during-save");
      }
    }finally{for(const h of w.held)h.go();}
    await quiet(w);await quiet(w);
    observe(await selected(p)==="s","new edit survives answer",await selected(p));
    await save(w);await reload(w);
    observe(value(w)==="s"&&await selected(p)==="s","latest change saved",w.theme(w.a));
    return "first reply held through second press and edit";
  });
  path(5,"leave unsaved",async w=>{
    const p=w.page,g=await gate(w);
    g.mode="unknown";await attempt(w,g,"l");
    await mark(w,"leaving-unsaved");
    const n=w.asked.length;
    await p.getByText("Screens",{exact:true}).filter({visible:true}).first().click();
    await quiet(w);
    await p.getByText("Look",{exact:true}).filter({visible:true}).first().click();
    await quiet(w);
    const visible=await p.locator("[data-t121=col]").isVisible();
    const kept=visible&&await selected(p)==="l";
    observe(kept||w.asked.length>n,"draft or warning on leaving",{kept,dialogs:w.asked,visible});
    return kept?"unsaved choice survived tab change":"left with refused edit, dialogs "+j(w.asked);
  });
  path(6,"copy and A/B",async w=>{
    await change(w.page,height,63);await saved(w,0);
    const n=w.writes.length;
    await change(w.page,corners,17);await saved(w,n);
    const a=await drawing(w);
    const db=w.kit.database,id=w.sections.start!.public_id;
    const source=db.prepare("SELECT content_json AS c FROM leadgen_sections WHERE public_id=?").get(id) as {c:string};
    const copy=JSON.parse(source.c);
    copy.components.splice(2,0,{...copy.components[1],question_id:"email_copy",question_key:"email_copy",internal_field:"email_copy",props:{label:"Repeat email"}});
    db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(j(copy),id);
    await openThemes(w,true);
    const b=await drawing(w);
    const fields=await w.page.frameLocator(phone).locator(".lg-input:visible").evaluateAll((es:any[])=>es.map(e=>
      [Math.round(e.getBoundingClientRect().height),e.ownerDocument.defaultView.getComputedStyle(e).borderTopLeftRadius]));
    await state(w.page,"version");
    check(w.second&&w.page.url().includes(w.second)&&a.height===63&&a.corner===17&&b.height===63&&b.corner===17&&
      fields.length===2&&fields.every(([h,r])=>h===63&&r==="17px"),"inherited by copy and A/B",{a,b,fields,url:w.page.url()});
    return "copied field and second version inherit exact sizes";
  });
});
