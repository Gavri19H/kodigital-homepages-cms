// By hand, throwaway: one walk per task, with pictures.
import { afterAll, afterEach, describe, it } from "vitest";
import { CLAIM, closeBrowser, hasBrowser, MAKE, openShop, PHOTO, THANKS, type Setup, type Shop } from "./helpers/t28-shop";

let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; }, 30_000);
afterAll(closeBrowser, 30_000);
const open = async (setup: Setup) => shop = await openShop(setup);

describe.skipIf(!hasBrowser).each([390, 1280])("by hand at %i", width => {
  it("1 payment and purchase", async () => {
    const s = await open({ width, registers: true, moments: { purchase: ["amount"] } });
    await s.page.waitForTimeout(800); await s.picture("1a-email");
    await s.toCheckout(); await s.page.waitForTimeout(1200); await s.picture("1b-checkout");
    await s.buy(); await s.sees(THANKS); await s.page.waitForTimeout(800); await s.picture("1c-thanks");
    await s.page.reload(); await s.page.waitForTimeout(2500); await s.picture("1d-reloaded");
    await s.page.evaluate(() => globalThis.history.back()); await s.page.waitForTimeout(2500); await s.picture("1e-back");
  }, 90_000);
  it("2 exit offer", async () => {
    const s = await open({ width, exit: true, moments: { popup_converted: ["price"], popup_closed: [] } });
    await s.toCheckout(); await s.page.waitForTimeout(800);
    await s.page.evaluate(() => globalThis.history.back());
    await s.page.getByRole("button", { name: CLAIM }).waitFor(); await s.page.waitForTimeout(800); await s.picture("2a-popup");
    await s.press(CLAIM); await s.sees("$12.49"); await s.page.waitForTimeout(1200); await s.picture("2b-claimed");
  }, 90_000);
  it("3 a part that was seen", async () => {
    const s = await open({ width, photo: true, moments: { part_seen: ["part_name"] } });
    await s.toCheckout(); await s.page.waitForTimeout(800); await s.picture("3a-top");
    for (const [name, share] of [["3b-tenth", 0.1], ["3c-half", 0.5]] as const) {
      await s.page.evaluate(share => { const g = globalThis as any, box = g.document.querySelector('img[alt="A walk"]').getBoundingClientRect(); g.scrollBy({ top: box.top - (g.innerHeight - box.height * share), behavior: "instant" }); }, share); // eslint-disable-line @typescript-eslint/no-explicit-any
      await s.page.waitForTimeout(800); await s.picture(name);
    }
    if (!JSON.stringify(s.told()).includes(PHOTO)) throw new Error("not told by hand");
  }, 90_000);
  it("4 the account", async () => {
    const s = await open({ width, registers: true, account: true, moments: { account_made: ["email"] } });
    await s.toCheckout(); await s.buy();
    await s.page.getByRole("button", { name: MAKE }).waitFor(); await s.page.waitForTimeout(1000); await s.picture("4a-account");
    await s.page.locator("input:visible:not([type=password])").first().pressSequentially("Wexcombe");
    for (const box of await s.page.locator("input[type=password]:visible").all()) await box.pressSequentially("Tamberlyn-quay-77");
    s.side.refusals = 1;
    await s.press(MAKE); await s.page.waitForTimeout(3000); await s.picture("4b-pressed-refused");
    await s.sees("This is taking longer than usual"); await s.picture("4c-taking-longer");
    await s.press(MAKE); await s.sees("That is all."); await s.page.waitForTimeout(800); await s.picture("4d-the-end");
  }, 90_000);
});
