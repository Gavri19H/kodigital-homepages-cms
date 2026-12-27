import type { Page } from "playwright";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openShop, sold, type OfferEditor, type Shop } from "./helpers/dyn-t29-shop.js";

// T29, found while testing: cases about what the offer's editor stores, written on a5be20646.
const NEEDS_ID = "With App account pricing, every plan needs its App plan ID.";
const LONG = 400_000;
const pageOf = (editor: OfferEditor) => (editor as unknown as { page: Page }).page;

describe("T29 found: App account pricing in the offer's editor", () => {
  let shop: Shop;
  beforeEach(async () => { shop = await openShop(); }, LONG);
  afterEach(async () => { await shop?.close(); }, LONG);

  it("T29.1 row 3 with 'More' closed: the refusal can be seen at the extra offer", async () => {
    const editor = await shop.offerEditor("stripe"), page = pageOf(editor);
    await editor.type("Plan A", "App plan ID", "app_plan_a");
    expect((await editor.save("Plan A")).saved, "set-up: the App plan ID").toBe(true);
    await editor.reload();
    await editor.planSource("App account");
    expect((await editor.save("Plan A")).saved, "set-up: the Plan source").toBe(true);
    await editor.reload();
    const before = await shop.storedOffer("stripe");

    await editor.addExtra("Extra B", 999, "");
    const extra = page.locator("[data-l8-product]").last();
    await extra.locator("summary").filter({ hasText: "More" }).click();
    await extra.getByLabel("App plan ID", { exact: true }).waitFor({ state: "hidden" });
    const refused = await editor.save("Extra B");
    expect(refused.saved).toBe(false);
    expect(refused.page).toContain(NEEDS_ID);
    expect(await shop.storedOffer("stripe")).toBe(before);
    // 'More' opened by the page, or the sentence shown outside it: both are right. innerText holds only what is drawn.
    await expect.poll(() => extra.innerText(), { timeout: 10_000, message: "the sentence at the extra offer" }).toContain(NEEDS_ID);
  }, LONG);

  it("an App plan ID and 'Plan source' App account in one Save are saved, the same after a reload", async () => {
    const editor = await shop.offerEditor("stripe");
    await editor.type("Plan A", "App plan ID", "app_plan_a");
    await editor.planSource("App account");
    const answer = await editor.save("Plan A");
    expect(answer.saved, /Could not save[^.]*\./.exec(answer.page)?.[0]).toBe(true);
    await editor.reload();
    expect(await editor.read("Plan A", "App plan ID")).toBe("app_plan_a");
    expect(await pageOf(editor).locator("select[name=plan_source]").inputValue()).toBe("app_account");
    const stored = JSON.parse(await shop.storedOffer("stripe"));
    expect([stored.products[0].app_plan_id, stored.payment_settings.plan_source]).toEqual(["app_plan_a", "app_account"]);
  }, LONG);

  // (3) What was saved stays saved: plan A's price goes from 24.99 to 29.99, then a setting of the panel is changed.
  const price = (editor: OfferEditor) => pageOf(editor).locator("[data-l8-product]").first().getByLabel("Regular price", { exact: true });
  const head = (text: string) => /Could not save[^.]*\.|Saved\./.exec(text)?.[0] ?? "nothing";
  async function rename(editor: OfferEditor) {
    await pageOf(editor).locator("button:visible").filter({ hasText: /^\s*Plans\s*$/ }).first().click();
    await pageOf(editor).getByLabel("Offer name", { exact: true }).filter({ visible: true }).first().fill("Renamed shop");
  }
  async function stored() {
    const offer = JSON.parse(await shop.storedOffer("stripe"));
    return { price: offer.products[0].regular_cents as number, name: offer.name as string, source: offer.payment_settings.plan_source as string };
  }
  /** What a buyer reads on the pay button, and what the card company was told to sell and took. */
  async function checkout() {
    shop.fresh();
    const visitor = await shop.visitor("stripe");
    await visitor.email();
    await visitor.atCheckout();
    await visitor.card("good");
    const button = await visitor.payText();
    await visitor.pay(button);
    await visitor.thankYou();
    await visitor.close();
    return `button "${button}", sold ${sold(shop.told).join(" + ")}, charged ${JSON.stringify(shop.charges())}`;
  }
  async function afterwards(name: string, editor: OfferEditor, said: string, buys = true) {
    const onPage = await price(editor).inputValue(), kept = await stored();
    await editor.reload();
    const reloaded = await price(editor).inputValue();
    console.error(`T29 (3) ${name}: the page said "${said}", its price field ${onPage}; stored ${JSON.stringify(kept)}; after a reload ${reloaded}` + (buys ? `; checkout: ${await checkout()}` : ""));
    return { onPage, stored: kept.price, reloaded };
  }
  const KEPT = { onPage: "29.99", stored: 2999, reloaded: "29.99" };
  async function priceSaved(editor: OfferEditor) {
    await price(editor).fill("29.99");
    expect((await editor.save("Plan A")).saved, "set-up: the price").toBe(true);
    expect((await stored()).price, "set-up: the price").toBe(2999);
  }

  it("a saved price stays when the Offer name is saved next, without a reload", async () => {
    const editor = await shop.offerEditor("stripe");
    await priceSaved(editor);
    console.error(`T29 (3) price alone saved; checkout: ${await checkout()}`);
    await rename(editor);
    const answer = await editor.save("Plan A");
    const result = await afterwards("then Offer name", editor, head(answer.page));
    expect(answer.saved).toBe(true);
    expect((await stored()).name).toBe("Renamed shop");
    expect(result).toEqual(KEPT);
  }, LONG);

  it("a saved price stays when the Plan source is saved next, without a reload", async () => {
    const editor = await shop.offerEditor("stripe");
    await editor.type("Plan A", "App plan ID", "app_plan_a");
    expect((await editor.save("Plan A")).saved, "set-up: the App plan ID").toBe(true);
    await editor.reload();
    await priceSaved(editor);
    await editor.planSource("App account");
    const answer = await editor.save("Plan A");
    const result = await afterwards("then Plan source", editor, head(answer.page), false);
    expect(answer.saved).toBe(true);
    expect((await stored()).source).toBe("app_account");
    expect(result).toEqual(KEPT);
  }, LONG);

  it("a price and the Offer name changed in one Save are both saved", async () => {
    const editor = await shop.offerEditor("stripe");
    await price(editor).fill("29.99");
    await rename(editor);
    const answer = await editor.save("Plan A");
    const result = await afterwards("both in one Save", editor, head(answer.page), false);
    expect(answer.saved).toBe(true);
    expect((await stored()).name).toBe("Renamed shop");
    expect(result).toEqual(KEPT);
  }, LONG);

  // The checkout shows and charges what the card company holds behind the price ID, so this is the one that moves money.
  it("a saved price ID stays when the Offer name is saved next, and the checkout goes on selling it", async () => {
    const editor = await shop.offerEditor("stripe"), page = pageOf(editor);
    await editor.read("Plan A", "App plan ID"); // opens 'More'
    await page.locator("[data-l8-product]").first().getByLabel("Provider price or product ID", { exact: true }).fill("price_t29extra");
    await price(editor).fill("9.99");
    expect((await editor.save("Plan A")).saved, "set-up: the price ID").toBe(true);
    const first = await checkout();
    await rename(editor);
    const answer = await editor.save("Plan A");
    const second = await checkout();
    console.error(`T29 (3) price ID: before "${first}"; the page said "${head(answer.page)}"; after "${second}"`);
    expect(first).toContain("price_t29extra");
    expect(second).toBe(first);
  }, LONG);
});
