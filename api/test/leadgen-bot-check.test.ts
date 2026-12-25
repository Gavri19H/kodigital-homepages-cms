// Ticket #13 "Bot score" (migration 0094) — Stream C1.
//
// Every case is titled with its contract id (C1-1a … C1-7). Real routes over a
// node:sqlite D1 with every migration from 0036 on; Google, the providers and
// the event stream are captured fetch stubs (no network). Google's answer
// shape comes from test/fixtures/recaptcha-assessment*.json (Stream D, real
// recordings); until those files exist the D2 shape from the contract is used.

import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import app from "../src/index";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { defaultShareSettings } from "../src/admin/leadgen/auctions-handlers";
import { matchBucket, type AuctionBucket } from "../src/leadgen/auction-buckets";
import { SERVER_VISITOR_RULE_FIELDS, VISITOR_RULE_FIELDS } from "../src/admin/leadgen/rule-fields-visitor";
import { BOT_TOKEN_COOKIE, botCheckShellScript, botCheckSiteKey, readBotScore } from "../src/public/leadgen/bot-check";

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
// Same D1 double as leadgen-auction-buckets.test.ts (batch() returns rows for SELECTs like real D1), plus `sqlLog`: every statement prepared.
const READER = /^\s*(SELECT|WITH)\b/i;
function numberedToPlain(sql: string, binds: unknown[]): { sql: string; binds: unknown[] } {
  if (!/\?\d/.test(sql)) return { sql, binds };
  const out: unknown[] = [];
  const text = sql.replace(/\?(\d+)/g, (_m, n: string) => (out.push(binds[Number(n) - 1]), "?"));
  return { sql: text, binds: out };
}
function d1FromSqlite(sdb: SqliteDb, sqlLog: string[]): D1Database {
  return {
    prepare(rawSql: string) {
      sqlLog.push(rawSql);
      let sql = rawSql;
      let binds: unknown[] = [];
      const stmt = {
        bind(...a: unknown[]) { ({ sql, binds } = numberedToPlain(rawSql, a)); return stmt; },
        async first<T = unknown>(): Promise<T | null> { return (sdb.prepare(sql).get(...binds) ?? null) as T | null; },
        async all<T = unknown>() { return { results: sdb.prepare(sql).all(...binds) as T[], success: true, meta: { duration: 0 } }; },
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
    async get(key: string) { return store.get(key) ?? null; },
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
    async put(key: string, value: string) { store.set(key, value); },
    async delete(key: string) { store.delete(key); },
    async list() { return { keys: [...store.keys()].map((name) => ({ name })), list_complete: true, cursor: "" }; },
  } as unknown as KVNamespace;
}

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(TEST_DIR, "..", "migrations");
const TENANT_HOST = "loans.example.com";
const TENANT_ORIGIN = `http://${TENANT_HOST}`;
const API = "/api/admin/leadgen";
const DatabaseSync = loadDatabaseSync();
const describeDb = DatabaseSync === null ? describe.skip : describe;

const KEYS = { RECAPTCHA_SITE_KEY: "site-key-test", RECAPTCHA_API_KEY: "api-key-SECRET-test", RECAPTCHA_PROJECT_ID: "proj-test" } as const;
const TOKEN = "tok-SECRET-abcdefghijklmnop";
const PIXEL = "656145712939950";

// --- Google's answer: the real recordings when they exist, else the D2 shape --------------------
// FIXTURE SWAP (one line each): these two paths. A missing file falls back to the contract's D2 shape.
const FIXTURE_VALID = join(TEST_DIR, "fixtures", "recaptcha-assessment.json");
const FIXTURE_REUSED = join(TEST_DIR, "fixtures", "recaptcha-assessment-reused.json");

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const D2_VALID: Json = {
  name: "REDACTED", event: {},
  riskAnalysis: { score: 0.9, reasons: [], extendedVerdictReasons: [], challenge: "NOCAPTCHA", detectedBots: [], verifiedBots: [], lastChallengeType: "CHALLENGE_TYPE_UNSPECIFIED" },
  tokenProperties: { valid: true, invalidReason: "INVALID_REASON_UNSPECIFIED", hostname: "REDACTED", action: "results", createTime: "REDACTED" },
};
const D2_REUSED: Json = { ...D2_VALID, riskAnalysis: { ...D2_VALID["riskAnalysis"], score: 0 }, tokenProperties: { ...D2_VALID["tokenProperties"], valid: false, invalidReason: "DUPLICATE" } };
const loadJson = (path: string, fallback: Json): Json => (existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Json) : fallback);
const VALID_BASE = loadJson(FIXTURE_VALID, D2_VALID);
const REUSED_ANSWER = loadJson(FIXTURE_REUSED, D2_REUSED);

function assessment(o: { valid?: boolean; action?: string; hostname?: string; score?: unknown } = {}): Json {
  const a = structuredClone(VALID_BASE);
  const valid = o.valid ?? true;
  a["tokenProperties"] = { ...a["tokenProperties"], valid, action: o.action ?? "results", hostname: o.hostname ?? TENANT_HOST, ...(valid ? {} : { invalidReason: "EXPIRED" }) };
  a["riskAnalysis"] = { ...a["riskAnalysis"], score: "score" in o ? o.score : 0.3 };
  return a;
}
const ok = (body: Json, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// --- fetch stubs -------------------------------------------------------------------------------
interface GoogleCall { url: string; init: RequestInit; headers: Headers; body: Json }
interface Net { google: GoogleCall[]; providers: string[]; answer: (call: number) => Response | Promise<Response> }
function stubNet(answer: Net["answer"] = () => ok(assessment())): Net {
  const net: Net = { google: [], providers: [], answer };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes("recaptchaenterprise.googleapis.com")) {
      net.google.push({ url, init: init ?? {}, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body ?? "{}")) as Json });
      return net.answer(net.google.length - 1);
    }
    if (url.includes("firehose")) return new Response(JSON.stringify({ FailedPutCount: 0, RequestResponses: [] }), { status: 200 });
    net.providers.push(new URL(url).hostname.split(".")[0] ?? "");
    return new Response(JSON.stringify({ url: "https://lender-b.example/go" }), { status: 200 });
  });
  return net;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// --- the seeded funnel (the send-only route harness) ---------------------------------------------
interface Fixture {
  sdb: SqliteDb;
  env: Env;
  sqlLog: string[];
  auctionPublic: string;
  funnelPublic: string;
  sectionId: number;
  variant: { id: number; public_id: string };
}
function seed(envExtra: Record<string, unknown> = KEYS): Fixture {
  const sdb = new (DatabaseSync as DatabaseSyncCtor)(":memory:");
  const sqlLog: string[] = [];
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
    runSql(sdb, readFileSync(join(MIGRATIONS_DIR, f), "utf8"));
  }
  const env = {
    DB: d1FromSqlite(sdb, sqlLog),
    CACHE: makeKvStub(),
    MEDIA: {} as R2Bucket,
    APP_ENV: "test",
    ADMIN_HOST: "cms.example.com",
    ADMIN_BASE_URL: "https://cms.example.com",
    ADMIN_BASE_PATH: "/admin",
    CACHE_API_ENABLED: "false",
    DEV_BYPASS_AUTH: "true",
    LEADGEN_CONFIG_SIGNING_KEY: "bot-check-signing-key-test-only",
    AWS_ACCESS_KEY_ID: "k",
    AWS_SECRET_ACCESS_KEY: "s",
    LEADGEN_EVENTS_FIREHOSE_STREAM: "leadgen-events",
    ...envExtra,
  } as unknown as Env;

  const quotePublic = mintPublicId("quote");
  sdb.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json, status) VALUES (?, 'Loans', 'quote_funnel', '[\"life\"]', 'active')").run(quotePublic);
  const quoteId = (sdb.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quotePublic) as { id: number }).id;
  const auctionPublic = mintPublicId("auction");
  sdb
    .prepare(
      `INSERT INTO leadgen_auctions
         (public_id, auction_name, auction_type, winner_logic, floor_type, floor_value, multi_offer,
          surface_static_bid_offers, banner_slots_count, max_carriers_per_offer, max_total_carriers,
          backfill, backfill_trigger, remove_clicked_offers, removal_scope, timeout_ms, carrier_normalization_version, status, quote_id)
       VALUES (?, 'Bot auction', 'dynamic', 'highest_bid', 'percentage_of_max', 0, 'enabled', 1, 5, 3, 10,
               'disabled', 'on_slot_exhaustion', 0, 'offer', 2500, 1, 'active', ?)`,
    )
    .run(auctionPublic, quoteId);
  const auctionId = (sdb.prepare("SELECT id FROM leadgen_auctions WHERE public_id = ?").get(auctionPublic) as { id: number }).id;
  const sectionPublic = mintPublicId("section");
  const comp = { type: "TwoButtonYesNo", question_id: "q_a1", question_key: "a1", internal_field: "a1", answer_type: "boolean" };
  sdb
    .prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, continue_mode, address_validation_enabled, status) VALUES (?, 'a1', 'quote_funnel', 'life', 'Headline', ?, 'button', 0, 'active')")
    .run(sectionPublic, JSON.stringify({ components: [comp] }));
  const sectionId = (sdb.prepare("SELECT id FROM leadgen_sections WHERE public_id = ?").get(sectionPublic) as { id: number }).id;
  const funnelPublic = mintPublicId("funnel");
  sdb.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, display_order) VALUES (?, ?, 'Loans Match', 'active', 1)").run(funnelPublic, quoteId);
  const funnelId = (sdb.prepare("SELECT id FROM leadgen_funnels WHERE public_id = ?").get(funnelPublic) as { id: number }).id;
  const variantPublic = mintPublicId("funnel_variant");
  sdb
    .prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label, traffic_allocation_bp, funnel_design_id, status, content_version, auction_id) VALUES (?, ?, 'A', 10000, 'default', 'active', 1, ?)")
    .run(variantPublic, funnelId, auctionId);
  const variantId = (sdb.prepare("SELECT id FROM leadgen_funnel_variants WHERE public_id = ?").get(variantPublic) as { id: number }).id;
  sdb.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, quote_id, section_id, position) VALUES (?, NULL, ?, 0)").run(variantId, sectionId);
  sdb.prepare("UPDATE leadgen_quotes SET default_funnel_id = ? WHERE id = ?").run(funnelId, quoteId);
  sdb.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('site-1', ?, 1, NULL)").run(quoteId);

  // One "Provider request" Offer that returns a card (the send-only harness' providerOffer, card flavour).
  const offerPublic = mintPublicId("offer");
  sdb
    .prepare(
      `INSERT INTO leadgen_offers
         (public_id, offer_name, provider, activity, vertical, conversion_tracking_method, offer_type,
          calls_provider_api, bid_source, request_execution_mode, static_bid_value, static_bid_currency,
          request_method, endpoint_production, endpoint_staging, status,
          static_logo_url, static_headline, static_subheadline, send_only_json)
       VALUES (?, 'Provider B', NULL, 'quote_funnel', 'life', 's2s_postback', 'cpl', 1, 'static', 'server', 30, 'USD',
               'POST', 'https://provider-b.example/quote', 'https://provider-b.example/staging-quote', 'active',
               'https://cdn.example/logo.png', 'Lender B', 'Call us', NULL)`,
    )
    .run(offerPublic);
  const offerId = (sdb.prepare("SELECT id FROM leadgen_offers WHERE public_id = ?").get(offerPublic) as { id: number }).id;
  const schemaPublic = mintPublicId("payload_schema_version");
  sdb
    .prepare("INSERT INTO leadgen_offer_payload_schemas (public_id, offer_id, version, schema_json, carrier_parse_json, carrier_parse_version, source) VALUES (?, ?, 1, ?, ?, 1, 'manual')")
    .run(schemaPublic, offerId, JSON.stringify({ version: 1, root: { type: "object", children: [] } }), JSON.stringify({ fields: { carrier_name: "Lender B", click_url: "{response:url}" } }));
  const schemaId = (sdb.prepare("SELECT id FROM leadgen_offer_payload_schemas WHERE public_id = ?").get(schemaPublic) as { id: number }).id;
  sdb.prepare("UPDATE leadgen_offers SET active_payload_schema_id = ?, last_test_status = 'passed', last_test_at = unixepoch(), last_test_source = 'test' WHERE id = ?").run(schemaId, offerId);
  const placementPublic = mintPublicId("offer_placement");
  sdb.prepare("INSERT INTO leadgen_offer_placements (public_id, offer_id, placement_id, is_default) VALUES (?, ?, 'plc-b', 1)").run(placementPublic, offerId);
  const placementId = (sdb.prepare("SELECT id FROM leadgen_offer_placements WHERE public_id = ?").get(placementPublic) as { id: number }).id;
  sdb.prepare("INSERT INTO leadgen_auction_offers (auction_id, offer_placement_id, offer_id, static_order, static_bid_override, enabled) VALUES (?, ?, ?, 0, NULL, 1)").run(auctionId, placementId, offerId);
  return { sdb, env, sqlLog, auctionPublic, funnelPublic, sectionId, variant: { id: variantId, public_id: variantPublic } };
}

const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
async function adminJson(f: Fixture, method: string, path: string, body?: unknown): Promise<{ status: number; json: Json }> {
  const res = await admin.request(`${API}${path}`, body === undefined ? { method } : jsonInit(method, body), f.env);
  return { status: res.status, json: (await res.json().catch(() => ({}))) as Json };
}
const patchFunnel = (f: Fixture, body: unknown) => adminJson(f, "PATCH", `/funnels/${f.funnelPublic}`, body);
const funnelRow = (f: Fixture) => f.sdb.prepare("SELECT bot_check, meta_pixel_id FROM leadgen_funnels WHERE public_id = ?").get(f.funnelPublic) as { bot_check: number; meta_pixel_id: string | null };
const versionOf = (f: Fixture) => (f.sdb.prepare("SELECT content_version AS v FROM leadgen_funnel_variants WHERE id = ?").get(f.variant.id) as { v: number }).v;
const purgeCount = (f: Fixture) => (f.sdb.prepare("SELECT COUNT(*) AS n FROM cache_purge_log").get() as { n: number }).n;

async function botFieldOf(f: Fixture): Promise<string> {
  const rf = await adminJson(f, "GET", `/auctions/${f.auctionPublic}/rule-fields`);
  const hit = (rf.json["fields"] as Array<{ internal_field: string; label: string }>).find((x) => x.label === "Bot score");
  expect(hit, "Bot score offered by the auction rule-fields API").toBeDefined();
  return hit!.internal_field;
}

// ================================================================================================
// C1-1 Fields
// ================================================================================================
describeDb("C1-1 fields", () => {
  it("C1-1a GET /auctions/:id/rule-fields lists bot_score, labelled \"Bot score\", value_type number", async () => {
    const f = seed();
    const rf = await adminJson(f, "GET", `/auctions/${f.auctionPublic}/rule-fields`);
    expect(rf.status).toBe(200);
    const hit = (rf.json["fields"] as Json[]).find((x) => x["internal_field"] === "bot_score");
    expect(hit).toMatchObject({ internal_field: "bot_score", label: "Bot score", value_type: "number" });
  });

  it("C1-1b GET /variants/:id/rule-fields and VISITOR_RULE_FIELDS do not list it (the server list does)", async () => {
    const f = seed();
    const rf = await adminJson(f, "GET", `/variants/${f.variant.public_id}/rule-fields`);
    expect(rf.status).toBe(200);
    expect((rf.json["fields"] as Json[]).some((x) => x["internal_field"] === "bot_score")).toBe(false);
    expect(VISITOR_RULE_FIELDS.some((x) => x.internal_field === "bot_score")).toBe(false);
    expect(SERVER_VISITOR_RULE_FIELDS.some((x) => x.internal_field === "bot_score")).toBe(true);
    // the server list is the visitor list plus Bot score only
    expect(SERVER_VISITOR_RULE_FIELDS.map((x) => x.internal_field)).toEqual([...VISITOR_RULE_FIELDS.map((x) => x.internal_field), "bot_score"]);
  });

  it("C1-1c the Bucket overview labels the condition \"Bot score\" (never the raw bot_score)", async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false); // the l8 overview route is registered only when the Dynamic lanes are on
    const f = seed();
    const field = await botFieldOf(f);
    // #11 (C2): the last Bucket takes no conditions, so a catch-all comes first.
    expect((await adminJson(f, "POST", `/auctions/${f.auctionPublic}/buckets`, { name: "Default" })).status).toBe(201);
    const made = await adminJson(f, "POST", `/auctions/${f.auctionPublic}/buckets`, { name: "Low bot score", conditions_json: { groups: [{ field, op: "lt", value: 0.5 }] } });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    const ov = await adminJson(f, "GET", "/dyn/l8/split-overview");
    expect(ov.status).toBe(200);
    const split = (ov.json["splits"] as Json[]).find((s) => s["auction_public_id"] === f.auctionPublic)!;
    const cond = split["buckets"][0]["fields"][0] as Json;
    expect(cond).toMatchObject({ field: "bot_score", label: "Bot score", op: "lt" });
    expect(JSON.stringify(cond["values"])).toContain("0.5");
    expect(cond["label"]).not.toBe("bot_score");
  });
});

// ================================================================================================
// C1-2 PATCH /funnels/:id
// ================================================================================================
describeDb("C1-2 PATCH bot_check", () => {
  it("C1-2a true stores 1, the variant version goes up, the reply carries it; false / 1 / 0 work too", async () => {
    const f = seed();
    expect(funnelRow(f).bot_check).toBe(0);
    const v0 = versionOf(f);
    const res = await patchFunnel(f, { bot_check: true });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect(res.json["bot_check"]).toBe(1);
    expect(funnelRow(f).bot_check).toBe(1);
    expect(versionOf(f)).toBe(v0 + 1);
    expect((await patchFunnel(f, { bot_check: 0 })).status).toBe(200);
    expect(funnelRow(f).bot_check).toBe(0);
    expect((await patchFunnel(f, { bot_check: 1 })).status).toBe(200);
    expect(funnelRow(f).bot_check).toBe(1);
    expect((await patchFunnel(f, { bot_check: false })).status).toBe(200);
    expect(funnelRow(f).bot_check).toBe(0);
  });

  it("C1-2b \"yes\" (and other junk) returns 400 with the message and writes nothing", async () => {
    const f = seed();
    const v0 = versionOf(f);
    for (const junk of ["yes", "true", 2, null, {}]) {
      const res = await patchFunnel(f, { bot_check: junk });
      expect(res.status, JSON.stringify(junk)).toBe(400);
      expect(res.json["fields"]["bot_check"]).toBe("bot_check must be true or false");
    }
    expect(funnelRow(f).bot_check).toBe(0);
    expect(versionOf(f)).toBe(v0);
  });

  it("C1-2c the same value again writes nothing and purges nothing", async () => {
    const f = seed();
    await patchFunnel(f, { bot_check: true });
    const [v1, p1] = [versionOf(f), purgeCount(f)];
    const again = await patchFunnel(f, { bot_check: true });
    expect(again.status).toBe(200);
    expect(versionOf(f)).toBe(v1);
    expect(purgeCount(f)).toBe(p1);
    // and a switched-off funnel told "off" again
    const g = seed();
    const [gv, gp] = [versionOf(g), purgeCount(g)];
    expect((await patchFunnel(g, { bot_check: false })).status).toBe(200);
    expect(versionOf(g)).toBe(gv);
    expect(purgeCount(g)).toBe(gp);
  });

  it("C1-2d changing only the pixel leaves bot_check alone (and the other way round)", async () => {
    const f = seed();
    await patchFunnel(f, { bot_check: true });
    expect((await patchFunnel(f, { meta_pixel_id: PIXEL })).status).toBe(200);
    expect(funnelRow(f)).toEqual({ bot_check: 1, meta_pixel_id: PIXEL });
    expect((await patchFunnel(f, { bot_check: false })).status).toBe(200);
    expect(funnelRow(f)).toEqual({ bot_check: 0, meta_pixel_id: PIXEL }); // the pixel survives a bot-check-only save
    expect((await patchFunnel(f, { meta_pixel_id: null })).status).toBe(200);
    expect(funnelRow(f)).toEqual({ bot_check: 0, meta_pixel_id: null });
  });
});

// ================================================================================================
// C1-3 Page head
// ================================================================================================
async function page(f: Fixture): Promise<string> {
  const res = await app.request(`${TENANT_ORIGIN}/lg`, {}, f.env);
  expect(res.status, await res.clone().text()).toBe(200);
  return res.text();
}

describeDb("C1-3 page head", () => {
  it("C1-3a a switched-on funnel with all three keys gets exactly one enterprise.js?render= script, in the head", async () => {
    const f = seed();
    expect((await patchFunnel(f, { bot_check: true })).status).toBe(200);
    const html = await page(f);
    expect(html.split("enterprise.js?render=")).toHaveLength(2);
    expect(html).toContain(JSON.stringify(KEYS.RECAPTCHA_SITE_KEY));
    expect(html.indexOf("enterprise.js?render=")).toBeLessThan(html.indexOf("</head>"));
    expect(html).not.toContain(KEYS.RECAPTCHA_API_KEY);
  });

  for (const missing of ["RECAPTCHA_SITE_KEY", "RECAPTCHA_API_KEY", "RECAPTCHA_PROJECT_ID"] as const) {
    it(`C1-3b switched on but ${missing} missing: no script at all`, async () => {
      const f = seed({ ...KEYS, [missing]: undefined });
      expect((await patchFunnel(f, { bot_check: true })).status).toBe(200);
      expect(botCheckSiteKey(f.env, { bot_check: 1 })).toBeNull();
      expect((await page(f)).toLowerCase()).not.toContain("recaptcha");
    });
  }

  it("C1-3c a switched-off funnel's page contains no recaptcha, with all three keys set", async () => {
    const f = seed();
    expect(botCheckSiteKey(f.env, { bot_check: 0 })).toBeNull();
    expect((await page(f)).toLowerCase()).not.toContain("recaptcha");
    // on, then off again: the page drops the script (the PATCH bumps the shell version)
    await patchFunnel(f, { bot_check: true });
    expect(await page(f)).toContain("enterprise.js?render=");
    await patchFunnel(f, { bot_check: false });
    expect((await page(f)).toLowerCase()).not.toContain("recaptcha");
  });

  it("C1-3 botCheckSiteKey: all three keys + bot_check === 1 returns the key; truthy-but-not-1 values do not", () => {
    const f = seed();
    expect(botCheckSiteKey(f.env, { bot_check: 1 })).toBe(KEYS.RECAPTCHA_SITE_KEY);
    for (const v of [0, true, "1", undefined, null]) expect(botCheckSiteKey(f.env, { bot_check: v })).toBeNull();
  });
});

// --- C1-3d: the head script, executed in node:vm --------------------------------------------------
type Handler = (...a: unknown[]) => unknown;
function runHead(opts: { readyState?: string; hidden?: boolean; https?: boolean; idle?: boolean; siteKey?: string } = {}) {
  const siteKey = opts.siteKey ?? KEYS.RECAPTCHA_SITE_KEY;
  let now = 1_000_000;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const winL: Record<string, Handler[]> = {};
  const docL: Record<string, Handler[]> = {};
  const scripts: Array<Record<string, any>> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const cookieWrites: string[] = [];
  const executes: Array<{ key: unknown; opts: unknown }> = [];
  const inject = (el: Record<string, any>) => (scripts.push(el), el); // eslint-disable-line @typescript-eslint/no-explicit-any
  const holder = { appendChild: inject, insertBefore: inject };
  const doc: Record<string, unknown> = {
    readyState: opts.readyState ?? "complete",
    visibilityState: opts.hidden ? "hidden" : "visible",
    head: holder, body: holder, documentElement: holder,
    createElement: () => {
      const l: Record<string, Handler[]> = {};
      return { _l: l, addEventListener: (t: string, fn: Handler) => (l[t] ??= []).push(fn) };
    },
    getElementsByTagName: () => [{ parentNode: holder }],
    querySelector: () => ({ parentNode: holder }),
    addEventListener: (t: string, fn: Handler) => (docL[t] ??= []).push(fn),
    removeEventListener: () => {},
  };
  Object.defineProperty(doc, "hidden", { get: () => doc["visibilityState"] === "hidden" });
  Object.defineProperty(doc, "cookie", { get: () => "", set: (v: string) => void cookieWrites.push(v) });
  const FakeDate = Object.assign(function () { return { getTime: () => now, valueOf: () => now }; }, { now: () => now });
  const sb: Record<string, unknown> = {
    document: doc,
    location: { protocol: opts.https ? "https:" : "http:", hostname: "loans.example.com" },
    Date: FakeDate,
    performance: { now: () => now },
    addEventListener: (t: string, fn: Handler) => (winL[t] ??= []).push(fn),
    removeEventListener: () => {},
    setTimeout: (fn: () => void, ms?: number) => { const id = ++seq; timers.set(id, { at: now + (ms ?? 0), fn }); return id; },
    clearTimeout: (id: number) => void timers.delete(id),
    setInterval: () => { throw new Error("the refresh must not use setInterval (it cannot pause cleanly)"); },
  };
  sb["window"] = sb;
  sb["self"] = sb;
  if (opts.idle) {
    sb["requestIdleCallback"] = (cb: (d: unknown) => void) => { const id = ++seq; timers.set(id, { at: now, fn: () => cb({ didTimeout: false, timeRemaining: () => 50 }) }); return id; };
  }
  const html = botCheckShellScript(siteKey);
  expect(html.startsWith("<script>") && html.endsWith("</script>")).toBe(true);
  runInNewContext(html.slice("<script>".length, -"</script>".length), sb);

  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  return {
    html, scripts, cookieWrites, executes, timers,
    now: () => now,
    flush,
    advance: async (ms: number) => {
      const target = now + ms;
      for (let guard = 0; guard < 5000; guard++) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (due === undefined) break;
        now = Math.max(now, due[1].at);
        timers.delete(due[0]);
        due[1].fn();
        await flush();
      }
      now = target;
      await flush();
    },
    fireWindow: (t: string) => (winL[t] ?? []).forEach((fn) => fn({ type: t })),
    fireDoc: (t: string) => (docL[t] ?? []).forEach((fn) => fn({ type: t })),
    setVisibility: async (state: "hidden" | "visible") => { doc["visibilityState"] = state; (docL["visibilitychange"] ?? []).forEach((fn) => fn({ type: "visibilitychange" })); await flush(); },
    // Google's enterprise.js finishing: defines grecaptcha, then fires the script's load handlers.
    googleLoads: async (execute?: () => unknown) => {
      sb["grecaptcha"] = { enterprise: { ready: (cb: () => void) => cb(), execute: execute ?? ((key: unknown, o: unknown) => { executes.push({ key, opts: o }); return Promise.resolve(`tok-${executes.length}`); }) } };
      const s = scripts[0]!;
      if (typeof s["onload"] === "function") (s["onload"] as Handler)();
      for (const fn of s["_l"]?.["load"] ?? []) fn();
      await flush();
    },
  };
}
const SRC = `https://www.google.com/recaptcha/enterprise.js?render=${KEYS.RECAPTCHA_SITE_KEY}`;

describe("C1-3d the head script, executed", () => {
  it("C1-3d-1 shape: one script tag, ES5, under 900 bytes, a hostile site key cannot close the tag", () => {
    const html = botCheckShellScript(KEYS.RECAPTCHA_SITE_KEY);
    expect(Buffer.byteLength(html)).toBeLessThan(900);
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html).not.toMatch(/=>|\blet\b|\bconst\b|`/);
    const evil = botCheckShellScript('k"</script><img src=x>');
    expect(evil.slice(0, -9)).not.toContain("</");
    expect(evil.match(/<\/script>/g)).toHaveLength(1);
    expect(BOT_TOKEN_COOKIE).toBe("ko_rc");
  });

  it("C1-3d-2 readyState \"interactive\": no Google script until the window load event (DOMContentLoaded does not start it)", async () => {
    const r = runHead({ readyState: "interactive", idle: true });
    await r.advance(5_000);
    r.fireDoc("DOMContentLoaded"); r.fireWindow("DOMContentLoaded"); r.fireDoc("readystatechange");
    await r.advance(5_000);
    expect(r.scripts).toHaveLength(0);
    r.fireWindow("load");
    await r.advance(0);
    expect(r.scripts).toHaveLength(1);
    expect(r.scripts[0]).toMatchObject({ src: SRC, async: true });
  });

  it("C1-3d-3 readyState \"complete\" starts at once, with requestIdleCallback or with the setTimeout fallback", async () => {
    for (const idle of [true, false]) {
      const r = runHead({ readyState: "complete", idle });
      await r.advance(0);
      expect(r.scripts, `idle=${idle}`).toHaveLength(1);
      expect(r.scripts[0]!["src"]).toBe(SRC);
    }
  });

  it("C1-3d-4 execute(KEY, {action: \"results\"}) then ko_rc is set with path=/lg/auction; secure only on https", async () => {
    for (const https of [false, true]) {
      const r = runHead({ https });
      await r.advance(0);
      await r.googleLoads();
      expect(r.executes).toEqual([{ key: KEYS.RECAPTCHA_SITE_KEY, opts: { action: "results" } }]);
      expect(r.cookieWrites).toEqual([`ko_rc=tok-1; path=/lg/auction; max-age=110; samesite=strict${https ? "; secure" : ""}`]);
    }
  });

  it("C1-3d-5 hidden: no execute and no timer; back to visible fetches at once when 100 s passed, else re-arms for the rest", async () => {
    const r = runHead();
    await r.advance(0);
    await r.googleLoads();
    expect(r.executes).toHaveLength(1);
    await r.setVisibility("hidden");
    await r.advance(1_000_000);
    expect(r.executes).toHaveLength(1);
    expect(r.timers.size).toBe(0); // paused: nothing armed while hidden
    await r.setVisibility("visible"); // 1000 s since the last token
    expect(r.executes).toHaveLength(2);
    // 40 s later: hidden for 10 s, back visible at 50 s since the last token → no fetch yet, timer for the rest
    await r.advance(40_000);
    await r.setVisibility("hidden");
    await r.advance(10_000);
    expect(r.timers.size).toBe(0);
    await r.setVisibility("visible");
    expect(r.executes).toHaveLength(2);
    await r.advance(49_000);
    expect(r.executes).toHaveLength(2);
    await r.advance(2_000);
    expect(r.executes).toHaveLength(3);
    expect(r.cookieWrites[2]).toContain("ko_rc=tok-3;");
  });

  it("C1-3d-6 stops after exactly 20 executes, the first one included", async () => {
    const r = runHead();
    await r.advance(0);
    await r.googleLoads();
    for (let i = 0; i < 40; i++) await r.advance(101_000);
    expect(r.executes).toHaveLength(20);
    expect(r.cookieWrites).toHaveLength(20);
    await r.setVisibility("hidden");
    await r.advance(500_000);
    await r.setVisibility("visible");
    await r.advance(500_000);
    expect(r.executes).toHaveLength(20);
  });

  it("C1-3d-7 swallows Google errors: a throwing or rejecting execute never escapes and no cookie is written", async () => {
    for (const mode of ["throw", "reject"]) {
      const r = runHead();
      await r.advance(0);
      await r.googleLoads(() => { if (mode === "throw") throw new Error("boom"); return Promise.reject(new Error("boom")); });
      expect(r.cookieWrites, mode).toHaveLength(0);
    }
  });
});

// ================================================================================================
// C1-4 readBotScore
// ================================================================================================
const COOKIE = `ko_sid=s-1; ${BOT_TOKEN_COOKIE}=${TOKEN}`;
const ON = { bot_check: 1 };
const read = (env: Env, funnel: { bot_check?: unknown } = ON, cookie: string | null = COOKIE, host = TENANT_HOST) => readBotScore(env, funnel, cookie, host);
const KEY_ENV = KEYS as unknown as Env;

describe("C1-4 readBotScore", () => {
  it("C1-4a a valid answer returns 0.3 (request: POST, header login, event body, 300 ms timeout)", async () => {
    const net = stubNet();
    expect(await read(KEY_ENV)).toBe(0.3);
    expect(net.google).toHaveLength(1);
    const call = net.google[0]!;
    expect(call.url).toBe("https://recaptchaenterprise.googleapis.com/v1/projects/proj-test/assessments");
    expect(call.init.method).toBe("POST");
    expect(call.headers.get("content-type")).toBe("application/json");
    expect(call.body).toEqual({ event: { token: TOKEN, siteKey: KEYS.RECAPTCHA_SITE_KEY, expectedAction: "results" } });
    expect(call.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("C1-4b funnel off (or bot_check not exactly 1) returns undefined with 0 fetches, even with a cookie", async () => {
    const net = stubNet();
    for (const funnel of [{ bot_check: 0 }, {}, { bot_check: true }, { bot_check: "1" }]) expect(await read(KEY_ENV, funnel)).toBeUndefined();
    expect(net.google).toHaveLength(0);
  });

  it("C1-4c no cookie (or an empty ko_rc) means 0 fetches", async () => {
    const net = stubNet();
    for (const cookie of [null, "", "ko_sid=s-1", "ko_rc=; ko_sid=s-1"]) expect(await read(KEY_ENV, ON, cookie)).toBeUndefined();
    expect(net.google).toHaveLength(0);
  });

  for (const missing of ["RECAPTCHA_SITE_KEY", "RECAPTCHA_API_KEY", "RECAPTCHA_PROJECT_ID"] as const) {
    it(`C1-4d ${missing} missing (or blank) means 0 fetches`, async () => {
      const net = stubNet();
      expect(await read({ ...KEYS, [missing]: undefined } as unknown as Env)).toBeUndefined();
      expect(await read({ ...KEYS, [missing]: "  " } as unknown as Env)).toBeUndefined();
      expect(net.google).toHaveLength(0);
    });
  }

  it("C1-4e valid:false is undefined even when Google still sends a score (0 and 0.9)", async () => {
    for (const score of [0, 0.9]) {
      stubNet(() => ok(assessment({ valid: false, score })));
      expect(await read(KEY_ENV)).toBeUndefined();
    }
  });

  it("C1-4f a wrong action is undefined", async () => {
    stubNet(() => ok(assessment({ action: "login" })));
    expect(await read(KEY_ENV)).toBeUndefined();
  });

  it("C1-4g a token made on another host (wrong hostname) is undefined", async () => {
    stubNet(() => ok(assessment({ hostname: "evil.example.com" })));
    expect(await read(KEY_ENV)).toBeUndefined();
    stubNet(() => ok(assessment()));
    expect(await read(KEY_ENV, ON, COOKIE, "other.example.com")).toBeUndefined(); // the page host is the one compared
  });

  it("C1-4h HTTP 500 (and 4xx) is undefined, even with a well-formed body", async () => {
    for (const status of [500, 403]) {
      stubNet(() => ok(assessment(), status));
      expect(await read(KEY_ENV), String(status)).toBeUndefined();
    }
  });

  it("C1-4i fetch throws, and a body that is not JSON, are undefined (never rejects)", async () => {
    stubNet(() => { throw new Error("network down"); });
    await expect(read(KEY_ENV)).resolves.toBeUndefined();
    stubNet(() => new Response("<html>", { status: 200 }));
    await expect(read(KEY_ENV)).resolves.toBeUndefined();
  });

  it("C1-4j a 3 s answer is undefined after the 300 ms budget (under 0.5 s)", async () => {
    vi.stubGlobal("fetch", (_u: unknown, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
      const t = setTimeout(() => resolve(ok(assessment())), 3000);
      init?.signal?.addEventListener("abort", () => { clearTimeout(t); reject(init.signal!.reason); });
    }));
    const t0 = Date.now();
    expect(await read(KEY_ENV)).toBeUndefined();
    const took = Date.now() - t0;
    expect(took).toBeGreaterThanOrEqual(250);
    expect(took).toBeLessThan(500);
  });

  it("C1-4k a score outside 0..1, or not a number, is undefined (1.5, -0.1, \"0.5\", null); 0 and 1 are fine", async () => {
    for (const score of [1.5, -0.1, "0.5", null]) {
      stubNet(() => ok(assessment({ score })));
      expect(await read(KEY_ENV), String(score)).toBeUndefined();
    }
    stubNet(() => new Response(`{"tokenProperties":{"valid":true,"action":"results","hostname":"${TENANT_HOST}"}}`, { status: 200 }));
    expect(await read(KEY_ENV)).toBeUndefined(); // no riskAnalysis at all
    for (const score of [0, 1]) {
      stubNet(() => ok(assessment({ score })));
      expect(await read(KEY_ENV)).toBe(score);
    }
  });

  it("C1-4l no key= in the URL, the key only in x-goog-api-key, and neither key nor token reach console.*", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    for (const answer of [() => ok(assessment()), () => ok(assessment({ valid: false })), () => ok({}, 500), () => { throw new Error(`boom ${KEYS.RECAPTCHA_API_KEY} ${TOKEN}`); }]) {
      const net = stubNet(answer);
      await read(KEY_ENV);
      const call = net.google[0]!;
      expect(call.url).not.toMatch(/[?&]key=/);
      expect(call.url).not.toContain(KEYS.RECAPTCHA_API_KEY);
      expect(call.headers.get("x-goog-api-key")).toBe(KEYS.RECAPTCHA_API_KEY);
      expect(call.body.event.token).toBe(TOKEN);
    }
    const printed = JSON.stringify(spies.flatMap((s) => s.mock.calls.map((c) => c.map(String))));
    expect(printed).not.toContain(KEYS.RECAPTCHA_API_KEY);
    expect(printed).not.toContain(TOKEN);
  });

  it("C1-4m an env whose key getter throws is undefined, and the route still answers 200 with cards", async () => {
    const throwing = { ...KEYS } as Record<string, unknown>;
    Object.defineProperty(throwing, "RECAPTCHA_API_KEY", { enumerable: true, get() { throw new Error("secret store down"); } });
    stubNet();
    await expect(read(throwing as unknown as Env)).resolves.toBeUndefined();
    // …and through the real route (funnel switched on, token in the cookie)
    const f = seed();
    expect((await patchFunnel(f, { bot_check: true })).status).toBe(200);
    // non-enumerable: serve-auction.ts spreads c.env into the request env, and a spread would call the getter outside bot-check.ts
    Object.defineProperty(f.env, "RECAPTCHA_API_KEY", { enumerable: false, configurable: true, get() { throw new Error("secret store down"); } });
    const net = stubNet();
    const { res, reply } = await postAuction(f, await startAttempt(f, "s-m"), { cookie: `ko_sid=s-m; ko_rc=${TOKEN}` });
    expect(res.status).toBe(200);
    expect(reply.banners.length).toBeGreaterThan(0);
    expect(net.google).toHaveLength(0);
  });

  it("C1-4n Google's reused-token answer (fixture) is undefined", async () => {
    stubNet(() => ok(REUSED_ANSWER));
    expect(await read(KEY_ENV)).toBeUndefined();
    expect(await read(KEY_ENV, ON, COOKIE, String(REUSED_ANSWER["tokenProperties"]["hostname"]))).toBeUndefined();
  });
});

// ================================================================================================
// C1-5 / C1-6 the route (join test)
// ================================================================================================
interface Attempt { funnel_attempt_id: string; signed_config_token: string; session_id: string }
interface Reply { status: string; banners: unknown[]; auction_instance_id: string }

async function startAttempt(f: Fixture, session: string): Promise<Attempt> {
  const landing = `${TENANT_ORIGIN}/lg?utm_source=facebook`;
  const res = await app.request(`${TENANT_ORIGIN}/lg/attempt?vid=${f.variant.public_id}&u=${encodeURIComponent(landing)}`, { headers: { Cookie: `ko_sid=${session}` } }, f.env);
  expect(res.status).toBe(200);
  return (await res.json()) as Attempt;
}

async function postAuction(f: Fixture, attempt: Attempt, opts: { cookie?: string; answers?: Json; tamper?: boolean; status?: number; pageViewId?: string } = {}): Promise<{ res: Response; reply: Reply; drain: () => Promise<void> }> {
  const config = (await (await app.request(`${TENANT_ORIGIN}/lg/config/${f.variant.public_id}`, {}, f.env)).json()) as { section_order_hash: string };
  const promises: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => promises.push(Promise.resolve(p).catch(() => undefined)), passThroughOnException: () => {} } as unknown as ExecutionContext;
  const res = await app.request(
    new Request(`${TENANT_ORIGIN}/lg/auction`, {
      method: "POST",
      headers: { "content-type": "application/json", Cookie: opts.cookie ?? `ko_sid=${attempt.session_id}` },
      body: JSON.stringify({
        funnel_variant_id: f.variant.public_id,
        funnel_attempt_id: attempt.funnel_attempt_id,
        section_order_hash: config.section_order_hash,
        signed_config_token: attempt.signed_config_token + (opts.tamper ? "x" : ""),
        session_id: attempt.session_id,
        page_view_id: opts.pageViewId ?? "pv-1",
        answers: opts.answers ?? {},
      }),
    }),
    undefined,
    f.env,
    ctx,
  );
  expect(res.status, await res.clone().text()).toBe(opts.status ?? 200);
  const reply = (await res.clone().json()) as Reply;
  return { res, reply, drain: async () => { await Promise.all(promises); await Promise.all(promises); } };
}

const logRow = (f: Fixture, reply: Reply) =>
  f.sdb.prepare("SELECT bot_score, bucket_json FROM leadgen_auction_result_log WHERE auction_instance_id = ?").get(reply.auction_instance_id) as { bot_score: number | null; bucket_json: string | null };
const bucketName = (row: { bucket_json: string | null }) => (JSON.parse(row.bucket_json ?? "null") as { bucket_name: string } | null)?.bucket_name;
const logInserts = (f: Fixture) => f.sqlLog.filter((s) => /INSERT INTO leadgen_auction_result_log/.test(s));
const CLEARED = /ko_rc=;\s*Path=\/lg\/auction;\s*Max-Age=0;\s*SameSite=Strict/i;

// Bucket "Low bot score" (Bot score < 0.5, field id from the rule-fields API) then a default Bucket.
async function bucketed(opts: { on: boolean; question?: boolean }): Promise<Fixture> {
  const f = seed();
  const field = await botFieldOf(f);
  // #11 (C2): the last Bucket catches everyone else and takes no conditions, so "Default" comes first
  // and "Low bot score" is added above it.
  expect((await adminJson(f, "POST", `/auctions/${f.auctionPublic}/buckets`, { name: "Default" })).status).toBe(201);
  const low = await adminJson(f, "POST", `/auctions/${f.auctionPublic}/buckets`, { name: "Low bot score", conditions_json: { groups: [{ field, op: "lt", value: 0.5 }] } });
  expect(low.status, JSON.stringify(low.json)).toBe(201);
  if (opts.question) {
    // a funnel question whose internal field is literally bot_score
    const q = { type: "NumberInputQuestion", question_id: "q_bs", question_key: "bot_score", internal_field: "bot_score", answer_type: "number" };
    f.sdb.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?").run(JSON.stringify({ components: [{ type: "TwoButtonYesNo", question_id: "q_a1", question_key: "a1", internal_field: "a1", answer_type: "boolean" }, q] }), f.sectionId);
  }
  if (opts.on) expect((await patchFunnel(f, { bot_check: true })).status).toBe(200);
  return f;
}

describeDb("C1-5 route: Bucket by bot score", () => {
  it("C1-5a score 0.3 lands in \"Low bot score\" and 0.3 is stored; the token is cleared", async () => {
    const f = await bucketed({ on: true });
    const net = stubNet(() => ok(assessment({ score: 0.3 })));
    const { res, reply, drain } = await postAuction(f, await startAttempt(f, "s-a"), { cookie: `ko_sid=s-a; ko_rc=${TOKEN}` });
    await drain();
    expect(net.google).toHaveLength(1);
    expect(net.google[0]!.body.event.token).toBe(TOKEN);
    const row = logRow(f, reply);
    expect(bucketName(row)).toBe("Low bot score");
    expect(row.bot_score).toBe(0.3);
    expect(res.headers.get("set-cookie") ?? "").toMatch(CLEARED);
    expect(logInserts(f).some((s) => s.includes("bot_score"))).toBe(true);
  });

  it("C1-5b score 0.9 lands in the default Bucket and 0.9 is stored", async () => {
    const f = await bucketed({ on: true });
    stubNet(() => ok(assessment({ score: 0.9 })));
    const { reply, drain } = await postAuction(f, await startAttempt(f, "s-b"), { cookie: `ko_sid=s-b; ko_rc=${TOKEN}` });
    await drain();
    const row = logRow(f, reply);
    expect(bucketName(row)).toBe("Default");
    expect(row.bot_score).toBe(0.9);
  });

  it("C1-5c funnel off + same cookie: 0 Google calls, default Bucket, bot_score NULL, no ko_rc Set-Cookie, INSERT has no bot_score column", async () => {
    const f = await bucketed({ on: false });
    const net = stubNet(() => ok(assessment({ score: 0.3 })));
    const { res, reply, drain } = await postAuction(f, await startAttempt(f, "s-c"), { cookie: `ko_sid=s-c; ko_rc=${TOKEN}` });
    await drain();
    expect(net.google).toHaveLength(0);
    const row = logRow(f, reply);
    expect(bucketName(row)).toBe("Default");
    expect(row.bot_score).toBeNull();
    expect(res.headers.get("set-cookie") ?? "").not.toContain("ko_rc");
    const inserts = logInserts(f);
    expect(inserts.length).toBeGreaterThan(0);
    expect(inserts.some((s) => s.includes("bot_score"))).toBe(false);
  });

  it("C1-5d funnel off, answer body holds bot_score 0.1 (a real question keyed bot_score): default Bucket", async () => {
    const f = await bucketed({ on: false, question: true });
    const net = stubNet();
    const { reply, drain } = await postAuction(f, await startAttempt(f, "s-d"), { answers: { bot_score: 0.1 } });
    await drain();
    expect(net.google).toHaveLength(0);
    const row = logRow(f, reply);
    expect(bucketName(row)).toBe("Default");
    expect(row.bot_score).toBeNull();
  });

  it("C1-5e switched on, NO cookie, question keyed bot_score answered 0.1: default Bucket, bot_score NULL (the A5a guard)", async () => {
    const f = await bucketed({ on: true, question: true });
    const net = stubNet();
    const { res, reply, drain } = await postAuction(f, await startAttempt(f, "s-e"), { answers: { bot_score: 0.1 } });
    await drain();
    expect(net.google).toHaveLength(0);
    const row = logRow(f, reply);
    expect(bucketName(row)).toBe("Default");
    expect(row.bot_score).toBeNull();
    expect(logInserts(f).some((s) => s.includes("bot_score"))).toBe(false);
    expect(res.headers.get("set-cookie") ?? "").not.toContain("ko_rc"); // no token was sent, so none to clear
  });

  it("C1-5e2 the server's score beats a funnel answer: cookie says 0.9, the answer says 0.1 → default Bucket, 0.9 stored", async () => {
    const f = await bucketed({ on: true, question: true });
    stubNet(() => ok(assessment({ score: 0.9 })));
    const { reply, drain } = await postAuction(f, await startAttempt(f, "s-e2"), { cookie: `ko_sid=s-e2; ko_rc=${TOKEN}`, answers: { bot_score: 0.1 } });
    await drain();
    const row = logRow(f, reply);
    expect(bucketName(row)).toBe("Default");
    expect(row.bot_score).toBe(0.9);
  });

  it("C1-5f token reuse: the first reply clears ko_rc; a second request with the same cookie gets Google's reused answer → 200, default Bucket, NULL", async () => {
    const f = await bucketed({ on: true });
    const net = stubNet((n) => (n === 0 ? ok(assessment({ score: 0.3 })) : ok(REUSED_ANSWER)));
    const attempt = await startAttempt(f, "s-f");
    const cookie = `ko_sid=s-f; ko_rc=${TOKEN}`;
    const first = await postAuction(f, attempt, { cookie });
    await first.drain();
    expect(first.res.headers.get("set-cookie") ?? "").toMatch(CLEARED);
    expect(bucketName(logRow(f, first.reply))).toBe("Low bot score");
    // Another answer: the same ones would get the first reply again (X93 (13)).
    const second = await postAuction(f, attempt, { cookie, pageViewId: "pv-2", answers: { a2: "new" } });
    await second.drain();
    expect(second.res.status).toBe(200);
    expect(net.google).toHaveLength(2);
    const row = logRow(f, second.reply);
    expect(bucketName(row)).toBe("Default");
    expect(row.bot_score).toBeNull();
    expect(second.res.headers.get("set-cookie") ?? "").toMatch(CLEARED);
  });
});

describeDb("C1-6 old database (no bot_score column)", () => {
  it("C1-5g a tampered request (422) on a switched-on funnel still clears ko_rc once Google was asked", async () => {
    const f = await bucketed({ on: true });
    stubNet(() => ok(assessment({ score: 0.3 })));
    const { res } = await postAuction(f, await startAttempt(f, "s-g"), { cookie: `ko_sid=s-g; ko_rc=${TOKEN}`, tamper: true, status: 422 });
    expect(((await res.clone().json()) as { traffic_quality_flag?: string }).traffic_quality_flag).toBe("tampered");
    expect(res.headers.get("set-cookie") ?? "").toMatch(CLEARED);
  });

  it("C1-6 a known score still writes the result row through the existing retry", async () => {
    const f = await bucketed({ on: true });
    runSql(f.sdb, "ALTER TABLE leadgen_auction_result_log DROP COLUMN bot_score");
    expect(() => f.sdb.prepare("SELECT bot_score FROM leadgen_auction_result_log").all()).toThrow();
    stubNet(() => ok(assessment({ score: 0.3 })));
    const { reply, drain } = await postAuction(f, await startAttempt(f, "s-6"), { cookie: `ko_sid=s-6; ko_rc=${TOKEN}` });
    await drain();
    const row = f.sdb.prepare("SELECT auction_instance_id FROM leadgen_auction_result_log WHERE auction_instance_id = ?").get(reply.auction_instance_id);
    expect(row).toBeDefined();
    const inserts = logInserts(f);
    expect(inserts.some((s) => s.includes("bot_score"))).toBe(true); // tried with it…
    expect(inserts.some((s) => !s.includes("bot_score"))).toBe(true); // …and kept the row through the retry without it
  });
});

// ================================================================================================
// C1-7 Unknown matches no operator (the real Bucket matcher)
// ================================================================================================
describe("C1-7 unknown bot score matches no operator", () => {
  // #11: a share carries its own auction settings; the matcher never reads them.
  const share = { id: 1, public_id: "lgas_1", name: "S", share_pct: 100, position: 1, settings: defaultShareSettings() };
  const bucketOn = (cond: Json): AuctionBucket => ({ id: 1, public_id: "lgab_1", name: "B", conditions: { groups: [{ field: "bot_score", ...cond }] } as AuctionBucket["conditions"], position: 1, enabled: true, revision: 1, shares: [share] });
  // [label, condition, matches 0.3?]
  const table: Array<[string, Json, boolean]> = [
    ["lt 0.5", { op: "lt", value: 0.5 }, true],
    ["lte 0.5", { op: "lte", value: 0.5 }, true],
    ["gt 0.5", { op: "gt", value: 0.5 }, false],
    ["gte 0.5", { op: "gte", value: 0.5 }, false],
    ["eq 0.3", { op: "eq", value: 0.3 }, true],
    ["neq 0.5", { op: "neq", value: 0.5 }, true],
    ["in [0.3]", { op: "in", values: [0.3] }, true],
    ["not_in [0.5]", { op: "not_in", values: [0.5] }, true],
    ["range 0-0.5", { op: "range", from: 0, to: 0.5 }, true],
    ["eq \"\"", { op: "eq", value: "" }, false],
  ];
  for (const [label, cond, matches03] of table) {
    it(`C1-7 ${label}: unknown → no match; 0.3 → ${matches03 ? "match" : "no match"}`, () => {
      const b = bucketOn(cond);
      expect(matchBucket([b], {})).toBeNull();
      expect(matchBucket([b], { os: "ios", a1: true })).toBeNull(); // other facts present, score still unknown
      expect(matchBucket([b], { bot_score: undefined })).toBeNull();
      expect(matchBucket([b], { bot_score: 0.3 })?.id ?? null).toBe(matches03 ? 1 : null);
    });
  }
});
