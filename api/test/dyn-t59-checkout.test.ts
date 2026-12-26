import { afterAll, expect, it } from "vitest";
import { closeBrowser } from "./helpers/t07-checkout";
import { openCheckout, inspect, type Checkout, type Visit } from "./helpers/t59-checkout";

afterAll(closeBrowser, 15_000);

const reservation = "Discount reserved for";
const chip = "Applied promo code";
const compact = (s: string) => s.replace(/[\s\u200e\u200f\u061c]/g, "");
const total = (s: string) => compact(s).replace(/^Totaltoday:/, "Totaltoday");

function prices(view: Awaited<ReturnType<typeof inspect>>, price: string) {
  expect.soft(total(view.total), "Total today").toBe("Totaltoday" + price);
  expect.soft(compact(view.button), "enabled Pay").toBe("Pay" + price);
}

async function regular(c: Checkout) {
  const view = await inspect(c);
  prices(view, "$29.99");
  expect.soft(view.text).not.toContain(reservation);
  expect.soft(view.discounts).toEqual([]);
  expect.soft(view.summary).not.toMatch(/discount|you save|[−-]\s*\$/i);
}

async function noPromo(c: Checkout) {
  const view = await inspect(c);
  expect.soft(view.plan).toContain("Four");
  expect.soft(compact(view.planPrice)).toBe("₪119.96");
  expect.soft(total(view.total)).toBe("Totaltoday₪119.96");
  expect.soft(view.crossed).toEqual([]);
  expect.soft(view.chips).toEqual([]);
  expect.soft(view.text).not.toContain(chip);
  expect.soft(view.discounts).toEqual([]);
  expect.soft(view.text).not.toMatch(/discount|you save/i);
}

for (const width of [390, 1280]) {
  function run(rows: string, visit: Visit, check: (c: Checkout) => Promise<void>) {
    it(`T59.${rows} at ${width}`, async () => {
      const c = await openCheckout(width, visit);
      try {
        await c.enter();
        await check(c);
      } catch (error) {
        console.error(await c.diagnostics());
        throw error;
      } finally {
        await c.close();
      }
    }, 100_000);
  }

  run("1.1 Flash price and running reservation", "sale", async c => {
    await c.enabled();
    prices(await inspect(c), "$9.99");
    const before = await c.remaining();
    expect.soft(before).toBeGreaterThan(0);
    expect.soft(before).toBeLessThanOrEqual(60);
    expect.soft(await c.nextTick(before)).toBeGreaterThan(0);
  });

  run("1.2 reservation clears at zero", "sale", async c => {
    await c.enabled();
    expect(await c.remaining()).toBeGreaterThan(0);
    await c.expire();
    expect((await inspect(c)).text).not.toContain(reservation);
  });

  run("1.3 summary, form and Pay before and after expiry", "sale", async c => {
    await c.enabled();
    expect.soft(await c.readability()).toEqual([]);
    await c.expire();
    expect.soft(await c.readability()).toEqual([]);
  });

  run("1.4 regular price with no discount at zero", "sale", async c => {
    await c.enabled();
    await c.expire();
    await regular(c);
  });

  for (const taps of [1, 2]) {
    run(`1.5 after expiry, ${taps} tap(s)`, "sale", async c => {
      await c.enabled();
      await c.expire();
      await c.pay(taps);
      expect(c.side.charges, JSON.stringify(await c.diagnostics())).toEqual([
        { way: "card", cents: 2999, currency: "usd" },
      ]);
    });
  }

  for (const action of ["reload", "back"] as const) {
    run(`1.${action === "reload" ? 6 : 7} unpaid, ${action}`, "sale", async c => {
      await c.enabled();
      await c.expire();
      await regular(c);
      if (action === "reload") await c.reload();
      else {
        await c.page.locator("[data-lg-back]:visible").first().tap();
        await c.enter();
      }
      await c.enabled();
      await regular(c);
    });
  }

  run("1.8 late Flash reply after regular Pay is enabled", "hold", async c => {
    await c.held();
    await c.expire();
    await regular(c);
    await c.release();
    await c.enabled();
    await regular(c);
  });

  run("1.9 unlinked Sale leaves Four's first price alone", "unlinked", async c => {
    await c.enabled();
    prices(await inspect(c), "$19.99");
    expect(await c.remaining()).toBeGreaterThan(0);
    await c.expire();
    prices(await inspect(c), "$19.99");
  });

  run("2.1 Google Pay selected, card offered", "FLASH", async c => {
    expect(await c.methods()).toEqual({ selected: "Fast payment", wallet: "Google Pay", card: "Credit card" });
  });

  run("2.2 exactly one promo chip on Four", "FLASH", async c => {
    const view = await inspect(c);
    expect(view.plan).toContain("Four");
    expect(view.chips).toEqual([chip]);
    expect(view.text.split(chip)).toHaveLength(2);
  });

  run("2.3 discount amount and red percentage saving", "FLASH", async c => {
    const view = await inspect(c);
    expect.soft(view.discounts.map(compact)).toEqual([expect.stringMatching(/^introdiscount[−-]₪80\.00$/)]);
    expect.soft(compact(view.saving)).toContain("Yousave₪80.00");
    expect.soft(view.saving).toMatch(/\d+(?:\.\d+)?\s*%/);
    expect.soft(view.savingColor).toBe("rgb(176, 0, 32)");
  });

  run("2.4 twice selecting Credit card keeps all three prices", "FLASH", async c => {
    for (let tap = 1; tap <= 2; tap++) {
      await c.card();
      await c.enabled();
      const view = await inspect(c);
      expect.soft(view.plan).toContain("Four");
      expect.soft(compact(view.planPrice)).toBe("₪39.96");
      prices(view, "₪39.96");
      expect.soft(compact(view.byPay)).toContain("$9.99USD");
    }
  });

  run("2.5 unknown code", "OTHER", noPromo);

  run("2.6 unknown code after reload", "OTHER", async c => {
    await c.reload();
    await noPromo(c);
  });

  if (width === 390) {
    for (const visit of ["payment-only", "plans-and-summary"] as const) {
      run(`3.${visit === "payment-only" ? 1 : 2} split checkout, timer on ${visit}`, visit, async c => {
        await c.enabled();
        expect(await c.remaining()).toBeGreaterThan(0);
        await c.expire();
        await regular(c);
        const view = await inspect(c);
        expect.soft(compact(view.planPrice)).toBe("$29.99");
        expect.soft(view.crossed).toEqual([]);
        expect.soft(view.chips).toEqual([]);
        expect.soft(view.saving).toBe("");
        await c.pay(1);
        expect(c.side.charges).toEqual([{ way: "card", cents: 2999, currency: "usd" }]);
      });
    }

    for (const visit of ["payment-only", "plans-only"] as const) {
      run(`3.${visit === "payment-only" ? 3 : 4} running timer on ${visit}`, visit, async c => {
        await c.enabled();
        expect(await c.remaining()).toBeGreaterThan(0);
        const view = await inspect(c);
        expect.soft(compact(view.planPrice)).toBe("$9.99");
        prices(view, "$9.99");
        await c.pay(1);
        expect(c.side.charges).toEqual([{ way: "card", cents: 999, currency: "usd" }]);
      });
    }

    run("3.5 timer on Payment expires for both plans before the second is picked", "two-plans", async c => {
      await c.enabled();
      await c.expire();
      const cards = c.page.locator("[data-l9-plan]:visible");
      const amounts = async () => (await cards.locator("[data-l9-price]:visible").allInnerTexts()).map(compact);
      expect.soft(await amounts()).toEqual(["$29.99", "$40.00"]);
      expect(await cards.nth(1).getAttribute("aria-checked")).toBe("false");
      await cards.nth(1).tap();
      await c.enabled();
      expect(await cards.nth(1).getAttribute("aria-checked")).toBe("true");
      expect(await amounts()).toEqual(["$29.99", "$40.00"]);
      const view = await inspect(c);
      prices(view, "$40.00");
      expect(view.crossed).toEqual([]);
      expect(view.chips).toEqual([]);
      expect(view.saving).toBe("");
    });

    run("3.6 two sections keep the regular price after Back and Continue", "two-sections", async c => {
      await c.enabled();
      await c.expire();
      await regular(c);
      // A page with a payment form has no Continue of its own: one page back, and in again.
      await c.page.locator("[data-lg-back]:visible").first().tap();
      await c.enter();
      await c.enabled();
      await regular(c);
      const view = await inspect(c);
      expect.soft(compact(view.planPrice)).toBe("$29.99");
      expect.soft(view.crossed).toEqual([]);
      expect.soft(view.chips).toEqual([]);
      await c.pay(1);
      expect(c.side.charges).toEqual([{ way: "card", cents: 2999, currency: "usd" }]);
    });
  }
}
