// T65.2: whoever comes back from the PayPro shop unpaid sees the exit offer once, and pays its price once.
import { afterAll, describe, expect, it } from "vitest";
import { closeBrowser, hasBrowser } from "./helpers/t07-checkout";
import { button, COUPON, LOWER, PAY, walk, words, type Standing, type Visit } from "./helpers/dyn-t65-shop";

afterAll(closeBrowser, 30_000);
const LIMIT = 90_000, exit = { exit: true }, claim = (v: Visit) => button(v.page, "Claim");

/** RETURN, and the offer comes up by itself. */
async function offered(v: Visit) {
  await v.toPay(v.page); await v.leave(); await v.back();
  await claim(v).waitFor();
  await words(v.page, "Stay").first().waitFor();
}
/** Long enough for an offer that comes by itself. */
async function never(v: Visit) {
  await v.quiet(4000);
  expect(await v.stays(v.page), "how often the exit offer came up").toBe(0);
  expect(await claim(v).count()).toBe(0);
}

describe.skipIf(!hasBrowser)("T65.2 exit offer", () => {
  // Not a row: proves that the pop-up, its rule, its price list and coupon stand, before the shop was ever opened.
  it("set-up: Back on Pay itself opens the pop-up, and Claim lowers the price", () => walk(exit, async v => {
    await v.toPay(v.page); await v.ready(v.page);
    await v.page.goBack({ waitUntil: "commit" }).catch(() => null);
    await claim(v).waitFor();
    await words(v.page, "Stay").first().waitFor();
    await claim(v).tap();
    await v.press(v.page, LOWER);
    await expect.poll(() => v.openings.length, { timeout: 12_000 }).toBe(1);
    expect(v.issued.map(one => one.url.searchParams.get("coupon-code-to-add"))).toEqual([COUPON]);
  }), LIMIT);

  it("row 1: Pay reloaded before paying", () => walk(exit, async v => {
    await v.toPay(v.page); await v.ready(v.page);
    await v.page.reload({ waitUntil: "domcontentloaded" });
    await v.toPay(v.page, true); await v.ready(v.page);
    await never(v);
    expect(v.facts()).toEqual({ issued: 0, openings: 0, charges: [], purchases: 0 });
  }), LIMIT);

  it("row 2: RETURN opens Stay once, the shop stays closed", () => walk(exit, async v => {
    await offered(v);
    await v.quiet(4000);
    expect(await claim(v).count()).toBe(1);
    expect(await button(v.page, "No thanks").count()).toBe(1);
    expect(await v.stays(v.page)).toBe(1);
    expect(v.facts()).toEqual({ issued: 1, openings: 1, charges: [], purchases: 0 });
  }), LIMIT);

  it("row 3: Claim closes Stay and lowers the price on the button", () => walk(exit, async v => {
    await offered(v);
    await claim(v).tap();
    await v.ready(v.page, LOWER);
    // The pop-up takes a moment to fade out.
    await claim(v).waitFor({ state: "hidden", timeout: 2000 });
    expect(await button(v.page, PAY).count()).toBe(0);
    await v.quiet();
    expect(await v.stays(v.page)).toBe(1);
    expect(await claim(v).count()).toBe(0);
    expect(await button(v.page, LOWER).count()).toBe(1);
    expect(v.facts()).toEqual({ issued: 1, openings: 1, charges: [], purchases: 0 });
  }), LIMIT);

  for (const [row, choice, name, coupon, paid] of [[4, "Claim", LOWER, COUPON, "12.49 USD"], [5, "No thanks", PAY, null, "24.99 USD"]] as const) it(`row ${row}: Pay after ${choice}`, () => walk(exit, async v => {
    await offered(v);
    await button(v.page, choice).tap();
    await claim(v).waitFor({ state: "hidden" });
    await v.press(v.page, name);
    await expect.poll(() => v.openings.length, { timeout: 12_000 }).toBeGreaterThan(1);
    await v.atShop(v.page);
    await v.quiet();
    expect(v.facts()).toEqual({ issued: 2, openings: 2, charges: [paid], purchases: 0 });
    expect(v.replacement(coupon)).toEqual([]);
  }), LIMIT);

  for (const standing of ["pending order", "receipt alone", "paid"] satisfies Standing[]) it(`row 6: RETURN, ${standing}`, () => walk(exit, async v => {
    await v.toPay(v.page); await v.leave(); v.stand(standing); await v.back();
    await never(v);
    expect(v.facts()).toEqual({ issued: 1, openings: 1, charges: standing === "paid" ? ["24.99 USD"] : [], purchases: 0 });
  }), LIMIT);

  it("row 7: reloaded after No thanks", () => walk(exit, async v => {
    await offered(v);
    await button(v.page, "No thanks").tap();
    await claim(v).waitFor({ state: "hidden" });
    await v.page.reload({ waitUntil: "domcontentloaded" });
    await v.toPay(v.page, true); await v.ready(v.page);
    await never(v);
    expect(v.facts()).toEqual({ issued: 1, openings: 1, charges: [], purchases: 0 });
  }), LIMIT);
});
