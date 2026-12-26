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
const buyer = { id: "member_51", email: "buyer@example.com" };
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

describe("probe", () => {
  const now = Math.floor(Date.now() / 1000), day = 86_400;
  type Row = { coupon?: boolean; discounts?: unknown[]; trial?: number; weeks?: 1 | 12; schedule?: "partial" | "done"; listed?: boolean };
  const rows: Record<string, Row> = {
    "1 trial+coupon": { coupon: true, discounts: ["di_spring"], trial: 7 },
    "1 as object": { coupon: true, discounts: [{ id: "di_spring" }], trial: 7 },
    "12 weeks, 3 days": { coupon: true, discounts: ["di_spring"], trial: 3, weeks: 12 },
    "3 partial attached": { coupon: true, discounts: ["di_spring"], trial: 7, schedule: "partial" },
    "3 partial listed": { coupon: true, discounts: ["di_spring"], trial: 7, listed: true },
    "4 update had landed": { coupon: true, discounts: ["di_spring"], trial: 7, schedule: "done" },
    "5 trial, no coupon": { discounts: [], trial: 7 },
    "6 coupon, no trial": { coupon: true, discounts: ["di_spring"] },
    "trial over": { coupon: true, discounts: ["di_spring"], trial: -1 },
    "discount consumed": { coupon: true, discounts: [], trial: 7 },
    "discount without our coupon": { discounts: ["di_other"], trial: 7 },
  };
  for (const [name, row] of Object.entries(rows)) it(name, async () => {
    transition(row.weeks ?? 1);
    const begin = now - (row.trial === -1 ? 8 * day : 0);
    const end = row.trial === undefined ? null : begin + Math.abs(row.trial === -1 ? 7 : row.trial) * day;
    const phase = { start_date: begin, trial_end: end };
    if (row.coupon) sub.metadata.applied_coupon_id = "two";
    Object.assign(sub, { discounts: row.discounts, trial_end: end });
    if (row.schedule) sub.schedule = { id: "sched_new", phases: row.schedule === "done" ? [phase, phase] : [phase] };
    if (row.listed) reply("GET", stripe + schedules, { data: [{ id: "sched_new", subscription: subscriptionId, phases: [phase] }], has_more: false });
    reply("POST", stripe + schedules, { id: "sched_new", phases: [phase] });
    const response = await post();
    const sent = stripeCalls("POST").filter(c => c.url.pathname.startsWith(schedules)).map(c => c.url.pathname.slice(26) + "?" + decodeURIComponent(c.form.toString())
      .replace(/\d{10}/g, t => `<day ${(Number(t) - begin) / day}>`));
    console.log(`PROBE ${name} | ${response.status} | ${sent.join(" || ") || "no schedule request"}`);
    expect(response.status).toBe(200);
  });
});
