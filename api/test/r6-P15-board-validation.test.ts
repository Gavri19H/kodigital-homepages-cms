import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { SNAPSHOT_DIR, hasSnapshot, loadSellSnapshot, snapshotRows } from "./helpers/sell-snapshot";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { readFileSync } from "node:fs";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

describe.skipIf(!hasSnapshot || !hasSqlite)("P15 guarded board writes", () => {
  let db: SqliteDb, worker: ReturnType<typeof env>;
  const funnel = hasSnapshot ? snapshotRows("leadgen_funnels").find(f => f.id === 41)! : {};
  const variants = hasSnapshot ? snapshotRows("leadgen_funnel_variants").filter(f => f.funnel_id === 41) : [];
  const test = hasSnapshot ? snapshotRows("leadgen_funnel_ab_tests").find(t => t.funnel_id === 41)! : {};
  const path = "/api/admin/leadgen/dyn/r6-p15/funnels/" + funnel.public_id + "/ab";
  const patch = (target: string, body: unknown) => admin.request(target, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, worker);

  beforeAll(async () => {
    db = createDb(); loadSellSnapshot(db); worker = { ...env(db), CACHE: makeKvStub().kv };
    const cols = Object.keys(test);
    db.prepare(`INSERT INTO leadgen_funnel_ab_tests (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`).run(...Object.values(test));
    await worker.CACHE.put("lg-funnel-themes", readFileSync(SNAPSHOT_DIR + "/kv/lg-funnel-themes.json", "utf8"));
  });
  afterAll(() => db?.close());

  it.each([["quote_name", ""], ["activity", ""], ["verticals_json", []]] as const)("validates the quote's %s before saving", async (key, value) => {
    const read = () => db.prepare("SELECT * FROM leadgen_quotes WHERE id=?").get(funnel.quote_id) as Record<string, string>;
    const before = read();
    const previous = key === "verticals_json" ? JSON.parse(before[key]!) : before[key];
    const response = await patch("/api/admin/leadgen/dyn/r6-p15/quotes/" + before.public_id + "/header",
      { previous: { [key]: previous }, changes: { [key]: value } });
    expect(response.status).toBe(400);
    expect(read()).toEqual(before);
  });
  it("preserves raw verticals, status and the timestamp on an idempotent header retry and rejects other columns", async () => {
    const read = () => db.prepare("SELECT * FROM leadgen_quotes WHERE id=?").get(funnel.quote_id) as Record<string, string>;
    const row = read(), url = "/api/admin/leadgen/dyn/r6-p15/quotes/" + row.public_id + "/header";
    const values = JSON.parse(row.verticals_json!);
    const query = vi.spyOn(db, "prepare");
    try {
      expect((await patch(url, { previous: { verticals_json: ["old"] }, changes: { verticals_json: values } })).status).toBe(200);
      expect((await patch(url, { previous: { status: row.status }, changes: { status: "archived" } })).status).toBe(400);
      expect(query.mock.calls.filter(([sql]) => /UPDATE\s+leadgen_quotes/i.test(sql))).toEqual([]);
      expect(read()).toEqual(row);
    } finally { query.mockRestore(); }
  });
  it.each([["kind", "random"], ["theme_id", "thm_does_not_exist"], ["frame_template_id", -1], ["quote_name", "other"]])(
    "rejects an invalid %s before mutating the selected or another arm", async (key, value) => {
      const rows = () => db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=41 ORDER BY id").all();
      const before = rows();
      const response = await patch(path, { test: test.public_id, arm: variants[1]!.public_id,
        previous: { [key]: null }, changes: { [key]: value } });
      expect(response.status).toBe(400);
      expect(rows()).toEqual(before);
    });
  it("refuses an editor whose version B belongs to a different arm", async () => {
    const response = await patch(path, { test: test.public_id, arm: variants[0]!.public_id, previous: { kind: null }, changes: { kind: "theme" } });
    expect(response.status).toBe(409);
  });

  it("only writes a lander URL for a real media library image", async () => {
    const target = "/api/admin/leadgen/dyn/r6-p15/variants/" + variants[0]!.public_id + "/lander";
    const before = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE id=?").get(variants[0]!.id);
    expect((await patch(target, { previous: null, lander_hero_media_url: "/media/not-in-library" })).status).toBe(400);
    expect(db.prepare("SELECT * FROM leadgen_funnel_variants WHERE id=?").get(variants[0]!.id)).toEqual(before);
    db.prepare("INSERT INTO media(filename,storage_key,mime_type) VALUES(?,?,?)").run("walk.webp", "walk.webp", "image/webp");
    expect((await patch(target, { previous: null, lander_hero_media_url: "/media/walk.webp" })).status).toBe(200);
    const after = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE id=?").get(variants[0]!.id) as Record<string, unknown>;
    expect(after).toEqual({ ...before as object, content_version: Number(variants[0]!.content_version) + 1, lander_hero_media_url: "/media/walk.webp" });
    expect((await patch(target, { previous: null, lander_hero_media_url: null })).status).toBe(409);
  });
});
