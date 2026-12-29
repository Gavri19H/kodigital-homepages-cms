import { describe } from "vitest";
import { Row } from "./helpers/dyn-t309-table";
import { EDITOR, type Obj } from "./helpers/t39-stage";
import { check, dot, each, gone, label, line, old, otherWindow, picked, pressAndHear, question, settle, state, tab, trial, widths } from "./helpers/dyn-t364-b";

const refused="Not saved. Try again.", lost="Save not confirmed. Try again.";
const message=(r:Row)=>r.p.locator("#lg-section-error,[role=alert]").filter({visible:true}).first();
const saved=(r:Row)=>line(r.p,"Saved.");
const value=(s:Obj)=>s.content_json.components[1].props?.dyn?.choice_look;
async function read(r:Row,want="Hide") {
  await tab(r,"Style");
  check((await picked(question(r))).join()===want,"panel "+want,await question(r).allInnerTexts());
}
async function change(r:Row) {
  await label(r,"Hide");const mark=await dot(r.p,true);
  check(!mark,"changed",mark);
}
async function finish(r:Row) {
  await r.save(false); await r.reload(); await read(r);
  check(!await dot(r.p,false),"clean after reload",value(await r.f.read()));
}
async function report(r:Row,expected:string) {
  const shown=await message(r).allInnerTexts();
  if(shown.join()!==expected) old("expected "+expected,shown);
  check(!/x{10}|TEST_RAW/.test(shown.join()),"server words hidden",shown);
}
const path="T364-save-panel-";
for(const width of widths) describe(width+"px",()=>{
  const run=(n:number,name:string,body:(r:Row)=>Promise<string>)=>trial(path+n,name,width,async()=>{
    let observed="";
    await each(["address"],width,async r=>{observed=await body(r);});
    return observed;
  });
  run(1,"refused",async r=>{
    await state(r,"empty");await change(r);await state(r,"unsaved");
    const answers=[JSON.stringify({field:"content_json",error:"TEST_RAW",code:"unknown"}),"","TEST_RAW","{"];
    const {p}=r;
    for(const body of answers) {
      await p.route(u=>u.origin===EDITOR && r.mine("PATCH",u.pathname),route=>route.request().method()==="PATCH"?
        route.fulfill({status:422,body,contentType:"application/json"}):route.fallback(),{times:1});
      const heard=await pressAndHear(p,r.saveButton,r.mine,message(r));
      check(!heard,"422 line",heard);await report(r,refused);await read(r);
      check(!await dot(p,true),"unsaved after refusal",await message(r).innerText());
    }
    r.replies.way="refused";
    const heard=await pressAndHear(p,r.saveButton,r.mine,message(r));
    check(!heard,"unscoped refusal",heard);await report(r,refused);await state(r,"refused");
    await finish(r); return "refusals kept Hide, retry saved";
  });
  run(2,"stored answer lost",async r=>{
    await change(r);
    const before=value(await r.f.read());r.replies.way="lost";
    const problem=await pressAndHear(r.p,r.saveButton,r.mine,message(r).or(saved(r)).first());
    const now=value(await r.f.read());
    check(JSON.stringify(before)!==JSON.stringify(now),"stored",now);
    await state(r,"lost");
    if(await message(r).count()){
      await report(r,lost);
      if(!await r.saveButton.isDisabled()) {
        const loaded=r.p.waitForEvent("domcontentloaded",{timeout:20000});
        await r.saveButton.click();
        const all=r.p.locator("[data-insp-save-all]").filter({visible:true});
        if(await all.count()) await all.click();
        await loaded; await r.open();await read(r);
      }
      const still=await gone(line(r.p,lost),5000);
      if(still) old("lost line",still);
    } else if(problem) old("lost answer",problem);
    await r.reload();await read(r);
    if(r.replies.asked.length!==1) old("stored again",r.replies.asked.map(a=>a.status));
    return "stored Hide, writes "+r.replies.asked.length;
  });
  run(2,"offline and 5xx",async r=>{
    const {p}=r;
    await change(r);
    const events:string[]=[];
    let down=true;
    await p.route(u=>u.origin===EDITOR&&r.mine("PATCH",u.pathname),route=>{
      const method=route.request().method();events.push(method);
      if(!down) return route.fallback();
      return method==="GET"?route.abort():route.fulfill({status:503,body:"TEST_RAW"});
    });
    const err=await pressAndHear(p,r.saveButton,r.mine,message(r));
    if(err) old("503",err);await report(r,lost);await read(r);
    down=false;events.length=0;
    await finish(r);
    if(events[0]!=="GET") old("retry did not read first",events);
    return "Hide survived 503 and retry "+events.join(",");
  });
  for(const same of [false,true]) run(3,same?"same field":"other field",async r=>{
    await change(r);
    await otherWindow(r.w.s,r.f.edit,width,"[data-outline-current-section]",r.mine,async p=>{
      const other=new Row(r.w,r.part,r.setting,r.f,p);
      other.body=r.body;await other.open();
      if(same) await change(other); else await p.locator("#lg-section-name").fill("Second window");
    },async p=>{
      const err=await pressAndHear(p,p.locator("#lg-section-save"),r.mine,line(p,"Saved."));
      check(!err,"other saved",err);
    });
    const other=await r.f.read();
    const issue=await pressAndHear(r.p,r.saveButton,r.mine,saved(r).or(message(r)).first());
    const a=r.replies.asked[0]!;
    const text=await message(r).allInnerTexts();
    if(a.match && (!text.length||a.status===200||issue)) old("concurrent change",{text,code:a.status,issue});
    await read(r);
    if(text.length) await state(r,"conflict");
    return JSON.stringify({version:!!a.match,code:a.status,text,other:value(other)});
  });
  run(4,"double press",async r=>{
    const {p,replies}=r;
    await change(r);replies.way="late";
    const sending=pressAndHear(p,r.saveButton,r.mine,saved(r));
    sending.catch(()=>{});
    try {
      for(const end=Date.now()+8000;!replies.asked[0]?.status&&Date.now()<end;) await p.waitForTimeout(50);
      check(replies.asked[0]?.status===200,"first held",replies.asked);
      await r.saveButton.evaluate((e:any)=>e.click()); await settle(p);
    } finally { replies.release(); }
    const err=await sending;
    check(!err && replies.asked.length===1,"one write",{err,codes:replies.asked.map(a=>a.status)});
    await state(r,"saved");await r.reload();await read(r);
    return "one write, Hide after reload";
  });
  run(4,"edited in flight",async r=>{
    const {p,replies}=r;
    await change(r);replies.way="late";
    const request=p.waitForResponse(res=>r.mine(res.request().method(),new URL(res.url()).pathname));
    await r.saveButton.click();await settle(p);
    const all=p.locator("[data-insp-save-all]").filter({visible:true});
    if(await all.count()) await all.click();
    try {
      for(const end=Date.now()+8000;!replies.asked[0]?.status&&Date.now()<end;) await p.waitForTimeout(50);
      check(replies.asked[0]?.status===200,"held",replies.asked);
      await p.locator("#lg-section-name").fill("Typed during save");await state(r,"typing");
    } finally {replies.release();}
    await request; await settle(p);
    const mark=await dot(p,true);
    if(mark||await p.locator("#lg-section-name").inputValue()!=="Typed during save") old("second edit",{mark});
    return "checked name typed while Hide saved";
  });
  run(5,"leave unsaved",async r=>{
    await change(r);
    const p=r.p;
    p.removeAllListeners("dialog");
    const seen:string[]=[];
    p.on("dialog",d=>{seen.push(d.type());void d.dismiss();});
    await p.locator(".studio-back").filter({visible:true}).first().click({noWaitAfter:true});await settle(p);
    const warning=await p.locator('[role=dialog]').filter({visible:true}).allInnerTexts();
    if(!seen.length&&!warning.length) old("no leave warning",p.url());
    else if(seen.length) await read(r);
    return JSON.stringify({seen,warning});
  });
  run(6,"duplicate while editing",async r=>{
    await change(r);await finish(r);
    const row=r.p.locator(`[data-outline-qid="${r.f.q}"]`).filter({visible:true}).first();
    const rows=r.p.locator("[data-outline-qid]:visible"), count=await rows.count();
    await r.p.locator("#lg-section-name").fill("Copy pond");
    check(!await dot(r.p,true),"unsaved name before Duplicate",await r.p.locator("#lg-section-name").inputValue());
    await row.locator("[data-outline-row]:visible").first().click();
    await row.hover();
    const duplicate=row.locator('[data-outline-act="duplicate"]:visible');
    for(let i=0;i<3&&!await duplicate.count();i++){
      await row.locator(".studio-outline-tools > details > summary:visible").click();
      await settle(r.p);
    }
    await duplicate.click();
    await rows.nth(count).waitFor({timeout:20000});await settle(r.p);
    const copy=await r.save(false);
    const parts=copy.content_json.components.filter((c:Obj)=>c.type===r.body.content_json.components[1].type);
    check(parts.length===2&&parts.every((c:Obj)=>c.props?.dyn?.choice_look?.label==="hidden"),"copy keeps Hide",parts);
    await r.reload();await read(r);
    check(await r.p.locator("#lg-section-name").inputValue()==="Copy pond","name kept",await r.p.locator("#lg-section-name").inputValue());
    return "two hidden labels, pending name saved";
  });
  run(6,"A/B version",async r=>{
    await change(r);await finish(r);
    const {s}=r.w;
    const main=s.db.prepare("SELECT public_id FROM leadgen_funnel_variants WHERE funnel_id=?").get(s.rowId("leadgen_funnels",r.f.funnel)) as Obj;
    const fork=await s.send("POST","/variants/"+main.public_id+"/fork",{arm:{start:true,share_bp:0}});
    check(fork.public_id && fork.public_id!==main.public_id,"new version",fork);
    const version=s.rowId("leadgen_funnel_variants",fork.public_id), section=s.rowId("leadgen_sections",r.f.id);
    // Follow the new version's pages to the saved section, including fixed slots.
    const tables=s.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'leadgen_%' AND (name LIKE '%page%' OR name LIKE '%slot%' OR name LIKE '%variant%')").all() as Obj[];
    const related=(column:string,id:number)=>
      tables.flatMap(({name})=>{
        const fields=s.db.prepare(`PRAGMA table_info("${name}")`).all() as Obj[];
        const key=fields.find(c=>c.name===column||c.name.endsWith("_"+column))?.name;
        if(!key) return [];
        return (s.db.prepare(`SELECT * FROM "${name}" WHERE "${key}"=?`).all(id) as Obj[]).map(data=>({name,data}));
      });
    const pages=related("variant_id",version);
    const records=[...pages,...pages.filter(x=>x.name.includes("page")&&x.data.id).flatMap(x=>related("page_id",x.data.id))];
    const linked=records.some(({data})=>data.section_id===section||JSON.stringify(data).includes(r.f.id))||JSON.stringify(fork).includes(r.f.id);
    check(linked,"second version uses saved section",{section,version,records,fork});
    const kept=value(await r.f.read());
    check(kept?.label==="hidden","version keeps Hide",kept);
    return "second version uses section with hidden label";
  });
});
