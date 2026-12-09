import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { addSite, createDb, hasSqlite, makeEnv, type SqliteDb } from "./helpers/x06-ai-kit";

const site = "studio";
const model = "gpt-image-2";
const imagesUrl = "https://api.openai.com/v1/images/generations";
// A 2 × 1 RGBA PNG with one opaque pixel and one transparent pixel.
const png = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAD0lEQVR4nGNYEKXxnwEIAA1qAiI9s7MMAAAAAElFTkSuQmCC";
const pngBytes = Uint8Array.from(Buffer.from(png, "base64")).buffer;
const answer = { id: "portraits", kind: "answers", description: "A studio portrait", count: 2, index: 0, variant: "Adult" };

describe.skipIf(!hasSqlite)("Background on CMS AI picture sets", () => {
  let db: SqliteDb;
  let env: Env;
  const provider = vi.fn<typeof fetch>();

  beforeEach(() => {
    provider.mockReset().mockImplementation(async () => Response.json({ data: [{ b64_json: png }] }));
    vi.stubGlobal("fetch", provider);
    db = createDb();
    addSite(db, site, "Portrait Studio", "finance");
    env = makeEnv(db);
    vi.spyOn(env.MEDIA, "put");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    db.close();
  });

  function post(fields: Record<string, unknown>) {
    return admin.request("/api/admin/ai/image", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ site_id: site, ...fields }),
    }, env);
  }

  it.each([["answers", "Adult"], ["picture", "picture 1, same person and style"], ["pair", "before"]])(
    "requests transparency for a styled %s member and saves the returned PNG bytes", async (kind, variant) => {
      const presetId = Number(db.prepare(
        "INSERT INTO prompt_presets (slug, category, prompt_template) VALUES ('ink', 'image', 'Use ink for {{brand_name}}.')",
      ).run().lastInsertRowid);
      const res = await post({ set: { ...answer, kind, variant }, presetId, shape: "tall_3_4", background: "remove" });
      expect(res.status).toBe(200);
      const reply = await res.json() as { ai_generation_id: string; media_id: number; storage_key: string };
      const row = db.prepare("SELECT request_json FROM ai_generations WHERE id = ? AND status = 'success'")
        .get(reply.ai_generation_id) as { request_json: string };
      const receipt = JSON.parse(row.request_json);
      expect(receipt).toMatchObject({ background: "remove", preset_id: presetId, set: { id: answer.id, variant } });
      expect(receipt.prompt).toContain("Use ink for Portrait Studio.");
      expect(receipt.prompt).toContain(variant);
      expect(provider).toHaveBeenCalledTimes(1);
      expect(provider).toHaveBeenCalledWith(imagesUrl, expect.objectContaining({
        method: "POST", body: JSON.stringify({ model, prompt: receipt.prompt, size: "1024x1536", background: "transparent" }),
      }));
      const key = `ai/admin/${site}/${reply.ai_generation_id}.png`;
      expect(reply.storage_key).toBe(key);
      expect(env.MEDIA.put).toHaveBeenCalledWith(key, pngBytes, { httpMetadata: { contentType: "image/png" } });
      expect(db.prepare("SELECT filename, mime_type, size_bytes, width, height FROM media WHERE id = ?").get(reply.media_id))
        .toEqual({ filename: `ai-admin-${reply.ai_generation_id}.png`, mime_type: "image/png", size_bytes: pngBytes.byteLength, width: 2, height: 1 });
    },
  );

  it.each([["set", undefined], ["set", "keep"], ["single", undefined], ["single", "keep"]] as const)(
    "preserves the wire, receipt and reply bytes for %s with background %s", async (kind, background) => {
      const id = "00000000-0000-4000-8000-000000000022";
      vi.spyOn(crypto, "randomUUID").mockReturnValue(id);
      const isSet = kind === "set";
      const res = await post({ ...(isSet ? { set: answer } : { prompt: answer.description }), background });
      expect(res.status).toBe(200);
      const prompt = isSet ? "A studio portrait\n\nPicture for the answer “Adult”." : answer.description;
      expect(provider.mock.calls.map(([, init]) => init?.body)).toEqual([JSON.stringify({ model, prompt, size: "1024x1024" })]);
      const selection = { id: answer.id, index: 0, variant: "Adult" };
      const storage_key = `ai/admin/${site}/${id}.png`;
      expect(db.prepare("SELECT request_json, response_json, parsed_json FROM ai_generations").get()).toEqual({
        request_json: JSON.stringify({
          prompt, size: null, preset_id: null,
          ...(isSet ? { set: { ...selection, description: answer.description, preset_id: null }, shape: null } : {}),
        }),
        response_json: JSON.stringify({ model, size: "1024x1024" }),
        parsed_json: JSON.stringify({ media_id: 1, storage_key, mime: "image/png", size_bytes: pngBytes.byteLength }),
      });
      expect(await res.text()).toBe(JSON.stringify({
        ok: true, model, media_id: 1, storage_key, image_url: `/media/${storage_key}`, ai_generation_id: id,
        ...(isSet ? { width: 2, height: 1, shape: null, set: selection, quota: { used: 1, limit: 50 } } : {}),
      }));
    },
  );

  it("rejects Remove on a single picture and unknown choices before any write or provider call", async () => {
    const writes = db.prepare("SELECT total_changes() AS n");
    const before = writes.get();
    const single = await post({ prompt: answer.description, background: "remove" });
    expect(single.status).toBe(400);
    expect(await single.json()).toEqual({ error: expect.stringMatching(/^[^\r\n]*set[^\r\n]*$/i) });
    for (const background of [null, false, "transparent"]) {
      const res = await post({ set: answer, background });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: expect.stringMatching(/keep.*remove/i) });
    }
    expect(writes.get()).toEqual(before);
    expect(provider).not.toHaveBeenCalled();
    expect(env.MEDIA.put).not.toHaveBeenCalled();
  });

  it("previews the cost of Remove without spending or writing a receipt", async () => {
    const writes = db.prepare("SELECT total_changes() AS n");
    const before = writes.get();
    const res = await post({ set: answer, preview: true, background: "remove" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ preview: true, cost: { pictures: 2 }, quota: { used: 0 } });
    expect(writes.get()).toEqual(before);
    expect(provider).not.toHaveBeenCalled();
    expect(env.MEDIA.put).not.toHaveBeenCalled();
  });

  it("returns the provider's refusal in one plain line and makes the claimed slot available for a retry", async () => {
    Object.assign(env, { LEADGEN_PERSONA_MONTHLY_QUOTA: "1" });
    const quota = db.prepare("SELECT used FROM leadgen_persona_quota WHERE site_id = ?");
    let duringCall: unknown;
    provider.mockImplementationOnce(async () => {
      duringCall = quota.get(site);
      return Response.json({ error: { message: "Transparent backgrounds are unavailable\nfor this model.", param: "background" } }, { status: 400 });
    });
    const fields = { set: answer, background: "remove" };
    const res = await post(fields);
    expect(res.status).toBe(502);
    const reply = await res.json() as { error: string; ai_generation_id: string };
    expect(reply.error).toBe("Transparent backgrounds are unavailable for this model.");
    expect(provider).toHaveBeenCalledTimes(1);
    expect(duringCall).toEqual({ used: 1 });
    expect(quota.get(site)).toEqual({ used: 0 });
    expect(db.prepare("SELECT status, json_extract(request_json, '$.background') AS background FROM ai_generations WHERE id = ?")
      .get(reply.ai_generation_id)).toEqual({ status: "failed", background: "remove" });
    expect(env.MEDIA.put).not.toHaveBeenCalled();
    expect(db.prepare("SELECT id FROM media").all()).toEqual([]);
    expect((await post(fields)).status).toBe(200);
    expect(quota.get(site)).toEqual({ used: 1 });
  });

  it("reports an empty cut-out after the client's retries and releases the slot", async () => {
    provider.mockImplementation(async () => Response.json({ data: [] }));
    const res = await post({ set: answer, background: "remove" });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: expect.stringMatching(/^[^\r\n]*(empty|no picture)[^\r\n]*$/i) });
    expect(provider).toHaveBeenCalledTimes(3);
    expect(db.prepare("SELECT used FROM leadgen_persona_quota").get()).toEqual({ used: 0 });
    expect(env.MEDIA.put).not.toHaveBeenCalled();
  });

  it("does not save non-PNG bytes under a PNG filename or keep the quota slot", async () => {
    provider.mockResolvedValueOnce(Response.json({ data: [{ b64_json: "R0lGODlhAQABAAAAACw=" }] }));
    const res = await post({ set: answer, background: "remove" });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: expect.stringMatching(/^[^\r\n]*PNG[^\r\n]*$/) });
    expect(env.MEDIA.put).not.toHaveBeenCalled();
    expect(db.prepare("SELECT id FROM media").all()).toEqual([]);
    expect(db.prepare("SELECT used FROM leadgen_persona_quota").get()).toEqual({ used: 0 });
  });
});
