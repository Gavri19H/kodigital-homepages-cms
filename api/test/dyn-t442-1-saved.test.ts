import { readFileSync } from "node:fs";
import { describe, it } from "vitest";
import { field, form, REGULAR, showPlans, tab } from "./helpers/dyn-t242-offer";
import { LINE, LOST, SAVED, STOP, openTwo, planA, press, saveButton, setPriceA, standing, toTop, until } from "./helpers/dyn-t278";
import { cursor } from "./helpers/dyn-t344-section";
import { Spot, KEY } from "./helpers/dyn-t259";
import { showKeys } from "./helpers/dyn-t342-b";
import { picture, judge } from "./helpers/cms-design";
import { check, report, type Results } from "./helpers/dyn-t442-result";

// The object under test here is the three older suites themselves. T278 is the behavioural control below.
describe("piece 6",()=>{
  it("T442.2-11 S0:OLDER-TESTS-T278",()=>{
    const read=(name:string)=>readFileSync(new URL("./dyn-"+name+".test.ts",import.meta.url),"utf8");
    const price=read("t148-price"), saved=read("t168-1-saved-means-stored"), lost=read("t169-1-after-a-lost-answer");
    const bad:string[]=[];
    if(!price.includes(LINE)||!price.includes("412")||!price.includes("CONFLICT")) bad.push("T148 older draft");
    if(!saved.includes(LINE)||!saved.includes("412")||!saved.includes("CONFLICT")) bad.push("T168 older draft");
    if(/replay\??\.match[^\n]*lost\.match/.test(saved)) bad.push("T168 exact May replay");
    if(/writes\[1\]\??\.match[^\n]*writes\[0\]\??\.match/.test(lost)) bad.push("T169 identical replay");
    if(bad.length) throw Error("Read older window and lost Save expectations → saw "+bad.join(", ")+", expected 412 conflict and no requirement to reuse the stale If-Match");
  });
});

for(const width of [390,1280] as const) describe("piece 7",()=>{
  it("T442.2-12 S0:BOX-LINE-READ-TWICE "+width,async()=>{
    const two=await openTwo(width), p=two.page;
    try{
      await setPriceA(p,"19.999"); await toTop(p);
      await saveButton(p).first().click();
      const alerts=p.locator('[role="alert"]:visible,[role="status"]:visible,[aria-live]:visible').filter({hasText:REGULAR});
      const lines=await alerts.allInnerTexts();
      const local=await planA(p).innerText();
      if(lines.length!==1 || !local.includes(REGULAR) || two.asked.length)
        throw Error("Save 19.999 → saw "+JSON.stringify(lines)+" expected one announcement and a refusal at Regular price");
    } finally {await two.close();}
  },120000);
  it("T442.2-13 S0:OFFER-FOCUS-AFTER-SAVE "+width,async()=>{
    const two=await openTwo(width),p=two.page, rows:Results={};
    try{
      const name="Long "+"a".repeat(75);
      await showPlans(p); await field(p,"Offer name").fill(name);
      for(const how of ["click","Space","Enter"] as const){
        await setPriceA(p,how==="click"?"19.99":how==="Space"?"18.99":"17.99");
        await toTop(p);
        const save=saveButton(p).first(), n=two.asked.length;
        if(how==="click") await save.click(); else await save.press(how);
        const s=await until(p,()=>standing(p),a=>two.asked.length>n && a.saved && !a.saving && !a.dot,STOP);
        check(rows,"focus",how+" Save",[s,await cursor(p)],"Saved. once with focus still on Save",
          s.saved && two.asked.length===n+1 && await save.evaluate((e:any)=>e.ownerDocument.activeElement===e));
      }
      await two.reload();
      const stored=await two.stored();
      check(rows,"focus","Reload",[stored.name,stored.products[0].regular_cents],"long name and 17.99",stored.name===name && stored.products[0].regular_cents===1799 && await field(p,"Offer name").inputValue()===name);
      report(rows,"focus");
    } finally {await two.close();}
  },120000);
  it("T442.2-14 S0:OFFER-DOUBLE-PRESS-SCROLL "+width,async()=>{
    const two=await openTwo(width),p=two.page;
    try{
      await setPriceA(p,"19.999"); await toTop(p);
      const save=saveButton(p).first(), box=field(planA(p),"Regular price");
      const before=await box.inputValue();
      await p.evaluate(`window.__hits=[]; document.addEventListener("click",e=>{const hit=e.target.closest("button,input,a,select,summary,label,[role=button]"); if(hit&&!hit.closest("[data-insp-host-save]"))window.__hits.push(hit.outerHTML.slice(0,100))})`);
      await save.dblclick({delay:60});
      const hits=await p.evaluate("window.__hits") as string[];
      if(hits.length || two.asked.length || !await box.evaluate((e:any)=>e.ownerDocument.activeElement===e) || await box.inputValue()!==before || !(await standing(p)).says.includes(REGULAR))
        throw Error("Double-click Save on 19.999 → saw "+JSON.stringify({hits,requests:two.asked,focus:await cursor(p)})+" expected one refusal, Regular price focused and no other action");
    } finally {await two.close();}
  },120000);
  it("T442.2 design saved offer refusal "+width,async()=>{
    const two=await openTwo(width),p=two.page;
    try {
      const draft="Long "+"L".repeat(75);
      await field(p,"Offer name").fill(draft);
      await setPriceA(p,"19.999"); await toTop(p); await saveButton(p).first().click();
      await picture(p,"T442-refused-"+width);
      const failures=await form(p,"offer-plans",REGULAR,draft);
      if(failures.length) throw Error("Save wrong price → "+JSON.stringify(failures)+" expected CMS design");
    } finally {await two.close();}
  },120000);
});

for(const width of [390,1280] as const) describe("piece 8",()=>{
  it("T442.2-11 S0:OLDER-TESTS-T278 Save twice, lost, Save again, stale "+width,async()=>{
    const two=await openTwo(width),p=two.page, rows:Results={};
    try {
      await setPriceA(p,"18.99");
      const first=await press(two,"double",SAVED,{twice:true});
      check(rows,"save","Double Save",first,"one conditional write",first.length===1 && first[0]?.status===200 && first[0].match);
      await setPriceA(p,"17.99"); two.loseNext();
      await press(two,"lost",LOST);
      const count=two.asked.length;
      await saveButton(p).first().click();
      const s=await until(p,()=>standing(p),a=>a.saved&&!a.lost&&!a.saving,STOP);
      check(rows,"save","Save again after stored but lost",[s,two.asked],"confirmed 17.99 without a second write",s.saved&&!s.lost && count===two.asked.length && (await two.stored()).products[0].regular_cents===1799);
      await two.reload();
      await setPriceA(p,"16.99");
      await two.store(o=>{o.name="There";},"other window");
      const sent=await press(two,"older window",LINE);
      const kept=await two.stored();
      check(rows,"save","Save older window",sent,"412 with There stored and 16.99 retained",sent.length===1 && sent[0]?.status===412 && kept.name==="There" && kept.products[0].regular_cents===1799 && await field(planA(p),"Regular price").inputValue()==="16.99");
      report(rows,"save");
    } finally {await two.close();}
  },140000);

  for(const option of ["Live","PayPro"]) it("T442.2-16 S0:KEY-LOST-BY-MODE "+option+" "+width,async()=>{
    const spot=new Spot("KEY",width);
    try {
      await spot.open(); await spot.type();
      const p=spot.page;
      await picture(p,"T442-keys-"+option+width);
      await tab(p,"Plans").click();
      await p.getByText(option,{exact:true}).filter({visible:true}).first().click();
      if(!spot.asked.length && (await standing(p)).on){
        await saveButton(p).first().click();
        await until(p,()=>standing(p),s=>!s.saving,STOP);
      }
      if(spot.asked.length===1 && /confirm|beforeunload/.test(spot.asked[0]!)) {
        await showKeys(p);
        if(await spot.box().inputValue()!==KEY) throw Error("Decline "+option+" change → key lost, expected typed key retained");
        return;
      }
      await showKeys(p);
      const retained=await p.locator("[data-l8-key] input[type=password]").evaluateAll((boxes:any[],key)=>boxes.some(e=>e.value===key && e.checkVisibility()),KEY);
      if(!retained) throw Error("Type key → "+option+" → Save → saw no retained key and "+spot.asked.length+" questions, expected key or confirmation");
    } finally {await spot.close();}
  },120000);
  it("T442.2 design Keys and test "+width,async()=>{
    const spot=new Spot("KEY",width);
    try{
      await spot.open(); await spot.type();
      const bad=await judge(spot.page,{root:"[data-insp-entry]",panelSpacing:true});
      if(bad.length) throw Error("Type key → "+JSON.stringify(bad)+" expected CMS design");
    } finally {await spot.close();}
  },120000);
});

for(const width of [390,1280] as const) describe("piece 14",()=>{
  for(const code of [422,503]) it("T442.2-13 S0:OFFER-FOCUS-AFTER-SAVE refused "+code+" "+width,async()=>{
    const two=await openTwo(width), p=two.page;
    try{
      const endpoint="**/api/admin/leadgen/dyn/l8/offers/"+new URL(p.url()).pathname.split("/").pop();
      const calls:string[]=[];
      let down=true;
      await p.route(endpoint,async route=>{
        const method=route.request().method();
        calls.push(method);
        if(!down) return route.fallback();
        if(method==="GET")return route.abort();
        await route.fulfill({status:code,json:{error:"private server detail"}});
      });
      await setPriceA(p,"17.99");await toTop(p);
      await saveButton(p).first().click();
      const expected=code===422?"Not saved. Try again.":LOST;
      const state=await until(p,()=>standing(p),s=>s.says.includes(expected)&&!s.saving,STOP);
      const draft=await field(planA(p),"Regular price").inputValue();
      const rows:Results={};
      check(rows,"refused","Save fails "+code,[state,draft],expected+" and retained draft",
        state.says.includes(expected)&&!state.says.includes("private server detail")&&draft==="17.99"&&!!state.dot);
      down=false;calls.length=0;
      await press(two,"Save again",SAVED);
      check(rows,"refused","Retry",calls,"one write, reading first after uncertainty",
        calls.filter(m=>m!=="GET").length===1 && (code===422||calls[0]==="GET") && (await two.stored()).products[0].regular_cents===1799);
      report(rows,"refused");
    }finally{await two.close();}
  },120000);
});
