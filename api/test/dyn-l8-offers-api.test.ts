import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { loadProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen/dyn/l8/offers";
let db: SqliteDb;
let bindings: Env;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l8]);
  db = createDb();
  db.prepare("PRAGMA foreign_keys = ON").run();
  bindings = env(db);
});

afterEach(() => {
  db.close();
  __resetDynamicRegistryForTests();
  vi.restoreAllMocks();
});

function draft(): OfferDoc {
  return {
    name: "Walking membership", provider: "stripe", mode: "test", status: "archived",
    products: [
      {
        key: "new_1", name: "Café club", kind: "subscription", addon: false, regular_cents: 499,
        first_cents: 0, interval: { unit: "week", count: 1 }, renews_into: "new_2", trial_days: 0,
        provider_ref: "price_intro", labels: [{ name: "edition", text: "Trial" }],
      }, {
        key: "new_2", name: "Café club", kind: "subscription", addon: false, regular_cents: 1299,
        interval: { unit: "week", count: 4 }, renews_into: "new_2", provider_ref: "price_recurring", labels: [],
      }, {
        key: "cafe_club", name: "Walking guide", kind: "one_time", addon: true, regular_cents: 0,
        interval: { unit: "once", count: 1 }, provider_ref: "", labels: [],
      },
    ],
    price_lists: [
      {
        key: "new_3", name: "Winter sale", kind: "sale", label: "Save {%}",
        starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-12-31T23:59:59Z",
        items: [
          { product: "new_2", price_cents: 999, provider_ref: "price_sale" },
          { product: "new_1", price_cents: 0, provider_ref: "coupon_trial" },
          { product: "cafe_club", price_cents: 0, provider_ref: "price_guide" },
        ],
      }, {
        key: "new_4", name: "Club prices", kind: "code", items: [
          { product: "cafe_club", price_cents: 12, provider_ref: "price_guide_club" },
        ],
      }, {
        name: "Exit offer", kind: "extra", items: [],
      },
    ],
    codes: { from_link: true, items: [
      { code: "WALK20", kind: "discount", list: "new_4" }, { code: "Club", kind: "referral" },
    ] },
    settings: {
      wallets: { apple_pay: true, google_pay: false },
      currency: { code: "EUR", show: "visitor", rates: [{ country: "JP", currency: "JPY", rate: 154.75, decimals: 0 }] },
      labels: [
        { name: "origin", source: { text: "movetogether-payment" }, on: ["customer", "subscription"] },
        { name: "attempt", source: { fact: "attempt_id" }, on: ["payment"] },
      ],
      ltv: { enabled: true, url: "https://forecast.example.test/value", cache_seconds: 0, timeout_ms: 1500 },
    },
  };
}

async function request(method: string, path = "", body?: unknown): Promise<Response> {
  const res = await admin.request(api + path, {
    method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  }, bindings);
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  return res;
}

async function documentResponse(method: string, path: string, status: number, body?: unknown): Promise<OfferDoc> {
  const res = await request(method, path, body);
  expect(res.status).toBe(status);
  return await res.json() as OfferDoc;
}

const create = (doc = draft()) => documentResponse("POST", "", 201, doc);
const read = (doc: OfferDoc) => documentResponse("GET", "/" + doc.id, 200);
const save = (doc: OfferDoc) => documentResponse("PUT", "/" + doc.id, 200, doc);
const productId = expect.stringMatching(/^lgpi_[0-9A-HJKMNP-TV-Z]{26}$/);
const listId = expect.stringMatching(/^lgpr_[0-9A-HJKMNP-TV-Z]{26}$/);
const offerId = expect.stringMatching(/^lgpo_[0-9A-HJKMNP-TV-Z]{26}$/);

describe("product offer admin API", () => {
  it("round-trips the full archived OfferDoc and resolves every temporary reference before storage", async () => {
    const input = draft();
    const saved = await create(input);
    const sale = input.price_lists[0]!;
    expect(saved).toEqual({
      ...input, id: offerId,
      products: [
        { ...input.products[0], id: productId, key: "cafe_club_2", renews_into: "cafe_club_3" },
        { ...input.products[1], id: productId, key: "cafe_club_3", renews_into: "cafe_club_3" },
        { ...input.products[2], id: productId },
      ],
      price_lists: [
        { ...sale, id: listId, key: "winter_sale", items: [
          { ...sale.items[0], product: "cafe_club_3" }, { ...sale.items[1], product: "cafe_club_2" }, sale.items[2],
        ] },
        { ...input.price_lists[1], id: listId, key: "club_prices" },
        { ...input.price_lists[2], id: listId, key: "exit_offer" },
      ],
      codes: { from_link: true, items: [{ ...input.codes.items[0], list: "club_prices" }, input.codes.items[1]] },
    });
    expect(await read(saved)).toStrictEqual({ ...saved, split: [] }); // contract C8, L10-20
    expect(await loadProductOffer(bindings.DB, saved.id!)).toStrictEqual(saved);
  });

  it("lists active and archived offers with their own product counts", async () => {
    expect(await (await request("GET")).json()).toEqual({ items: [] });
    const a = await create();
    const second = draft();
    const b = await create({
      ...second, name: "Guide only", provider: "paypro", mode: "live", status: undefined,
      products: [second.products[2]!], price_lists: [], codes: { from_link: false, items: [] },
    });
    const res = await request("GET");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [
      { id: b.id, name: b.name, provider: "paypro", mode: "live", status: "active", products: 1 },
      { id: a.id, name: a.name, provider: "stripe", mode: "test", status: "archived", products: 3 },
    ] });
  });

  it("saves edits, new rows and positions while preserving the identities of renamed products and lists", async () => {
    const saved = await create();
    const products = db.prepare("SELECT id, public_id FROM leadgen_dyn_products ORDER BY id");
    const lists = db.prepare("SELECT id, public_id FROM leadgen_dyn_price_lists ORDER BY id");
    const originalProducts = products.all();
    const originalLists = lists.all();
    const edit = structuredClone(saved);
    edit.provider = "paypro";
    edit.mode = "live";
    edit.codes.from_link = false;
    edit.settings.wallets = { apple_pay: false, google_pay: true };
    edit.products[0]!.name = "Introductory weeks";
    delete edit.products[0]!.key;
    edit.products[0]!.renews_into = "new_renewal";
    edit.products.reverse();
    edit.products.unshift({ ...saved.products[1]!, id: undefined, key: "new_renewal", name: "Café club", renews_into: undefined });
    edit.price_lists[0]!.name = "December prices";
    delete edit.price_lists[0]!.key;
    edit.price_lists.reverse();
    edit.price_lists.push({ key: "new_prices", name: "Club prices", kind: "code", items: [
      { product: "new_renewal", price_cents: 800, provider_ref: "paypro-800" },
    ] });
    edit.codes.items[0]!.list = "new_prices";
    const updated = await save(edit);
    expect(updated.products.map(p => p.key)).toEqual(["cafe_club_4", "cafe_club", "cafe_club_3", "cafe_club_2"]);
    expect(updated.products[3]).toMatchObject({ id: saved.products[0]!.id, name: "Introductory weeks", renews_into: "cafe_club_4" });
    expect(updated.price_lists.map(l => l.key)).toEqual(["exit_offer", "club_prices", "winter_sale", "club_prices_2"]);
    expect(updated.price_lists[2]).toMatchObject({ id: saved.price_lists[0]!.id, name: "December prices" });
    expect(updated.price_lists[3]!.items).toEqual([{ product: "cafe_club_4", price_cents: 800, provider_ref: "paypro-800" }]);
    expect(updated.codes).toEqual({ from_link: false, items: [{ ...saved.codes.items[0], list: "club_prices_2" }, saved.codes.items[1]] });
    expect(updated).toMatchObject({ provider: "paypro", mode: "live", settings: { wallets: edit.settings.wallets } });
    expect(products.all().slice(0, 3)).toEqual(originalProducts);
    expect(lists.all().slice(0, 3)).toEqual(originalLists);
    expect(await read(saved)).toStrictEqual({ ...updated, split: [] }); // contract C8, L10-20
  });

  it("removes a product and its saved prices, and deletes omitted lists and codes", async () => {
    const saved = await create();
    const updated = await save({
      ...saved, products: saved.products.slice(0, 2), price_lists: saved.price_lists.slice(0, 2),
      codes: { from_link: true, items: saved.codes.items.slice(0, 1) },
    });
    expect(updated.price_lists[0]!.items).toEqual(saved.price_lists[0]!.items.slice(0, 2));
    expect(updated.price_lists[1]!.items).toEqual([]);
    expect(await read(saved)).toStrictEqual({ ...updated, split: [] }); // contract C8, L10-20
    expect(db.prepare(`SELECT (SELECT count(*) FROM leadgen_dyn_products) AS products,
      (SELECT count(*) FROM leadgen_dyn_price_lists) AS lists,
      (SELECT count(*) FROM leadgen_dyn_price_list_items) AS prices, (SELECT count(*) FROM leadgen_dyn_codes) AS codes`).get())
      .toEqual({ products: 2, lists: 2, prices: 2, codes: 1 });
  });

  it("keeps saved keys when a PUT uses temporary aliases for existing rows", async () => {
    const saved = await create();
    const edit = structuredClone(saved);
    edit.products[1]!.key = "new_product";
    edit.products[0]!.renews_into = "new_product";
    edit.products[1]!.renews_into = "new_product";
    edit.price_lists[0]!.items[0]!.product = "new_product";
    edit.price_lists[1]!.key = "new_list";
    edit.codes.items[0]!.list = "new_list";
    expect(await save(edit)).toStrictEqual(saved);
    expect(await read(saved)).toStrictEqual({ ...saved, split: [] }); // contract C8, L10-20
  });

  it("duplicates all fields and references with fresh IDs, including saved keys beginning with new_", async () => {
    const input = draft();
    input.products[0]!.name = "New plan";
    input.price_lists[0]!.name = "New prices";
    const source = await create(input);
    source.products[0]!.name = "Renamed plan";
    source.price_lists[0]!.name = "Renamed prices";
    const saved = await save(source);
    const copy = await documentResponse("POST", "/" + saved.id + "/duplicate", 201);
    expect(copy).toEqual({
      ...saved, id: offerId, name: saved.name + " (copy)",
      products: saved.products.map(p => ({ ...p, id: productId })),
      price_lists: saved.price_lists.map(l => ({ ...l, id: listId })),
    });
    expect(copy.products[0]!.key).toBe("new_plan");
    expect(copy.price_lists[0]!.key).toBe("new_prices");
    const ids = [saved, copy].flatMap(d => [d.id, ...d.products.map(p => p.id), ...d.price_lists.map(l => l.id)]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(await read(copy)).toStrictEqual({ ...copy, split: [] }); // contract C8, L10-20
    expect(await read(saved)).toStrictEqual({ ...saved, split: [] }); // contract C8, L10-20
  });

  it.each([
    ["\u{1F6B6}monthly", "\u{1F6B6} (copy)"],
    [" monthly", " (copy)"],
  ])("round-trips a duplicate of an 80-character offer name ending in %j", async (ending, copyEnding) => {
    const prefix = "a".repeat(72);
    const source = await create({ ...draft(), name: prefix + ending });
    const copy = await documentResponse("POST", "/" + source.id + "/duplicate", 201);
    expect(copy.name).toBe(prefix + copyEnding);
    expect(await save(await read(copy))).toStrictEqual(copy);
    expect((await read(source)).name).toBe(prefix + ending);
  });

  it("blocks deletion while listed, then deletes every catalog child and orphan auction reference", async () => {
    const saved = await create();
    const id = (db.prepare("SELECT id FROM leadgen_dyn_product_offers WHERE public_id = ?").get(saved.id) as { id: number }).id;
    const auction = db.prepare("INSERT INTO leadgen_auctions (public_id, auction_name, auction_type) VALUES (?, ?, ?)")
      .run("lga_walk", "Walking auction", "static").lastInsertRowid!;
    const member = db.prepare("INSERT INTO leadgen_dyn_auction_members (auction_id, product_offer_id) VALUES (?, ?)");
    member.run(auction, id);
    member.run(-1, id);
    db.prepare(`INSERT INTO leadgen_dyn_auction_member_rules (public_id, auction_id, product_offer_id, action, conditions_json)
      VALUES (?, ?, ?, ?, ?)`).run("lgmr_walk", -1, id, "exclude", "[]");
    const conflict = await request("DELETE", "/" + saved.id);
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ reason: "in_use", error: expect.stringMatching(/auction.*\.$/) });
    expect(await read(saved)).toStrictEqual({ // contract C8, L10-20
      ...saved, split: [{ auction: { id: "lga_walk", name: "Walking auction" }, offers: [], gaps: [] }],
    });
    expect(db.prepare("SELECT count(*) AS n FROM leadgen_dyn_auction_members").get()).toEqual({ n: 2 });
    db.prepare("DELETE FROM leadgen_dyn_auction_members WHERE auction_id = ? AND product_offer_id = ?").run(auction, id);
    const deleted = await request("DELETE", "/" + saved.id);
    expect(deleted.status).toBe(204);
    expect(await deleted.text()).toBe("");
    for (const table of ["price_list_items", "codes", "products", "price_lists", "auction_members", "auction_member_rules", "product_offers"]) {
      expect(db.prepare("SELECT count(*) AS n FROM leadgen_dyn_" + table).get(), table).toEqual({ n: 0 });
    }
    expect(await loadProductOffer(bindings.DB, saved.id!)).toBeNull();
  });

  it("fills missing settings in older stored documents, including nested defaults", async () => {
    const saved = await create();
    const settings = db.prepare("UPDATE leadgen_dyn_product_offers SET settings_json = ? WHERE public_id = ?");
    settings.run("{}", saved.id);
    expect((await read(saved)).settings).toEqual(DEFAULT_OFFER_SETTINGS);
    settings.run(JSON.stringify({ wallets: { google_pay: true }, currency: { code: "CAD" }, ltv: { timeout_ms: 300 } }), saved.id);
    expect((await read(saved)).settings).toEqual({
      wallets: { apple_pay: false, google_pay: true }, currency: { code: "CAD", show: "offer", rates: [] },
      labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 300 },
    });
  });

  it("omits legacy dates on extra and code lists when reading or duplicating an offer", async () => {
    const saved = await create();
    db.prepare(`UPDATE leadgen_dyn_price_lists SET starts_at = ?, ends_at = ? WHERE kind IN ('extra', 'code')`)
      .run("2026-12-01", "2026-12-08");
    expect(await read(saved)).toStrictEqual({ ...saved, split: [] }); // contract C8, L10-20

    const copy = await documentResponse("POST", "/" + saved.id + "/duplicate", 201);
    expect(copy.price_lists).toStrictEqual(saved.price_lists.map(list => ({ ...list, id: listId })));
    expect((await read(copy)).price_lists).toStrictEqual(copy.price_lists);
  });

  it("returns field issues for invalid creates and updates, keeping unrelated bad price references visible", async () => {
    const invalid = draft();
    invalid.products[0]!.regular_cents = -1;
    const created = await request("POST", "", invalid);
    const message = "Enter a price in whole cents, zero or more.";
    expect(created.status).toBe(400);
    expect(await created.json()).toEqual({ error: message, issues: [{ path: "products[0].regular_cents", code: "invalid_value", message }] });
    const saved = await create();
    const edited = structuredClone(saved);
    edited.products.pop();
    edited.price_lists[1]!.items.push({ product: "missing", price_cents: 1, provider_ref: "" });
    const response = await request("PUT", "/" + saved.id, edited);
    const refMessage = "Choose a product from this offer.";
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: refMessage, issues: [
      { path: "price_lists[1].items[1].product", code: "invalid_value", message: refMessage },
    ] });
    expect(await read(saved)).toStrictEqual({ ...saved, split: [] }); // contract C8, L10-20
  });

  it("M2 rejects unsupported subscriptions on create and update before writing the offer", async () => {
    const message = "Payments support 4 weeks, 1 week then 4 weeks, or 12 weeks then 4 weeks. Change the billing interval or what it renews into.";
    const input = draft();
    input.products[0]!.interval = { unit: "month", count: 1 };
    const created = await request("POST", "", input);
    expect(created.status).toBe(400);
    expect(await created.json()).toMatchObject({ error: message, issues: [{ path: "products[0].interval", message }] });
    expect(await (await request("GET")).json()).toEqual({ items: [] });

    const saved = await create();
    const edit = structuredClone(saved);
    edit.products[1]!.addon = true;
    const updated = await request("PUT", "/" + saved.id, edit);
    expect(updated.status).toBe(400);
    expect(await updated.json()).toMatchObject({ error: message, issues: [{ path: "products[0].renews_into", message }] });
    expect(await read(saved)).toStrictEqual({ ...saved, split: [] }); // contract C8, L10-20
  });

  it.each(["stripe", "paypro"] as const)("refuses a one-time main product on %s create and update", async provider => {
    const input = draft();
    input.provider = provider;
    Object.assign(input.products[2]!, { addon: false, name: "Lifetime access", regular_cents: 2999,
      provider_ref: provider === "stripe" ? "price_lifetime" : "138579" });
    const message = "Payments support one-time products only as add-ons. Turn on Add-on or choose a subscription.";
    const issue = { error: message, issues: [{ path: "products[2].kind", code: "invalid_value", message }] };
    const created = await request("POST", "", input);
    expect(created.status).toBe(400);
    expect(await created.json()).toEqual(issue);
    expect(await (await request("GET")).json()).toEqual({ items: [] });

    input.products[2]!.addon = true;
    const saved = await create(input);
    const edit = structuredClone(saved);
    Object.assign(edit.products[2]!, { addon: false, interval: { unit: "week", count: 4 } });
    const updated = await request("PUT", "/" + saved.id, edit);
    expect(updated.status).toBe(400);
    expect(await updated.json()).toEqual(issue);
    expect(await read(saved)).toStrictEqual({ ...saved, split: [] }); // contract C8, L10-20
  });

  it.each(["special", "feature_unlock"] as const)("requires the Stripe %s route's App plan ID on create and update", async route => {
    const input = draft();
    const product = input.products[2]!;
    product.addon_route = route;
    if (route === "special") {
      product.kind = "subscription";
      product.interval = { unit: "month", count: 1 };
    }
    const message = "Enter an App plan ID for this Stripe add-on route.";
    const issue = { error: message, issues: [{ path: "products[2].app_plan_id", code: "invalid_value", message }] };
    const missing = await request("POST", "", input);
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual(issue);
    expect(await (await request("GET")).json()).toEqual({ items: [] });

    product.app_plan_id = "100000000000000000000001";
    const saved = await create(input);
    for (const blank of ["", " \t "]) {
      const edit = structuredClone(saved);
      edit.products[2]!.app_plan_id = blank;
      const cleared = await request("PUT", "/" + saved.id, edit);
      expect(cleared.status).toBe(400);
      expect(await cleared.json()).toEqual(issue);
      expect(await read(saved)).toEqual({ ...saved, split: [] }); // contract C8, L10-20
    }
  });

  it("requires App plan IDs when saving recurring products with App account pricing and email buyers", async () => {
    const input = draft();
    input.payment_settings = { plan_source: "app_account", identity: "email", app_api_base: "https://accounts.example.test" };
    input.products.push(
      { ...input.products[2]!, key: "monthly_addon", kind: "subscription", interval: { unit: "month", count: 1 } },
      { ...input.products[2]!, key: "renewing_addon", renews_into: "new_2" },
    );
    const required = [0, 1, 3, 4];
    const message = "With App account pricing, every plan needs its App plan ID.";
    const planIssue = (index: number) => ({ path: `products[${index}].app_plan_id`, code: "invalid_value", message });
    const created = await request("POST", "", input);
    expect(created.status).toBe(400);
    expect(await created.json()).toEqual({ error: message, issues: required.map(planIssue) });
    expect(await (await request("GET")).json()).toEqual({ items: [] });

    for (const index of required) input.products[index]!.app_plan_id = "plan-" + index;
    const saved = await create(input);
    expect(saved.products[2]).not.toHaveProperty("app_plan_id");
    const edit = structuredClone(saved);
    edit.products[3]!.app_plan_id = " \t ";
    edit.products[4]!.app_plan_id = "";
    const updated = await request("PUT", "/" + saved.id, edit);
    expect(updated.status).toBe(400);
    expect(await updated.json()).toEqual({ error: message, issues: [3, 4].map(planIssue) });
    expect(await read(saved)).toEqual({ ...saved, split: [] }); // contract C8, L10-20
  });

  it("allows PayPro add-on routes and an unrouted Stripe add-on to use their catalog product ID", async () => {
    const input = draft();
    expect((await create(input)).products[2]).not.toHaveProperty("app_plan_id");
    input.provider = "paypro";
    for (const route of ["special", "feature_unlock"] as const) {
      input.products[2]!.addon_route = route;
      const saved = await create(input);
      expect(saved.products[2]?.addon_route).toBe(route);
      expect(saved.products[2]).not.toHaveProperty("app_plan_id");
    }
  });

  it("reads a legacy one-time main product and returns its field issue when duplicating it", async () => {
    const saved = await create();
    db.prepare("UPDATE leadgen_dyn_products SET addon = 0 WHERE public_id = ?").run(saved.products[2]!.id);
    const legacy = await read(saved);
    expect(legacy.products[2]).toStrictEqual({ ...saved.products[2], addon: false });
    const response = await request("POST", "/" + saved.id + "/duplicate");
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ issues: [{ path: "products[2].kind", code: "invalid_value" }] });
    expect(db.prepare("SELECT public_id FROM leadgen_dyn_product_offers").all()).toEqual([{ public_id: saved.id }]);
    expect(await read(saved)).toStrictEqual(legacy);
  });

  it("rejects child IDs belonging to another offer and keeps both offers intact", async () => {
    const a = await create();
    const b = await create();
    for (const field of ["products", "price_lists"] as const) {
      const edited = structuredClone(a);
      edited[field][0]!.id = b[field][0]!.id;
      const res = await request("PUT", "/" + a.id, edited);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ issues: [{ path: field + "[0].id" }] });
    }
    expect(await read(a)).toStrictEqual({ ...a, split: [] }); // contract C8, L10-20
    expect(await read(b)).toStrictEqual({ ...b, split: [] }); // contract C8, L10-20
  });

  it("answers missing offer operations and malformed JSON with plain errors", async () => {
    for (const [method, suffix] of [["GET", ""], ["PUT", ""], ["POST", "/duplicate"], ["DELETE", ""]] as const) {
      const res = await request(method, "/lgpo_missing" + suffix, method === "PUT" ? draft() : undefined);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "This product offer doesn't exist." });
    }
    for (const [method, suffix] of [["POST", ""], ["PUT", "/lgpo_missing"]]) {
      const res = await admin.request(api + suffix, { method, body: "{", headers: { "Content-Type": "application/json" } }, bindings);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Send the product offer as valid JSON." });
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    }
  });

  it("creates and replaces catalogs larger than 80 entries in one write batch per request", async () => {
    const batch = vi.spyOn(bindings.DB, "batch");
    const input = draft();
    input.products = Array.from({ length: 165 }, (_, i) => ({ ...input.products[2]!, key: "p_" + i }));
    input.price_lists = input.products.map((p, i) => ({
      key: "list_" + i, name: "Prices " + i, kind: "code",
      items: [{ product: p.key!, price_cents: i, provider_ref: "" }],
    }));
    input.codes.items = input.price_lists.map((l, i) => ({ code: "CODE" + i, kind: "discount", list: l.key }));
    const saved = await create(input);
    expect(batch).toHaveBeenCalledTimes(1);
    const reduced = await save({ ...saved, products: saved.products.slice(82), price_lists: saved.price_lists.slice(82),
      codes: { from_link: true, items: saved.codes.items.slice(82) } });
    expect(batch).toHaveBeenCalledTimes(2);
    expect(reduced.products).toHaveLength(83);
    expect(await read(saved)).toStrictEqual({ ...reduced, split: [] }); // contract C8, L10-20
  });

  it("rolls the whole save back if the final code insert fails", async () => {
    const saved = await create();
    db.prepare(`CREATE TRIGGER fail_code_insert BEFORE INSERT ON leadgen_dyn_codes
      WHEN NEW.code = 'FAIL' BEGIN SELECT RAISE(ABORT, 'test code insert failure'); END`).run();
    // Hono reports the injected SQLite failure to stderr.
    vi.spyOn(console, "error").mockImplementation(() => {});
    const edit = {
      ...saved, name: "Interrupted edit", products: saved.products.slice(0, 2), price_lists: [],
      codes: { from_link: false, items: [{ code: "FAIL", kind: "discount" }] },
    };
    const res = await request("PUT", "/" + saved.id, edit);
    expect(res.status).toBe(500);
    expect(await read(saved)).toStrictEqual({ ...saved, split: [] }); // contract C8, L10-20
  });
});
