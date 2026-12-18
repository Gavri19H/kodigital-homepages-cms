// Slice 3.1c: no save switches a funnel's page engine (CONTRACT §6 rule 4: "any automatic switch" is out). Owner: "the
// sections are, in the CMS logic, a designless card, and the theme define the design language" — a save changes what a
// page shows, never which engine draws it. Only F5 "Move to the new engine" writes the engine marker
// (writeEngineMarker, draw-api §7), and that write does not come through here.
// Each guarded save names the rows it would store (EngineChange); the guard decides every affected funnel's engine on
// the stored rows and on those rows, both through decideEngine over the same inputs the visitor page uses (its served
// version's pages, buildPublicConfig, the winning saved theme's dyn groups, the frame's progress packs, the marker),
// and refuses the save (409) when any engine would differ, in either direction. Nothing is written here.
import type {
  LeadgenFunnelRow,
  LeadgenFunnelVariantRow,
  LeadgenQuoteRow,
  LeadgenSectionRow,
} from "../../../admin/leadgen/db-types";
import { buildPublicConfig } from "../config-dto";
import { registeredFrameProgressStyle, type EffectiveFrameConfig } from "../designs/frames";
import { getFunnelDesign, type FunnelDesign } from "../designs/registry";
import { winningThemeId, type ThemeRecord } from "../designs/theme";
import { getThemeRecord } from "../designs/theme-store";
import {
  dedupeSharedFirstPage,
  getBundleQuote,
  loadSharedPages,
  loadVariantPages,
  resolveQuoteDyn,
  resolveSavedFrameTemplateDefaultsFor,
  sectionsFromPages,
  singleControlAssignmentDims,
  type ResolvedFunnelPage,
} from "../resolver";
import { resolveFrameComposition } from "../serve";
import { decideEngine, readEngineMarker, type Engine } from "./engine";

/** The rows a save would store. A funnel whose stored inputs none of these touch is not affected. */
export interface EngineChange {
  /** Sections as the save would store them, wherever they are placed. */
  sections?: readonly LeadgenSectionRow[];
  /** A section added to one version's own pages, or put there in place of section `replaces`. */
  placed?: readonly { variantId: number; section: LeadgenSectionRow; replaces?: number }[];
  funnels?: readonly LeadgenFunnelRow[];
  variants?: readonly LeadgenFunnelVariantRow[];
  /** Saved theme records (KV lg-funnel-themes) as the save would store them; null = removed. */
  themes?: readonly { id: string; record: ThemeRecord | null }[];
}

/** Funnel public id → engine: the funnel's served version (funnelEngines), or each of its active versions, the served
 *  one first (the guard: an A/B test serves every active version). */
export type FunnelEngines = ReadonlyMap<string, Engine | readonly Engine[]>;

export interface EngineRefusal {
  error: string;
  funnels: string[];
  how: string;
}

/** A copy of a stored row with every value a save writes (a defined value; null clears) over it. A key the row does not
 *  hold is not a stored column here and is left out. */
export function rowAfterSave<T extends object>(stored: T, written: object): T {
  const row = { ...stored } as Record<string, unknown>;
  for (const [key, value] of Object.entries(written)) {
    if (value !== undefined && Object.hasOwn(stored, key)) row[key] = value;
  }
  return row as T;
}

/** The funnels whose engine inputs a change touches: a section → every funnel whose versions place it (on a version's
 *  pages or its quote's shared page); a version → its funnel; a saved theme → every funnel referencing it (funnel
 *  theme_json or a version's frame_overrides_json, as themes-handlers.ts findFunnelsReferencingTheme); a funnel → itself.
 *  A section only named by a quote's pop-up settings is not listed: those settings already make the page dyn. */
export async function affectedFunnels(db: D1Database, change: EngineChange): Promise<number[]> {
  const ids = new Set<number>((change.funnels ?? []).map(funnel => funnel.id));
  for (const variant of change.variants ?? []) ids.add(variant.funnel_id);
  const ask = async (sql: string, ...binds: unknown[]) => {
    const rows = await optional<{ results?: { id: number }[] }>(() => db.prepare(sql).bind(...binds).all<{ id: number }>(),
      { results: [] });
    for (const row of rows.results ?? []) ids.add(row.id);
  };
  const sectionIds = (change.sections ?? []).map(section => section.id);
  if (sectionIds.length > 0) {
    const list = JSON.stringify(sectionIds);
    await ask(`SELECT DISTINCT v.funnel_id AS id FROM leadgen_funnel_variant_sections fvs
      JOIN leadgen_funnel_variants v ON v.id = fvs.variant_id WHERE fvs.section_id IN (SELECT value FROM json_each(?))`, list);
    await ask(`SELECT f.id FROM leadgen_funnels f WHERE f.quote_id IN (
      SELECT fvs.quote_id FROM leadgen_funnel_variant_sections fvs
       WHERE fvs.section_id IN (SELECT value FROM json_each(?1)) AND fvs.quote_id IS NOT NULL
      UNION SELECT p.quote_id FROM leadgen_funnel_variant_sections fvs JOIN leadgen_funnel_pages p ON p.id = fvs.page_id
       WHERE fvs.section_id IN (SELECT value FROM json_each(?1)) AND p.quote_id IS NOT NULL)`, list);
  }
  const variantIds = (change.placed ?? []).map(placement => placement.variantId);
  if (variantIds.length > 0) {
    await ask("SELECT funnel_id AS id FROM leadgen_funnel_variants WHERE id IN (SELECT value FROM json_each(?))",
      JSON.stringify(variantIds));
  }
  for (const { id } of change.themes ?? []) {
    await ask(`SELECT f.id FROM leadgen_funnels f
      WHERE CASE WHEN json_valid(f.theme_json) THEN json_extract(f.theme_json, '$.theme_id') END = ?1
         OR EXISTS (SELECT 1 FROM leadgen_funnel_variants v WHERE v.funnel_id = f.id AND CASE
              WHEN json_valid(v.frame_overrides_json) THEN trim(json_extract(v.frame_overrides_json, '$.theme_id')) END = ?1)`, id);
  }
  return [...ids].sort((a, b) => a - b);
}

/** Each funnel's page engine as its visitor page decides it today, or after `change` (nothing is written). A funnel
 *  with no served version has no page to keep and counts as the newer engine (funnelRunsDynEngine). */
export async function funnelEngines(
  db: D1Database, env: { CACHE: KVNamespace }, funnelIds: readonly number[], change: EngineChange = {},
): Promise<Map<string, Engine>> {
  const [engines] = await versionEngines(db, env.CACHE, funnelIds, [change]);
  return new Map([...engines!].map(([id, list]) => [id, list[0] ?? "dyn"]));
}

/** The 409 body when any funnel's engine differs between before and after (either direction), else null. */
export function refuseEngineChange(before: FunnelEngines, after: FunnelEngines): EngineRefusal | null {
  const funnels = [...before.keys()].filter(id => String(before.get(id)) !== String(after.get(id)));
  if (funnels.length === 0) return null;
  return { error: "This save would switch the funnel's engine", funnels, how: "Use Move to the new engine" };
}

/** The guard each save path calls before it writes: null → save exactly as today; else answer 409 with the refusal. */
export async function engineSwitchRefusal(
  env: { DB: D1Database; CACHE: KVNamespace }, change: EngineChange,
): Promise<EngineRefusal | null> {
  const ids = await affectedFunnels(env.DB, change);
  if (ids.length === 0) return null;
  const [before, after] = await versionEngines(env.DB, env.CACHE, ids, [{}, change]);
  return refuseEngineChange(before!, after!);
}

// ---------------------------------------------------------------------------------------------------------------------

interface FunnelInputs {
  funnel: LeadgenFunnelRow;
  quote: LeadgenQuoteRow;
  shared: ResolvedFunnelPage[];
  versions: { variant: LeadgenFunnelVariantRow; own: ResolvedFunnelPage[]; dyn: Record<string, unknown> | undefined }[];
}

// Each funnel is read once; every change is decided over the same reads.
async function versionEngines(
  db: D1Database, cache: KVNamespace, funnelIds: readonly number[], changes: readonly EngineChange[],
): Promise<Map<string, Engine[]>[]> {
  const stored = storedReads(db, cache);
  const loaded = (await Promise.all(funnelIds.map(id => loadFunnel(db, id))))
    .filter((inputs): inputs is FunnelInputs => inputs !== null);
  // A funnel whose page cannot be built (its public config throws, e.g. a malformed public id) is not served, so it has
  // no engine to keep: it is left out of the comparison and the save goes ahead as today.
  const decided = await Promise.all(loaded.map(inputs => Promise.all(changes.map(change =>
    Promise.all(inputs.versions.map(version => decide(inputs, version, change, stored))))).catch(() => null)));
  return changes.map((_, at) => new Map(loaded.flatMap((inputs, index) =>
    decided[index] ? [[inputs.funnel.public_id, decided[index]![at]!] as const] : [])));
}

async function loadFunnel(db: D1Database, funnelId: number): Promise<FunnelInputs | null> {
  // An older schema without the page or dyn tables has no engine inputs to compare (sections-handlers.ts
  // loadPreviewLivePage reads it as no live page).
  return optional(async () => {
    const funnel = await db.prepare("SELECT * FROM leadgen_funnels WHERE id = ? LIMIT 1").bind(funnelId).first<LeadgenFunnelRow>();
    if (funnel === null) return null;
    // Served versions, the served one first (resolver.ts getControlVariantForFunnel's order); with a running A/B test
    // every active version is served.
    const [bundle, variants] = await Promise.all([
      getBundleQuote(db, funnel.quote_id),
      db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? AND status = 'active' ORDER BY variant_label ASC, id ASC")
        .bind(funnel.id).all<LeadgenFunnelVariantRow>(),
    ]);
    if (bundle === null) return null;
    const { quote_settings_json: settings, ...quote } = bundle;
    const [shared, versions] = await Promise.all([
      loadSharedPages(db, quote.id).catch(() => []),
      Promise.all((variants.results ?? []).map(async variant => {
        const [own, { dyn }] = await Promise.all([
          loadVariantPages(db, variant.id),
          resolveQuoteDyn(db, settings, { quoteId: quote.id, funnelId: funnel.id, variantId: variant.id }),
        ]);
        return { variant, own, dyn };
      })),
    ]);
    return { funnel, quote, shared, versions };
  }, null);
}

// One served version's engine, as serve.ts renderFunnelShell decides it, over the stored inputs with `change` applied.
async function decide(
  inputs: FunnelInputs, version: FunnelInputs["versions"][number], change: EngineChange, stored: ReturnType<typeof storedReads>,
): Promise<Engine> {
  const funnel = change.funnels?.find(row => row.id === inputs.funnel.id) ?? inputs.funnel;
  const variant = change.variants?.find(row => row.id === version.variant.id) ?? version.variant;
  const pages = dedupeSharedFirstPage(
    [...pagesAfter(inputs.shared, change, null), ...pagesAfter(version.own, change, variant.id)], inputs.shared.length);
  const themeId = winningThemeId(jsonRecord(funnel.theme_json), jsonRecord(variant.frame_overrides_json));
  const savedTheme = change.themes?.find(theme => theme.id === themeId);
  const themeRecord = themeId === null ? null : savedTheme ? savedTheme.record : await stored.theme(themeId);
  const templateDefaults = await stored.templateDefaults({ funnel, variant, quote: inputs.quote });
  const design = getFunnelDesign(variant.funnel_design_id);
  const composition = resolveFrameComposition({
    frame_config_json: funnel.frame_config_json, theme_json: funnel.theme_json,
    frame_overrides_json: variant.frame_overrides_json, saved_template_defaults: templateDefaults,
  }, design, themeRecord);
  const framePacks = registeredFrameProgressStyle(composition?.frame.progress?.style)?.packs ?? [];
  // The page's public config, built as sections-handlers.ts previewLiveConfig builds it for the engine route.
  const config = buildPublicConfig({
    site_quote: { id: 0, site_id: "preview", quote_id: inputs.quote.id, enabled: 0, slug: null,
      settings_overrides_json: null, created_at: 0, updated_at: 0 },
    quote: inputs.quote, funnel, variant, sections: sectionsFromPages(pages), pages, ga4_measurement_id: null,
    assignment: singleControlAssignmentDims(variant), ...(version.dyn !== undefined && { dyn: version.dyn }),
  }, (composition?.effectiveTokens.design ?? design) as FunnelDesign);
  return decideEngine({ config, themeDyn: themeRecord?.dyn, framePacks: framePacks.length, marker: readEngineMarker(funnel.theme_json) });
}

// The pages with the change's sections in place (copies: the stored reads and the caller's rows stay as they are).
function pagesAfter(pages: readonly ResolvedFunnelPage[], change: EngineChange, variantId: number | null): ResolvedFunnelPage[] {
  const saved = new Map((change.sections ?? []).map(section => [section.id, section]));
  const placed = variantId === null ? [] : (change.placed ?? []).filter(placement => placement.variantId === variantId);
  const swaps = new Map(placed.flatMap(p => p.replaces === undefined ? [] : [[p.replaces, p.section] as const]));
  const out = pages.map(page => ({ ...page, slots: page.slots.map(slot => ({ ...slot, candidates: slot.candidates.map(candidate => {
    const section = swaps.get(candidate.section.id) ?? saved.get(candidate.section.id);
    return section === undefined ? candidate : { ...candidate, section: { ...section } };
  }) })) }));
  // An added section: its place on the page does not change the engine, so it is a page of its own at the end.
  placed.filter(p => p.replaces === undefined).forEach((p, i) => out.push({
    id: -(2_000_000 + i), public_id: `lgpg_placed_${i}`, position: (out.at(-1)?.position ?? 0) + 1 + i, name: null,
    slots: [{ id: -(2_000_000 + i), position: 0, slot_revision: 0, rules: null, ab_allocations: null,
      candidates: [{ variant_section_id: -(2_000_000 + i), section: { ...p.section } }] }],
  }));
  return out;
}

// The stored saved-theme records and saved frame-template defaults, read once per guard.
function storedReads(db: D1Database, cache: KVNamespace) {
  const themes = new Map<string, Promise<ThemeRecord | null>>();
  const templates = new Map<string, Promise<EffectiveFrameConfig | null>>();
  return {
    theme(id: string) {
      if (!themes.has(id)) themes.set(id, getThemeRecord(cache, id));
      return themes.get(id)!;
    },
    templateDefaults(resolved: { funnel: LeadgenFunnelRow; variant: LeadgenFunnelVariantRow; quote: LeadgenQuoteRow }) {
      const key = String(resolved.variant.frame_template_id ?? resolved.funnel.frame_template_id ?? "quote " + resolved.quote.public_id);
      if (!templates.has(key)) templates.set(key, resolveSavedFrameTemplateDefaultsFor(db, resolved));
      return templates.get(key)!;
    },
  };
}

function jsonRecord(raw: string | null | undefined): Record<string, unknown> | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

// A read that an older schema (no such table or column) cannot answer gives `fallback`; any other failure throws.
async function optional<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (/no such (?:table|column)/i.test(String(error) + String((error as Error)?.cause ?? ""))) return fallback;
    throw error;
  }
}
