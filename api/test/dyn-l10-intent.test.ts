import { createHmac, hkdfSync } from "node:crypto";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as slack from "../src/admin/leadgen/dynamic/slack";
import type { Env } from "../src/env";
import { vaultDelete, vaultPut } from "../src/leadgen/dyn-vault";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import * as registry from "../src/public/leadgen/dynamic/registry";
import { finalizeHandler } from "../src/public/leadgen/dynamic/l10/server/finalize";
import { clearPaypalNotices, intentHandler, prepareHandler } from "../src/public/leadgen/dynamic/l10/server/intent";
import { readTestFlag, verifyOfferTicket, type OfferTicketClaims } from "../src/public/leadgen/dynamic/l10/server/offer";
import { mintHandler, technicalFailureHandler } from "../src/public/leadgen/dynamic/l10/server/paypro";
import { clearPlanCache } from "../src/public/leadgen/dynamic/l10/server/plans";
import { createAttempt, getAttempt, updateAttempt, withVisitorLock } from "../src/public/leadgen/dynamic/l10/server/store";
import { createStripeApi } from "../src/public/leadgen/dynamic/l10/server/stripe-api";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const checkout = new Hono<{ Bindings: Env }>()
  .post("/lg/dyn/pay/prepare", prepareHandler)
  .post("/lg/dyn/pay/paypro/mint", mintHandler)
  .post("/lg/dyn/pay/paypro/technical-failure", technicalFailureHandler)
  .post("/lg/dyn/pay/stripe/intent", intentHandler)
  .post("/lg/dyn/pay/stripe/finalize", finalizeHandler);
const quote = "lgq_members";
const quoteId = 71;
const attempt = "65021bd1-0427-4974-9b37-afebf1b13652";
const otherAttempt = "84636c3b-2ab0-4d5f-ade9-e33bfb0df6fc";
const offerId = "lgpo_stripe";
const productId = "lgpi_month";
const sale = "lgpr_sale";
const account = "https://accounts.example.test/app";
const stripe = "https://offer-stripe.example.test";
const profile = { id: "member_42", email: "member@example.test" };
const statusUrl = account + "/stripe/subscription/status";
const clearStatus = {
  hasPrimarySubscription: false, isPremium: false, primarySubscription: null, pendingPayproOrder: null,
  payproMonetaryReceipts: [], payproOrderOutcomes: [],
};
const auth = { Authorization: "Bearer fixture-account-token", "cf-connecting-ip": "192.0.2.17" };
const appPlan = {
  _id: "app_membership", name: "Membership", type: "weekly", category: "join",
  price: 2400, currency: "usd", interval: "week", intervalCount: 4, stripePriceId: "price_catalog",
};
const checkedPlan = { id: appPlan._id, type: "4_week", trialDays: 0 };
const fixedLabels = {
  origin: "movetogether-payment", appPlatform: "web_funnel", funnel_source: "joinv4",
  tiktok_event_id: "static-event", site_host: "configured.example.test",
};
const item = {
  id: productId, name: "Four weeks", kind: "subscription", regular_cents: 2400,
  app_plan_id: appPlan._id, provider_ref: "price_offer", period: { unit: "week", count: 4 }, plan_type_label: "4_week",
} as const;
const subscription = {
  id: "sub_created", status: "incomplete",
  latest_invoice: { total: 2400, currency: "usd", confirmation_secret: { client_secret: "pi_fixture_secret_example" } },
};
const success = {
  attemptId: attempt, subscriptionId: subscription.id, clientSecret: "pi_fixture_secret_example", type: "payment",
  amountCents: 2400, currency: "usd", firstPurchase: "unknown",
};
const paymentIntent = { id: "pi_fixture", client_secret: success.clientSecret, status: "requires_payment_method" };
const signing = "fixture-config-signing-key";
const secretKey = "fixture-private-processor-key";
const publishableKey = "fixture-public-processor-key";
const vaultOwner = { kind: "product_offer", id: offerId } as const;
const now = () => Math.floor(Date.now() / 1000);

function expectedFinalizeToken(exp: number, buyerKey = profile.id): string {
  const key = hkdfSync("sha256", signing, "dynfunnel.l10.finalize.salt.v1", "dynfunnel.l10.finalize.v1", 32);
  const mac = createHmac("sha256", Buffer.from(key)).update(`${attempt}.${buyerKey}.${exp}`).digest("base64url");
  return `${exp}.${mac}`;
}

// Mint independently of the verifier, as L8 does on its side of the wire.
function signPayload(payload: string): string {
  return payload + "." + createHmac("sha256", "dynfunnel-offer-ticket-v1:" + signing).update(payload).digest("base64url");
}

function ticket(overrides: Partial<OfferTicketClaims> = {}): string {
  const claims = { o: offerId, q: quote, v: "visitor", pl: [sale], t: false, exp: now() + 7200, ...overrides };
  return signPayload(Buffer.from(JSON.stringify(claims)).toString("base64url"));
}

interface Call {
  method: string;
  url: URL;
  headers: Headers;
  form: URLSearchParams;
}
let sqlite: SqliteDb;
let env: Env;
let execution: ReturnType<typeof ctxCapture>;
let offer: registry.DynPaymentOffer;
const offers = new Map<string, registry.DynPaymentOffer>();
const read = vi.fn<registry.DynProductOfferReader["read"]>(async (_db, _env, id) => offers.get(id) ?? null);
const routes = new Map<string, (call: Call) => Response | Promise<Response>>();
const calls: Call[] = [];
const fetchRouter = vi.fn<typeof fetch>(async (resource, init) => {
  const url = new URL(typeof resource === "string" || resource instanceof URL ? resource : resource.url);
  const method = init?.method ?? "GET";
  const call = { url, method, headers: new Headers(init?.headers), form: new URLSearchParams(String(init?.body ?? "")) };
  calls.push(call);
  const handler = routes.get(method + " " + url.origin + url.pathname);
  if (!handler) throw new Error("Unexpected fixture request " + method + " " + url.pathname);
  return handler(call);
});

function reply(method: string, url: string, value: unknown, status = 200) {
  routes.set(method + " " + url, () => Response.json(value, { status }));
}

function stripeCalls(method?: string, path?: string): Call[] {
  return calls.filter(call => call.url.origin === stripe && (!method || call.method === method) && (!path || call.url.pathname === path));
}

function post(path: string, extra: Record<string, unknown>, headers: Record<string, string>) {
  const request = new Request("https://CHECKOUT.example.test:8443/lg/dyn/pay/" + path, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ quote_id: quote, offer_id: offerId, product_id: productId, ticket: ticket(), ...extra }),
  });
  if (path === "paypro/mint") Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY" } });
  return checkout.fetch(request, env, execution.ctx);
}

const prepare = (extra: Record<string, unknown> = {}) => post("prepare", extra, {});
const intent = (extra: Record<string, unknown> = {}, headers: Record<string, string> = auth) =>
  post("stripe/intent", { variant_id: "lgv_members", attempt_id: attempt, labels: {}, ...extra }, headers);

function finalize(token: string) {
  return checkout.request("https://checkout.example.test/lg/dyn/pay/stripe/finalize", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: auth.Authorization },
    body: JSON.stringify({ quote_id: quote, attempt_id: attempt, subscription_id: subscription.id, finalize_token: token }),
  }, env);
}

function paidInvoice(amountCents: number) {
  const metadata = { userId: profile.id, planId: appPlan._id, plan_type: "4_week", ab_variant: "unset",
    funnel_source: "joinv4", site_host: "checkout.example.test" };
  reply("GET", stripe + "/v1/subscriptions/" + subscription.id, {
    ...subscription, status: "active", metadata, customer: "cus_member", schedule: null,
    latest_invoice: { currency: "usd", amount_paid: amountCents,
      payments: { data: [{ payment: { type: "payment_intent", payment_intent: "pi_paid" } }] } },
  });
  reply("GET", stripe + "/v1/subscription_schedules", { data: [], has_more: false });
  reply("POST", stripe + "/v1/payment_intents/pi_paid", { id: "pi_paid", metadata });
}

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: { code, message: expect.stringMatching(/\S+ /) } });
}

beforeEach(async () => {
  execution = ctxCapture();
  sqlite = createDb("0090");
  env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: signing, DYN_STRIPE_API_BASE: stripe };
  await env.DB.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Member', 'quote_funnel', '[]')")
    .bind(quoteId, quote).run();
  await vaultPut(env.DB, env, vaultOwner, "stripe_publishable_key", publishableKey);
  await vaultPut(env.DB, env, vaultOwner, "stripe_secret_key", secretKey);
  offer = {
    id: offerId, provider: "stripe", mode: "test", currency_display: "USD", products: [{ ...item }],
    label_settings: { ...fixedLabels }, wallets: { apple_pay: true, google_pay: false },
    ab_variant_var: "ready:experiment",
    payment_settings: { identity: "app_account", plan_source: "app_account", app_api_base: account, predicted_value_var: "calc:value" },
    price_lists: [{ id: sale, name: "Sale", items: [
      { product_id: "lgpi_other", provider_ref: "coupon_other", price_cents: 10 },
      { product_id: productId, provider_ref: "coupon_month", price_cents: 800 },
    ] }],
  };
  offers.clear();
  offers.set(offerId, offer);
  read.mockClear();
  vi.spyOn(registry, "dynProductOfferReader").mockReturnValue({ lane: "l8", read });
  clearPlanCache();
  clearPaypalNotices();
  calls.length = 0;
  routes.clear();
  fetchRouter.mockClear();
  vi.stubGlobal("fetch", fetchRouter);
  reply("GET", account + "/users/profile", { success: true, data: { user: profile } });
  reply("GET", statusUrl, { success: true, data: clearStatus });
  reply("GET", account + "/stripe/plans", { success: true, data: [appPlan] });
  reply("GET", stripe + "/v1/customers/search", { data: [] });
  reply("POST", stripe + "/v1/customers", { id: "cus_member" });
  reply("GET", stripe + "/v1/subscriptions", { data: [], has_more: false });
  reply("POST", stripe + "/v1/subscriptions", subscription);
  reply("GET", stripe + "/v1/payment_intents/pi_fixture", paymentIntent);
  reply("POST", stripe + "/v1/coupons", { id: "coupon_intro" });
});

afterEach(async () => {
  await Promise.all(execution.promises);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sqlite.close();
});

describe("prepare", () => {
  it("quotes the selected product's list price and publishes only Stripe's public key without a buyer lookup", async () => {
    const response = await prepare({ price_list_id: sale, amountCents: 1 });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      provider: "stripe", mode: "test", identity: "app_account", currency: "usd", amountCents: 800, wallets: offer.wallets,
      publishableKey, stripePackUrl: "/lg/runtime/dyn/" + LG_DYN_PACKS["l10-stripe"]!.file,
      appApiBase: account, predictedValueVar: "calc:value", abVariantVar: "ready:experiment",
      productKind: "subscription", appPlanId: appPlan._id, productName: "Four weeks", planType: "4_week",
    });
    expect(read).toHaveBeenCalledWith(env.DB, env, offer.id);
    // S0-0383 (i): only the app's plans, without a buyer.
    expect(calls.map(call => [call.url.href, call.headers.has("Authorization")])).toEqual([[account + "/stripe/plans", false]]);
  });

  it("previews the app catalog's first-time charge without requesting a buyer profile", async () => {
    reply("GET", account + "/stripe/plans", { success: true, data: [{ ...appPlan, firstChargePrice: 950 }] });
    const preview = await prepare();
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ amountCents: 950, currency: "usd" });
    expect(calls.map(call => call.url.href)).toEqual([account + "/stripe/plans"]);
    expect(calls[0]!.headers.has("Authorization")).toBe(false);
    const payment = await intent();
    expect(payment.status).toBe(200);
    expect(await payment.json()).toMatchObject({ amountCents: 950, currency: "usd" });
  });

  it.each(["stripe", "paypro"] as const)("advertises the add-on pack only for a one-tap %s request", async provider => {
    offer.provider = provider;
    offer.products = [{ ...item, kind: "addon", addon_route: "special" }];
    const buy = await prepare({ mode: "buy" });
    const add = await prepare({ mode: "one_tap" });
    expect([buy.status, add.status]).toEqual([200, 200]);
    expect(await buy.json()).not.toHaveProperty("addonPackUrl");
    const pack = LG_DYN_PACKS[provider === "paypro" ? "l10-paypro-addons" : "l10-addons"]!;
    expect(await add.json()).toMatchObject({ provider, addonPackUrl: "/lg/runtime/dyn/" + pack.file });
    expect(fetchRouter).not.toHaveBeenCalled();
  });

  it("prepares the signed first price and the standalone regular price for a direct one-time add-on", async () => {
    offer.products = [{ ...item, kind: "one_time", first_cents: 990, regular_cents: 2400 }];
    const signed = await prepare({ mode: "one_tap", ticket: ticket() });
    const standalone = await prepare({ mode: "one_tap", ticket: undefined });
    expect(await signed.json()).toMatchObject({ amountCents: 990, currency: "usd" });
    expect(await standalone.json()).toMatchObject({ amountCents: 2400, currency: "usd" });
    expect(fetchRouter).not.toHaveBeenCalled();
  });

  it.each(["buy", undefined])("refuses a one-time Buy product before exposing a card form (mode %s)", async mode => {
    offer.products = [{ ...item, kind: "one_time" }];
    await expectError(await prepare({ mode }), 400, "PLAN_TYPE_UNSUPPORTED");
    expect(fetchRouter).not.toHaveBeenCalled();
  });

  it("prepares a PayPro add-on with a zero first charge and finds the fallback by app plan ID", async () => {
    offer.provider = "paypro";
    offer.products = [{ ...item, kind: "addon", first_cents: 0, addon_route: "special" }];
    offer.payment_settings = { ...offer.payment_settings, paypro: { delivery: "redirect", page_template: "private-setting" },
      fallback_offer_id: "lgpo_fallback" };
    offers.set("lgpo_fallback", { ...offer, id: "lgpo_fallback", provider: "stripe", products: [
      { ...item, id: "lgpi_unrelated", app_plan_id: "other_plan" }, { ...item, id: "lgpi_fallback" },
    ] });
    await vaultDelete(env.DB, vaultOwner, "stripe_publishable_key");
    const response = await prepare();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      provider: "paypro", mode: "test", identity: "app_account", currency: "usd", amountCents: 0, wallets: offer.wallets,
      paypro: { delivery: "redirect" }, fallback: { offerId: "lgpo_fallback", productId: "lgpi_fallback" },
      payproPackUrl: "/lg/runtime/dyn/" + LG_DYN_PACKS["l10-paypro"]!.file,
      appApiBase: account, predictedValueVar: "calc:value", abVariantVar: "ready:experiment",
      productKind: "addon", addonRoute: "special", appPlanId: appPlan._id, productName: "Four weeks", planType: "4_week",
    });
    expect(fetchRouter).not.toHaveBeenCalled();
  });

  it("omits an unavailable fallback and a credential-bearing app address", async () => {
    offer.payment_settings = { fallback_offer_id: "lgpo_gone", app_api_base: "https://example.test/app?key=fixture" };
    const response = await prepare();
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data).not.toHaveProperty("fallback");
    expect(data).not.toHaveProperty("appApiBase");
    expect(data).toHaveProperty("amountCents", 2400);
    expect(data).toHaveProperty("identity", "email");
  });

  it.each(["", " \t "])("omits optional App plan ID %j and cannot match a card fallback on it", async appPlanId => {
    offer.provider = "paypro";
    offer.payment_settings = { identity: "email", plan_source: "offer", fallback_offer_id: "lgpo_fallback" };
    offer.products = [{ ...item, app_plan_id: appPlanId }];
    offers.set("lgpo_fallback", { ...offer, id: "lgpo_fallback", provider: "stripe",
      products: [{ ...item, id: "lgpi_fallback", app_plan_id: appPlanId }] });
    const response = await prepare();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).not.toHaveProperty("appPlanId");
    expect(body).not.toHaveProperty("fallback");
    expect(read.mock.calls.map(([, , id]) => id)).toEqual([offer.id]);
  });

  it.each(["special", "feature_unlock"] as const)("refuses to prepare the %s App add-on route with a blank plan ID", async route => {
    offer.products = [{ ...item, kind: "addon", period: undefined, addon_route: route, app_plan_id: " \t " }];
    await expectError(await prepare({ mode: "one_tap" }), 404, "PLAN_NOT_FOUND");
    expect(fetchRouter).not.toHaveBeenCalled();
  });

  it("returns the offer, quote, product and vault errors before contacting a processor", async () => {
    await expectError(await prepare({ offer_id: "gone", ticket: ticket({ o: "gone" }) }), 404, "OFFER_NOT_FOUND");
    await expectError(await prepare({ quote_id: "unknown", ticket: ticket({ q: "unknown" }) }), 404, "QUOTE_NOT_FOUND");
    await expectError(await prepare({ product_id: "unknown" }), 404, "PRODUCT_NOT_FOUND");
    await vaultDelete(env.DB, vaultOwner, "stripe_publishable_key");
    await vaultPut(env.DB, env, vaultOwner, "stripe_publishable_key_test", "wrong-slot");
    await expectError(await prepare(), 503, "OFFER_KEYS_MISSING");
    expect(fetchRouter).not.toHaveBeenCalled();
  });
});

describe("PayPro card fallback selection", () => {
  const winnerId = "lgpo_winner";
  const winnerProduct = "lgpi_winner";
  const winnerSale = "lgpr_winner";
  let winner: registry.DynPaymentOffer;

  function selection() {
    return {
      offer_id: winnerId, product_id: winnerProduct, price_list_id: winnerSale,
      ticket: ticket({ o: winnerId, pl: [winnerSale] }), use_fallback: true,
    };
  }

  beforeEach(() => {
    winner = {
      ...offer, id: winnerId, provider: "paypro",
      products: [{ ...item, id: winnerProduct, provider_ref: "pp-product" }],
      price_lists: [{ id: winnerSale, key: "exit", name: "Discount", items: [
        { product_id: winnerProduct, provider_ref: "pp-coupon", price_cents: 500 },
      ] }],
      payment_settings: { ...offer.payment_settings, fallback_offer_id: offerId },
    };
    offers.set(winnerId, winner);
    offer.price_lists[0]!.key = "exit";
    offer.products[0]!.first_cents = 650;
    reply("GET", account + "/stripe/plans", { success: true, data: [{ ...appPlan, firstChargePrice: 650 }] });
  });

  it("keeps the app plan's own first price on the card and charges a first price of 0 as 0", async () => {
    const chosen = { ...selection(), price_list_id: undefined };
    winner.products[0]!.first_cents = 600;
    offer.products[0]!.first_cents = undefined;
    expect(await (await prepare(chosen)).json()).toMatchObject({ amountCents: 650 });
    offer.payment_settings!.plan_source = "offer";
    offer.products[0]!.first_cents = 0;
    expect(await (await prepare(chosen)).json()).toMatchObject({ amountCents: 0 });
    reply("POST", stripe + "/v1/subscriptions", { id: "sub_zero", status: "active", latest_invoice: { total: 0, currency: "usd" },
      pending_setup_intent: { client_secret: "seti_fixture_secret_example", status: "requires_confirmation" } });
    expect(await (await intent(chosen)).json()).toMatchObject({ amountCents: 0, type: "setup" });
    expect(stripeCalls("POST", "/v1/coupons")[0]!.form.get("amount_off")).toBe("2400");
  });

  it("charges by card what PayPro's button showed when the card offer has no price of its own", async () => {
    const chosen = { ...selection(), price_list_id: undefined };
    winner.products[0]!.first_cents = 1799;
    offer.products[0]!.first_cents = undefined;
    reply("GET", account + "/stripe/plans", { success: true, data: [{ ...appPlan, firstChargePrice: undefined }] });
    // Another regular price is the card offer's own.
    winner.products[0]!.regular_cents = 1900;
    expect(await (await prepare(chosen)).json()).toMatchObject({ amountCents: 2400 });
    winner.products[0]!.regular_cents = 2400;
    expect(await (await prepare(chosen)).json()).toMatchObject({ provider: "stripe", amountCents: 1799 });
    expect(await (await intent(chosen)).json()).toMatchObject({ amountCents: 1799 });
    expect(stripeCalls("POST", "/v1/coupons")[0]!.form.get("amount_off")).toBe("601");
    offer.currency_display = "EUR";
    await expectError(await prepare(chosen), 403, "FALLBACK_NOT_ALLOWED");
  });

  it("offers the card fallback for equal ISK prices in the two providers' units", async () => {
    winner.currency_display = offer.currency_display = "ISK";
    winner.products[0]!.first_cents = 2788;
    offer.products[0]!.first_cents = 278800;
    reply("GET", account + "/stripe/plans", { success: true, data: [{ ...appPlan, currency: "isk", price: 400000, firstChargePrice: 278800 }] });
    const chosen = { ...selection(), price_list_id: undefined };
    const shown = { ...chosen, use_fallback: undefined };
    expect(await (await prepare(shown)).json()).toMatchObject({ provider: "paypro", amountCents: 2788, fallback: { offerId } });
    expect(await (await prepare(chosen)).json()).toMatchObject({ provider: "stripe", amountCents: 278800, currency: "isk" });
  });

  async function openFrame(reportFailure = false) {
    const owner = { kind: "product_offer", id: winnerId } as const;
    for (const slot of ["paypro_signing_key", "paypro_secret_key", "app_internal_key"]) {
      await vaultPut(env.DB, env, owner, slot, "fixture-" + slot);
    }
    const frame = await post("paypro/mint", {
      ...selection(), kind: "primary", attempt_id: otherAttempt, labels: {},
    }, auth);
    expect(frame.status).toBe(200);
    if (reportFailure) {
      reply("POST", account + "/billing/paypro/technical-failure", { success: true });
      expect((await post("paypro/technical-failure", { attempt_id: otherAttempt, reason: "load_failure" }, auth)).status).toBe(202);
    }
  }

  it("refuses card fallback after payment in the frame, even if a technical failure was reported", async () => {
    await openFrame(true);
    reply("GET", statusUrl, { success: true, data: {
      ...clearStatus, primarySubscription: { provider: "payproglobal", status: "active", providerOrderId: "order-paid" },
      hasPrimarySubscription: true, isPremium: true,
    } });
    await expectError(await intent(selection()), 409, "PURCHASE_ALREADY_ACTIVE");
    expect(stripeCalls()).toHaveLength(0);
    expect(calls.filter(call => call.url.href === statusUrl).at(-1)?.headers.get("Authorization")).toBe(auth.Authorization);
  });

  it("holds a pending PayPro order from the account without a local attempt", async () => {
    reply("GET", statusUrl, { success: true, data: { ...clearStatus, pendingPayproOrder: { orderId: "open-order" } } });
    await expectError(await intent(), 409, "PAYPRO_PENDING");
    expect(stripeCalls()).toHaveLength(0);
  });

  it.each(["active", "trialing", "past_due"])("blocks a PayPro plan with status %s on ordinary card checkout", async status => {
    reply("GET", statusUrl, { primary: { provider: "payproglobal", status } });
    await expectError(await intent(), 409, "PURCHASE_ALREADY_ACTIVE");
    expect(stripeCalls()).toHaveLength(0);
  });

  it("preserves an open PayPro checkout across quotes and on an unreported fallback", async () => {
    await openFrame();
    const anotherQuote = "lgq_other_members";
    await env.DB.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, ?)")
      .bind(anotherQuote, "Another membership", "quote_funnel", "[]").run();
    await expectError(await intent({ quote_id: anotherQuote, ticket: ticket({ q: anotherQuote }) }), 409, "PAYPRO_PENDING");
    await expectError(await intent({ ...selection(), attempt_id: crypto.randomUUID() }), 409, "PAYPRO_PENDING");
    expect((await getAttempt(env.DB, otherAttempt))?.status).toBe("pending");
    expect(stripeCalls()).toHaveLength(0);
  });

  it.each(["matching", "uncorrelated", "invalid date", "missing feed"])(
    "holds the expired checkout when the monetary journal is %s", async kind => {
      await openFrame(true);
      await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now','-10 minutes') WHERE attempt_id = ?")
        .bind(otherAttempt).run();
      const receipt = { attemptId: kind === "uncorrelated" ? null : kind === "invalid date" ? "unrelated" : otherAttempt, orderId: "pp-paid",
        at: kind === "invalid date" ? "2026-02-30T09:00:00Z" : new Date().toISOString(), applied: false };
      reply("GET", statusUrl, { success: true, data: {
        ...clearStatus, payproMonetaryReceipts: kind === "missing feed" ? undefined : [receipt],
      } });
      await expectError(await intent(selection()), 409, "PAYPRO_PENDING");
      expect(stripeCalls()).toHaveLength(0);
      expect((await getAttempt(env.DB, otherAttempt))?.status).toBe("pending");
    });

  it("retires only the reported checkout after a clear account and receipt read", async () => {
    await openFrame(true);
    const pending = { attemptId: "unrelated", quoteId, buyerKey: profile.id, offerId: "another-offer",
      productId, provider: "paypro", kind: "plan", mode: "test", status: "pending" } as const;
    await createAttempt(env.DB, pending);
    await expectError(await intent(selection()), 409, "PAYPRO_PENDING");
    expect((await getAttempt(env.DB, otherAttempt))?.status).toBe("pending");
    await updateAttempt(env.DB, pending.attemptId, { status: "canceled" });
    expect((await intent(selection())).status).toBe(200);
    expect((await getAttempt(env.DB, otherAttempt))?.status).toBe("canceled");
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
  });

  it("keeps a bound PayPro order until the account confirms that exact order and attempt declined", async () => {
    await openFrame(true);
    await updateAttempt(env.DB, otherAttempt, { providerRef: "order-in-frame" });
    const outcome = { orderId: "order-in-frame", at: new Date().toISOString(), outcome: "declined" };
    reply("GET", statusUrl, { success: true, data: { ...clearStatus, payproOrderOutcomes: [{ ...outcome, attemptId: "another" }] } });
    await expectError(await intent(selection()), 409, "PAYPRO_PENDING");
    expect(stripeCalls()).toHaveLength(0);
    reply("GET", statusUrl, { success: true, data: { ...clearStatus, payproOrderOutcomes: [{ ...outcome, attemptId: otherAttempt }] } });
    expect((await intent(selection())).status).toBe(200);
    expect((await getAttempt(env.DB, otherAttempt))?.status).toBe("canceled");
  });

  it("rechecks the account before replaying a payable card confirmation", async () => {
    expect((await intent(selection())).status).toBe(200);
    reply("GET", statusUrl, { success: true, data: { ...clearStatus, pendingPayproOrder: { orderId: "paid-in-frame" } } });
    await expectError(await intent(selection()), 409, "PAYPRO_PENDING");
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
  });

  it("holds a fallback with an unassigned monetary receipt and no recorded source checkout", async () => {
    reply("GET", statusUrl, { success: true, data: { ...clearStatus, payproMonetaryReceipts: [
      { attemptId: null, orderId: "order-awaiting-projection", at: new Date().toISOString(), applied: false },
    ] } });
    await expectError(await intent(selection()), 409, "PAYPRO_PENDING");
    expect(stripeCalls()).toHaveLength(0);
  });

  it("allows a reported, clear attempt despite an unrelated past PayPro purchase", async () => {
    await createAttempt(env.DB, { attemptId: "last-year", buyerKey: profile.id, quoteId, offerId: winnerId, productId: winnerProduct,
      kind: "plan", provider: "paypro", mode: "test", status: "succeeded", providerRef: "old-order" });
    await openFrame(true);
    reply("GET", statusUrl, { success: true, data: { ...clearStatus, payproMonetaryReceipts: [
      { attemptId: "last-year", orderId: "old-order", at: "2025-01-01T12:00:00Z", applied: true },
    ] } });
    expect((await intent(selection())).status).toBe(200);
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
  });

  it("refuses an unavailable account status before Stripe", async () => {
    reply("GET", statusUrl, {}, 503);
    await expectError(await intent(selection()), 503, "STATUS_UNAVAILABLE");
    expect(stripeCalls()).toHaveLength(0);
  });

  it("cannot skip the paying account's guard by switching to an email-only fallback", async () => {
    await openFrame();
    offer.payment_settings = { identity: "email", plan_source: "offer" };
    await expectError(await intent({ ...selection(), email: profile.email }, {}), 403, "FALLBACK_NOT_ALLOWED");
    expect(stripeCalls()).toHaveLength(0);
  });

  it("charges the matching Stripe product and list on the fallback offer's own connection", async () => {
    offer.products.unshift({ ...item, id: "lgpi_unrelated", app_plan_id: "other-plan" });
    offer.price_lists.unshift({ id: winnerSale, name: "Discount", key: "other", items: [
      { product_id: productId, provider_ref: "wrong-coupon", price_cents: 10 },
    ] });
    const original = selection();
    const preview = await prepare(original);
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ provider: "stripe", amountCents: 800, publishableKey, appPlanId: appPlan._id });
    expect(read.mock.calls.map(([, , id]) => id)).toEqual([winnerId, offerId]);
    reply("POST", stripe + "/v1/subscriptions", { ...subscription, latest_invoice: { ...subscription.latest_invoice, total: 800 } });
    const payment = await intent(original);
    expect(payment.status).toBe(200);
    expect(await payment.json()).toMatchObject({ amountCents: 800, subscriptionId: subscription.id });
    const [creation] = stripeCalls("POST", "/v1/subscriptions");
    expect(creation!.headers.get("Authorization")).toBe("Bearer " + secretKey);
    expect(creation!.form.get("discounts[0][coupon]")).toBe("coupon_month");
    expect(creation!.form.get("items[0][price]")).toBe(appPlan.stripePriceId);
    const saved = await getAttempt(env.DB, attempt);
    expect(saved).toMatchObject({ offerId, productId, provider: "stripe" });
    expect(JSON.parse(saved!.resultJson!)).toMatchObject({ priceListId: sale });
    expect((await intent(original)).status).toBe(200);
    await expectError(await intent({ price_list_id: sale }), 403, "FALLBACK_NOT_ALLOWED");
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
  });

  it("finalizes the card attempt at its charged amount after the original ticket and sale expire during the bank check", async () => {
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const original = { ...selection(), ticket: ticket({ o: winnerId, pl: [winnerSale], exp: now() + 30 }) };
    reply("POST", stripe + "/v1/subscriptions", { ...subscription, latest_invoice: { ...subscription.latest_invoice, total: 800 } });
    const response = await intent(original);
    expect(response.status).toBe(200);
    const confirmation = await response.json<{ amountCents: number; finalize_token: string }>();
    expect(confirmation.amountCents).toBe(800);

    clock.mockReturnValue(start + 60_000);
    winner.price_lists = [];
    offer.price_lists = [];
    await expectError(await prepare(original), 403, "OFFER_TICKET_INVALID");
    paidInvoice(800);
    const paid = await finalize(confirmation.finalize_token);
    expect(paid.status).toBe(200);
    expect(await paid.json()).toMatchObject({ transactionId: subscription.id, amountCents: 800, planId: appPlan._id });
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ status: "succeeded", offerId, productId, amountCents: 800 });
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
  });

  it.each([
    ["missing original", undefined, "exit", winnerSale], ["missing fallback", "exit", undefined, winnerSale],
    ["both missing", undefined, undefined, winnerSale], ["no matching key", "exit", "other", winnerSale],
    ["no selected list", "exit", "exit", undefined],
  ])("uses the card offer's own first price, never its regular price, for %s, including for a first-time buyer", async (_name, sourceKey, fallbackKey, selectedList) => {
    winner.price_lists[0]!.key = sourceKey;
    offer.price_lists[0]!.key = fallbackKey;
    const original = { ...selection(), price_list_id: selectedList };
    const preview = await prepare(original);
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ provider: "stripe", amountCents: 650 });
    const payment = await intent(original);
    expect(payment.status).toBe(200);
    expect(await payment.json()).toMatchObject({ amountCents: 650 });
    const [creation] = stripeCalls("POST", "/v1/subscriptions");
    expect(creation!.form.get("items[0][price]")).toBe(appPlan.stripePriceId);
    // S0-0342, S0-0347: the card offer's own price holds, never the regular one.
    expect(stripeCalls("POST", "/v1/coupons")[0]!.form.get("amount_off")).toBe("1750");
  });

  it.each([["prepare", prepare], ["intent", intent]] as const)("%s verifies the original ticket, product and list before switching", async (_name, send) => {
    const original = selection();
    await expectError(await send({ ...original, ticket: undefined }), 403, "OFFER_TICKET_INVALID");
    await expectError(await send({ ...original, offer_id: offerId }), 403, "OFFER_TICKET_INVALID");
    await expectError(await send({ ...original, price_list_id: sale }), 403, "PRICE_LIST_NOT_ALLOWED");
    expect(read).not.toHaveBeenCalled();
    await expectError(await send({ ...original, product_id: productId }), 404, "PRODUCT_NOT_FOUND");
    winner.price_lists[0]!.items = [];
    await expectError(await send(original), 403, "PRICE_LIST_NOT_ALLOWED");
    expect(read.mock.calls.map(([, , id]) => id)).toEqual([winnerId, winnerId]);
    expect(fetchRouter).not.toHaveBeenCalled();
    expect(await getAttempt(env.DB, attempt)).toBeNull();
  });

  it.each([["prepare", prepare], ["intent", intent]] as const)("%s rejects an unconfigured fallback, a different plan or provider, and an unusable matching list", async (_name, send) => {
    const original = selection();
    delete winner.payment_settings!.fallback_offer_id;
    await expectError(await send(original), 403, "FALLBACK_NOT_ALLOWED");
    winner.payment_settings!.fallback_offer_id = offerId;
    offer.products[0]!.app_plan_id = "unrelated";
    await expectError(await send(original), 403, "FALLBACK_NOT_ALLOWED");
    offer.products[0]!.app_plan_id = appPlan._id;
    offer.provider = "paypro";
    await expectError(await send(original), 403, "FALLBACK_NOT_ALLOWED");
    offer.provider = "stripe";
    offer.price_lists[0]!.items = [];
    await expectError(await send(original), 403, "PRICE_LIST_NOT_ALLOWED");
    expect(fetchRouter).not.toHaveBeenCalled();
  });
});

describe("G5 PayPal through Stripe (walk-fit)", () => {
  const methods = (call: Call) => [...call.form.entries()]
    .filter(([key]) => key.startsWith("payment_settings[payment_method_types]")).map(([, value]) => value);

  it("is off by default: the subscription accepts card and Link only", async () => {
    expect((await intent()).status).toBe(200);
    expect(methods(stripeCalls("POST", "/v1/subscriptions")[0]!)).toEqual(["card", "link"]);
  });

  it("adds PayPal to the subscription and hands the tick and layout to the payment form when the offer picks them", async () => {
    offer.wallets = { apple_pay: false, google_pay: false, paypal: true, layout: "choice" } as typeof offer.wallets;
    const prepared = await prepare({ price_list_id: sale });
    expect((await prepared.json<{ wallets: unknown }>()).wallets).toEqual({ apple_pay: false, google_pay: false, paypal: true, layout: "choice" });
    expect((await intent()).status).toBe(200);
    expect(methods(stripeCalls("POST", "/v1/subscriptions")[0]!)).toEqual(["card", "link", "paypal"]);
  });

  // Review-4 M2: Stripe's reply when the account has PayPal turned off (TEST account probe, tracker 08:50Z).
  const paypalOff = {
    error: {
      code: "payment_intent_invalid_parameter", type: "invalid_request_error", param: "payment_method_types",
      message: "The payment method type \"paypal\" is invalid. Please ensure the provided type is activated in your dashboard " +
        "(https://dashboard.stripe.com/account/payments/settings) and your account is enabled for any preview features that you are trying to use.",
    },
  };
  const createsInOrder = (...answers: { body: unknown; status: number }[]) => {
    let index = 0;
    routes.set("POST " + stripe + "/v1/subscriptions", () => {
      const answer = answers[Math.min(index++, answers.length - 1)]!;
      return Response.json(answer.body, { status: answer.status });
    });
  };

  it("retries once without PayPal when Stripe says PayPal is not turned on, so card and wallets still work, and warns the operator once", async () => {
    offer.wallets = { apple_pay: true, google_pay: false, paypal: true } as typeof offer.wallets;
    createsInOrder({ body: paypalOff, status: 400 }, { body: subscription, status: 200 });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failed = vi.spyOn(console, "error").mockImplementation(() => {});
    const alert = vi.spyOn(slack, "postDynAlert").mockResolvedValue(true);
    const response = await intent();
    expect(response.status).toBe(200);
    const { finalize_token: _token, ...confirmation } = await response.json<typeof success & { finalize_token: string }>();
    expect(confirmation).toEqual(success);
    const creates = stripeCalls("POST", "/v1/subscriptions");
    expect(creates.map(methods)).toEqual([["card", "link", "paypal"], ["card", "link"]]);
    const key = `pw-sub-member_42-app_membership-${attempt}`;
    expect(creates.map(call => call.headers.get("Idempotency-Key"))).toEqual([key, key + "-np"]);
    // Everything else in the create (price, coupon, labels, attempt marker) is sent unchanged.
    const rest = (call: Call) => [...call.form.entries()].filter(([name]) => !name.startsWith("payment_settings[payment_method_types]"));
    expect(rest(creates[1]!)).toEqual(rest(creates[0]!));
    expect(alert).toHaveBeenCalledExactlyOnceWith(env, "Stripe checkout needs attention", {
      operation: "intent", code: "PAYPAL_NOT_ACTIVE", offerId,
      note: "PayPal is ticked on this offer but the Stripe account has PayPal turned off. Checkout offered card and wallets without PayPal.",
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(failed).not.toHaveBeenCalled();
  });

  it("sends the Slack warning once per offer in a worker, and logs the console line on every affected request", async () => {
    offer.wallets = { apple_pay: false, google_pay: false, paypal: true } as typeof offer.wallets;
    const ok = { body: subscription, status: 200 };
    createsInOrder({ body: paypalOff, status: 400 }, ok, { body: paypalOff, status: 400 }, ok);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const alert = vi.spyOn(slack, "postDynAlert").mockResolvedValue(true);
    expect((await intent()).status).toBe(200);
    expect((await intent({ attempt_id: otherAttempt })).status).toBe(200);
    expect(stripeCalls("POST", "/v1/subscriptions").map(methods)).toEqual([
      ["card", "link", "paypal"], ["card", "link"], ["card", "link", "paypal"], ["card", "link"],
    ]);
    expect(alert.mock.calls.map(call => (call[2] as { code: string; offerId: string }))).toEqual([
      expect.objectContaining({ code: "PAYPAL_NOT_ACTIVE", offerId }),
    ]);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("does not retry a PayPal error on an offer without the PayPal tick", async () => {
    createsInOrder({ body: paypalOff, status: 400 }, { body: subscription, status: 200 });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(slack, "postDynAlert").mockResolvedValue(true);
    await expectError(await intent(), 502, "SUBSCRIPTION_CREATE_FAILED");
    expect(stripeCalls("POST", "/v1/subscriptions").map(methods)).toEqual([["card", "link"]]);
  });

  it("does not retry other create errors on an offer with the PayPal tick", async () => {
    const declined = { error: { code: "parameter_invalid_empty", type: "invalid_request_error", message: "Invalid price." } };
    offer.wallets = { apple_pay: false, google_pay: false, paypal: true } as typeof offer.wallets;
    createsInOrder({ body: declined, status: 400 }, { body: subscription, status: 200 });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const alert = vi.spyOn(slack, "postDynAlert").mockResolvedValue(true);
    await expectError(await intent(), 502, "SUBSCRIPTION_CREATE_FAILED");
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
    expect(alert.mock.calls.map(call => (call[2] as { code: string }).code)).toEqual(["SUBSCRIPTION_CREATE_FAILED"]);
  });

  it("fails as before when the retry without PayPal also fails, and never tries a third time", async () => {
    offer.wallets = { apple_pay: false, google_pay: false, paypal: true } as typeof offer.wallets;
    createsInOrder({ body: paypalOff, status: 400 }, { body: paypalOff, status: 400 });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const alert = vi.spyOn(slack, "postDynAlert").mockResolvedValue(true);
    await expectError(await intent(), 502, "SUBSCRIPTION_CREATE_FAILED");
    expect(stripeCalls("POST", "/v1/subscriptions").map(methods)).toEqual([["card", "link", "paypal"], ["card", "link"]]);
    expect(alert.mock.calls.map(call => (call[2] as { code: string }).code)).toEqual(["PAYPAL_NOT_ACTIVE", "SUBSCRIPTION_CREATE_FAILED"]);
  });
});

describe("Stripe intent", () => {
  it("creates the customer and deferred subscription on the offer connection, stores the result and numeric test quote", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.now());
    const testToken = await mintTestToken((await testVisitSecret(env))!, quoteId, {}, now());
    const terms = "2026-12-07T09:30:00Z";
    const response = await intent({
      terms_accepted_at: terms, payment_method: "pm_do_not_attach",
      labels: { card_funding: "credit", site_host: "body.example.test", userId: "other", fbp: "fb-trace",
        ab_variant: "control", utm_source: "  search  ", tiktok_event_id: "spoofed", ltv13_value: "99", surprise: "drop" },
    }, { ...auth, "x-lg-test": testToken });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const { finalize_token, ...confirmation } = await response.json<typeof success & { finalize_token: string }>();
    expect(finalize_token).toBe(expectedFinalizeToken(now() + 86_400));
    expect(confirmation).toEqual(success);
    expect(calls.find(call => call.url.href === account + "/users/profile")?.headers.get("Authorization")).toBe(auth.Authorization);
    expect(stripeCalls().map(call => call.method + " " + call.url.pathname)).toEqual([
      "GET /v1/customers/search", "POST /v1/customers", "GET /v1/subscriptions", "POST /v1/subscriptions",
    ]);
    for (const call of stripeCalls()) expect(call.headers.get("Authorization")).toBe("Bearer " + secretKey);
    const [lookup, customer, list, sub] = stripeCalls();
    expect(lookup!.url.searchParams.get("query")).toBe("metadata['userId']:'member_42'");
    expect(lookup!.url.searchParams.get("limit")).toBe("2");
    expect(customer!.headers.get("Idempotency-Key")).toBe("pw-cust-member_42");
    expect(Object.fromEntries(customer!.form)).toEqual({
      email: profile.email, "metadata[userId]": profile.id, "metadata[appPlatform]": "web_funnel",
      "metadata[funnel_source]": "joinv4", "metadata[site_host]": "checkout.example.test", "metadata[utm_source]": "search",
      "metadata[origin]": "movetogether-payment", "metadata[signupIp]": auth["cf-connecting-ip"], "metadata[termsAcceptedAt]": terms,
    });
    expect(list!.url.searchParams.get("customer")).toBe("cus_member");
    expect(list!.url.searchParams.get("status")).toBe("all");
    expect(sub!.headers.get("Idempotency-Key")).toBe(`pw-sub-member_42-app_membership-${attempt}`);
    expect(sub!.form.getAll("expand[]")).toEqual(["latest_invoice.confirmation_secret", "pending_setup_intent"]);
    expect(Object.fromEntries(sub!.form)).toMatchObject({
      customer: "cus_member", "items[0][price]": "price_catalog", payment_behavior: "default_incomplete",
      "metadata[pwAttemptId]": attempt, "metadata[userId]": profile.id, "metadata[planId]": appPlan._id,
      "metadata[origin]": fixedLabels.origin, "metadata[category]": "primary", "metadata[plan_type]": "4_week",
      "metadata[card_funding]": "credit", "metadata[ab_variant]": "control", "metadata[fbp]": "fb-trace",
      "metadata[tiktok_event_id]": "static-event", "metadata[site_host]": "checkout.example.test",
    });
    for (const key of ["metadata[surprise]", "metadata[ltv13_value]", "default_payment_method", "payment_method", "trial_period_days"]) {
      expect(sub!.form.has(key)).toBe(false);
    }
    expect(await getAttempt(env.DB, attempt)).toMatchObject({
      quoteId, buyerKey: profile.id, test: 1, mode: "test", provider: "stripe", kind: "plan", status: "requires_payment",
      providerRef: subscription.id, amountCents: 2400, currency: "usd",
      resultJson: JSON.stringify({ ...confirmation, priceListId: null, plan: checkedPlan }),
    });
  });

  it("checks only the PaymentIntent on a stored replay and rejects reuse by another buyer or selection", async () => {
    const start = now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start * 1000);
    const original = await intent();
    expect(original.status).toBe(200);
    expect(await original.json()).toEqual({ ...success, finalize_token: expectedFinalizeToken(start + 86_400) });
    const stripeCount = stripeCalls().length;
    clock.mockReturnValue((start + 60) * 1000);
    const replay = await intent();
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ ...success, finalize_token: expectedFinalizeToken(start + 60 + 86_400) });
    expect(JSON.parse((await getAttempt(env.DB, attempt))!.resultJson!)).toEqual({ ...success, priceListId: null, plan: checkedPlan });
    reply("GET", account + "/users/profile", { success: true, data: { user: { id: "another", email: "another@example.test" } } });
    await expectError(await intent(), 403, "ATTEMPT_NOT_OWNER");
    offer.products.push({ ...item, id: "lgpi_other" });
    reply("GET", account + "/users/profile", { success: true, data: { user: profile } });
    await expectError(await intent({ product_id: "lgpi_other" }), 403, "ATTEMPT_NOT_OWNER");
    expect(stripeCalls().slice(stripeCount).map(call => [call.method, call.url.pathname])).toEqual([
      ["GET", "/v1/payment_intents/pi_fixture"],
    ]);
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
  });

  it("refuses a second attempt while the first buyer's Stripe create is in flight", async () => {
    let started!: () => void;
    let release!: () => void;
    const inStripe = new Promise<void>(resolve => { started = resolve; });
    const resume = new Promise<void>(resolve => { release = resolve; });
    routes.set("POST " + stripe + "/v1/subscriptions", async () => {
      started();
      await resume;
      return Response.json(subscription);
    });
    const first = intent();
    try {
      await inStripe;
      const second = await intent({ attempt_id: otherAttempt });
      await expectError(second, 409, "PURCHASE_IN_PROGRESS");
      expect(await getAttempt(env.DB, otherAttempt)).toBeNull();
    } finally {
      release();
      expect((await first).status).toBe(200);
    }
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
  });

  it("finalizes and replays with the proofs returned by the two intent responses", async () => {
    const fresh = await (await intent()).json<{ finalize_token: string }>();
    const retry = await (await intent()).json<{ finalize_token: string }>();
    paidInvoice(2400);
    const paid = await finalize(retry.finalize_token);
    expect(paid.status).toBe(200);
    const receipt = await paid.json();
    expect(receipt).toMatchObject({ transactionId: subscription.id, amountCents: 2400, scheduled: "none-needed" });
    const count = stripeCalls().length;
    const replay = await finalize(fresh.finalize_token);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(receipt);
    expect(stripeCalls()).toHaveLength(count);
  });

  it.each(["email", "app_account"] as const)("recovers a %s purchase using the attempt-bound HttpOnly proof and replays after a lost response", async identity => {
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    offer.payment_settings = { ...offer.payment_settings, identity };
    const headers = identity === "app_account" ? auth : {};
    const created = await intent({ email: profile.email }, headers);
    const cookie = created.headers.get("Set-Cookie");
    expect(created.status).toBe(200);
    expect(cookie).toMatch(/; HttpOnly\b/i);
    expect(cookie).toMatch(/; Secure\b/i);
    expect(cookie).toMatch(/; SameSite=Strict\b/i);
    expect(cookie).toMatch(/; Max-Age=86400\b/i);
    expect(cookie).toMatch(/; Path=\/lg\/dyn\/pay\/stripe\/finalize(?:;|$)/);
    expect(cookie).not.toMatch(/; Domain=/i);
    const session = { ...headers, Cookie: cookie!.split(";")[0]! };
    const pending = { attempt_id: attempt, subscription_id: subscription.id };
    await expectError(await post("stripe/finalize", pending, headers), 403, "FINALIZE_NOT_OWNER");
    await expectError(await post("stripe/finalize", { ...pending, finalize_token: "malformed" }, session), 403, "FINALIZE_NOT_OWNER");
    await expectError(await post("stripe/finalize", { ...pending, quote_id: "another-quote" }, session), 403, "FINALIZE_NOT_OWNER");
    const other = await intent({ email: profile.email, attempt_id: otherAttempt }, headers);
    expect(other.status).toBe(200);
    const otherName = other.headers.get("Set-Cookie")!.split("=")[0]!;
    const switched = { ...headers, Cookie: otherName + session.Cookie.slice(session.Cookie.indexOf("=")) };
    await expectError(await post("stripe/finalize", { ...pending, attempt_id: otherAttempt }, switched), 403, "FINALIZE_NOT_OWNER");
    if (identity === "app_account") {
      await expectError(await post("stripe/finalize", pending, { Cookie: session.Cookie }), 401, "ACCOUNT_MISSING");
    } else {
      await expectError(await post("stripe/finalize", { ...pending, email: "other@example.test" }, session), 403, "FINALIZE_NOT_OWNER");
    }
    paidInvoice(2400);
    const paid = await post("stripe/finalize", pending, session);
    expect(paid.status).toBe(200);
    const writes = stripeCalls("POST").length;
    const replay = await post("stripe/finalize", pending, session);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(await paid.json());
    expect(stripeCalls("POST")).toHaveLength(writes);
    clock.mockReturnValue(start + 86_400_000);
    await expectError(await post("stripe/finalize", pending, session), 403, "FINALIZE_NOT_OWNER");
  });

  it.each(["active", "trialing"])("blocks an existing primary in %s status before canceling or creating", async status => {
    reply("GET", stripe + "/v1/subscriptions", { has_more: false, data: [
      { id: "sub_retry", status: "incomplete", metadata: { category: "primary" } },
      { id: "sub_healthy", status, metadata: { category: "primary" } },
    ] });
    await expectError(await intent(), 409, "PURCHASE_ALREADY_ACTIVE");
    expect(stripeCalls("DELETE")).toHaveLength(0);
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(0);
  });

  it("refreshes the oldest matching customer and cancels incomplete and past-due primaries before create", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    reply("GET", stripe + "/v1/customers/search", { data: [{ id: "cus_new", created: 20 }, { id: "cus_old", created: 10 }] });
    reply("POST", stripe + "/v1/customers/cus_old", { id: "cus_old" });
    reply("GET", stripe + "/v1/subscriptions", { has_more: false, data: [
      { id: "sub_incomplete", status: "incomplete", metadata: { category: "primary" } },
      { id: "sub_due", status: "past_due", metadata: { category: "primary", planId: appPlan._id } },
      { id: "sub_addon", status: "active", metadata: { category: "special" } },
    ] });
    reply("GET", stripe + "/v1/subscriptions/sub_incomplete", { id: "sub_incomplete", status: "incomplete" });
    reply("GET", stripe + "/v1/subscriptions/sub_due", { id: "sub_due", status: "past_due" });
    reply("DELETE", stripe + "/v1/subscriptions/sub_incomplete", { id: "sub_incomplete", status: "canceled" });
    reply("DELETE", stripe + "/v1/subscriptions/sub_due", { id: "sub_due", status: "canceled" });
    const response = await intent();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ firstPurchase: "returning" });
    expect(stripeCalls().map(call => call.method + " " + call.url.pathname)).toEqual([
      "GET /v1/customers/search", "POST /v1/customers/cus_old", "GET /v1/subscriptions",
      "GET /v1/subscriptions/sub_incomplete", "DELETE /v1/subscriptions/sub_incomplete",
      "GET /v1/subscriptions/sub_due", "DELETE /v1/subscriptions/sub_due", "POST /v1/subscriptions",
    ]);
    expect(stripeCalls("POST", "/v1/subscriptions")[0]!.form.get("customer")).toBe("cus_old");
    expect(JSON.parse(log.mock.calls[0]![0])).toMatchObject({
      retryablesCanceled: 2, retryablesCancelFailed: 0, cleanupFailed: false, customerRefreshFailed: false,
    });
  });

  it("retires the stored confirmation when a later attempt replaces its incomplete subscription", async () => {
    expect((await intent()).status).toBe(200);
    reply("GET", stripe + "/v1/subscriptions", { has_more: false, data: [
      { ...subscription, metadata: { userId: profile.id, planId: appPlan._id, category: "primary", pwAttemptId: attempt } },
    ] });
    reply("GET", stripe + "/v1/subscriptions/" + subscription.id, subscription);
    reply("DELETE", stripe + "/v1/subscriptions/" + subscription.id, { id: subscription.id, status: "canceled" });
    reply("POST", stripe + "/v1/subscriptions", { ...subscription, id: "sub_replacement" });
    expect((await intent({ attempt_id: otherAttempt })).status).toBe(200);
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ status: "canceled", resultJson: null });
    await expectError(await intent(), 409, "ATTEMPT_SUPERSEDED");
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(2);
  });

  it("creates a one-time branch-B coupon once under the subscription key's coupon suffix", async () => {
    reply("GET", account + "/stripe/plans", { success: true, data: [{ ...appPlan, firstChargePrice: 900 }] });
    for (let i = 0; i < 2; i++) {
      const response = await intent();
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ amountCents: 900 });
    }
    const [coupon] = stripeCalls("POST", "/v1/coupons");
    const [sub] = stripeCalls("POST", "/v1/subscriptions");
    expect(stripeCalls("POST", "/v1/coupons")).toHaveLength(1);
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
    expect(coupon!.headers.get("Idempotency-Key")).toBe(`pw-sub-member_42-app_membership-${attempt}-coupon`);
    expect(Object.fromEntries(coupon!.form)).toEqual({ amount_off: "1500", currency: "usd", duration: "once", name: "4-week first-time discount" });
    expect(sub!.form.get("discounts[0][coupon]")).toBe("coupon_intro");
    expect(sub!.form.get("metadata[is_first_time]")).toBe("true");
    expect(sub!.form.get("metadata[ab_variant]")).toBe("unset");
  });

  it.each([[false, 2500, "501"], [true, 2500, "501"], [false, 0, null]] as const)("charges the app plan's own first price (renews into another plan %s, first %s)", async (another, first, extra) => {
    const renewal = { ...item, id: "lgpi_renewal", app_plan_id: "app_renewal" };
    if (another) offer.products = [{ ...item, renews_into: renewal.id, plan_type_label: "1_week_trial" }, renewal];
    reply("GET", account + "/stripe/plans", { success: true, data: [
      { ...appPlan, intervalCount: another ? 1 : 4, price: 1999, firstChargePrice: first }, { ...appPlan, _id: renewal.app_plan_id },
    ] });
    reply("GET", stripe + "/v1/prices/" + appPlan.stripePriceId, { product: "prod_plan" });
    expect(await (await prepare()).json()).toMatchObject({ amountCents: first });
    if (!first) return;
    expect(await (await intent()).json()).toMatchObject({ amountCents: first });
    const form = stripeCalls("POST", "/v1/subscriptions")[0]!.form;
    expect(form.get("items[0][price]")).toBe(appPlan.stripePriceId);
    expect(form.get("add_invoice_items[0][price_data][unit_amount]")).toBe(extra);
  });

  it.each([[1799], [undefined]])("shows and charges the typed 8.00 over the app plan's own price (its first %s)", async firstChargePrice => {
    offer.products = [{ ...item, first_cents: 800 }];
    reply("GET", account + "/stripe/plans", { success: true, data: [{ ...appPlan, price: 2999, firstChargePrice }] });
    expect(await (await prepare()).json()).toMatchObject({ amountCents: 800 });
    expect(await (await intent()).json()).toMatchObject({ amountCents: 800 });
    expect(stripeCalls("POST", "/v1/coupons")[0]!.form.get("amount_off")).toBe("2199");
  });

  it("names the app's regular prices when the typed ones differ, and nothing when they agree (S0-0383)", async () => {
    const renewal = { ...item, id: "lgpi_renewal", app_plan_id: "app_renewal", regular_cents: 4000 };
    offer.products = [{ ...item, regular_cents: 2499, first_cents: 999, renews_into: renewal.id, plan_type_label: "1_week_trial" }, renewal];
    const app = (price: number, next: number) => reply("GET", account + "/stripe/plans", { success: true, data: [
      { ...appPlan, intervalCount: 1, price }, { ...appPlan, _id: renewal.app_plan_id, price: next }] });
    app(2999, 4500);
    expect(await (await prepare()).json()).toMatchObject({ amountCents: 999, regularCents: 2999, renewalCents: 4500 });
    clearPlanCache();
    app(2499, 4000);
    expect(Object.keys(await (await prepare()).json() as object).filter(key => /^(regular|renewal)Cents$/.test(key))).toEqual([]);
  });

  it("charges the typed 35.00, not the app's own first price ID of 39.99 (S0-0379)", async () => {
    offer.products = [{ ...item, first_cents: 3500 }];
    reply("GET", account + "/stripe/plans", { success: true, data: [{ ...appPlan, price: 2999, firstChargePrice: 3999, metadata: { intro_stripe_price_id: "price_intro_3999" } }] });
    reply("GET", stripe + "/v1/prices/" + appPlan.stripePriceId, { product: "prod_plan" });
    expect(await (await prepare()).json()).toMatchObject({ amountCents: 3500 });
    expect(await (await intent()).json()).toMatchObject({ amountCents: 3500 });
    const form = stripeCalls("POST", "/v1/subscriptions")[0]!.form;
    expect(form.get("items[0][price]")).toBe(appPlan.stripePriceId);
    expect(form.get("add_invoice_items[0][price_data][unit_amount]")).toBe("501");
  });

  it("charges the lower first payment of a plan that renews into another plan", async () => {
    const renewal = { ...item, id: "lgpi_renewal", app_plan_id: "app_renewal" };
    offer.products = [{ ...item, renews_into: renewal.id, plan_type_label: "1_week_trial" }, renewal];
    reply("GET", account + "/stripe/plans", { success: true, data: [
      { ...appPlan, intervalCount: 1, price: 5999, firstChargePrice: 4999 }, { ...appPlan, _id: renewal.app_plan_id },
    ] });
    const response = await intent();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ amountCents: 4999, currency: "usd" });
    expect(stripeCalls("POST", "/v1/coupons")[0]!.form.get("amount_off")).toBe("1000");
    const form = stripeCalls("POST", "/v1/subscriptions")[0]!.form;
    expect(form.get("discounts[0][coupon]")).toBe("coupon_intro");
    expect(form.get("metadata[transitions_to]")).toBe(renewal.app_plan_id);
  });

  it("resolves the renewal by product ID, applies the authorized coupon, and uses the zero invoice's setup secret", async () => {
    const renewal = { ...item, id: "lgpi_renewal", app_plan_id: "app_renewal" };
    offer.products = [{ ...item, renews_into: renewal.id, plan_type_label: "1_week_trial" }, renewal];
    reply("GET", account + "/stripe/plans", { success: true, data: [
      { ...appPlan, intervalCount: 1 }, { ...appPlan, _id: renewal.app_plan_id },
    ] });
    reply("POST", stripe + "/v1/subscriptions", {
      id: "sub_free", status: "active", latest_invoice: { total: 0, currency: "eur" },
      pending_setup_intent: { client_secret: "seti_fixture_secret_example", status: "requires_confirmation" },
    });
    const response = await intent({ price_list_id: sale, amountCents: 9999 });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ...success, subscriptionId: "sub_free", type: "setup", clientSecret: "seti_fixture_secret_example", amountCents: 0, currency: "eur",
      finalize_token: expect.any(String),
    });
    const form = stripeCalls("POST", "/v1/subscriptions")[0]!.form;
    expect(form.get("discounts[0][coupon]")).toBe("coupon_month");
    expect(form.get("metadata[applied_coupon_id]")).toBe("coupon_month");
    expect(form.get("metadata[transitions_to]")).toBe(renewal.app_plan_id);
    expect(stripeCalls("POST", "/v1/coupons")).toHaveLength(0);
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ amountCents: 0, currency: "eur" });
  });

  it("requires app authorization before Stripe and reads the offer's unsuffixed secret key", async () => {
    await expectError(await intent({}, {}), 401, "ACCOUNT_MISSING");
    expect(fetchRouter).not.toHaveBeenCalled();
    await vaultDelete(env.DB, vaultOwner, "stripe_secret_key");
    await vaultPut(env.DB, env, vaultOwner, "stripe_secret_key_test", "wrong-slot");
    await expectError(await intent(), 503, "OFFER_KEYS_MISSING");
    expect(stripeCalls()).toHaveLength(0);
  });

  it("uses both vault keys belonging to the offer selected by the ticket", async () => {
    const selected = { ...offer, id: "lgpo_second_connection" };
    offers.set(selected.id, selected);
    const owner = { kind: "product_offer", id: selected.id } as const;
    await vaultPut(env.DB, env, owner, "stripe_publishable_key", "second-public-fixture");
    await vaultPut(env.DB, env, owner, "stripe_secret_key", "second-private-fixture");
    const selection = { offer_id: selected.id, ticket: ticket({ o: selected.id }) };
    const prepared = await prepare(selection);
    expect(prepared.status).toBe(200);
    expect(await prepared.json()).toMatchObject({ publishableKey: "second-public-fixture" });
    expect((await intent(selection)).status).toBe(200);
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
    for (const call of stripeCalls()) expect(call.headers.get("Authorization")).toBe("Bearer second-private-fixture");
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ offerId: selected.id });
  });

  it("supports normalized email identity and offer-owned pricing without an app token", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.now());
    offer.payment_settings = { identity: "email", plan_source: "offer" };
    const response = await intent({ email: "  O'Neil@Example.Test  " }, {});
    expect(response.status).toBe(200);
    expect(await response.json()).toHaveProperty("finalize_token", expectedFinalizeToken(now() + 86_400, "o'neil@example.test"));
    expect(calls).toEqual(stripeCalls());
    expect(stripeCalls("GET", "/v1/customers/search")).toHaveLength(0);
    const customer = stripeCalls("POST", "/v1/customers")[0]!;
    expect(customer.form.get("email")).toBe("o'neil@example.test");
    expect(customer.form.has("metadata[userId]")).toBe(false);
    const sub = stripeCalls("POST", "/v1/subscriptions")[0]!;
    expect(sub.form.get("items[0][price]")).toBe(item.provider_ref);
    expect(sub.form.has("metadata[userId]")).toBe(false);
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ buyerKey: "o'neil@example.test" });
  });

  it("keeps an unverified email purchase off the existing customer and its saved card", async () => {
    offer.payment_settings = { identity: "email", plan_source: "offer" };
    reply("GET", stripe + "/v1/customers/search", { data: [{ id: "cus_existing", created: 1 }] });
    reply("POST", stripe + "/v1/customers/cus_existing", { id: "cus_existing" });
    const purchase = await intent({ email: profile.email, labels: { utm_source: "new-purchase" } }, {});
    expect(purchase.status).toBe(200);
    expect(stripeCalls("POST", "/v1/customers/cus_existing")).toHaveLength(0);
    expect(stripeCalls("POST", "/v1/subscriptions")[0]!.form.get("customer")).toBe("cus_member");
    expect((await intent({ email: profile.email }, {})).status).toBe(200);
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
    expect((await intent({ email: profile.email, attempt_id: otherAttempt }, {})).status).toBe(200);
    const keys = stripeCalls("POST", "/v1/customers").map(call => call.headers.get("Idempotency-Key"));
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(2);
  });

  it("isolates concurrent attempts using the same typed email and serializes requests for the same attempt", async () => {
    offer.payment_settings = { identity: "email", plan_source: "offer" };
    let started!: () => void;
    let release!: () => void;
    const entered = new Promise<void>(resolve => { started = resolve; });
    const resume = new Promise<void>(resolve => { release = resolve; });
    routes.set("POST " + stripe + "/v1/subscriptions", async () => {
      if (stripeCalls("POST", "/v1/subscriptions").length === 1) {
        started();
        await resume;
      }
      return Response.json(subscription);
    });
    const first = intent({ email: profile.email }, {});
    try {
      await entered;
      await expectError(await intent({ email: profile.email }, {}), 409, "PURCHASE_IN_PROGRESS");
      expect((await intent({ email: profile.email, attempt_id: otherAttempt }, {})).status).toBe(200);
    } finally {
      release();
      expect((await first).status).toBe(200);
    }
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(2);
  });

  it("finalizes an email purchase while an unrelated lock for that typed address exists", async () => {
    offer.payment_settings = { identity: "email", plan_source: "offer" };
    const created = await intent({ email: profile.email }, {});
    const { finalize_token } = await created.json<{ finalize_token: string }>();
    paidInvoice(2400);
    const paid = await withVisitorLock(env.DB, "buyer:" + profile.email, async () => finalize(finalize_token));
    expect(paid.status).toBe(200);
    expect(await paid.json()).toMatchObject({ transactionId: subscription.id });
  });

  it.each(["incomplete", "past_due"])("leaves another email purchase's %s subscription alone", async status => {
    offer.payment_settings = { identity: "email", plan_source: "offer" };
    reply("GET", stripe + "/v1/customers/search", { data: [{ id: "cus_existing", created: 1 }] });
    const sub = { id: "sub_existing", status, metadata: { category: "primary", planId: productId } };
    routes.set("GET " + stripe + "/v1/subscriptions", ({ url }) => Response.json({
      data: url.searchParams.get("customer") === "cus_existing" ? [sub] : [], has_more: false,
    }));
    reply("GET", stripe + "/v1/subscriptions/sub_existing", sub);
    reply("DELETE", stripe + "/v1/subscriptions/sub_existing", { ...sub, status: "canceled" });
    expect((await intent({ email: profile.email }, {})).status).toBe(200);
    expect(stripeCalls("DELETE")).toHaveLength(0);
  });

  it("never sends an email-checkout cancellation during confirmation cleanup", async () => {
    offer.payment_settings = { identity: "email", plan_source: "offer" };
    const unconfirmed = { id: "sub_without_secret", status: "incomplete", latest_invoice: {} };
    reply("POST", stripe + "/v1/subscriptions", unconfirmed);
    reply("GET", stripe + "/v1/subscriptions/sub_without_secret", unconfirmed);
    await expectError(await intent({ email: profile.email }, {}), 502, "SUBSCRIPTION_SECRET_MISSING");
    expect(stripeCalls("DELETE")).toHaveLength(0);
  });

  it("gives the same email checkout response whether or not someone with that address has an active plan", async () => {
    offer.payment_settings = { identity: "email", plan_source: "offer" };
    reply("GET", stripe + "/v1/customers/search", { data: [{ id: "cus_existing", created: 1 }] });
    reply("GET", stripe + "/v1/subscriptions", { data: [
      { id: "sub_existing", status: "active", metadata: { category: "primary", planId: productId } },
    ], has_more: false });
    const withPlan = await intent({ email: profile.email }, {});
    reply("GET", stripe + "/v1/subscriptions", { data: [], has_more: false });
    const withoutPlan = await intent({ email: profile.email, attempt_id: otherAttempt }, {});
    expect(withPlan.status).toBe(200);
    expect(withPlan.status).toBe(withoutPlan.status);
    const confirmation = { ...success, attemptId: expect.any(String), finalize_token: expect.any(String) };
    expect(await withPlan.json()).toEqual(confirmation);
    expect(await withoutPlan.json()).toEqual(confirmation);
  });

  it.each([true, false])("resumes a reserved email checkout with the same customer key (pre-upgrade customer exists %s)", async existing => {
    offer.payment_settings = { identity: "email", plan_source: "offer" };
    delete offer.label_settings.funnel_source;
    await createAttempt(env.DB, { attemptId: attempt, buyerKey: profile.email, quoteId, offerId, productId,
      kind: "plan", provider: "stripe", mode: "test", resultJson: JSON.stringify({ priceListId: null }) });
    reply("GET", stripe + "/v1/subscriptions/search", { data: [], has_more: false });
    routes.set("POST " + stripe + "/v1/customers", call => {
      if (existing && call.form.has("metadata[funnel_source]")) return Response.json({ error: { type: "idempotency_error" } }, { status: 400 });
      return Response.json({ id: "cus_original" });
    });
    const response = await intent({ email: profile.email, labels: { funnel_source: "join" } }, {});
    expect(response.status).toBe(200);
    const customers = stripeCalls("POST", "/v1/customers");
    expect(customers.map(call => call.form.get("metadata[funnel_source]"))).toEqual(existing ? ["join", null] : ["join"]);
    expect(new Set(customers.map(call => call.headers.get("Idempotency-Key"))).size).toBe(1);
    expect(customers[0]!.headers.get("Idempotency-Key")).toMatch(/^pw-cust-.+/);
    expect(customers[0]!.headers.get("Idempotency-Key")).toContain(attempt);
    const subscriptions = stripeCalls("POST", "/v1/subscriptions");
    expect(subscriptions).toHaveLength(1);
    expect(subscriptions[0]!.form.get("customer")).toBe("cus_original");
    expect(subscriptions[0]!.form.get("metadata[funnel_source]")).toBe("join");
  });

  it.each(["configured", "concurrent", "unavailable"] as const)("does not drop a source on a %s customer-create failure", async scenario => {
    offer.payment_settings = { identity: "email", plan_source: "offer" };
    if (scenario !== "configured") delete offer.label_settings.funnel_source;
    await createAttempt(env.DB, { attemptId: attempt, buyerKey: profile.email, quoteId, offerId, productId,
      kind: "plan", provider: "stripe", mode: "test", resultJson: JSON.stringify({ priceListId: null }) });
    reply("GET", stripe + "/v1/subscriptions/search", { data: [], has_more: false });
    const status = scenario === "unavailable" ? 503 : scenario === "concurrent" ? 409 : 400;
    reply("POST", stripe + "/v1/customers", { error: { type: scenario === "unavailable" ? "api_error" : "idempotency_error" } }, status);
    expect((await intent({ email: profile.email }, {})).ok).toBe(false);
    const customers = stripeCalls("POST", "/v1/customers");
    expect(customers.map(call => call.form.get("metadata[funnel_source]"))).toEqual([offer.label_settings.funnel_source ?? "join"]);
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(0);
  });

  it.each([
    ["email", "", true], ["email", "  ", true], ["email", "  ", false],
    ["app_account", undefined, true], ["app_account", "  ", true], ["app_account", "  ", false],
  ] as const)("resumes a %s customer with historical source %j (previous Stripe write %s)", async (identity, rawSource, existing) => {
    offer.payment_settings = { ...offer.payment_settings, identity, plan_source: "offer" };
    if (rawSource === undefined) delete offer.label_settings.funnel_source;
    else offer.label_settings.funnel_source = rawSource;
    const emailCheckout = identity === "email";
    await createAttempt(env.DB, { attemptId: attempt, buyerKey: emailCheckout ? profile.email : profile.id, quoteId, offerId, productId,
      kind: "plan", provider: "stripe", mode: "test", resultJson: JSON.stringify({ priceListId: null }) });
    reply("GET", stripe + "/v1/subscriptions/search", { data: [], has_more: false });
    routes.set("POST " + stripe + "/v1/customers", call => {
      if (existing && call.form.get("metadata[funnel_source]") !== (rawSource ?? null)) {
        return Response.json({ error: { type: "idempotency_error" } }, { status: 400 });
      }
      return Response.json({ id: "cus_original" });
    });
    expect((await intent({ email: profile.email }, emailCheckout ? {} : auth)).status).toBe(200);
    const writes = stripeCalls("POST", "/v1/customers");
    expect(writes.map(call => call.form.get("metadata[funnel_source]"))).toEqual(existing ? ["join", rawSource ?? null] : ["join"]);
    expect(new Set(writes.map(call => call.headers.get("Idempotency-Key"))).size).toBe(1);
    if (!emailCheckout) expect(writes[0]!.headers.get("Idempotency-Key")).toBe("pw-cust-" + profile.id);
    expect(stripeCalls("POST", "/v1/subscriptions")[0]!.form.get("metadata[funnel_source]")).toBe("join");
  });

  it("keeps current account metadata on a search miss with no existing checkout reservation", async () => {
    delete offer.label_settings.funnel_source;
    reply("POST", stripe + "/v1/customers", { error: { type: "idempotency_error" } }, 400);
    await expectError(await intent(), 409, "ATTEMPT_SUPERSEDED");
    expect(stripeCalls("POST", "/v1/customers").map(call => call.form.get("metadata[funnel_source]"))).toEqual(["join"]);
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(0);
  });

  it.each([true, false])("recovers only the email purchase bound to a partial attempt (same customer email %s)", async sameEmail => {
    offer.payment_settings = { identity: "email", plan_source: "offer" };
    await createAttempt(env.DB, { attemptId: attempt, buyerKey: profile.email, quoteId, offerId, productId,
      kind: "plan", provider: "stripe", mode: "test", resultJson: JSON.stringify({ priceListId: null }) });
    const own = { ...subscription, customer: "cus_legacy", metadata: { category: "primary", planId: item.app_plan_id,
      pwAttemptId: attempt, plan_type: "4_week" } };
    reply("GET", stripe + "/v1/subscriptions/search", { data: [own], has_more: false });
    reply("GET", stripe + "/v1/subscriptions/" + own.id, own);
    reply("GET", stripe + "/v1/customers/cus_legacy", { id: "cus_legacy", email: sameEmail ? profile.email : "another@example.test" });
    const result = await intent({ email: profile.email }, {});
    if (sameEmail) {
      expect(result.status).toBe(200);
      expect(await result.json()).toMatchObject({ subscriptionId: own.id, firstPurchase: "unknown" });
    } else {
      await expectError(result, 409, "ATTEMPT_SUPERSEDED");
    }
    expect(stripeCalls("POST")).toHaveLength(0);
    expect(stripeCalls("DELETE")).toHaveLength(0);
  });

  it.each(["active", "trialing"])("preserves a retryable primary that became %s after the listing", async status => {
    const stale = { id: "sub_other", status: "incomplete", metadata: { category: "primary", pwAttemptId: otherAttempt } };
    reply("GET", stripe + "/v1/subscriptions", { data: [stale], has_more: false });
    reply("GET", stripe + "/v1/subscriptions/sub_other", { ...stale, status });
    reply("DELETE", stripe + "/v1/subscriptions/sub_other", { id: "sub_other", status: "canceled" });
    await expectError(await intent(), 409, "PURCHASE_ALREADY_ACTIVE");
    expect(stripeCalls("DELETE")).toHaveLength(0);
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(0);
  });

  it("withholds a new primary when Stripe does not confirm the retryable cancellation", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    reply("GET", stripe + "/v1/customers/search", { data: [{ id: "cus_member", created: 1 }] });
    reply("POST", stripe + "/v1/customers/cus_member", {}, 503);
    const sub = { id: "sub_previous", status: "past_due", metadata: { category: "primary" } };
    reply("GET", stripe + "/v1/subscriptions", { data: [sub], has_more: false });
    reply("GET", stripe + "/v1/subscriptions/sub_previous", sub);
    reply("DELETE", stripe + "/v1/subscriptions/sub_previous", sub);
    await expectError(await intent(), 502, "RETRYABLE_CANCEL_FAILED");
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(0);
    expect(JSON.parse(log.mock.calls[0]![0])).toMatchObject({
      retryablesCanceled: 0, retryablesCancelFailed: 1, cleanupFailed: true, customerRefreshFailed: true,
    });
  });

  it("preserves a newly paid subscription if its create response lacked a confirmation secret", async () => {
    const sub = { id: "sub_recovered", status: "incomplete", latest_invoice: {} };
    reply("POST", stripe + "/v1/subscriptions", sub);
    reply("GET", stripe + "/v1/subscriptions/sub_recovered", { ...sub, status: "active" });
    await expectError(await intent(), 502, "SUBSCRIPTION_SECRET_MISSING");
    expect(stripeCalls("DELETE")).toHaveLength(0);
  });

  it.each([
    ["monthly", "month", 1, undefined, undefined],
    ["two-week", "week", 2, undefined, undefined],
    ["monthly labeled four-week", "month", 1, "4_week", undefined],
    ["unknown operator label", "week", 4, "custom", undefined],
    ["weekly without renewal", "week", 1, "1_week_trial", undefined],
    ["twelve-week without renewal", "week", 12, undefined, undefined],
    ["four-week with a different renewal", "week", 4, undefined, 4],
    ["weekly into a two-week renewal", "week", 1, undefined, 2],
    ["twelve-week labeled as a weekly trial", "week", 12, "1_week_trial", 4],
  ] as const)("rejects the %s catalog shape before Stripe can mutate anything", async (_case, unit, count, label, renewal) => {
    offer.products = [{ ...item, plan_type_label: label, renews_into: renewal ? "renewal" : undefined },
      { ...item, id: "renewal", app_plan_id: "renewal-plan" }];
    reply("GET", account + "/stripe/plans", { success: true, data: [
      { ...appPlan, interval: unit, intervalCount: count }, { ...appPlan, _id: "renewal-plan", intervalCount: renewal ?? 4 },
    ] });
    await expectError(await intent({ price_list_id: sale }), 400, "PLAN_TYPE_UNSUPPORTED");
    expect(stripeCalls()).toHaveLength(0);
  });

  it.each([true, false])("starts an authored free trial with zero due today and a SetupIntent (coupon %s)", async coupon => {
    offer.products = [{ ...item, trial_days: 7 }];
    const selection = coupon ? { price_list_id: sale } : {};
    const preview = await prepare(selection);
    expect.soft(await preview.json()).toMatchObject({ amountCents: 0 });
    reply("POST", stripe + "/v1/subscriptions", {
      id: "sub_trial", status: "trialing", latest_invoice: { total: 0, currency: "usd" },
      pending_setup_intent: { client_secret: "seti_trial_secret_new", status: "requires_payment_method" },
    });
    const result = await intent(selection);
    expect.soft(stripeCalls("POST", "/v1/subscriptions")[0]?.form.get("trial_period_days")).toBe("7");
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ type: "setup", amountCents: 0, clientSecret: "seti_trial_secret_new" });
    expect(stripeCalls("DELETE")).toHaveLength(0);
  });

  it("rechecks an older confirmation before returning a secret for a plan finalize cannot confirm", async () => {
    await createAttempt(env.DB, { attemptId: attempt, buyerKey: profile.id, quoteId, offerId, productId, providerRef: subscription.id,
      kind: "plan", provider: "stripe", mode: "test", status: "requires_payment", resultJson: JSON.stringify({ ...success, priceListId: null }) });
    reply("GET", stripe + "/v1/subscriptions/" + subscription.id, { ...subscription, metadata: { category: "primary",
      planId: appPlan._id, plan_type: "1_month", userId: profile.id, pwAttemptId: attempt } });
    await expectError(await intent(), 400, "PLAN_TYPE_UNSUPPORTED");
    expect(stripeCalls("POST")).toHaveLength(0);
    expect(stripeCalls("DELETE")).toHaveLength(0);
  });

  it("keeps the first and the next Stripe price of a real purchase with its attempt", async () => {
    offer.products = [{ ...item, period: { unit: "week", count: 12 }, plan_type_label: "12_week", renews_into: "renewal" },
      { ...item, id: "renewal", app_plan_id: "renewal-plan" }];
    reply("GET", account + "/stripe/plans", { success: true, data: [
      { ...appPlan, intervalCount: 12 }, { ...appPlan, _id: "renewal-plan", stripePriceId: "price_next" }] });
    expect((await intent()).status).toBe(200);
    expect(JSON.parse((await getAttempt(env.DB, attempt))!.resultJson!).plan).toMatchObject({ firstPrice: "price_catalog", nextPrice: "price_next" });
  });

  it.each(["app_account", "offer"] as const)("creates nothing under a renewal price the page didn't show (%s pricing)", async source => {
    offer.payment_settings!.plan_source = source;
    const answer = await intent({ shown: { regular: 1999 } });
    expect(await answer.json()).toEqual({ changed: { regular: 2400, amountCents: 2400, currency: "usd" } });
    expect(stripeCalls("POST")).toEqual([]);
    expect((await intent({ shown: { regular: 2400 } })).status).toBe(200);
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
  });

  it("gives a silent app five seconds, then charges nothing", async () => {
    const limit = vi.spyOn(AbortSignal, "timeout");
    routes.set("GET " + account + "/stripe/plans", () => { throw new DOMException("late", "TimeoutError"); });
    expect((await intent({ shown: { regular: 2400 } })).status).toBeGreaterThanOrEqual(400);
    expect(limit).toHaveBeenCalledWith(5000);
    expect(stripeCalls("POST")).toEqual([]);
  });

  it("requires a v4 attempt UUID and a main Stripe subscription", async () => {
    await expectError(await intent({ attempt_id: attempt.replace("-4974", "-1974") }), 400, "VALIDATION_CLIENT_ATTEMPT_ID");
    offer.products = [{ ...item, kind: "addon" }];
    await expectError(await intent(), 400, "PLAN_TYPE_UNSUPPORTED");
    offer.products = [{ ...item }];
    offer.provider = "paypro";
    await expectError(await intent(), 400, "PLAN_TYPE_UNSUPPORTED");
    expect(fetchRouter).not.toHaveBeenCalled();
  });

  it("recovers a created subscription after a lost response without canceling it or creating a second one", async () => {
    // The readback also failed, so the first request cannot issue a fresh-key create.
    routes.set("POST " + stripe + "/v1/subscriptions", () => {
      reply("GET", stripe + "/v1/subscriptions", {}, 503);
      return Response.json({ error: { message: "private upstream diagnostic" } }, { status: 502 });
    });
    const first = await intent();
    expect(first.status).toBe(502);
    expect(await first.json()).toEqual({ error: { code: "SUBSCRIPTION_LIST_FAILED", message: "We couldn't check your membership status. Please try again." } });
    reply("GET", stripe + "/v1/subscriptions", { has_more: false, data: [{
      id: subscription.id, status: "incomplete", metadata: { userId: profile.id, category: "primary", planId: appPlan._id, pwAttemptId: attempt },
    }] });
    reply("GET", stripe + "/v1/subscriptions/" + subscription.id, { ...subscription, metadata: {
      userId: profile.id, planId: appPlan._id, plan_type: "4_week", category: "primary", pwAttemptId: attempt,
    } });
    const resumed = await intent();
    expect(resumed.status).toBe(200);
    expect(await resumed.json()).toEqual({ ...success, finalize_token: expect.any(String) });
    expect(stripeCalls("DELETE")).toHaveLength(0);
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
  });

  it.each(["created", "requires_payment"])("binds a %s attempt to the originally authorized price list on replay", async status => {
    const otherList = "lgpr_other";
    offer.price_lists.push({ ...offer.price_lists[0]!, id: otherList });
    if (status === "created") reply("POST", stripe + "/v1/subscriptions", { error: { type: "invalid_request_error" } }, 400);
    const selection = { price_list_id: sale };
    const initial = await intent(selection);
    expect(initial.status).toBe(status === "created" ? 502 : 200);
    const stored = await getAttempt(env.DB, attempt);
    expect(stored?.status).toBe(status);
    expect(JSON.parse(stored!.resultJson!)).toEqual(status === "created"
      ? { priceListId: sale } : { ...success, priceListId: sale, plan: checkedPlan });

    const before = stripeCalls().length;
    await expectError(await intent({ ...selection, ticket: undefined }), 403, "PRICE_LIST_NOT_ALLOWED");
    await expectError(await intent({ price_list_id: otherList, ticket: ticket({ pl: [sale, otherList] }) }), 403, "PRICE_LIST_NOT_ALLOWED");
    expect(stripeCalls()).toHaveLength(before);
    if (status === "created") {
      reply("GET", stripe + "/v1/subscriptions", { has_more: false, data: [{
        id: subscription.id, status: "incomplete", metadata: {
          userId: profile.id, category: "primary", planId: appPlan._id, pwAttemptId: attempt, applied_coupon_id: "coupon_month",
        },
      }] });
      reply("GET", stripe + "/v1/subscriptions/" + subscription.id, { ...subscription, metadata: {
        userId: profile.id, planId: appPlan._id, plan_type: "4_week", category: "primary", pwAttemptId: attempt, applied_coupon_id: "coupon_month",
      } });
    }
    const resumed = await intent(selection);
    expect(resumed.status).toBe(200);
    expect(await resumed.json()).toEqual({ ...success, finalize_token: expect.any(String) });
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
  });

  it("binds a legacy regular confirmation after checking its Stripe attempt and coupon metadata once", async () => {
    expect((await intent()).status).toBe(200);
    await updateAttempt(env.DB, attempt, { resultJson: JSON.stringify(success) });
    const path = "/v1/subscriptions/" + subscription.id;
    reply("GET", stripe + path, { id: subscription.id, metadata: { userId: profile.id, planId: appPlan._id, plan_type: "4_week", pwAttemptId: attempt } });
    for (let i = 0; i < 2; i++) {
      const retried = await intent({ ticket: undefined });
      expect(retried.status).toBe(200);
      expect(await retried.json()).toEqual({ ...success, finalize_token: expect.any(String) });
    }
    expect(stripeCalls("GET", path)).toHaveLength(1);
    expect(JSON.parse((await getAttempt(env.DB, attempt))!.resultJson!)).toEqual({ ...success, priceListId: null, plan: checkedPlan });
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
  });

  it("requires a fresh attempt for a legacy coupon or an unbound partial create", async () => {
    expect((await intent({ price_list_id: sale })).status).toBe(200);
    await updateAttempt(env.DB, attempt, { resultJson: JSON.stringify(success) });
    const path = "/v1/subscriptions/" + subscription.id;
    reply("GET", stripe + path, { id: subscription.id, metadata: {
      userId: profile.id, planId: appPlan._id, pwAttemptId: attempt, applied_coupon_id: "coupon_month",
    } });
    await expectError(await intent({ price_list_id: sale }), 409, "ATTEMPT_SUPERSEDED");
    await expectError(await intent({ ticket: undefined }), 409, "ATTEMPT_SUPERSEDED");
    expect(stripeCalls("GET", path)).toHaveLength(1);
    await updateAttempt(env.DB, attempt, { status: "created", resultJson: null, providerRef: null });
    const before = stripeCalls().length;
    await expectError(await intent({ price_list_id: sale }), 409, "ATTEMPT_SUPERSEDED");
    expect(stripeCalls()).toHaveLength(before);
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
  });

  it("fails closed when a retryable cannot be canceled or an invoice has no confirmation secret", async () => {
    reply("GET", stripe + "/v1/subscriptions", { has_more: false, data: [{ id: "sub_old", status: "past_due", metadata: { category: "primary" } }] });
    reply("GET", stripe + "/v1/subscriptions/sub_old", { id: "sub_old", status: "past_due" });
    reply("DELETE", stripe + "/v1/subscriptions/sub_old", { error: { message: "provider diagnostic" } }, 500);
    await expectError(await intent(), 502, "RETRYABLE_CANCEL_FAILED");
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(0);
    reply("GET", stripe + "/v1/subscriptions", { data: [], has_more: false });
    reply("POST", stripe + "/v1/subscriptions", { id: "sub_nosecret", status: "incomplete", latest_invoice: {} });
    reply("GET", stripe + "/v1/subscriptions/sub_nosecret", { id: "sub_nosecret", status: "incomplete" });
    reply("DELETE", stripe + "/v1/subscriptions/sub_nosecret", { id: "sub_nosecret", status: "canceled" });
    await expectError(await intent({ attempt_id: otherAttempt }), 502, "SUBSCRIPTION_SECRET_MISSING");
    expect(stripeCalls("DELETE", "/v1/subscriptions/sub_nosecret")).toHaveLength(1);
  });
});

describe("Stripe create recovery", () => {
  const path = "/v1/subscriptions";
  const key = "pw-sub-" + profile.id + "-" + appPlan._id + "-" + attempt;
  const keys = () => stripeCalls("POST", path).map(call => call.headers.get("Idempotency-Key"));
  const failed = () => Response.json({ error: { type: "api_error", message: "Create failed" } }, { status: 500 });

  function createdFor(call: Call) {
    const metadata: Record<string, string> = {};
    for (const [name, value] of call.form) {
      if (name.startsWith("metadata[")) metadata[name.slice(9, -1)] = value;
    }
    return { ...subscription, customer: call.form.get("customer")!, created: now(), metadata,
      items: { data: [{ price: { id: call.form.get("items[0][price]")! } }], has_more: false } };
  }

  it.each(["network", "timeout"])("retries a %s error once with identical parameters and the same key", async failure => {
    routes.set("POST " + stripe + path, () => {
      reply("POST", stripe + path, subscription);
      if (failure === "timeout") throw new DOMException("Timed out", "TimeoutError");
      throw new TypeError("Lost create response");
    });
    const response = await intent();
    expect(response.status).toBe(200);
    expect(keys()).toEqual([key, key]);
    const [first, second] = stripeCalls("POST", path);
    expect(second!.form.toString()).toBe(first!.form.toString());
    expect(stripeCalls("GET", path)).toHaveLength(1);
  });

  it("reads the current subscription and payment on Stripe's replay of a lost create", async () => {
    routes.set("POST " + stripe + path, () => {
      routes.set("POST " + stripe + path, () => Response.json(subscription, { headers: { "Idempotent-Replayed": " TRUE " } }));
      throw new TypeError("Lost response");
    });
    reply("GET", stripe + path + "/" + subscription.id, subscription);
    reply("GET", stripe + "/v1/payment_intents/pi_fixture", { ...paymentIntent, status: "canceled" });
    await expectError(await intent(), 409, "ATTEMPT_SUPERSEDED");
    expect(keys()).toEqual([key, key]);
    expect(stripeCalls("GET", path + "/" + subscription.id)).toHaveLength(1);
    expect(stripeCalls("GET", "/v1/payment_intents/pi_fixture")).toHaveLength(1);
    expect(stripeCalls("DELETE")).toHaveLength(0);
  });

  it("stops after a same-key retry fails with a server error", async () => {
    routes.set("POST " + stripe + path, () => {
      reply("POST", stripe + path, { error: { type: "api_error" } }, 503);
      throw new TypeError("Lost response");
    });
    await expectError(await intent(), 502, "SUBSCRIPTION_CREATE_FAILED");
    expect(keys()).toEqual([key, key]);
    expect(stripeCalls("GET", path)).toHaveLength(1);
  });

  it.each([200, 429, 503])("respects HTTP %i when the create response body is lost", async status => {
    routes.set("POST " + stripe + path, () => {
      reply("POST", stripe + path, subscription);
      const interrupted = status === 200 ? new TypeError("Response interrupted") : new DOMException("Read timed out", "TimeoutError");
      return new Response(new ReadableStream({ start(controller) { controller.error(interrupted); } }), { status });
    });
    const response = await intent();
    if (status === 429) {
      await expectError(response, 502, "SUBSCRIPTION_CREATE_FAILED");
      expect(keys()).toEqual([key]);
    } else {
      expect(response.status).toBe(200);
      expect(keys()).toEqual([key, status === 503 ? key + "-r1" : key]);
    }
    expect(stripeCalls("GET", path)).toHaveLength(status === 503 ? 2 : 1);
  });

  it("adopts the unique newest match across pages, expands it, and verifies its submitted parameters", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    routes.set("POST " + stripe + path, call => {
      const created = createdFor(call);
      const newer = { ...created, customer: { id: created.customer }, id: "sub_newer" };
      routes.set("GET " + stripe + path, ({ url }) => Response.json(url.searchParams.has("starting_after")
        ? { data: [{ ...newer, latest_invoice: "in_new" }], has_more: false }
        : { data: [{ ...created, id: "sub_older", created: created.created - 1 }], has_more: true }));
      reply("GET", stripe + path + "/sub_newer", newer);
      return failed();
    });
    const response = await intent();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ...success, subscriptionId: "sub_newer" });
    expect(keys()).toEqual([key]);
    const scans = stripeCalls("GET", path);
    expect(scans).toHaveLength(3);
    expect(scans[2]!.url.searchParams.get("starting_after")).toBe("sub_older");
    expect(scans[2]!.url.searchParams.get("status")).toBe("all");
    expect(stripeCalls("GET", path + "/sub_newer")[0]!.url.searchParams.getAll("expand[]")).toEqual(
      ["latest_invoice.confirmation_secret", "pending_setup_intent"]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(log.mock.calls[0]![0])).toMatchObject({ code: "OK", stripeCreateReconciled: true,
      stripeCause: { type: "StripeAPIError", code: null, message: "Create failed" }, subscriptionId: "sub_newer" });
  });

  it.each(["empty", "customer", "price", "item count", "partial items", "old", "future", "marker", "metadata", "pre-existing", "two tied"])(
    "retries once with -r1 after a successful %s readback with no adoptable newest match", async reason => {
      vi.spyOn(Date, "now").mockReturnValue(Date.now());
      if (reason === "pre-existing") {
        reply("GET", stripe + path, { data: [{ ...subscription, status: "canceled" }], has_more: false });
      }
      routes.set("POST " + stripe + path, call => {
        const candidate = createdFor(call);
        if (reason === "customer") candidate.customer = "cus_other";
        if (reason === "price") candidate.items.data[0]!.price.id = "price_other";
        if (reason === "item count") candidate.items.data.push(candidate.items.data[0]!);
        if (reason === "partial items") candidate.items.has_more = true;
        if (reason === "old") candidate.created -= 301;
        if (reason === "future") candidate.created += 1;
        if (reason === "marker") delete candidate.metadata.pwAttemptId;
        if (reason === "metadata") candidate.metadata.site_host = "other.example.test";
        const data = reason === "empty" ? [] : [candidate];
        if (reason === "two tied") data.push({ ...candidate, id: "sub_twin" });
        reply("GET", stripe + path, { data, has_more: false });
        reply("POST", stripe + path, { ...subscription, id: "sub_retry" });
        return failed();
      });
      const response = await intent();
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ subscriptionId: "sub_retry" });
      expect(keys()).toEqual([key, key + "-r1"]);
      const [first, retry] = stripeCalls("POST", path);
      expect(retry!.form.toString()).toBe(first!.form.toString());
      expect(stripeCalls().filter(call => call.url.pathname === path).map(call => call.method)).toEqual(["GET", "POST", "GET", "POST"]);
    });

  it.each([
    ["ambiguous", 502, "SUBSCRIPTION_CREATE_FAILED"], ["changed", 502, "SUBSCRIPTION_CREATE_FAILED"],
    ["wrong retrieved ID", 502, "SUBSCRIPTION_RETRIEVE_FAILED"], ["read failed", 502, "SUBSCRIPTION_LIST_FAILED"],
    ["healthy primary", 409, "PURCHASE_ALREADY_ACTIVE"],
  ] as const)("stops after a 5xx when the readback reports %s", async (reason, status, code) => {
    routes.set("POST " + stripe + path, call => {
      const candidate = createdFor(call);
      let data = [candidate];
      if (reason === "ambiguous") data = [candidate, { ...candidate, id: "sub_twin" }, { ...candidate, id: "sub_third" }];
      if (reason === "healthy primary") data = [{ ...candidate, status: "active", metadata: { category: "primary" } }];
      reply("GET", stripe + path, { data, has_more: false }, reason === "read failed" ? 503 : 200);
      reply("GET", stripe + path + "/" + candidate.id, reason === "changed"
        ? { ...candidate, customer: "cus_changed" } : { ...candidate, id: "sub_other" });
      return failed();
    });
    await expectError(await intent(), status, code);
    expect(keys()).toEqual([key]);
    expect(stripeCalls("GET", path)).toHaveLength(2);
  });

  it.each([
    [402, "api_error", 502, "SUBSCRIPTION_CREATE_FAILED"], [429, "api_connection_error", 502, "SUBSCRIPTION_CREATE_FAILED"],
    [503, "card_error", 502, "SUBSCRIPTION_CREATE_FAILED"], [500, "idempotency_error", 409, "ATTEMPT_SUPERSEDED"],
  ] as const)("declines to retry HTTP %s of type %s", async (upstream, type, status, code) => {
    reply("POST", stripe + path, { error: { type, message: "An unknown error occurred" } }, upstream);
    await expectError(await intent(), status, code);
    expect(keys()).toEqual([key]);
    expect(stripeCalls("GET", path)).toHaveLength(1);
  });

  it("records both redacted causes when the only retry hits an idempotency conflict", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    routes.set("POST " + stripe + path, () => {
      reply("POST", stripe + path, { error: { type: "idempotency_error", message: "Conflict " + key + "-r1 " + key + " seti_2_secret_other" } }, 409);
      return Response.json({ error: { type: "api_error", message: "Unavailable " + key + " pi_1_secret_hidden rk_live_private" } }, { status: 503 });
    });
    await expectError(await intent(), 409, "ATTEMPT_SUPERSEDED");
    expect(keys()).toEqual([key, key + "-r1"]);
    expect(log).toHaveBeenCalledTimes(1);
    const [line] = log.mock.calls[0]!;
    expect(JSON.parse(line)).toMatchObject({ code: "ATTEMPT_SUPERSEDED", status: 409, stripeCreateRetried: true,
      stripeFirstCause: { type: "StripeAPIError", message: expect.stringContaining("Unavailable") },
      stripeCause: { type: "StripeIdempotencyError", message: expect.stringContaining("Conflict") } });
    for (const secret of [key, "seti_2_secret_other", "pi_1_secret_hidden", "rk_live_private"]) expect(line).not.toContain(secret);
  });
});

describe("live subscription request defences", () => {
  it.each([
    [undefined, undefined, "join"],
    ["   ", " joinv4 ", "joinv4"],
    [" configured-source ", "visitor-source", "configured-source"],
  ])("uses the live checkout source with operator value %s and client value %s", async (configured, client, expected) => {
    if (configured === undefined) delete offer.label_settings.funnel_source;
    else offer.label_settings.funnel_source = configured;
    const response = await intent({ labels: client === undefined ? {} : { funnel_source: client } });
    expect(response.status).toBe(200);
    expect(stripeCalls("POST", "/v1/customers")[0]!.form.get("metadata[funnel_source]")).toBe(expected);
    expect(stripeCalls("POST", "/v1/subscriptions")[0]!.form.get("metadata[funnel_source]")).toBe(expected);
  });

  it("rejects an oversized checkout label before account lookup, and preserves the live UTM cutoff", async () => {
    const limit = "x".repeat(500);
    await expectError(await intent({ labels: { fbp: limit + " " } }), 400, "VALIDATION_CHECKOUT_METADATA");
    offer.label_settings.fbc = limit + " ";
    await expectError(await intent(), 400, "VALIDATION_CHECKOUT_METADATA");
    delete offer.label_settings.fbc;
    expect(calls).toHaveLength(0);
    expect(await getAttempt(env.DB, attempt)).toBeNull();
    const response = await intent({ labels: { fbp: limit, utm_term: " " + limit + "tail", unlisted: limit + "tail" } });
    expect(response.status).toBe(200);
    const form = stripeCalls("POST", "/v1/subscriptions")[0]!.form;
    expect(form.get("metadata[fbp]")).toBe(limit);
    expect(form.get("metadata[utm_term]")).toBe(limit);
    expect(form.has("metadata[unlisted]")).toBe(false);
  });

  it("requires an ISO terms timestamp with a real calendar date, valid time and explicit offset", async () => {
    for (const value of ["June 1, 2025", "2025-02-29T01:02:03Z", "2024-04-31T01:02Z", "2024-01-01",
      "2024-01-01T01:02:03", "2024-01-01T24:00Z", "2024-01-01T23:59:60Z",
      "2024-01-01T23:59:59.1234567890Z", "2024-01-01T23:59:59." + "0".repeat(45) + "Z"]) {
      await expectError(await intent({ terms_accepted_at: value }), 400, "VALIDATION_TERMS");
    }
    expect(calls).toHaveLength(0);
    const valid = "2024-02-29T23:59:59.123456789+0230";
    expect((await intent({ terms_accepted_at: valid })).status).toBe(200);
    expect(stripeCalls("POST", "/v1/customers")[0]!.form.get("metadata[termsAcceptedAt]")).toBe(valid);
  });

  it.each([undefined, "operator-origin"])("stamps the watchdog origin for an app account with configured origin %s", async origin => {
    if (origin === undefined) delete offer.label_settings.origin;
    else offer.label_settings.origin = origin;
    offer.payment_settings!.plan_source = "offer";
    expect((await intent({ labels: { origin: "request-origin" } })).status).toBe(200);
    for (const path of ["/v1/customers", "/v1/subscriptions"]) {
      expect(stripeCalls("POST", path)[0]!.form.get("metadata[origin]")).toBe("movetogether-payment");
    }
  });

  it("uses the authored origin for email checkout", async () => {
    offer.payment_settings = { identity: "email", plan_source: "offer" };
    offer.label_settings.origin = "email-checkout";
    expect((await intent({ email: profile.email }, {})).status).toBe(200);
    expect(stripeCalls("POST", "/v1/subscriptions")[0]!.form.get("metadata[origin]")).toBe("email-checkout");
  });

  it("recognizes a plan it created as a healthy primary despite a different configured category", async () => {
    offer.label_settings.category = "special";
    expect((await intent({ labels: { category: "addon" } })).status).toBe(200);
    const form = stripeCalls("POST", "/v1/subscriptions")[0]!.form;
    reply("GET", stripe + "/v1/subscriptions", { has_more: false, data: [
      { ...subscription, status: "trialing", metadata: { category: form.get("metadata[category]") } },
    ] });
    await expectError(await intent({ attempt_id: otherAttempt }), 409, "PURCHASE_ALREADY_ACTIVE");
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
  });

  it("honors the minted finalize proof until its 24-hour expiry", async () => {
    const start = now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start * 1000);
    const response = await intent();
    expect(response.status).toBe(200);
    const { finalize_token } = await response.json<{ finalize_token: string }>();
    paidInvoice(2400);
    clock.mockReturnValue((start + 86_399) * 1000);
    expect((await finalize(finalize_token)).status).toBe(200);
    clock.mockReturnValue((start + 86_400) * 1000);
    await expectError(await finalize(finalize_token), 403, "FINALIZE_NOT_OWNER");
  });

  it("writes one JSON subscription_request per success, validation failure and replay", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const req = new Request("https://checkout.example.test/lg/dyn/pay/stripe/intent", {
      method: "POST", headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ quote_id: quote, offer_id: offerId, product_id: productId, variant_id: "variant",
        attempt_id: attempt, labels: { fbp: "private-label" } }),
    });
    Object.defineProperty(req, "cf", { value: { country: " NZ ", regionCode: " WGN " } });
    const response = await checkout.fetch(req, env, execution.ctx);
    expect(response.status).toBe(200);
    await expectError(await intent({ labels: null }), 400, "VALIDATION_CHECKOUT_METADATA");
    expect((await intent()).status).toBe(200);
    expect(log).toHaveBeenCalledTimes(3);
    const events = log.mock.calls.map(([line]) => JSON.parse(line));
    expect(events[0]).toEqual({ event: "subscription_request", code: "OK", status: 200, userId: profile.id,
      planId: appPlan._id, subscriptionId: subscription.id, retryablesCanceled: 0, retryablesCancelFailed: 0,
      cleanupFailed: false, customerRefreshFailed: false, isFirstTime: true, branch: "D", country: "NZ", region: "WGN" });
    expect(events[1]).toMatchObject({ event: "subscription_request", code: "VALIDATION_CHECKOUT_METADATA", status: 400,
      country: "unknown", region: "unknown", retryablesCanceled: 0, cleanupFailed: false });
    expect(events[2]).toMatchObject({ event: "subscription_request", code: "OK", status: 200, subscriptionId: subscription.id });
    const { finalize_token } = await response.json<{ finalize_token: string }>();
    for (const privateValue of [auth.Authorization, profile.email, auth["cf-connecting-ip"], "private-label", secretKey,
      success.clientSecret, finalize_token, attempt]) expect(JSON.stringify(events)).not.toContain(privateValue);
  });

  it("redacts each Stripe error field before callers can log it", async () => {
    const key = "test-idempotency-key";
    const message = [key, "sk_test_A1", "rk_live_B2", "pi_A_secret_B", "seti_C_secret_D", "src_E_secret_F", secretKey, key].join(" ");
    const api = createStripeApi(secretKey, { fetchImpl: async () => Response.json({
      error: { type: "sk_live_Key", code: "rk_test_Key", decline_code: "seti_1_secret_2", message },
    }, { status: 402, headers: { "Request-Id": key } }) });
    await expect(api.call({ method: "POST", path: "/v1/subscriptions", idempotencyKey: key })).rejects.toMatchObject({
      status: 402, type: "[REDACTED_STRIPE_KEY]", code: "[REDACTED_STRIPE_KEY]", declineCode: "[REDACTED_STRIPE_CLIENT_SECRET]",
      message: ["[REDACTED_IDEMPOTENCY_KEY]", "[REDACTED_STRIPE_KEY]", "[REDACTED_STRIPE_KEY]", "[REDACTED_STRIPE_CLIENT_SECRET]",
        "[REDACTED_STRIPE_CLIENT_SECRET]", "[REDACTED_STRIPE_CLIENT_SECRET]", "[REDACTED]", "[REDACTED_IDEMPOTENCY_KEY]"].join(" "),
      requestId: "[REDACTED_IDEMPOTENCY_KEY]",
    });
  });
});

describe.each(["saved", "recovered"] as const)("%s payment confirmation", source => {
  it.each([
    ["canceled", { ...paymentIntent, status: "canceled" }, 200, 409, "ATTEMPT_SUPERSEDED"],
    ["wrong ID", { ...paymentIntent, id: "pi_other", status: "canceled" }, 200, 502, "SUBSCRIPTION_SECRET_MISSING"],
    ["rotated secret", { ...paymentIntent, client_secret: "pi_fixture_secret_rotated", status: "canceled" }, 200, 502, "SUBSCRIPTION_SECRET_MISSING"],
    ["unavailable", {}, 404, 502, "SUBSCRIPTION_SECRET_MISSING"],
  ] as const)("refuses confirmation when the PaymentIntent check reports %s", async (_reason, pi, upstream, status, code) => {
    const saved = source === "saved";
    await createAttempt(env.DB, { attemptId: attempt, quoteId, offerId, productId, buyerKey: profile.id,
      provider: "stripe", mode: "test", kind: "plan", status: saved ? "requires_payment" : "created",
      providerRef: saved ? subscription.id : null,
      resultJson: JSON.stringify(saved ? { ...success, priceListId: null, plan: checkedPlan } : { priceListId: null }) });
    if (!saved) {
      const sub = { ...subscription, metadata: { userId: profile.id, planId: appPlan._id, plan_type: "4_week", pwAttemptId: attempt } };
      reply("GET", stripe + "/v1/customers/search", { data: [{ id: "cus_member", created: 1 }] });
      reply("POST", stripe + "/v1/customers/cus_member", { id: "cus_member" });
      reply("GET", stripe + "/v1/subscriptions", { data: [sub], has_more: false });
      reply("GET", stripe + "/v1/subscriptions/" + sub.id, sub);
    }
    reply("GET", stripe + "/v1/payment_intents/pi_fixture", pi, upstream);
    await expectError(await intent(), status, code);
    expect(stripeCalls("GET", "/v1/payment_intents/pi_fixture")).toHaveLength(1);
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(0);
    expect(stripeCalls("DELETE")).toHaveLength(0);
  });
});

describe("signed checkout inputs", () => {
  it.each(["sale", "extra", "code"])("requires a ticket to apply a %s list, even when the list belongs to the offer", async kind => {
    const listId = "lgpr_" + kind;
    offer.price_lists = [{ id: listId, name: kind, items: [{ product_id: productId, price_cents: 800, provider_ref: "coupon_" + kind }] }];
    const selection = { price_list_id: listId, ticket: undefined, amountCents: 1 };
    const preview = await prepare(selection);
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ currency: "usd", amountCents: 2400 });
    const payment = await intent(selection);
    expect(payment.status).toBe(200);
    expect(await payment.json()).toMatchObject({ amountCents: 2400, finalize_token: expect.any(String) });
    const subscriptionForm = stripeCalls("POST", "/v1/subscriptions")[0]!.form;
    expect(subscriptionForm.has("metadata[applied_coupon_id]")).toBe(false);
    expect(subscriptionForm.has("discounts[0][coupon]")).toBe(false);
    expect(stripeCalls("POST", "/v1/coupons")).toHaveLength(0);
    const signed = { ...selection, ticket: ticket({ pl: [listId] }) };
    const discountedPreview = await prepare(signed);
    expect(discountedPreview.status).toBe(200);
    expect(await discountedPreview.json()).toMatchObject({ currency: "usd", amountCents: 800 });
    reply("POST", stripe + "/v1/subscriptions", {
      ...subscription, id: "sub_discounted", latest_invoice: { ...subscription.latest_invoice, total: 800 },
    });
    const discountedPayment = await intent({ ...signed, attempt_id: otherAttempt });
    expect(discountedPayment.status).toBe(200);
    expect(await discountedPayment.json()).toMatchObject({ amountCents: 800 });
    const discountedForm = stripeCalls("POST", "/v1/subscriptions")[1]!.form;
    expect(discountedForm.get("discounts[0][coupon]")).toBe("coupon_" + kind);
    expect(discountedForm.get("metadata[applied_coupon_id]")).toBe("coupon_" + kind);
  });

  it("keeps regular first-time pricing and derives the plan type from the catalog without a ticket", async () => {
    offer.products = [{ ...item, plan_type_label: undefined, period: undefined }];
    reply("GET", account + "/stripe/plans", { success: true, data: [{ ...appPlan, firstChargePrice: 1400 }] });
    const preview = await prepare({ ticket: undefined });
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ amountCents: 1400, planType: "4_week" });
    const payment = await intent({ ticket: undefined });
    expect(payment.status).toBe(200);
    expect(await payment.json()).toMatchObject({ amountCents: 1400 });
    const form = stripeCalls("POST", "/v1/subscriptions")[0]!.form;
    expect(form.get("metadata[plan_type]")).toBe("4_week");
    expect(form.has("metadata[applied_coupon_id]")).toBe(false);
    expect(form.get("discounts[0][coupon]")).toBe("coupon_intro");
  });

  it("returns 503 before starting a payment when the finalize signing key is unset", async () => {
    env = { ...env, LEADGEN_CONFIG_SIGNING_KEY: undefined };
    await expectError(await intent(), 503, "FINALIZE_KEY_UNAVAILABLE");
    expect(fetchRouter).not.toHaveBeenCalled();
    expect(await getAttempt(env.DB, attempt)).toBeNull();
  });

  it.each([["other quote", quoteId + 1, true], ["forcing only", quoteId, false]] as const)(
    "leaves the test flag clear for a token marked '%s'", async (_reason, q, test) => {
      const token = await mintTestToken((await testVisitSecret(env))!, q, { test }, now());
      expect((await intent({ ticket: ticket({ t: true }) }, { ...auth, "x-lg-test": token })).status).toBe(200);
      expect(await getAttempt(env.DB, attempt)).toMatchObject({ quoteId, test: 0 });
      const request = new Request("https://checkout.example.test", { headers: { "x-lg-test": token } });
      expect(await readTestFlag({ ...env, LEADGEN_CONFIG_SIGNING_KEY: undefined }, request, q)).toBe(false);
    });

  it.each([["prepare", prepare], ["intent", intent]] as const)("%s verifies the offer, quote, signature and allowed price list before lookup", async (_name, send) => {
    const signed = ticket();
    const [payload, signature] = signed.split(".");
    const tampered = payload + "." + (signature![0] === "A" ? "B" : "A") + signature!.slice(1);
    for (const bad of [null, "", tampered, ticket({ exp: now() - 1 }), ticket({ q: "lgq_another" }), ticket({ o: "lgpo_another" })]) {
      await expectError(await send({ ticket: bad }), 403, "OFFER_TICKET_INVALID");
    }
    await expectError(await send({ price_list_id: "lgpr_unauthorized" }), 403, "PRICE_LIST_NOT_ALLOWED");
    expect(read).not.toHaveBeenCalled();
    expect(fetchRouter).not.toHaveBeenCalled();
    expect(await getAttempt(env.DB, attempt)).toBeNull();
  });

  it("stops a signed sale whose selected product has since been removed before quoting or charging it", async () => {
    offer.price_lists[0]!.items = offer.price_lists[0]!.items.filter(entry => entry.product_id !== productId);
    await expectError(await prepare({ price_list_id: sale }), 403, "PRICE_LIST_NOT_ALLOWED");
    await expectError(await intent({ price_list_id: sale }), 403, "PRICE_LIST_NOT_ALLOWED");
    expect(fetchRouter).not.toHaveBeenCalled();
  });

  it("requires canonical base64url, well-formed claims, one dot and an expiry within two hours", async () => {
    const seconds = now();
    const valid = ticket({ exp: seconds + 7200 });
    expect(await verifyOfferTicket(env, valid, seconds)).toEqual({ o: offerId, q: quote, v: "visitor", pl: [sale], t: false, exp: seconds + 7200 });
    const [payload] = valid.split(".");
    for (const bad of [valid + ".", valid + "=", signPayload(payload + "="), ticket({ exp: seconds }),
      ticket({ exp: seconds + 7201 }), signPayload(Buffer.from("invalid JSON").toString("base64url")),
      signPayload(Buffer.from(JSON.stringify({ o: offerId, q: quote, v: "v", t: false, exp: seconds + 1, pl: "any" })).toString("base64url"))]) {
      expect(await verifyOfferTicket(env, bad, seconds)).toBeNull();
    }
    expect(await verifyOfferTicket({ ...env, LEADGEN_CONFIG_SIGNING_KEY: undefined }, valid, seconds)).toBeNull();
  });
});

describe("unexpected checkout errors", () => {
  it.each([["prepare", prepare], ["intent", intent]] as const)(
    "logs and alerts on %s without exposing exception text or a custom name", async (operation, send) => {
      const privateValue = "do-not-log-this-fixture";
      read.mockRejectedValueOnce(Object.assign(new Error(privateValue), { name: privateValue }));
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const alert = vi.spyOn(slack, "postDynAlert").mockResolvedValue(true);
      await expectError(await send(), 500, "SUBSCRIPTION_INTERNAL");
      expect(alert).toHaveBeenCalledExactlyOnceWith(env, expect.any(String), {
        operation, code: "SUBSCRIPTION_INTERNAL", errorName: "UnknownError",
      });
      expect(log).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(log.mock.calls)).toContain("UnknownError");
      expect(JSON.stringify([log.mock.calls, alert.mock.calls[0]!.slice(1)])).not.toContain(privateValue);
    });

  it("keeps the safe error name of a failure inside the buyer lock", async () => {
    expect((await intent()).status).toBe(200);
    await updateAttempt(env.DB, attempt, { resultJson: "malformed-result-fixture" });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const alert = vi.spyOn(slack, "postDynAlert").mockResolvedValue(true);
    await expectError(await intent(), 500, "SUBSCRIPTION_INTERNAL");
    expect(alert).toHaveBeenCalledExactlyOnceWith(env, expect.any(String), {
      code: "SUBSCRIPTION_INTERNAL", operation: "intent", errorName: "SyntaxError",
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("malformed-result-fixture");
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(1);
  });
});

// Gap fix H row 4: a Stripe promotion code from the link arrives as a signed L8 list
// (l10/server/promo.ts). Live applies its coupon to the subscription (payment-worker flows.ts:154).
describe("link promotion code", () => {
  const linkList = "link-promo:40:coupon_walk40";

  it("prices and charges the plan with the coupon the ticket signed", async () => {
    const signed = ticket({ pl: [linkList] });
    const preview = await prepare({ price_list_id: linkList, ticket: signed });
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ amountCents: 1440, currency: "usd" });
    reply("POST", stripe + "/v1/subscriptions", { ...subscription, latest_invoice: { ...subscription.latest_invoice, total: 1440 } });
    const payment = await intent({ price_list_id: linkList, ticket: signed });
    expect(payment.status).toBe(200);
    expect(await payment.json()).toMatchObject({ amountCents: 1440 });
    const form = stripeCalls("POST", "/v1/subscriptions")[0]!.form;
    expect(form.get("discounts[0][coupon]")).toBe("coupon_walk40");
    expect(form.get("metadata[applied_coupon_id]")).toBe("coupon_walk40");
  });

  it("refuses a link list the ticket did not sign and any link list on a PayPro offer", async () => {
    await expectError(await prepare({ price_list_id: linkList }), 403, "PRICE_LIST_NOT_ALLOWED");
    offer.provider = "paypro";
    await expectError(await prepare({ price_list_id: linkList, ticket: ticket({ pl: [linkList] }) }), 403, "PRICE_LIST_NOT_ALLOWED");
  });
});
