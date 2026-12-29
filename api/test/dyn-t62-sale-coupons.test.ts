import { exactWait } from "./helpers/page-ready";
import { afterAll, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import { closeBrowser, openShop, THANKS, type Setup } from "./helpers/t07-checkout";

afterAll(closeBrowser);

const sale = "FIXTURE_SALE";
const line = "Renews at {renews_at} every {period}";
const full = "$24.99", half = "$12.49";
type Scenario = "expired" | "used up" | "timeout" | "forever" | "repeating" | "amount" | "once" | "B only";

function terms(which: Scenario) {
  return {
    valid: which !== "expired" && which !== "used up",
    ...(which === "expired" && { redeem_by: Math.floor(Date.now() / 1000) - 86400 }),
    ...(which === "used up" && { times_redeemed: 1, max_redemptions: 1 }),
    duration: which === "repeating" ? "repeating" : ["amount", "forever", "B only"].includes(which) ? "forever" : "once",
    duration_in_months: which === "repeating" ? 3 : null,
    amount_off: which === "amount" ? 1250 : null,
    currency: which === "amount" ? "usd" : null,
    percent_off: which === "amount" ? null : 50,
    products: which === "B only" ? ["prod_100000000000000000000002"] : undefined,
  };
}

function sections(renewal: boolean): NonNullable<Setup["checkout"]>["sections"] {
  return (offer, first) => {
    if (!first) throw Error("Shop did not save A");
    const screen = (name: string, ...parts: unknown[]) => [
      { type: "TextBlock", question_id: name.toLowerCase() + "_text", props: { role: "body", text: name } },
      ...parts,
      { type: "ContinueButton", question_id: name.toLowerCase() + "_next", props: { label: "Continue" } },
    ];
    return {
      welcome: screen("Welcome"), thanks: screen("Thanks"),
      checkout: [{ name: "Checkout", components: screen("Checkout", {
        type: "Checkout", question_id: "buy", props: {
          source: { offer }, picked_first: first, mode: "buy", plans_look: "theme", price_shown: "total",
          show: { plans: true, summary: true, payment: true, guarantee: false },
          ...(renewal && { plan_cards_look: { line_under_button: line } }),
        },
      }) }],
    };
  };
}

type Picture = {
  card: string[]; total: string[]; pay: string[]; badge: string[]; crossed: string[];
  price: string[]; renewal: string[]; savings: string[]; text: string; retry: boolean; elapsed: number;
};
type Recordings = { first?: Picture; error?: Picture; pressed?: string; premature?: boolean };
type Screen = typeof globalThis & { __sale: Recordings };
// Only the observer runs in a DOM. The test itself uses the worker tsconfig.
interface Control {
  innerText: string;
  matches(selector: string): boolean;
  closest(selector: string): Control | null;
  getClientRects(): { length: number };
  checkVisibility(options: { opacityProperty: boolean; visibilityProperty: boolean }): boolean;
}
declare const document: {
  body: Control;
  querySelectorAll(selector: string): Iterable<Control>;
  addEventListener(name: "click", listener: (event: { target: Control }) => void, capture: boolean): void;
};
declare function getComputedStyle(el: Control): { pointerEvents: string; textDecorationLine: string };
declare function requestAnimationFrame(callback: () => void): void;
declare const MutationObserver: new (callback: () => void) => { observe(root: typeof document, options: object): void };

// Sample in Chromium from before Continue. Keep the first working Pay even if
// the page quickly replaces a wrong price or disables the button again.
function watch() {
  const visible = (e: Control) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getClientRects().length;
  const all = (selector: string) => [...document.querySelectorAll(selector)].filter(visible);
  const words = (e: Control) => (e.innerText ?? "").replace(/\s+/g, " ").trim();
  const working = (e: Control) => !e.matches(':disabled,[aria-busy="true"]') && !e.closest('[inert],[aria-disabled="true"]')
    && getComputedStyle(e).pointerEvents !== "none";
  const record: Recordings = {};
  (globalThis as Screen).__sale = record;
  let start = 0, retried = false;
  document.addEventListener("click", event => {
    start ||= performance.now(); // The first tap is Welcome's Continue.
    const button = event.target.closest("button");
    if (!button) return;
    if (/^Try again$/i.test(words(button))) retried = true;
    if (button.matches(".lg-dyn-pay-submit")) record.pressed = words(button);
  }, true);
  const look = (painted = false) => {
    if (!document.body || record.first) return;
    const pay = all(".lg-dyn-pay-submit").filter(working);
    const retry = all("button").some(e => working(e) && /^Try again$/i.test(words(e)));
    if (pay.length || (!record.error && retry)) {
      const picture = {
        pay: pay.map(words), retry, elapsed: performance.now() - start,
        card: all("[data-l9-plan]").map(words), total: all("[data-l9-total]").map(words),
        price: all("[data-l9-plan] [data-l9-price]").map(words), renewal: all("[data-l9-renewal]").map(words),
        savings: all("[data-l9-save],[data-l9-discount]").map(words).filter(Boolean),
        badge: all("[data-l9-badge]").map(words).filter(Boolean),
        crossed: all("body *").filter(e => getComputedStyle(e).textDecorationLine.includes("line-through")).map(words).filter(Boolean),
        text: words(document.body),
      };
      // What the buyer sees: a change inside one task is never painted.
      if (painted && pay.length) {
        record.first = picture;
        record.premature = !retried;
      }
      if (retry) record.error ??= picture;
    }
  };
  new MutationObserver(() => look()).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  const frame = () => { look(true); requestAnimationFrame(frame); };
  frame();
}

async function picture(page: Page, error: boolean) {
  const result = await page.waitForFunction(wantError => {
    const { first, error } = (globalThis as Screen).__sale;
    return first ?? (wantError ? error : undefined);
  }, error, { timeout: error ? 10_000 : 15_000 });
  return (await result.jsonValue())!;
}

const amounts = (rows: string[]) => rows.map(row => row.match(/\$\d+\.\d{2}/g));
function checkPrice(p: Picture, price: string, next?: string) {
  expect(p.pay, p.text).toHaveLength(1);
  expect(p.pay[0]).toMatch(/\bPay\b/i);
  expect(amounts(p.pay)).toEqual([[price]]);
  expect(amounts(p.total), p.text).toEqual([[price]]);
  expect(p.card, p.text).toHaveLength(1);
  expect(p.price, p.text).toEqual([price]);
  if (next) expect(p.renewal).toEqual(["Renews at " + next + " every 4 weeks"]);
  if (price === half && next === full) {
    expect(p.crossed).toContain(full);
    expect(p.badge).toContain("SAVE 50%");
  } else if (price === full || next === half) {
    expect(amounts(p.card)).toEqual([[price]]);
    expect(p.crossed).toEqual([]);
    expect(p.badge).toEqual([]);
    expect(p.savings).toEqual([]);
    expect(p.text).not.toMatch(/\bsav(?:e|ing|ings)\b\s*[$\d]|\d+\s*%/i);
  }
}

type Creation = { form: URLSearchParams; id?: string; created?: number };
const discount = (form: URLSearchParams) => form.get("discounts[0][coupon]") ?? form.get("coupon");

// Work from the submitted recurring item and discount, independent of the
// page, the sale list's price, and what the first payment collected.
function day28(order: Creation, coupon: ReturnType<typeof terms>, plan: Awaited<ReturnType<typeof openShop>>["plan"]) {
  const { form, created } = order;
  expect(form.get("items[0][price]")).toBe(plan.ref);
  expect(plan.weeks * 7).toBe(28);
  const regular = plan.price.regular;
  if (discount(form) !== sale || !coupon.valid || (coupon.products && !coupon.products.includes("prod_" + plan.appId))) return regular;
  if (!created) throw Error("Missing subscription start");
  const end = new Date(created * 1000);
  const day = end.getUTCDate();
  end.setUTCMonth(end.getUTCMonth() + (coupon.duration_in_months ?? 0) + 1, 0);
  end.setUTCDate(Math.min(day, end.getUTCDate()));
  if (coupon.duration !== "forever" && !(coupon.duration === "repeating" && created + 28 * 86400 < end.getTime() / 1000)) return regular;
  const off = coupon.percent_off === null ? (coupon.currency === "usd" ? coupon.amount_off! : 0)
    : Math.round(regular * coupon.percent_off / 100);
  return Math.max(0, regular - off);
}

function row(id: string, which: Scenario, action: "look" | "retry" | "pay" = "look") {
  it("T62." + id + " " + which + " / " + action, async () => {
    const renewal = id.startsWith("2."), coupon = terms(which);
    const orders: Creation[] = [], reads: unknown[] = [];
    const shop = await openShop({
      typed: { regular: 2499 }, charged: { regular: 2499 }, width: 390,
      source: which === "repeating" ? "app_account" : "offer",
      sale: { typed: 1249, coupon, label: "SAVE {%}" },
      async before(page) { await page.addInitScript(watch); },
      async arrange({ side }) {
        side.holdCoupon = which === "timeout";
        // The mock has no socket keeping the pending Request alive. Retain it in
        // the call history so Node can deliver the real abort even after GC.
        if (side.holdCoupon) vi.spyOn(side, "answer");
      },
      checkout: {
        single: true, paypro: false, sections: sections(renewal),
        async reply() {}, opened() {}, confirm: (side, secret) => side.browser("pay", secret, false),
        async partner(request, reply) {
          const path = new URL(request.url).pathname;
          if (request.method === "GET" && path === "/v1/coupons/" + sale && reply.ok) reads.push(await reply.json());
          if (request.method === "POST" && path === "/v1/subscriptions") {
            const form = new URLSearchParams(await request.text());
            const result = await reply.json() as { id?: string; created?: number };
            orders.push({ form, id: result.id, created: result.created });
          }
        },
      },
    });
    const { page, side } = shop;
    try {
      await page.getByRole("button", { name: "Continue", exact: true }).tap();
      if (which === "timeout") {
        const error = await picture(page, true);
        expect(error.pay, error.text).toEqual([]);
        expect(error.retry).toBe(true);
        expect(error.elapsed).toBeLessThanOrEqual(10_000);
        expect(await page.locator('[role="alert"]:visible').allInnerTexts(), error.text)
          .toContainEqual(expect.stringMatching(/\bprices?\b/i));
        expect(side.couponAborts).toContain(sale);
        const retry = page.getByRole("button", { name: "Try again", exact: true });
        await retry.tap({ trial: true });
        // With no retry, watch the rest of the ten-second window for a late enable.
        if (action === "look") await exactWait(page, Math.max(0, 10_000 - error.elapsed));
        expect(await page.evaluate(() => (globalThis as Screen).__sale.first)).toBeUndefined();
        expect(orders).toEqual([]);
        expect(side.charges).toEqual([]);
        if (action === "look") return;
        side.holdCoupon = false;
        await retry.tap();
      }
      const p = await picture(page, false);
      if (which === "timeout") expect(await page.evaluate(() => (globalThis as Screen).__sale.premature)).toBe(false);
      expect(reads, side.calls.join(", ")).toContainEqual(expect.objectContaining({ id: sale, valid: coupon.valid }));
      if (which === "repeating") expect(side.calls.some(call => call.includes("/stripe/plans"))).toBe(true);
      const today = !coupon.valid || which === "B only" ? full : half;
      const pay = page.locator(".lg-dyn-pay-submit:visible:enabled");
      expect(side.charges).toEqual([]);
      if (action !== "pay") {
        checkPrice(p, today, renewal ? (which === "once" ? full : today) : undefined);
        await pay.tap({ trial: true });
        return;
      }
      await pay.tap();
      const pressed = await page.evaluate(() => (globalThis as Screen).__sale.pressed);
      const thanks = page.getByText("Thanks", { exact: true }).first();
      await thanks.or(page.locator(".lg-dyn-pay-error:visible")).first().waitFor();
      if (!coupon.valid) for (const { form } of orders) expect(form.toString()).not.toContain(sale);
      const created = [...new Set(orders.map(o => o.id).filter(Boolean))];
      expect(created).toHaveLength(1);
      expect(side.paidSubscriptions).toEqual([{ id: created[0], price: shop.plan.ref }]);
      expect(side.charges).toEqual([{ way: "card", currency: "usd", cents: today === half ? 1249 : 2499 }]);
      if (renewal) expect(day28(orders.find(o => o.id === created[0])!, coupon, shop.plan)).toBe(1249);
      expect(amounts([pressed ?? ""])).toEqual([[today]]);
      checkPrice(p, today);
    } catch (error) {
      throw Error(String(error) + " | " + await page.locator("body").innerText() + " | " + side.calls.join(", ")
        + " | coupons sent " + JSON.stringify(orders.map(o => discount(o.form))) + " | " + JSON.stringify(side.charges));
    } finally { await shop.close(); }
  }, 40_000);
}

row("1.1", "expired");
row("1.2", "used up");
row("1.3", "used up", "pay");
row("1.4", "timeout");
row("1.5", "timeout", "retry");
row("1.6", "timeout", "pay");
row("2.1", "forever");
row("2.2", "forever", "pay");
row("2.3", "repeating");
row("2.4", "repeating", "pay");
row("2.5", "amount");
row("2.6", "once");
row("2.7", "B only");

for (const [id, change, today] of [["3.1", "expired", full], ["3.2", "once", half]] as const) {
  it("T62." + id + " forever becomes " + change + " before Pay", async () => {
    const orders: Creation[] = [];
    const shop = await openShop({
      typed: { regular: 2499 }, charged: { regular: 2499 }, width: 390, source: "offer",
      sale: { typed: 1249, coupon: terms("forever"), label: "SAVE {%}" },
      async before(page) { await page.addInitScript(watch); },
      checkout: {
        single: true, paypro: false, sections: sections(true),
        async reply() {}, opened() {}, confirm: (side, secret) => side.browser("pay", secret, false),
        async partner(request, reply) {
          if (request.method === "POST" && new URL(request.url).pathname === "/v1/subscriptions") {
            const { id, created } = await reply.json() as Creation;
            orders.push({ form: new URLSearchParams(await request.text()), id, created });
          }
        },
      },
    });
    const { page, side } = shop;
    try {
      await page.getByRole("button", { name: "Continue", exact: true }).tap();
      checkPrice(await picture(page, false), half, half);
      const coupon = { ...terms(change), duration: change === "expired" ? "forever" : "once" };
      side.saleCoupon(sale, coupon);
      // Capture the first working Pay after the press, even when its amount stays the same.
      await page.evaluate(() => document.addEventListener("click", event => {
        if (event.target.closest(".lg-dyn-pay-submit")) delete (globalThis as Screen).__sale.first;
      }, true));
      const pay = page.locator(".lg-dyn-pay-submit:visible:enabled");
      await pay.tap();
      checkPrice(await picture(page, false), today, full);
      expect(orders).toEqual([]);
      expect(side.charges).toEqual([]);

      await pay.tap();
      await page.getByText("Thanks", { exact: true }).first().waitFor();
      expect(orders).toHaveLength(1);
      expect(discount(orders[0]!.form)).toBe(change === "expired" ? null : sale);
      expect(side.paidSubscriptions).toEqual([{ id: orders[0]!.id, price: shop.plan.ref }]);
      expect(side.charges).toEqual([{ way: "card", currency: "usd", cents: today === half ? 1249 : 2499 }]);
      expect(day28(orders[0]!, coupon, shop.plan)).toBe(2499);
    } finally { await shop.close(); }
  }, 40_000);
}

it("T62.3.3 a trial pays in one press after its timed renewal line disappears", async () => {
  const shop = await openShop({
    typed: { regular: 2499 }, charged: { regular: 2499 }, width: 390, source: "offer",
    async arrange({ ok, card, quote, sqlite }) {
      const path = "/dyn/l8/offers/" + card;
      const offer = await ok("GET", path);
      offer.products[0].trial_days = 7;
      await ok("PUT", path, offer);
      const { public_id } = sqlite.prepare("SELECT public_id FROM leadgen_sections WHERE section_name = 'Checkout'").get() as { public_id: string };
      await ok("PUT", "/dyn/l1/variables?quote_id=" + quote.public_id, {
        v: 1, calcs: [], samples: {}, timers: [{ id: "t1", label: "Offer timer", start: public_id, seconds: 3 }],
      });
    },
    checkout: {
      single: true, paypro: false,
      sections(offer, first) {
        const layout = sections(true)(offer, first);
        const buy = layout.checkout[0]!.components[1] as { props: Record<string, unknown> };
        buy.props.plan_cards_look = { line_under_button: line + " in {{v:clock}}" };
        buy.props.dyn = { vars: { spans: { clock: { var: "timer:t1", format: "mmss" } } } };
        return layout;
      },
      async reply() {}, async partner() {}, opened() {}, confirm: (side, secret) => side.browser("pay", secret, false),
    },
  });
  const { page, side } = shop;
  try {
    await page.getByRole("button", { name: "Continue", exact: true }).tap();
    const renewal = page.locator("[data-l9-renewal]");
    expect(await renewal.innerText()).toContain("Renews at " + full);
    const pay = page.locator(".lg-dyn-pay-submit:visible:enabled");
    await pay.waitFor();
    side.prices = "fails";
    const before = side.calls.length;
    await renewal.waitFor({ state: "detached" });
    expect(await page.locator("[data-l9-crossed]").count()).toBe(0);
    await pay.tap();
    await page.getByText("Thanks", { exact: true }).first().waitFor();
    expect(side.calls.slice(before).some(call => call.includes("/v1/prices/"))).toBe(false);
    expect(side.confirmations).toBe(1);
    expect(side.intentIds).toEqual([expect.stringMatching(/^seti_/)]);
    expect(side.charges).toEqual([]);
  } finally { await shop.close(); }
}, 40_000);

it("T62.3.4 a forever coupon without a renewal line uses the new App account price on the revised card", async () => {
  const shop = await openShop({
    typed: { regular: 2499 }, charged: { regular: 2499 }, width: 390, source: "app_account",
    sale: { typed: 1249, coupon: terms("forever"), label: "SAVE {%}" },
    async before(page) { await page.addInitScript(watch); },
    checkout: {
      single: true, paypro: false, sections: sections(false),
      async reply() {}, async partner() {}, opened() {}, confirm: (side, secret) => side.browser("pay", secret, false),
    },
  });
  const { page, side, plan } = shop;
  try {
    await page.getByRole("button", { name: "Continue", exact: true }).tap();
    const initial = await picture(page, false);
    checkPrice(initial, half);
    expect(initial.renewal).toEqual([]);
    expect(initial.crossed).toEqual([]);
    plan.price.regular = 1999;
    await page.evaluate(() => document.addEventListener("click", event => {
      if (event.target.closest(".lg-dyn-pay-submit")) delete (globalThis as Screen).__sale.first;
    }, true));
    const pay = page.locator(".lg-dyn-pay-submit:visible:enabled");
    await pay.tap();
    const revised = await picture(page, false);
    checkPrice(revised, "$9.99");
    expect(revised.renewal).toEqual([]);
    expect(revised.crossed).toEqual(["$19.99"]);
    expect(revised.badge).toEqual(["SAVE 50%"]);
    expect(revised.savings).toContainEqual(expect.stringMatching(/50%.*\$10\.00/));
    expect(side.intentIds).toEqual([]);
    expect(side.charges).toEqual([]);

    await pay.tap();
    await page.getByText("Thanks", { exact: true }).first().waitFor();
    expect(side.paidSubscriptions).toEqual([{ id: expect.any(String), price: plan.ref }]);
    expect(side.charges).toEqual([{ way: "card", currency: "usd", cents: 999 }]);
  } finally { await shop.close(); }
}, 40_000);

it("T62.3.5 account credit lowers only the first invoice with a forever coupon", async () => {
  const shop = await openShop({
    typed: { regular: 2499 }, charged: { regular: 2499 }, width: 390, source: "offer", line,
    sale: { typed: 1249, coupon: terms("forever"), label: "SAVE {%}" },
    balance: { cents: -500, createReply: "normal" },
  });
  const { page, side } = shop;
  try {
    const renewal = page.locator("[data-l9-renewal]:visible");
    const pay = page.getByRole("button", { name: "Pay " + half, exact: true });
    await pay.waitFor();
    expect(await renewal.innerText()).toBe("Renews at $12.49 every 4 weeks");
    await pay.tap();
    await page.getByRole("button", { name: "Pay $7.49", exact: true }).tap({ trial: true });
    expect(await renewal.innerText()).toBe("Renews at $12.49 every 4 weeks");
    expect(side.intentIds).toHaveLength(1);
    expect(side.charges).toEqual([]);
  } finally { await shop.close(); }
}, 40_000);

it("T62.3.6 after a failed coupon lookup, Try again shows the expired price and waits for Pay", async () => {
  const shop = await openShop({
    typed: { regular: 2499 }, charged: { regular: 2499 }, width: 390, source: "offer", wallet: true,
    sale: { typed: 1249, coupon: terms("forever"), label: "SAVE {%}" },
    checkout: {
      single: true, paypro: false, sections: sections(true),
      async reply() {}, async partner() {}, opened() {}, confirm: (side, secret) => side.browser("pay", secret, false),
    },
  });
  const { page, side } = shop;
  try {
    await page.getByRole("button", { name: "Continue", exact: true }).tap();
    const pay = page.getByRole("button", { name: "Pay " + half, exact: true });
    const wallet = page.getByRole("button", { name: "Wallet", exact: true });
    await pay.waitFor();
    await wallet.waitFor();
    side.couponFails = true;
    await pay.tap();
    const retry = page.getByRole("button", { name: "Try again", exact: true });
    await retry.waitFor();
    expect(side.failedCouponReads).toBeGreaterThan(0);
    expect(side.charges).toEqual([]);

    side.couponFails = false;
    side.saleCoupon(sale, terms("expired"));
    await retry.tap();
    const revised = page.getByRole("button", { name: "Pay " + full, exact: true });
    await revised.waitFor();
    await wallet.tap({ trial: true });
    expect(await retry.isVisible()).toBe(false);
    expect(side.intentIds).toEqual([]);
    expect(side.charges).toEqual([]);

    await revised.tap();
    await page.getByText("Thanks", { exact: true }).first().waitFor();
    expect(side.charges).toEqual([{ way: "card", currency: "usd", cents: 2499 }]);
  } finally { await shop.close(); }
}, 40_000);

it("T62.3.7 a renewal change reopens plan selection even when preparation already revised the total", async () => {
  const shop = await openShop({
    typed: { regular: 2499 }, charged: { regular: 2499 }, width: 390, source: "offer",
    sale: { typed: 999, coupon: terms("forever"), label: "SAVE {%}" },
    checkout: {
      single: false, paypro: false, sections: sections(true),
      async reply() {}, async partner() {}, opened() {}, confirm: (side, secret) => side.browser("pay", secret, false),
    },
  });
  const { page, side } = shop;
  try {
    await page.getByRole("button", { name: "Continue", exact: true }).tap();
    const pay = page.getByRole("button", { name: "Pay " + half, exact: true });
    const prompt = page.locator(".lg-dyn-pay-total:visible");
    const renewal = page.locator("[data-l9-renewal]:visible");
    await pay.waitFor();
    const prepared = await prompt.innerText();
    expect(prepared).toContain(half);
    expect(await renewal.innerText()).toBe("Renews at $12.49 every 4 weeks");

    side.saleCoupon(sale, terms("once"));
    await pay.tap();
    await renewal.filter({ hasText: "Renews at $24.99 every 4 weeks" }).waitFor();
    await pay.tap({ trial: true });
    expect(await prompt.innerText()).toBe(prepared);
    expect(side.intentIds).toEqual([]);
    expect(side.charges).toEqual([]);

    const other = page.locator("[data-l9-plan]:visible").filter({ hasText: /\bB\b/ });
    await other.tap();
    await page.locator("[data-l9-plan]:is([aria-checked=true],[aria-selected=true]):visible").filter({ hasText: /\bB\b/ }).waitFor();
    await page.getByRole("button", { name: "Pay $77.77", exact: true }).tap({ trial: true });
    expect(side.charges).toEqual([]);
  } finally { await shop.close(); }
}, 40_000);

it("T62.4.1 a slow subscription search leaves time to read the price and coupon at Pay", async () => {
  const reads: string[] = [];
  let searched = false;
  const shop = await openShop({
    typed: { regular: 2499 }, charged: { regular: 2499 }, source: "offer",
    sale: { typed: 1249, coupon: terms("once"), label: "SAVE {%}" },
    checkout: {
      single: true, paypro: false, sections: sections(false),
      async reply() {}, opened() {}, confirm: (side, secret) => side.browser("pay", secret, false),
      async partner(request) {
        if (request.method !== "GET") return;
        const path = new URL(request.url).pathname;
        // Slow once: the page reads the list again after the payment.
        if (path === "/v1/subscriptions" && !searched) {
          await new Promise(done => setTimeout(done, 5100));
          searched = true;
        } else if (searched && !request.signal.aborted) reads.push(path);
      },
    },
  });
  const { page, side, plan } = shop;
  try {
    await page.getByRole("button", { name: "Continue", exact: true }).tap();
    const pay = page.getByRole("button", { name: "Pay " + half, exact: true });
    await pay.waitFor();
    // Give an expired request's abort signal time to fire before the fixture replies.
    side.slow = 50;
    await pay.tap();
    await page.getByText("Thanks", { exact: true }).first().waitFor();
    expect(reads).toEqual(expect.arrayContaining(["/v1/prices/" + plan.ref, "/v1/coupons/" + sale]));
    expect(side.charges).toEqual([{ way: "card", currency: "usd", cents: 1249 }]);
  } finally { await shop.close(); }
}, 40_000);

it("T62.4.2 Pay accepts both Stripe prices in USD when the offer says EUR", async () => {
  const shop = await openShop({
    typed: { regular: 2499 }, charged: { regular: 2499 }, source: "offer", week: 699, weekFirst: true, line,
    async arrange({ ok, card }) {
      const path = "/dyn/l8/offers/" + card;
      const offer = await ok("GET", path);
      offer.settings.currency.code = "EUR";
      await ok("PUT", path, offer);
    },
  });
  const { page, side } = shop;
  try {
    const pay = page.getByRole("button", { name: "Pay $6.99", exact: true });
    await pay.waitFor();
    expect(await page.locator("[data-l9-renewal]:visible").innerText()).toBe("Renews at $24.99 every 4 weeks");
    await pay.click();
    await page.getByText(THANKS).waitFor();
    expect(side.charges).toEqual([{ way: "card", currency: "usd", cents: 699 }]);
    expect(side.later()).toEqual({ currency: "usd", cents: 2499, weeks: 4 });
  } finally { await shop.close(); }
}, 40_000);

it("T62.4.3 each press reads one fresh app list for the week and its renewal", async () => {
  const shop = await openShop({
    typed: { regular: 2499 }, charged: { regular: 2499 }, source: "app_account", week: 699, weekFirst: true, line,
  });
  const { page, side, plan } = shop;
  try {
    const pay = page.getByRole("button", { name: "Pay $6.99", exact: true });
    const renewal = page.locator("[data-l9-renewal]:visible");
    await pay.waitFor();
    expect(await renewal.innerText()).toBe("Renews at $24.99 every 4 weeks");
    const lists = () => side.calls.filter(call => call.endsWith("/stripe/plans")).length;
    const prepared = lists();
    plan.price.regular = 2999;
    await pay.click();
    await renewal.filter({ hasText: "Renews at $29.99 every 4 weeks" }).waitFor();
    expect(lists()).toBe(prepared + 1);
    expect(side.charges).toEqual([]);

    await pay.click();
    await page.getByText(THANKS).waitFor();
    expect(lists()).toBe(prepared + 2);
    expect(side.charges).toEqual([{ way: "card", currency: "usd", cents: 699 }]);
    expect(side.later()).toEqual({ currency: "usd", cents: 2999, weeks: 4 });
  } finally { await shop.close(); }
}, 40_000);
