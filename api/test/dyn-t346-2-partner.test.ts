import { expect, it } from "vitest";
import { fresh, win } from "./helpers/dyn-t265-lead";
import { PRICES, show } from "./helpers/dyn-t288";
import { duplicate, fold, modal, panel, row, saved, tab, visible, whole, widths, boxesLikePartner } from "./helpers/dyn-t356";
import { browser, offerPage } from "./helpers/dyn-t346";

const page = offerPage();
it.each(["Sample","quote_funnel","life"])("offers the stored name %s for completion", value => {
  const lists = page().match(/<datalist\b[^>]*>[\s\S]*?<\/datalist>/g) || [];
  expect(lists.some(list => list.includes('value="'+value+'"'))).toBe(true);
});
it("keeps a copied placement pending with a short instruction", () => {
  expect(page().match(/<span [^>]*data-placement-needs-value-hint[^>]*>([^<]*)</)?.[1]).toBe("Enter a placement id.");
});
it.each(PRICES)("Price choice %s in the editor's new window", short => {
  expect(page().split('id="lg-offer-form"')[1]?.split("</form>")[0]?.includes(">"+short+"<")).toBe(true);
});

browser.each(widths)("Partner at %i", width => {
  row(width,"T346.2 Card, suggestions and copied placements",r=>saved(width,async(p,s,id)=>{
    const root = panel(p);
    for (const [key,old] of [["partner","Sample"],["activity","quote_funnel"],["vertical","life"]]) {
      const box = root.locator('[data-insp-control$="/'+key+'"] input');
      const options = await box.evaluate((e:any) => Array.from(e.list.options,(o:any)=>o.value));
      expect(options).toContain(old);
      await box.fill("New name"); expect(await box.inputValue()).toBe("New name"); await box.fill(old!);
    }
    const partner = root.locator('[data-insp-control$="/partner"] input');
    await s.send("POST","/offers",{offer_name:"Second offer",provider:"Summer",activity:"quote_funnel",vertical:"life",
      conversion_tracking_method:"s2s_postback",offer_type:"cpl",calls_provider_api:true,bid_source:"response",request_method:"POST",
      endpoint_production:"https://partner.example/price",cap_enabled:false,placements:["pl-summer"]});
    await p.reload(); await show(p);
    const known=await partner.evaluate((e:any)=>Array.from(e.list.options,(o:any)=>o.value).find(v=>v==="Summer"));
    expect(known).toBe("Summer");
    await partner.fill(known!);
    await p.locator("[data-insp-host-save]").click();
    await expect.poll(async()=> (await s.send("GET","/offers/"+id)).provider).toBe("Summer");
    await p.reload(); await show(p); expect(await partner.inputValue()).toBe(known);
    await fold(p,"Facebook click event");
    expect(await visible(root,"details .form-help").count()).toBe(1);
    await tab(p,"Card"); await fold(p,"Card the visitor sees");
    const card = root.locator("details[open]").filter({hasText:"Card the visitor sees"}).first();
    await boxesLikePartner(card,r);
    expect(await card.innerText()).not.toContain("Logo buttons");
    expect(await visible(card,".lg-logo-actions button").count()).toBe(2);
    const w = (await root.locator("textarea").first().boundingBox())!.width;
    for (const input of await visible(card,"input:not([type=hidden],[type=file]),textarea").all()) expect((await input.boundingBox())!.width).toBeCloseTo(w,0);
    await duplicate(p,r); await show(p);
    const pending = root.locator("[data-placement-sentinel]");
    expect(await pending.locator("[data-placement-field=placement_id]").inputValue()).toBe("");
    expect(await pending.getByRole("alert").innerText()).toBe("Enter a placement id.");
  }));
  row(width,"T346.2 New lead offer",r=>modal(width,async(p,w)=>{
    await fresh(w,true);
    await boxesLikePartner(win(p),r);
    await whole(win(p).getByRole("button",{name:"Remove",exact:true}),r,"Remove");
    expect(await win(p).locator("legend").allInnerTexts()).toContain("Price *");
    expect(await win(p).locator("label:has([name=auction_mode]) span[aria-hidden=true]").allTextContents()).toEqual(PRICES.map(([name])=>name));
  }));
});
