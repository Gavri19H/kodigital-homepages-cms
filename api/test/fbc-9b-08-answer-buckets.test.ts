import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { LeadgenRuleConditionGroup } from "../src/admin/leadgen/db-types";
import { mintPublicId } from "../src/leadgen/ids";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Entity = { id: number; public_id: string };
type Funnel = { variants: Entity[] };
type Quote = Entity & { funnels: Funnel[] };
type Auction = Entity & { auction_name: string };
type Bucket = Entity & { name: string };

let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  sqlite = createDb();
  bindings = env(sqlite);
  // The fixture executes batches via run(). D1 returns rows for the bucket editor's batched SELECTs.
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

async function request<T = unknown>(method: string, path: string, status: number, body?: unknown): Promise<T> {
  const response = await admin.request("/api/admin/leadgen" + path, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, bindings);
  const json = await response.json();
  expect(response.status, method + " " + path + " " + JSON.stringify(json)).toBe(status);
  return json as T;
}

function createQuote(name: string) {
  return request<Quote>("POST", "/quotes", 201, { quote_name: name, activity: "quote_funnel", verticals: ["finance"] });
}

function createAuction(quote: Quote, name: string) {
  return request<Auction>("POST", "/auctions", 201, { quote_id: quote.id, auction_name: name, auction_type: "dynamic" });
}

function createBucket(auction: Auction, name: string, groups: LeadgenRuleConditionGroup[], enabled = true) {
  return request<Bucket>("POST", `/auctions/${auction.public_id}/buckets`, 201, { name, enabled, conditions_json: { groups } });
}

function assignAuction(funnel: Funnel, auction: Auction) {
  return request("PUT", `/variants/${funnel.variants[0]!.public_id}`, 200, { auction_id: auction.id });
}

function answerBuckets(id: string | number, status = 200) {
  return request("GET", `/dyn/l8/quotes/${id}/answer-buckets`, status);
}

function link(auction: Auction, bucket: Bucket, op: string) {
  return {
    auction_public_id: auction.public_id, auction_name: auction.auction_name,
    bucket_public_id: bucket.public_id, bucket_name: bucket.name, op,
    href: `/admin/leadgen/auction/${auction.public_id}/edit?tab=rules`,
  };
}

it("links each saved comparison to the buckets that read it across a quote's active versions", async () => {
  const quote = await createQuote("Financing");
  const first = await createAuction(quote, "Existing businesses");
  const second = await createAuction(quote, "New businesses");
  const section = await request<Entity>("POST", "/sections", 201, {
    section_name: "Business details", activity: "quote_funnel", vertical: "finance", headline_text: "Business details",
    content_json: { components: ["owns_business", "unread_answer"].map(field => ({
      type: "TwoButtonYesNo", question_id: field, question_key: field + "_key", internal_field: field, answer_type: "boolean",
    })) },
  });
  await request("PUT", `/variants/${quote.funnels[0]!.variants[0]!.public_id}`, 200, {
    auction_id: first.id, pages: [{ name: "Intake", slots: [{ kind: "fixed", section_id: section.id }] }],
  });
  const secondFunnel = await request<Funnel>("POST", `/quotes/${quote.public_id}/funnels`, 201, { funnel_name: "New applicants" });
  await assignAuction(secondFunnel, second);

  const owns: LeadgenRuleConditionGroup = { field: "owns_business", op: "eq", value: true };
  const qualified = await createBucket(first, "Qualified", [
    owns, owns,
    { field: "revenue", op: "range", from: 0, to: 5000 },
    { field: "credit_band", op: "in", values: [0, "0", "unsure"], or_group: "credit" },
    { field: "credit_checked", op: "eq", value: false, or_group: "credit" },
  ]);
  const paused = await createBucket(first, "Paused intake", [{ field: "owns_business", op: "eq", value: false }], false);
  const startup = await createBucket(second, "Startup", [
    owns, { ...owns, op: "neq" }, { field: "credit_band", op: "not_in", values: ["established"] },
  ]);

  sqlite.prepare("PRAGMA query_only = ON").run();
  const expected = { fields: [
    { field: "owns_business", values: [true], buckets: [link(first, qualified, "eq"), link(second, startup, "eq"), link(second, startup, "neq")] },
    { field: "revenue", values: [0, 5000], buckets: [link(first, qualified, "range")] },
    { field: "credit_band", values: [0, "0", "unsure"], buckets: [link(first, qualified, "in")] },
    { field: "credit_checked", values: [false], buckets: [link(first, qualified, "eq")] },
    { field: "owns_business", values: [false], buckets: [link(first, paused, "eq")] },
    { field: "credit_band", values: ["established"], buckets: [link(second, startup, "not_in")] },
  ] };
  expect(await answerBuckets(quote.public_id)).toEqual(expected);
  expect(await answerBuckets(quote.id)).toEqual(expected);
});

it("follows version assignments once per split and excludes archived versions, deleted buckets and catch-alls", async () => {
  const quote = await createQuote("Requested quote");
  const other = await createQuote("Other quote");
  const shared = await createAuction(other, "Reused split");
  const foreign = await createAuction(quote, "Used only by the other quote");
  const former = await createAuction(quote, "Previously used");
  await assignAuction(quote.funnels[0]!, shared);
  await assignAuction(other.funnels[0]!, foreign);
  const extra = await request<Funnel>("POST", `/quotes/${quote.id}/funnels`, 201, { funnel_name: "Same split" });
  await assignAuction(extra, shared);
  const retired = await request<Funnel>("POST", `/quotes/${quote.id}/funnels`, 201, { funnel_name: "Former version" });
  await assignAuction(retired, former);
  sqlite.prepare("UPDATE leadgen_funnel_variants SET status = 'archived' WHERE id = ?").run(retired.variants[0]!.id);

  const group: LeadgenRuleConditionGroup = { field: "employees", op: "gte", value: 10 };
  const kept = await createBucket(shared, "Employer", [group]);
  await createBucket(shared, "Everyone else", []);
  const deleted = await createBucket(shared, "Removed", [group]);
  await request("DELETE", `/auctions/${shared.public_id}/buckets/${deleted.public_id}`, 200);
  await createBucket(foreign, "Other quote's bucket", [group]);
  await createBucket(former, "Retired version's bucket", [group]);

  expect(await answerBuckets(quote.id)).toEqual({
    fields: [{ field: "employees", values: [10], buckets: [link(shared, kept, "gte")] }],
  });
});

it("names corrupt buckets by public ID, skips the whole row and still returns later valid buckets", async () => {
  const quote = await createQuote("Damaged conditions");
  const auction = await createAuction(quote, "Intake");
  await assignAuction(quote.funnels[0]!, auction);
  const skipped: string[] = [];
  for (const raw of ["{", "null", "{}", '{"groups":[{"field":"partial","op":"eq","value":"bad"},{"field":"bad","op":"in"}]}']) {
    const bad = await createBucket(auction, "Broken", []);
    sqlite.prepare("UPDATE leadgen_auction_buckets SET conditions_json = ? WHERE id = ?").run(raw, bad.id);
    skipped.push(bad.public_id);
  }
  const kept = await createBucket(auction, "Valid", [{ field: "revenue", op: "gt", value: 0 }]);
  sqlite.prepare("PRAGMA query_only = ON").run();
  expect(await answerBuckets(quote.public_id)).toEqual({
    fields: [{ field: "revenue", values: [0], buckets: [link(auction, kept, "gt")] }], skipped,
  });
});

it("returns an empty list for a known quote without a split and 404 for unknown quotes", async () => {
  const quote = await createQuote("Draft");
  expect(await answerBuckets(quote.id)).toEqual({ fields: [] });
  expect(await answerBuckets(mintPublicId("quote"), 404)).toEqual({ error: "Not Found" });
  expect(await answerBuckets("unknown", 404)).toEqual({ error: "Not Found" });
});
