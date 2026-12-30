// A real purchase is the precondition for every return. In particular, a broken
// end page mustn't prevent the tests of the next visit from reaching Welcome.
import type { Page } from "playwright";
import { afterAll, describe, expect, it } from "vitest";
import { closeBrowser, openShop, READER, type Shop } from "./helpers/t07-checkout";
import { BUYERS, manyBuyers } from "./helpers/t26-member";
import { reads, readsFirst } from "./helpers/reads-first";

const paywall = "Your membership";
const success = "Payment successful!";
const thanks = "Thanks for your answers!";
const noMatch = /We couldn['’]t find a match for you right now\./;
const price = { regular: 1299 };
const next = (page: Page) => page.getByRole("button", { name: "Continue", exact: true });
const pay = (page: Page) => page.getByRole("button", { name: /^Pay\b/i });
const text = async (page: Page) => (await page.locator("body").innerText()).replace(/\s+/g, " ");
const shot = (page: Page, name: string) => page.screenshot({
  fullPage: true, path: `test-results/t47/${name}-${page.viewportSize()!.width}.png`,
});

interface Frame { words: string; plan: boolean; pay: boolean; proceed: boolean }
interface Recordings { purchases: string[]; submissions: string[]; frames: Frame[] }

async function observe(page: Page, seen: Recordings) {
  await readsFirst(page);
  page.on("request", req => {
    if (req.method() === "POST" && new URL(req.url()).pathname === "/lg/auction") seen.submissions.push(req.url());
  });
  await page.exposeFunction("__recordPurchase", () => { seen.purchases.push("purchase"); });
  await page.exposeFunction("__recordFrame", (frame: Frame) => { seen.frames.push(frame); });
  await page.addInitScript(() => {
    // Browser code in the worker's (DOM-free) TypeScript project.
    type Client = any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const w = globalThis as Client, doc = w.document;
    if (w.top !== w) return;
    w.addEventListener("purchase", () => w.__recordPurchase());
    const visible = (el: Client) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getClientRects().length;
    let last = "";
    function look() {
      w.requestAnimationFrame(look);
      if (!doc.body) return;
      const buttons = [...doc.querySelectorAll("button,[role=button]")].filter(visible);
      const frame: Frame = {
        words: String(doc.body.innerText).replace(/\s+/g, " "),
        plan: [...doc.querySelectorAll("[data-l9-plan]")].some(visible),
        pay: buttons.some(el => el.matches(".lg-dyn-pay-submit") || /^Pay\b/i.test(el.innerText.trim())),
        proceed: buttons.some(el => el.textContent.trim() === "Continue"),
      };
      const key = JSON.stringify(frame);
      if (key !== last) { last = key; void w.__recordFrame(frame); }
    }
    look();
  });
}

async function welcome(page: Page) {
  await page.getByText("Welcome to the shop.", { exact: true }).waitFor();
  await next(page).click();
  await page.getByText(paywall, { exact: true }).waitFor();
}

async function forSale(page: Page) {
  await page.getByText("Test card", { exact: true }).waitFor();
  await pay(page).click({ trial: true });
  await page.locator("[data-l9-plan]:visible").filter({ hasText: "Four weeks" }).waitFor();
}

async function end(page: Page) {
  await page.getByText(paywall, { exact: true }).waitFor({ state: "hidden" });
  await expect.poll(() => text(page), { timeout: 8000 }).toMatch(/Payment successful!|Thanks for your answers!/);
}

async function readable(page: Page) {
  const words = await text(page);
  expect(words.split(success).length - 1, words).toBe(1);
  expect(words).not.toContain(thanks);
  expect(words).not.toMatch(noMatch);
  const message = page.getByText(success).filter({ visible: true });
  expect(await message.count()).toBe(1);
  await message.scrollIntoViewIfNeeded();
  const clear = await message.evaluate(node => {
    const el = node as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const w = el.ownerDocument.defaultView;
    const box = el.getBoundingClientRect();
    const style = w.getComputedStyle(el);
    return el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      parseFloat(style.fontSize) >= 12 && style.color !== "rgba(0, 0, 0, 0)" &&
      box.left >= 0 && box.right <= w.innerWidth && box.top >= 0 && box.bottom <= w.innerHeight;
  });
  expect(clear, words).toBe(true);
  expect(await page.locator("[data-l9-plan]:visible, .lg-dyn-pay-submit:visible").count()).toBe(0);
  expect(await pay(page).count()).toBe(0);
  expect(words).not.toContain("Four weeks");
}

async function paid(page: Page, seen: Recordings) {
  await end(page);
  await readable(page);
  for (const { words } of seen.frames) {
    expect(words).not.toContain(thanks);
    expect(words).not.toMatch(noMatch);
  }
}

function once(shop: Shop) {
  expect(shop.side.charges).toEqual([{ way: "card", cents: 1299, currency: "usd" }]);
}

async function buy(shop: Shop, lose = false) {
  const { page, side } = shop;
  await forSale(page);
  side.loseFinalize = lose;
  await pay(page).click();
  if (lose) {
    const retry = page.getByRole("button", { name: "Try again", exact: true });
    await retry.waitFor();
    expect(side.lostFinalizeStatuses).toEqual([200]);
    once(shop);
    await retry.click();
  }
  await end(page);
  once(shop);
}

type Mode = "single" | "split" | "archived";
function row(width: number, name: string, run: (shop: Shop, seen: Recordings) => Promise<void>, mode: Mode = "single") {
  it(name, async () => {
    const seen: Recordings = { purchases: [], submissions: [], frames: [] };
    const shop = await openShop({
      width, typed: price, charged: price, terminalCheckout: mode === "split" ? "split" : "single",
      before: page => observe(page, seen),
      async arrange({ side, ok, card }) {
        manyBuyers(side);
        if (mode === "archived") {
          const offer = await ok("GET", "/dyn/l8/offers/" + card);
          await ok("PUT", "/dyn/l8/offers/" + card, { ...offer, status: "archived" });
        }
      },
    });
    try {
      await welcome(shop.page);
      await run(shop, seen);
      if (mode !== "archived") once(shop);
      expect(shop.side.unknown).toEqual([]);
    } finally { await shop.close(); }
  }, 40_000);
}

const plain = (shop: Shop) => shop.address.split("?")[0]!;
async function bought(shop: Shop, seen: Recordings) {
  await buy(shop);
  // Flush the last frame of the old document before recording the next visit.
  await shop.page.evaluate(() => new Promise<void>(resolve => {
    const w = globalThis as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    w.requestAnimationFrame(() => w.requestAnimationFrame(() => resolve()));
  }));
  expect(seen.purchases).toEqual(["purchase"]);
  seen.frames.length = 0;
}

async function done(page: Page, seen: Recordings, throughout = false) {
  await next(page).waitFor();
  await readable(page);
  await next(page).click({ trial: true });
  expect(await text(page)).not.toMatch(/\$|12\.99|Total today|Prices could not load/i);
  const first = seen.frames.findIndex(frame => frame.words.includes(paywall));
  expect(first, "No painted Paywall").toBeGreaterThanOrEqual(0);
  for (const frame of seen.frames.slice(first)) {
    expect(frame.plan || frame.pay, frame.words).toBe(false);
    expect(frame.words).not.toMatch(/Four weeks|\$|12\.99|Total today|Prices could not load/i);
    if (throughout) {
      expect(frame.words).toContain(paywall);
      expect(frame.words.split(success).length - 1, frame.words).toBe(1);
      expect(frame.proceed, frame.words).toBe(true);
    }
  }
  expect(seen.purchases).toEqual(["purchase"]);
}

afterAll(closeBrowser);

for (const width of [390, 1280]) describe(`T47 at ${width}`, () => {
  row(width, "1.1 card purchase ends in success", async (shop, seen) => {
    await buy(shop);
    await shot(shop.page, "paid");
    await paid(shop.page, seen);
  });

  row(width, "1.2 lose the first successful finalize reply and retry", async (shop, seen) => {
    await buy(shop, true);
    await paid(shop.page, seen);
  });

  row(width, "1.3 unavailable offer still ends in no match", async ({ page, side }) => {
    await page.getByText("This offer isn't available right now.", { exact: true }).waitFor();
    await reads(page);
    await next(page).click();
    await end(page);
    const words = await text(page);
    expect(words).toContain(thanks);
    expect(words).toMatch(noMatch);
    expect(words).not.toContain(success);
    expect(side.charges).toEqual([]);
  }, "archived");

  row(width, "2.1 reload the end without resubmitting", async (shop, seen) => {
    await bought(shop, seen);
    expect(seen.submissions).toHaveLength(1);
    await shop.page.reload();
    await paid(shop.page, seen);
    expect(seen.submissions).toHaveLength(1);
    expect(seen.purchases).toEqual(["purchase"]);
  });

  row(width, "2.1 reopen in this tab", async (shop, seen) => {
    await bought(shop, seen);
    await shop.page.goto(plain(shop));
    await welcome(shop.page);
    await done(shop.page, seen);
    await shot(shop.page, "done");
  });

  row(width, "2.2 Continue from the returning buyer's Paywall", async (shop, seen) => {
    await bought(shop, seen);
    const { calls, confirmations } = shop.side;
    const from = calls.length;
    await shop.page.goto(plain(shop));
    await welcome(shop.page);
    await done(shop.page, seen);
    await reads(shop.page);
    await next(shop.page).click();
    await paid(shop.page, seen);
    const starts = /^POST api\/v1\/(?:(?:subscriptions|payment_intents|setup_intents)(?:\/[^/]+\/confirm)?|invoices\/[^/]+\/pay)$/;
    expect(calls.slice(0, from).some(call => starts.test(call))).toBe(true);
    expect(calls.slice(from).filter(call => starts.test(call))).toEqual([]);
    expect(shop.side.confirmations).toBe(confirmations);
    expect(seen.purchases).toEqual(["purchase"]);
  });

  row(width, "2.3 reopen in a second tab", async (shop, seen) => {
    await bought(shop, seen);
    const page = await shop.page.context().newPage();
    await shop.connect(page, BUYERS[0]);
    await observe(page, seen);
    await page.goto(plain(shop));
    await welcome(page);
    await done(page, seen);
  });

  for (const fault of ["500", "pending"]) row(width, `2.4 offer replies always ${fault}`, async (shop, seen) => {
    await bought(shop, seen);
    const { page } = shop;
    let asked = 0;
    await page.route("**/lg/dyn/l8/offer*", route => {
      asked++;
      if (fault === "500") return route.fulfill({ status: 500, json: {} });
      // Leave it intercepted until the private window closes.
    });
    await page.goto(plain(shop));
    await welcome(page);
    await done(page, seen);
    // The three automatic retries are scheduled after 1, 2 and 4 seconds.
    await page.waitForTimeout(8000);
    await done(page, seen, true);
    // The failing offer really was asked for: once, and three times more where it answered 500.
    expect(asked).toBeGreaterThanOrEqual(fault === "500" ? 4 : 1);
  });

  row(width, "2.5 split checkout shows one success across both sections", async (shop, seen) => {
    await bought(shop, seen);
    await shop.page.goto(plain(shop));
    await welcome(shop.page);
    await done(shop.page, seen);
  }, "split");

  row(width, "2.6 another private window still sells to a new buyer", async (shop, seen) => {
    await bought(shop, seen);
    const context = await shop.page.context().browser()!.newContext({ viewport: { width, height: 900 }, locale: "en-US", userAgent: READER });
    try {
      const page = await context.newPage();
      await shop.connect(page, BUYERS[1]);
      await observe(page, seen);
      await page.goto(plain(shop));
      await welcome(page);
      await forSale(page);
      const words = await text(page);
      expect(words).toContain("Total today");
      expect(words).toContain("$12.99");
      expect(words).not.toContain(success);
      expect(await next(page).count()).toBe(0);
      expect(seen.purchases).toEqual(["purchase"]);
    } finally { await context.close(); }
  });
});
