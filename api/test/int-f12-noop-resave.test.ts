// INT-F12: opening and saving without a change, on the read-only production
// snapshot's own records, writes nothing (owner: "saving without a change never
// changes a live page"; "The editor never writes a value you did not change").
// Found by the byte guard's open-and-save run on prod-snapshot-3 (INT-F10 r2).
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeSnapshotSeedFiles } from "../scripts/dyn-guard/seed-sql";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { withOpened } from "./helpers/rule-opened";

const SNAPSHOT = process.env.DYN_GUARD_SNAPSHOT
  ?? PROD_CONFIG_DIR;
const api = "/api/admin/leadgen";
type Row = Record<string, unknown>;

function dump(db: SqliteDb): string {
  const tables = (db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all() as Row[])
    .map(r => String(r.name));
  return JSON.stringify(tables.map(t => [t, db.prepare(`SELECT * FROM "${t}"`).all()
    .map(r => JSON.stringify(r)).sort()]));
}

async function ok(db: SqliteDb, method: string, path: string, body?: unknown) {
  const r = await call(db, method, api + path, await withOpened(env(db).DB, method, path, body));
  expect(r.status, method + " " + path + " " + JSON.stringify(r.json).slice(0, 400)).toBe(200);
  return r.json;
}

describe.skipIf(!hasSqlite || !existsSync(SNAPSHOT))("INT-F12 no-op re-save on snapshot-3 records", () => {
  let db: SqliteDb;
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "int-f12-"));
    db = createDb();
    for (const file of writeSnapshotSeedFiles(dir, SNAPSHOT)) (db["exec"] as (s: string) => void)(readFileSync(file, "utf8"));
  }, 120_000);
  afterAll(() => { db?.close(); rmSync(dir, { recursive: true, force: true }); });

  async function unchanged(save: () => Promise<unknown>) {
    const before = dump(db);
    await save();
    expect(dump(db) === before, "the no-op save changed stored rows").toBe(true);
  }

  it("a version settings save keeps 'default' and bumps nothing (variant 44, live quote 16)", async () => {
    const id = "lgn_01M9AHFZB8KW7CNE2BDYK8BNWT";
    // The board reads these from the quote structure; the stored row is the same state.
    const v = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE public_id = ?").get(id) as Row;
    expect(getFunnelDesign(String(v.funnel_design_id)).id).toBe("default-funnel");
    await unchanged(() => ok(db, "PUT", "/variants/" + id, {
      lander_enabled: v.lander_enabled === 1, lander_headline: v.lander_headline ?? "", lander_subheadline: v.lander_subheadline ?? "",
      lander_hero_media_url: v.lander_hero_media_url ?? "", funnel_design_id: getFunnelDesign(String(v.funnel_design_id)).id,
      auction_id: v.auction_id,
    }));
    const row = db.prepare("SELECT funnel_design_id FROM leadgen_funnel_variants WHERE public_id = ?").get(id) as Row;
    expect(row.funnel_design_id).toBe("default");
  });

  it("a funnel settings save writes nothing (funnel of live quote 16)", async () => {
    const id = "lgf_01M99DB8M0ZESNZDQ0RWRCEPP4";
    const f = await ok(db, "GET", "/funnels/" + id) as Row;
    await unchanged(() => ok(db, "PATCH", "/funnels/" + id, { meta_pixel_id: f.meta_pixel_id || null }));
  });

  it("a routing rule save writes nothing and purges nothing", async () => {
    const rid = "lgqr_01M9AH5EJFQJFGJKPH0H7CT6VF";
    const quote = db.prepare(`SELECT q.public_id FROM leadgen_quote_routing_rules r JOIN leadgen_quotes q ON q.id = r.quote_id
      WHERE r.public_id = ?`).get(rid) as Row;
    const { items } = await ok(db, "GET", "/quotes/" + quote.public_id + "/routing-rules") as { items: Row[] };
    const rule = items.find(r => r.public_id === rid)!;
    const funnels = db.prepare("SELECT id, public_id FROM leadgen_funnels").all() as Row[];
    const target = funnels.find(f => f.id === rule.target_funnel_id);
    await unchanged(() => ok(db, "PATCH", "/routing-rules/" + rid, {
      rule_name: rule.rule_name, priority: rule.priority, match_mode: rule.match_mode, conditions_json: rule.conditions_json,
      target_funnel_id: target?.public_id ?? null, feed_name: rule.feed_name || null, value_multiplier: rule.value_multiplier,
      redirect_pct: rule.redirect_pct, target_offer_id: rule.redirect_url ? null : rule.target_offer_id,
      redirect_url: rule.redirect_url || null, force_offer_id: rule.force_offer_id,
    }));
  });

  // The standing ruling keeps a blocked link's reply (409: quote 17 keyless Checkout;
  // quote 10 passes since #27); the re-save still writes nothing. Quote 16's
  // payment keys live in the KV vault this database-only seed does not load, so its
  // reply is not asserted here (the open-and-save run seeds KV and measures it).
  for (const [quote, site, status] of [["lgq_01M99DB8M0K7Y53H7NS2S9TE17", "st_9d91f95c66ed4df1", null],
    ["lgq_01KZX86X7XNC6FQQQN1N9376SD", "st_2f4ac7c710d04279", 200], ["lgq_01M86VC9JSTJPWQMR95840AQQX", "st_101536fc53f84665", 200],
    ["lgq_01M9AX1KXYHGXDQWSVBRFYKE31", "st_9d91f95c66ed4df1", 409],
    ["lgq_01KZK2R2SXDQN6R1KT2DMW3Z7J", "st_101536fc53f84665", 200]] as const) {
    it(`an activation re-save of a live link writes nothing (${quote} on ${site}, reply ${status})`, async () => {
      const { sites } = await ok(db, "GET", "/quotes/" + quote + "/activation") as { sites: Row[] };
      const link = sites.find(s => s.site_id === site)!;
      expect(link.activated).toBeTruthy();
      expect(link.enabled).toBe(true);
      await unchanged(async () => {
        const r = await call(db, "PUT", api + "/quotes/" + quote + "/activation/" + site, { enabled: link.enabled, slug: link.slug || null });
        if (status !== null) expect(r.status).toBe(status);
      });
    });
  }

  it("a real edit still writes exactly what changed", async () => {
    const id = "lgf_01M99DB8M0ZESNZDQ0RWRCEPP4";
    await ok(db, "PATCH", "/funnels/" + id, { funnel_name: "INT-F12 renamed" });
    expect((db.prepare("SELECT funnel_name FROM leadgen_funnels WHERE public_id = ?").get(id) as Row).funnel_name)
      .toBe("INT-F12 renamed");
    const vid = "lgn_01M9AHFZB8KW7CNE2BDYK8BNWT";
    // Only one design is registered, so the real edit is the headline; the alias stays.
    const cv = (db.prepare("SELECT content_version FROM leadgen_funnel_variants WHERE public_id = ?").get(vid) as Row).content_version;
    await ok(db, "PUT", "/variants/" + vid, { lander_headline: "INT-F12 headline", funnel_design_id: "default-funnel" });
    const after = db.prepare(`SELECT funnel_design_id, lander_headline, content_version FROM leadgen_funnel_variants
      WHERE public_id = ?`).get(vid) as Row;
    expect({ ...after }).toEqual({ funnel_design_id: "default", lander_headline: "INT-F12 headline", content_version: Number(cv) + 1 });
  });
});
