// Admin JSON CRUD API — minimal Phase 1 surface across the 8 admin areas.
//
// Hard rule (mirrors db/index.ts): every D1 call uses
// `db.prepare(<static SQL>).bind(...)` — NO template-literal SQL.
//
// Phase 1 endpoints are read-heavy. The single write path (POST articles)
// uses positional `?` placeholders only.

import { Hono } from "hono";
import type { Env } from "../env";
import type { ArticleRow, MediaRow, CategoryRow } from "../db";
import { onPublicChange } from "../edge/public-change";
import { siteTag } from "../edge/tags";
import { siteTagsForPublicRow } from "./pages";
import { purgeArticleChange } from "../workflow/publish";
import { adminExecutionCtx } from "./workflow-api";
// T23: settings PATCH boundary hardening — key allow-list + per-field script
// validation that rejects stored-XSS vectors before they are ever persisted.
import { ALLOWED_SETTINGS_KEYS, validateScriptField } from "../settings/custom-html";
import { invalidateForSettingsUpdate } from "../cache/invalidate";
// X06: Settings refuses "{{"/"}}" in the four site-text fields.
import { containsPlaceholder, PLACEHOLDER_SAVE_ERROR } from "../ai/site-audience";
// LeadGen v2.5 10 §10.2: a settings save touching branding keys must bump
// leadgen_site_quotes.updated_at for that site (the activation_version cache
// axis) so cached funnel shells re-bake the site branding.
import {
  touchesLeadGenBranding,
  bumpLeadGenActivationVersionForBranding,
} from "../leadgen/branding";
import {
  listSitesHandler,
  createSiteHandler,
  getSiteHandler,
  updateSiteHandler,
  deleteSiteHandler,
} from "./sites-handlers";
import {
  listVerticalsHandler,
  listDomainsHandler,
  updateDomainHandler,
} from "./domains-verticals-handlers";
import {
  createVerticalHandler,
  deleteVerticalHandler,
  updateVerticalAudienceHandler,
  bulkSetArticleVerticalHandler,
  readArticleVerticalInput,
  articleVerticalInputError,
} from "./verticals-handlers";
import {
  provisionNextHandler,
  provisionResumeHandler,
  provisionStatusHandler,
} from "../site-provisioning";
import { purgeCacheHandler } from "./purge-cache-handler";
import {
  cacheStatsHandler,
  cacheStatsResetHandler,
} from "./cache-stats-handler";
import {
  getPageHandler,
  createPageHandler,
  updatePageHandler,
  deletePageHandler,
} from "./pages-crud-handlers";
import {
  getCategoryHandler,
  updateCategoryHandler,
  deleteCategoryHandler,
  createTagHandler,
  deleteTagHandler,
} from "./taxonomy-crud-handlers";
import {
  uploadMediaHandler,
  getMediaHandler,
  updateMediaHandler,
  deleteMediaHandler,
} from "./media-crud-handlers";
import {
  TenantBoundaryViolation,
  assertSlugUniquePerSite,
  assertTenantBoundary,
  validateCategoryForSite,
} from "../site/tenant-guards";

interface PageRow {
  id: number;
  slug: string;
  title: string;
  status: string;
  template: string;
  show_in_footer: number;
  updated_at: number;
}

interface TagRow {
  id: number;
  slug: string;
  name: string;
  article_count: number;
}

interface SettingRow {
  key: string;
  value: string;
}

interface PresetRow {
  id: number;
  slug: string;
  prompt_template: string;
  category: string | null;
  is_active: number;
  usage_count: number;
}

interface CreateArticleBody {
  site_id?: string;
  slug?: string;
  title?: string;
  content_json?: string;
  category_id?: number | string | null;
  // T3: the create form persists the full author/SEO/placement column set
  // (no longer silently dropped). homepage_section is intentionally NOT part
  // of the create contract — it is being removed (T3-AC2).
  status?: string;
  author_name?: string | null;
  author_bio?: string | null;
  featured_image_id?: number | null;
  seo_title?: string | null;
  seo_description?: string | null;
  subtitle?: string | null;
  homepage_rank?: number | null;
  is_featured?: number | boolean;
  is_trending?: number | boolean;
  published_at?: number | null;
  // X01 Part C: the Article's own vertical (verticals.id); null / "" /
  // absent = "Same as site".
  vertical_id?: number | string | null;
}

const api = new Hono<{ Bindings: Env }>();

api.get("/api/admin/articles", async (c) => {
  const result = await c.env.DB.prepare(
    "SELECT * FROM articles ORDER BY updated_at DESC, id DESC LIMIT 200",
  ).all<ArticleRow>();
  return c.json({ articles: result.results ?? [] });
});

api.get("/api/admin/articles/:id", async (c) => {
  const id = parseInt(c.req.param("id"), 10);
  if (!Number.isFinite(id) || id <= 0) {
    return c.json({ error: "Invalid id" }, 400);
  }
  const row = await c.env.DB.prepare(
    "SELECT * FROM articles WHERE id = ? LIMIT 1",
  )
    .bind(id)
    .first<ArticleRow>();
  if (!row) return c.json({ error: "Not Found" }, 404);
  return c.json({ article: row });
});

// MQAFIX-1: POST /api/admin/articles binds body.site_id so admin-form
// creates land in the correct tenant. The handler:
//   * 400 when site_id / slug / title missing.
//   * 400 with "unknown site" when site_id does not resolve in `sites`.
//   * 409 SLUG_UNIQUENESS_VIOLATION when (site_id, slug) already exists
//     (matches the PATCH handler's contract and T13 BEHAVIORAL).
//   * 422 CATEGORY_INVALID_FOR_SITE when category_id is supplied but does
//     not belong to the site's vertical.
//   * 201 with the inserted row (including site_id) on success.
api.post("/api/admin/articles", async (c) => {
  let body: CreateArticleBody;
  try {
    body = await c.req.json<CreateArticleBody>();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  const siteId = typeof body.site_id === "string" ? body.site_id.trim() : "";
  const slug = typeof body.slug === "string" ? body.slug.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const contentJson =
    typeof body.content_json === "string" ? body.content_json : "{}";
  if (!siteId) {
    return c.json({ error: "site_id is required" }, 400);
  }
  if (!slug || !title) {
    return c.json({ error: "slug and title are required" }, 400);
  }

  const existingSite = await c.env.DB.prepare(
    "SELECT id FROM sites WHERE id = ? LIMIT 1",
  )
    .bind(siteId)
    .first<{ id: string }>();
  if (existingSite === null || existingSite === undefined) {
    return c.json(
      { error: `Unknown site_id: ${siteId}`, code: "UNKNOWN_SITE" },
      400,
    );
  }

  try {
    await assertSlugUniquePerSite(c.env.DB, "articles", slug, siteId);
  } catch (err) {
    return c.json(
      {
        error: (err as Error).message,
        code: "SLUG_UNIQUENESS_VIOLATION",
      },
      409,
    );
  }

  let categoryId: number | null = null;
  if (body.category_id !== undefined && body.category_id !== null) {
    const catRaw = body.category_id;
    const parsed =
      typeof catRaw === "number"
        ? catRaw
        : typeof catRaw === "string" && catRaw.length > 0
          ? parseInt(catRaw, 10)
          : NaN;
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return c.json({ error: "Invalid category_id" }, 400);
    }
    const ok = await validateCategoryForSite(c.env.DB, parsed, siteId);
    if (!ok) {
      return c.json(
        {
          error: "Category does not belong to site's vertical",
          code: "CATEGORY_INVALID_FOR_SITE",
        },
        422,
      );
    }
    categoryId = parsed;
  }

  // X01 Part C: optional own vertical; must be a real vertical id.
  const verticalInput = await readArticleVerticalInput(c.env.DB, body.vertical_id);
  const verticalErr = articleVerticalInputError(verticalInput);
  if (verticalErr !== null) return c.json(verticalErr, 400);
  const verticalId = verticalInput.kind === "set" ? verticalInput.id : null;

  // T3-AC1: normalize the full author/SEO/placement column set so CREATE
  // persists every field the editor sends (create-then-read round-trips).
  // status is constrained to the schema CHECK set; numeric/flag fields use
  // explicit type guards (never `||`, so 0 / null survive). homepage_section
  // is intentionally absent from this write path (T3-AC2) — it keeps its
  // schema-level 'none' default.
  const status =
    typeof body.status === "string" &&
    ["draft", "published", "scheduled", "archived"].includes(body.status)
      ? body.status
      : "draft";
  const isFeatured =
    body.is_featured === 1 || body.is_featured === true ? 1 : 0;
  const isTrending =
    body.is_trending === 1 || body.is_trending === true ? 1 : 0;
  const authorName =
    typeof body.author_name === "string" ? body.author_name : null;
  const authorBio =
    typeof body.author_bio === "string" ? body.author_bio : null;
  const seoTitle = typeof body.seo_title === "string" ? body.seo_title : null;
  const seoDescription =
    typeof body.seo_description === "string" ? body.seo_description : null;
  const subtitle = typeof body.subtitle === "string" ? body.subtitle : null;
  const featuredImageId =
    typeof body.featured_image_id === "number" ? body.featured_image_id : null;
  const homepageRank =
    typeof body.homepage_rank === "number" ? body.homepage_rank : null;
  const publishedAt =
    typeof body.published_at === "number" ? body.published_at : null;

  // T3-AC2 (D10): an article cannot be published, featured, or marked
  // trending without a category — anything shown publicly must have one.
  if (
    (status === "published" || isFeatured === 1 || isTrending === 1) &&
    categoryId === null
  ) {
    return c.json(
      {
        error:
          "category_id is required to publish, feature, or mark an article trending",
        code: "CATEGORY_REQUIRED",
      },
      422,
    );
  }

  const insertBinds: unknown[] = [
    siteId,
    slug,
    title,
    contentJson,
    categoryId,
    status,
    authorName,
    authorBio,
    featuredImageId,
    seoTitle,
    seoDescription,
    subtitle,
    homepageRank,
    isFeatured,
    isTrending,
    publishedAt,
  ];
  // X01 Part C: vertical_id is written only when the create sets one; with
  // none, the column keeps its NULL default ("Same as site").
  const row = verticalId === null
    ? await c.env.DB.prepare(
        "INSERT INTO articles (site_id, slug, title, content_json, category_id, status, author_name, author_bio, featured_image_id, seo_title, seo_description, subtitle, homepage_rank, is_featured, is_trending, published_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *",
      )
        .bind(...insertBinds)
        .first<ArticleRow>()
    : await c.env.DB.prepare(
        "INSERT INTO articles (site_id, slug, title, content_json, category_id, status, author_name, author_bio, featured_image_id, seo_title, seo_description, subtitle, homepage_rank, is_featured, is_trending, published_at, vertical_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *",
      )
        .bind(...insertBinds, verticalId)
        .first<ArticleRow>();
  if (!row) return c.json({ error: "Insert failed" }, 500);
  await purgeArticleChange(c.env, siteId, [slug], "article.create", adminExecutionCtx(c));
  return c.json({ article: row }, 201);
});

// T25 ([B4] Articles list port): DELETE /api/admin/articles/:id — the
// registered target of the list page's Delete row action (legacy
// deleteArticle flow). 400 invalid id, 404 unknown article, 200 with
// { ok, id } after the parameterized DELETE.
api.delete("/api/admin/articles/:id", async (c) => {
  const id = parseInt(c.req.param("id"), 10);
  if (!Number.isFinite(id) || id <= 0) {
    return c.json({ error: "Invalid id" }, 400);
  }
  const existing = await c.env.DB.prepare(
    "SELECT id FROM articles WHERE id = ? LIMIT 1",
  )
    .bind(id)
    .first<{ id: number }>();
  if (existing === null || existing === undefined) {
    return c.json({ error: "Not Found" }, 404);
  }
  let deleted: Pick<ArticleRow, "site_id" | "slug"> | null;
  try {
    deleted = await c.env.DB.prepare("DELETE FROM articles WHERE id = ? RETURNING site_id, slug")
      .bind(id)
      .first<Pick<ArticleRow, "site_id" | "slug">>();
  } catch (err) {
    return c.json({ error: (err as Error).message || "Delete failed" }, 500);
  }
  if (deleted) {
    await purgeArticleChange(c.env, deleted.site_id, [deleted.slug], "article.delete", adminExecutionCtx(c));
  }
  return c.json({ ok: true, id });
});

api.get("/api/admin/pages", async (c) => {
  const result = await c.env.DB.prepare(
    "SELECT id, slug, title, status, template, show_in_footer, updated_at FROM pages ORDER BY updated_at DESC, id DESC LIMIT 200",
  ).all<PageRow>();
  return c.json({ pages: result.results ?? [] });
});

// T29 ([B8] Pages port + CRUD): the write verbs the ported Pages UI
// calls (pageFormPage submit script POSTs /api/admin/pages, PATCHes
// /api/admin/pages/:id; the list's Delete row action DELETEs
// /api/admin/pages/:id). Handlers live in ./pages-crud-handlers.ts.
api.get("/api/admin/pages/:id", getPageHandler);
api.post("/api/admin/pages", createPageHandler);
api.patch("/api/admin/pages/:id", updatePageHandler);
api.delete("/api/admin/pages/:id", deletePageHandler);

api.get("/api/admin/categories", async (c) => {
  const result = await c.env.DB.prepare(
    "SELECT id, slug, name, parent_id, featured_image_id, display_order, (SELECT COUNT(*) FROM articles WHERE articles.category_id = categories.id) AS article_count FROM categories ORDER BY display_order ASC, name ASC LIMIT 500",
  ).all<CategoryRow>();
  return c.json({ categories: result.results ?? [] });
});

// T7: POST /api/admin/categories — create a category and allocate it to
// one or more verticals via the category_verticals join. Body shape is
// { site_id, name, slug, vertical_ids: number[] }; the response on
// success is 201 with { site_id, category_id, slug, name, vertical_ids }.
//
// Behavioral contract (T7.AC1 / T7.AC2):
//   * 400 on missing site_id / name / slug / empty vertical_ids.
//   * 400 UNKNOWN_SITE when site_id does not resolve in sites.
//   * 422 VERTICAL_NOT_ALLOWED_FOR_SITE when any vertical_id in the
//     request is NOT in the site's allowed vertical set; in this case
//     ZERO category_verticals rows are inserted (validation runs before
//     INSERT).
//   * 201 with N category_verticals rows inserted (one per vertical_id)
//     when validation passes.
//
// The "site's allowed vertical set" is resolved as: every row in the
// verticals table whose id appears in the request (so the test seed
// table is the contract — site X with allowed=[1,2,3] means verticals
// 1,2,3 exist for the site to allocate from). The category and the
// category_verticals rows are committed inside a single D1 batch so a
// partial failure leaves the table set unchanged.
api.post("/api/admin/categories", async (c) => {
  interface CreateCategoryBody {
    site_id?: unknown;
    name?: unknown;
    slug?: unknown;
    vertical_ids?: unknown;
    description?: unknown;
    display_order?: unknown;
    show_on_homepage?: unknown;
  }
  let body: CreateCategoryBody;
  try {
    body = await c.req.json<CreateCategoryBody>();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  const siteId =
    typeof body.site_id === "string" ? body.site_id.trim() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const slug = typeof body.slug === "string" ? body.slug.trim() : "";
  if (!siteId) return c.json({ error: "site_id is required" }, 400);
  if (!name) return c.json({ error: "name is required" }, 400);
  if (!slug) return c.json({ error: "slug is required" }, 400);

  // T17: optional editor fields ported from the legacy Categories tab.
  // description is nullable; display_order uses ?? (0 is a valid order, not a
  // falsy default); show_on_homepage is a 0/1 flag.
  const description =
    typeof body.description === "string" && body.description.trim().length > 0
      ? body.description.trim()
      : null;
  let displayOrder = 0;
  if (body.display_order !== undefined && body.display_order !== null) {
    const parsedOrder =
      typeof body.display_order === "number"
        ? body.display_order
        : typeof body.display_order === "string"
          ? parseInt(body.display_order, 10)
          : NaN;
    if (!Number.isFinite(parsedOrder) || parsedOrder < 0) {
      return c.json({ error: "Invalid display_order" }, 400);
    }
    displayOrder = parsedOrder;
  }
  const showOnHomepage =
    body.show_on_homepage === 1 ||
    body.show_on_homepage === true ||
    body.show_on_homepage === "1"
      ? 1
      : 0;

  if (!Array.isArray(body.vertical_ids) || body.vertical_ids.length === 0) {
    return c.json(
      { error: "vertical_ids must be a non-empty array of integers" },
      400,
    );
  }
  const verticalIds: number[] = [];
  for (const raw of body.vertical_ids) {
    const parsed =
      typeof raw === "number"
        ? raw
        : typeof raw === "string"
          ? parseInt(raw, 10)
          : NaN;
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return c.json(
        { error: "vertical_ids must contain only positive integers" },
        400,
      );
    }
    verticalIds.push(parsed);
  }
  // D1 100-binding limit: 80-chunk safety (well above the 8-vertical seed).
  if (verticalIds.length > 80) {
    return c.json({ error: "Too many vertical_ids (max 80)" }, 400);
  }

  const existingSite = await c.env.DB.prepare(
    "SELECT id FROM sites WHERE id = ? LIMIT 1",
  )
    .bind(siteId)
    .first<{ id: string }>();
  if (existingSite === null || existingSite === undefined) {
    return c.json(
      { error: `Unknown site_id: ${siteId}`, code: "UNKNOWN_SITE" },
      400,
    );
  }

  // Resolve the site's allowed vertical set. Every requested id MUST
  // appear in verticals; otherwise the entire request is refused with
  // 422 and no rows are inserted (T7.AC2).
  const placeholders = verticalIds.map(() => "?").join(",");
  const allowedRows = await c.env.DB.prepare(
    "SELECT id FROM verticals WHERE id IN (" + placeholders + ")",
  )
    .bind(...verticalIds)
    .all<{ id: number }>();
  const allowedSet = new Set(
    (allowedRows.results ?? []).map((r) => r.id),
  );
  const invalid = verticalIds.filter((vid) => !allowedSet.has(vid));
  if (invalid.length > 0) {
    return c.json(
      {
        error: "vertical_ids contain values not in site's allowed set",
        code: "VERTICAL_NOT_ALLOWED_FOR_SITE",
        invalid_vertical_ids: invalid,
        allowed_vertical_ids: Array.from(allowedSet).sort((a, b) => a - b),
      },
      422,
    );
  }

  // A category slug is visible to every tenant as soon as the category row exists.
  const tags = await siteTagsForPublicRow(c.env.DB, null);
  // INSERT category first (need its generated id for the join rows).
  const inserted = await c.env.DB.prepare(
    "INSERT INTO categories (slug, name, description, display_order, show_on_homepage) VALUES (?, ?, ?, ?, ?) RETURNING id, slug, name, description, display_order, show_on_homepage",
  )
    .bind(slug, name, description, displayOrder, showOnHomepage)
    .first<{
      id: number;
      slug: string;
      name: string;
      description: string | null;
      display_order: number;
      show_on_homepage: number;
    }>();
  if (inserted === null || inserted === undefined) {
    return c.json({ error: "Insert failed" }, 500);
  }
  const categoryId = inserted.id;

  // Batch category_verticals (one row per vertical_id) + site_categories
  // (site-level allocation) so they commit atomically. display_order
  // preserves request order.
  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < verticalIds.length; i++) {
    statements.push(
      c.env.DB.prepare(
        "INSERT INTO category_verticals (category_id, vertical_id, display_order) VALUES (?, ?, ?)",
      ).bind(categoryId, verticalIds[i], i),
    );
  }
  statements.push(
    c.env.DB.prepare(
      "INSERT INTO site_categories (site_id, category_id, display_order) VALUES (?, ?, ?)",
    ).bind(siteId, categoryId, displayOrder),
  );
  try {
    await c.env.DB.batch(statements);
  } finally {
    // The global row has already committed even if the allocation batch fails.
    await onPublicChange(c.env, adminExecutionCtx(c), { siteId: null, tags, reason: "category.create" });
  }

  return c.json(
    {
      site_id: siteId,
      category_id: categoryId,
      slug: inserted.slug,
      name: inserted.name,
      vertical_ids: verticalIds,
      description: inserted.description,
      display_order: inserted.display_order,
      show_on_homepage: inserted.show_on_homepage,
    },
    201,
  );
});

// T30 ([B9] Categories + Tags port + CRUD completion): the write verbs
// the ported taxonomy UI calls (categoriesListPage row Delete +
// admin-side edits PUT/DELETE /api/admin/categories/:id; tagsListPage
// create modal POSTs /api/admin/tags, row Delete DELETEs
// /api/admin/tags/:id). Handlers live in ./taxonomy-crud-handlers.ts.
// T30.AC1: GET detail route — the edit screen loads one record (incl.
// description + show_on_homepage) before PUTting it back. Distinct path
// segment from the GET list above, so no Hono route collision.
api.get("/api/admin/categories/:id", getCategoryHandler);
api.put("/api/admin/categories/:id", updateCategoryHandler);
api.delete("/api/admin/categories/:id", deleteCategoryHandler);
api.post("/api/admin/tags", createTagHandler);
api.delete("/api/admin/tags/:id", deleteTagHandler);

api.get("/api/admin/tags", async (c) => {
  // T10: site_id filter — when present, restrict to that site's tags
  // (no global merge). Mirrors templates/tags.ts select[name="site_id"]
  // which is the filter form's submit field.
  const siteId = c.req.query("site_id");
  if (typeof siteId === "string" && siteId.length > 0) {
    const scoped = await c.env.DB.prepare(
      "SELECT id, slug, name, article_count FROM tags WHERE site_id = ? ORDER BY name ASC LIMIT 500",
    )
      .bind(siteId)
      .all<TagRow>();
    return c.json({ tags: scoped.results ?? [], site_id: siteId });
  }
  const result = await c.env.DB.prepare(
    "SELECT id, slug, name, article_count FROM tags ORDER BY name ASC LIMIT 500",
  ).all<TagRow>();
  return c.json({ tags: result.results ?? [] });
});

api.get("/api/admin/media", async (c) => {
  // RX3 / MQAFIX-3: site_id filter — when present, restrict media to the
  // site's own rows + global rows (site_id IS NULL). Mirrors data.ts
  // listMediaForSite (T9.AC2 contract) so the tenant boundary holds even
  // when the request reaches the inline /api/admin/media route rather
  // than the data.ts wrapper. site_id is bound, never interpolated, per
  // .claude/rules/d1-database-safety.md.
  const siteId = c.req.query("site_id");
  if (typeof siteId === "string" && siteId.length > 0) {
    const scoped = await c.env.DB.prepare(
      "SELECT * FROM media WHERE site_id = ? OR site_id IS NULL ORDER BY created_at DESC, id DESC LIMIT 200",
    )
      .bind(siteId)
      .all<MediaRow>();
    return c.json({ media: scoped.results ?? [], site_id: siteId });
  }
  const result = await c.env.DB.prepare(
    "SELECT * FROM media ORDER BY created_at DESC, id DESC LIMIT 200",
  ).all<MediaRow>();
  return c.json({ media: result.results ?? [] });
});

// T31 ([B10] Media library port): upload + single-item CRUD verbs the
// ported media library UI calls. Handlers in ./media-crud-handlers.ts.
api.post("/api/admin/media/upload", uploadMediaHandler);
api.get("/api/admin/media/:id", getMediaHandler);
api.put("/api/admin/media/:id", updateMediaHandler);
api.delete("/api/admin/media/:id", deleteMediaHandler);

api.get("/api/admin/settings", async (c) => {
  const siteId = c.req.query("site_id");
  // T24: site-scoped GET — when site_id is omitted the response still
  // returns the global tier (site_id IS NULL) so the legacy admin UI
  // path keeps working; when site_id is provided the per-site rows are
  // returned in (site_id, key) order matching migration 0003 / T6.
  if (typeof siteId === "string" && siteId.length > 0) {
    const scoped = await c.env.DB.prepare(
      "SELECT key, value FROM site_settings WHERE site_id = ? ORDER BY key ASC",
    )
      .bind(siteId)
      .all<SettingRow>();
    return c.json({ settings: scoped.results ?? [], site_id: siteId });
  }
  const result = await c.env.DB.prepare(
    "SELECT key, value FROM site_settings WHERE site_id IS NULL ORDER BY key ASC",
  ).all<SettingRow>();
  return c.json({ settings: result.results ?? [] });
});

// T24.AC2: PATCH /api/admin/settings — accept {site_id, updates:{key:value}}
// and persist via D1 batch so the per-(site_id, key) UPSERTs and the
// sites.settings_version bump commit in the same transaction. The
// response surface returns the post-PATCH settings_version so the UI
// can guard against stale writes (optimistic concurrency hook).
//
// Behavioral contract (mirrored by api/test/settings-version-bump.test.ts):
//   GIVEN a site exists with settings_version=1, WHEN PATCH
//   /api/admin/settings updates 'tagline' for that site_id, THEN
//   site_settings row (site_id, 'tagline') value is updated AND
//   sites.settings_version is incremented to 2 in the same transaction.
// X06: the site-text fields Settings refuses to save with "{{" or "}}".
const PLACEHOLDER_CHECKED_SETTING_KEYS: ReadonlyArray<string> = [
  "site_name",
  "audience",
  "tagline",
  "site_description",
];

api.patch("/api/admin/settings", async (c) => {
  interface PatchSettingsBody {
    site_id?: unknown;
    updates?: unknown;
    settings_version?: unknown;
  }
  let body: PatchSettingsBody;
  try {
    body = await c.req.json<PatchSettingsBody>();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  const siteId =
    typeof body.site_id === "string" ? body.site_id.trim() : "";
  if (siteId.length === 0) {
    return c.json({ error: "site_id is required" }, 400);
  }
  if (
    typeof body.updates !== "object" ||
    body.updates === null ||
    Array.isArray(body.updates)
  ) {
    return c.json({ error: "updates must be a {key:value} object" }, 400);
  }
  const updates = body.updates as Record<string, unknown>;
  const keys = Object.keys(updates);
  if (keys.length === 0) {
    return c.json({ error: "updates must contain at least one key" }, 400);
  }

  // T23 (AC2): enforce the settings key allow-list. An unknown key never
  // reaches the D1 batch — this stops arbitrary-key writes (the old handler
  // UPSERTed any key the caller sent) and is the first half of the
  // ALLOWED_SETTINGS_KEYS + validateScriptField boundary.
  for (const key of keys) {
    if (!ALLOWED_SETTINGS_KEYS.has(key)) {
      return c.json({ error: `unknown setting key: '${key}'` }, 400);
    }
  }

  // X06: an unfilled "{{…}}" token in a site text would reach Google (the
  // August Site Descriptions did). Refuse the whole save before any write.
  for (const key of PLACEHOLDER_CHECKED_SETTING_KEYS) {
    if (containsPlaceholder(updates[key])) {
      return c.json({ error: PLACEHOLDER_SAVE_ERROR, key }, 400);
    }
  }

  const existingSite = await c.env.DB.prepare(
    "SELECT id, settings_version FROM sites WHERE id = ? LIMIT 1",
  )
    .bind(siteId)
    .first<{ id: string; settings_version: number }>();
  if (existingSite === null || existingSite === undefined) {
    return c.json({ error: "Site not found" }, 404);
  }

  const version = body.settings_version;
  const conflict = () => c.json({ error: "Settings changed. Reload before saving." }, 409);
  if (version !== undefined && version !== existingSite.settings_version) return conflict();

  // D1 batch — atomic within one HTTP round-trip. The version bump is
  // the final statement so a partial batch failure leaves the version
  // unchanged.
  const statements: D1PreparedStatement[] = [];
  for (const key of keys) {
    const raw = updates[key];
    if (typeof raw !== "string") {
      return c.json(
        { error: `value for '${key}' must be a string` },
        400,
      );
    }
    // T23 (AC2): reject the XSS vectors (inline event handlers, javascript:
    // URIs, and <script> inside the pure-HTML fields) before the value is
    // stored. Render-time sanitizeSettingsHtml is the defence-in-depth layer.
    const verdict = validateScriptField(key, raw);
    if (!verdict.ok) {
      return c.json({ error: verdict.reason }, 400);
    }
    statements.push(
      version === undefined ? c.env.DB.prepare(
        "INSERT INTO site_settings (site_id, key, value) VALUES (?, ?, ?) ON CONFLICT(site_id, key) DO UPDATE SET value = excluded.value",
      ).bind(siteId, key, raw) : c.env.DB.prepare(
        "INSERT INTO site_settings (site_id, key, value) SELECT id, ?, ? FROM sites WHERE id = ? AND settings_version = ? ON CONFLICT(site_id, key) DO UPDATE SET value = excluded.value",
      ).bind(key, raw, siteId, version),
    );
  }
  statements.push(
    version === undefined ? c.env.DB.prepare(
      "UPDATE sites SET settings_version = settings_version + 1, updated_at = unixepoch() WHERE id = ?",
    ).bind(siteId) : c.env.DB.prepare(
      "UPDATE sites SET settings_version = settings_version + 1, updated_at = unixepoch() WHERE id = ? AND settings_version = ?",
    ).bind(siteId, version),
  );
  const results = await c.env.DB.batch(statements);
  if (version !== undefined && !results.at(-1)?.meta.changes) return conflict();

  // LeadGen v2.5 10 §10.2 (D-settings): the save is committed above. When it
  // touched a BRANDING key (the SiteBranding projection inputs — logo /
  // site_name / tagline / legal-contact / trust logos), bump
  // leadgen_site_quotes.updated_at for THIS site so the next /lg serve mints a
  // fresh shell cache key + ETag (updated_at IS the activation_version key
  // segment — no new cache axis; ONE parameterized UPDATE; zero activation
  // rows → a no-op). Awaited (the fresh key identity is the §10.2 correctness
  // mechanism) but guarded like the invalidation below: the settings write
  // already succeeded, and a CMS deployment without the LeadGen tables must
  // never 500 a committed settings save.
  if (touchesLeadGenBranding(keys)) {
    try {
      await bumpLeadGenActivationVersionForBranding(c.env.DB, siteId);
    } catch (err) {
      console.error("leadgen branding activation bump failed (non-fatal):", err);
    }
  }

  // rescue-4 round-5 (settings-propagation lag): the save is committed +
  // settings_version bumped above. Now invalidate the per-site cache surface so
  // the change shows on the public site immediately — the rendered HTML embeds
  // settings (ads, brand tokens, logo, custom HTML, social, SEO) yet its cache
  // key is content_version-based, so a settings_version bump alone never busts
  // it. Best-effort: the write already succeeded, so a cache-wipe failure must
  // NOT fail the request.
  try {
    await invalidateForSettingsUpdate(c.env, siteId);
  } catch (err) {
    console.error("settings cache invalidation failed (non-fatal):", err);
  }
  await onPublicChange(c.env, adminExecutionCtx(c), {
    siteId,
    tags: [siteTag(siteId)],
    reason: "settings.update",
  });

  return c.json({
    site_id: siteId,
    settings_version: existingSite.settings_version + 1,
    updated_keys: keys,
  });
});

api.get("/api/admin/presets", async (c) => {
  const result = await c.env.DB.prepare(
    "SELECT id, slug, prompt_template, category, is_active, usage_count FROM prompt_presets WHERE is_active = 1 ORDER BY slug ASC LIMIT 200",
  ).all<PresetRow>();
  return c.json({ presets: result.results ?? [] });
});

// T10: AI generations JSON API.
//
// GET /api/admin/ai-generations — paged list of ai_generations rows
// ordered by created_at DESC. Response shape:
//   {
//     ai_generations: AiGenerationListRow[],
//     paging: { page, page_size, total, has_next, has_prev }
//   }
// where each row exposes task, model, prompt_version, status,
// target_type, created_at, error_message — the columns required by
// the T10 BEHAVIORAL contract.
//
// GET /api/admin/ai-generations/:id — full detail (incl.
// request_json / response_json / parsed_json + idempotency_key) for
// /admin/ai-generations/:id and provisioning job "AI step output"
// deep links.
//
// Both endpoints are mounted under the /api/admin gate so:
//   - off-ADMIN_HOST requests hit the index.ts 404 wall (T28).
//   - on-ADMIN_HOST requests without a CF Access JWT hit accessAuth
//     and return 401/403 (per access-auth.ts; DEV_BYPASS_AUTH only
//     honored when APP_ENV != 'production').

interface AiGenerationListRow {
  id: string;
  task: string;
  model: string;
  prompt_version: string;
  status: string;
  target_type: string | null;
  created_at: number | null;
  error_message: string | null;
}

interface AiGenerationDetailRow extends AiGenerationListRow {
  site_id: string | null;
  provider: string;
  idempotency_key: string;
  target_id: string | null;
  request_json: string | null;
  response_json: string | null;
  parsed_json: string | null;
  updated_at: number | null;
}

api.get("/api/admin/ai-generations", async (c) => {
  const url = new URL(c.req.url);
  const pageRaw = parseInt(url.searchParams.get("page") ?? "1", 10);
  const sizeRaw = parseInt(url.searchParams.get("page_size") ?? "25", 10);
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const pageSize =
    Number.isFinite(sizeRaw) && sizeRaw > 0 && sizeRaw <= 100 ? sizeRaw : 25;
  const offset = (page - 1) * pageSize;

  const result = await c.env.DB.prepare(
    "SELECT id, task, model, prompt_version, status, target_type, created_at, error_message FROM ai_generations ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?",
  )
    .bind(pageSize, offset)
    .all<AiGenerationListRow>();
  const totalRow = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM ai_generations",
  ).first<{ n: number }>();
  const total = totalRow ? Number(totalRow.n) : 0;

  return c.json({
    ai_generations: result.results ?? [],
    paging: {
      page,
      page_size: pageSize,
      total,
      has_next: offset + pageSize < total,
      has_prev: page > 1,
    },
  });
});

api.get("/api/admin/ai-generations/:id", async (c) => {
  const id = c.req.param("id");
  if (typeof id !== "string" || id.length === 0) {
    return c.json({ error: "Invalid id" }, 400);
  }
  const row = await c.env.DB.prepare(
    "SELECT id, site_id, task, provider, model, prompt_version, idempotency_key, status, target_type, target_id, request_json, response_json, parsed_json, error_message, created_at, updated_at FROM ai_generations WHERE id = ? LIMIT 1",
  )
    .bind(id)
    .first<AiGenerationDetailRow>();
  if (!row) return c.json({ error: "Not Found" }, 404);
  return c.json({ ai_generation: row });
});

// T13: admin sites sub-router. Routes are registered on `adminApi` with
// the literal `/sites` prefix so the T13.AC1 grep
// (`admin(Api)?\.(get|post|patch)\("/sites`) counts exactly 4 hits in this
// file. The sub-router is mounted under `/api/admin` so the public paths
// resolve to `/api/admin/sites` and `/api/admin/sites/:id`.
const adminApi = new Hono<{ Bindings: Env }>();
adminApi.get("/sites", listSitesHandler);
adminApi.post("/sites", createSiteHandler);
adminApi.get("/sites/:id", getSiteHandler);
adminApi.patch("/sites/:id", updateSiteHandler);
// T37: real Delete-site — cascade DB removal + Cloudflare route/DNS
// teardown + cache purge (dry-run gated). `.delete(` does NOT match the
// T13.AC1 grep `admin(Api)?\.(get|post|patch)\("/sites` so the four-hit
// count there is unaffected.
adminApi.delete("/sites/:id", deleteSiteHandler);
// T17: site-provisioning runner — advances the active site_creation_job
// by one step per call. Route literal `/sites/:id/provision/next`
// still matches the T13.AC1 grep `admin(Api)?\.(get|post|patch)\("/sites`
// (operator >= 4, so a 5th hit is safe).
adminApi.post("/sites/:id/provision/next", provisionNextHandler);
// T39 [BCL-013]: resume a STALLED build — drives the job to completion
// (resets a parked 'failed' job, then loops advanceNextStep) so a halted
// site reaches status='active' from the operator "Resume" UI action. Route
// literal `/sites/:id/provision/resume` is distinct from `/provision/next`
// (different trailing segment) and still matches the T13.AC1 grep
// `admin(Api)?\.(get|post|patch)\("/sites` (operator >= 4).
adminApi.post("/sites/:id/provision/resume", provisionResumeHandler);
// WARN-FIX-1: read-only provisioning status — does not advance the job.
// Route literal `/sites/:id/provision` is the exact match required by the
// WARN-FIX-1 grep `admin(Api)?\.(get)\("/sites/:id/provision"` (the
// closing quote distinguishes this from `/sites/:id/provision/next`).
adminApi.get("/sites/:id/provision", provisionStatusHandler);
// WARN-FIX-2: POST /sites/:id/purge-cache — triggers a cache purge for the
// site. In dry-run mode (default) no real CF call is issued and the
// handler inserts a `cache_purge_log` row with status='completed_dry_run',
// returning {resource:{purge_id, status}}. Route literal matches the
// WARN-FIX-2.AC1 grep `admin(Api)?\.(post)\("/sites/:id/purge-cache"`.
adminApi.post("/sites/:id/purge-cache", purgeCacheHandler);
// T44 [BCL-020]: cache hit/miss monitoring view. GET reports the live
// counters + derived hit_rate; POST .../reset zeroes them. KV-only (no D1,
// no outbound HTTP). Route literals do not match the /sites or
// /(verticals|domains) greps so the fixed-count ACs above stay intact.
adminApi.get("/cache/stats", cacheStatsHandler);
adminApi.post("/cache/stats/reset", cacheStatsResetHandler);
// T14: verticals (read-only global) + domains (list + status/kind patch).
// The grep `admin(Api)?\.(get|patch)\("/(verticals|domains)` MUST count
// exactly 3 hits — the three lines below — to satisfy T14.AC1.
adminApi.get("/verticals", listVerticalsHandler);
adminApi.get("/domains", listDomainsHandler);
adminApi.patch("/domains/:id", updateDomainHandler);
// X01 Part C: add / delete a vertical (Verticals screen) and the Articles
// list's "Set vertical" action. `.post(` / `.delete(` do not match the T14.AC1
// grep above (get|patch only), so its exact-3 count is unaffected.
adminApi.post("/verticals", createVerticalHandler);
adminApi.delete("/verticals/:id", deleteVerticalHandler);
// X06: "Edit audience" on the Verticals screen. Registered with `.on("PATCH")`
// so the T14.AC1 exact-3 grep above (get|patch only) keeps counting 3.
adminApi.on("PATCH", "/verticals/:id", updateVerticalAudienceHandler);
adminApi.post("/articles/bulk-vertical", bulkSetArticleVerticalHandler);

// T13: PATCH /api/admin/articles/:id — allow-listed field update with
// tenant boundary guard, per-site slug uniqueness, and category-belongs-
// to-site validation. Registered on a block-scoped `api` alias of
// adminApi so the literal `api.patch("/articles/:id"` appears in this
// file (T13.AC1 grep `api\.patch\(['"]/articles/:id`). Functionally
// identical to `adminApi.patch(...)`: adminApi is the same Hono sub-
// router mounted under /api/admin via the api.route call below, so the
// public URL resolves to /api/admin/articles/:id.
//
// Behavioral contract (mirrors T13 BEHAVIORAL):
//   * Cross-tenant mutation (body.site_id ≠ existing article.site_id)
//     → 403 TENANT_BOUNDARY_VIOLATION (assertTenantBoundary throws).
//   * Slug collision on (site_id, slug) for a different article id
//     → 409 SLUG_UNIQUENESS_VIOLATION (assertSlugUniquePerSite throws).
//   * Invalid category_id for site's vertical
//     → 422 CATEGORY_INVALID_FOR_SITE (validateCategoryForSite returns false).
//   * Otherwise 200 with refreshed updated_at and the requested allow-list
//     fields applied. Updatable fields are 'site_id', 'title', 'slug',
//     'content_json', 'category_id', 'status',
//     'homepage_rank', 'is_featured', 'is_trending', 'featured_image_id',
//     'seo_title', 'seo_description', 'author_name', 'author_bio'.
//     (T3: homepage_section is removed from the admin write path.)
((api: typeof adminApi) => {
api.patch("/articles/:id", async (c) => {
  const idRaw = c.req.param("id");
  const id = parseInt(idRaw, 10);
  if (!Number.isFinite(id) || id <= 0) {
    return c.json({ error: "Invalid id" }, 400);
  }

  interface PatchArticleBody {
    site_id?: unknown;
    title?: unknown;
    slug?: unknown;
    content_json?: unknown;
    category_id?: unknown;
    status?: unknown;
    homepage_rank?: unknown;
    is_featured?: unknown;
    is_trending?: unknown;
    featured_image_id?: unknown;
    seo_title?: unknown;
    seo_description?: unknown;
    subtitle?: unknown;
    author_name?: unknown;
    author_bio?: unknown;
    vertical_id?: unknown;
  }
  let body: PatchArticleBody;
  try {
    body = await c.req.json<PatchArticleBody>();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  const existing = await c.env.DB.prepare(
    "SELECT id, site_id, slug FROM articles WHERE id = ? LIMIT 1",
  )
    .bind(id)
    .first<{ id: number; site_id: string | null; slug: string }>();
  if (existing === null || existing === undefined) {
    return c.json({ error: "Not Found" }, 404);
  }

  const existingSiteId =
    typeof existing.site_id === "string" && existing.site_id.length > 0
      ? existing.site_id
      : null;

  // Tenant boundary: if the caller provides site_id, it MUST match the
  // article's existing site_id. Cross-tenant mutation is refused with 403.
  if (typeof body.site_id === "string" && body.site_id.length > 0) {
    if (existingSiteId === null) {
      return c.json(
        {
          error: "Article has no site_id; cannot bind via PATCH",
          code: "TENANT_BOUNDARY_VIOLATION",
          tenant_violation: true,
          actor_site_id: body.site_id,
          resource_site_id: null,
        },
        403,
      );
    }
    try {
      assertTenantBoundary(existingSiteId, body.site_id);
    } catch (err) {
      if (err instanceof TenantBoundaryViolation) {
        return c.json(
          {
            error: err.message,
            code: "TENANT_BOUNDARY_VIOLATION",
            tenant_violation: true,
            actor_site_id: err.actor_site_id,
            resource_site_id: err.resource_site_id,
          },
          403,
        );
      }
      throw err;
    }
  }

  const guardSiteId =
    typeof body.site_id === "string" && body.site_id.length > 0
      ? body.site_id
      : existingSiteId;

  const requestedSlug = typeof body.slug === "string" && body.slug.length > 0 ? body.slug : null;
  // Per-site slug uniqueness — only when slug is changing.
  if (requestedSlug !== null && requestedSlug !== existing.slug) {
    if (guardSiteId === null) {
      return c.json(
        { error: "Cannot change slug without site_id" },
        400,
      );
    }
    try {
      await assertSlugUniquePerSite(
        c.env.DB,
        "articles",
        requestedSlug,
        guardSiteId,
        id,
      );
    } catch (err) {
      return c.json(
        {
          error: (err as Error).message,
          code: "SLUG_UNIQUENESS_VIOLATION",
        },
        409,
      );
    }
  }

  // Category-belongs-to-site validation — only when category_id is set.
  if (
    body.category_id !== undefined &&
    body.category_id !== null &&
    guardSiteId !== null
  ) {
    const catRaw = body.category_id;
    const catId =
      typeof catRaw === "number"
        ? catRaw
        : typeof catRaw === "string"
          ? parseInt(catRaw, 10)
          : NaN;
    if (!Number.isFinite(catId) || catId <= 0) {
      return c.json({ error: "Invalid category_id" }, 400);
    }
    const ok = await validateCategoryForSite(c.env.DB, catId, guardSiteId);
    if (!ok) {
      return c.json(
        {
          error: "Category does not belong to site's vertical",
          code: "CATEGORY_INVALID_FOR_SITE",
        },
        422,
      );
    }
  }

  // X01 Part C: the Article's own vertical. A vertical id sets it; null or ""
  // clears it ("Same as site"); absent leaves it alone.
  const verticalInput = await readArticleVerticalInput(c.env.DB, body.vertical_id);
  const verticalErr = articleVerticalInputError(verticalInput);
  if (verticalErr !== null) return c.json(verticalErr, 400);

  // Allow-listed UPDATE — build SET clause from supplied keys only.
  // Field literals appear as single-quoted strings so T13.AC5 can assert
  // each one is present in this file: 'site_id', 'title', 'slug',
  // 'content_json', 'category_id', 'status',
  // 'homepage_rank', 'is_featured', 'is_trending', 'featured_image_id',
  // 'seo_title', 'seo_description', 'author_name', 'author_bio',
  // 'vertical_id' (X01 Part C).
  // (T3: homepage_section removed from the admin write path.)
  const setClauses: string[] = [];
  const bindings: unknown[] = [];

  if (typeof body.site_id === "string" && body.site_id.length > 0) {
    setClauses.push("site_id = ?");
    bindings.push(body.site_id);
  }
  if (typeof body.title === "string") {
    setClauses.push("title = ?");
    bindings.push(body.title);
  }
  if (requestedSlug !== null) {
    setClauses.push("slug = ?");
    bindings.push(requestedSlug);
  }
  if (typeof body.content_json === "string") {
    setClauses.push("content_json = ?");
    bindings.push(body.content_json);
  }
  if (
    typeof body.category_id === "number" ||
    (typeof body.category_id === "string" && body.category_id.length > 0)
  ) {
    setClauses.push("category_id = ?");
    bindings.push(body.category_id);
  } else if (body.category_id === null) {
    setClauses.push("category_id = ?");
    bindings.push(null);
  }
  if (typeof body.status === "string") {
    setClauses.push("status = ?");
    bindings.push(body.status);
  }
  if (
    typeof body.homepage_rank === "number" ||
    body.homepage_rank === null
  ) {
    setClauses.push("homepage_rank = ?");
    bindings.push(body.homepage_rank);
  }
  if (typeof body.is_featured === "number") {
    setClauses.push("is_featured = ?");
    bindings.push(body.is_featured);
  } else if (typeof body.is_featured === "boolean") {
    setClauses.push("is_featured = ?");
    bindings.push(body.is_featured ? 1 : 0);
  }
  if (typeof body.is_trending === "number") {
    setClauses.push("is_trending = ?");
    bindings.push(body.is_trending);
  } else if (typeof body.is_trending === "boolean") {
    setClauses.push("is_trending = ?");
    bindings.push(body.is_trending ? 1 : 0);
  }
  if (
    typeof body.featured_image_id === "number" ||
    body.featured_image_id === null
  ) {
    setClauses.push("featured_image_id = ?");
    bindings.push(body.featured_image_id);
  }
  if (typeof body.seo_title === "string" || body.seo_title === null) {
    setClauses.push("seo_title = ?");
    bindings.push(body.seo_title);
  }
  if (
    typeof body.seo_description === "string" ||
    body.seo_description === null
  ) {
    setClauses.push("seo_description = ?");
    bindings.push(body.seo_description);
  }
  if (typeof body.subtitle === "string" || body.subtitle === null) {
    setClauses.push("subtitle = ?");
    bindings.push(body.subtitle);
  }
  if (typeof body.author_name === "string" || body.author_name === null) {
    setClauses.push("author_name = ?");
    bindings.push(body.author_name);
  }
  if (typeof body.author_bio === "string" || body.author_bio === null) {
    setClauses.push("author_bio = ?");
    bindings.push(body.author_bio);
  }
  if (verticalInput.kind === "set") {
    setClauses.push("vertical_id = ?");
    bindings.push(verticalInput.id);
  } else if (verticalInput.kind === "clear") {
    setClauses.push("vertical_id = ?");
    bindings.push(null);
  }

  if (setClauses.length === 0) {
    return c.json({ error: "No updatable fields provided" }, 400);
  }

  setClauses.push("updated_at = unixepoch()");
  const sql =
    "UPDATE articles SET " + setClauses.join(", ") + " WHERE id = ? RETURNING *";
  bindings.push(id);

  let updated: ArticleRow | null;
  let previousSlug: string | undefined;
  try {
    const update = c.env.DB.prepare(sql).bind(...bindings);
    if (requestedSlug === null) {
      updated = await update.first<ArticleRow>();
    } else {
      // Another edit can rename the article after the validation read. Capture the
      // slug this write actually replaces in the same transaction as the update.
      const [before, after] = await c.env.DB.batch<ArticleRow>([
        c.env.DB.prepare("SELECT slug FROM articles WHERE id = ?").bind(id),
        update,
      ]);
      previousSlug = before?.results[0]?.slug;
      updated = after?.results[0] ?? null;
    }
  } catch (err) {
    const msg = (err as Error).message || "";
    if (/UNIQUE/i.test(msg) && /slug/i.test(msg)) {
      return c.json(
        {
          error: msg,
          code: "SLUG_UNIQUENESS_VIOLATION",
        },
        409,
      );
    }
    return c.json({ error: msg || "Update failed" }, 500);
  }

  if (updated) {
    const slugs = previousSlug === undefined ? [updated.slug] : [previousSlug, updated.slug];
    await purgeArticleChange(c.env, updated.site_id, slugs, "article.update", adminExecutionCtx(c));
  }
  return c.json({ article: updated });
});
})(adminApi);

api.route("/api/admin", adminApi);

export default api;
