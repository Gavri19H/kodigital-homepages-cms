import { expect, it } from "vitest";
import { fillRequired, win } from "./helpers/dyn-t265-lead";
import { open, PRICES, show } from "./helpers/dyn-t288";
import { duplicate, fold, panel, row, tab, visible, whole, widths, boxesLikePartner } from "./helpers/dyn-t356";
import { EDITOR, openStage, type Stage } from "./helpers/t39-stage";
import { browser, checkPriceChoices, offerPage } from "./helpers/dyn-t346";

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

async function withOffers(run: (s: Stage) => Promise<void>) {
  const s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
  try { await run(s); } finally { await s.close(); }
}

browser.each(widths)("Partner at %i", width => {
  row(width,"T346.2 Card, suggestions and copied placements",r=>withOffers(async s=>{
    const {p,id} = await open(s,width); // T288 starts with a default and a second placement.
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
    await duplicate(p,r); await tab(p,"Partner");
    const pending = root.locator("[data-placement-sentinel]");
    expect(await pending.locator("[data-placement-field=placement_id]").inputValue()).toBe("");
    expect(await pending.getByRole("alert").innerText()).toBe("Enter a placement id.");
  }));
  row(width,"T346.2 New lead offer",r=>withOffers(async s=>{
    const p = await s.open(width, width === 390 ? 844 : 900);
    await p.goto(EDITOR + "/admin/leadgen/offers");
    await p.getByText("+ New offer",{exact:true}).click();
    await p.getByRole("link",{name:"+ Lead offer",exact:true}).click();
    const modal = win(p);
    await modal.waitFor();
    await fillRequired(p,true);
    expect(await modal.getByLabel("Placement id",{exact:true}).evaluateAll((boxes: HTMLInputElement[]) =>
      boxes.map(box => box.value))).toEqual(["pl-first","pl-second"]);
    expect(await modal.locator("[name=offer_name]").inputValue()).toBe(
      "Life insurance leads for the long autumn campaign, second partner, evening hours and weekends, all states");
    expect(await visible(modal,"label[for],legend").filter({hasText:/\*$/}).allInnerTexts()).toEqual([
      "Offer name *","Activity *","Vertical *","Sale report *","Paid by *","Placements *","Price *"
    ]);
    expect(await modal.locator(":required").evaluateAll((fields: HTMLInputElement[]) =>
      fields.map(box => box.name || box.getAttribute("aria-label")))).toEqual([
      "offer_name","activity","vertical","conversion_tracking_method","offer_type","Placement id",
      "auction_mode","auction_mode","auction_mode"
    ]);
    await boxesLikePartner(win(p),r);
    await whole(win(p).getByRole("button",{name:"Remove",exact:true}),r,"Remove");
    await checkPriceChoices(modal);
  }));
});
