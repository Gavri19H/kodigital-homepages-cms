import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { duplicateProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const offers = "/api/admin/leadgen/dyn/l8/offers";
let sqlite: SqliteDb;
let bindings: Env;

beforeEach(() => {
  sqlite = createDb();
  bindings = env(sqlite);
});

afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
});

function request(method: string, id?: string, body?: unknown) {
  return admin.request(id ? offers + "/" + id : offers, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, bindings);
}

async function create(identity: "app_account" | "email") {
  const input: OfferDoc = {
    name: "Membership", provider: "stripe", mode: "test", settings: DEFAULT_OFFER_SETTINGS,
    payment_settings: { identity, plan_source: "offer" }, price_lists: [], codes: { from_link: false, items: [] },
    products: [{
      key: "four_weeks", name: "Four weeks", kind: "subscription", addon: false, regular_cents: 1999,
      interval: { unit: "week", count: 4 }, provider_ref: "price_four", labels: [],
      app_plan_id: "100000000000000000000001", plan_type_label: "4_week",
    }],
  };
  const res = await request("POST", undefined, input);
  expect(res.status).toBe(201);
  return await res.json() as OfferDoc;
}

it.each(["saved", "concurrent"] as const)("uses the %s App account identity for a partial PUT", async when => {
  const saved = await create(when === "saved" ? "app_account" : "email");
  const { payment_settings, ...edit } = saved;
  const { app_plan_id, ...existing } = saved.products[0]!;
  const configured = { ...saved, payment_settings: { ...payment_settings, identity: "app_account" } };
  if (when === "concurrent") {
    const batch = bindings.DB.batch.bind(bindings.DB);
    vi.spyOn(bindings.DB, "batch").mockImplementationOnce(async statements => {
      expect((await request("PUT", saved.id, configured)).status).toBe(200);
      return batch(statements);
    });
  }
  const added = { ...existing, id: undefined, key: "second_plan", name: "Second plan" };
  const products = [existing, added];
  const res = await request("PUT", saved.id, { ...edit, products });
  expect(res.status).toBe(400);
  const message = "With App account buyers, every plan needs its App plan ID.";
  expect(await res.json()).toEqual({ error: message, issues: [{ path: "products[1].app_plan_id", code: "invalid_value", message }] });
  expect(await (await request("GET", saved.id)).json()).toEqual({ ...configured, split: [] }); // contract C8, L10-20

  const corrected = { ...added, app_plan_id: "100000000000000000000002" };
  const valid = await request("PUT", saved.id, { ...edit, products: [existing, corrected] });
  expect(valid.status).toBe(200);
  expect(await valid.json()).toMatchObject({
    payment_settings: configured.payment_settings, products: [{ app_plan_id }, { app_plan_id: corrected.app_plan_id }],
  });
});

it("accepts an explicit App account identity with a saved plan ID omitted by the editor", async () => {
  const saved = await create("email");
  const { app_plan_id, ...product } = saved.products[0]!;
  const res = await request("PUT", saved.id, { ...saved,
    products: [{ ...product, key: "new_alias" }], payment_settings: { plan_source: "offer", identity: "app_account" },
  });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({
    payment_settings: { identity: "app_account" }, products: [{ key: "four_weeks", app_plan_id }],
  });
});

it("checks the inherited plan type against an edited subscription interval", async () => {
  const saved = await create("app_account");
  const { plan_type_label, ...product } = saved.products[0]!;
  const renewal = { ...product, id: undefined, key: "renewal", app_plan_id: "100000000000000000000002" };
  const trial = { ...product, interval: { unit: "week", count: 12 }, renews_into: renewal.key };
  const res = await request("PUT", saved.id, { ...saved, products: [trial, renewal] });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ issues: [{ path: "products[0].plan_type_label", code: "invalid_value" }] });
  expect(await (await request("GET", saved.id)).json()).toEqual({ ...saved, split: [] }); // contract C8, L10-20
});

it.each([
  ["monthly billing", "products[0].interval"],
  ["a missing App plan ID", "products[0].app_plan_id"],
] as const)("refuses to copy a legacy subscription with %s", async (legacy, path) => {
  const saved = await create("app_account");
  if (legacy === "monthly billing") {
    sqlite.prepare("UPDATE leadgen_dyn_products SET interval_unit = ?, interval_count = ? WHERE public_id = ?")
      .run("month", 1, saved.products[0]!.id);
  } else {
    sqlite.prepare("UPDATE leadgen_dyn_product_offers SET settings_json = json_remove(settings_json, ?) WHERE public_id = ?")
      .run("$.product_payments.four_weeks.app_plan_id", saved.id);
  }
  await expect(duplicateProductOffer(bindings.DB, saved.id!)).rejects.toMatchObject({
    issues: [{ path, code: "invalid_value" }],
  });
  expect(sqlite.prepare("SELECT public_id FROM leadgen_dyn_product_offers").all()).toEqual([{ public_id: saved.id }]);
});
