import { describe, it } from "vitest";
import { check, conflict, cut, design, lost, refused, wasStored, widths, words } from "./helpers/dyn-t328-check";
import { open, save, set, shown, see, type Rig } from "./helpers/dyn-t234-rig";
import { measure, overFaults, press, startTrial, toStatus, type Trial } from "./helpers/dyn-t260";
import { picture } from "./helpers/cms-design";

async function draft(t: Trial) {
  await toStatus(t);
  await t.r.cutNext();
  await press(t, "Draft");
  check("Draft, cut East's reply", [!!await t.r.wasCut(), t.r.stored("East").on], [true, false]);
  check("Draft, warning above tabs", await overFaults(t, lost), []);
}

const view = (r: Rig) => {
  const { on, address, id } = r.stored("East");
  return { on, address, id };
};
const east = { on: true, address: "join", id: "G-OLD" };
async function reject(r: Rig, status: number) {
  r.w.kit.rule.refuse = q => q.method !== "GET" && q.path.includes("/activation/east")
    ? new Response('{"error":"private328"}', { status }) : null;
}
for (const width of widths) describe("piece 1", () => {
  function row(name: string, run: (r: Rig, t: Trial) => Promise<void>) {
    it(name + " " + width, async () => {
      const t = await startTrial(name, width);
      try { await run(t.r, t); } finally { await t.r.close(); }
    }, 60_000);
  }
  row("T328.1-2 S0:DRAFT-LOST-THEN-SAVE", async (r,t) => {
    await draft(t);
    const next = { ...east, on: false, address: "join-again" };
    await set(r.page, "East", {on:false,address:next.address});
    await save(r, "East", {once:true});
    check("Draft then East Save once", [view(r), (await words(r.page)).includes(conflict)], [next,false]);
    check("East answered", await overFaults(t,null), []);
    await r.reload();
    check("Reopen East", await shown(r.page,"East"), next);
  });
  const status = "T328.1-3 S0:UNSURE-HIDDEN-BY-OTHER-SITE";
  row(status + " West", async (r,t) => {
    await draft(t);
    await set(r.page, "West", { on:true, address:"west1" });
    await save(r, "West");
    check("West Save", r.stored("West").on, true);
    await toStatus(t);
    check("West saved, East unresolved", await overFaults(t,lost), []);
  });
  for (const code of [401,403]) row(status + " " + code, async (r,t) => {
    await draft(t);
    await reject(r,code);
    const mark = r.sent.length;
    await press(t,"Draft");
    check("Retry Draft refused", r.sent.slice(mark).map(x=>x.status), [code]);
    r.w.kit.rule.refuse = null;
    check("Retry Draft keeps warning", await overFaults(t,lost), []);
    await press(t,"Draft");
    check("Draft confirmed", await overFaults(t,null), []);
    check("Draft stored", view(r), {...east,on:false});
  });
  row(status + " empty PATCH", async (r,t) => {
    await toStatus(t);
    await press(t,"Draft");
    check("Draft before Archive",r.stored("East").on,false);
    await cut(r.page,/\/quotes\/[^/]+$/, "empty");
    const archiving = press(t,"Archived");
    await r.page.locator("dialog[open]").getByRole("button",{name:"Archive",exact:true}).click();
    await archiving;
    await wasStored(r.page,"Archive");
    check("Archive with empty answer", await overFaults(t,lost), []);
  });
  row("T328.1-4 S0:SITE-LINE-PUT-BACK", async r => {
    const p = r.page;
    await set(p,"East",{on:false,address:"away"});
    await r.cutNext();
    await save(r,"East",{cut:true});
    check("East Save, answer lost",view(r),{...east,on:false,address:"away"});
    await set(p,"East",{on:true,address:"other"});
    await reject(r,400);
    const sent = await save(r,"East",{once:true});
    r.w.kit.rule.refuse = null;
    check("East refused",sent.some(x=>x.status===400),true);
    await set(p,"East",east);
    check("Put back switch and address", [(await words(p)).includes(lost),await shown(p,"East")],[true,east]);
    await save(r,"East");
    check("East finally answered", [view(r),(await words(p)).includes(lost)],[east,false]);
  });
  row("T328-save-launch-1 refused", async r => {
    await set(r.page,"East",{address:"later"});
    await reject(r,400);
    await save(r,"East");
    const body = await words(r.page);
    check("East Save refused",[view(r),(await shown(r.page,"East")).address,body.includes(refused),body.includes("private328")],[east,"later",true,false]);
  });
  row("T328-save-launch-2 lost", async r => {
    await set(r.page,"East",{address:"again"});
    await r.cutNext();
    await save(r,"East",{cut:true});
    check("Save lost", (await words(r.page)).includes(lost),true);
    // The retry can confirm the stored address by reading it back.
    await open(r.page,"East");
    await see(r.page, 'T234.mark(T234.button("East", "Save"), "save")');
    const read = r.page.waitForResponse(a=>a.request().method()==="GET" && a.url().includes("/activation") && a.ok());
    await r.page.locator("[data-t234-save]").click();
    await read;
    await r.page.getByText(lost,{exact:true}).first().waitFor({state:"hidden"});
    check("Save again",[view(r),(await words(r.page)).includes(lost)],[{...east,address:"again"},false]);
  });
  row("T328-save-launch-3 other window",async r=>{
    await set(r.page,"East",{address:"mine"});
    await r.send("East",{address:"theirs"});
    await save(r,"East");
    check("East after other window",[view(r).address,(await words(r.page)).includes(conflict),(await shown(r.page,"East")).address],["theirs",true,"mine"]);
  });
  row("T328-save-launch-4 twice", async r=>{
    await set(r.page,"East",{address:"twice"});
    const from = r.sent.length;
    await see(r.page, 'T234.mark(T234.button("East", "Save"), "save")');
    await r.page.locator("[data-t234-save]").evaluate((e:any)=>{e.click();e.click();});
    const answered = r.page.waitForResponse(a=>a.request().method()!=="GET" && a.url().includes("/activation/east"));
    await r.page.getByRole("button",{name:"Publish anyway",exact:true}).click();
    await (await answered).finished();
    await r.page.getByRole("button",{name:"Publish anyway",exact:true}).waitFor({state:"hidden"});
    check("East Save twice",[view(r).address,r.sent.slice(from).filter(x=>x.status>=200 && x.status<300).length],["twice",1]);
  });
  row("T328-save-launch-5 unsaved",async (r,t)=>{
    await set(r.page,"East",{address:"stay"});
    await toStatus(t);
    await open(r.page,"East");
    check("Status then Sites",[(await shown(r.page,"East")).address,view(r)],["stay",east]);
  });
  // Site activation belongs to the quote, not to any part or variant.
  row("T328-save-launch-6 quote-wide activation",async r=>{
    await set(r.page,"East",{address:"whole"});
    const writes=await save(r,"East");
    check("Site Save destination",writes.some(x=>x.path.endsWith("/quotes/"+r.w.id+"/activation/east")),true);
    await r.reload();
    check("Reopen quote",(await shown(r.page,"East")).address,"whole");
  });
  row("T328-longest-launch-site",async r=>{
    await set(r.page,"East",{on:true,address:"east-"+"a".repeat(58),id:"G-"+"8".repeat(18)});
    await set(r.page,"West",{on:true,address:"west-"+"b".repeat(58),id:"G-"+"9".repeat(18)});
    await design(r.page,"launch-site",{root:'[data-panel="activation"]'});
  });
  row("T328-longest-launch-status",async (r,t)=>{
    await draft(t);
    await picture(r.page,"launch-status");
    check("Status with lost reply",await measure(t,"Draft",lost),[]);
  });
});

import * as plan from "./helpers/t216";
import { API } from "./helpers/t39-stage";

const names = (s: plan.Trial) => s.read().then(r => r.plan.flatMap(x=>x.cells.map(c=>c.event)).sort());
for (const width of widths) describe("piece 2",()=>{
  function data(name:string,run:(s:plan.Trial)=>Promise<void>) {
    it(name+" "+width,()=>plan.trial(width,name,run),60_000);
  }
  // Save cell is local today. The first real write for a changed field
  // comes from the plan Save. Save settings sends the page's next change.
  for(const top of [true,false]) data("T328.1-5 S0:PLAN-LOST-TWICE "+(top?"page":"field"),async s=>{
    const {p}=s;
    await plan.event(p,"Start").click();
    const fixed=p.locator("input[name=fixed]:visible").or(p.getByRole("textbox",{name:/^Fixed value$/i}));
    const more=p.locator("details:not([open]) > summary:visible").filter({hasNotText:/^Only when/i});
    for(let i=0;i<6 && !await fixed.count() && await more.count();i++) await more.first().click();
    await fixed.fill("Silver");
    await plan.button(p,"Save cell").click();
    await plan.event(p,"Start").waitFor();
    await s.press(false,"lost");
    const colour=async()=> (await s.read()).plan.flatMap(x=>x.cells).find(x=>x.event==="Start")?.fields[0]?.source.const;
    check("Save Silver with lost reply", [await colour(),s.puts[0]?.status],["Silver",200]);
    await s.rename("Red","Rose");
    if(top) {
      await s.press(true,"lost");
      check("Save settings also lost",[await names(s),s.puts[1]?.status],[["Blue","Rose","Start"],200]);
      await s.rename("Blue","Sky");
    }
    await s.press(false,"ok");
    const expected=top?["Rose","Sky","Start"]:["Blue","Rose","Start"];
    check("Save again",[await colour(),await names(s),(await words(p)).includes(conflict)],["Silver",expected,false]);
    await plan.reload(p);
    for (const name of expected) check("Reload "+name,await plan.event(p,name).count(),1);
    await plan.event(p,"Start").click();
    for(let i=0;i<6 && !await fixed.count() && await more.count();i++) await more.first().click();
    check("Reopen field",await fixed.inputValue(),"Silver");
  });
  data("T328-save-data-1 refused",async s=>{
    await s.rename("Start","Begin");
    await s.press(false,"404");
    check("Refused Save",[await s.read(),await plan.event(s.p,"Begin").count()],[s.before,1]);
  });
  for(const how of ["lost","503"] as const) data("T328-save-data-2 "+how,async s=>{
    await s.rename("Start","Begin");
    await s.press(false,how);
    check("Save unclear",(await words(s.p)).includes(lost),true);
    await s.press(false,"ok");
    check("Retry only stores once",s.puts.filter(x=>x.changes>0).length,1);
    await plan.reload(s.p);
    check("Reopen plan",await plan.event(s.p,"Begin").count(),1);
  });
  data("T328-save-data-3 other window",async s=>{
    await s.rename("Start","Mine");
    const path=API+"/dyn/l11/quotes/"+s.id+"/connectors";
    const area=await (await s.stage.ask(path,{method:"GET"})).json() as {v:number,connectors:unknown[]};
    const reply=await s.stage.ask(path,{method:"PUT",headers:{"content-type":"application/json","if-match":s.before.tag},
      body:JSON.stringify({v:area.v,connectors:area.connectors,plan:plan.changed(s,"Start","Theirs")})});
    check("Other window saves",reply.ok,true);
    await plan.save(s.p).click();
    await plan.words(s.p,conflict).waitFor();
    check("Stale plan Save",[await names(s),await plan.event(s.p,"Mine").count()],[["Blue","Red","Theirs"],1]);
  });
  data("T328-save-data-4 twice",async s=>{
    await s.rename("Start","Begin");
    await plan.save(s.p).evaluate((e:any)=>{e.click();e.click();});
    await plan.words(s.p,"Saved").waitFor();
    check("Double Save",[s.puts.length,await names(s)],[1,["Begin","Blue","Red"]]);
  });
  data("T328-save-data-5 unsaved",async s=>{
    await s.rename("Start","Begin");
    const p=s.p;
    p.removeAllListeners("dialog");
    const question=p.waitForEvent("dialog",{timeout:3000});
    await p.evaluate("history.back()");
    const d=await question;
    await d.dismiss();
    check("Back then stay",[d.type(),await plan.event(p,"Begin").count(),await s.read()],["beforeunload",1,s.before]);
  });
  data("T328-save-data-6 quote-wide plan after fork",async s=>{
    await s.rename("Start","Begin");
    await s.press(false,"ok");
    const variant=s.stage.db.prepare("SELECT public_id FROM leadgen_funnel_variants ORDER BY id LIMIT 1").get() as {public_id:string};
    await s.stage.send("POST","/variants/"+variant.public_id+"/fork",{arm:{share_bp:5000,start:true}});
    await plan.reload(s.p);
    check("Fork keeps plan",[await names(s),await plan.event(s.p,"Begin").count()],[["Begin","Blue","Red"],1]);
  });
  data("T328-longest-data-plan-save",async s=>{
    for(const name of ["Start","Red","Blue"]) await s.rename(name,name+"Event".repeat(7));
    await s.press(false,"lost");
    await design(s.p,"data-plan-save",{root:'.lg-qpanel[data-panel="dyn-connectors"]',tables:true});
  });
});
