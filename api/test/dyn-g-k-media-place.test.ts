// G-K J1: "Answer media > Place" on icon and image answer cards must show in
// the Studio canvas and the quote preview, which run no client script.
// G-K J2: admin previews ask for plain /media/ pictures; visitor pages keep
// their /cdn-cgi/image/ addresses.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { configureImageTransforms } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import preview, { signPreviewToken } from "../src/preview";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { mediaCss } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { L2_KEYS } from "../src/public/leadgen/dynamic/l2/shared/types";
import { parseHtml } from "./helpers/mini-dom";

afterEach(() => configureImageTransforms(undefined));

const API = "/api/admin/leadgen";
const photo = "2026/12/08/trail.png";

function iconCards(media?: Record<string, unknown>) {
  return {
    type: "IconCardAnswerGrid", question_id: "q_icons", question_key: "icons", internal_field: "icons",
    answer_type: "enum", props: { label: "Do you walk?", ...(media && { dyn: { [L2_KEYS.media]: media } }) },
    choices: ["Walking", "Hiking"].map((label, i) => ({ label, value: label, analytics_id: `icon_${i}`, icon: "shield" })),
  };
}

function imageCards(media?: Record<string, unknown>) {
  return {
    type: "ImageCardAnswerGrid", question_id: "q_images", question_key: "images", internal_field: "images",
    answer_type: "enum", props: { label: "Pick a reward", ...(media && { dyn: { [L2_KEYS.media]: media } }) },
    choices: ["Walking", "Hiking"].map((label, i) => ({
      label, value: label, analytics_id: `img_${i}`, imageMediaId: photo, image_alt: `${label} trail`,
    })),
  };
}

function grid(html: string, id: string) {
  return parseHtml(html).querySelector(`[data-question-id="${id}"]`)!;
}

describe("J1 server-rendered placement", () => {
  it("writes the chosen place, size and bleed on the card grid itself", () => {
    const design = getFunnelDesign("default");
    const icons = grid(renderComponent(iconCards({ place: "left", size: "m" }) as never, design), "q_icons");
    expect(icons.getAttribute("class")).toContain("lg-card-grid");
    expect(icons.getAttribute("data-l2-place")).toBe("left");
    expect(icons.getAttribute("data-l2-size")).toBe("m");
    expect(icons.hasAttribute("data-l2-bleed")).toBe(false);
    const images = grid(renderComponent(imageCards({ place: "right", size: "xl", bleed: true }) as never, design), "q_images");
    expect(images.getAttribute("data-l2-place")).toBe("right");
    expect(images.getAttribute("data-l2-size")).toBe("xl");
    expect(images.hasAttribute("data-l2-bleed")).toBe(true);
  });

  it("leaves cards without answer media byte-identical and ignores an unsaveable setting", () => {
    const design = getFunnelDesign("default");
    const plain = renderComponent(iconCards() as never, design);
    expect(plain).not.toContain("data-l2-");
    expect(renderComponent(iconCards({ place: "bottom", size: "m" }) as never, design)).toBe(plain);
  });
});

function stubEnv(): Env {
  return {
    DB: {} as D1Database, CACHE: {} as KVNamespace, MEDIA: {} as R2Bucket, APP_ENV: "test",
    ADMIN_HOST: "cms.kodigital.app", ADMIN_BASE_URL: "https://cms.kodigital.app", ADMIN_BASE_PATH: "/admin",
    DEV_BYPASS_AUTH: "true", LEADGEN_CONFIG_SIGNING_KEY: "test-only-signing-key",
  } as unknown as Env;
}

async function canvas(components: unknown[]) {
  // The exact body the Studio canvas sends (ui-section-studio renderCanvasNow).
  const res = await admin.request(`${API}/sections/preview`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      content_json: JSON.stringify({ components }), viewport: "mobile", headline: "", subheadline: "",
      sim: { state: "selected", answers: {} },
    }),
  }, stubEnv());
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { preview: { css: string; html: string } }).preview;
}

describe("J1 + J2 Studio canvas (POST /sections/preview)", () => {
  it("draws icon cards with the icon on the left and picture cards with the picture on the right", async () => {
    const shown = await canvas([iconCards({ place: "left", size: "m" }), imageCards({ place: "right", size: "xl" })]);
    expect(grid(shown.html, "q_icons").getAttribute("data-l2-place")).toBe("left");
    expect(grid(shown.html, "q_images").getAttribute("data-l2-place")).toBe("right");
    expect(shown.css).toContain(mediaCss());
  });

  it("adds no answer-media rules to a section that does not use them", async () => {
    const shown = await canvas([iconCards()]);
    expect(shown.css).not.toContain("data-l2-place");
  });

  it("shows answer-card pictures from plain /media/ while the visitor render keeps resized addresses", async () => {
    const shown = await canvas([imageCards()]);
    const src = grid(shown.html, "q_images").querySelector("img.lg-card-img")!.getAttribute("src");
    expect(src).toBe(`/media/${photo}`);
    expect(shown.html).not.toContain("/cdn-cgi/");
    expect(renderComponent(imageCards() as never, getFunnelDesign("default"))).toContain(`/cdn-cgi/image/`);
  });
});

// --- quote preview (POST /variants/:id/preview) on a node:sqlite D1 -----------

type Statement = { run(...p: unknown[]): unknown; get(...p: unknown[]): unknown; all(...p: unknown[]): unknown[] };
type Sqlite = { prepare(sql: string): Statement; [method: string]: unknown };
const RUN_SCRIPT = "exec";

function runScript(sdb: Sqlite, sql: string): void {
  (sdb[RUN_SCRIPT] as (s: string) => void).call(sdb, sql);
}

function sqlite(): Sqlite | null {
  const getBuiltin = (process as unknown as { getBuiltinModule?: (name: string) => unknown }).getBuiltinModule;
  const mod = typeof getBuiltin === "function" ? getBuiltin("node:sqlite") as { DatabaseSync?: new (p: string) => Sqlite } : null;
  return mod?.DatabaseSync ? new mod.DatabaseSync(":memory:") : null;
}

function d1(sdb: Sqlite): D1Database {
  return {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...a: unknown[]) { binds = a; return stmt; },
        async first() { return sdb.prepare(sql).get(...binds) ?? null; },
        async all() { return { results: sdb.prepare(sql).all(...binds), success: true, meta: {} }; },
        async run() {
          const r = sdb.prepare(sql).run(...binds) as { changes?: number; lastInsertRowid?: number | bigint };
          return { success: true, meta: { changes: Number(r?.changes ?? 0), last_row_id: Number(r?.lastInsertRowid ?? 0) } };
        },
      };
      return stmt;
    },
    async batch(statements: Array<{ run(): Promise<unknown> }>) {
      const results: unknown[] = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    },
  } as unknown as D1Database;
}

function kv(): KVNamespace {
  const store = new Map<string, string>();
  return {
    async get(key: string) { return store.get(key) ?? null; },
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
    async put(key: string, value: string) { store.set(key, value); },
    async delete(key: string) { store.delete(key); },
    async list() { return { keys: [...store.keys()].map(name => ({ name })), list_complete: true, cursor: "" }; },
  } as unknown as KVNamespace;
}

const MIGRATIONS = [
  "0036_leadgen_core.sql", "0037_leadgen_analytics_mirror.sql", "0038_leadgen_revenue_infra.sql",
  "0039_leadgen_conversion_dedupe.sql", "0040_leadgen_runtime_context.sql", "0041_leadgen_frame_theme.sql",
  "0042_leadgen_pages.sql", "0043_leadgen_routing_rules.sql", "0044_leadgen_redirect_pct.sql",
  "0045_leadgen_persona_quota.sql", "0046_leadgen_rework_m1_variants.sql", "0047_leadgen_rework_m2_shared_pages.sql",
  "0048_leadgen_rework_m3_routing.sql", "0049_leadgen_rework_m4_m5_defaults_templates.sql",
  "0050_leadgen_rework_m6_grid_expansion.sql", "0051_leadgen_rework_m7_slider_collapse.sql",
  "0052_leadgen_rework_m9_address_fields.sql", "0053_leadgen_rework_m12_othergroup_retirement.sql",
];
const migrations = join(dirname(fileURLToPath(import.meta.url)), "../migrations");
const db = sqlite();

(db ? describe : describe.skip)("J1 + J2 quote preview (POST /variants/:id/preview)", () => {
  it("places the card media as chosen and shows pictures from plain /media/", async () => {
    const sdb = db!;
    runScript(sdb,
      "CREATE TABLE sites (id TEXT PRIMARY KEY, name TEXT, domain TEXT, vertical_slug TEXT, status TEXT, content_version INTEGER DEFAULT 1, settings_version INTEGER DEFAULT 1);" +
      "CREATE TABLE domains (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT, hostname TEXT, status TEXT);" +
      "CREATE TABLE media (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT);" +
      "CREATE TABLE site_settings (site_id TEXT, key TEXT, value TEXT);",
    );
    for (const file of MIGRATIONS) runScript(sdb, readFileSync(join(migrations, file), "utf8"));
    const env = { ...stubEnv(), DB: d1(sdb), CACHE: kv() } as Env;
    const init = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const created = await admin.request(`${API}/quotes`, init("POST", { quote_name: "G-K", activity: "quote_funnel", verticals: ["life"] }), env);
    expect(created.status, await created.clone().text()).toBe(201);
    const variant = ((await created.json()) as { funnels: Array<{ variants: Array<{ public_id: string }> }> }).funnels[0]!.variants[0]!.public_id;
    const publicId = mintPublicId("section");
    sdb.prepare(
      "INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, continue_mode, address_validation_enabled, status) VALUES (?, 'Cards', 'quote_funnel', 'life', 'Cards', ?, 'button', 0, 'active')",
    ).run(publicId, JSON.stringify({ components: [iconCards({ place: "left", size: "m" }), imageCards({ place: "right", size: "xl" })] }));
    const { id } = sdb.prepare("SELECT id FROM leadgen_sections WHERE public_id = ?").get(publicId) as { id: number };
    const put = await admin.request(`${API}/variants/${variant}`, init("PUT", { sections: [{ section_id: id }] }), env);
    expect(put.status, await put.clone().text()).toBe(200);

    const res = await admin.request(`${API}/variants/${variant}/preview`, init("POST", { mode: "section" }), env);
    expect(res.status, await res.clone().text()).toBe(200);
    const shown = ((await res.json()) as { preview: { css: string; html: string } }).preview;
    expect(grid(shown.html, "q_icons").getAttribute("data-l2-place")).toBe("left");
    expect(grid(shown.html, "q_images").getAttribute("data-l2-place")).toBe("right");
    expect(shown.css).toContain(mediaCss());
    expect(grid(shown.html, "q_images").querySelector("img.lg-card-img")!.getAttribute("src")).toBe(`/media/${photo}`);
    expect(shown.html).not.toContain("/cdn-cgi/");
  });
});

describe("J2 draft article preview (GET /preview/:id)", () => {
  it("shows article pictures from plain /media/", async () => {
    const secret = "preview-secret-test-only";
    const content = JSON.stringify({ blocks: [{ type: "image", data: { src: "2026/12/08/stage.png", alt: "Stage", width: 640, height: 360 } }] });
    const env = {
      PREVIEW_SECRET: secret,
      DB: { prepare: () => ({ bind: () => ({ first: async () => ({ content_json: content, status: "draft", article_id: 7 }) }) }) },
    } as unknown as Env;
    const token = await signPreviewToken(secret, { articleId: 7, versionId: 3, exp: Math.floor(Date.now() / 1000) + 600 });
    const res = await preview.request(`/preview/7?token=${encodeURIComponent(token)}`, {}, env);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('src="/media/2026/12/08/stage.png"');
    expect(html).not.toContain("/cdn-cgi/");
  });
});
