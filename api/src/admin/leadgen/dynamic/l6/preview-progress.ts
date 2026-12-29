// W2-I: the editor's "Preview in" a funnel (POST /sections/preview with frame_context and match_live,
// studio/preview.ts previewRequestBody) runs no visitor script, so the frame's dyn progress host stayed
// empty and only Back showed. This reads what the visitor progress pack reads — the quote's saved progress
// settings, the version's screens in visitor order (pop-ups left out) and the funnel theme's Visuals
// colours — and has the server draw the same progress on the edited screen. Requests without match_live
// (every other preview caller) keep their bytes.
import { dynThemeCss, funnelOwnDyn } from "../../../../public/leadgen/designs/theme-dyn";
import { winningThemeId, type EffectiveTokens } from "../../../../public/leadgen/designs/theme";
import { getThemeRecord } from "../../../../public/leadgen/designs/theme-store";
import { ensureDynamicRegistered } from "../../../../public/leadgen/dynamic";
import { progressArea, type ProgressSettings } from "../../../../public/leadgen/dynamic/l6/progress-area";
import { hasEmptyDynProgressHost, withDynProgressPreview, type PreviewColours } from "../../../../public/leadgen/dynamic/l6/progress-preview";
import { parseJsonColumn } from "../../offers-handlers";

type Frame = {
  quotePublicId: string; funnelPublicId: string; variantPublicId: string | null;
  composition: { effectiveTokens: EffectiveTokens } | null;
};
type Context = { db: D1Database; cache: KVNamespace; body: Record<string, unknown>; frame: Frame | null; current: string; counterNumber?: number; hideBar?: boolean };

const OLD_SCHEMA = /no such (?:table|column)/i;

/** The composed preview page with its dyn progress drawn; the page unchanged when nothing applies. */
export async function withPreviewProgress(html: string, ctx: Context): Promise<string> {
  const { body, frame } = ctx;
  if (body["match_live"] !== true || !frame?.composition || !hasEmptyDynProgressHost(html)) return html;
  let read: Awaited<ReturnType<typeof readProgress>>;
  try {
    read = await readProgress(ctx.db, frame);
  } catch (error) {
    // An older schema without the progress area or page/slot columns draws nothing extra.
    if (OLD_SCHEMA.test(String(error) + String((error as Error)?.cause ?? ""))) return html;
    throw error;
  }
  // A screen not (yet) in this version has no visitor drawing: keep the earlier preview.
  if (!read || !read.screens.includes(ctx.current)) return html;
  const themeId = winningThemeId(parseJsonColumn(read.themeJson), parseJsonColumn(read.overridesJson));
  const record = themeId !== null ? await getThemeRecord(ctx.cache, themeId) : null;
  const colours = visualsColours(dynThemeCss(record, frame.composition.effectiveTokens.roles, funnelOwnDyn(read.themeJson)));
  let settings = read.settings;
  if (ctx.hideBar !== undefined) {
    // Only the current screen is drawn. Leave the step count and counter visibility alone.
    const hidden = ctx.hideBar ? [ctx.current] : [];
    settings = settings?.sections
      ? { ...settings, sections: { ...settings.sections, hide_on: hidden } }
      : { ...settings, counter: { ...(settings?.counter ?? { hide_on: [] }), bar_hide_on: hidden } };
  }
  return withDynProgressPreview(html, settings, read.screens, ctx.current, colours, ctx.counterNumber);
}

async function readProgress(db: D1Database, frame: Frame) {
  ensureDynamicRegistered();
  const owner = await db.prepare(`
    SELECT q.id AS quote_id, v.id AS variant_id, f.theme_json, v.frame_overrides_json
    FROM leadgen_funnels f JOIN leadgen_quotes q ON q.id = f.quote_id
    LEFT JOIN leadgen_funnel_variants v ON v.funnel_id = f.id AND v.public_id = ?2
    WHERE f.public_id = ?1`).bind(frame.funnelPublicId, frame.variantPublicId ?? "")
    .first<{ quote_id: number; variant_id: number | null; theme_json: string | null; frame_overrides_json: string | null }>();
  if (!owner) return null;
  const row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'progress'")
    .bind(owner.quote_id).first<{ json: string }>();
  const settings = (progressArea.project(parseJsonColumn(row?.json ?? null)) ?? undefined) as ProgressSettings | undefined;
  // The Progress tab's placement order (progress-handlers.ts selectPlacements) for this one version:
  // quote-owned (shared first page) placements first, then the version's pages, slots and positions.
  const { results } = await db.prepare(`
    SELECT s.public_id AS id
    FROM leadgen_funnel_variant_sections p
    JOIN leadgen_sections s ON s.id = p.section_id
    LEFT JOIN leadgen_funnel_pages page ON page.id = p.page_id
    LEFT JOIN leadgen_funnel_page_slots slot ON slot.id = p.slot_id
    WHERE (p.quote_id = ?1 OR p.variant_id = ?2) AND COALESCE(s.display_mode, 'screen') <> 'popup'
    ORDER BY p.variant_id, COALESCE(page.position, p.position), slot.position, p.position, s.id`)
    .bind(owner.quote_id, owner.variant_id ?? -1).all<{ id: string }>();
  const screens: string[] = [];
  for (const { id } of results ?? []) if (!screens.includes(id)) screens.push(id);
  return { settings, screens, themeJson: owner.theme_json, overridesJson: owner.frame_overrides_json };
}

/**
 * What client/core.ts themeColor reads on the visitor page: the computed `--lg-dyn-visuals-<token>` the
 * funnel's dyn theme sheet (serve.ts dynamicRuntimeTags → dynThemeCss) declares, with its var() references
 * resolved through the same sheet's declarations.
 */
export function visualsColours(sheet: string): PreviewColours {
  const declared = new Map<string, string>();
  for (const [, name, value] of sheet.matchAll(/(--[\w-]+):([^;{}]+)/g)) if (!declared.has(name!)) declared.set(name!, value!.trim());
  const resolve = (value: string, depth = 0): string => {
    const ref = /^var\((--[\w-]+)\s*(?:,\s*(.*))?\)$/.exec(value);
    if (!ref || depth > 8) return value;
    const next = declared.get(ref[1]!);
    return next !== undefined ? resolve(next, depth + 1) : resolve((ref[2] ?? "").trim(), depth + 1);
  };
  const colours: PreviewColours = {};
  for (const token of ["line", "labels", "track"] as const) {
    const value = declared.get(`--lg-dyn-visuals-${token}`);
    if (value !== undefined) colours[token] = resolve(value);
  }
  return colours;
}
