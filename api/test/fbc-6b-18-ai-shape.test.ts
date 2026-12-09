import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import {
  addSite, createDb, hasSqlite, installFakeAi, makeEnv, type FakeAi, type SqliteDb,
} from "./helpers/x06-ai-kit";

// A 7 × 3 PNG. Its intrinsic size differs from every size the generator accepts.
const png = "iVBORw0KGgoAAAANSUhEUgAAAAcAAAADCAIAAADQoYKSAAAAEUlEQVR4nGNwaJiAiRhIEAUAh28bkcNed10AAAAASUVORK5CYII=";
const site = "studio";
const description = "A portrait of the gardener beside the greenhouse";
const strayPrompt = "An unrelated picture of a ship";

function member(kind: "picture" | "pair", count: number, index: number) {
  const variant = kind === "picture" ? `picture ${index + 1}, same person and style` : (index === 0 ? "before" : "after");
  return { id: "garden", kind, description, count, index, variant };
}

describe.skipIf(!hasSqlite)("CMS AI picture shapes and matched sets", () => {
  let db: SqliteDb;
  let env: Env;
  let ai: FakeAi;
  let presetId: number;

  beforeEach(() => {
    db = createDb();
    addSite(db, site, "Garden Studio", "finance");
    env = makeEnv(db);
    presetId = Number(db.prepare(
      "INSERT INTO prompt_presets (slug, category, prompt_template) VALUES ('ink', 'image', ?)",
    ).run("Ink drawing for {{brand_name}}. View: {{variant}}.").lastInsertRowid);
    ai = installFakeAi(() => ({ status: 400 }));
    const fakeFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const response = await fakeFetch(input, init);
      return response.ok ? Response.json({ data: [{ b64_json: png }] }) : response;
    });
    vi.spyOn(env.MEDIA, "put");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    ai.restore();
    db.close();
  });

  function post(body: Record<string, unknown>) {
    return admin.request("/api/admin/ai/image", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ site_id: site, ...body }),
    }, env);
  }

  function effects() {
    return {
      writes: db.prepare("SELECT total_changes() AS writes").get(),
      requests: vi.mocked(globalThis.fetch).mock.calls.length,
      puts: vi.mocked(env.MEDIA.put).mock.calls.length,
    };
  }

  function sentSizes() {
    return vi.mocked(globalThis.fetch).mock.calls.map(([, init]) => JSON.parse(String(init?.body)).size);
  }

  it("preserves the legacy reply bytes, receipt JSON and media INSERT for the same unshaped single", async () => {
    // Captured at d0ccc34c with this UUID, this PNG and the real handler.
    const id = "00000000-0000-4000-8000-000000000018";
    vi.spyOn(crypto, "randomUUID").mockReturnValue(id);
    const legacyInsert = "INSERT INTO media (filename, storage_key, mime_type, size_bytes, alt_text, folder, site_id, ai_generation_id) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id";
    const prepare = env.DB.prepare.bind(env.DB);
    const statement = prepare(legacyInsert);
    const binds = vi.spyOn(statement, "bind");
    vi.spyOn(env.DB, "prepare").mockImplementation(sql => sql === legacyInsert ? statement : prepare(sql));
    const res = await post({ prompt: "  A studio portrait  ", size: "512x512", alt_text: " Studio portrait " });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(
      '{"ok":true,"model":"gpt-image-2","media_id":1,"storage_key":"ai/admin/studio/00000000-0000-4000-8000-000000000018.png","image_url":"/media/ai/admin/studio/00000000-0000-4000-8000-000000000018.png","ai_generation_id":"00000000-0000-4000-8000-000000000018"}',
    );
    expect(db.prepare("SELECT request_json, response_json, parsed_json FROM ai_generations").all()).toEqual([{
      request_json: '{"prompt":"A studio portrait","size":"512x512","preset_id":null}',
      response_json: '{"model":"gpt-image-2","size":"512x512"}',
      parsed_json: '{"media_id":1,"storage_key":"ai/admin/studio/00000000-0000-4000-8000-000000000018.png","mime":"image/png","size_bytes":74}',
    }]);
    expect(binds.mock.calls).toEqual([[
      "ai-admin-00000000-0000-4000-8000-000000000018.png",
      "ai/admin/studio/00000000-0000-4000-8000-000000000018.png",
      "image/png", 74, "Studio portrait", "ai/admin", "studio", id,
    ]]);
    expect(db.prepare("SELECT width, height FROM media").all()).toEqual([{ width: null, height: null }]);
  });

  it.each([
    ["square", "1024x1024"], ["4_3", "1536x1024"], ["16_9", "1536x1024"], ["tall_3_4", "1024x1536"],
  ])("sends the supported size for %s and measures the original picture", async (shape, size) => {
    const res = await post({ prompt: description, shape, size: "256x256" });
    expect(res.status).toBe(200);
    expect(sentSizes()).toEqual([size]);
    expect(await res.json()).toMatchObject({ media_id: 1, width: 7, height: 3, shape });
    expect(db.prepare("SELECT width, height, size_bytes FROM media").all()).toEqual([{ width: 7, height: 3, size_bytes: 74 }]);
    const receipt = db.prepare("SELECT request_json FROM ai_generations").get() as { request_json: string };
    expect(JSON.parse(receipt.request_json)).toMatchObject({ shape, size });
    expect(env.MEDIA.put).toHaveBeenCalledTimes(1);
  });

  it("rejects unknown shapes before generating or previewing", async () => {
    const before = effects();
    for (const shape of ["wide", "constructor", "", null, ["square"]]) {
      for (const input of [{ prompt: description }, { set: member("pair", 2, 0), preview: true }]) {
        const res = await post({ ...input, shape });
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: expect.any(String) });
      }
    }
    expect(effects()).toEqual(before);
  });

  it.each([["picture", 4], ["pair", 2]] as const)(
    "previews the %s set and saves one styled picture and receipt per member", async (kind, count) => {
      const before = effects();
      const common = { presetId, shape: "16_9", prompt: strayPrompt, variables: { variant: strayPrompt } };
      const preview = await post({ ...common, set: member(kind, count, 0), preview: true });
      expect(preview.status).toBe(200);
      expect(await preview.json()).toMatchObject({ preview: true, count, cost: { pictures: count }, quota: { used: 0 } });
      expect(effects()).toEqual(before);

      for (let index = 0; index < count; index++) {
        const set = member(kind, count, index);
        const res = await post({ ...common, set });
        expect(res.status).toBe(200);
        const reply = await res.json() as { ai_generation_id: string; media_id: number };
        expect(reply).toMatchObject({
          set: { id: set.id, index, variant: set.variant }, quota: { used: index + 1 },
          width: 7, height: 3, shape: "16_9",
        });
        const prompt = ai.imagePrompts[index]!;
        expect(prompt).toContain(description);
        expect(prompt).toContain(`Ink drawing for Garden Studio. View: ${set.variant}.`);
        expect(prompt).not.toContain(strayPrompt);
        if (kind === "pair") expect(prompt.toLowerCase()).toContain("same person, pose and light");
        const receipt = db.prepare("SELECT target_id, request_json, status FROM ai_generations WHERE id = ?")
          .get(reply.ai_generation_id) as { target_id: string; request_json: string; status: string };
        expect(receipt).toMatchObject({ target_id: set.id, status: "success" });
        expect(JSON.parse(receipt.request_json)).toMatchObject({
          shape: "16_9", prompt, set: { id: set.id, index, variant: set.variant, description, preset_id: presetId },
        });
        expect(db.prepare("SELECT ai_generation_id, width, height FROM media WHERE id = ?").get(reply.media_id))
          .toEqual({ ai_generation_id: reply.ai_generation_id, width: 7, height: 3 });
      }

      const completed = effects();
      expect((await post({ ...common, set: member(kind, count, count) })).status).toBe(400);
      if (kind === "pair") {
        expect((await post({ ...common, set: member("pair", 3, 2) })).status).toBe(400);
        expect((await post({ ...common, set: member("pair", 2, 0) })).status).toBe(409);
      }
      expect(effects()).toEqual(completed);
      expect(sentSizes()).toEqual(Array(count).fill("1536x1024"));
      expect(db.prepare("SELECT id FROM ai_generations").all()).toHaveLength(count);
      expect(db.prepare("SELECT id FROM media").all()).toHaveLength(count);
    },
  );

  it("enforces picture counts of 1–8, pair counts of 2 and the indexed variants before spend", async () => {
    const before = effects();
    for (const count of [1, 8]) {
      expect((await post({ preview: true, set: member("picture", count, count - 1) })).status).toBe(200);
    }
    for (const set of [
      member("picture", 0, 0), member("picture", 9, 0), member("pair", 1, 0), member("pair", 3, 0),
      { ...member("pair", 2, 0), variant: "after" }, { ...member("picture", 2, 1), variant: strayPrompt },
    ]) {
      for (const preview of [true, false]) expect((await post({ set, preview })).status).toBe(400);
    }
    expect(effects()).toEqual(before);
  });

  it("measures answer sets even when the operator did not select a shape", async () => {
    const set = { id: "age", kind: "answers", count: 3, index: 1, variant: "Adult", description };
    const res = await post({ set });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ width: 7, height: 3, shape: null });
    expect(db.prepare("SELECT width, height FROM media").all()).toEqual([{ width: 7, height: 3 }]);
    const receipt = db.prepare("SELECT request_json FROM ai_generations").get() as { request_json: string };
    expect(JSON.parse(receipt.request_json)).toMatchObject({ shape: null });
  });

  it("keeps the set's original description, preset, kind and count across calls", async () => {
    expect((await post({ set: member("picture", 2, 0), presetId })).status).toBe(200);
    const before = effects();
    const next = member("picture", 2, 1);
    for (const body of [
      { set: { ...next, description: "A different person" }, presetId }, { set: next },
      { set: member("pair", 2, 1), presetId }, { set: member("picture", 3, 2), presetId },
      { set: { ...next, kind: "answers", count: 9 }, presetId },
    ]) {
      expect((await post(body)).status).toBe(409);
    }
    expect(effects()).toEqual(before);
  });

  it("claims a pair member once under concurrent requests and allows an explicit redo", async () => {
    const set = member("pair", 2, 1);
    const concurrent = await Promise.all([post({ set }), post({ set })]);
    expect(concurrent.map(r => r.status).sort()).toEqual([200, 409]);
    const redo = await post({ set: { ...set, change: "Brighten the background" } });
    expect(redo.status).toBe(200);
    expect(ai.imagePrompts).toHaveLength(2);
    expect(ai.imagePrompts[1]).toContain("Brighten the background");
    expect(db.prepare("SELECT used FROM leadgen_persona_quota").all()).toEqual([{ used: 2 }]);
  });
});
