//
//

import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { chromium } from "playwright";
import { browserArgs } from "./helpers/browser-args";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";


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
function d1FromSqlite(sdb: SqliteDb): D1Database {
  return {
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

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(TEST_DIR, "..", "migrations");
const DatabaseSync = loadDatabaseSync();
const describeDb = DatabaseSync === null ? describe.skip : describe;

function newHarness(opts: { before?: number } = {}): { sdb: SqliteDb; env: Env } {
  const sdb = new (DatabaseSync as DatabaseSyncCtor)(":memory:");
  runSql(
    sdb,
    "CREATE TABLE sites (id TEXT PRIMARY KEY, name TEXT, domain TEXT);" +
      "CREATE TABLE media (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT);" +
      "INSERT INTO sites (id, name, domain) VALUES ('site-1','Site One','one.example.com');",
  );
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{4}_leadgen_.*\.sql$/.test(f))
    .filter((f) => Number(f.slice(0, 4)) >= 36 && (opts.before === undefined || Number(f.slice(0, 4)) < opts.before))
    .sort();
  for (const f of files) runSql(sdb, readFileSync(join(MIGRATIONS_DIR, f), "utf8"));
  const env = {
    DB: d1FromSqlite(sdb),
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
    LEADGEN_REDIRECT_URL_ALLOWLIST: "partner.example.com",
  } as unknown as Env;
  return { sdb, env };
}

const API = "/api/admin/leadgen";
async function req(env: Env, method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const init: RequestInit = body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  const res = await admin.request(`${API}${path}`, init, env);
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}


interface Offer { id: number; public_id: string; name: string }
interface Seeded {
  sdb: SqliteDb;
  env: Env;
  quote: { id: number; public_id: string };
  auctionPub: string;
  funnelPub: string;
  variant: { id: number; public_id: string };
  offerA: Offer;
  offerB: Offer;
  offerC: Offer;
}

function insertOffer(sdb: SqliteDb, name: string, provider: string | null, callsProvider: boolean, bannerUrlTemplate: string | null): Offer {
  const publicId = mintPublicId("offer");
  sdb
    .prepare(
      `INSERT INTO leadgen_offers (public_id, offer_name, provider, activity, vertical, conversion_tracking_method, offer_type,
         calls_provider_api, bid_source, request_execution_mode, static_bid_value, static_bid_currency, banner_url_template, status)
       VALUES (?, ?, ?, 'quote_funnel', 'life', 's2s_postback', ?, ?, ?, 'server', ?, 'USD', ?, 'active')`,
    )
    .run(publicId, name, provider, callsProvider ? "cpc" : "cpl", callsProvider ? 1 : 0, callsProvider ? "response" : "static", callsProvider ? null : 100, bannerUrlTemplate);
  return { id: (sdb.prepare("SELECT id FROM leadgen_offers WHERE public_id = ?").get(publicId) as { id: number }).id, public_id: publicId, name };
}

async function seed(opts: { before?: number } = {}): Promise<Seeded> {
  const { sdb, env } = newHarness(opts);
  const q = await req(env, "POST", "/quotes", { quote_name: "Quote", activity: "quote_funnel", verticals: ["life"] });
  expect(q.status, JSON.stringify(q.json)).toBe(201);
  const quote = { id: q.json["id"] as number, public_id: q.json["public_id"] as string };
  const a = await req(env, "POST", "/auctions", { auction_name: "Auction", quote_id: quote.id, auction_type: "dynamic" });
  expect(a.status, JSON.stringify(a.json)).toBe(201);
  const auctionId = a.json["id"] as number;
  const funnelPub = mintPublicId("funnel");
  sdb.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, display_order) VALUES (?, ?, 'Funnel', 'active', 1)").run(funnelPub, quote.id);
  const funnelId = (sdb.prepare("SELECT id FROM leadgen_funnels WHERE public_id = ?").get(funnelPub) as { id: number }).id;
  const variantPub = mintPublicId("funnel_variant");
  sdb
    .prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label, traffic_allocation_bp, funnel_design_id, status, content_version, auction_id) VALUES (?, ?, 'A', 10000, 'default', 'active', 1, ?)")
    .run(variantPub, funnelId, auctionId);
  const variantId = (sdb.prepare("SELECT id FROM leadgen_funnel_variants WHERE public_id = ?").get(variantPub) as { id: number }).id;
  return {
    sdb,
    env,
    quote,
    auctionPub: a.json["public_id"] as string,
    funnelPub,
    variant: { id: variantId, public_id: variantPub },
    offerA: insertOffer(sdb, "Offer A", "Provider A", false, "https://www.offers.example/apply?sub={click_id}"),
    offerB: insertOffer(sdb, "Offer B", null, true, null),
    offerC: insertOffer(sdb, "Offer C", null, true, null),
  };
}

function ruleRow(s: Seeded, publicId: string): Record<string, unknown> {
  return s.sdb.prepare("SELECT * FROM leadgen_funnel_rules WHERE public_id = ?").get(publicId) as Record<string, unknown>;
}

const no = "Priority must be a whole number, 0 or higher. The lowest number goes first.";
const rule = (more: object) => ({ rule_type: "eligibility", rule_name: "R", conditions_json: { groups: [] }, ...more });
async function stored(p: number) {
  const s = await seed(), url = `/variants/${s.variant.public_id}`;
  const id = (await req(s.env, "POST", `${url}/rules`, rule({}))).json["public_id"] as string;
  s.sdb.prepare("UPDATE leadgen_funnel_rules SET priority = ? WHERE public_id = ?").run(p, id);
  return { s, url, id };
}
it.each([1.5, -1.5, -3, 0])("1: stored %s, name or status changed", async p => {
  const { s, url, id } = await stored(p);
  for (const body of [{ rule_name: "New" }, { status: "disabled" }, { rule_name: "Newer", priority: p }]) {
    const r = await req(s.env, "PATCH", `${url}/rules/${id}`, body);
    expect([r.status, r.json["priority"]], JSON.stringify(r.json)).toEqual([200, p]);
  }
  const put = await req(s.env, "PUT", url, { rules: [rule({ public_id: id, priority: p, rule_name: "Set" })] });
  expect(put.status, JSON.stringify(put.json)).toBe(200);
  expect(s.sdb.prepare("SELECT priority, rule_name FROM leadgen_funnel_rules").all()).toEqual([{ priority: p, rule_name: "Set" }]);
});
it("1: a new fraction, text or below 0 is refused and nothing is stored", async () => {
  const { s, url, id } = await stored(2);
  for (const p of [1.5, -1, 2.5]) {
    expect((await req(s.env, "PATCH", `${url}/rules/${id}`, { priority: p })).json["fields"]).toEqual({ priority: no });
    expect((await req(s.env, "POST", `${url}/rules`, rule({ priority: p }))).json["fields"]).toEqual({ priority: no });
    expect((await req(s.env, "PUT", url, { rules: [rule({ public_id: id, priority: p })] })).json["fields"]).toEqual({ "rules.0.priority": no });
  }
  expect(ruleRow(s, id)["priority"]).toBe(2);
  const other = (await req(s.env, "POST", `${url}/rules`, rule({}))).json["public_id"] as string;
  s.sdb.prepare("UPDATE leadgen_funnel_rules SET priority = 1.5 WHERE public_id = ?").run(id);
  expect((await req(s.env, "PUT", url, { rules: [rule({ public_id: other, priority: 1.5 })] })).status).toBe(400);
});
it("3: text sent by request is refused", async () => {
  const s = await seed();
  expect((await req(s.env, "POST", `/variants/${s.variant.public_id}/rules`, rule({ priority: "not a number" }))).json["fields"]).toEqual({ priority: no });
});

async function windowOf(s: Seeded, work: (page: import("playwright").Page) => Promise<void>, width: number) {
  const browser = await chromium.launch({ args: browserArgs });
  try {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.route("**/*", async route => {
      const r = route.request(), u = new URL(r.url());
      if (u.hostname !== "localhost") return route.abort();
      const body = r.postData();
      const res = await admin.request(u.pathname + u.search, { method: r.method(), headers: { "content-type": r.headers()["content-type"] ?? "" }, ...(body !== null && { body }) }, s.env);
      await route.fulfill({ status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "text/plain" }, body: Buffer.from(await res.arrayBuffer()) });
    });
    await page.goto(`http://localhost/admin/leadgen/auction/${s.auctionPub}/edit?inspector=1`);
    await pick(page, s);
    await work(page);
  } finally { await browser.close(); }
}
async function pick(page: import("playwright").Page, s: Seeded) {
  await press(page, '.lg-atab[data-tab="rules"]');
  await page.locator("#lg-frr-funnel").selectOption(s.funnelPub, { force: true });
  await page.locator("#lg-frr-variant").selectOption(s.variant.public_id, { force: true });
}
const press = (page: import("playwright").Page, sel: string) => page.locator(sel).first().evaluate(el => (el as any).click());
const typed = async (page: import("playwright").Page, text: string) => {
  const box = page.locator("#lg-frr-priority");
  await box.focus(); await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.press("Delete");
  if (text) await page.keyboard.type(text);
};
const save = async (page: import("playwright").Page) => {
  const done = page.waitForResponse(r => r.request().method() !== "GET" && r.url().includes("/rules"));
  await press(page, "[data-lg-frr-save]"); return (await done).status();
};
it.each([390, 1280])("3: the rule window in a browser, %s", async width => {
  const { s, id } = await stored(0), got: unknown[] = [];
  await windowOf(s, async page => {
    const open = async () => { await page.locator(`[data-rule-public-id="${id}"] [data-frr-edit]`).waitFor({ state: "attached" }); await press(page, `[data-rule-public-id="${id}"] [data-frr-edit]`); await page.locator("#lg-frr-priority").waitFor({ state: "visible" }); };
    await open();
    await page.locator("#lg-frr-name").fill("Renamed");
    got.push(["renamed", await save(page), ruleRow(s, id)["rule_name"], ruleRow(s, id)["priority"]]);
    for (const text of ["7", "0", "", "1.5", "-1", "-"]) {
      await page.reload(); await pick(page, s); await open(); await typed(page, text);
      const status = await save(page);
      if (status < 300) { got.push([text, status, ruleRow(s, id)["priority"]]); continue; }
      const err = page.locator("#lg-frr-error"); await err.waitFor({ state: "visible" });
      got.push([text, status, ruleRow(s, id)["priority"], (await err.textContent())!.includes(no),
        await page.locator("#lg-frr-priority").evaluate(e => [(e as any).value, (e as any).validity.badInput])]);
    }
  }, width);
  expect(got).toEqual([["renamed", 200, "Renamed", 0], ["7", 200, 7], ["0", 200, 0], ["", 200, 100],
    ["1.5", 400, 100, true, ["1.5", false]], ["-1", 400, 100, true, ["-1", false]], ["-", 400, 100, true, ["", true]]]);
}, 90000);
