// Deleting a picture that something saved still shows must be refused; an unused one goes.
import { afterEach, beforeEach, expect, it } from "vitest";
import admin from "../src/admin/router";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const key = "uploads/harbour.png";
let db: SqliteDb;
let gone: string[];
beforeEach(() => {
  db = createDb();
  gone = [];
  db.prepare("INSERT INTO media (id, filename, storage_key, mime_type) VALUES (7, 'harbour.png', ?, 'image/png')").run(key);
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, 'lgq_1', 'Harbour', 'quote_funnel', '[]')").run();
});
afterEach(() => { db.close(); });

async function remove(saved: Record<string, string> = {}) {
  const bindings = env(db);
  bindings.MEDIA = { delete: async (k: string) => { gone.push(k); } } as unknown as R2Bucket;
  bindings.CACHE = { get: async (k: string) => saved[k] ?? null } as unknown as KVNamespace;
  const { ctx, promises } = ctxCapture();
  const res = await admin.request("/api/admin/media/7", { method: "DELETE" }, bindings, ctx);
  await Promise.allSettled(promises);
  const { error } = await res.json() as { error?: string };
  return { status: res.status, error, gone, row: db.prepare("SELECT id FROM media WHERE id = 7").get() !== undefined };
}
const kept = (place: string) => ({ status: 409, error: `In use: ${place}. Remove it there first.`, gone: [], row: true });
const deleted = { status: 200, error: undefined, gone: [key], row: false };
const section = (content: object, image: object | null = null) => db.prepare(`INSERT INTO leadgen_sections
  (public_id, section_name, activity, vertical, headline_text, content_json, image_json) VALUES ('lgs_1', 'Day', 'quote_funnel', 'life', '', ?, ?)`)
  .run(JSON.stringify(content), image && JSON.stringify(image));
const funnel = (column: string, value: object) => db.prepare(`INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, ${column}) VALUES ('lgf_1', 1, 'Main', ?)`)
  .run(JSON.stringify(value));

const listicle = (content: object) => db.prepare("INSERT INTO listicle_sections (public_id, section_name, headline_text, content_json) VALUES ('sec_1', 'Boats', '', ?)")
  .run(JSON.stringify(content));
const setting = (name: string, value: string) => db.prepare("INSERT INTO site_settings (site_id, key, value) VALUES (NULL, ?, ?)").run(name, value);
const article = (featured: number | null) => db.prepare("INSERT INTO articles (id, slug, title, content_json, featured_image_id) VALUES (1, 'a', 'Tides', '{}', ?)").run(featured);

const places: [string, string, () => Record<string, string> | void][] = [
  ["a section's own picture", "section “Day”", () => { section({ components: [] }, { media_id: key }); }],
  ["a section's newer setting", "section “Day”", () => { section({ components: [{ type: "Story", props: { dyn: { slides: [{ picture: key }] } } }] }); }],
  ["a section, by its numbered address", "section “Day”", () => { section({ components: [{ props: { src: "/media/7" } }] }); }],
  ["a saved frame", "frame “Quay”", () => { db.prepare("INSERT INTO leadgen_frame_templates (public_id, name, frame_json) VALUES ('lgft_1', 'Quay', ?)").run(JSON.stringify({ header: { logo_media_id: key } })); }],
  ["a funnel's own frame", "funnel “Main”", () => { funnel("frame_config_json", { header: { logo_media_id: key } }); }],
  ["a funnel's own theme", "funnel “Main”", () => { funnel("theme_json", { fonts: { heading: { font_media: key } } }); }],
  ["a funnel version", "funnel version “Main B”", () => {
    funnel("theme_json", {});
    db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label, lander_hero_media_id) VALUES ('lgv_1', (SELECT id FROM leadgen_funnels), 'B', 7)").run();
  }],
  ["a funnel's screen setting", "funnel settings “Harbour”", () => { db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, 'flow', ?)").run(JSON.stringify({ screens: [{ background_media: key }] })); }],
  ["a site's funnel settings", "funnel settings “Harbour”", () => { db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, settings_overrides_json) VALUES ('s', 1, ?)").run(JSON.stringify({ logo_media_id: "7" })); }],
  ["a shared theme", "theme “Sea”", () => ({ "lg-funnel-themes": JSON.stringify({ t1: { id: "t1", name: "Sea", fonts: { heading: { font_media: key } } } }) })],
  ["a saved part", "saved part “Pop-up”", () => ({ "lg-component-presets": JSON.stringify([{ name: "Pop-up", look: { picture: key } }]) })],
  ["an offer's logo", "offer “Ferry”", () => { db.prepare(`INSERT INTO leadgen_offers (public_id, offer_name, activity, vertical, conversion_tracking_method, offer_type, static_logo_url)
    VALUES ('lgo_1', 'Ferry', 'quote_funnel', 'life', 'browser_side_pixel', 'cpa', ?)`).run("/media/" + key); }],
  ["an auction's setting", "auction “Bids”", () => { db.prepare("INSERT INTO leadgen_auctions (public_id, auction_name, auction_type, dyn_settings_json) VALUES ('lga_1', 'Bids', 'static', ?)").run(JSON.stringify({ picture: key })); }],
  ["a payment plan", "payment plan “Plan”", () => { db.prepare("INSERT INTO leadgen_dyn_product_offers (public_id, name, provider, settings_json) VALUES ('lgpo_1', 'Plan', 'stripe', ?)").run(JSON.stringify({ media: key })); }],
  ["a site's logo", "site settings “All sites”", () => { setting("logo_media_id", key); }],
  ["a site's logo, by number", "site settings “All sites”", () => { setting("logo_media_id", "7"); }],
  ["a list of numbers", "site settings “All sites”", () => { setting("trust_logo_media_ids", "[3, 7]"); }],
  ["an article", "article “Tides”", () => { article(7); }],
  ["an old version of an article", "old version of article “Tides”", () => {
    article(null);
    db.prepare("INSERT INTO article_versions (article_id, version_number, content_json, status) VALUES (1, 1, ?, 'draft')").run(JSON.stringify({ src: "/media/" + key }));
  }],
  ["a page", "page “About”", () => { db.prepare("INSERT INTO pages (slug, title, content_json, content_html) VALUES ('p', 'About', '{}', ?)").run(`<img src="/media/${key}">`); }],
  ["a category", "category “Sea”", () => { db.prepare("INSERT INTO categories (slug, name, featured_image_id) VALUES ('c', 'Sea', 7)").run(); }],
  ["a listicle section, by number", "listicle section “Boats”", () => { listicle({ blocks: [{ media_id: 7 }] }); }],
  ["a listicle's author", "listicle “Top boats”", () => {
    db.prepare("INSERT INTO listicle_articles (id, public_id, site_id, slug, article_name) VALUES (1, 'art_1', 's', 'top', 'Top boats')").run();
    db.prepare("INSERT INTO listicle_article_versions (public_id, article_id, headline, intro_paragraph, byline_json) VALUES ('ver_1', 1, '', '', ?)").run(JSON.stringify({ author_avatar_media_id: 7 }));
  }],
  ["a legal template", "legal template “Terms”", () => { db.prepare("INSERT INTO legal_templates (slug, title, content_md, version) VALUES ('t', 'Terms', ?, 99)").run(`![x](/media/${key})`); }],
];
for (const [use, place, save] of places) {
  it(`keeps a picture used by ${use}`, async () => {
    db.prepare("PRAGMA foreign_keys = OFF").run();
    expect(await remove(save() ?? undefined)).toEqual(kept(place));
  });
}
it("deletes a picture nothing uses, also beside similar numbers", async () => {
  section({ components: [{ props: { src: "/media/77", amount: "7", media_id: 70 } }] }, { media_id: "uploads/other.png" });
  setting("phone", "7");
  setting("trust_logo_media_ids", "17,70");
  listicle({ blocks: [{ media_id: 71, src: "/media/7/other.png" }] });
  expect(await remove()).toEqual(deleted);
});
it("keeps the picture when a place can't be read", async () => {
  const unread = { status: 500, gone: [], row: true };
  expect(await remove({ "lg-funnel-themes": "{broken" })).toMatchObject(unread);
  db.prepare("PRAGMA foreign_keys = OFF").run();
  db.prepare("DROP TABLE legal_templates").run();
  expect(await remove()).toMatchObject(unread);
});
