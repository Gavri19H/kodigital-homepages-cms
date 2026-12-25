import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { buildSync } from "esbuild";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PaymentHost } from "../src/public/leadgen/dynamic/client/hooks";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import { todayPrice, type OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { dynComponents, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { parseSnapshot, storageKeyForAttempt } from "../src/public/leadgen/runtime/state";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

// Compile guards from source in memory so each tab's VM uses the code under test.
const guardPack = buildSync({
  entryPoints: [fileURLToPath(new URL("../src/public/leadgen/dynamic/l9/client/pack-guards.ts", import.meta.url))],
  bundle: true, format: "iife", target: "es2019", write: false,
}).outputFiles[0]!.text;

const now = Date.UTC(2026, 11, 7, 12);
const day = 86_400_000;
const quote = "lgq_purchase_memory";
const field = "dyn:l9:has_purchased";
// L10's api/src/public/leadgen/dynamic/l10/client/stripe.ts:258-266 builds this PaymentSuccessExtra
// callback from the finalized invoice. api/test/dyn-l10-client-stripe.test.ts:28-31,349-353 supplies these values.
const stripePlanReceipt = {
  transactionId: "sub_walking", amount: 1175 / 100, currency: "usd", provider: "stripe",
  planName: "Walking club", planType: "4_week", firstPurchase: "first", paymentMethod: "card",
  cardFunding: "credit", predictedValue: 42.5, contentName: "plan_4_week",
} as const;
const receipt = { transactionId: "tx_plan", amount: 11.69, currency: "usd", provider: "stripe" } as const;
const yen = (amount: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "JPY" }).format(amount);
const offer: OfferAnswer = {
  offer: { id: "lgpo_plan", name: "Membership", mode: "test", provider: "stripe", wallets: { apple_pay: false, google_pay: false } },
  products: [
    { id: "lgpi_plan", key: "plan", name: "4-Week", kind: "subscription", addon: false, regular_cents: 2999, interval: { unit: "week", count: 4 } },
    { id: "lgpi_guide", key: "guide", name: "Guide", kind: "one_time", addon: true, regular_cents: 499, interval: { unit: "once", count: 1 } },
  ],
  currency: { code: "USD", display: "JPY", rate: 155, decimals: 0 },
  price_lists: [{ id: "lgpr_sale", key: "sale", name: "Winter", kind: "sale", label: "SAVE {%}", items: [{ product: "plan", price_cents: 1169 }] }],
  applied: { sale: "sale" }, arm: "fixed", ticket: "fixture-ticket",
};

function storage() {
  const data = new Map<string, string>();
  return {
    data, get length() { return data.size; }, key: (i: number) => Array.from(data.keys())[i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

class Element extends MiniNode {
  readonly dataset = new Proxy<Record<string, string>>({}, {
    set: (values, key: string, value: string) => {
      values[key] = value;
      this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
      return true;
    },
  });
  lgShow?: (shown: boolean) => void;
  onclick?: () => void;
  get isConnected(): boolean { return this.closest("body") !== null; }
}

type Facts = Record<string, unknown>;
type Callbacks = Parameters<PaymentHost["mount"]>[2];
type Runtime = {
  c(hook: string, ...args: unknown[]): unknown;
  emit(moment: string, facts: Facts): void;
  actions: Record<string, (value: Facts) => void>;
  payment?: { mount(el: Element, req: Facts, cb: Callbacks): void };
};
type TabOptions = {
  local?: ReturnType<typeof storage>; session?: ReturnType<typeof storage>; days?: number;
  quoteId?: string; version?: number; answer?: OfferAnswer; addonAnswer?: OfferAnswer; auction?: string;
};

// Run the registered visitor packs per tab. Only localStorage is shared across
// tabs. L12 itself mirrors the engine snapshot and restores its section index.
async function openTab({ local = storage(), session = storage(), days, quoteId = quote, version = 1, answer = offer, addonAnswer = answer, auction }: TabOptions = {}) {
  vi.resetModules();
  const document = miniDocument('<html><head></head><body><script id="lg-config"></script></body></html>');
  document.createElement = tag => new Element(tag);
  const location = new URL("https://example.invalid/");
  const page = Object.assign(new EventTarget(), { location, crypto, __LG_DYN__: undefined as Runtime | undefined, [DYN_READY_GLOBAL]: {} as Facts });
  vi.stubGlobal("window", page);
  vi.stubGlobal("CSS", { escape: String });
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  const runtime = page.__LG_DYN__!;
  runtime.emit = (moment, detail) => { page.dispatchEvent(new CustomEvent(moment, { detail })); };
  const mount = vi.fn((el: Element, req: Facts, cb: Callbacks) => ({ el, req, cb }));
  runtime.payment = { mount };
  const elements: Element[] = [];
  const sections = ["intro", "buy", "schedule", "one_tap", "finish"].map((name, index) => {
    const section = new Element("section");
    section.setAttribute("data-lg-section", "");
    section.dataset.lgIndex = String(index);
    document.body!.appendChild(section);
    elements.push(section);
    const components = [];
    if (name === "buy" || name === "one_tap") {
      const host = new Element("div");
      host.setAttribute("data-lg-dyn-id", name);
      host.dataset.lgDyn = "Checkout";
      host.dataset.lgDynId = name;
      section.appendChild(host);
      components.push({ type: "Checkout", question_id: name, dyn_id: name, props: {
        source: auction && name === "buy" ? { auction } : { offer: (name === "buy" ? answer : addonAnswer).offer.id }, mode: name, plans_look: "cards",
        price_shown: "total", show: { plans: true, summary: true, payment: true, guarantee: false },
      } });
    }
    return { section_public_id: name, section_index: index, components };
  });
  const tuple = { funnel_variant_id: "lgn_a", content_version: version, section_order_hash: "intro-buy-schedule-addon-finish" };
  const config = { ...tuple, quote_id: quoteId, variant_label: "A", sections, dyn: { quote: { flow: { v: 1, remember: days === undefined ? undefined : { days } } } } };
  document.getElementById("lg-config")!.textContent = JSON.stringify(config);
  let supply!: () => void;
  const supplied = new Promise<void>(resolve => { supply = resolve; });
  const context = {
    window: page, document, location, URL, URLSearchParams, crypto, CustomEvent, Date, setTimeout, clearTimeout,
    localStorage: local, sessionStorage: session, dispatchEvent: page.dispatchEvent.bind(page),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    fetch: async (_path: string, init: { body: string }) => {
      await supplied;
      return Response.json(JSON.parse(init.body).source.offer === answer.offer.id ? answer : addonAnswer);
    },
  };
  registerDynamicLanes([l9]);
  const packs = dynComponents().find(comp => comp.type === "Checkout")!.packs.filter(name => name.startsWith("l9"));
  for (const name of ["l12", ...packs]) runInNewContext(name === "l9-guards" ? guardPack : LG_DYN_PACKS[name]!.js, context);
  let current = parseSnapshot(session.getItem(storageKeyForAttempt("lgd_restore")))?.section_index ?? 1;
  function persist() {
    session.setItem(storageKeyForAttempt("visit"), JSON.stringify({
      v: 1, tuple, section_index: current, answers: {}, back_stack: [], saved_at: Date.now(),
    }));
  }
  function goTo(index: number) {
    const previous = elements[current]!;
    current = index;
    previous.lgShow!(false);
    previous.hidden = true;
    elements[index]!.lgShow!(true);
    elements[index]!.hidden = false;
    persist();
  }
  elements.forEach((el, index) => { el.hidden = index !== current; });
  persist();
  runtime.c("boot", { config, answers: () => ({}), sectionEl: (index: number) => elements[index],
    current: () => current, goTo, next: () => goTo(current + 1) });
  return {
    page, local, session, runtime, goTo, elements, current: () => current, ready: () => page[DYN_READY_GLOBAL],
    offerLoaded: async () => { supply(); await new Promise<void>(resolve => setImmediate(resolve)); },
    mount, lastMount: () => mount.mock.results.at(-1)!.value,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(now);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("restores the receipt and the visited path above the paywall before rules run in a new tab", async () => {
  const first = await openTab({ days: 7 });
  await first.offerLoaded();
  first.lastMount().cb.success(receipt);
  first.goTo(3);
  first.page.dispatchEvent(new Event("pagehide"));
  const next = await openTab({ days: 7, local: first.local });
  expect(next.current()).toBe(3);
  expect(next.runtime.c("ruleValue", field)).toBe("yes");
  expect(next.ready()).toMatchObject({ "ready:has_purchased": true, "ready:charged_amount": 11.69,
    "ready:charged_currency": "USD", "ready:currency": "JPY" });
  expect(next.runtime.c("back")).toBe(true);
  expect(next.current()).toBe(2);
  expect(next.runtime.c("back")).toBe(true);
  expect(next.current()).toBe(2);
  await next.offerLoaded();
});

it("expires remembered progress at its configured boundary and keeps the paid marker", async () => {
  const first = await openTab({ days: 2 });
  await first.offerLoaded();
  first.lastMount().cb.success(receipt);
  vi.advanceTimersByTime(0);
  vi.setSystemTime(now + day);
  first.runtime.c("answer", "goal", "walk");
  vi.advanceTimersByTime(0);
  const end = JSON.parse(first.local.getItem("lgd:p:" + quote)!).exp;
  expect(end).toBe(now + 3 * day);
  const beforeExpiry = storage();
  for (const [key, value] of first.local.data) beforeExpiry.setItem(key, value);
  vi.setSystemTime(end - 1);
  const live = await openTab({ days: 2, local: beforeExpiry });
  expect(live.runtime.c("ruleValue", field)).toBe("yes");
  await live.offerLoaded();
  vi.setSystemTime(end);
  const expired = await openTab({ days: 2, local: first.local });
  expect(expired.runtime.c("ruleValue", field)).toBe("yes");
  expect(expired.ready()["ready:transaction_id"]).toBeUndefined();
  expect(expired.runtime.c("back")).toBeUndefined();
  await expired.offerLoaded();
});

it("keeps a second tab's add-on receipt when the older tab saves its progress", async () => {
  const first = await openTab({ days: 7 });
  await first.offerLoaded();
  first.lastMount().cb.success(receipt);
  first.page.dispatchEvent(new Event("pagehide"));
  const second = await openTab({ days: 7, local: first.local });
  await second.offerLoaded();
  second.goTo(3);
  (second.elements[3]!.querySelector("[data-l9-add]") as Element).onclick!();
  second.lastMount().cb.success({ ...receipt, transactionId: "tx_guide", amount: 4.99 });
  const memoryKey = "lgd:p:" + quote + ":purchase";
  const remembered = JSON.parse(first.local.getItem(memoryKey)!);
  expect(remembered.v.purchase.currency).toBe("USD");
  // An older tab could have written its receipt with the original provider casing.
  remembered.v.purchase.currency = "usd";
  first.local.setItem(memoryKey, JSON.stringify(remembered));
  first.goTo(3);
  first.page.dispatchEvent(new Event("pagehide"));
  expect(JSON.parse(first.local.getItem(memoryKey)!).v.purchase.currency).toBe("USD");
  const reopened = await openTab({ days: 7, local: first.local });
  expect(reopened.ready()).toMatchObject({ "ready:transaction_id": receipt.transactionId, "ready:charged_amount": receipt.amount,
    "ready:charged_currency": "USD", "ready:addon_name": "Guide", "ready:addon_amount": 4.99 });
  expect(reopened.runtime.c("back")).toBe(true);
  expect(reopened.current()).toBe(2);
  await reopened.offerLoaded();
});

it("scopes the remembered floor to the quote and the progress content version", async () => {
  const first = await openTab({ days: 7 });
  await first.offerLoaded();
  first.lastMount().cb.success(receipt);
  first.page.dispatchEvent(new Event("pagehide"));
  for (const changed of [{ quoteId: "lgq_other" }, { version: 2 }]) {
    const other = await openTab({ days: 7, local: first.local, ...changed });
    expect(other.runtime.c("ruleValue", field)).toBe("quoteId" in changed ? "no" : "yes");
    expect(other.ready()["ready:transaction_id"]).toBeUndefined();
    expect(other.runtime.c("back")).toBeUndefined();
    await other.offerLoaded();
  }
});

it("recovers from a damaged local purchase without losing the next receipt", async () => {
  const local = storage();
  local.setItem("lgd:p:" + quote + ":purchase", JSON.stringify({ exp: now + day, v: {
    section_order_hash: "intro-buy-schedule-addon-finish", content_version: 1,
    purchase: { ...receipt, transactionIds: 1, history: [] },
  } }));
  const tab = await openTab({ days: 7, local });
  expect(tab.runtime.c("ruleValue", field)).toBe("no");
  await tab.offerLoaded();
  tab.lastMount().cb.success(receipt);
  expect(tab.ready()["ready:transaction_id"]).toBe(receipt.transactionId);
});

it("blocks a repeat primary checkout across tabs with remember off and leaves add-ons available", async () => {
  const first = await openTab();
  await first.offerLoaded();
  expect(first.runtime.c("beforeNext", first.current())).toBe(false);
  first.lastMount().cb.success(receipt);
  expect(first.session.getItem("lg_dyn_l9_purchase:" + quote)).toContain(receipt.transactionId);
  expect([...first.local.data.values()].join("")).not.toContain(receipt.transactionId);
  const fresh = await openTab({ local: first.local });
  expect(fresh.runtime.c("ruleValue", field)).toBe("yes");
  expect(fresh.ready()["ready:has_purchased"]).toBe(true);
  expect(fresh.ready()["ready:transaction_id"]).toBeUndefined();
  await fresh.offerLoaded();
  expect(fresh.mount).not.toHaveBeenCalled();
  expect(fresh.elements[fresh.current()]!.querySelector("[data-l9-gate]")).toBeNull();
  const mayContinue = fresh.runtime.c("beforeNext", fresh.current());
  expect(mayContinue).not.toBe(false);
  if (mayContinue !== false) fresh.goTo(fresh.current() + 1);
  expect(fresh.current()).toBe(2);
  fresh.goTo(3);
  (fresh.elements[3]!.querySelector("[data-l9-add]") as Element).onclick!();
  expect(fresh.lastMount().req.mode).toBe("one_tap");
  const remembered = await openTab({ days: 7 });
  await remembered.offerLoaded();
  remembered.lastMount().cb.success(receipt);
  const off = await openTab({ local: remembered.local });
  expect(off.runtime.c("ruleValue", field)).toBe("yes");
  expect(off.ready()["ready:transaction_id"]).toBeUndefined();
  await off.offerLoaded();
});

it.each([undefined, "lga_walk"])("records a verified primary returned in a new tab before its offer loads, only for the matching quote and checkout (auction %s)", async auction => {
  const original = await openTab({ auction });
  await original.offerLoaded();
  const checkoutSource = original.lastMount().req.checkoutSource;
  expect(checkoutSource).toBe(auction ?? offer.offer.id);
  const next = await openTab({ auction });
  const returned = { ...receipt, mode: "buy", quote, sectionIndex: 1, offerId: offer.offer.id, planId: offer.products[0]!.id, checkoutSource };
  for (const mismatch of [{ quote: "lgq_other" }, { sectionIndex: 0 }, { sectionIndex: 3 }, { checkoutSource: "another-source" },
    ...(auction ? [] : [{ offerId: "lgpo_other" }])]) {
    next.runtime.actions.purchase_returned!({ ...returned, ...mismatch });
    expect(next.runtime.c("ruleValue", field)).toBe("no");
  }
  next.runtime.actions.purchase_returned!(returned);
  expect(next.ready()).toMatchObject({ "ready:has_purchased": true, "ready:transaction_id": receipt.transactionId });
  await next.offerLoaded();
  const reopened = await openTab({ local: next.local, auction });
  expect(reopened.runtime.c("ruleValue", field)).toBe("yes");
  await reopened.offerLoaded();
  expect(reopened.mount).not.toHaveBeenCalled();
});

it("restores only the paid marker for a legacy primary confirmed in this quote with an unknown auction arm", async () => {
  const tab = await openTab({ auction: "lga_walk" });
  tab.runtime.actions.purchase_returned!({ ...receipt, mode: "buy", quote, sectionIndex: 1, offerId: offer.offer.id, planId: offer.products[0]!.id });
  expect(tab.ready()["ready:has_purchased"]).toBe(true);
  expect(tab.ready()["ready:transaction_id"]).toBeUndefined();
  expect(tab.current()).toBe(1);
  await tab.offerLoaded();
  expect(tab.mount).not.toHaveBeenCalled();
});

it("allows a same-tab receipt to be redelivered without authorizing a new charge", async () => {
  const first = await openTab();
  await first.offerLoaded();
  first.lastMount().cb.success(receipt);
  const reload = await openTab({ local: first.local, session: first.session });
  await reload.offerLoaded();
  expect(reload.lastMount().req.receiptOnly).toBe(true);
  reload.lastMount().cb.success({ ...receipt, transactionId: "unexpected" });
  expect(reload.ready()["ready:transaction_id"]).toBe(receipt.transactionId);
});

it.each([
  [1, ["tx_primary", "tx_guide"], true],
  [3, ["tx_other_guide", "tx_guide"], false],
  [1, ["tx_guide"], false],
] as const)("migrates a legacy add-on receipt at section %i with history %j only with evidence of a prior primary", async (sectionIndex, transactionIds, expected) => {
  const session = storage();
  session.setItem("lg_dyn_l9_purchase:" + quote, JSON.stringify({
    ...receipt, transactionId: "tx_guide", planKey: "guide", mode: "one_tap", sectionIndex, transactionIds,
    history: [], selection: { plan_key: "plan" },
  }));
  const old = await openTab({ session });
  await old.offerLoaded();
  expect(old.ready()["ready:addon_amount"]).toBe(receipt.amount);
  expect(old.ready()["ready:transaction_id"]).toBeUndefined();
  expect(old.ready()["ready:charged_amount"]).toBeUndefined();
  expect(old.ready()["ready:charged_currency"]).toBeUndefined();
  const next = await openTab({ local: old.local });
  expect(next.ready()["ready:has_purchased"]).toBe(expected);
  await next.offerLoaded();
  expect(next.mount).toHaveBeenCalledTimes(expected ? 0 : 1);
});

it("leaves the display currency unknown for a legacy receipt until the offer supplies it", async () => {
  const session = storage();
  session.setItem("lg_dyn_l9_purchase:" + quote, JSON.stringify({ ...receipt, planKey: "plan" }));
  const tab = await openTab({ session });
  expect(tab.ready()).toMatchObject({ "ready:charged_currency": "USD", "ready:charged_amount": 11.69 });
  expect(tab.ready()["ready:currency"]).toBeUndefined();
  await tab.offerLoaded();
  expect(tab.ready()).toMatchObject({ "ready:currency": "JPY", "ready:price": 1812, "ready:charged_currency": "USD" });
  const reopened = await openTab({ local: tab.local });
  expect(reopened.runtime.c("ruleValue", field)).toBe("yes");
  await reopened.offerLoaded();
  expect(reopened.mount).not.toHaveBeenCalled();
});

it.each([stripePlanReceipt.predictedValue, 0])("keeps the L10 Stripe receipt after the add-on with prediction %s", async predictedValue => {
  const tab = await openTab();
  await tab.offerLoaded();
  expect(tab.ready()).toMatchObject({ "ready:price": 1812, "ready:currency": "JPY", "ready:charged_currency": "USD" });
  const result = { ...stripePlanReceipt, predictedValue };
  tab.lastMount().cb.success(result);
  expect(JSON.parse(tab.session.getItem("lg_dyn_l9_purchase:" + quote)!)).toMatchObject({ currency: "USD", transactionId: result.transactionId });
  tab.goTo(3);
  expect(tab.ready()).toMatchObject({ "ready:price": 1812, "ready:regular_price": 4648, "ready:currency": "JPY",
    "ready:charged_amount": 11.75, "ready:charged_currency": "USD", "ready:predicted_value": predictedValue, "ready:addon_amount": 4.99 });
  (tab.elements[3]!.querySelector("[data-l9-add]") as Element).onclick!();
  tab.lastMount().cb.success({ ...receipt, transactionId: "tx_addon", amount: 4.99 });
  expect(tab.ready()).toMatchObject({ "ready:transaction_id": result.transactionId, "ready:charged_amount": result.amount,
    "ready:charged_currency": "USD", "ready:addon_name": "Guide", "ready:addon_amount": 4.99,
    "ready:predicted_value": 4.99, "ready:currency": "JPY" });
});

it.each([false, true])("keeps the main charge currency when an add-on in another currency settles (redirect %s)", async redirect => {
  const addonAnswer = { ...offer, offer: { ...offer.offer, id: "lgpo_euro" }, currency: { ...offer.currency, code: "EUR" } };
  const tab = await openTab({ addonAnswer });
  await tab.offerLoaded();
  tab.lastMount().cb.success(receipt);
  tab.goTo(3);
  expect(tab.ready()).toMatchObject({ "ready:charged_currency": "USD", "ready:charged_amount": 11.69 });
  expect(tab.ready()["ready:addon_amount"]).toBeUndefined();
  (tab.elements[3]!.querySelector("[data-l9-add]") as Element).onclick!();
  const addonReceipt = { ...receipt, transactionId: "tx_euro", currency: "eur", amount: 4.99 };
  const settled = redirect ? await openTab({ addonAnswer, local: tab.local, session: tab.session }) : tab;
  const purchases: Facts[] = [];
  settled.page.addEventListener("purchase", event => purchases.push((event as CustomEvent<Facts>).detail));
  if (redirect) {
    settled.runtime.actions.purchase_returned!({ ...addonReceipt, quote, mode: "one_tap", offerId: addonAnswer.offer.id, planId: offer.products[1]!.id });
    await settled.offerLoaded();
  } else {
    settled.lastMount().cb.success(addonReceipt);
  }
  expect(settled.ready()).toMatchObject({ "ready:transaction_id": receipt.transactionId, "ready:charged_currency": "USD",
    "ready:charged_amount": receipt.amount, "ready:addon_amount": addonReceipt.amount, "ready:addon_name": "Guide" });
  expect(purchases).toEqual([expect.objectContaining({ purchase_kind: "addon", transaction_id: addonReceipt.transactionId,
    currency: "EUR", amount: addonReceipt.amount })]);
});

it("updates mounted plans, summary, ready prices and the payment request at the sale deadline", async () => {
  const answer = structuredClone(offer);
  answer.price_lists[0]!.ends_at = new Date(now + 1000).toISOString();
  const tab = await openTab({ answer });
  await tab.offerLoaded();
  const buy = tab.elements[1]!;
  vi.advanceTimersByTime(999);
  expect(buy.querySelector("[data-l9-price]")?.textContent).toBe(yen(1812));
  expect(buy.querySelector("[data-l9-total]")?.textContent).toContain(yen(1812));
  expect(buy.querySelector("[data-l9-badge]")?.textContent).toBe("SAVE 61%");
  vi.advanceTimersByTime(1);
  expect(buy.querySelector("[data-l9-price]")?.textContent).toBe(yen(4648));
  expect(buy.querySelector("[data-l9-total]")?.textContent).toContain(yen(4648));
  expect(buy.querySelector("[data-l9-badge]")).toBeNull();
  expect(buy.querySelector("[data-l9-crossed]")).toBeNull();
  expect(tab.ready()["ready:price"]).toBe(4648);
  expect(tab.ready()["ready:price_in_sale"]).toBeUndefined();
  expect(tab.lastMount().req).toMatchObject({ amountCents: 2999, currency: "USD" });
  expect(tab.lastMount().req.priceListId).toBeUndefined();
});

it("remembers a provider confirmation for the sale-price form after the deadline replaces it", async () => {
  const answer = structuredClone(offer);
  answer.price_lists[0]!.ends_at = new Date(now + 1000).toISOString();
  const tab = await openTab({ days: 7, answer });
  await tab.offerLoaded();
  const submitted = tab.lastMount();
  vi.advanceTimersByTime(1000);
  expect(tab.elements[1]!.querySelector("[data-l9-total]")?.textContent).toContain(yen(4648));
  expect(submitted.el.isConnected).toBe(false);
  submitted.cb.success(receipt);
  expect(tab.ready()).toMatchObject({ "ready:has_purchased": true, "ready:charged_amount": 11.69,
    "ready:charged_currency": "USD", "ready:price": 4648 });
  tab.goTo(2);
  tab.page.dispatchEvent(new Event("pagehide"));
  const next = await openTab({ days: 7, local: tab.local });
  expect(next.runtime.c("ruleValue", field)).toBe("yes");
  expect(next.runtime.c("back")).toBe(true);
  expect(next.current()).toBe(2);
  await next.offerLoaded();
});

it("reprices a retry when a submitted charge is declined after the sale ends", async () => {
  const answer = structuredClone(offer);
  answer.price_lists[0]!.ends_at = new Date(now + 1000).toISOString();
  const tab = await openTab({ answer });
  await tab.offerLoaded();
  const submitted = tab.lastMount();
  submitted.el.fire("submit");
  vi.advanceTimersByTime(1000);
  submitted.cb.fail("Declined");
  await tab.offerLoaded();
  expect(tab.elements[1]!.querySelector("[data-l9-total]")?.textContent).toContain(yen(4648));
  expect(tab.lastMount().req).toMatchObject({ amountCents: 2999, currency: "USD" });
  expect(tab.lastMount().req.priceListId).toBeUndefined();
});

it("keeps a distant sale active across the browser's maximum timeout and redraws at its actual end", async () => {
  const maxDelay = 2_147_483_647;
  const timers = vi.spyOn(globalThis, "setTimeout");
  const answer = structuredClone(offer);
  answer.price_lists[0]!.ends_at = new Date(now + maxDelay + 1000).toISOString();
  const tab = await openTab({ answer });
  await tab.offerLoaded();
  expect(timers.mock.calls.every(([, delay]) => (delay ?? 0) <= maxDelay)).toBe(true);
  vi.advanceTimersByTime(maxDelay);
  expect(tab.elements[1]!.querySelector("[data-l9-badge]")?.textContent).toBe("SAVE 61%");
  vi.advanceTimersByTime(1000);
  await tab.offerLoaded();
  expect(tab.elements[1]!.querySelector("[data-l9-total]")?.textContent).toContain(yen(4648));
  expect(tab.lastMount().req.priceListId).toBeUndefined();
});

it("applies the remaining price rules when a cached sale has already ended", () => {
  const answer = structuredClone(offer);
  answer.price_lists[0]!.ends_at = new Date(now).toISOString();
  answer.products[0]!.first_cents = 0;
  expect(todayPrice(answer, "plan")).toMatchObject({ cents: 0, savingPct: 100 });
  answer.price_lists.push({ ...answer.price_lists[0]!, kind: "code", key: "member", items: [{ product: "plan", price_cents: 1500 }] });
  answer.applied.code = { code: "MEMBER", kind: "discount", list: "member" };
  // S0-0351: a code never raises what a buyer pays, also not a first payment of 0.
  expect(todayPrice(answer, "plan")).toMatchObject({ cents: 0, savingPct: 100 });
});
