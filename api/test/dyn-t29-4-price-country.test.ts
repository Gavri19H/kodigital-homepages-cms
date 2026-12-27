<<<<<<< aea6cb4e8
// T29.4: an answer sets the price country: the prices shown change to pounds, the charge stays in dollars and stands at the
// button. Written from the page alone (tasks/T29-tester.md), before any product code was read. 'When picked, set' is filled in
// the real editor; the visitor's request comes from the US.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { screenPage, says } from "./helpers/t29-operator";
import { closeBrowser, GO, hasBrowser, openShop, PLAN, THANKS, type Shop } from "./helpers/t29-shop";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const T = 120_000, POUNDS = "£19.99", DOLLARS = "$24.99", CHARGE = "$24.99 USD", REFUSED = "Enter a two-letter country code, such as US or GB.";
let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; });
afterAll(closeBrowser);

/** The shop with the first screen open in the editor; with `uk`, 'UK' sets that price country and it is saved. */
async function start(uk?: string) {
  const at = shop = await openShop({ asksCountry: true, pounds: true }), page = await screenPage(at, at.screens.country, "shop_country");
  if (uk) {
    await page.whenPicked("UK", "Price country").fill(uk); await page.tab.keyboard.press("Tab");
    expect(await page.save(), "set-up: the price country is saved").toEqual([200]);
  }
  return { at, page };
}
async function toCheckout(at: Shop, answer: "UK" | "US") {
  await at.page.getByRole("radio", { name: answer, exact: true }).tap();
  await at.press(GO);
  await at.sees("Your email");
  await at.toCheckout();
}
/** The price on the plan's card, at the total and on the button. */
async function prices(at: Shop) {
  const body = await at.reads(), money = /[£$€]\s?[\d.,]*\d/;
  return { card: money.exec(await at.page.getByRole("radio", { name: new RegExp(PLAN) }).filter({ visible: true }).first().innerText())?.[0],
    total: /Total today:?\s*([£$€]\s?[\d.,]*\d)/.exec(body)?.[1], button: money.exec(await (await at.payReady()).innerText())?.[0] };
}
/** How far the charge with its currency stands from the button, in pixels; -1 when it isn't there. */
async function chargeBeside(at: Shop) {
  const line = at.page.getByText(CHARGE).filter({ visible: true });
  if (!await line.count()) return -1;
  const button = (await at.named(/pay/i).boundingBox())!, gaps: number[] = [];
  for (const one of await line.all()) { const box = (await one.boundingBox())!; gaps.push(Math.max(0, box.y - button.y - button.height, button.y - box.y - box.height)); }
  return Math.min(...gaps);
}
const all = (price: string) => ({ card: price, total: price, button: price });

describe.skipIf(!hasSqlite || !hasBrowser)("T29.4 an answer sets the price country", () => {
  it("row 1: 'UK' shows pounds, the dollars stand at the button, and one press charges the dollars", async () => {
    const { at } = await start("GB");
    await at.open(); await toCheckout(at, "UK");
    await at.sees(POUNDS);
    expect(await prices(at)).toEqual(all(POUNDS));
    const gap = await chargeBeside(at);
    expect(gap, `'${CHARGE}' stands on the page: ${await at.reads()}`).toBeGreaterThanOrEqual(0);
    expect(gap, "directly at the button").toBeLessThanOrEqual(24);
    await at.press(/pay/i);
    await at.sees(THANKS);
    expect(at.side.purchases).toHaveLength(1);
    expect(at.side.charges).toEqual([{ way: "card", cents: 2499, currency: "usd" }]);
  }, T);

  it("row 2: after a reload of the checkout it is still pounds", async () => {
    const { at } = await start("GB");
    await at.open(); await toCheckout(at, "UK");
    await at.sees(POUNDS);
    await at.page.reload();
    await at.payReady();
    expect(await prices(at)).toEqual(all(POUNDS));
    expect(await chargeBeside(at)).toBeGreaterThanOrEqual(0);
  }, T);

  it("row 3: back on the first screen 'US' brings the dollars back", async () => {
    const { at } = await start("GB");
    await at.open(); await toCheckout(at, "UK");
    await at.sees(POUNDS);
    await at.press("Back"); await at.sees("Your email");
    await at.press("Back"); await at.page.getByRole("radio", { name: "US", exact: true }).waitFor();
    await toCheckout(at, "US");
    await at.sees(DOLLARS);
    expect(await prices(at)).toEqual(all(DOLLARS));
    expect(await at.reads()).not.toContain("£");
  }, T);

  it.each([undefined, "GB"])("row 4: 'G1' is refused in words and isn't stored (before it stood %s)", async before => {
    const { at, page } = await start(before), kept = at.stored(at.screens.country);
    const box = page.whenPicked("UK", "Price country");
    await box.click(); await page.tab.keyboard.press("ControlOrMeta+a"); await page.tab.keyboard.type("G1", { delay: 20 }); await page.tab.keyboard.press("Tab");
    const answers = await page.save();
    expect(answers.filter(status => status < 300), "nothing was saved").toEqual([]);
    expect(await says(page.tab)).toContain(REFUSED);
    expect(at.stored(at.screens.country)).toEqual(kept);
    expect(JSON.stringify(kept)).not.toContain("G1");
    await page.reload();
    expect(await page.whenPicked("UK", "Price country").inputValue()).toBe(before ?? "");
  }, T);
=======
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openShop, PLAN_A_SOLD, sold, type Shop, type Visitor } from "./helpers/dyn-t29-shop.js";

// T29.4 An answer sets the price country (F8, X123 (1)).
const LONG = 400_000;
const REFUSED = "Enter a two-letter country code, such as US or GB.";

describe("T29.4 an answer sets the price country", () => {
  let shop: Shop;
  beforeAll(async () => { shop = await openShop({ priceCountry: true }); }, LONG);
  beforeEach(() => shop.fresh());
  afterAll(async () => { await shop?.close(); }, LONG);

  async function pounds(visitor: Visitor): Promise<void> {
    for (const text of [await visitor.planText(), await visitor.totalText(), await visitor.payText()]) {
      expect(text).toContain("£19.99");
      expect(text).not.toContain("$");
    }
    const charge = await visitor.atButton("$24.99 USD");
    expect(charge.visible).toBe(true);
    expect(charge.distance).toBeLessThanOrEqual(32);
  }
  async function dollars(visitor: Visitor): Promise<void> {
    for (const text of [await visitor.planText(), await visitor.totalText(), await visitor.payText()]) {
      expect(text).toContain("$24.99");
      expect(text).not.toContain("£");
    }
  }
  async function toCheckout(answer: string): Promise<Visitor> {
    const visitor = await shop.visitor("stripe");
    await visitor.pick(answer);
    await visitor.email();
    await visitor.atCheckout();
    return visitor;
  }

  it("row 1: 'UK' shows pounds, says the dollars at the button and charges dollars", async () => {
    const visitor = await toCheckout("UK");
    await visitor.picture("t29-4-row1-pounds");
    await pounds(visitor);
    await visitor.card("good");
    await visitor.pay(await visitor.payText());
    await visitor.thankYou();
    expect(shop.charges()).toEqual([{ cents: 2499, currency: "usd", outcome: "paid" }]);
    expect(sold(shop.told)).toEqual(PLAN_A_SOLD);
    expect(await shop.purchases()).toBe(1);
    expect(shop.unknown).toEqual([]);
    await visitor.close();
  }, LONG);

  it("row 2: still pounds after the checkout is reloaded", async () => {
    const visitor = await toCheckout("UK");
    await visitor.reload();
    await visitor.atCheckout();
    await pounds(visitor);
    await visitor.close();
  }, LONG);

  it("row 3: back to screen 1, 'US' picked, shows dollars", async () => {
    const visitor = await toCheckout("UK");
    await pounds(visitor);
    await visitor.backToFirst();
    await visitor.pick("US");
    await visitor.email();
    await visitor.atCheckout();
    await visitor.picture("t29-4-row3-dollars");
    await dollars(visitor);
    await visitor.close();
  }, LONG);

  it("row 4: 'G1' as the Price country is refused and nothing is stored", async () => {
    const editor = await shop.funnelEditor();
    expect(await editor.priceCountry("UK")).toBe("GB");
    const before = await shop.storedFunnel();
    await editor.typePriceCountry("UK", "G1");
    const refused = await editor.save("UK");
    expect(refused.page).toContain(REFUSED);
    expect(refused.saved).toBe(false);
    expect(await shop.storedFunnel()).toBe(before);
    await editor.reload();
    expect(await editor.priceCountry("UK")).toBe("GB");
    expect(shop.unknown).toEqual([]);
    await editor.close();
  }, LONG);
>>>>>>> a4ccb6857
});
