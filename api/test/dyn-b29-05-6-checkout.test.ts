import { expect, it } from "vitest";
import { CHECKOUT_DEFAULTS, renderPricedCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { miniDocument } from "./helpers/mini-dom";

it.each([false,true])("Canvas dims Add to my plan only when the add-on is gone (available %s)", available => {
  const products = available ? [{key:"guide",name:"Guide",price:"$5",total:"$5"}] : [];
  const doc = miniDocument(renderPricedCheckout({...CHECKOUT_DEFAULTS,mode:"one_tap"},
    {products,picked:available?"guide":"",version:"A"}));
  const add = doc.querySelector("[data-l9-add]")!, skip = doc.querySelector("[data-l9-skip]")!;
  expect(add.textContent).toBe("Add to my plan");
  expect(add.hasAttribute("disabled")).toBe(!available);
  expect(skip.textContent).toBe("No thanks");
  expect(skip.hasAttribute("disabled")).toBe(false);
});

import { partPanel } from "../src/admin/leadgen/looks-copy/part-panel";
import { equipPanel } from "./helpers/compact-panel-dom";

it("After payment stays open when Checkout finishes building the panel for a Fix link", () => {
  const doc = miniDocument(`<div data-builder-studio><section data-insp-entry="part-checkout">
    <div data-insp-tab="Content"><details open data-insp-group="part-checkout/content/after">
      <summary>After</summary><div>After payment</div></details></div></section></div>`);
  equipPanel(doc);
  for (const el of doc.querySelectorAll("*")) Object.assign(el,{dataset:{
    inspEntry:el.getAttribute("data-insp-entry"),inspTab:el.getAttribute("data-insp-tab")
  }});
  const after = doc.querySelector("details")!;
  after.open = true;
  expect(partPanel(doc,{}).active()).toBe(doc.querySelector("section"));
  expect(after.open).toBe(true);
});

for (const width of [390,1280]) it.runIf(process.env.B29_BROWSER==="1")("Fix brings After payment into view at "+width, async () => {
  const {open,withWorld,panel} = await import("./helpers/dyn-t238-shop");
  const {closeBrowser} = await import("./helpers/dyn-t74-shop");
  try {
    await withWorld(async w => {
      const page = await open(w,"BUY",width);
      const url = new URL(page.url());
      url.searchParams.set("q","buy_checkout");
      url.searchParams.set("tab","action");
      await page.goto(url.href);
      const fault = panel(page).getByText("After payment",{exact:true}).filter({visible:true}).first();
      await fault.waitFor();
      await page.waitForLoadState("networkidle");
      expect(await fault.evaluate((el:any) => {
        const box = el.getBoundingClientRect();
        return el.closest("details").open && box.top>=0 && box.bottom<=el.ownerDocument.defaultView.innerHeight;
      })).toBe(true);
    });
  } finally { await closeBrowser(); }
},60000);
