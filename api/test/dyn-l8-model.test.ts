import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { OFFER_EDITOR_SCRIPT } from "../src/admin/leadgen/dynamic/l8/ui-offer-script";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import {
  DEFAULT_OFFER_SETTINGS, keyFromName, PRODUCT_OFFER_KEY_SLOTS, productOfferKeyName,
  PURCHASE_FACTS, validateOfferDoc, type OfferDoc,
} from "../src/public/leadgen/dynamic/l8/model";
import { readPaymentOffer } from "../src/public/leadgen/dynamic/l8/payment-offer";
import { createProductOffer, loadProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

function migration(filename: string, keys: Record<string, string[]>) {
  const sql = readFileSync(new URL("../migrations/" + filename, import.meta.url), "utf8");
  return { filename, keys, sql };
}

const migrations = [
  migration("0088_dynfunnel_l8_product_offers.sql", {
    leadgen_dyn_product_offers: ["id"],
    leadgen_dyn_products: ["id"],
    leadgen_dyn_price_lists: ["id"],
    leadgen_dyn_price_list_items: ["price_list_id", "product_id"],
    leadgen_dyn_codes: ["product_offer_id", "code"],
  }),
  migration("0089_dynfunnel_l8_auction_members.sql", {
    leadgen_dyn_auction_members: ["auction_id", "product_offer_id"],
    leadgen_dyn_auction_member_rules: ["id"],
  }),
];

function openDb(prefix?: string) {
  const db = createDb(prefix) as SqliteDb & { exec(sql: string): void };
  onTestFinished(() => db.close());
  db.exec("PRAGMA foreign_keys = ON");
  expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
  return db;
}

function addProductOffer(db: SqliteDb) {
  return db.prepare(`
    INSERT INTO leadgen_dyn_product_offers (public_id, name, provider)
    VALUES (?, ?, ?)
  `).run("lgpo_demo", "Walking plans", "stripe").lastInsertRowid!;
}

describe("product offer and auction migrations", () => {
  it.each(migrations)("$filename only creates its catalog tables and indexes", ({ sql, keys }) => {
    expect(sql).toMatch(/\bD7\b/);
    expect(sql).toMatch(/\bD16\b/);
    expect(sql).not.toMatch(/\b(?:DROP|RENAME|ALTER|CASCADE)\b/i);
    const names = Array.from(sql.matchAll(/\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/gi), m => m[1]);
    expect(names.sort()).toEqual(Object.keys(keys).sort());
  });

  it("builds seven primary keys and indexes each offer or auction lookup in a fully migrated database", () => {
    const db = openDb();
    const primaryKey = db.prepare("SELECT name FROM pragma_table_info(?) WHERE pk > 0 ORDER BY pk");
    for (const { keys } of migrations) {
      for (const [table, columns] of Object.entries(keys)) {
        expect(primaryKey.all(table), table).toEqual(columns.map(name => ({ name })));
        if (columns[0] === "id") {
          const definition = db.prepare("SELECT sql FROM sqlite_schema WHERE name = ?").get(table);
          expect(definition).toEqual({ sql: expect.stringMatching(/\bAUTOINCREMENT\b/i) });
        }
      }
    }
    const indexed = db.prepare(`
      SELECT 1 FROM pragma_index_list(?) AS idx JOIN pragma_index_info(idx.name) AS col
      WHERE col.seqno = 0 AND col.name = ? LIMIT 1
    `);
    for (const [table, column] of [
      ["leadgen_dyn_products", "product_offer_id"], ["leadgen_dyn_price_lists", "product_offer_id"],
      ["leadgen_dyn_auction_members", "auction_id"], ["leadgen_dyn_auction_member_rules", "auction_id"],
    ]) {
      expect(indexed.get(table, column), table).toBeDefined();
    }
    for (const table of ["leadgen_dyn_auction_members", "leadgen_dyn_auction_member_rules"]) {
      const links = db.prepare('SELECT "from", "table", "to" FROM pragma_foreign_key_list(?)').all(table);
      expect(links, table).toEqual([{ from: "product_offer_id", table: "leadgen_dyn_product_offers", to: "id" }]);
    }
  });

  it("preserves seeded offers and auctions on upgrade and permits the existing hard-delete route", async () => {
    const db = openDb("0087");
    const publicId = mintPublicId("auction");
    const auctionId = db.prepare(`
      INSERT INTO leadgen_auctions (public_id, auction_name, auction_type) VALUES (?, ?, ?)
    `).run(publicId, "Walking auction", "dynamic").lastInsertRowid!;
    db.prepare(`
      INSERT INTO leadgen_offers (public_id, offer_name, activity, vertical, conversion_tracking_method, offer_type)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run("lgo_walking", "Walking quote", "quote_funnel", "life", "s2s_postback", "cpc");
    const counts = db.prepare(`
      SELECT (SELECT count(*) FROM leadgen_auctions) AS auctions, (SELECT count(*) FROM leadgen_offers) AS offers
    `);
    const before = counts.get() as { auctions: number; offers: number };
    expect(before.auctions).toBeGreaterThan(0);
    expect(before.offers).toBeGreaterThan(0);
    for (const { sql } of migrations) db.exec(sql);
    expect(counts.get()).toEqual(before);

    const offerId = addProductOffer(db);
    db.prepare("INSERT INTO leadgen_dyn_auction_members (auction_id, product_offer_id, share) VALUES (?, ?, ?)")
      .run(auctionId, offerId, 62.5);
    db.prepare(`
      INSERT INTO leadgen_dyn_auction_member_rules (public_id, auction_id, product_offer_id, action, conditions_json)
      VALUES (?, ?, ?, ?, ?)
    `).run("lgmr_walking", auctionId, offerId, "include_only", "[]");
    expect(counts.get()).toEqual(before);
    const response = await call(db, "DELETE", `/api/admin/leadgen/auctions/${publicId}?mode=hard`);
    expect(response).toMatchObject({ status: 200, json: { deleted: "hard" } });
    expect(db.prepare("SELECT id FROM leadgen_auctions WHERE id = ?").get(auctionId)).toBeUndefined();
  });

  it("enforces catalog kinds, modes, unique codes and membership constraints in SQLite", () => {
    const db = openDb();
    const offerId = addProductOffer(db);
    const productId = db.prepare(`
      INSERT INTO leadgen_dyn_products (public_id, product_offer_id, key, name, kind, regular_cents, interval_unit, interval_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run("lgpi_demo", offerId, "walk", "Walking club", "subscription", 1999, "week", 4).lastInsertRowid!;
    const listId = db.prepare(`
      INSERT INTO leadgen_dyn_price_lists (public_id, product_offer_id, key, name, kind) VALUES (?, ?, ?, ?, ?)
    `).run("lgpr_demo", offerId, "club", "Club price", "code").lastInsertRowid!;
    const code = db.prepare("INSERT INTO leadgen_dyn_codes (product_offer_id, code, kind, price_list_id) VALUES (?, ?, ?, ?)");
    code.run(offerId, "WALK", "discount", listId);
    expect(() => code.run(offerId, "walk", "referral", listId)).toThrow(/UNIQUE constraint failed/i);
    expect(() => code.run(offerId, "BONUS", "other", listId)).toThrow(/CHECK constraint failed/i);

    const checks = [
      { sql: "UPDATE leadgen_dyn_product_offers SET provider = ? WHERE id = ?", id: offerId },
      { sql: "UPDATE leadgen_dyn_product_offers SET mode = ? WHERE id = ?", id: offerId },
      { sql: "UPDATE leadgen_dyn_product_offers SET status = ? WHERE id = ?", id: offerId },
      { sql: "UPDATE leadgen_dyn_products SET kind = ? WHERE id = ?", id: productId },
      { sql: "UPDATE leadgen_dyn_products SET interval_unit = ? WHERE id = ?", id: productId },
      { sql: "UPDATE leadgen_dyn_price_lists SET kind = ? WHERE id = ?", id: listId },
    ];
    for (const { sql, id } of checks) {
      expect(() => db.prepare(sql).run("other", id), sql).toThrow(/CHECK constraint failed/i);
    }
    const member = db.prepare("INSERT INTO leadgen_dyn_auction_members (auction_id, product_offer_id, share) VALUES (?, ?, ?)");
    member.run(1, offerId, 0);
    member.run(2, offerId, 100);
    for (const share of [-0.01, 100.01]) {
      expect(() => member.run(3, offerId, share)).toThrow(/CHECK constraint failed/i);
    }
    expect(() => member.run(1, offerId, 75)).toThrow(/UNIQUE constraint failed/i);
    expect(() => member.run(3, -1, 50)).toThrow(/FOREIGN KEY constraint failed/i);
    const rule = db.prepare(`
      INSERT INTO leadgen_dyn_auction_member_rules (public_id, auction_id, product_offer_id, action, conditions_json)
      VALUES (?, ?, ?, ?, ?)
    `);
    expect(() => rule.run("lgmr_demo", 1, offerId, "other", "[]")).toThrow(/CHECK constraint failed/i);
    expect(() => rule.run("lgmr_demo", 1, -1, "exclude", "[]")).toThrow(/FOREIGN KEY constraint failed/i);
  });
});

function walkOffer(renewalKey = "new_2", codeListKey = "new_3"): OfferDoc {
  return {
    name: "Walking club", provider: "stripe", mode: "test", status: "active",
    products: [
      {
        key: "week", id: "lgpi_week", name: "One week", kind: "subscription", addon: false, regular_cents: 1999,
        first_cents: 999, interval: { unit: "week", count: 1 }, renews_into: renewalKey, trial_days: 3,
        provider_ref: "demo-week", labels: [],
      }, {
        key: renewalKey, name: "Four weeks", kind: "subscription", addon: false, regular_cents: 3999,
        interval: { unit: "week", count: 4 }, renews_into: renewalKey, provider_ref: "demo-renewal", labels: [],
      }, {
        name: "Walking guide", kind: "one_time", addon: true, regular_cents: 1499,
        interval: { unit: "once", count: 1 }, provider_ref: "", labels: [{ name: "edition", text: "walking" }],
      },
    ],
    price_lists: [
      {
        key: "sale", id: "lgpr_sale", name: "Winter sale", kind: "sale", label: "SAVE {%}",
        starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-12-08T00:00:00Z",
        items: [{ product: "week", price_cents: 779, provider_ref: "demo-sale" }],
      }, {
        key: codeListKey, name: "Club prices", kind: "code",
        items: [{ product: renewalKey, price_cents: 2399, provider_ref: "demo-club" }],
      }, {
        name: "Exit discount", kind: "extra", items: [],
      },
    ],
    codes: { from_link: true, items: [{ code: "WALK20", kind: "discount", list: codeListKey }, { code: "CLUB", kind: "referral" }] },
    settings: {
      wallets: { apple_pay: true, google_pay: false },
      currency: { code: "USD", show: "visitor", rates: [{ country: "JP", currency: "JPY", rate: 155, decimals: 0 }] },
      labels: [
        { name: "origin", source: { text: "movetogether-payment" }, on: ["customer", "subscription"] },
        { name: "variant", source: { fact: "ab_variant" }, on: ["payment"] },
      ],
      ltv: { enabled: true, url: "https://forecast.example.test/segments", cache_seconds: 480, timeout_ms: 1250 },
    },
  };
}

// Set one wire field to deliberately invalid input without weakening the valid fixture's types.
function setField(doc: OfferDoc, path: string, value: unknown): void {
  const keys = path.replace(/\[(\d+)\]/g, ".$1").split(".");
  const field = keys.pop()!;
  let parent = doc as unknown as Record<string, unknown>;
  for (const key of keys) parent = parent[key] as Record<string, unknown>;
  parent[field] = value;
}

function expectIssues(input: unknown, paths: string[]) {
  const { doc, issues } = validateOfferDoc(input);
  expect(doc).toBeUndefined();
  expect(issues.map(issue => issue.path).sort()).toEqual([...paths].sort());
  for (const issue of issues) {
    expect(issue.code).toEqual(expect.any(String));
    expect(issue.code.trim().length).toBeGreaterThan(0);
    expect(issue.message).toMatch(/[a-z]+ [a-z]+/i);
    expect(issue.message).not.toMatch(/\b[a-z]+(?:_[a-z0-9]+)+\b/i);
  }
}

describe("product offer documents", () => {
  it("hands the payment step yen in whole yen", async () => {
    const bindings = env(openDb());
    const doc = walkOffer();
    doc.settings.currency = { code: "JPY", show: "offer", rates: [] };
    doc.products[0]!.regular_cents = 278800;
    const saved = await createProductOffer(bindings.DB, doc);
    expect((await readPaymentOffer(bindings.DB, bindings, saved.id!))!.products[0]!.regular_cents).toBe(2788);
  });

  it("refuses a PayPro offer in a currency PayPro does not charge", () => {
    const offer = (provider: "paypro" | "stripe", code: string) => {
      const doc = walkOffer();
      return { ...doc, provider, settings: { ...doc.settings, promo_from_link: undefined, currency: { ...doc.settings.currency, code, show: "offer", rates: [] } } };
    };
    expectIssues(offer("paypro", "XAF"), ["settings.currency.code"]);
    expect(validateOfferDoc(offer("paypro", "XAF")).issues[0]!.message).toBe("PayPro doesn't charge in XAF. Choose another currency.");
    expect(validateOfferDoc(offer("paypro", "EUR")).issues).toEqual([]);
    expect(validateOfferDoc(offer("stripe", "XAF")).issues).toEqual([]);
  });

  it("F6 saves, reopens and clears PayPro test user IDs through the offer editor", async () => {
    const bindings = env(openDb());
    const offer = await createProductOffer(bindings.DB, { ...walkOffer(), provider: "paypro" });
    const id = offer.id!;
    const editor = async () => {
      const response = await admin.request("/admin/leadgen/dyn/l8/offers/" + id, {}, bindings);
      expect(response.status).toBe(200);
      const document = miniDocument(await response.text());
      const form = document.getElementById("l8-offer")!;
      const input = form.querySelector('[name="test_user_ids"]');
      expect(input?.closest("label")?.querySelector(".form-label")?.textContent).toBe("Test user IDs (PayPro test mode)");
      const fetch = (url: string, init: RequestInit & { credentials: string }) => admin.request(url, init, bindings);
      runInNewContext(OFFER_EDITOR_SCRIPT, { document, fetch, window: { addEventListener: vi.fn() } });
      return { input: input!, save: async () => {
        form.fire("submit");
        await vi.waitFor(() => expect(document.getElementById("l8-offer-status")!.textContent).toBe("Saved"));
      } };
    };
    const first = await editor();
    expect(first.input.value).toBe("");
    first.input.value = "buyer_1, , Buyer-2 ";
    await first.save();
    const stored = { payment_settings: { test_user_ids: ["buyer_1", "Buyer-2"] } };
    expect(await loadProductOffer(bindings.DB, id)).toMatchObject(stored);
    expect(await readPaymentOffer(bindings.DB, bindings, id)).toMatchObject(stored);
    const second = await editor();
    expect(second.input.value).toBe("buyer_1, Buyer-2");
    second.input.value = "";
    await second.save();
    expect((await readPaymentOffer(bindings.DB, bindings, id))?.payment_settings).not.toHaveProperty("test_user_ids");
  });

  it("F6 rejects malformed PayPro test user ID lists at the offer settings boundary", () => {
    const doc = walkOffer();
    expectIssues({ ...doc, payment_settings: { test_user_ids: "buyer" } }, ["payment_settings.test_user_ids"]);
    expectIssues({ ...doc, payment_settings: { test_user_ids: ["buyer", 5] } }, ["payment_settings.test_user_ids[1]"]);
  });

  it("accepts a walk-like offer with temporary and saved keys, a self-renewal, and keyless new rows", () => {
    const doc = walkOffer();
    expect(validateOfferDoc(doc)).toEqual({ doc, issues: [] });
    doc.products[1]!.id = "lgpi_month";
    doc.products[1]!.key = "month";
    doc.products[0]!.renews_into = "month";
    doc.products[1]!.renews_into = "month";
    doc.price_lists[1]!.items[0]!.product = "month";
    doc.price_lists[1]!.key = "club";
    doc.codes.items[0]!.list = "club";
    doc.id = "lgpo_existing";
    doc.provider = "paypro";
    doc.mode = "live";
    doc.status = "archived";
    expect(validateOfferDoc(doc)).toEqual({ doc, issues: [] });
  });

  it.each([
    ["monthly", "month", 1, undefined],
    ["two weeks", "week", 2, "new_2"],
    ["eight weeks", "week", 8, undefined],
    ["one week without renewal", "week", 1, undefined],
    ["twelve weeks without renewal", "week", 12, undefined],
    ["one week renewing into itself", "week", 1, "week"],
    ["four weeks renewing into a different four-week product", "week", 4, "new_2"],
    ["twelve weeks renewing into a one-time product", "week", 12, "guide"],
  ] as const)("M2 rejects %s at save time", (_name, unit, count, renewal) => {
    const doc = walkOffer();
    doc.products[2]!.key = "guide";
    doc.products[2]!.addon = false;
    Object.assign(doc.products[0]!, { interval: { unit, count }, renews_into: renewal });
    expect(validateOfferDoc(doc)).toEqual({ issues: [{
      path: expect.stringMatching(/^products\[0\]\.(?:interval|renews_into)$/), code: "invalid_value",
      message: "Payments support 4 weeks, 1 week then 4 weeks, or 12 weeks then 4 weeks. Change the billing interval or what it renews into.",
    }, {
      path: "products[2].kind", code: "invalid_value",
      message: "Payments support one-time products only as add-ons. Turn on Add-on or choose a subscription.",
    }] });
  });

  it("M2 checks the renewal product's billing interval and add-on flag", () => {
    const doc = walkOffer();
    const renewal = doc.products[1]!;
    renewal.interval = { unit: "month", count: 1 };
    expectIssues(doc, ["products[0].renews_into", "products[1].interval"]);
    renewal.interval = { unit: "week", count: 4 };
    renewal.addon = true;
    expectIssues(doc, ["products[0].renews_into"]);
  });

  it("M2 rejects a Stripe plan type that the payment step cannot confirm for the selected interval", () => {
    const doc = walkOffer();
    doc.products[0]!.plan_type_label = "12_week";
    doc.products[1]!.plan_type_label = "custom";
    expectIssues(doc, ["products[0].plan_type_label", "products[1].plan_type_label"]);
  });

  it("M2 requires a distinct four-week plan when both products use the same app account plan ID", () => {
    const doc = walkOffer();
    doc.payment_settings = { plan_source: "app_account", identity: "app_account" };
    doc.products[0]!.app_plan_id = doc.products[1]!.app_plan_id = "same-plan";
    expectIssues(doc, ["products[0].renews_into"]);
  });

  it("uses distinct offer products for renewal when both optional App plan IDs are whitespace", () => {
    const doc = walkOffer();
    doc.products[0]!.app_plan_id = doc.products[1]!.app_plan_id = " \t ";
    expect(validateOfferDoc(doc)).toEqual({ doc, issues: [] });
  });

  it.each(["offer", "app_account"] as const)("requires an App plan ID for every App account subscription with %s pricing", plan_source => {
    const doc = walkOffer();
    doc.payment_settings = { plan_source, identity: "app_account" };
    doc.products[1]!.app_plan_id = "";
    doc.products.push({ ...doc.products[2]!, kind: "subscription", addon: true,
      interval: { unit: "week", count: 4 }, app_plan_id: "   " });

    expect(validateOfferDoc(doc)).toEqual({ issues: [0, 1, 3].map(index => ({
      path: `products[${index}].app_plan_id`, code: "invalid_value",
      message: "With App account buyers, every plan needs its App plan ID.",
    })) });
    for (const index of [0, 1, 3]) doc.products[index]!.app_plan_id = "plan-" + index;
    expect(validateOfferDoc(doc)).toEqual({ doc, issues: [] });
  });

  it.each([1, 12])("M2 accepts %i weeks into four weeks alongside monthly and one-time add-ons", count => {
    const doc = walkOffer();
    doc.products[0]!.interval.count = count;
    doc.products[0]!.plan_type_label = count === 1 ? "1_week_trial" : "12_week";
    delete doc.products[1]!.renews_into;
    doc.products.push({ ...doc.products[2]!, kind: "subscription", addon: true, interval: { unit: "month", count: 1 } });
    expect(validateOfferDoc(doc)).toEqual({ doc, issues: [] });
  });

  it("G5 keeps PayPal and the choice layout off by default and accepts them only as picked values", async () => {
    expect(DEFAULT_OFFER_SETTINGS.wallets).toEqual({ apple_pay: false, google_pay: false });
    const plain = validateOfferDoc(walkOffer());
    expect(plain.issues).toEqual([]);
    expect(Object.keys(plain.doc!.settings.wallets)).toEqual(["apple_pay", "google_pay"]);
    const doc = walkOffer();
    doc.settings.wallets = { apple_pay: false, google_pay: false, paypal: true, layout: "choice" };
    expect(validateOfferDoc(doc)).toEqual({ doc, issues: [] });
    expectIssues({ ...doc, settings: { ...doc.settings, wallets: { ...doc.settings.wallets, layout: "stacked" } } },
      ["settings.wallets.layout"]);
    expectIssues({ ...doc, settings: { ...doc.settings, wallets: { ...doc.settings.wallets, paypal: "yes" } } },
      ["settings.wallets.paypal"]);
    // The payment step reads the tick from the stored offer unchanged.
    const bindings = env(openDb());
    const offer = await createProductOffer(bindings.DB, doc);
    expect((await readPaymentOffer(bindings.DB, bindings, offer.id!))?.wallets)
      .toEqual({ apple_pay: false, google_pay: false, paypal: true, layout: "choice" });
  });

  it("provides valid default settings with USD as the offer currency", () => {
    expect(DEFAULT_OFFER_SETTINGS.currency.code).toBe("USD");
    const { doc, issues } = validateOfferDoc({ ...walkOffer(), settings: DEFAULT_OFFER_SETTINGS });
    expect(issues).toEqual([]);
    expect(doc?.settings).toEqual(DEFAULT_OFFER_SETTINGS);
  });

  it("requires a rate of 1 for the offer's own currency at the submitted row", () => {
    const doc = walkOffer();
    const { currency } = doc.settings;
    currency.code = "CAD";
    const own = { country: "CA", currency: "CAD", rate: 1, decimals: 3 };
    currency.rates.push(own);
    expect(validateOfferDoc(doc)).toStrictEqual({ doc, issues: [] });

    const issue = {
      path: "settings.currency.rates[1].rate", code: "invalid_value",
      message: "A rate for the offer's own currency is always 1.",
    };
    for (const rate of [1.5, 0]) {
      own.rate = rate;
      expect(validateOfferDoc(doc)).toStrictEqual({ issues: [issue] });
    }
    currency.rates[0]!.country = "";
    expect(validateOfferDoc(doc).issues).toContainEqual(issue);
  });

  it("preserves temporary UUID keys and their renewal, price and code references", () => {
    const doc = walkOffer("new_b2d21285-90a6-4d1d-a696-c9e31cfc7dfa", "new_f4768992-edb6-46d5-9839-c188f4006216");
    expect(validateOfferDoc(doc)).toEqual({ doc, issues: [] });
  });

  it.each([
    { count: 1, decimals: 0, cache: 0, timeout: 100, nameSize: 1, labelSize: 1 },
    { count: 52, decimals: 4, cache: 3600, timeout: 10000, nameSize: 80, labelSize: 64 },
  ])("accepts count $count, decimal places $decimals and forecast bounds of $cache s / $timeout ms", bound => {
    const doc = walkOffer();
    doc.name = "A".repeat(bound.nameSize);
    Object.assign(doc.products[0]!, { regular_cents: 0, first_cents: 0, trial_days: 0 });
    Object.assign(doc.products[2]!, { kind: "subscription", interval: { unit: "week", count: bound.count } });
    doc.price_lists[0]!.items[0]!.price_cents = 0;
    Object.assign(doc.settings.currency.rates[0]!, { decimals: bound.decimals, rate: 0.125 });
    doc.settings.labels[0]!.name = "A".repeat(bound.labelSize);
    Object.assign(doc.settings.ltv, { cache_seconds: bound.cache, timeout_ms: bound.timeout });
    expect(validateOfferDoc(doc)).toEqual({ doc, issues: [] });
  });

  it("allows independent sale dates, a disabled forecast without an address, and valid label punctuation", () => {
    const doc = walkOffer();
    doc.settings.ltv.enabled = false;
    delete doc.settings.ltv.url;
    doc.settings.labels[0]!.name = "Buyer.tag_v2-A";
    delete doc.price_lists[0]!.starts_at;
    expect(validateOfferDoc(doc)).toEqual({ doc, issues: [] });
    delete doc.price_lists[0]!.ends_at;
    doc.price_lists[0]!.starts_at = "2026-12-09T12:00:00Z";
    expect(validateOfferDoc(doc)).toEqual({ doc, issues: [] });
  });

  it("strips dates from extra and code lists and preserves the sale window", () => {
    const expected = walkOffer();
    const input = structuredClone(expected);
    for (const list of input.price_lists.filter(list => list.kind !== "sale")) {
      list.starts_at = "2026-12-01";
      list.ends_at = "2026-12-08";
    }
    expect(validateOfferDoc(input)).toStrictEqual({ doc: expected, issues: [] });

    input.price_lists[1]!.ends_at = "obsolete date";
    expect(validateOfferDoc(input)).toStrictEqual({ doc: expected, issues: [] });
  });

  it("orders UTC sale times within a millisecond and rejects equal instants", () => {
    const doc = walkOffer();
    const sale = doc.price_lists[0]!;
    const second = "2026-12-01T12:00:00.";
    sale.starts_at = second + "0001Z";
    sale.ends_at = second + "0002Z";
    expect(validateOfferDoc(doc)).toEqual({ doc, issues: [] });
    sale.starts_at = second + "0002Z";
    for (const end of ["0001Z", "00020Z"]) {
      sale.ends_at = second + end;
      expectIssues(doc, ["price_lists[0].ends_at"]);
    }
  });

  it.each([{ input: null }, { input: 8 }, { input: "offer" }, { input: [] }])("reports malformed root input $input", ({ input }) => {
    const { doc, issues } = validateOfferDoc(input);
    expect(doc).toBeUndefined();
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toMatch(/[a-z]+ [a-z]+/i);
  });

  it("requires at least one product", () => {
    expectIssues({ ...walkOffer(), products: [], price_lists: [], codes: { from_link: false, items: [] } }, ["products"]);
  });

  it.each([
    { path: "products[2].key", duplicate: "week" },
    { path: "products[1].id", duplicate: "lgpi_week" },
    { path: "price_lists[2].key", duplicate: "sale" },
    { path: "price_lists[1].id", duplicate: "lgpr_sale" },
    { path: "codes.items[1].code", duplicate: "wAlK20" },
  ])("reports the repeated value at $path", ({ path, duplicate }) => {
    const doc = walkOffer();
    setField(doc, path, duplicate);
    expectIssues(doc, [path]);
  });

  it.each(["code", "extra"])("reports only the duplicate list key when the %s list comes first", first => {
    const doc = walkOffer();
    const code = doc.price_lists[1]!;
    const extra = doc.price_lists[2]!;
    extra.key = code.key;
    doc.price_lists = first === "code" ? [code, extra] : [extra, code];
    expectIssues(doc, ["price_lists[1].key"]);
  });

  it("permits a product in different price lists and flags its second price within a single list", () => {
    const doc = walkOffer();
    const saleItem = doc.price_lists[0]!.items[0]!;
    const extra = doc.price_lists[2]!;
    extra.items.push({ ...saleItem, price_cents: 599 });
    expect(validateOfferDoc(doc)).toEqual({ doc, issues: [] });
    extra.items.push({ ...saleItem, price_cents: 649 });
    expectIssues(doc, ["price_lists[2].items[1].product"]);
  });

  const invalidFields: [string, unknown][] = [
    ["name", ""], ["name", "A".repeat(81)],
    ["provider", "unknown"], ["mode", "preview"], ["status", "paused"],
    ["products[0].name", ""], ["products[0].kind", "addon"], ["products[0].addon", "yes"],
    ["products[0].regular_cents", -1], ["products[0].first_cents", 0.5],
    ["products[0].interval.unit", "day"], ["products[0].interval.count", 0],
    ["products[0].interval.count", 53], ["products[2].interval.count", 2],
    ["products[0].renews_into", "missing"], ["products[2].labels[0].name", "bad name"],
    ["price_lists[0].items[0].product", "missing"], ["price_lists[0].items[0].price_cents", 0.5],
    ["price_lists[0].items[0].price_cents", -1], ["price_lists[0].starts_at", "never"],
    ["price_lists[0].ends_at", "2026-12-01T00:00:00Z"], ["price_lists[0].ends_at", "2026-11-30T00:00:00Z"],
    ["codes.items[0].code", "WALK\0CLUB"], ["codes.items[0].kind", "other"],
    ["codes.items[0].list", "missing"], ["codes.items[0].list", "sale"],
    ["settings.wallets", null], ["settings.labels[0]", []], ["settings.labels[0].name", ""],
    ["settings.labels[0].name", "A".repeat(65)], ["settings.labels[0].name", "bad label"],
    ["settings.labels[0].source", { text: "both", fact: "fbp" }], ["settings.labels[1].source.fact", "unknown"],
    ["settings.labels[0].on", []],
    ["settings.currency.code", "usd"], ["settings.currency.show", "other"],
    ["settings.currency.rates[0].country", "JPN"], ["settings.currency.rates[0].country", "jp"],
    ["settings.currency.rates[0].currency", "jpy"], ["settings.currency.rates[0].rate", 0],
    ["settings.currency.rates[0].rate", -1], ["settings.currency.rates[0].decimals", -1],
    ["settings.currency.rates[0].decimals", 5], ["settings.currency.rates[0].decimals", 1.5],
    ["settings.ltv.url", "http://forecast.example.test"], ["settings.ltv.url", undefined],
    ["settings.ltv.cache_seconds", -1], ["settings.ltv.cache_seconds", 3601],
    ["settings.ltv.timeout_ms", 99], ["settings.ltv.timeout_ms", 10001],
  ];
  it.each(invalidFields)("reports a single operator-facing issue for %s = %j", (path, invalid) => {
    const doc = walkOffer();
    setField(doc, path, invalid);
    expectIssues(doc, [path]);
  });

  it("reports independent bad fields together, once per field", () => {
    const doc = walkOffer();
    const invalid: [string, unknown][] = [
      ["products[0].regular_cents", -100], ["price_lists[0].items[0].product", "missing"],
      ["codes.items[0].list", "sale"], ["settings.labels[1].source.fact", "unknown"],
      ["settings.ltv.timeout_ms", 0],
    ];
    for (const [path, value] of invalid) setField(doc, path, value);
    expectIssues(doc, invalid.map(([path]) => path));
  });
});

describe("shared offer lookups", () => {
  it("builds unique keys from names, including empty slugs and collisions at the length limit", () => {
    const taken = new Set<string>();
    expect(keyFromName("  Walking CLUB!  ", taken)).toBe("walking_club");
    expect(keyFromName("Walking club", taken)).toBe("walking_club_2");
    expect(keyFromName("Walking club", taken)).toBe("walking_club_3");
    expect(keyFromName("?!", taken)).toBe("item");
    expect(keyFromName("", taken)).toBe("item_2");
    const long = "a".repeat(50);
    expect(keyFromName(long, taken)).toBe("a".repeat(40));
    expect(keyFromName(long, taken)).toBe("a".repeat(38) + "_2");
  });

  it("exposes every supported purchase fact with an operator label and accepts it as a source", () => {
    const ids = [
      "attempt_id", "account_user_id", "site_host", "ab_variant", "utm_source", "utm_medium", "utm_campaign",
      "utm_content", "utm_term", "fbp", "fbc", "ttclid", "tiktok_event_id", "pinterest_event_id", "card_funding",
      "is_first_time", "first_charge", "regular_price", "applied_coupon_id", "terms_accepted_at", "signup_ip", "visitor_id",
    ];
    expect(PURCHASE_FACTS.map(fact => fact.id).sort()).toEqual(ids.sort());
    expect(PURCHASE_FACTS).toContainEqual({ id: "ab_variant", label: "A/B version name" });
    expect(PURCHASE_FACTS).toContainEqual({ id: "fbc", label: "Facebook click id" });
    for (const { label } of PURCHASE_FACTS) {
      expect(label).toMatch(/[a-z]/i);
      expect(label).not.toContain("_");
    }
    const doc = walkOffer();
    doc.settings.labels = PURCHASE_FACTS.map(({ id }) => ({ name: id, source: { fact: id }, on: ["payment"] }));
    expect(validateOfferDoc(doc)).toEqual({ doc, issues: [] });
  });

  it("provides three slots per provider under the five vault names used by checkout", () => {
    expect(PRODUCT_OFFER_KEY_SLOTS).toEqual({
      stripe: [
        { slot: "secret_key", label: "Stripe secret key" },
        { slot: "publishable_key", label: "Stripe publishable key" },
        { slot: "app_internal_key", label: "App internal key" },
      ],
      paypro: [
        { slot: "secret_key", label: "PayPro secret key" },
        { slot: "signing_key", label: "PayPro checkout signing key" },
        { slot: "app_internal_key", label: "App internal key" },
      ],
    });
    const expected = {
      stripe: ["stripe_secret_key", "stripe_publishable_key", "app_internal_key"],
      paypro: ["paypro_secret_key", "paypro_signing_key", "app_internal_key"],
    };
    for (const provider of ["stripe", "paypro"] as const) {
      const names = PRODUCT_OFFER_KEY_SLOTS[provider].map(({ slot }) => productOfferKeyName(provider, slot));
      expect(names).toEqual(expected[provider]);
      for (const name of names) expect(name).toMatch(/^[a-z][a-z0-9_]{1,47}$/);
    }
  });
});
