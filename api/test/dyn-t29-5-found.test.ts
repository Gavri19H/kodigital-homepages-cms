import type { Page } from "playwright";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openShop, type OfferEditor, type Shop } from "./helpers/dyn-t29-shop.js";

// T29, found while testing: two cases that are RED on a5be20646 and wait for a repair.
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
});
