// T48 joined with "already paid": a buyer whose free trial has started comes back to the checkout by the page's own Back button and by a reload.
// 'Payment successful!' stands there once in place of plans, line, crossed price and Pay, although the page has a second
// Checkout; there is one subscription, and no price is asked for any more. F has the crossed price, T has the line alone.
// One request that the second Checkout had already sent when the buyer paid is allowed, and printed.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { hasBrowser } from "./helpers/t07-checkout";
import { closeBrowser, openShop, THANKS, type Order, type Shop } from "./helpers/dyn-t48-shop";

const SUCCESS = "Payment successful!";
let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; }, 30_000);
afterAll(closeBrowser, 30_000);

describe.skipIf(!hasBrowser)("T48.3 a trial that is paid, on a page with two Checkouts", () => {
  it.each<[string, Order]>([
    ["checkout last, two whole Checkouts, F with the line and the crossed price", { plans: ["F"], twice: true, last: true }],
    ["checkout last, two whole Checkouts, T with the line", { plans: ["T"], twice: true, last: true }],
    ["checkout last, Plans and line in one, Payment in the other, T", { plans: ["T"], apart: true, last: true }],
    ["a thank-you screen after it, two whole Checkouts, T with the line", { plans: ["T"], twice: true }],
  ])("%s: pay once, Back, reload", async (name, order) => {
    const s = shop = await openShop({ ...order, back: true }), { page, side } = s;
    const posts: string[] = [];
    page.on("request", r => { if (r.method() === "POST") posts.push(new URL(r.url()).pathname); });
    const before = await s.payable();
    expect(before.line, "SET-UP: the line stands there before").toBe("Renews at $29.99 every 4 weeks");
    // The moment of the payment: when the page hands the card to the card company.
    let paidAt = -1, postsAt = -1;
    const real = side.browser.bind(side);
    side.browser = (what, secret, wallet) => { if (what === "pay" && paidAt < 0) { paidAt = side.sent.length; postsAt = posts.length; } return real(what, secret, wallet); };
    const end = await s.press();
    const thanked = side.sent.length, prices = (from: number, to?: number) => side.sent.slice(from, to).map(one => one.line).filter(line => /^GET (\/v1\/(prices|plans|products|coupons)|app\/stripe\/plans)|create_preview/.test(line));
    const own = () => [...(side as any).subs.values()].map((sub: any) => ({ canceled: sub.canceled, card: sub.intent.status })); // eslint-disable-line @typescript-eslint/no-explicit-any

    /** What the page says once it is quiet; nowhere may it sell again. The first page asks for the email where the visit starts over. */
    async function look(how: string) {
      await page.waitForTimeout(2500);
      const email = page.locator("input[type=email]:visible").first(), first = await email.isVisible();
      if (first) { await s.enter(); await page.waitForTimeout(3000); }
      const now = s.moments.at(-1)!, words = now.text.join(" | "), success = words.split(SUCCESS).length - 1;
      console.log(`T48 | T48.3 ${name}, ${how}${first ? ", through the first page" : ""} | ${words}`);
      expect.soft({ how, line: now.line, crossed: now.crossed, pay: await page.locator(".lg-dyn-pay-submit:visible").count(), plans: await page.locator("[data-l9-plan]:visible").count(), money: /\$\d/.test(words) })
        .toEqual({ how, line: "", crossed: [], pay: 0, plans: 0, money: false });
      await page.screenshot({ path: `${process.env.HAND_PICTURES ?? "/tmp"}/paid-${name.replace(/\W+/g, "-")}-${how.replace(/\W+/g, "-")}.png` });
      return { success, thanks: now.text.includes(THANKS) };
    }
    // Without a thank-you screen the paid page says it, once. With one the buyer stays there: Back leads into no paid checkout (an older rule).
    const stands = order.last ? { success: 1, thanks: false } : { success: 0, thanks: true };
    expect(end.bought).toBe(true);
    expect.soft(await look("paid"), "paid").toEqual(stands);
    const back = page.getByRole("button", { name: "Back", exact: true }).filter({ visible: true }).first();
    const own2 = await back.isVisible();
    if (own2) await back.click(); else await page.evaluate(() => (globalThis as any).history.back()); // eslint-disable-line @typescript-eslint/no-explicit-any
    const how = own2 ? "Back" : "Back of the browser";
    expect.soft(await look(how), how).toEqual(stands);
    for (const next of ["reload", "opened again", "opened again and reload"]) {
      if (next === "opened again") await page.goto(page.url()); else await page.reload();
      expect.soft(await look(next), next).toEqual(stands);
    }

    const late = prices(paidAt, thanked), after = prices(thanked);
    console.log(`T48 | T48.3 ${name}, requests | ${JSON.stringify({ late, after, posts: posts.slice(postsAt), subscriptions: own(), charges: side.charges, trouble: s.trouble, unknown: side.unknown })}`);
    expect(own().filter(sub => !sub.canceled)).toEqual([{ canceled: false, card: "succeeded" }]);
    expect(side.charges).toEqual([]);
    expect(after, "prices asked for after the payment").toEqual([]);
    expect(late.length, "price requests on their way at the payment: " + late.join(", ")).toBeLessThanOrEqual(1);
  }, 120_000);

  it.each<[string, Order]>([["two whole Checkouts", { plans: ["T"], twice: true }], ["Plans and line in one, Payment in the other", { plans: ["T"], apart: true }]])("the step after the payment is refused, %s: the page doesn't sell again", async (name, order) => {
    const s = shop = await openShop({ ...order, last: true, refused: true, back: true }), { page, side } = s;
    await s.payable();
    const pays = page.locator(".lg-dyn-pay-submit:visible");
    await pays.first().click();
    await s.until(one => one.text.some(line => /trouble loading the next step/.test(line)), 0, 20_000);
    await page.waitForTimeout(3000);
    const now = s.moments.at(-1)!, count = await pays.count(), subs = () => side.sent.filter(one => one.line === "POST /v1/subscriptions" && one.status === 200).length, before = subs();
    if (count) { await page.screenshot({ path: `${process.env.HAND_PICTURES ?? "/tmp"}/refused-${name.replace(/\W+/g, "-")}.png` }); await pays.first().click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(4000); }
    console.log(`T48 | T48.3 refused, ${name} | ${JSON.stringify({ count, before, afterAnotherPress: subs(), trouble: s.trouble, text: now.text, then: s.moments.at(-1)!.text })}`);
    expect.soft(subs(), "subscriptions after another press").toBe(1);
    expect(now.text.join(" | ").split(SUCCESS).length - 1, now.text.join(" | ")).toBe(1);
    expect(count).toBe(0);
  }, 90_000);
});
