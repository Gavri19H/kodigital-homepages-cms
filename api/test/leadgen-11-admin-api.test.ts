// #11 stream C (admin), phase 1: the Admin API side of "the auction's levels,
// rebuilt" (contract section 5, C1-C6).
//
//   C1 share settings on Bucket create / patch / list (create defaults, "+ Add
//      share" copies the first, settings-only edits keep the revision, the two
//      refusals, the warn value is the share's);
//   C2 the last Bucket catches everyone else; a new auction gets "Everyone else";
//   C3 PATCH /auctions/:id: click_behavior, K4 and K11, moved fields ignored
//      with no write;
//   C4 the stored auction type follows the offers (K2);
//   C5 rules: allow/block lists and a % inside a share refused, company rules
//      scoped to one auction offer, K10, companies_seen;
//   C6 no hand-made cards; an offer used as a share's "Fill from offer" can't
//      be deleted.
//
// Every test runs the real Admin router over a node:sqlite D1 built from every
// migration (0097 included), the harness of leadgen-auction-buckets.test.ts.

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { defaultShareSettings, SHARE_SETTING_KEYS } from "../src/admin/leadgen/auctions-handlers";
import { LAST_BUCKET_ERROR } from "../src/admin/leadgen/auction-buckets-handlers";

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
function numberedToPlain(sql: string, binds: unknown[]): { sql: string; binds: unknown[] } {
  if (!/\?\d/.test(sql)) return { sql, binds };
  const out: unknown[] = [];
  const text = sql.replace(/\?(\d+)/g, (_m, n: string) => {
    out.push(binds[Number(n) - 1]);
    return "?";
  });
  return { sql: text, binds: out };
}
function d1FromSqlite(sdb: SqliteDb, writes: string[]): D1Database {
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
          writes.push(sql);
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
const API = "/api/admin/leadgen";
const DatabaseSync = loadDatabaseSync();
const describeDb = DatabaseSync === null ? describe.skip : describe;

interface Fx {
  sdb: SqliteDb;
  env: Env;
  writes: string[];
  quoteId: number;
}

function seed(opts: { before0097?: boolean } = {}): Fx {
  const sdb = new (DatabaseSync as DatabaseSyncCtor)(":memory:");
  runSql(
    sdb,
    "CREATE TABLE sites (id TEXT PRIMARY KEY, name TEXT, domain TEXT, vertical_slug TEXT, status TEXT, content_version INTEGER DEFAULT 1, settings_version INTEGER DEFAULT 1);" +
      "CREATE TABLE domains (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT, hostname TEXT, status TEXT);" +
      "CREATE TABLE articles (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT, title TEXT, seo_title TEXT);" +
      "CREATE TABLE verticals (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT, name TEXT, display_order INTEGER NOT NULL DEFAULT 0);" +
      "CREATE TABLE cache_purge_log (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT, hostname TEXT, action TEXT NOT NULL, status TEXT NOT NULL, dry_run INTEGER NOT NULL DEFAULT 1, allow_route_mutation INTEGER NOT NULL DEFAULT 0, payload TEXT, response TEXT, created_at INTEGER NOT NULL DEFAULT (unixepoch()));" +
      "CREATE TABLE media (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT);",
  );
  for (const f of readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f) && Number(f.slice(0, 4)) >= 36).sort()) {
    if (opts.before0097 === true && Number(f.slice(0, 4)) >= 97) continue;
    runSql(sdb, readFileSync(join(MIGRATIONS_DIR, f), "utf8"));
  }
  const writes: string[] = [];
  const env = {
    DB: d1FromSqlite(sdb, writes),
    CACHE: makeKvStub(),
    MEDIA: {} as R2Bucket,
    APP_ENV: "test",
    ADMIN_HOST: "cms.kodigital.app",
    ADMIN_BASE_URL: "https://cms.kodigital.app",
    ADMIN_BASE_PATH: "/admin",
    CACHE_API_ENABLED: "false",
    DEV_BYPASS_AUTH: "true",
  } as unknown as Env;
  const quotePublic = mintPublicId("quote");
  sdb.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json, status) VALUES (?, 'Home', 'quote_funnel', '[\"home\"]', 'active')").run(quotePublic);
  const quoteId = (sdb.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quotePublic) as { id: number }).id;
  return { sdb, env, writes, quoteId };
}

async function api(f: Fx, method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await admin.request(
    `${API}${path}`,
    body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    f.env,
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

interface Offer {
  id: number;
  public_id: string;
  placement: number;
}
function insertOffer(f: Fx, name: string, opts: { calls?: 0 | 1; auctionId?: number } = {}): Offer {
  const publicId = mintPublicId("offer");
  const host = name.toLowerCase().replace(/\s+/g, "");
  f.sdb
    .prepare(
      `INSERT INTO leadgen_offers
         (public_id, offer_name, provider, activity, vertical, conversion_tracking_method, offer_type,
          calls_provider_api, bid_source, request_execution_mode, static_bid_value, static_bid_currency,
          static_fallback_banner_url, banner_url_template, status)
       VALUES (?, ?, ?, 'quote_funnel', 'home', 's2s_postback', 'cpl', ?, 'static', 'server', 10, 'USD', ?, ?, 'active')`,
    )
    .run(publicId, name, name, opts.calls ?? 0, `https://www.${host}.example/apply`, `https://www.${host}.example/apply?sub={click_id}`);
  const id = (f.sdb.prepare("SELECT id FROM leadgen_offers WHERE public_id = ?").get(publicId) as { id: number }).id;
  const placementPublic = mintPublicId("offer_placement");
  f.sdb.prepare("INSERT INTO leadgen_offer_placements (public_id, offer_id, placement_id, is_default) VALUES (?, ?, ?, 1)").run(placementPublic, id, `plc-${host}`);
  const placement = (f.sdb.prepare("SELECT id FROM leadgen_offer_placements WHERE public_id = ?").get(placementPublic) as { id: number }).id;
  if (opts.auctionId !== undefined) {
    f.sdb
      .prepare("INSERT INTO leadgen_auction_offers (auction_id, offer_placement_id, offer_id, static_order, static_bid_override, enabled) VALUES (?, ?, ?, 0, NULL, 1)")
      .run(opts.auctionId, placement, id);
  }
  return { id, public_id: publicId, placement };
}

interface ShareJson {
  id: number;
  public_id: string;
  name: string;
  share_pct: number;
  settings: Record<string, unknown>;
}
interface BucketJson {
  id: number;
  public_id: string;
  name: string;
  revision: number;
  position: number;
  enabled: boolean;
  conditions_json: { groups: unknown[] };
  shares: ShareJson[];
}

async function newAuction(f: Fx, name = "A Home Insurance"): Promise<{ id: number; public_id: string }> {
  const res = await api(f, "POST", "/auctions", { auction_name: name, quote_id: f.quoteId });
  expect(res.status, JSON.stringify(res.json)).toBe(201);
  return { id: res.json["id"] as number, public_id: res.json["public_id"] as string };
}
async function buckets(f: Fx, auction: string): Promise<BucketJson[]> {
  const res = await api(f, "GET", `/auctions/${auction}/buckets`);
  expect(res.status).toBe(200);
  return res.json["items"] as BucketJson[];
}

const QUALIFIED = { groups: [{ field: "a1", op: "eq", value: true }] };

describeDb("#11 C2 — a new auction ends with \"Everyone else\"", () => {
  it("auction create also creates \"Everyone else\" (no conditions, on) with \"Everyone\" 100% and the create defaults", async () => {
    const f = seed();
    const a = await newAuction(f);
    const items = await buckets(f, a.public_id);
    expect(items).toHaveLength(1);
    expect(items[0]!.name).toBe("Everyone else");
    expect(items[0]!.conditions_json).toEqual({ groups: [] });
    expect(items[0]!.enabled).toBe(true);
    expect(items[0]!.shares.map((s) => [s.name, s.share_pct])).toEqual([["Everyone", 100]]);
    expect(items[0]!.shares[0]!.settings).toEqual(defaultShareSettings());
    // the stored shape migration 0097 uses
    const row = f.sdb.prepare("SELECT conditions_json, enabled, revision FROM leadgen_auction_buckets WHERE auction_id = ?").get(a.id) as Record<string, unknown>;
    expect(row).toEqual({ conditions_json: '{"groups":[]}', enabled: 1, revision: 1 });
  });

  it("best effort: on a database before 0097 the auction is still created, with no Bucket (as before)", async () => {
    const f = seed({ before0097: true });
    const res = await api(f, "POST", "/auctions", { auction_name: "Old DB", quote_id: f.quoteId });
    expect(res.status).toBe(201);
    expect(f.sdb.prepare("SELECT COUNT(*) AS n FROM leadgen_auctions").get()).toEqual({ n: 1 });
    expect(f.sdb.prepare("SELECT COUNT(*) AS n FROM leadgen_auction_buckets").get()).toEqual({ n: 0 });
  });
});

describeDb("#11 C1 — share settings on Bucket create / patch / list", () => {
  it("a new Bucket's shares come back with EVERY setting filled; the first gets the create defaults, an added share equals the first", async () => {
    const f = seed();
    const a = await newAuction(f);
    const res = await api(f, "POST", `/auctions/${a.public_id}/buckets`, {
      name: "Owners",
      conditions_json: QUALIFIED,
      shares: [
        { name: "A", share_pct: 50 },
        { name: "B", share_pct: 50 },
      ],
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const created = res.json as unknown as BucketJson;
    for (const share of created.shares) {
      for (const key of SHARE_SETTING_KEYS) expect(share.settings, key).toHaveProperty(key);
      expect(Object.keys(share.settings).sort()).toEqual([...SHARE_SETTING_KEYS].sort());
    }
    expect(created.shares[0]!.settings).toEqual(defaultShareSettings());
    expect(created.shares[1]!.settings).toEqual(created.shares[0]!.settings);
    // stored, not only echoed
    const stored = f.sdb.prepare("SELECT show_at_most, per_offer_at_most, timeout_ms, floor_counts FROM leadgen_auction_bucket_shares WHERE public_id = ?").get(created.shares[1]!.public_id);
    expect(stored).toEqual({ show_at_most: 5, per_offer_at_most: 3, timeout_ms: 2500, floor_counts: "all" });
  });

  it("a share sent with settings keeps them; a share sent without copies the first share (not the defaults)", async () => {
    const f = seed();
    const a = await newAuction(f);
    const res = await api(f, "POST", `/auctions/${a.public_id}/buckets`, {
      name: "Renters",
      conditions_json: QUALIFIED,
      shares: [
        { name: "A", share_pct: 50, settings: { floor_value: 20, show_at_most: 1, per_offer_at_most: 0, floor_counts: "bidding", winner_logic: "average_bid" } },
        { name: "B", share_pct: 50 },
      ],
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const [s1, s2] = (res.json as unknown as BucketJson).shares;
    expect(s1!.settings).toMatchObject({ floor_value: 20, show_at_most: 1, per_offer_at_most: 0, floor_counts: "bidding", winner_logic: "average_bid", timeout_ms: 2500 });
    expect(s2!.settings).toEqual(s1!.settings);

    // "+ Add share" on an existing Bucket: the new share copies the first.
    const b = res.json as unknown as BucketJson;
    const patched = await api(f, "PATCH", `/auctions/${a.public_id}/buckets/${b.public_id}`, {
      shares: [
        { public_id: s1!.public_id, name: "A", share_pct: 40 },
        { public_id: s2!.public_id, name: "B", share_pct: 40 },
        { name: "C", share_pct: 20 },
      ],
    });
    expect(patched.status, JSON.stringify(patched.json)).toBe(200);
    const shares = (patched.json as unknown as BucketJson).shares;
    expect(shares[2]!.settings).toEqual(s1!.settings);
  });

  it("patching only share 1's floor keeps the Bucket revision (turn counts kept); changing a % still restarts it", async () => {
    const f = seed();
    const a = await newAuction(f);
    const created = (await api(f, "POST", `/auctions/${a.public_id}/buckets`, {
      name: "Owners",
      conditions_json: QUALIFIED,
      shares: [
        { name: "A", share_pct: 50 },
        { name: "B", share_pct: 50 },
      ],
    })).json as unknown as BucketJson;
    const [s1, s2] = created.shares;
    const res = await api(f, "PATCH", `/auctions/${a.public_id}/buckets/${created.public_id}`, {
      shares: [
        { public_id: s1!.public_id, name: "A", share_pct: 50, settings: { floor_value: 25 } },
        { public_id: s2!.public_id, name: "B", share_pct: 50 },
      ],
    });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect(res.json["count_restarted"]).toBe(false);
    expect(res.json["revision"]).toBe(created.revision);
    const shares = (res.json as unknown as BucketJson).shares;
    expect(shares[0]!.settings["floor_value"]).toBe(25);
    expect(shares[1]!.settings["floor_value"]).toBe(10); // the other share is untouched
    // bad build: a % change must still restart the count
    const pct = await api(f, "PATCH", `/auctions/${a.public_id}/buckets/${created.public_id}`, {
      shares: [
        { public_id: s1!.public_id, name: "A", share_pct: 60 },
        { public_id: s2!.public_id, name: "B", share_pct: 40 },
      ],
    });
    expect(pct.json["count_restarted"]).toBe(true);
    expect(pct.json["revision"]).toBe(created.revision + 1);
  });

  it("a Bucket stored with an EMPTY conditions hash (live \"Not qualified\") keeps its revision on a settings-only or same-conditions save", async () => {
    const f = seed();
    const a = await newAuction(f);
    const [b] = await buckets(f, a.public_id);
    f.sdb.prepare("UPDATE leadgen_auction_buckets SET conditions_hash = '', revision = 7 WHERE public_id = ?").run(b!.public_id);
    const share = b!.shares[0]!;
    const settingsOnly = await api(f, "PATCH", `/auctions/${a.public_id}/buckets/${b!.public_id}`, {
      shares: [{ public_id: share.public_id, name: share.name, share_pct: 100, settings: { floor_value: 30 } }],
    });
    expect(settingsOnly.status, JSON.stringify(settingsOnly.json)).toBe(200);
    expect(settingsOnly.json["revision"]).toBe(7);
    const sameConditions = await api(f, "PATCH", `/auctions/${a.public_id}/buckets/${b!.public_id}`, { name: "Not qualified", conditions_json: { groups: [] } });
    expect(sameConditions.status, JSON.stringify(sameConditions.json)).toBe(200);
    expect(sameConditions.json["count_restarted"]).toBe(false);
    expect(f.sdb.prepare("SELECT revision FROM leadgen_auction_buckets WHERE public_id = ?").get(b!.public_id)).toEqual({ revision: 7 });
  });

  it("the warn value shown for a share is the share's, not the auction's (K1 share-wins)", async () => {
    const f = seed();
    const a = await newAuction(f);
    f.sdb.prepare("UPDATE leadgen_auctions SET mixed_payout_warn = 1 WHERE id = ?").run(a.id);
    const [b] = await buckets(f, a.public_id);
    const share = b!.shares[0]!;
    const res = await api(f, "PATCH", `/auctions/${a.public_id}/buckets/${b!.public_id}`, {
      shares: [{ public_id: share.public_id, name: share.name, share_pct: 100, settings: { mixed_payout_warn: false } }],
    });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    const [after] = await buckets(f, a.public_id);
    expect(after!.shares[0]!.settings["mixed_payout_warn"]).toBe(0);
    // and the other way round
    f.sdb.prepare("UPDATE leadgen_auctions SET mixed_payout_warn = 0 WHERE id = ?").run(a.id);
    f.sdb.prepare("UPDATE leadgen_auction_bucket_shares SET mixed_payout_warn = 1 WHERE public_id = ?").run(share.public_id);
    const [again] = await buckets(f, a.public_id);
    expect(again!.shares[0]!.settings["mixed_payout_warn"]).toBe(1);
  });

  it("refuses show_at_most: -1, a bad enum, and fill on with \"No limit\" (unless \"When nothing else is left\")", async () => {
    const f = seed();
    const a = await newAuction(f);
    const [b] = await buckets(f, a.public_id);
    const share = b!.shares[0]!;
    const send = (settings: Record<string, unknown>) =>
      api(f, "PATCH", `/auctions/${a.public_id}/buckets/${b!.public_id}`, {
        shares: [{ public_id: share.public_id, name: share.name, share_pct: 100, settings }],
      });
    const neg = await send({ show_at_most: -1 });
    expect(neg.status).toBe(400);
    expect(Object.keys(neg.json["fields"] as object)).toContain("shares[0].show_at_most");
    expect((await send({ winner_logic: "loudest" })).status).toBe(400);
    const fill = await send({ backfill: "enabled", show_at_most: 0 });
    expect(fill.status).toBe(400);
    expect(fill.json["fields"]).toEqual({ "shares[0].show_at_most": "Fill needs a number in Show at most." });
    // allowed: fill with a number
    expect((await send({ backfill: "enabled", show_at_most: 4 })).status).toBe(200);
    // nothing was written by the refused saves
    const stored = f.sdb.prepare("SELECT show_at_most, backfill FROM leadgen_auction_bucket_shares WHERE public_id = ?").get(share.public_id);
    expect(stored).toEqual({ show_at_most: 4, backfill: "enabled" });
  });

  it("\"When nothing else is left\" needs \"Open … and hide\" (K11); with it, fill + No limit is allowed", async () => {
    const f = seed();
    const a = await newAuction(f);
    const [b] = await buckets(f, a.public_id);
    const share = b!.shares[0]!;
    const body = { shares: [{ public_id: share.public_id, name: share.name, share_pct: 100, settings: { backfill: "enabled", backfill_trigger: "on_nothing_left", show_at_most: 0 } }] };
    const refused = await api(f, "PATCH", `/auctions/${a.public_id}/buckets/${b!.public_id}`, body);
    expect(refused.status).toBe(400);
    expect(refused.json["fields"]).toEqual({
      "shares[0].backfill_trigger": '"When nothing else is left" works only with "Open the partner in a new tab and hide that card".',
    });
    expect((await api(f, "PATCH", `/auctions/${a.public_id}`, { click_behavior: "new_tab_hide" })).status).toBe(200);
    const ok = await api(f, "PATCH", `/auctions/${a.public_id}/buckets/${b!.public_id}`, body);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    expect((ok.json as unknown as BucketJson).shares[0]!.settings).toMatchObject({ backfill_trigger: "on_nothing_left", show_at_most: 0 });
  });

  it("a \"Fill from offer\" that doesn't exist is a clean 400", async () => {
    const f = seed();
    const a = await newAuction(f);
    const [b] = await buckets(f, a.public_id);
    const share = b!.shares[0]!;
    const res = await api(f, "PATCH", `/auctions/${a.public_id}/buckets/${b!.public_id}`, {
      shares: [{ public_id: share.public_id, name: share.name, share_pct: 100, settings: { backfill_source_offer_id: 999 } }],
    });
    expect(res.status).toBe(400);
    expect(res.json["fields"]).toEqual({ "shares[0].backfill_source_offer_id": "offer 999 does not exist" });
  });
});

describeDb("#11 C2 — the last Bucket catches everyone else", () => {
  it("allow: a conditioned Bucket is added ABOVE \"Everyone else\", which stays last with its revision", async () => {
    const f = seed();
    const a = await newAuction(f);
    const [everyone] = await buckets(f, a.public_id);
    const res = await api(f, "POST", `/auctions/${a.public_id}/buckets`, { name: "Owners", conditions_json: QUALIFIED });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const items = await buckets(f, a.public_id);
    expect(items.map((b) => b.name)).toEqual(["Owners", "Everyone else"]);
    expect(items[1]!.revision).toBe(everyone!.revision);
    const third = await api(f, "POST", `/auctions/${a.public_id}/buckets`, { name: "Renters", conditions_json: QUALIFIED });
    expect(third.status).toBe(201);
    expect((await buckets(f, a.public_id)).map((b) => b.name)).toEqual(["Owners", "Renters", "Everyone else"]);
  });

  it("refuse: deleting the last Bucket, the only Bucket, conditions on it, turning it off, or ordering a conditioned Bucket last", async () => {
    const f = seed();
    const a = await newAuction(f);
    const [everyone] = await buckets(f, a.public_id);
    const only = await api(f, "DELETE", `/auctions/${a.public_id}/buckets/${everyone!.public_id}`);
    expect(only.status).toBe(400);
    expect(only.json["error"]).toBe("The last Bucket catches everyone else, so it can't have conditions, be paused or be removed.");
    const owners = (await api(f, "POST", `/auctions/${a.public_id}/buckets`, { name: "Owners", conditions_json: QUALIFIED })).json as unknown as BucketJson;
    const del = await api(f, "DELETE", `/auctions/${a.public_id}/buckets/${everyone!.public_id}`);
    expect(del.status).toBe(400);
    expect(del.json["error"]).toBe(LAST_BUCKET_ERROR);
    const cond = await api(f, "PATCH", `/auctions/${a.public_id}/buckets/${everyone!.public_id}`, { conditions_json: QUALIFIED });
    expect(cond.status).toBe(400);
    const off = await api(f, "PATCH", `/auctions/${a.public_id}/buckets/${everyone!.public_id}`, { enabled: false });
    expect(off.status).toBe(400);
    const order = await api(f, "PUT", `/auctions/${a.public_id}/buckets/order`, { order: [everyone!.public_id, owners.public_id] });
    expect(order.status).toBe(400);
    expect(order.json["error"]).toBe(LAST_BUCKET_ERROR);
    // nothing moved or changed
    const items = await buckets(f, a.public_id);
    expect(items.map((b) => [b.name, b.enabled, b.conditions_json.groups.length])).toEqual([
      ["Owners", true, 1],
      ["Everyone else", true, 0],
    ]);
    // allowed: renaming the last Bucket, and deleting a Bucket above it
    expect((await api(f, "PATCH", `/auctions/${a.public_id}/buckets/${everyone!.public_id}`, { name: "The rest" })).status).toBe(200);
    expect((await api(f, "DELETE", `/auctions/${a.public_id}/buckets/${owners.public_id}`)).status).toBe(200);
  });

  it("refuse: a conditioned first Bucket on an auction with none (it would be last)", async () => {
    const f = seed();
    const a = await newAuction(f);
    f.sdb.prepare("UPDATE leadgen_auction_buckets SET deleted_at = 1 WHERE auction_id = ?").run(a.id);
    const res = await api(f, "POST", `/auctions/${a.public_id}/buckets`, { name: "Owners", conditions_json: QUALIFIED });
    expect(res.status).toBe(400);
    expect((await api(f, "POST", `/auctions/${a.public_id}/buckets`, { name: "Everyone" })).status).toBe(201);
  });
});

describeDb("#11 C3 — PATCH /auctions/:id", () => {
  function addAfterShownRule(f: Fx, auctionId: number, showSeconds: number | null): void {
    const funnel = mintPublicId("funnel");
    f.sdb.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, display_order) VALUES (?, ?, 'Loans', 'active', 1)").run(funnel, f.quoteId);
    const funnelId = (f.sdb.prepare("SELECT id FROM leadgen_funnels WHERE public_id = ?").get(funnel) as { id: number }).id;
    const variant = mintPublicId("funnel_variant");
    f.sdb
      .prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label, traffic_allocation_bp, funnel_design_id, status, content_version, auction_id) VALUES (?, ?, 'A', 10000, 'default', 'active', 1, ?)")
      .run(variant, funnelId, auctionId);
    const variantId = (f.sdb.prepare("SELECT id FROM leadgen_funnel_variants WHERE public_id = ?").get(variant) as { id: number }).id;
    f.sdb
      .prepare("INSERT INTO leadgen_funnel_rules (public_id, variant_id, rule_type, conditions_json, conditions_hash, redirect_show_seconds) VALUES (?, ?, 'redirect_direct_offer', '{\"groups\":[]}', '', ?)")
      .run(mintPublicId("funnel_rule"), variantId, showSeconds);
  }

  it("allow: \"Open … and hide\" on an auction with no such rule; it is stored", async () => {
    const f = seed();
    const a = await newAuction(f);
    expect((await api(f, "GET", `/auctions/${a.public_id}`)).json["click_behavior"]).toBe("keep");
    const res = await api(f, "PATCH", `/auctions/${a.public_id}`, { click_behavior: "new_tab_hide" });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect(res.json["click_behavior"]).toBe("new_tab_hide");
    expect((await api(f, "PATCH", `/auctions/${a.public_id}`, { click_behavior: "other" })).status).toBe(400);
  });

  it("refuse (K4): a funnel variant using the auction has an \"After the offer is shown\" redirect rule; a plain redirect rule doesn't block", async () => {
    const f = seed();
    const plain = await newAuction(f, "Plain redirect");
    addAfterShownRule(f, plain.id, null);
    expect((await api(f, "PATCH", `/auctions/${plain.public_id}`, { click_behavior: "new_tab_hide" })).status).toBe(200);

    const a = await newAuction(f, "A Business loans");
    addAfterShownRule(f, a.id, 5);
    const res = await api(f, "PATCH", `/auctions/${a.public_id}`, { click_behavior: "new_tab_hide" });
    expect(res.status).toBe(400);
    expect(res.json["error"]).toBe('Not allowed with an "After the offer is shown" redirect rule.');
    expect(f.sdb.prepare("SELECT click_behavior FROM leadgen_auctions WHERE id = ?").get(a.id)).toEqual({ click_behavior: "keep" });
  });

  it("refuse (K11): back to \"Keep the page as it is\" while a share fills \"When nothing else is left\"", async () => {
    const f = seed();
    const a = await newAuction(f);
    await api(f, "PATCH", `/auctions/${a.public_id}`, { click_behavior: "new_tab_hide" });
    const [b] = await buckets(f, a.public_id);
    const share = b!.shares[0]!;
    await api(f, "PATCH", `/auctions/${a.public_id}/buckets/${b!.public_id}`, {
      shares: [{ public_id: share.public_id, name: share.name, share_pct: 100, settings: { backfill: "enabled", backfill_trigger: "on_nothing_left" } }],
    });
    const res = await api(f, "PATCH", `/auctions/${a.public_id}`, { click_behavior: "keep" });
    expect(res.status).toBe(400);
    expect(res.json["error"]).toBe('"When nothing else is left" works only with "Open the partner in a new tab and hide that card".');
  });

  it("refuse: a PATCH with only winner_logic writes nothing and changes no updated_at; with a name, only the name changes", async () => {
    const f = seed();
    const a = await newAuction(f);
    f.sdb.prepare("UPDATE leadgen_auctions SET updated_at = 1000 WHERE id = ?").run(a.id);
    const before = f.sdb.prepare("SELECT * FROM leadgen_auctions WHERE id = ?").get(a.id);
    f.writes.length = 0;
    const res = await api(f, "PATCH", `/auctions/${a.public_id}`, { winner_logic: "sum_bids" });
    expect(res.status).toBe(200);
    expect(f.writes).toEqual([]);
    expect(f.sdb.prepare("SELECT * FROM leadgen_auctions WHERE id = ?").get(a.id)).toEqual(before);
    // every moved field together: still nothing
    await api(f, "PATCH", `/auctions/${a.public_id}`, {
      auction_type: "dynamic", winner_logic: "sum_bids", floor_type: "absolute_bid", floor_value: 3, mixed_payout_warn: false,
      multi_offer: "enabled", surface_static_bid_offers: false, banner_slots_count: 1, max_carriers_per_offer: 1,
      max_total_carriers: 1, timeout_ms: 100, backfill: "enabled", backfill_trigger: "on_click", backfill_source_offer_id: null,
      remove_clicked_offers: true, removal_scope: "carrier",
    });
    expect(f.writes).toEqual([]);
    expect(f.sdb.prepare("SELECT * FROM leadgen_auctions WHERE id = ?").get(a.id)).toEqual(before);
    // a name with them: the name is saved, the moved fields keep their values
    const named = await api(f, "PATCH", `/auctions/${a.public_id}`, { auction_name: "Renamed", winner_logic: "sum_bids", timeout_ms: 1 });
    expect(named.status).toBe(200);
    const row = f.sdb.prepare("SELECT auction_name, winner_logic, timeout_ms FROM leadgen_auctions WHERE id = ?").get(a.id);
    expect(row).toEqual({ auction_name: "Renamed", winner_logic: "highest_bid", timeout_ms: 2500 });
  });
});

describeDb("#11 C3 — POST /auctions strips the moved fields like PATCH (#283 review 11)", () => {
  it("a create with every moved field stores the same row and the same 'Everyone' share as a plain create", async () => {
    const f = seed();
    const plain = await newAuction(f, "Plain");
    const res = await api(f, "POST", "/auctions", {
      auction_name: "With moved fields", quote_id: f.quoteId,
      auction_type: "dynamic", winner_logic: "sum_bids", floor_type: "absolute_bid", floor_value: 3, mixed_payout_warn: false,
      multi_offer: "enabled", surface_static_bid_offers: false, banner_slots_count: 1, max_carriers_per_offer: 1,
      max_total_carriers: 1, timeout_ms: 100, backfill: "enabled", backfill_trigger: "on_click", backfill_source_offer_id: null,
      remove_clicked_offers: true, removal_scope: "carrier",
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const cols = "auction_type, winner_logic, floor_type, floor_value, mixed_payout_warn, multi_offer, surface_static_bid_offers, banner_slots_count, max_carriers_per_offer, max_total_carriers, timeout_ms, backfill, backfill_trigger, backfill_source_offer_id, remove_clicked_offers, removal_scope";
    const row = (id: unknown) => f.sdb.prepare(`SELECT ${cols} FROM leadgen_auctions WHERE id = ?`).get(id);
    expect(row(res.json["id"])).toEqual(row(plain.id));
    const settings = async (pub: string) => (await buckets(f, pub)).map((b) => b.shares.map((sh) => (sh as unknown as { settings: unknown }).settings));
    expect(await settings(res.json["public_id"] as string)).toEqual(await settings(plain.public_id));
  });
});

describeDb("#11 C4 — the stored auction type follows the offers (K2)", () => {
  it("adding a bidding offer makes a static auction dynamic; pausing it doesn't flip it back; its calls_provider_api off does", async () => {
    const f = seed();
    const a = await newAuction(f);
    expect(f.sdb.prepare("SELECT auction_type FROM leadgen_auctions WHERE id = ?").get(a.id)).toEqual({ auction_type: "static" });
    const fixed = insertOffer(f, "Fixed");
    const bidder = insertOffer(f, "Bidder", { calls: 1 });
    const put = await api(f, "PUT", `/auctions/${a.public_id}/offers`, {
      offers: [{ offer_placement_id: fixed.placement }, { offer_placement_id: bidder.placement }],
    });
    expect(put.status, JSON.stringify(put.json)).toBe(200);
    expect(f.sdb.prepare("SELECT auction_type FROM leadgen_auctions WHERE id = ?").get(a.id)).toEqual({ auction_type: "dynamic" });

    // pausing the bidding offer: any status counts, so it stays dynamic
    f.sdb.prepare("UPDATE leadgen_offers SET status = 'paused' WHERE id = ?").run(bidder.id);
    expect(f.sdb.prepare("SELECT auction_type FROM leadgen_auctions WHERE id = ?").get(a.id)).toEqual({ auction_type: "dynamic" });

    // the offer stops calling its partner (the offers handler): every auction holding it is worked out again
    f.sdb.prepare("UPDATE leadgen_offers SET status = 'active' WHERE id = ?").run(bidder.id);
    const off = await api(f, "PATCH", `/offers/${bidder.public_id}`, { calls_provider_api: false });
    expect(off.status, JSON.stringify(off.json)).toBe(200);
    expect(f.sdb.prepare("SELECT auction_type FROM leadgen_auctions WHERE id = ?").get(a.id)).toEqual({ auction_type: "static" });
  });

  it("a PUT with only fixed-price offers keeps a static auction static (no write to it)", async () => {
    const f = seed();
    const a = await newAuction(f);
    f.sdb.prepare("UPDATE leadgen_auctions SET updated_at = 1000 WHERE id = ?").run(a.id);
    const fixed = insertOffer(f, "Fixed");
    expect((await api(f, "PUT", `/auctions/${a.public_id}/offers`, { offers: [{ offer_placement_id: fixed.placement }] })).status).toBe(200);
    expect(f.sdb.prepare("SELECT auction_type, updated_at FROM leadgen_auctions WHERE id = ?").get(a.id)).toEqual({ auction_type: "static", updated_at: 1000 });
  });
});

describeDb("#11 C5 — rules", () => {
  async function setup() {
    const f = seed();
    const a = await newAuction(f);
    const quin = insertOffer(f, "QuinStreetHome", { auctionId: a.id });
    const ads = insertOffer(f, "AdsByMoneyHome", { auctionId: a.id });
    const outside = insertOffer(f, "Elsewhere");
    const [b] = await buckets(f, a.public_id);
    return { f, a, quin, ads, outside, share: b!.shares[0]!.public_id };
  }

  it("allow: a company rule scoped to QuinStreetHome saves with its offer; a new company Show only defaults to Show nothing (K10)", async () => {
    const { f, a, quin, share } = await setup();
    const res = await api(f, "POST", `/auctions/${a.public_id}/rules`, {
      share_id: share, rule_level: "carrier", action: "include_only", target_offer_id: quin.id,
      carrier_match_json: { carrier_names: ["Geico"] },
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    expect(res.json["target_offer_id"]).toBe(quin.id);
    expect(res.json["strictly_override"]).toBe(true);
    // "Show the others" is kept when asked for; Hide has no such default
    const others = await api(f, "POST", `/auctions/${a.public_id}/rules`, {
      share_id: share, rule_level: "carrier", action: "include_only", strictly_override: false, carrier_match_json: { carrier_keys: ["allstate"] },
    });
    expect(others.json["strictly_override"]).toBe(false);
    expect(others.json["target_offer_id"]).toBeNull();
    const hide = await api(f, "POST", `/auctions/${a.public_id}/rules`, { share_id: share, rule_level: "carrier", action: "exclude", carrier_match_json: { carrier_keys: ["progressive"] } });
    expect(hide.json["strictly_override"]).toBe(false);
  });

  it("offer rules keep \"Overrides other rules\" (it forces a partner)", async () => {
    const { f, a, ads, share } = await setup();
    const res = await api(f, "POST", `/auctions/${a.public_id}/rules`, { share_id: share, rule_level: "offer", action: "include_only", target_offer_id: ads.id, strictly_override: true });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    expect(res.json["strictly_override"]).toBe(true);
  });

  it("refuse: scoping a company rule to an offer outside the auction", async () => {
    const { f, a, outside, share } = await setup();
    const res = await api(f, "POST", `/auctions/${a.public_id}/rules`, {
      share_id: share, rule_level: "carrier", action: "exclude", target_offer_id: outside.id, carrier_match_json: { carrier_keys: ["geico"] },
    });
    expect(res.status).toBe(400);
    expect(res.json["fields"]).toEqual({ target_offer_id: "Pick one of this auction's offers." });
  });

  it("refuse: Allow list / Block list, a share of traffic inside a share, and a rule with no share on an auction with Buckets", async () => {
    const { f, a, quin, share } = await setup();
    for (const action of ["allow_list", "block_list"]) {
      const res = await api(f, "POST", `/auctions/${a.public_id}/rules`, { share_id: share, rule_level: "offer", action, target_offer_id: quin.id });
      expect(res.status).toBe(400);
      expect(res.json["fields"]).toEqual({ action: "Use Show only or Hide." });
    }
    const pct = await api(f, "POST", `/auctions/${a.public_id}/rules`, { share_id: share, rule_level: "offer", action: "exclude", target_offer_id: quin.id, traffic_share_pct: 50 });
    expect(pct.status).toBe(400);
    expect(pct.json["fields"]).toEqual({ traffic_share_pct: "Shares split traffic." });
    const wf = await api(f, "POST", `/auctions/${a.public_id}/rules`, { share_id: share, action: "waterfall", tiers: [[quin.id]], traffic_share_pct: 50 });
    expect(wf.status).toBe(400);
    const noShare = await api(f, "POST", `/auctions/${a.public_id}/rules`, { rule_level: "offer", action: "exclude", target_offer_id: quin.id });
    expect(noShare.status).toBe(400);
    expect(noShare.json["fields"]).toEqual({ share_id: "This Auction has Buckets: add the rule inside one of their shares." });
    expect(f.sdb.prepare("SELECT COUNT(*) AS n FROM leadgen_auction_rules").get()).toEqual({ n: 0 });
    // allowed: the same rules done the new way
    expect((await api(f, "POST", `/auctions/${a.public_id}/rules`, { share_id: share, rule_level: "offer", action: "exclude", target_offer_id: quin.id, traffic_share_pct: null })).status).toBe(201);
  });

  it("#283 review 10: an 'any offer' company rule and an 'offer X' rule for the same company clash (409); offer X vs offer Y do not", async () => {
    const { f, a, quin, ads, share } = await setup();
    const rule = (target: number | null, action: "include_only" | "exclude") =>
      api(f, "POST", `/auctions/${a.public_id}/rules`, {
        share_id: share, rule_level: "carrier", action, target_offer_id: target, priority: 50, strictly_override: true,
        carrier_match_json: { carrier_names: ["Geico"] },
      });
    expect((await rule(null, "include_only")).status).toBe(201);
    const clash = await rule(quin.id, "exclude");
    expect(clash.status, JSON.stringify(clash.json)).toBe(409);
    expect(f.sdb.prepare("SELECT COUNT(*) AS n FROM leadgen_auction_rules").get()).toEqual({ n: 1 });
    // two different offers never run into each other
    f.sdb.prepare("DELETE FROM leadgen_auction_rules").run();
    expect((await rule(quin.id, "include_only")).status).toBe(201);
    expect((await rule(ads.id, "exclude")).status).toBe(201);
    // and the reverse order: offer X first, then "any offer", clashes too
    expect((await rule(null, "exclude")).status).toBe(409);
  });

  // #283 review 3: suggestions come from the small daily mirror (auction, offer,
  // company, day), never from the provider log.
  const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
  const mirror = (f: { sdb: { prepare(sql: string): { run(...a: unknown[]): unknown } } }, auction: string, offer: string, key: string, name: string, daysAgo: number) =>
    f.sdb
      .prepare("INSERT INTO leadgen_analytics_carrier (auction_public_id, offer_public_id, carrier_key, carrier_name, date, carrier_impressions) VALUES (?, ?, ?, ?, ?, 1)")
      .run(auction, offer, key, name, day(daysAgo));

  it("companies_seen: this auction's companies of the last 7 days from the daily mirror, newest first; an 8-day-old or other auction's company and provider-log rows are not suggested", async () => {
    const { f, a, quin, ads, outside } = await setup();
    mirror(f, a.public_id, quin.public_id, "geico", "Geico", 1);
    mirror(f, a.public_id, quin.public_id, "ratezip", "", 1);
    mirror(f, a.public_id, ads.public_id, "progressive", "Progressive", 0);
    mirror(f, a.public_id, ads.public_id, "geico_2", "GEICO", 0);
    mirror(f, a.public_id, quin.public_id, "oldco", "Old Co", 8);
    mirror(f, "lga_other", outside.public_id, "otherco", "Other Co", 0);
    f.sdb
      .prepare("INSERT INTO leadgen_provider_request_log (offer_public_id, environment, parsed_carriers_json) VALUES (?, 'production', ?)")
      .run(quin.public_id, JSON.stringify([{ carrier_key: "logonly", carrier_name: "Log Only" }]));
    const res = await api(f, "GET", `/auctions/${a.public_id}/rules`);
    expect(res.status).toBe(200);
    expect(res.json["companies_seen"]).toEqual([
      { name: "GEICO", key: "geico_2" },
      { name: "Progressive", key: "progressive" },
      { name: "", key: "ratezip" },
    ]);
  });

  it("companies_seen keeps at most 200 companies", async () => {
    const { f, a, quin } = await setup();
    for (let i = 0; i < 250; i++) mirror(f, a.public_id, quin.public_id, `c${i}`, `Company ${i}`, 0);
    const res = await api(f, "GET", `/auctions/${a.public_id}/rules`);
    expect((res.json["companies_seen"] as unknown[]).length).toBe(200);
  });
});

describeDb("#11 C6 — banner and offer guards", () => {
  it("refuse: a manual (\"By hand\") banner save; allow: automatic", async () => {
    const f = seed();
    const a = await newAuction(f);
    const manual = await api(f, "PUT", `/auctions/${a.public_id}/banner`, { mode: "manual", banner_config_json: { headline: "x" } });
    expect(manual.status).toBe(400);
    expect(Object.keys(manual.json["fields"] as object)).toEqual(["mode"]);
    expect(f.sdb.prepare("SELECT COUNT(*) AS n FROM leadgen_auction_banners").get()).toEqual({ n: 0 });
    expect((await api(f, "PUT", `/auctions/${a.public_id}/banner`, { mode: "automatic", field_map_json: {} })).status).toBe(200);
  });

  it("refuse: deleting an offer used as a share's \"Fill from offer\" is blocked, naming the auction; allow: an unused offer deletes", async () => {
    const f = seed();
    const a = await newAuction(f, "A Car Insurance");
    const source = insertOffer(f, "Source");
    const unused = insertOffer(f, "Unused");
    const [b] = await buckets(f, a.public_id);
    const share = b!.shares[0]!;
    expect((await api(f, "PATCH", `/auctions/${a.public_id}/buckets/${b!.public_id}`, {
      shares: [{ public_id: share.public_id, name: share.name, share_pct: 100, settings: { backfill: "enabled", backfill_trigger: "on_click", backfill_source_offer_id: source.id } }],
    })).status).toBe(200);
    const blocked = await api(f, "DELETE", `/offers/${source.public_id}?mode=hard`);
    expect(blocked.status).toBe(409);
    const kinds = (blocked.json["usage"] as { kinds: Array<{ kind: string; items: Array<{ name: string }> }> }).kinds;
    const kind = kinds.find((k) => k.kind === "auction_backfill_source")!;
    expect(kind.items.map((i) => i.name)).toEqual(["A Car Insurance"]);
    expect(f.sdb.prepare("SELECT COUNT(*) AS n FROM leadgen_offers WHERE id = ?").get(source.id)).toEqual({ n: 1 });
    const ok = await api(f, "DELETE", `/offers/${unused.public_id}?mode=hard`);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
  });

  it("best effort: on a database before 0097 the usage check still reads the auctions' own fill source", async () => {
    const f = seed({ before0097: true });
    const res = await api(f, "POST", "/auctions", { auction_name: "Old", quote_id: f.quoteId });
    const source = insertOffer(f, "Source");
    f.sdb.prepare("UPDATE leadgen_auctions SET backfill_source_offer_id = ? WHERE id = ?").run(source.id, res.json["id"]);
    const blocked = await api(f, "DELETE", `/offers/${source.public_id}?mode=hard`);
    expect(blocked.status).toBe(409);
    const kinds = (blocked.json["usage"] as { kinds: Array<{ kind: string; items: Array<{ name: string }> }> }).kinds;
    expect(kinds.find((k) => k.kind === "auction_backfill_source")!.items.map((i) => i.name)).toEqual(["Old"]);
  });
});

describeDb("#11 C7 — the legacy auction pages", () => {
  async function page(f: Fx, path: string): Promise<string> {
    // ?inspector=1: the legacy page alone (the editor host is phase 2).
    const res = await admin.request(`${path}${path.includes("?") ? "&" : "?"}inspector=1`, {}, f.env);
    expect(res.status).toBe(200);
    const html = await res.text();
    // every inline page script still parses (the editor script is one big template)
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    expect(scripts.some((js) => js.includes("lg-auction-editor") || js.includes("lg-a-name"))).toBe(true);
    for (const js of scripts) expect(() => new Function(js)).not.toThrow();
    return html;
  }

  it("New auction has no Type; Settings keeps only the page fields plus \"When a card is clicked\"; the tab reads Who goes where", async () => {
    const f = seed();
    expect(await page(f, "/admin/leadgen/auction/new")).not.toContain("lg-a-type");
    const a = await newAuction(f);
    insertOffer(f, "Fixed", { auctionId: a.id });
    const html = await page(f, `/admin/leadgen/auction/${a.public_id}/edit`);
    for (const gone of ["lg-a-type", "lg-a-winner", "lg-a-floor-type", "lg-a-multi", "lg-a-slots", "lg-a-max-per-offer", "lg-a-max-total", "lg-a-timeout", "lg-a-backfill", "lg-a-remove-clicked", "lg-a-removal-scope", "lg-a-mixed-warn", "lg-a-surface-static"]) {
      expect(html, gone).not.toContain(`id="${gone}"`);
    }
    expect(html).toContain("When a card is clicked");
    expect(html).toContain("Keep the page as it is");
    expect(html).toContain("Open the partner in a new tab and hide that card");
    expect(html).toContain("Who wins and how many cards show is set per Bucket share, in Who goes where.");
    expect(html).toContain('data-tab="rules">Who goes where</button>');
    expect(html).not.toContain('data-tab="rules">Rules</button>');
    // the per-auction price shows for every offer (no static-only hiding)
    expect(html).toContain(".lg-static-only{display:inline-flex}");
    expect(html).not.toContain("lg-auction-static");
    // Card look: no "By hand" mode or its four boxes
    for (const gone of ["lg-banner-mode", "lg-b-headline", "lg-b-subheadline", "lg-b-logo", "lg-b-legal"]) expect(html, gone).not.toContain(gone);
    expect(html).toContain("A card's text comes from its offer: the partner's reply, or the offer's own \"Card the visitor sees\".");
  });

  it("Who goes where: the last Bucket line, share summaries with \"Open\", and the copy help under + Add share", async () => {
    const f = seed();
    const a = await newAuction(f);
    await api(f, "POST", `/auctions/${a.public_id}/buckets`, { name: "Owners", conditions_json: QUALIFIED, shares: [{ name: "A", share_pct: 50 }, { name: "B", share_pct: 50 }] });
    const html = await page(f, `/admin/leadgen/auction/${a.public_id}/edit?tab=rules`);
    expect(html).toContain("Everyone else · always last · no conditions");
    expect(html).toContain("Highest bid · 10% floor · winner only · 5 cards, 3 per offer · 0 rules");
    expect(html).toContain(">Open</a>");
    expect(html).not.toContain(">Open rules</a>");
    expect(html).toContain("A new share starts as a copy of the first.");
    expect(html).toContain("To split offers by percentage, give each offer its own share.");
    expect(html).toContain('id="lg-bk-shares" class="lg-scalars"');
  });

  it("the share page: settings card with every field, rule form with Companies (suggested), no Share of traffic / Allow / Block / JSON", async () => {
    const f = seed();
    const a = await newAuction(f);
    const quin = insertOffer(f, "QuinStreetHome", { auctionId: a.id });
    for (const [key, name] of [["ratezip", ""], ["geico", "Geico"]]) {
      f.sdb
        .prepare("INSERT INTO leadgen_analytics_carrier (auction_public_id, offer_public_id, carrier_key, carrier_name, date) VALUES (?, ?, ?, ?, ?)")
        .run(a.public_id, quin.public_id, key, name, new Date().toISOString().slice(0, 10));
    }
    const [b] = await buckets(f, a.public_id);
    const html = await page(f, `/admin/leadgen/auction/${a.public_id}/edit?share=${b!.shares[0]!.public_id}`);
    expect(html).toContain("Who goes where</a> › Everyone else › <b>Everyone (100%)</b>");
    for (const label of ["Wait for partners at most", "Winner", "Lowest accepted bid", "Warn when offers are paid differently", "Include fixed-price offers", "Show at most", "From one offer, at most", "Fill empty slots", "Fill them", "Fill from offer", "No limit", "All remaining", "A waterfall step always shows all its offers.", "Most cards a visitor sees at once.", "Most cards one partner can fill."]) {
      expect(html, label).toContain(label);
    }
    // "When nothing else is left" only with "Open … and hide" (K11)
    expect(html).not.toContain("When nothing else is left");
    await api(f, "PATCH", `/auctions/${a.public_id}`, { click_behavior: "new_tab_hide" });
    const hide = await page(f, `/admin/leadgen/auction/${a.public_id}/edit?share=${b!.shares[0]!.public_id}`);
    expect(hide).toContain("When nothing else is left");
    // rule form
    for (const label of ["Applies to", "One offer", "A group of offers", "Companies", "From offer", "Any offer", "If none of them is there", "Show nothing", "Show the others", "Overrides other rules", "Hide acts before the floor and the winner. Show only acts after the floor and before the winner."]) {
      expect(html, label).toContain(label);
    }
    expect(html).toContain('data-company-name="" data-company-key="ratezip"');
    expect(html).toContain('data-company-name="Geico" data-company-key="geico"');
    for (const gone of ['id="lg-r-share"', "Share of traffic (%)", "Allow list", "Block list", "lg-r-carrier-match", "Carrier match JSON"]) expect(html, gone).not.toContain(gone);
  });

  it("the share page shows the mixed-payout warning from the share's own switch", async () => {
    const f = seed();
    const a = await newAuction(f);
    insertOffer(f, "Cpl", { auctionId: a.id });
    const cpc = insertOffer(f, "Cpc", { auctionId: a.id });
    f.sdb.prepare("UPDATE leadgen_offers SET offer_type = 'cpc' WHERE id = ?").run(cpc.id);
    const [b] = await buckets(f, a.public_id);
    const path = `/admin/leadgen/auction/${a.public_id}/edit?share=${b!.shares[0]!.public_id}`;
    expect(await page(f, path)).toContain("data-mixed-payout-warn");
    f.sdb.prepare("UPDATE leadgen_auction_bucket_shares SET mixed_payout_warn = 0").run();
    f.sdb.prepare("UPDATE leadgen_auctions SET mixed_payout_warn = 1").run();
    expect(await page(f, path)).not.toContain("data-mixed-payout-warn");
  });
});
