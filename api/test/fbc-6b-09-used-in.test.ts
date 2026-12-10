import { afterAll, beforeAll, describe, expect, it, vi, type MockInstance } from "vitest";
import { mediaUsedIn, type MediaCrudRow } from "../src/admin/media-crud-handlers";
import admin from "../src/admin/router";
import { addSite, createDb, d1FromSqlite, hasSqlite, makeEnv, type SqliteDb } from "./helpers/x06-ai-kit";

const photo = "uploads/a.png";
const otherPhoto = "uploads/aa.png";
const unused = "uploads/unused.png";
const summer = 'uploads/50%_off "summer".webp';

describe.skipIf(!hasSqlite)("saved sections using a media storage key", () => {
  let sqlite: SqliteDb;
  let item: MediaCrudRow;

  beforeAll(() => {
    sqlite = createDb();
    addSite(sqlite, "library", "Library", "finance");
    item = sqlite.prepare(`INSERT INTO media (site_id, filename, storage_key, mime_type, alt_text)
      VALUES (?, ?, ?, ?, ?) RETURNING id, site_id, filename, storage_key, mime_type, size_bytes,
      width, height, alt_text, caption, folder, uploaded_by, created_at, updated_at`)
      .get("library", "a.png", photo, "image/png", "Portrait") as MediaCrudRow;

    const section = sqlite.prepare(`INSERT INTO leadgen_sections
      (public_id, section_name, activity, vertical, headline_text, content_json, image_json)
      VALUES (?, 'Pictures', 'quote_funnel', 'finance', 'Choose a picture', ?, ?)`);
    section.run("lgs_choice", JSON.stringify({ components: [{
      type: "ImageCardAnswerGrid", choices: [
        { label: "Portrait", value: "portrait", imageMediaId: photo, image_alt: "Portrait" },
        { label: "Summer", value: "summer", imageMediaId: summer, image_alt: "Summer" },
      ],
    }] }), JSON.stringify({ media_id: photo }));
    section.run("lgs_answer", JSON.stringify({ components: [{
      type: "ButtonAnswerGroup", choices: [{ label: "Portrait", value: "portrait" }],
      props: { dyn: { answer_media: { place: "left", size: "m", items: {
        portrait: { kind: "picture", media: photo, alt: "Portrait" },
      } } } },
    }] }), null);
    section.run("lgs_image", JSON.stringify({ components: [] }), JSON.stringify({
      media_id: otherPhoto, [unused]: "member name only", alt: "Previously " + photo,
    }));

    sqlite.prepare("PRAGMA query_only = ON").run();
  });
  afterAll(() => sqlite.close());

  it("counts each section once across choice images, answer media and section images", async () => {
    expect(await mediaUsedIn(d1FromSqlite(sqlite), [photo, otherPhoto, unused, photo])).toEqual({
      [photo]: 2, [otherPhoto]: 1, [unused]: 0,
    });
  });

  it("matches whole, case-sensitive string values including quotes and wildcard characters", async () => {
    const keys = [summer, "a.png", "uploads/A.png", "uploads/%.png", "uploads/_.png"];
    expect(await mediaUsedIn(d1FromSqlite(sqlite), keys)).toEqual({
      [summer]: 1, "a.png": 0, "uploads/A.png": 0, "uploads/%.png": 0, "uploads/_.png": 0,
    });
  });

  it("returns the count beside the original item through the media detail route", async () => {
    const response = await admin.request(`/api/admin/media/${item.id}?site_id=library`, {}, makeEnv(sqlite));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ item, used_in: 2 });
  });

  it("returns the original errors before reading section content", async () => {
    const env = makeEnv(sqlite);
    const prepare = vi.spyOn(env.DB, "prepare");
    for (const [path, status, body] of [
      ["bad-id", 400, { error: "Invalid media ID" }],
      [`${item.id}?site_id=other`, 403, { error: "Media belongs to a different site", code: "TENANT_BOUNDARY_VIOLATION" }],
      [String(item.id + 1), 404, { error: "Media not found" }],
    ] as const) {
      const response = await admin.request("/api/admin/media/" + path, {}, env);
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual(body);
    }
    expect(prepare.mock.calls.flat().join("\n")).not.toMatch(/leadgen_sections/i);
  });

  it("counts 81 keys with two read statements and at most 80 bound keys per statement", async () => {
    const keys = [photo, ...Array.from({ length: 79 }, (_, i) => `uploads/extra-${i}.png`), otherPhoto];
    const db = d1FromSqlite(sqlite);
    const prepare = db.prepare.bind(db);
    const bindings: MockInstance<D1PreparedStatement["bind"]>[] = [];
    const statements = vi.spyOn(db, "prepare").mockImplementation(sql => {
      const statement = prepare(sql);
      bindings.push(vi.spyOn(statement, "bind"));
      return statement;
    });

    const counts = await mediaUsedIn(db, keys);
    expect(Object.keys(counts)).toHaveLength(81);
    expect(counts[photo]).toBe(2);
    expect(counts[otherPhoto]).toBe(1);
    for (const key of keys.slice(1, -1)) expect(counts[key]).toBe(0);
    expect(statements).toHaveBeenCalledTimes(2);
    for (const [sql] of statements.mock.calls) {
      expect(sql).not.toContain("uploads/");
      expect(sql).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i);
    }
    const batches = bindings.flatMap(spy => spy.mock.calls);
    expect(batches.map(batch => batch.length)).toEqual([80, 1]);
    expect(batches.flat().sort()).toEqual(keys.map(key => JSON.stringify(key)).sort());
  });

  it("handles an empty request without reading sections", async () => {
    const db = d1FromSqlite(sqlite);
    const prepare = vi.spyOn(db, "prepare");
    expect(await mediaUsedIn(db, [])).toEqual({});
    expect(prepare).not.toHaveBeenCalled();
  });
});
