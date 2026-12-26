import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { Page } from "playwright";
import { afterAll, expect, it } from "vitest";
import { closeBrowser, openShop, PLAN, type Kit, type Setup, type Shop } from "./helpers/t07-checkout-t71";

afterAll(closeBrowser);

type Layout = "last" | "split" | "thanks" | "download";
type Checkout = NonNullable<Setup["checkout"]>;
// The worker TypeScript project has no DOM library. Only used inside Chromium.
type BrowserValue = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const price = { regular: 1299 };
const ref = "price_fixture4";
const success = "Payment successful!";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
const next = (page: Page) => button(page, "Continue");
const wallet = (page: Page) => page.locator("[data-stand-in-wallet]:visible");
const pay = (page: Page) => button(page, "Pay $12.99");
const input = (page: Page) => page.locator("input[type=email]:visible");
const words = async (page: Page) => (await page.locator("body").innerText()).replace(/\s+/g, " ").trim();

function screens(layout: Layout): Checkout["sections"] {
  return (offer, first) => {
    if (!first) throw Error("Four weeks missing from Shop");
    const screen = (name: string, ...parts: unknown[]) => {
      const id = name.toLowerCase();
      return { name, components: [
        { type: "TextBlock", question_id: id + "_line", props: { role: "body", text: name } },
        ...parts,
        { type: "ContinueButton", question_id: id + "_go", props: { label: "Continue" } },
      ] };
    };
    const checkout = (plans: boolean, payment: boolean) => ({
      type: "Checkout", question_id: plans ? "shop_plans" : "shop_pay",
      props: { source: { offer }, mode: "buy", plans_look: "theme", price_shown: "total",
        ...(plans && { picked_first: first }), show: { plans, payment, summary: payment, guarantee: false } },
    });
    const split = layout === "split";
    const pages = [screen("Checkout", checkout(true, !split), ...(split ? [checkout(false, true)] : []))];
    if (layout === "thanks" || layout === "download") pages.push(screen("Thanks"));
    if (layout === "download") pages.push(screen("Download"));
    return {
      welcome: screen("Email", { type: "EmailInputQuestion", question_id: "shop_email", question_key: "email",
        internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } }).components,
      checkout: pages, thanks: false,
    };
  };
}

// Only the browser sees these events. Keep the counter outside both documents, including during reload.
async function listen(page: Page, purchases: string[], tab: string) {
  await page.exposeFunction("t71Purchase", () => { purchases.push(tab); });
  await page.addInitScript(() => {
    const w = globalThis as BrowserValue;
    if (w.top !== w) return;
    w.__standInCardInput = true;
    w.addEventListener("purchase", () => w.t71Purchase(), true);
    // Install before the funnel can register listeners. Storage itself stays shared and readable.
    w.addEventListener("storage", (event: BrowserValue) => {
      if (!w.t71Held) return;
      event.stopImmediatePropagation();
      w.t71Held.push(event);
    }, true);
  });
}

type Visit = Shop & { purchases: string[]; other(): Promise<Page>; receipts: number };
async function visit(layout: Layout, run: (v: Visit) => Promise<void>, receipt?: "cut" | "slow") {
  const purchases: string[] = [];
  const email = "shop-" + randomUUID() + "@example.com";
  let buyer!: Kit["buyer"];
  let receipts = 0;
  const shop = await openShop({
    typed: price, charged: price, width: 390, wallet: true, source: "offer",
    checkout: {
      single: true, paypro: false, emailOffer: { name: "Shop", product: PLAN, ref },
      separatePages: true, sections: screens(layout),
      confirm: (side, secret, apple) => side.browser("pay", secret, apple),
      async partner() {}, opened() {},
      async reply(path, status, body) {
        if (path !== "/lg/dyn/pay/stripe/finalize" || status !== 200 || !JSON.parse(body.toString()).transactionId) return;
        receipts++;
        if (receipt === "cut" && receipts === 1) return "drop";
        if (receipt === "slow") await delay(2000);
      },
    },
    async arrange(kit) { buyer = kit.buyer; },
    before: page => listen(page, purchases, "first"),
  });
  try {
    await enter(shop.page, email);
    await run({
      ...shop, purchases, get receipts() { return receipts; },
      async other() {
        const tab = await shop.page.context().newPage();
        await shop.connect(tab, buyer);
        await listen(tab, purchases, "second");
        await tab.goto(shop.address, { waitUntil: "domcontentloaded" });
        await enter(tab, email);
        await ready(shop.page);
        expect(shop.side.charges).toEqual([]);
        expect(shop.side.paidSubscriptions).toEqual([]);
        expect(purchases).toEqual([]);
        return tab;
      },
    });
  } finally { await shop.close(); }
}

async function enter(page: Page, email: string) {
  await input(page).fill(email);
  await input(page).press("Tab");
  expect(await input(page).inputValue()).toBe(email);
  await next(page).tap();
  await ready(page);
}

async function ready(page: Page) {
  await page.getByText("Checkout", { exact: true }).filter({ visible: true }).waitFor();
  await pay(page).tap({ trial: true });
  await wallet(page).waitFor();
  await page.locator("[data-l9-plan]:visible").filter({ hasText: PLAN }).waitFor();
}

function one(v: Visit, way: "card" | "wallet" = "card") {
  expect(v.side.charges).toEqual([{ way, cents: 1299, currency: "usd" }]);
  expect(v.side.paidSubscriptions.map(sub => sub.price)).toEqual([ref]);
  expect(v.purchases).toHaveLength(1);
}

async function card(page: Page) {
  await page.getByLabel("Test card", { exact: true }).fill("4242");
  await pay(page).tap();
}

async function later(v: Visit, page: Page, name: "Thanks" | "Download", way: "card" | "wallet" = "card") {
  await page.getByText(name, { exact: true }).filter({ visible: true }).waitFor();
  await next(page).waitFor();
  await delay(500);
  const text = await words(page);
  expect(text).toContain(name);
  expect(text).not.toContain(name === "Thanks" ? "Download" : "Thanks");
  expect(text).not.toMatch(/Email|Checkout|Wallet|Pay \$|Four weeks/);
  one(v, way);
}

async function paidPage(v: Visit, page: Page, where: "END" | "DONE") {
  const line = page.getByText(success, { exact: true }).filter({ visible: true });
  // At the last payment the Checkout can show success briefly before the end page replaces it.
  const arrived = await page.waitForFunction(({ end, success }) => {
    const text = (globalThis as BrowserValue).document.body?.innerText ?? "";
    return text.includes(success) && (end ? !text.includes("Checkout") : text.includes("Continue"));
  }, { end: where === "END", success }, { timeout: 6000, polling: 50 }).catch(() => undefined);
  await delay(750);
  const text = await words(page);
  one(v);
  expect(!!arrived, where + " expected, saw " + text).toBe(true);
  expect(text.split(success), text).toHaveLength(2);
  expect(text).not.toMatch(/Email|Four weeks|\$|12\.99|Total today|\bPay\b|Wallet|Test card|no match|couldn['’]t find a match|Thanks for your answers/i);
  expect(await page.locator("input:visible, [data-stand-in-wallet]:visible, [data-l9-plan]:visible, .lg-dyn-pay-submit:visible, .lg-dyn-pay-retry:visible").count()).toBe(0);
  expect(await line.count(), text).toBe(1);
  await line.scrollIntoViewIfNeeded();
  expect(await line.evaluate(node => {
    const el = node as BrowserValue, w = globalThis as BrowserValue;
    const box = el.getBoundingClientRect(), style = w.getComputedStyle(el);
    const top = w.document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      parseFloat(style.fontSize) >= 12 && style.color !== "rgba(0, 0, 0, 0)" &&
      box.left >= 0 && box.right <= w.innerWidth && box.top >= 0 && box.bottom <= w.innerHeight &&
      !!top && (top.contains(el) || el.contains(top));
  }), text).toBe(true);
  if (where === "END") {
    expect(text).not.toMatch(/Checkout|Continue/);
    expect(await next(page).count()).toBe(0);
  } else {
    expect(text).toContain("Checkout");
    expect(text).not.toMatch(/Thanks/);
    expect(await next(page).count()).toBe(1);
    expect(await next(page).isEnabled()).toBe(true);
  }
  return text;
}

// A return to Email or Checkout even for one frame must not get lost while waiting for the destination.
async function backAfterPayment(page: Page, check: () => Promise<void>) {
  await page.evaluate(() => {
    const w = globalThis as BrowserValue;
    w.t71Return = "";
    const watch = () => {
      const text = w.document.body.innerText;
      if (/Email|Checkout|Wallet|Pay \$|Four weeks/.test(text)) w.t71Return = text;
      else w.t71Frame = w.requestAnimationFrame(watch);
    };
    watch();
  });
  await page.goBack({ waitUntil: "commit" });
  await check();
  const seen = await page.evaluate(() => {
    const w = globalThis as BrowserValue;
    w.cancelAnimationFrame(w.t71Frame);
    return w.t71Return ?? "";
  });
  expect(seen, "Back showed a screen from before payment").toBe("");
}

it("T71.1.1 Back before payment returns to Email", () => visit("last", async v => {
  await v.page.goBack();
  await input(v.page).waitFor();
  expect(await words(v.page)).toContain("Email");
  expect(await words(v.page)).not.toContain("Checkout");
  expect(v.side.charges).toEqual([]);
  expect(v.side.paidSubscriptions).toEqual([]);
  expect(v.purchases).toEqual([]);
}), 30_000);

for (const [row, action] of [
  [2, "pay"], [3, "Back"], [4, "J-50 reload"], [7, "cut receipt, Try again, Back"], [8, "split, Back"],
] as const) {
  it(`T71.1.${row} last Checkout, ${action}`, () => visit(row === 8 ? "split" : "last", async v => {
    const { page } = v;
    await card(page);
    if (row === 7) {
      await button(page, "Try again").waitFor();
      expect(v.receipts).toBe(1);
      await button(page, "Try again").tap();
    }
    const end = await paidPage(v, page, "END");
    if (row === 2) return;
    if (row === 4) {
      await page.reload({ waitUntil: "domcontentloaded" });
      expect(await paidPage(v, page, "END")).toBe(end);
    } else await backAfterPayment(page, async () => { await paidPage(v, page, "END"); });
  }, row === 7 ? "cut" : undefined), 35_000);
}

for (const row of [5, 6]) {
  it(`T71.1.${row} Back from Download${row === 6 ? " and again" : ""}`, () => visit("download", async v => {
    const { page } = v;
    await card(page);
    await later(v, page, "Thanks");
    await next(page).tap();
    await later(v, page, "Download");
    const thanks = () => later(v, page, "Thanks");
    await backAfterPayment(page, thanks);
    if (row === 6) await backAfterPayment(page, thanks);
  }), 35_000);
}

// Keep the real shared storage. Defer just its notifications to this document, and simulate
// the two browser wake signals separately (Playwright normally disables the back/forward cache).
async function sleep(page: Page) {
  await wallet(page).evaluate(element => {
    const w = globalThis as BrowserValue, doc = w.document;
    w.t71Held = [];
    let hidden = true;
    Object.defineProperties(doc, {
      hidden: { configurable: true, get: () => hidden },
      visibilityState: { configurable: true, get: () => hidden ? "hidden" : "visible" },
    });
    doc.dispatchEvent(new w.Event("visibilitychange", { bubbles: true }));
    w.t71Wake = (how: string) => {
      if (!doc.hidden) throw Error("Tab already woke");
      if (how === "notices") {
        const queue = w.t71Held;
        w.t71Held = undefined;
        for (const event of queue) w.dispatchEvent(new w.StorageEvent("storage", event));
        return queue.length;
      }
      if (how === "wallet") return (element as BrowserValue).confirmApplePay();
      hidden = false;
      if (how === "visible") doc.dispatchEvent(new w.Event("visibilitychange", { bubbles: true }));
      if (how === "memory") w.dispatchEvent(new w.PageTransitionEvent("pageshow", { persisted: true }));
    };
  });
}

async function doubleConfirm(page: Page) {
  // One real tap opens the sheet. Repeat its callback even if the first one disables the button.
  await wallet(page).evaluate(element => {
    const sheet = element as BrowserValue, w = globalThis as BrowserValue;
    const confirm = sheet.confirmApplePay;
    w.t71Times = [];
    sheet.confirmApplePay = () => {
      for (let i = 0; i < 2; i++) {
        w.t71Times.push(w.performance.now());
        confirm();
      }
    };
  });
  await wallet(page).tap();
}

for (const order of ["first", "second"]) {
  it(`T71.2.1 J-47 double Apple Pay confirmation in ${order} tab`, () => visit("thanks", async v => {
    const second = await v.other();
    const page = order === "first" ? v.page : second;
    await doubleConfirm(page);
    await later(v, page, "Thanks", "wallet");
    expect(v.receipts).toBeGreaterThan(0);
    const times: number[] = await page.evaluate(() => (globalThis as BrowserValue).t71Times);
    expect(times).toHaveLength(2);
    expect(times[1]! - times[0]!).toBeLessThanOrEqual(200);
  }, "slow"), 35_000);

  for (const [row, how] of [
    [2, "visible"], [3, "memory"], [4, "wallet"], [5, "reload"], [6, "notices"], [7, "reload and Continue"],
  ] as const) {
    it(`T71.2.${row} J-48 card in ${order} tab, ${how} in the other`, () => visit("thanks", async v => {
      const second = await v.other();
      const [payer, idle] = order === "first" ? [v.page, second] : [second, v.page];
      await sleep(idle);
      await card(payer);
      await later(v, payer, "Thanks");
      if (row === 5 || row === 7) {
        await idle.reload({ waitUntil: "domcontentloaded" });
      } else {
        const delivered = await idle.evaluate(mode => (globalThis as BrowserValue).t71Wake(mode), how);
        if (row === 6) expect(delivered).toBeGreaterThan(0);
      }
      await paidPage(v, idle, "DONE");
      if (row !== 5 && row !== 7) {
        expect(await idle.evaluate(() => typeof (globalThis as BrowserValue).t71Wake), "unexpected reload").toBe("function");
      }
      if (row === 7) {
        await next(idle).tap();
        await later(v, idle, "Thanks");
      }
    }), 40_000);
  }
}
