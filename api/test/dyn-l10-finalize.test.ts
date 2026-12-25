import { createHmac, hkdfSync } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as slack from "../src/admin/leadgen/dynamic/slack";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { finalizeHandler } from "../src/public/leadgen/dynamic/l10/server/finalize";
import { DEFAULT_LTV_PUBLICATION_URL } from "../src/public/leadgen/dynamic/l10/server/ltv";
import { clearPlanCache } from "../src/public/leadgen/dynamic/l10/server/plans";
import { createAttempt, getAttempt } from "../src/public/leadgen/dynamic/l10/server/store";
import { createStripeApi } from "../src/public/leadgen/dynamic/l10/server/stripe-api";
import * as registry from "../src/public/leadgen/dynamic/registry";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const path = "/lg/dyn/pay/stripe/finalize";
const checkout = new Hono<{ Bindings: Env }>().post(path, finalizeHandler);
const stripe = "https://stripe.example.test";
const account = "https://account.example.test";
const quote = "lgq_membership";
const quoteId = 51;
const attemptId = "b919f1dc-cc46-41c3-8886-3a411140b7e0";
const emailAttempt = "52a44e22-1d23-4e76-8b65-f4b483057fa6";
const buyer = { id: "member_51", email: "member@example.test" };
const bearer = { Authorization: "Bearer fixture-member" };
const signing = "finalize-fixture-signing-key";
const stripeKey = "fixture-key-for-the-stored-offer";
const subscriptionId = "sub_paid";
const subPath = "/v1/subscriptions/" + subscriptionId;
const piPath = "/v1/payment_intents/pi_initial";
const customerPath = "/v1/customers/cus_member";
const schedules = "/v1/subscription_schedules";
const start = Date.parse("2026-12-01T23:59:59Z") / 1000;
const plan = { _id: "app_start", name: "Membership", type: "primary", category: "join", currency: "eur", price: 9000,
  interval: "week", intervalCount: 4, stripePriceId: "price_standard", metadata: { intro_stripe_price_id: "price_intro" } };
const renewal = { ...plan, _id: "app_renewal", stripePriceId: "price_recurring" };
const product = { id: "lgpi_start", kind: "subscription", regular_cents: 9000, provider_ref: "price_offer", app_plan_id: plan._id } as const;
const offerId = "lgpo_members";
const attribution = { ab_variant: "control", funnel_source: "joinv4", site_host: "checkout.example.test" };
const payments = { data: [{ payment: { type: "payment_intent", payment_intent: { id: "pi_initial" } } }] };
type Metadata = Record<string, string>;
type MockSchedule = { id: string; phases: { start_date: number }[] };
function subscription() {
  return {
    id: subscriptionId, status: "active", created: start, customer: { id: "cus_member" }, schedule: null as string | MockSchedule | null,
    metadata: { ...attribution, userId: buyer.id, planId: plan._id, plan_type: "4_week", is_first_time: "false",
      card_funding: "credit", origin: "movetogether-payment", utm_source: "search" } as Metadata,
    items: { data: [{ price: { id: "price_charged" } }] },
    default_payment_method: { id: "pm_saved", card: { funding: "debit" } } as { id: string; card: { funding: string } } | null,
    latest_invoice: { id: "in_initial", amount_paid: 1300, total: 9000, currency: "eur", payments: payments as typeof payments | undefined },
  };
}
const stamp = {
  ltv13_value: "23.500000", ltv13_version: "v1", ltv13_model: "ltv13", ltv13_future_cash_usd: "4",
  ltv13_deduction_rate: "0.25", ltv13_fx_rate_to_usd: "2", ltv13_currency: "eur",
};
const publication = {
  status: "ok", version: "v1", data_version: "daily", model: "ltv13", model_key_version: "1",
  provider_map_version: "1", money_basis: "pre_fee", valid_from: "2026-12-01", valid_to: "2026-12-01",
  regime_start: "2026-12-01", calendar_year_days: 365, fx_rates_to_usd: { EUR: 2 }, paypro_payout_ratio: 1,
  keys: { "C|stripe": { days: { "2026-12-01": { future_cash: [1, 3], first_payment_deduction_rate: 0.25, renewal_deduction_rate: 0.5 } } } },
};

function proof(id = attemptId, owner = buyer.id, exp = Math.floor(Date.now() / 1000) + 7200) {
  const key = hkdfSync("sha256", signing, "dynfunnel.l10.finalize.salt.v1", "dynfunnel.l10.finalize.v1", 32);
  return exp + "." + createHmac("sha256", Buffer.from(key)).update(`${id}.${owner}.${exp}`).digest("base64url");
}

interface Call { url: URL; method: string; headers: Headers; form: URLSearchParams }
const calls: Call[] = [];
const routes = new Map<string, (call: Call) => Response | Promise<Response>>();
const fetchRouter = vi.fn<typeof fetch>(async (resource, init) => {
  const url = new URL(typeof resource === "string" || resource instanceof URL ? resource : resource.url);
  const call = { url, method: init?.method ?? "GET", headers: new Headers(init?.headers), form: new URLSearchParams(String(init?.body ?? "")) };
  calls.push(call);
  const handler = routes.get(call.method + " " + url.origin + url.pathname);
  if (!handler) throw new Error("Unregistered fixture request");
  return handler(call);
});

let sqlite: SqliteDb;
let env: Env;
let ctx: ReturnType<typeof ctxCapture>;
let offer: registry.DynPaymentOffer;
let sub: ReturnType<typeof subscription>;

function reply(method: string, url: string, data: unknown, status = 200) {
  routes.set(method + " " + url, () => Response.json(data, { status }));
}
function stripeCalls(method?: string, pathname?: string) {
  return calls.filter(c => c.url.origin === stripe && (!method || c.method === method) && (!pathname || c.url.pathname === pathname));
}
function fields(metadata: Metadata) {
  return Object.fromEntries(Object.entries(metadata).map(([key, value]) => [`metadata[${key}]`, value]));
}
function post(body: Record<string, unknown> = {}, headers: Record<string, string> = bearer) {
  return checkout.request("https://checkout.example.test" + path, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ attempt_id: attemptId, quote_id: quote, subscription_id: subscriptionId, finalize_token: proof(), ...body }),
  }, env, ctx.ctx);
}
async function errorIs(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: { code, message: expect.any(String) } });
}
async function expectPaidAlert(reason: string) {
  await Promise.all(ctx.promises);
  expect(slack.postDynAlert).toHaveBeenCalledExactlyOnceWith(env, "Stripe purchase finalization needs attention", {
    attemptId, subscriptionId, reason,
  });
}
function seed(id: string, owner: string) {
  return createAttempt(env.DB, {
    attemptId: id, quoteId, offerId, productId: product.id, provider: "stripe", mode: "test", kind: "plan", buyerKey: owner,
    providerRef: subscriptionId, status: "requires_payment", amountCents: 9000, currency: "usd",
  });
}
function transition(weeks: 1 | 12) {
  offer.products[0]!.renews_into = offer.products[1]!.id;
  sub.metadata.plan_type = weeks === 1 ? "1_week_trial" : "12_week";
  sub.metadata.transitions_to = renewal._id;
}
function enableLtv(url?: string) {
  offer.payment_settings = { ...offer.payment_settings, ltv: { enabled: true, url } };
  reply("GET", url ?? DEFAULT_LTV_PUBLICATION_URL, publication);
}

beforeEach(async () => {
  sqlite = createDb("0090");
  env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: signing, DYN_STRIPE_API_BASE: stripe };
  await env.DB.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Member', 'quote_funnel', '[]')")
    .bind(quoteId, quote).run();
  await seed(attemptId, buyer.id);
  await vaultPut(env.DB, env, { kind: "product_offer", id: offerId }, "stripe_secret_key", stripeKey);
  offer = {
    id: offerId, provider: "stripe", mode: "test", currency_display: "EUR", label_settings: {}, price_lists: [],
    products: [{ ...product }, { ...product, id: "lgpi_renewal", app_plan_id: renewal._id, provider_ref: "price_other_offer" }],
    payment_settings: { identity: "app_account", app_api_base: account, plan_source: "app_account" },
  };
  vi.spyOn(registry, "dynProductOfferReader").mockReturnValue({ lane: "l8", read: async (_db, _env, id) => id === offer.id ? offer : null });
  vi.spyOn(slack, "postDynAlert").mockResolvedValue(true);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", fetchRouter);
  clearPlanCache();
  ctx = ctxCapture();
  calls.length = 0;
  routes.clear();
  sub = subscription();
  reply("GET", account + "/users/profile", { success: true, data: { user: buyer } });
  reply("GET", account + "/stripe/plans", { success: true, data: [plan, renewal] });
  reply("GET", stripe + subPath, sub);
  reply("GET", stripe + "/v1/subscriptions", { data: [], has_more: false });
  reply("GET", stripe + schedules, { data: [], has_more: false });
  reply("POST", stripe + schedules, { id: "sched_new", phases: [{ start_date: start }] });
  reply("POST", stripe + schedules + "/sched_new", { id: "sched_new" });
  reply("POST", stripe + piPath, { id: "pi_initial", metadata: attribution });
  reply("POST", stripe + subPath, sub);
  reply("POST", stripe + customerPath, { id: "cus_member" });
});

afterEach(async () => {
  await Promise.all(ctx.promises);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sqlite.close();
});

const reference = resolve(
  process.env.DYN_L10_REF ?? "/Users/guyhaikov/a2z-workspaces/funnel-cms-plan/scout/funnel",
  "payment-worker/src",
);

describe("renewal schedules", () => {
  it.skipIf(!existsSync(reference + "/finalize.ts")).each([true, false])("sends exactly the live renewal phases for the same subscription (saved method %s)", async hasMethod => {
    transition(12);
    if (!hasMethod) sub.default_payment_method = null;
    expect((await post()).status).toBe(200);
    const cms = stripeCalls("POST", schedules + "/sched_new");
    expect(cms).toHaveLength(1);

    // The reference handler injects its provider client. Stub its unrelated auth and SDK entry points locally.
    vi.doMock(reference + "/auth.ts", () => ({ requireAuth: async () => ({ userId: buyer.id }), AuthError: Error }));
    vi.doMock(reference + "/stripeClient.ts", () => ({ makeStripe: () => { throw new Error("Unexpected provider"); } }));
    const { handleFinalize } = await import(/* @vite-ignore */ reference + "/finalize.ts");
    const update = vi.fn(async (_id: string, _params: Record<string, unknown>) => ({}));
    const emptyPage = async () => ({ data: [], has_more: false });
    const localStripe = {
      subscriptions: { retrieve: async () => sub, list: emptyPage },
      subscriptionSchedules: { list: emptyPage, create: async () => ({ id: "sched_new", phases: [{ start_date: start }] }), update },
      paymentIntents: { update: async () => ({ id: "pi_initial", metadata: attribution }) },
      customers: { update: async () => ({ id: "cus_member" }) },
    };
    const liveResponse = await handleFinalize(new Request("https://reference.test/finalize", {
      method: "POST", body: JSON.stringify({ subscriptionId }),
    }), { AWS_API_BASE_URL: account }, { stripe: localStripe, fetchImpl: fetchRouter });
    expect(liveResponse.status).toBe(200);
    expect(update).toHaveBeenCalledTimes(1);
    // Encode the reference SDK parameters in the REST wire format used by the CMS.
    const [id, phases] = update.mock.calls[0]!;
    const encode = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    await createStripeApi("fixture", { fetchImpl: encode }).call({ method: "POST", path: schedules + "/" + id, params: phases });
    expect(Object.fromEntries(cms[0]!.form)).toEqual(Object.fromEntries(new URLSearchParams(String(encode.mock.calls[0]![1]!.body))));
  });

  it.each([1, 12] as const)("keeps the %i-week purchase price for the first phase and resolves the renewal product on the offer", async weeks => {
    transition(weeks);
    sub.status = "trialing";
    const response = await post({ offer_id: "untrusted_offer", product_id: "untrusted_plan" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ scheduled: "created", planId: plan._id, planType: sub.metadata.plan_type });
    const create = stripeCalls("POST", schedules);
    expect(create).toHaveLength(1);
    expect(Object.fromEntries(create[0]!.form)).toEqual({ from_subscription: subscriptionId });
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(subscriptionId));
    expect(create[0]!.headers.get("Idempotency-Key")).toBe("pw-fin-" + Buffer.from(digest).subarray(0, 16).toString("hex"));
    const updates = stripeCalls("POST", schedules + "/sched_new");
    expect(updates).toHaveLength(1);
    expect(Object.fromEntries(updates[0]!.form)).toEqual({
      "phases[0][items][0][price]": "price_charged", "phases[0][start_date]": String(start),
      "phases[0][duration][interval]": "week", "phases[0][duration][interval_count]": String(weeks),
      "phases[0][metadata][phase_type]": sub.metadata.plan_type, "phases[0][default_payment_method]": "pm_saved",
      "phases[1][items][0][price]": "price_recurring", "phases[1][metadata][phase_type]": "4_week",
      "phases[1][billing_cycle_anchor]": "phase_start", "phases[1][proration_behavior]": "none", "phases[1][default_payment_method]": "pm_saved",
    });
    expect(stripeCalls("GET", subPath)[0]!.url.searchParams.getAll("expand[]")).toEqual(["latest_invoice", "default_payment_method", "schedule"]);
    for (const call of stripeCalls()) expect(call.headers.get("Authorization")).toBe("Bearer " + stripeKey);
  });

  it.each([
    { is_first_time: "false" }, { is_first_time: "true", applied_coupon_id: "coupon" },
    { is_first_time: "true", first_charge: "0", regular_price: "100" },
    { is_first_time: "true", first_charge: "100", regular_price: "100" },
  ])("leaves the plain or discounted four-week plan on its existing price (%j)", async metadata => {
    Object.assign(sub.metadata, metadata);
    expect(await (await post()).json()).toMatchObject({ scheduled: "none-needed" });
    expect(stripeCalls("POST", schedules)).toHaveLength(0);
    expect(calls.some(c => c.url.pathname === "/stripe/plans")).toBe(false);
  });

  it("schedules the four-week intro above regular only after matching the catalog intro price", async () => {
    Object.assign(sub.metadata, { is_first_time: "true", first_charge: "9000", regular_price: "8000" });
    await errorIs(await post(), 502, "FINALIZE_PLAN_FAILED");
    expect(stripeCalls("POST")).toHaveLength(0);
    expect((await getAttempt(env.DB, attemptId))?.status).toBe("requires_payment");
    sub.items.data[0]!.price.id = "price_intro";
    expect(await (await post()).json()).toMatchObject({ scheduled: "created" });
    const form = stripeCalls("POST", schedules + "/sched_new")[0]!.form;
    expect(Object.fromEntries(form)).toMatchObject({
      "phases[0][duration][interval_count]": "4", "phases[0][metadata][phase_type]": "4_week_intro",
      "phases[0][items][0][price]": "price_intro", "phases[1][items][0][price]": "price_standard",
      "phases[1][metadata][phase_type]": "4_week_renewal",
    });
  });

  it("rejects a changed renewal selection before writing a schedule", async () => {
    transition(1);
    sub.metadata.transitions_to = "the_plan_at_intent";
    await errorIs(await post(), 502, "FINALIZE_PLAN_FAILED");
    await expectPaidAlert("FINALIZE_PLAN_FAILED");
    expect(stripeCalls("POST")).toHaveLength(0);
  });

  it("recognizes an attached schedule before reading transition metadata", async () => {
    sub.schedule = "sched_existing";
    delete sub.metadata.plan_type;
    expect(await (await post()).json()).toMatchObject({ scheduled: "already" });
    expect(calls.filter(c => c.url.pathname.startsWith(schedules))).toHaveLength(0);
  });

  it("finds a released schedule on a later customer page without creating another", async () => {
    transition(12);
    routes.set("GET " + stripe + schedules, ({ url }) => Response.json(url.searchParams.has("starting_after")
      ? { data: [{ id: "sched_released", released_subscription: { id: sub.id }, phases: [{ start_date: start }] }], has_more: false }
      : { data: [{ id: "sched_earlier", subscription: "sub_other" }], has_more: true }));
    expect(await (await post()).json()).toMatchObject({ scheduled: "already" });
    expect(stripeCalls("GET", schedules).map(c => c.url.searchParams.get("starting_after"))).toEqual([null, "sched_earlier"]);
    expect(stripeCalls("POST", schedules)).toHaveLength(0);
    expect(stripeCalls("POST", schedules + "/sched_released")).toHaveLength(0);
  });

  it("repairs a one-phase schedule on retry after the update fails", async () => {
    transition(1);
    const token = proof();
    const finalize = () => post({ finalize_token: token });
    reply("POST", stripe + schedules + "/sched_new", {}, 502);
    await errorIs(await finalize(), 502, "FINALIZE_SCHEDULE_FAILED");
    await expectPaidAlert("FINALIZE_SCHEDULE_FAILED");
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "requires_payment", providerRef: subscriptionId });
    sub.schedule = { id: "sched_new", phases: [{ start_date: start }] };
    reply("POST", stripe + schedules + "/sched_new", { id: "sched_new" });
    expect(await (await finalize()).json()).toMatchObject({ scheduled: "already" });
    expect(stripeCalls("POST", schedules)).toHaveLength(1);
    expect(stripeCalls("POST", schedules + "/sched_new")).toHaveLength(2);
    await expectPaidAlert("FINALIZE_SCHEDULE_FAILED");
  });

  it("stops before schedule creation when list pagination repeats its cursor", async () => {
    transition(1);
    reply("GET", stripe + schedules, { data: [{ id: "sched_other", subscription: "some_other_subscription" }], has_more: true });
    await errorIs(await post(), 502, "FINALIZE_SCHEDULE_LOOKUP_FAILED");
    await expectPaidAlert("FINALIZE_SCHEDULE_LOOKUP_FAILED");
    expect(stripeCalls("GET", schedules)).toHaveLength(2);
    expect(stripeCalls("POST")).toHaveLength(0);
  });

  it("sends one alert for a charged attempt across failed retries and accepts the same proof after repair", async () => {
    transition(1);
    delete sub.metadata.transitions_to;
    const token = proof();
    const finalize = () => post({ finalize_token: token });
    for (let retry = 0; retry < 2; retry++) {
      await errorIs(await finalize(), 422, "FINALIZE_METADATA_INVALID");
      await expectPaidAlert("FINALIZE_METADATA_INVALID");
      expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "requires_payment", providerRef: subscriptionId });
    }
    sub.metadata.transitions_to = renewal._id;
    const receipt = await (await finalize()).json();
    expect(receipt).toMatchObject({ transactionId: subscriptionId, scheduled: "created" });
    expect(await (await finalize()).json()).toEqual(receipt);
    expect(stripeCalls("POST", schedules)).toHaveLength(1);
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(0);
    await expectPaidAlert("FINALIZE_METADATA_INVALID");
  });

  it("retries an undelivered alert while preserving the paid attempt", async () => {
    vi.mocked(slack.postDynAlert).mockResolvedValueOnce(false);
    transition(12);
    reply("GET", stripe + schedules, {}, 502);
    const token = proof();
    for (let retry = 0; retry < 3; retry++) {
      await errorIs(await post({ finalize_token: token }), 502, "FINALIZE_SCHEDULE_LOOKUP_FAILED");
      await Promise.all(ctx.promises);
    }
    expect(slack.postDynAlert).toHaveBeenCalledTimes(2);
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "requires_payment", providerRef: subscriptionId });
    expect(stripeCalls("POST")).toHaveLength(0);
  });

  it("recovers an interrupted alert delivery without reopening a later successful delivery", async () => {
    let finishInterrupted!: (delivered: boolean) => void;
    const interrupted = new Promise<boolean>(resolve => { finishInterrupted = resolve; });
    vi.mocked(slack.postDynAlert).mockReturnValueOnce(interrupted);
    reply("GET", stripe + schedules, {}, 502);
    const token = proof();
    const failFinalize = async () => errorIs(await post({ finalize_token: token }), 502, "FINALIZE_SCHEDULE_LOOKUP_FAILED");
    try {
      await failFinalize();
      await failFinalize();
      expect(slack.postDynAlert).toHaveBeenCalledTimes(1);
      vi.spyOn(Date, "now").mockReturnValue(Date.now() + 5 * 60_000);
      await failFinalize();
      expect(slack.postDynAlert).toHaveBeenCalledTimes(2);
    } finally {
      finishInterrupted(false);
      await Promise.all(ctx.promises);
    }
    await failFinalize();
    await Promise.all(ctx.promises);
    expect(slack.postDynAlert).toHaveBeenCalledTimes(2);
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "requires_payment" });
  });
});

describe("receipts and Stripe labels", () => {
  it.each([
    ["jpy", 1300], ["krw", 1300], ["eur", 13], ["isk", 13], ["kwd", 1.3],
  ] as const)("returns the paid %s invoice in both major and processor units", async (currency, amount) => {
    sub.latest_invoice.currency = currency;
    const receipt = await (await post({ amount: 999 })).json();
    expect(receipt).toMatchObject({ amount, amountCents: 1300, currency: currency.toUpperCase() });
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ resultJson: JSON.stringify(receipt), amountCents: 1300 });
    expect(await (await post()).json()).toEqual(receipt);
    expect(stripeCalls("GET", subPath)).toHaveLength(1);
  });

  it("recovers the major-unit amount on replay of a stored JPY receipt with only minor units", async () => {
    const legacy = { transactionId: subscriptionId, amountCents: 1900, currency: "jpy", firstAcquisition: "unknown",
      cardFunding: null, planId: plan._id, planType: "4_week", scheduled: "none-needed" };
    await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET status = ?, result_json = ? WHERE attempt_id = ?")
      .bind("succeeded", JSON.stringify(legacy), attemptId).run();
    expect(await (await post()).json()).toEqual({ ...legacy, currency: "JPY", amount: 1900 });
    expect(stripeCalls()).toHaveLength(0);
  });

  it("alerts once if a paid receipt cannot be stored and saves it on retry with the same proof", async () => {
    await env.DB.prepare(`CREATE TRIGGER reject_paid_receipt BEFORE UPDATE OF status ON leadgen_dyn_pay_attempts
      BEGIN SELECT RAISE(ABORT, 'fixture write failure'); END`).bind().run();
    const token = proof();
    const finalize = () => post({ finalize_token: token });
    for (let retry = 0; retry < 2; retry++) {
      expect(await (await finalize()).json()).toMatchObject({ transactionId: subscriptionId, amount: 13 });
      await expectPaidAlert("FINALIZE_RECEIPT_WRITE_FAILED");
      expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "requires_payment" });
    }
    await env.DB.prepare("DROP TRIGGER reject_paid_receipt").bind().run();
    const receipt = await (await finalize()).json();
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "succeeded", resultJson: JSON.stringify(receipt) });
    expect(stripeCalls("POST", "/v1/subscriptions")).toHaveLength(0);
    await expectPaidAlert("FINALIZE_RECEIPT_WRITE_FAILED");
  });

  it("reports the paid receipt failure once if releasing the same lock also fails", async () => {
    await env.DB.prepare(`CREATE TRIGGER reject_receipt BEFORE UPDATE OF status ON leadgen_dyn_pay_attempts
      BEGIN SELECT RAISE(ABORT, 'fixture receipt failure'); END`).bind().run();
    await env.DB.prepare(`CREATE TRIGGER reject_unlock BEFORE DELETE ON leadgen_dyn_pay_locks
      BEGIN SELECT RAISE(ABORT, 'fixture unlock failure'); END`).bind().run();
    expect(await (await post()).json()).toMatchObject({ transactionId: subscriptionId, amount: 13 });
    await expectPaidAlert("FINALIZE_RECEIPT_WRITE_FAILED");
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "requires_payment" });
  });

  it("stamps only the three subscription attribution fields on the Clover PI, then syncs the customer's default card", async () => {
    const response = await post({ amountCents: 1, labels: { ab_variant: "unset", userId: "other" } });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const receipt = await response.json();
    expect(receipt).toEqual({ transactionId: subscriptionId, amountCents: 1300, amount: 13, currency: "EUR", firstAcquisition: "unknown",
      cardFunding: "debit", planId: plan._id, planType: "4_week", scheduled: "none-needed" });
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({
      status: "succeeded", amountCents: 1300, currency: "EUR", resultJson: JSON.stringify(receipt),
    });
    expect(stripeCalls("POST").map(c => c.url.pathname)).toEqual([piPath, customerPath]);
    expect(Object.fromEntries(stripeCalls("POST", piPath)[0]!.form)).toEqual(fields(attribution));
    expect(Object.fromEntries(stripeCalls("POST", customerPath)[0]!.form)).toEqual({ "invoice_settings[default_payment_method]": "pm_saved" });
    expect(slack.postDynAlert).not.toHaveBeenCalled();
  });

  it("expands Clover payments on the original invoice when its payments list is absent", async () => {
    sub.latest_invoice.payments = undefined;
    reply("GET", stripe + "/v1/invoices/in_initial", { ...sub.latest_invoice, payments });
    expect((await post()).status).toBe(200);
    expect(stripeCalls("GET", "/v1/invoices/in_initial")[0]!.url.searchParams.getAll("expand[]")).toEqual(["payments"]);
    expect(stripeCalls("POST", piPath)).toHaveLength(1);
  });

  it("keeps a paid zero-amount receipt when PI stamping and default-card sync fail", async () => {
    sub.latest_invoice.amount_paid = 0;
    const diagnostic = { error: { message: "upstream diagnostic must stay private" } };
    reply("POST", stripe + piPath, diagnostic, 500);
    reply("POST", stripe + customerPath, diagnostic, 500);
    const receipt = await (await post()).json();
    expect(receipt).toMatchObject({ transactionId: sub.id, amountCents: 0 });
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "succeeded", amountCents: 0 });
    expect(vi.mocked(console.warn).mock.calls).toEqual([["ANALYTICS_STAMP_FAILED"], ["DEFAULT_PAYMENT_METHOD_SYNC_FAILED"]]);
    expect(ctx.promises).toHaveLength(2);
  });

  it("finds a paid canceled purchase on page two and ignores the subscription being finalized", async () => {
    routes.set("GET " + stripe + "/v1/subscriptions", ({ url }) => Response.json(url.searchParams.has("starting_after")
      ? { data: [{ id: "sub_previous", status: "canceled", latest_invoice: { amount_paid: 9 } }], has_more: true }
      : { data: [sub], has_more: true }));
    expect(await (await post()).json()).toMatchObject({ firstAcquisition: "returning" });
    const history = stripeCalls("GET", "/v1/subscriptions");
    expect(history).toHaveLength(2);
    expect(Object.fromEntries(history[1]!.url.searchParams)).toEqual({
      starting_after: subscriptionId, status: "all", customer: "cus_member", limit: "100", "expand[]": "data.latest_invoice",
    });
  });

  it("caps an inconclusive purchase history at two pages and finishes the purchase", async () => {
    reply("GET", stripe + "/v1/subscriptions", { data: [{ id: "sub_inactive", status: "incomplete" }], has_more: true });
    expect(await (await post()).json()).toMatchObject({ firstAcquisition: "unknown", scheduled: "none-needed" });
    expect(stripeCalls("GET", "/v1/subscriptions")).toHaveLength(2);
    expect(vi.mocked(console.warn).mock.calls).toEqual([["FIRST_ACQUISITION_LOOKUP_FAILED"]]);
  });

  it.each([true, false])("uses the paid invoice and purchase day for exactly seven LTV labels (funding already present = %s)", async existingFunding => {
    enableLtv();
    if (!existingFunding) delete sub.metadata.card_funding;
    expect((await post()).status).toBe(200);
    const updates = stripeCalls("POST", subPath);
    expect(updates).toHaveLength(1);
    expect(updates[0]!.headers.get("Idempotency-Key")).toBe("pw-ltv13-" + sub.id);
    expect(Object.fromEntries(updates[0]!.form)).toEqual(fields(existingFunding ? stamp : { ...stamp, card_funding: "debit" }));
    expect(Array.from(updates[0]!.form.keys()).filter(key => key.startsWith("metadata[ltv13_"))).toHaveLength(7);
    expect(slack.postDynAlert).not.toHaveBeenCalled();
  });

  it("skips an already verified stamp while still adding a missing card-funding label", async () => {
    enableLtv();
    Object.assign(sub.metadata, stamp);
    delete sub.metadata.card_funding;
    expect((await post()).status).toBe(200);
    const updates = stripeCalls("POST", subPath);
    expect(updates).toHaveLength(1);
    expect(Object.fromEntries(updates[0]!.form)).toEqual(fields({ card_funding: "debit" }));
  });

  it("repairs a verified stamp's paid value and preserves the original published inputs", async () => {
    enableLtv();
    Object.assign(sub.metadata, stamp, { ltv13_value: "0", ltv13_future_cash_usd: "4.00", ltv13_currency: "EUR" });
    expect((await post()).status).toBe(200);
    const updates = stripeCalls("POST", subPath);
    expect(updates).toHaveLength(1);
    expect(updates[0]!.headers.get("Idempotency-Key")).toBe("pw-ltv13-" + sub.id);
    expect(Object.fromEntries(updates[0]!.form)).toEqual(fields({ ...stamp, ltv13_future_cash_usd: "4.00", ltv13_currency: "EUR" }));
  });

  it("clears a pre-existing partial stamp without changing other subscription labels", async () => {
    enableLtv();
    Object.assign(sub.metadata, { ltv13_model: "stale", ltv13_unrecognized: "stray" });
    expect((await post()).status).toBe(200);
    const updates = stripeCalls("POST", subPath);
    expect(updates).toHaveLength(1);
    expect(updates[0]!.headers.get("Idempotency-Key")).toBe("pw-ltv13-cleanup-" + sub.id);
    const keys = [...Object.keys(stamp), "ltv13_unrecognized"];
    expect(Object.fromEntries(updates[0]!.form)).toEqual(fields(Object.fromEntries(keys.map(key => [key, ""]))));
    expect(vi.mocked(console.warn).mock.calls).toEqual([["INVALID_EXISTING_STAMP"]]);
  });

  it("skips the publication for an ineligible app-account plan even when the offer enables LTV", async () => {
    const url = "https://model.example.test/ineligible";
    enableLtv(url);
    reply("GET", account + "/stripe/plans", { success: true, data: [{ ...plan, category: "other" }] });
    expect((await post()).status).toBe(200);
    expect(calls.some(call => call.url.href === url)).toBe(false);
    expect(stripeCalls("POST", subPath)).toHaveLength(0);
    expect(slack.postDynAlert).not.toHaveBeenCalled();
  });

  it("alerts once through waitUntil on a publication outage and still records the paid purchase and card", async () => {
    const url = "https://model.example.test/unavailable";
    enableLtv(url);
    reply("GET", url, { error: "private diagnostic" }, 500);
    delete sub.metadata.card_funding;
    const token = proof();
    const response = await post({ finalize_token: token });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ transactionId: subscriptionId, amountCents: 1300, cardFunding: "debit" });
    expect(await getAttempt(env.DB, attemptId)).toMatchObject({ status: "succeeded" });
    const updates = stripeCalls("POST", subPath);
    expect(updates).toHaveLength(1);
    expect(Object.fromEntries(updates[0]!.form)).toEqual(fields({ card_funding: "debit" }));
    expect(ctx.promises).toHaveLength(1);
    expect(slack.postDynAlert).toHaveBeenCalledExactlyOnceWith(env, "LTV lookup unavailable for a CMS purchase", {
      attemptId, subscriptionId, reason: "PUBLICATION_UNAVAILABLE",
    });
    expect(vi.mocked(console.warn).mock.calls).toEqual([["PUBLICATION_UNAVAILABLE"]]);
    for (const call of calls) {
      expect([call.url.href, ...call.headers.values(), call.form.toString()].join(" ")).not.toContain(token);
    }
    expect(calls.filter(c => c.url.href === url)).toHaveLength(1);
  });

  it.each(["absent", "present", "unknown"] as const)("reconciles a lost stamp write when the readback is %s", async outcome => {
    enableLtv();
    routes.set("POST " + stripe + subPath, ({ headers }) => headers.get("Idempotency-Key") === "pw-ltv13-" + sub.id
      ? Response.json({ error: { message: "untrusted processor detail" } }, { status: 502 }) : Response.json(sub));
    routes.set("GET " + stripe + subPath, ({ url }) => {
      if (url.searchParams.has("expand[]")) return Response.json(sub);
      if (outcome === "unknown") return Response.json({}, { status: 500 });
      const metadata = outcome === "present" ? { ...sub.metadata, ltv13_stray: "partial" } : sub.metadata;
      return Response.json({ id: sub.id, metadata });
    });
    expect((await post()).status).toBe(200);
    expect(stripeCalls("GET", subPath)).toHaveLength(2);
    const updates = stripeCalls("POST", subPath);
    expect(updates).toHaveLength(outcome === "absent" ? 1 : 2);
    if (outcome !== "absent") {
      expect(updates[1]!.headers.get("Idempotency-Key")).toBe("pw-ltv13-cleanup-" + sub.id);
      const keys = Object.keys(stamp);
      if (outcome === "present") keys.push("ltv13_stray");
      expect(Object.fromEntries(updates[1]!.form)).toEqual(fields(Object.fromEntries(keys.map(key => [key, ""]))));
    }
    expect(vi.mocked(console.warn).mock.calls).toEqual([["LTV_STAMP_WRITE_FAILED"]]);
    expect((await getAttempt(env.DB, attemptId))?.status).toBe("succeeded");
  });
});

describe("payment proof and authenticated replay", () => {
  it.each([
    ["incomplete", 409, "FINALIZE_NOT_ACTIVE"], ["past_due", 409, "FINALIZE_NOT_ACTIVE"],
    ["canceled", 410, "FINALIZE_GONE"], ["incomplete_expired", 410, "FINALIZE_GONE"],
  ] as const)("rejects status %s before history, scheduling or stamping", async (status, http, code) => {
    sub.status = status;
    await errorIs(await post(), http, code);
    expect(stripeCalls()).toHaveLength(1);
    expect(stripeCalls("POST")).toHaveLength(0);
    expect((await getAttempt(env.DB, attemptId))?.status).toBe("requires_payment");
    expect(slack.postDynAlert).not.toHaveBeenCalled();
  });

  it("checks the stored attempt, quote, provider reference, bearer and subscription owner before finalizing", async () => {
    for (const body of [{ attempt_id: emailAttempt }, { subscription_id: "sub_another" }, { quote_id: "lgq_another" }]) {
      await errorIs(await post(body), 403, "FINALIZE_NOT_OWNER");
    }
    await errorIs(await post({}, {}), 401, "ACCOUNT_MISSING");
    reply("GET", account + "/users/profile", { success: true, data: { user: { ...buyer, id: "other_member" } } });
    await errorIs(await post(), 403, "FINALIZE_NOT_OWNER");
    expect(stripeCalls()).toHaveLength(0);
    reply("GET", account + "/users/profile", { success: true, data: { user: buyer } });
    sub.metadata.userId = "other_member";
    sub.status = "canceled";
    await errorIs(await post(), 403, "FINALIZE_NOT_OWNER");
    expect(stripeCalls()).toHaveLength(1);
    expect(slack.postDynAlert).not.toHaveBeenCalled();
  });

  it("requires a complete invoice before recording a receipt", async () => {
    reply("GET", stripe + subPath, { ...sub, latest_invoice: { id: "in_missing_paid", currency: "eur" } });
    await errorIs(await post(), 502, "FINALIZE_INVOICE_INVALID");
    await expectPaidAlert("FINALIZE_INVOICE_INVALID");
    expect(stripeCalls("POST")).toHaveLength(0);
    expect((await getAttempt(env.DB, attemptId))?.status).toBe("requires_payment");
  });

  it.each(["app_account", "email"] as const)("binds fresh and replayed %s finalizes to the stored buyer, attempt and unexpired MAC", async identity => {
    const isEmail = identity === "email";
    const id = isEmail ? emailAttempt : attemptId;
    const owner = isEmail ? buyer.email : buyer.id;
    const headers: Record<string, string> = isEmail ? {} : bearer;
    if (isEmail) {
      await seed(id, owner);
      offer.payment_settings = { identity: "email", plan_source: "offer" };
      delete sub.metadata.userId;
    }
    const good = proof(id, owner);
    const send = (token?: string) => post({ attempt_id: id, finalize_token: token }, headers);
    const bad = [
      undefined, "malformed", good + "=", good + ".extra", proof(isEmail ? attemptId : emailAttempt, owner), proof(id, "another_buyer"),
      proof(id, owner, Math.floor(Date.now() / 1000) - 1), proof(id, owner, Math.floor(Date.now() / 1000) + 86_460),
      good.replace(/\.(.)/u, (_, first: string) => first === "A" ? ".B" : ".A"),
    ];
    for (const token of bad) await errorIs(await send(token), 403, "FINALIZE_NOT_OWNER");
    expect(calls).toHaveLength(0);
    const response = await send(good);
    expect(response.status).toBe(200);
    const raw = await response.text();
    expect(await getAttempt(env.DB, id)).toMatchObject({ status: "succeeded", resultJson: raw });
    expect(raw).not.toContain(good);
    const stripeCount = stripeCalls().length;
    const writes = stripeCalls("POST").length;
    expect(writes).toBe(2);
    for (const token of bad) await errorIs(await send(token), 403, "FINALIZE_NOT_OWNER");
    if (!isEmail) {
      await errorIs(await post({ finalize_token: good }, {}), 401, "ACCOUNT_MISSING");
      reply("GET", account + "/users/profile", { success: true, data: { user: { ...buyer, id: "wrong_member" } } });
      await errorIs(await send(good), 403, "FINALIZE_NOT_OWNER");
      reply("GET", account + "/users/profile", { success: true, data: { user: buyer } });
    }
    const replay = await send(good);
    expect(replay.status).toBe(200);
    expect(await replay.text()).toBe(raw);
    expect(stripeCalls("POST")).toHaveLength(writes);
    expect(stripeCalls()).toHaveLength(stripeCount);
    if (isEmail) expect(calls).toEqual(stripeCalls());
  });

  it("returns 503 with no signing key before any provider or account request", async () => {
    env = { ...env, LEADGEN_CONFIG_SIGNING_KEY: undefined };
    await errorIs(await post(), 503, "FINALIZE_KEY_UNAVAILABLE");
    expect(calls).toHaveLength(0);
  });

  it("serializes overlapping finalizes and replays the winner's receipt without repeating Stripe writes", async () => {
    let entered!: () => void;
    let release!: () => void;
    const stamping = new Promise<void>(resolve => { entered = resolve; });
    const resume = new Promise<void>(resolve => { release = resolve; });
    routes.set("POST " + stripe + piPath, async () => {
      entered();
      await resume;
      return Response.json({ id: "pi_initial", metadata: attribution });
    });
    const first = post();
    try {
      await stamping;
      await errorIs(await post(), 409, "PURCHASE_IN_PROGRESS");
    } finally {
      release();
    }
    const receipt = await (await first).json();
    expect(receipt).toMatchObject({ transactionId: sub.id, amountCents: 1300 });
    expect(await (await post()).json()).toEqual(receipt);
    expect(stripeCalls("POST").map(call => call.url.pathname)).toEqual([piPath, customerPath]);
  });
});

describe("the buyer who closes the page right after paying", () => {
  const sweep = async () => (await import("../src/public/leadgen/dynamic/l10/server/finalize")).finalizeOpenAttempts(env, new Date());
  const age = (minutes: number) => env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', ?)").bind(`-${minutes} minutes`).run();
  const status = async (id = attemptId) => (await env.DB.prepare("SELECT status FROM leadgen_dyn_pay_attempts WHERE attempt_id = ?").bind(id).first<{ status: string }>())!.status;
  beforeEach(() => {
    transition(12);
    env.DYN_FINALIZE_SINCE = "2020-01-01T00:00:00Z";
    Object.assign(sub.latest_invoice, { status: "paid", billing_reason: "subscription_create" });
    charge = { paid: true, amount_refunded: 0 };
    reply("GET", stripe + "/v1/refunds", { data: [], has_more: false });
    routes.set("GET " + stripe + piPath, () => Response.json({ id: "pi_initial", status: "succeeded", latest_charge: charge }));
  });
  let charge: { paid: boolean; amount_refunded: number };

  it.each([undefined, "", "soon", "5", "2020-01-01"])("does nothing with the setting %s", async setting => {
    env.DYN_FINALIZE_SINCE = setting;
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await age(5);
    await sweep();
    expect(stripeCalls()).toHaveLength(0);
    expect(error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("DYN_FINALIZE_SINCE"));
  });

  it("treats a part of the first payment given back as a refund", async () => {
    charge.amount_refunded = 1;
    await age(5);
    await sweep();
    expect(stripeCalls("POST")).toHaveLength(0);
    expect(await status()).toBe("requires_payment");
  });

  it("leaves a buyer alone who cancels while the job is working", async () => {
    await age(5);
    routes.set("GET " + stripe + schedules, () => {
      Object.assign(sub, { cancel_at_period_end: true });
      return Response.json({ data: [], has_more: false });
    });
    await sweep();
    expect(stripeCalls("POST")).toHaveLength(0);
    expect(slack.postDynAlert).not.toHaveBeenCalled();
  });

  it("changes to the other plan once when the job runs twice, and the page gets the same receipt later", async () => {
    await age(5);
    await sweep();
    await sweep();
    expect(stripeCalls("POST", schedules)).toHaveLength(1);
    expect(stripeCalls("POST", schedules + "/sched_new")).toHaveLength(1);
    expect(await status()).toBe("succeeded");
    expect((await post()).status).toBe(200);
    expect(stripeCalls("POST", schedules)).toHaveLength(1);
  });

  it("changes once when the page and the job finish at the same time", async () => {
    await age(5);
    await Promise.all([post(), sweep()]);
    expect(stripeCalls("POST", schedules)).toHaveLength(1);
    expect(await status()).toBe("succeeded");
  });

  it.each([1, 49 * 60])("leaves an attempt of %s minutes alone", async minutes => {
    await age(minutes);
    await sweep();
    expect(stripeCalls()).toHaveLength(0);
  });

  it("leaves an unpaid attempt as it is, and one failure stops neither the others nor names a person", async () => {
    await seed("attempt-broken", "other-buyer");
    await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET provider_ref = 'sub_broken' WHERE attempt_id = 'attempt-broken'").run();
    await age(5);
    sub.status = "incomplete";
    await sweep();
    expect([await status(), await status("attempt-broken")]).toEqual(["requires_payment", "requires_payment"]);
    expect(stripeCalls("POST")).toHaveLength(0);
    sub.status = "active";
    await sweep();
    expect([await status(), await status("attempt-broken")]).toEqual(["succeeded", "requires_payment"]);
    expect(console.warn).toHaveBeenCalledWith("FINALIZE_SWEEP_FAILED", { attemptId: "attempt-broken", code: "FINALIZE_RETRIEVE_FAILED" });
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("other-buyer");
  });
});
