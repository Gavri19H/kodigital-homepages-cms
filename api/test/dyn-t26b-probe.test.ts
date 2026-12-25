import { afterAll, afterEach, expect, it } from "vitest";
import { closeBrowser, openShop, type Shop } from "./helpers/t07-checkout";
type InPage = any; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const document: InPage, localStorage: InPage, sessionStorage: InPage;
let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; }, 30_000);
afterAll(closeBrowser, 30_000);
const price = { regular: 2999 };
const pay = () => shop!.page.locator(".lg-dyn-pay-submit:visible");
const on = () => shop!.page.locator(".lg-dyn-pay-retry:visible");
const text = (): Promise<string> => shop!.page.evaluate(() => document.body.innerText);
const shows = (want: string) => expect.poll(text, { timeout: 12_000 }).toContain(want);
async function ready() { await shows("Test card").catch(() => {}); await expect.poll(() => pay().count(), { timeout: 12_000 }).toBe(1); await shop!.page.waitForTimeout(500); }
async function anew() {
  const { page, address } = shop!;
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.context().clearCookies();
  await page.goto(address); await page.getByText("See the plans").click(); await ready();
}
async function owner(after: string[], extra: object = {}) {
  shop = await openShop({ typed: price, charged: price, after: after.length ? after : ["First next"], wallet: true, ...extra });
  await ready(); await pay().click();
  if (after.length) await shows("Text of " + after[0]!); else await shop.page.waitForTimeout(3000);
  expect(shop.side.charges).toHaveLength(1);
  await anew();
}
const SAID = "You already have an active membership. Open Account to manage your plan instead of checking out again.";
async function refused(said = SAID, button = 1) {
  await shows(said); await shop!.page.waitForTimeout(500);
  const seen = await shop!.page.evaluate(() => [...document.querySelectorAll("button")].filter((b: InPage) => b.checkVisibility()).map((b: InPage) => b.className + "|" + b.innerText));
  console.error("BUTTONS " + JSON.stringify(seen) + (await shop!.page.evaluate(() => [...document.querySelectorAll("[data-lg-section]")].map((e: InPage) => e.getAttribute("data-lg-index") + (e.hidden ? "h" : "") + ":" + (e.textContent as string).trim().slice(0, 20)))).join(" / "));
  expect(await on().count()).toBe(button); if (button) expect(await on().innerText()).toBe("Continue"); expect(await pay().count()).toBe(0);
  expect(await shop!.page.locator("button:visible", { hasText: "Try again" }).count()).toBe(0);
  expect(shop!.side.charges).toHaveLength(1);
}
const all = ["create", "offer", "app", "last"];
it.each(["once", "twice"])("card, %s, reload, Back, Pay", async times => {
  await owner(all); await pay().click(); await refused();
  if (times === "once") await on().click(); else await on().dblclick({ delay: 20 });
  await shows("Text of app"); await shop!.page.waitForTimeout(700);
  expect(await text()).toContain("Text of app");
  await shop!.page.reload(); await shows("Text of app"); await shop!.page.waitForTimeout(1500); expect(await text()).toContain("Text of app");
  await shop!.page.goBack(); await ready(); await pay().click(); await refused();
  await on().click(); await shows("Text of app");
  // Another buyer here is not let through.
  const stored = await shop!.page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  expect(stored).not.toContain("lg_dyn_l9_paid"); expect(stored).not.toContain("lg_dyn_l9_purchase:");
}, 90_000);
it("wallet, then another plan", async () => {
  await owner(all); await shop!.page.locator("[data-stand-in-wallet]").click(); await refused();
  await shop!.page.locator("button:visible", { hasText: "Twelve weeks" }).click(); await ready(); await pay().click(); await refused();
  await on().click(); await shows("Text of app");
}, 90_000);
it.each([
  [["create", "hidden app", "offer", "app two", "last"], "app two"], [["create", "hidden app", "last"], "last"],
  [["create", "offer", "last", "hidden z"], "last"],
])("goes from %j to %s", async (after, to) => {
  await owner(after); await pay().click(); await refused(); await on().click(); await shows("Text of " + to);
}, 90_000);
it("no way on: every later screen hidden", async () => {
  shop = await openShop({ typed: price, charged: price, after: ["hidden app", "hidden z"] });
  await ready(); await pay().click(); await expect.poll(() => shop!.side.charges.length, { timeout: 12_000 }).toBe(1); await shop.page.waitForTimeout(1500);
  await anew(); await pay().click(); await shows(SAID);
  if (await on().count()) await on().click();
  await shop.page.waitForTimeout(500); await refused(SAID, 0);
  await shop.page.locator("button:visible", { hasText: "Twelve weeks" }).click(); await ready();
}, 90_000);
it("the checkout is the last screen", async () => {
  shop = await openShop({ typed: price, charged: price, after: [] });
  await ready(); await pay().click(); await expect.poll(() => shop!.side.charges.length, { timeout: 12_000 }).toBe(1); await shop.page.waitForTimeout(1500);
  await anew(); await pay().click(); await refused(SAID, 0);
}, 90_000);
it("PayPro", async () => {
  shop = await openShop({ typed: price, charged: price, payproTyped: price, payproOpens: true, source: "offer", after: all });
  await shop.page.waitForTimeout(3000);
  (shop.side as InPage).subs.set("sub_owned", { id: "sub_owned", price: shop.plan.ref, intent: { status: "succeeded" } } as never);
  await pay().click(); await shows("You already have an active membership."); await shop.page.waitForTimeout(500);
  expect(await text()).not.toContain("Open Account"); expect(await pay().count()).toBe(0); expect(shop.side.payproOpened).toBe(0);
  await on().dblclick(); await shows("Text of app"); await shop.page.waitForTimeout(700); await shop.page.reload(); await shows("Text of app");
  await shop.page.goBack(); await expect.poll(() => pay().count(), { timeout: 12_000 }).toBe(1); await shop.page.waitForTimeout(1500); await pay().click(); await shows("You already have an active membership.");
}, 90_000);
