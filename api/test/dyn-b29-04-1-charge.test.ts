import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { expect, it } from "vitest";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { createProductOffer, saveProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { offerIdVerdict } from "../src/admin/leadgen/dynamic/l8/offers-handlers";
import { chargedPrice, formatMoney, productPrice } from "../src/public/leadgen/dynamic/l9/client/price";

it("PRICE-SHOWN-NOT-CHARGED • changing $24.99 to $29.99 keeps Stripe's $24.99 visible before launch", async () => {
  const db = createDb();
  try {
    const e = { ...env(db), CACHE:makeKvStub().kv, LEADGEN_CONFIG_SIGNING_KEY: "local", DYN_STRIPE_API_BASE: "https://stripe.example.test" };
    const doc = await createProductOffer(e.DB, { name:"Club", provider:"stripe", mode:"test",
      products:[{ key:"long", name:"Long", kind:"subscription", addon:false, regular_cents:2499,
        interval:{unit:"week",count:4}, labels:[], provider_ref:"price_long" }],
      price_lists:[], codes:{from_link:false,items:[]}, settings:DEFAULT_OFFER_SETTINGS });
    await vaultPut(e.DB,e,{kind:"product_offer",id:doc.id!},"stripe_secret_key","local_key");
    const check = () => offerIdVerdict(e,doc.id!,{fetchImpl:async () => Response.json({id:"price_long",currency:"usd",unit_amount:2499})});
    expect((await check())?.verdict).toBe("ok");
    doc.products[0]!.regular_cents = 2999;
    await saveProductOffer(e.DB,doc.id!,doc);
    for (const result of [await offerIdVerdict(e,doc.id!), await check()]) {
      expect(result?.verdict).toBe("problems");
      expect(result?.rows[0]?.reason).toContain("Stripe charges USD 24.99");
    }
    const answer = {currency:{code:"USD",display:"USD",rate:1,decimals:2},applied:{}} as any;
    const typed = productPrice(answer, doc.products[0] as any);
    expect(formatMoney(chargedPrice(answer,typed,{currency:"USD", cents:2499}).cents,answer.currency)).toBe("$24.99");
  } finally { db.close(); }
});
it.skipIf(process.env.B29_BROWSER !== "1").each([390,1280] as const)("PRICE-SHOWN-NOT-CHARGED • Price ID warning beside 29.99 at %i",async width=>{
  const { openWire, plans, setPriceA } = await import("./helpers/dyn-t344-offer");
  const w = await openWire(width);
  try {
    await setPriceA(w.page,"29.99");
    expect(await plans(w.page).first().innerText()).toContain("Stripe charges by Price ID");
  } finally { await w.two.close(); }
},90000);
