import { describe } from "vitest";
import { widths, visit } from "./helpers/dyn-t441-cases";
import { design, field, focus, labelsLook, panel, purchase, rect, short } from "./helpers/dyn-t441-screen";
import { add, find, flip, openMores, part, pick, picked, put, saveAtHead, setFold, shop, start, staticLabel } from "./helpers/dyn-t282";
import { pressSave } from "./helpers/dyn-t282-press";
import { settle, showPayment } from "./helpers/dyn-t244-offer";
import { addRate } from "./helpers/dyn-t242-offer";
import { QUOTE_HINT, fold } from "./helpers/dyn-t283-payment";
import { LONG_PLAN } from "./helpers/dyn-t342-b";
import { within } from "./helpers/dyn-t275-number";

describe("piece 10", () => {
  for(const width of widths) visit(width,[9,19,20],async row=>{
    const w=await start(width), p=w.page;
    try {
      await shop(w); await put(p,"Product name",LONG_PLAN); await openMores(p);
      const plan=p.locator("[data-l8-product]:visible").first();
      await row(9,"New offer",async check=>{
        const lines=await plan.locator(":scope > .form-help:visible").allInnerTexts();
        check("Regular price 24.99",lines,"price and interval below price",lines.some(l=>l.includes("USD 24.99") && l.includes("/ 4 weeks")));
        const unit=await find(p,"bar","Period unit");
        const once=unit && part(unit,"One-time");
        check("Subscription",await unit?.innerText(),"One-time unavailable",!!unit && !await part(unit,"One time").count() && (!once || !await once.count() || await once.isDisabled()));
        await pick(p,"Kind","One-time");
        const selected=await picked(p,"Period unit");
        check("One-time",selected,"One-time",selected.words==="One-time");
        await pick(p,"Kind","Subscription");
        await design(plan,"new-plan",check);
      });
      await row(20,"New Value forecast",async check=>{
        await setFold(p,"Value forecast",true);
        const group=panel(p,"Value forecast"), words=await group.innerText();
        check("open",words,"Use forecast and Longest wait (ms)",words.includes("Use forecast") && words.includes("Longest wait (ms)") && !words.includes("Wait at most"));
        await design(group,"new-value",check);
      });
      await row(20,"New Payment settings",async check=>{
        await setFold(p,"Payment settings",true);
        const group=panel(p,"Payment settings"), words=await group.innerText();
        const bar=await find(p,"bar","Payment value forecast");
        const options=await bar?.locator("button").allInnerTexts();
        check("open",[words,options],QUOTE_HINT+" and Offer forecast / On / Off",words.includes(QUOTE_HINT) && options?.map(t=>t.trim()).join("|")==="Offer forecast|On|Off");
        const head=await rect(group.locator(":scope > summary")), first=await rect(group.locator(".form-label:visible").first());
        check("first setting",first.y-head.end,"3 to 16 px after summary",first.y-head.end>=3 && first.y-head.end<=16);
        await design(group,"new-payment",check);
      });
      await row(19,"New Payment settings",async check=>{
        await setFold(p,"Payment settings",true);
        for(const name of ["Plan source","Buyer identity","PayPro delivery","Code kind"]) {
          if(name==="Code kind") { await setFold(p,"Codes",true); await add(p,"code"); await openMores(p); }
          const bar=await find(p,"bar",name);
          const info=bar && await bar.locator("button:visible").evaluateAll((es:any[])=>es.map(e=>({
            name:e.textContent, picked:e.getAttribute("aria-pressed"), color:(globalThis as any).getComputedStyle(e).backgroundColor, top:e.getBoundingClientRect().top
          })));
          check(name,info,"one bar with one navy selection",!!info && info.length===(name==="PayPro delivery"?3:2) && new Set(info.map(b=>b.top)).size===1 && info.filter(b=>b.picked==="true" && b.color==="rgb(27, 58, 92)").length===1);
          if(bar) await design(bar,"new-"+name.replaceAll(" ","-"),check);
        }
      });
      await row(9,"New Payment settings",async check=>{
        const disabled=await panel(p,"Payment settings").locator("input:disabled:visible").evaluateAll((es:any[])=>es.filter((e:any)=>!e.getAttribute("aria-describedby") && !e.placeholder && !e.parentElement.querySelector(".form-help")).map((e:any)=>e.name));
        check("open",disabled,"reason for each unavailable box",!disabled.length);
      });
    } finally { await w.close(); }
  });
});

describe("piece 11", () => {
  for(const width of widths) visit(width,[5,17,9],async row=>{
    const w=await start(width), p=w.page;
    try {
      await shop(w);
      await row(5,"New currency display",async check=>{
        await setFold(p,"Currency display",true); await addRate(p).click();
        const at=panel(p,"Currency display");
        await field(at,"currency").fill("USD"); await p.keyboard.press("Tab");
        await short(at.locator("[data-l8-own-currency]").first(),check);
        await design(at,"new-rate",check);
      });
      await row(5,"New purchase label",async check=>{
        const at=await purchase(p); await short(at.locator("[data-l8-label-note]").first(),check);
      });
      await row(17,"New purchase labels",async check=>{
        const at=await purchase(p);
        await field(at,"label_name").fill("purchase_source_for_the_whole_family_and_all_guides");
        await labelsLook(at,width,"new-labels",check);
      });
      await row(17,"New static labels",async check=>{
        await staticLabel(p,"origin","spring");
        const at=panel(p,"Static labels");
        const boxes=await Promise.all(["static_name","static_value","ab_variant_var"].map(n=>rect(field(at,n))));
        const remove=await rect(at.getByRole("button",{name:/Remove static label/i}).first());
        const variable=await rect(at.getByRole("button",{name:/Variable/i}).first());
        const gaps=[remove.y-boxes[1]!.end,variable.y-boxes[2]!.end];
        check("Add static label",[boxes,remove,variable],"equal widths and smaller buttons 4–8px below",boxes.every(b=>Math.abs(b.width-boxes[0]!.width)<1) && remove.width<boxes[0]!.width && gaps.every(g=>g>=4 && g<=8));
        await design(at,"new-static",check);
      });
      await row(9,"New purchase label targets",async check=>{
        await shop(w);
        const group=await purchase(p);
        await field(group,"label_name").fill("origin");
        const value=field(group,"label_value");
        if(await value.isEnabled()) await value.fill("spring");
        for(const name of ["customer","subscription","payment"]) {
          const box=field(group,name);
          if(await box.isChecked()) await box.locator("..").click();
        }
        await (await saveAtHead(p)).click();
        const error=group.locator(".form-error:visible,[role=alert]:visible").first();
        await within(()=>error.isVisible(),5000);
        const last=await rect(field(group,"payment").locator("..")), note=await rect(error);
        check("Save with all three off",[last,note],"refusal below the switch group",note.y>=last.end && note.y-last.end<=16);
      });
      await row(9,"New static labels",async check=>{
        await shop(w); await staticLabel(p,"","spring");
        const result=await pressSave(w,"Static label name");
        check("Save empty name",result,"open fold and focus on refused name",!result.left && !result.made.length && await field(p,"static_name").isVisible() && await focus(field(p,"static_name")));
      });
      await row(9,"New Codes",async check=>{
        await shop(w); await flip(p,"Link codes",false); await flip(p,"Any promo code",true);
        await (await saveAtHead(p)).click(); await settle(p);
        const words=await p.locator("[role=alert]:visible,.form-error:visible,[aria-invalid=true]:visible").allInnerTexts();
        check("Save Any promo code without Link codes",words,"Any promo code needs Link codes and Stripe.",words.some(s=>s.includes("Any promo code needs Link codes and Stripe.")) && !words.join(" ").includes("Promotion codes from the link"));
      });
    } finally {await w.close();}
  }," new");
});

describe("piece 12", () => {
  for(const width of widths) visit(width,[6],async row=>{
    const w=await start(width), p=w.page, long="Family membership including the full library and guided courses";
    try {
      await row(6,"Fallback offer",async check=>{
        const ids:string[]=[];
        for(const name of ["Primary",long,"Family","Family"]) {
          await shop(w); await put(p,"Offer name",name);
          const result=await pressSave(w,"Offer name");
          if(result.made.length!==1) throw Error("Save "+name+" returned "+JSON.stringify(result));
          ids.push(result.made[0]!);
        }
        await p.goto(new URL("/admin/leadgen/dyn/l8/offers/"+ids[0],p.url()).href);
        await showPayment(p); await fold(p,"Payment settings");
        const list=field(p,"fallback_offer_id");
        const entries=await list.locator("option").evaluateAll((es:any[])=>es.map((e:any)=>[e.value,e.text.trim()] as [string,string]));
        const names=ids.slice(1).map(id=>entries.find(a=>a[0]===id)?.[1] || "");
        check("open choices",names,"plain unique name and distinct suffixes without IDs",names[0]===long && names.slice(1).every(n=>n.startsWith("Family") && n.length>6) && names[1]!==names[2] && !names.join("").includes("lgpo_"));
        await list.selectOption(ids[1]!);
        await within(async()=>await list.getAttribute("title")===long,2000);
        check("select long name",await list.getAttribute("title"),long,await list.getAttribute("title")===long);
        await design(panel(p,"Payment settings"),"fallback",check);
        const save=p.locator("button[data-insp-host-save]:visible");
        await save.click();
        await within(async()=>/Saved\./.test(await p.locator("body").innerText()),5000);
        await p.reload(); await showPayment(p); await fold(p,"Payment settings");
        check("Save and reload",await list.inputValue(),"same fallback by ID",await list.inputValue()===ids[1]);
      });
    } finally {await w.close();}
  });
});
