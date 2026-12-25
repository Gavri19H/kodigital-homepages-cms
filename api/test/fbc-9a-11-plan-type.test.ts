import { Hono } from "hono";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { resolveCheckoutOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { prepareHandler } from "../src/public/leadgen/dynamic/l10/server/intent";
import { clearPlanCache } from "../src/public/leadgen/dynamic/l10/server/plans";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const checkout = new Hono<{ Bindings: Env }>().post("/lg/dyn/pay/prepare", prepareHandler);
const quote = "lgq_plans";
const offer = "lgpo_plans";
const account = "https://plans.example.test";
const stripe = "https://stripe.example.test";
const fetchStub = vi.fn<typeof fetch>();
let sqlite: SqliteDb;
let env: Env;

beforeEach(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l8]);
  clearPlanCache();
  fetchStub.mockReset().mockImplementation(async () => { throw new Error("Unexpected checkout fetch"); });
  vi.stubGlobal("fetch", fetchStub);

  sqlite = createDb();
  env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "plan-type-fixture", DYN_STRIPE_API_BASE: stripe };
  sqlite.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, 'Plans', 'walk', '[]')")
    .run(quote);
  const row = sqlite.prepare(`INSERT INTO leadgen_dyn_product_offers (public_id, name, provider, mode, settings_json)
    VALUES (?, 'Plans', 'stripe', 'test', ?)`).run(offer, JSON.stringify({
    product_payments: {
      labelled: { plan_type_label: "membership" }, labelled_addon: { plan_type_label: "coaching" },
      self: { app_plan_id: "app_self" }, no_period: { app_plan_id: "app_no_period" },
    },
  }));
  // Seed stored rows directly to include shapes the current editor no longer creates.
  // The non-null interval columns use 'once' when the payment product has no recurring period.
  const insert = sqlite.prepare(`INSERT INTO leadgen_dyn_products
    (product_offer_id, public_id, key, name, kind, addon, interval_unit, interval_count, renews_into_key, regular_cents, provider_ref)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1200, ?)`);
  for (const [key, kind, addon, unit, count, renewal] of [
    ["labelled", "subscription", 0, "week", 4, null],
    ["trial", "subscription", 0, "week", 1, "four"],
    ["four", "subscription", 0, "week", 4, "four"],
    ["twelve", "subscription", 0, "week", 12, "four"],
    ["self", "subscription", 0, "week", 1, "self"],
    ["addon", "subscription", 1, "month", 1, null],
    ["labelled_addon", "subscription", 1, "week", 1, "four"],
    ["one_time", "one_time", 0, "once", 1, null],
    ["no_period", "subscription", 0, "once", 1, null],
  ] as const) {
    insert.run(row.lastInsertRowid, "lgpi_" + key, key, key, kind, addon, unit, count, renewal, "price_" + key);
  }
  await vaultPut(env.DB, env, { kind: "product_offer", id: offer }, "stripe_publishable_key", "pk_test_fixture");
  await vaultPut(env.DB, env, { kind: "product_offer", id: offer }, "stripe_secret_key", "fixture-processor-key");
});

afterEach(() => {
  sqlite.close();
  clearPlanCache();
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

async function resolveOffer() {
  const result = await resolveCheckoutOffer(env, env.DB, {
    quote, source: { offer }, visitor: "visitor_plans", cf: {},
  }, new Date());
  expect(result.status).toBe(200);
  if (result.status !== 200) throw new Error(result.error);
  return result.body;
}

async function prepare(product: { id: string; kind: string }, ticket: string) {
  const response = await checkout.request("/lg/dyn/pay/prepare", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quote_id: quote, offer_id: offer, product_id: product.id, ticket,
      ...(product.kind === "one_time" && { mode: "one_tap" }) }),
  }, env);
  expect(response.status, product.id).toBe(200);
  return await response.json();
}

it("gives each product in the stored offer the same type in the public offer and Stripe prepare", async () => {
  // Card plans are charged by their price at the card company, so prepare reads exactly these.
  const readings = ["labelled", "trial", "four", "twelve", "self", "no_period"].map(key => "GET " + stripe + "/v1/prices/price_" + key);
  const asked = () => fetchStub.mock.calls.map(([url, init]) => init?.method + " " + url);
  fetchStub.mockImplementation(async () => {
    if (!readings.includes(asked().at(-1)!)) throw new Error("Unexpected checkout fetch");
    return Response.json({ unit_amount: 1200, currency: "usd" });
  });
  const result = await resolveOffer();
  expect(result).toMatchObject({ offer: { id: offer }, arm: "fixed" });
  expect(Object.fromEntries(result.products.map(p => [p.key, p.plan_type]))).toEqual({
    labelled: "membership", trial: "1_week_trial", four: "4_week", twelve: "12_week", self: "1_week",
    addon: "addon", labelled_addon: "coaching", one_time: "one_time", no_period: "subscription",
  });
  for (const product of result.products) {
    expect(await prepare(product, result.ticket), product.key).toMatchObject({ planType: product.plan_type });
  }
  expect(asked().sort()).toEqual([...readings].sort());
});

it("uses the app's billing interval for a missing period and retains the authored type for a self-renewal", async () => {
  sqlite.prepare(`UPDATE leadgen_dyn_product_offers SET settings_json = json_set(settings_json, '$.payment_settings', json(?))
    WHERE public_id = ?`).run(JSON.stringify({ plan_source: "app_account", app_api_base: account }), offer);
  fetchStub.mockImplementation(async (url, init) => {
    if (url !== account + "/stripe/plans" || init?.method !== "GET") throw new Error("Unexpected checkout fetch");
    return Response.json({ success: true, data: ["app_self", "app_no_period"].map(id => ({
      _id: id, name: id, type: "weekly", category: "join", price: 1200, currency: "usd",
      interval: "week", intervalCount: 4, stripePriceId: "price_" + id,
    })) });
  });
  const { products, ticket } = await resolveOffer();
  const self = products.find(p => p.key === "self")!;
  expect(self.plan_type).toBe("1_week");
  expect(await prepare(self, ticket)).toMatchObject({ planType: self.plan_type });
  const noPeriod = products.find(p => p.key === "no_period")!;
  expect(noPeriod.plan_type).toBe("subscription");
  expect(await prepare(noPeriod, ticket)).toMatchObject({ planType: "4_week" });
  expect(fetchStub).toHaveBeenCalledTimes(1);
});
