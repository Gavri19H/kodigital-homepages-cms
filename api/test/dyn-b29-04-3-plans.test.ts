import { describe, expect, it } from "vitest";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { studioDrawing } from "../src/admin/leadgen/studio/dynamic-preview";
import { checkoutLayoutCss } from "../src/public/leadgen/dynamic/l9/plan-css";
import { pickedProduct } from "../src/public/leadgen/dynamic/l9/product-picks";
import { pagePlanPicks } from "../src/public/leadgen/dynamic/l9/page-picks";
import { projectCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { parseHtml } from "./helpers/mini-dom";

async function drawing(canvas:boolean) {
  const db=createDb();
  try {
    const {DB}=env(db);
    const doc=await createProductOffer(DB,{name:"Club",provider:"stripe",mode:"test",status:"active",
      products:["Short","Long"].map((name,i)=>({key:name.toLowerCase(),name,kind:"subscription",addon:false,
        regular_cents:2999, first_cents:1299, interval:{unit:"week",count:i ? 4 : 1},...(i ? {} : {renews_into:"long"}),labels:[],provider_ref:"price_"+i})),
      price_lists:[], codes:{from_link:false,items:[]},settings:DEFAULT_OFFER_SETTINGS});
    const parts=[true,false].map(plans=>({type:"Checkout",question_id:plans?"cards":"summary",
      props:{mode:"buy",source:{offer:doc.id},show:{plans,summary:!plans,payment:false,guarantee:false},
      ...(plans?{picked_first:"long",plans_look:"cards",price_shown:"total"}:{})}}));
    const [cards,summary]=parts;
    const draw=await studioDrawing(DB,parts as any,canvas?{studio_canvas:true}:{studio_preview:true},null,null);
    const props=parts.map(p=>projectCheckout(p).props);
    const visitor=pickedProduct(doc.products as any,{...props[1],...pagePlanPicks(props)(props[1]!)}, "A",undefined);
    return {visitor:visitor?.name,cards:draw.checkout(cards!)!,summary:draw.checkout(summary!)!};
  } finally {db.close();}
}
it("CANVAS-SUMMARY-OTHER-PLAN • Long is picked, both summaries and visitor say Long",async()=>{
  for(const canvas of [true,false]){
    const d=await drawing(canvas);
    expect(d.visitor).toBe("Long");
    expect(parseHtml(d.cards).querySelector('[data-picked]')?.textContent).toContain("Long");
    expect(parseHtml(d.summary).querySelector('[data-l9-summary]')?.textContent).toContain("Long");
  }
},30000);
it("OLD-PRICE-WRAPS-390 • $29.99 → $12.99 stays together on cards",()=>{
  expect(checkoutLayoutCss()).toMatch(/\.l9-cards [^{]*\.l9-prices\{[^}]*flex-wrap:nowrap/);
});
describe.skipIf(process.env.B29_BROWSER!=="1").each([390,1280])("%ipx",width=>{
  it("OLD-PRICE-WRAPS-390 • $29.99 → $12.99 on one line inside the card",async()=>{
    const {chromium}=await import("playwright");
    const {lineCount}=await import("./helpers/dyn-t253");
    const browser=await chromium.launch();
    try {
      const page=await browser.newPage({viewport:{width,height:900},locale:"en-US"});
      const {cards}=await drawing(true);
      await page.setContent('<style>:root{--lg-space-xs:4px;--lg-space-sm:8px;--lg-space-md:16px}body{margin:16px;font:16px Arial}*{box-sizing:border-box}</style>'+cards);
      const pair=page.locator(".l9-cards .l9-prices").first();
      expect(await pair.innerText()).toMatch(/\$29\.99\s*→\s*\$12\.99/);
      expect(await lineCount(pair)).toBe(1);
      expect(await pair.evaluate(el=>{const r=el.getBoundingClientRect(),c=el.closest("[data-l9-plan]")!.getBoundingClientRect();return r.left>=c.left && r.right<=c.right && c.right<=innerWidth;})).toBe(true);
    }finally {await browser.close();}
  },60000);
});
