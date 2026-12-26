import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { closeBrowser, openCheckout, type Checkout, type Scenario } from "./helpers/t43-checkout";

afterAll(closeBrowser);

const price = { A: "$12.99", B: "$6.99" };
const submit = ".lg-dyn-pay-submit:visible";
const card = "input[aria-label='Test card']";

async function visit(scenario: Scenario, run: (shop: Checkout) => Promise<void>) {
  const shop = await openCheckout(scenario);
  try {
    await shop.enter();
    await run(shop);
  } catch (error) {
    const text = await shop.page.locator("body").innerText({ timeout: 1000 }).catch(() => "");
    const ledger = { charges: shop.side.charges, paid: shop.side.paidSubscriptions,
      intents: shop.side.intentIds, confirmations: shop.confirmations, openings: shop.openings.length };
    throw new Error([String(error), text, JSON.stringify(ledger), ...shop.side.calls.slice(-14)].join("\n"), { cause: error });
  } finally {
    await shop.close();
  }
}

// Capture the first enabled Pay as a unit, even if the page corrects it before
// Playwright gets back to us. Don't use the expected plan or price as a wait.
function watchCheckout() {
  type Node = any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const w = globalThis as Node, doc = w.document;
  if (w.top !== w) return;
  const visible = (e: Node) => e.getClientRects().length && e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const all = (selector: string) => [...doc.querySelectorAll(selector)].filter(visible);
  const words = (e: Node): string => (e?.innerText ?? "").trim().replace(/\s+/g, " ");
  const look = () => {
    const button = all(".lg-dyn-pay-submit").find(e => !e.matches(":disabled,[aria-disabled=true]") &&
      !e.closest("[inert]") && w.getComputedStyle(e).pointerEvents !== "none");
    if (!button) return null;
    const plans = all("[data-l9-plan]");
    const picked = plans.filter(e => e.matches('[aria-checked=true],[aria-selected=true]')).map(words);
    const total = all("[data-l9-total]")[0];
    // Read from the Summary or Pay heading to the total, excluding the picker.
    const lines: string[] = doc.body.innerText.split("\n").map((s: string) => s.trim()).filter(Boolean);
    const start = lines.findIndex(s => s === "Order details" || s === "Payment details"), end = lines.findIndex(s => s.startsWith("Total today"));
    return { picked, summary: start >= 0 && end > start ? lines.slice(start + 1, end) : [],
      total: words(total), pay: words(button) };
  };
  w.readCheckout = look;
  const record = () => { w.firstPayable ??= look(); };
  new w.MutationObserver(record).observe(doc, { childList: true, attributes: true, characterData: true, subtree: true });
  const frame = () => { record(); if (!w.firstPayable) w.requestAnimationFrame(frame); };
  frame();
}

// A second picker can have its own checked card. Read Pay independently.
async function order(page: Page, plan: "A" | "B", first = false) {
  const handle = await page.waitForFunction(initial => {
    const w = globalThis as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    return initial ? w.firstPayable : w.readCheckout?.();
  }, first);
  const { picked, ...state } = await handle.jsonValue();
  expect.soft(state).toEqual({
    summary: expect.arrayContaining([plan]),
    total: "Total today: " + price[plan],
    pay: "Pay " + price[plan],
  });
  expect.soft(state.summary).not.toContain(plan === "A" ? "B" : "A");
  return picked;
}

async function shown(page: Page, plan: "A" | "B", first = false) {
  const picked = await order(page, plan, first);
  expect.soft(picked).toEqual([expect.stringMatching(new RegExp("\\b" + plan + "\\b"))]);
}

async function pickA(page: Page) {
  await page.locator(submit + ":enabled").waitFor();
  await page.locator("[data-l9-plan]:visible").filter({ hasText: /\bA\b/ }).tap();
  await page.locator('[data-l9-plan]:is([aria-checked=true],[aria-selected=true]):visible').filter({ hasText: /\bA\b/ }).waitFor();
}

async function paid({ page, side }: Checkout, plan: "A" | "B") {
  await page.getByText("Thanks", { exact: true }).waitFor();
  expect.soft(side.charges).toEqual([{ way: "card", currency: "usd", cents: plan === "A" ? 1299 : 699 }]);
  expect(side.paidSubscriptions.map(s => s.price)).toEqual([side.plans.find(p => p.name === plan)!.ref]);
}

describe("T43.1 Picked first only in Choose", () => {
  const split = (run: (shop: Checkout) => Promise<void>, late = false) => visit({ watchCheckout, late }, run);

  it("1. first usable Pay agrees with the default B", () => split(({ page }) => shown(page, "B", true)), 30_000);

  it("2. untouched Pay buys B", () => split(async shop => {
    await shop.page.locator(submit).tap();
    await paid(shop, "B");
  }), 30_000);

  it("3. prices arriving on the checkout page show and buy B", () => split(async shop => {
    await shown(shop.page, "B", true);
    await shop.page.locator(submit).tap();
    await paid(shop, "B");
  }, true), 30_000);

  it("4. picking A changes the order and Pay", () => split(async ({ page }) => {
    await pickA(page);
    await shown(page, "A");
  }), 30_000);

  it("5. reloading keeps A in both sections", () => split(async ({ page }) => {
    await pickA(page);
    await shown(page, "A");
    await page.reload();
    await shown(page, "A");
  }), 30_000);

  it("6. paying after reload buys A", () => split(async shop => {
    await pickA(shop.page);
    await shown(shop.page, "A");
    await shop.page.reload();
    await shop.page.locator(submit).tap();
    await paid(shop, "A");
  }), 30_000);

  it("7. picking B in the second plans section shows and buys B", () =>
    visit({ watchCheckout, late: false, layout: "two pickers" }, async shop => {
      const { page } = shop;
      await page.locator(submit + ":enabled").waitFor();
      const pickers = page.locator("[data-lg-section]:visible").filter({ has: page.locator("[data-l9-plan]:visible") });
      expect(await pickers.first().locator("[data-l9-plan]:visible").allInnerTexts()).toEqual([expect.stringMatching(/\bA\b/)]);
      const second = pickers.nth(1).locator("[data-l9-plan]:visible");
      expect(await second.allInnerTexts()).toEqual([expect.stringMatching(/\bA\b/), expect.stringMatching(/\bB\b/)]);
      await second.filter({ hasText: /\bB\b/ }).tap();
      await order(page, "B");
      await page.locator(submit).tap();
      await paid(shop, "B");
    }), 30_000);

  it("8. Pay lists only A even when Choose defaults to B", () =>
    visit({ watchCheckout, late: false, layout: "pay only A" }, async ({ page }) => {
      await order(page, "A", true);
      await page.waitForLoadState("networkidle");
      await order(page, "A");
    }), 30_000);

  it("9. Pay above Choose opens checkout once with B's plan type", () =>
    visit({ watchCheckout, late: false, layout: "pay first" }, async ({ page, checkoutOpened }) => {
      await page.locator(submit + ":enabled").waitFor();
      await expect.poll(() => checkoutOpened.length, { timeout: 5000 }).toBeGreaterThan(0);
      await page.waitForLoadState("networkidle");
      await shown(page, "B");
      // A bills every four weeks. B bills for one week, then renews into A.
      expect(checkoutOpened).toEqual(["1_week_trial"]);
    }), 30_000);

  it("10. separate Summary and Pay show B first and follow a tap on A", () =>
    visit({ watchCheckout, late: false, layout: "separate summary" }, async ({ page }) => {
      await shown(page, "B", true);
      await pickA(page);
      await shown(page, "A");
    }), 30_000);

  for (const [row, pay] of [[11, "allows only A"], [12, "picks A"]] as const) {
    it(row + ". Summary and Pay use A when Choose defaults to B and Pay " + pay, () =>
      visit({ watchCheckout, late: false, layout: "separate summary", pay }, async shop => {
        await order(shop.page, "A", true);
        await shop.page.locator(submit).tap();
        await paid(shop, "A");
        expect(shop.intentRequests).toMatchObject([{ shown: { amountCents: 1299 } }]);
      }), 30_000);
  }
});

async function retryPayment(page: Page, beforeTap: () => void) {
  const retry = page.getByRole("button", { name: /^try again$/i });
  await retry.waitFor();
  beforeTap();
  await retry.tap({ timeout: 3000 });
}

describe("T43.2 Try again", () => {
  for (const [row, look] of [[1, "dim"], [4, "above"], [5, "spinner"]] as const) {
    it(row + ". Stripe decline, " + look + " restores the field without paying again", () => visit({ look, fault: "decline" }, async shop => {
      const { page, side } = shop;
      const oneDecline = () => {
        expect(shop.intentRequests).toHaveLength(1);
        expect(side.intentIds).toHaveLength(1);
        expect(shop.confirmations).toEqual(side.intentIds);
        expect(side.charges).toEqual([]);
      };
      await page.locator(submit).tap();
      await retryPayment(page, oneDecline);
      const field = page.locator(card);
      await field.tap();
      expect(await field.getAttribute("data-tapped")).toBe("yes");
      const pay = page.getByRole("button", { name: "Pay $12.99", exact: true });
      await pay.tap({ trial: true });
      expect(await pay.isEnabled()).toBe(true);
      oneDecline();
    }), 30_000);
  }

  it("2. a declined embedded shop reopens A with a replacement attempt", () => visit({ look: "dim", fault: "paypro" }, async shop => {
    const { page, side } = shop;
    await page.locator(submit).tap();
    const store = page.frameLocator("iframe").getByText("The PayPro shop");
    await store.waitFor();
    const frame = page.frames().find(f => f.url() === shop.openings[0])!;
    const back = new URL(page.url());
    back.searchParams.set("lg_pp_return", "1");
    back.searchParams.set("outcome", "declined");
    await frame.goto(back.href, { waitUntil: "commit" });
    await retryPayment(page, () => {
      expect(shop.openings).toHaveLength(1);
      expect(shop.mints).toHaveLength(1);
    });
    await store.waitFor();
    expect(shop.openings).toHaveLength(2);
    for (const url of shop.openings) expect([...new URL(url).searchParams.values()]).toContain("99000004");
    expect(shop.mints).toHaveLength(2);
    const [first, second] = shop.mints;
    expect(first!.attempt_id).toMatch(/\S/);
    expect(second!.attempt_id).toMatch(/\S/);
    expect(second!.attempt_id).not.toBe(first!.attempt_id);
    expect(second!.replaces_attempt_id).toBe(first!.attempt_id);
    expect(side.charges).toEqual([]);
  }), 30_000);

  it("3. losing the first successful finalize reply retries the same purchase", () => visit({ look: "dim", fault: "lost" }, async shop => {
    await shop.page.locator(submit).tap();
    await retryPayment(shop.page, () => {
      expect(shop.dropped).toBe(1);
      expect(shop.finalizes).toHaveLength(1);
      expect(shop.confirmations).toHaveLength(1);
    });
    await paid(shop, "A");
    expect(shop.finalizes).toHaveLength(2);
    const [first, retry] = shop.finalizes;
    expect(first!.attempt_id).toMatch(/\S/);
    expect(first!.subscription_id).toBe(shop.side.paidSubscriptions[0]!.id);
    expect(retry!.attempt_id).toBe(first!.attempt_id);
    expect(retry!.subscription_id).toBe(first!.subscription_id);
    expect(shop.confirmations).toHaveLength(1);
  }), 30_000);
});
