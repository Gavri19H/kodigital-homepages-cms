import { describe } from "vitest";
import { answers, inRow, inWindow, nameBox, settle, until, LOST, type World } from "./helpers/dyn-t249";
import { cancel, WINDOW } from "./helpers/dyn-t289";
import { open as interrupted } from "./helpers/dyn-t262";
import { ADDRESS, fillNew, makeStored, setFold, setSwitch } from "./helpers/dyn-t301";
import { put, world302 } from "./helpers/dyn-t302";
import { fresh, idle, open, press, alerts, testRow, verify, type Trial } from "./helpers/dyn-t445-cases";

const list = /\/variants\/[^/]+\/rules(?:\?|$)/;
const mutation = /\/variants\/[^/]+\/rules(?:\/[^/]+(?:\/duplicate)?)?$/;
const visible = (t:Trial)=>t.p.locator(WINDOW).isVisible();
const twice = (t:Trial)=>inWindow(t.p,"Save rule").evaluate((b:HTMLButtonElement)=>{b.click(); b.click();});
const line = async (t:Trial)=>until(t.p,()=>alerts(t),s=>!!s,3000);
function suite(piece:number, register:(row:(n:number,what:string,run:(t:Trial)=>Promise<void>,seed?:Parameters<typeof open>[1])=>void)=>void) {
  describe("piece "+piece,()=>{
    for(const width of [390,1280]) register((n,what,run,seed)=>testRow(n,what,width,async()=>{
      const t=await open(width,seed);
      try { await run(t); } finally { await t.w.close(); }
    }));
  });
}
function gate() {
  let release!:()=>void;
  const wait=new Promise<void>(resolve=>{release=resolve;});
  return {wait,release};
}
async function dropped(t:Trial,status=0) {
  await t.p.route(mutation,async r=>{
    if(r.request().method()==="GET") return r.fallback();
    return handler(r);
  },{times:1});
  async function handler(r:import("playwright").Route) {
    return status?r.fulfill({status,json:{error:"server secret"}}):r.abort("connectionreset");
  }
}

describe("piece 4",()=>{
  for(const width of [390,1280]) for(const changed of [true,false]) {
    testRow(5,"Lose PATCH, "+(changed?"other window changes multiplier, ":"")+"Save newer name",width,async()=>{
      const w=await world302();
      try {
        const {h,p,a}=await interrupted(w as unknown as World,width);
        const t={w,h,p,width};
        await h.edit("Winter"); await nameBox(p).fill("January");
        a.way="lost"; await press(t);
        const lost=await line(t);
        verify(w.one(w.winter)?.rule_name==="January" && lost.includes(LOST),[lost,a.asked],"January stored, warning in window");
        if(changed) await w.there({value_multiplier:1.75});
        await nameBox(p).fill("February"); await press(t); await idle(t);
        const saved=w.one(w.winter), warning=await alerts(t);
        verify(changed ? saved?.rule_name==="January" && saved.value_multiplier===1.75 && /another window/i.test(warning)
          && await visible(t) && await nameBox(p).inputValue()==="February"
          : saved?.rule_name==="February" && !await visible(t),
          [saved?.rule_name,saved?.value_multiplier,warning,h.writes().map(r=>r.status)],
          changed?"conflict before replacing January, February retained":"February after unchanged replay");
      } finally {await w.close();}
    });
  }
});

suite(5,row=>{
  for(const edit of [false,true]) {
    const place=edit?"Edit":"New";
    const prepare=async(t:Trial)=>{
      if(edit) {await t.h.edit("Autumn"); await nameBox(t.p).fill("Autumn sun"); await setFold(t.p,true); await setSwitch(t.p,false);}
      else await fillNew(t.h,t.w);
      const box=t.p.locator("#lg-frr-redirect-url");
      await box.fill(""); return box;
    };
    const seed=edit?(w:Trial["w"])=>makeStored(w):undefined;
    row(16,place+" Save twice, type address while reply held",async t=>{
      const box=await prepare(t);
      const a=await answers(t.w.s,t.p,(m,path)=>m!=="GET" && mutation.test(path));
      a.way="late"; await twice(t);
      try {
        await until(t.p,async()=>a.asked[0]?.status||0,Boolean,3000);
        await box.fill(ADDRESS);
      } finally {a.release();}
      await idle(t);
      verify(a.asked.length===1 && a.asked[0]!.status<300 && await visible(t) && await box.inputValue()===ADDRESS,
        [a.asked,await visible(t)],"one write, draft address still visible");
    },seed);
    row(16,place+" Save offline, type address, Save, clear address",async t=>{
      const box=await prepare(t); await dropped(t); await press(t);
      const lost=await line(t);
      await box.fill(ADDRESS); await press(t); const refused=await alerts(t);
      await box.fill(""); await settle(t.p);
      const restored=await alerts(t);
      verify(lost.includes(LOST) && /approved list/i.test(refused) && restored.includes(LOST) && t.h.writes().length===1,
        {lost,refused,restored},"unconfirmed Save restored after local address error");
    },seed);
  }
  row(5,"Refuse Save, retry offline with failed read, then recover",async t=>{
    await t.h.edit("Winter"); await nameBox(t.p).fill("Sunrise");
    await dropped(t,400); await press(t); const refusal=await line(t);
    const kept=await nameBox(t.p).inputValue();
    await dropped(t,503); await press(t); await idle(t);
    const uncertain=await alerts(t);
    await t.p.route(list,r=>r.abort(),{times:1});
    const from=t.h.log.length;
    await press(t); await idle(t);
    const after=await alerts(t),calls=t.h.log.slice(from);
    await press(t); await idle(t);
    verify(refusal.includes("Not saved. Try again.") && !refusal.includes("secret") && kept==="Sunrise" &&
      uncertain.includes(LOST) && after.includes(LOST) && calls[0]?.method==="GET" && calls.every(r=>r.method==="GET")
      && t.w.one(t.w.winter)?.rule_name==="Sunrise",[refusal,kept,uncertain,after,calls],"plain refusal, retained draft, read before retry, one recovery");
  });
});

suite(6,row=>{
  for(const copy of [false,true]) row(copy?14:13,copy?"Duplicate twice, deliver first POST last":"Save new twice, deliver first POST last",async t=>{
    const {h,p,w}=t;
    const target=copy?/\/rules\/[^/]+\/duplicate$/:list;
    let deliver: undefined | (()=>Promise<Response>);
    await p.route(target,async route=>{
      const req=route.request();
      if(req.method()!=="POST" || deliver) return route.fallback();
      const u=new URL(req.url()), headers=await req.allHeaders(), body=req.postData();
      // T262's cut before storage. Send the exact original request to the same worker after retry.
      deliver=()=>w.s.ask(u.pathname+u.search,{method:"POST",headers,body});
      await route.abort("connectionreset");
    });
    if(!copy) await fresh(t,"Sunset");
    const button=()=>copy?inRow(p,"Winter","Duplicate"):inWindow(p,"Save rule");
    await button().click(); await idle(t);
    const warning=await line(t), start=h.log.length;
    await button().click(); await idle(t);
    if(!deliver) throw Error("no first POST to deliver");
    const answer=await deliver(); await answer.text();
    const made=()=>w.rules().filter(r=>r.rule_name===(copy?"Winter (copy)":"Sunset"));
    const count=made().length;
    const read=h.log.slice(start).find(r=>target.test(r.path)||list.test(r.path));
    verify(count===1 && answer.ok && read?.method==="GET" && warning.includes(LOST),
      {count,status:answer.status,warning,read},"retry reads first, same successful operation, one stored row");
    await h.load();
    if(!copy) await fresh(t,"Sunset");
    await button().click(); await idle(t);
    verify(made().length===2,made().length,"independent new press can make a second identical rule");
  });
  row(13,"Save offline, another window makes namesake, retry",async t=>{
    await fresh(t,"Same"); await put(t.p,{field:"utm_source",op:"eq",values:["mine"]});
    await dropped(t); await press(t); await line(t);
    const other=await t.w.make("Same","eligibility",100);
    await press(t); await idle(t);
    const both=t.w.rules().filter(r=>r.rule_name==="Same");
    verify(both.length===2 && both.some(r=>r.public_id!==other && String(r.conditions_json).includes("mine"))
      && !String(t.w.one(other)?.conditions_json).includes("mine"),both.map(r=>r.conditions_json),"own condition stored separately from other rule");
  });
  row(13,"Stored new rule loses answer, retry Save",async t=>{
    await fresh(t,"Once");
    const a=await answers(t.w.s,t.p,(m,path)=>m==="POST"&&list.test(path)); a.way="lost";
    await press(t); await line(t); await press(t); await idle(t);
    const n=t.w.rules().filter(r=>r.rule_name==="Once").length;
    verify(n===1 && !await visible(t) && !await alerts(t),[n,await alerts(t)],"one confirmed rule, warning gone");
  });
});

async function late(t:Trial,name:string,status=400) {
  await fresh(t,name);
  const hold=gate();
  await t.p.route(list,async r=>{
    if(r.request().method()!=="POST") return r.fallback();
    await hold.wait;
    await r.fulfill({status,json:{error:"secret refusal"}});
  },{times:1});
  try { await press(t); await until(t.p,()=>t.h.writes().length,n=>n>0,3000); await cancel(t.p); } finally {hold.release();}
  await idle(t);
}
async function sight(t:Trial,name:string) {
  return t.p.locator('[role=alert]:visible').filter({hasText:name}).evaluateAll(nodes=>nodes.some(e=>{
    const r=e.getBoundingClientRect(), d=e.ownerDocument;
    return r.top>=0 && r.bottom<=d.defaultView!.innerHeight && [r.top+2,r.bottom-2].every(y=>e.contains(d.elementFromPoint(r.x+r.width/2,y)));
  }));
}
suite(7,row=>{
  row(8,"Cancel before refusal, refresh fails then succeeds",async t=>{
    await late(t,"Evening");
    const words=[await alerts(t)];
    await t.p.route(list,r=>r.abort(),{times:1});
    await inRow(t.p,"Winter","Duplicate").click(); await idle(t); words.push(await alerts(t));
    await inRow(t.p,"No renters","Duplicate").click(); await idle(t); words.push(await alerts(t));
    verify(words.every(s=>s.includes("Evening") && s.includes("Not saved. Try again.")&&!s.includes("secret")),words,"Evening refusal survives both list reads");
  });
  row(8,"Edit after another window deletes Winter",async t=>{
    const base=t.h.log.find(e=>list.test(e.path))!.path;
    const res=await t.w.s.ask(base+"/"+t.w.winter,{method:"DELETE"});
    verify(res.ok,res.status,"second window deleted Winter");
    await t.h.edit("Winter"); await nameBox(t.p).fill("New winter"); await press(t); await idle(t);
    const msg=await alerts(t);
    verify(/changed|deleted|not saved/i.test(msg)&& !/not found/i.test(msg) && await visible(t),msg,"plain deleted rule warning with draft");
  });
  row(8,"Duplicate, read list with a null item",async t=>{
    await t.p.route(list,r=>r.fulfill({json:{items:[null]}}),{times:1});
    await inRow(t.p,"Winter","Duplicate").click(); await idle(t);
    const msg=await alerts(t);
    verify(/not loaded|retry/i.test(msg),msg,"unreadable list reported");
  });
  row(9,"Cancel two late Saves then save another rule",async t=>{
    await late(t,"Sunset"); const seen=await sight(t,"Sunset");
    await late(t,"Sunrise"); const next=await sight(t,"Sunrise");
    await t.h.edit("Winter"); await nameBox(t.p).fill("January"); await press(t); await idle(t);
    const msg=await alerts(t);
    verify(seen && next && msg.includes("Sunset") && msg.includes("Sunrise"),{seen,next,msg},"both named failures visible when received and retained separately");
  },async w=>{for(let i=0;i<24;i++) await w.make("Rule "+i,"eligibility",i+4);});
  row(10,"Cancel unconfirmed Save then Duplicate another rule",async t=>{
    await late(t,"No answer",503); const first=await alerts(t);
    await inRow(t.p,"Winter","Duplicate").click(); await idle(t);
    const now=await alerts(t);
    verify(first.includes(LOST) && now.includes(LOST),[first,now],"unconfirmed warning stays");
  });
});
