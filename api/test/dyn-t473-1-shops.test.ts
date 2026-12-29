import { afterAll, describe, expect, it } from "vitest";
import { openShop, closeBrowsers, GO, PLAN } from "./helpers/dyn-t473-bank";
import { openShop as accountShop, closeBrowser, MAKE, AFTER_ACCOUNT } from "./helpers/t28-shop";

describe("piece 4",()=>{
  afterAll(closeBrowsers,30000);
  for(const width of [390,1280]) it("T473.1-5 P10:OM-20 country, answer and selected plan after bank return "+width,async()=>{
    const shop=await openShop({way:"bank check",who:"email only",width});
    try {
      const v=await shop.browser(), p=v.page;
      await p.goto(shop.address);
      await p.getByRole("radio",{name:"UK",exact:true}).click();
      await p.locator("input[type=email]:visible").fill("first.buyer@example.com");
      await p.getByRole("button",{name:GO,exact:true}).click();
      const plan=p.getByRole("radio",{name:new RegExp(PLAN)}).filter({visible:true}).first();
      await plan.click();
      await expect.poll(()=>plan.innerText()).toContain("£19.99");
      shop.usual=new Set(v.replies.map(one=>one.path));
      await p.getByRole("button",{name:/\b(pay|buy|subscribe|purchase)\b/i}).filter({visible:true}).first().click();
      await p.waitForURL(/bank\.example\.com/,{timeout:15000});
      const payment=new URL(p.url()).searchParams.get("id")!;
      await p.goto(shop.side.decide(payment,false));
      await plan.waitFor();
      await expect.poll(()=>plan.getAttribute("aria-checked"),{message:"Declined bank return must restore the chosen nondefault plan"}).toBe("true");
      expect.soft(await plan.innerText(),"UK price after bank return").toContain("£19.99");
      const state=await p.evaluate(()=>({ready:(globalThis as any).__LG_DYN_READY__, session:Object.values(sessionStorage)}));
      for(const key of ["price_country","visitor_country"]) expect.soft(state.ready?.["ready:"+key],"After return "+key).toBe("GB");
      expect.soft(state.session.some(x=>{try{return JSON.parse(x).answers?.lives_in?.value==="uk"}catch{return false}}),"Saved UK radio answer after return").toBe(true);
    } finally {await shop.close()}
  },90000);
});

describe("piece 5",()=>{
  afterAll(closeBrowser,30000);
  for(const width of [390,1280]) it("T473.1-7 P10:R7-368 successful Create after purchase "+width,async()=>{
    const shop=await accountShop({registers:true,account:true,width,moments:{account_made:["email"]}});
    try {
      await shop.toCheckout(); await shop.buy();
      await shop.page.getByRole("button",{name:MAKE}).waitFor();
      await shop.quiet(1500);
      await shop.page.locator("input:visible:not([type=password])").first().pressSequentially("Ada",{delay:10});
      for(const field of await shop.page.locator("input[type=password]:visible").all()) await field.pressSequentially("accepted",{delay:10});
      await shop.press(MAKE); await shop.sees(AFTER_ACCOUNT); await shop.quiet();
      expect(shop.side.passwords().map(c=>JSON.parse(c.body).password),"Create with matching eight characters").toEqual(["accepted"]);
      expect(shop.told().filter(m=>m.moment==="account_made")).toHaveLength(1);
    } finally {await shop.close()}
  },90000);
});
