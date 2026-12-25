// The builder's cases for S0-0390 and S0-0397. The stand-in company is the one of dyn-l10-finish-job.test.ts, but it takes away what an
// update of a schedule's current phase leaves out, as Stripe does.
import { createHmac, hkdfSync } from "node:crypto";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as slack from "../src/admin/leadgen/dynamic/slack";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { finalizeHandler } from "../src/public/leadgen/dynamic/l10/server/finalize";
import { buildSubscriptionParams } from "../src/public/leadgen/dynamic/l10/server/flows";
import { clearPlanCache } from "../src/public/leadgen/dynamic/l10/server/plans";
import { createAttempt } from "../src/public/leadgen/dynamic/l10/server/store";
import * as registry from "../src/public/leadgen/dynamic/registry";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const company = "https://stripe.example.test";
const account = "https://account.example.test";
const path = "/lg/dyn/pay/stripe/finalize";
const page = new Hono<{ Bindings: Env }>().post(path, finalizeHandler);
const signing = "job-fixture-signing-key";
const attemptId = "0d5b6c1e-6f0c-4a7e-9a52-6f1f5f0c7a11";
const buyer = { id: "member_1", email: "member@example.com" };
const DAY = 86_400;
const plan = { _id: "app_start", name: "Membership", type: "primary", category: "join", currency: "eur", price: 9000,
  interval: "week", intervalCount: 4, stripePriceId: "price_standard", metadata: {} };
const renewal = { ...plan, _id: "app_renewal", stripePriceId: "price_recurring" };

type Json = Record<string, unknown>;
type Schedule = { id: string; subscription: string; status: string; phases: Json[] };
type Purchase = { sub: Json; invoice: Json; setup: Json | null; card: Json | null; charge: Json | null; refunds: Json[]; intentStatus: string | null };

let sqlite: SqliteDb;
let env: Env;
let ctx: ReturnType<typeof ctxCapture>;
let bought: Purchase;
let schedules: Map<string, Schedule>;
let refuseUpdates: number;
let sent: { method: string; path: string; form: URLSearchParams }[];
let unknown: string[];
/** What the running phase carries besides its price. */
let running: Json;
let archived: boolean;
let offer: registry.DynPaymentOffer;

// ---- What the buyer did, as the company tells it ----
function base(status: string, paid: number): Purchase {
  const created = Math.floor(Date.now() / 1000) - 300;
  return {
    sub: { id: "sub_1", object: "subscription", status, created, start_date: created, customer: "cus_1", currency: "eur",
      cancel_at: null, cancel_at_period_end: false, canceled_at: null, ended_at: null, trial_start: null, trial_end: null,
      cancellation_details: { comment: null, feedback: null, reason: null },
      metadata: { userId: buyer.id, planId: plan._id, plan_type: "12_week", transitions_to: renewal._id, is_first_time: "false" },
      items: { object: "list", data: [{ id: "si_1", price: { id: "price_charged" }, current_period_start: created, current_period_end: created + 84 * DAY }] } },
    invoice: { id: "in_1", object: "invoice", status: "paid", currency: "eur", billing_reason: "subscription_create",
      total: paid, amount_due: paid, amount_paid: paid, amount_remaining: 0, post_payment_credit_notes_amount: 0 },
    setup: null, card: { id: "pm_1", object: "payment_method", type: "card", card: { funding: "debit" } },
    charge: paid ? { id: "ch_1", object: "charge", status: "succeeded", paid: true, captured: true, amount: paid, amount_captured: paid,
      amount_refunded: 0, refunded: false, disputed: false, currency: "eur", payment_intent: "pi_1", customer: "cus_1" } : null,
    refunds: [], intentStatus: paid ? "succeeded" : null,
  };
}
const paidNow = () => base("active", 1300);
function trial() {
  const p = base("trialing", 0);
  const from = p.sub.created as number;
  Object.assign(p.sub, { trial_start: from, trial_end: from + 7 * DAY });
  return p;
}
const zero = () => base("active", 0);
/** Nobody has given a card yet: the setup the page would confirm is still open. */
function openSetup(p: Purchase, status: string, more: Json = {}) {
  p.setup = { id: "seti_1", object: "setup_intent", status, usage: "off_session", customer: "cus_1", payment_method: null, last_setup_error: null, ...more };
  p.card = null;
  return p;
}
function noCard(p: Purchase) { p.card = null; return p; }
/** A first payment that didn't go through: the subscription waits as "incomplete". */
function unpaid(intentStatus: string, status = "incomplete") {
  const p = base(status, 1300);
  Object.assign(p.invoice, { status: status === "incomplete" ? "open" : "void", amount_paid: 0, amount_remaining: 1300 });
  return Object.assign(p, { card: null, charge: null, intentStatus });
}
const refusedCard = { last_setup_error: { type: "card_error", code: "card_declined" } };
function cancelledAtOnce(p: Purchase) {
  const now = Math.floor(Date.now() / 1000) - 60;
  Object.assign(p.sub, { status: "canceled", canceled_at: now, ended_at: now, cancellation_details: { comment: null, feedback: null, reason: "cancellation_requested" } });
  return p;
}
function cancelledAtEnd(p: Purchase, periodFlag = true) {
  const end = (p.sub.trial_end ?? (p.sub.created as number) + 84 * DAY) as number;
  Object.assign(p.sub, { cancel_at_period_end: periodFlag, cancel_at: end, canceled_at: Math.floor(Date.now() / 1000) - 60,
    cancellation_details: { comment: null, feedback: null, reason: "cancellation_requested" } });
  return p;
}
function refunded(p: Purchase, status = "succeeded") {
  Object.assign(p.charge!, { amount_refunded: 1300, refunded: true });
  p.refunds = [{ id: "re_1", object: "refund", status, amount: 1300, currency: "eur", charge: "ch_1", payment_intent: "pi_1", reason: "requested_by_customer" }];
  return p;
}

// ---- The company's answers ----
const list = (data: unknown[]) => ({ object: "list", data, has_more: false });
function answer(method: string, url: URL, form: URLSearchParams, key: string | null): Response {
  const p = bought;
  const at = url.pathname;
  const asked = [...url.searchParams, ...form].filter(([name]) => /^expand\[/.test(name)).map(([, value]) => value);
  const wants = (part: string) => asked.some(value => value.includes(part));
  const linked = (name: string, value: Json | Schedule | null) => value && (wants(name) ? value : value.id);
  const intent = () => p.intentStatus && { id: "pi_1", object: "payment_intent", status: p.intentStatus, amount: 1300, currency: "eur", customer: "cus_1",
    amount_received: p.charge ? 1300 : 0, metadata: {}, latest_charge: linked("latest_charge", p.charge),
    last_payment_error: p.intentStatus === "requires_payment_method" ? { type: "card_error", code: "card_declined" } : null };
  const invoice = () => ({ ...p.invoice, ...(wants("payments") ? { payments: list(p.intentStatus ? [{ id: "inpay_1", status: p.charge ? "paid" : "open",
    payment: { type: "payment_intent", payment_intent: wants("payment.payment_intent") ? intent() : "pi_1" } }] : []) } : {}) });
  const attached = () => [...schedules.values()][0] ?? null;
  const customer = { id: "cus_1", object: "customer", metadata: {}, invoice_settings: { default_payment_method: null } };
  const sub = () => ({ ...p.sub, customer: wants("customer") ? customer : "cus_1", latest_invoice: wants("latest_invoice") ? invoice() : "in_1",
    default_payment_method: linked("default_payment_method", p.card), pending_setup_intent: linked("pending_setup_intent", p.setup), schedule: linked("schedule", attached()) });
  const ok = (value: unknown) => Response.json(value);
  const refuse = (status: number, message: string) => Response.json({ error: { type: "invalid_request_error", message } }, { status });

  const currentPhase = (): Json => ({ start_date: p.sub.start_date, end_date: p.sub.trial_end ?? (p.sub.start_date as number) + 84 * DAY,
    trial_end: p.sub.trial_end, description: null, add_invoice_items: [], items: [{ price: "price_charged", quantity: 1, tax_rates: [], discounts: [] }],
    metadata: {}, default_tax_rates: [], discounts: [], automatic_tax: { enabled: false, liability: null, disabled_reason: null }, ...running });
  if (at === "/v1/subscription_schedules" && method === "POST") {
    if (key && schedules.has(key)) return ok(schedules.get(key));
    if (attached()) return refuse(400, "The subscription already has a schedule.");
    if (["canceled", "incomplete_expired"].includes(p.sub.status as string)) return refuse(400, "The subscription has ended.");
    const made = { id: "sched_1", object: "subscription_schedule", subscription: "sub_1", status: "active", phases: [currentPhase()] };
    schedules.set(key ?? "no-key", made);
    return ok(made);
  }
  if (at === "/v1/subscription_schedules/sched_1") {
    if (method === "POST") {
      if (refuseUpdates-- > 0) return refuse(502, "Try again.");
      const first = (name: string) => form.get(`phases[0]${name}`);
      const from = Number(first("[start_date]"));
      const end = Number(first("[end_date]") ?? from + Number(first("[duration][interval_count]")) * 7 * DAY);
      p.sub.trial_end = first("[trial_end]") === null ? null : Number(first("[trial_end]"));
      attached()!.phases = [{ start_date: from, trial_end: p.sub.trial_end, items: [{ price: first("[items][0][price]") }] },
        { start_date: end, items: [{ price: form.get("phases[1][items][0][price]") }] }];
    }
    return ok(attached());
  }
  if (method === "POST" && ["/v1/subscriptions/sub_1", "/v1/payment_intents/pi_1", "/v1/customers/cus_1"].includes(at)) {
    return ok(at.includes("subscriptions") ? sub() : at.includes("customers") ? customer : intent());
  }
  if (method === "GET") {
    const found: Record<string, () => unknown> = {
      "/v1/subscriptions/sub_1": sub, "/v1/invoices/in_1": invoice, "/v1/customers/cus_1": () => customer,
      "/v1/payment_intents/pi_1": intent, "/v1/charges/ch_1": () => p.charge, "/v1/setup_intents/seti_1": () => p.setup,
      "/v1/subscriptions": () => list(p.sub.status !== "canceled" || url.searchParams.get("status") === "all" ? [sub()] : []),
      "/v1/subscription_schedules": () => list([...schedules.values()]), "/v1/refunds": () => list(p.refunds),
      "/v1/charges": () => list(p.charge ? [p.charge] : []), "/v1/invoices": () => list([invoice()]),
      "/v1/invoice_payments": () => list(p.intentStatus ? [{ id: "inpay_1", invoice: "in_1", status: p.charge ? "paid" : "open", payment: { type: "payment_intent", payment_intent: "pi_1" } }] : []),
      "/v1/credit_notes": () => list([]), "/v1/payment_methods": () => list(p.card ? [p.card] : []),
      "/v1/customers/cus_1/payment_methods": () => list(p.card ? [p.card] : []),
    };
    const value = found[at]?.();
    if (value) return ok(value);
  }
  unknown.push(`${method} ${at}`);
  return refuse(404, "No such object.");
}

// ---- Doing and seeing ----
const since = (minutes: number) => { Object.assign(env, { DYN_FINALIZE_SINCE: new Date(Date.now() - minutes * 60_000).toISOString() }); };
async function age(minutes: number) {
  await env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', ?)").bind(`-${minutes} minutes`).run();
  bought.sub.created = bought.sub.start_date = Math.floor(Date.now() / 1000) - minutes * 60;
}
/** The job as the server's minute handler runs it. */
async function job() {
  ensureDynamicRegistered();
  await registry.dynScheduledTasks().find(task => task.name === "l10-finalize-open")!.run(env, new Date());
}
function finishOnPage() {
  const exp = Math.floor(Date.now() / 1000) + 7200;
  const key = Buffer.from(hkdfSync("sha256", signing, "dynfunnel.l10.finalize.salt.v1", "dynfunnel.l10.finalize.v1", 32));
  const token = exp + "." + createHmac("sha256", key).update(`${attemptId}.${buyer.id}.${exp}`).digest("base64url");
  return page.request("https://checkout.example.test" + path, { method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer fixture-member" },
    body: JSON.stringify({ attempt_id: attemptId, quote_id: "lgq_job", subscription_id: "sub_1", finalize_token: token }) }, env, ctx.ctx);
}
const stored = async () => (await env.DB.prepare("SELECT status FROM leadgen_dyn_pay_attempts WHERE attempt_id = ?").bind(attemptId).first<{ status: string }>())!.status;
const written = () => sent.filter(call => call.method !== "GET").map(call => `${call.method} ${call.path}`);
/** Requests that move a buyer to another plan or take money. Labels on the purchase are neither. */
const movedOrCharged = () => sent.filter(({ method, path: at, form }) => method !== "GET" && (
  at.startsWith("/v1/subscription_schedules") || /^\/v1\/(subscriptions|charges|invoices|invoiceitems|payment_intents)$/.test(at)
  || /\/(pay|finalize|confirm|capture|resume)$/.test(at)
  || (at === "/v1/subscriptions/sub_1" && [...form.keys()].some(name => /^(items|add_invoice_items|cancel_at|trial_end|billing_cycle_anchor)/.test(name)))
)).map(call => `${call.method} ${call.path}`);
async function finishedOnce() {
  expect(await stored(), "the purchase is stored as finished").toBe("succeeded");
  expect([...schedules.values()].map(made => made.phases.map(phase => (phase.items as { price: string }[] | undefined)?.[0]?.price)),
    "one change, to the plan it renews into").toEqual([["price_charged", "price_recurring"]]);
  expect(movedOrCharged().filter(call => !call.includes("subscription_schedules")), "no second charge").toEqual([]);
}

beforeEach(async () => {
  sqlite = createDb();
  env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: signing, DYN_STRIPE_API_BASE: company };
  since(60);
  await env.DB.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (71, 'lgq_job', 'Member', 'quote_funnel', '[]')").run();
  await createAttempt(env.DB, { attemptId, quoteId: 71, offerId: "lgpo_job", productId: "lgpi_start", provider: "stripe", mode: "test", kind: "plan",
    buyerKey: buyer.id, providerRef: "sub_1", status: "requires_payment", amountCents: 1300, currency: "eur" });
  await vaultPut(env.DB, env, { kind: "product_offer", id: "lgpo_job" }, "stripe_secret_key", "fixture-key");
  const product = { id: "lgpi_start", kind: "subscription", regular_cents: 9000, provider_ref: "price_offer", app_plan_id: plan._id } as const;
  offer = {
    id: "lgpo_job", provider: "stripe", mode: "test", currency_display: "EUR", label_settings: {}, price_lists: [],
    products: [{ ...product, renews_into: "lgpi_renewal" }, { ...product, id: "lgpi_renewal", app_plan_id: renewal._id, provider_ref: "price_other" }],
    payment_settings: { identity: "app_account", app_api_base: account, plan_source: "app_account" },
  };
  vi.spyOn(registry, "dynProductOfferReader").mockReturnValue({ lane: "l8", read: async (_db, _env, id, bought) => id === offer.id && (bought || !archived) ? offer : null });
  vi.spyOn(slack, "postDynAlert").mockResolvedValue(true);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  clearPlanCache();
  ctx = ctxCapture();
  bought = paidNow();
  schedules = new Map();
  refuseUpdates = 0;
  sent = [];
  unknown = [];
  running = {};
  archived = false;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (resource, init) => {
    const url = new URL(typeof resource === "string" || resource instanceof URL ? resource : resource.url);
    if (url.origin === account && url.pathname === "/users/profile") return Response.json({ success: true, data: { user: buyer } });
    if (url.origin === account && url.pathname === "/stripe/plans") return Response.json({ success: true, data: [plan, renewal] });
    const call = { method: init?.method ?? "GET", path: url.pathname, form: new URLSearchParams(String(init?.body ?? "")) };
    if (url.origin === company) sent.push(call);
    else { unknown.push(url.href); return new Response(null, { status: 404 }); }
    return answer(call.method, url, call.form, new Headers(init?.headers).get("Idempotency-Key"));
  }));
});
afterEach(async () => {
  await Promise.all(ctx.promises);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sqlite.close();
  // A question this company can't answer would make "nothing happened" pass for the wrong reason.
  expect(unknown).toEqual([]);
});


const record = (value: Json) => env.DB.prepare("UPDATE leadgen_dyn_pay_attempts SET result_json = ? WHERE attempt_id = ?").bind(JSON.stringify(value), attemptId).run();
const update = () => sent.find(call => call.method === "POST" && call.path === "/v1/subscription_schedules/sched_1")!.form;
const ways = [["the page", async () => { expect((await finishOnPage()).status).toBe(200); }], ["the job", job]] as const;

describe.each(ways)("the change of plan, written by %s", (_way, finish) => {
  it("lets a free trial run to its own end, then one full first period, then the next plan", async () => {
    bought = trial();
    await age(5);
    const end = bought.sub.trial_end as number;
    await finish();
    await finishedOnce();
    expect(bought.sub.trial_end).toBe(end);
    expect([...schedules.values()][0]!.phases[1]!.start_date).toBe(end + 84 * DAY);
  });

  it("sends the running phase as it is", async () => {
    await age(5);
    running = { discounts: [{ coupon: "season", discount: "di_1", promotion_code: null }], metadata: { note: "kept" }, description: "Membership",
      automatic_tax: { enabled: true, liability: { type: "self" }, disabled_reason: null },
      items: [{ price: { id: "price_charged" }, plan: "price_charged", quantity: 2, tax_rates: [{ id: "txr_1" }], discounts: [], metadata: { seat: "a" } }] };
    await finish();
    const form = update();
    expect(Object.fromEntries([...form].filter(([name]) => name.startsWith("phases[0]") && !/date|duration|payment_method/.test(name)))).toEqual({
      "phases[0][discounts][0][discount]": "di_1", "phases[0][metadata][note]": "kept", "phases[0][metadata][phase_type]": "12_week",
      "phases[0][description]": "Membership", "phases[0][automatic_tax][enabled]": "true", "phases[0][automatic_tax][liability][type]": "self",
      "phases[0][items][0][price]": "price_charged", "phases[0][items][0][quantity]": "2", "phases[0][items][0][tax_rates][]": "txr_1",
      "phases[0][items][0][metadata][seat]": "a" });
  });
});

const agreed = { plan: { id: plan._id, type: "12_week", renewalId: renewal._id, trialDays: 0, firstPrice: "price_charged", nextPrice: "price_recurring" } };
const lines = (name: string) => vi.mocked(console.warn).mock.calls.filter(([first]) => first === name);
describe.each(ways)("what was bought, finished by %s", (_way, finish) => {
  it.each(["archived", "changed"])("stays bought when the offer is %s after the payment", async how => {
    await age(5);
    await record(agreed);
    if (how === "archived") archived = true;
    else offer.products = [{ ...offer.products[0]!, renews_into: undefined }];
    await finish();
    await finishedOnce();
  });

  it("leaves a subscription alone that no longer runs on the bought first price", async () => {
    await age(5);
    await record(agreed);
    (bought.sub.items as { data: { price: Json }[] }).data[0]!.price = { id: "price_by_hand" };
    await finish();
    await job();
    expect(movedOrCharged()).toEqual([]);
    expect([...lines("FINALIZE_PRICE_MOVED"), ...lines("FINALIZE_SWEEP_REFUSED")]).toHaveLength(1);
  });
});

it("asks for no first-price coupon together with a free trial", () => {
  const start = { planId: "a", price: 40, firstChargePrice: 10, currency: "eur", interval: "week", intervalCount: 12, stripePriceId: "price_a" };
  const next = { ...start, planId: "b", stripePriceId: "price_b" };
  for (const renewalPlan of [undefined, next]) {
    const { createParams } = buildSubscriptionParams({ plan: start, renewalPlan, planType: "12_week", isFirstTime: true, trialDays: 7,
      checkout: {}, static: {}, userId: "member_1" } as unknown as Parameters<typeof buildSubscriptionParams>[0]);
    expect(createParams).toMatchObject({ trial_period_days: 7, items: [{ price: "price_a" }] });
    expect(createParams).not.toHaveProperty("discounts");
  }
});
