// X5: Templates > Progress "Hide on these screens" could never be saved on the live admin.
// The GET hands out a strong ETag; the edge in front of the Worker compresses the JSON reply
// and hands the browser the same tag marked weak (W/"..."), and the page echoes it back in
// If-Match. The PUT compared only the strong form, so every save of an unchanged quote got 412.
// Real route + real local DB (every migration), walk-fit shape: a shared first page, 12 version
// pages and 7 pop-up sections.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const endpoint = "/api/admin/leadgen/dyn/l6/progress";
const quoteId = mintPublicId("quote");
const shared = mintPublicId("section");
const versions = Array.from({ length: 12 }, () => mintPublicId("section"));
const popups = Array.from({ length: 7 }, () => mintPublicId("section"));

function seed(db: SqliteDb) {
  db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (31, ?, 'Walk fit', 'quote_funnel', '[]', 'active')`).run(quoteId);
  db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status)
    VALUES (41, ?, 31, 'Walk fit', 'active')`).run(mintPublicId("funnel"));
  const variant = db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (?, ?, 41)");
  variant.run(51, mintPublicId("funnel_variant"));
  variant.run(52, mintPublicId("funnel_variant"));
  const section = db.prepare(`INSERT INTO leadgen_sections
    (id, public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
    VALUES (?, ?, ?, 'quote_funnel', 'life', 'Heading', '{"components":[]}', ?)`);
  section.run(100, shared, "WF 01", null);
  versions.forEach((id, index) => section.run(101 + index, id, "WF " + String(index + 2).padStart(2, "0"), "screen"));
  popups.forEach((id, index) => section.run(201 + index, id, "Pop-up " + (index + 1), "popup"));

  const slot = db.prepare("INSERT INTO leadgen_funnel_page_slots (id, page_id, position) VALUES (?, ?, 0)");
  const place = db.prepare(`INSERT INTO leadgen_funnel_variant_sections
    (quote_id, variant_id, section_id, position, page_id, slot_id) VALUES (?, ?, ?, ?, ?, ?)`);
  // The shared first page is owned by the quote itself.
  db.prepare("INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, position) VALUES (300, ?, 31, 0)")
    .run(mintPublicId("funnel_page"));
  slot.run(400, 300);
  place.run(31, null, 100, 0, 300, 400);
  // Two versions, each with the 12 version pages (inserted out of order on purpose).
  const page = db.prepare("INSERT INTO leadgen_funnel_pages (id, public_id, variant_id, position) VALUES (?, ?, ?, ?)");
  [51, 52].forEach((variantId, v) => {
    versions.map((_, index) => index).reverse().forEach(index => {
      const pageId = 310 + v * 20 + index;
      page.run(pageId, mintPublicId("funnel_page"), variantId, index + 1);
      slot.run(pageId + 100, pageId);
      place.run(null, variantId, 101 + index, 11 - index, pageId, pageId + 100);
    });
  });
  // Pop-up sections sit on the quote and on a version, outside any page.
  popups.forEach((_, index) => place.run(31, null, 201 + index, 1 + index, null, null));
  popups.forEach((_, index) => place.run(null, 51, 201 + index, 20 + index, null, null));
}

let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;
beforeEach(async () => {
  sqlite = createDb();
  seed(sqlite);
  await markNewerEngine(sqlite, 41); // S2 verdict (guard round): this save writes an engine input (the quote area makes the page newer-engine), so the funnel runs the newer engine
  bindings = env(sqlite);
});
afterEach(() => sqlite.close());

const url = endpoint + "?quote=" + encodeURIComponent(quoteId);

async function get() {
  const response = await admin.request(url, {}, bindings);
  expect(response.status).toBe(200);
  const etag = response.headers.get("ETag");
  expect(etag).toMatch(/^"[0-9a-f]+"$/);
  return { etag: etag!, body: await response.json() as { screens: { section_public_id: string }[]; settings: unknown } };
}

function put(body: unknown, ifMatch: string) {
  return admin.request(url, {
    method: "PUT", headers: { "Content-Type": "application/json", "If-Match": ifMatch }, body: JSON.stringify(body),
  }, bindings);
}

function savedJson() {
  return sqlite.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 31 AND area = 'progress'").all();
}

describe.skipIf(!hasSqlite)("X5 progress save on a walk-fit quote", () => {
  it("lists the shared first page and the 12 version pages once, without the pop-ups", async () => {
    const { body } = await get();
    expect(body.screens.map(screen => screen.section_public_id)).toEqual([shared, ...versions]);
    expect(body.settings).toBeNull();
  });

  it("hands out the same tag on repeated reads of an unchanged quote", async () => {
    const tags = [(await get()).etag, (await get()).etag, (await get()).etag];
    expect(new Set(tags).size).toBe(1);
  });

  it.each([
    ["the tag exactly as the GET sent it", (tag: string) => tag],
    ["the tag the browser receives through the edge (weak)", (tag: string) => "W/" + tag],
    ["the weak tag among others", (tag: string) => '"other", W/' + tag],
  ])("saves an unchanged quote with %s, with one and with all ticks", async (_label, form) => {
    const one = { counter: { hide_on: [shared] } };
    const first = await put(one, form((await get()).etag));
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual(one);
    const all = { counter: { hide_on: [shared, ...versions] } };
    const second = await put(all, form((await get()).etag));
    expect(second.status).toBe(200);
    expect(savedJson()).toEqual([{ json: JSON.stringify(all) }]);
  });

  it("still refuses a weak or strong tag after another editor saved in between", async () => {
    const { etag } = await get();
    expect((await put({ counter: { hide_on: [versions[0]] } }, etag)).status).toBe(200);
    for (const tag of [etag, "W/" + etag]) {
      const stale = await put({ counter: { hide_on: [shared] } }, tag);
      expect(stale.status).toBe(412);
      expect(await stale.json()).toEqual({ error: "The progress settings or screens changed. Try saving again." });
    }
    expect(savedJson()).toEqual([{ json: JSON.stringify({ counter: { hide_on: [versions[0]] } }) }]);
  });

  it("still refuses a weak tag after the screens changed in between", async () => {
    const { etag } = await get();
    sqlite.prepare("UPDATE leadgen_funnel_pages SET position = 99 WHERE id = 300").run();
    const stale = await put({ counter: { hide_on: [shared] } }, "W/" + etag);
    expect(stale.status).toBe(412);
    expect(savedJson()).toEqual([]);
  });

  it("refuses a tag the server never issued", async () => {
    for (const tag of ['W/"abc"', '"abc"', "W/", "w/" + (await get()).etag]) {
      expect((await put({ counter: { hide_on: [] } }, tag)).status).toBe(412);
    }
    expect(savedJson()).toEqual([]);
  });
});
