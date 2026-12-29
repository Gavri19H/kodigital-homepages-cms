import { Hono } from "hono";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkQuoteProblems, runCheck } from "../src/admin/leadgen/dynamic/check";
import { publishLevel } from "../src/admin/leadgen/dynamic/check/live";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { mintPublicId } from "../src/leadgen/ids";
import * as registry from "../src/public/leadgen/dynamic/registry";
import { eventsHandler } from "../src/public/leadgen/dynamic/l11/server/events";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

let db: SqliteDb, bindings: Env;
const quote = { id: 1, public_id: mintPublicId("quote"), quote_name: "Local" };
beforeEach(() => {
  db = createDb();
  bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: crypto.randomUUID() };
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Local', 'quote_funnel', '[]')")
    .run(quote.public_id);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); db.close(); });

function settings(area: string, value: unknown) {
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, ?, ?)").run(area, JSON.stringify(value));
}

it.each([["variant_id", "calc_c1", "calculation", "Score"], ["quote_id", "timer_t1_ended", "timer", "Sale"]])(
  "checks grouped %s conditions on lead questions only on provider paths", async (placement, field, reason, label) => {
    db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (1, ?, 1, 'Local', 'active')").run(mintPublicId("funnel"));
    db.prepare("INSERT INTO leadgen_auctions (id, public_id, auction_name, auction_type) VALUES (1, 'local', 'Local', 'static')").run();
    db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, auction_id) VALUES (1, ?, 1, 1)").run(mintPublicId("funnel_variant"));
    db.prepare(`INSERT INTO leadgen_offers (id, public_id, offer_name, activity, vertical, conversion_tracking_method, offer_type, calls_provider_api)
      VALUES (1, 'local', 'Local', 'quote_funnel', 'life', 's2s_postback', 'cpl', 1)`).run();
    db.prepare("INSERT INTO leadgen_offer_placements (id, public_id, offer_id, placement_id) VALUES (1, 'local', 1, 'default')").run();
    db.prepare("INSERT INTO leadgen_auction_offers (auction_id, offer_id, offer_placement_id) VALUES (1, 1, 1)").run();
    settings("variables", { v: 1, calcs: [{ id: "c1", label: "Score" }], timers: [{ id: "t1", label: "Sale" }] });
    const section = mintPublicId("section");
    const content = (conditional?: object) => JSON.stringify({ components: [
      { type: "EmailInputQuestion", question_id: "email", internal_field: "email", conditional },
    ] });
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (1, ?, 'Details', 'quote_funnel', 'life', 'Details', ?)`).run(section, content({
        match: "all", conditions: [{ when: "email" }, { when: "dyn:l1:" + field }],
      }));
    db.prepare(`INSERT INTO leadgen_funnel_variant_sections (${placement}, section_id, position) VALUES (1, 1, 1)`).run();
    const check = async () => (await runCheck(bindings.DB, quote)).filter(row => row.rule === "lead_condition");
    const rows = await check();
    expect(rows).toEqual([expect.objectContaining({ section, qid: "email", tab: "show when", level: "block" })]);
    const message = rows[0]!.message;
    expect(message).toBe(`“Email” on “Details” can’t use ${reason} “${label}”: only the browser knows it.`);
    expect(message.split(/\s+/)).toHaveLength(12);
    expect(await checkQuoteProblems(bindings.DB, quote)).toContainEqual(expect.objectContaining({
      path: `activation.check.${rows[0]!.key}`, severity: "error", message,
    }));
    for (const state of ["live", "paused"] as const) expect(publishLevel(rows[0]!.rule, rows[0]!.level, state)).toBe("warning");
    db.prepare("UPDATE leadgen_sections SET content_json = ?").run(JSON.stringify({ components: [{
      type: "Stack", question_id: "contact", conditional: { when: "dyn:l1:" + field }, children: [
        { type: "TextBlock", question_id: "intro", props: { text: "Contact" } },
        { type: "EmailInputQuestion", question_id: "email", internal_field: "email", props: { label: "Work email" } },
        { type: "PhoneInputQuestion", question_id: "phone", internal_field: "phone" },
      ],
    }] }));
    expect(await check()).toEqual([expect.objectContaining({ qid: "contact",
      message: `“Work email” + 1 more on “Details” can’t use ${reason} “${label}”: only the browser knows it.`,
    })]);
    db.prepare("UPDATE leadgen_funnel_variants SET auction_id = NULL").run();
    expect(await check()).toEqual([]);
    db.prepare("UPDATE leadgen_funnel_variants SET auction_id = 1").run();
    db.prepare("UPDATE leadgen_sections SET content_json = ?").run(content());
    expect(await check()).toEqual([]);
  });

function stripeAttempt(id: string, kind = "plan", status = "succeeded") {
  db.prepare(`INSERT INTO leadgen_dyn_pay_attempts
    (attempt_id, quote_id, offer_id, product_id, provider, mode, kind, buyer_key, status, provider_ref, amount_cents, currency)
    VALUES (?, 1, 'fixture-offer', 'product', 'stripe', 'test', ?, 'buyer', ?, ?, 2499, 'USD')`).run(id, kind, status, id);
}

async function purchaseEvents(provider = "stripe", kind = "plan") {
  const offer: registry.DynPaymentOffer = { id: "fixture-offer", provider: "stripe", mode: "test", currency_display: "USD",
    products: [], price_lists: [], label_settings: {} };
  vi.spyOn(registry, "dynProductOfferReader").mockReturnValue({ lane: "l8", read: async () => offer });
  await vaultPut(bindings.DB, bindings, { kind: "product_offer", id: offer.id }, "stripe_secret_key", "fixture");
  Object.assign(bindings, { DYN_STRIPE_API_BASE: "https://stripe.example" });
  const sub = { id: "sub_paid", status: "incomplete", metadata: {}, pending_setup_intent: null as string | null,
    latest_invoice: { amount_paid: 2499, currency: "usd" } };
  const id = crypto.randomUUID();
  const connector = { id, kind: "facebook", preset: "facebook_server", name: "Local",
    facebook: { browser: true, server: true, api_version: "v20.0", pixel_ids: ["123456"] } };
  await vaultPut(bindings.DB, bindings, { kind: "connector", id }, "capi_token", "fixture");
  const pick = (name: string, key: string) => ({ name, group: "custom", source: { template: "{{v:a}}", spans: { a: { var: "ready:" + key } } } });
  settings("connectors", { v: 1, connectors: [connector], plan: [{ moment: "purchase", cells: [
    { connector_id: id, key: "buy", event: "Purchase", rules: { plans_only: kind === "plan", only_if_browser_fired: true },
      fields: [pick("actual_amount", "m_amount"), pick("currency", "m_currency"), pick("value", "predicted_value"),
        { name: "transaction_id", group: "custom", source: { event: "event_id" } }] },
  ] }, { moment: "addon_accepted", cells: [
    { connector_id: id, key: "accept", event: "Accepted", rules: {}, fields: [] },
  ] }] });
  const router = new Hono<{ Bindings: Env }>().post("/", eventsHandler);
  const sent: unknown[] = [], pending: Promise<unknown>[] = [];
  const reads: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (new URL(url).hostname === "stripe.example") {
      reads.push(init.method + " " + new URL(url).pathname);
      return Response.json(sub);
    }
    sent.push(...JSON.parse(String(init.body)).data);
    return new Response(null, { status: 204 });
  });
  async function post(event_id: string, transaction_id = event_id, fired = true, moment = "purchase") {
    return router.request("/", { method: "POST", body: JSON.stringify({
      envelope: { moment, event_id, quote_id: quote.public_id, variant_id: "v", visitor_id: "local", ts: Date.now(),
        props: { provider, kind, first_purchase: "unknown", transaction_id, amount: 99, currency: "EUR" } },
      values: { "ready:m_amount": 99, "ready:predicted_value": 99, "ready:m_currency": "EUR" },
      page: { url: "https://local.example/", referrer: "" }, cells: ["buy", "accept"], fb_fired: fired ? ["123456"] : [],
    }) }, bindings, { waitUntil(work) { pending.push(work); }, passThroughOnException() {}, props: {} });
  }
  return { post, sent, pending, reads, sub };
}

it.each(["succeeded", "requires_payment"])("claims an eligible %s subscription only after proof and sends the charge once", async state => {
  const { post, sent, pending, reads, sub } = await purchaseEvents();
  stripeAttempt("sub_paid", "plan", "requires_payment");
  expect((await post("sub_unused")).ok).toBe(false);
  expect((await post("sub_paid")).ok).toBe(false);
  sub.status = "active";
  db.prepare("UPDATE leadgen_dyn_pay_attempts SET status = ?, test = 1").run(state);
  expect((await post("sub_paid")).ok).toBe(false);
  db.prepare("UPDATE leadgen_dyn_pay_attempts SET test = 0").run();
  expect(await (await post("sub_paid", "sub_paid", false)).json()).toEqual({ accepted: 0 });
  await Promise.all([post("changed", "sub_paid"), post("sub_paid")]);
  await post("sub_paid");
  await Promise.all(pending);
  expect(new Set(reads)).toEqual(new Set(["GET /v1/subscriptions/sub_paid"]));
  expect(sent).toEqual([expect.objectContaining({ event_id: "sub_paid",
    custom_data: { value: 24.99, actual_amount: 24.99, currency: "USD", transaction_id: "sub_paid" } })]);
});

it("keeps PayPro values and deduplicates by envelope ID without a receipt", async () => {
  const { post, sent, pending } = await purchaseEvents("paypro");
  expect((await post("first", "paypro_order")).status).toBe(202);
  expect(await (await post("first", "paypro_order")).json()).toEqual({ duplicate: true });
  await post("second", "paypro_order");
  await Promise.all(pending);
  expect(sent).toEqual(["first", "second"].map(event_id => expect.objectContaining({ event_id,
    custom_data: { value: 99, actual_amount: 99, currency: "EUR", transaction_id: event_id } })));
});

it("passes through an app-charged Stripe add-on but checks any matching attempt", async () => {
  const { post, sent, pending } = await purchaseEvents("stripe", "addon");
  expect((await post("app_event", "pi_coaching")).status).toBe(202);
  stripeAttempt("pi_failed", "addon", "failed");
  expect((await post("pi_failed")).status).toBe(409);
  await Promise.all(pending);
  expect(sent).toEqual([expect.objectContaining({ event_id: "app_event",
    custom_data: { value: 99, actual_amount: 99, currency: "EUR", transaction_id: "app_event" } })]);
});

it.each(["addon_accepted", "purchase"])("delivers both moments once when %s arrives first", async first => {
  const { post, sent, pending } = await purchaseEvents("stripe", "addon");
  stripeAttempt("pi_extra", "addon");
  const second = first === "purchase" ? "addon_accepted" : "purchase";
  for (const moment of [first, second, first, second]) await post("pi_extra", "pi_extra", true, moment);
  await Promise.all(pending);
  expect(sent).toHaveLength(2);
  expect(sent).toContainEqual(expect.objectContaining({ event_name: "Accepted", event_id: "pi_extra" }));
  expect(sent).toContainEqual(expect.objectContaining({ event_name: "Purchase", event_id: "pi_extra",
    custom_data: expect.objectContaining({ actual_amount: 24.99, currency: "USD" }) }));
});

it("waits for trial setup confirmation and accepts a zero charge", async () => {
  const { post, sent, pending, sub } = await purchaseEvents();
  stripeAttempt(sub.id, "plan", "requires_payment");
  sub.status = "trialing";
  sub.latest_invoice.amount_paid = 0;
  sub.pending_setup_intent = "seti_pending";
  expect((await post(sub.id)).status).toBe(409);
  expect(pending).toHaveLength(0);
  sub.pending_setup_intent = null;
  expect(await (await post(sub.id)).json()).toEqual({ accepted: 1 });
  await Promise.all(pending);
  expect(sent).toEqual([expect.objectContaining({ event_id: sub.id,
    custom_data: { value: 0, actual_amount: 0, currency: "USD", transaction_id: sub.id } })]);
});

it("checks Stripe attempts and subscription IDs even when labeled as PayPro add-ons", async () => {
  const { post, sent, pending } = await purchaseEvents("paypro", "addon");
  stripeAttempt("pi_failed", "addon", "failed");
  stripeAttempt("sub_paid");
  const failed = await post("pi_failed");
  const unused = await post("sub_unused");
  const paid = await post("changed", "sub_paid");
  await Promise.all(pending);
  expect(failed.status).toBe(409);
  expect(unused.status).toBe(409);
  expect(await paid.json()).toEqual({ accepted: 1 });
  expect(sent).toEqual([expect.objectContaining({ event_id: "sub_paid",
    custom_data: { value: 24.99, actual_amount: 24.99, currency: "USD", transaction_id: "sub_paid" } })]);
});

it("waits for setup confirmation on an active zero-charge subscription", async () => {
  const { post, pending, sub } = await purchaseEvents();
  stripeAttempt(sub.id, "plan", "requires_payment");
  sub.status = "active";
  sub.latest_invoice.amount_paid = 0;
  sub.pending_setup_intent = "seti_pending";
  const response = await post(sub.id);
  await Promise.all(pending);
  expect(response.status).toBe(409);
  expect(pending).toHaveLength(0);
});
