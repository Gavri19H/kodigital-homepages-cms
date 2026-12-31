import { describe, it } from "vitest";
import { type Locator, type Page } from "playwright";
import { board, col, design, longScreen, open, report, settle, thing, toTab, visit, visible, type Visit } from "./helpers/dyn-t449-board";
import { button } from "./helpers/t39-stage";

const widths=[390,1280];
const one=async(width:number,action:string,work:(v:Visit,errors:string[])=>Promise<void>,tab="Pages")=>
  report(action,async errors=>{const v=await visit(width,tab);try{await work(v,errors);}finally{await v.close();}});
const idle=async(p:Page)=>{
  await p.waitForLoadState("networkidle",{timeout:1500}).catch(()=>{});
  await settle(p);
};
async function reload(v:Visit, tab="Pages"){
  await v.p.goto(v.url);
  await visible(v.p,board+" [data-funnel-col]").first().waitFor({timeout:8000});
  await toTab(v.p,tab);
}
async function double(save:Locator){
  await save.evaluate((e:any)=>{e.click();e.click();});
}
const text=async(p:Page)=>(await p.locator("body").innerText()).replace(/\s+/g," ");
const plain=async(p:Page,errors:string[],want:RegExp)=>{
  const line=await text(p);
  if(!want.test(line)||/zebra|Validation failed|Failed to fetch|HTTP [45]\d\d/i.test(line))
    errors.push("expected "+want+", got "+line.slice(-220));
};
const faults=["refused","stored answer lost","offline","other window","twice"] as const;
type Fault=typeof faults[number];

// T39's real in-memory admin router. Drop the reply only after the real write.
async function fault(v:Visit,path:string,mode:Fault,reason?:Record<string,string>){
  const writes:number[]=[], events:string[]=[], tags:string[]=[];
  let online=mode!=="offline",first=true;
  await v.p.route("**/*",async route=>{
    const r=route.request(),url=new URL(r.url()),method=r.method();
    const write=url.pathname.endsWith(path)&&["PATCH","PUT"].includes(method);
    if(!write){
      if(method==="GET"&&url.pathname.includes("/quotes/"+v.id)){
        events.push("read");
        if(!online)return route.abort();
      }
      return route.fallback();
    }
    events.push("save");
    tags.push(r.headers()["if-match"]??"");
    const initial=first;first=false;
    if(!online){writes.push(0);return route.abort();}
    if(initial&&mode==="refused"){
      writes.push(400);
      return route.fulfill({status:400,json:{error:reason?"Validation failed":"zebra",fields:reason}});
    }
    const res=await v.s.ask(url.pathname+url.search,{method,headers:r.headers(),body:r.postData()});
    writes.push(res.status);
    if(initial&&mode==="stored answer lost")return route.abort();
    await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
  });
  return {writes,tags,events,reconnect(){online=true;}};
}
const retries=async(p:Page,save:Locator,mode:Fault,log:Awaited<ReturnType<typeof fault>>,errors:string[])=>{
  if(mode==="other window"){
    if(![409,412].includes(log.writes[0]??0))errors.push("expected stale refusal, got "+log.writes);
    await plain(p,errors,/another window|changed.*reload|reload.*changed/i);
    return;
  }
  if(mode==="offline")await plain(p,errors,/Save not confirmed\. Try again\./i);
  if(mode==="stored answer lost"||mode==="offline"||mode==="refused"){
    log.reconnect();
    const from=log.events.length;
    if(await save.isVisible()&&await save.isEnabled()){await save.click();await idle(p);}
    if(mode==="offline"&&log.events[from]!=="read")errors.push("retry expected read first, got "+log.events.slice(from));
  }
  const expected=mode==="refused"||mode==="offline"?2:1;
  if(log.writes.length!==expected||log.writes.filter(x=>x>=200&&x<300).length!==1)errors.push("expected one commit in "+expected+" attempts, got "+log.writes);
  if(/Save not confirmed|Not saved\. Try again/i.test(await text(p)))errors.push("stale refusal after retry");
};

describe("piece 4",()=>{
  for(const width of widths)for(const mode of faults)for(const key of ["activity","verticals"] as const){
    it("T449.1-1 P07:R6A-29 "+key+" "+mode+" "+width,()=>one(width,"Name → "+key+" → Save "+mode+", expected local reason and safe retry",async(v,errors)=>{
      const {p,s,id}=v;
      const group=visible(p,'[data-insp-control="fn-board/name/'+key+'"]');
      const activity=key==="activity",reason=activity?"Choose another activity.":"Pick at least one vertical.";
      const path="/quotes/"+id+"/header";
      const log=await fault(v,path,mode,{[key]:reason});
      const read=()=>s.db.prepare("SELECT activity, verticals_json FROM leadgen_quotes WHERE public_id=?").get(id) as {activity:string;verticals_json:string};
      const before=read();
      if(activity){
        await group.locator("select").selectOption({label:"+ New activity"});
        const input=group.locator("input:visible").first();
        await input.fill("Walkers");await input.press("Tab");
      }else{
        const choice=group.locator("label:visible").filter({hasText:/Travel/}).first();
        await choice.click();
      }
      if(mode==="other window"){
        await s.send("PATCH","/dyn/r6-p15"+path,{previous:activity?{activity:"Insurance"}:{verticals_json:["Home","Travel"]},changes:activity?{activity:"Readers"}:{verticals_json:["Travel"]}});
      }
      const save=visible(p,"#lg-variant-save");
      if(mode==="twice")await double(save);else await save.click();
      await idle(p);
      if(mode==="refused"){
        const shown=await group.innerText();
        if(!shown.includes(reason)||JSON.stringify(read())!==JSON.stringify(before))errors.push("field shows "+shown.slice(-100)+" expected "+reason+" and no write");
        if(activity&&await group.locator("input:visible").first().inputValue()!=="Walkers")errors.push("typed value lost");
        errors.push(...await design(p,'[data-insp-entry="fn-board"]',"name-"+key,false));
      }
      await retries(p,save,mode,log,errors);
      await reload(v,"Name");
      const row=read();
      if(activity?row.activity!==(mode==="other window"?"Readers":"Walkers"):
        mode==="other window"?row.verticals_json!=='["Travel"]':row.verticals_json===before.verticals_json)errors.push("reloaded "+JSON.stringify(row));
    },"Name"),120_000);
  }
});

type Kind="ab"|"ruled";
async function editor(v:Visit,kind:Kind){
  const chip=visible(v.p,"[data-shared-col] [data-sec-chip]").first();
  if(v.width===390)await chip.locator(".lg-sc-name").first().tap();else await chip.hover();
  await chip.getByRole("button",{name:"Section options"}).click();
  await visible(v.p,"[role=menuitem]").filter({hasText:kind==="ab"?"A/B this slot":"Slot rule"}).click();
  const root="[data-shared-"+kind+"-dialog]";
  const dialog=visible(v.p,root);
  await dialog.waitFor();
  return {root,dialog,save:dialog.locator("[data-shared-"+kind+"-save]")};
}
for(const kind of ["ab","ruled"] as const)describe(kind==="ab"?"piece 5":"piece 6",()=>{
  for(const width of widths)for(const mode of faults){
    it("T449.2-12 S0:BOARD-MENUS-SHARED "+kind+" "+mode+" "+width,()=>one(width,"Shared Welcome → "+kind+" → Save "+mode+", expected one tagged change or plain refusal",async(v,errors)=>{
      const {p,s,id,ids}=v,path="/quotes/"+id+"/shared-page";
      const log=await fault(v,path,mode);
      const read=async()=>JSON.stringify((await s.send("GET",path)).shared_page);
      const before=await read();
      const {root,dialog,save}=await editor(v,kind);
      const target=kind==="ab"?"[data-ab-arm-section]":"[data-ruled-section]";
      const set=dialog.locator(target).last();
      await set.selectOption(ids[4]!);
      if(kind==="ruled")await dialog.locator("[data-ruled-value]").fill("NY");
      if(mode==="twice")errors.push(...await design(p,root,"shared-"+kind));
      if(mode==="other window")await s.send("PUT",path,{slots:[{kind:"fixed",section_id:ids[2]}]});
      if(mode==="twice")await double(save);else await save.click();
      await idle(p);
      if(mode==="refused"||mode==="offline"){
        if(mode==="refused")await plain(p,errors,/Not saved\. Try again\./i);
        if(await read()!==before||!await set.isVisible()||await set.inputValue()!==ids[4])errors.push("draft lost or storage changed");
      }
      if(!log.tags[0])errors.push("missing If-Match");
      await retries(p,save,mode,log,errors);
      const stored=await read();
      if(mode==="other window"){
        if(!stored.includes(ids[2]!)||stored.includes(ids[4]!))errors.push("overwrote concurrent change");
        return;
      }
      if(!stored.includes(ids[4]!)||!stored.includes(ids[0]!))errors.push("stored slot missing Welcome or Spare");
      await reload(v);
      const pencil=visible(p,"[data-shared-col] [data-chip-edit]").first();
      await visible(p,"[data-shared-col] [data-sec-chip]").first().hover();
      await pencil.click();
      const menu=visible(p,".lg-section-list-menu");
      const choices=await menu.innerText();
      if(!choices.includes("Welcome")||!choices.includes("Spare"))errors.push("pencil offers "+choices);
      if(mode==="twice")errors.push(...await design(p,".lg-section-list-menu","pencil-"+kind));
      await p.keyboard.press("Escape");
      const again=(await editor(v,kind)).dialog;
      if(await again.locator(target).last().inputValue()!==ids[4])errors.push("Spare missing on reload");
      if(kind==="ab"){
        const bp=await again.locator("[data-ab-arm-pct]").evaluateAll((els:any[])=>els.map(e=>Number(e.value)));
        if(bp.join("/")!=="50/50")errors.push("split "+bp);
      }else if(await again.locator("[data-ruled-value]").inputValue()!=="NY"||await again.locator("[data-ruled-default]").inputValue()!==ids[0])errors.push("NY rule or default lost");
    }),120_000);
  }
});

describe("piece 7",()=>{
  for(const width of widths){
    const key="T449.1-2 order:11 ";
    const names=(p:Page)=>visible(col(p,"East"),".lg-sc-name").allInnerTexts();
    const undo=async(p:Page)=>{
      await button(p,/^Undo( screen change)?$/i).click();await idle(p);
    };
    for(const action of ["Duplicate","Rename","Drag"] as const)it(key+action+" and Undo "+width,()=>one(width,"Screens → "+action+" Details → Undo, expected restored screen order and contents",async(v,errors)=>{
      const {p}=v,initial=await names(p);
      const west=await col(p,"West").locator(".lg-sc-name").allInnerTexts();
      if(action==="Drag"){
        await thing(p,"own").chip.dragTo(thing(p,"own",longScreen).chip);
      }else{
        await open(v,"own","pointer");
        const menu=visible(p,'[data-board-menu="funnel-chip"]');
        const item=menu.getByRole("menuitem",{name:new RegExp("^"+action+"( screen)?$","i")});
        if(await item.count()!==1)throw new Error("expected "+action+" on Details menu, found "+(await menu.innerText()));
        errors.push(...await design(p,'[data-board-menu="funnel-chip"]',"screen-"+action));
        await item.click();
        if(action==="Rename"){
          const input=visible(p,'[role=dialog] input[type=text],[data-sec-chip] input,[role=dialog] input:not([type])').first();
          await input.fill("Updated details");await input.press("Enter");
        }
      }
      await idle(p);
      const changed=await names(p);
      if(action==="Drag"?changed.join()!==[longScreen,"Details"].join():
         action==="Rename"?changed.join()!==["Updated details",longScreen].join():
         changed.length!==initial.length+1||!changed.includes("Details")||!changed.includes(longScreen))errors.push(action+" gave "+changed);
      if(action==="Duplicate"){
        const ids=await visible(col(p,"East"),"[data-sec-chip]").evaluateAll((els:any[])=>els.map(e=>String(e.dataset.sectionPublicId)));
        const copy=ids.find(x=>!v.ids.includes(x));
        const read=(id:string)=>(v.s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(id) as {content_json:string}|undefined)?.content_json;
        if(!copy||read(copy)!==read(v.ids[1]!))errors.push("expected independent copy with same parts");
      }
      await undo(p);
      if((await names(p)).join()!==initial.join())errors.push("Undo gave "+await names(p));
      await reload(v);
      if((await names(p)).join()!==initial.join()||(await col(p,"West").locator(".lg-sc-name").allInnerTexts()).join()!==west.join())errors.push("order changed after reload");
    }),120_000);
    for(const label of ["Use inherited","Use global default"])it("T449.2-13 S0:TEMPLATE-INHERIT-IN-MENU "+label+" "+width,()=>one(width,"West ⋯ → Template → "+label+", expected one picker with both defaults and saved templates",async(v,errors)=>{
      const {p}=v;
      const show=async()=>{
        await col(p,"West").locator("[data-funnel-kebab]").click();
        await visible(p,'[data-board-menu="funnel"] [data-menu-action="template"]').click();
        await idle(p);
      };
      await show();
      const options=visible(p,'button,a,[role=menuitem],[role=menuitemradio],option,[role=option]');
      for(const name of ["Use inherited","Use global default"]){
        const count=await options.filter({hasText:new RegExp("^\\s*"+name+"\\s*$","i")}).count();
        if(count!==1)errors.push(name+" × "+count+" expected once");
      }
      const entry=options.filter({hasText:new RegExp("^\\s*"+label+"\\s*$","i")});
      if(await entry.count()!==1)return;
      const parent=entry.locator('xpath=ancestor::*[@role="menu" or @role="dialog" or @role="listbox"][1]');
      await parent.evaluate((e:any)=>e.setAttribute("data-t449-picker",""));
      errors.push(...await design(p,"[data-t449-picker]","template-"+label.replaceAll(" ","-")));
      if(!(await parent.innerText()).includes("Very long template"))errors.push("saved template missing");
      await entry.click();await idle(p);await reload(v);await show();
      if(!await entry.evaluate((e:any)=>e.matches('[aria-checked=true],[aria-selected=true],[aria-current=true],.selected,.is-selected')||/✓/.test(e.innerText)))errors.push("no selection after reload");
      await p.keyboard.press("Escape");
      await visible(p,".lg-qtabs .lg-qgroup").filter({hasText:/^\s*Look\s*$/}).click();
      const old=visible(p,'[role=tab][data-tab]').filter({hasText:/^\s*Templates\s*$/});
      if(await old.count()){
        await old.click();await idle(p);
        if(await visible(p,"button,[role=menuitem]").filter({hasText:/^(Apply to funnel|Use inherited|Use global default)$/i}).count())errors.push("second funnel assignment in Templates");
      }
    }),120_000);
  }
});
