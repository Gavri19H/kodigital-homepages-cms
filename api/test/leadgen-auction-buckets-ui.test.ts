// F27 Auction Buckets (migration 0084) — the Admin screens of the Auction
// editor's Rules tab and Simulator, over the REAL admin router + REAL
// migrations (node:sqlite harness, the leadgen-auctions-ui.test.ts pattern).
// Plan "Auction Buckets" Section 3: the Buckets list (mockup 1), the Bucket
// form (mockup 2), a share's rules (mockup 3), the empty / warning states
// (mockup 4) and the Simulator's Bucket / share pickers and lines (mockup 5).
// Bucket and share names are operator input: they must render escaped.

import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";

// --- node:sqlite harness (repo pattern) --------------------------------------

type SqliteStatement = { run(...p: unknown[]): unknown; get(...p: unknown[]): unknown; all(...p: unknown[]): unknown[] };
type SqliteDb = { prepare(sql: string): SqliteStatement; close(): void; [m: string]: unknown };
type DatabaseSyncCtor = new (path: string) => SqliteDb;

function loadDatabaseSync(): DatabaseSyncCtor | null {
  try {
    const { createRequire } = require("node:module") as typeof import("node:module");
    const nodeRequire = createRequire(import.meta.url);
    return (nodeRequire("node:sqlite") as { DatabaseSync: DatabaseSyncCtor }).DatabaseSync;
  } catch {
    try {
      const getBuiltin = (process as unknown as { getBuiltinModule?: (n: string) => unknown }).getBuiltinModule;
      if (typeof getBuiltin === "function") return (getBuiltin("node:sqlite") as { DatabaseSync: DatabaseSyncCtor }).DatabaseSync;
    } catch {
      /* fall through */
    }
    return null;
  }
}

function runSql(sdb: SqliteDb, sql: string): void {
  (sdb["exec"] as (s: string) => void)(sql);
}

// Like D1, a batch answers a SELECT with its rows (the Buckets reads batch
// their four SELECTs) and any other statement with its change count.
function d1FromSqlite(sdb: SqliteDb): D1Database {
  const db = {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...a: unknown[]) { binds = a; return stmt; },
        async first<T = unknown>(): Promise<T | null> { return (sdb.prepare(sql).get(...binds) ?? null) as T | null; },
        async all<T = unknown>() { return { results: sdb.prepare(sql).all(...binds) as T[], success: true, meta: {} }; },
        async run() {
          const r = sdb.prepare(sql).run(...binds) as { changes?: number; lastInsertRowid?: number | bigint };
          return { success: true, meta: { changes: Number(r?.changes ?? 0), last_row_id: Number(r?.lastInsertRowid ?? 0) } };
        },
        async inBatch() { return /^\s*SELECT\b/i.test(sql) ? stmt.all() : stmt.run(); },
      };
      return stmt;
    },
    async batch(statements: Array<{ inBatch(): Promise<unknown> }>) {
      runSql(sdb, "BEGIN");
      const results: unknown[] = [];
      try {
        for (const statement of statements) results.push(await statement.inBatch());
        runSql(sdb, "COMMIT");
      } catch (err) {
        runSql(sdb, "ROLLBACK");
        throw err;
      }
      return results;
    },
  } as unknown as D1Database;
  return db;
}

const TEST_DIR = dirname(fileURLToPath(import.meta.url));

const LEADGEN_MIGRATIONS = [
  "0036_leadgen_core.sql",
  "0037_leadgen_analytics_mirror.sql",
  "0038_leadgen_revenue_infra.sql",
  "0039_leadgen_conversion_dedupe.sql",
  "0040_leadgen_runtime_context.sql",
  "0041_leadgen_frame_theme.sql",
  "0042_leadgen_pages.sql",
  "0043_leadgen_routing_rules.sql",
  "0044_leadgen_redirect_pct.sql",
  "0045_leadgen_persona_quota.sql",
  "0046_leadgen_rework_m1_variants.sql",
  "0047_leadgen_rework_m2_shared_pages.sql",
  "0048_leadgen_rework_m3_routing.sql",
  "0049_leadgen_rework_m4_m5_defaults_templates.sql",
  "0050_leadgen_rework_m6_grid_expansion.sql",
  "0051_leadgen_rework_m7_slider_collapse.sql",
  "0052_leadgen_rework_m9_address_fields.sql",
  "0053_leadgen_rework_m12_othergroup_retirement.sql",
  "0057_leadgen_offer_test_verdict.sql",
  "0062_leadgen_auction_waterfalls.sql",
  "0063_leadgen_auction_tier_rules.sql",
  "0066_leadgen_redirect_after_shown.sql",
  "0084_leadgen_auction_buckets.sql", // F27: Buckets, shares, rules.share_id
  "0097_leadgen_auction_share_settings.sql", // #11: share settings, click_behavior, "Everyone else"
] as const;

function createLeadgenDb(DatabaseSync: DatabaseSyncCtor): SqliteDb {
  const sdb = new DatabaseSync(":memory:");
  runSql(
    sdb,
    "CREATE TABLE sites (id TEXT PRIMARY KEY, name TEXT, domain TEXT);" +
      "CREATE TABLE media (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT);" +
      "INSERT INTO sites (id, name, domain) VALUES ('site-1','Site One','one.example.com');",
  );
  for (const file of LEADGEN_MIGRATIONS) {
    runSql(sdb, readFileSync(join(TEST_DIR, "../migrations", file), "utf8"));
  }
  return sdb;
}

function buildEnv(db: D1Database): Env {
  return {
    DB: db,
    CACHE: {} as KVNamespace,
    MEDIA: {} as R2Bucket,
    APP_ENV: "test",
    ADMIN_HOST: "localhost",
    ADMIN_BASE_URL: "http://localhost:8787",
    ADMIN_BASE_PATH: "/admin",
    CACHE_API_ENABLED: "false",
    HTML_CACHE_TTL_SECONDS: "60",
    OPENAI_TEXT_MODEL: "gpt-test",
    OPENAI_IMAGE_MODEL: "img-test",
    SITE_PROVISIONING_DRY_RUN: "true",
    SITE_PROVISIONING_ALLOW_ROUTE_MUTATION: "false",
    DEV_BYPASS_AUTH: "true",
  } as Env;
}

const DatabaseSync = loadDatabaseSync();
const describeDb = DatabaseSync === null ? describe.skip : describe;

const API = "/api/admin/leadgen";

function jsonInit(method: string, body: unknown): RequestInit {
  return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

async function getHtml(env: Env, path: string): Promise<string> {
  const res = await admin.request(path, {}, env);
  expect(res.status, path).toBe(200);
  return res.text();
}

// --- seeding ------------------------------------------------------------------

interface ShareJson { id: number; public_id: string; name: string; share_pct: number }
interface BucketJson { id: number; public_id: string; name: string; shares: ShareJson[] }

interface Seeded {
  env: Env;
  sdb: SqliteDb;
  auctionPub: string;
  offers: { fundera: number; fora: number };
  editPath: string;
  post: (path: string, body: unknown) => Promise<Response>;
}

async function seedAuction(): Promise<Seeded> {
  const sdb = createLeadgenDb(DatabaseSync as DatabaseSyncCtor);
  const env = buildEnv(d1FromSqlite(sdb));
  const quoteRes = await admin.request(`${API}/quotes`, jsonInit("POST", { quote_name: "Loans Quote", activity: "quote_funnel", verticals: ["life"] }), env);
  const quote = (await quoteRes.json()) as { id: number };
  const auctionRes = await admin.request(`${API}/auctions`, jsonInit("POST", { auction_name: "Business loans", quote_id: quote.id, auction_type: "dynamic" }), env);
  const auction = (await auctionRes.json()) as { public_id: string; id: number };
  // #11 (C2): a new auction comes with "Everyone else". These tests start from
  // an auction with no Buckets (one made before #11), so it is removed here.
  sdb.prepare("DELETE FROM leadgen_auction_bucket_shares WHERE bucket_id IN (SELECT id FROM leadgen_auction_buckets WHERE auction_id = ?)").run(auction.id);
  sdb.prepare("DELETE FROM leadgen_auction_buckets WHERE auction_id = ?").run(auction.id);
  const named = (name: string): { offer_id: number; placement_id: number } => {
    const offerPublic = mintPublicId("offer");
    sdb
      .prepare("INSERT INTO leadgen_offers (public_id, offer_name, activity, vertical, conversion_tracking_method, offer_type, status, static_bid_value) VALUES (?, ?, 'quote_funnel', 'life', 's2s_postback', 'cpl', 'active', 5)")
      .run(offerPublic, name);
    const offer = sdb.prepare("SELECT id FROM leadgen_offers WHERE public_id = ?").get(offerPublic) as { id: number };
    const placementPublic = mintPublicId("offer_placement");
    sdb.prepare("INSERT INTO leadgen_offer_placements (public_id, offer_id, placement_id, is_default) VALUES (?, ?, ?, 1)").run(placementPublic, offer.id, `plc-${offerPublic.slice(-4)}`);
    const placement = sdb.prepare("SELECT id FROM leadgen_offer_placements WHERE public_id = ?").get(placementPublic) as { id: number };
    return { offer_id: offer.id, placement_id: placement.id };
  };
  const fundera = named("Fundera");
  const fora = named("Fora");
  await admin.request(`${API}/auctions/${auction.public_id}/offers`, jsonInit("PUT", { offers: [fundera, fora].map((o) => ({ offer_placement_id: o.placement_id })) }), env);
  const post = async (path: string, body: unknown): Promise<Response> => admin.request(`${API}/auctions/${auction.public_id}${path}`, jsonInit("POST", body), env);
  return {
    env,
    sdb,
    auctionPub: auction.public_id,
    offers: { fundera: fundera.offer_id, fora: fora.offer_id },
    editPath: `/admin/leadgen/auction/${auction.public_id}/edit`,
    post,
  };
}

const OS_IS_IOS = { groups: [{ field: "os", op: "eq", value: "ios" }] };

async function addBucket(s: Seeded, body: Record<string, unknown>): Promise<BucketJson> {
  const res = await s.post("/buckets", body);
  expect(res.status, await res.clone().text()).toBe(201);
  return (await res.json()) as BucketJson;
}

// The part of the page between two markers (the Rules panel, the Simulator).
function between(html: string, start: string, end: string): string {
  const from = html.indexOf(start);
  expect(from, `marker ${start}`).toBeGreaterThan(-1);
  const to = html.indexOf(end, from + start.length);
  return to === -1 ? html.slice(from) : html.slice(from, to);
}

// The Rules panel: from its own div up to the funnel-rules panel that follows.
function rulesPanel(html: string): string {
  const start = html.search(/<div class="lg-apanel(?: active)?" data-panel="rules">/);
  expect(start, "rules panel").toBeGreaterThan(-1);
  const end = html.indexOf('data-pin="d5-funnel-eligibility-rules"', start);
  expect(end, "funnel rules panel").toBeGreaterThan(start);
  return html.slice(start, end);
}

function simulatorPanel(html: string): string {
  return between(html, 'data-panel="simulator"', 'data-panel="analytics"');
}

// Slice ONE named function out of the page's inline script (the repo's
// vm-probe idiom) so the test runs the code the page really ships.
function sliceFn(script: string, name: string): string {
  const start = script.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`island function not found: ${name}`);
  let depth = 0;
  for (let i = script.indexOf("{", start); i < script.length; i += 1) {
    if (script[i] === "{") depth += 1;
    else if (script[i] === "}" && (depth -= 1) === 0) return script.slice(start, i + 1);
  }
  throw new Error(`unbalanced braces slicing ${name}`);
}

// ---------------------------------------------------------------------------
// Mockup 4: an Auction without Buckets
// ---------------------------------------------------------------------------

describeDb("F27 Rules tab — an Auction without Buckets (empty state)", () => {
  it("shows the 'No Buckets yet' card above today's rules, which stay exactly as they are", async () => {
    const s = await seedAuction();
    const wf = await s.post("/rules", { action: "waterfall", traffic_share_pct: 50, tiers: [[s.offers.fundera], [s.offers.fora]] });
    expect(wf.status, await wf.clone().text()).toBe(201);
    const html = await getHtml(s.env, s.editPath);
    const panel = rulesPanel(html);

    expect(panel).toContain("data-buckets-empty");
    expect(panel).toContain("<strong>No Buckets yet</strong>");
    expect(panel).toContain(
      "Add a Bucket with no conditions: it catches every visitor, and its share sets who wins and how many cards show. This Auction's rules move into that share.",
    );
    expect(panel).toContain(">+ Add first bucket</button>");
    expect(panel).not.toContain("data-buckets-list");
    // the empty card comes first, then today's rules card and rule form, unchanged
    expect(panel.indexOf("data-buckets-empty")).toBeLessThan(panel.indexOf("<h3>Rules — IF/THEN for offers, tiers and carriers</h3>"));
    expect(panel).toContain('<div class="card" id="lg-a-rule-builder">');
    expect(panel).toContain("Waterfalls cover <strong>50%</strong> of traffic");
    expect(panel).toContain("<span data-rule-share>50% of traffic</span>");
    expect(panel).toContain("The waterfalls of an auction split its traffic: together they cover at most 100%.");
    // the Bucket form is on the page (closed) so "+ Add first bucket" can open it
    expect(panel).toContain('id="lg-bk-form" data-bucket-form hidden');
    // the IF builder's fields ride ONE blob (the rule form's)
    expect(html.match(/id="lg-r-cond-fields"/g)).toHaveLength(1);
    // the page opens on Settings, as before; no share is open
    expect(html).toContain('<button type="button" class="lg-atab active" data-tab="settings">Settings</button>');
    expect(html).not.toContain("data-share-id=");
    expect(html).not.toContain('id="lg-bk-data"');
  });

  it("the Simulator is unchanged without Buckets: no Bucket / share pickers, the waterfall picker stays", async () => {
    const s = await seedAuction();
    await s.post("/rules", { action: "waterfall", traffic_share_pct: 50, tiers: [[s.offers.fundera]] });
    const sim = simulatorPanel(await getHtml(s.env, s.editPath));
    expect(sim).not.toContain('id="lg-sim-bucket"');
    expect(sim).not.toContain('id="lg-sim-share"');
    expect(sim).toContain('<option value="auto">By visitor share (like a new visitor)</option>');
  });

  it("?tab=rules opens the Rules tab; an unknown tab falls back to Settings", async () => {
    const s = await seedAuction();
    const rules = await getHtml(s.env, `${s.editPath}?tab=rules`);
    expect(rules).toContain('<button type="button" class="lg-atab active" data-tab="rules">Who goes where</button>');
    expect(rules).toContain('<div class="lg-apanel active" data-panel="rules">');
    expect(rules).toContain('<div class="lg-apanel" data-panel="settings">');
    const bogus = await getHtml(s.env, `${s.editPath}?tab=nope`);
    expect(bogus).toContain('<button type="button" class="lg-atab active" data-tab="settings">Settings</button>');
    expect(bogus).toContain('<div class="lg-apanel active" data-panel="settings">');
  });
});

// ---------------------------------------------------------------------------
// Mockup 1 + 4: the Buckets list and its warnings
// ---------------------------------------------------------------------------

describeDb("F27 Rules tab — the Buckets list", () => {
  async function seedTwoBuckets(): Promise<{ s: Seeded; catchAll: BucketJson; qualified: BucketJson }> {
    const s = await seedAuction();
    const rule = await s.post("/rules", { rule_level: "offer", action: "exclude", target_offer_id: s.offers.fora, conditions_json: OS_IS_IOS });
    expect(rule.status).toBe(201);
    // The first Bucket has no conditions; the Auction's rule moves into its share.
    const catchAll = await addBucket(s, { name: "Everyone else" });
    // #11 (C2): the second one has conditions and two shares; it goes ABOVE
    // the catch-all, which stays last.
    const qualified = await addBucket(s, {
      name: "Qualified",
      conditions_json: OS_IS_IOS,
      shares: [{ name: "Share A", share_pct: 50 }, { name: "Share B", share_pct: 50 }],
    });
    return { s, catchAll, qualified };
  }

  it("lists each Bucket: number, name, On, IF sentence, share bar and one line per share with Open", async () => {
    const { s, catchAll, qualified } = await seedTwoBuckets();
    s.sdb.prepare("INSERT INTO leadgen_auction_share_turns (share_id, bucket_revision, visitors) VALUES (?, 1, 12)").run(qualified.shares[0]!.id);
    const html = await getHtml(s.env, `${s.editPath}?tab=rules`);
    const panel = rulesPanel(html);

    expect(panel).toContain("data-buckets-list");
    expect(panel).toContain("<h3>Buckets</h3>");
    expect(panel).toContain("After the funnel is finished, each visitor goes to the first Bucket their answers match. Inside a Bucket, visitors take turns between its shares.");
    // Admin order (#11): Qualified first, the catch-all always last
    expect(panel.indexOf(`data-bucket-row="${qualified.public_id}"`)).toBeLessThan(panel.indexOf(`data-bucket-row="${catchAll.public_id}"`));
    expect(panel).toContain('<span class="lg-bk-num">2</span><strong class="lg-bk-name">Everyone else</strong><span class="badge badge-published" data-bucket-state="on">On</span>');
    expect(panel).toContain('<span class="lg-bk-num">1</span><strong class="lg-bk-name">Qualified</strong>');
    expect(panel).toContain("Everyone else · always last · no conditions");
    expect(panel).toContain("IF: Matches when OS is &quot;iOS&quot;.");
    // the bar and the share lines
    expect(panel).toContain('<span class="lg-bk-c0" style="width:50%" title="Share A · 50%">Share A · 50%</span><span class="lg-bk-c1" style="width:50%" title="Share B · 50%">Share B · 50%</span>');
    // #11: each share line carries its summary (settings + rules)
    expect(panel).toContain(
      'Share A<span class="lg-bk-wide"> · 50% · <span data-share-summary>Highest bid · 10% floor · winner only · 5 cards, 3 per offer · 0 rules</span></span> · <b>12</b> visitors<span class="lg-bk-wide"> since last edit</span>',
    );
    // the moved rule sits in the catch-all's share
    expect(panel).toContain('Share A<span class="lg-bk-wide"> · 100% · <span data-share-summary>Highest bid · 10% floor · winner only · 5 cards, 3 per offer · 1 rule</span></span> · <b>0</b> visitors');
    expect(panel).toContain(`href="${s.editPath}?share=${qualified.shares[1]!.public_id}" data-open-share-rules="${qualified.shares[1]!.public_id}">Open</a>`);
    // actions: nothing can move past the last Bucket, which can't be moved, turned off or deleted
    expect(panel).toContain(`data-bucket-edit="${catchAll.public_id}">Edit<span class="lg-bk-wide">&nbsp;bucket</span></button>`);
    expect(panel).toMatch(new RegExp(`data-bucket-move="up" data-bucket-id="${qualified.public_id}" aria-label="Move Qualified up" disabled>`));
    expect(panel).toMatch(new RegExp(`data-bucket-move="down" data-bucket-id="${qualified.public_id}" aria-label="Move Qualified down" disabled>`));
    expect(panel).not.toContain(`data-bucket-id="${catchAll.public_id}"`);
    expect(panel).not.toContain(`data-bucket-toggle="${catchAll.public_id}"`);
    expect(panel).not.toContain(`data-bucket-delete="${catchAll.public_id}"`);
    expect(panel).toContain(`data-bucket-toggle="${qualified.public_id}" data-bucket-enabled="1">Turn off</button>`);
    expect(panel).toContain(`data-bucket-delete="${qualified.public_id}" data-bucket-name="Qualified">Delete</button>`);
    expect(panel).toContain(">+ Add bucket</button>");
    // the flat rules list and the rule form are gone in this mode; the
    // Bucket form (closed) carries the IF builder's fields
    expect(panel).not.toContain("<h3>Rules — IF/THEN for offers, tiers and carriers</h3>");
    expect(panel).not.toContain('id="lg-a-rule-builder"');
    expect(panel).not.toContain("data-buckets-empty");
    expect(html.match(/id="lg-r-cond-fields"/g)).toHaveLength(1);
    expect(between(panel, 'id="lg-bk-form"', "</template>")).toContain('id="lg-r-cond-fields"');
    // the delete confirm says the rules stop running
    expect(html).toContain("Its shares and their rules stop running.");
  });

  // #11 (C2): the last Bucket always catches everyone else, so "no catch-all
  // at the end" can only come from older data; a Bucket with no conditions
  // above others is still allowed and still warned about.
  it("warns about a Bucket with no conditions above others; an older auction with no catch-all at the end is warned about too", async () => {
    const { s, catchAll, qualified } = await seedTwoBuckets();
    const unreachable = "This Bucket has no conditions, so no Bucket below it can ever be reached. Move it to the end of the list.";
    const noCatchAll = "Visitors who match no Bucket get this Auction with no rules. To give them rules, add a last Bucket with no conditions.";
    const before = rulesPanel(await getHtml(s.env, s.editPath));
    expect(before).not.toContain(unreachable);
    expect(before).not.toContain(noCatchAll);
    const open = await admin.request(`${API}/auctions/${s.auctionPub}/buckets/${qualified.public_id}`, jsonInit("PATCH", { conditions_json: { groups: [] } }), s.env);
    expect(open.status).toBe(200);
    const after = rulesPanel(await getHtml(s.env, s.editPath));
    expect(after.split(unreachable)).toHaveLength(2); // exactly once…
    expect(between(after, `data-bucket-row="${qualified.public_id}"`, `data-bucket-row="${catchAll.public_id}"`)).toContain(unreachable);
    s.sdb.prepare("UPDATE leadgen_auction_buckets SET conditions_json = ? WHERE public_id = ?").run(JSON.stringify(OS_IS_IOS), catchAll.public_id);
    expect(rulesPanel(await getHtml(s.env, s.editPath))).toContain(`data-bucket-warning="no-catch-all">${noCatchAll}</p>`);
  });

  it("a turned-off Bucket shows Off / Turn on and is skipped by the warnings; rules outside the Buckets get a note", async () => {
    const { s, catchAll, qualified } = await seedTwoBuckets();
    // #11 (C2): the last Bucket can't be turned off; Qualified can
    expect((await admin.request(`${API}/auctions/${s.auctionPub}/buckets/${catchAll.public_id}`, jsonInit("PATCH", { enabled: false }), s.env)).status).toBe(400);
    const off = await admin.request(`${API}/auctions/${s.auctionPub}/buckets/${qualified.public_id}`, jsonInit("PATCH", { enabled: false }), s.env);
    expect(off.status).toBe(200);
    // a rule left in no share (e.g. from before the first Bucket)
    s.sdb
      .prepare("INSERT INTO leadgen_auction_rules (public_id, auction_id, rule_level, action, conditions_json, conditions_hash, priority, enabled) SELECT ?, id, 'offer', 'exclude', '{\"groups\":[]}', '', 100, 1 FROM leadgen_auctions WHERE public_id = ?")
      .run(mintPublicId("auction_rule"), s.auctionPub);
    const panel = rulesPanel(await getHtml(s.env, s.editPath));
    expect(panel).toContain(`<div class="lg-bk-row lg-bk-off" data-bucket-row="${qualified.public_id}">`);
    expect(panel).toContain('<span class="badge badge-draft" data-bucket-state="off">Off</span>');
    expect(panel).toContain(`data-bucket-toggle="${qualified.public_id}" data-bucket-enabled="0">Turn on</button>`);
    expect(panel).not.toContain('data-bucket-warning="unreachable"');
    expect(panel).not.toContain('data-bucket-warning="no-catch-all"'); // the catch-all is last and on
    expect(panel).toContain("1 rule of this Auction sits outside its Buckets. It doesn't run while the Auction has Buckets.");
  });

  it("the Bucket form (mockup 2) is on the page with its copy, the share row template and the live total", async () => {
    const { s } = await seedTwoBuckets();
    const html = await getHtml(s.env, s.editPath);
    const form = between(html, 'id="lg-bk-form"', "data-bk-note>") + between(html, "data-bk-note>", "</p>");
    expect(form).toContain('<p class="lg-bk-crumb">Who goes where › <b data-bk-form-title>Add bucket</b></p>');
    expect(form).toContain('<label class="form-label" for="lg-bk-name">Bucket name</label>');
    expect(form).toContain("IF the visitor's answers match (all of these)");
    expect(form).toContain('id="lg-bk-cond-mount"');
    expect(form).toContain(`<input type="hidden" id="lg-bk-conditions" value='{"groups":[]}' />`);
    expect(form).toContain("Shares (must add up to 100%)");
    expect(form).toContain(">+ Add share</button>");
    expect(form).toContain('data-bk-total>Total 100%</span>');
    expect(form).toContain('id="lg-bk-save">Save bucket</button>');
    expect(form).toContain('id="lg-bk-cancel">Cancel</button>');
    expect(form).toContain("Saving restarts this Bucket's turn count. </span>Changes are live as soon as they're saved, as with rules today. Try them in the Simulator first.");
    const template = between(html, '<template id="lg-bk-share-template">', "</template>");
    for (const hook of ["data-bk-share-name", "data-bk-share-pct", "data-bk-share-up", "data-bk-share-down", "data-bk-share-remove", "data-bk-share-error"]) {
      expect(template, hook).toContain(hook);
    }
    // the script: the server's own total message, POST / PATCH, the full
    // ordered share list with public_id for kept shares, field errors by key
    expect(html).toContain("'Shares must add up to 100%. They add up to ' + bkTotalText(totalBp) + '% now.'");
    expect(html).toContain("bkSend(bkEditing ? 'PATCH' : 'POST', bkEditing ? '/buckets/' + encodeURIComponent(bkEditing) : '/buckets', payload)");
    expect(html).toContain("if (pid) { entry.public_id = pid; }");
    expect(html).toContain("m = /^shares\\[(\\d+)\\](?:\\.(\\w+))?$/.exec(k);");
    expect(html).toContain("\"Couldn't save. Nothing was changed. Try again.\"");
    expect(html).toContain("window.lgRulesBuilder.mount(mount, out.value, out, { fields: fields })");
    // success goes back to the Buckets list on the Rules tab
    expect(html).toContain("window.location.assign(editorPath + '?tab=rules')");
  });
});

// ---------------------------------------------------------------------------
// Mockup 3: a share's rules
// ---------------------------------------------------------------------------

describeDb("F27 Rules tab — a share's rules (?share=)", () => {
  it("opens the Rules tab on that share: breadcrumb, title, subtitle, its rules only, Add a rule, Back to Buckets", async () => {
    const s = await seedAuction();
    const outside = await s.post("/rules", { rule_level: "offer", action: "exclude", target_offer_id: s.offers.fora, conditions_json: OS_IS_IOS });
    expect(outside.status).toBe(201); // moves into the first Bucket's share
    await addBucket(s, { name: "Not qualified" });
    const qualified = await addBucket(s, {
      name: "Qualified",
      conditions_json: OS_IS_IOS,
      shares: [{ name: "Share A", share_pct: 50 }, { name: "Share B", share_pct: 50 }],
    });
    const shareA = qualified.shares[0]!;
    // a waterfall inside a share needs no share of traffic
    const wf = await s.post("/rules", { action: "waterfall", share_id: shareA.public_id, tiers: [[s.offers.fundera], [s.offers.fora]] });
    expect(wf.status, await wf.clone().text()).toBe(201);

    const html = await getHtml(s.env, `${s.editPath}?share=${shareA.public_id}`);
    expect(html).toContain('<button type="button" class="lg-atab active" data-tab="rules">Who goes where</button>');
    expect(html).toContain('<div class="lg-apanel active" data-panel="rules">');
    expect(html).toContain(`data-share-id="${shareA.public_id}"`);
    const panel = rulesPanel(html);
    // #11: the crumb, then the share's settings card, then its rules
    expect(panel).toContain(`<a href="${s.editPath}?tab=rules">Who goes where</a> › Qualified › <b>Share A (50%)</b>`);
    expect(panel.indexOf("data-share-settings")).toBeLessThan(panel.indexOf("<h3>Rules</h3>"));
    expect(panel).toContain("These run only for visitors in this share.");
    // today's rules list, for this share only: the waterfall covers the whole share
    expect(panel).toContain("<span data-rule-share>whole share</span>");
    expect(panel).not.toContain("data-waterfall-coverage");
    expect(panel).toContain("Every visitor in this share.");
    expect(panel).not.toContain("hide this offer"); // the other share's rule is not listed
    expect(panel).toContain('id="lg-a-share-add-rule">+ Add a rule</button>');
    expect(panel).toContain(`href="${s.editPath}?tab=rules" data-back-to-buckets>&#8592; Back to Buckets</a>`);
    // the rule form opens from "+ Add a rule"; #11: it has no share of
    // traffic box at all (shares split traffic); the waterfall help says why
    expect(panel).toContain('<div class="card" id="lg-a-rule-builder" hidden>');
    expect(panel).not.toContain("data-rule-share-field");
    expect(panel).toContain("Inside a share, a waterfall covers the whole share, because the split is set on the shares.");
    // "+ Add a rule" posts into this share
    expect(html).toContain("if (shareId !== '' && !editing) { payload.share_id = shareId; }");
    expect(html).not.toContain("traffic_share_pct: share");
    // no Buckets list in this view
    expect(panel).not.toContain("data-buckets-list");
    expect(panel).not.toContain('id="lg-bk-form"');
    expect(html.match(/id="lg-r-cond-fields"/g)).toHaveLength(1);
  });

  it("a share id that no longer exists shows the Buckets with a note", async () => {
    const s = await seedAuction();
    await addBucket(s, { name: "Everyone" });
    const html = await getHtml(s.env, `${s.editPath}?share=${mintPublicId("auction_share")}`);
    expect(html).toContain('<div class="lg-apanel active" data-panel="rules">');
    expect(html).toContain("That share wasn't found. It may have been deleted. Here are the Buckets.");
    expect(rulesPanel(html)).toContain("data-buckets-list");
    expect(html).not.toContain("data-share-id=");
  });
});

// ---------------------------------------------------------------------------
// Mockup 5: the Simulator
// ---------------------------------------------------------------------------

describeDb("F27 Simulator — Bucket and share pickers, and where the run was placed", () => {
  it("offers 'Automatic: first match' + each Bucket, and 'Automatic: next in turn' + the chosen Bucket's shares", async () => {
    const s = await seedAuction();
    await s.post("/rules", { action: "waterfall", traffic_share_pct: 50, tiers: [[s.offers.fundera]] });
    // #11 (C2): the catch-all comes first and stays last; Qualified goes above it
    const second = await addBucket(s, { name: "Everyone else" });
    const first = await addBucket(s, { name: "Qualified", conditions_json: OS_IS_IOS, shares: [{ name: "Share A", share_pct: 50 }, { name: "Share B", share_pct: 50 }] });
    await admin.request(`${API}/auctions/${s.auctionPub}/buckets/${first.public_id}`, jsonInit("PATCH", { enabled: false }), s.env);
    const html = await getHtml(s.env, `${s.editPath}?tab=simulator`);
    expect(html).toContain('<div class="lg-apanel active" data-panel="simulator">');
    const sim = simulatorPanel(html);
    expect(sim).toContain('<select id="lg-sim-bucket" class="form-select" data-sim-bucket>');
    expect(sim).toContain('<option value="">Automatic: first match</option>');
    expect(sim).toContain(`<option value="${first.public_id}">Qualified (turned off)</option>`);
    expect(sim).toContain(`<option value="${second.public_id}">Everyone else</option>`);
    expect(sim).toContain('<select id="lg-sim-share" class="form-select" data-sim-share disabled>');
    expect(sim).toContain('<option value="">Automatic: next in turn</option>');
    expect(sim).toContain("You can also force a Bucket and share, to test a path that isn't next in turn.");
    // the share's waterfall is picked inside the share: no old by-share picker
    expect(sim).not.toContain('id="lg-sim-waterfall"');
    // the shares ride the data blob the Share list is filled from
    const blob = JSON.parse(between(html, '<script type="application/json" id="lg-bk-data">', "</script>").replace('<script type="application/json" id="lg-bk-data">', "")) as {
      buckets: Array<{ public_id: string; shares: Array<{ public_id: string; name: string; share_pct: number }> }>;
    };
    expect(blob.buckets.map((b) => b.public_id)).toEqual([first.public_id, second.public_id]);
    expect(blob.buckets[0]!.shares.map((x) => [x.name, x.share_pct])).toEqual([["Share A", 50], ["Share B", 50]]);
    // the run sends the forced Bucket / share (empty = automatic)
    expect(html).toContain("bucket_id: simBucketSel ? lastSimBucket : undefined, share_id: simShareSel ? val('lg-sim-share') : undefined");
    expect(html).toContain("var bkLines = simBucketLines(body.bucket, lastSimBucket);");
  });

  it("words the Bucket and share lines like the mockup (the script's own function)", async () => {
    const s = await seedAuction();
    await addBucket(s, { name: "Qualified" });
    const html = await getHtml(s.env, s.editPath);
    const src = ["simPct", "simBucketLines"].map((n) => sliceFn(html, n)).join("\n");
    const lines = new Function(`${src}; return simBucketLines;`)() as (bk: unknown, forced: string) => string[];
    const checked = [
      { bucket_id: "lgab_1", name: "Qualified", enabled: true, matched: true },
      { bucket_id: "lgab_2", name: "Everyone else", enabled: true, matched: true },
    ];
    const base = { matched: true, bucket_id: "lgab_1", bucket_name: "Qualified", bucket_revision: 1, share_id: "lgas_b", share_name: "Share B", share_pct: 50, share_count_before: null, buckets_checked: checked };
    expect(lines({ ...base, source: "turns" }, "")).toEqual([
      "Bucket: Qualified (#1 in the list, the first one these answers match)",
      "Share: Share B · 50%, next in turn (the test doesn't count as a turn)",
    ]);
    expect(lines({ ...base, bucket_id: "lgab_2", bucket_name: "Everyone else", source: "turns", share_count_before: 12 }, "")).toEqual([
      "Bucket: Everyone else (#2 in the list, the first one these answers match)",
      "Share: Share B · 50%, next in turn (the test doesn't count as a turn)",
      "Visitors in this share since its Bucket was last edited: 12.",
    ]);
    expect(lines({ ...base, source: "forced" }, "lgab_1")).toEqual(["Bucket: Qualified (chosen by you)", "Share: Share B · 50%, chosen by you"]);
    expect(lines({ ...base, source: "turns", share_pct: 33.333 }, "lgab_1")[1]).toBe("Share: Share B · 33.33%, next in turn (the test doesn't count as a turn)");
    expect(lines({ matched: false, buckets_checked: checked }, "")).toEqual(["No Bucket matched these answers, so none of this Auction's rules ran."]);
  });
});

// ---------------------------------------------------------------------------
// Escaping: Bucket and share names are operator input
// ---------------------------------------------------------------------------

describeDb("F27 — Bucket and share names render escaped everywhere", () => {
  it("a name like <img src=x onerror=1> never renders as markup (list, form data, share view, Simulator)", async () => {
    const s = await seedAuction();
    const evil = "<img src=x onerror=1>";
    const bucket = await addBucket(s, { name: evil, shares: [{ name: `${evil} share`, share_pct: 100 }] });
    const share = bucket.shares[0]!;
    const list = await getHtml(s.env, s.editPath + "?inspector=1");
    const shareView = await getHtml(s.env, `${s.editPath}?inspector=1&share=${share.public_id}`);
    for (const html of [list, shareView]) {
      expect(html).not.toContain(evil);
      expect(html).not.toContain("<img src=x");
    }
    expect(list).toContain('<strong class="lg-bk-name">&lt;img src=x onerror=1&gt;</strong>');
    // #11: the only Bucket is the last one, so it has no Delete (and no data-bucket-name)
    expect(list).toContain("&lt;img src=x onerror=1&gt; share · 100%");
    expect(list).toContain(`<option value="${bucket.public_id}">&lt;img src=x onerror=1&gt;</option>`);
    // the JSON blob the script reads can't close its tag
    expect(between(list, 'id="lg-bk-data">', "</script>")).toContain("\\u003cimg src=x onerror=1>");
    expect(shareView).toContain("› &lt;img src=x onerror=1&gt; › <b>&lt;img src=x onerror=1&gt; share (100%)</b>");
    // the script writes names with textContent only
    expect(list).toContain("opt.textContent = shares[i].name + ' \\u00b7 ' + simPct(shares[i].share_pct) + '%';");
    expect(list).toContain("bkSpan.appendChild(document.createTextNode(bkLines[bli]));");
    expect(list).not.toMatch(/innerHTML/);
  });
});

// ---------------------------------------------------------------------------
// Every inline script on the Bucket views stays strict ES5 and parses
// ---------------------------------------------------------------------------

const SCRIPT_RE = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;

function extractScripts(html: string): string[] {
  const blocks: string[] = [];
  for (const match of html.matchAll(SCRIPT_RE)) {
    if ((match[0] ?? "").includes('type="application/json"')) continue;
    blocks.push(match[1] ?? "");
  }
  return blocks;
}

const scratchDir = mkdtempSync(join(tmpdir(), "leadgen-buckets-parse-"));
let fileSeq = 0;

function parseError(label: string, source: string): string | null {
  const file = join(scratchDir, `${++fileSeq}-${label}.js`);
  writeFileSync(file, source, "utf-8");
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
    return null;
  } catch (err) {
    const stderr = (err as { stderr?: Buffer }).stderr?.toString() ?? String(err);
    return `${label}: ${stderr.split("\n").slice(0, 5).join("\n")}`;
  }
}

describeDb("F27 — the editor's inline scripts on the Bucket views", () => {
  it("are ES5 (no arrow/const/let/async/await/backtick) and parse (node --check)", async () => {
    const s = await seedAuction();
    const bucket = await addBucket(s, { name: "Everyone" });
    const pages: Array<[string, string]> = [
      ["list", await getHtml(s.env, s.editPath)],
      ["share", await getHtml(s.env, `${s.editPath}?share=${bucket.shares[0]!.public_id}`)],
    ];
    for (const [label, html] of pages) {
      const scripts = extractScripts(html);
      expect(scripts.length).toBeGreaterThan(0);
      const errors: string[] = [];
      scripts.forEach((script, i) => {
        expect(script, `${label} arrow`).not.toMatch(/=>/);
        expect(script, `${label} const`).not.toMatch(/\bconst\b/);
        expect(script, `${label} let`).not.toMatch(/\blet\b/);
        expect(script, `${label} async`).not.toMatch(/\basync\b/);
        expect(script, `${label} await`).not.toMatch(/\bawait\b/);
        expect(script, `${label} backtick`).not.toContain("`");
        const err = parseError(`${label}-${i + 1}`, script);
        if (err) errors.push(err);
      });
      expect(errors, errors.join("\n\n")).toEqual([]);
    }
  });
});
