import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import * as vault from "../src/public/leadgen/dynamic/f";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc, type OfferReadyRow } from "../src/public/leadgen/dynamic/l8/model";
import { loadPaymentOffer, offerKey } from "../src/public/leadgen/dynamic/l10/server/offer";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const base = "/api/admin/leadgen/dyn";
const offers = base + "/l8/offers";
const checks = [
  "Live keys", "Every plan has a provider price ID", "Stripe price and coupon IDs found in Stripe",
  "PayPro products found in PayPro", "App plan IDs known to the app", "Visitor's email asked before the checkout",
  "Price lists match the other offers in the split",
];
const slots = {
  stripe: ["stripe_secret_key", "stripe_publishable_key", "app_internal_key"],
  paypro: ["paypro_secret_key", "paypro_signing_key", "app_internal_key"],
} as const;
const signingKey = "ready-check-test-vault";
const keyValue = "test-value-for-the-vault-Q9R6";
let db: SqliteDb;
let bindings: Env;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([vault, l8]);
  db = createDb();
  bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: signingKey };
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Readiness made an external request."); }));
});

afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  __resetDynamicRegistryForTests();
});

function request(method: string, path: string, body?: unknown) {
  return admin.request(path, {
    method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  }, bindings);
}

function draft(name: string, provider: OfferDoc["provider"] = "stripe"): OfferDoc {
  return {
    name, provider, mode: "live", settings: DEFAULT_OFFER_SETTINGS,
    products: [
      { name: "Four weeks", kind: "subscription", addon: false, interval: { unit: "week", count: 4 },
        regular_cents: 1200, provider_ref: "plan_4w", labels: [] },
      { name: "Guide", kind: "one_time", addon: true, interval: { unit: "once", count: 1 },
        regular_cents: 500, provider_ref: "guide_id", labels: [] },
    ],
    price_lists: [], codes: { from_link: false, items: [] },
  };
}

type SavedOffer = OfferDoc & { id: string };

async function save(doc: OfferDoc): Promise<SavedOffer> {
  const res = doc.id ? await request("PUT", offers + "/" + doc.id, doc) : await request("POST", offers, doc);
  expect(res.status).toBe(doc.id ? 200 : 201);
  const saved = await res.json() as SavedOffer;
  expect(saved.id).toMatch(/^lgpo_/);
  expect(saved).not.toHaveProperty("ready");
  expect(saved).not.toHaveProperty("check");
  return saved;
}

async function putKey(id: string, slot: string) {
  const res = await request("PUT", `${base}/vault/product_offer/${id}/${slot}`, { value: keyValue });
  expect(res.status).toBe(204);
}

async function putKeys(offer: SavedOffer) {
  for (const slot of slots[offer.provider]) await putKey(offer.id, slot);
}

async function readiness(id: string) {
  const res = await request("GET", `${offers}/${id}/ready`);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  const body = await res.text();
  expect(body).not.toContain(keyValue.slice(-4));
  return JSON.parse(body) as { ready: boolean; rows: OfferReadyRow[] };
}

async function summaries() {
  const res = await request("GET", offers + "/ready");
  expect(res.status).toBe(200);
  return await res.json() as { items: Array<{ id: string; check: string }> };
}

describe("product offer readiness", () => {
  it("returns the seven catalogue rows, defers the four external or funnel checks, and only reads", async () => {
    const offer = await save(draft("Walking club"));
    await putKeys(offer);
    const listBefore = await (await request("GET", offers)).text();
    const readBefore = await (await request("GET", offers + "/" + offer.id)).text();
    const changes = db.prepare("SELECT total_changes() AS writes");
    const before = changes.get();

    const result = await readiness(offer.id);
    expect(result.ready).toBe(true);
    expect(result.rows.map(row => row.check)).toEqual(checks);
    expect(result.rows.map(row => row.ok)).toEqual([true, true, null, null, null, null, true]);
    expect(result.rows[1]!.detail).toBe("2 of 2");
    for (const [index, location] of [/Stripe/i, /PayPro/i, /app/i, /publish/i].entries()) {
      expect(result.rows[index + 2]!.detail).toMatch(/checked in/i);
      expect(result.rows[index + 2]!.detail).toMatch(location);
    }
    expect(await summaries()).toEqual({ items: [{ id: offer.id, check: "Ready" }] });
    expect(await (await request("GET", offers)).text()).toBe(listBefore);
    expect(await (await request("GET", offers + "/" + offer.id)).text()).toBe(readBefore);
    expect(JSON.parse(listBefore).items[0]).not.toHaveProperty("check");
    expect(JSON.parse(readBefore)).not.toHaveProperty("rows");
    expect(changes.get()).toEqual(before);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("names every plan missing an ID and advances the list summary after each repair", async () => {
    const input = draft("Incomplete");
    input.products[0]!.provider_ref = "   ";
    input.products[1]!.provider_ref = "";
    input.products.push({ ...input.products[0]!, name: "Plus", provider_ref: "plus_id" });
    const offer = await save(input);
    await putKey(offer.id, "stripe_secret_key");
    await putKey(offer.id, "app_internal_key");
    await putKey(offer.id, "paypro_signing_key");

    const { ready, rows } = await readiness(offer.id);
    expect(ready).toBe(false);
    expect(rows[0]).toMatchObject({ ok: false, detail: expect.stringContaining("Stripe publishable key"), fix: expect.stringMatching(/Keys/) });
    expect(rows[1]).toMatchObject({ ok: false, detail: expect.stringMatching(/1 of 3.*Four weeks.*Guide/), fix: expect.stringMatching(/Plans/) });
    expect(await summaries()).toEqual({ items: [{ id: offer.id, check: rows[0]!.detail }] });

    await putKey(offer.id, "stripe_publishable_key");
    expect(await summaries()).toEqual({ items: [{ id: offer.id, check: rows[1]!.detail }] });
    offer.products[0]!.provider_ref = "four_weeks";
    offer.products[1]!.provider_ref = "guide";
    await save(offer);
    expect((await readiness(offer.id)).ready).toBe(true);
    expect(await summaries()).toEqual({ items: [{ id: offer.id, check: "Ready" }] });
  });

  it("checks the saved provider's three slots for archived offers and scopes keys to their owner", async () => {
    const other = await save(draft("Other", "paypro"));
    await putKeys(other);
    const offer = await save({ ...draft("Archived", "paypro"), status: "archived", mode: "test" });
    await putKey(offer.id, "stripe_secret_key");
    for (const [slot, label] of [
      ["paypro_secret_key", "PayPro secret key"], ["paypro_signing_key", "PayPro checkout signing key"],
      ["app_internal_key", "App internal key"],
    ] as const) {
      const result = await readiness(offer.id);
      expect(result.ready).toBe(false);
      expect(result.rows[0]).toMatchObject({ ok: false, detail: expect.stringContaining(label) });
      await putKey(offer.id, slot);
    }
    const queries = vi.spyOn(bindings.DB, "prepare");
    expect((await request("GET", offers)).status).toBe(200);
    expect(queries).toHaveBeenCalledTimes(1);
    expect(queries.mock.calls[0]![0]).not.toContain("leadgen_dyn_vault");
    queries.mockClear();
    expect(await summaries()).toEqual({ items: [{ id: offer.id, check: "Ready" }, { id: other.id, check: "Ready" }] });
    expect(queries.mock.calls.filter(([sql]) => sql.includes("FROM leadgen_dyn_product_offers"))).toHaveLength(1);
  });

  it("agrees with checkout when the saved key exists but the vault cannot open it", async () => {
    const offer = await save(draft("Vault"));
    await putKeys(offer);
    const payment = await loadPaymentOffer(bindings, offer.id);
    await expect(offerKey(bindings, payment, "stripe_secret_key")).resolves.toBe(keyValue);
    for (const key of [undefined, "different-test-encryption-key"]) {
      bindings.LEADGEN_CONFIG_SIGNING_KEY = key;
      await expect(offerKey(bindings, payment, "stripe_secret_key")).rejects.toThrow();
      const result = await readiness(offer.id);
      expect(result.ready).toBe(false);
      expect(result.rows[0]).toMatchObject({ ok: false, detail: expect.stringContaining("Stripe secret key"), fix: expect.any(String) });
      expect(await summaries()).toEqual({ items: [{ id: offer.id, check: result.rows[0]!.detail }] });
    }
    bindings.LEADGEN_CONFIG_SIGNING_KEY = signingKey;
    expect((await readiness(offer.id)).ready).toBe(true);
  });

  it("reports the saved offer's split warning and follows changes to traffic shares", async () => {
    const a = await save({ ...draft("Club"), price_lists: [{ name: "Exit offer", kind: "extra", items: [] }] });
    const b = await save(draft("Membership", "paypro"));
    await putKeys(a);
    await putKeys(b);
    const split = "lga_checkout";
    db.prepare("INSERT INTO leadgen_auctions (public_id, auction_name, auction_type) VALUES (?, ?, 'static')")
      .run(split, "Walking split");
    const members = `${base}/l8/auctions/${split}/members`;
    async function setShares(aShare: number, bShare: number) {
      const res = await request("PUT", members, { members: [{ offer: a.id, share: aShare }, { offer: b.id, share: bShare }] });
      expect(res.status).toBe(200);
    }
    await setShares(60, 40);
    const changes = db.prepare("SELECT total_changes() AS writes");
    const before = changes.get();
    const result = await readiness(a.id);
    expect(result.ready).toBe(false);
    const row = result.rows[6]!;
    expect(row).toMatchObject({ ok: false, detail: expect.stringMatching(/Membership.*Exit offer.*Walking split/),
      fix: expect.stringMatching(/Prices.*Membership/) });
    // L10-20's offer-scoped warning follows the lists carried by the offer being checked.
    expect((await readiness(b.id)).ready).toBe(true);
    expect(await summaries()).toEqual({ items: [{ id: a.id, check: row.detail }, { id: b.id, check: "Ready" }] });
    expect(changes.get()).toEqual(before);
    await setShares(100, 0);
    expect((await readiness(a.id)).ready).toBe(true);
    expect(await summaries()).toEqual({ items: [{ id: a.id, check: "Ready" }, { id: b.id, check: "Ready" }] });
  });

  it("serves an empty batch and the existing missing-offer response", async () => {
    expect(await summaries()).toEqual({ items: [] });
    const missing = await request("GET", offers + "/lgpo_missing/ready");
    const ordinary = await request("GET", offers + "/lgpo_missing");
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe(await ordinary.text());
  });
});
