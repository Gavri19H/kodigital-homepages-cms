import { readFileSync } from "node:fs";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import {
  DEFAULT_OFFER_SETTINGS, validateOfferDoc, type OfferDoc, type OfferLabel, type OfferProduct,
} from "../src/public/leadgen/dynamic/l8/model";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import {
  __resetDynamicRegistryForTests, dynProductOfferReader, registerDynamicLanes, type DynPaymentOffer,
} from "../src/public/leadgen/dynamic/registry";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const plans = [
  { name: "Join one week", key: "join_one_week", cents: 799, weeks: 1, payment: { app_plan_id: "plan-1", plan_type_label: "1_week_trial" } },
  { name: "Join four weeks", key: "join_four_weeks", cents: 2499, weeks: 4, payment: { app_plan_id: "plan-2", plan_type_label: "4_week" } },
  { name: "Weekly coaching", key: "weekly_coaching", cents: 999, weeks: 1, payment: { app_plan_id: "plan-3", addon_route: "special", paypro_variant: "bundle" } },
  { name: "Sleep reset", key: "sleep_reset", cents: 499, weeks: null, payment: { app_plan_id: "plan-4", addon_route: "feature_unlock", paypro_variant: "sleep" } },
] as const;

function seedDraft(provider: OfferDoc["provider"]): OfferDoc {
  const labels: [string, string, OfferLabel["on"]][] = [
    ["origin", "movetogether-payment", ["customer", "subscription"]],
    ["funnel_source", "joinv4", ["customer", "subscription", "payment"]],
    ["appPlatform", "web_funnel", ["customer"]], ["termsVersion", "test-terms", ["customer"]],
    ["tiktok_event_id", "fixture-tiktok", ["subscription"]], ["pinterest_event_id", "fixture-pinterest", ["subscription"]],
  ];
  const products = plans.map((plan, index): OfferProduct => ({
    key: "new_" + (index + 1), name: plan.name, kind: plan.weeks === null ? "one_time" : "subscription",
    addon: "addon_route" in plan.payment, regular_cents: plan.cents,
    interval: { unit: plan.weeks === null ? "once" : "week", count: plan.weeks ?? 1 },
    provider_ref: provider === "stripe" ? "price_" + plan.key : String(99000001 + index),
    labels: [], ...plan.payment,
  }));
  products[0]!.renews_into = "new_2";
  products[0]!.trial_days = 0;
  products[1]!.first_cents = 1299;
  if (provider === "stripe") products[1]!.intro_provider_ref = "price_intro_four_weeks";
  return {
    name: "Walking membership", provider, mode: "test", status: "active", products,
    price_lists: [{
      key: "new_5", name: "Weekly sale", kind: "sale", label: "Save {%}",
      starts_at: "2026-12-01", ends_at: "2026-12-31", items: [
        { product: "new_4", price_cents: 0, provider_ref: "free_unlock" },
        { product: "new_1", price_cents: 599, provider_ref: provider === "stripe" ? "coupon_weekly" : "WEEKLY" },
      ],
    }, { key: "new_6", name: "Member prices", kind: "extra", items: [] }],
    codes: { from_link: false, items: [] },
    settings: {
      ...DEFAULT_OFFER_SETTINGS, wallets: { apple_pay: true, google_pay: false },
      labels: [
        // funnel_source belongs to the static labels: a new one among the purchase labels is refused (R7-314).
        ...labels.filter(([name]) => name !== "funnel_source").map(([name, text, on]) => ({ name, source: { text }, on })),
        { name: "site_host", source: { fact: "site_host" }, on: ["customer", "subscription", "payment"] },
        { name: "ab_variant", source: { fact: "ab_variant" }, on: ["subscription", "payment"] },
      ],
    },
    payment_settings: {
      plan_source: "app_account", identity: "app_account", app_api_base: "http://app.example.test/api",
      ltv: { enabled: true, url: "http://forecast.example.test/value" }, predicted_value_var: "ready:plan_days",
      ...(provider === "paypro" && {
        paypro: { delivery: "iframe", page_template: "weekly", parent_domain: "club.example.test" },
        fallback_offer_id: "lgpo_stripe_fallback",
      }),
    },
    label_settings: {
      static: Object.fromEntries(labels.map(([name, text]) => [name, text])), ab_variant_var: "ready:ab_variant",
    },
  };
}

let sqlite: SqliteDb;
let bindings: Env;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l8]);
  sqlite = createDb();
  bindings = env(sqlite);
});

afterEach(() => {
  sqlite.close();
  __resetDynamicRegistryForTests();
  vi.restoreAllMocks();
});

async function request(method: string, path: string, status: number, body?: unknown): Promise<OfferDoc> {
  const response = await admin.request("/api/admin/leadgen/dyn/l8/offers" + path, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, bindings);
  expect(response.status).toBe(status);
  return await response.json() as OfferDoc;
}

function read(id: string) {
  const reader = dynProductOfferReader();
  expect(reader?.lane).toBe("l8");
  return reader!.read(bindings.DB, bindings, id);
}

function editorDraft(saved: OfferDoc): OfferDoc {
  const edit = structuredClone(saved);
  delete edit.payment_settings;
  delete edit.label_settings;
  for (const product of edit.products) {
    delete product.app_plan_id;
    delete product.intro_provider_ref;
    delete product.plan_type_label;
    delete product.addon_route;
    delete product.paypro_variant;
  }
  return edit;
}

describe("L8 payment offers", () => {
  it.each(["stripe", "paypro"] as const)("round-trips the %s checkout draft through create, read and duplicate", async provider => {
    const input = seedDraft(provider);
    const saved = await request("POST", "", 201, {
      ...input, products: input.products.map(product => ({ ...product, period: product.interval })),
    });
    const productId = expect.stringMatching(/^lgpi_/);
    expect(saved.products).toStrictEqual(input.products.map((product, index) => ({
      ...product, key: plans[index]!.key, id: productId, ...(index === 0 && { renews_into: plans[1].key }),
    })));
    expect(saved.payment_settings).toStrictEqual(input.payment_settings);
    expect(saved.label_settings).toStrictEqual(input.label_settings);
    expect(saved.settings).toStrictEqual(input.settings);
    expect(await request("GET", "/" + saved.id, 200)).toStrictEqual({ ...saved, split: [] }); // contract C8, L10-20

    const row = await bindings.DB.prepare("SELECT settings_json FROM leadgen_dyn_product_offers WHERE public_id = ?")
      .bind(saved.id).first<{ settings_json: string }>();
    expect(JSON.parse(row!.settings_json)).toStrictEqual({
      ...input.settings, payment_settings: input.payment_settings, label_settings: input.label_settings,
      product_payments: Object.fromEntries(plans.map(plan => [plan.key, {
        ...plan.payment, ...(provider === "stripe" && plan === plans[1] && { intro_provider_ref: "price_intro_four_weeks" }),
      }])),
    });

    const copy = await request("POST", "/" + saved.id + "/duplicate", 201);
    expect(copy).toStrictEqual({
      ...saved, id: expect.stringMatching(/^lgpo_/), name: saved.name + " (copy)",
      products: saved.products.map(product => ({ ...product, id: productId })),
      price_lists: saved.price_lists.map(list => ({ ...list, id: expect.stringMatching(/^lgpr_/) })),
    });
    expect(await request("GET", "/" + copy.id, 200)).toStrictEqual({ ...copy, split: [] }); // contract C8, L10-20
    const copyIds = copy.products.map(product => product.id);
    expect(copyIds.every(id => saved.products.every(product => product.id !== id))).toBe(true);
    const copiedPayment = await read(copy.id!);
    expect(copiedPayment?.products[0]?.renews_into).toBe(copyIds[1]);
    expect(copiedPayment?.price_lists.map(list => list.key)).toStrictEqual(saved.price_lists.map(list => list.key));
    expect(copiedPayment?.price_lists[0]?.items.map(item => item.product_id)).toStrictEqual([copyIds[3], copyIds[0]]);
  });

  it.each(["stripe", "paypro"] as const)("returns exactly the foundation payment record for %s without reading the vault", async provider => {
    const input = seedDraft(provider);
    const saved = await createProductOffer(bindings.DB, {
      ...input, products: input.products.map(product => ({ ...product, period: { unit: "day", count: 99 } })),
    });
    const secret = crypto.randomUUID();
    await vaultPut(bindings.DB, { ...bindings, LEADGEN_CONFIG_SIGNING_KEY: crypto.randomUUID() },
      { kind: "product_offer", id: saved.id! }, provider + "_secret_key", secret);
    const queries = vi.spyOn(bindings.DB, "prepare");
    const record = await read(saved.id!);
    expect(record).not.toBeNull();
    expect(queries.mock.calls.some(([sql]) => sql.includes("leadgen_dyn_vault"))).toBe(false);
    expect(JSON.stringify(record).includes(secret)).toBe(false);

    const expected = {
      id: saved.id!, name: input.name, provider, mode: input.mode,
      currency_display: input.settings.currency.code, wallets: input.settings.wallets,
      label_settings: input.label_settings!.static, ab_variant_var: input.label_settings!.ab_variant_var!,
      payment_settings: input.payment_settings!, purchase_labels: input.settings.labels,
      forecast: { cache_seconds: input.settings.ltv.cache_seconds, timeout_ms: input.settings.ltv.timeout_ms },
      products: plans.map((plan, index) => ({
        id: saved.products[index]!.id!, name: plan.name, ...plan.payment,
        kind: index < 2 ? "subscription" : "addon", regular_cents: plan.cents, provider_ref: input.products[index]!.provider_ref,
        ...(plan.weeks !== null && { period: { unit: "week", count: plan.weeks } }),
        ...(index === 0 && { renews_into: saved.products[1]!.id!, trial_days: 0 }),
        ...(index === 1 && { first_cents: 1299 }),
        ...(index === 1 && provider === "stripe" && { intro_provider_ref: "price_intro_four_weeks" }),
      })),
      price_lists: [{
        id: saved.price_lists[0]!.id!, key: saved.price_lists[0]!.key,
        name: "Weekly sale", sale_label_pattern: "Save {%}", ends_at: "2026-12-31",
        items: [
          { product_id: saved.products[3]!.id!, price_cents: 0, provider_ref: "free_unlock" },
          { product_id: saved.products[0]!.id!, price_cents: 599, provider_ref: provider === "stripe" ? "coupon_weekly" : "WEEKLY" },
        ],
      }, { id: saved.price_lists[1]!.id!, key: saved.price_lists[1]!.key, name: "Member prices", items: [] }],
    } satisfies Required<DynPaymentOffer>;
    expect(Object.keys(record!).sort()).toStrictEqual(Object.keys(expected).sort());
    expect(record).toStrictEqual(expected);
  });

  it("uses saved product keys when an edit renames and reorders products", async () => {
    const saved = await createProductOffer(bindings.DB, seedDraft("stripe"));
    const edited = saved.products.map(product => ({ ...product }));
    edited[1]!.key = "new_renewal";
    delete edited[0]!.key;
    edited[0]!.name = "Twelve-week plan";
    edited[0]!.interval = { unit: "week", count: 12 };
    edited[0]!.plan_type_label = "12_week";
    edited[0]!.intro_provider_ref = "price_first_twelve_weeks";
    edited[0]!.renews_into = "new_renewal";
    await request("PUT", "/" + saved.id, 200, { ...saved, products: edited.reverse() });
    const loaded = await request("GET", "/" + saved.id, 200);
    expect(loaded.products[3]).toMatchObject({
      key: "join_one_week", id: saved.products[0]!.id, app_plan_id: "plan-1", intro_provider_ref: "price_first_twelve_weeks",
    });
    const record = await read(saved.id!);
    expect(record?.products[3]).toMatchObject({ intro_provider_ref: "price_first_twelve_weeks", period: { unit: "week", count: 12 } });
    expect(record?.products[3]?.renews_into).toBe(saved.products[1]!.id);
  });

  it("preserves payment and label settings and every product payment field on a price-only editor PUT", async () => {
    const input = seedDraft("paypro");
    input.products[1]!.intro_provider_ref = "price_intro_four_weeks";
    const saved = await request("POST", "", 201, input);
    const path = "/" + saved.id;
    const edit = editorDraft(saved);
    edit.products[1]!.regular_cents = 2799;
    const expected = {
      ...saved, payment_settings: input.payment_settings, label_settings: input.label_settings,
      products: saved.products.map((product, index) => ({
        ...product, ...plans[index]!.payment,
        ...(index === 1 && { regular_cents: 2799, intro_provider_ref: "price_intro_four_weeks" }),
      })),
    };
    const updated = await request("PUT", path, 200, edit);
    expect(await request("GET", path, 200)).toStrictEqual({ ...expected, split: [] }); // contract C8, L10-20
    expect(updated).toStrictEqual(expected);
  });

  it("replaces submitted blocks and matches omitted product fields by stable key across a reorder", async () => {
    const saved = await request("POST", "", 201, seedDraft("paypro"));
    const edit = editorDraft(saved);
    edit.payment_settings = { plan_source: "offer", identity: "email" };
    edit.label_settings = { static: { origin: "movetogether-payment" } };
    const unlock = edit.products.pop()!;
    delete unlock.id;
    unlock.paypro_variant = "annual";
    edit.products.unshift(unlock);
    const path = "/" + saved.id;
    await request("PUT", path, 200, edit);
    const reloaded = await request("GET", path, 200);
    expect(reloaded.payment_settings).toStrictEqual(edit.payment_settings);
    expect(reloaded.label_settings).toStrictEqual(edit.label_settings);
    expect(reloaded.products[0]).toMatchObject({ key: plans[3].key, ...plans[3].payment, paypro_variant: "annual" });
    expect(reloaded.products.slice(1)).toStrictEqual(saved.products.slice(0, 3));
  });

  it("retains payment fields saved by another PUT between the editor's read and write", async () => {
    const input = seedDraft("paypro");
    const saved = await request("POST", "", 201, editorDraft(input));
    const path = "/" + saved.id;
    const configured = {
      ...saved, payment_settings: input.payment_settings, label_settings: input.label_settings,
      products: saved.products.map((product, index) => ({ ...product, ...plans[index]!.payment })),
    };
    const batch = bindings.DB.batch.bind(bindings.DB);
    vi.spyOn(bindings.DB, "batch").mockImplementationOnce(async statements => {
      await request("PUT", path, 200, configured);
      return batch(statements);
    });

    const name = "Weekend membership";
    const updated = await request("PUT", path, 200, { ...saved, name });
    expect(await request("GET", path, 200)).toStrictEqual({ ...configured, name, split: [] }); // contract C8, L10-20
    expect(updated).toStrictEqual({ ...configured, name });
  });

  it("keeps legacy documents intact and derives their payment defaults from the offer", async () => {
    const legacy: OfferDoc = {
      name: "Guide", provider: "stripe", mode: "live", price_lists: [], codes: { from_link: false, items: [] },
      products: [{ key: "guide", name: "Guide", kind: "one_time", addon: true, regular_cents: 0,
        interval: { unit: "once", count: 1 }, provider_ref: "price_guide", labels: [] }],
      settings: {
        ...DEFAULT_OFFER_SETTINGS, currency: { code: "CAD", show: "visitor", rates: [] },
        ltv: { enabled: true, url: "https://forecast.example.test/guide", cache_seconds: 60, timeout_ms: 400 },
      },
    };
    expect(validateOfferDoc(legacy)).toStrictEqual({ doc: legacy, issues: [] });
    const saved = await createProductOffer(bindings.DB, legacy);
    const loaded = await request("GET", "/" + saved.id, 200);
    expect(loaded).not.toHaveProperty("payment_settings");
    expect(loaded).not.toHaveProperty("label_settings");
    expect(await read(saved.id!)).toStrictEqual({
      id: saved.id, name: "Guide", provider: "stripe", mode: "live", currency_display: "CAD", wallets: legacy.settings.wallets,
      products: [{ id: saved.products[0]!.id, name: "Guide", kind: "addon", regular_cents: 0, provider_ref: "price_guide" }],
      price_lists: [], label_settings: {}, forecast: { cache_seconds: 60, timeout_ms: 400 },
      payment_settings: { plan_source: "offer", identity: "email", ltv: { enabled: true, url: legacy.settings.ltv.url } },
    });
    const updated = await request("PUT", "/" + saved.id, 200, { ...loaded, payment_settings: { ltv: { enabled: false } } });
    const settings = { plan_source: "offer", identity: "email", ltv: { enabled: false } };
    expect(updated.payment_settings).toStrictEqual(settings);
    expect((await read(saved.id!))?.payment_settings).toStrictEqual(settings);
  });

  it("returns null for archived and unknown offers", async () => {
    const saved = await createProductOffer(bindings.DB, { ...seedDraft("paypro"), status: "archived" });
    expect(await read(saved.id!)).toBeNull();
    expect(await read("lgpo_missing")).toBeNull();
  });
});

describe("payment field validation", () => {
  it.each(["ready:offer_value", "answer:plan-choice", "calc:plan_value"])("accepts %s and the inclusive text limits", ref => {
    const input = seedDraft("paypro");
    input.payment_settings!.predicted_value_var = ref;
    input.payment_settings!.paypro!.delivery = "redirect";
    input.label_settings!.static = { ["a".repeat(48)]: "v".repeat(500), empty: "" };
    Object.assign(input.products[0]!, { app_plan_id: "p".repeat(64), paypro_variant: "v".repeat(32), plan_type_label: "t".repeat(32) });
    expect(validateOfferDoc(input)).toStrictEqual({ doc: input, issues: [] });
  });

  it("reports each invalid payment field with a plain sentence at its document path", () => {
    const input = seedDraft("stripe");
    const result = validateOfferDoc({
      ...input,
      products: input.products.map((product, index) => index ? product : { ...product, intro_provider_ref: 3,
        app_plan_id: "a".repeat(65), addon_route: "other", paypro_variant: "v".repeat(33), plan_type_label: "t".repeat(33) }),
      payment_settings: {
        plan_source: "other", identity: 0, app_api_base: "/app", ltv: { enabled: 1, url: "ftp://example.test" },
        predicted_value_var: "timer:expiry", paypro: { delivery: "popup", page_template: [], parent_domain: false },
        fallback_offer_id: "lgpo_",
      },
      label_settings: { static: { "1abc": "", tooLong: "v".repeat(501), number: 4 }, ab_variant_var: 2 },
    });
    const paths = [
      "products[0].intro_provider_ref", "products[0].app_plan_id", "products[0].addon_route",
      "products[0].paypro_variant", "products[0].plan_type_label", "payment_settings.plan_source", "payment_settings.identity",
      "payment_settings.app_api_base", "payment_settings.ltv.enabled", "payment_settings.ltv.url", "payment_settings.predicted_value_var",
      "payment_settings.paypro.delivery", "payment_settings.paypro.page_template", "payment_settings.paypro.parent_domain",
      "payment_settings.fallback_offer_id", "label_settings.static.1abc", "label_settings.static.tooLong",
      "label_settings.static.number", "label_settings.ab_variant_var",
    ];
    expect(result.doc).toBeUndefined();
    expect(result.issues.map(issue => issue.path).sort()).toStrictEqual(paths.sort());
    for (const issue of result.issues) expect(issue.message).toMatch(/^[A-Z].*\.$/);
  });
});

it("constructs the foundation payment record without type assertions", () => {
  const path = new URL("../src/public/leadgen/dynamic/l8/payment-offer.ts", import.meta.url);
  const source = ts.createSourceFile(path.pathname, readFileSync(path, "utf8"), ts.ScriptTarget.Latest);
  function hasAssertion(node: ts.Node): boolean {
    return ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) || ts.isNonNullExpression(node)
      || ts.forEachChild(node, hasAssertion) === true;
  }
  expect(hasAssertion(source)).toBe(false);
});
