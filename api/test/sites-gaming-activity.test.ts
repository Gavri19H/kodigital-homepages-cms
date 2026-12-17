// Gaming sites (migration 0098): sites.site_activity is 'main' or 'gaming'.
// Proves, on a real SQLite built from every migration:
//   * the migration is add-only, defaults existing rows to 'main', and the DB
//     refuses unknown values (the legacy sites.activity still only takes 'main');
//   * POST/PATCH /api/admin/sites accept only 'main' / 'gaming';
//   * a MAIN site provisions exactly as before (step statuses, settings seed
//     pairs, route script are pinned to today's literal values, not re-derived
//     from the new code);
//   * a GAMING site skips the 10 content steps, seeds the gaming ad defaults,
//     gets its 4 legal pages, goes active, never fans out to the queue, and has
//     its route attached to kodigital-gaming-worker — from both callers of
//     runCloudflareRouteMutation (runner.ts and steps.ts attachDomainToWorkerStep);
//   * readSiteActivity fails safe to 'main'.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Deterministic AI with zero network (same fake as provisioning-endstate):
// text falls back to the built-in builders, images return fixed bytes.
vi.mock("../src/ai/openai-client", async () => {
  const actual = await vi.importActual<typeof import("../src/ai/openai-client")>("../src/ai/openai-client");
  const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]).buffer;
  return {
    ...actual,
    createOpenAIClient: () => ({
      hasApiKey: () => true,
      async generateText() {
        return { skipped_no_api_key: true } as const;
      },
      async generateImage() {
        return { bytes: PNG, mime: "image/png", model: "gpt-image-2", retries: 0, status: 200 };
      },
    }),
  };
});

import type { Env } from "../src/env";
import {
  STEPS,
  advanceNextStep,
  findActiveJobForSite,
  processProvisionMessage,
  runProvisioningToCompletion,
} from "../src/site-provisioning";
import { readSiteActivity } from "../src/site-provisioning/cloudflare-interfaces";
import { DEFAULT_CONSENT_HEAD_HTML } from "../src/site-provisioning/default-settings";
import { DEFAULT_ROBOTS_TXT } from "../src/public/sitemap";
import { loadAdsConfig } from "../src/public/ads";
import { call, createDb, env as sqliteEnv, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const MIGRATION_0098 = readFileSync(new URL("../migrations/0098_sites_gaming_activity.sql", import.meta.url), "utf8");

// Today's (pre-0098) literal values — the main-site pins below compare to these.
const MAIN_SCRIPT = "kodigital-homepages-cms-worker";
const GAMING_SCRIPT = "kodigital-gaming-worker";
const ADS_TXT =
  "# Google\ngoogle.com, pub-7363945854111112, DIRECT, f08c47fec0942fa0\ngoogle.com, pub-9921975498447740, DIRECT, f08c47fec0942fa0\n";

const MAIN_STEP_STATUSES: ReadonlyArray<readonly [string, string]> = [
  ["validate_domain_in_cloudflare", "completed_dry_run"],
  ["create_site_record", "completed"],
  ["attach_domain_to_new_worker_or_mark_pending", "completed_dry_run"],
  ["allocate_vertical_categories", "completed"],
  ["create_site_settings", "completed"],
  ["generate_tagline_and_site_description", "completed"],
  ["generate_about_page", "completed"],
  ["render_generic_legal_pages_with_site_variables", "completed"],
  ["generate_logo_mark", "completed"],
  ["generate_feature_image", "completed"],
  ["generate_15_homepage_articles", "completed"],
  ["generate_or_assign_article_images", "completed"],
  ["publish_starter_articles", "completed"],
  ["warm_homepage_cache", "completed_dry_run"],
  ["run_site_smoke_tests", "completed"],
  ["update_launch_readiness", "completed"],
];

const GAMING_SKIPPED = [
  "allocate_vertical_categories",
  "generate_tagline_and_site_description",
  "generate_about_page",
  "generate_logo_mark",
  "generate_feature_image",
  "generate_15_homepage_articles",
  "generate_or_assign_article_images",
  "publish_starter_articles",
  "warm_homepage_cache",
  "run_site_smoke_tests",
];

function basePairs(name: string, domain: string): Array<[string, string]> {
  return [
    ["site_name", name],
    ["logo_media_id", ""],
    ["tagline", `${name} — your trusted source.`],
    ["site_description", `${name} delivers timely, trustworthy reporting at ${domain}.`],
    ["brand_tokens_json", ""],
    ["robots_txt_content", DEFAULT_ROBOTS_TXT],
    ["custom_head_html", ""],
    ["custom_footer_html", ""],
    ["newsletter_settings_json", '{"enabled":false,"provider":"none"}'],
    ["contact_email", `contact@${domain}`],
    ["privacy_email", `privacy@${domain}`],
    ["consent_head_html", DEFAULT_CONSENT_HEAD_HTML],
  ];
}

const MAIN_AD_PAIRS: Array<[string, string]> = [
  ["ads_enabled", "1"],
  ["ad_provider", "gam"],
  ["ads_load_timing", "after_content"],
  ["gam_network_code", "22649417900"],
  ["gam_unit_leaderboard", "/22649417900/Home_Leaderboard"],
  ["gam_unit_in_feed", "/22649417900/Home_In-Feed"],
  ["gam_unit_rect", "/22649417900/Home_Rectangle"],
  ["gam_unit_anchor", "/22649417900/Home_Anchor"],
  ["adsense_publisher_id", "pub-9921975498447740"],
  ["ad_refresh_seconds", "30"],
  ["ad_lazy_load", "1"],
  ["ad_lazy_load_margin", "200"],
  ["ad_sticky_enabled", "1"],
  ["ad_in_content_position", "3"],
  ["ads_txt_content", ADS_TXT],
];

const GAMING_AD_PAIRS: Array<[string, string]> = [
  ["ads_enabled", "1"],
  ["ad_provider", "gam"],
  ["gam_network_code", "22649417900"],
  ["adsense_publisher_id", "pub-9921975498447740"],
  ["ad_refresh_seconds", "0"],
  ["ads_txt_content", ADS_TXT],
];

function provisioningEnv(db: SqliteDb, extra: Partial<Env> = {}): Env {
  return {
    ...sqliteEnv(db),
    OPENAI_TEXT_MODEL: "gpt-5.5",
    OPENAI_IMAGE_MODEL: "gpt-image-2",
    MEDIA: { async put() { return {}; }, async get() { return null; } } as unknown as R2Bucket,
    ...extra,
  };
}

function seedSite(db: SqliteDb, id: string, host: string, activity: "main" | "gaming", vertical = "home"): void {
  db.prepare("INSERT INTO sites (id, name, domain, vertical_slug, site_activity, status) VALUES (?, ?, ?, ?, ?, 'draft')")
    .run(id, `Site ${id}`, host, vertical, activity);
  db.prepare("INSERT INTO domains (site_id, hostname, kind, is_primary, status) VALUES (?, ?, 'canonical', 1, 'pending')")
    .run(id, host);
  db.prepare("INSERT INTO site_creation_jobs (id, site_id, status, current_step_index, total_steps) VALUES (?, ?, 'pending', 0, 16)")
    .run(`job_${id}`, id);
}

// Wraps a D1 so every site_settings INSERT's (key, value) is captured in order.
function recordSettingsSeed(db: D1Database, out: Array<[string, string]>): D1Database {
  return {
    prepare(sql: string) {
      const stmt = db.prepare(sql);
      return {
        bind(...b: unknown[]) {
          if (sql.includes("INSERT OR IGNORE INTO site_settings")) out.push([b[1] as string, b[2] as string]);
          return stmt.bind(...b);
        },
        first: stmt.first.bind(stmt),
        all: stmt.all.bind(stmt),
        run: stmt.run.bind(stmt),
      };
    },
  } as unknown as D1Database;
}

function stepRows(db: SqliteDb, jobId: string) {
  return db.prepare("SELECT step_key, status, output FROM site_creation_job_steps WHERE job_id = ? ORDER BY step_order")
    .all(jobId) as Array<{ step_key: string; status: string; output: string }>;
}

describe.skipIf(!hasSqlite)("migration 0098 — sites.site_activity", () => {
  it("rows that exist before 0098 get site_activity='main', and 0098 adds the games vertical", () => {
    const db = createDb("0097");
    db.prepare("INSERT INTO sites (id, name, domain, vertical_slug, status) VALUES ('st_old', 'Old', 'old.example', 'home', 'active')").run();
    (db["exec"] as (s: string) => void)(MIGRATION_0098);
    expect(db.prepare("SELECT activity, site_activity FROM sites WHERE id = 'st_old'").get())
      .toEqual({ activity: "main", site_activity: "main" });
    expect(db.prepare("SELECT slug, name FROM verticals WHERE slug = 'games'").get()).toEqual({ slug: "games", name: "Games" });
    db.close();
  });

  it("refuses site_activity='x' (and 'Gaming'); the legacy activity column still only accepts 'main'", () => {
    const db = createDb();
    const insert = (activity: string, siteActivity: string) =>
      db.prepare("INSERT INTO sites (id, name, domain, vertical_slug, activity, site_activity) VALUES (?, 'n', 'd.example', 'home', ?, ?)")
        .run(`st_${activity}_${siteActivity}`, activity, siteActivity);
    expect(() => insert("main", "x")).toThrow(/CHECK constraint failed/);
    expect(() => insert("main", "Gaming")).toThrow(/CHECK constraint failed/);
    expect(() => insert("gaming", "gaming")).toThrow(/CHECK constraint failed/);
    expect(() => insert("main", "gaming")).not.toThrow();
    expect(() => insert("main", "main")).not.toThrow();
    db.close();
  });

  it("is add-only: one ADD COLUMN and one INSERT OR IGNORE, no UPDATE / DELETE / DROP / rebuild", () => {
    const code = MIGRATION_0098.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
    expect(code).not.toMatch(/\b(UPDATE|DELETE|DROP|RENAME|REPLACE|CREATE\s+TABLE)\b/i);
    expect(code.match(/ALTER TABLE sites ADD COLUMN site_activity/g)).toHaveLength(1);
    expect(code.match(/INSERT OR IGNORE INTO verticals/g)).toHaveLength(1);
    expect(code.match(/;/g)).toHaveLength(2);
  });
});

describe.skipIf(!hasSqlite)("sites API — activity main | gaming", () => {
  let db: SqliteDb;
  beforeEach(() => {
    db = createDb();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no outbound fetch in tests"); }));
  });
  afterEach(() => {
    db.close();
    vi.unstubAllGlobals();
  });

  const siteCount = () => (db.prepare("SELECT COUNT(*) AS n FROM sites").get() as { n: number }).n;
  const row = (id: string) => db.prepare("SELECT activity, site_activity FROM sites WHERE id = ?").get(id);

  it("POST stores gaming in site_activity, keeps legacy activity 'main', and GET/list return activity 'gaming'", async () => {
    const res = await call(db, "POST", "/api/admin/sites", { domain: "play.example", vertical_slug: "games", activity: "gaming" });
    expect(res.status).toBe(201);
    const id = (res.json.resource as { id: string }).id;
    expect(row(id)).toEqual({ activity: "main", site_activity: "gaming" });
    expect(((await call(db, "GET", `/api/admin/sites/${id}`)).json.resource as { activity: string }).activity).toBe("gaming");
    const list = (await call(db, "GET", "/api/admin/sites")).json.resource as Array<{ id: string; activity: string }>;
    expect(list.find((s) => s.id === id)?.activity).toBe("gaming");
  });

  it("POST with no activity, or ' main ' (trimmed, as today), creates a main site", async () => {
    for (const [domain, body] of [["a.example", {}], ["b.example", { activity: " main " }]] as const) {
      const res = await call(db, "POST", "/api/admin/sites", { domain, vertical_slug: "home", ...body });
      expect(res.status, domain).toBe(201);
      expect(row((res.json.resource as { id: string }).id)).toEqual({ activity: "main", site_activity: "main" });
    }
  });

  it("POST refuses 'Gaming' and 'other' with 400 and creates nothing", async () => {
    for (const activity of ["Gaming", "other", "MAIN"]) {
      const res = await call(db, "POST", "/api/admin/sites", { domain: "x.example", vertical_slug: "home", activity });
      expect(res.status, activity).toBe(400);
      expect(res.json.error).toBe("activity must be 'main' or 'gaming'");
    }
    expect(siteCount()).toBe(0);
  });

  it("PATCH never changes activity: same value or empty is fine, a switch is 409, bad values 400", async () => {
    const created = await call(db, "POST", "/api/admin/sites", { domain: "c.example", vertical_slug: "home" });
    const id = (created.json.resource as { id: string }).id;

    const toGaming = await call(db, "PATCH", `/api/admin/sites/${id}`, { activity: "gaming" });
    expect(toGaming.status).toBe(409);
    expect(toGaming.json.error).toBe("activity cannot be changed after a site is created");
    expect(row(id)).toEqual({ activity: "main", site_activity: "main" });

    expect((await call(db, "PATCH", `/api/admin/sites/${id}`, { name: "Renamed" })).status).toBe(200);
    expect((await call(db, "PATCH", `/api/admin/sites/${id}`, { activity: " main " })).status).toBe(200);
    expect(row(id)).toEqual({ activity: "main", site_activity: "main" });

    for (const activity of ["Gaming", "other"]) {
      const bad = await call(db, "PATCH", `/api/admin/sites/${id}`, { activity });
      expect(bad.status, activity).toBe(400);
      expect(bad.json.error).toBe("activity must be 'main' or 'gaming'");
    }

    const g = await call(db, "POST", "/api/admin/sites", { domain: "g.example", vertical_slug: "games", activity: "gaming" });
    const gid = (g.json.resource as { id: string }).id;
    expect((await call(db, "PATCH", `/api/admin/sites/${gid}`, { activity: "main" })).status).toBe(409);
    expect(row(gid)).toEqual({ activity: "main", site_activity: "gaming" });
  });
});

describe.skipIf(!hasSqlite)("provisioning — main unchanged, gaming skips content steps", () => {
  let db: SqliteDb;
  const fetchSpy = vi.fn(async () => { throw new Error("no outbound fetch in dry-run"); });
  beforeEach(() => {
    db = createDb();
    fetchSpy.mockClear();
    vi.stubGlobal("fetch", fetchSpy);
  });
  afterEach(() => {
    db.close();
    vi.unstubAllGlobals();
  });

  it("a main site provisions with exactly today's step statuses and settings seed, and never a skipped step", async () => {
    seedSite(db, "st_main", "mainsite.example", "main");
    const env = provisioningEnv(db);
    const summary = await runProvisioningToCompletion(env, env.DB, "st_main");
    expect(summary.final_status).toBe("completed");
    const steps = stepRows(db, "job_st_main");
    expect(steps.map((s) => [s.step_key, s.status])).toEqual(MAIN_STEP_STATUSES);
    expect(steps.some((s) => s.status === "skipped")).toBe(false);
    expect(db.prepare("SELECT status FROM sites WHERE id = 'st_main'").get()).toEqual({ status: "active" });
    expect(fetchSpy).not.toHaveBeenCalled();

    const seed: Array<[string, string]> = [];
    const db2 = createDb();
    seedSite(db2, "st_seed", "seed.example", "main");
    const env2 = provisioningEnv(db2);
    const rec2 = recordSettingsSeed(env2.DB, seed);
    await STEPS.create_site_settings({ env: { ...env2, DB: rec2 }, db: rec2, job_id: "j", site_id: "st_seed", step_order: 4 });
    expect(seed).toEqual([...MAIN_AD_PAIRS, ...basePairs("Site st_seed", "seed.example")]);
    db2.close();
  });

  it("a gaming site skips exactly the 10 content steps, seeds gaming ads, gets 4 legal pages, goes active, never enqueues", async () => {
    seedSite(db, "st_game", "gamesite.example", "gaming", "games");
    const send = vi.fn(async () => undefined);
    const env = provisioningEnv(db, { PROVISION_QUEUE: { send } as unknown as Queue });
    const summary = await runProvisioningToCompletion(env, env.DB, "st_game");
    expect(summary.final_status).toBe("completed");

    const steps = stepRows(db, "job_st_game");
    expect(steps.map((s) => [s.step_key, s.status])).toEqual(
      MAIN_STEP_STATUSES.map(([key, status]) => [key, GAMING_SKIPPED.includes(key) ? "skipped" : status]),
    );
    expect(steps.filter((s) => s.status === "skipped")).toHaveLength(10);
    for (const s of steps.filter((x) => x.status === "skipped")) {
      expect(JSON.parse(s.output)).toMatchObject({ step: s.step_key, skipped: true, reason: expect.stringMatching(/gaming/) });
    }

    expect(db.prepare("SELECT status FROM sites WHERE id = 'st_game'").get()).toEqual({ status: "active" });
    expect(db.prepare("SELECT status FROM site_creation_jobs WHERE id = 'job_st_game'").get()).toEqual({ status: "completed" });
    expect(db.prepare("SELECT slug FROM pages WHERE site_id = 'st_game' ORDER BY slug").all().map((r) => (r as { slug: string }).slug))
      .toEqual(["contact", "do-not-sell", "privacy-policy", "terms"]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM articles WHERE site_id = 'st_game'").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM provisioning_article_units WHERE site_id = 'st_game'").get()).toEqual({ n: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    const keys = db.prepare("SELECT key FROM site_settings WHERE site_id = 'st_game'").all().map((r) => (r as { key: string }).key);
    expect(keys.filter((k) => k.startsWith("gam_unit_"))).toEqual([]);
    const ads = await loadAdsConfig(env.DB, "st_game");
    expect(ads).toMatchObject({ enabled: true, provider: "gam", gamNetworkCode: "22649417900", refreshSeconds: 0, adsTxt: ADS_TXT });
  });

  it("a gaming site's settings seed is the gaming ad list then the base keys, in order", async () => {
    seedSite(db, "st_gseed", "gseed.example", "gaming", "games");
    const env = provisioningEnv(db);
    const seed: Array<[string, string]> = [];
    const rec = recordSettingsSeed(env.DB, seed);
    await STEPS.create_site_settings({ env: { ...env, DB: rec }, db: rec, job_id: "j", site_id: "st_gseed", step_order: 4 });
    expect(seed).toEqual([...GAMING_AD_PAIRS, ...basePairs("Site st_gseed", "gseed.example")]);
  });

  it("queue messages never run units for a gaming site, but still do for a main site", async () => {
    for (const [id, activity] of [["st_qg", "gaming"], ["st_qm", "main"]] as const) {
      seedSite(db, id, `${id}.example`, activity);
      db.prepare("INSERT INTO provisioning_article_units (site_id, unit_index, slug, title, summary, text_status, image_status) VALUES (?, 0, 'a-slug', 'A title', 'A summary', 'pending', 'pending')").run(id);
    }
    const env = provisioningEnv(db);
    expect(await processProvisionMessage(env, { site_id: "st_qg", unit_index: 0, stage: "text" })).toBe("skip");
    expect(db.prepare("SELECT text_status FROM provisioning_article_units WHERE site_id = 'st_qg'").get()).toEqual({ text_status: "pending" });
    expect(await processProvisionMessage(env, { site_id: "st_qm", unit_index: 0, stage: "text" })).not.toBe("skip");
    expect(db.prepare("SELECT text_status FROM provisioning_article_units WHERE site_id = 'st_qm'").get()).not.toEqual({ text_status: "pending" });
  });
});

describe("readSiteActivity fails safe to main", () => {
  const dbReturning = (first: () => Promise<unknown>) =>
    ({ prepare: () => ({ bind: () => ({ first }) }) }) as unknown as D1Database;

  it("returns gaming only for an exact 'gaming' value", async () => {
    expect(await readSiteActivity(dbReturning(async () => ({ site_activity: "gaming" })), "s")).toBe("gaming");
    expect(await readSiteActivity(dbReturning(async () => ({ site_activity: "main" })), "s")).toBe("main");
  });

  it("treats a read error, a missing row, an empty or unexpected value as main", async () => {
    expect(await readSiteActivity(dbReturning(async () => { throw new Error("D1 down"); }), "s")).toBe("main");
    expect(await readSiteActivity(dbReturning(async () => null), "s")).toBe("main");
    expect(await readSiteActivity(dbReturning(async () => ({ site_activity: "" })), "s")).toBe("main");
    expect(await readSiteActivity(dbReturning(async () => ({ site_activity: "Gaming" })), "s")).toBe("main");
    expect(await readSiteActivity(dbReturning(async () => ({})), "s")).toBe("main");
  });

  it("strict (route attach, gaming skip): a read error is thrown, never guessed; a pre-0098 schema is main", async () => {
    await expect(readSiteActivity(dbReturning(async () => { throw new Error("D1 down"); }), "s", { strict: true })).rejects.toThrow("D1 down");
    expect(await readSiteActivity(dbReturning(async () => { throw new Error("D1_ERROR: no such column: site_activity"); }), "s", { strict: true })).toBe("main");
    expect(await readSiteActivity(dbReturning(async () => ({ site_activity: "gaming" })), "s", { strict: true })).toBe("gaming");
  });
});

// Live route attach (dry-run OFF, mutation allowed) with Cloudflare mocked.
describe.skipIf(!hasSqlite)("route attach — worker script by activity, from both callers", () => {
  const zones = "https://api.cloudflare.com/client/v4/zones";
  const ok = (result: unknown) => Response.json({ success: true, result });
  let db: SqliteDb;
  let env: Env;
  let routeReply: () => Response;
  let existingRoutes: Array<{ id: string; pattern: string; script: string }>;
  const send = vi.fn<typeof fetch>();

  beforeEach(() => {
    db = createDb();
    env = {
      ...provisioningEnv(db),
      SITE_PROVISIONING_DRY_RUN: "false",
      SITE_PROVISIONING_ALLOW_ROUTE_MUTATION: "true",
      CLOUDFLARE_PROVISIONING_API_TOKEN: "test-token",
    };
    routeReply = () => ok({ id: "route-new" });
    existingRoutes = [];
    send.mockReset().mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (method === "GET" && url.startsWith(`${zones}?name=`)) return ok([{ id: "z1" }]);
      if (url === `${zones}/z1/workers/routes`) return method === "POST" ? routeReply() : ok(existingRoutes);
      if (url.startsWith(`${zones}/z1/`)) return ok({ value: method === "PATCH" ? JSON.parse(String(init?.body)).value : "on" });
      throw new Error(`Unexpected request ${method} ${url}`);
    });
    vi.stubGlobal("fetch", send);
  });
  afterEach(() => {
    db.close();
    vi.unstubAllGlobals();
  });

  const postedScripts = () =>
    send.mock.calls
      .filter(([url, init]) => String(url) === `${zones}/z1/workers/routes` && init?.method === "POST")
      .map(([, init]) => JSON.parse(String(init?.body)) as { pattern: string; script: string });

  async function viaRunner(siteId: string) {
    db.prepare("UPDATE site_creation_jobs SET current_step_index = 2, status = 'running' WHERE site_id = ?").run(siteId);
    const job = await findActiveJobForSite(env.DB, siteId);
    const result = await advanceNextStep(env, env.DB, job!);
    expect(result.current_step).toBe("attach_domain_to_new_worker_or_mark_pending");
    return result.last_step_status;
  }
  async function viaStep(siteId: string) {
    const r = await STEPS.attach_domain_to_new_worker_or_mark_pending({ env, db: env.DB, job_id: `job_${siteId}`, site_id: siteId, step_order: 2 });
    return r.status;
  }

  for (const [caller, run] of [["runner.ts advanceNextStep", viaRunner], ["steps.ts attachDomainToWorkerStep", viaStep]] as const) {
    it(`${caller}: a main site attaches to ${MAIN_SCRIPT} (never the gaming worker)`, async () => {
      seedSite(db, "st_rm", "mainroute.example", "main");
      expect(await run("st_rm")).toBe("completed");
      expect(postedScripts()).toEqual([{ pattern: "mainroute.example/*", script: MAIN_SCRIPT }]);
      expect(db.prepare("SELECT status, cf_route_id FROM domains WHERE site_id = 'st_rm'").get())
        .toEqual({ status: "active", cf_route_id: "route-new" });
    });

    it(`${caller}: a gaming site attaches to ${GAMING_SCRIPT}`, async () => {
      seedSite(db, "st_rg", "gameroute.example", "gaming", "games");
      expect(await run("st_rg")).toBe("completed");
      expect(postedScripts()).toEqual([{ pattern: "gameroute.example/*", script: GAMING_SCRIPT }]);
      expect(db.prepare("SELECT status, cf_route_id FROM domains WHERE site_id = 'st_rg'").get())
        .toEqual({ status: "active", cf_route_id: "route-new" });
    });
  }

  it("a gaming site adopts its own duplicate route but never a main-worker route on the same pattern", async () => {
    seedSite(db, "st_dup", "dup.example", "gaming", "games");
    routeReply = () => new Response(null, { status: 409 });
    existingRoutes = [{ id: "main-route", pattern: "dup.example/*", script: MAIN_SCRIPT }];
    expect(await viaStep("st_dup")).toBe("failed");
    expect(db.prepare("SELECT status FROM domains WHERE site_id = 'st_dup'").get()).toEqual({ status: "pending" });

    existingRoutes = [{ id: "gaming-route", pattern: "dup.example/*", script: GAMING_SCRIPT }];
    expect(await viaStep("st_dup")).toBe("completed");
    expect(db.prepare("SELECT status, cf_route_id FROM domains WHERE site_id = 'st_dup'").get())
      .toEqual({ status: "active", cf_route_id: "gaming-route" });
  });
});
