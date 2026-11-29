process.env.TZ = "UTC";

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PublicSiteContext } from "../src/public/middleware";
import publicRouter from "../src/public/router";
import { API_ROOT, buildLeadgenEnv, d1FromSqlite, loadDatabaseSync, makeKvStub, type SqliteDb } from "./helpers/leadgen-analytics-harness";

const site: PublicSiteContext = {
  siteId: "journal",
  site_id: "journal",
  hostname: "journal.example",
  vertical_slug: "travel",
  status: "active",
  content_version: 1,
  settings_version: 1,
};

function seedPages(): SqliteDb {
  const DatabaseSync = loadDatabaseSync();
  if (!DatabaseSync) throw new Error("The render query fixtures require node:sqlite");
  const sqlite = new DatabaseSync(":memory:");
  const migrations = join(API_ROOT, "migrations");
  for (const name of readdirSync(migrations).filter((file) => file.endsWith(".sql")).sort()) {
    (sqlite.exec as (sql: string) => void)(readFileSync(join(migrations, name), "utf8"));
  }
  const insertSite = sqlite.prepare(
    "INSERT INTO sites (id, name, domain, vertical_slug, status) VALUES (?, ?, ?, 'travel', 'active')",
  );
  insertSite.run(site.siteId, "Journal", site.hostname);
  insertSite.run("neighbour", "Neighbour", "neighbour.example");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site.siteId, site.hostname);

  const settings = {
    site_name: "Field & Stream Journal",
    tagline: "Notes from the field",
    site_description: "Stories, maps and interviews.",
    logo_media_id: "brand/logo.svg",
    favicon_media_id: "brand/icon.png",
    brand_tokens_json: '{"--tw-brand":"#215e52","ignored":7}',
    hero_image_media_id: "brand/banner.jpg",
    newsletter_settings_json: '{"heading":"Field notes","description":"Our weekly dispatch."}',
    social_instagram_url: "https://example.org/journal",
    org_same_as: "https://example.org/journal, https://example.net/journal",
    ads_enabled: "1",
    ad_provider: "adsense",
    adsense_publisher_id: "ca-pub-1234567890123456",
    ad_unit_leaderboard: "123",
    ad_unit_in_feed: "234",
    ad_unit_rect: "345",
    custom_head_html: '<meta name="journal-edition" content="morning">',
    custom_footer_html: "<p>Filed by the night desk.</p>",
    consent_head_html: "<script>window.journalConsent=true;</script>",
  };
  const insertSetting = sqlite.prepare("INSERT INTO site_settings (site_id, key, value) VALUES (?, ?, ?)");
  for (const [key, value] of Object.entries(settings)) insertSetting.run(site.siteId, key, value);
  insertSetting.run("neighbour", "site_name", "Other tenant");

  const category = sqlite.prepare("INSERT INTO categories (id, slug, name, show_on_homepage) VALUES (?, ?, ?, 1)");
  const attachCategory = sqlite.prepare("INSERT INTO site_categories (site_id, category_id, display_order) VALUES (?, ?, ?)");
  category.run(701, "field-guides", "Field Guides");
  category.run(702, "dispatches", "Dispatches");
  attachCategory.run(site.siteId, 701, 2);
  attachCategory.run(site.siteId, 702, 1);

  const media = sqlite.prepare(
    "INSERT INTO media (id, site_id, filename, storage_key, mime_type, alt_text) VALUES (?, ?, ?, ?, 'image/jpeg', ?)",
  );
  const article = sqlite.prepare(
    "INSERT INTO articles (id, site_id, slug, title, subtitle, content_json, content_html, category_id, status, " +
      "published_at, updated_at, author_name, featured_image_id, is_featured, is_trending) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1735689600, 'Lee Rivers', ?, ?, ?)",
  );
  // Equal dates exercise the id tie-break. The newer draft and same-slug
  // article on a different site must stay out of both related-article lists.
  const stories = [
    [1, "journal", "ridge-walk", "Ridge Walk", 701, "published", 100],
    [2, "journal", "camp-log", "Camp Log", 701, "published", 200],
    [3, "journal", "river-notes", "River Notes", 701, "published", 200],
    [4, "journal", "by-rail", "By Rail", 702, "published", 300],
    [5, "journal", "open-road", "Open Road", null, "published", 400],
    [6, "journal", "draft", "Unpublished", 701, "draft", 500],
    [7, "neighbour", "ridge-walk", "Neighbour's story", 702, "published", 600],
  ] as const;
  for (const [id, tenant, slug, title, categoryId, status, date] of stories) {
    const filename = `${slug}-${id}.jpg`;
    media.run(id, tenant, filename, `photos/${filename}`, `${title} photo`);
    const blocks = JSON.stringify({ blocks: [
      { type: "p", text: `A dispatch from ${title}.` },
      { type: "faq", question: "What did we see?", answer: "The first light." },
    ] });
    article.run(id, tenant, slug, title, `Notes on ${title}`, blocks, `<p>${title} in the field.</p>`,
      categoryId, status, 1700000000 + date, id, Number(id === 1), Number(id === 4));
  }
  return sqlite;
}

function countReads(sqlite: SqliteDb) {
  const reads: string[][] = [];
  let wave: string[] | undefined;
  const db = d1FromSqlite({
    // The D1 shim prepares SQLite statements when first/all/run execute.
    // Binding arguments alone never counts as a read.
    prepare(sql) {
      if (!wave) {
        wave = [];
        reads.push(wave);
        // A caller awaiting a result resumes after this microtask.
        queueMicrotask(() => { wave = undefined; });
      }
      wave.push(sql);
      return sqlite.prepare(sql);
    },
    close: () => sqlite.close(),
  });
  // The harness's write batch returns only change metadata. A D1 read
  // batch returns rows for each SELECT, all dispatched in the same round.
  db.batch = <T>(statements: D1PreparedStatement[]) =>
    Promise.all(statements.map((stmt) => stmt.all<T>()));
  return { db, reads };
}

describe("public router cache-MISS reads", () => {
  let sqlite: SqliteDb;
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-15T00:00:00Z"));
    sqlite = seedPages();
  });
  afterAll(() => {
    sqlite?.close();
    vi.useRealTimers();
  });

  it("counts a parallel wave and a subsequent batch as two rounds", async () => {
    const { db, reads } = countReads(sqlite);
    const select = () => db.prepare("SELECT ? AS value").bind(1);
    await Promise.all([select().first(), select().all()]);
    await db.batch([select(), select()]);
    expect(reads.map((round) => round.length)).toEqual([2, 2]);
  });

  it.each(["/", "ridge-walk", "open-road"])(
    "%s serves the pre-change HTML byte for byte in one whole-route D1 round",
    async (slug) => {
      const { db, reads } = countReads(sqlite);
      const env = buildLeadgenEnv(db, makeKvStub().kv, { extra: { EDGE_INNER: "1" } });
      const path = slug === "/" ? "/" : "/article/" + slug;
      const response = await publicRouter.request("https://" + site.hostname + path, {
        headers: { "x-cms-site-context": JSON.stringify(site), "x-cms-variant": "human" },
      }, env);
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(reads).toHaveLength(1);
      expect(reads.flat().filter((sql) => sql.includes("FROM site_settings"))).toHaveLength(1);
      expect(html).toBe(preChangeHtml[slug]);
    },
  );

  it.each([
    { slug: "ridge-walk", variant: "bot", accept: "text/html", status: 200 },
    { slug: "ridge-walk", variant: "md", accept: "text/markdown", status: 200 },
    { slug: "draft", variant: "human", accept: "text/html", status: 404 },
    { slug: "unknown", variant: "md", accept: "text/markdown", status: 404 },
  ])("$variant /article/$slug matches the direct response in one round", async ({ slug, variant, accept, status }) => {
    async function visit(inner: boolean) {
      const { db, reads } = countReads(sqlite);
      const env = buildLeadgenEnv(db, makeKvStub().kv);
      const headers = new Headers({ accept, "x-cms-variant": variant });
      if (inner) {
        env.EDGE_INNER = "1";
        headers.set("x-cms-site-context", JSON.stringify(site));
      }
      const response = await publicRouter.request("https://" + site.hostname + "/article/" + slug, { headers }, env);
      return { response, body: await response.text(), reads };
    }
    const direct = await visit(false);
    const inner = await visit(true);
    expect(direct.response.status).toBe(status);
    expect(inner.response.status).toBe(status);
    expect(inner.response.headers.get("Content-Type")).toBe(direct.response.headers.get("Content-Type"));
    expect(inner.body).toBe(direct.body);
    expect(inner.reads).toHaveLength(1);
  });
});

// Stage 4 merge 66416747 under TZ=UTC, with the P4-FX1 hero changes and P4-FX2 static asset URLs and the article-only Nunito 900 preload.
// P4-FX6 re-pinned the home image priorities under TZ=UTC.
// P5-A adds the page type and inline vitals script to the pinned HTML.
// The three documents share their layout and ad script, so compress them
// together to keep the inline fixture small. Comparison uses the complete text.
const preChangeHtml: Record<string, string> = JSON.parse(
  brotliDecompressSync(Buffer.from(`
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
`, "base64")).toString("utf8"),
);
