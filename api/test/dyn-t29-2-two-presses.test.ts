// T29.2: two presses on a Pay button that says 'Pagar' pay once. Written from the page alone (tasks/T29-tester.md), before any
// product code was read. The label is typed in the real editor (Checkout, After, Buttons and
// labels, 'Pay button'); the presses are real ones at the place where the button stands at that moment.
import { exactWait } from "./helpers/page-ready";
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
  await page.payButton("Pagar");
  expect(await page.save(), "set-up: the label is saved").toEqual([200]);
  await page.tab.context().close();
  await at.open();
  await at.toCheckout(PAGAR);
  return at;
}
/** One real press where the button that pays stands right now, and whether it was on the button: the page may have moved it. */
async function hit(at: Shop) {
  const spot = await at.page.evaluate(() => { const w = globalThis as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const b = [...w.document.querySelectorAll("button")].find((one: any) => /pagar|process/i.test(one.textContent) && one.checkVisibility()); // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!b) return null;
    const r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    return { x, y, on: b.contains(w.document.elementFromPoint(x, y)) } as { x: number; y: number; on: boolean }; });
  if (!spot) return false;
  if (at.page.viewportSize()!.width < 768) await at.page.touchscreen.tap(spot.x, spot.y); else await at.page.mouse.click(spot.x, spot.y);
  return spot.on;
}
/** Two presses; gives the time between them and whether both were on the button. */
async function twice(at: Shop) {
  const from = Date.now(), first = await hit(at);
  await exactWait(at.page, 90);
  const second = await hit(at);
  return { apart: Date.now() - from, on: [first, second] };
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
    await exactWait(at.page, 80);
  }
  return { free: [...seen], words: [...words] };
}

describe.skipIf(!hasSqlite || !hasBrowser)("T29.2 two presses on a translated Pay button", () => {
  it.each([390, 1280])("row 1: two presses by card are one purchase and one charge (%i wide)", async width => {
    const at = await atCheckout({ width });
    at.side.slowCards = 3000;
    const { apart, on } = await twice(at);
    expect(apart, "set-up: the presses are within 300 ms").toBeLessThan(300);
    expect(on, "set-up: both presses are on the button").toEqual([true, true]);
    const looked = await pressable(at, 2000);
    expect.soft(looked.free, "a button that can be pressed while it waits").toEqual([]);
    await hit(at);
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
    const { apart, on } = await twice(at);
    expect(apart, "set-up: the presses are within 300 ms").toBeLessThan(300);
    expect(on, "set-up: both presses are on the button").toEqual([true, true]);
    expect.soft((await pressable(at, 2000)).free, "a button that can be pressed while it waits").toEqual([]);
    // Three seconds for the answer, and as long again for a second one that would come late.
    await at.page.waitForTimeout(8000);
    expect.soft(at.serverPosts.filter(one => /checkoutUrl/.test(one)), "addresses our server made").toHaveLength(1);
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
