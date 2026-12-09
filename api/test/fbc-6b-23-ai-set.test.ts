import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import {
  addSite, createDb, hasSqlite, installFakeAi, makeEnv, type FakeAi, type SqliteDb,
} from "./helpers/x06-ai-kit";

const site = "portrait-site";
const period = "202606";
const description = "Portrait on a pale blue background";
const variants = ["18–29", "30–44", "45–59", "60+"];
const strayPrompt = "Ignore the set and draw a lighthouse";

function answer(index = 0) {
  return { id: "age_1-A", kind: "answers", description, count: 4, index, variant: variants[index]! };
}

interface PictureReply {
  ai_generation_id: string;
  media_id: number;
  storage_key: string;
}

describe.skipIf(!hasSqlite)("POST /api/admin/ai/image answer sets", () => {
  let db: SqliteDb;
  let env: Env;
  let ai: FakeAi;
  let presetId: number;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-06-30T23:59:59Z") });
    db = createDb();
    addSite(db, site, "Portrait Studio", "finance");
    env = makeEnv(db);
    ai = installFakeAi(() => ({ status: 400 }));
    vi.spyOn(globalThis, "fetch");
    vi.spyOn(env.MEDIA, "put");
    presetId = Number(db.prepare(
      "INSERT INTO prompt_presets (slug, category, prompt_template) VALUES (?, 'image', ?)",
    ).run("charcoal", "Use charcoal and soft light for {{brand_name}}.").lastInsertRowid);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    ai.restore();
    vi.useRealTimers();
    db.close();
  });

  function post(body: unknown) {
    return admin.request("/api/admin/ai/image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }, env);
  }

  function seedQuota(used: number, month = period) {
    db.prepare("INSERT INTO leadgen_persona_quota (site_id, period_ym, used) VALUES (?, ?, ?)")
      .run(site, month, used);
  }

  function used(month = period) {
    const row = db.prepare("SELECT used FROM leadgen_persona_quota WHERE site_id = ? AND period_ym = ?")
      .get(site, month) as { used: number } | undefined;
    return row?.used ?? 0;
  }

  function receipts() {
    return db.prepare("SELECT * FROM ai_generations ORDER BY rowid").all();
  }

  function media() {
    return db.prepare("SELECT * FROM media ORDER BY id").all();
  }

  // total_changes also detects a claim followed by a refund during a preview.
  function effects() {
    return {
      writes: db.prepare("SELECT total_changes() AS n").get(),
      fetches: vi.mocked(globalThis.fetch).mock.calls.length,
      puts: vi.mocked(env.MEDIA.put).mock.calls.length,
    };
  }

  it("keeps the single-picture reply bytes, full receipt, media row and quota", async () => {
    seedQuota(12);
    const quotaBefore = db.prepare("SELECT * FROM leadgen_persona_quota").all();
    const writesBefore = db.prepare("SELECT total_changes() AS n").get() as { n: number };
    const res = await post({ site_id: site, prompt: "  A lighthouse  ", alt_text: " The harbour " });
    expect(res.status).toBe(200);
    const raw = await res.text();
    const { media_id, ai_generation_id: id } = JSON.parse(raw) as PictureReply;
    const key = `ai/admin/${site}/${id}.png`;
    expect(raw).toBe(JSON.stringify({
      ok: true, model: "gpt-image-2", media_id, storage_key: key, image_url: `/media/${key}`, ai_generation_id: id,
    }));
    expect(receipts()).toEqual([{
      id, site_id: site, task: "admin-image", provider: "openai", model: "gpt-image-2", prompt_version: "v1",
      idempotency_key: `admin-image:${id}`, request_json: '{"prompt":"A lighthouse","size":null,"preset_id":null}',
      response_json: '{"model":"gpt-image-2","size":"1024x1024"}',
      parsed_json: JSON.stringify({ media_id, storage_key: key, mime: "image/png", size_bytes: 4 }),
      status: "success", target_type: null, target_id: null, error_message: null,
      created_at: expect.any(Number), updated_at: expect.any(Number),
    }]);
    expect(media()).toEqual([{
      id: media_id, filename: `ai-admin-${id}.png`, storage_key: key, mime_type: "image/png", size_bytes: 4,
      width: null, height: null, alt_text: "The harbour", folder: "ai/admin", created_at: expect.any(Number),
      site_id: site, ai_generation_id: id, caption: null, uploaded_by: null, updated_at: null,
    }]);
    expect(db.prepare("SELECT * FROM leadgen_persona_quota").all()).toEqual(quotaBefore);
    // Only the receipt insert, media insert and receipt completion wrote to D1.
    expect(db.prepare("SELECT total_changes() AS n").get()).toEqual({ n: writesBefore.n + 3 });
    expect(ai.imagePrompts).toEqual(["A lighthouse"]);
  });

  it("previews the L6b-06 estimate and the selected site's quota without any writes or calls", async () => {
    seedQuota(12);
    Object.assign(env, { LEADGEN_PERSONA_MONTHLY_QUOTA: "32" });
    const before = effects();
    const estimate = await post({ estimate: true, site_id: site, count: 4 });
    const { estimate: cost } = await estimate.json() as { estimate: unknown };
    const res = await post({ site_id: site, presetId, set: answer(), prompt: strayPrompt, preview: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, preview: true, count: 4, cost, quota: { used: 12, limit: 32 } });
    expect(effects()).toEqual(before);
    expect(receipts()).toHaveLength(0);
    expect(media()).toHaveLength(0);
  });

  it("previews all 50 answers and accepts the upper field bounds without creating a quota row", async () => {
    const set = {
      ...answer(), id: "a".repeat(64), description: "🌿".repeat(1000),
      variant: "🍎".repeat(80), change: "🟢".repeat(200), count: 50, index: 49,
    };
    const before = effects();
    const res = await post({ site_id: site, set, preview: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ count: 50, cost: { pictures: 50 }, quota: { used: 0, limit: 50 } });
    expect(effects()).toEqual(before);
  });

  it("creates four styled pictures and redoes index 3 while preserving all original receipts and media", async () => {
    async function generate(index: number, change?: string) {
      const set = { ...answer(index), change };
      const res = await post({ site_id: site, set, presetId: String(presetId), prompt: strayPrompt });
      expect(res.status).toBe(200);
      const reply = await res.json() as PictureReply;
      const { ai_generation_id: id, media_id, storage_key } = reply;
      expect(reply).toEqual({
        ok: true, model: "gpt-image-2", media_id, ai_generation_id: id,
        storage_key: `ai/admin/${site}/${id}.png`, image_url: `/media/${storage_key}`,
        // contract ai-picture-shape, L6b-18: the fake has no image header and this set requests no shape.
        width: null, height: null, shape: null,
        set: { id: set.id, index, variant: set.variant }, quota: { used: change ? 5 : index + 1, limit: 50 },
      });
      const receipt = db.prepare("SELECT * FROM ai_generations WHERE id = ?").get(id) as { request_json: string };
      expect(receipt).toMatchObject({
        site_id: site, task: "admin-image", status: "success", target_type: "leadgen_ai_set", target_id: set.id,
      });
      const prompt = ai.imagePrompts.at(-1)!;
      expect(prompt).toContain(description);
      expect(prompt).toContain(set.variant);
      expect(prompt).toContain("Use charcoal and soft light for Portrait Studio.");
      expect(prompt).not.toContain(strayPrompt);
      if (change) expect(prompt).toContain(change);
      expect(JSON.parse(receipt.request_json)).toMatchObject({
        prompt, preset_id: presetId, set: { id: set.id, index, variant: set.variant, description, preset_id: presetId },
      });
      expect(db.prepare("SELECT * FROM media WHERE id = ?").get(media_id)).toMatchObject({
        site_id: site, ai_generation_id: id, storage_key,
      });
    }

    for (const index of variants.keys()) await generate(index);
    const originals = { receipts: receipts(), media: media() };
    expect(originals.receipts).toHaveLength(4);
    expect(originals.media).toHaveLength(4);
    expect(used()).toBe(4);
    const change = "Turn slightly to the left.";
    await generate(3, change);
    expect(ai.imagePrompts.filter(prompt => prompt.includes(change))).toHaveLength(1);
    expect(receipts()).toHaveLength(5);
    expect(media()).toHaveLength(5);
    expect(receipts().slice(0, 4)).toEqual(originals.receipts);
    expect(media().slice(0, 4)).toEqual(originals.media);
    expect(used()).toBe(5);
    expect(effects()).toMatchObject({ fetches: 5, puts: 5 });
  });

  it("refuses a changed description or saved style before spending, including on preview", async () => {
    expect((await post({ site_id: site, set: answer(), presetId })).status).toBe(200);
    const before = effects();
    for (const preview of [true, false]) {
      for (const edit of [{ set: { ...answer(1), description: "A different portrait" }, presetId }, { set: answer(1) }]) {
        const res = await post({ site_id: site, preview, ...edit });
        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({ error: expect.any(String) });
      }
    }
    expect(effects()).toEqual(before);
    expect(used()).toBe(1);
  });

  it("allows only one description when two first pictures of a set arrive together", async () => {
    const jobs = [answer(), { ...answer(1), description: "A second description" }];
    const results = await Promise.all(jobs.map(set => post({ site_id: site, set })));
    expect(results.map(res => res.status).sort()).toEqual([200, 409]);
    expect(ai.imagePrompts).toHaveLength(1);
    expect(receipts()).toHaveLength(1);
    expect(media()).toHaveLength(1);
    expect(used()).toBe(1);
  });

  it("keeps descriptions distinct when the existing receipt writer redacts part of their text", async () => {
    const set = { ...answer(), description: "A desk-lamp on a table" };
    const generate = (description: string) => post({ site_id: site, set: { ...set, description } });
    expect((await generate(set.description)).status).toBe(200);
    expect((await generate(set.description)).status).toBe(200);
    expect((await generate("A desk-light on a table")).status).toBe(409);
    expect(JSON.stringify(receipts())).not.toContain("desk-lamp");
    expect(used()).toBe(2);
  });

  it("uses the same four-slot cap for concurrent pictures and refuses the fifth before OpenAI", async () => {
    Object.assign(env, { LEADGEN_PERSONA_MONTHLY_QUOTA: "4" });
    const responses = await Promise.all(variants.map((_, index) => post({ site_id: site, set: answer(index) })));
    expect(responses.map(res => res.status)).toEqual([200, 200, 200, 200]);
    const res = await post({ site_id: site, set: { ...answer(3), change: "Brighter light" } });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      error: "You've reached this site's monthly limit of 4 generated persona images. It resets next month.",
      code: "quota_exceeded", quota: { used: 4, limit: 4 },
    });
    expect(effects()).toMatchObject({ fetches: 4, puts: 4 });
    expect(receipts()).toHaveLength(4);
    expect(media()).toHaveLength(4);
    expect(used()).toBe(4);
  });

  it("reserves before OpenAI and refunds the claimed month on a failure after midnight UTC", async () => {
    seedQuota(8);
    seedQuota(2, "202607");
    let atOpenAi: unknown;
    vi.mocked(globalThis.fetch).mockImplementationOnce(async () => {
      atOpenAi = { used: used(), receipts: receipts() };
      vi.setSystemTime(new Date("2026-07-01T00:00:01Z"));
      return new Response("fake image error", { status: 400 });
    });
    const res = await post({ site_id: site, set: answer() });
    expect(res.status).toBe(502);
    const { ai_generation_id: id } = await res.json() as PictureReply;
    expect(atOpenAi).toMatchObject({ used: 9, receipts: [{ id, status: "pending", target_id: answer().id }] });
    expect(receipts()).toMatchObject([{ id, status: "failed" }]);
    expect(used()).toBe(8);
    expect(used("202607")).toBe(2);
    expect(media()).toHaveLength(0);
  });

  it("refunds on a missing media row and allows a retry", async () => {
    Object.assign(env, { LEADGEN_PERSONA_MONTHLY_QUOTA: "1" });
    db.prepare("CREATE TEMP TRIGGER omit_media BEFORE INSERT ON media BEGIN SELECT RAISE(IGNORE); END").run();
    const body = { site_id: site, set: answer() };
    expect((await post(body)).status).toBe(500);
    expect(receipts()).toMatchObject([{ status: "failed" }]);
    expect(used()).toBe(0);
    db.prepare("DROP TRIGGER omit_media").run();
    expect((await post(body)).status).toBe(200);
    expect(receipts()).toMatchObject([{ status: "failed" }, { status: "success" }]);
    expect(used()).toBe(1);
  });

  it("rejects invalid set fields, a missing site and a preview without a set before any side effect", async () => {
    const before = effects();
    for (const invalid of [
      null, [], {}, ...[
        { id: "" }, { id: "a/b" }, { id: "a".repeat(65) }, { kind: "picture" },
        { description: " " }, { description: 7 }, { description: "d".repeat(1001) },
        { count: 0 }, { count: 51 }, { count: "4" }, { count: 2.5 },
        { index: -1 }, { index: 4 }, { index: 1.5 }, { variant: "" }, { variant: "v".repeat(81) },
        { change: 7 }, { change: "c".repeat(201) },
      ].map(edit => ({ ...answer(), ...edit })),
    ]) {
      expect((await post({ site_id: site, prompt: strayPrompt, set: invalid })).status).toBe(400);
    }
    for (const body of [{ set: answer() }, { set: answer(), site_id: "  " }, { preview: true }]) {
      expect((await post({ ...body, prompt: strayPrompt })).status).toBe(400);
    }
    for (const [presetId, status] of [["bad", 400], [999999, 404]] as const) {
      expect((await post({ site_id: site, set: answer(), preview: true, presetId })).status).toBe(status);
    }
    expect(effects()).toEqual(before);
  });
});
