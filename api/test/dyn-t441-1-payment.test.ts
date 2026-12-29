import { describe } from "vitest";
import type { Dialog, Page } from "playwright";
import { widths, visit } from "./helpers/dyn-t441-cases";
import { design, field, focus, labelsLook, panel, purchase, short } from "./helpers/dyn-t441-screen";
import { openWorld, settle, showPayment } from "./helpers/dyn-t244-offer";
import { addRate } from "./helpers/dyn-t242-offer";
import { ADDRESS, checkButton, forecast, idTable, keysFor, pick, showForecast, showKeys } from "./helpers/dyn-t342-b";
import { fold, forecastAddress, all } from "./helpers/dyn-t283-payment";
import { pressSave, within } from "./helpers/dyn-t275-number";
import { goodAuction, launch, toSettings } from "./helpers/dyn-t342-a-launch";
import { QUESTION } from "./helpers/dyn-t254";
import { REFUSED, openWire, save } from "./helpers/dyn-t344-offer";
import { LINE, LOST, SAVED } from "./helpers/dyn-t278";

describe("piece 5", () => {
  for (const width of widths) visit(width,[1,8,18],async row => {
    const w = await openWorld(width), p = w.page;
    try {
      await showKeys(p);
      await row(18,"Keys and test",async check => {
        const ready = p.getByText("Ready to go live?",{exact:true}).filter({visible:true}).first().locator("xpath=ancestor::*[@data-insp-control][1]");
        await within(async()=> (await ready.innerText()).includes("Live keys"),5000);
        const style = await ready.evaluate((e:any)=>{
          let card = false;
          for(let a=e; a && !a.matches("[data-insp-tab]"); a=a.parentElement){
            if((globalThis as any).getComputedStyle(a).borderRadius==="9px" && (globalThis as any).getComputedStyle(a).backgroundColor==="rgb(255, 255, 255)") card=true;
          }
          const sizes = [...e.querySelectorAll("*")].filter(x=>x.checkVisibility() && !x.childElementCount && x.textContent.trim() && x.textContent.trim()!=="Ready to go live?").map(x=>(globalThis as any).getComputedStyle(x).fontSize);
          return {card,sizes};
        });
        check("Ready to go live?",style,"one card and 11.5px rows",style.card && style.sizes.length>0 && style.sizes.every(s=>s==="11.5px"));
        await design(ready,"ready",check);
      });
      await row(1,"Keys and test",async check => {
        const button = checkButton(p);
        for(const key of ["Space","mouse","Enter"]) {
          if(key==="mouse") await button.click();
          else { await button.focus(); await p.keyboard.press(key); }
          const done = await within(async()=>await button.isEnabled() && (await idTable(p))?.rows.length,6000);
          check("Check IDs "+key,await p.evaluate(()=>(globalThis as any).document.activeElement?.tagName),"results and focus on Check IDs",done && await focus(button));
        }
      });
      await row(8,"Keys and test",async check => {
        for(const mode of ["Test","Live"] as const) {
          await keysFor(p,mode); await p.reload(); await showKeys(p);
          const selected = await p.locator("[data-p17-option][aria-pressed=true]:visible").allInnerTexts();
          const stored = await w.stored() as {mode?:string};
          check(mode+" reload",[selected,stored.mode,w.sent],mode+" selected with offer still Live",selected.includes(mode) && stored.mode==="live" && !w.sent.length);
        }
      });
    } finally { await w.close(); }
  });
});

describe("piece 6", () => {
  for(const width of widths) visit(width,[1],async row=>{
    await row(1,"Funnel version settings",async check=>{
      await launch("funnel-settings","T441.1-1 version Save",width,async (t:{p:Page;r:{sent:{status:number}[]}})=>{
        const next = await goodAuction(t,"T441 settings");
        await t.p.reload(); await toSettings(t);
        const {p} = t, button = p.locator("[data-funnel-settings-save]:visible").first();
        const box = p.locator("#lg-auction-id:visible").first();
        const other = await box.evaluate((e:any, id:string)=>[...e.options].find(o=>o.value===id)?.value, String(next));
        if(other === undefined) throw Error("no other version setting available");
        await box.selectOption(other);
        const n = t.r.sent.length;
        await button.focus(); await p.keyboard.press("Space");
        const done = await within(()=>t.r.sent.length>n && t.r.sent.slice(n).every(r=>r.status>=200 && r.status<300),10000);
        await p.waitForTimeout(600); await settle(p);
        const active = await p.evaluate(()=> {
          const e = (globalThis as any).document.activeElement;
          return e && e !== (globalThis as any).document.body ? [e.textContent?.trim(), e.getAttribute("aria-label"),e.getAttribute("title"), e.hasAttribute("data-funnel-settings-save")] : null;
        });
        check("Save",active,"focus on Save or the Settings opener after closing",done && !!active && (active[3]===true || /Settings/i.test(active.slice(0,3).join(" "))));
      });
    });
  }," version");
});

describe("piece 7", () => {
  for(const width of widths) visit(width,[5,16,7],async row=>{
    const w = await openWorld(width), p=w.page;
    try {
      await showPayment(p);
      await row(7,"Payment settings",async check=>{
        await fold(p,"Payment settings");
        for(const f of await all(p,"offer-payment-settings")) check("open",f.says,f.rule,false);
        await pick(p,"On"); await forecastAddress(p).fill(ADDRESS);
        const prompts:string[]=[];
        p.removeAllListeners("dialog");
        p.on("dialog",async d=>{prompts.push(d.message()); await d.dismiss();});
        await pick(p,"Offer forecast");
        if(!prompts.length) await pressSave(w);
        await settle(p);
        const stored=JSON.stringify(await w.stored()).includes(ADDRESS);
        const text = prompts.join(" ")+" "+(await p.locator('[role=dialog]:visible,[role=alert]:visible').allInnerTexts()).join(" ");
        const warned=/address|forecast|url/i.test(text) && /forget|drop|lose|discard|clear|remove|won.t|not .*sav/i.test(text);
        check("On, type address, Offer forecast, Save",[text,stored,w.sent],"address stored or warned before discarding",stored || (warned && !w.sent.length));
        if(stored) {
          await w.reload(); await showForecast(p);
          const f = await forecast(p);
          check("reload",f,"Offer forecast and original address",f.text===ADDRESS && f.picked.includes("Offer forecast"));
        }
      });
      p.removeAllListeners("dialog"); p.on("dialog",d=>void d.accept());
      await w.reload(); await showPayment(p);
      await row(5,"Currency display",async check=>{
        await fold(p,"Currency display"); await addRate(p).click();
        await field(p.locator("[data-l8-rate]:visible").first(),"currency").fill("USD");
        await p.keyboard.press("Tab"); await short(p.locator("[data-l8-own-currency]:visible").first(),check);
        await design(panel(p,"Currency display"),"saved-rate",check);
      });
      await row(5,"Purchase labels",async check=>{
        const at = await purchase(p);
        await short(at.locator("[data-l8-label-note]").first(),check);
      });
      await row(16,"Payment",async check=>{
        const at = await purchase(p);
        await field(at,"label_name").fill("purchase_source_for_the_whole_family_and_all_guides");
        await labelsLook(at,width,"saved-labels",check);
      });
    } finally { await w.close(); }
  });
});

describe("piece 8", () => {
  for(const width of widths) visit(width,[7],async row=>{
    const w=await openWire(width), {page:p,two}=w;
    try {
      await showForecast(p);
      await row(7,"Forecast On",async check=>{
        await pick(p,"On"); await forecastAddress(p).fill(ADDRESS);
        w.refuseNext(); const error = await save(p,REFUSED);
        check("Save refused",[error,await forecast(p)],REFUSED+" and address kept",!error && (await forecast(p)).text===ADDRESS && !(await p.locator("body").innerText()).includes("x".repeat(50)));
        w.offline(true); const lost=await save(p,LOST); w.offline(false);
        check("no connection",lost,LOST,!lost);
        const seen:string[]=[];
        p.on("request",r=>{if(/\/dyn\/l8\/offers\//.test(r.url())) seen.push(r.method());});
        const message=await save(p,SAVED,2);
        check("Save twice",[seen,message],"read first, one write",!message && seen[0]==="GET" && seen.filter(m=>m!=="GET").length===1);
        await two.reload(); await showForecast(p);
        check("reload",await forecast(p),"On with address",(await forecast(p)).text===ADDRESS && (await forecast(p)).picked.includes("On"));
      });
      await row(7,"Forecast Off",async check=>{
        w.offline(false); await pick(p,"Off"); two.loseNext(); const n=two.asked.length;
        const lost=await save(p,LOST), msg=await save(p,SAVED), data=(await two.stored()).payment_settings.ltv;
        check("lose stored reply",[msg,data],"Off with address, confirmed once",!lost && !msg && !data.enabled && data.url===ADDRESS && two.asked.length===n+1);
        await two.reload(); await showForecast(p); await pick(p,"On"); await forecastAddress(p).fill(ADDRESS+"2");
        await two.store(o=>{o.payment_settings.ltv.url=ADDRESS+"3";},"other address");
        const stale=await save(p,LINE);
        check("Save after other window",[stale,await forecast(p)],LINE+" and both addresses kept",!stale && (await forecast(p)).text===ADDRESS+"2" && (await two.stored()).payment_settings.ltv.url===ADDRESS+"3");
      });
    } finally { await two.close(); }
  }," save");
});

const files = /\/dyn\/l10\/site-files(?:\?|$)/;
async function apple(p:Page) {
  await showPayment(p); await fold(p,"Apple Pay domains");
  const at=panel(p,"Apple Pay domains"), site=at.locator("[data-p17-site]").first(), text=at.locator("[data-p17-file-text]"), save=at.locator("[data-p17-save-file]");
  await site.waitFor();
  return {at,site,text,save};
}
describe("piece 9", () => {
  for(const width of widths) visit(width,[2,3],async row=>{
    const w=await openWorld(width), p=w.page;
    try {
      const {at,site,text,save}=await apple(p);
      await row(2,"Apple Pay domains",async check=>{
        const style=await text.evaluate((e:any)=>[(globalThis as any).getComputedStyle(e).padding,(globalThis as any).getComputedStyle(e).borderRadius]);
        check("file",style,"6px 8px padding, 7px corners",style.join("/") === "6px 8px/7px");
        await design(at,"apple-pay",check);
      });
      p.removeAllListeners("dialog");
      const asked:string[]=[];
      const stay=async (d:Dialog)=>{asked.push(d.type());await d.dismiss();};
      p.on("dialog",stay);
      for(const what of ["text","site"]) await row(3,"Apple Pay "+what,async check=>{
        if(!await text.isVisible()) await apple(p);
        const before=await site.isChecked();
        if(what==="text") await text.fill("stripe-file-441"); else await site.click();
        asked.length=0;
        await p.reload().catch(e=>{if(!asked.length) throw e;});
        const kept=asked.includes(QUESTION) && (what==="text" ? await text.inputValue()==="stripe-file-441" : await site.isChecked()!==before);
        check("reload, Stay",[asked,kept],"beforeunload and draft preserved",kept);
        p.off("dialog",stay); p.once("dialog",d=>void d.accept());
        await p.reload(); p.removeAllListeners("dialog"); p.on("dialog",stay); await apple(p);
      });
      await row(3,"Apple Pay site change",async check=>{
        await text.fill("draft-441"); const before=await site.isChecked();
        asked.length=0; await site.click();
        const cancel=p.getByRole("button",{name:/^(Stay|Cancel|Keep editing)$/}).filter({visible:true}).first();
        const dialog=await cancel.isVisible();
        if(dialog) await cancel.click();
        check("switch site and cancel",[asked,dialog,await site.isChecked()],"warning and both values kept",(dialog || asked.includes("confirm")) && await site.isChecked()===before && await text.inputValue()==="draft-441");
      });
      p.removeAllListeners("dialog"); p.on("dialog",d=>void d.accept());
      await w.reload(); await apple(p);
      await row(2,"Save file",async check=>{
        const writes:string[]=[];
        p.on("request",r=>{if(files.test(r.url()) && r.method()==="PUT") writes.push(r.postData()||"");});
        await site.click(); const enabled=await site.isChecked();
        await text.fill("file-441");
        await save.dblclick(); await within(()=>save.isEnabled(),5000);
        check("double press",writes,"one separate file PUT",writes.length===1 && !w.sent.length);
        await w.reload(); await apple(p);
        check("reload",[await text.inputValue(),await site.isChecked()],"file and switch restored",await text.inputValue()==="file-441" && await site.isChecked()===enabled);
      });
    } finally {await w.close();}
  });
});

describe("piece 13",()=>{
  for(const width of widths) visit(width,[2],async row=>{
    const w=await openWorld(width),p=w.page;
    try {
      const {text,site,at,save:button}=await apple(p);
      const traffic:string[]=[];
      let way="pass";
      await p.route(files,async route=>{
        const method=route.request().method();
        traffic.push(method);
        if(way==="offline") return route.abort("internetdisconnected");
        if(method==="PUT" && way==="refuse") return route.fulfill({status:422,json:{error:"private server detail"}});
        if(method==="PUT" && way==="lost") {
          await route.fetch(); way="pass"; return route.abort("failed");
        }
        return route.fallback();
      });
      const status=()=>at.locator("[role=status]:visible,[role=alert]:visible").allInnerTexts().then(a=>a.join(" ").trim());
      const send=async (how:string,want:string)=>{
        traffic.length=0; way=how;
        await button.click();
        await within(async()=>await button.isEnabled() && (await status()).includes(want),5000);
        return await status();
      };
      await row(2,"File refusal",async check=>{
        if(!await site.isChecked()) await site.click();
        await text.fill("apple-441");
        const said=await send("refuse",REFUSED);
        check("Save file",said,REFUSED+" without server detail and draft kept",said===REFUSED && await text.inputValue()==="apple-441" && await site.isChecked());
        const lost=await send("offline",LOST);
        check("no connection",lost,LOST,lost===LOST && await text.inputValue()==="apple-441");
        const ok=await send("pass","Saved");
        check("Save file again",[ok,traffic],"GET before one PUT",ok.startsWith("Saved") && traffic[0]==="GET" && traffic.filter(m=>m==="PUT").length===1);
      });
      await row(2,"File answer lost",async check=>{
        await text.fill("answer-lost-441");
        let said=await send("lost",LOST);
        const sent = traffic.slice();
        if(said===LOST) { said=await send("pass","Saved"); traffic.unshift(...sent); }
        check("Save file",[said,traffic],"one write and confirmation by read",said.startsWith("Saved") && traffic.includes("GET") && traffic.filter(m=>m==="PUT").length===1);
        way="pass"; await w.reload(); await apple(p);
        check("reload",await text.inputValue(),"answer-lost-441",await text.inputValue()==="answer-lost-441");
      });
      await row(2,"Other window",async check=>{
        const second=await p.context().newPage();
        try {
          await second.goto(p.url());
          const other=await apple(second);
          await text.fill("first-draft-441");
          await other.text.fill("other-file-441"); await other.save.click();
          const written=await within(async()=> (await other.at.innerText()).includes("Saved"),5000);
          const said=await send("pass",LINE);
          await second.reload(); await apple(second);
          check("Save stale file",[said,await other.text.inputValue()],LINE+" with draft and other file kept",written && said.includes(LINE) && await text.inputValue()==="first-draft-441" && await other.text.inputValue()==="other-file-441");
        } finally {await second.close();}
      });
    } finally {await w.close();}
  }," file recovery");
});
