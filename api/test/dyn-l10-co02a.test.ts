import { createHmac, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Hono } from "hono";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import * as registry from "../src/public/leadgen/dynamic/registry";
import { finalizeHandler } from "../src/public/leadgen/dynamic/l10/server/finalize";
import { buildSubscriptionParams } from "../src/public/leadgen/dynamic/l10/server/flows";
import { intentHandler } from "../src/public/leadgen/dynamic/l10/server/intent";
import { diffObjects, normalizeStripeSubscription } from "../src/public/leadgen/dynamic/l10/server/parity-diff";
import { resolvePlanFromOffer, type ResolvedPlan } from "../src/public/leadgen/dynamic/l10/server/plans";
import { createStripeApi, type StripeApi } from "../src/public/leadgen/dynamic/l10/server/stripe-api";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const referenceRoot = process.env.DYN_L10_REF;
const referenceClient = resolve(
  referenceRoot ?? "/Users/guyhaikov/a2z-workspaces/funnel-cms-plan/scout/funnel",
  "src/client/api.ts",
);
const hasReferenceClient = existsSync(referenceClient);

describe("CO-02-a field comparison", () => {
  it("compares every metadata key independently of insertion order", () => {
    const expected = { metadata: { origin: "movetogether-payment", plan_type: "4_week" } };
    expect(diffObjects(expected, { metadata: { plan_type: "4_week", origin: "movetogether-payment" } })).toEqual([]);
    expect(diffObjects(expected, { metadata: { origin: "movetogether-payment", extra: 0 } })).toStrictEqual([
      { path: "metadata.extra", expected: undefined, actual: 0 },
      { path: "metadata.plan_type", expected: "4_week", actual: undefined },
    ]);
  });

  it("keeps phase and item order, including missing array entries", () => {
    const phase = (...prices: string[]) => ({ items: prices.map(price => ({ price })) });
    const expected = { phases: [phase("intro"), phase("a", "b")] };
    expect(diffObjects(expected, { phases: [phase("intro"), phase("b", "a")] })).toEqual([
      { path: "phases[1].items[0].price", expected: "a", actual: "b" },
      { path: "phases[1].items[1].price", expected: "b", actual: "a" },
    ]);
    expect(diffObjects(expected, { phases: [phase("a", "b"), phase("intro")] }).map(diff => diff.path)).toEqual([
      "phases[0].items[0].price", "phases[0].items[1]", "phases[1].items[0].price", "phases[1].items[1]",
    ]);
  });

  it("ignores only matching paths and their children, including with a stateful regex", () => {
    const ignore = [/^metadata\.run_/, /^phases\[\d+\]\.start_date$/g];
    const value = (n: number) => ({ metadata: { run_ids: { sub: n }, plan_type: n }, phases: [{ start_date: n }, { start_date: n }] });
    expect(diffObjects(value(1), value(2), { ignore })).toEqual([{ path: "metadata.plan_type", expected: 1, actual: 2 }]);
  });

  const base = {
    items: { data: [{ price: { id: "price_regular" } }] }, discounts: [], schedule: null,
    payment_settings: { payment_method_options: null, save_default_payment_method: "on_subscription" },
    description: "Move Together - Four weeks subscription",
  };

  it("replaces run-owned IDs and timestamps while retaining labels, configured prices and amounts", () => {
    function readback(run: string, start: number) {
      const id = (prefix: string) => prefix + "_" + run;
      const coupon = { id: id("coupon"), amount_off: 500, currency: "usd", duration: "once" };
      return normalizeStripeSubscription({
        ...base, id: id("sub"), customer: id("cus"), schedule: { id: id("sub_sched"), phases: [] },
        latest_invoice: { id: id("in"), payments: { data: [{ payment: { payment_intent: id("pi") } }] },
          total_discount_amounts: [{ discount: { id: id("di"), source: { coupon } } }] },
        metadata: {
          plan_type: "4_week", is_first_time: "true", first_charge: "1000", regular_price: "1500",
          sub: id("sub"), customer: id("cus"), schedule: id("sub_sched"), invoice: id("in"), intent: id("pi"),
          coupon: coupon.id, created_at: String(start), utm_source: "sub_unrelated",
        },
      });
    }
    const actual = readback("one", 1800000000);
    expect(actual).toMatchObject({
      metadata: { sub: "<subscription>", customer: "<customer>", schedule: "<schedule>", invoice: "<invoice>",
        intent: "<payment_intent>", coupon: "<intro_coupon>", created_at: "<timestamp>", utm_source: "sub_unrelated" },
      items: [{ price: "price_regular" }], discounts: [{ coupon: { amount_off: 500, currency: "usd", duration: "once" } }],
    });
    expect(diffObjects(actual, readback("two", 1800999999))).toEqual([]);
  });

  it("preserves the redeemed catalog coupon ID and counts an invoice and subscription discount only once", () => {
    const coupon = { id: "walk_sale", amount_off: 250, currency: "usd", duration: "once" };
    const discount = { id: "di_redeemed", source: { coupon } };
    const sub = { ...base, metadata: { applied_coupon_id: coupon.id }, latest_invoice: { total_discount_amounts: [{ discount }] } };
    for (const discounts of [[], [discount]]) {
      expect(normalizeStripeSubscription({ ...sub, discounts }).discounts).toEqual([{ coupon: "walk_sale" }]);
    }
    expect(normalizeStripeSubscription({ ...sub, metadata: { applied_coupon_id: "wrong" } }).discounts)
      .toEqual([{ coupon: "walk_sale" }]);
  });

  it("reports missing or changed payment settings and requires evidence for a redeemed discount", () => {
    const sub = { ...base, metadata: {} };
    const expected = normalizeStripeSubscription(sub);
    expect(diffObjects(expected, normalizeStripeSubscription({ ...sub, payment_settings: null }))).toEqual([
      { path: "payment_settings", expected: { save_default_payment_method: "on_subscription" }, actual: null },
    ]);
    const settings = { ...base.payment_settings, save_default_payment_method: "off" };
    expect(diffObjects(expected, normalizeStripeSubscription({ ...sub, payment_settings: settings }))).toEqual([
      { path: "payment_settings.save_default_payment_method", expected: "on_subscription", actual: "off" },
    ]);
    const invoice = { total_discount_amounts: [{ discount: { id: "di_once", source: { coupon: "unexpanded" } } }] };
    expect(() => normalizeStripeSubscription({ ...sub, latest_invoice: invoice })).toThrow("expanded Stripe invoice discount coupon");
  });

  it("compares elapsed weeks, phase labels, renewal anchors and proration from the readback", () => {
    const start = 1800000000;
    const week = 7 * 86400;
    const sub = { ...base, metadata: {}, schedule: { phases: [
      { start_date: start, end_date: start + week, items: [{ price: "price_trial" }], metadata: { phase_type: "1_week_trial" },
        billing_cycle_anchor: null, proration_behavior: "create_prorations" },
      { start_date: start + week, end_date: start + 5 * week, items: [{ price: { id: "price_regular" } }],
        metadata: { phase_type: "4_week" }, billing_cycle_anchor: "phase_start", proration_behavior: "none" },
    ] } };
    const expected = normalizeStripeSubscription(sub);
    expect(expected.schedule?.phases.map(p => p.duration)).toEqual([
      { interval: "week", interval_count: 1 }, { interval: "week", interval_count: 4 },
    ]);
    const renewal = sub.schedule.phases[1]!;
    renewal.end_date += week;
    renewal.metadata.phase_type = "wrong";
    renewal.billing_cycle_anchor = "automatic";
    renewal.proration_behavior = "always_invoice";
    expect(diffObjects(expected, normalizeStripeSubscription(sub)).map(d => d.path)).toEqual([
      "schedule.phases[1].billing_cycle_anchor", "schedule.phases[1].duration.interval_count",
      "schedule.phases[1].metadata.phase_type", "schedule.phases[1].proration_behavior",
    ]);
  });

  it("uses the offer's separate higher intro price for branch C and its regular price for the four-week renewal", () => {
    const product = { id: "fourWeek", name: "Four weeks", regular_cents: 2500, provider_ref: "price_regular", first_cents: 3500 };
    const plan = resolvePlanFromOffer({ ...product, intro_provider_ref: "price_intro" }, "usd");
    const input = { plan, isFirstTime: true, userId: "", checkout: {}, static: {}, planType: "4_week" };
    expect(buildSubscriptionParams(input)).toMatchObject({ branch: "C", createParams: { items: [{ price: "price_intro" }] } });
    expect(plan.stripePriceId).toBe("price_regular");
    expect(() => buildSubscriptionParams({ ...input, plan: resolvePlanFromOffer(product, "usd") }))
      .toThrowError(expect.objectContaining({ code: "FLOW_INTRO_PRICE_REQUIRED" }));
    expect(buildSubscriptionParams({ ...input, isFirstTime: false })).toMatchObject({
      branch: "D", createParams: { items: [{ price: "price_regular" }] },
    });
  });

  it.skipIf(!hasReferenceClient)("compares an unconfigured offer against the source the live checkout sends by default", async () => {
    const price = { id: "price_week", unit_amount: 1200, currency: "usd", livemode: false };
    const plans = plansFor({ oneWeek: price, fourWeek: price, twelveWeek: price }, undefined);
    const offer = testOffer(plans);
    expect(offer.label_settings).not.toHaveProperty("funnel_source");
    expect(labels).not.toHaveProperty("funnel_source");
    const expected = await liveDefaultSource();
    expect(expected).toBe("join");
    const built = buildSubscriptionParams({ checkout: labels, isFirstTime: true, plan: plans.fourWeek,
      planType: "4_week", static: offer.label_settings, userId: "" });
    expect(built.createParams.metadata.funnel_source).toBe(expected);
  });
});

const quoteId = "lgq_co02a";
const offerId = "lgpo_co02a";
const sale = "co02a_sale";
const host = "co02a.example.test";
const walk = { origin: "movetogether-payment", appPlatform: "web_funnel",
  category: "primary", brand: "Move Together" };
const labels = {
  ab_variant: "control", utm_source: "co02a", utm_medium: "test", utm_campaign: "walk",
  utm_content: "offer", utm_term: "weekly", pricing_tier: "standard", card_funding: "credit",
};
type ProductKey = "oneWeek" | "fourWeek" | "twelveWeek";
type Case = { name: string; product: ProductKey; promotion?: "coupon" | "intro" };
const cases: Case[] = [
  { name: "1-week trial", product: "oneWeek" }, { name: "12-week", product: "twelveWeek" },
  { name: "4-week plain", product: "fourWeek" }, { name: "4-week with coupon", product: "fourWeek", promotion: "coupon" },
  { name: "4-week first-time intro", product: "fourWeek", promotion: "intro" },
];
type Price = { id: string; unit_amount: number; currency: string; livemode: boolean };
type Catalog = Record<ProductKey, Price> & { fourWeekIntro?: Price };
type Reference = {
  buildSubscriptionParams(input: {
    flow: "1wk" | "12wk" | "4wk"; plan: ResolvedPlan; fourWeekPlan: ResolvedPlan;
    isFirstTime: boolean; couponId?: string; checkoutMetadata: Record<string, string>; userId: string;
  }): ReturnType<typeof buildSubscriptionParams>;
  buildBranchBOneTimeCouponParams(plan: ResolvedPlan): { amount_off: number; currency: string; duration: "once" };
};

async function liveDefaultSource(): Promise<string> {
  const client = await import(/* @vite-ignore */ referenceClient);
  // Both live providers use workerCheckoutMetadata(), without a plan no LTV request is made.
  return (await client.buildPayproAttribution()).funnel_source;
}

async function loadCatalog(api: StripeApi): Promise<Catalog> {
  let ids: Record<string, unknown>;
  try {
    ids = JSON.parse(process.env.DYN_L10_TEST_PRICES ?? "{}");
    if (!ids || typeof ids !== "object") throw new Error();
  } catch {
    throw new Error("DYN_L10_TEST_PRICES must be a JSON object of Stripe test price IDs");
  }
  async function read(key: string) {
    const id = ids[key];
    if (typeof id !== "string" || !/^price_[A-Za-z0-9_]+$/u.test(id)) throw new Error("Missing test price ID for " + key);
    const price = await api.call<Price>({ method: "GET", path: "/v1/prices/" + encodeURIComponent(id) });
    if (price.id !== id || price.livemode !== false || !Number.isSafeInteger(price.unit_amount) || price.unit_amount <= 0) {
      throw new Error("Expected a positive test-mode unit amount for " + key);
    }
    return price;
  }
  const [oneWeek, fourWeek, twelveWeek, fourWeekIntro] = await Promise.all([
    read("oneWeek"), read("fourWeek"), read("twelveWeek"), ids.fourWeekIntro === undefined ? undefined : read("fourWeekIntro"),
  ]);
  if ([oneWeek, twelveWeek, fourWeekIntro].some(p => p && p.currency !== fourWeek.currency)) {
    throw new Error("The prices in a walk offer must share a currency");
  }
  return { oneWeek, fourWeek, twelveWeek, fourWeekIntro };
}

function plansFor(catalog: Catalog, intro: Price | undefined): Record<ProductKey, ResolvedPlan> {
  function plan(key: ProductKey, name: string, weeks: number): ResolvedPlan {
    const { id, unit_amount, currency } = catalog[key];
    return { planId: key, name, category: "", interval: "week", intervalCount: weeks, price: unit_amount, currency, stripePriceId: id };
  }
  return {
    oneWeek: plan("oneWeek", "One week", 1), twelveWeek: plan("twelveWeek", "Twelve weeks", 12),
    fourWeek: { ...plan("fourWeek", "Four weeks", 4), firstChargePrice: intro?.unit_amount, introStripePriceId: intro?.id },
  };
}

function testOffer(plans: Record<ProductKey, ResolvedPlan>, couponId?: string): registry.DynPaymentOffer {
  return {
    id: offerId, mode: "test", provider: "stripe", currency_display: plans.fourWeek.currency, label_settings: walk,
    payment_settings: { plan_source: "offer", identity: "email" },
    products: Object.values(plans).map(plan => ({
      id: plan.planId, name: plan.name, kind: "subscription", period: { unit: plan.interval, count: plan.intervalCount },
      regular_cents: plan.price, provider_ref: plan.stripePriceId, first_cents: plan.firstChargePrice,
      intro_provider_ref: plan.introStripePriceId, renews_into: plan.planId === "fourWeek" ? undefined : "fourWeek",
    })),
    price_lists: couponId ? [{ id: sale, name: "Walk sale", items: [{ product_id: "fourWeek", provider_ref: couponId }] }] : [],
  };
}

// The reference finalize.ts has no public phase builder. Its first phase lasts 1/12/4
// weeks. Clover materializes the unspecified last duration as one renewal billing period.
function referenceShape(ref: Reference, row: Case, plans: Record<ProductKey, ResolvedPlan>, attempt: string, source: string, couponId?: string) {
  const plan = plans[row.product];
  const fourWeek = plans.fourWeek;
  const flow = { oneWeek: "1wk", twelveWeek: "12wk", fourWeek: "4wk" } as const;
  const { createParams, branch } = ref.buildSubscriptionParams({
    flow: flow[row.product], plan, fourWeekPlan: fourWeek, couponId, isFirstTime: true, userId: "",
    checkoutMetadata: { ...labels, ...walk, site_host: host, funnel_source: source },
  });
  // Stripe unsets empty metadata values (email identity has no app userId).
  const metadata = Object.fromEntries(Object.entries(createParams.metadata).filter(([, v]) => v !== ""));
  metadata.pwAttemptId = attempt;
  let schedule = null;
  if (branch === "1wk" || branch === "12wk" || branch === "C") {
    const phase = { "1wk": "1_week_trial", "12wk": "12_week", C: "4_week_intro" }[branch];
    const weeks = { "1wk": 1, "12wk": 12, C: 4 }[branch];
    metadata.phase_type = phase; // Stripe applies the active phase's metadata to the subscription.
    schedule = { phases: [
      { items: createParams.items, duration: { interval: "week", interval_count: weeks },
        metadata: { phase_type: phase }, proration_behavior: "create_prorations" },
      { items: [{ price: fourWeek.stripePriceId }], duration: { interval: "week", interval_count: 4 },
        metadata: { phase_type: branch === "C" ? "4_week_renewal" : "4_week" }, billing_cycle_anchor: "phase_start", proration_behavior: "none" },
    ] };
  }
  let discounts: { coupon: unknown }[] = createParams.discounts ?? [];
  if (branch === "B") {
    const { amount_off, currency, duration } = ref.buildBranchBOneTimeCouponParams(plan);
    discounts = [{ coupon: { amount_off, currency, duration } }];
  }
  return { metadata, items: createParams.items, discounts, schedule, payment_settings: createParams.payment_settings,
    description: createParams.description };
}

const checkout = new Hono<{ Bindings: Env }>()
  .post("/lg/dyn/pay/stripe/intent", intentHandler)
  .post("/lg/dyn/pay/stripe/finalize", finalizeHandler);

function ticket(signing: string, visitor: string, withCoupon: boolean) {
  const claims = { q: quoteId, o: offerId, v: visitor, pl: withCoupon ? [sale] : [], t: true, exp: Math.floor(Date.now() / 1000) + 3600 };
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return payload + "." + createHmac("sha256", "dynfunnel-offer-ticket-v1:" + signing).update(payload).digest("base64url");
}

async function post<T>(env: Env, route: "intent" | "finalize", body: Record<string, unknown>): Promise<T> {
  const response = await checkout.request("https://" + host + "/lg/dyn/pay/stripe/" + route, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, quote_id: quoteId }),
  }, env);
  if (!response.ok) {
    const { error } = await response.json<{ error?: { code: string } }>();
    throw new Error("CMS " + route + " returned HTTP " + response.status + " (" + (error?.code ?? "unknown") + ")");
  }
  return response.json<T>();
}

// Observe successful creates at the HTTP boundary. A handler can fail after a Stripe
// write but before returning its ID. Forward every request and response unchanged.
function recordStripeCreates() {
  const resources = {
    customers: new Set<string>(), subscriptions: new Set<string>(), subscription_schedules: new Set<string>(), coupons: new Set<string>(),
  };
  const paths = new Map(Object.entries(resources).map(([name, ids]) => ["https://api.stripe.com/v1/" + name, ids] as const));
  const send = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const response = await send(input, init);
    const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
    const ids = paths.get(url);
    if (ids && init?.method === "POST" && response.ok) {
      const created = await response.clone().json<{ id: string; livemode: boolean }>();
      if (created.livemode !== false || !created.id) throw new Error("Expected a Stripe test-mode create receipt");
      ids.add(created.id);
    }
    return response;
  };
  return { resources, restore: () => { globalThis.fetch = send; } };
}

async function cleanUp(api: StripeApi, resources: ReturnType<typeof recordStripeCreates>["resources"], unfinished: Map<string, string>) {
  const failures: string[] = [];
  async function each(ids: Iterable<string>, operation: (id: string) => Promise<unknown>) {
    await Promise.all([...ids].map(async id => {
      try { await operation(id); } catch { failures.push(id); }
    }));
  }
  // Stripe may commit a create whose HTTP response was lost. Recover those IDs
  // by this case's unique email and attempt marker before canceling anything.
  await each(unfinished.keys(), async email => {
    const customers = await api.call<{ data: { id: string; email: string; livemode: boolean }[] }>({
      method: "GET", path: "/v1/customers", params: { email, limit: 100 },
    });
    for (const customer of customers.data) {
      if (customer.email !== email || customer.livemode !== false) throw new Error("Unexpected Stripe cleanup customer");
      resources.customers.add(customer.id);
      const subs = await api.call<{ data: { id: string; schedule: string | null; metadata: Record<string, string> }[] }>({
        method: "GET", path: "/v1/subscriptions", params: { customer: customer.id, status: "all", limit: 100 },
      });
      for (const sub of subs.data) {
        if (sub.metadata.pwAttemptId !== unfinished.get(email)) continue;
        resources.subscriptions.add(sub.id);
        if (sub.schedule) resources.subscription_schedules.add(sub.schedule);
      }
    }
  });
  await each(resources.subscription_schedules, id => api.call({
    method: "POST", path: "/v1/subscription_schedules/" + encodeURIComponent(id) + "/cancel",
    params: { prorate: false, invoice_now: false },
  }));
  await each(resources.subscriptions, async id => {
    // Canceling an active schedule also cancels its underlying subscription.
    const path = "/v1/subscriptions/" + encodeURIComponent(id);
    const { status } = await api.call<{ status: string }>({ method: "GET", path });
    if (status !== "canceled" && status !== "incomplete_expired") await api.call({ method: "DELETE", path });
  });
  await each(resources.customers, id => api.call({ method: "DELETE", path: "/v1/customers/" + encodeURIComponent(id) }));
  await each(resources.coupons, id => api.call({ method: "DELETE", path: "/v1/coupons/" + encodeURIComponent(id) }));
  if (failures.length) throw new Error("Stripe test cleanup failed for " + failures.join(", "));
}

describe.skipIf(!process.env.DYN_L10_STRIPE_TEST_KEY || !referenceRoot || !hasReferenceClient)("CO-02-a Stripe TEST vs payment worker", () => {
  let api: StripeApi;
  let reference: Reference;
  let catalog: Catalog;
  let db: SqliteDb | undefined;
  let env: Env;
  let capture: ReturnType<typeof recordStripeCreates> | undefined;
  const signing = randomUUID();
  const unfinished = new Map<string, string>();
  const reports: { name: string; status: string; diffs: ReturnType<typeof diffObjects> | null }[] = [];

  beforeAll(async () => {
    const key = process.env.DYN_L10_STRIPE_TEST_KEY ?? "";
    if (!/^(sk|rk)_test_/.test(key)) throw new Error("CO-02-a requires a Stripe TEST secret starting with sk_test_");
    reference = await import(/* @vite-ignore */ resolve(referenceRoot!, "payment-worker/src/flows.ts"));
    api = createStripeApi(key, {});
    catalog = await loadCatalog(api);
    db = createDb("0090");
    env = { ...sqliteEnv(db), LEADGEN_CONFIG_SIGNING_KEY: signing };
    await env.DB.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, ?)")
      .bind(quoteId, "CO-02-a", "quote_funnel", "[]").run();
    await vaultPut(env.DB, env, { kind: "product_offer", id: offerId }, "stripe_secret_key", key);
    capture = recordStripeCreates();
  }, 60_000);

  afterEach(() => { vi.restoreAllMocks(); });

  for (const row of cases) {
    const report = { name: row.name, status: "not run", diffs: null as ReturnType<typeof diffObjects> | null };
    reports.push(report);
    it(row.name, async ctx => {
      ctx.onTestFailed(() => {
        if (report.diffs === null) report.status = "failed while " + report.status;
      });
      const isIntro = row.promotion === "intro";
      const intro = isIntro ? catalog.fourWeekIntro : undefined;
      if (isIntro && !intro) {
        report.status = "skipped (fourWeekIntro unset)";
        return ctx.skip(report.status);
      }
      report.status = "validating case inputs";
      if (intro && intro.unit_amount === catalog.fourWeek.unit_amount) throw new Error("fourWeekIntro must differ from fourWeek");
      const withCoupon = row.promotion === "coupon";
      const couponId = withCoupon ? process.env.DYN_L10_TEST_COUPON : undefined;
      if (withCoupon && !couponId) throw new Error("DYN_L10_TEST_COUPON is required for the coupon case");
      const plans = plansFor(catalog, intro);
      const offer = testOffer(plans, couponId);
      vi.spyOn(registry, "dynProductOfferReader").mockReturnValue({ lane: "l8", read: async (_db, _env, id) => id === offer.id ? offer : null });
      const attempt = randomUUID();
      const email = "co02a-" + attempt + "@example.test"; // Each case is a first-time buyer.
      unfinished.set(email, attempt);
      report.status = "creating subscription";
      const intent = await post<{ type: string; subscriptionId: string; clientSecret: string; finalize_token: string }>(env, "intent", {
        offer_id: offer.id, product_id: row.product, variant_id: "co02a", attempt_id: attempt, email, labels,
        ticket: ticket(signing, attempt, withCoupon), ...(withCoupon ? { price_list_id: sale } : {}),
      });
      const paymentIntentId = /^(pi_[A-Za-z0-9_]+?)_secret_[A-Za-z0-9_]+$/u.exec(intent.clientSecret)?.[1];
      if (intent.type !== "payment" || !paymentIntentId) throw new Error("The case requires a payable first invoice and a PaymentIntent");
      report.status = "confirming payment";
      const confirmation = await api.call<{ status: string }>({
        method: "POST", path: "/v1/payment_intents/" + encodeURIComponent(paymentIntentId) + "/confirm",
        params: { payment_method: "pm_card_visa", return_url: "https://" + host + "/return" },
      });
      expect(confirmation.status).toBe("succeeded");
      const path = "/v1/subscriptions/" + encodeURIComponent(intent.subscriptionId);
      await vi.waitFor(async () => {
        const sub = await api.call<{ status: string }>({ method: "GET", path });
        expect(sub.status).toBe("active");
      }, { interval: 500, timeout: 20_000 });
      report.status = "finalizing subscription";
      await post(env, "finalize", { attempt_id: attempt, subscription_id: intent.subscriptionId, finalize_token: intent.finalize_token, email });
      unfinished.delete(email);

      report.status = "reading subscription, schedule and first invoice";
      const sub = await api.call<{ latest_invoice: string }>({
        method: "GET", path, params: { expand: ["schedule", "discounts.source.coupon"] },
      });
      const invoice = await api.call({
        method: "GET", path: "/v1/invoices/" + encodeURIComponent(sub.latest_invoice),
        params: { expand: ["total_discount_amounts.discount.source.coupon", "payments"] },
      });
      report.status = "comparing";
      const expected = referenceShape(reference, row, plans, attempt, await liveDefaultSource(), couponId);
      report.diffs = diffObjects(expected, normalizeStripeSubscription({ ...sub, latest_invoice: invoice }));
      report.status = report.diffs.length ? "different" : "matched";
      expect(report.diffs).toEqual([]);
    }, 120_000);
  }

  afterAll(async () => {
    capture?.restore();
    try {
      if (capture) await cleanUp(api, capture.resources, unfinished);
    } finally {
      db?.close();
      const output = process.env.DYN_L10_PROBE_OUT;
      if (output) {
        await mkdir(dirname(output), { recursive: true });
        await writeFile(output, JSON.stringify(reports, (_key, v) => v === undefined ? "<absent>" : v, 2) + "\n");
      }
    }
  }, 180_000);
});
