import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeBrowser, EXTRA, OTHER, PLAN, THANKS, type Shop } from "./helpers/t07-checkout";
import { add, amounts, card, extraPage, pay, visit } from "./helpers/dyn-t440-shop";
import { check, checkoutView } from "./helpers/dyn-t440-screen";

afterAll(closeBrowser);
const revised = /^Pay \$\d/;
const full = (text: string) => [amounts(text), /SAVE|% OFF/i.test(text)];

describe("piece 3", () => {
  for (const width of [390, 1280]) for (const route of ["special", "feature_unlock"] as const) {
    describe(`${route} ${width}`, () => {
      let shop: Shop;
      const sent: { planId?: string; shown?: {amountCents: number; currency: string} }[] = [];
      const path = route === "special" ? "/stripe/subscription/special" : "/stripe/payment/feature-unlock";
      beforeAll(async () => {
        shop = await visit(width, route);
        await extraPage(shop);
        await checkoutView(shop.page, "T440-app-" + route + width);
        // Record the boundary, never acknowledge an app purchase on the provider's behalf.
        await shop.page.route("**" + path, async intercepted => {
          const req = intercepted.request();
          if (req.method() !== "POST") return intercepted.fallback();
          sent.push(req.postDataJSON());
          await intercepted.abort();
        });
      }, 30_000);
      afterAll(async () => shop?.close());
      let first: string;
      async function press() {
        if (first !== undefined) return;
        const { page } = shop;
        first = (await page.locator(add).innerText()).trim();
        await page.locator(add).click();
        await expect.poll(async () => sent.length > 0 || /Your total is now|Choose the offer again/.test(await page.locator("body").innerText())
          || await page.getByRole("button", { name: revised }).isVisible(),
        { timeout: 10_000, message: "Press Add, neither an app order nor an updated price appeared" }).toBe(true);
      }

      it(`T440.1-1 S0:ADDON-APP-PRICE ${route} ${width}`, async () => {
        await press();
        check("Open extra, one price on the first choice", amounts(first).length, 1);
        const accepted = amounts(first)[0] === "$24.99";
        check("Press " + first + ", orders before accepting $24.99", sent.map(r => r.shown),
          accepted ? [{ amountCents: 2499, currency: "usd" }] : []);
      }, 30_000);

      it(`T440.1-2 S0:ADDON-NEW-TOTAL-DEAD-END ${route} ${width}`, async () => {
        await press();
        const { page } = shop;
        if (amounts(first)[0] !== "$24.99") {
          const text = (await page.locator(card).allInnerTexts()).join(" ");
          check("Add $19.99, revised card", full(text), [["$24.99"], false]);
          const button = page.getByRole("button", { name: /^(Pay|Add for) \$24\.99$/ });
          const visible = await button.count();
          check("Add $19.99, choices for $24.99", visible, 1);
          await checkoutView(page, "T440-revised-" + route + width);
          if (visible === 1) {
            await button.dblclick();
            await expect.poll(() => sent.length, { timeout: 10_000, message: "Accept $24.99, saw no order, expected one" }).toBe(1);
          }
        }
        check("Accept revised app amount once", sent.map(r => [r.planId, r.shown]),
          [[shop.side.plans.find(p => p.name === EXTRA)!.appId, { amountCents: 2499, currency: "usd" }]]);
      }, 30_000);
    });
  }
});

describe("piece 4", () => {
  for (const width of [390, 1280]) {
    it(`T440.1-3 S0:COUPON-CARDS ${width}`, async () => {
      const shop = await visit(width, "excluded"), { page } = shop;
      try {
        const other = page.locator(card).filter({ hasText: OTHER });
        const button = page.locator(pay);
        await button.click({ trial: true });
        check("Open A-only sale, A selected", amounts(await button.innerText()), ["$12.49"]);
        check("Open A-only sale, unselected B", full(await other.innerText()), [["$59.99"], false]);
        await checkoutView(page, "T440-plans-" + width);
        await other.click();
        await expect.poll(async () => amounts(await button.innerText()), { message: "Select B, expected Pay $59.99" }).toEqual(["$59.99"]);
        check("Select B, B card", full(await other.innerText()), [["$59.99"], false]);
        await button.click();
        await page.locator(add).waitFor();
        check("Pay for B", shop.side.charges.map(c => c.cents), [5999]);
      } finally { await shop.close(); }
    }, 30_000);

    it(`T440.1-4 S0:CREW-D-LEFTOVERS deleted products ${width}`, async () => {
      const shop = await visit(width, "empty"), { page } = shop;
      try {
        await page.locator(pay).click({ trial: true });
        check("Open empty restriction, selected A", full(await page.locator(card).filter({ hasText: PLAN }).innerText()), [["$24.99"], false]);
        check("Open empty restriction, Pay", amounts(await page.locator(pay).innerText()), ["$24.99"]);
        await extraPage(shop);
        check("Pay for A with no eligible products", shop.side.charges.map(c => c.cents), [2499]);
      } finally { await shop.close(); }
    }, 30_000);

    it(`T440.1-4 S0:CREW-D-LEFTOVERS extra card ${width}`, async () => {
      const shop = await visit(width, "excluded"), { page } = shop;
      try {
        await extraPage(shop);
        const first = await page.locator(add).innerText();
        if (first.includes("$4.99")) {
          await page.locator(add).click();
          await page.getByRole("button", { name: /^Pay \$9\.99/ }).waitFor();
          check("Press Add $4.99 before revised Pay", shop.side.charges.map(c => c.cents), [1249]);
        } else check("Open excluded extra, Add", amounts(first), ["$9.99"]);
        check("Beside $9.99, extra card", full((await page.locator(card).allInnerTexts()).join(" ")), [["$9.99"], false]);
        await checkoutView(page, "T440-extra-" + width);
        await page.getByRole("button", { name: /^(Pay|Add for) \$9\.99/ }).click();
        await page.getByText(THANKS).waitFor();
        check("Confirm $9.99", shop.side.charges.map(c => c.cents), [1249, 999]);
      } finally { await shop.close(); }
    }, 30_000);

    it(`T440.1-5 S0:ADDON-SAVING-ROUNDED ${width}`, async () => {
      const shop = await visit(width, "comparison"), { page } = shop;
      try {
        await extraPage(shop);
        const text = await page.locator(card).filter({ hasText: EXTRA }).innerText();
        check("Open $30 against $48", text.match(/\d+% OFF/g), ["37% OFF"]);
        check("Open extra, amount to accept", amounts(await page.locator(add).innerText()), ["$30.00"]);
        await checkoutView(page, "T440-saving-" + width);
      } finally { await shop.close(); }
    }, 30_000);
  }
});

describe("piece 5", () => {
  for (const width of [390, 1280]) it(`T440.1-6 S0:TIMER-ENDED-THEN-SALE ${width}`, async () => {
    const end = Date.now() + 180_000;
    let shop: Shop | undefined;
    try {
      shop = await visit(width, "timer", end);
      const { page, side } = shop;
      const button = page.locator(pay);
      const shown = async () => amounts(await button.innerText());
      await expect.poll(shown, { message: "Open timed checkout, expected $9.99" }).toEqual(["$9.99"]);
      vi.setSystemTime(end - 90_000);
      await page.clock.fastForward(90_000);
      await expect.poll(shown, { message: "End timer during sale, expected $12.49" }).toEqual(["$12.49"]);
      vi.setSystemTime(end + 1000);
      await button.click();
      await expect.poll(async () => side.charges.length || await button.filter({ hasNotText: "$12.49" }).and(page.locator(":enabled")).isVisible(),
        { timeout: 10_000, message: "Pay after sale end, missing revised total" }).toBeTruthy();
      check("Pay stale sale, charges before consent", side.charges, []);
      if (!side.charges.length) {
        check("Pay after both expiries, revised Pay", await shown(), ["$24.99"]);
        check("Pay after both expiries, regular plan", full(await page.locator(card).filter({ hasText: PLAN }).innerText()), [["$24.99"], false]);
        await checkoutView(page, "T440-expiry-" + width);
        await button.click();
        await expect.poll(() => side.charges.length, { message: "Confirm revised total, expected one payment" }).toBe(1);
      }
      check("Pay after sale and timer", side.charges.map(c => c.cents), [2499]);
    } finally { vi.useRealTimers(); await shop?.close(); }
  }, 40_000);
});
