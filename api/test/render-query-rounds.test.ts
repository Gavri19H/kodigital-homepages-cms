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
