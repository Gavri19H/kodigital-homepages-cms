// RULING C-32 ("Keys for: Test / Live"): a product offer can keep a key set per mode ("<mode>_<shared name>") next to
// the shared one. Every checkout reader asks productOfferKeyGet for the offer's current mode: the mode's own key, else
// the shared key. Absent mode keys = today. All requests go to a LOCAL fetch mock; the vault is a local SQLite copy.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { productOfferKeyCipher, productOfferKeyGet, productOfferKeyListed, productOfferModeKey, vaultPut } from "../src/leadgen/dyn-vault";
import { DEFAULT_OFFER_SETTINGS, PRODUCT_OFFER_KEY_SLOTS, productOfferKeyName, productOfferModeKeyName, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { offerKey, OfferError } from "../src/public/leadgen/dynamic/l10/server/offer";
import { lookupLinkPromo } from "../src/public/leadgen/dynamic/l10/server/promo";
import type { DynPaymentOffer } from "../src/public/leadgen/dynamic/registry";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const stripeBase = "https://stripe.example.test";
const nowSec = Date.parse("2026-12-08T12:00:00Z") / 1000;
let sqlite: SqliteDb;
let bindings: Env;
let requests: string[];

function doc(mode: "test" | "live"): OfferDoc {
  return {
    name: "Walk", provider: "stripe", mode,
    products: [{ key: "four", name: "4-Week", kind: "subscription", addon: false, regular_cents: 2999,
      interval: { unit: "week", count: 4 }, provider_ref: "price_four", labels: [] }],
    price_lists: [], codes: { from_link: true, items: [] }, settings: { ...DEFAULT_OFFER_SETTINGS },
  };
}

async function offer(mode: "test" | "live", keys: Record<string, string>) {
  const saved = await createProductOffer(bindings.DB, doc(mode));
  for (const [name, value] of Object.entries(keys)) await vaultPut(bindings.DB, bindings, { kind: "product_offer", id: saved.id! }, name, value);
  return { id: saved.id!, mode } as const;
}

// Every byte of each outgoing request: method, URL, headers and body.
async function promoRequests(target: { id: string; mode: "test" | "live" }) {
  requests = [];
  const found = await lookupLinkPromo(bindings, target, "WALK40", nowSec);
  return { found, requests: [...requests] };
}

beforeEach(() => {
  sqlite = createDb();
  bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "x2-fixture-signing-key", DYN_STRIPE_API_BASE: stripeBase } as Env;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    requests.push(JSON.stringify([init.method, url, init.headers, init.body ?? null]));
    const { pathname } = new URL(url);
    if (pathname === "/v1/promotion_codes") return Response.json({ data: [{ id: "promo_1", code: "WALK40", active: true,
      expires_at: null, max_redemptions: null, times_redeemed: 0, customer: null,
      promotion: { type: "coupon", coupon: "coupon_walk40" }, metadata: {} }] });
    if (pathname === "/v1/coupons/coupon_walk40") return Response.json({ id: "coupon_walk40", percent_off: 40, name: "Walk 40" });
    return Response.json({ error: { message: "unexpected" } }, { status: 404 });
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  sqlite.close();
});

describe("C-32 per-mode product offer keys", () => {
  it("names a mode's key '<mode>_<shared name>' in the model and the vault alike", () => {
    for (const provider of ["stripe", "paypro"] as const) for (const { slot } of PRODUCT_OFFER_KEY_SLOTS[provider]) {
      for (const mode of ["test", "live"] as const) {
        const shared = productOfferKeyName(provider, slot);
        expect(productOfferKeyName(provider, slot, mode)).toBe(mode + "_" + shared);
        expect(productOfferModeKeyName(shared, mode)).toBe(productOfferModeKey(shared, mode));
      }
    }
    // The older "<shared>_test" shape stays unused (dyn-l10-intent / dyn-l10-paypro "wrong-slot" tests).
    expect(productOfferKeyName("stripe", "secret_key", "test")).not.toBe("stripe_secret_key_test");
  });

  it("with only the shared key, the checkout's Stripe requests are byte-identical whatever the mode or the other set", async () => {
    const shared = await offer("test", { stripe_secret_key: "sk_shared_fixture" });
    const baseline = await promoRequests(shared);
    expect(baseline.found).toEqual({ code: "WALK40", name: "Walk 40", coupon: "coupon_walk40", percent: 40 });
    expect(baseline.requests).toHaveLength(2);
    for (const request of baseline.requests) expect(request).toContain("Bearer sk_shared_fixture");

    // A key saved for the OTHER mode changes nothing for this one.
    await vaultPut(bindings.DB, bindings, { kind: "product_offer", id: shared.id }, "live_stripe_secret_key", "sk_live_fixture");
    expect(await promoRequests(shared)).toEqual(baseline);
    expect(await offerKey(bindings, { id: shared.id, mode: "test" } as DynPaymentOffer, "stripe_secret_key")).toBe("sk_shared_fixture");
  });

  it("uses the mode's own key when one is saved, for the offer's current mode only", async () => {
    const both = await offer("test", { stripe_secret_key: "sk_shared_fixture", test_stripe_secret_key: "sk_test_own_fixture",
      live_stripe_publishable_key: "pk_live_own_fixture", stripe_publishable_key: "pk_shared_fixture" });
    const own = await promoRequests(both);
    for (const request of own.requests) expect(request).toContain("Bearer sk_test_own_fixture");
    const asOffer = (mode: "test" | "live") => ({ id: both.id, mode }) as DynPaymentOffer;
    expect(await offerKey(bindings, asOffer("test"), "stripe_secret_key")).toBe("sk_test_own_fixture");
    expect(await offerKey(bindings, asOffer("live"), "stripe_secret_key")).toBe("sk_shared_fixture");
    expect(await offerKey(bindings, asOffer("live"), "stripe_publishable_key")).toBe("pk_live_own_fixture");
    expect(await offerKey(bindings, asOffer("test"), "stripe_publishable_key")).toBe("pk_shared_fixture");
  });

  it("a mode key alone serves that mode; neither key means OFFER_KEYS_MISSING as before", async () => {
    const liveOnly = await offer("live", { live_stripe_secret_key: "sk_live_only_fixture" });
    expect(await productOfferKeyGet(bindings.DB, bindings, liveOnly.id, "stripe_secret_key", "live")).toBe("sk_live_only_fixture");
    expect(await productOfferKeyGet(bindings.DB, bindings, liveOnly.id, "stripe_secret_key", "test")).toBeUndefined();
    await expect(offerKey(bindings, { id: liveOnly.id, mode: "test" } as DynPaymentOffer, "stripe_secret_key"))
      .rejects.toEqual(new OfferError("OFFER_KEYS_MISSING", 503));
  });

  it("the editor's checks read the same key: listing and the unopened fingerprint fall back to the shared key", async () => {
    const shared = await offer("test", { stripe_secret_key: "sk_shared_fixture" });
    const names = new Set(["stripe_secret_key"]);
    expect(productOfferKeyListed(names, "stripe_secret_key", "test")).toBe(true);
    expect(productOfferKeyListed(new Set(["live_stripe_secret_key"]), "stripe_secret_key", "test")).toBe(false);
    expect(productOfferKeyListed(new Set(["live_stripe_secret_key"]), "stripe_secret_key", "live")).toBe(true);
    const sharedCipher = (await bindings.DB.prepare("SELECT cipher FROM leadgen_dyn_vault WHERE owner_id = ? AND key_name = 'stripe_secret_key'")
      .bind(shared.id).first<{ cipher: string }>())!.cipher;
    expect(await productOfferKeyCipher(bindings.DB, shared.id, "stripe_secret_key", "test")).toBe(sharedCipher);
    await vaultPut(bindings.DB, bindings, { kind: "product_offer", id: shared.id }, "test_stripe_secret_key", "sk_test_own_fixture");
    expect(await productOfferKeyCipher(bindings.DB, shared.id, "stripe_secret_key", "test")).not.toBe(sharedCipher);
    expect(await productOfferKeyCipher(bindings.DB, shared.id, "stripe_secret_key", "live")).toBe(sharedCipher);
  });
});
