// T28.3: 'Part seen' is told once per screen, when at least 30 % of the part stands in view, with the part's name.
import { exactWait } from "./helpers/page-ready";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { closeBrowser, hasBrowser, openShop, PHOTO, type Shop } from "./helpers/t28-shop";

declare const globalThis: any; // eslint-disable-line @typescript-eslint/no-explicit-any
let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; }, 30_000);
afterAll(closeBrowser, 30_000);

async function atCheckout() {
  shop = await openShop({ photo: true, moments: { part_seen: ["part_name"] } });
  await shop.toCheckout();
  await expect.poll(async () => Math.round((await where(shop!)).height), { message: "SET-UP: the picture is 400 px high" }).toBe(400);
  return shop;
}
const where = (one: Shop) => one.page.evaluate(id => {
  const page = globalThis, box = page.document.querySelector(`[data-lg-question="${id}"], [data-lg-part="${id}"], img[alt="A walk"]`).getBoundingClientRect(); // eslint-disable-line @typescript-eslint/no-explicit-any
  return { top: box.top, height: box.height, share: Math.max(0, Math.min(box.bottom, page.innerHeight) - Math.max(box.top, 0)) / box.height };
}, PHOTO);
/** Scrolls as a finger does, in small steps, until this share of the part shows (it comes in from below). */
async function until(one: Shop, share: number) {
  for (let i = 0; i < 400; i++) {
    const now = await where(one), rest = now.top - (844 - now.height * share);
    if (Math.abs(rest) < 1) break;
    await one.page.evaluate(by => globalThis.scrollBy({ top: by, behavior: "instant" }), Math.max(-120, Math.min(120, rest)));
    await one.page.waitForTimeout(20);
  }
  expect((await where(one)).share, "SET-UP: the share that shows").toBeCloseTo(share, 1);
}

describe.skipIf(!hasBrowser)("T28.3 a part that was seen", () => {
  it("row 1: open for 2 seconds, then a tenth of it shows: nothing is told", async () => {
    const it = await atCheckout();
    expect((await where(it)).share, "SET-UP: below the first view").toBe(0);
    await exactWait(it.page, 2000);
    expect(it.told()).toEqual([]);
    await until(it, 0.1);
    await it.quiet();
    expect(it.told()).toEqual([]);
  }, 60_000);
  it("row 2: half of it shows, away and back again on the same screen: told once, with its name", async () => {
    const it = await atCheckout();
    await until(it, 0.5);
    await it.quiet(2500);
    expect(it.told(), "at half").toEqual([{ moment: "part_seen", part_name: PHOTO }]);
    await it.page.evaluate(() => globalThis.scrollTo({ top: 0, behavior: "instant" }));
    await expect.poll(async () => (await where(it)).share, { message: "SET-UP: out of view" }).toBe(0);
    await it.page.waitForTimeout(1000);
    await until(it, 0.5);
    await it.quiet();
    expect(it.told(), "at the second time").toEqual([{ moment: "part_seen", part_name: PHOTO }]);
  }, 60_000);
});
