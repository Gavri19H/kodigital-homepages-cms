import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import {
  addSite,
  createDb,
  hasSqlite,
  installFakeAi,
  makeEnv,
  type FakeAi,
  type SqliteDb,
} from "./helpers/x06-ai-kit";

const siteId = "site-a";
const period = "202606";

describe.skipIf(!hasSqlite)("POST /api/admin/ai/image cost estimate", () => {
  let db: SqliteDb;
  let env: Env;
  let ai: FakeAi;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-06-30T23:59:59Z") });
    db = createDb();
    addSite(db, siteId, "Site A", "finance");
    env = makeEnv(db);
    ai = installFakeAi(() => ({ status: 400 }));
    vi.spyOn(globalThis, "fetch");
    vi.spyOn(env.MEDIA, "put");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    ai.restore();
    vi.useRealTimers();
    db.close();
  });

  function seedQuota(site: string, month: string, used: number) {
    db.prepare("INSERT INTO leadgen_persona_quota (site_id, period_ym, used) VALUES (?, ?, ?)")
      .run(site, month, used);
  }

  function snapshot() {
    return {
      receipts: db.prepare("SELECT id, site_id, status FROM ai_generations").all(),
      media: db.prepare("SELECT id, site_id, ai_generation_id, storage_key FROM media").all(),
      quota: db.prepare("SELECT * FROM leadgen_persona_quota ORDER BY site_id, period_ym").all(),
      // Also catch a slot claimed and refunded within one request.
      writes: db.prepare("SELECT total_changes() AS n").get(),
      fetches: vi.mocked(globalThis.fetch).mock.calls.length,
      puts: vi.mocked(env.MEDIA.put).mock.calls.length,
    };
  }

  function post(body: unknown) {
    return admin.request("/api/admin/ai/image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }, env);
  }

  async function postReadOnly(body: unknown) {
    const before = snapshot();
    const response = await post(body);
    expect(snapshot()).toEqual(before);
    return response;
  }

  it("estimates 12 pictures using only the selected site's current UTC month", async () => {
    addSite(db, "site-b", "Site B", "finance");
    seedQuota("site-b", period, 47);
    seedQuota(siteId, "202605", 35);
    seedQuota(siteId, period, 12);
    const res = await postReadOnly({ estimate: true, site_id: siteId, count: 12 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      estimate: { pictures: 12, quota: { used: 12, limit: 50, left: 38, period } },
    });
  });

  it("defaults to one picture and explains the missing site even with a generation prompt", async () => {
    seedQuota(siteId, period, 12);
    const res = await postReadOnly({ estimate: true, prompt: "A lighthouse" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      estimate: { pictures: 1, quota: null, quota_note: "Choose a site to see its monthly AI quota." },
    });
  });

  it("reads a configured limit and leaves an unused month's quota row absent", async () => {
    Object.assign(env, { LEADGEN_PERSONA_MONTHLY_QUOTA: "7" });
    seedQuota(siteId, "202605", 4);
    const res = await postReadOnly({ estimate: true, site_id: siteId, count: 1 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      estimate: { pictures: 1, quota: { used: 0, limit: 7, left: 7, period } },
    });
  });

  it("reports zero left when a site's limit has been lowered below its usage", async () => {
    Object.assign(env, { LEADGEN_PERSONA_MONTHLY_QUOTA: "10" });
    seedQuota(siteId, period, 12);
    const res = await postReadOnly({ estimate: true, site_id: siteId, count: 3 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      estimate: { pictures: 3, quota: { used: 12, limit: 10, left: 0, period } },
    });
  });

  it("rejects counts outside the integer range before generating", async () => {
    for (const count of [0, 13, 1.5, "2", null]) {
      const res = await postReadOnly({ estimate: true, prompt: "A lighthouse", count });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "count must be an integer from 1 to 12" });
    }
  });

  it("requires the API key before checking a prompt or an estimate count", async () => {
    delete env.OPENAI_API_KEY;
    for (const body of [{}, { estimate: true, site_id: siteId, count: 0 }]) {
      const res = await postReadOnly(body);
      expect(res.status).toBe(501);
      expect(await res.json()).toEqual({ error: "OPENAI_API_KEY is not configured" });
    }
  });

  it("still requires a generation prompt without an estimate", async () => {
    const res = await postReadOnly({ site_id: siteId });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "prompt is required" });
  });

  it.each([undefined, siteId])("creates one image with the original reply for site_id %s", async (site) => {
    seedQuota(siteId, period, 12);
    const before = snapshot();
    expect(before).toMatchObject({ receipts: [], media: [], fetches: 0, puts: 0 });
    const res = await post({ prompt: "A lighthouse", site_id: site });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ai_generation_id: string; media_id: number; storage_key: string };
    expect(body).toEqual({
      ok: true,
      model: "gpt-image-2",
      media_id: expect.any(Number),
      ai_generation_id: expect.any(String),
      storage_key: `ai/admin/${site ?? "shared"}/${body.ai_generation_id}.png`,
      image_url: `/media/${body.storage_key}`,
    });
    expect(ai.imagePrompts).toEqual(["A lighthouse"]);
    expect(snapshot()).toMatchObject({
      receipts: [{ id: body.ai_generation_id, site_id: site ?? null, status: "success" }],
      media: [{
        id: body.media_id,
        site_id: site ?? null,
        ai_generation_id: body.ai_generation_id,
        storage_key: body.storage_key,
      }],
      quota: before.quota,
      fetches: 1,
      puts: 1,
    });
  });
});
