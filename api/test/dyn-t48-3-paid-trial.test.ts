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
    ["two whole Checkouts, F with the line and the crossed price", { plans: ["F"], twice: true }],
    ["two whole Checkouts, T with the line", { plans: ["T"], twice: true }],
    ["Plans and line in one, Payment in the other, T", { plans: ["T"], apart: true }],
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

    async function paidPage(how: string, from: number) {
      // The first page asks for the email again where the visit starts over.
      const said = async () => String(await page.evaluate(() => (globalThis as any).document.body.innerText)); // eslint-disable-line @typescript-eslint/no-explicit-any
      const email = page.locator("input[type=email]:visible").first();
      const come = await s.until(one => one.text.includes(SUCCESS), from, 8000) || await email.isVisible();
      if (!come) throw new Error(`${how}: no '${SUCCESS}'; at ${page.url().split("?")[0]}, ${s.moments.length - from} changes; ${s.story()}`);
      const again = await email.isVisible();
      if (again) { await s.enter(); await expect.poll(said, { timeout: 15_000, message: how }).toContain(SUCCESS); }
      await page.waitForTimeout(1500);
      const now = s.moments.at(-1)!, words = now.text.join(" | ");
      console.log(`T48 | T48.3 ${name}, ${how}${again ? ", through the first page" : ""} | ${words}`);
      expect.soft({ how, success: words.split(SUCCESS).length - 1, line: now.line, crossed: now.crossed, pay: await page.locator(".lg-dyn-pay-submit:visible").count(), plans: await page.locator("[data-l9-plan]:visible").count(), money: /\$\d/.test(words) })
        .toEqual({ how, success: 1, line: "", crossed: [], pay: 0, plans: 0, money: false });
      return page.screenshot({ path: `${process.env.HAND_PICTURES ?? "/tmp"}/paid-${name.replace(/\W+/g, "-")}-${how}.png` });
    }
    expect(end.text).toContain(THANKS);
    const back = s.moments.length; await page.getByRole("button", { name: "Back", exact: true }).filter({ visible: true }).first().click(); await paidPage("Back", back);
    const again = s.moments.length; await page.reload(); await paidPage("reload", again);

    const late = prices(paidAt, thanked), after = prices(thanked);
    console.log(`T48 | T48.3 ${name}, requests | ${JSON.stringify({ late, after, posts: posts.slice(postsAt), subscriptions: own(), charges: side.charges, trouble: s.trouble, unknown: side.unknown })}`);
    expect(own().filter(sub => !sub.canceled)).toEqual([{ canceled: false, card: "succeeded" }]);
    expect(side.charges).toEqual([]);
    expect(after, "prices asked for after the payment").toEqual([]);
    expect(late.length, "price requests on their way at the payment: " + late.join(", ")).toBeLessThanOrEqual(1);
  }, 120_000);
});
