import { createHmac } from "node:crypto";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import * as registry from "../src/public/leadgen/dynamic/registry";
import { oneTapHandler } from "../src/public/leadgen/dynamic/l10/server/one-tap";
import { createAttempt, getAttempt, withVisitorLock, type PayAttempt } from "../src/public/leadgen/dynamic/l10/server/store";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const path = "/lg/dyn/pay/stripe/one-tap";
const app = new Hono<{ Bindings: Env }>().post(path, oneTapHandler);
const host = "classes.example.test";
const stripe = "https://processor.example.test";
const profile = "https://accounts.example.test/users/profile";
const signing = "one-tap-test-signing-key";
const publicKey = "fixture-publishable-same-tail";
const secretKey = "fixture-server-key";
const quote = "lgq_classes";
const quoteId = 52;
const previousId = "previous-purchase";
const attemptId = "addon-purchase";
const buyer = "learner@example.test";
const sourceOffer = "lgpo_previous";
const product = { id: "lgpi_book", name: "Workbook", kind: "one_time", regular_cents: 2700, first_cents: 999, provider_ref: "price_book" } as const;
const saved = { id: "sub_previous", customer: "cus_learner", default_payment_method: { id: "pm_used" } };
const getSaved = "GET " + stripe + "/v1/subscriptions/" + saved.id;
const createPI = "POST " + stripe + "/v1/payment_intents";
const createSub = "POST " + stripe + "/v1/subscriptions";
const listSubs = "GET " + stripe + "/v1/subscriptions";
const success = { status: "succeeded", transactionId: "pi_workbook", amountCents: product.regular_cents, currency: "EUR", amount: 27 };
const reserved = { previousAttemptId: previousId, analytics: { ab_variant: "unset", funnel_source: "classes", site_host: host } };
const baseAttempt = {
  attemptId: previousId, quoteId, offerId: "lgpo_classes", productId: "lgpi_course",
  provider: "stripe", mode: "test", kind: "plan", buyerKey: buyer, status: "succeeded", providerRef: saved.id,
} as const;

type Call = { route: string; url: URL; headers: Headers; form: URLSearchParams };
const calls: Call[] = [];
const routes = new Map<string, (call: Call) => Response | Promise<Response>>();
const offers = new Map<string, registry.DynPaymentOffer>();
let sqlite: SqliteDb;
let env: Env;
let offer: registry.DynPaymentOffer;

function reply(route: string, body: unknown, status = 200) {
  routes.set(route, () => Response.json(body, { status }));
}

function post(extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return app.request("https://" + host + path, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({
      quote_id: quote, offer_id: offer.id, product_id: product.id, attempt_id: attemptId, previous_attempt_id: previousId,
      email: "  Learner@Example.Test  ", ...extra,
    }),
  }, env);
}

function listTicket(ids: string[], exp = Math.floor(Date.now() / 1000) + 300, offerId = offer.id) {
  const claims = { o: offerId, q: quote, v: "learner", pl: ids, t: false, exp };
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return payload + "." + createHmac("sha256", "dynfunnel-offer-ticket-v1:" + signing).update(payload).digest("base64url");
}

async function seedPrevious(changes: Partial<PayAttempt> = {}) {
  const id = "previous-alternative";
  await createAttempt(env.DB, { ...baseAttempt, attemptId: id, ...changes });
  return id;
}

async function expectDenied(response: Response) {
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ error: { code: "ONE_TAP_NOT_ALLOWED", message: expect.any(String) } });
}

// S0-0379 (iii): the company names the price behind each ID, and what its coupon takes off. Here they agree with the offer.
function ownPrice(route: string) {
  const id = route.split("/").at(-1);
  const currency = offer.currency_display.toLowerCase();
  const product = offer.products.find(row => row.provider_ref === id);
  if (route.startsWith("GET " + stripe + "/v1/prices/") && product) return () => Response.json({ unit_amount: product.regular_cents, currency });
  const item = offer.price_lists.flatMap(list => list.items).find(row => row.provider_ref === id);
  const listed = item && offer.products.find(row => row.id === item.product_id);
  if (route.startsWith("GET " + stripe + "/v1/coupons/") && item && listed) return () => Response.json({ amount_off: listed.regular_cents - item.price_cents!, currency });
}

beforeEach(async () => {
  sqlite = createDb("0090");
  env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: signing, DYN_STRIPE_API_BASE: stripe };
  await env.DB.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, ?, ?)")
    .bind(quoteId, quote, "Classes", "quote_funnel", "[]").run();
  await createAttempt(env.DB, baseAttempt);
  offer = {
    id: baseAttempt.offerId, mode: "test", provider: "stripe", currency_display: "EUR", products: [{ ...product }],
    payment_settings: { plan_source: "offer", identity: "email" },
    price_lists: [{ id: "lgpr_sale", name: "Sale", items: [{ product_id: product.id, provider_ref: "coupon_sale", price_cents: 1200 }] }],
    label_settings: { brand: "Field School", origin: "movetogether-payment", funnel_source: "classes" },
  };
  const owner = { kind: "product_offer", id: offer.id } as const;
  await vaultPut(env.DB, env, owner, "stripe_secret_key", secretKey);
  await vaultPut(env.DB, env, owner, "stripe_publishable_key", publicKey);
  offers.clear();
  offers.set(offer.id, offer);
  vi.spyOn(registry, "dynProductOfferReader").mockReturnValue({ lane: "l8", read: async (_db, _env, id) => offers.get(id) ?? null });
  calls.length = 0;
  routes.clear();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (resource, init) => {
    const url = new URL(typeof resource === "string" || resource instanceof URL ? resource : resource.url);
    const route = (init?.method ?? "GET") + " " + url.origin + url.pathname;
    const call = { url, route, headers: new Headers(init?.headers), form: new URLSearchParams(String(init?.body ?? "")) };
    calls.push(call);
    const handler = routes.get(route) ?? ownPrice(route);
    if (!handler) throw new Error("Unexpected test request " + route);
    return handler(call);
  }));
  reply(getSaved, saved);
  reply(listSubs, { data: [], has_more: false });
  reply(createPI, { id: success.transactionId, status: "succeeded" });
  reply(createSub, { id: "sub_club", status: "active", latest_invoice: { amount_paid: 2100, currency: "eur" } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sqlite.close();
});

describe("one-tap charges", () => {
  it.each([
    ["jpy", 1850], ["krw", 1850], ["eur", 18.5], ["huf", 18.5], ["kwd", 1.85],
  ] as const)("returns the amount received in %s major units on charge and replay", async (currency, amount) => {
    offer.currency_display = currency.toUpperCase();
    reply(createPI, { id: success.transactionId, status: "succeeded", amount_received: 1850, currency });
    const expected = { ...success, amountCents: 1850, currency: currency.toUpperCase(), amount };
    expect(await (await post()).json()).toEqual(expected);
    expect(await (await post({ verify_only: true })).json()).toEqual(expected);
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ amountCents: 1850, currency: currency.toUpperCase() });
    expect(calls.map(call => call.route)).toEqual([getSaved, createPI]);
    expect(calls[1]!.form.get("amount")).toBe(String(product.regular_cents));
  });

  it("recovers the major-unit amount from a legacy KRW one-tap receipt without another charge", async () => {
    const legacy = { status: "succeeded", transactionId: "pi_saved", amountCents: 7300, currency: "krw" };
    await createAttempt(env.DB, { ...baseAttempt, attemptId, productId: product.id, kind: "addon",
      amountCents: legacy.amountCents, currency: legacy.currency, providerRef: legacy.transactionId, resultJson: JSON.stringify(legacy) });
    expect(await (await post({ verify_only: true })).json()).toEqual({ ...legacy, currency: "KRW", amount: 7300 });
    expect(calls).toHaveLength(0);
  });

  it("charges the saved method off session at the server price and stamps only the three PI labels", async () => {
    const response = await post({
      amount: 1, amountCents: 1, currency: "USD", customer: "cus_other", payment_method: "pm_other",
      labels: { ab_variant: "control", funnel_source: "forged", site_host: "elsewhere.test",
        planId: "plan", userId: "user", category: "primary", tiktok_event_id: "event", utm_source: "ignore" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual(success);
    expect(calls.map(call => call.route)).toEqual([getSaved, createPI]);
    const [lookup, charge] = calls;
    expect(lookup!.url.searchParams.getAll("expand[]")).toEqual(["default_payment_method"]);
    expect(charge!.headers.get("Authorization")).toBe("Bearer " + secretKey);
    expect(charge!.headers.get("Idempotency-Key")).toBe("cms-onetap-" + attemptId);
    expect(Object.fromEntries(charge!.form)).toEqual({
      amount: "2700", currency: "eur", customer: saved.customer, payment_method: saved.default_payment_method.id,
      off_session: "true", confirm: "true", description: "Field School - Workbook",
      "metadata[ab_variant]": "control", "metadata[funnel_source]": "classes", "metadata[site_host]": host,
    });
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({
      quoteId, buyerKey: buyer, kind: "addon", provider: "stripe", mode: "test", status: "succeeded",
      offerId: offer.id, productId: product.id, providerRef: success.transactionId,
      amountCents: 2700, currency: "EUR", resultJson: JSON.stringify(success),
    });
  });

  it("charges a non-renewing add-on using the product's signed list item", async () => {
    offer.products = [{ ...product, kind: "addon" }];
    offer.price_lists[0]!.items.unshift({ product_id: "another-item", provider_ref: "other-coupon", price_cents: 9 });
    const response = await post({ price_list_id: "lgpr_sale", ticket: listTicket(["lgpr_sale"]), amount: 42 });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...success, amountCents: 1200, amount: 12 });
    expect(calls[1]?.route).toBe(createPI);
    expect(calls[1]?.form.get("amount")).toBe("1200");
  });

  it.each([0, 999])("charges the first price shown by the signed L9 selection, including %i cents", async first => {
    offer.products = [{ ...product, first_cents: first }];
    const response = await post({ ticket: listTicket([]), amountCents: 1 });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...success, amountCents: first, amount: first / 100 });
    expect(calls[1]?.form.get("amount")).toBe(String(first));
  });

  it("uses the original PayPro selection's signed list on its configured Stripe fallback", async () => {
    const original = "lgpo_paypro";
    const originalProduct = "lgpi_pp_workbook";
    const originalList = "lgpr_pp_sale";
    offer.products = [{ ...product, app_plan_id: "workbook" }];
    offer.price_lists[0]!.key = "sale";
    offers.set(original, { ...offer, id: original, provider: "paypro", products: [
      { ...product, id: originalProduct, app_plan_id: "workbook" },
    ], payment_settings: { ...offer.payment_settings, fallback_offer_id: offer.id }, price_lists: [
      { id: originalList, name: "Sale", key: "sale", items: [{ product_id: originalProduct, price_cents: 1200, provider_ref: "pp_sale" }] },
    ] });
    const selection = { offer_id: original, product_id: originalProduct, price_list_id: originalList, use_fallback: true };
    expect((await post(selection)).status).toBe(403);
    const sourceList = offers.get(original)!.price_lists[0]!;
    const items = sourceList.items;
    sourceList.items = [];
    const signed = { ...selection, ticket: listTicket([originalList], undefined, original) };
    expect((await post(signed)).status).toBe(403);
    expect(calls).toHaveLength(0);
    sourceList.items = items;
    const charged = await post(signed);
    expect(charged.status).toBe(200);
    expect(await charged.json()).toEqual({ ...success, amountCents: 1200, amount: 12 });
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ offerId: offer.id, productId: product.id });
    expect(await (await post({ ...selection, verify_only: true })).json()).toEqual({ ...success, amountCents: 1200, amount: 12 });
    expect(calls.map(call => call.route)).toEqual([getSaved, createPI]);
  });

  describe("a lower first payment on a recurring one-tap", () => {
    const club = { id: "lgpi_club", name: "Club", kind: "addon", regular_cents: 1999, first_cents: 999, provider_ref: "price_club",
      app_plan_id: "club", period: { unit: "week", count: 4 } } as const;
    async function expectCharged(response: Response, amountOff: string) {
      expect(response.status).toBe(200);
      const coupon = calls.find(call => call.route === "POST " + stripe + "/v1/coupons");
      expect(coupon && Object.fromEntries(coupon.form)).toEqual({ amount_off: amountOff, currency: "eur", duration: "once", name: "First payment discount" });
      const sub = calls.find(call => call.route === createSub)!;
      expect(sub.form.get("items[0][price]")).toBe(offer.products[0]!.provider_ref);
      expect(sub.form.get("discounts[0][coupon]")).toBe("coupon_first");
    }
    beforeEach(() => reply("POST " + stripe + "/v1/coupons", { id: "coupon_first" }));

    it("charges the shown 9.99 of a 19.99 add-on on its own Stripe offer", async () => {
      offer.products = [{ ...club }];
      await expectCharged(await post({ product_id: club.id, ticket: listTicket([]) }), "1000");
    });

    // S0-0379 (iii): the page says 24.99, the price ID charges 29.99.
    const own = (first?: number) => {
      offer.products = [{ ...club, regular_cents: 2499, first_cents: first }];
      reply("GET " + stripe + "/v1/prices/price_club", { product: "prod_club", unit_amount: 2999, currency: "eur" });
    };
    const created = () => calls.filter(call => call.route === createSub);
    it("charges nothing on a price the page didn't say, and 29.99 once after the press on 29.99", async () => {
      own();
      const body = { product_id: club.id, ticket: listTicket([]) };
      const refused = await post(body);
      expect([refused.status, ((await refused.json()) as { error: { code: string } }).error.code, created().length]).toEqual([409, "PRICE_CHANGED", 0]);
      const presses = await Promise.all([post({ ...body, confirmed_cents: 2999 }), post({ ...body, confirmed_cents: 2999 })]);
      expect(presses.some(response => response.status === 200)).toBe(true);
      expect(new Set(created().map(call => call.headers.get("Idempotency-Key"))).size).toBe(1);
      expect(created()[0]!.form.get("items[0][price]")).toBe("price_club");
    });
    it("charges nothing when the price behind the ID can't be read", async () => {
      own();
      reply("GET " + stripe + "/v1/prices/price_club", { error: { message: "down" } }, 500);
      expect([(await post({ product_id: club.id, ticket: listTicket([]) })).status, created().length]).toEqual([503, 0]);
    });
    it.each([[1500, 409], [1000, 200]])("compares what is left after the coupon with the page's 9.99 (coupon takes %s off 19.99 real)", async (off, status) => {
      own();
      offer.price_lists = [{ id: "list_club", items: [{ product_id: club.id, price_cents: 999, provider_ref: "cp_club" }] }] as typeof offer.price_lists;
      reply("GET " + stripe + "/v1/prices/price_club", { unit_amount: 1999, currency: "eur" });
      reply("GET " + stripe + "/v1/coupons/cp_club", { amount_off: off, currency: "eur" });
      expect([(await post({ product_id: club.id, price_list_id: "list_club", ticket: listTicket(["list_club"]) })).status, created().length]).toEqual([status, status === 200 ? 1 : 0]);
    });
    it("takes the shown 9.99 today off the real 29.99, never 14.99", async () => {
      own(999);
      await expectCharged(await post({ product_id: club.id, ticket: listTicket([]) }), "2000");
    });

    it("charges the shown 25.00 of a 19.99 add-on once and keeps 19.99 as the recurring price", async () => {
      offer.products = [{ ...club, first_cents: 2500 }];
      reply("GET " + stripe + "/v1/prices/price_club", { product: "prod_club", unit_amount: 1999, currency: "eur" });
      expect((await post({ product_id: club.id, ticket: listTicket([]) })).status).toBe(200);
      const form = calls.find(call => call.route === createSub)!.form;
      expect(form.get("items[0][price]")).toBe("price_club");
      expect(form.get("add_invoice_items[0][price_data][unit_amount]")).toBe("501");
      expect(form.get("add_invoice_items[0][price_data][product]")).toBe("prod_club");
    });

    it("charges the shown 9.99 when a PayPro add-on falls back to the card", async () => {
      offer.products = [{ ...club }];
      offers.set("lgpo_paypro", { ...offer, id: "lgpo_paypro", provider: "paypro", price_lists: [],
        products: [{ ...club, id: "lgpi_paypro", provider_ref: "77" }],
        payment_settings: { ...offer.payment_settings, fallback_offer_id: offer.id } });
      await expectCharged(await post({ offer_id: "lgpo_paypro", product_id: "lgpi_paypro", use_fallback: true,
        ticket: listTicket([], undefined, "lgpo_paypro") }), "1000");
    });

    it("charges the shown 49.99 of a plan that renews into another plan", async () => {
      offer.products = [{ ...club, kind: "subscription", regular_cents: 5999, first_cents: 4999, period: { unit: "week", count: 12 }, renews_into: "lgpi_four" }];
      await expectCharged(await post({ product_id: club.id, ticket: listTicket([]) }), "1000");
    });
  });

  it("rejects a price list outside the signed selection before charging", async () => {
    const response = await post({ price_list_id: "lgpr_sale", ticket: listTicket([]) });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "PRICE_LIST_NOT_ALLOWED" } });
    expect(calls).toHaveLength(0);
  });

  it.each([undefined, "", " \t "])("creates the subscription add-on with the saved method and offer product ID for App plan ID %j", async appPlanId => {
    offer.products = [{ ...product, kind: "subscription", provider_ref: "price_club", app_plan_id: appPlanId }];
    delete offer.label_settings.funnel_source;
    reply(getSaved, { ...saved, customer: { id: saved.customer }, default_payment_method: saved.default_payment_method.id });
    const response = await post({ labels: { userId: "untrusted", planId: "untrusted", origin: "untrusted", category: "primary" } });
    expect(response.status).toBe(200);
    const result = { status: "succeeded", transactionId: "sub_club", amountCents: 2100, currency: "EUR", amount: 21 };
    expect(await response.json()).toEqual(result);
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ providerRef: result.transactionId, status: "succeeded", amountCents: 2100 });
    const creates = calls.filter(call => call.route === createSub);
    expect(creates).toHaveLength(1);
    expect(creates[0]!.headers.get("Idempotency-Key")).toBe("cms-onetap-" + attemptId);
    expect(Object.fromEntries(creates[0]!.form)).toEqual({
      customer: saved.customer, "items[0][price]": "price_club", default_payment_method: saved.default_payment_method.id,
      off_session: "true", payment_behavior: "error_if_incomplete", "expand[]": "latest_invoice",
      "metadata[planId]": product.id, "metadata[category]": "special",
      "metadata[discountPercent]": "0", "metadata[isFirstTimePurchase]": "true",
      "metadata[funnel_source]": "join", "metadata[ab_variant]": "unset", "metadata[site_host]": host,
    });
  });

  it("refuses an App-sourced recurring add-on with a blank plan ID before creating a Stripe subscription", async () => {
    offer.payment_settings = { identity: "email", plan_source: "app_account", app_api_base: "https://accounts.example.test" };
    offer.products = [{ ...product, kind: "addon", renews_into: "lgpi_renewal", app_plan_id: " \t " }];
    const response = await post();
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "PLAN_NOT_FOUND" } });
    expect(calls).toHaveLength(0);
    expect(await getAttempt(env.DB, attemptId)).toBeNull();
  });

  it.each([false, true])("stamps the live add-on fields and analytics using the verified discount history (used %s)", async used => {
    offer.products = [{ ...product, kind: "addon", period: { unit: "month", count: 1 }, app_plan_id: "club" }];
    offer.label_settings.addon_category = "resources";
    offer.payment_settings = { identity: "app_account", app_api_base: "https://accounts.example.test" };
    const previous = await seedPrevious({ buyerKey: "member_92" });
    reply("GET " + profile, { success: true, data: { user: { id: "member_92", email: buyer, hasUsedSpecialFirstTimeDiscount: used } } });
    reply(listSubs, { data: [{ id: "sub_old", metadata: { category: "special", discountPercent: "50" } }], has_more: false });
    const response = await post({ previous_attempt_id: previous, price_list_id: "lgpr_sale", ticket: listTicket(["lgpr_sale"]),
      labels: { site_host: "other.test", funnel_source: "other", ab_variant: "control", discountPercent: "999", isFirstTimePurchase: String(used) } },
      { Authorization: "Bearer fixture-token" });
    expect(response.status).toBe(200);
    // S0-0379 (iii): the price and its coupon are read before anything is charged.
    expect(calls.map(call => call.route)).toEqual(["GET " + profile, "GET " + stripe + "/v1/prices/price_book", "GET " + stripe + "/v1/coupons/coupon_sale", getSaved, ...(!used ? [listSubs] : []), createSub]);
    expect(calls[0]!.headers.get("Authorization")).toBe("Bearer fixture-token");
    const form = calls.find(call => call.route === createSub)!.form;
    expect(form.get("discounts[0][coupon]")).toBe("coupon_sale");
    expect(Object.fromEntries([...form].filter(([k]) => k.startsWith("metadata[")))).toEqual({
      "metadata[userId]": "member_92", "metadata[planId]": "club", "metadata[category]": "special",
      "metadata[isFirstTimePurchase]": String(!used), "metadata[discountPercent]": used ? "0" : "56",
      "metadata[funnel_source]": "classes", "metadata[ab_variant]": "control", "metadata[site_host]": host,
    });
  });

  it("recognizes the first CMS discount on the next saved-card purchase while the live profile still says unused", async () => {
    offer.products = [{ ...product, kind: "subscription", app_plan_id: "club" }];
    offer.payment_settings = { identity: "app_account", app_api_base: "https://accounts.example.test" };
    const previous = await seedPrevious({ buyerKey: "member_92" });
    reply("GET " + profile, { success: true, data: { user: { id: "member_92", email: buyer, hasUsedSpecialFirstTimeDiscount: false } } });
    const selected = { previous_attempt_id: previous, price_list_id: "lgpr_sale", ticket: listTicket(["lgpr_sale"]) };
    const auth = { Authorization: "Bearer fixture-token" };
    expect((await post(selected, auth)).status).toBe(200);
    const first = calls.find(call => call.route === createSub)!.form;
    const metadata = Object.fromEntries([...first].filter(([key]) => key.startsWith("metadata["))
      .map(([key, value]) => [key.slice("metadata[".length, -1), value]));
    expect(metadata).toMatchObject({ isFirstTimePurchase: "true", discountPercent: "56" });
    reply(listSubs, { data: [{ id: "sub_club", status: "active", metadata }], has_more: false });
    expect((await post({ ...selected, attempt_id: "second-addon" }, auth)).status).toBe(200);
    const second = calls.filter(call => call.route === createSub)[1]!.form;
    expect(second.get("metadata[isFirstTimePurchase]")).toBe("false");
    expect(second.get("metadata[discountPercent]")).toBe("0");
    expect(second.get("discounts[0][coupon]")).toBe("coupon_sale");
  });

  it("reads guest discount history only on the saved card's verified Stripe customer", async () => {
    offer.products = [{ ...product, kind: "addon", period: { unit: "week", count: 4 } }];
    reply(listSubs, { data: [{ id: "sub_old", status: "canceled", metadata: { category: "special", discountPercent: "50" },
      latest_invoice: { status: "paid" } }], has_more: false });
    const selection = { price_list_id: "lgpr_sale", ticket: listTicket(["lgpr_sale"]) };
    expect((await post(selection)).status).toBe(200);
    expect(calls.find(call => call.route === listSubs)?.url.searchParams.get("customer")).toBe(saved.customer);
    expect(calls.find(call => call.route === createSub)?.form.get("metadata[isFirstTimePurchase]")).toBe("false");
  });

  it("keeps first-time eligibility after an unfinished discounted CMS subscription", async () => {
    offer.products = [{ ...product, kind: "subscription" }];
    reply(listSubs, { data: [{ id: "sub_unfinished", status: "incomplete", metadata: { category: "special", discountPercent: "56",
      site_host: host, funnel_source: "classes", ab_variant: "unset" }, latest_invoice: { status: "open", amount_paid: 0 } }], has_more: false });
    expect((await post({ price_list_id: "lgpr_sale", ticket: listTicket(["lgpr_sale"]) })).status).toBe(200);
    expect(calls.find(call => call.route === createSub)?.form.get("metadata[isFirstTimePurchase]")).toBe("true");
  });

  it("reuses the original first-time fields after a paid add-on response is lost", async () => {
    offer.products = [{ ...product, kind: "addon", period: { unit: "week", count: 4 } }];
    const selection = { price_list_id: "lgpr_sale", ticket: listTicket(["lgpr_sale"]) };
    routes.set(createSub, () => { throw new TypeError("lost receipt"); });
    expect((await post(selection)).status).toBe(502);
    reply(listSubs, { data: [{ id: "sub_club", status: "active", metadata: { category: "special", discountPercent: "56" } }], has_more: false });
    reply(createSub, { id: "sub_club", status: "active", latest_invoice: { amount_paid: 1200, currency: "eur" } });
    expect((await post(selection)).status).toBe(200);
    const creates = calls.filter(call => call.route === createSub);
    expect(creates).toHaveLength(2);
    expect(creates[0]!.form.get("metadata[discountPercent]")).toBe("56");
    expect(creates[1]!.form.toString()).toBe(creates[0]!.form.toString());
  });

  it("omits the authenticated account and the configured plan ID from one-time PI metadata", async () => {
    offer.products = [{ ...product, app_plan_id: "app_book" }];
    offer.payment_settings = { identity: "app_account", app_api_base: "https://accounts.example.test" };
    Object.assign(offer.label_settings, { planId: "app_book", userId: "member_92", tiktok_event_id: "skip" });
    const previous = await seedPrevious({ buyerKey: "member_92" });
    reply("GET " + profile, { success: true, data: { user: { id: "member_92", email: buyer } } });
    const response = await post({ previous_attempt_id: previous, email: undefined }, { Authorization: "Bearer fixture-token" });
    expect(response.status).toBe(200);
    const charge = calls.find(call => call.route === createPI)!;
    expect(Object.fromEntries([...charge.form].filter(([key]) => key.startsWith("metadata[")))).toEqual({
      "metadata[funnel_source]": "classes", "metadata[ab_variant]": "unset", "metadata[site_host]": host,
    });
  });
});

describe("saved-card authorization", () => {
  it("accepts a proved saved card while an unrelated attempt holds the typed email's old lock", async () => {
    await withVisitorLock(env.DB, "buyer:" + buyer, async () => {
      expect(await (await post()).json()).toEqual(success);
    });
  });

  it("checks ownership of the paid attempt before entering its saved-card lock", async () => {
    await withVisitorLock(env.DB, "attempt:" + previousId, async () => {
      await expectDenied(await post({ email: "another@example.test" }));
      expect(await (await post()).json()).toMatchObject({ error: { code: "PURCHASE_IN_PROGRESS" } });
    });
    expect(calls).toHaveLength(0);
  });
  it.each([
    ["another buyer", { buyerKey: "other@example.test" }],
    ["failed purchase", { status: "failed" }],
    ["PayPro purchase", { provider: "paypro" }],
    ["different mode", { mode: "live" }],
    ["previous one-time charge", { kind: "addon", providerRef: "pi_previous" }],
  ] as const)("denies a previous attempt for %s", async (_reason, changes) => {
    await expectDenied(await post({ previous_attempt_id: await seedPrevious(changes) }));
    expect(calls).toHaveLength(0);
    expect(await getAttempt(env.DB, attemptId)).toBeNull();
  });

  it("denies an unknown previous attempt and a product assigned to an app add-on route", async () => {
    await expectDenied(await post({ previous_attempt_id: "missing" }));
    offer.products = [{ ...product, addon_route: "special" }];
    await expectDenied(await post());
    expect(calls).toHaveLength(0);
  });

  it("requires the buyer's identity even with a valid previous attempt ID", async () => {
    const result = await post({ email: undefined });
    expect(result.status).toBe(401);
    expect(await result.json()).toMatchObject({ error: { code: "ACCOUNT_MISSING" } });
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["same", publicKey, 200], ["different with matching last four", "different-publishable-same-tail", 403], ["missing", undefined, 403],
  ] as const)("compares cross-offer vault values server-side when the previous key is %s", async (_reason, key, status) => {
    offers.set(sourceOffer, { ...offer, id: sourceOffer });
    if (key) await vaultPut(env.DB, env, { kind: "product_offer", id: sourceOffer }, "stripe_publishable_key", key);
    const response = await post({ previous_attempt_id: await seedPrevious({ offerId: sourceOffer }) });
    expect(response.status).toBe(status);
    if (status === 403) {
      await expectDenied(response);
      expect(calls).toHaveLength(0);
    } else {
      expect(await response.json()).toEqual(success);
      expect(calls.map(call => call.route)).toEqual([getSaved, createPI]);
    }
  });

  it("requires the previous subscription's own payment method", async () => {
    reply(getSaved, { ...saved, default_payment_method: null });
    await expectDenied(await post({ payment_method: "pm_override" }));
    expect(calls.map(call => call.route)).toEqual([getSaved]);
  });
});

describe("confirmation and replay", () => {
  it.each([
    ["subscription", undefined], ["one_time", undefined], ["subscription", ""], ["subscription", " \t "],
  ] as const)("recovers a pre-upgrade %s with App plan ID %j using its Stripe idempotency parameters", async (kind, appPlanId) => {
    offer.products = [{ ...product, kind, app_plan_id: appPlanId }];
    delete offer.label_settings.funnel_source;
    offer.label_settings.addon_category = "resources";
    await createAttempt(env.DB, { ...baseAttempt, attemptId, productId: product.id, kind: "addon", status: "created", providerRef: null });
    const route = kind === "subscription" ? createSub : createPI;
    const original = kind === "subscription" ? {
      "metadata[planId]": product.id, "metadata[category]": "resources", "metadata[origin]": offer.label_settings.origin,
    } : { "metadata[site_host]": host };
    const id = kind === "subscription" ? "sub_legacy" : "pi_legacy";
    routes.set(route, call => {
      const metadata = Object.fromEntries([...call.form].filter(([key]) => key.startsWith("metadata[")));
      if (JSON.stringify(metadata) !== JSON.stringify(original)) return Response.json({ error: { type: "idempotency_error" } }, { status: 400 });
      return kind === "subscription" ? Response.json({ status: "active", id, latest_invoice: { amount_paid: 2700, currency: "eur" } })
        : Response.json({ status: "succeeded", id, amount_received: 2700, currency: "eur" });
    });
    expect((await (await post()).json())).toMatchObject({ status: "succeeded", transactionId: id });
    expect((await (await post({ verify_only: true })).json())).toMatchObject({ status: "succeeded", transactionId: id });
    const writes = calls.filter(call => call.route === route);
    expect(writes).toHaveLength(2);
    expect(writes[0]!.form.get("metadata[funnel_source]")).toBe("join");
    expect(writes.map(call => call.headers.get("Idempotency-Key"))).toEqual(["cms-onetap-" + attemptId, "cms-onetap-" + attemptId]);
  });

  it("refuses to resend saved subscription metadata with a blank plan ID after a lost response", async () => {
    offer.products = [{ ...product, kind: "subscription" }];
    const resultJson = JSON.stringify({ ...reserved, subscriptionMetadata: { ...reserved.analytics, planId: "  " } });
    await createAttempt(env.DB, { ...baseAttempt, attemptId, productId: product.id, kind: "addon",
      status: "created", providerRef: null, resultJson });
    const response = await post();
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "PLAN_NOT_FOUND" } });
    expect(calls.some(call => call.route.startsWith("POST "))).toBe(false);
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "created", resultJson });
  });

  it.each(["subscription", "one_time"] as const)("sends all three current labels when an old %s reservation never reached Stripe", async kind => {
    offer.products = [{ ...product, kind }];
    delete offer.label_settings.funnel_source;
    await createAttempt(env.DB, { ...baseAttempt, attemptId, productId: product.id, kind: "addon", status: "created", providerRef: null });
    expect((await post()).status).toBe(200);
    const writes = calls.filter(call => call.route === (kind === "subscription" ? createSub : createPI));
    expect(writes).toHaveLength(1);
    expect(Object.fromEntries(writes[0]!.form)).toMatchObject({
      "metadata[ab_variant]": "unset", "metadata[funnel_source]": "join", "metadata[site_host]": host,
    });
  });

  it.each([false, true])("recovers an old PI when the upgraded client sends join (original supplied source %s)", async supplied => {
    delete offer.label_settings.funnel_source;
    await createAttempt(env.DB, { ...baseAttempt, attemptId, productId: product.id, kind: "addon", status: "created", providerRef: null });
    routes.set(createPI, call => {
      expect(call.headers.get("Idempotency-Key")).toBe("cms-onetap-" + attemptId);
      const metadata = Object.fromEntries([...call.form].filter(([key]) => key.startsWith("metadata[")));
      const original = { ...(supplied && { "metadata[funnel_source]": "join" }), "metadata[site_host]": host };
      if (JSON.stringify(metadata) !== JSON.stringify(original)) return Response.json({ error: { type: "idempotency_error" } }, { status: 400 });
      return Response.json({ id: "pi_legacy", status: "succeeded", amount_received: 2700, currency: "eur" });
    });
    expect(await (await post({ labels: { funnel_source: "join" } })).json()).toMatchObject({ status: "succeeded", transactionId: "pi_legacy" });
    expect(await (await post({ verify_only: true })).json()).toMatchObject({ status: "succeeded", transactionId: "pi_legacy" });
    expect(calls.filter(call => call.route === createPI)).toHaveLength(supplied ? 2 : 3);
  });

  it("returns a shopper decline, stores it, and replays it without contacting Stripe", async () => {
    reply(createPI, { error: { type: "card_error", code: "card_declined", decline_code: "generic_decline", message: "processor trace details" } }, 402);
    const result = { error: { code: "declined", message: "Your card was declined. Please try another payment method." } };
    for (let request = 0; request < 2; request++) {
      const response = await post();
      expect(response.status).toBe(402);
      expect(await response.json()).toEqual(result);
    }
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "failed", resultJson: JSON.stringify(result) });
    expect(calls.map(call => call.route)).toEqual([getSaved, createPI]);
  });

  const secret = "pi_challenge_secret_fixture";
  const intent = { id: "pi_challenge", status: "requires_action", client_secret: secret };
  const getChallenged = "GET " + stripe + "/v1/payment_intents/" + intent.id;
  const expectedChallenge = { status: "requires_action", clientSecret: secret };
  const authenticated = { ...intent, status: "succeeded", amount_received: 1850, currency: "eur" };
  const authenticatedReceipt = { status: "succeeded", transactionId: intent.id, amountCents: 1850, currency: "EUR", amount: 18.5 };
  it("never creates a charge from a verification-only bank return with a missing or unsubmitted attempt", async () => {
    await expectDenied(await post({ verify_only: true }));
    await createAttempt(env.DB, { ...baseAttempt, attemptId, productId: product.id, kind: "addon", status: "created", providerRef: null });
    await expectDenied(await post({ verify_only: true }));
    expect(calls).toHaveLength(0);
  });
  it.each([
    ["PI status", createPI, 200, intent],
    ["off-session authentication error", createPI, 402, { error: {
      type: "card_error", code: "authentication_required", payment_intent: { ...intent, status: "requires_payment_method" },
    } }],
    ["subscription authentication error", createSub, 402, { error: {
      code: "subscription_payment_intent_requires_action", message: "processor details", payment_intent: intent,
    } }],
  ] as const)("verifies the original intent after %s and replays its receipt without another charge", async (_case, route, status, body) => {
    if (route === createSub) offer.products = [{ ...product, kind: "subscription" }];
    reply(route, body, status);
    const first = await post();
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual(expectedChallenge);
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({
      status: "requires_payment", providerRef: intent.id, resultJson: JSON.stringify(expectedChallenge),
    });
    const other = "other@example.test";
    await expectDenied(await post({ email: other, previous_attempt_id: await seedPrevious({ buyerKey: other }) }));
    const initialCalls = route === createSub ? ["GET " + stripe + "/v1/prices/price_book", getSaved, listSubs, route] /* S0-0379 (iii) */ : [getSaved, route];
    expect(calls.map(call => call.route)).toEqual(initialCalls);

    reply(getChallenged, { id: intent.id, status: "requires_action" });
    const pending = await post();
    expect(pending.status).toBe(200);
    expect(await pending.json()).toEqual(expectedChallenge);
    reply(getChallenged, authenticated);
    for (let request = 0; request < 2; request++) {
      const response = await post({ verify_only: true });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(authenticatedReceipt);
    }
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({
      status: "succeeded", providerRef: intent.id, amountCents: 1850, currency: "EUR", resultJson: JSON.stringify(authenticatedReceipt),
    });
    expect(calls.map(call => call.route)).toEqual([...initialCalls, getChallenged, getChallenged]);
  });

  it.each(["requires_payment_method", "canceled"])("persists a decline when the challenged intent becomes %s", async status => {
    reply(createPI, intent);
    expect(await (await post()).json()).toEqual(expectedChallenge);
    reply(getChallenged, { ...intent, status, last_payment_error: { code: "card_declined" } });
    for (let request = 0; request < 2; request++) {
      const response = await post();
      expect(response.status).toBe(402);
      expect(await response.json()).toMatchObject({ error: { code: "declined" } });
    }
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "failed" });
    expect(calls.map(call => call.route)).toEqual([getSaved, createPI, getChallenged]);
  });

  it("reconciles older challenge records and keeps an indeterminate read retryable without recreating the charge", async () => {
    await createAttempt(env.DB, {
      ...baseAttempt, attemptId, productId: product.id, kind: "addon", status: "requires_payment",
      providerRef: null, resultJson: JSON.stringify(expectedChallenge),
    });
    offer.products = [];
    for (const unverified of [{ ...authenticated, id: "pi_other" }, { ...intent, status: "processing" }]) {
      reply(getChallenged, unverified);
      expect((await post()).status).toBe(502);
      expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "requires_payment" });
    }
    reply(getChallenged, authenticated);
    const response = await post();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(authenticatedReceipt);
    expect(calls.map(call => call.route)).toEqual([getChallenged, getChallenged, getChallenged]);
  });

  it("keeps a concurrent checkout out of Stripe and returns the stored receipt on replay", async () => {
    let resume!: () => void;
    const hold = new Promise<void>(resolve => { resume = resolve; });
    let started!: () => void;
    const charging = new Promise<void>(resolve => { started = resolve; });
    routes.set(createPI, async () => {
      started();
      await hold;
      return Response.json({ id: success.transactionId, status: "succeeded" });
    });
    const first = post();
    await charging;
    try {
      const busy = await post();
      expect(busy.status).toBe(409);
      expect(await busy.json()).toMatchObject({ error: { code: "PURCHASE_IN_PROGRESS" } });
    } finally {
      resume();
    }
    expect(await (await first).json()).toEqual(success);
    const replay = await post();
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(success);
    expect(calls.map(call => call.route)).toEqual([getSaved, createPI]);
  });

  it("keeps a processing payment unconfirmed", async () => {
    reply(createPI, { status: "processing", id: success.transactionId });
    expect((await post()).status).toBe(502);
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "created", providerRef: null, resultJson: JSON.stringify(reserved) });
  });

  it("replays the stored charge after the price list ticket expires and the product changes", async () => {
    const now = Math.floor(Date.now() / 1000);
    const selection = { price_list_id: "lgpr_sale", ticket: listTicket(["lgpr_sale"], now + 60) };
    const expected = { ...success, amountCents: 1200, amount: 12 };
    expect(await (await post(selection)).json()).toEqual(expected);
    vi.spyOn(Date, "now").mockReturnValue((now + 61) * 1000);
    offer.products = [];
    offer.price_lists = [];
    const replay = await post(selection);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(expected);
    expect(calls.map(call => call.route)).toEqual([getSaved, createPI]);
  });

  it("recovers a Stripe success after a failed receipt write using the original idempotency key", async () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await env.DB.prepare(`CREATE TRIGGER fail_receipt BEFORE UPDATE ON leadgen_dyn_pay_attempts
      BEGIN SELECT RAISE(ABORT, 'fixture receipt write failure'); END`).bind().run();
    const response = await post();
    expect(response.status).toBe(500);
    expect(report).toHaveBeenCalledWith("Stripe checkout failed", expect.objectContaining({
      operation: "one-tap", code: "ONE_TAP_UNAVAILABLE", errorName: expect.any(String),
    }));
    expect(JSON.stringify(report.mock.calls)).not.toContain("fixture receipt write failure");
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "created", providerRef: null, resultJson: JSON.stringify(reserved) });
    await env.DB.prepare("DROP TRIGGER fail_receipt").bind().run();
    expect(await (await post()).json()).toEqual(success);
    expect(calls.filter(call => call.route === createPI).map(call => call.headers.get("Idempotency-Key")))
      .toEqual(["cms-onetap-" + attemptId, "cms-onetap-" + attemptId]);
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "succeeded", providerRef: success.transactionId });
  });

  it("reports a provider failure with its redacted cause and Stripe request ID", async () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
    routes.set(createPI, () => Response.json({ error: {
      type: "api_error", code: "upstream_failure", message: "Failed pi_abc_secret_hidden " + secretKey,
    } }, { status: 500, headers: { "Request-Id": "req_fixture" } }));
    const response = await post();
    expect(response.status).toBe(502);
    expect((await response.text())).not.toContain("upstream_failure");
    expect(report).toHaveBeenCalledWith("Stripe checkout failed", expect.objectContaining({
      operation: "one-tap", code: "ONE_TAP_UNAVAILABLE", stripeRequestId: "req_fixture",
      stripeCause: expect.objectContaining({ type: "StripeAPIError", code: "upstream_failure" }),
    }));
    expect(JSON.stringify(report.mock.calls)).not.toMatch(/pi_abc_secret_hidden|fixture-server-key/);
  });

  it("keeps a persisted success when releasing the visitor lock fails", async () => {
    await env.DB.prepare(`CREATE TRIGGER fail_release BEFORE DELETE ON leadgen_dyn_pay_locks
      BEGIN SELECT RAISE(ABORT, 'fixture release failure'); END`).bind().run();
    const response = await post();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(success);
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "succeeded", resultJson: JSON.stringify(success) });
    expect(calls.map(call => call.route)).toEqual([getSaved, createPI]);
  });

  it("does not retry an unfinished charge after Stripe can prune its idempotency key", async () => {
    await createAttempt(env.DB, { ...baseAttempt, status: "created", kind: "addon", productId: product.id, attemptId, providerRef: null });
    await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', '-25 hours') WHERE attempt_id = ?")
      .bind(attemptId).run();
    const response = await post();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "ATTEMPT_SUPERSEDED" } });
    expect(calls).toHaveLength(0);
  });
});
