// F27 (migration 0084) — Auction Buckets.
//
// OWNER 2026-12-07 (Ido, plan "Auction Buckets", "final"): a visitor who
// finishes the funnel goes to the FIRST Bucket their answers match; inside it
// the shares take turns by % (the share furthest behind its % gets the next
// visitor); that share's own Rules set runs. An Auction without Buckets runs
// exactly as before.
//
// Covered here:
//   A. the pure placement (auction-buckets.ts): exact counts for 50/50 and
//      3-way shares, first-match order, no match, a catch-all, reload memory,
//      a Bucket edit restarting the count, the unreadable-counts fallback,
//      a forced (Simulator) share;
//   B. the Admin API: first Bucket moves the rules (share_id only), checks,
//      revision rules, order, delete, rules saved per share;
//   C. the cache guard: a Bucket edit never changes leadgen_auctions nor any
//      source the every-minute cache safety net fingerprints;
//   D. the real results request (/lg/attempt → POST /lg/auction) over a
//      node:sqlite D1 with every migration: placement, turn counts, reload,
//      changed answers, edit restarts, no match, the log's bucket_json +
//      timing_json, and the speed rule — the same number of database round
//      trips with and without Buckets.

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import app from "../src/index";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import {
  decideBucket,
  matchBucket,
  pickShareByTurns,
  pickShareFallback,
  type AuctionBucket,
  type AuctionShare,
} from "../src/leadgen/auction-buckets";

// ---------------------------------------------------------------------------
// A. Pure placement
// ---------------------------------------------------------------------------

// #11 (0097): every share carries its settings; placement never reads them.
const SHARE_SETTINGS: AuctionShare["settings"] = {
  timeout_ms: 2500, winner_logic: "highest_bid", floor_type: "percentage_of_max", floor_value: 10, floor_counts: "all",
  mixed_payout_warn: 1, multi_offer: "disabled", surface_static_bid_offers: 1, show_at_most: 5, per_offer_at_most: 3,
  backfill: "disabled", backfill_trigger: "on_slot_exhaustion", backfill_source_offer_id: null,
};

function share(id: number, pct: number, position = id): AuctionShare {
  return { id, public_id: `lgas_${String(id).padStart(26, "0")}`, name: `Share ${id}`, share_pct: pct, position, settings: SHARE_SETTINGS };
}

function bucket(id: number, shares: AuctionShare[], opts: Partial<AuctionBucket> = {}): AuctionBucket {
  return {
    id,
    public_id: `lgab_${String(id).padStart(26, "0")}`,
    name: `Bucket ${id}`,
    conditions: null,
    position: id,
    enabled: true,
    revision: 1,
    shares,
    ...opts,
  };
}

// Visitors arriving one after another, each counted before the next.
function runTurns(shares: AuctionShare[], visitors: number): { counts: Record<string, number>; worstDrift: number } {
  const counts: Record<string, number> = {};
  const total = shares.reduce((s, x) => s + x.share_pct, 0);
  let worstDrift = 0;
  for (let n = 1; n <= visitors; n++) {
    const pick = pickShareByTurns(shares, counts)!;
    counts[String(pick.id)] = (counts[String(pick.id)] ?? 0) + 1;
    for (const s of shares) worstDrift = Math.max(worstDrift, Math.abs((counts[String(s.id)] ?? 0) - (s.share_pct / total) * n));
  }
  return { counts, worstDrift };
}

describe("F27 placement — taking turns keeps every share exact", () => {
  it("50/50: after every visitor the shares are within 1 visitor of 50%; 100 visitors → exactly 50/50", () => {
    const { counts, worstDrift } = runTurns([share(1, 50), share(2, 50)], 100);
    expect(counts).toEqual({ "1": 50, "2": 50 });
    expect(worstDrift).toBeLessThanOrEqual(1);
  });

  it("3-way 50/30/20 over 1,000 visitors: exactly 500/300/200, never more than 1 visitor off along the way", () => {
    const { counts, worstDrift } = runTurns([share(1, 50), share(2, 30), share(3, 20)], 1000);
    expect(counts).toEqual({ "1": 500, "2": 300, "3": 200 });
    expect(worstDrift).toBeLessThan(1);
  });

  it("the first visitor goes to the first share in Admin order (ties go to the first)", () => {
    expect(pickShareByTurns([share(2, 50, 2), share(1, 50, 1)], {})?.id).toBe(1);
  });
});

describe("F27 placement — which Bucket", () => {
  const q = { groups: [{ field: "a1", op: "eq" as const, value: true }] };
  const qualified = bucket(1, [share(11, 100)], { conditions: q });
  const everyone = bucket(2, [share(21, 100)]);

  it("the FIRST Bucket in order whose conditions match wins; a no-condition Bucket catches everyone else", () => {
    expect(matchBucket([everyone, qualified].map((b, i) => ({ ...b, position: b.id })), { a1: true })?.id).toBe(1);
    expect(matchBucket([qualified, everyone], { a1: false })?.id).toBe(2);
    // order is the Admin position, not the array order
    expect(matchBucket([{ ...everyone, position: 1 }, { ...qualified, position: 2 }], { a1: true })?.id).toBe(2);
  });

  it("no Bucket matches → null (the Auction runs with no rules)", () => {
    expect(matchBucket([qualified], { a1: false })).toBeNull();
    expect(matchBucket([qualified], {})).toBeNull(); // a missing answer never satisfies a condition
    expect(decideBucket({ buckets: [qualified], context: {}, visitorKey: "v", counts: {}, stored: null })).toBeNull();
  });

  it("a turned-off Bucket, or one with no live share, is passed over", () => {
    expect(matchBucket([{ ...qualified, enabled: false }, everyone], { a1: true })?.id).toBe(2);
    expect(matchBucket([{ ...qualified, shares: [] }, everyone], { a1: true })?.id).toBe(2);
  });
});

describe("F27 placement — reloads, edits, unreadable counts, the Simulator", () => {
  const b = bucket(1, [share(11, 50), share(12, 50)], { revision: 3 });

  it("a reload keeps the visitor's share and is NOT counted again", () => {
    const d = decideBucket({ buckets: [b], context: {}, visitorKey: "v", counts: { "11": 0, "12": 9 }, stored: { bucket_id: 1, bucket_revision: 3, share_id: 12 } });
    expect(d).toMatchObject({ source: "memory", counted: false });
    expect(d?.share.id).toBe(12);
  });

  it("after the Bucket was edited (new revision) the visitor takes a fresh turn, counted", () => {
    const d = decideBucket({ buckets: [b], context: {}, visitorKey: "v", counts: { "11": 0, "12": 9 }, stored: { bucket_id: 1, bucket_revision: 2, share_id: 12 } });
    expect(d).toMatchObject({ source: "turns", counted: true });
    expect(d?.share.id).toBe(11);
    expect(d?.counts).toEqual({ "11": 0, "12": 9 });
  });

  it("a remembered share of ANOTHER Bucket (the answers changed) is ignored", () => {
    const d = decideBucket({ buckets: [b], context: {}, visitorKey: "v", counts: {}, stored: { bucket_id: 7, bucket_revision: 3, share_id: 12 } });
    expect(d).toMatchObject({ source: "turns", counted: true });
  });

  it("counts that can't be read → a %-weighted pick by the visitor key: same visitor same share, ~50/50 over 10,000", () => {
    let first = 0;
    for (let i = 0; i < 10000; i++) {
      const a = pickShareFallback(b, `visitor-${i}`)!;
      expect(pickShareFallback(b, `visitor-${i}`)!.id).toBe(a.id);
      if (a.id === 11) first++;
    }
    expect(Math.abs(first / 100 - 50)).toBeLessThan(2);
    expect(pickShareFallback(b, "")?.id).toBe(11);
    expect(decideBucket({ buckets: [b], context: {}, visitorKey: "x", counts: null, stored: null })).toMatchObject({ source: "fallback", counted: true });
  });

  it("the Simulator can force a Bucket and a share; a forced run is never counted", () => {
    const other = bucket(2, [share(21, 100)], { conditions: { groups: [{ field: "a1", op: "eq", value: true }] } });
    const d = decideBucket({
      buckets: [b, other],
      context: {},
      visitorKey: "v",
      counts: {},
      stored: null,
      forcedBucketPublicId: other.public_id,
      forcedSharePublicId: other.shares[0]!.public_id,
    });
    expect(d?.bucket.id).toBe(2);
    expect(d).toMatchObject({ source: "forced", counted: false });
  });
});

// ---------------------------------------------------------------------------
// Harness: node:sqlite D1 with every migration from 0036 on. Unlike the older
// shims, batch() returns each statement's rows like real D1 does, so the
// results request takes its one-round-trip path.
// ---------------------------------------------------------------------------

type SqliteStatement = { run(...p: unknown[]): unknown; get(...p: unknown[]): unknown; all(...p: unknown[]): unknown[] };
type SqliteDb = { prepare(sql: string): SqliteStatement; close(): void; [m: string]: unknown };
type DatabaseSyncCtor = new (path: string) => SqliteDb;

function loadDatabaseSync(): DatabaseSyncCtor | null {
  try {
    return (createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: DatabaseSyncCtor }).DatabaseSync;
  } catch {
    return null;
  }
}
function runSql(sdb: SqliteDb, sql: string): void {
  (sdb["exec"] as (s: string) => void)(sql);
}
const READER = /^\s*(SELECT|WITH)\b/i;
// D1 accepts numbered parameters (`?1` used twice, bound once); node:sqlite
// wants one value per placeholder, so spell them out.
function numberedToPlain(sql: string, binds: unknown[]): { sql: string; binds: unknown[] } {
  if (!/\?\d/.test(sql)) return { sql, binds };
  const out: unknown[] = [];
  const text = sql.replace(/\?(\d+)/g, (_m, n: string) => {
    out.push(binds[Number(n) - 1]);
    return "?";
  });
  return { sql: text, binds: out };
}

function d1FromSqlite(sdb: SqliteDb): D1Database {
  return {
    prepare(rawSql: string) {
      let sql = rawSql;
      let binds: unknown[] = [];
      const stmt = {
        bind(...a: unknown[]) {
          ({ sql, binds } = numberedToPlain(rawSql, a));
          return stmt;
        },
        async first<T = unknown>(): Promise<T | null> {
          return (sdb.prepare(sql).get(...binds) ?? null) as T | null;
        },
        async all<T = unknown>() {
          return { results: sdb.prepare(sql).all(...binds) as T[], success: true, meta: { duration: 0 } };
        },
        async run() {
          if (READER.test(sql)) return { results: sdb.prepare(sql).all(...binds), success: true, meta: { duration: 0, changes: 0 } };
          const r = sdb.prepare(sql).run(...binds) as { changes?: number; lastInsertRowid?: number | bigint };
          return { results: [], success: true, meta: { duration: 0, changes: Number(r?.changes ?? 0), last_row_id: Number(r?.lastInsertRowid ?? 0) } };
        },
      };
      return stmt;
    },
    async batch(statements: Array<{ run(): Promise<unknown> }>) {
      runSql(sdb, "BEGIN");
      const results: unknown[] = [];
      try {
        for (const s of statements) results.push(await s.run());
        runSql(sdb, "COMMIT");
      } catch (err) {
        runSql(sdb, "ROLLBACK");
        throw err;
      }
      return results;
    },
  } as unknown as D1Database;
}
function makeKvStub(): KVNamespace {
  const store = new Map<string, string>();
  return {
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async getWithMetadata(key: string) {
      return { value: store.get(key) ?? null, metadata: null };
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
    async list() {
      return { keys: [...store.keys()].map((name) => ({ name })), list_complete: true, cursor: "" };
    },
  } as unknown as KVNamespace;
}

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(TEST_DIR, "..", "migrations");
const TENANT_HOST = "loans.example.com";
const TENANT_ORIGIN = `http://${TENANT_HOST}`;
const API = "/api/admin/leadgen";
const DatabaseSync = loadDatabaseSync();
const describeDb = DatabaseSync === null ? describe.skip : describe;

interface Offer {
  id: number;
  public_id: string;
}
interface Fixture {
  sdb: SqliteDb;
  env: Env;
  auction: { id: number; public_id: string };
  variant: { id: number; public_id: string };
  fundera: Offer;
  fora: Offer;
  honest: Offer;
}

function insertStaticOffer(sdb: SqliteDb, auctionId: number, name: string, provider: string, bid: number, order: number): Offer {
  const publicId = mintPublicId("offer");
  const host = provider.toLowerCase().replace(/\s+/g, "");
  sdb
    .prepare(
      `INSERT INTO leadgen_offers
         (public_id, offer_name, provider, activity, vertical, conversion_tracking_method, offer_type,
          calls_provider_api, bid_source, request_execution_mode, static_bid_value, static_bid_currency,
          static_fallback_banner_url, banner_url_template, status)
       VALUES (?, ?, ?, 'quote_funnel', 'life', 's2s_postback', 'cpl', 0, 'static', 'server', ?, 'USD', ?, ?, 'active')`,
    )
    .run(publicId, name, provider, bid, `https://www.${host}.example/apply`, `https://www.${host}.example/apply?sub={click_id}`);
  const id = (sdb.prepare("SELECT id FROM leadgen_offers WHERE public_id = ?").get(publicId) as { id: number }).id;
  const placementPublic = mintPublicId("offer_placement");
  sdb.prepare("INSERT INTO leadgen_offer_placements (public_id, offer_id, placement_id, is_default) VALUES (?, ?, ?, 1)").run(placementPublic, id, `plc-${host}`);
  const placementId = (sdb.prepare("SELECT id FROM leadgen_offer_placements WHERE public_id = ?").get(placementPublic) as { id: number }).id;
  sdb
    .prepare("INSERT INTO leadgen_auction_offers (auction_id, offer_placement_id, offer_id, static_order, static_bid_override, enabled) VALUES (?, ?, ?, ?, NULL, 1)")
    .run(auctionId, placementId, id, order);
  return { id, public_id: publicId };
}

function seed(opts: { before0084?: boolean } = {}): Fixture {
  const sdb = new (DatabaseSync as DatabaseSyncCtor)(":memory:");
  runSql(
    sdb,
    "CREATE TABLE sites (id TEXT PRIMARY KEY, name TEXT, domain TEXT, vertical_slug TEXT, status TEXT, content_version INTEGER DEFAULT 1, settings_version INTEGER DEFAULT 1);" +
      "CREATE TABLE domains (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT, hostname TEXT, status TEXT);" +
      "CREATE TABLE articles (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT, title TEXT, seo_title TEXT);" +
      "CREATE TABLE verticals (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT, name TEXT, display_order INTEGER NOT NULL DEFAULT 0);" +
      "CREATE TABLE cache_purge_log (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT, hostname TEXT, action TEXT NOT NULL, status TEXT NOT NULL, dry_run INTEGER NOT NULL DEFAULT 1, allow_route_mutation INTEGER NOT NULL DEFAULT 0, payload TEXT, response TEXT, created_at INTEGER NOT NULL DEFAULT (unixepoch()));" +
      "CREATE TABLE media (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT);" +
      `INSERT INTO sites (id, name, domain, vertical_slug, status) VALUES ('site-1','Site One','${TENANT_HOST}','insurance','active');` +
      `INSERT INTO domains (site_id, hostname, status) VALUES ('site-1','${TENANT_HOST}','active');`,
  );
  for (const f of readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f) && Number(f.slice(0, 4)) >= 36).sort()) {
    if (opts.before0084 === true && Number(f.slice(0, 4)) >= 84) continue;
    runSql(sdb, readFileSync(join(MIGRATIONS_DIR, f), "utf8"));
  }
  const env = {
    DB: d1FromSqlite(sdb),
    CACHE: makeKvStub(),
    MEDIA: {} as R2Bucket,
    APP_ENV: "test",
    ADMIN_HOST: "cms.kodigital.app",
    ADMIN_BASE_URL: "https://cms.kodigital.app",
    ADMIN_BASE_PATH: "/admin",
    CACHE_API_ENABLED: "false",
    DEV_BYPASS_AUTH: "true",
    LEADGEN_CONFIG_SIGNING_KEY: "f27-buckets-signing-key-test-only",
  } as unknown as Env;

  const quotePublic = mintPublicId("quote");
  sdb.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json, status) VALUES (?, 'SMB Loans', 'quote_funnel', '[\"life\"]', 'active')").run(quotePublic);
  const quoteId = (sdb.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quotePublic) as { id: number }).id;
  const auctionPublic = mintPublicId("auction");
  sdb
    .prepare(
      `INSERT INTO leadgen_auctions
         (public_id, auction_name, auction_type, winner_logic, floor_type, floor_value, multi_offer,
          surface_static_bid_offers, banner_slots_count, max_carriers_per_offer, max_total_carriers,
          backfill, backfill_trigger, remove_clicked_offers, removal_scope, timeout_ms, carrier_normalization_version, status)
       VALUES (?, 'A Bussines loans', 'dynamic', 'highest_bid', 'percentage_of_max', 10, 'enabled', 1, 5, 3, 10,
               'disabled', 'on_slot_exhaustion', 1, 'offer', 2500, 1, 'active')`,
    )
    .run(auctionPublic);
  const auctionId = (sdb.prepare("SELECT id FROM leadgen_auctions WHERE public_id = ?").get(auctionPublic) as { id: number }).id;
  const sectionPublic = mintPublicId("section");
  const comp = { type: "TwoButtonYesNo", question_id: "q_a1", question_key: "a1", internal_field: "a1", answer_type: "boolean" };
  sdb
    .prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, continue_mode, address_validation_enabled, status) VALUES (?, 'a1', 'quote_funnel', 'life', 'Headline', ?, 'button', 0, 'active')")
    .run(sectionPublic, JSON.stringify({ components: [comp] }));
  const sectionId = (sdb.prepare("SELECT id FROM leadgen_sections WHERE public_id = ?").get(sectionPublic) as { id: number }).id;
  const funnelPublic = mintPublicId("funnel");
  sdb.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, display_order) VALUES (?, ?, 'Business Loans Match', 'active', 1)").run(funnelPublic, quoteId);
  const funnelId = (sdb.prepare("SELECT id FROM leadgen_funnels WHERE public_id = ?").get(funnelPublic) as { id: number }).id;
  const variantPublic = mintPublicId("funnel_variant");
  sdb
    .prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label, traffic_allocation_bp, funnel_design_id, status, content_version, auction_id) VALUES (?, ?, 'A', 10000, 'default', 'active', 1, ?)")
    .run(variantPublic, funnelId, auctionId);
  const variantId = (sdb.prepare("SELECT id FROM leadgen_funnel_variants WHERE public_id = ?").get(variantPublic) as { id: number }).id;
  sdb.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, quote_id, section_id, position) VALUES (?, NULL, ?, 0)").run(variantId, sectionId);
  sdb.prepare("UPDATE leadgen_quotes SET default_funnel_id = ? WHERE id = ?").run(funnelId, quoteId);
  sdb.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('site-1', ?, 1, NULL)").run(quoteId);
  const fundera = insertStaticOffer(sdb, auctionId, "Alderway - Tier 1", "Alderway", 30, 0);
  const fora = insertStaticOffer(sdb, auctionId, "Fora - Tier 3", "Fora", 200, 1);
  const honest = insertStaticOffer(sdb, auctionId, "Honest Loans - OW", "Honest Loans", 212, 2);
  return {
    sdb,
    env,
    auction: { id: auctionId, public_id: auctionPublic },
    variant: { id: variantId, public_id: variantPublic },
    fundera,
    fora,
    honest,
  };
}

async function api(f: Fixture, method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await admin.request(
    `${API}${path}`,
    body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    f.env,
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

const QUALIFIED = { groups: [{ field: "a1", op: "eq", value: true }] };

interface BucketJson {
  id: number;
  public_id: string;
  revision: number;
  shares: Array<{ id: number; public_id: string; name: string; share_pct: number; rule_count: number; visitors_since_edit: number }>;
}

// The live Business Loans shape: "Qualified" (two waterfalls, 50/50) and
// "Not qualified" (no conditions; hide Alderway and Fora).
async function buildBusinessLoansBuckets(f: Fixture): Promise<{ qualified: BucketJson; notQualified: BucketJson }> {
  const a = f.auction.public_id;
  // #11 (C2): the last Bucket catches everyone else, so the catch-all comes
  // first; "Qualified" is then added above it.
  const n = await api(f, "POST", `/auctions/${a}/buckets`, { name: "Not qualified", shares: [{ name: "Not qualified", share_pct: 100 }] });
  expect(n.status, JSON.stringify(n.json)).toBe(201);
  const notQualified = n.json as unknown as BucketJson;
  const q = await api(f, "POST", `/auctions/${a}/buckets`, {
    name: "Qualified",
    conditions_json: QUALIFIED,
    shares: [
      { name: "Alderway first", share_pct: 50 },
      { name: "Fora first", share_pct: 50 },
    ],
  });
  expect(q.status, JSON.stringify(q.json)).toBe(201);
  const qualified = q.json as unknown as BucketJson;
  for (const [s, first] of [
    [qualified.shares[0]!, f.fundera],
    [qualified.shares[1]!, f.fora],
  ] as const) {
    const w = await api(f, "POST", `/auctions/${a}/rules`, {
      action: "waterfall",
      share_id: s.public_id,
      tiers: [{ offer_ids: [first.id] }, { offer_ids: [f.honest.id] }],
      conditions_json: QUALIFIED,
    });
    expect(w.status, JSON.stringify(w.json)).toBe(201);
  }
  for (const target of [f.fundera, f.fora]) {
    const x = await api(f, "POST", `/auctions/${a}/rules`, {
      rule_level: "offer",
      action: "exclude",
      target_offer_id: target.id,
      share_id: notQualified.shares[0]!.public_id,
    });
    expect(x.status, JSON.stringify(x.json)).toBe(201);
  }
  return { qualified, notQualified };
}

interface Attempt {
  funnel_attempt_id: string;
  signed_config_token: string;
  session_id: string;
  section_order_hash: string;
}
interface Reply {
  status: string;
  banners: Array<{ offer_public_id: string }>;
  auction_instance_id: string;
}
interface LogRow {
  bucket_json: string | null;
  timing_json: string | null;
  waterfall_json: string | null;
}

async function startAttempt(f: Fixture, session: string): Promise<Attempt> {
  const landing = `${TENANT_ORIGIN}/lg?utm_source=google`;
  const res = await app.request(`${TENANT_ORIGIN}/lg/attempt?vid=${f.variant.public_id}&u=${encodeURIComponent(landing)}`, { headers: { Cookie: `ko_sid=${session}` } }, f.env);
  expect(res.status).toBe(200);
  const attempt = (await res.json()) as Omit<Attempt, "section_order_hash">;
  const config = (await (await app.request(`${TENANT_ORIGIN}/lg/config/${f.variant.public_id}`, {}, f.env)).json()) as { section_order_hash: string };
  return { ...attempt, section_order_hash: config.section_order_hash };
}

async function postAuction(f: Fixture, attempt: Attempt, answers: Record<string, unknown>, pageViewId = "pv-1"): Promise<{ reply: Reply; log: LogRow }> {
  const promises: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => promises.push(Promise.resolve(p).catch(() => undefined)),
    passThroughOnException: () => {},
  } as unknown as ExecutionContext;
  const res = await app.request(
    new Request(`${TENANT_ORIGIN}/lg/auction`, {
      method: "POST",
      headers: { "content-type": "application/json", Cookie: `ko_sid=${attempt.session_id}` },
      body: JSON.stringify({
        funnel_variant_id: f.variant.public_id,
        funnel_attempt_id: attempt.funnel_attempt_id,
        section_order_hash: attempt.section_order_hash,
        signed_config_token: attempt.signed_config_token,
        session_id: attempt.session_id,
        page_view_id: pageViewId,
        answers,
      }),
    }),
    undefined,
    f.env,
    ctx,
  );
  expect(res.status, await res.clone().text()).toBe(200);
  const reply = (await res.json()) as Reply;
  await Promise.all(promises);
  const log = f.sdb
    .prepare("SELECT bucket_json, timing_json, waterfall_json FROM leadgen_auction_result_log WHERE auction_instance_id = ?")
    .get(reply.auction_instance_id) as LogRow;
  return { reply, log };
}

async function visit(f: Fixture, session: string, answers: Record<string, unknown>): Promise<{ reply: Reply; log: LogRow; attempt: Attempt }> {
  const attempt = await startAttempt(f, session);
  return { ...(await postAuction(f, attempt, answers)), attempt };
}

function shown(f: Fixture, reply: Reply): string[] {
  const names = new Map([
    [f.fundera.public_id, "Alderway"],
    [f.fora.public_id, "Fora"],
    [f.honest.public_id, "Honest"],
  ]);
  return [...new Set(reply.banners.map((b) => names.get(b.offer_public_id) ?? b.offer_public_id))].sort();
}

function turns(f: Fixture): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of f.sdb
    .prepare(
      `SELECT s.name, t.visitors FROM leadgen_auction_share_turns t
         JOIN leadgen_auction_bucket_shares s ON s.id = t.share_id
         JOIN leadgen_auction_buckets b ON b.id = s.bucket_id AND t.bucket_revision = b.revision`,
    )
    .all() as Array<{ name: string; visitors: number }>)
    out[r.name] = r.visitors;
  return out;
}

// ---------------------------------------------------------------------------
// B. Admin API
// ---------------------------------------------------------------------------

describeDb("F27 Admin API — Buckets and shares", () => {
  it("the FIRST Bucket moves the Auction's rules into its first share — only share_id changes; a later Bucket moves nothing", async () => {
    const f = seed();
    const a = f.auction.public_id;
    for (const target of [f.fundera, f.fora]) {
      expect((await api(f, "POST", `/auctions/${a}/rules`, { rule_level: "offer", action: "exclude", target_offer_id: target.id, conditions_json: QUALIFIED })).status).toBe(201);
    }
    const before = f.sdb.prepare("SELECT * FROM leadgen_auction_rules ORDER BY id").all() as Array<Record<string, unknown>>;
    const first = await api(f, "POST", `/auctions/${a}/buckets`, { name: "Everyone" });
    expect(first.status).toBe(201);
    expect(first.json["moved_rules"]).toBe(2);
    const created = first.json as unknown as BucketJson;
    expect(created.shares).toHaveLength(1);
    expect(created.shares[0]).toMatchObject({ name: "Share A", share_pct: 100, rule_count: 2 });
    const after = f.sdb.prepare("SELECT * FROM leadgen_auction_rules ORDER BY id").all() as Array<Record<string, unknown>>;
    expect(after.map(({ share_id: _s, ...rest }) => rest)).toEqual(before.map(({ share_id: _s, ...rest }) => rest));
    expect(after.every((r) => r["share_id"] === created.shares[0]!.id)).toBe(true);

    const second = await api(f, "POST", `/auctions/${a}/buckets`, { name: "Later" });
    expect(second.json["moved_rules"]).toBe(0);
    expect((f.sdb.prepare("SELECT COUNT(*) AS n FROM leadgen_auction_rules WHERE share_id = ?").get(created.shares[0]!.id) as { n: number }).n).toBe(2);
  });

  it("checks: a name is required, shares add up to exactly 100%, at most 2 decimals", async () => {
    const f = seed();
    const a = f.auction.public_id;
    const noName = await api(f, "POST", `/auctions/${a}/buckets`, { name: "  " });
    expect(noName.status).toBe(400);
    expect(noName.json["fields"]).toMatchObject({ name: "Give the Bucket a name." });
    const ninety = await api(f, "POST", `/auctions/${a}/buckets`, { name: "Q", shares: [{ name: "A", share_pct: 50 }, { name: "B", share_pct: 40 }] });
    expect(ninety.status).toBe(400);
    expect(ninety.json["fields"]).toMatchObject({ shares: "Shares must add up to 100%. They add up to 90% now." });
    const unnamed = await api(f, "POST", `/auctions/${a}/buckets`, { name: "Q", shares: [{ name: "", share_pct: 100 }] });
    expect(unnamed.json["fields"]).toMatchObject({ "shares[0].name": "Give the share a name." });
    const decimals = await api(f, "POST", `/auctions/${a}/buckets`, { name: "Q", shares: [{ name: "A", share_pct: 33.333 }, { name: "B", share_pct: 66.667 }] });
    expect(decimals.status).toBe(400);
    expect((await api(f, "GET", `/auctions/${a}/buckets`)).json["items"]).toEqual([]);
  });

  it("a Bucket's count restarts (revision + 1) when its conditions or shares change — not on a rename or turning it off", async () => {
    const f = seed();
    const a = f.auction.public_id;
    // #11 (C2): the catch-all comes first (the last Bucket can't have conditions)
    expect((await api(f, "POST", `/auctions/${a}/buckets`, { name: "Rest" })).status).toBe(201);
    const b = (await api(f, "POST", `/auctions/${a}/buckets`, { name: "Q", conditions_json: QUALIFIED, shares: [{ name: "A", share_pct: 50 }, { name: "B", share_pct: 50 }] })).json as unknown as BucketJson;
    const [sa, sb] = b.shares as [BucketJson["shares"][0], BucketJson["shares"][0]];
    const patch = (body: unknown) => api(f, "PATCH", `/auctions/${a}/buckets/${b.public_id}`, body);

    let r = await patch({ name: "Qualified", enabled: false });
    expect(r.json).toMatchObject({ revision: 1, count_restarted: false, name: "Qualified", enabled: false });
    r = await patch({ conditions_json: QUALIFIED }); // the same conditions again
    expect(r.json).toMatchObject({ revision: 1, count_restarted: false });
    r = await patch({ shares: [{ public_id: sa.public_id, name: "Alderway first", share_pct: 50 }, { public_id: sb.public_id, name: "B", share_pct: 50 }] });
    expect(r.json).toMatchObject({ revision: 1, count_restarted: false });
    r = await patch({ shares: [{ public_id: sa.public_id, name: "Alderway first", share_pct: 60 }, { public_id: sb.public_id, name: "B", share_pct: 40 }] });
    expect(r.json).toMatchObject({ revision: 2, count_restarted: true });
    r = await patch({ conditions_json: { groups: [] } });
    expect(r.json).toMatchObject({ revision: 3, count_restarted: true });
    // dropping B and adding C: B is soft-deleted (its row stays), C is new
    r = await patch({ shares: [{ public_id: sa.public_id, name: "Alderway first", share_pct: 70 }, { name: "C", share_pct: 30 }] });
    expect(r.json).toMatchObject({ revision: 4, count_restarted: true });
    const names = (r.json as unknown as BucketJson).shares.map((s) => `${s.name}:${s.share_pct}`);
    expect(names).toEqual(["Alderway first:70", "C:30"]);
    expect((f.sdb.prepare("SELECT deleted_at FROM leadgen_auction_bucket_shares WHERE id = ?").get(sb.id) as { deleted_at: number | null }).deleted_at).not.toBeNull();
    // a share of another Bucket can't be smuggled in
    const other = (await api(f, "POST", `/auctions/${a}/buckets`, { name: "Other" })).json as unknown as BucketJson;
    const smuggle = await patch({ shares: [{ public_id: other.shares[0]!.public_id, name: "x", share_pct: 100 }] });
    expect(smuggle.status).toBe(400);
  });

  it("reorder takes every live Bucket once; delete is soft and hides the Bucket and its shares", async () => {
    const f = seed();
    const a = f.auction.public_id;
    const one = (await api(f, "POST", `/auctions/${a}/buckets`, { name: "One" })).json as unknown as BucketJson;
    const two = (await api(f, "POST", `/auctions/${a}/buckets`, { name: "Two" })).json as unknown as BucketJson;
    expect((await api(f, "PUT", `/auctions/${a}/buckets/order`, { order: [two.public_id] })).status).toBe(400);
    const ordered = await api(f, "PUT", `/auctions/${a}/buckets/order`, { order: [two.public_id, one.public_id] });
    expect((ordered.json["items"] as BucketJson[]).map((b) => b.public_id)).toEqual([two.public_id, one.public_id]);
    expect((await api(f, "DELETE", `/auctions/${a}/buckets/${two.public_id}`)).json).toMatchObject({ deleted: true });
    expect(((await api(f, "GET", `/auctions/${a}/buckets`)).json["items"] as BucketJson[]).map((b) => b.public_id)).toEqual([one.public_id]);
    expect((f.sdb.prepare("SELECT COUNT(*) AS n FROM leadgen_auction_bucket_shares WHERE deleted_at IS NOT NULL").get() as { n: number }).n).toBe(1);
    expect((await api(f, "PATCH", `/auctions/${a}/buckets/${two.public_id}`, { name: "x" })).status).toBe(404);
  });

  it("rules of a deleted Bucket no longer count as uses of an Offer, so the Offer can still be deleted", async () => {
    const f = seed();
    const a = f.auction.public_id;
    const { notQualified, qualified } = await buildBusinessLoansBuckets(f);
    const usage = async (offerId: number): Promise<{ kinds: Array<{ kind: string; count: number }> }> => {
      const res = await admin.request(`${API}/offers/${offerId}/usage`, {}, f.env);
      expect(res.status).toBe(200);
      return ((await res.json()) as { usage: { kinds: Array<{ kind: string; count: number }> } }).usage;
    };
    const ruleRefs = async (offerId: number): Promise<number> =>
      (await usage(offerId)).kinds.find((k) => k.kind === "auction_rules_targeting")?.count ?? 0;
    // Fora: hidden by a "Not qualified" rule and first in a "Qualified" waterfall.
    expect(await ruleRefs(f.fora.id)).toBe(1);
    expect((await api(f, "DELETE", `/auctions/${a}/buckets/${qualified.public_id}`)).status).toBe(200);
    expect(await ruleRefs(f.fora.id)).toBe(1); // still hidden in a live share
    // #11 (C2): the last Bucket can't be removed, so a new catch-all takes its place first
    const rest = (await api(f, "POST", `/auctions/${a}/buckets`, { name: "Everyone else" })).json as unknown as BucketJson;
    expect((await api(f, "PUT", `/auctions/${a}/buckets/order`, { order: [notQualified.public_id, rest.public_id] })).status).toBe(200);
    expect((await api(f, "DELETE", `/auctions/${a}/buckets/${notQualified.public_id}`)).status).toBe(200);
    expect(await ruleRefs(f.fora.id)).toBe(0);
    // The rules themselves are untouched (soft delete; cache guard).
    expect((f.sdb.prepare("SELECT COUNT(*) AS n FROM leadgen_auction_rules").get() as { n: number }).n).toBe(4);
  });

  it("rules live in a share: required once the Auction has Buckets; a waterfall there needs no %; shares don't share the 100% cap", async () => {
    const f = seed();
    const a = f.auction.public_id;
    const { qualified, notQualified } = await buildBusinessLoansBuckets(f); // two 'whole share' waterfalls + two hides
    const noShare = await api(f, "POST", `/auctions/${a}/rules`, { rule_level: "offer", action: "exclude", target_offer_id: f.fora.id });
    expect(noShare.status).toBe(400);
    expect(noShare.json["fields"]).toMatchObject({ share_id: "This Auction has Buckets: add the rule inside one of their shares." });
    const foreign = await api(f, "POST", `/auctions/${a}/rules`, { rule_level: "offer", action: "exclude", target_offer_id: f.fora.id, share_id: mintPublicId("auction_share") });
    expect(foreign.status).toBe(400);

    const listed = (s: { public_id: string }) => api(f, "GET", `/auctions/${a}/rules?share=${s.public_id}`).then((r) => r.json["items"] as Array<Record<string, unknown>>);
    const funderaFirst = await listed(qualified.shares[0]!);
    expect(funderaFirst).toHaveLength(1);
    expect(funderaFirst[0]).toMatchObject({ action: "waterfall", traffic_share_pct: null, share_id: qualified.shares[0]!.id });
    expect(await listed(notQualified.shares[0]!)).toHaveLength(2);
    expect((await api(f, "GET", `/auctions/${a}/rules`)).json["items"]).toEqual([]); // nothing outside the shares
    const list = await api(f, "GET", `/auctions/${a}/buckets`);
    expect(list.json["auction_rule_count"]).toBe(0);
    expect((list.json["items"] as BucketJson[])[0]!.shares.map((s) => s.rule_count)).toEqual([1, 1]);

    // editing a waterfall inside a share keeps it there and needs no share of traffic
    const wf = funderaFirst[0]!;
    const edited = await api(f, "PATCH", `/auctions/${a}/rules/${String(wf["public_id"])}`, { priority: 3 });
    expect(edited.status, JSON.stringify(edited.json)).toBe(200);
    expect(edited.json).toMatchObject({ priority: 3, share_id: qualified.shares[0]!.id });
  });
});

// ---------------------------------------------------------------------------
// C. Cache guard
// ---------------------------------------------------------------------------

// The "Auction configuration" and "offers" sources exactly as the every-minute
// safety net reads them (edge/fingerprint-cron.ts), taken from its source so
// this test follows any change Guy makes there.
function safetyNetSnapshot(sdb: SqliteDb): unknown {
  const src = readFileSync(join(TEST_DIR, "../src/edge/fingerprint-cron.ts"), "utf8");
  const start = src.indexOf("`SELECT NULL AS site_id, 'auctions' AS source");
  expect(start).toBeGreaterThan(0);
  const auctionSql = src.slice(start + 1, src.indexOf("`", start + 1));
  return {
    auction_sources: sdb.prepare(auctionSql).all(),
    offers: sdb.prepare("SELECT json_array(MAX(updated_at), COUNT(*), SUM(updated_at)) AS v FROM leadgen_offers").get(),
    auctions: sdb.prepare("SELECT * FROM leadgen_auctions ORDER BY id").all(),
  };
}

describeDb("F27 cache guard — a Bucket edit never wakes the cache safety net", () => {
  it("adding (which moves the rules), editing, reordering and deleting Buckets leaves leadgen_auctions and every fingerprinted source unchanged", async () => {
    const f = seed();
    const a = f.auction.public_id;
    for (const target of [f.fundera, f.fora]) {
      await api(f, "POST", `/auctions/${a}/rules`, { rule_level: "offer", action: "exclude", target_offer_id: target.id });
    }
    const before = safetyNetSnapshot(f.sdb);
    // #11 (C2): the first Bucket is the catch-all (it stays last); "Two" goes above it
    const one = (await api(f, "POST", `/auctions/${a}/buckets`, { name: "One" })).json as unknown as BucketJson;
    expect(one.shares[0]!.rule_count).toBe(2); // the rules moved…
    const two = (await api(f, "POST", `/auctions/${a}/buckets`, { name: "Two", conditions_json: QUALIFIED })).json as unknown as BucketJson;
    expect((await api(f, "PATCH", `/auctions/${a}/buckets/${two.public_id}`, {
      name: "Renamed",
      conditions_json: { groups: [] },
      shares: [{ public_id: two.shares[0]!.public_id, name: "A", share_pct: 60 }, { name: "B", share_pct: 40 }],
    })).status).toBe(200);
    expect((await api(f, "PUT", `/auctions/${a}/buckets/order`, { order: [one.public_id, two.public_id] })).status).toBe(200);
    expect((await api(f, "DELETE", `/auctions/${a}/buckets/${one.public_id}`)).status).toBe(200);
    expect(safetyNetSnapshot(f.sdb)).toEqual(before); // …and the safety net sees nothing
  });

  it("every Bucket route is declared 'no clear needed' in Guy's Admin-action list", () => {
    const manifest = JSON.parse(readFileSync(join(TEST_DIR, "fixtures/public-change-manifest.json"), "utf8")) as Record<string, { effect: string }>;
    for (const route of [
      "POST /api/admin/leadgen/auctions/:id/buckets",
      "PUT /api/admin/leadgen/auctions/:id/buckets/order",
      "PATCH /api/admin/leadgen/auctions/:id/buckets/:bucket_id",
      "DELETE /api/admin/leadgen/auctions/:id/buckets/:bucket_id",
    ]) {
      expect(manifest[route], route).toMatchObject({ effect: "none" });
    }
  });
});

// ---------------------------------------------------------------------------
// D. The real results request
// ---------------------------------------------------------------------------

describeDb("F27 results request — visitors placed by their answers, then by turns", () => {
  it("qualified visitors split exactly 50/50 between the two paths; not-qualified visitors never see Alderway or Fora; the log says where each went", async () => {
    const f = seed();
    await buildBusinessLoansBuckets(f);
    const paths: string[] = [];
    for (let i = 0; i < 10; i++) {
      const { reply, log } = await visit(f, `q-${i}`, { a1: "yes" });
      const bucket = JSON.parse(log.bucket_json ?? "null") as { bucket_name: string; share_name: string; source: string; matched: boolean };
      expect(bucket).toMatchObject({ matched: true, bucket_name: "Qualified", source: "turns" });
      // the path the share promises: its waterfall's tier 1 fills with that Offer alone
      expect(shown(f, reply)).toEqual(bucket.share_name === "Alderway first" ? ["Alderway"] : ["Fora"]);
      paths.push(bucket.share_name);
    }
    // taking turns: first share first, then alternating
    expect(paths).toEqual(["Alderway first", "Fora first", "Alderway first", "Fora first", "Alderway first", "Fora first", "Alderway first", "Fora first", "Alderway first", "Fora first"]);
    for (let i = 0; i < 4; i++) {
      const { reply, log } = await visit(f, `n-${i}`, { a1: "no" });
      expect(JSON.parse(log.bucket_json ?? "null")).toMatchObject({ matched: true, bucket_name: "Not qualified", share_name: "Not qualified" });
      expect(shown(f, reply)).toEqual(["Honest"]);
    }
    expect(turns(f)).toEqual({ "Alderway first": 5, "Fora first": 5, "Not qualified": 4 });
  });

  it("a reload gets the first reply again; another answer of the same Bucket keeps the visitor's path and does not count again; changed answers move the visitor to the Bucket they now match", async () => {
    const f = seed();
    await buildBusinessLoansBuckets(f);
    await visit(f, "first", { a1: "yes" }); // takes "Alderway first"
    const { attempt, log } = await visit(f, "second", { a1: "yes" }); // takes "Fora first"
    expect(JSON.parse(log.bucket_json ?? "null")).toMatchObject({ share_name: "Fora first", source: "turns" });
    // X93 (13): the same lead goes to the same partner once per visit, so the same answers get the first reply and no second auction.
    const logged = () => (f.sdb.prepare("SELECT count(*) AS n FROM leadgen_auction_result_log").get() as { n: number }).n;
    const before = logged(), reload = await postAuction(f, attempt, { a1: "yes" }, "pv-2");
    expect([shown(f, reload.reply), logged() - before]).toEqual([["Fora"], 0]);
    expect(turns(f)).toEqual({ "Alderway first": 1, "Fora first": 1 });
    const again = await postAuction(f, attempt, { a1: "yes", a2: "new" }, "pv-3");
    expect(logged() - before).toBe(1);
    expect(JSON.parse(again.log.bucket_json ?? "null")).toMatchObject({ share_name: "Fora first", source: "memory" });
    expect(shown(f, again.reply)).toEqual(["Fora"]);
    expect(turns(f)).toEqual({ "Alderway first": 1, "Fora first": 1 });
    const changed = await postAuction(f, attempt, { a1: "no" });
    expect(JSON.parse(changed.log.bucket_json ?? "null")).toMatchObject({ bucket_name: "Not qualified", source: "turns" });
    expect(turns(f)).toEqual({ "Alderway first": 1, "Fora first": 1, "Not qualified": 1 });
  });

  it("editing a Bucket's shares restarts its count: the next visitor starts the new turn order", async () => {
    const f = seed();
    const { qualified } = await buildBusinessLoansBuckets(f);
    for (let i = 0; i < 3; i++) await visit(f, `before-${i}`, { a1: "yes" });
    expect(turns(f)).toMatchObject({ "Alderway first": 2, "Fora first": 1 });
    const r = await api(f, "PATCH", `/auctions/${f.auction.public_id}/buckets/${qualified.public_id}`, {
      shares: [
        { public_id: qualified.shares[0]!.public_id, name: "Alderway first", share_pct: 75 },
        { public_id: qualified.shares[1]!.public_id, name: "Fora first", share_pct: 25 },
      ],
    });
    expect(r.json).toMatchObject({ revision: 2, count_restarted: true });
    expect(turns(f)).toEqual({}); // the new revision has no visitors yet
    const names: string[] = [];
    for (let i = 0; i < 4; i++) names.push(JSON.parse((await visit(f, `after-${i}`, { a1: "yes" })).log.bucket_json ?? "null").share_name);
    expect(names.filter((n) => n === "Alderway first")).toHaveLength(3);
    expect(turns(f)).toEqual({ "Alderway first": 3, "Fora first": 1 });
  });

  it("no Bucket matched → the Auction with no rules (every Offer competes), logged as not matched and not counted", async () => {
    const f = seed();
    const { notQualified } = await buildBusinessLoansBuckets(f);
    // #11 (C2): the Admin can no longer remove the last Bucket; an older
    // auction left without a catch-all is made directly.
    f.sdb.prepare("UPDATE leadgen_auction_buckets SET deleted_at = unixepoch() WHERE public_id = ?").run(notQualified.public_id);
    const { reply, log } = await visit(f, "nobody", { a1: "no" });
    expect(JSON.parse(log.bucket_json ?? "null")).toMatchObject({ matched: false, bucket_name: null, share_name: null });
    expect(shown(f, reply)).toEqual(["Fora", "Alderway", "Honest"]);
    expect(f.sdb.prepare("SELECT COUNT(*) AS n FROM leadgen_auction_share_picks").get()).toEqual({ n: 0 });
  });

  it("code live before its migration: results work exactly as before and the log row is still written (without the new columns)", async () => {
    const f = seed({ before0084: true });
    await api(f, "POST", `/auctions/${f.auction.public_id}/rules`, { rule_level: "offer", action: "exclude", target_offer_id: f.fora.id });
    const attempt = await startAttempt(f, "early");
    const promises: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => promises.push(Promise.resolve(p).catch(() => undefined)), passThroughOnException: () => {} } as unknown as ExecutionContext;
    const res = await app.request(
      new Request(`${TENANT_ORIGIN}/lg/auction`, {
        method: "POST",
        headers: { "content-type": "application/json", Cookie: `ko_sid=${attempt.session_id}` },
        body: JSON.stringify({
          funnel_variant_id: f.variant.public_id,
          funnel_attempt_id: attempt.funnel_attempt_id,
          section_order_hash: attempt.section_order_hash,
          signed_config_token: attempt.signed_config_token,
          session_id: attempt.session_id,
          page_view_id: "pv-1",
          answers: { a1: "yes" },
        }),
      }),
      undefined,
      f.env,
      ctx,
    );
    expect(res.status).toBe(200);
    const reply = (await res.json()) as Reply;
    await Promise.all(promises);
    expect(shown(f, reply)).toEqual(["Alderway", "Honest"]);
    expect(f.sdb.prepare("SELECT COUNT(*) AS n FROM leadgen_auction_result_log WHERE auction_instance_id = ?").get(reply.auction_instance_id)).toEqual({ n: 1 });
  });

  it("speed rule: Buckets add no database round trip; every request logs its timings", async () => {
    const plain = seed();
    await api(plain, "POST", `/auctions/${plain.auction.public_id}/rules`, { rule_level: "offer", action: "exclude", target_offer_id: plain.fora.id });
    const without = await visit(plain, "plain", { a1: "yes" });
    expect(without.log.bucket_json).toBeNull(); // an Auction without Buckets logs exactly as before
    expect(shown(plain, without.reply)).toEqual(["Alderway", "Honest"]);

    const bucketed = seed();
    await buildBusinessLoansBuckets(bucketed);
    const withBuckets = await visit(bucketed, "bucketed", { a1: "yes" });

    const t0 = JSON.parse(without.log.timing_json ?? "null") as Record<string, unknown>;
    const t1 = JSON.parse(withBuckets.log.timing_json ?? "null") as Record<string, unknown>;
    for (const t of [t0, t1]) {
      expect(Object.keys(t).sort()).toEqual(["buckets", "buckets_db_ms", "db_calls", "db_ms", "db_round_trips", "partner_ms", "partners", "total_ms"]);
      expect(typeof t["total_ms"]).toBe("number");
      expect(t["db_round_trips"]).toBeGreaterThan(0);
    }
    expect(t0).toMatchObject({ buckets: false, buckets_db_ms: null });
    expect(t1).toMatchObject({ buckets: true });
    expect(t1["db_round_trips"]).toBe(t0["db_round_trips"]);
    expect(t1["db_calls"]).toBe(t0["db_calls"]);
  });
});
