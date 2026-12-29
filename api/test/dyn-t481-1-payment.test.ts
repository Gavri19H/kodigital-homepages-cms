import { afterAll, afterEach, describe, expect } from "vitest";
import { closeBrowser } from "./helpers/t07-checkout";
import { closeBank, openShop, PAID, THANKS, type Setup, type Shop } from "./helpers/t12-bank";
const RETRY = /^(try again|retry|check again|try once more|confirm again)/i;
const PAY = /^(?!paypal).*\b(pay|buy|subscribe)\b/i;
let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; }, 30_000);
afterAll(closeBank, 30_000);

const text = () => shop!.page.locator("body").innerText();
const button = (name: RegExp) => shop!.page.getByRole("button", { name }).filter({ visible: true }).first();
const thanked = () => shop!.page.getByText(THANKS).isVisible().catch(() => false);

/** Opens the shop, waits until it can be paid, pays, and stands on the bank's page. */
async function toTheBank(setup: Setup) {
  shop = await openShop(setup);
  await expect(button(PAY)).toBeReady();
  await press();
  return shop;
}
async function press() {
  if (await button(/^paypal$/i).isVisible().catch(() => false)) await button(/^paypal$/i).click();
  else await button(PAY).click();
  await shop!.page.waitForURL(/bank\.example\.com/, { timeout: 15_000 });
}
expect.extend({
  async toBeReady(what: ReturnType<typeof button>) {
    const until = Date.now() + 15_000;
    while (Date.now() < until) {
      if (await what.isEnabled({ timeout: 200 }).catch(() => false)) return { pass: true, message: () => "ready" };
      await shop!.page.waitForTimeout(100);
    }
    return { pass: false, message: () => "no button to press; the page says: " + shop!.shown.at(-1)?.replace(/\s+/g, " ") + " | " + shop!.side.unknown.join(", ") };
  },
});
declare module "vitest" { interface Matchers<T = any> { toBeReady(): Promise<T> } } // eslint-disable-line @typescript-eslint/no-explicit-any

/** The bank's page: the buyer answers, and stands on the shop's page again. Gives the number of texts seen before. */
async function answer(yes: boolean) {
  const before = shop!.shown.length;
  await shop!.page.locator(yes ? "[data-yes]" : "[data-no]").click();
  await shop!.page.waitForURL(/shop\.t12\.test/, { timeout: 10_000, waitUntil: "commit" });
  return before;
}

/** Waits until one of these is there: the end of the purchase, a retry, or a button to pay. */
async function settle(ms: number, wanted: ("thanks" | "retry" | "pay")[]) {
  const from = Date.now();
  while (Date.now() - from < ms) {
    if (wanted.includes("thanks") && await thanked()) return { what: "thanks", ms: Date.now() - from };
    if (wanted.includes("retry") && await button(RETRY).isEnabled({ timeout: 50 }).catch(() => false)) return { what: "retry", ms: Date.now() - from };
    if (wanted.includes("pay") && await button(PAY).isEnabled({ timeout: 50 }).catch(() => false)) return { what: "pay", ms: Date.now() - from };
    await shop!.page.waitForTimeout(50);
  }
  return { what: "nothing", ms };
}

import { proof } from "./helpers/dyn-t481-cases";
import { walk, PAY as payPro, button as proButton, FAILED, words } from "./helpers/dyn-t65-shop";
import { openTill } from "./helpers/dyn-t21-till";

afterAll(closeBrowser, 30_000);

describe("piece 1", () => {
  for (const width of [390, 1280]) {
    for (const fault of ["refused", "lost"]) proof(17, width,
      fault + " mint → Pay immediately available, one new press opens one checkout", () => walk({ width }, async v => {
        const p = v.page;
        await v.toPay(p);
        let posts = 0;
        await p.route(/paypro\/mint(?:\?|$)/, async route => {
          if (route.request().method() !== "POST" || ++posts > 1) return route.fallback();
          if (fault === "refused") return route.fulfill({ status: 400, json: { code: "INVALID_REQUEST" } });
          const result = await route.fetch();
          expect(result.status()).toBe(200);
          return route.abort("connectionreset");
        });
        await v.press(p);
        await words(p, FAILED).waitFor();
        const pay = proButton(p, payPro);
        expect([posts, v.openings.length, await pay.count(), await pay.isEnabled().catch(() => false)])
          .toEqual([1, 0, 1, true]);
        await v.press(p);
        await v.atShop(p);
        await v.quiet();
        expect(posts).toBe(2);
        expect(v.facts()).toEqual({ issued: fault === "lost" ? 2 : 1, openings: 1, charges: [], purchases: 0 });
      }));

    for (const way of ["bank check", "PayPal"] as const) proof(18, width,
      way + " Back → Pay returns and buys exactly once", async () => {
        const { page, side } = await toTheBank({ way, who: "signed in", prices: "card company", width });
        await page.goBack({ waitUntil: "commit" });
        if ((await settle(15_000, ["retry", "pay"])).what === "retry") await button(RETRY).click();
        expect((await settle(15_000, ["pay"])).what).toBe("pay");
        expect(side.charges).toHaveLength(0);
        await press();
        await answer(true);
        expect((await settle(15_000, ["thanks"])).what).toBe("thanks");
        await expect.poll(() => side.purchases.length).toBe(1);
        expect(side.charges.map(c => [c.cents, c.currency])).toEqual([[PAID, "usd"]]);
      });
  }
});

describe("piece 2", () => {
  for (const width of [390, 1280]) proof(24, width,
    "select week → real renewal and unpicked strike → changed renewal requires another Pay", async () => {
      const till = await openTill({ picked: "A", apart: "screen", width });
      try {
        const { page, side } = till;
        await page.getByText("One week", { exact: true }).click();
        await till.until("week renews at the current price", m => m.picked === "B" && m.line.includes("$29.99"));
        const other = page.locator("[data-l9-plan]:visible").filter({ hasNotText: "One week" });
        const crossed = await other.locator("*").evaluateAll(nodes => nodes.filter(n => !n.childElementCount &&
          n.getClientRects().length && getComputedStyle(n).textDecorationLine.includes("line-through")).map(n => n.textContent?.trim()).filter(Boolean));
        expect(crossed).toEqual(["$29.99"]);
        expect(await page.locator("body").innerText()).not.toContain("$24.99");
        side.plans[0]!.price.regular = 3499;
        await page.getByText("On to the payment").click();
        expect((await till.firstPayable()).button).toContain("$6.99");
        expect(await till.press()).toBe("asked again");
        expect(side.charges).toHaveLength(0);
        expect(await page.locator("body").innerText()).toContain("$34.99");
        expect(await till.press()).toBe("bought");
        expect(side.charges.map(c => c.cents)).toEqual([699]);
        expect(await till.laterCharge()).toEqual({ cents: 3499, currency: "usd", weeks: 4 });
      } finally { await till.close(); }
    });
});
