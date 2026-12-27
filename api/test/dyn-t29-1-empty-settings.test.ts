<<<<<<< aea6cb4e8
// T29.1: payment settings that were filled once and then emptied never reach a payment company, and with 'App account' pricing
// an extra offer isn't saved without its App plan ID. Written from the page alone (tasks/T29-tester.md), before any product code
// was read. The offers are changed on the real offer page, the buyer is a real browser, PayPro, the card company and the app
// account are stand-ins that write down every request.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { offerPage, says } from "./helpers/t29-operator";
import { closeBrowser, emptyIds, EXTRA, hasBrowser, openShop, PLAN, PRICE_REF, THANKS, type Setup, type Shop } from "./helpers/t29-shop";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const REFUSED = "With App account pricing, every plan needs its App plan ID.", T = 120_000;
let shop: Shop | undefined;
const start = async (setup: Setup) => shop = await openShop(setup);
afterEach(async () => { await shop?.close(); shop = undefined; });
afterAll(closeBrowser);

/** Plan A's 'App plan ID' and 'Intro price id (Stripe)' typed and saved, then emptied and saved again, as an operator does. */
async function filledThenEmptied(at: Shop) {
  const page = await offerPage(at);
  for (const [plan, intro] of [["100000000000000000000009", "price_fixtureintro"], ["", ""]] as const) {
    await page.allMore();
    await page.type("App plan ID", 0, plan);
    await page.type("Intro price id (Stripe)", 0, intro);
    expect(await page.save(), "set-up: the offer is saved").toEqual([200]);
    await page.reload(); await page.allMore();
    expect([await page.field("App plan ID", 0).inputValue(), await page.field("Intro price id (Stripe)", 0).inputValue()], "set-up: after a reload").toEqual([plan, intro]);
  }
  await page.tab.context().close();
}

describe.skipIf(!hasSqlite || !hasBrowser)("T29.1 payment settings left empty", () => {
  it("row 1: PayPro's address carries our own plan ID, and no request an empty one", async () => {
    const at = await start({ provider: "paypro", signedIn: true });
    await filledThenEmptied(at);
    await at.open();
    await (await at.toCheckout()).tap();
    const own = (await at.offer()).products[0].id as string;
    expect(own).toBeTruthy();
    await expect.poll(() => at.side.opened.length, { timeout: 15_000 }).toBe(1);
    expect.soft(at.side.opened[0]!.searchParams.get("x-planId")).toBe(own);
    expect(at.side.opened[0]!.searchParams.get("products[1][id]")).toBe("99000004");
    expect.soft(emptyIds(at.side.asked29)).toEqual([]);
    await at.payAtPayPro();
    await at.sees(THANKS);
    expect(at.side.opened).toHaveLength(1);
    expect(emptyIds(at.side.asked29)).toEqual([]);
    expect(at.errors).toEqual([]);
  }, T);

  it("row 2: by card it is one purchase of $24.99, and no request carries an empty ID", async () => {
    const at = await start({});
    await filledThenEmptied(at);
    await at.open();
    await (await at.toCheckout()).tap();
    await at.sees(THANKS);
    expect(at.side.purchases.map(one => one.fields.find(([name]) => name === "items[0][price]")?.[1])).toEqual([PRICE_REF]);
    expect(at.side.charges).toEqual([{ way: "card", cents: 2499, currency: "usd" }]);
    expect(emptyIds(at.side.asked29)).toEqual([]);
    expect(at.side.unknown, "nothing the card company doesn't know was asked for").toEqual([]);
    expect(at.errors).toEqual([]);
  }, T);

  /** 'Add product', and everything an extra offer of four weeks needs but its App plan ID. 'Add-on route' stays None. */
  async function extraTyped(at: Shop) {
    const page = await offerPage(at);
    await page.tab.getByRole("button", { name: "Add product", exact: true }).click();
    await page.allMore();
    await page.type("Product name", 1, EXTRA);
    await page.field("Add-on", 1).check();
    await page.type("Regular price", 1, "9.99");
    await page.field("Period unit", 1).selectOption({ label: "Weeks" });
    await page.type("Billing period", 1, "4");
    await page.type("Provider price or product ID", 1, "price_fixtureextra");
    expect(await page.field("Add-on route", 1).evaluate(one => (one as unknown as { selectedOptions: { text: string }[] }).selectedOptions[0]!.text)).toBe("None");
    return page;
  }

  it("row 3: an extra offer without its App plan ID is refused where it stands, and the offer stays as it was", async () => {
    const at = await start({ planId: true, source: "app_account" }), before = await at.offer();
    const page = await extraTyped(at);
    expect(await page.field("App plan ID", 1).inputValue()).toBe("");
    const answers = await page.save();
    expect(answers.filter(status => status < 300), "nothing was saved").toEqual([]);
    // The plan a message belongs to: the only product name inside the closest box that holds one.
    const beside = await page.tab.getByText(REFUSED, { exact: true }).filter({ visible: true }).evaluateAll(found => (found as unknown as Element29[]).map(one => {
      let box: Element29 | null = one; while (box && !box.querySelector("input[name=product_name]")) box = box.parentElement;
      return [...box?.querySelectorAll("input[name=product_name]") ?? []].map(name => name.value).join(" + ");
    }));
    expect(beside, "the sentence stands at the extra offer; the page says: " + (await says(page.tab)).slice(-1500)).toContain(EXTRA);
    expect(beside).not.toContain(PLAN);
    await page.reload();
    expect(await page.tab.locator("input[name=product_name]").evaluateAll(all => all.map(one => (one as unknown as { value: string }).value))).toEqual([PLAN]);
    expect(await at.offer()).toEqual(before);
  }, T);

  it("row 4: with its App plan ID it is saved, and stands there after a reload", async () => {
    const at = await start({ planId: true, source: "app_account" });
    const page = await extraTyped(at);
    await page.type("App plan ID", 1, "100000000000000000000003");
    expect(await page.save()).toEqual([200]);
    await page.reload(); await page.allMore();
    const reads = await Promise.all(["Product name", "Regular price", "Billing period", "App plan ID"].map(name => page.field(name, 1).inputValue()));
    expect(reads).toEqual([EXTRA, "9.99", "4", "100000000000000000000003"]);
    expect(await page.field("Add-on", 1).isChecked()).toBe(true);
    expect((await at.offer()).products[1]).toMatchObject({ name: EXTRA, addon: true, regular_cents: 999, app_plan_id: "100000000000000000000003", interval: { unit: "week", count: 4 } });
    expect(await page.field("App plan ID", 0).inputValue()).toBe("100000000000000000000001");
  }, T);
});
interface Element29 { value: string; parentElement: Element29 | null; querySelector(what: string): Element29 | null; querySelectorAll(what: string): Iterable<Element29> }
=======
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { emptyIds, openShop, PLAN_A_SOLD, sold, type OfferEditor, type Shop } from "./helpers/dyn-t29-shop.js";

// T29.1 Payment settings left empty (P09:R7-247, R7-304, R8-105).
const REFUSED = "With App account pricing, every plan needs its App plan ID.";
const LONG = 400_000;

describe("T29.1 payment settings left empty", () => {
  let shop: Shop;
  async function saves(editor: OfferEditor, plan: string) {
    const answer = await editor.save(plan);
    expect(answer.saved, answer.page).toBe(true);
  }

  beforeAll(async () => {
    shop = await openShop();
    // Typed, saved, emptied and saved again, in the real editor.
    for (const offer of ["stripe", "paypro"] as const) {
      const editor = await shop.offerEditor(offer);
      await editor.type("Plan A", "App plan ID", "app_plan_a");
      await editor.type("Plan A", "Intro price id (Stripe)", "price_t29intro");
      await saves(editor, "Plan A");
      await editor.reload();
      expect(await editor.read("Plan A", "App plan ID")).toBe("app_plan_a");
      expect(await editor.read("Plan A", "Intro price id (Stripe)")).toBe("price_t29intro");
      await editor.type("Plan A", "App plan ID", "");
      await editor.type("Plan A", "Intro price id (Stripe)", "");
      await saves(editor, "Plan A");
      await editor.reload();
      expect(await editor.read("Plan A", "App plan ID")).toBe("");
      expect(await editor.read("Plan A", "Intro price id (Stripe)")).toBe("");
      await editor.close();
    }
  }, LONG);
  beforeEach(() => shop.fresh());
  afterAll(async () => { await shop?.close(); }, LONG);

  it("row 1: through PayPro the address carries a plan ID and nothing empty is sent", async () => {
    const visitor = await shop.visitor("paypro");
    await visitor.email();
    await visitor.atCheckout();
    await visitor.pay(await visitor.payText());
    const address = await visitor.atPayPro();
    await visitor.picture("t29-1-row1-paypro");
    const plans = [...address.searchParams].filter(([key]) => /plan/i.test(key));
    expect(plans.length, address.href).toBeGreaterThan(0);
    for (const [key, value] of plans) expect(value.trim(), key).not.toBe("");
    expect(shop.payproOrders()).toHaveLength(1);
    expect(emptyIds(shop.told)).toEqual([]);
    expect(shop.unknown).toEqual([]);
    await visitor.close();
  }, LONG);

  it("row 2: by card one purchase of $24.99 and nothing empty is sent", async () => {
    const visitor = await shop.visitor("stripe");
    await visitor.email();
    await visitor.atCheckout();
    await visitor.card("good");
    await visitor.picture("t29-1-row2-checkout");
    await visitor.pay(await visitor.payText());
    await visitor.thankYou();
    expect(shop.charges()).toEqual([{ cents: 2499, currency: "usd", outcome: "paid" }]);
    expect(sold(shop.told)).toEqual(PLAN_A_SOLD);
    expect(await shop.purchases()).toBe(1);
    expect(shop.told.some((request) => request.company === "card")).toBe(true);
    expect(emptyIds(shop.told)).toEqual([]);
    expect(shop.unknown).toEqual([]);
    await visitor.close();
  }, LONG);

  it("rows 3 and 4: an extra offer without its App plan ID is refused, with one it is saved", async () => {
    const editor = await shop.offerEditor("stripe");
    await editor.type("Plan A", "App plan ID", "app_plan_a");
    // Two saves and a reload between: without the reload the second one is refused although the App plan ID is typed
    // and saved (reported to the manager; not a row of the page).
    await saves(editor, "Plan A");
    await editor.reload();
    await editor.planSource("App account");
    await saves(editor, "Plan A");
    await editor.reload();
    const before = await shop.storedOffer("stripe");
    expect(await editor.plans()).toEqual(["Plan A"]);

    // Row 3
    await editor.addExtra("Extra B", 999, "");
    const refused = await editor.save("Extra B");
    expect(refused.saved).toBe(false);
    expect(refused.at).toContain(REFUSED);
    expect(await shop.storedOffer("stripe")).toBe(before);
    await editor.reload();
    expect(await editor.plans()).toEqual(["Plan A"]);

    // Row 4
    await editor.addExtra("Extra B", 999, "app_extra_b");
    const answer = await editor.save("Extra B");
    expect(answer.page).not.toContain(REFUSED);
    expect(answer.saved).toBe(true);
    const saved = await shop.storedOffer("stripe");
    expect(saved).not.toBe(before);
    await editor.reload();
    expect(await editor.plans()).toEqual(["Plan A", "Extra B"]);
    expect(await editor.read("Extra B", "App plan ID")).toBe("app_extra_b");
    expect(await editor.read("Plan A", "App plan ID")).toBe("app_plan_a");
    expect(await shop.storedOffer("stripe")).toBe(saved);
    expect(shop.unknown).toEqual([]);
    await editor.close();
  }, LONG);
});
>>>>>>> a4ccb6857
