import { describe, it } from "vitest";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { cases as c, scenario } from "./helpers/dyn-t423-cases";
import type { Obj } from "./helpers/t41-stage";

const tiles = ["picture","picture","highlight","iconlist","line-chart","scale","reviews"];
function blank(n:number,props:Obj) {
  const values: Record<number,unknown> = {
    18:props.number,
    19:[props.text,...(props.dyn?.icon_list?.items??[]).flatMap((item:Obj)=>[item.title,item.line,item.icon])].filter(Boolean),
    20:[props.start,props.end].filter(x=>x!=null),
    21:props.start,
    22:props.reviews?.filter((r:Obj)=>r.text||r.stars!=null||r.name||r.avatar),
  };
  const x=values[n];
  if(x!=null && x!=="" && (!Array.isArray(x)||x.length))
    throw Error("Add "+tiles[n-16]+" untouched → "+JSON.stringify(x).slice(0,220)+" expected no authored values");
}
describe("piece 11",()=>{
  for(const n of [18,19,20,21,22]) it(c[n]+" new tile defaults",()=>{
    const tile=ADD_PART_TYPES["part-"+tiles[n-16]];
    if(!tile)throw Error("Add → missing "+tiles[n-16]+" tile");
    blank(n,tile.defaultProps??{});
  });
});

import { world, openEditor, panel, phone, quiet, reload, type Ed, type World, type One } from "./helpers/dyn-t226-page";
import { stored, save } from "./helpers/t41-stage";
import { judge, picture } from "./helpers/cms-design";
import { settle } from "./helpers/dyn-t200-pieces";
import type { RecordCase } from "./helpers/dyn-t423-cases";

const key=(n:number)=>"part-"+tiles[n-16];
const idOf=(one:One)=>new URL(one.edit).pathname.split("/").slice(-2)[0]!;
const row=(q:string)=>'[data-outline-qid="'+q+'"] > [data-outline-row]';
const button="#lg-section-save";
const rows=[16,17,18,19,20,21,22];
const details=(e:unknown)=>String(e).replace(/\s+/g," ").slice(0,200);
function need(ok:unknown,saw:unknown,expected:string):asserts ok {
  if(!ok)throw Error("saw "+JSON.stringify(saw)?.slice(0,250)+" expected "+expected);
}
// T118 findTile / pressTile, using T88's catalogue keys to disambiguate the
// second Picture. Always enter through the group, never through Recent.
async function insert(p:Ed,n:number) {
  await p.locator('[data-rail-tab="layers"]').click();
  await p.locator("[data-outline-current-section]").first().click();
  const before=await ids(p);
  await p.locator('[data-rail-tab="add"]').click();
  const selector='[data-part-id="'+key(n)+'"]';
  const group=p.locator("[data-part-group]").filter({has:p.locator(selector)}).filter({visible:true}).first();
  const tile=group.locator(selector).first();
  if(!await tile.isVisible())await group.locator("summary").first().click();
  await tile.click();
  const inspector=p.locator('[data-insp-entry="'+key(n)+'"]:visible').first();
  await inspector.waitFor();
  if(n===17){
    const show=inspector.locator('[data-insp-control="part-picture/content/show"]');
    const list=show.locator("select:visible");
    if(await list.count())await list.selectOption({label:"Moving picture"});
    else await show.getByRole("button",{name:"Moving picture",exact:true}).click();
  }
  await quiet(p);
  await p.locator('[data-rail-tab="layers"]').click();
  const now=await ids(p), added=now.filter(x=>!before.includes(x));
  need(added.length===1,{before,now},"one new "+key(n));
  return added[0]!;
}
function ids(p:Ed){
  return p.locator("[data-outline-qid]").evaluateAll((els:any[])=>els.map(e=>String(e.dataset.outlineQid)).filter(Boolean));
}
async function duplicate(p:Ed,q:string) {
  await p.locator(row(q)).click();
  const before=await ids(p);
  await p.locator('summary[aria-label="Part actions"]:visible').click();
  await p.locator('[data-outline-act="duplicate"]:visible').click();
  await quiet(p);
  const extra=(await ids(p)).filter(x=>!before.includes(x));
  need(extra.length===1,extra,"one duplicate");
  return extra[0]!;
}
const components=(w:World,one:One):Obj[]=>stored(w.s,idOf(one)).components;
const root='#lg-funnel-root[data-lg-ready="1"]';
const selector=(id:string)=>'[data-question-id="'+id+'"],[data-lg-dyn-id="'+id+'"]';
async function publicPage(w:World,one:One,width:number){
  const v=await w.s.open(width,844);
  await v.goto("https://one.test/lg/"+one.slug);
  await v.locator(root).waitFor({state:"attached"});
  await v.evaluate("document.fonts.ready.then(()=>true)");
  return v;
}

async function copies(w:World,one:One,ids:string[]) {
  const db=w.s.db;
  const variant=db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE f.public_id=? ORDER BY v.id LIMIT 1").get(one.funnel) as Obj;
  const fork=await w.s.send("POST","/variants/"+variant.public_id+"/fork",{arm:{start:true,share_bp:0}});
  const sections=db.prepare("SELECT s.content_json FROM leadgen_funnel_page_slots a JOIN leadgen_funnel_pages p ON p.id=a.page_id JOIN leadgen_funnel_variants v ON v.id=p.variant_id JOIN leadgen_sections s ON s.id=a.section_id WHERE v.public_id=?").all(fork.public_id) as Obj[];
  const now=components(w,one);
  const same=sections.some(x=>JSON.stringify(JSON.parse(x.content_json).components)===JSON.stringify(now));
  need(same && ids.every(id=>now.some(x=>x.question_id===id)),[sections.length,ids],"same stored parts in A/B version");
}
async function design(p:Ed,n:number){
  await picture(p,"t423-"+n);
  const regions=[{root:panel,tabsAt:panel+" [data-insp-tab-btn]",tabs:["Content","Style","Animation","Show when"],panelSpacing:true},
    {root:".studio-cell-library",content:"[data-outline-words]"},{root:".studio-cell-canvas",content:phone}];
  const faults=(await Promise.all(regions.map(r=>judge(p,r)))).flat();
  need(!faults.length,faults,"shared panel, Layers and canvas design");
}
type Added={n:number;q:string;copy?:string};
async function populate(w:World,one:One,p:Ed,ns:number[],record:RecordCase,measure:boolean){
  const made:Added[]=[];
  for(const n of ns){
    await record(c[n]!, "Add "+key(n),async()=>{
      const q=await insert(p,n);
      made.push({n,q});
      const target=p.frameLocator(phone).locator(selector(q)).first();
      if(n<=17)need(await target.isVisible(),q,"selectable Picture target in editor");
    });
    const added=made.find(a=>a.n===n);
    if(!added)continue;
    if(measure){
      if(n===16)await record(c[15]!,"Section → Add → Picture",async()=>{
        const order=await ids(p),next=components(w,one).find(x=>x.type==="ContinueButton")!;
        need(order.indexOf(next.question_id)===order.indexOf(added.q)+1,order,"Picture directly before Continue");
      });
      await record(c[n]+" Design","selected "+key(n),()=>design(p,n));
      await record(c[n]!,"⋯ → Duplicate",async()=>{added.copy=await duplicate(p,added.q);});
    }
  }
  return made;
}

async function saved(w:World,one:One,p:Ed,width:number,made:Added[],record:RecordCase) {
  await save(p);
  await reload(p);
  const now=components(w,one);
  const v=await publicPage(w,one,width);
  try {
    for(const {n,q,copy} of made){
      const parts=[q,copy].filter((x):x is string=>!!x);
      await record(c[n]!,"Save, reload, inspect original and copy",async()=>{
        const source=now.find(x=>x.question_id===q);
        for(const id of parts){
          const el=now.find(x=>x.question_id===id);
          need(el&&source&&await p.locator(row(id)).count(),id,"part retained after reload");
          need(JSON.stringify(source.props)===JSON.stringify(el.props),el.props,"copy with identical properties");
          if(n===17)need(JSON.stringify(el.props).includes("moving"),el.props,"Moving picture retained");
          if(n>=18)blank(n,el.props??{});
        }
      });
      await record(c[n]!,"open visitor page after Save",async()=>{
        for(const id of parts){
          const paint=await v.locator(selector(id)).evaluateAll((els:any[])=>els.filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().height>0)
            .map(e=>[e.outerHTML.slice(0,125),e.innerText,e.querySelectorAll("img,video,svg,canvas,[data-placeholder]").length]));
          if(n===16||n===17||n===19||n===22)need(!paint.length,paint,"no visitor placeholder, sample list or empty review");
          else need(!paint.some(([,t,k])=>/\d/.test(String(t))||k),paint,"no invented number or chart");
        }
      });
    }
    if(made.some(x=>x.n===16))await record(c[15]!,"reload and view saved Picture placement",async()=>{
      const q=made.find(x=>x.n===16)!.q;
      need(now.findIndex(x=>x.question_id===q)<now.findIndex(x=>x.type==="ContinueButton"),now.map(x=>x.type),"Picture before Continue");
    });
  } finally {await v.close();}
  let forkError="";
  try{await copies(w,one,made.flatMap(x=>[x.q,x.copy!]))}catch(e){forkError=details(e);}
  for(const a of made)await record(c[a.n]!,"fork A/B",async()=>need(!forkError,forkError,"blank originals and copies in fork"));
}

for(const [i,width] of [390,1280].entries()){
  for(const [j,ns] of [[16,17],[18,19,22],[20,21]].entries())describe("piece "+(32+i*3+j),()=>{
    const tests=ns.flatMap(n=>[c[n]!,c[n]+" Design"]);
    if(ns.includes(16))tests.push(c[15]!);
    scenario(width,tests,async record=>{
      const w=await world(["part-text",...new Set(ns.map(key))]);
      try{
        const one=w.parts.get("part-text")!,p=await openEditor(w.s,one,width);
        for(const n of ns)await record(c[n]!,"older authored "+key(n),async()=>{
          const old=w.parts.get(key(n))!,v=await publicPage(w,old,width);
          try{
            const target=v.locator(selector(old.q)).first();
            await target.waitFor();
            const text=await target.innerText();
            const phrase:Record<number,string>={18:"150",19:"First benefit",22:"The steps were clear."};
            need(phrase[n]?text.includes(phrase[n]!):!!await target.locator("svg,img,video,canvas").count(),text,"older authored data drawn");
          }finally{await v.close();}
        });
        const made=await populate(w,one,p,ns,record,true);
        await saved(w,one,p,width,made,record);
      }finally{await w.close();}
    });
  });
}

// T118 saveFault. A real handler commits the lost response. The offline
// branch loses both the write and the confirming read, until Save is pressed.
const failures=["refusal","offline","committed","other window","double press"] as const;
for(const [i,width] of [390,1280].entries())for(const [j,fault] of failures.entries()){
  describe("piece "+(38+i*failures.length+j),()=>{
    const label=(n:number)=>c[n]+" "+fault;
    scenario(width,[15,...rows].map(label),async record=>{
      const w=await world(["part-text"]);
      try {
        const one=w.parts.get("part-text")!,id=idOf(one),p=await openEditor(w.s,one,width);
        const path="/api/admin/leadgen/sections/"+id;
        const before=JSON.stringify(components(w,one));
        const made=await populate(w,one,p,rows,(name,press,fn)=>record(name+" "+fault,press,fn),false);
        const log:string[]=[], errors:string[]=[];
        let retry=false, committed=0;
        await p.route(url=>url.pathname===path,async route=>{
          const req=route.request(),method=req.method();
          log.push(method);
          if(!retry&&fault==="offline")return route.abort("failed");
          if(method!=="PATCH"||retry)return route.fallback();
          if(fault==="refusal")return route.fulfill({status:422,json:{error:"T423_PRIVATE_ERROR"}});
          if(fault==="committed"){
            const response=await w.s.ask(path,{method,headers:req.headers(),body:req.postData()});
            committed=response.status;
            return route.abort("failed").catch(()=>{});
          }
          return route.fallback();
        });
        if(fault==="other window"){
          const other=await openEditor(w.s,one,width);
          await other.locator("#lg-section-name").fill("Another window saved");
          await save(other); await other.close();
        }
        const click=p.locator(button);
        if(fault==="double press")await click.evaluate((e:any)=>{e.click();e.click();});
        else await click.click();
        const message=async()=>p.locator("body").innerText();
        const expected=fault==="refusal"?"Not saved. Try again.":"Save not confirmed. Try again.";
        if(fault==="offline"||fault==="refusal"){
          await p.getByText(expected,{exact:false}).first().waitFor().catch(()=>errors.push("expected "+expected));
          await quiet(p);
          const seen=await message();
          if(!seen.includes(expected)||seen.includes("T423_PRIVATE_ERROR"))errors.push("expected only "+expected);
          if(JSON.stringify(components(w,one))!==before)errors.push("refused write persisted");
          const draft=await ids(p);
          if(made.some(a=>!draft.includes(a.q)))errors.push("draft lost");
          const at=log.length;
          retry=true;
          await save(p);
          if(fault==="offline" && (log.slice(at)[0]!=="GET"||!log.slice(0,at).includes("GET")))errors.push("expected read on failure and before retry");
        } else {
          await quiet(p);
          if(fault==="committed"){
            await p.waitForFunction("document.body.innerText.includes('Save not confirmed.') || document.querySelector('#lg-section-save')?.disabled").catch(()=>{});
            if((await message()).includes("Save not confirmed.")){
              retry=true;
              await click.click();await quiet(p);
            }
            if(committed<200||committed>=300||!log.includes("GET")||(await message()).includes("Save not confirmed."))errors.push("expected stored reply reconciled by read");
          }
        }
        await settle(p);
        const after=components(w,one);
        if(fault==="other window"){
          const current=await w.s.send("GET","/sections/"+id);
          if(current.section_name!=="Another window saved"||JSON.stringify(after)!==before)errors.push("overwrote another window");
          if(!/changed|newer|reload|conflict|another|elsewhere|updated/i.test(await message()))errors.push("expected visible conflict");
        }
        if(log.filter(m=>m==="PATCH").length!==(fault==="offline"||fault==="refusal"?2:1))errors.push("wrong number of writes");
        const draft=await ids(p);
        for(const n of [15,...rows])await record(label(n),"Save → "+fault,async()=>{
          const a=made.find(x=>x.n===(n===15?16:n));
          need(a,n,"inserted part");
          if(fault==="other window")need(draft.includes(a.q),draft,"unsaved part retained");
          else{
            const matches=after.filter(x=>x.question_id===a.q);
            need(matches.length===1,after.map(x=>x.question_id),"part saved once");
            if(n===15)need(after.indexOf(matches[0]!)<after.findIndex(x=>x.type==="ContinueButton"),after.map(x=>x.type),"Picture before Continue");
            if(n===17)need(JSON.stringify(matches[0]!.props).includes("moving"),matches[0]!.props,"Moving picture retained");
            if(n>=18)blank(n,matches[0]!.props??{});
          }
          need(!errors.length,{log,errors},"one safe recovery");
        });
      }finally{await w.close();}
    });
  });
}
