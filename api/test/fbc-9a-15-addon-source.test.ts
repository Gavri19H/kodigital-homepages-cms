import { Hono } from "hono";
import { afterAll, afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { mintOfferTicket } from "../src/public/leadgen/dynamic/l8/ticket";
import { projectCheckout, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { checkoutAccountEmailIssue } from "../src/public/leadgen/dynamic/l9/rules";
import { oneTapHandler } from "../src/public/leadgen/dynamic/l10/server/one-tap";
import { createAttempt, getAttempt } from "../src/public/leadgen/dynamic/l10/server/store";
import { paymentErrorKey, paymentText } from "../src/public/leadgen/dynamic/l10/shared/texts";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

const follow = { follow_payment: true } as const;
const offer = "lgpo_01J00000000000000000000001";
const auction = "lga_01J00000000000000000000001";
const addon = { type: "Checkout", question_id: "addon", props: { mode: "one_tap", source: follow } };

it("projects the paid-offer choice only on a one-tap add-on", () => {
  expect(validateCheckout(addon)).toEqual([]);
  expect(projectCheckout(addon).props.source).toEqual(follow);
  for (const mode of ["buy", undefined]) {
    const buy = { type: "Checkout", props: { mode, source: follow } };
    expect(validateCheckout(buy)).toMatchObject([{ path: "props.source", message: expect.stringMatching(/one-tap add-on/i) }]);
    expect(projectCheckout(buy).props).not.toHaveProperty("source");
  }
  for (const source of [{ ...follow, auction }, { ...follow, offer }, { follow_payment: false }, { follow_payment: "true" }]) {
    const node = { type: "Checkout", props: { mode: "one_tap", source } };
    expect(validateCheckout(node)).toMatchObject([{ path: "props.source" }]);
    expect(projectCheckout(node).props).not.toHaveProperty("source");
  }
});

it.each([{ auction }, { offer }])("keeps the existing Checkout bytes for source %j", source => {
  for (const mode of ["buy", "one_tap"]) {
    const node = { type: "Checkout", props: { mode, source } };
    expect(validateCheckout(node)).toEqual([]);
    expect(JSON.stringify(projectCheckout(node).props)).toBe(JSON.stringify({
      mode, show: { plans: true, summary: true, payment: true, guarantee: true }, plans_look: "theme", price_shown: "per_day", source,
    }));
  }
});

it("reports the missing email on the original app-account Checkout only", () => {
  const primary = { type: "Checkout", question_id: "buy", props: { source: { offer } } };
  expect(checkoutAccountEmailIssue({
    screens: [{ section: "checkout", nodes: [primary] }, { section: "extra", nodes: [addon] }],
    offers: { [offer]: { status: "active", payment_settings: { identity: "app_account" } } }, auctionMembers: {},
  })).toEqual([{ code: "ACCOUNT_EMAIL_MISSING", section: "checkout", part: "buy" }]);
});

const route = "/lg/dyn/pay/stripe/one-tap";
const app = new Hono<{ Bindings: Env }>().post(route, oneTapHandler);
const processor = "https://processor.example.test";
const quote = "lgq_classes";
const buyer = "learner@example.test";
const attemptId = "addon-attempt";
const subscription = { id: "sub_primary", customer: "cus_buyer", default_payment_method: { id: "pm_saved" } };

async function paidCheckout(provider: "stripe" | "paypro" = "stripe") {
  const sqlite = createDb("0090");
  onTestFinished(() => sqlite.close());
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "test-signing-key", DYN_STRIPE_API_BASE: processor };
  const stripe = vi.fn<typeof fetch>(async () => { throw new Error("Unexpected payment request"); });
  vi.stubGlobal("fetch", stripe);
  await env.DB.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
    VALUES (1, ?, 'Classes', 'quote_funnel', '[]')`).bind(quote).run();
  const saved = await createProductOffer(env.DB, {
    name: "Classes", provider, mode: "test", settings: DEFAULT_OFFER_SETTINGS, price_lists: [], codes: { from_link: false, items: [] },
    products: [
      { name: "Membership", kind: "subscription", addon: false, regular_cents: 2400, interval: { unit: "week", count: 4 },
        provider_ref: provider === "stripe" ? "price_membership" : "1001", labels: [] },
      { name: "Workbook", kind: "one_time", addon: true, regular_cents: 1200, interval: { unit: "once", count: 1 },
        provider_ref: provider === "stripe" ? "price_workbook" : "1002", labels: [] },
    ],
  });
  const offerId = saved.id!;
  const productId = saved.products[1]!.id!;
  if (provider === "stripe") await vaultPut(env.DB, env, { kind: "product_offer", id: offerId }, "stripe_secret_key", "fixture-stripe-key");
  await createAttempt(env.DB, {
    attemptId: "primary-attempt", quoteId: 1, offerId, productId: saved.products[0]!.id!, kind: "plan",
    provider, mode: "test", status: "succeeded", buyerKey: buyer, providerRef: provider === "stripe" ? subscription.id : "order_primary",
  });
  function post(selection: Record<string, unknown>) {
    return app.request("https://classes.example.test" + route, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        quote_id: quote, previous_attempt_id: "primary-attempt", attempt_id: attemptId, product_id: productId, email: buyer, ...selection,
      }),
    }, env);
  }
  return { env, offerId, productId, stripe, post };
}

async function expectNoCard(response: Response) {
  expect(response.status).toBe(403);
  const { error } = await response.json<{ error: { code: string; message: string } }>();
  expect(error.code).toBe("ONE_TAP_NOT_ALLOWED");
  const key = paymentErrorKey(error.code, "addon_failed");
  expect(key).toBe("saved_method_unavailable");
  expect(error.message).toBe(paymentText()(key));
}

describe("direct CMS one-tap add-ons", () => {
  beforeAll(() => registerDynamicLanes([l8]));
  afterAll(__resetDynamicRegistryForTests);
  afterEach(() => vi.unstubAllGlobals());

  it("returns the no-card code for a PayPro primary even with a different offer ID and a card fallback request", async () => {
    const { env, stripe, post } = await paidCheckout("paypro");
    await expectNoCard(await post({ source: follow, offer_id: offer, use_fallback: true }));
    expect(stripe).not.toHaveBeenCalled();
    expect(await getAttempt(env.DB, attemptId)).toBeNull();
  });

  it.each([
    ["default method", { ...subscription, default_payment_method: null }],
    ["customer", { ...subscription, customer: null }],
  ] as const)("returns the no-card code when the paid subscription has no %s", async (_field, saved) => {
    const { stripe, post } = await paidCheckout();
    stripe.mockResolvedValueOnce(Response.json(saved));
    await expectNoCard(await post({ source: follow, customer: "cus_other", payment_method: "pm_other" }));
    expect(stripe.mock.calls.map(([, init]) => init?.method)).toEqual(["GET"]);
  });

  it("returns and replays 402 declined when Stripe declines the saved card", async () => {
    const { stripe, post } = await paidCheckout();
    stripe.mockResolvedValueOnce(Response.json(subscription))
      .mockResolvedValueOnce(Response.json({ error: { type: "card_error", code: "card_declined" } }, { status: 402 }));
    for (const verify_only of [false, true]) {
      const response = await post({ source: follow, verify_only });
      expect(response.status).toBe(402);
      expect(await response.json()).toEqual({
        error: { code: "declined", message: "Your card was declined. Please try another payment method." },
      });
    }
    expect(stripe.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "POST"]);
  });

  it.each(["stored offer", "paid offer"])("uses the paid customer and the original Stripe parameters for a %s", async kind => {
    const { env, offerId, productId, stripe, post } = await paidCheckout();
    const selection = kind === "stored offer" ? { offer_id: offerId }
      : { source: projectCheckout(addon).props.source, offer_id: offer, use_fallback: true };
    stripe.mockResolvedValueOnce(Response.json(subscription))
      .mockResolvedValueOnce(Response.json({ status: "succeeded", id: "pi_workbook" }));
    const response = await post(selection);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "succeeded", transactionId: "pi_workbook", amount: 12, amountCents: 1200, currency: "USD",
    });
    expect(stripe).toHaveBeenCalledTimes(2);
    const [lookup, charge] = stripe.mock.calls;
    const subscriptionUrl = new URL(String(lookup![0]));
    expect(subscriptionUrl.origin + subscriptionUrl.pathname).toBe(processor + "/v1/subscriptions/sub_primary");
    expect([...subscriptionUrl.searchParams]).toEqual([["expand[]", "default_payment_method"]]);
    expect(lookup![1]?.method).toBe("GET");
    expect(charge![0]).toBe(processor + "/v1/payment_intents");
    expect(charge![1]?.method).toBe("POST");
    const headers = new Headers(charge![1]?.headers);
    expect(headers.get("Idempotency-Key")).toBe("cms-onetap-" + attemptId);
    expect(headers.get("Authorization")).toBe("Bearer fixture-stripe-key");
    expect(Object.fromEntries(new URLSearchParams(String(charge![1]?.body)))).toEqual({
      amount: "1200", currency: "usd", customer: subscription.customer, payment_method: subscription.default_payment_method.id,
      off_session: "true", confirm: "true", description: "Workbook", "metadata[ab_variant]": "unset",
      "metadata[funnel_source]": "join", "metadata[site_host]": "classes.example.test",
    });
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({
      offerId, productId, buyerKey: buyer, provider: "stripe", status: "succeeded",
    });
  });

  it("checks the previous buyer and quote before attempting a follow-payment charge", async () => {
    const { env, stripe, post } = await paidCheckout();
    await env.DB.prepare(`INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json)
      VALUES ('lgq_other', 'Other', 'quote_funnel', '[]')`).run();
    await expectNoCard(await post({ source: follow, email: "other@example.test" }));
    await expectNoCard(await post({ source: follow, quote_id: "lgq_other" }));
    expect(stripe).not.toHaveBeenCalled();
    expect(await getAttempt(env.DB, attemptId)).toBeNull();
  });

  it("binds the offer ticket to the paid offer when following the purchase", async () => {
    const { env, offerId, stripe, post } = await paidCheckout();
    const now = Math.floor(Date.now() / 1000);
    const claims = { q: quote, v: "visitor", t: false, pl: [], exp: now + 600 };
    const wrongTicket = await mintOfferTicket(env, { ...claims, o: offer }, now);
    const refused = await post({ source: follow, offer_id: offer, ticket: wrongTicket });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: "OFFER_TICKET_INVALID" } });
    expect(stripe).not.toHaveBeenCalled();
    const paidTicket = await mintOfferTicket(env, { ...claims, o: offerId }, now);
    stripe.mockResolvedValueOnce(Response.json(subscription))
      .mockResolvedValueOnce(Response.json({ status: "succeeded", id: "pi_workbook" }));
    expect((await post({ source: follow, ticket: paidTicket })).status).toBe(200);
  });
});
