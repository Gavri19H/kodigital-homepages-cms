// T29.2: two presses on a Pay button that says 'Pagar' pay once. Written from the page alone (tasks/T29-tester.md), before any
// product code was read. The label is typed in the real editor; the presses are real ones at the button's place on the screen.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { screenPage } from "./helpers/t29-operator";
import { closeBrowser, hasBrowser, openShop, THANKS, type Setup, type Shop } from "./helpers/t29-shop";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const T = 120_000, PAGAR = /Pagar/;
let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; });
afterAll(closeBrowser);

/** The checkout with 'Pagar' on its button, ready to be pressed. */
async function atCheckout(setup: Setup) {
  const at = shop = await openShop(setup), page = await screenPage(at, at.screens.checkout, "shop_checkout");
  await page.text("Pay button", "Pagar");
  expect(await page.save(), "set-up: the label is saved").toEqual([200]);
  await page.tab.context().close();
  await at.open();
  await at.toCheckout(PAGAR);
  return at;
}
/** Two presses at the button's place; gives the time between them and the place. */
async function twice(at: Shop) {
  const box = (await at.named(PAGAR).boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
  const hit = () => at.page.viewportSize()!.width < 768 ? at.page.touchscreen.tap(x, y) : at.page.mouse.click(x, y);
  const first = Date.now();
  await hit(); await at.page.waitForTimeout(90); await hit();
  return { apart: Date.now() - first, hit };
}
/** Looks for so long whether a button that pays can be pressed: one that says Pagar or Processing, enabled, and uncovered. */
async function pressable(at: Shop, ms: number) {
  const seen = new Set<string>(), words = new Set<string>();
  for (const until = Date.now() + ms; Date.now() < until;) {
    const now = await at.page.evaluate(() => { const w = globalThis as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      return [...w.document.querySelectorAll("button")].filter((b: any) => /pagar|process/i.test(b.textContent) && b.checkVisibility()).map((b: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
        const r = b.getBoundingClientRect(), top = w.document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return { text: b.textContent.trim() as string, free: !b.disabled && b.getAttribute("aria-disabled") !== "true" && w.getComputedStyle(b).pointerEvents !== "none" && !!top && b.contains(top) };
      }) as { text: string; free: boolean }[]; });
    for (const one of now) { words.add(one.text); if (one.free) seen.add(one.text); }
    await at.page.waitForTimeout(80);
  }
  return { free: [...seen], words: [...words] };
}

describe.skipIf(!hasSqlite || !hasBrowser)("T29.2 two presses on a translated Pay button", () => {
  it.each([390, 1280])("row 1: two presses by card are one purchase and one charge (%i wide)", async width => {
    const at = await atCheckout({ width });
    at.side.slowCards = 3000;
    const { apart, hit } = await twice(at);
    expect(apart, "set-up: the presses are within 300 ms").toBeLessThan(300);
    const looked = await pressable(at, 2000);
    expect(looked.free, "a button that can be pressed while it waits").toEqual([]);
    await hit();
    await at.sees(THANKS);
    await at.page.waitForTimeout(4000);
    expect(at.side.purchases).toHaveLength(1);
    expect(at.side.confirmations).toBe(1);
    expect(at.side.charges).toEqual([{ way: "card", cents: 2499, currency: "usd" }]);
    expect(at.errors).toEqual([]);
  }, T);

  it.each([390, 1280])("row 2: two presses through PayPro make one address and open one checkout (%i wide)", async width => {
    const at = await atCheckout({ width, provider: "paypro", signedIn: true });
    at.slow.ourServer = 3000;
    const { apart } = await twice(at);
    expect(apart, "set-up: the presses are within 300 ms").toBeLessThan(300);
    expect((await pressable(at, 2000)).free, "a button that can be pressed while it waits").toEqual([]);
    await expect.poll(() => at.side.opened.length, { timeout: 15_000 }).toBeGreaterThan(0);
    await at.page.waitForTimeout(5000);
    expect(at.serverPosts.filter(one => /checkoutUrl/.test(one)), "addresses our server made").toHaveLength(1);
    expect(at.side.opened, "checkouts that opened").toHaveLength(1);
    expect(await at.page.locator("iframe:visible").count()).toBe(1);
    expect(at.errors).toEqual([]);
  }, T);

  it("row 3: after a declined card and 'Try again' the good card is charged once", async () => {
    const at = await atCheckout({});
    at.side.slowCards = 3000; at.side.declines = 1;
    await at.press(PAGAR);
    await at.sees(/declined/i);
    expect([at.side.declined, at.side.charges.length]).toEqual([1, 0]);
    await at.press("Try again");
    await at.payReady(PAGAR);
    await at.press(PAGAR);
    await at.sees(THANKS);
    await at.page.waitForTimeout(4000);
    expect(at.side.charges).toEqual([{ way: "card", cents: 2499, currency: "usd" }]);
    expect(at.errors).toEqual([]);
  }, T);
});
