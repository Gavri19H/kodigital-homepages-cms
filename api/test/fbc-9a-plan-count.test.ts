import { withPriceReads } from "./helpers/checkout-page";
import { miniWindow } from "./helpers/mini-dom";
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { projectCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

let built: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => { built = await buildDynamicRuntime(); });
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] }); });
afterEach(() => { vi.useRealTimers(); });

const timer = { id: "t1", start: "plans", seconds: 2 };
const offerId = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const offer = {
  offer: { id: offerId, name: "Plans", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
  applied: {}, arm: "fixed", ticket: "signed",
  currency: { code: "USD", display: "USD", decimals: 2, rate: 1 },
  products: [
    { id: "lgpi_week", key: "week", name: "One week", kind: "subscription", regular_cents: 1401, interval: { unit: "week", count: 1 } },
    { id: "lgpi_four", key: "four", name: "Four weeks", kind: "subscription", regular_cents: 8401, interval: { unit: "week", count: 4 } },
    { id: "lgpi_guide", key: "guide", name: "Guide", kind: "one_time", regular_cents: 500, interval: { unit: "once", count: 1 } },
  ],
  price_lists: [
    { id: "lgpr_timed", key: "timed", name: "Timed", kind: "extra",
      items: [{ product: "week", price_cents: 701 }, { product: "four", price_cents: 4203 }] },
    { id: "lgpr_exit", key: "exit", name: "Exit", kind: "extra",
      items: [{ product: "week", price_cents: 351 }, { product: "four", price_cents: 2102 }] },
  ],
};

class PageElement extends MiniNode {
  get dataset() {
    const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    return new Proxy<Record<string, string>>({}, {
      get: (_, key: string) => this.getAttribute(attr(key)) ?? undefined,
      set: (_, key: string, value: string) => { this.setAttribute(attr(key), value); return true; },
    });
  }
  get isConnected() { return !!this.closest("body"); }
}

type Look = ReturnType<typeof projectCheckout>["props"]["summary_look"];
async function checkout(look?: Look, { reduced = false, summary = true, addon = false } = {}) {
  const document = miniDocument('<html><head></head><body><section data-lg-section data-lg-index="0">' +
    '<div data-lg-dyn="Checkout" data-lg-dyn-id="picker"></div></section></body></html>');
  document.readyState = "loading";
  for (const el of document.root.all()) Object.setPrototypeOf(el, PageElement.prototype);
  document.createElement = tag => new PageElement(tag);
  const part = { type: "Checkout", dyn_id: "picker", question_id: "picker", ...projectCheckout({ type: "Checkout", props: {
    source: { offer: offerId }, mode: addon ? "one_tap" : "buy", plans_look: "cards",
    plan_cards_look: { price_look: "big_digits_small_cents" }, price_shown: "per_day",
    show: { plans: true, summary, payment: false, guarantee: false }, timed_list: { timer: timer.id, list: "timed" },
    ...(look && { summary_look: look }),
  } }) };
  const section = { section_public_id: timer.start, components: [part] };
  const storage = new Map<string, string>();
  const session = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k) };
  const events = new EventTarget();
  const fetch = vi.fn(async (path: string) => {
    if (path === "/lg/dyn/l8/offer") return Response.json({ ...offer, products: offer.products.map(plan => ({ ...plan, addon })) });
    throw new Error("Unexpected checkout request " + path);
  });
  const sandbox = createContext({ ...miniWindow(), document, fetch: withPriceReads(fetch, offer), crypto, URL, URLSearchParams, Date, setInterval, clearInterval, setTimeout, clearTimeout,
    CustomEvent, CSS: { escape: String }, Element: PageElement, HTMLElement: PageElement, Node: { TEXT_NODE: 3 },
    location: new URL("https://fixture.invalid/lg/plans"), sessionStorage: session, localStorage: session,
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    matchMedia: (query: string) => ({ matches: reduced && query === "(prefers-reduced-motion: reduce)" }),
    addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
    console: { warn: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
  });
  sandbox.window = sandbox;
  const runtime = runInContext(built.engine.js + "\nwindow.__LG_DYN__", sandbox);
  for (const name of ["l1", "l1-calc", "l9-guards", "l9-payment", "l9", "l9-onetap"]) runInContext(built.packs[name]!.js, sandbox);
  const el = document.querySelector("section");
  runtime.c("boot", { config: { sections: [section], quote_id: "walk", variant_label: "A", dyn: { quote: { variables: { timers: [timer] } } } },
    sectionEl: () => el, current: () => 0, answers: () => ({}) });
  await flush();
  onTestFinished(() => expect(fetch.mock.calls.map(([path]) => path)).toEqual(["/lg/dyn/l8/offer"]));
  const amount = (key: string, selector = "[data-l9-price]") => document.querySelector(`[data-l9-plan="${key}"] ` + selector)!;
  return {
    amount, summary: () => document.querySelector("[data-l9-total] [data-l9-amount]")?.textContent,
    prices: () => [amount("week").textContent, amount("four").textContent, amount("guide").textContent],
    expire: async () => { vi.advanceTimersByTime(timer.seconds * 1000); await flush(); },
    claim: async () => { runtime.actions.apply_price_list({ list: "exit" }); await flush(); },
    redraw: () => runtime.c("screenEnter", 0, section, el),
  };
}

it("counts each changed card and its per-day price from its own previous amount across redraws", async () => {
  const page = await checkout({ total_changes: "count_new_price" });
  const old = ["$7.01", "$42.03", "$5.00"];
  expect(page.prices()).toEqual(old);
  await page.expire();
  expect(page.prices()).toEqual(old);
  vi.advanceTimersByTime(192);
  const middle = page.prices();
  expect(middle[0]).toBe(page.summary());
  for (const [key, from, to, days] of [["week", 701, 1401, 7], ["four", 4203, 8401, 28]] as const) {
    const price = page.amount(key), unit = page.amount(key, "[data-l9-unit] b");
    const cents = Math.round(Number(price.textContent.slice(1)) * 100);
    expect(cents).toBeGreaterThan(from);
    expect(cents).toBeLessThan(to);
    expect(unit.textContent).toBe("$" + (cents / (100 * days)).toFixed(2));
    for (const el of [price, unit]) expect(el.querySelector(".l9-cents")?.textContent).toBe(el.textContent.slice(-3));
  }
  page.redraw();
  expect(page.prices()).toEqual(middle);
  vi.advanceTimersByTime(448);
  expect(page.prices()).toEqual(["$14.01", "$84.01", "$5.00"]);
  expect(page.amount("four", "[data-l9-unit] b").textContent).toBe("$3.00");
  expect(page.amount("week").querySelector(".l9-cents")?.textContent).toBe(".01");
});

it("counts a claimed exit price down when only the exit count is on", async () => {
  const page = await checkout({ new_price: "count_down_old_price" });
  await page.claim();
  expect(page.prices()).toEqual(["$7.01", "$42.03", "$5.00"]);
  vi.advanceTimersByTime(224);
  const middle = page.amount("week").textContent;
  expect(middle).toBe(page.summary());
  expect(Number(middle.slice(1))).toBeGreaterThan(3.51);
  expect(Number(middle.slice(1))).toBeLessThan(7.01);
  expect(page.amount("week", "[data-l9-crossed]").textContent).toBe("$14.01");
  vi.advanceTimersByTime(416);
  expect(page.prices()).toEqual(["$3.51", "$21.02", "$5.00"]);
});

it.each([false, true])("counts plan cards without a summary (add-on %s)", async addon => {
  const page = await checkout({ total_changes: "count_new_price" }, { summary: false, addon });
  expect(page.summary()).toBeUndefined();
  await page.expire();
  expect(page.amount("week").textContent).toBe("$7.01");
  vi.advanceTimersByTime(192);
  const middle = Number(page.amount("week").textContent.slice(1));
  expect(middle).toBeGreaterThan(7.01);
  expect(middle).toBeLessThan(14.01);
  vi.advanceTimersByTime(448);
  expect(page.amount("week").textContent).toBe("$14.01");
});

it.each([
  [undefined, false], [{ total_changes: "jump" }, false], [{ new_price: "count_down_old_price" }, false],
  [{ total_changes: "count_new_price" }, true],
] as const)("shows a timer price immediately for %j with reduced motion %s", async (look, reduced) => {
  const page = await checkout(look, { reduced });
  await page.expire();
  expect(page.prices()).toEqual(["$14.01", "$84.01", "$5.00"]);
  expect(page.amount("week", "[data-l9-unit] b").textContent).toBe("$2.00");
});

it("honours Show at once for an exit even when ordinary price changes count", async () => {
  const page = await checkout({ total_changes: "count_new_price", new_price: "at_once" });
  await page.claim();
  expect(page.prices()).toEqual(["$3.51", "$21.02", "$5.00"]);
});
