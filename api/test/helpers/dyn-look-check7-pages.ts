// Check 7 (S2 slice 3.7) drawing harness: one look saved through the real admin handler, one place drawn. Owner: "the
// sections are, in the CMS logic, a designless card, and the theme define the design language" — the look is saved on
// the funnel's saved theme (the design language) and the same card is drawn in the place under test.
// The I4 approach (test/dyn-look-i4-four-places.test.ts setup / saveLook / drawAll), copied here because the I4 test
// exports none of it: sqlite seeded from the committed production-config fixture, one newer-engine funnel with a saved
// theme picked at run time (no ids written here), the theme saved by PATCH /api/admin/leadgen/themes/:id {looks}
// through the real admin router, the card drawn by renderers().today (page, canvas) and adminRenderers().today
// (preview, Play). Canvas input as in I4: the CanvasTheme the Studio builds plus `looks` = the saved theme's looks.
import { isDeepStrictEqual } from "node:util";
import { vi } from "vitest";
import { snapshotToSql } from "../../scripts/dyn-guard/seed-sql";
import { previewRequestBody } from "../../src/admin/leadgen/studio/preview";
import type { CanvasTheme } from "../../src/admin/leadgen/ui-section-studio";
import admin from "../../src/admin/router";
import type { Env } from "../../src/env";
import { resolveTokens, type ThemeRecord } from "../../src/public/leadgen/designs/theme";
import type { ResolvedActivatedFunnel } from "../../src/public/leadgen/resolver";
import themes from "../fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { renderers, type Renderer } from "./dyn-look-base";
import { adminRenderers, type AdminRenderer } from "./dyn-look-preview";
import { ctxCapture, makeKvStub, settle } from "./leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./prod-config-fixture";
import { createDb, env as makeEnv, type SqliteDb } from "./x06-a2-sqlite";

const LG = "/api/admin/leadgen";
const THEMES_KEY = "lg-funnel-themes";

export const PLACES = ["page", "canvas", "preview", "play"] as const;
export type Place = (typeof PLACES)[number];

type Obj = Record<string, unknown>;
type Row = Record<string, string | number | null>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const parse = (text: unknown): unknown => typeof text === "string" && text !== "" ? JSON.parse(text) : null;

export interface Check7Harness {
  db: SqliteDb; env: Env; store: Map<string, string>; themesJson: string; themeId: string;
  funnel: Row; variant: Row; section: Row; input: ResolvedActivatedFunnel; body: Record<string, unknown>;
  /** The Preview pane's request (frame_context + match_live): the "preview" place. `body` is Play's. */
  paneBody: Record<string, unknown>;
  today: Renderer; admin: AdminRenderer;
  /** The saved theme record as the fixture holds it (no looks saved). */
  record: Obj;
}

// The request Play sends for one screen (studio/play.ts sectionBody + screenDocument), themed by its funnel (as I4).
// `pane`: the Preview pane's request instead — the editor opened from the funnel (studio/preview.ts: frame_context +
// match_live), which draws the frame around the section (S2-R6: the editor's frame view).
function playBody(section: Row, funnel: Row, variant: Row, pane = false): Record<string, unknown> {
  const content = section.content_json as string;
  const body = previewRequestBody({ content, designOverrides: parse(section.design_overrides_json), viewport: "mobile",
    funnelPublicId: pane ? funnel.public_id as string : null, ...(pane && { variantPublicId: variant.public_id as string }) });
  Object.assign(body, {
    ...(variant.funnel_design_id !== null && { design_id: variant.funnel_design_id }),
    section_public_id: section.public_id, headline: section.headline_text, subheadline: section.subheadline_text,
    continue_mode: section.continue_mode, address_validation_enabled: section.address_validation_enabled === 1,
    design_overrides: parse(section.design_overrides_json), continue_timing: parse(section.continue_timing_json),
    dyn: parse(section.dyn_json), display_mode: section.display_mode,
    ...(!pane && { runtime: true, theme_from: { funnel_public_id: funnel.public_id, variant_public_id: variant.public_id } }),
  });
  if (/"(conditional|continue_visible_when|requiredWhen)"/.test(content)) body.play_screen = true;
  return body;
}

async function adminCall(env: Env, method: string, path: string, data?: unknown): Promise<{ status: number; text: string }> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const res = await admin.request(LG + path, {
    method, headers: { "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data),
  }, env, ctx);
  await settle(promises);
  return { status: res.status, text: await res.text() };
}

/** The document a preview/Play reply draws: the runtime events document (both its sheets), else css + html. */
function replyDocument(text: string): string {
  const preview = (JSON.parse(text) as { preview?: Obj }).preview ?? {};
  return typeof preview.events_html === "string" ? preview.events_html
    : `<!doctype html><style>${String(preview.css ?? "")}</style>${String(preview.html ?? "")}`;
}

/** The canvas as the Studio frames it: the canvas document inside a page body (it is drawn into the Studio's frame). */
const canvasPage = (doc: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body>${doc}</body></html>`;

/** The card drawn in one place under the saved theme `record` (the stored themes are what the preview reads). */
export async function drawPlace(h: Check7Harness, place: Place, record: Obj): Promise<string> {
  for (const key of [...h.store.keys()]) if (key !== THEMES_KEY) h.store.delete(key);
  if (place === "page") return h.today.page(h.input, record);
  if (place === "canvas") {
    const design = h.today.design(h.variant.funnel_design_id as string | null);
    const tokens = resolveTokens(design, parse(h.funnel.theme_json) as Parameters<typeof resolveTokens>[1], null, record as unknown as ThemeRecord);
    const theme: CanvasTheme = Object.assign({ design: tokens.design, roles: tokens.roles }, { looks: record.looks as CanvasTheme["looks"] });
    return canvasPage(h.today.canvas(parse(h.section.content_json) as Parameters<Renderer["canvas"]>[0], design,
      { headline_text: h.section.headline_text as string, subheadline_text: h.section.subheadline_text as string }, theme));
  }
  return replyDocument(await h.admin[place](h.env.DB, h.env, place === "preview" ? h.paneBody : h.body));
}

let harness: Promise<Check7Harness> | undefined;
/** The fixture database, the picked funnel and both renderer sets; built once per run. */
export function setup(): Promise<Check7Harness> {
  return harness ??= (async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("No external requests")));
    const db = createDb();
    (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
    const env = makeEnv(db);
    const { kv, store } = makeKvStub();
    // A save's cache purge lists by prefix; the shared stub's list ignores it and would wipe the themes key.
    env.CACHE = Object.assign(kv, {
      async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
      async list(o?: { prefix?: string }) {
        return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
      },
    });
    const themesJson = JSON.stringify(themes);
    store.set(THEMES_KEY, themesJson);
    let picked: { funnel: Row; themeId: string } | undefined;
    for (const funnel of db.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all() as Row[]) {
      const themeId = (parse(funnel.theme_json) as { theme_id?: unknown } | null)?.theme_id;
      if (typeof themeId !== "string" || !(themeId in themes)) continue;
      const engine = await adminCall(env, "GET", `/funnels/${encodeURIComponent(String(funnel.public_id))}/engine`);
      if (engine.status === 200 && (JSON.parse(engine.text) as { dyn_engine?: boolean }).dyn_engine === true) { picked = { funnel, themeId }; break; }
    }
    if (!picked) throw new Error("no newer-engine funnel with a saved theme in the fixture");
    const { funnel, themeId } = picked;
    const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY status='active' DESC, id").get(funnel.id) as Row;
    const section = db.prepare(`SELECT s.* FROM leadgen_funnel_variant_sections v JOIN leadgen_sections s ON s.id=v.section_id
      WHERE v.variant_id=? ORDER BY length(s.content_json) DESC, s.id`).get(variant.id) as Row;
    const site = db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id)
      ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
    const [{ today }, { today: adminToday }] = await Promise.all([renderers(), adminRenderers()]);
    const input = await today.resolve(env.DB, site, funnel, variant);
    return { db, env, store, themesJson, themeId, funnel, variant, section, input, body: playBody(section, funnel, variant), paneBody: playBody(section, funnel, variant, true),
      today, admin: adminToday, record: (themes as Record<string, Obj>)[themeId]! };
  })();
}

/** Saves `look` for `role` on the funnel's saved theme through the real PATCH /themes/:id handler (from the fixture's
 *  themes each time); the stored record, or why not. */
export async function saveLook(h: Check7Harness, role: string, look: Obj): Promise<Obj | string> {
  h.store.set(THEMES_KEY, h.themesJson);
  const res = await adminCall(h.env, "PATCH", `/themes/${encodeURIComponent(h.themeId)}`, { looks: { [role]: look } });
  if (res.status !== 200) return `the theme save was refused (${res.status} ${res.text.slice(0, 160)})`;
  const record = (JSON.parse(h.store.get(THEMES_KEY)!) as Record<string, Obj>)[h.themeId];
  const stored = isObj(record?.looks) ? record.looks[role] : undefined;
  return record && isDeepStrictEqual(stored, look) ? record
    : `the theme save kept ${JSON.stringify(stored ?? null)} instead of ${JSON.stringify(look)}`;
}

/** Puts the fixture's themes back and closes the database (afterAll). */
export async function teardown(): Promise<void> {
  vi.unstubAllGlobals();
  const h = await harness?.catch(() => undefined);
  if (!h) return;
  h.store.set(THEMES_KEY, h.themesJson);
  h.db.close();
}
