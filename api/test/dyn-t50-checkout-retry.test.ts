import type { Page } from "playwright";
import { afterAll, expect, it, onTestFailed } from "vitest";
import { reads, readsFirst } from "./helpers/reads-first";
import { closeBrowser, openShop, type Setup } from "./helpers/t07-checkout";

const offerPath = "/lg/dyn/l8/offer";
const missing = "Prices missing.";
const soldOut = "Sold out.";
const faults = [
  { row: "1", fault: "400", attempts: 1 },
  { row: "2", fault: "broken JSON", attempts: 1 },
  { row: "3a", fault: "no headers", attempts: 4 },
  { row: "3b", fault: "unfinished body", attempts: 4 },
  { row: "4", fault: "500", attempts: 4 },
] as const;
type Fault = typeof faults[number]["fault"] | "404";

const sections: NonNullable<Setup["checkout"]>["sections"] = offer => {
  const screen = (id: string, line: string, part?: unknown) => [
    { type: "TextBlock", question_id: id + "_line", props: { role: "body", text: line } },
    ...(part ? [part] : []),
    { type: "ContinueButton", question_id: id + "_go", props: { label: "Continue" } },
  ];
  return {
    welcome: screen("first", "Your address", {
      type: "EmailInputQuestion", question_id: "shop_email", question_key: "email", internal_field: "email",
      answer_type: "string", required: true, props: { label: "Email" },
    }),
    checkout: [{ name: "Checkout", components: screen("order", "Your plan", {
      type: "Checkout", question_id: "shop_checkout", props: {
        source: { offer }, mode: "buy", plans_look: "theme", price_shown: "total",
        show: { plans: true, summary: false, payment: true, guarantee: false },
        texts: { load_error: missing, no_offer: soldOut },
      },
    }) }],
    thanks: screen("last", "Thanks"),
  };
};

const next = (page: Page) => page.getByRole("button", { name: "Continue", exact: true });
const retry = (page: Page) => page.getByRole("button", { name: "Retry", exact: true });
const pay = (page: Page) => page.getByRole("button", { name: /^Pay\b/i });
const checkout = (page: Page) => page.getByText("Your plan", { exact: true }).filter({ visible: true });
const field = (page: Page) => page.locator("input:visible:not([type=radio]):not([type=checkbox])").first();
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

// A marked visit also posts to ?reached=1. Let that report through untouched.
function priceRequest(method: string, address: string) {
  const url = new URL(address);
  return method === "POST" && url.pathname === offerPath && !url.search;
}

async function visit(fault: Fault) {
  const email = `checkout-${crypto.randomUUID()}@example.com`;
  const offers: number[] = [], payments: { at: number; path: string }[] = [];
  const responses: number[] = [];
  onTestFailed(() => console.error("T50", { fault, offers, responses, payments }));
  let injected = 0;
  let held = 0, restored = false;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const shop = await openShop({
    typed: { regular: 2499 }, charged: { regular: 2499 }, source: "offer", width: 390,
    // "Keep Back visible".
    async arrange({ ok, quote }) {
      const funnel = (await ok("GET", "/quotes/" + quote.public_id)).funnels[0];
      const at = "/funnels/" + funnel.public_id + "/frame", now = await ok("GET", at);
      await ok("PUT", at, { frame_config_json: { ...(now.frame_config_json ?? now.frame_config ?? { version: 1, template: "centered" }), back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    },
    async before(page) {
      await readsFirst(page);
      page.on("request", request => {
        const path = new URL(request.url()).pathname;
        if (priceRequest(request.method(), request.url())) offers.push(Date.now());
        if (path.startsWith("/lg/dyn/pay/")) payments.push({ at: Date.now(), path });
      });
      page.on("response", response => {
        if (priceRequest(response.request().method(), response.url())) responses.push(response.status());
      });
      // Keep evidence of even a single painted frame of stand-in prices or controls.
      await page.addInitScript(() => {
        const w = globalThis as any; // eslint-disable-line @typescript-eslint/no-explicit-any
        const watch = () => {
          const section = w.document.querySelector("[data-lg-section]:has([data-l9-mode=buy])");
          if (section?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
            const text = section.innerText;
            if (/[$€£¥]|\b(?:USD|\d+[.,]\d{2})\b/i.test(text) ||
                [...section.querySelectorAll("button,[role=button]")].some(el =>
                  el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
                  /^(?:Pay\b|Continue$)/i.test(el.innerText.trim()))) {
              w.t50Unblocked = text;
              return;
            }
          }
          w.requestAnimationFrame(watch);
        };
        w.requestAnimationFrame(watch);
      });
    },
    checkout: {
      single: true, paypro: false, sections,
      emailOffer: { name: "Club", product: "Four", ref: "price_four" },
      async intercept(request, response) {
        if (!priceRequest(request.method, request.url)) return;
        if (restored) {
          held++;
          await gate;
          return;
        }
        injected++;
        if (fault === "no headers") return "handled";
        response.setHeader("content-type", "application/json");
        if (fault === "unfinished body") {
          response.writeHead(200, { "x-content-type-options": "nosniff" });
          response.flushHeaders();
          response.write("{");
          return "handled";
        }
        if (fault === "broken JSON") response.end("{");
        else response.writeHead(Number(fault)).end(JSON.stringify({
          error: fault === "400" ? "bad_request" : fault === "404" ? "no_offer" : "server_error",
        }));
        return "handled";
      },
      async reply() {}, async partner() {}, opened() {},
      confirm() { throw Error("Unexpected payment"); },
    },
  });
  const { page } = shop;
  async function enter() {
    await field(page).fill(email);
    await field(page).press("Tab");
    expect(await field(page).inputValue()).toBe(email);
    await next(page).tap();
    await checkout(page).waitFor();
  }
  async function blocked() {
    expect(await checkout(page).isVisible()).toBe(true);
    expect(await page.evaluate(() => (globalThis as { t50Unblocked?: string }).t50Unblocked)).toBeUndefined();
    expect(await page.locator("body").innerText()).not.toMatch(/\$|\bUSD\b|\b\d+\.\d{2}\b/i);
    expect(await pay(page).count()).toBe(0);
    expect(await next(page).count()).toBe(0);
    expect(payments).toEqual([]);
  }
  async function error(attempts: number, requireRetry = true) {
    // There may be a transient error between automatic attempts. Wait for the last one.
    const timeout = attempts === 4 && fault !== "500" ? 100_000 : 15_000;
    await expect.poll(() => fault === "no headers" ? injected : responses.length, { timeout }).toBe(attempts);
    // The message can be a direct text node next to the button in the same element.
    await page.getByText(missing).waitFor({ timeout });
    await blocked();
    expect(injected).toBe(attempts);
    expect(offers).toHaveLength(attempts);
    const status = fault === "400" ? 400 : fault === "500" ? 500 : 200;
    expect(responses).toEqual(fault === "no headers" ? [] : Array(attempts).fill(status));
    if (requireRetry) {
      expect(await retry(page).count()).toBe(1);
      expect(await retry(page).isEnabled()).toBe(true);
    }
  }
  async function ready() {
    await checkout(page).waitFor();
    await page.getByText("Four", { exact: true }).filter({ visible: true }).waitFor();
    await page.locator("[data-l9-price]:visible").filter({ hasText: /^\$24\.99$/ }).waitFor();
    await page.getByText("Test card", { exact: true }).waitFor();
    await pay(page).waitFor();
    await expect.poll(() => pay(page).isEnabled(), { timeout: 5000 }).toBe(true);
    expect(responses.at(-1)).toBe(200);
    expect(await retry(page).count()).toBe(0);
    expect(await page.getByText(missing).isVisible()).toBe(false);
  }
  return {
    page, enter, offers, payments, blocked, error, ready, release,
    restore() { restored = true; },
    async doubleTap() {
      const button = retry(page);
      await button.scrollIntoViewIfNeeded();
      const box = await button.boundingBox();
      if (!box) throw Error("Retry is not visible");
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.touchscreen.tap(x, y);
      await page.touchscreen.tap(x, y);
      await expect.poll(() => held, { timeout: 5000 }).toBe(1);
      await delay(300);
      expect(held).toBe(1);
    },
    async close() { release(); await shop.close(); },
  };
}
afterAll(closeBrowser);

it.each(faults)("T50.1 rows $row, 5, 6 — $fault, double tap, release", async ({ fault, attempts }) => {
  const v = await visit(fault);
  try {
    await v.enter();
    if (attempts === 1) {
      await delay(8000);
      expect(v.offers).toHaveLength(1);
      expect(await v.page.getByText(missing).isVisible()).toBe(true);
    }
    await v.error(attempts);
    v.restore();
    await v.doubleTap();
    await v.blocked();
    expect(v.offers).toHaveLength(attempts + 1);
    v.release();
    await v.ready();
    expect(v.offers).toHaveLength(attempts + 1);
  } finally { await v.close(); }
}, 130_000);

it("T50.1 row 7 — Back and Continue preserve the error without refetching", async () => {
  const v = await visit("400");
  try {
    await v.enter();
    await v.error(1, false);
    await v.page.locator("[data-lg-back]:visible").first().tap();
    await field(v.page).waitFor();
    await reads(v.page);
    await next(v.page).tap();
    await checkout(v.page).waitFor();
    await v.error(1);
  } finally { await v.close(); }
}, 30_000);

it("T50.1 row 8 — reload can use restored prices", async () => {
  const v = await visit("400");
  try {
    await v.enter();
    await v.error(1, false);
    v.restore();
    v.release();
    await v.page.reload({ waitUntil: "domcontentloaded" });
    const email = v.page.getByText("Your address", { exact: true }).filter({ visible: true });
    await email.or(checkout(v.page)).first().waitFor();
    if (await email.isVisible()) await v.enter();
    await v.ready();
    expect(v.offers.length).toBeGreaterThan(1);
  } finally { await v.close(); }
}, 35_000);

it("T50.1 row 9 — a missing offer shows the operator's message and Continue without Retry", async () => {
  const v = await visit("404");
  try {
    await v.enter();
    await v.page.getByText(soldOut, { exact: true }).waitFor();
    await next(v.page).waitFor();
    expect(await retry(v.page).count()).toBe(0);
    expect(await pay(v.page).count()).toBe(0);
    expect(v.payments).toEqual([]);
    expect(v.offers.length).toBeGreaterThan(0);
  } finally { await v.close(); }
}, 30_000);
