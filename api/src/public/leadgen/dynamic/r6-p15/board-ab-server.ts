import type { Context } from "hono";
import type { Env } from "../../../../env";
import type { LeadgenFunnelVariantRow } from "../../../../admin/leadgen/db-types";
import { themeRecordExists } from "../../designs/theme-store";
import { engineSwitchRefusal, rowAfterSave } from "../../look/engine-guard";
import { registerDynAdminRoute } from "../registry";
import { AB_KINDS, type AbKind } from "./board-ab-model";

declare module "hono" {
  interface ContextVariableMap { p15BoardChangedQuote?: number }
}

type Admin = Context<{ Bindings: Env }>;
type Scalar = string | number | null;
interface Arm {
  id: number;
  public_id: string;
  content_version: number;
  theme_id: string | null;
  frame_template_id: number | null;
  sections: string;
}
interface Funnel {
  id: number;
  public_id: string;
  quote_id: number;
  test: string | null;
  first_test: string | null;
  test_status: string | null;
  earlier: string | null;
  kinds: string | null;
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const NEXT = "_next";
const testForFunnel = `SELECT t.public_id FROM leadgen_funnel_ab_tests t WHERE t.funnel_id = f.id
  ORDER BY (t.status = 'running') DESC, t.id DESC LIMIT 1`;
const armForFunnel = `SELECT v.id FROM leadgen_funnel_variants v WHERE v.funnel_id = f.id AND v.status = 'active'
  ORDER BY v.variant_label, v.id LIMIT 1 OFFSET 1`;

async function abState(c: Admin) {
  const funnel = await c.env.DB.prepare(`SELECT f.id, f.public_id, f.quote_id, (${testForFunnel}) AS test,
    (SELECT public_id FROM leadgen_funnel_ab_tests WHERE funnel_id=f.id ORDER BY id LIMIT 1) AS first_test,
    (SELECT status FROM leadgen_funnel_ab_tests WHERE public_id=(${testForFunnel})) AS test_status,
    (SELECT public_id FROM leadgen_funnel_ab_tests WHERE funnel_id=f.id AND id<(SELECT id FROM leadgen_funnel_ab_tests
      WHERE public_id=(${testForFunnel})) ORDER BY id DESC LIMIT 1) AS earlier,
    (SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=f.quote_id AND area='ab_editor') AS kinds
    FROM leadgen_funnels f WHERE f.public_id=?`).bind(c.req.param("id")).first<Funnel>();
  if (!funnel) return null;
  const { results: arms } = await c.env.DB.prepare(`SELECT v.id, v.public_id, v.content_version,
    json_extract(v.frame_overrides_json, '$.theme_id') AS theme_id, v.frame_template_id,
    (SELECT json_group_array(section_id) FROM (SELECT section_id FROM leadgen_funnel_variant_sections
      WHERE variant_id=v.id ORDER BY position, id)) AS sections
    FROM leadgen_funnel_variants v WHERE v.funnel_id=? AND v.status='active' ORDER BY v.variant_label,v.id LIMIT 2`)
    .bind(funnel.id).all<Arm>();
  const [a, b] = arms;
  // After a stopped test with no version B left, a choice is for the next test, which gets an ID of its own when version B is added.
  const scope = !funnel.test ? funnel.public_id : funnel.test_status === "stopped" && !b ? funnel.test + NEXT : funnel.test;
  const kinds = (funnel.kinds ? JSON.parse(funnel.kinds).kinds : null) as Record<string, AbKind> | null;
  const savedKinds = kinds ?? {};
  // A choice made before creating the first test belongs to that test alone.
  const differs = !b ? null : b.theme_id !== a?.theme_id ? "theme" : b.frame_template_id !== a?.frame_template_id ? "frame"
    : b.sections !== a?.sections ? "screens" : null;
  // A new test takes the choice made for it, or, while version B is still a plain copy, the kind that was shown until then.
  const kind = savedKinds[scope] ?? savedKinds[funnel.test ?? ""] ?? (funnel.test === funnel.first_test ? savedKinds[funnel.public_id]
    : savedKinds[funnel.earlier + NEXT] ?? (differs ? undefined : savedKinds[funnel.earlier ?? ""]));
  const inferred = differs ?? "theme";
  return { funnel, scope, a, b, kinds: savedKinds, view: {
    test: funnel.test, base: a?.public_id ?? null, arm: b?.public_id ?? null,
    kind: kind ?? null, inferred_kind: inferred, theme_id: b?.theme_id ?? null,
    frame_template_id: b?.frame_template_id ?? null,
    base_theme: a?.theme_id ?? null, base_frame: a?.frame_template_id ?? null,
  } };
}

const conflict = (c: Admin) => c.json({ error: "This funnel changed. Reload its A/B settings before saving." }, 409);

async function patchAb(c: Admin) {
  const data: unknown = await c.req.json().catch(() => null);
  if (!object(data) || !object(data.changes) || !object(data.previous)) return c.json({ error: "Choose a setting to save." }, 400);
  const { changes, previous } = data;
  const keys = Object.keys(changes);
  if (!keys.length || keys.some(k => !["kind", "theme_id", "frame_template_id"].includes(k) || !Object.hasOwn(previous, k)) ||
      (Object.hasOwn(changes, "kind") && keys.length !== 1)) return c.json({ error: "Choose a valid test setting." }, 400);
  const state = await abState(c);
  if (!state) return c.json({ error: "Funnel not found." }, 404);
  const { funnel, b, view } = state;
  if (data.test !== view.test || data.arm !== view.arm) return conflict(c);
  const stillCurrent = `EXISTS (SELECT 1 FROM leadgen_funnels f WHERE f.id=? AND (${testForFunnel}) IS ?
    AND (${armForFunnel}) IS ?)`;
  const expected = [funnel.id, view.test, b?.id ?? null];
  if ("kind" in changes) {
    if (changes.kind !== null && (typeof changes.kind !== "string" || !Object.hasOwn(AB_KINDS, changes.kind))) return c.json({ error: "Choose a test kind." }, 400);
    if (view.kind === changes.kind) return c.json(view);
    if (view.kind !== previous.kind) return conflict(c);
    // Numeric and public IDs come from the selected database row, never from a caller-provided JSON path.
    const path = "$.kinds." + state.scope;
    if (changes.kind === null) {
      // A choice made before the first experiment was saved under its funnel's ID.
      const fallback = funnel.test === funnel.first_test ? "$.kinds." + funnel.public_id : path;
      const fallbackValue = funnel.test === funnel.first_test ? state.kinds[funnel.public_id] : state.kinds[state.scope];
      const [remove] = await c.env.DB.batch([
        c.env.DB.prepare(`UPDATE leadgen_dyn_quote_settings SET json=json_remove(json, ?, ?), updated_at=datetime('now')
          WHERE quote_id=? AND area='ab_editor' AND json_extract(json, ?) IS ? AND json_extract(json, ?) IS ? AND ${stillCurrent}`)
          .bind(path, fallback, funnel.quote_id, path, state.kinds[state.scope] ?? null, fallback, fallbackValue ?? null, ...expected),
        c.env.DB.prepare(`DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='ab_editor'
          AND json_remove(json, '$.kinds')='{}' AND NOT EXISTS (SELECT 1 FROM json_each(json, '$.kinds'))`).bind(funnel.quote_id),
      ]);
      if (!remove?.meta.changes) return conflict(c);
      return c.json({ ...view, kind: null });
    }
    const write = await c.env.DB.prepare(`INSERT INTO leadgen_dyn_quote_settings(quote_id,area,json)
      SELECT ?, 'ab_editor', json_set('{}', ?, ?) WHERE ${stillCurrent}
      ON CONFLICT(quote_id,area) DO UPDATE SET json=json_set(leadgen_dyn_quote_settings.json, ?, ?), updated_at=datetime('now')
      WHERE json_extract(leadgen_dyn_quote_settings.json, ?) IS ?`)
      .bind(funnel.quote_id, path, changes.kind, ...expected, path, changes.kind, path, state.kinds[state.scope] ?? null).run();
    if (!write.meta.changes) return conflict(c);
    return c.json({ ...view, kind: changes.kind });
  }

  if (!b) return c.json({ error: "Add version B in this funnel's A/B test before saving its look." }, 409);
  const assignments: string[] = [];
  const args: Scalar[] = [];
  const setTheme = Object.hasOwn(changes, "theme_id");
  const setFrame = Object.hasOwn(changes, "frame_template_id");
  if (setTheme) {
    const picked = changes.theme_id;
    if (picked !== null && (typeof picked !== "string" || !await themeRecordExists(c.env.CACHE, picked))) {
      return c.json({ error: "Choose a saved theme." }, 400);
    }
    if (picked !== b.theme_id) {
      if (previous.theme_id !== b.theme_id) return conflict(c);
      assignments.push(picked === null
        ? "frame_overrides_json=NULLIF(json_remove(frame_overrides_json, '$.theme_id'), '{}')"
        : "frame_overrides_json=json_set(COALESCE(frame_overrides_json, '{}'), '$.theme_id', ?)");
      if (picked !== null) args.push(picked);
    }
  }
  if (setFrame) {
    const picked = changes.frame_template_id;
    if (picked !== null && (typeof picked !== "number" || !Number.isSafeInteger(picked) || !await c.env.DB
      .prepare("SELECT id FROM leadgen_frame_templates WHERE id=?").bind(picked).first())) {
      return c.json({ error: "Choose a saved page frame." }, 400);
    }
    if (picked !== b.frame_template_id) {
      if (previous.frame_template_id !== b.frame_template_id) return conflict(c);
      assignments.push("frame_template_id=?");
      args.push(picked);
    }
  }
  if (assignments.length) {
    // Fix round 2 (fix1d R-h, CONTRACT §6 rule 4): a version theme or page frame change that would switch the funnel's
    // engine is refused, as through PUT /variants/:id.
    const row = await c.env.DB.prepare("SELECT * FROM leadgen_funnel_variants WHERE id=?").bind(b.id).first<LeadgenFunnelVariantRow>();
    if (row) {
      let overrides: Record<string, unknown> = {};
      try { overrides = JSON.parse(row.frame_overrides_json || "{}") as Record<string, unknown>; } catch { /* stored text kept below */ }
      if (setTheme && changes.theme_id === null) delete overrides.theme_id;
      else if (setTheme) overrides.theme_id = changes.theme_id;
      const refused = await engineSwitchRefusal(c.env, { variants: [rowAfterSave(row, {
        ...(setTheme && { frame_overrides_json: Object.keys(overrides).length ? JSON.stringify(overrides) : null }),
        ...(setFrame && { frame_template_id: changes.frame_template_id }),
      })] });
      if (refused) return c.json(refused, 409);
    }
    const write = await c.env.DB.prepare(`UPDATE leadgen_funnel_variants SET ${assignments.join(", ")}, content_version=content_version+1
      WHERE id=? AND content_version=? AND ${stillCurrent}`).bind(...args, b.id, b.content_version, ...expected).run();
    if (!write.meta.changes) return conflict(c);
    c.set("p15BoardChangedQuote", funnel.quote_id);
  }
  return c.json({ ...view, ...changes });
}

async function patchLander(c: Admin) {
  const draft: unknown = await c.req.json().catch(() => null);
  if (!object(draft) || !Object.hasOwn(draft, "previous") ||
      Object.keys(draft).some(k => !["previous", "lander_hero_media_url"].includes(k))) return c.json({ error: "Choose a lander picture." }, 400);
  const picture = draft.lander_hero_media_url;
  if (picture !== null && (typeof picture !== "string" || !picture.startsWith("/media/") ||
      !await c.env.DB.prepare("SELECT id FROM media WHERE storage_key=? AND mime_type LIKE 'image/%'")
        .bind(picture.slice("/media/".length)).first())) return c.json({ error: "Choose an image from the media library." }, 400);
  const row = await c.env.DB.prepare(`SELECT v.id, f.quote_id, v.lander_hero_media_url AS before FROM leadgen_funnel_variants v
    JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE v.public_id=?`).bind(c.req.param("id")).first<{ id: number; quote_id: number; before: string | null }>();
  if (!row) return c.json({ error: "Version not found." }, 404);
  if (picture === row.before) return c.json({ lander_hero_media_url: picture });
  if (draft.previous !== row.before) return c.json({ error: "The lander picture changed. Reload before saving." }, 409);
  const write = await c.env.DB.prepare(`UPDATE leadgen_funnel_variants SET lander_hero_media_url=?, content_version=content_version+1
    WHERE id=? AND lander_hero_media_url IS ?`).bind(picture, row.id, row.before).run();
  if (!write.meta.changes) return c.json({ error: "The lander picture changed. Reload before saving." }, 409);
  c.set("p15BoardChangedQuote", row.quote_id);
  return c.json({ lander_hero_media_url: picture });
}

export function registerBoardAb(): void {
  const lane = "r6-p15", path = "r6-p15/funnels/:id/ab";
  registerDynAdminRoute({ lane, method: "PATCH", path: "r6-p15/quotes/:id/header",
    handler: async c => (await import("./board-header")).patchBoardHeader(c) });
  const publicChange = { quoteId: async (c: Admin) => c.get("p15BoardChangedQuote") ?? null };
  registerDynAdminRoute({ lane, method: "GET", path, handler: async c => {
    const state = await abState(c);
    return state ? c.json(state.view) : c.json({ error: "Funnel not found." }, 404);
  } });
  registerDynAdminRoute({ lane, method: "PATCH", path, handler: patchAb, publicChange });
  registerDynAdminRoute({ lane, method: "PATCH", path: "r6-p15/variants/:id/lander", handler: patchLander, publicChange });
}
