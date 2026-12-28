// T327.1: Draft leaves an off row for every site. A funnel that was never on can still be deleted; one that was, can't.
// Server only: the real admin router over the real migrations (harness of leadgen-p1c-lifecycle.test.ts).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import admin from "../src/admin/router";
import type { Env } from "../src/env";

type SqliteStatement = {
  run(...params: unknown[]): unknown;
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
};
type SqliteDb = {
  prepare(sql: string): SqliteStatement;
  close(): void;
  [method: string]: unknown;
};
type DatabaseSyncCtor = new (path: string) => SqliteDb;

function loadDatabaseSync(): DatabaseSyncCtor | null {
  try {
    const { createRequire } = require("node:module") as typeof import("node:module");
    const nodeRequire = createRequire(import.meta.url);
    const mod = nodeRequire("node:sqlite") as { DatabaseSync: DatabaseSyncCtor };
    return mod.DatabaseSync;
  } catch {
    try {
      const getBuiltin = (process as unknown as {
        getBuiltinModule?: (name: string) => unknown;
      }).getBuiltinModule;
      if (typeof getBuiltin === "function") {
        const mod = getBuiltin("node:sqlite") as { DatabaseSync: DatabaseSyncCtor };
        return mod.DatabaseSync;
      }
    } catch {
      /* fall through */
    }
    return null;
  }
}

function runSql(sdb: SqliteDb, sql: string): void {
  (sdb["exec"] as (s: string) => void)(sql);
}

function d1FromSqlite(sdb: SqliteDb): D1Database {
  const db = {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...a: unknown[]) {
          binds = a;
          return stmt;
        },
        async first<T = unknown>(): Promise<T | null> {
          const r = sdb.prepare(sql).get(...binds);
          return (r ?? null) as T | null;
        },
        async all<T = unknown>() {
          const rows = sdb.prepare(sql).all(...binds);
          return { results: rows as T[], success: true, meta: {} };
        },
        async run() {
          const r = sdb.prepare(sql).run(...binds) as {
            changes?: number;
            lastInsertRowid?: number | bigint;
          };
          return {
            success: true,
            meta: { changes: Number(r?.changes ?? 0), last_row_id: Number(r?.lastInsertRowid ?? 0) },
          };
        },
      };
      return stmt;
    },
    async batch(statements: Array<{ run(): Promise<unknown> }>) {
      runSql(sdb, "BEGIN");
      const results: unknown[] = [];
      try {
        for (const statement of statements) {
          results.push(await statement.run());
        }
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
  "0061_leadgen_routing_present_only_offer.sql", // Present only this offer (force_offer_id)
] as const;

function createLeadgenDb(DatabaseSync: DatabaseSyncCtor): SqliteDb {
  const sdb = new DatabaseSync(":memory:");
  runSql(
    sdb,
    "CREATE TABLE sites (id TEXT PRIMARY KEY, name TEXT, domain TEXT);" +
      "CREATE TABLE media (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT);" +
      "INSERT INTO sites (id, name, domain) VALUES ('site-1','Site One','one.example.com'),('site-2','Site Two','two.example.com');",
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

function newHarness(): { sdb: SqliteDb; env: Env } {
  const ctor = DatabaseSync as DatabaseSyncCtor;
  const sdb = createLeadgenDb(ctor);
  return { sdb, env: buildEnv(d1FromSqlite(sdb)) };
}

const API = "/api/admin/leadgen";

function jsonInit(method: string, body: unknown): RequestInit {
  return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

const HISTORY = "This funnel has live history — archive it instead";

function line(id: string, what: string, wanted: string, saw: string): void {
  console.log(`T327 | ${id} | ${what} | wanted ${wanted} | saw ${saw}${saw === wanted ? "" : " | WRONG"}`);
  expect(saw, what).toBe(wanted);
}

async function newFunnel(env: Env): Promise<{ id: number; public_id: string }> {
  const res = await admin.request(`${API}/quotes`,
    jsonInit("POST", { quote_name: "Draft Quote", activity: "quote_funnel", verticals: ["life"] }), env);
  expect(res.status, await res.clone().text()).toBe(201);
  return (await res.json()) as { id: number; public_id: string };
}

/** What Draft does: read every site's tag, then switch each site off with it. */
async function draft(env: Env, quote: string): Promise<string> {
  const read = await admin.request(`${API}/quotes/${quote}/activation`, {}, env);
  expect(read.status, await read.clone().text()).toBe(200);
  const { sites } = (await read.json()) as { sites: Array<{ site_id: string; etag: string }> };
  const answers: number[] = [];
  for (const site of sites) {
    const off = await admin.request(`${API}/quotes/${quote}/activation/${site.site_id}`,
      { method: "DELETE", headers: { "If-Match": site.etag } }, env);
    answers.push(off.status);
  }
  return answers.join(",");
}

/** What the usage list says, then what DELETE answers. */
async function usageThenDelete(env: Env, quote: string): Promise<string> {
  const usage = await admin.request(`${API}/quotes/${quote}/usage`, {}, env);
  const body = (await usage.json()) as {
    usage: { kinds: Array<{ kind: string; count: number }>; delete_eligibility: { eligible: boolean } };
  };
  const listed = body.usage.kinds.find((kind) => kind.kind === "site_activations")?.count;
  const del = await admin.request(`${API}/quotes/${quote}`, { method: "DELETE" }, env);
  const { error } = (await del.json()) as { error?: string };
  return `sites listed ${listed}, can be deleted ${body.usage.delete_eligibility.eligible}, DELETE ${del.status}${error ? ` "${error}"` : ""}`;
}

/** What the activation list says of each site. */
async function listed(env: Env, quote: string): Promise<string> {
  const read = await admin.request(`${API}/quotes/${quote}/activation`, {}, env);
  expect(read.status, await read.clone().text()).toBe(200);
  const { sites } = (await read.json()) as { sites: Array<{ site_id: string; activated: boolean; enabled: boolean; slug: string | null; preview_url: string }> };
  return sites.map((s) => `${s.site_id} activated ${s.activated}, on ${s.enabled}, address ${s.slug}, ${s.preview_url}`).join("; ");
}

const offRows = (sdb: SqliteDb, quoteId: number): number =>
  (sdb.prepare("SELECT COUNT(*) AS n FROM leadgen_site_quotes WHERE quote_id = ? AND enabled = 0").get(quoteId) as { n: number }).n;

describeDb("T327.1: delete after Draft", () => {
  it("1. never on: Draft, twice, leaves it deletable", async () => {
    const { sdb, env } = newHarness();
    const quote = await newFunnel(env);
    const pressed = `${await draft(env, quote.public_id)} and ${await draft(env, quote.public_id)}`;
    line("T327.1", "never on, Draft twice, then deleted",
      "Draft 200,200 and 200,200, off rows 2, sites listed 0, can be deleted true, DELETE 200",
      `Draft ${pressed}, off rows ${offRows(sdb, quote.id)}, ${await usageThenDelete(env, quote.public_id)}`);
  });

  it("2. once on, then off: still history", async () => {
    const { sdb, env } = newHarness();
    const quote = await newFunnel(env);
    // Seeded: the publish checks are not tested here. The switch-off is the real one.
    sdb.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('site-1', ?, 1)").run(quote.id);
    const pressed = await draft(env, quote.public_id);
    line("T327.2", "once on at one site, Draft, then deleted",
      `Draft 200,200, off rows 2, sites listed 1, can be deleted false, DELETE 409 "${HISTORY}"`,
      `Draft ${pressed}, off rows ${offRows(sdb, quote.id)}, ${await usageThenDelete(env, quote.public_id)}`);
  });

  it("3. an off row with an address of its own: still history", async () => {
    const { sdb, env } = newHarness();
    const quote = await newFunnel(env);
    sdb.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('site-1', ?, 0, 'own-address')").run(quote.id);
    const pressed = await draft(env, quote.public_id);
    line("T327.3", "off with an address of its own, Draft, then deleted",
      `Draft 200,200, off rows 2, sites listed 1, can be deleted false, DELETE 409 "${HISTORY}"`,
      `Draft ${pressed}, off rows ${offRows(sdb, quote.id)}, ${await usageThenDelete(env, quote.public_id)}`);
  });

  it("4. never on: after Draft the activation list says the same as before it", async () => {
    const { sdb, env } = newHarness();
    const quote = await newFunnel(env);
    const before = await listed(env, quote.public_id);
    expect(before.match(/activated false/g)).toHaveLength(2);
    const pressed = await draft(env, quote.public_id);
    line("T327.1-3", "never on, the activation list after Draft",
      `Draft 200,200, off rows 2, ${before}`,
      `Draft ${pressed}, off rows ${offRows(sdb, quote.id)}, ${await listed(env, quote.public_id)}`);
  });
});
