import { createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { vaultDelete, vaultPut } from "../src/leadgen/dyn-vault";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { readPaymentOffer } from "../src/public/leadgen/dynamic/l8/payment-offer";
import { resolveCheckoutOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import * as registry from "../src/public/leadgen/dynamic/registry";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import {
  buildPayProCheckoutUrl, completedHandler, mintHandler, PAYPRO_TECHNICAL_FAILURE_REASONS, payProReturnOutcome, returnHandler, technicalFailureHandler,
} from "../src/public/leadgen/dynamic/l10/server/paypro";
import { createAttempt, getAttempt, updateAttempt } from "../src/public/leadgen/dynamic/l10/server/store";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

// Loading the reference's status predicate defines its lock class. The parity test never instantiates it.
vi.mock("cloudflare:workers", async importOriginal => ({
  ...await importOriginal<typeof import("cloudflare:workers")>(), DurableObject: class {},
}));

const route = "/lg/dyn/pay/paypro";
const origin = "https://checkout.example.test:8443";
const app = new Hono<{ Bindings: Env }>()
  .post(route + "/mint", mintHandler)
  .post(route + "/completed", completedHandler)
  .all(route + "/return", returnHandler)
  .post(route + "/technical-failure", technicalFailureHandler);
const account = "https://app.example.test/account";
const statusUrl = account + "/stripe/subscription/status";
const haltUrl = account + "/billing/paypro/technical-failure";
const profile = { id: "Buyer_Xy42", email: "buyer+offer@example.test" };
const quote = "lgq_paypro";
const quoteId = 41;
const offerId = "lgpo_paypro";
const primary = "lgpi_four_weeks";
const plan = "6a200fee2d3905fc6890bc0f";
const addon = "lgpi_sleep";
const exit = "lgpl_exit";
const attempt = "attempt-Primary";
const authorization = "Bearer fixture-account";
const configKey = "fixture-ticket-key";
const signingKey = "deadbeef0123456789abcdef";
const testKey = "fixture-paypro-test";
const internalKey = "fixture-app-internal";
const vaultOwner = { kind: "product_offer", id: offerId } as const;
const summary = { listPriceCents: 2400, introDiscountCents: 1400, totalTodayCents: 1000, currency: "usd" };
const inactive = { success: true, data: {
  hasPrimarySubscription: false, isPremium: false, pendingPayproOrder: null,
  payproOrderOutcomes: [], payproMonetaryReceipts: [],
} };
const ltvLabels = {
  ltv13_value: "8.000000", ltv13_version: "v2", ltv13_model: "model", ltv13_future_cash_usd: "2",
  ltv13_deduction_rate: "0.25", ltv13_fx_rate_to_usd: "1", ltv13_currency: "usd",
};

function ticket(priceLists = [exit], extra: Record<string, unknown> = { f: false }) {
  const claims = { o: offerId, q: quote, v: "visitor", pl: priceLists, t: false, ...extra, exp: Math.floor(Date.now() / 1000) + 3600 };
  const encoded = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const mac = createHmac("sha256", "dynfunnel-offer-ticket-v1:" + configKey).update(encoded).digest("base64url");
  return encoded + "." + mac;
}

async function signature(message: string) {
  const utf8 = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", utf8.encode(signingKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Buffer.from(await crypto.subtle.sign("HMAC", key, utf8.encode(message))).toString("hex");
}

async function error(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ error: { code } });
}

it.each(["", " \t "])("rejects a blank plan ID %j before signing a PayPro URL", async planId => {
  await expect(buildPayProCheckoutUrl({
    userId: profile.id, email: profile.email, attemptId: attempt, kind: "primary", productId: "138430",
    planId, signingKey, testMode: false,
  })).rejects.toMatchObject({ code: "PLAN_NOT_FOUND", status: 404 });
});

describe("PayPro account handlers", () => {
  let sqlite: SqliteDb;
  let env: Env;
  let offer: registry.DynPaymentOffer & { payment_settings?: { test_user_ids?: string[] } };
  let geo: { country?: string; regionCode?: string; region?: string } | undefined;
  const read = vi.fn<registry.DynProductOfferReader["read"]>(async (_db, _env, id) => id === offer.id ? offer : null);
  const routes = new Map<string, (request: Request) => Response | Promise<Response>>();
  const calls: Request[] = [];
  const work: Promise<unknown>[] = [];
  const ctx = { waitUntil(task: Promise<unknown>) { work.push(task); }, passThroughOnException() {}, props: {} };
  const fetchRouter = vi.fn<typeof fetch>(async (resource, init) => {
    const request = new Request(resource, init);
    calls.push(request);
    const handler = routes.get(request.method + " " + request.url);
    if (!handler) throw new Error("Unexpected fixture request " + request.method + " " + new URL(request.url).pathname);
    return handler(request);
  });
  const status = (payload: unknown) => routes.set("GET " + statusUrl, () => Response.json(payload));
  const halts = () => calls.filter(call => call.url === haltUrl);
  function post(path: string, body: Record<string, unknown>, auth = authorization) {
    const request = new Request(origin + route + path, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: auth }, body: JSON.stringify(body),
    });
    Object.defineProperty(request, "cf", { value: geo });
    return app.request(request, undefined, env, ctx);
  }
  const mint = (extra: Record<string, unknown> = {}, auth = authorization) => post("/mint", {
    quote_id: quote, offer_id: offerId, product_id: primary, attempt_id: attempt, kind: "primary", ticket: ticket(), ...extra,
  }, auth);
  const report = (extra: Record<string, unknown> = {}, auth = authorization) => post("/technical-failure", {
    quote_id: quote, attempt_id: attempt, reason: "timeout", ...extra,
  }, auth);
  const complete = (extra: Record<string, unknown> = {}, auth = authorization) => post("/completed", {
    quote_id: quote, attempt_id: attempt, ...extra,
  }, auth);
  const attemptRow = {
    attemptId: attempt, quoteId, offerId, productId: primary, provider: "paypro", mode: "test", kind: "plan",
    buyerKey: profile.id, status: "pending",
  } as const;
  async function checkout(extra: Record<string, unknown> = {}) {
    const res = await mint(extra);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.json<{ checkoutUrl: string; attemptId: string; delivery: string; testMode: boolean;
      addonEvidence?: { priorOrders: string[]; entitlementOnlyMs: number } }>();
    return { body, url: new URL(body.checkoutUrl) };
  }

  async function expectTestDenied(extra: Record<string, unknown> = {}) {
    const start = calls.length;
    const response = await mint(extra);
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body).toMatchObject({ error: { code: "PAYPRO_TEST_ACCESS_DENIED" } });
    expect(body).not.toHaveProperty("checkoutUrl");
    expect(calls.slice(start).map(call => [call.method, call.url])).toEqual([
      ["GET", account + "/users/profile"], ["GET", statusUrl],
    ]);
  }

  beforeEach(async () => {
    sqlite = createDb("0090");
    geo = { country: "US", regionCode: "NY" };
    env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: configKey };
    await env.DB.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'PayPro', 'quote_funnel', '[]')")
      .bind(quoteId, quote).run();
    await vaultPut(env.DB, env, vaultOwner, "paypro_signing_key", signingKey);
    await vaultPut(env.DB, env, vaultOwner, "paypro_secret_key", testKey);
    await vaultPut(env.DB, env, vaultOwner, "app_internal_key", internalKey);
    offer = {
      id: offerId, provider: "paypro", mode: "test", currency_display: "USD", label_settings: {},
      products: [
        { id: primary, kind: "subscription", provider_ref: "138430", app_plan_id: plan, regular_cents: 2400,
          period: { unit: "week", count: 4 } },
        { id: addon, kind: "one_time", provider_ref: "138579", paypro_variant: "sleep", addon_route: "feature_unlock", regular_cents: 990 },
      ],
      price_lists: [{ id: exit, name: "Exit", items: [{ product_id: primary, provider_ref: "MT-EXIT-4W" }] }],
      payment_settings: { app_api_base: account + "/", identity: "app_account", plan_source: "offer", test_user_ids: [profile.id] },
    };
    read.mockClear();
    vi.spyOn(registry, "dynProductOfferReader").mockReturnValue({ lane: "l8", read });
    calls.length = 0;
    work.length = 0;
    routes.clear();
    vi.stubGlobal("fetch", fetchRouter);
    routes.set("GET " + account + "/users/profile", () => Response.json({ success: true, data: { user: profile } }));
    status(inactive);
    routes.set("POST " + haltUrl, () => new Response(null, { status: 202 }));
  });
  afterEach(async () => {
    await Promise.all(work);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    sqlite.close();
  });

  it("mints the auction product and exit coupon for the authenticated buyer under the buyer lock", async () => {
    offer.payment_settings!.paypro = { parent_domain: "  wallet.example.test ", page_template: "Quote template", delivery: "redirect" };
    routes.set("GET " + statusUrl, async request => {
      expect(request.headers.get("Authorization")).toBe(authorization);
      expect(request.redirect).toBe("manual");
      expect(request.cache).toBe("no-store");
      expect(await env.DB.prepare("SELECT token FROM leadgen_dyn_pay_locks WHERE lock_key = ?")
        .bind("buyer:" + profile.id).first()).toBeTruthy();
      return Response.json(inactive);
    });
    const { body, url } = await checkout({
      price_list_id: exit, locale: "jp", summary, email: "untrusted@example.test", userId: "untrusted",
      labels: { fbc: "f".repeat(201), site_host: "untrusted.example", unknown: "ignored", ltv13_value: "99" },
    });
    expect(body).toEqual({ checkoutUrl: url.href, testMode: true, delivery: "redirect", attemptId: attempt });
    expect(url.origin + url.pathname).toBe("https://store.payproglobal.com/checkout");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      "products[1][id]": "138430", currency: "USD", language: "ja", "billing-email": profile.email,
      "parent-domain": "wallet.example.test", "page-template": "Quote template", "coupon-code-to-add": "MT-EXIT-4W",
      "x-userId": profile.id, "x-sig": await signature("v1:" + profile.id), "x-attemptId": attempt,
      "x-attemptSig": await signature(JSON.stringify(["paypro-attempt-v1", profile.id.toLowerCase(), attempt])),
      "x-planId": plan, "x-funnel_source": "join", "x-fbc": "f".repeat(200), "x-site_host": "checkout.example.test", "use-test-mode": "true",
      "secret-key": testKey, "mt-list": "2400", "mt-save": "1400", "mt-total": "1000", "mt-cur": "USD",
    });
    expect([...url.searchParams.keys()].slice(-4)).toEqual(["mt-list", "mt-save", "mt-total", "mt-cur"]);
    expect(calls.map(call => [call.url, call.headers.get("Authorization")])).toEqual([
      [account + "/users/profile", authorization], [statusUrl, authorization],
    ]);
    const stored = await getAttempt(env.DB, attempt);
    expect(stored).toMatchObject({ ...attemptRow, providerRef: null, amountCents: null });
    expect(JSON.parse(stored!.resultJson!)).toEqual({ accountBase: account });
  });

  it.each([false, true])("mints a live iframe ignoring caller mode, coupon and secret (test key set: %s)", async keySet => {
    offer.mode = "live";
    if (!keySet) await vaultDelete(env.DB, vaultOwner, "paypro_secret_key");
    const { body, url } = await checkout({ locale: "fr-FR", testMode: true, secretKey: testKey, couponCode: "body-coupon" });
    expect(body).toMatchObject({ testMode: false, delivery: "iframe" });
    expect(url.searchParams.get("language")).toBe("en");
    for (const name of ["secret-key", "use-test-mode", "coupon-code-to-add", "mt-total", "x-kind", "x-variant"]) {
      expect(url.searchParams.has(name), name).toBe(false);
    }
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ mode: "live", status: "pending" });
  });

  it.each([false, true])("F6 admits only unforced public L8 Test selections for a listed buyer (forced: %s)", async forced => {
    const saved = await createProductOffer(env.DB, {
      name: "Test member checkout", provider: "paypro", mode: "test", settings: DEFAULT_OFFER_SETTINGS,
      payment_settings: { identity: "app_account", app_api_base: account, test_user_ids: [profile.id] },
      products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 2400, app_plan_id: plan,
        interval: { unit: "week", count: 4 }, provider_ref: "138430", labels: [] }],
      codes: { from_link: false, items: [] }, price_lists: [],
    });
    const id = saved.id!;
    const owner = { kind: "product_offer", id } as const;
    await vaultPut(env.DB, env, owner, "paypro_signing_key", signingKey);
    await vaultPut(env.DB, env, owner, "paypro_secret_key", testKey);
    const now = new Date();
    const link = await mintTestToken((await testVisitSecret(env))!, quoteId,
      forced ? { test: false, forceOffer: id } : { test: true }, Math.floor(now.getTime() / 1000));
    const selection = await resolveCheckoutOffer(env, env.DB, {
      quote, source: { offer: id }, visitor: "test_visitor", cf: geo!, ...(forced ? { force: link } : { test: link }),
    }, now, "public");
    if (selection.status !== 200) throw new Error("Expected a resolved PayPro offer");
    expect(selection.body.arm).toBe(forced ? "forced" : "fixed");
    read.mockImplementationOnce(readPaymentOffer);
    const input = { ticket: selection.body.ticket, offer_id: id, product_id: saved.products[0]!.id };
    if (forced) return expectTestDenied(input);
    const { body, url } = await checkout(input);
    expect(body.testMode).toBe(true);
    expect(url.searchParams.get("secret-key")).toBe(testKey);
    expect(url.searchParams.get("use-test-mode")).toBe("true");
  });

  it.each([
    ["no list", undefined, { f: false }],
    ["a different verified account", ["untrusted"], { f: false }],
    ["a different case", [profile.id.toLowerCase()], { f: false }],
    ["a forced selection", [profile.id], { f: true }],
    ["a legacy ticket", [profile.id], {}],
  ] as const)("F6 refuses Test checkout with %s despite caller claims", async (_label, ids, claims) => {
    offer.payment_settings!.test_user_ids = ids && [...ids];
    await expectTestDenied({ ticket: ticket([], claims), userId: "untrusted", f: false, testMode: true });
  });

  it("F6 admits a marked, unforced selection for a trimmed test user ID", async () => {
    offer.payment_settings!.test_user_ids = [" " + profile.id + " "];
    const { body, url } = await checkout({ ticket: ticket([], { f: false, t: true }), userId: "untrusted", f: false, testMode: true });
    expect(body.testMode).toBe(true);
    expect(url.searchParams.get("use-test-mode")).toBe("true");
    expect(url.searchParams.get("secret-key")).toBe(testKey);
  });

  it("F6 refuses a forced Test upsell even for a verified test member", async () => {
    status({ success: true, data: { primarySubscription: { status: "active", provider: "payproglobal" }, payproMonetaryReceipts: [] } });
    await expectTestDenied({ ticket: ticket([], { f: true }), product_id: addon, kind: "upsell" });
  });

  it("F6 rejects a malformed forced flag and a ticket with an altered decision before mint", async () => {
    await error(await mint({ ticket: ticket([], { f: "false" }) }), 403, "OFFER_TICKET_INVALID");
    const [payload, signature] = ticket([], { f: true }).split(".");
    const changed = { ...JSON.parse(Buffer.from(payload!, "base64url").toString()), f: false };
    await error(await mint({ ticket: Buffer.from(JSON.stringify(changed)).toString("base64url") + "." + signature }), 403, "OFFER_TICKET_INVALID");
    expect(read).not.toHaveBeenCalled();
  });

  it("F6 refuses Test checkout without a mode-specific or shared secret key", async () => {
    await vaultDelete(env.DB, vaultOwner, "paypro_secret_key");
    await vaultPut(env.DB, env, vaultOwner, "paypro_secret_key_test", "unused-slot");
    await expectTestDenied();
  });

  it("F6 sends the operator's funnel source on the PayPro checkout URL", async () => {
    offer.label_settings.funnel_source = " joinv4 ";
    const { url } = await checkout({ labels: { funnel_source: "join" } });
    expect(url.searchParams.get("x-funnel_source")).toBe("joinv4");
  });

  it.each([
    ["PAYPRO_LEASE_CHANGED", "paypro_lease_changed"],
    ["https://store.payproglobal.com/checkout?secret-key=" + testKey + "&email=" + profile.email, "other"],
  ])("F6 logs a fixed PayPro 500 cause (%#)", async (message, failure) => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    read.mockRejectedValueOnce(new Error(message));
    await error(await mint(), 500, "CHECKOUT_UNAVAILABLE");
    expect(info.mock.calls).toEqual([["paypro_mint_refused", { code: "CHECKOUT_UNAVAILABLE", status: 500, failure }]]);
  });

  it("F6 records completion and technical-report service failures without exception text", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(env.DB, "prepare").mockImplementation(() => { throw new Error("private failure: " + testKey); });
    await error(await complete(), 503, "CHECKOUT_UNAVAILABLE");
    await error(await report(), 500, "CHECKOUT_UNAVAILABLE");
    expect(info.mock.calls).toEqual([
      ["paypro_completed_refused", { code: "CHECKOUT_UNAVAILABLE", status: 503, failure: "other" }],
      ["paypro_technical_failure_refused", { code: "CHECKOUT_UNAVAILABLE", status: 500, failure: "other" }],
    ]);
  });

  it.each([undefined, "", " \t "])("uses the add-on product and variant with optional App plan ID %j after the backend confirms the primary", async appPlanId => {
    offer.products[1]!.app_plan_id = appPlanId;
    await checkout();
    status({ data: {
      primarySubscription: { status: "active", provider: "payproglobal", providerOrderId: "order-42" },
      payproMonetaryReceipts: [{ attemptId: attempt, orderId: "order-42", applied: true, at: new Date().toISOString() }],
      payproOrderOutcomes: [{ attemptId: "previous", orderId: "previous-order", outcome: "refunded" }],
    } });
    const { url } = await checkout({ product_id: addon, kind: "upsell", attempt_id: "addon-1", locale: "es-MX", variant: "belly" });
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      "products[1][id]": "138579", "x-planId": addon, language: "es", "x-kind": "upsell", "x-variant": "sleep",
    });
    expect(await getAttempt(env.DB, "addon-1")).toMatchObject({ buyerKey: profile.id, kind: "addon", providerRef: null, status: "pending" });
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ status: "succeeded", providerRef: "order-42" });
    await error(await mint({ kind: "upsell" }), 400, "PAYPRO_INELIGIBLE");
  });

  it.each(["", " \t "])("uses the email offer's product ID for a cleared PayPro plan ID %j", async appPlanId => {
    offer.payment_settings!.identity = "email";
    offer.products[0]!.app_plan_id = appPlanId;
    const { url } = await checkout();
    expect(url.searchParams.get("x-planId")).toBe(primary);
  });

  it.each(["offer", "app_account"] as const)("refuses a missing required PayPro App plan ID with %s pricing before minting", async source => {
    offer.payment_settings!.plan_source = source;
    offer.payment_settings!.identity = source === "offer" ? "app_account" : "email";
    offer.products[0]!.app_plan_id = " \t ";
    await error(await mint(), 404, "PLAN_NOT_FOUND");
    expect(calls).toHaveLength(0);
    expect(await getAttempt(env.DB, attempt)).toBeNull();
  });

  it("F6 refuses standalone Test primary and upsell checkouts without a signed routing decision", async () => {
    const unsigned = { ticket: undefined, couponCode: "unsigned-discount" };
    await expectTestDenied(unsigned);
    status({ success: true, data: { primarySubscription: { status: "active", provider: "payproglobal" }, payproMonetaryReceipts: [] } });
    await expectTestDenied({ ...unsigned, product_id: addon, kind: "upsell", attempt_id: "standalone-addon" });
  });

  it("F6 omits caller coupons and test secrets and preserves upsell parameters on signed live checkouts", async () => {
    offer.mode = "live";
    const input = { ticket: ticket([]), couponCode: "unsigned-discount" };
    const purchased = await checkout(input);
    expect(purchased.body.testMode).toBe(false);
    expect(purchased.url.searchParams.has("use-test-mode")).toBe(false);
    expect(purchased.url.searchParams.has("secret-key")).toBe(false);
    expect(purchased.url.searchParams.has("coupon-code-to-add")).toBe(false);
    status({ success: true, data: { hasPrimarySubscription: true,
      primarySubscription: { provider: "payproglobal", status: "active", providerOrderId: "standalone-order" },
      payproMonetaryReceipts: [{ attemptId: attempt, orderId: "standalone-order", applied: true, at: new Date().toISOString() }],
    } });
    const additional = await checkout({ ...input, product_id: addon, kind: "upsell", attempt_id: "standalone-addon" });
    expect(Object.fromEntries(additional.url.searchParams)).toMatchObject({
      "x-kind": "upsell", "x-variant": "sleep", "x-userId": profile.id, "x-attemptId": "standalone-addon",
    });
    expect(additional.body.testMode).toBe(false);
    expect(additional.url.searchParams.has("use-test-mode")).toBe(false);
    expect(additional.url.searchParams.has("secret-key")).toBe(false);
    expect(additional.url.searchParams.has("coupon-code-to-add")).toBe(false);
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ status: "succeeded" });
  });

  it("keeps unsigned live offers, price lists and invalid presented tickets outside standalone test checkout", async () => {
    await error(await mint({ ticket: undefined, price_list_id: exit }), 403, "OFFER_TICKET_INVALID");
    await error(await mint({ ticket: null }), 403, "OFFER_TICKET_INVALID");
    await error(await mint({ ticket: "invalid" }), 403, "OFFER_TICKET_INVALID");
    expect(read).not.toHaveBeenCalled();
    await error(await mint({ ticket: undefined, quote_id: "missing-quote" }), 404, "QUOTE_NOT_FOUND");
    offer.mode = "live";
    await error(await mint({ ticket: undefined, testMode: true }), 403, "OFFER_TICKET_INVALID");
    await error(await mint({ ticket: undefined, kind: "upsell", product_id: addon }), 403, "OFFER_TICKET_INVALID");
    expect(calls).toHaveLength(0);
    expect(await getAttempt(env.DB, attempt)).toBeNull();
  });

  it("accepts the upsell wire kind for an add-on product and keeps its checkout separate from the primary", async () => {
    const product = offer.products[1]!;
    product.kind = "addon";
    product.app_plan_id = "coaching-app-plan";
    delete product.addon_route;
    delete product.paypro_variant;
    status({ success: true, data: { hasPrimarySubscription: true, primarySubscription: { provider: "payproglobal", status: "active" } } });
    await error(await mint({ product_id: addon, kind: "primary" }), 400, "PAYPRO_INELIGIBLE");
    await error(await mint({ product_id: addon, kind: "addon" }), 400, "INVALID_REQUEST");
    const other = { ...attemptRow, kind: "addon" as const, attemptId: "other-addon", productId: "different" };
    await createAttempt(env.DB, other);
    const { url } = await checkout({ product_id: addon, kind: "upsell", attempt_id: "additional", replaces_attempt_id: other.attemptId });
    expect(url.searchParams.get("x-kind")).toBe("upsell");
    expect(url.searchParams.get("x-planId")).toBe(product.app_plan_id);
    expect(url.searchParams.get("x-attemptId")).toBe("additional");
    expect(url.searchParams.has("x-variant")).toBe(false);
    expect(await getAttempt(env.DB, other.attemptId)).toMatchObject({ status: "pending", productId: "different" });
    expect(await getAttempt(env.DB, "additional")).toMatchObject({ kind: "addon", productId: addon, status: "pending" });
  });

  it("allows one open feature checkout across two tabs and overlapping products, leaving coaching and other buyers independent", async () => {
    offer.payment_settings!.test_user_ids = [profile.id, "BuyerTwo"];
    const bundle = { ...offer.products[1]!, id: "bundle", paypro_variant: "bundle" };
    const coaching = { ...offer.products[1]!, id: "coaching", addon_route: "special" as const };
    offer.products.push(bundle, coaching);
    status({ success: true, data: { primarySubscription: { status: "active", provider: "payproglobal" },
      payproMonetaryReceipts: [{ orderId: "paid-before", applied: true }, { orderId: "not-applied", applied: false }] } });
    const fields = { product_id: addon, kind: "upsell" };
    const tabs = ["tab-1", "tab-2"];
    const replies = await Promise.all(tabs.map(attempt_id => mint({ ...fields, attempt_id })));
    expect(replies.map(reply => reply.status).sort()).toEqual([200, 409]);
    const index = replies.findIndex(reply => reply.ok);
    const first = tabs[index]!;
    const second = tabs[1 - index]!;
    const minted = await replies[index]!.json<{ addonEvidence: { priorOrders: string[]; entitlementOnlyMs: number } }>();
    expect(minted.addonEvidence).toEqual({ priorOrders: ["paid-before"], entitlementOnlyMs: 300_000 });
    await error(await mint({ ...fields, attempt_id: second }), 409, "PAYPRO_PENDING");
    await error(await mint({ ...fields, product_id: bundle.id, attempt_id: second, replaces_attempt_id: first }), 409, "PAYPRO_PENDING");
    offer.mode = "live";
    await error(await mint({ ...fields, attempt_id: second }), 409, "PAYPRO_PENDING");
    offer.mode = "test";
    expect(await getAttempt(env.DB, first)).toMatchObject({ status: "pending" });
    expect(await getAttempt(env.DB, second)).toBeNull();
    await checkout({ product_id: coaching.id, kind: "upsell", attempt_id: "independent-coaching" });
    routes.set("GET " + account + "/users/profile", () => Response.json({ success: true, data: { user: { ...profile, id: "BuyerTwo" } } }));
    await checkout({ ...fields, attempt_id: "second-buyer" });
  });

  it("requires the successor's own receipt after an unresolved add-on lease expires or the buyer explicitly replaces it", async () => {
    status({ success: true, data: { primarySubscription: { provider: "payproglobal", status: "active" }, payproMonetaryReceipts: [] } });
    const fields = { product_id: addon, kind: "upsell" };
    await checkout({ ...fields, attempt_id: "old-addon" });
    const retry = await checkout({ ...fields, attempt_id: "same-tab-retry", replaces_attempt_id: "old-addon" });
    expect(retry.body.addonEvidence?.entitlementOnlyMs).toBe(0);
    expect(await getAttempt(env.DB, "old-addon")).toMatchObject({ status: "canceled" });
    await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', '-5 minutes') WHERE attempt_id = ?")
      .bind("same-tab-retry").run();
    const next = await checkout({ ...fields, attempt_id: "next-tab" });
    expect(next.body.addonEvidence?.entitlementOnlyMs).toBe(0);
    await error(await mint({ ...fields, attempt_id: "another-tab" }), 409, "PAYPRO_PENDING");
    status({ success: true, data: { primarySubscription: { provider: "payproglobal", status: "active" },
      payproMonetaryReceipts: [], payproOrderOutcomes: ["same-tab-retry", "next-tab"].map(id =>
        ({ attemptId: id, orderId: "order-" + id, outcome: "declined" })) } });
    const afterDecline = await checkout({ ...fields, attempt_id: "after-confirmed-declines" });
    expect(afterDecline.body.addonEvidence?.entitlementOnlyMs).toBe(300_000);
    expect(await getAttempt(env.DB, "next-tab")).toMatchObject({ status: "canceled" });
  });

  it.each([
    ["special", { specialSubscription: { provider: "payproglobal", status: "trialing" } }],
    ["feature_unlock", { purchasedFeatureUnlocks: ["sleep_reset"] }],
  ] as const)("refuses a %s purchase when the account already owns the add-on before mint", async (addonRoute, owned) => {
    offer.products[1]!.addon_route = addonRoute;
    status({ success: true, data: { primarySubscription: { status: "active", provider: "payproglobal" }, ...owned } });
    await error(await mint({ product_id: addon, kind: "upsell" }), 409, "UPSELL_ALREADY_OWNED");
    expect(await getAttempt(env.DB, attempt)).toBeNull();
  });

  it.each([
    [null, "UPSELL_REQUIRES_PAYPRO_PRIMARY"],
    [{ status: "active", provider: "stripe" }, "UPSELL_REQUIRES_PAYPRO_PRIMARY"],
    [{ status: "active", provider: "payproglobal", cancelAtPeriodEnd: true }, "UPGRADE_BLOCKED_AFTER_CANCEL"],
  ] as const)("requires an eligible PayPro primary before opening an add-on checkout (%j)", async (primaryRow, code) => {
    status({ success: true, data: { hasPrimarySubscription: true, provider: "payproglobal", primarySubscription: primaryRow } });
    await error(await mint({ product_id: addon, kind: "upsell" }), 409, code);
    expect(await getAttempt(env.DB, attempt)).toBeNull();
  });

  it.each(["refunded", "charged_back"])("keeps the primary unsettled when its PayPro order is %s", async outcome => {
    await checkout();
    const at = new Date().toISOString();
    status({ success: true, data: {
      hasPrimarySubscription: true,
      primarySubscription: { status: "active", provider: "payproglobal", providerOrderId: "reversed-order" },
      payproMonetaryReceipts: [{ attemptId: attempt, orderId: "reversed-order", applied: true, at }],
      payproOrderOutcomes: [{ attemptId: null, orderId: "reversed-order", outcome, at }],
    } });
    await error(await mint({ product_id: addon, kind: "upsell", attempt_id: "new-addon" }), 409, "PAYPRO_PENDING");
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ status: "pending", providerRef: null });
  });

  it("keeps an unresolved primary lease during an add-on checkout even for an active member", async () => {
    await createAttempt(env.DB, attemptRow);
    const at = new Date().toISOString();
    status({ data: {
      primarySubscription: { status: "active", provider: "payproglobal", providerOrderId: "paid-order" },
      payproMonetaryReceipts: [
        { attemptId: attempt, orderId: "paid-order", applied: false, at },
        { attemptId: attempt, orderId: "unrelated-order", applied: true, at },
        { attemptId: "previous-attempt", orderId: "paid-order", applied: true, at },
      ],
    } });
    await error(await mint({ product_id: addon, kind: "upsell", attempt_id: "new-addon" }), 409, "PAYPRO_PENDING");
    expect((await getAttempt(env.DB, attempt))?.status).toBe("pending");
  });

  it("checks the ticket and its price lists before the offer, buyer, or account status", async () => {
    await error(await mint({ ticket: "invalid", kind: "invalid" }), 403, "OFFER_TICKET_INVALID");
    await error(await mint({ offer_id: "another" }), 403, "OFFER_TICKET_INVALID");
    await error(await mint({ price_list_id: exit, ticket: ticket([]) }), 403, "PRICE_LIST_NOT_ALLOWED");
    expect(read).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    expect(await getAttempt(env.DB, attempt)).toBeNull();
  });

  it("rejects a Stripe offer, a stale coupon, a missing account, and invalid mint input", async () => {
    offer.provider = "stripe";
    await error(await mint(), 400, "PAYPRO_INELIGIBLE");
    offer.provider = "paypro";
    offer.price_lists = [];
    await error(await mint({ price_list_id: exit }), 403, "PRICE_LIST_NOT_ALLOWED");
    await error(await mint({}, ""), 401, "ACCOUNT_MISSING");
    for (const fields of [{ attempt_id: "" }, { replaces_attempt_id: attempt }, { locale: "123" }, { labels: { fbc: 3 } }]) {
      await error(await mint(fields), 400, "INVALID_REQUEST");
    }
    expect(calls).toHaveLength(0);
    expect(await getAttempt(env.DB, attempt)).toBeNull();
  });

  it("requires the signing key in its unsuffixed slot and leaves the attempt available for retry", async () => {
    await vaultDelete(env.DB, vaultOwner, "paypro_signing_key");
    await vaultPut(env.DB, env, vaultOwner, "paypro_signing_key_test", "unused-slot");
    await error(await mint(), 503, "OFFER_KEYS_MISSING");
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ ...attemptRow, status: "failed" });
    await vaultPut(env.DB, env, vaultOwner, "paypro_signing_key", signingKey);
    await checkout();
  });

  it.each([
    ["catalog_unconfigured", "CATALOG_UNCONFIGURED"], ["eligibility_unavailable", "ELIGIBILITY_UNAVAILABLE"],
  ])("accepts an authenticated technical report after a %s mint failure", async (reason, code) => {
    let atEligibility: Awaited<ReturnType<typeof getAttempt>> | undefined;
    let prematureReport: Response | undefined;
    if (reason === "catalog_unconfigured") {
      offer.products[0]!.provider_ref = "";
    } else {
      routes.set("GET " + statusUrl, async () => {
        atEligibility = await getAttempt(env.DB, attempt);
        prematureReport = await report({ reason });
        return new Response(null, { status: 503 });
      });
    }
    await error(await mint(), 503, code);
    if (reason === "eligibility_unavailable") {
      expect(atEligibility).toMatchObject({ ...attemptRow, status: "created" });
      await error(prematureReport!, 403, "ATTEMPT_NOT_OWNER");
    }
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ ...attemptRow, status: "failed", resultJson: null });
    routes.set("GET " + account + "/users/profile", () => Response.json({ success: true, data: { user: { ...profile, id: "other" } } }));
    await error(await report({ reason }), 403, "ATTEMPT_NOT_OWNER");
    expect(halts()).toHaveLength(0);
    routes.set("GET " + account + "/users/profile", () => Response.json({ success: true, data: { user: profile } }));
    for (let i = 0; i < 2; i++) {
      const response = await report({ reason });
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ accepted: true });
    }
    expect(halts()).toHaveLength(1);
    expect(await halts()[0]!.json()).toMatchObject({ reason, attemptId: attempt });
  });

  it("accepts only the original authenticated bearer and selection when the app profile service recovers", async () => {
    const profileRoute = "GET " + account + "/users/profile";
    routes.set(profileRoute, () => new Response(null, { status: 503 }));
    const retryId = "retry-after-outage";
    for (const id of [attempt, retryId]) {
      await error(await mint({ attempt_id: id, price_list_id: exit }), 503, "ACCOUNT_UNAVAILABLE");
    }
    const failed = await getAttempt(env.DB, attempt);
    const retry = await getAttempt(env.DB, retryId);
    expect(failed).toMatchObject({ attemptId: attempt, quoteId, offerId, productId: primary, status: "failed", providerRef: null });
    expect(failed!.buyerKey).not.toBe(profile.id);
    expect(JSON.stringify(failed)).not.toContain(authorization.slice("Bearer ".length));
    const stored = JSON.parse(failed!.resultJson!);
    expect(stored.bearerDigest).toEqual(expect.any(String));
    expect(JSON.parse(retry!.resultJson!).bearerDigest).not.toBe(stored.bearerDigest);
    await error(await report(), 503, "ACCOUNT_UNAVAILABLE");

    const otherBearer = "Bearer different-account-token";
    const refreshed = "Bearer refreshed-account-token";
    routes.set(profileRoute, req => Response.json({ success: true, data: {
      user: req.headers.get("Authorization") === otherBearer ? { ...profile, id: "other" } : profile,
    } }));
    // Before the original profile is verified, even a fresh token for this account cannot claim the attempt.
    await error(await report({}, otherBearer), 403, "ATTEMPT_NOT_OWNER");
    await error(await report({}, refreshed), 403, "ATTEMPT_NOT_OWNER");
    await error(await report({ quote_id: "other" }), 403, "ATTEMPT_NOT_OWNER");
    await error(await mint({ attempt_id: retryId, price_list_id: exit }, otherBearer), 403, "ATTEMPT_NOT_OWNER");
    await error(await mint({ attempt_id: retryId }), 403, "ATTEMPT_NOT_OWNER");
    expect((await getAttempt(env.DB, retryId))?.buyerKey).toBe(retry!.buyerKey);
    expect(halts()).toHaveLength(0);

    expect((await report({ reason: "checkout_unavailable" })).status).toBe(202);
    expect((await report({ reason: "checkout_unavailable" }, refreshed)).status).toBe(202);
    await error(await report({}, otherBearer), 403, "ATTEMPT_NOT_OWNER");
    const verified = await getAttempt(env.DB, attempt);
    expect(verified).toMatchObject({ buyerKey: profile.id, status: "failed" });
    expect(JSON.parse(verified!.resultJson!)).toEqual({ priceListId: exit, halt_sent: true });
    await error(await mint({}, refreshed), 403, "ATTEMPT_NOT_OWNER");
    expect(halts()).toHaveLength(1);
    const recovered = await checkout({ attempt_id: retryId, price_list_id: exit });
    expect(recovered.url.searchParams.get("x-userId")).toBe(profile.id);
    expect(recovered.url.searchParams.get("coupon-code-to-add")).toBe("MT-EXIT-4W");
    expect(await getAttempt(env.DB, retryId)).toMatchObject({ buyerKey: profile.id, status: "pending" });
  });

  it("keeps a rejected bearer from reserving an attempt or reporting a technical failure", async () => {
    routes.set("GET " + account + "/users/profile", () => new Response(null, { status: 401 }));
    await error(await mint(), 401, "ACCOUNT_INVALID");
    expect(await getAttempt(env.DB, attempt)).toBeNull();
    await error(await report(), 403, "ATTEMPT_NOT_OWNER");
    expect(halts()).toHaveLength(0);
  });

  it("refuses live, trialing, past-due and canceled-but-still-accessible primaries", async () => {
    for (const row of [
      { isPremium: true }, { hasPrimarySubscription: true }, { subscription: { status: "active" } },
      { primary: { status: "trialing" } }, { primary: { status: "past_due" } }, { primary: { status: "canceled" } },
      { subscription: { status: "canceled", payproAccessEndedAt: Date.now() + 60_000 } },
    ]) {
      status({ success: true, data: row });
      await error(await mint(), 409, "PURCHASE_ALREADY_ACTIVE");
    }
    expect(await getAttempt(env.DB, attempt)).toBeNull();
  });

  it("holds an external pending order by its ID, including when replacing a local checkout", async () => {
    status({ success: true, data: { pendingPayproOrder: { orderId: "pp-123" } } });
    const res = await mint({ replaces_attempt_id: "old" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "PAYPRO_PENDING", orderId: "pp-123", reason: "hold_open" } });
    expect(await getAttempt(env.DB, attempt)).toBeNull();
  });

  it("refuses unreadable or ambiguous status and allows a canceled primary whose access ended", async () => {
    routes.set("GET " + statusUrl, () => new Response(null, { status: 503 }));
    await error(await mint(), 503, "ELIGIBILITY_UNAVAILABLE");
    for (const invalid of [{ hasPrimarySubscription: false }, { data: [] }, { success: false, isPremium: false },
      { primary: { status: "active", currentPeriodEnd: "2026-02-30T00:00:00Z" } }]) {
      status(invalid);
      await error(await mint(), 503, "ELIGIBILITY_UNAVAILABLE");
    }
    status({ primary: { status: "canceled", payproAccessEndedAt: "2020-01-01T00:00:00Z" }, pendingPayproOrder: { orderId: " " } });
    await checkout();
  });

  it("holds a recent primary lease until the caller replaces that attempt, including on a second retry", async () => {
    await createAttempt(env.DB, { ...attemptRow, attemptId: "old" });
    await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', '-4 minutes') WHERE attempt_id = ?")
      .bind("old").run();
    for (const fields of [{}, { replaces_attempt_id: "other" }]) {
      const res = await mint(fields);
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: { code: "PAYPRO_PENDING", reason: "lease" } });
    }
    await checkout({ replaces_attempt_id: "old" });
    await error(await mint({ attempt_id: "retry" }), 409, "PAYPRO_PENDING");
    await checkout({ attempt_id: "retry", replaces_attempt_id: attempt });
    for (const id of ["old", attempt]) expect((await getAttempt(env.DB, id))?.status).toBe("canceled");
    expect((await getAttempt(env.DB, "retry"))?.status).toBe("pending");
  });

  it("ignores a lease at five minutes and isolates other buyers, providers, add-ons and terminal attempts", async () => {
    await createAttempt(env.DB, { ...attemptRow, attemptId: "expired" });
    await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', '-5 minutes') WHERE attempt_id = ?")
      .bind("expired").run();
    await createAttempt(env.DB, { ...attemptRow, attemptId: "other", buyerKey: "otherBuyer" });
    await createAttempt(env.DB, { ...attemptRow, attemptId: "stripe", provider: "stripe" });
    await createAttempt(env.DB, { ...attemptRow, attemptId: "addon", kind: "addon" });
    await createAttempt(env.DB, { ...attemptRow, attemptId: "failed", status: "failed" });
    await error(await mint({ replaces_attempt_id: "other" }), 409, "PAYPRO_PENDING");
    await checkout();
    expect((await getAttempt(env.DB, "other"))?.status).toBe("pending");
  });

  it("keeps the old lease when a replacement attempt ID belongs to someone else", async () => {
    await createAttempt(env.DB, { ...attemptRow, attemptId: "old" });
    await createAttempt(env.DB, { ...attemptRow, buyerKey: "otherBuyer" });
    await error(await mint({ replaces_attempt_id: "old" }), 403, "ATTEMPT_NOT_OWNER");
    expect((await getAttempt(env.DB, "old"))?.status).toBe("pending");
    expect((await getAttempt(env.DB, attempt))?.buyerKey).toBe("otherBuyer");
  });

  it("gives a replacement its full lease when a failed D1 write is retried", async () => {
    await createAttempt(env.DB, { ...attemptRow, attemptId: "old" });
    await env.DB.prepare(`CREATE TEMP TRIGGER fail_mint BEFORE UPDATE OF status ON leadgen_dyn_pay_attempts
      WHEN NEW.status = 'pending' BEGIN SELECT RAISE(ABORT, 'fixture write failure'); END`).bind().run();
    await error(await mint({ replaces_attempt_id: "old" }), 500, "CHECKOUT_UNAVAILABLE");
    expect((await getAttempt(env.DB, "old"))?.status).toBe("pending");
    expect((await getAttempt(env.DB, attempt))?.status).toBe("failed");
    await env.DB.prepare("DROP TRIGGER fail_mint").bind().run();
    await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', '-10 minutes') WHERE attempt_id = ?")
      .bind(attempt).run();
    await checkout({ replaces_attempt_id: "old" });
    expect((await getAttempt(env.DB, "old"))?.status).toBe("canceled");
    await error(await mint({ attempt_id: "another" }), 409, "PAYPRO_PENDING");
  });

  it("P1 #29 pins the latest unpaid checkout at first completion even days after mint, without renewing it on replay", async () => {
    await checkout();
    await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', '-3 days') WHERE attempt_id = ?")
      .bind(attempt).run();
    await createAttempt(env.DB, { ...attemptRow, attemptId: "failed-later", status: "failed" });
    const first = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(first);
    const signal = await complete({ orderId: "untrusted", completed_at: 1 });
    expect(signal.status).toBe(204);
    expect(signal.headers.get("Cache-Control")).toBe("no-store");
    expect(await signal.text()).toBe("");
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ status: "completed", completedAt: first, providerRef: null });
    clock.mockReturnValue(first + 24 * 60 * 60_000 - 1);
    expect((await complete()).status).toBe(204);
    expect((await getAttempt(env.DB, attempt))?.completedAt).toBe(first);
    clock.mockReturnValue(first + 24 * 60 * 60_000);
    await error(await complete(), 404, "PAYPRO_ATTEMPT_NOT_FOUND");
  });

  it("P1 #29 authenticates completion and excludes other buyers, quotes, providers, add-ons and closed attempts", async () => {
    await checkout();
    await error(await complete({}, ""), 401, "ACCOUNT_MISSING");
    await error(await complete({ outcome: "declined" }), 400, "INVALID_REQUEST");
    for (const fields of [{ quote_id: "wrong" }, { attempt_id: "missing" }]) {
      await error(await complete(fields), 404, "PAYPRO_ATTEMPT_NOT_FOUND");
    }
    routes.set("GET " + account + "/users/profile", req => Response.json({ success: true, data: { user:
      req.headers.get("Authorization") === authorization ? profile : { ...profile, id: "other" },
    } }));
    await error(await complete({ userId: profile.id }, "Bearer other"), 404, "PAYPRO_ATTEMPT_NOT_FOUND");
    for (const [id, fields] of [
      ["stripe", { provider: "stripe" }], ["addon", { kind: "addon" }], ["closed", { status: "succeeded" }],
    ] as const) {
      await createAttempt(env.DB, { ...attemptRow, ...fields, attemptId: id });
      await error(await complete({ attempt_id: id }), 404, "PAYPRO_ATTEMPT_NOT_FOUND");
    }
    expect((await getAttempt(env.DB, attempt))?.status).toBe("pending");
  });

  it("P1 #29 never resurrects the older expired unpaid lease after a later checkout is minted", async () => {
    await checkout();
    await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', '-6 minutes') WHERE attempt_id = ?")
      .bind(attempt).run();
    await checkout({ attempt_id: "latest" });
    await error(await complete(), 404, "PAYPRO_ATTEMPT_NOT_FOUND");
    expect((await complete({ attempt_id: "latest" })).status).toBe(204);
  });

  it("P1 #18 blocks mint and explicit replacement until exactly 24 hours after first completion", async () => {
    await checkout();
    await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', '-3 days') WHERE attempt_id = ?")
      .bind(attempt).run();
    const first = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(first);
    expect((await complete()).status).toBe(204);
    clock.mockReturnValue(first + 24 * 60 * 60_000 - 1);
    for (const fields of [{}, { replaces_attempt_id: attempt }]) {
      const res = await mint({ attempt_id: "next", ...fields });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: { code: "PAYPRO_PENDING", reason: "completed" } });
      expect(await getAttempt(env.DB, "next")).toBeNull();
    }
    clock.mockReturnValue(first + 24 * 60 * 60_000);
    await checkout({ attempt_id: "next" });
  });

  it("P1 #18 admits an add-on after a matching applied receipt settles its completed PayPro primary", async () => {
    await checkout();
    expect((await complete()).status).toBe(204);
    geo = { country: "US", regionCode: "TX" };
    const member = { primarySubscription: { status: "active", provider: "payproglobal", providerOrderId: "primary-paid" } };
    const request = { product_id: addon, kind: "upsell", attempt_id: "next-addon" };
    const receipt = { attemptId: attempt, orderId: "primary-paid", at: new Date().toISOString() };
    status({ success: true, data: { ...member, payproMonetaryReceipts: [{ ...receipt, applied: false }] } });
    await error(await mint(request), 409, "PAYPRO_PENDING");
    status({ success: true, data: { ...member, payproMonetaryReceipts: [{ ...receipt, applied: true }] } });
    await checkout(request);
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ status: "succeeded", providerRef: receipt.orderId });
  });

  it("P1 #18 keeps a completed lease when an add-on sees an unauthenticated or partly malformed receipt journal", async () => {
    await checkout();
    expect((await complete()).status).toBe(204);
    const receipt = { attemptId: attempt, orderId: "primary-paid", at: new Date().toISOString(), applied: true };
    const primarySubscription = { status: "active", provider: "payproglobal", providerOrderId: receipt.orderId };
    for (const payload of [
      { data: { primarySubscription, payproMonetaryReceipts: [receipt] } },
      { success: true, data: { primarySubscription, payproMonetaryReceipts: [receipt, { orderId: "malformed" }] } },
    ]) {
      status(payload);
      await error(await mint({ product_id: addon, kind: "upsell", attempt_id: "new-addon" }), 409, "PAYPRO_PENDING");
      expect(await getAttempt(env.DB, attempt)).toMatchObject({ status: "completed", providerRef: null });
      expect(await getAttempt(env.DB, "new-addon")).toBeNull();
    }
  });

  it("P1 #30 checks charge evidence before replacing the named lease, including an uncorrelated receipt at mint time", async () => {
    await checkout();
    const minted = await env.DB.prepare("SELECT round(unixepoch(created_at, 'subsec') * 1000) AS ts FROM leadgen_dyn_pay_attempts WHERE attempt_id = ?")
      .bind(attempt).first<{ ts: number }>();
    const replace = { attempt_id: "replacement", replaces_attempt_id: attempt };
    for (const [attemptId, time] of [[attempt, minted!.ts - 1], [null, minted!.ts]] as const) {
      const receipt = { orderId: "order", attemptId, applied: false, at: new Date(time).toISOString() };
      status({ success: true, data: { ...inactive.data, payproMonetaryReceipts: [receipt] } });
      const response = await mint(replace);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ error: { code: "PAYPRO_PENDING", reason: "monetary_evidence_unresolved" } });
      expect((await getAttempt(env.DB, attempt))?.status).toBe("pending");
      expect(await getAttempt(env.DB, "replacement")).toBeNull();
    }
    status({ success: true, data: { ...inactive.data, payproMonetaryReceipts: [
      { orderId: "old", attemptId: null, applied: true, at: new Date(minted!.ts - 1).toISOString() },
      { orderId: "other", attemptId: "different", applied: true, at: new Date(minted!.ts).toISOString() },
    ] } });
    await checkout(replace);
  });

  it("P1 #30 retires a completed checkout only for one authenticated decline correlated to that attempt", async () => {
    await checkout();
    expect((await complete()).status).toBe(204);
    const retry = { attempt_id: "retry-declined", replaces_attempt_id: attempt };
    const declined = { orderId: "order", attemptId: attempt, outcome: "declined", at: new Date().toISOString() };
    for (const outcomes of [[{ ...declined, attemptId: null }], [{ ...declined, outcome: "refunded" }],
      [declined, { ...declined, orderId: "another" }]]) {
      status({ success: true, data: { ...inactive.data, payproOrderOutcomes: outcomes } });
      const response = await mint(retry);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ error: { code: "PAYPRO_PENDING", reason: "completed" } });
      expect((await getAttempt(env.DB, attempt))?.status).toBe("completed");
    }
    status({ success: true, data: { ...inactive.data, payproOrderOutcomes: [declined] } });
    await checkout(retry);
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ status: "canceled", providerRef: declined.orderId });
  });

  it("P1 #30 keeps a charged add-on lease when a replacement or decline would cancel it", async () => {
    const member = { primarySubscription: { status: "active", provider: "payproglobal" } };
    const fields = { product_id: addon, kind: "upsell" };
    status({ success: true, data: { ...member, payproMonetaryReceipts: [] } });
    await checkout({ ...fields, attempt_id: "charged-addon" });
    const at = new Date().toISOString();
    status({ success: true, data: { ...member, payproMonetaryReceipts: [
      { orderId: "uncorrelated", attemptId: null, applied: false, at },
    ], payproOrderOutcomes: [{ orderId: "declined", attemptId: "charged-addon", outcome: "declined", at }] } });
    const response = await mint({ ...fields, attempt_id: "next-addon", replaces_attempt_id: "charged-addon" });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "PAYPRO_PENDING", reason: "monetary_evidence_unresolved" } });
    expect((await getAttempt(env.DB, "charged-addon"))?.status).toBe("pending");
    expect(await getAttempt(env.DB, "next-addon")).toBeNull();
  });

  it("P1 #30 refuses a stale mint after a new lock holder completes the lease it would replace", async () => {
    const first = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(first);
    await checkout();
    const url = "https://ltv.example.test/overlapping-completion";
    offer.payment_settings!.ltv = { enabled: true, url };
    let completed: Response | undefined;
    routes.set("GET " + url, async () => {
      clock.mockReturnValue(first + 120_001);
      completed = await complete();
      return new Response(null, { status: 503 });
    });
    const stale = await mint({ attempt_id: "stale", replaces_attempt_id: attempt, summary });
    expect(completed?.status).toBe(204);
    await error(stale, 409, "PURCHASE_IN_PROGRESS");
    expect((await getAttempt(env.DB, attempt))?.status).toBe("completed");
    expect((await getAttempt(env.DB, "stale"))?.status).not.toBe("pending");
  });

  it("P1 #30 preserves a later holder's successful mint when its predecessor returns an error", async () => {
    const first = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(first);
    const url = "https://ltv.example.test/overlapping-retry";
    offer.payment_settings!.ltv = { enabled: true, url };
    let fresh: Response | undefined;
    routes.set("GET " + url, async () => {
      clock.mockReturnValue(first + 120_001);
      fresh = await mint();
      await vaultDelete(env.DB, vaultOwner, "paypro_signing_key");
      return new Response(null, { status: 503 });
    });
    const stale = await mint({ summary });
    expect(fresh?.status).toBe(200);
    expect(stale.ok).toBe(false);
    expect((await getAttempt(env.DB, attempt))?.status).toBe("pending");
  });

  it("P1 #31 checks every pending plan lease across quotes and offers, even when replacing a different clean lease", async () => {
    for (const [id, age] of [["oldest", "-3 days"], ["middle", "-1 day"], ["newest", "-6 minutes"]] as const) {
      await createAttempt(env.DB, { ...attemptRow, attemptId: id, quoteId: quoteId + 1, offerId: "different-offer" });
      await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', ?) WHERE attempt_id = ?")
        .bind(age, id).run();
    }
    status({ success: true, data: { ...inactive.data, payproMonetaryReceipts: [
      { attemptId: "oldest", orderId: "unprojected", at: new Date().toISOString(), applied: false },
    ] } });
    for (const fields of [{}, { replaces_attempt_id: "newest" }]) {
      const blocked = await mint(fields);
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toMatchObject({ error: { code: "PAYPRO_PENDING", reason: "monetary_evidence_unresolved" } });
      expect(await getAttempt(env.DB, attempt)).toBeNull();
      expect((await getAttempt(env.DB, "newest"))?.status).toBe("pending");
    }
  });

  it("P1 #31 refuses a retained unpaid checkout when the journal is missing or malformed and prioritizes holds", async () => {
    await createAttempt(env.DB, attemptRow);
    for (const payload of [
      { data: inactive.data }, { success: true, data: {} },
      { success: true, data: { ...inactive.data, payproMonetaryReceipts: [{ attemptId: "unrelated" }] } },
    ]) {
      status(payload);
      const blocked = await mint({ attempt_id: "next" });
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toMatchObject({ error: { code: "PAYPRO_PENDING", reason: "monetary_evidence_unresolved" } });
    }
    status({ success: true, data: { pendingPayproOrder: { orderId: "hold" } } });
    const hold = await mint({ attempt_id: "next" });
    expect(hold.status).toBe(409);
    expect(await hold.json()).toMatchObject({ error: { code: "PAYPRO_PENDING", orderId: "hold", reason: "hold_open" } });
  });

  it("P1 #31 resolves only the correlated lease on a live-primary refusal so its paid receipt cannot block forever", async () => {
    await checkout();
    await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', '-2 days') WHERE attempt_id = ?")
      .bind(attempt).run();
    await checkout({ attempt_id: "unrelated", product_id: primary });
    await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', '-1 day') WHERE attempt_id = ?")
      .bind("unrelated").run();
    const receipt = { attemptId: attempt, orderId: "confirmed", applied: true, at: new Date().toISOString() };
    status({ success: true, data: { hasPrimarySubscription: true,
      primarySubscription: { status: "active", provider: "payproglobal", providerOrderId: receipt.orderId },
      payproMonetaryReceipts: [receipt],
    } });
    await error(await mint({ attempt_id: "next" }), 409, "PURCHASE_ALREADY_ACTIVE");
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ status: "succeeded", providerRef: receipt.orderId });
    expect((await getAttempt(env.DB, "unrelated"))?.status).toBe("pending");
    status({ success: true, data: { ...inactive.data, payproMonetaryReceipts: [receipt] } });
    await checkout({ attempt_id: "next" });
  });

  it("P1 #31 treats another account service's clean journal and signed decline as unavailable for the original lease", async () => {
    await checkout();
    await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', '-2 days') WHERE attempt_id = ?")
      .bind(attempt).run();
    const other = "https://second.example.test/account";
    offer.payment_settings!.app_api_base = other;
    routes.set("GET " + other + "/users/profile", () => Response.json({ success: true, data: { user: profile } }));
    const next = { attempt_id: "next" };
    routes.set("GET " + other + "/stripe/subscription/status", () => Response.json(inactive));
    const fresh = await mint(next);
    expect(fresh.status).toBe(409);
    expect(await fresh.json()).toMatchObject({ error: { code: "PAYPRO_PENDING", reason: "monetary_evidence_unresolved" } });
    expect((await complete()).status).toBe(204);
    const decline = { success: true, data: { ...inactive.data, payproOrderOutcomes: [
      { attemptId: attempt, orderId: "decline", at: new Date().toISOString(), outcome: "declined" },
    ] } };
    routes.set("GET " + other + "/stripe/subscription/status", () => Response.json(decline));
    const replace = { ...next, replaces_attempt_id: attempt };
    const unverified = await mint(replace);
    expect(unverified.status).toBe(409);
    expect(await unverified.json()).toMatchObject({ error: { code: "PAYPRO_PENDING", reason: "completed" } });
    expect((await getAttempt(env.DB, attempt))?.status).toBe("completed");
    offer.payment_settings!.app_api_base = account;
    status(decline);
    await checkout(replace);
    expect(await getAttempt(env.DB, attempt)).toMatchObject({ status: "canceled", providerRef: "decline" });
  });

  it("P1 #29 keeps the trusted completion authority if a technical report overlaps a successful mint retry", async () => {
    await createAttempt(env.DB, { ...attemptRow, status: "failed" });
    const prepare = env.DB.prepare.bind(env.DB);
    let retried: Response | undefined;
    let interleave = true;
    vi.spyOn(env.DB, "prepare").mockImplementation(sql => {
      const stmt = prepare(sql);
      if (interleave && /UPDATE leadgen_dyn_pay_attempts SET/u.test(sql)) {
        interleave = false;
        const run = stmt.run.bind(stmt);
        vi.spyOn(stmt, "run").mockImplementation(async <T>() => {
          retried = await mint();
          return run<T>();
        });
      }
      return stmt;
    });
    expect((await report()).status).toBe(202);
    expect(retried?.status).toBe(200);
    const recorded = await getAttempt(env.DB, attempt);
    expect(recorded?.status).toBe("pending");
    expect(JSON.parse(recorded!.resultJson!)).toEqual({ accountBase: account, halt_sent: true });
    expect(halts()).toHaveLength(1);
  });

  it("P1 #41 refuses all 18 excluded US region codes and missing edge geography even with an eligible ticket", async () => {
    const regions = ["AL", "AZ", "CA", "CO", "CT", "DC", "FL", "IA", "KS", "KY", "NE", "NV", "ND", "OH", "OK", "TX", "VT", "WV"];
    for (const location of [...regions.map(code => ({ country: " us ", regionCode: " " + code.toLowerCase() + " " })),
      undefined, { country: "US", region: "NY" }, { regionCode: "NY" }, { country: "US", regionCode: " " }]) {
      geo = location;
      const response = await mint({ cf: { country: "US", regionCode: "NY" } });
      expect(response.status, JSON.stringify(geo)).toBe(409);
      expect(await response.json()).toMatchObject({ error: { code: "PAYPRO_OFF_ARM", reason: "region" } });
      expect(await getAttempt(env.DB, attempt)).toBeNull();
    }
    expect(calls.filter(request => request.url === statusUrl)).toHaveLength(0);
    geo = { country: "JP", regionCode: "CA" };
    await checkout();
  });

  it("adds the seven LTV values from the selected weekly plan and the validated charge", async () => {
    const today = "2026-12-07";
    vi.spyOn(Date, "now").mockReturnValue(Date.parse(today + "T12:00:00Z"));
    const url = "https://ltv.example.test/paypro-weekly";
    offer.payment_settings!.ltv = { enabled: true, url };
    routes.set("GET " + url, () => Response.json({
      status: "ok", version: "v2", data_version: "daily", model: "model", model_key_version: "v1", money_basis: "pre_fee",
      provider_map_version: "v1", valid_from: today, valid_to: today, regime_start: today, calendar_year_days: 365,
      fx_rates_to_usd: { USD: 1 }, paypro_payout_ratio: 0.8,
      keys: { "C|paypro": { days: { [today]: { future_cash: [2], first_payment_deduction_rate: 0.25, renewal_deduction_rate: 0 } } } },
    }));
    const result = await checkout({ summary, labels: { ...ltvLabels, ltv13_value: "99" } });
    for (const [key, value] of Object.entries(ltvLabels)) expect(result.url.searchParams.get("x-" + key), key).toBe(value);
    expect(calls.filter(call => call.url === url)).toHaveLength(1);
  });

  it.each([
    ["fractional cents", { ...summary, listPriceCents: 12.5 }], ["negative cents", { ...summary, introDiscountCents: -1 }],
    ["inconsistent total", { ...summary, totalTodayCents: 0 }], ["invalid currency", { ...summary, currency: "EURO" }],
    ["extra field", { ...summary, extra: 1 }],
  ] as const)("omits a display summary with %s while minting the catalog product", async (_name, invalid) => {
    const { url } = await checkout({ summary: invalid });
    expect([...url.searchParams.keys()].filter(name => name.startsWith("mt-"))).toEqual([]);
    expect(url.searchParams.get("products[1][id]")).toBe("138430");
  });

  it("forwards one authenticated halt in waitUntil and accepts a repeat while the first forward is in flight", async () => {
    await createAttempt(env.DB, { ...attemptRow, resultJson: JSON.stringify({ receipt: "kept" }) });
    let finish!: (response: Response) => void;
    const upstream = new Promise<Response>(accept => { finish = accept; });
    routes.set("POST " + haltUrl, () => upstream);
    try {
      for (const reason of ["timeout", "load_failure"]) {
        const res = await report({ reason, source: "browser", email: profile.email, occurredAt: "client time" });
        expect(res.status).toBe(202);
        expect(await res.json()).toEqual({ accepted: true });
      }
      expect(work).toHaveLength(1);
      expect(halts()).toHaveLength(1);
      const [call] = halts();
      expect(call!.method).toBe("POST");
      expect(call!.redirect).toBe("manual");
      expect(call!.headers.get("x-internal-api-key")).toBe(internalKey);
      expect(call!.headers.get("Authorization")).toBeNull();
      const body = await call!.json<{ occurredAt: string }>();
      expect(body).toEqual({ source: "funnel", reason: "timeout", attemptId: attempt, occurredAt: new Date(body.occurredAt).toISOString() });
      expect(JSON.parse((await getAttempt(env.DB, attempt))!.resultJson!)).toEqual({ receipt: "kept", halt_sent: true });
    } finally {
      finish(new Response(null, { status: 200 }));
    }
  });

  it("accepts simultaneous reports of the same attempt and schedules one forward", async () => {
    await createAttempt(env.DB, attemptRow);
    const responses = await Promise.all([report(), report()]);
    expect(responses.map(response => response.status)).toEqual([202, 202]);
    expect(JSON.parse((await getAttempt(env.DB, attempt))!.resultJson!)).toEqual({ halt_sent: true });
    expect(work).toHaveLength(1);
    expect(halts()).toHaveLength(1);
  });

  it.each([[503, 2], ["network", 2], [400, 1], [302, 1]] as const)(
    "sends the same halt body after retryable failures only (%s)", async (first, count) => {
      await createAttempt(env.DB, attemptRow);
      vi.spyOn(console, "warn").mockImplementation(() => {});
      routes.set("POST " + haltUrl, () => {
        if (first === "network") throw new TypeError("fixture network failure");
        return new Response(null, { status: first });
      });
      expect((await report()).status).toBe(202);
      await Promise.all(work);
      expect((await report()).status).toBe(202);
      expect(halts()).toHaveLength(count);
      const bodies = await Promise.all(halts().map(call => call.text()));
      expect(new Set(bodies).size).toBe(1);
      expect(halts().every(call => call.redirect === "manual")).toBe(true);
    },
  );

  it("authenticates the attempt, quote, provider and buyer before forwarding a recognized failure", async () => {
    expect([...PAYPRO_TECHNICAL_FAILURE_REASONS].sort()).toEqual([
      "auth_failure", "catalog_unconfigured", "checkout_unavailable", "eligibility_unavailable", "load_failure", "session_unavailable", "timeout",
    ]);
    await error(await report({ reason: "payment_declined" }), 400, "INVALID_REQUEST");
    await error(await report(), 403, "ATTEMPT_NOT_OWNER");
    await createAttempt(env.DB, attemptRow);
    await error(await report({ quote_id: "another" }), 403, "ATTEMPT_NOT_OWNER");
    await createAttempt(env.DB, { ...attemptRow, attemptId: "stripe", provider: "stripe" });
    await error(await report({ attempt_id: "stripe" }), 403, "ATTEMPT_NOT_OWNER");
    routes.set("GET " + account + "/users/profile", () => Response.json({ success: true, data: { user: { ...profile, id: "other" } } }));
    await error(await report({ userId: profile.id }), 403, "ATTEMPT_NOT_OWNER");
    expect(work).toHaveLength(0);
    expect(halts()).toHaveLength(0);
    expect((await getAttempt(env.DB, attempt))?.resultJson).toBeNull();
  });

  it("accepts a retry after the missing forwarding key has been restored", async () => {
    await createAttempt(env.DB, attemptRow);
    await vaultDelete(env.DB, vaultOwner, "app_internal_key");
    await error(await report(), 503, "OFFER_KEYS_MISSING");
    expect((await getAttempt(env.DB, attempt))?.resultJson).toBeNull();
    await vaultPut(env.DB, env, vaultOwner, "app_internal_key", internalKey);
    expect((await report()).status).toBe(202);
    expect(halts()).toHaveLength(1);
  });

  const referenceRoot = process.env.DYN_L10_REF;
  describe.skipIf(!referenceRoot || !existsSync(referenceRoot))("reference parity", () => {
    it("matches every checkout URL parameter in reference order using independently computed WebCrypto signatures", async () => {
      // checkoutUrl is private in payment-worker/src/paypro.ts. The two signed messages and the wire order are its contract.
      const id = 'addon-"q"';
      const url = new URL(await buildPayProCheckoutUrl({
        userId: profile.id, email: profile.email, attemptId: id, kind: "upsell", variant: "sleep", productId: "138579",
        planId: "exclusive_offer", couponCode: "MT-EXIT-4W", locale: "jp", parentDomain: "wallet.test", pageTemplate: "exit",
        signingKey, secretKey: testKey, testMode: true, summary,
        attribution: { site_host: "quote.test", plan_type: "4_week", tiktok_event_id: "tt", fbp: "p", fbc: "c",
          funnel_source: "walk", ab_variant: "control", ...ltvLabels },
      }));
      expect([...url.searchParams]).toEqual([
        ["products[1][id]", "138579"], ["currency", "USD"], ["language", "ja"], ["billing-email", profile.email],
        ["parent-domain", "wallet.test"], ["page-template", "exit"], ["coupon-code-to-add", "MT-EXIT-4W"],
        ["x-userId", profile.id], ["x-sig", await signature("v1:" + profile.id)], ["x-attemptId", id],
        ["x-attemptSig", await signature(JSON.stringify(["paypro-attempt-v1", profile.id.toLowerCase(), id]))],
        ["x-planId", "exclusive_offer"], ["x-kind", "upsell"], ["x-variant", "sleep"],
        ["x-ab_variant", "control"], ["x-funnel_source", "walk"], ["x-fbc", "c"], ["x-fbp", "p"], ["x-tiktok_event_id", "tt"],
        ["x-ltv13_value", "8.000000"], ["x-ltv13_version", "v2"], ["x-ltv13_model", "model"], ["x-ltv13_future_cash_usd", "2"],
        ["x-ltv13_deduction_rate", "0.25"], ["x-ltv13_fx_rate_to_usd", "1"], ["x-ltv13_currency", "usd"],
        ["x-plan_type", "4_week"], ["x-site_host", "quote.test"], ["use-test-mode", "true"], ["secret-key", testKey],
        ["mt-list", "2400"], ["mt-save", "1400"], ["mt-total", "1000"], ["mt-cur", "USD"],
      ]);
    });

    it("makes the reference's active, inactive and indeterminate primary decisions through mint", async () => {
      const reference = await import(/* @vite-ignore */ resolve(referenceRoot!, "payment-worker/src/paypro.ts"));
      for (const [i, payload] of [
        { success: true, data: { primary: null } }, { success: false }, { isPremium: false, data: { hasPrimarySubscription: false } },
        { hasPrimarySubscription: false, isPremium: false, primary: { status: "active" } },
        { data: { subscription: { status: "canceled", payproAccessEndedAt: "2050-01-01T00:00:00Z" } } },
        { hasPrimarySubscription: true, data: { subscription: { status: "unexpected" } } },
      ].entries()) {
        status(payload);
        const live = reference.hasLivePrimary(payload);
        const id = "parity-" + i;
        const res = await mint({ attempt_id: id });
        expect(res.status, JSON.stringify(payload)).toBe(live === undefined ? 503 : live ? 409 : 200);
        if (res.ok) await updateAttempt(env.DB, id, { status: "canceled" });
      }
    });
  });
});

const outcomes = [
  ["Processed", "completed"], ["Declined (by bank)", "declined"], ["Waiting for payment", "waiting"], ["Review", "review"],
  ["Canceled", "declined"], ["Refunded", "unknown"], [undefined, "unknown"],
  [" fulfilled ", "completed"], ["COMPLETED", "completed"], ["Cancelled", "declined"],
] as const;
const returnUrl = origin + route + "/return";
const form = (body: string, cookie = "", headers: Record<string, string> = {}) => app.request(returnUrl, {
  method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", Cookie: cookie, ...headers },
});

describe("PayPro return", () => {
  afterEach(() => vi.restoreAllMocks());
  it("redirects the cross-site provider POST to the quote saved at hand-off", async () => {
    const headers = { Origin: "https://store.payproglobal.com", "Sec-Fetch-Site": "cross-site" };
    const savedPath = "/offers/membership?utm_campaign=a%2Bb&attribution=" + "x".repeat(1200) + "&variant=weekly";
    const res = await form("ORDER_STATUS=Processed", "session=xyz; lg_pp_ret=" + savedPath, headers);
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe(savedPath + "&lg_pp_return=1&outcome=completed");
    const absent = await form("ORDER_STATUS=Processed", "session=xyz", headers);
    expect(absent.status).toBe(303);
    expect(absent.headers.get("Location")).toBe("/?lg_pp_return=1&outcome=completed");
  });

  it.each(outcomes)("maps %s to %s for both the helper and the form redirect", async (orderStatus, outcome) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(payProReturnOutcome(orderStatus)).toBe(outcome);
    const body = orderStatus ? new URLSearchParams({ ORDER_STATUS: orderStatus }).toString() : "";
    const res = await form(body, "visitor=1; lg_pp_ret=/quote?variant=b");
    expect(res.status).toBe(303);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Location")).toBe("/quote?variant=b&lg_pp_return=1&outcome=" + outcome);
  });

  it.each([
    ["network path", "//evil.example"], ["absolute URL", "https://evil.example"], ["backslash", "/\\evil.example"],
    ["relative path", "relative"], ["overlong path", "/" + "a".repeat(512)],
  ])("uses the site root for an invalid return cookie (%s)", async (_name, path) => {
    const res = await form("ORDER_STATUS=Completed", "lg_pp_ret=" + path);
    expect(res.headers.get("Location")).toBe("/?lg_pp_return=1&outcome=completed");
  });
  it("preserves the first same-site path, its query encoding and fragment at the 512-character boundary", async () => {
    const query = "?x=a%26b";
    const base = "/" + "p".repeat(512 - 1 - query.length - "#step".length) + query;
    const res = await form("ORDER_STATUS=Review", "lg_pp_ret=" + base + "#step; lg_pp_ret=/other");
    expect(res.headers.get("Location")).toBe(base + "&lg_pp_return=1&outcome=review#step");
  });

  it("takes exactly one status from a form POST and enforces the byte limit with or without Content-Length", async () => {
    const prefix = "ORDER_STATUS=Completed&x=";
    const exact = prefix + "a".repeat(65_536 - prefix.length);
    const valid = await form(exact, "lg_pp_ret=/q", { "Content-Length": "65536" });
    expect(valid.headers.get("Location")).toBe("/q?lg_pp_return=1&outcome=completed");
    for (const res of [
      await form(exact.slice(0, -1) + "é"), await form(prefix, "", { "Content-Length": "65537" }),
      await form("ORDER_STATUS=Completed&ORDER_STATUS=Completed"), await form("ORDER_STATUS=Processed", "", { "Content-Type": "text/plain" }),
      await app.request(returnUrl + "?ORDER_STATUS=Completed"), await app.request(returnUrl, {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: Uint8Array.from([...new TextEncoder().encode(prefix), 0xff]),
      }),
    ]) {
      expect(res.status).toBe(303);
      expect(res.headers.get("Location")).toBe("/?lg_pp_return=1&outcome=unknown");
    }
  });

  it("redacts arbitrary return data and permits logging only the two known unknown-status labels", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const label of ["private@example.test", "Refunded", "Chargeback"]) await form("ORDER_STATUS=" + encodeURIComponent(label));
    expect(warn.mock.calls.map(([line]) => JSON.parse(String(line)).orderStatus)).toEqual(["[redacted]", "Refunded", "Chargeback"]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("private@example.test");
  });

  it("returns 405 for other methods", async () => {
    const res = await app.request(returnUrl, { method: "PUT" });
    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")).toBe("GET, POST");
    expect(res.headers.get("Location")).toBeNull();
  });
});
