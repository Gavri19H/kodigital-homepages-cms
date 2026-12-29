import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext } from "@playwright/test";
import { activateQuoteOnSite, seedTrivialSharedPage } from "./leadgen-e-seed";
import { CONTINUE_ONLY, createSection, json, LG_API, type Created } from "./leadgen-rework-acceptance-helpers";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

export const L8_API = `${LG_API}/dyn/l8`;
export const VARIANT_FACT = { id: "ab_variant", label: "A/B version name" } as const;

// movetogether/payment-worker/src/arm.ts:5-8 (the 18 US regions excluded from PayPro).
export const PAYPRO_EXCLUDED_US_STATES = [
  "AL", "AZ", "CA", "CO", "CT", "DC", "FL", "IA", "KS",
  "KY", "NE", "NV", "ND", "OH", "OK", "TX", "VT", "WV",
] as const;

// Wire documents from interfaces.md §L. Fixtures supply keys so that references in
// an unsaved document work before the server assigns its permanent keys and IDs.
export type Provider = "stripe" | "paypro";
export interface OfferProduct {
  id?: string;
  key?: string;
  name: string;
  kind: "subscription" | "one_time";
  addon: boolean;
  regular_cents: number;
  first_cents?: number;
  interval: { unit: "week" | "month" | "once"; count: number };
  trial_days?: number;
  renews_into?: string;
  provider_ref: string;
  labels: Array<{ name: string; text: string }>;
}

export interface OfferPriceList {
  id?: string;
  key?: string;
  name: string;
  kind: "sale" | "extra" | "code";
  label?: string;
  starts_at?: string;
  ends_at?: string;
  items: Array<{ product: string; price_cents: number; provider_ref: string }>;
}

export interface OfferDoc {
  id?: string;
  name: string;
  provider: Provider;
  mode: "test" | "live";
  status?: "active" | "archived";
  products: OfferProduct[];
  price_lists: OfferPriceList[];
  codes: { from_link: boolean; items: Array<{ code: string; kind: "discount" | "referral"; list?: string }> };
  settings: {
    wallets: { apple_pay: boolean; google_pay: boolean };
    currency: {
      code: string; show: "offer" | "visitor";
      rates: Array<{ country: string; currency: string; rate: number; decimals: number }>;
    };
    labels: Array<{
      name: string;
      source: { text: string } | { fact: string };
      on: Array<"customer" | "subscription" | "payment">;
    }>;
    ltv: { enabled: boolean; url?: string; cache_seconds: number; timeout_ms: number };
  };
}

type KeyedOffer = Omit<OfferDoc, "products" | "price_lists"> & {
  products: Array<OfferProduct & { key: string }>;
  price_lists: Array<OfferPriceList & { key: string }>;
};
export type SavedOffer = KeyedOffer & { id: string };

export function utcDay(offset: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  date.setUTCHours(12, 0, 0, 0);
  return date.toISOString();
}

// All amounts are cents. Product rows and every price-list item come from this table.
const walkPrices = [
  { name: "1-Week", weeks: 1, regular: 1999, first: 999, sale: 779, extra: 599 },
  { name: "4-Week", weeks: 4, regular: 3999, first: 1999, sale: 1559, extra: 1199 },
  { name: "12-Week", weeks: 12, regular: 7999, first: 3999, sale: 3119, extra: 2399 },
  { name: "Walking guide", weeks: 0, regular: 1499, sale: 999, extra: 799 },
];

export function walkLikeOffer(provider: Provider): KeyedOffer {
  const rows = walkPrices.map((row, i) => ({ ...row, key: `new_${i + 1}` }));
  const renewal = rows.find(row => row.weeks === 4)!;
  const products: KeyedOffer["products"] = rows.map(row => ({
    key: row.key, name: row.name, kind: row.weeks ? "subscription" : "one_time", addon: !row.weeks,
    regular_cents: row.regular,
    interval: row.weeks ? { unit: "week", count: row.weeks } : { unit: "once", count: 1 },
    ...(row.first !== undefined ? { first_cents: row.first, trial_days: 3, renews_into: renewal.key } : {}),
    provider_ref: `${provider}_product_${row.key}`,
    labels: row.weeks ? [] : [{ name: "edition", text: "walking-guide" }],
  }));
  const lists = [
    { kind: "sale", name: "Seasonal sale", label: "SAVE {%}", starts_at: utcDay(-3), ends_at: utcDay(1) },
    { kind: "extra", name: "Exit discount" },
    { kind: "code", name: "Walking club" },
  ] as const;
  const price_lists = lists.map((list, i) => ({
    ...list, key: `new_${products.length + i + 1}`,
    items: rows.map(row => ({
      product: row.key,
      price_cents: list.kind === "code" ? Math.round(row.regular * 0.8) : row[list.kind],
      provider_ref: `${provider}_${list.kind}_${row.key}`,
    })),
  }));
  return {
    name: `Walk ${provider} ${randomUUID()}`, provider, mode: "test", status: "active",
    products, price_lists,
    codes: { from_link: true, items: [{ code: "WALK20", kind: "discount", list: price_lists.find(l => l.kind === "code")!.key }] },
    settings: {
      wallets: { apple_pay: true, google_pay: false },
      currency: { code: "USD", show: "visitor", rates: [{ country: "JP", currency: "JPY", rate: 155, decimals: 0 }] },
      labels: [
        { name: "origin", source: { text: "movetogether-payment" }, on: ["customer", "subscription"] },
        { name: "variant", source: { fact: VARIANT_FACT.id }, on: ["payment"] },
      ],
      ltv: { enabled: true, url: "https://forecast.example.test/segments", cache_seconds: 480, timeout_ms: 1250 },
    },
  };
}

export async function seedL8Quote(rawRequest: APIRequestContext) {
  const name = `dyn-l8-${randomUUID()}`;
  const host = `${name}.e2e.test`;
  const slug = "walk-plans";
  const site = await seedActiveSite(rawRequest, host, name);
  const request = retryingRequest(rawRequest);
  const section = await createSection(request, name, CONTINUE_ONLY, { headline_text: "Walking plans" });
  const quote = await json<Created & { funnels: Array<{ variants: Array<{ public_id: string }> }> }>(
    await request.post(`${LG_API}/quotes`, { data: { quote_name: name, activity: "quote_funnel", verticals: ["life"] } }),
    "create L8 quote",
  );
  // The shared first page and the first variant page need distinct sections.
  const variant = quote.funnels[0]!.variants[0]!.public_id;
  await json(await request.put(`${LG_API}/variants/${variant}`, {
    data: { sections: [{ section_id: section.id, position: 0 }] },
  }), "place the L8 section");
  await seedTrivialSharedPage(request, quote.public_id, { activity: "quote_funnel", vertical: "life", uniq: name });
  await activateQuoteOnSite(request, quote.public_id, site, slug);
  return { host, slug, quotePublicId: quote.public_id, quoteId: quote.id, quoteName: name, section };
}

type CheckoutPlacements = { variant?: string; sections: Map<string, number>; pending: Promise<void> };
const checkoutPlacements = new Map<string, CheckoutPlacements>();

export function attachCheckout(
  rawRequest: APIRequestContext, quote: { quotePublicId: string }, source: { offer: string } | { auction: string },
  extraList?: string,
): Promise<void> {
  const id = quote.quotePublicId;
  const sourceId = "offer" in source ? source.offer : source.auction;
  const placements: CheckoutPlacements = checkoutPlacements.get(id) ?? { sections: new Map(), pending: Promise.resolve() };
  checkoutPlacements.set(id, placements);
  // PUT /variants replaces all placements. Serialize writes to this quote's
  // draft variant so two new sources retain both sections.
  const write = placements.pending.then(async () => {
    if (placements.sections.has(sourceId)) return;
    const request = retryingRequest(rawRequest);
    if (!placements.variant) {
      const funnel = await json<Created & { variants: Created[] }>(await request.post(`${LG_API}/quotes/${id}/funnels`, {
        data: { funnel_name: "Checkout sources" },
      }), "create the L8 fixture funnel");
      await json(await request.patch(`${LG_API}/funnels/${funnel.public_id}`, {
        data: { status: "draft" },
      }), "keep the Checkout fixture out of visitor traffic");
      placements.variant = funnel.variants[0]!.public_id;
    }
    const section = await createSection(request, `Checkout ${sourceId}`, [
      { type: "Checkout", question_id: sourceId, props: { source } },
      // Extra lists are available to this quote when a button can apply them.
      ...(extraList ? [{
        type: "ContinueButton", question_id: "claim_discount",
        props: { label: "Claim discount", dyn: { button_action: { do: "price_list", list: extraList } } },
      }] : []),
    ]);
    const ids = [...placements.sections.values(), section.id];
    await json(await request.put(`${LG_API}/variants/${placements.variant}`, {
      data: { sections: ids.map((section_id, position) => ({ section_id, position })) },
    }), "place the Checkout on the draft funnel");
    placements.sections.set(sourceId, section.id);
  });
  placements.pending = write.catch(() => {}); // allow a retry while returning this failure to its caller
  return write;
}

export async function createProductOffer(request: APIRequestContext, doc: OfferDoc): Promise<SavedOffer> {
  const response = await retryingRequest(request).post(`${L8_API}/offers`, { data: doc });
  expect(response.status(), "create product offer").toBe(201);
  const offer = await response.json() as SavedOffer;
  expect(offer.id).toMatch(/^lgpo_/);
  return offer;
}

export async function createAuction(request: APIRequestContext, quoteId: number) {
  return json<Created & { auction_name: string }>(await retryingRequest(request).post(`${LG_API}/auctions`, {
    data: {
      auction_name: `Walk auction ${randomUUID()}`, quote_id: quoteId, auction_type: "dynamic",
      winner_logic: "highest_bid", floor_type: "percentage_of_max", floor_value: 10,
      multi_offer: "enabled", banner_slots_count: 5, max_carriers_per_offer: 3,
      max_total_carriers: 10, timeout_ms: 2500, status: "active",
    },
  }), "create active auction");
}

export interface Member { offer: string; share: number }

export async function putMembers(request: APIRequestContext, auctionId: string, members: Member[]) {
  const response = await retryingRequest(request).put(`${L8_API}/auctions/${auctionId}/members`, { data: { members } });
  expect(response.status(), "save product offer members").toBe(200);
  return await response.json() as { members: Member[] };
}

export async function seedLeadgenParticipants(rawRequest: APIRequestContext, auctionId: string) {
  const request = retryingRequest(rawRequest);
  const placements = [];
  for (let i = 0; i < 2; i++) {
    const tag = randomUUID();
    const offer = await json<{ placements: Array<{ id: number }> }>(
      await request.post(`${LG_API}/offers`, {
        data: {
          offer_name: `Lead-gen ${tag}`, provider: "l8seed", activity: "quote_funnel", vertical: "life",
          conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: [`walk-${tag}`],
          calls_provider_api: false, bid_source: "static", static_bid_value: 4.5, static_bid_currency: "USD",
          cap_enabled: false,
        },
      }), "create participating lead-gen offer",
    );
    placements.push({ offer_placement_id: offer.placements[0]!.id, static_order: i });
  }
  await json(await request.put(`${LG_API}/auctions/${auctionId}/offers`, {
    data: { offers: placements },
  }), "attach lead-gen offer placements");
}
