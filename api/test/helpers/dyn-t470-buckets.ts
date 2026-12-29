import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../../src/admin/router";
import type { LeadgenRuleConditionGroup } from "../../src/admin/leadgen/db-types";
import { mintPublicId } from "../../src/leadgen/ids";
import { createDb, env, type SqliteDb } from "./x06-a2-sqlite";
export function buckets() {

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


  return async (field: string, values: string[]) => {
    const quote = await createQuote("Financing");
    const auction = await createAuction(quote,"Business");
    await assignAuction(quote.funnels[0]!, auction);
    const links = [];
    for (const value of values) {
      const bucket = await createBucket(auction, "Answer " + value, [{field,op:"eq",value}]);
      links.push(link(auction,bucket,"eq"));
    }
    const reply = await answerBuckets(quote.public_id) as {fields: {field:string,values:string[],buckets:unknown[]}[]};
    for(const [i,v] of values.entries()) expect(reply.fields).toContainEqual({field, values:[v], buckets:[links[i]]});
    return {quote,reply,links};
  };
}
