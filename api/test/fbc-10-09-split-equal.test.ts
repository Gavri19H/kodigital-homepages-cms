import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { casesForAuction, compareSplits, isolateOffersSql, publishedCases, sink, type SplitCase } from "../scripts/dyn-guard/split-equal";
import admin from "../src/admin/router";
import type { AuctionBucket } from "../src/leadgen/auction-buckets";
import * as ids from "../src/leadgen/ids";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
type Id = { id: number; public_id: string };
type Bucket = Omit<AuctionBucket, "conditions"> & { conditions_json: AuctionBucket["conditions"] };
type Offer = Id & { placements: Id[] };

function router(db: SqliteDb) {
  const bindings = env(db);
  const prepare = bindings.DB.prepare.bind(bindings.DB);
  // x06-a2-sqlite batches every statement via run(). D1 returns result
  // rows for the batched SELECTs in both readBuckets and loadAuctionBundle.
  bindings.DB.prepare = sql => {
    const stmt = prepare(sql);
    if (/^\s*SELECT\b/i.test(sql)) stmt.run = stmt.all.bind(stmt);
    return stmt;
  };
  return { async admin(method: string, path: string, body?: unknown) {
    const res = await admin.request(path, { method, headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body) }, bindings);
    return { status: res.status, json: await res.json() as Record<string, unknown> };
  } };
}

async function fixture(db: SqliteDb) {
  const io = router(db);
  async function save<T = Id>(method: string, path: string, body: unknown, status = 200): Promise<T> {
    const res = path.includes("/buckets")
      ? await io.admin(method, api + path, body) : await call(db, method, api + path, body);
    expect(res.status, method + " " + path + " " + JSON.stringify(res.json)).toBe(status);
    return res.json as T;
  }

  const scope = { activity: "quote_funnel", vertical: "finance" };
  const quote = await save<Id & { funnels: { variants: Id[] }[] }>("POST", "/quotes",
    { activity: scope.activity, quote_name: "Business loans", verticals: [scope.vertical] }, 201);
  const variant = quote.funnels[0]!.variants[0]!;
  const auction = await save("POST", "/auctions", { quote_id: quote.id, auction_name: "Loan offers" }, 201);
  const path = "/auctions/" + auction.public_id;
  // #11 (C2): a new auction comes with "Everyone else"; these splits are built
  // the way the live ones were, from no Buckets.
  const dropEveryoneElse = (auctionId: unknown) => {
    db.prepare("DELETE FROM leadgen_auction_bucket_shares WHERE bucket_id IN (SELECT id FROM leadgen_auction_buckets WHERE auction_id = ? AND name = 'Everyone else')").run(auctionId);
    db.prepare("DELETE FROM leadgen_auction_buckets WHERE auction_id = ? AND name = 'Everyone else'").run(auctionId);
  };
  dropEveryoneElse(auction.id);
  await save("PUT", "/variants/" + variant.public_id, { auction_id: auction.id });
  await save("POST", "/variants/" + variant.public_id + "/rules", { rule_type: "eligibility",
    conditions_json: { groups: [{ field: "state", op: "in", values: ["OH", "MS"] }] } }, 201);

  const offers: Offer[] = [];
  for (const dynamic of [true, false]) {
    const offer = await save<Offer>("POST", "/offers", { ...scope, offer_name: dynamic ? "Requested bid" : "Fixed bid",
      offer_type: dynamic ? "cpc" : "cpl", placements: ["default"], conversion_tracking_method: "s2s_postback",
      calls_provider_api: dynamic, bid_source: dynamic ? "response" : "static", cap_enabled: false,
      ...(!dynamic && { static_bid_value: 8, static_bid_currency: "USD", static_order: 1 }) }, 201);
    const offerPath = "/offers/" + offer.public_id;
    await save("PATCH", offerPath, { endpoint_staging: sink, endpoint_production: sink,
      ...(!dynamic && { banner_url_template: sink + "/card" }) });
    if (dynamic) {
      await save("POST", offerPath + "/payload-schemas", { schema_json: { version: 1, root: { type: "object", children: [] } },
        carrier_parse_json: { carriers_path: "carriers", fields: { carrier_name: "name", bid: "bid", click_url: "url" } } }, 201);
      // This is the admin Test button on an in-memory row. A 200 from our
      // fetch stand-in records the durable passed verdict for this offer.
      await save("POST", offerPath + "/test", { environment: "production", sample_answers: {} });
    }
    offers.push(offer);
  }
  const placements = offers.map((o, static_order) => ({ offer_placement_id: o.placements[0]!.id, static_order }));
  await save("PUT", path + "/offers", { offers: placements });
  const shares = [{ name: "First", share_pct: 60 }, { name: "Second", share_pct: 40 }];
  const conditions = { groups: [{ field: "revenue", op: "gte", value: 100_000 },
    { field: "business", op: "in", values: ["company", "partnership"] }] };
  // #11 (C2): the catch-all first (it stays last); "Qualified" goes above it
  const fallback = await save<Bucket>("POST", path + "/buckets", { name: "Not qualified", shares }, 201);
  const qualified = await save<Bucket>("POST", path + "/buckets", { name: "Qualified", conditions_json: conditions, shares }, 201);
  for (const [i, share] of qualified.shares.entries()) {
    await save("POST", path + "/rules", { action: "waterfall", share_id: share.public_id,
      tiers: [{ offer_ids: [offers[i]!.id] }, { offer_ids: [offers[1 - i]!.id] }] }, 201);
  }
  await save("POST", path + "/rules", { rule_level: "offer", action: "exclude", target_offer_id: offers[0]!.id,
    share_id: fallback.shares[0]!.public_id }, 201);

  // The published auction has a catch-all. Keep the genuine no-match path
  // on a separate unpublished auction, sharing a name to exercise ID coverage.
  const local = await save("POST", "/auctions", { quote_id: quote.id, auction_name: "Local no-match" }, 201);
  const localPath = "/auctions/" + local.public_id;
  await save("PUT", localPath + "/offers", { offers: placements });
  const conditional = await save<Bucket>("POST", localPath + "/buckets", { name: "Qualified", conditions_json: conditions }, 201);
  // #11 (C2): the Admin keeps a catch-all last; the genuine no-match auction is made directly.
  dropEveryoneElse(local.id);
  return { io, save, auction, path, variant, offers, placements, qualified, fallback, local, conditional };
}

function plan(db: SqliteDb, dir: string, variant: Id) {
  const write = (key: string, value: unknown) => writeFileSync(join(dir, key + ".json"), JSON.stringify(value));
  for (const table of ["leadgen_funnel_variants", "leadgen_auctions", "leadgen_auction_buckets", "leadgen_auction_bucket_shares", "leadgen_funnel_rules"]) {
    write(table, db.prepare("SELECT * FROM " + table).all());
  }
  // Two tenant pages use the same version.
  write("manifest", { published_pages: [{ variant_ids: [variant.id] }, { variant_ids: [variant.id] }] });
  return publishedCases(dir);
}

describe("contract §1 measure 5, L10-09 — traffic split equality", () => {
  let oldDb: SqliteDb, newDb: SqliteDb, temp: string;
  let a: Awaited<ReturnType<typeof fixture>>, b: typeof a, cases: SplitCase[];
  const partner = vi.fn(async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== sink) throw new Error("Unexpected provider destination");
    return Response.json({ carriers: [{ name: "Fixture lender", bid: 12, url: sink + "/card" }] });
  });
  beforeEach(async () => {
    vi.stubGlobal("fetch", partner);
    oldDb = createDb();
    newDb = createDb();
    temp = mkdtempSync(join(tmpdir(), "split-equal-test-"));
    // The two real admin creates need the same public IDs, as a snapshot
    // copy would have. Restore the mint before comparing the two handlers.
    let serial = 0;
    const mint = vi.spyOn(ids, "mintPublicId").mockImplementation(kind =>
      ids.PUBLIC_ID_PREFIXES[kind] + String(++serial).padStart(26, "0"));
    a = await fixture(oldDb);
    serial = 0;
    b = await fixture(newDb);
    mint.mockRestore();
    cases = plan(oldDb, temp, a.variant);
    partner.mockClear();
  });
  afterEach(() => {
    const destinations = partner.mock.calls.map(([value]) => value instanceof Request ? value.url : String(value));
    oldDb.close();
    newDb.close();
    rmSync(temp, { recursive: true, force: true });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    partner.mockClear();
    expect(destinations.every(url => url === sink)).toBe(true);
  });

  it("observes both natural buckets, all four forced shares and the ordered offers from the real simulators", async () => {
    const report = await compareSplits(a.io, b.io, cases);
    expect(report.differences).toEqual([]);
    expect(report.equal).toBe(true);
    expect(report.cases).toHaveLength(6);
    expect(report.buckets_covered).toEqual({ Qualified: [3, 3], "Not qualified": [3, 3] });
    const natural = report.cases.filter(c => !c.input.bucket_id);
    expect(natural[0]!.input.context).toEqual({ state: "OH" });
    expect(natural[0]!.input.sample_answers).toEqual({ revenue: 100_000, business: "company" });
    expect(natural.map(c => c.old.result!.bucket)).toMatchObject([
      { bucket_id: a.qualified.public_id, source: "turns" }, { bucket_id: a.fallback.public_id, source: "turns" },
    ]);
    const forced = report.cases.filter(c => c.input.share_id);
    expect(forced.map(c => c.new.result!.bucket!.share_id)).toEqual([...a.qualified.shares, ...a.fallback.shares].map(s => s.public_id));
    expect(forced.slice(0, 2).map(c => c.new.result!.banners)).toEqual(a.offers.map(o => [o.public_id]));
    expect(forced[2]!.new.result!.offers_excluded).toEqual([{ offer_id: a.offers[0]!.public_id, reason: expect.any(String) }]);
    expect(natural[0]!.old.result!.offers_considered.map(o => o.offer_id)).toEqual(a.offers.map(o => o.public_id));
    expect(partner).toHaveBeenCalled();
    expect(Object.keys(report.engine_files)).toContain("src/public/leadgen/auction/engine.ts");
    for (const file of Object.values(report.engine_files)) {
      expect(file.old_sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(file.old_sha256).toBe(file.new_sha256);
    }
    for (const db of [oldDb, newDb]) expect(db.prepare("SELECT * FROM leadgen_auction_share_turns").all()).toEqual([]);
  });

  it("reports a changed percentage even when both copies still choose the same share", async () => {
    await b.save("PATCH", b.path + "/buckets/" + b.qualified.public_id, {
      shares: b.qualified.shares.map((s, i) => ({ public_id: s.public_id, name: s.name, share_pct: i === 0 ? 55 : 45 })),
    });
    const report = await compareSplits(a.io, b.io, cases);
    expect(report.equal).toBe(false);
    const first = report.cases.find(c => c.input.share_id === a.qualified.shares[0]!.public_id)!;
    expect(first).toMatchObject({ equal: false, old: { result: { bucket: { share_pct: 60 } } }, new: { result: { bucket: { share_pct: 55 } } } });
    expect(first.old.result!.bucket!.share_id).toBe(first.new.result!.bucket!.share_id);
    expect(report.differences).toContainEqual(expect.objectContaining({ case: report.cases.indexOf(first) + 1, problem: "bucket differs" }));
    expect(report.cases.filter(c => c.old.result!.bucket!.bucket_id === a.fallback.public_id).every(c => c.equal)).toBe(true);
  });

  it("builds a multi-select answer when a published version and a bucket require different selections", async () => {
    for (const copy of [a, b]) await copy.save("POST", "/variants/" + copy.variant.public_id + "/rules",
      { rule_type: "auction_entry", conditions_json: { groups: [{ field: "business", op: "eq", value: "registered" }] } }, 201);
    const report = await compareSplits(a.io, b.io, plan(oldDb, temp, a.variant));
    expect(report.differences).toEqual([]);
    const hit = report.cases.find(c => c.input.expected_bucket_id === a.qualified.public_id)!;
    expect(hit.input.sample_answers.business).toEqual(expect.arrayContaining(["registered", "company"]));
    expect(hit.new.result!.bucket!.source).toBe("turns");
  });

  it("fails uncovered buckets by auction and ID, even if every supplied reply agrees", async () => {
    const onlyQualified = cases.filter(c => c.expected_bucket_id === a.qualified.public_id);
    const report = await compareSplits(a.io, b.io, onlyQualified);
    expect(report.cases[0]!.equal).toBe(true);
    expect(report.equal).toBe(false);
    expect(report.buckets_covered["Not qualified"]).toEqual([0, 0]);
    expect(report.differences.some(d => d.problem.includes(a.fallback.public_id))).toBe(true);
    const forcedOnly = await compareSplits(a.io, b.io, cases.filter(c => c.share_id));
    expect(forcedOnly.equal).toBe(false);
    expect(forcedOnly.differences.some(d => d.problem.includes("by answers"))).toBe(true);
  });

  it("proves a real no-match on the local auction without a catch-all", async () => {
    const bucket = { ...a.conditional, conditions: a.conditional.conditions_json };
    const localCases = casesForAuction(a.local.public_id, [bucket]);
    const report = await compareSplits(a.io, b.io, [...cases, ...localCases]);
    expect(report.differences).toEqual([]);
    expect(report.equal).toBe(true);
    const miss = report.cases.find(c => c.input.expected_bucket_id === null)!;
    for (const side of [miss.old, miss.new]) {
      expect(side.result!.bucket).toMatchObject({ matched: false, bucket_id: null, share_id: null });
      expect(side.result!.offers_considered).toHaveLength(2);
    }
    const hidden = await compareSplits(a.io, b.io, [...cases, miss.input]);
    expect(hidden.buckets_covered.Qualified).toEqual([3, 3]);
    expect(hidden.equal).toBe(false);
    expect(hidden.differences.some(d => d.problem.includes(a.conditional.public_id))).toBe(true);
  });

  it("detects an offer-order change independently of bucket and share IDs", async () => {
    await b.save("PUT", b.path + "/offers", { offers: b.placements.map(p => ({ ...p, static_order: 1 - p.static_order })) });
    const report = await compareSplits(a.io, b.io, cases);
    expect(report.equal).toBe(false);
    const first = report.cases[0]!;
    expect(first.old.result!.bucket).toEqual(first.new.result!.bucket);
    expect(first.old.result!.offers_considered).toEqual([...first.new.result!.offers_considered].reverse());
    expect(report.differences[0]!.problem).toContain("offers_considered differs");
  });

  it("compares the simulator's send-only exclusion and detects a change in reason with the same offer order", async () => {
    const path = "/offers/" + a.offers[0]!.public_id;
    for (const copy of [a, b]) await copy.save("PATCH", path, { offer_type: "cpl", bid_source: "static",
      static_bid_value: 12, static_bid_currency: "USD", static_logo_url: sink + "/logo", static_headline: "Fixture lender",
      send_only_json: { display: "send_only", accept: { kind: "any_ok" } } });
    const same = await compareSplits(a.io, b.io, cases);
    expect(same.differences).toEqual([]);
    expect(same.cases[0]!.old.result!.offers_excluded).toContainEqual({ offer_id: a.offers[0]!.public_id, reason: "send_only_not_sent_simulator" });
    await b.save("PATCH", path, { endpoint_staging: null });
    const changed = await compareSplits(a.io, b.io, cases);
    const first = changed.cases[0]!;
    expect(changed.equal).toBe(false);
    expect(first.new.result!.offers_excluded).toContainEqual({ offer_id: a.offers[0]!.public_id, reason: "endpoint_missing" });
    expect(first.new.result!.offers_considered).toEqual(first.old.result!.offers_considered);
    expect(first.new.result!.banners).toEqual(first.old.result!.banners);
    expect(changed.differences[0]!.problem).toBe("offers_excluded differs");
    expect(partner).not.toHaveBeenCalled();
  });

  it("refuses an external endpoint before either side simulates and rewrites configured URLs on the local copy", async () => {
    await b.save("PATCH", "/offers/" + b.offers[0]!.public_id, { endpoint_production: "https://partner.invalid/unreachable" });
    const oldAdmin = vi.spyOn(a.io, "admin"), newAdmin = vi.spyOn(b.io, "admin");
    const refused = await compareSplits(a.io, b.io, cases);
    expect(refused.equal).toBe(false);
    expect(refused.differences[0]!.problem).toContain("Unsafe endpoint_production");
    for (const spy of [oldAdmin, newAdmin]) expect(spy.mock.calls.some(([method]) => method === "POST")).toBe(false);
    expect(partner).not.toHaveBeenCalled();
    await b.save("PATCH", "/offers/" + b.offers[1]!.public_id, { endpoint_staging: null });
    newDb.prepare(isolateOffersSql).run();
    expect(newDb.prepare("SELECT endpoint_production FROM leadgen_offers WHERE id = ?").get(b.offers[0]!.id)).toEqual({ endpoint_production: sink });
    expect(newDb.prepare("SELECT endpoint_staging FROM leadgen_offers WHERE id = ?").get(b.offers[1]!.id)).toEqual({ endpoint_staging: null });
    expect((await compareSplits(a.io, b.io, cases)).equal).toBe(true);
  });

  it("fails equal simulator results when the recursive engine file inventories differ", async () => {
    const nested = "src/public/leadgen/auction/nested";
    mkdirSync(join(temp, nested), { recursive: true });
    writeFileSync(join(temp, nested, "extra.ts"), "// synthetic hash input");
    const changed = "src/public/leadgen/auction/engine.ts";
    writeFileSync(join(temp, changed), "// synthetic file at the same relative path");
    const report = await compareSplits(a.io, { ...b.io, apiDir: temp }, cases);
    expect(report.cases.every(c => c.equal)).toBe(true);
    expect(report.equal).toBe(false);
    expect(report.engine_files[nested + "/extra.ts"]).toEqual({ old_sha256: null, new_sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(report.engine_files["src/leadgen/auction-core.ts"]!.new_sha256).toBeNull();
    expect(report.engine_files[changed]!.old_sha256).not.toBe(report.engine_files[changed]!.new_sha256);
  });
});
