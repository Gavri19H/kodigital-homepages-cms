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
    expect(end.text).toContain(THANKS);
    // Back never leads from the thank-you screen into a paid checkout: an older rule ("keeps Back within paid screens").
    await page.getByRole("button", { name: "Back", exact: true }).filter({ visible: true }).first().click();
    expect.soft(await look("Back")).toEqual({ success: 0, thanks: true });
    await page.reload(); await look("reload");
    // So the paid checkout is reached as a returning buyer does: the address opened again in the same tab.
    await page.goto(page.url());
    expect.soft(await look("opened again")).toEqual({ success: 1, thanks: false });
    await page.reload();
    expect.soft(await look("opened again, reload")).toEqual({ success: 1, thanks: false });

    const late = prices(paidAt, thanked), after = prices(thanked);
    console.log(`T48 | T48.3 ${name}, requests | ${JSON.stringify({ late, after, posts: posts.slice(postsAt), subscriptions: own(), charges: side.charges, trouble: s.trouble, unknown: side.unknown })}`);
    expect(own().filter(sub => !sub.canceled)).toEqual([{ canceled: false, card: "succeeded" }]);
    expect(side.charges).toEqual([]);
    expect(after, "prices asked for after the payment").toEqual([]);
    expect(late.length, "price requests on their way at the payment: " + late.join(", ")).toBeLessThanOrEqual(1);
  }, 120_000);
});
