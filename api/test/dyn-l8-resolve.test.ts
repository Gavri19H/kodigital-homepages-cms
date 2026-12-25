import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { LeadgenRuleConditions } from "../src/admin/leadgen/db-types";
import type { Env } from "../src/env";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc, type OfferPriceList } from "../src/public/leadgen/dynamic/l8/model";
import { resolveCheckoutOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { OFFER_FORCE_PARAM, TEST_VISIT_PARAM, testVisitSecret } from "../src/public/leadgen/dynamic/l8/test-link";
import { mintOfferTicket, verifyOfferTicket, type OfferTicketClaims } from "../src/public/leadgen/dynamic/l8/ticket";
import { mintTestToken, testVisitSecret as sharedTestVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { buildPaymentRequest } from "../src/public/leadgen/dynamic/l9/client/pay";
import { formatMoney } from "../src/public/leadgen/dynamic/l9/client/price";
import { grantExtraList } from "./helpers/sell-snapshot";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type ResolverInput = Parameters<typeof resolveCheckoutOffer>[2];

const quote = "lgq_walk";
const otherQuote = "lgq_other";
const auction = "lga_walk";
const visitor = "lgv_00000000-0000-4000-8000-000000000000";
const now = new Date("2026-12-07T12:00:00Z");
const nowSec = now.getTime() / 1000;
const signingKey = "l8-test-fixture-signing-key";
const offerRef = "price_fixture_plan";
const addonRef = "price_fixture_guide";
const listRef = "coupon_fixture_winter";
const providerLabel = "movetogether-payment";
const forecastUrl = "https://forecast.example.test/walk";
const stripeOnlyStates = "AL AZ CA CO CT DC FL IA KS KY NE NV ND OH OK TX VT WV".split(" ");
const noOffer = { status: 404, error: "no_offer" };
const badRequest = { status: 400, error: "bad_request" };

let sqlite: SqliteDb;
let bindings: Env;
let quoteId: number;
let otherQuoteId: number;
let auctionId: number;
let ruleCount: number;

beforeEach(async () => {
  sqlite = createDb();
  bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: signingKey };
  const db = bindings.DB;
  const insertQuote = `
    INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, ?)
  `;
  const firstQuote = await db.prepare(insertQuote).bind(quote, "Walk quote", "walk", "[]").run();
  quoteId = firstQuote.meta.last_row_id;
  const secondQuote = await db.prepare(insertQuote).bind(otherQuote, "Other quote", "walk", "[]").run();
  otherQuoteId = secondQuote.meta.last_row_id;
  const auctionRow = await db.prepare(`
    INSERT INTO leadgen_auctions (public_id, auction_name, auction_type, quote_id) VALUES (?, ?, ?, ?)
  `).bind(auction, "Walk auction", "static", quoteId).run();
  auctionId = auctionRow.meta.last_row_id;
  ruleCount = 0;
});

afterEach(() => {
  sqlite.close();
});

async function seedOffer(provider: OfferDoc["provider"] = "stripe", overrides: Partial<OfferDoc> = {}) {
  const saved = await createProductOffer(bindings.DB, {
    name: provider === "stripe" ? "Walk with Stripe" : "Walk with PayPro",
    provider,
    mode: "live",
    products: [{
      key: "plan", name: "Walking plan", kind: "subscription", addon: false, regular_cents: 1200,
      interval: { unit: "week", count: 4 }, provider_ref: offerRef, labels: [],
    }],
    price_lists: [],
    codes: { from_link: false, items: [] },
    settings: DEFAULT_OFFER_SETTINGS,
    ...overrides,
  } satisfies OfferDoc);
  return saved;
}

async function seedMembers(stripeShare: number, payproShare: number) {
  const stripe = await seedOffer("stripe");
  const paypro = await seedOffer("paypro");
  for (const [position, offer, share] of [[0, stripe, stripeShare], [1, paypro, payproShare]] as const) {
    await bindings.DB.prepare(`
      INSERT INTO leadgen_dyn_auction_members (auction_id, product_offer_id, position, share)
      SELECT ?, id, ?, ? FROM leadgen_dyn_product_offers WHERE public_id = ?
    `).bind(auctionId, position, share, offer.id).run();
  }
  return { stripe: stripe.id!, paypro: paypro.id! };
}

async function addRule(
  offer: string, conditions: LeadgenRuleConditions | string, action: "exclude" | "include_only" = "exclude", enabled = 1,
) {
  await bindings.DB.prepare(`
    INSERT INTO leadgen_dyn_auction_member_rules (public_id, auction_id, product_offer_id, action, conditions_json, enabled)
    SELECT ?, ?, id, ?, ?, ? FROM leadgen_dyn_product_offers WHERE public_id = ?
  `).bind(`lgmr_walk_${++ruleCount}`, auctionId, action,
    typeof conditions === "string" ? conditions : JSON.stringify(conditions), enabled, offer).run();
}

async function addWalkRules(paypro: string) {
  await addRule(paypro, { groups: [
    { field: "country", op: "eq", value: "US" },
    { field: "state", op: "in", values: stripeOnlyStates },
  ] });
  await addRule(paypro, { groups: [{ field: "region_known", op: "eq", value: "no" }] });
}

function resolve(input: Partial<ResolverInput> = {}, at = now) {
  return resolveCheckoutOffer(bindings, bindings.DB, {
    quote, source: { auction }, visitor, cf: { country: "US", regionCode: "NY" }, ...input,
  }, at);
}

async function answer(input: Partial<ResolverInput> = {}, at = now) {
  const result = await resolve(input, at);
  if (result.status !== 200) throw new Error(`Expected an offer, received ${result.status} ${result.error}`);
  return result.body;
}

async function markToken(opts: { test?: boolean; forceOffer?: string } = {}, forQuote = quoteId, issuedAt = nowSec) {
  const secret = await sharedTestVisitSecret(bindings);
  if (secret === null) throw new Error("Missing link signing key in fixture");
  return mintTestToken(secret, forQuote, opts, issuedAt);
}

describe("checkout offer resolution", () => {
  it("returns 503 when the signing key is missing and 400 for invalid request inputs", async () => {
    const unsigned = env(sqlite);
    expect(await resolveCheckoutOffer(unsigned, unsigned.DB, { quote, source: { auction }, visitor, cf: {} }, now))
      .toEqual({ status: 503, error: "signing_key_missing" });

    expect(await resolve({ quote: "lgq_missing" })).toEqual(badRequest);
    for (const invalid of ["1234567", "x".repeat(65), "invalid/visitor", "invalid visitor"]) {
      expect(await resolve({ visitor: invalid }), invalid).toEqual(badRequest);
    }
    for (const source of [{}, { auction, offer: "lgpo_walk" }, { auction: 1 }, { auction: "" }, null]) {
      expect(await resolve({ source: source as ResolverInput["source"] })).toEqual(badRequest);
    }
    const offer = await seedOffer();
    for (const valid of ["Aa_0-9zz", "x".repeat(64)]) {
      expect((await answer({ source: { offer: offer.id! }, visitor: valid })).offer.id).toBe(offer.id);
    }
  });

  it("returns 404 for unknown, empty or inactive sources and for an auction with no eligible member", async () => {
    expect(await resolve({ source: { auction: "lga_missing" } })).toEqual(noOffer);
    expect(await resolve({ source: { offer: "lgpo_missing" } })).toEqual(noOffer);
    expect(await resolve()).toEqual(noOffer);
    const { stripe, paypro } = await seedMembers(0, 100);
    await bindings.DB.prepare("UPDATE leadgen_auctions SET status = ? WHERE id = ?").bind("paused", auctionId).run();
    expect(await resolve()).toEqual(noOffer);
    await bindings.DB.prepare("UPDATE leadgen_auctions SET status = ? WHERE id = ?").bind("active", auctionId).run();
    await bindings.DB.prepare("UPDATE leadgen_dyn_product_offers SET status = ? WHERE public_id = ?")
      .bind("archived", stripe).run();
    expect(await resolve({ source: { offer: stripe } })).toEqual(noOffer);
    expect(await answer({ test: await markToken({ forceOffer: stripe }) })).toMatchObject({
      offer: { id: paypro }, arm: "only_one",
    });
    await addRule(stripe, { groups: [{ field: "state", op: "eq", value: "NY" }] }, "include_only");
    expect(await resolve()).toEqual(noOffer);
    expect(await answer({ cf: { country: "US", regionCode: "CA" } })).toMatchObject({
      offer: { id: paypro }, arm: "only_one",
    });
    await addRule(paypro, { groups: [] });
    expect(await resolve({ cf: { country: "US", regionCode: "CA" } })).toEqual(noOffer);
  });

  it("serves an active fixed offer and forces it only when the token targets that offer", async () => {
    const offer = (await seedOffer()).id!;
    const different = (await seedOffer("paypro")).id!;
    const source = { offer };
    expect(await answer({ source, cf: {} })).toMatchObject({ offer: { id: offer }, arm: "fixed" });
    expect(await answer({ source, test: await markToken({ forceOffer: different }) })).toMatchObject({
      offer: { id: offer }, arm: "fixed",
    });
    expect(await answer({ source, test: await markToken({ forceOffer: offer }) })).toMatchObject({
      offer: { id: offer }, arm: "forced",
    });
  });

  it("serves Stripe across regions at 100/0 and PayPro through the signed forcing link", async () => {
    const { stripe, paypro } = await seedMembers(100, 0);
    await addWalkRules(paypro);
    for (const state of stripeOnlyStates) {
      const cf = { country: "us", regionCode: state.toLowerCase() };
      expect(await answer({ cf }), state).toMatchObject({ offer: { id: stripe }, arm: "only_one" });
    }
    for (const cf of [{ country: "US" }, { regionCode: "NY" }, {}]) {
      expect(await answer({ cf }), JSON.stringify(cf)).toMatchObject({ offer: { id: stripe }, arm: "only_one" });
    }
    expect(await answer()).toMatchObject({ offer: { id: stripe }, arm: "split" });
    for (const regionCode of ["13", "CA"]) {
      expect(await answer({ cf: { country: "JP", regionCode } }), regionCode).toMatchObject({
        offer: { id: stripe }, arm: "split",
      });
    }
    const force = await markToken({ test: false, forceOffer: paypro });
    expect(await answer({ cf: {}, force })).toMatchObject({ offer: { id: paypro }, arm: "forced" });
  });

  it("ignores disabled rules and malformed JSON while matching an explicit empty state", async () => {
    const { paypro } = await seedMembers(0, 100);
    await addRule(paypro, { groups: [] }, "exclude", 0);
    await addRule(paypro, "{broken JSON");
    await addRule(paypro, '{"groups":[null]}');
    await addRule(paypro, { groups: [{ field: "state", op: "eq", value: "" }] });
    expect(await answer()).toMatchObject({ offer: { id: paypro }, arm: "split" });
    expect(await resolve({ cf: { country: "US" } })).toEqual(noOffer);
  });

  it("evaluates an OR group when a field has no value in the checkout context", async () => {
    const { paypro } = await seedMembers(0, 100);
    await addRule(paypro, { groups: [
      { field: "country", op: "eq", value: "JP", or_group: "location" },
      { field: "city", op: "eq", value: "Tokyo", or_group: "location" },
    ] });
    expect(await answer()).toMatchObject({ offer: { id: paypro }, arm: "split" });
    expect(await resolve({ cf: { country: "JP", regionCode: "13" } })).toEqual(noOffer);
  });

  it("uses server-derived device and OS when evaluating include-only rules", async () => {
    const { stripe, paypro } = await seedMembers(100, 0);
    await addRule(paypro, { groups: [
      { field: "device", op: "eq", value: "tablet" }, { field: "os", op: "eq", value: "ios" },
    ] }, "include_only");
    await addRule(paypro, { groups: [
      { field: "device", op: "eq", value: "mobile" }, { field: "os", op: "eq", value: "android" },
    ] }, "include_only");
    const payproOnly = ["Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)", "Mozilla/5.0 (Linux; Android 13; Tablet)"];
    for (const userAgent of payproOnly) {
      expect(await resolve({ userAgent }), userAgent).toEqual(noOffer);
    }
    for (const userAgent of ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", undefined]) {
      expect(await answer({ userAgent }), userAgent).toMatchObject({ offer: { id: stripe }, arm: "split" });
    }
  });

  it("A returning visitor keeps the same offer.", async () => {
    const { stripe, paypro } = await seedMembers(50, 50);
    const first = await answer();
    expect(first.arm).toBe("split");
    for (let repeat = 0; repeat < 10; repeat++) {
      expect((await answer()).offer.id).toBe(first.offer.id);
    }

    const winners = [];
    for (let index = 1; index <= 400; index++) {
      const visitor = `lgv_00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
      winners.push((await answer({ visitor })).offer.id);
    }
    expect(new Set(winners)).toEqual(new Set([stripe, paypro]));
    const stripeCount = winners.filter(id => id === stripe).length;
    expect(stripeCount).toBeGreaterThanOrEqual(160);
    expect(stripeCount).toBeLessThanOrEqual(240);
  });

  it("uses the shared link secret and lets either token force PayPro past the rules and split", async () => {
    expect(TEST_VISIT_PARAM).toBe("lg_test");
    expect(OFFER_FORCE_PARAM).toBe("lg_offer");
    expect(testVisitSecret).toBe(sharedTestVisitSecret);
    const { stripe, paypro } = await seedMembers(100, 0);
    await addWalkRules(paypro);
    const cf = { country: "US", regionCode: "CA" };
    expect(await answer({ cf })).toMatchObject({ offer: { id: stripe }, arm: "only_one" });

    const test = await markToken({ forceOffer: paypro });
    const force = await markToken({ test: false, forceOffer: paypro });
    for (const [tokens, marked] of [[{ test }, true], [{ force }, false], [{ test: await markToken(), force }, true]] as const) {
      const body = await answer({ cf, ...tokens });
      expect(body).toMatchObject({ offer: { id: paypro }, arm: "forced" });
      expect(await verifyOfferTicket(bindings, body.ticket, nowSec)).toMatchObject({ o: paypro, t: marked, f: true });
    }
    const conflict = await answer({ cf, test: await markToken({ forceOffer: stripe }), force });
    expect(conflict).toMatchObject({ offer: { id: stripe }, arm: "forced" });
    expect(await verifyOfferTicket(bindings, conflict.ticket, nowSec)).toMatchObject({ o: stripe, t: true, f: true });
    expect(await answer({ cf })).toMatchObject({ offer: { id: stripe }, arm: "only_one" });
  });

  it("requires the quote and membership for forcing, and the quote and test flag for marking", async () => {
    const { stripe, paypro } = await seedMembers(100, 0);
    const nonmember = (await seedOffer()).id!;
    for (const [test, marked] of [
      [await markToken({ forceOffer: paypro }, otherQuoteId), false],
      [await markToken({ forceOffer: nonmember }), true],
      [await markToken(), true],
      [await markToken({ forceOffer: paypro }, quoteId, nowSec - 7 * 86400), false],
      [await mintTestToken("wrong-fixture-link-key", quoteId, { forceOffer: paypro }, nowSec), false],
    ] as const) {
      const body = await answer({ test });
      expect(body).toMatchObject({ offer: { id: stripe }, arm: "split" });
      expect(await verifyOfferTicket(bindings, body.ticket, nowSec)).toMatchObject({ t: marked, f: false });
    }
  });
});

function priceList(key: string, kind: OfferPriceList["kind"], dates: Pick<OfferPriceList, "starts_at" | "ends_at"> = {}) {
  return { key, name: key, kind, items: [{ product: "plan", price_cents: 800, provider_ref: listRef }], ...dates };
}

describe("checkout price and product projection", () => {
  it("returns active sales, including open bounds, and extra lists regardless of their dates", async () => {
    // The quote applies the "exit" extra list (R2-1: an extra list is offered only where the quote applies it).
    await grantExtraList(bindings.DB, quoteId, "exit");
    const start = "2026-12-07T12:00:00Z";
    const end = "2026-12-08T12:00:00Z";
    const offer = await seedOffer("stripe", { price_lists: [
      priceList("ended_yesterday", "sale", { ends_at: "2026-12-06T12:00:00Z" }),
      { ...priceList("winter", "sale", { starts_at: start, ends_at: end }), label: "Save {%}" },
      priceList("open_start", "sale", { ends_at: end }),
      priceList("open_end", "sale", { starts_at: start }),
      priceList("open_both", "sale"),
      priceList("exit", "extra", { ends_at: "2026-12-06T12:00:00Z" }),
    ] });
    const source = { offer: offer.id! };
    const startsNow = await answer({ source });
    expect(startsNow.price_lists.map(list => list.key)).toEqual(["winter", "open_start", "open_end", "open_both", "exit"]);
    expect(startsNow.applied).toEqual({ sale: "winter" });
    expect(startsNow.price_lists[0]).toEqual({
      id: offer.price_lists[1]!.id, key: "winter", name: "winter", kind: "sale",
      label: "Save {%}", ends_at: end, items: [{ product: "plan", price_cents: 800 }],
    });
    const beforeStart = await answer({ source }, new Date(now.getTime() - 1));
    expect(beforeStart.price_lists.map(list => list.key)).toEqual(["open_start", "open_both", "exit"]);
    expect(beforeStart.applied).toEqual({ sale: "open_start" });
    const atEnd = await answer({ source }, new Date(end));
    expect(atEnd.price_lists.map(list => list.key)).toEqual(["open_end", "open_both", "exit"]);
    expect(atEnd.applied).toEqual({ sale: "open_end" });
  });

  it("keeps submillisecond sale bounds between adjacent representable instants", async () => {
    const bound = "2026-12-07T12:00:00.0005Z";
    const offer = await seedOffer("stripe", { price_lists: [
      priceList("ending", "sale", { ends_at: bound }),
      priceList("starting", "sale", { starts_at: bound }),
    ] });
    const source = { offer: offer.id! };
    const before = await answer({ source });
    expect(before.price_lists.map(list => list.key)).toEqual(["ending"]);
    expect(before.applied).toEqual({ sale: "ending" });

    const after = await answer({ source }, new Date(now.getTime() + 1));
    expect(after.price_lists.map(list => list.key)).toEqual(["starting"]);
    expect(after.applied).toEqual({ sale: "starting" });
  });

  it("accepts matching link codes by kind and case, with discount taking precedence over referral", async () => {
    // The quote applies the "exit" extra list (R2-1: an extra list is offered only where the quote applies it).
    await grantExtraList(bindings.DB, quoteId, "exit");
    const items = [
      { code: "WALK20", kind: "discount", list: "discount_prices" },
      { code: "PARTNER", kind: "referral", list: "referral_prices" },
      { code: "FRIEND", kind: "referral" },
    ] satisfies OfferDoc["codes"]["items"];
    const price_lists = [priceList("discount_prices", "code"), priceList("referral_prices", "code"), priceList("exit", "extra")];
    const enabled = await seedOffer("stripe", { price_lists, codes: { from_link: true, items } });
    const disabled = await seedOffer("stripe", { price_lists, codes: { from_link: false, items } });

    const source = { offer: enabled.id! };
    const both = { discount: "walk20", referral: "partner" };
    const discount = await answer({ source, codes: both });
    expect(discount.applied).toEqual({ code: { code: "WALK20", kind: "discount", list: "discount_prices" } });
    expect(discount.price_lists.map(list => list.key)).toEqual(["discount_prices", "exit"]);

    const referral = await answer({ source, codes: { discount: "partner", referral: "PaRtNeR" } });
    expect(referral.applied).toEqual({ code: { code: "PARTNER", kind: "referral", list: "referral_prices" } });
    expect(referral.price_lists.map(list => list.key)).toEqual(["referral_prices", "exit"]);

    const withoutList = await answer({ source, codes: { referral: "friend" } });
    expect(withoutList.applied).toEqual({ code: { code: "FRIEND", kind: "referral" } });
    expect(withoutList.price_lists.map(list => list.key)).toEqual(["exit"]);

    for (const input of [
      { source, codes: { discount: "partner", referral: "walk20" } },
      { source: { offer: disabled.id! }, codes: both },
    ]) {
      const result = await answer(input);
      expect(result.applied).toEqual({});
      expect(result.price_lists.map(list => list.key)).toEqual(["exit"]);
    }
  });

  it("uses rate 1 and currency precision for a legacy same-currency rate row", async () => {
    const offer = await seedOffer();
    await bindings.DB.prepare("UPDATE leadgen_dyn_product_offers SET settings_json = ? WHERE public_id = ?").bind(
      JSON.stringify({ ...DEFAULT_OFFER_SETTINGS,
        currency: { code: "CAD", show: "visitor", rates: [{ country: "CA", currency: "CAD", rate: 1.25, decimals: 3 }] } }),
      offer.id,
    ).run();
    const { currency } = await answer({ source: { offer: offer.id! }, cf: { country: "CA" } });
    expect(currency).toEqual({ code: "CAD", display: "CAD", rate: 1, decimals: 2 });
  });

  it("uses zero decimals for a JPY offer shown in its own currency", async () => {
    const offer = await seedOffer("stripe", {
      settings: { ...DEFAULT_OFFER_SETTINGS, currency: { code: "JPY", show: "offer", rates: [] } },
    });
    const { currency } = await answer({ source: { offer: offer.id! } });
    expect(currency).toEqual({ code: "JPY", display: "JPY", rate: 1, decimals: 0 });
  });

  // S0-0368: 'Decimals' of a rate writes the converted price; empty = the currency's own. What is charged stays USD.
  it.each([[3, 3, "¥3,098.450"], [undefined, 0, "¥3,098"]])("writes a yen price with decimals %s", async (decimals, shown, text) => {
    const currencies: OfferDoc["settings"]["currency"] = {
      code: "USD", show: "visitor", rates: [{ country: "JP", currency: "JPY", rate: 155, ...(decimals !== undefined && { decimals }) }],
    };
    const offer = await seedOffer("stripe", { settings: { ...DEFAULT_OFFER_SETTINGS, currency: currencies } });
    const reply = await answer({ source: { offer: offer.id! }, cf: { country: "JP" } });
    expect(reply.currency).toEqual({ code: "USD", display: "JPY", rate: 155, decimals: shown });
    expect(formatMoney(1999, reply.currency)).toBe(text);
    const request = buildPaymentRequest(reply, reply.products[0]!, { cents: 1999, savingPct: 0 }, { quote_id: "q", variant_label: "A" });
    expect(request).toMatchObject({ amountCents: 1999, currency: "USD" });
  });

  it("uses the rate row's own number of decimals over the converted currency's precision", async () => {
    const offer = await seedOffer("stripe", {
      settings: { ...DEFAULT_OFFER_SETTINGS, currency: {
        code: "USD", show: "visitor", rates: [{ country: "KW", currency: "KWD", rate: 0.31, decimals: 2 }],
      } },
    });
    const { currency } = await answer({ source: { offer: offer.id! }, cf: { country: "KW" } });
    expect(currency).toEqual({ code: "USD", display: "KWD", rate: 0.31, decimals: 2 }); // contract X84 (c), S0-0368
  });

  it("projects the exact public fields and ticket claims while keeping payment settings private", async () => {
    // The quote applies the "exit" extra list (R2-1: an extra list is offered only where the quote applies it).
    await grantExtraList(bindings.DB, quoteId, "exit");
    const settings: OfferDoc["settings"] = {
      wallets: { apple_pay: true, google_pay: false },
      currency: { code: "USD", show: "visitor", rates: [{ country: "JP", currency: "JPY", rate: 155, decimals: 0 }] },
      labels: [{ name: "origin", source: { text: providerLabel }, on: ["subscription"] }],
      ltv: { enabled: true, url: forecastUrl, cache_seconds: 30, timeout_ms: 1000 },
    };
    const offer = await seedOffer("stripe", {
      mode: "test",
      products: [{
        key: "plan", name: "Walking plan", kind: "subscription", addon: false, regular_cents: 1200, first_cents: 0,
        interval: { unit: "week", count: 4 }, trial_days: 0, renews_into: "plan", provider_ref: offerRef,
        labels: [{ name: "audience", text: "private-plan-label" }],
      }, {
        key: "guide", name: "Walking guide", kind: "one_time", addon: true, regular_cents: 500,
        interval: { unit: "once", count: 1 }, provider_ref: addonRef, labels: [],
      }],
      price_lists: [priceList("winter", "sale"), priceList("exit", "extra"), priceList("walk", "code"), priceList("other", "code")],
      codes: { from_link: true, items: [{ code: "WALK20", kind: "discount", list: "walk" }] },
      settings, payment_settings: { test_user_ids: ["private-paypro-test-buyer"] },
    });
    const source = { offer: offer.id! };
    const cf = { country: "jp", regionCode: "13" };
    const body = await answer({ source, cf, codes: { discount: "walk20" } });
    expect(JSON.parse(JSON.stringify(body))).toEqual({
      offer: { id: offer.id, name: offer.name, provider: "stripe", mode: "test", wallets: settings.wallets },
      currency: { code: "USD", display: "JPY", rate: 155, decimals: 0 },
      products: [
        { id: offer.products[0]!.id, key: "plan", name: "Walking plan", kind: "subscription", plan_type: "4_week", addon: false,
          regular_cents: 1200, first_cents: 0, interval: { unit: "week", count: 4 }, trial_days: 0, renews_into: "plan" },
        { id: offer.products[1]!.id, key: "guide", name: "Walking guide", kind: "one_time", plan_type: "addon", addon: true,
          regular_cents: 500, interval: { unit: "once", count: 1 } },
      ],
      price_lists: [
        { id: offer.price_lists[0]!.id, key: "winter", name: "winter", kind: "sale", items: [{ product: "plan", price_cents: 800 }] },
        { id: offer.price_lists[1]!.id, key: "exit", name: "exit", kind: "extra", items: [{ product: "plan", price_cents: 800 }] },
        { id: offer.price_lists[2]!.id, key: "walk", name: "walk", kind: "code", items: [{ product: "plan", price_cents: 800 }] },
      ],
      applied: { sale: "winter", code: { code: "WALK20", kind: "discount", list: "walk" } },
      arm: "fixed",
      ticket: expect.any(String),
    });
    const claims = {
      o: offer.id!, q: quote, v: visitor, pl: body.price_lists.map(list => list.id), t: false, f: false, exp: nowSec + 7200,
    };
    expect(await verifyOfferTicket(bindings, body.ticket, nowSec)).toEqual(claims);
    const payload = Buffer.from(body.ticket.split(".")[0]!, "base64url").toString("utf8");
    expect(JSON.parse(payload)).toEqual(claims);
    for (const value of [offerRef, addonRef, listRef, providerLabel, "private-plan-label", forecastUrl,
      "stripe_secret_key", "stripe_publishable_key", "app_internal_key", "private-paypro-test-buyer"]) {
      expect(JSON.stringify(body) + payload).not.toContain(value);
    }

    const local = { code: "USD", display: "USD", rate: 1, decimals: 2 };
    expect((await answer({ source, cf: { country: "US", regionCode: "NY" } })).currency).toEqual(local);
    const offerCurrency = await seedOffer("stripe", { settings: { ...settings, currency: { ...settings.currency, show: "offer" } } });
    expect((await answer({ source: { offer: offerCurrency.id! }, cf })).currency).toEqual(local);
  });
});

const ticketClaims: OfferTicketClaims = {
  o: "lgpo_fixture", q: quote, v: visitor, pl: ["lgpr_fixture"], t: true, f: true, exp: nowSec + 7200,
};

function mac(payload: string) {
  return createHmac("sha256", `dynfunnel-offer-ticket-v1:${signingKey}`).update(payload).digest("base64url");
}

function signedJson(json: string) {
  const payload = Buffer.from(json).toString("base64url");
  return `${payload}.${mac(payload)}`;
}

describe("offer tickets", () => {
  it("matches the two-part base64url HMAC format and expires at the two-hour boundary", async () => {
    const ticket = await mintOfferTicket(bindings, ticketClaims, nowSec);
    expect(ticket).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
    const [payload, signature] = ticket.split(".");
    expect(signature).toBe(mac(payload!));
    expect(JSON.parse(Buffer.from(payload!, "base64url").toString("utf8"))).toEqual(ticketClaims);

    const independentTicket = signedJson(JSON.stringify(ticketClaims));
    expect(await verifyOfferTicket(bindings, independentTicket, nowSec)).toEqual(ticketClaims);
    expect(await verifyOfferTicket(bindings, independentTicket, ticketClaims.exp - 1)).toEqual(ticketClaims);
    expect(await verifyOfferTicket(bindings, independentTicket, ticketClaims.exp)).toBeNull();
    expect(await verifyOfferTicket(bindings, independentTicket, nowSec - 1)).toBeNull();
  });

  it("rejects tampering, invalid encodings, extra segments and unavailable or changed keys", async () => {
    const [payload, signature] = (await mintOfferTicket(bindings, ticketClaims, nowSec)).split(".") as [string, string];
    const swappedVisitor = Buffer.from(JSON.stringify({ ...ticketClaims, v: "visitor_other" })).toString("base64url");
    const signaturePrefix = signature.startsWith("A") ? "B" : "A";
    const paddedPayload = `${payload}=`;
    for (const ticket of [
      `${swappedVisitor}.${signature}`, `${payload}.${signaturePrefix}${signature.slice(1)}`,
      `${paddedPayload}.${mac(paddedPayload)}`, `${payload}.${signature}=`, `${payload}.${signature}.`,
      `.${signature}`, `${payload}.`,
    ]) {
      expect(await verifyOfferTicket(bindings, ticket, nowSec)).toBeNull();
    }
    const valid = `${payload}.${signature}`;
    expect(await verifyOfferTicket(env(sqlite), valid, nowSec)).toBeNull();
    expect(await verifyOfferTicket({ ...bindings, LEADGEN_CONFIG_SIGNING_KEY: "different-test-key" }, valid, nowSec)).toBeNull();
  });

  it("rejects malformed JSON and invalid claims even when correctly signed", async () => {
    expect(await verifyOfferTicket(bindings, signedJson("{"), nowSec)).toBeNull();
    for (const invalid of [null, [],
      { ...ticketClaims, o: "" }, { ...ticketClaims, q: quoteId }, { ...ticketClaims, v: undefined },
      { ...ticketClaims, pl: "lgpr_fixture" }, { ...ticketClaims, pl: [123] }, { ...ticketClaims, t: "true" },
      { ...ticketClaims, f: "false" }, { ...ticketClaims, f: null },
      { ...ticketClaims, exp: nowSec + 7201 }, { ...ticketClaims, exp: nowSec + 0.5 },
    ]) {
      expect(await verifyOfferTicket(bindings, signedJson(JSON.stringify(invalid)), nowSec)).toBeNull();
    }
  });
});
