// The job that finishes purchases whose buyer closed the page right after paying (S0-0351, S0-0353, S0-0355).
// Written from the demands before the repair. The builder changes nothing here.
//
// FOR THE BUILDER, the one name the demands leave open: the release's moment is the setting
// DYN_FINALIZE_SINCE (an ISO time). The job leaves every attempt created before it untouched.
//
// The card company below answers as API version 2025-10-29.clover: linked objects are ids unless expanded, an
// invoice carries `payments` only when expanded, a trial is "trialing" and its 0 invoice "paid" before any card is
// given (pending_setup_intent says whether it was), and a refund leaves the subscription and its invoice as they were:
// it shows on the charge, the payment intent's latest_charge and the refunds list.
import { createHmac, hkdfSync } from "node:crypto";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as slack from "../src/admin/leadgen/dynamic/slack";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { finalizeHandler } from "../src/public/leadgen/dynamic/l10/server/finalize";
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

  if (at === "/v1/subscription_schedules" && method === "POST") {
    if (key && schedules.has(key)) return ok(schedules.get(key));
    if (attached()) return refuse(400, "The subscription already has a schedule.");
    if (["canceled", "incomplete_expired"].includes(p.sub.status as string)) return refuse(400, "The subscription has ended.");
    const made = { id: "sched_1", object: "subscription_schedule", subscription: "sub_1", status: "active", phases: [{ start_date: p.sub.start_date }] };
    schedules.set(key ?? "no-key", made);
    return ok(made);
  }
  if (at === "/v1/subscription_schedules/sched_1") {
    if (method === "POST") {
      if (refuseUpdates-- > 0) return refuse(502, "Try again.");
      const next = form.get("phases[1][items][0][price]");
      attached()!.phases = [{ start_date: p.sub.start_date }, ...(next ? [{ start_date: 0, items: [{ price: next }] }] : [])];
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
    "one change, to the plan it renews into").toEqual([[undefined, "price_recurring"]]);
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
  const offer: registry.DynPaymentOffer = {
    id: "lgpo_job", provider: "stripe", mode: "test", currency_display: "EUR", label_settings: {}, price_lists: [],
    products: [{ ...product, renews_into: "lgpi_renewal" }, { ...product, id: "lgpi_renewal", app_plan_id: renewal._id, provider_ref: "price_other" }],
    payment_settings: { identity: "app_account", app_api_base: account, plan_source: "app_account" },
  };
  vi.spyOn(registry, "dynProductOfferReader").mockReturnValue({ lane: "l8", read: async (_db, _env, id) => id === offer.id ? offer : null });
  vi.spyOn(slack, "postDynAlert").mockResolvedValue(true);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  clearPlanCache();
  ctx = ctxCapture();
  bought = paidNow();
  schedules = new Map();
  refuseUpdates = 0;
  sent = [];
  unknown = [];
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

describe("the job that finishes purchases after the page is closed", () => {
  const twice = async () => { await job(); await job(); };
  it.each<[string, () => Purchase, () => Promise<void>, number?]>([
    ["paid now, and the job runs twice", paidNow, twice],
    ["a confirmed free trial, and the job runs twice", trial, twice],
    ["a confirmed first payment of 0, and the job runs twice", zero, twice],
    ["paid now, and two jobs run at once", paidNow, async () => { await Promise.all([job(), job()]); }],
    ["paid now, and the page finishes beside the job", paidNow, async () => { await Promise.all([finishOnPage(), job()]); await job(); }],
    ["paid now, and the page comes back after the job", paidNow, async () => { await job(); expect((await finishOnPage()).status).toBe(200); }],
    ["paid now, and the first run breaks off half way", paidNow, twice, 1],
  ])("D1: finishes the purchase and changes the plan exactly once: %s", async (_name, purchase, run, refusals = 0) => {
    bought = purchase();
    refuseUpdates = refusals;
    await age(5);
    await run();
    await finishedOnce();
  });

  it.each<[string, () => Purchase]>([
    ["paid now, card refused", () => unpaid("requires_payment_method")],
    ["paid now, bank check still open", () => unpaid("requires_action")],
    ["paid now, never paid and run out", () => unpaid("canceled", "incomplete_expired")],
    ["free trial, no card given", () => openSetup(trial(), "requires_payment_method")],
    ["free trial, card refused", () => openSetup(trial(), "requires_payment_method", refusedCard)],
    ["free trial, bank check still open", () => openSetup(trial(), "requires_action", { payment_method: "pm_1" })],
    ["free trial, no card saved and no setup open", () => noCard(trial())],
    ["first payment of 0, no card given", () => openSetup(zero(), "requires_payment_method")],
    ["first payment of 0, card refused", () => openSetup(zero(), "requires_payment_method", refusedCard)],
    ["first payment of 0, bank check still open", () => openSetup(zero(), "requires_action", { payment_method: "pm_1" })],
    ["first payment of 0, no card saved and no setup open", () => noCard(zero())],
  ])("D2: never finishes a purchase nobody confirmed or paid: %s", async (_name, purchase) => {
    bought = purchase();
    await age(5);
    await job();
    expect.soft(await stored(), "not stored as finished").not.toBe("succeeded");
    expect(written(), "nothing changed at the company").toEqual([]);
  });

  it.each<[string, () => Purchase]>([
    ["D3: never moves or charges somebody who cancelled at once (paid now)", () => cancelledAtOnce(paidNow())],
    ["D3: never moves or charges somebody who cancelled at once (free trial)", () => cancelledAtOnce(trial())],
    ["D3: never moves or charges somebody who cancelled at the end of the period (paid now)", () => cancelledAtEnd(paidNow())],
    ["D3: never moves or charges somebody who cancelled at the end of the period (free trial)", () => cancelledAtEnd(trial())],
    ["D3: never moves or charges somebody whose cancelling is stored as an end date only", () => cancelledAtEnd(paidNow(), false)],
    ["D4: never moves or charges somebody who got the first payment back", () => refunded(paidNow())],
    ["D4: never moves or charges somebody whose first payment is on its way back", () => refunded(paidNow(), "pending")],
  ])("%s", async (_name, purchase) => {
    bought = purchase();
    await age(5);
    await job();
    await job();
    expect(movedOrCharged()).toEqual([]);
  });

  it.each([
    ["leaves an open purchase from before the release untouched", 20, false],
    ["takes a purchase made after the release", 5, true],
  ] as const)("D5: %s", async (_name, minutes, taken) => {
    since(10);
    await age(minutes);
    await job();
    if (taken) return finishedOnce();
    expect.soft(await stored(), "stored as before").toBe("requires_payment");
    expect(written(), "nothing changed at the company").toEqual([]);
  });
});
