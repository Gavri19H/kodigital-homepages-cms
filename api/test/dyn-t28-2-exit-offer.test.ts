// T28.2: the exit offer tells a claim as converted, once and with the new price only, and every other way out as closed, once.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { hasBrowser } from "./helpers/t07-checkout";
import { CLAIM, closeBrowser, NO, openShop, type Shop } from "./helpers/t28-shop";

let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; }, 30_000);
afterAll(closeBrowser, 30_000);

/** The visitor stands on the checkout, presses Back, and the pop-up is there. */
async function leaving() {
  shop = await openShop({ exit: true, moments: { popup_converted: ["price"], popup_closed: ["price"] } });
  await shop.toCheckout();
  await shop.page.waitForTimeout(500);
  await shop.page.evaluate(() => globalThis.history.back());
  await shop.page.getByRole("button", { name: CLAIM }).waitFor();
  await shop.page.waitForTimeout(600);
  expect(shop.told()).toEqual([]);
  return shop;
}
const moments = (one: Shop) => one.told().map(told => told.moment);

describe.skipIf(!hasBrowser)("T28.2 the exit offer", () => {
  it("row 1: a claim: converted once with 12.49, nothing closed", async () => {
    const it = await leaving();
    await it.press(CLAIM);
    await it.sees("$12.49");
    await it.quiet();
    expect(it.told().map(told => ({ ...told, price: String(told.price) }))).toEqual([{ moment: "popup_converted", price: "12.49" }]);
  }, 60_000);
  it("row 2: No thanks: closed once, nothing converted", async () => {
    const it = await leaving();
    await it.press(NO);
    await it.page.getByRole("button", { name: CLAIM }).waitFor({ state: "hidden" });
    await it.quiet();
    expect(moments(it)).toEqual(["popup_closed"]);
  }, 60_000);
  it("row 2: the x: closed once, nothing converted", async () => {
    const it = await leaving();
    await it.press(/close/i);
    await it.page.getByRole("button", { name: CLAIM }).waitFor({ state: "hidden" });
    await it.quiet();
    expect(moments(it)).toEqual(["popup_closed"]);
  }, 60_000);
  it("row 2: a tap beside it: closed once, nothing converted", async () => {
    const it = await leaving();
    await it.page.touchscreen.tap(195, 12);
    await it.page.getByRole("button", { name: CLAIM }).waitFor({ state: "hidden" });
    await it.quiet();
    expect(moments(it)).toEqual(["popup_closed"]);
  }, 60_000);
  it("row 3: the claim is pressed twice within 300 ms: as row 1", async () => {
    const it = await leaving(), box = (await it.page.getByRole("button", { name: CLAIM }).boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await it.page.evaluate(() => { const seen: number[] = (globalThis as any).__taps = []; (globalThis as any).document.addEventListener("pointerdown", () => seen.push(performance.now()), true); }); // eslint-disable-line @typescript-eslint/no-explicit-any
    await Promise.all([it.page.touchscreen.tap(x, y), it.page.touchscreen.tap(x, y)]);
    const [first, second] = await it.page.evaluate(() => (globalThis as any).__taps as number[]); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(second! - first!, "SET-UP: two taps within 300 ms").toBeLessThan(300);
    await it.sees("$12.49");
    await it.quiet();
    expect(it.told().map(told => ({ ...told, price: String(told.price) }))).toEqual([{ moment: "popup_converted", price: "12.49" }]);
  }, 60_000);
});
