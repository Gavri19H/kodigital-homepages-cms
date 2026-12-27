<<<<<<< aea6cb4e8
// T29.3: an extra offer the app account can't charge because no card is saved says so, and doesn't say 'declined'. Written from
// the page alone (tasks/T29-tester.md), before any product code was read. The buyer pays plan A by card first; the app account
// is a stand-in that writes down every request.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeBrowser, hasBrowser, openShop, SKIP, THANKS, type Shop } from "./helpers/t29-shop";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const T = 120_000, EXTRA_ID = "100000000000000000000003", ADD = "Add to my plan";
let shop: Shop;
afterEach(async () => { await shop?.close(); });
afterAll(closeBrowser);
/** What the app account was asked for the extra offer: the plan each time. */
const askedForExtra = () => shop.side.asked29.filter(one => /POST .*\/stripe\/subscription\/special$/.test(one.line)).map(one => one.fields.find(([name]) => name === "planId")?.[1]);

describe.skipIf(!hasSqlite || !hasBrowser)("T29.3 an extra offer without a saved card", () => {
  beforeEach(async () => {
    shop = await openShop({ identity: "app_account", signedIn: true, planId: true, extra: { planId: EXTRA_ID, route: "special", screen: true } });
    await shop.open();
    await (await shop.toCheckout()).tap();
    await shop.sees(ADD);
    expect(shop.side.charges, "set-up: plan A is paid").toEqual([{ way: "card", cents: 2499, currency: "usd" }]);
  }, T);

  it("row 1: 'No saved card.' is told as it is, nothing was bought, and the skip button goes on", async () => {
    shop.side.special = [[402, { success: false, message: "No saved card." }]];
    await shop.press(ADD);
    await shop.sees(/no (saved card|card (is|was|has been) saved)|not saved a card/i);
    await shop.page.waitForTimeout(1000);
    const page = await shop.reads();
    expect(page).toMatch(/no purchase was made|nothing (was|has been) (bought|charged|purchased)|not (been )?charged/i);
    expect(page).not.toMatch(/declined/i);
    expect(await shop.page.getByText("Try again").filter({ visible: true }).count()).toBe(0);
    await shop.press(SKIP);
    await shop.sees(THANKS);
    expect(askedForExtra()).toEqual([EXTRA_ID]);
    expect(shop.side.charges).toHaveLength(1);
  }, T);

  it("row 2: a card error is a decline, and 'Try again' asks the app account once more", async () => {
    shop.side.special = [[402, { error: { type: "card_error" } }], [200, { success: true, data: { subscriptionId: "sub_extra", firstChargeAmount: 9.99 } }]];
    await shop.press(ADD);
    await shop.sees("Your payment was declined. Please try again.");
    await shop.page.waitForTimeout(1500);
    expect(await shop.reads()).not.toMatch(/card is saved|saved card/i);
    expect(askedForExtra(), "nothing asks again by itself").toEqual([EXTRA_ID]);
    await shop.press("Try again");
    await shop.sees(THANKS);
    await shop.page.waitForTimeout(1500);
    expect(askedForExtra()).toEqual([EXTRA_ID, EXTRA_ID]);
  }, T);
=======
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openShop, type Shop } from "./helpers/dyn-t29-shop.js";

// T29.3 An extra offer without a saved card (P09:R7-067: the visitor sees the correct reason).
const LONG = 400_000;
const NO_CARD = /\bno (saved )?card\b|card (is|was) not saved|card isn.t saved|(don.t|do not) have a saved card/i;
// The page asks for the meaning, not for words. "No purchase was made" was added after the first run showed it.
const NOTHING_BOUGHT = /no purchase (was|has been) made|nothing (was|has been) (bought|purchased|charged)|(was|were|have) not (been )?(charged|bought)|weren.t charged/i;

describe("T29.3 the app account refuses the extra offer", () => {
  let shop: Shop;
  beforeAll(async () => { shop = await openShop({ appAccount: true }); }, LONG);
  beforeEach(() => shop.fresh());
  afterAll(async () => { await shop?.close(); }, LONG);

  it("row 1: 402 'No saved card.' is said as it is, and the skip button goes on", async () => {
    const buyer = await shop.visitor("stripe", { signedIn: true });
    const paid = shop.charges().length;
    shop.extraAnswers(402, { success: false, message: "No saved card." });
    await buyer.press("Add the extra");
    const text = await buyer.message();
    await buyer.picture("t29-3-row1-no-card");
    expect(shop.extraAsked()).toHaveLength(1);
    expect(text).toMatch(NO_CARD);
    expect(text).toMatch(NOTHING_BOUGHT);
    expect(text).not.toMatch(/declined/i);
    expect(await buyer.visible("Try again")).toBe(false);
    expect(shop.charges()).toHaveLength(paid);
    await buyer.press("No thanks");
    await buyer.afterExtra();
    expect(shop.extraAsked()).toHaveLength(1);
    expect(shop.unknown).toEqual([]);
    await buyer.close();
  }, LONG);

  it("row 2: 402 card_error is a declined payment, 'Try again' asks once more", async () => {
    const buyer = await shop.visitor("stripe", { signedIn: true });
    shop.extraAnswers(402, { error: { type: "card_error" } });
    await buyer.press("Add the extra");
    const text = await buyer.message();
    await buyer.picture("t29-3-row2-declined");
    expect(text).toContain("Your payment was declined. Please try again.");
    expect(shop.extraAsked()).toHaveLength(1);
    await buyer.press("Try again");
    await expect.poll(() => shop.extraAsked().length, { timeout: 60_000 }).toBe(2);
    expect(await buyer.message()).toContain("Your payment was declined. Please try again.");
    expect(shop.extraAsked()).toHaveLength(2);
    expect(shop.unknown).toEqual([]);
    await buyer.close();
  }, LONG);
>>>>>>> a4ccb6857
});
