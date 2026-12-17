import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { LeadgenRuleConditionGroup } from "../src/admin/leadgen/db-types";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const overview = api + "/dyn/l8/split-overview";
type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: Array<{ variants: Entity[] }> };

let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  sqlite = createDb();
  bindings = env(sqlite);
  // The fixture runs batched statements with run(). D1 returns rows for batched SELECTs.
  const prepare = bindings.DB.prepare.bind(bindings.DB);
  bindings.DB.prepare = sql => {
    const statement = prepare(sql);
    if (/^\s*SELECT\b/i.test(sql)) statement.run = statement.all.bind(statement);
    return statement;
  };
});

afterEach(() => {
  sqlite.close();
  vi.unstubAllGlobals();
});

async function save<T = Entity>(method: string, path: string, status: number, body?: unknown) {
  const response = await admin.request(api + path, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, bindings);
  const result = await response.json();
  expect(response.status, method + " " + path + " " + JSON.stringify(result)).toBe(status);
  return result as T;
}

function createQuote(name: string) {
  return save<Quote>("POST", "/quotes", 201, { quote_name: name, activity: "quote_funnel", verticals: ["finance"] });
}

function createAuction(quote: Quote, name: string) {
  return save("POST", "/auctions", 201, { quote_id: quote.id, auction_name: name, auction_type: "dynamic" });
}

function createBucket(auction: Entity, name: string, groups: LeadgenRuleConditionGroup[], enabled = true) {
  return save("POST", `/auctions/${auction.public_id}/buckets`, 201, { name, enabled, conditions_json: { groups } });
}

function createQuestion(sectionName: string, field: string, label: string) {
  return save("POST", "/sections", 201, {
    section_name: sectionName, activity: "quote_funnel", vertical: "finance", headline_text: sectionName,
    content_json: { components: [{
      type: "TwoButtonYesNo", question_id: field, question_key: field + "_key", internal_field: field,
      answer_type: "boolean", props: { label },
    }] },
  });
}

it("lists lead and product splits, preserves comparison values and links to the four real editors", async () => {
  const quote = await createQuote("Financing");
  const lead = await createAuction(quote, "Business loans");
  const product = await createAuction(quote, "Checkout");
  const business = await createQuestion("Company", "owns_business", "Do you own a business?");
  const consent = await createQuestion("Contact", "can_contact", "May we contact you?");
  await save("PUT", `/variants/${quote.funnels[0]!.variants[0]!.public_id}`, 200, {
    auction_id: lead.id, pages: [{ name: "Intake", slots: [{ kind: "fixed", section_id: business.id }] }],
  });
  await save("POST", `/quotes/${quote.id}/shared-page`, 201, { sections: [{ section_id: consent.id }] });
  await createBucket(lead, "Business owners", [
    { field: "owns_business", op: "eq", value: true },
    { field: "can_contact", op: "neq", value: false },
    { field: "state", op: "in", values: ["CA", "NY"] },
    { field: "old_band", op: "not_in", values: [0, "0"] },
    { field: "old_range", op: "range", from: 0, to: 5000 },
  ], false);
  // #11 (C2): the auction came with "Everyone else" (always last); new Buckets go above it.
  const deleted = await createBucket(lead, "Removed", []);
  await save("DELETE", `/auctions/${lead.public_id}/buckets/${deleted.public_id}`, 200);

  const offer = await save<Entity & { placements: Entity[] }>("POST", "/offers", 201, {
    offer_name: "Business lender", activity: "quote_funnel", vertical: "finance",
    conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["main", "alternate"],
    calls_provider_api: true, bid_source: "response", cap_enabled: false,
  });
  await save("PUT", `/auctions/${lead.public_id}/offers`, 200, {
    offers: offer.placements.map(p => ({ offer_placement_id: p.id })),
  });
  const checkout = await save<{ id: string }>("POST", "/dyn/l8/offers", 201, {
    name: "Membership", provider: "stripe", mode: "test", status: "active",
    products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 1000,
      interval: { count: 4, unit: "week" }, provider_ref: "price_membership", labels: [] }],
    price_lists: [], codes: { from_link: false, items: [] }, settings: DEFAULT_OFFER_SETTINGS,
  });
  await save("PUT", `/dyn/l8/auctions/${product.public_id}/members`, 200, {
    members: [{ offer: checkout.id, share: 100 }],
  });

  sqlite.prepare("PRAGMA query_only = ON").run();
  const response = await admin.request(overview, {}, bindings);
  expect(response.status).toBe(200);
  expect(response.headers.get("X-Skipped-Buckets")).toBeNull();
  const leadEditor = `/admin/leadgen/auction/${lead.public_id}/edit`;
  const rules = leadEditor + "?tab=rules";
  const offerEditor = `/admin/leadgen/offers/${offer.public_id}/edit`;
  const productEditor = `/admin/leadgen/dyn/l8/auctions/${product.public_id}`;
  expect(await response.json()).toEqual({ splits: [
    {
      auction_public_id: lead.public_id, name: "Business loans", kind: "lead",
      buckets: [
        { name: "Business owners", fields: [
          { field: "owns_business", label: "Do you own a business?", op: "eq", values: [true] },
          { field: "can_contact", label: "May we contact you?", op: "neq", values: [false] },
          { field: "state", label: "State", op: "in", values: ["CA", "NY"] },
          { field: "old_band", label: "old_band", op: "not_in", values: [0, "0"] },
          { field: "old_range", label: "old_range", op: "range", values: [0, 5000] },
        ] },
        { name: "Everyone else", fields: [] },
      ],
      links: { split: leadEditor, funnel_rules: rules, offers: [{ name: "Business lender", href: offerEditor }] },
    },
    {
      // #11 (C2): every new auction comes with "Everyone else", as migration 0097 gives every auction
      auction_public_id: product.public_id, name: "Checkout", kind: "product", buckets: [{ name: "Everyone else", fields: [] }],
      links: { split: productEditor, funnel_rules: `/admin/leadgen/auction/${product.public_id}/edit?tab=rules`, offers: [] },
    },
  ] });
  for (const [url, marker] of [
    [leadEditor, 'id="lg-auction-editor"'], [rules, 'data-panel="rules"'],
    [offerEditor, 'id="lg-offer-editor"'], [productEditor, 'id="l8-members-form"'],
  ] as const) {
    const page = await admin.request(url, {}, bindings);
    expect(page.status, url).toBe(200);
    expect(await page.text()).toContain(marker);
  }
});

it("names each corrupt bucket, skips the whole row and keeps the original bucket response byte-identical", async () => {
  const quote = await createQuote("Intake");
  const auction = await createAuction(quote, "Applications");
  const skipped: string[] = [];
  for (const raw of ["{", "{}", '{"groups":[{"field":"partial","op":"eq","value":true},{"field":"broken","op":"in"}]}']) {
    const bucket = await createBucket(auction, "Damaged", []);
    // Only the corrupt fixture bypasses the normal save route.
    sqlite.prepare("UPDATE leadgen_auction_buckets SET conditions_json = ? WHERE id = ?").run(raw, bucket.id);
    skipped.push(bucket.public_id);
  }
  await createBucket(auction, "Eligible", [{ field: "device", op: "eq", value: "mobile" }]);
  // #11 (C2): the catch-all is the auction's own "Everyone else" (always last).

  sqlite.prepare("PRAGMA query_only = ON").run();
  const bucketUrl = api + `/auctions/${auction.public_id}/buckets`;
  const before = await admin.request(bucketUrl, {}, bindings);
  expect(before.status).toBe(200);
  const bytes = await before.text();
  expect(JSON.parse(bytes).items).toHaveLength(5);
  const response = await admin.request(overview, {}, bindings);
  expect(response.status).toBe(200);
  expect(response.headers.get("X-Skipped-Buckets")?.split(", ")).toEqual(skipped);
  const editor = `/admin/leadgen/auction/${auction.public_id}/edit`;
  expect(await response.json()).toEqual({ splits: [{
    auction_public_id: auction.public_id, name: "Applications", kind: "lead",
    buckets: [
      { name: "Eligible", fields: [{ field: "device", label: "Device", op: "eq", values: ["mobile"] }] },
      { name: "Everyone else", fields: [] },
    ],
    links: { split: editor, funnel_rules: editor + "?tab=rules", offers: [] },
  }] });
  expect(await (await admin.request(bucketUrl, {}, bindings)).text()).toBe(bytes);
});

it("returns an empty overview on a database without splits", async () => {
  sqlite.prepare("PRAGMA query_only = ON").run();
  const response = await admin.request(overview, {}, bindings);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ splits: [] });
});
