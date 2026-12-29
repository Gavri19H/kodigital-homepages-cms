// Gap fix H, row 4 (+ row 21 coupon id): "Accept any promotion code from the link".
// Live: the funnel looks the link code up as a Stripe promotion code
// (move-club-backend validatePromo.ts:35-75) and the payment worker applies its coupon (payment-worker flows.ts:154).
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { OFFER_EDITOR_SCRIPT } from "../src/admin/leadgen/dynamic/l8/ui-offer-script";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { DEFAULT_OFFER_SETTINGS, validateOfferDoc, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { readPaymentOffer } from "../src/public/leadgen/dynamic/l8/payment-offer";
import { resolveCheckoutOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { createProductOffer, loadProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { checkTicket, couponFor, listItemFor } from "../src/public/leadgen/dynamic/l10/server/offer";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const quote = "lgq_walk";
const visitor = "lgv_00000000-0000-4000-8000-000000000000";
const now = new Date("2026-12-08T12:00:00Z");
const nowSec = now.getTime() / 1000;
const stripeBase = "https://stripe.example.test";

let sqlite: SqliteDb;
let bindings: Env;
let stripeCalls: string[];
let promotion: Record<string, unknown> | undefined;
let coupon: Record<string, unknown>;

function offerDoc(overrides: Partial<OfferDoc> = {}, settings: Partial<OfferDoc["settings"]> = {}): OfferDoc {
  return {
    name: "Walk", provider: "stripe", mode: "test",
    products: [
      { key: "four", name: "4-Week", kind: "subscription", addon: false, regular_cents: 2999,
        interval: { unit: "week", count: 4 }, provider_ref: "price_four", labels: [] },
      { key: "twelve", name: "12-Week", kind: "subscription", addon: false, regular_cents: 7999, first_cents: 3895,
        interval: { unit: "week", count: 12 }, renews_into: "four", provider_ref: "price_twelve", labels: [] },
      { key: "guide", name: "Guide", kind: "one_time", addon: true, regular_cents: 900,
        interval: { unit: "once", count: 1 }, provider_ref: "price_guide", labels: [] },
    ],
    price_lists: [{ key: "vip", name: "VIP", kind: "code", items: [{ product: "four", price_cents: 1000, provider_ref: "coupon_vip" }] }],
    codes: { from_link: true, items: [{ code: "VIP", kind: "discount", list: "vip" }] },
    settings: { ...DEFAULT_OFFER_SETTINGS, ...settings },
    ...overrides,
  };
}

async function seed(doc: OfferDoc) {
  const saved = await createProductOffer(bindings.DB, doc);
  await vaultPut(bindings.DB, bindings, { kind: "product_offer", id: saved.id! }, "stripe_secret_key", "sk_test_fixture");
  return saved.id!;
}

async function resolve(offer: string, discount?: string) {
  const result = await resolveCheckoutOffer(bindings, bindings.DB, {
    quote, source: { offer }, visitor, cf: { country: "US" }, ...(discount !== undefined && { codes: { discount } }),
  }, now);
  if (result.status !== 200) throw new Error("Expected an offer, received " + result.status);
  return result.body;
}

beforeEach(async () => {
  sqlite = createDb();
  bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "h-fixture-signing-key", DYN_STRIPE_API_BASE: stripeBase } as Env;
  await bindings.DB.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, 'Walk', 'walk', '[]')")
    .bind(quote).run();
  stripeCalls = [];
  promotion = { id: "promo_1", code: "WALK40", active: true, expires_at: null, max_redemptions: null, times_redeemed: 3,
    customer: null, promotion: { type: "coupon", coupon: "coupon_walk40" }, metadata: {} };
  coupon = { id: "coupon_walk40", percent_off: 40, name: "Walk 40" };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    stripeCalls.push(init.method + " " + url);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk_test_fixture");
    const { pathname } = new URL(url);
    if (pathname === "/v1/promotion_codes") return Response.json({ data: promotion ? [promotion] : [] });
    if (pathname === "/v1/coupons/coupon_walk40") return Response.json(coupon);
    return Response.json({ error: { message: "unexpected" } }, { status: 404 });
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sqlite.close();
});

describe("offer setting", () => {
  it("is off unless set, saves when on and is refused for PayPro", () => {
    expect(validateOfferDoc(offerDoc()).doc?.settings).not.toHaveProperty("promo_from_link");
    expect(validateOfferDoc(offerDoc({}, { promo_from_link: true })).doc?.settings.promo_from_link).toBe(true);
    const paypro = validateOfferDoc(offerDoc({ provider: "paypro" }, { promo_from_link: true }));
    expect(paypro.doc).toBeUndefined();
    expect(paypro.issues).toEqual([expect.objectContaining({ path: "settings.promo_from_link" })]);
  });

  it("survives the store round trip", async () => {
    const id = await seed(offerDoc({}, { promo_from_link: true }));
    expect((await loadProductOffer(bindings.DB, id))?.settings.promo_from_link).toBe(true);
  });
});

describe("link promotion code", () => {
  it("bounds repeated and concurrent Stripe lookups per offer including misses", async () => {
    const id = await seed(offerDoc({}, { promo_from_link: true }));
    await Promise.all([resolve(id, "WALK40"), resolve(id, "WALK40")]);
    expect((await resolve(id, "WALK40")).applied.coupon_id).toBe("coupon_walk40");
    expect(stripeCalls).toHaveLength(2);
    promotion = undefined;
    for (let i = 0; i < 3; i++) await resolve(id, "UNKNOWN");
    expect(stripeCalls).toHaveLength(3);
    const other = await seed(offerDoc({ name: "Other" }, { promo_from_link: true }));
    expect((await resolve(other, "WALK40")).applied.coupon_id).toBeUndefined();
    expect(stripeCalls).toHaveLength(4);
  });

  it("prices every plan at the Stripe percent like live and carries the coupon id", async () => {
    const id = await seed(offerDoc({}, { promo_from_link: true }));
    const body = await resolve(id, "WALK40");
    expect(stripeCalls).toEqual([
      "GET " + stripeBase + "/v1/promotion_codes?code=WALK40&limit=1", "GET " + stripeBase + "/v1/coupons/coupon_walk40",
    ]);
    const list = body.price_lists.find(row => row.kind === "code")!;
    // round(base * (1 - 40 / 100)) per plan; the add-on keeps its price.
    expect(list).toMatchObject({ key: "link-promo", name: "Walk 40", items: [
      { product: "four", price_cents: 1799 }, { product: "twelve", price_cents: 4799 },
    ] });
    expect(body.applied).toEqual({ code: { code: "WALK40", kind: "discount", list: "link-promo" }, coupon_id: "coupon_walk40" });

    // The ticket authorizes the link list, and the payment step charges with its coupon.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const claims = await checkTicket(bindings, { ticket: body.ticket, quote_id: quote, offer_id: id, price_list_id: list.id });
    expect(claims.pl).toContain(list.id);
    const offer = (await readPaymentOffer(bindings.DB, bindings, id))!;
    const four = offer.products.find(product => product.name === "4-Week")!;
    const guide = offer.products.find(product => product.name === "Guide")!;
    expect(couponFor(offer, list.id, four.id)).toBe("coupon_walk40");
    expect(listItemFor(offer, list.id, four.id)).toMatchObject({ price_cents: 1799, provider_ref: "coupon_walk40" });
    expect(couponFor(offer, list.id, guide.id)).toBeUndefined();
    await expect(checkTicket(bindings, { ticket: body.ticket, quote_id: quote, offer_id: id, price_list_id: "link-promo:90:coupon_walk40" }))
      .rejects.toMatchObject({ code: "PRICE_LIST_NOT_ALLOWED" });
  });

  it("reads an expanded coupon or the discountPercent metadata", async () => {
    const id = await seed(offerDoc({}, { promo_from_link: true }));
    promotion!.promotion = { type: "coupon", coupon: { id: "coupon_meta", percent_off: null, name: null } };
    promotion!.metadata = { discountPercent: "25" };
    const body = await resolve(id, "WALK40");
    expect(stripeCalls).toHaveLength(1);
    expect(body.applied.coupon_id).toBe("coupon_meta");
    expect(body.price_lists.find(row => row.kind === "code")).toMatchObject({ name: "WALK40", items: [
      { product: "four", price_cents: 2249 }, { product: "twelve", price_cents: 5999 },
    ] });
  });

  it.each([
    ["not found", () => { promotion = undefined; }],
    ["inactive", () => { promotion!.active = false; }],
    ["expired", () => { promotion!.expires_at = nowSec - 1; }],
    ["used up", () => { promotion!.max_redemptions = 3; }],
    ["limited to one customer", () => { promotion!.customer = "cus_1"; }],
    ["without a percentage", () => { coupon.percent_off = null; }],
  ])("applies nothing when the code is %s", async (_name, change) => {
    const id = await seed(offerDoc({}, { promo_from_link: true }));
    change();
    const body = await resolve(id, "WALK40");
    expect(body.price_lists).toEqual([]);
    expect(body.applied).toEqual({});
  });

  it("never asks Stripe when the setting is off, the code is typed, or there is no code", async () => {
    const off = await seed(offerDoc());
    expect((await resolve(off, "WALK40")).applied).toEqual({});
    const on = await seed(offerDoc({ name: "Walk on" }, { promo_from_link: true }));
    expect((await resolve(on, "vip")).applied).toEqual({ code: { code: "VIP", kind: "discount", list: "vip" } });
    expect((await resolve(on)).applied).toEqual({});
    expect(stripeCalls).toEqual([]);
  });

  it("keeps the offer when Stripe fails", async () => {
    const id = await seed(offerDoc({}, { promo_from_link: true }));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { message: "down" } }, { status: 500 })));
    const body = await resolve(id, "WALK40");
    expect(body.products).toHaveLength(3);
    expect(body.applied).toEqual({});
  });
});

describe("offer editor", () => {
  beforeEach(() => {
    __resetDynamicRegistryForTests();
    registerDynamicLanes([l8]);
  });
  afterEach(__resetDynamicRegistryForTests);

  async function openEditor(id: string) {
    const res = await admin.request("/admin/leadgen/dyn/l8/offers/" + id, {}, bindings);
    expect(res.status).toBe(200);
    const document = miniDocument(await res.text());
    const form = document.getElementById("l8-offer")!;
    const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, bindings));
    runInNewContext(OFFER_EDITOR_SCRIPT, { document, fetch, window: { location: { assign: vi.fn() }, addEventListener: vi.fn() } });
    const box = form.querySelectorAll("label").find(el => el.textContent.trim() === "Accept any promotion code from the link")!
      .querySelector("input")!;
    return { form, fetch, box };
  }

  it("renders the setting in Codes, off by default, and saves it", async () => {
    const id = (await createProductOffer(bindings.DB, offerDoc())).id!;
    const first = await openEditor(id);
    expect(first.box.closest("section")!.querySelector("h2")!.textContent).toBe("Codes");
    expect(first.box.checked).toBe(false);
    first.box.checked = true;
    first.form.fire("submit");
    await vi.waitFor(() => expect(first.fetch).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(first.fetch.mock.calls[0]![1].body)).settings.promo_from_link).toBe(true);
    await vi.waitFor(async () => expect((await loadProductOffer(bindings.DB, id))?.settings.promo_from_link).toBe(true));
    const second = await openEditor(id);
    expect(second.box.checked).toBe(true);
    second.box.checked = false;
    second.form.fire("submit");
    await vi.waitFor(() => expect(second.fetch).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(second.fetch.mock.calls[0]![1].body)).settings).not.toHaveProperty("promo_from_link");
    await vi.waitFor(async () => expect((await loadProductOffer(bindings.DB, id))?.settings).not.toHaveProperty("promo_from_link"));
  });
});
