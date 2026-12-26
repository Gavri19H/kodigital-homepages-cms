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
});
