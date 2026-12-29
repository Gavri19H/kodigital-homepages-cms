import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openWorld, type World, typeIn, regular, showPlans, showPayment, saveButton, addExtra, settle, until, STOP, ANSWER } from "./helpers/dyn-t244-offer";
import { fold } from "./helpers/dyn-t283-payment";

for (const width of [390,1280] as const) describe(width === 390 ? "piece 3" : "piece 4", () => {
  let w: World;
  beforeAll(async () => { w = await openWorld(width); }, 60_000);
  afterAll(async () => { await w?.close(); });
  const price = () => regular().box(w.page);
  const brief = () => w.page.locator("[data-l8-product]:visible > p.form-help").first().innerText();
  const saved = async () => {
    await saveButton(w.page).click();
    await w.page.getByText("Saved", { exact: true }).filter({visible:true}).first().waitFor({timeout:ANSWER});
    await settle(w.page);
  };
  it(`T478.1-20 S0:OFFER-PRICE-LINE-STALE ${width}`, async () => {
    await showPlans(w.page);
    expect.soft(await brief(),"Original price").toContain("USD 24.99");
    await typeIn(w.page,price(),"29.99");
    await settle(w.page);
    const line = await brief();
    await typeIn(w.page,price(),"24.99");
    expect(/29\.99/.test(line) && !/24\.99/.test(line) || /saved/i.test(line) && /24\.99/.test(line),
      `Typed 29.99, saw "${line}", expected 29.99 or explicitly saved 24.99`).toBe(true);
  });
  it(`T478.1-16 S0:OFFER-LINE-STALE ${width}`, async () => {
    await showPlans(w.page);
    expect.soft(await brief(),"Before Save expected original amount").toContain("USD 24.99");
    await typeIn(w.page,price(),"29.99");
    await saved();
    expect.soft(await brief(),"After Save expected USD 29.99 without the old price").toMatch(/USD 29\.99/);
    expect.soft(await brief()).not.toContain("24.99");
    expect.soft(regular().cents(await w.stored()),"Saved Regular price").toBe(2999);
    await w.reload();
    await showPlans(w.page);
    expect(await price().inputValue(),"Reload Regular price").toBe("29.99");
    expect(await brief()).toContain("USD 29.99");
  },60_000);
  it(`T478.1-21 S0:OFFER-PAYMENT-SETTINGS-GAPS ${width}`, async () => {
    const p = w.page;
    await showPayment(p);
    for (const name of ["Payment settings","Static labels"] as const) {
      await fold(p,name);
      await settle(p);
      const card = p.locator('[data-l8-issue-path="'+(name === "Payment settings"?"payment_settings":"label_settings")+'"]:visible');
      if (name === "Payment settings") {
        const gap = await card.locator("[name=payment_forecast_url]:visible").evaluate(e => {
          const divider = e.closest(".l8-grid")!.nextElementSibling!;
          return parseFloat(getComputedStyle(divider).borderTopWidth) > 0 ?
            divider.getBoundingClientRect().top-e.getBoundingClientRect().bottom : null;
        });
        expect.soft(gap,"Payment forecast address to visible divider, px").toBe(10);
        expect.soft(await card.locator("[name=payment_forecast]:visible option").first().textContent(),"Default choice").toBe("Offer forecast");
      }
      const box = card.locator("input[data-dyn-pick-only]:visible").last();
      const link = box.locator("..").getByText(/^\+\s*Variable$/).filter({visible:true}).first();
      const a = await box.boundingBox(), b = await link.boundingBox();
      expect.soft(a && b && b.y-a.y-a.height,name+" box to + Variable, px").toBe(6);
    }
  },60_000);
  it(`T478.1-18 S0:OFFER-ARCHIVE-WORDS ${width}`, async () => {
    const p = w.page, before = await w.stored(), url = p.url();
    await showPlans(p);
    await typeIn(p,price(),"27.11");
    for (const action of ["duplicate","archive"]) for (const kind of ["issues","error"]) {
      const raw = "INTERNAL_T478_"+action+kind;
      const path = /\/dyn\/l8\/offers\/[^/]+(?:\/duplicate)?$/;
      await p.route(path,route => route.request().method()==="GET" ? route.continue() :
        route.fulfill({status:400,json:kind==="error"?{error:raw}:{issues:[{path:"name",message:raw,code:"invalid"}]}}));
      try {
        const press = (key:string) => p.locator('[data-l8-action="'+key+'"]').first().evaluate((e:HTMLElement)=>e.click());
        const count = w.sent.length;
        if(action==="archive" && await p.locator("#l8-archive-confirm").evaluate(e=>e.hidden)) await press("archive");
        await press(action==="archive"?"confirm-archive":action);
        await until(p,async()=>w.sent.length,n=>n>count,STOP);
        await settle(p);
        const words = await p.locator("#l8-offer-status").textContent();
        expect.soft(words,action+" refused "+kind+", expected a house refusal").toMatch(/Not saved\. Try again\.|could not (?:archive|duplicate)|couldn’t (?:archive|duplicate)/i);
        expect.soft((await p.locator("body").textContent())?.includes(raw),action+" leaked server text").toBe(false);
        expect.soft(await w.stored(),action+" changed stored identity, status or values").toEqual(before);
        expect.soft(p.url()).toBe(url);
        expect.soft(await price().inputValue()).toBe("27.11");
      } finally { await p.unroute(path); }
    }
  },60_000);
  it(`T478.1-19 S0:ARCHIVE-PRICE-ROUNDS ${width}`, async () => {
    const p=w.page;
    await showPlans(p);
    const before=await w.stored(), count=w.sent.length;
    await price().evaluate((e:HTMLInputElement)=>{ e.value="29.999"; e.dispatchEvent(new Event("input",{bubbles:true})); });
    // Intercept any erroneous write so the shared offer cannot actually be archived.
    let body = "";
    const path=/\/dyn\/l8\/offers\/[^/]+$/;
    await p.route(path,route=>{
      if(route.request().method()!=="PUT") return route.continue();
      body=route.request().postData()!;
      return route.fulfill({status:400,json:{error:"unexpected archive"}});
    });
    try {
      await p.locator("#l8-archive-confirm").evaluate(panel=>{
        if(panel.hidden) (document.querySelector('[data-l8-action="archive"]') as HTMLElement).click();
        panel.querySelector<HTMLElement>('[data-l8-action="confirm-archive"]')!.click();
      });
      await settle(p);
      expect.soft(w.sent.length-count,`Archive with 29.999 sent ${body.match(/"regular_cents":\d+/)?.[0]}, expected no write`).toBe(0);
      expect.soft(await price().inputValue()).toBe("29.999");
      expect.soft(await price().evaluate(e=>e.getAttribute("aria-invalid")==="true" || e===document.activeElement),"Archive should stop at Regular price").toBe(true);
      expect(await w.stored()).toEqual(before);
    } finally { await p.unroute(path); }
  });
  it(`T478.1-17 S0:OFFER-ROUTE-AFTER-LOST ${width}`, async () => {
    await w.reload();
    const p=w.page;
    await showPlans(p);
    await addExtra(p);
    const row=p.locator("[data-l8-product]:visible").last(), route=row.locator("[name=addon_route]");
    if(!await route.isVisible()) await row.locator("summary:visible").first().click();
    const storedRoute=async()=> ( (await w.stored()).products.at(-1) as {addon_route?:string}).addon_route;
    expect(await route.inputValue()).toBe("");
    await route.selectOption("special");
    w.hold(async run=>{ const reply=await run(); return reply.ok?null:reply; });
    await saveButton(p).click();
    await until(p,storedRoute,s=>s==="special",ANSWER);
    expect(await storedRoute(),"First Save with lost reply must store Special add-on").toBe("special");
    await route.selectOption("");
    await saved();
    const actual = await storedRoute();
    expect.soft(actual,"None cannot silently remove an existing route").toBe("special");
    expect.soft(await route.inputValue(),"Saved shows route from server").toBe(actual);
    expect.soft(await route.locator("option").first().isDisabled(),"None disabled after receipt").toBe(true);
    await w.reload();
    await showPlans(p);
    expect(await route.inputValue(),"Reload shows stored route").toBe(actual);
  },60_000);
});

for(const width of [390,1280] as const) describe(width===390?"piece 11":"piece 12",()=>{
  it(`T478.1-10 S0:CHECK-PRICE-LINES-CUT-PHONE ${width}`,async()=>{
    const w=await openWorld(width),p=w.page;
    try{
      const offers=["Monthly wellness subscription","Annual wellness subscription"];
      const findings=offers.map((name,i)=>({rule:"provider_id",key:"provider_id.offer"+i+".products[0].provider_ref",level:"warning",
        message:"Price price_plan_"+i+" has not been checked yet (offer "+name+")",quote:"walk",quote_name:"Walk",fix_url:"/admin/leadgen/offers/"+i}));
      await p.route("**/dyn/check/section/**",route=>route.fulfill({json:{findings}}));
      await p.goto(new URL("/admin/leadgen/sections",p.url()).href);
      await p.locator('a[href*="/sections/"][href*="/edit"]').first().click();
      const checks=p.getByText(/Checks before switching on/).first();
      await checks.click();
      await settle(p);
      for(const summary of await p.locator("[data-check-fold]:not([open]) > summary").all()) {
        if(await summary.isVisible()) await summary.click();
      }
      await settle(p);
      for(const {message} of findings){
        const line=p.getByText(message,{exact:true}).filter({visible:true}).first();
        expect.soft(await line.count(),"Expanded Checks, expected full "+message).toBe(1);
        if(!await line.count()) continue;
        await line.scrollIntoViewIfNeeded();
        const clipped=await line.evaluate((el:any)=>{
          const r=el.ownerDocument.createRange();r.selectNodeContents(el);
          return Array.from(r.getClientRects()).some((rect:any)=>{
            if(rect.left<0||rect.right>el.ownerDocument.documentElement.clientWidth+1)return true;
            for(let a=el;a;a=a.parentElement){
              const b=a.getBoundingClientRect(),style=a.ownerDocument.defaultView.getComputedStyle(a);
              if(style.overflowX!=="visible"&&(rect.left<b.left-1||rect.right>b.right+1))return true;
              if(style.overflowY!=="visible"&&(rect.top<b.top-1||rect.bottom>b.bottom+1))return true;
            }
            return false;
          });
        });
        expect.soft(clipped,"Expanded Checks clipped "+message).toBe(false);
      }
    }finally{await w.close();}
  },60_000);
});
