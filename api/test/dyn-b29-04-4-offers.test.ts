import { describe, expect, it } from "vitest";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";
import { OFFER_EDITOR_SCRIPT_V2 as saved, OFFER_EDITOR_SCRIPT_NEW as fresh } from "../src/admin/leadgen/dynamic/l8/ui-offer-script";
import { builderStyles } from "../src/admin/leadgen/builder-design";
import { planDescriptions } from "../src/admin/leadgen/dynamic/l8/ui-offer-settings";
import { formatMoney } from "../src/public/leadgen/dynamic/l9/client/price";

const bad=["0.299,00","0,299.00","012.345,00"];
const cut=(s:string,a:string,b:string)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
it("PRICE-LEADING-ZERO-PLANS • new and saved Regular price, First price and list Price",()=>{
  for(const script of [fresh,saved]) for(const label of ["Regular price","First price","Price"]) {
    const ctx:any={getComputedStyle:()=>({display:"block"})};
    runInNewContext(cut(script,"function readPrice(box)","// On leaving,")+cut(script,"function boxShown(","return null;\n  }")+"return null;\n  }",ctx);
    for(const value of [...bad,"1.299,00"]){
      const box:any={value,willValidate:true,labels:[{querySelector:()=>({textContent:label})}],
        hasAttribute:()=>false,getAttribute:()=>"",closest:()=>null,
        setCustomValidity(s:string){this.validationMessage=s;this.validity={valid:!s,customError:!!s};}};
      ctx.readPrice(box);
      const result=ctx.refusedBox({querySelectorAll:()=>[box]},{});
      if(bad.includes(value))expect(result?.message).toBe(label+": enter a price like 1299.00.");
      else expect([result,box.value]).toEqual([null,"1299.00"]);
    }
  }
});
it.each(["archive","duplicate"])("OFFER-ARCHIVE-WORDS • refused %s keeps Shop and hides server words",async action=>{
  const status={textContent:"",setAttribute(){}},fields={disabled:false};
  const ctx:any={form:{getAttribute:()=>"/shop"},offerId:"shop",fields,status,clearIssues(){},readOffer:()=>({name:"Shop"}),
    fetch:async()=>Response.json({error:"server_word"},{status:400}),showIssues:(issues:any[])=>status.textContent=issues[0].message};
  runInNewContext(cut(saved,"function persist(action","form.addEventListener('submit'"),ctx);
  await ctx.persist(action);
  expect([fields.disabled,status.textContent]).toEqual([false,"Could not "+action+" the offer. Try again."]);
});
it("R8-103 • Old Club explains how to fix the one-time main product",()=>{
  const [rule]=planDescriptions([{key:"old",name:"Old Club",kind:"one_time",addon:false,regular_cents:1200,
    labels:[],provider_ref:"price_old",interval:{unit:"once",count:1}}],{provider:"stripe"},true);
  expect(rule?.invalid).toBe(true);
  expect(rule?.full).toContain("Turn on Add-on or choose a subscription.");
  const template=readFileSync("src/admin/leadgen/dynamic/l8/ui-offers.ts","utf8");
  expect(template).toMatch(/data-l8-plan-rule[^>]*role="alert"/);
});
it("B131 • Decimals 3 shows 1.200 and 1 shows 1.2",()=>{
  const money=(decimals:number)=>formatMoney(100,{code:"USD",display:"EUR",rate:1.2,decimals});
  expect([money(3),money(1)]).toEqual(["€1.200","€1.2"]);
});
it("OFFER-BAR-SCROLLS-AWAY • product name and Save stay in sight",()=>{
  expect(builderStyles).toMatch(/#l8-offer \[data-insp-native=product-offer\]\{\s*& \.builder-head\{position:sticky/);
});
it("OFFER-REFUSAL-OTHER-PLACES • scroll past both headers to the first refusal",()=>{
  expect(cut(saved,"function placeIssue(","form.captureOffer")).toContain(".builder-head");
});
it("OFFER-PRICE-LINE-STALE • while 29.99 is typed the line follows the price",()=>{
  const ctx:any={form:{addEventListener:(name:string,f:any)=>ctx[name]=f},all:()=>[]};
  runInNewContext(cut(saved,"var shortPlanPrice =","function persist(action").split("var unsure =")[0]!.split("function saveFetch")[0]!.split("function plainNumber")[0]!.split("function refusedOfferBox")[0]!.split("function boxShown")[0]!,ctx);
  let value="";
  ctx.refreshPlanPrices=()=>{value=ctx.shortPlanPrice({regular_cents:2999,interval:{count:4,unit:"week"}},undefined,"USD");};
  ctx.input({target:{name:"regular"}});expect(value).toContain("USD 29.99");
});
describe.skipIf(process.env.B29_BROWSER!=="1").each([390,1280] as const)("%ipx",width=>{
  it("Leading zeros at all five boxes and 1.299,00 accepted",async()=>{
    const s=await import("./helpers/dyn-t244-offer"), n=await import("./helpers/dyn-t258-new-offer");
    for(const target of [s.regular(),s.firstPrice(),s.inSale()]){
      const w=await s.openWorld(width);
      try{
        await target.prepare(w.page);
        for(const typed of bad)expect(s.faults(target.name,await s.trial(w,target,typed,{said:s.like(target.name)}))).toEqual([]);
        expect(s.faults(target.name,await s.trial(w,target,"1.299,00",{shown:"1299.00",cents:129900}))).toEqual([]);
      }finally{await w.close();}
    }
    const w=await n.openWorld(width);
    try{for(const name of n.NAMES){
      await n.fresh(w);const box=n.box(w.page,name),said=s.like(name);
      for(const typed of bad)expect(n.stopFaults(await n.press(w,box,typed,said),said)).toEqual([]);
      expect(n.madeFaults(await n.press(w,box,"1.299,00",""),name,129900)).toEqual([]);
    }}finally{await w.close();}
  },360000);
  it("PURCHASE-LABELS-CUT-390 and OFFER-BAR-SCROLLS-AWAY • whole at the bottom",async()=>{
    const {openWire}=await import("./helpers/dyn-t344-offer"),{showPayment,saveButton}=await import("./helpers/dyn-t242-offer");
    const {notWhole}=await import("./helpers/dyn-t253");
    const w=await openWire(width);
    try{
      await showPayment(w.page);
      const fold=w.page.locator("summary:visible").filter({hasText:/Purchase labels/}).first();
      await fold.click();await fold.evaluate(el=>el.scrollIntoView({block:"center"}));expect(await notWhole(fold)).toBe("");
      await w.page.evaluate("scrollTo(0,document.documentElement.scrollHeight)");await w.page.waitForTimeout(400);
      expect(await notWhole(saveButton(w.page))).toBe("");
    }finally{await w.two.close();}
  },90000);
  it("OFFER-SHIFT-TAB-SAVE • Tab and Shift+Tab reach Save",async()=>{
    const {openWire,setPriceA}=await import("./helpers/dyn-t344-offer"),{saveButton}=await import("./helpers/dyn-t242-offer");
    const w=await openWire(width);
    try{
      await setPriceA(w.page,"19.99");const save=saveButton(w.page);
      for(const [out,back] of [["Tab","Shift+Tab"],["Shift+Tab","Tab"]] as const){
        await save.focus();await w.page.keyboard.press(out);await w.page.keyboard.press(back);
        expect(await save.evaluate(e=>e===document.activeElement)).toBe(true);
      }
    }finally{await w.two.close();}
  },90000);
  it("REFUSAL-TESTS-MORE • Buyer identity put back, stored App account saved as Email address",async()=>{
    const {openShop,showPayment,saveButton}=await import("./helpers/dyn-t242-offer");
    const shop=await openShop({appAccount:true});
    try{
      const {page}=await shop.offerEditor("stripe");await page.setViewportSize({width,height:width===390?844:900});await showPayment(page);
      const group=page.getByRole("group",{name:"Buyer identity"});
      for(const value of ["Email address","App account","Email address"]){
        await group.getByText(value,{exact:true}).click();await page.waitForTimeout(250);
        expect(await saveButton(page).getAttribute("aria-disabled")).toBe(String(value==="App account"));
      }
      await saveButton(page).click();await page.getByText("Saved.",{exact:true}).first().waitFor();await page.reload();await showPayment(page);
      expect(await group.getByText("Email address",{exact:true}).getAttribute("aria-pressed")).toBe("true");
    }finally{await shop.close();}
  },90000);
  it("CHECK-VALUE-NO-NAME and REFUSAL-TESTS-MORE • Check this value 4 px below the box, both lines clear",async()=>{
    const {openWire,setPriceA,plans}=await import("./helpers/dyn-t344-offer"),{saveButton}=await import("./helpers/dyn-t242-offer");
    const w=await openWire(width);
    try{
      const box=plans(w.page).first().locator("[name=regular]"),before=await box.inputValue();
      await setPriceA(w.page,"18.99");
      await w.page.route("**/dyn/l8/offers/*",r=>r.request().method()==="PUT"?r.fulfill({status:400,json:{issues:[{code:"invalid_value",path:"products[0].regular_cents"}]}}):r.fallback());
      await saveButton(w.page).click();const line=w.page.locator(".l8-issue:visible").first();await line.waitFor();
      expect(await line.innerText()).toBe("Check this value and try again.");
      expect(Math.round((await line.boundingBox())!.y-await box.evaluate(e=>e.getBoundingClientRect().bottom))).toBe(4);
      await box.fill(before);await w.page.waitForTimeout(300);expect(await w.page.getByText("Check this value and try again.",{exact:true}).filter({visible:true}).count()).toBe(0);
    }finally{await w.two.close();}
  },90000);
});

describe.skipIf(process.env.B29_BROWSER!=="1").each([390,1280] as const)("Prices and Payment at %i",width=>{
  it.each([
    ["Coupon ID","item_ref","price_lists[0].items[0].provider_ref","SALE2"],
    ["Starts","starts_at","price_lists[0].starts_at","2030-01-01T09:00"],
    ["Ends","ends_at","price_lists[0].ends_at","2030-02-01T09:00"],
    ["Code","code","codes.items[0].code","SPRING"],
    ["Static label name","static_name","label_settings.static.order","order"],
  ])("OFFER-REFUSAL-OTHER-PLACES • %s, box and message below Save, both lines clear",async(_,name,path,value)=>{
    const h=await import("./helpers/dyn-t244-offer"),{notWhole}=await import("./helpers/dyn-t253");
    const w=await h.openWorld(width),p=w.page;
    try{
      if(name==="static_name"||name==="code"){
        if(name==="static_name")await h.showPayment(p);else await h.showPrices(p);
        const add=p.locator('[data-l8-action="add-'+(name==="code"?"code":"static-label")+'"]').first();
        await add.evaluate(e=>{for(let a=e.parentElement;a;a=a.parentElement)if(a.tagName==="DETAILS")a.setAttribute("open","");});
        await add.click();
      }else{
        await h.newList(p);await h.listPrice(p).fill("12.99");
      }
      const box=p.locator('[name="'+name+'"]:visible').first();
      if(name==="static_name"){
        await box.fill("source");
        await p.locator("[name=static_value]:visible").first().fill("Shop");
      }else if(name==="code"){
        await box.fill("WINTER");
        await p.locator("[name=code_kind]").first().selectOption("referral",{force:true});
      }else{
        await p.locator("[name=starts_at]:visible").first().fill("2029-01-01T09:00");
        await p.locator("[name=ends_at]:visible").first().fill("2031-01-01T09:00");
      }
      await h.saveButton(p).click();
      await p.locator("[data-insp-host-status]").filter({hasText:"Saved."}).waitFor();
      const before=await box.inputValue();
      await box.fill(value);
      await p.route("**/dyn/l8/offers/*",r=>r.request().method()==="PUT"?r.fulfill({status:400,json:{issues:[{code:"invalid_value",path}]}}):r.fallback());
      await h.saveButton(p).click();
      const line=p.locator(".l8-issue:visible").first();await line.waitFor();
      const label=box.locator("xpath=ancestor::label[1]");
      for(const el of [label,box,line])expect(await notWhole(el)).toBe("");
      expect((await label.boundingBox())!.y).toBeGreaterThan(await h.saveButton(p).evaluate(e=>e.closest(".builder-head")!.getBoundingClientRect().bottom));
      await box.fill(before);await p.waitForTimeout(300);
      expect(await p.locator(".l8-issue:visible,[data-insp-host-status][role=alert]:visible").count()).toBe(0);
    }finally{await w.close();}
  },100000);
});
