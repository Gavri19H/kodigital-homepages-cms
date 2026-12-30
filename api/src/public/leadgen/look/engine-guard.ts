// Slice 3.1c: no save switches a funnel's page engine (CONTRACT §6 rule 4: "any automatic switch" is out). Owner: "the
// sections are, in the CMS logic, a designless card, and the theme define the design language" — a save changes what a
// page shows, never which engine draws it. Only F5 "Move to the new engine" switches a funnel by its engine marker
// (writeEngineMarker, draw-api §7), and that write does not come through here.
// Each guarded save names the rows it would store (EngineChange); the guard decides every affected funnel's engine on
// the stored rows and on those rows, both through decideEngine over the same inputs the visitor page uses (its served
// version's pages, buildPublicConfig, the winning saved theme's dyn groups, the frame's progress packs, the marker),
// and refuses the save (409) when any engine would differ, in either direction. Nothing is written here, but for one
// write (slice 3.1f, CR-S6-6): a funnel that would leave the newer engine while its page after the save carries a look
// keeps that engine through its marker (engineSwitchRefusal).
import type {
  LeadgenFunnelRow,
  LeadgenFunnelVariantRow,
  LeadgenQuoteRow,
  LeadgenSectionRow,
} from "../../../admin/leadgen/db-types";
import { buildPublicConfig, type LeadgenPublicConfig } from "../config-dto";
import { parseSavedFrameTemplateDefaults, registeredFrameProgressStyle, type EffectiveFrameConfig } from "../designs/frames";
import { getFunnelDesign, type FunnelDesign } from "../designs/registry";
import { winningThemeId, withFunnelOwnValues, type ThemeRecord } from "../designs/theme";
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
import { decideEngine, readEngineMarker, stripLooks, writeEngineMarker, type Engine } from "./engine";
import { servedFirstSql } from "../../../leadgen/served-version";
/** The rows a save would store. A funnel whose stored inputs none of these touch is not affected. */
export interface EngineChange {
  /** Sections as the save would store them, wherever they are placed. */
  sections?: readonly LeadgenSectionRow[];
  /** A section added to one version's own pages, or put there in place of section `replaces`. */
  placed?: readonly { variantId: number; section: LeadgenSectionRow; replaces?: number }[];
  funnels?: readonly LeadgenFunnelRow[];
  /** A legacy frame PUT can map a colour into a first look. That alone cannot authorize a switch. */
  requireStoredLook?: boolean;
  /** Report the expected transition so the section editor can verify its own marker write. */
  markerWritten?: (before: LeadgenFunnelRow, theme: string) => void;
  variants?: readonly LeadgenFunnelVariantRow[];
  /** Saved theme records (KV lg-funnel-themes) as the save would store them; null = removed. */
  themes?: readonly { id: string; record: ThemeRecord | null }[];
  /** Slice 3.1d: pages as the save would store them, in place of the stored ones — a version's own pages (variantId) or
   *  a quote's shared first page (quoteId). */
  pages?: readonly { variantId?: number; quoteId?: number; plan: PagePlan }[];
  /** Slice 3.1d: a quote's settings area (leadgen_dyn_quote_settings, the page's quote-level dyn) as the save would
   *  store it; null = removed. */
  quoteSettings?: readonly { quoteId: number; area: string; json: string | null }[];
  /** Slice 3.1d: a saved frame template's frame_json as the save would store it. */
  templates?: readonly { id: number; frameJson: string | null }[];
  /** Slice 3.1e: a quote's default template (leadgen_quote_default_template) as the save would store it; null = none. */
  quoteDefaultTemplates?: readonly { quoteId: number; templateId: number | null }[];
  /** Slice 3.1e: a version added to or deleted from a funnel's active versions: `copyOf`, a new version drawn exactly as
   *  stored version `copyOf` is (a fork clones its pages, overrides, template, design and version-level dyn); `drop`, an
   *  active version deleted. G2 (S2-T3w): `blank`, a new version stored as this row with no pages of its own
   *  (createVariantUnderFunnel). */
  served?: readonly { funnelId: number; copyOf?: number; drop?: number; blank?: LeadgenFunnelVariantRow }[];
}

/** Per page, per slot, the ids of the sections it places. */
export type PagePlan = readonly { readonly slots: readonly { readonly candidateSectionIds: readonly number[] }[] }[];

/** Funnel public id → engine: of the whole funnel (funnelEngines), or of each of its active versions, the served one
 *  first (the guard: an A/B test serves every active version). */
export type FunnelEngines = ReadonlyMap<string, Engine | readonly Engine[]>;

export interface EngineRefusal {
  error: string;
  funnels: string[];
  how: string;
  /** The page of the button, for a funnel on the older engine (looks-move/panel.ts opens it there). */
  fix_url?: string;
  /** The funnels a copy of the section helps, as the rows of GET /sections/:id/usage name them ("Edit a copy"). */
  copy_for?: CopyTarget[];
}

export interface CopyTarget {
  variant_public_id: string; variant_label: string; funnel_public_id: string; funnel_name: string; quote_public_id: string; quote_name: string;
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
 *  theme_json or a version's frame_overrides_json, as themes-handlers.ts findFunnelsReferencingTheme); a funnel → itself;
 *  a version's pages → its funnel; a quote's shared page or settings → its funnels; a saved template → the funnels drawn
 *  with it. A section only named by a quote's pop-up settings is not listed: those settings already make the page dyn. */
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
  const variantIds = [...(change.placed ?? []).map(placement => placement.variantId),
    ...(change.pages ?? []).flatMap(saved => saved.variantId === undefined ? [] : [saved.variantId])];
  if (variantIds.length > 0) {
    await ask("SELECT funnel_id AS id FROM leadgen_funnel_variants WHERE id IN (SELECT value FROM json_each(?))",
      JSON.stringify(variantIds));
  }
  // Slice 3.1d: a quote's shared page or settings → every funnel of that quote.
  const quoteIds = [...(change.pages ?? []).flatMap(saved => saved.quoteId === undefined ? [] : [saved.quoteId]),
    ...(change.quoteSettings ?? []).map(saved => saved.quoteId)];
  if (quoteIds.length > 0) {
    await ask("SELECT id FROM leadgen_funnels WHERE quote_id IN (SELECT value FROM json_each(?))", JSON.stringify(quoteIds));
  }
  // Slice 3.1d: a saved template → every funnel drawn with it (a version's, the funnel's or the quote's default template).
  for (const { id } of change.templates ?? []) {
    await ask(`SELECT DISTINCT v.funnel_id AS id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
      WHERE v.frame_template_id = ?1 OR f.frame_template_id = ?1`, id);
    await ask(`SELECT f.id FROM leadgen_funnels f JOIN leadgen_quotes q ON q.id = f.quote_id
      JOIN leadgen_quote_default_template d ON d.quote_public_id = q.public_id WHERE d.frame_template_id = ?`, id);
  }
  for (const { id } of change.themes ?? []) {
    await ask(`SELECT f.id FROM leadgen_funnels f
      WHERE CASE WHEN json_valid(f.theme_json) THEN json_extract(f.theme_json, '$.theme_id') END = ?1
         OR EXISTS (SELECT 1 FROM leadgen_funnel_variants v WHERE v.funnel_id = f.id AND CASE
              WHEN json_valid(v.frame_overrides_json) THEN trim(json_extract(v.frame_overrides_json, '$.theme_id')) END = ?1)`, id);
  }
  // Slice 3.1e: a quote's default template → every funnel of that quote; a version added or deleted → its funnel.
  const defaultQuoteIds = (change.quoteDefaultTemplates ?? []).map(saved => saved.quoteId);
  if (defaultQuoteIds.length > 0) {
    await ask("SELECT id FROM leadgen_funnels WHERE quote_id IN (SELECT value FROM json_each(?))", JSON.stringify(defaultQuoteIds));
  }
  for (const version of change.served ?? []) ids.add(version.funnelId);
  return [...ids].sort((a, b) => a - b);
}

/** "Is ANY version older?" Older or newer for the WHOLE funnel, today or after `change` (nothing is written): the refusal, the
 *  engine answer and the Move button (its marker moves every version). Read as the guard reads it: every active version
 *  of an A/B test, with none the last archived one; a funnel with no version at all has no page to keep: newer. */
export async function funnelEngines(
  db: D1Database, env: { CACHE: KVNamespace }, funnelIds: readonly number[], change: EngineChange = {},
): Promise<Map<string, Engine>> {
  const [engines] = await versionEngines(db, env.CACHE, funnelIds, [change]);
  return new Map([...engines!].map(([id, list]) => [id, list.includes("classic") ? "classic" : "dyn"]));
}

/** "Does ANY version draw looks?" Then a look saved for the funnel reaches visitors: its pages are made anew, and the
 *  editor shows and saves the looks before the page frame. On the same versions as funnelEngines. */
export async function funnelsDrawingLooks(
  db: D1Database, env: { CACHE: KVNamespace }, funnelIds: readonly number[],
): Promise<Map<string, boolean>> {
  const [engines] = await versionEngines(db, env.CACHE, funnelIds, [{}]);
  return new Map([...engines!].map(([id, list]) => [id, !list.length || list.includes("dyn")]));
}

/** The 409 body when any funnel's engine differs between before and after (either direction), else null. */
export function refuseEngineChange(before: FunnelEngines, after: FunnelEngines): EngineRefusal | null {
  const funnels = [...before.keys()].filter(id => String(before.get(id)) !== String(after.get(id)));
  if (funnels.length === 0) return null;
  return { error: "This save would switch the funnel's engine", funnels, how: "Use Move to the new engine" };
}

/** The refusal as a person reads it, whatever screen shows it: which funnels run the older engine (often a neighbour in the
 *  same quote, or another funnel with the same section), where their button is, and for a section that a newer
 *  funnel uses too, that a copy works. A funnel on the newer engine has no such button, so its refusal stays as it is. */
async function explainRefusal(
  db: D1Database, refusal: EngineRefusal | null, before: FunnelEngines, change: EngineChange,
): Promise<EngineRefusal | null> {
  const older = refusal?.funnels.filter(id => [before.get(id)].flat().includes("classic")) ?? [];
  if (!refusal || older.length === 0) return refusal;
  const [{ results: rows }, { results: copies }] = await Promise.all([
    db.prepare(`SELECT f.public_id, f.funnel_name, q.public_id AS quote, q.quote_name FROM leadgen_funnels f
      JOIN leadgen_quotes q ON q.id = f.quote_id WHERE f.public_id IN (SELECT value FROM json_each(?)) ORDER BY f.id`)
      .bind(JSON.stringify(older)).all<{ public_id: string; funnel_name: string; quote: string; quote_name: string }>(),
    // A copy helps only a funnel that isn't in the way itself and holds the section on its own page (a quote's first page is shared).
    db.prepare(`SELECT DISTINCT v.public_id AS variant_public_id, v.variant_label, f.public_id AS funnel_public_id, f.funnel_name,
        q.public_id AS quote_public_id, q.quote_name FROM leadgen_funnel_variant_sections fvs
      JOIN leadgen_funnel_variants v ON v.id = fvs.variant_id AND v.status = 'active' JOIN leadgen_funnels f ON f.id = v.funnel_id
      JOIN leadgen_quotes q ON q.id = f.quote_id
      WHERE fvs.section_id IN (SELECT value FROM json_each(?1)) AND f.public_id NOT IN (SELECT value FROM json_each(?2)) ORDER BY f.id, v.id`)
      .bind(JSON.stringify((change.sections ?? []).map(section => section.id)), JSON.stringify(older)).all<CopyTarget>(),
  ]);
  const first = rows[0];
  if (first === undefined) return refusal;
  const names = rows.map(row => `"${row.quote_name === row.funnel_name ? row.funnel_name : `${row.quote_name} · ${row.funnel_name}`}"`);
  const rest = names.length > 3 ? `${names.length - 3} more` : names.length > 1 ? names.pop()! : "";
  const who = names.slice(0, 3).join(", ") + (rest && ` and ${rest}`), one = rows.length === 1;
  return { ...refusal,
    error: `${refusal.error}: ${who} still ${one ? "runs" : "run"} the older engine, so press ${copies.length ? "Edit a copy, or " : ""}`
      + "Move to the new engine there first (Templates › Settings › Part and motion defaults › Answers).",
    ...(copies.length && { copy_for: copies }),
    fix_url: `/admin/leadgen/quotes/${encodeURIComponent(first.quote)}/edit?screen=part-defaults&move=engine#tab=templates&funnel=${encodeURIComponent(first.public_id)}` };
}

/** The guard each save path calls before it writes: null → save exactly as today; else answer 409 with the refusal.
 *  Slice 3.1f (CR-S6-6): a look save never changes the engine, and looks never reach the decision. So when every
 *  switching funnel ran on the newer engine and still carries a look, keep that engine. A writer replacing
 *  the frame/theme pair must include the marker in its own conditional update, never before that update. */
export async function engineSwitchRefusal(
  env: { DB: D1Database; CACHE: KVNamespace }, change: EngineChange,
  keepInWrite?: (id: string) => void,
): Promise<EngineRefusal | null> {
  const ids = await affectedFunnels(env.DB, change);
  if (ids.length === 0) return null;
  if ((change.served ?? []).length > 0) return servedVersionsRefusal(env, ids, change);
  const keep = new Map<string, LeadgenFunnelRow>();
  const [before, after] = await versionEngines(env.DB, env.CACHE, ids, [{}, change], keep);
  const refusal = refuseEngineChange(before!, after!);
  if (refusal === null || !refusal.funnels.every(id => keep.has(id) && before!.get(id)!.every(engine => engine === "dyn"))) {
    return explainRefusal(env.DB, refusal, before!, change);
  }
  if (keepInWrite) {
    // A joined marker must refuse unreadable stored text just as writeEngineMarker does.
    for (const id of refusal.funnels) {
      const raw = keep.get(id)!.theme_json;
      if (raw && !jsonRecord(raw)) return refusal;
    }
    refusal.funnels.forEach(keepInWrite);
    return null;
  }
  // A caller replacing the theme would overwrite a separate marker write.
  if (change.funnels?.some(row => keep.has(row.public_id) && row.theme_json !== keep.get(row.public_id)!.theme_json)) return refusal;
  try {
    for (const id of refusal.funnels) {
      const before = keep.get(id)!;
      await writeEngineMarker(env.DB, String(before.id));
      change.markerWritten?.(before, JSON.stringify({ ...jsonRecord(before.theme_json), engine: "dyn" }));
    }
  } catch {
    return refusal;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------

interface FunnelInputs {
  funnel: LeadgenFunnelRow;
  quote: LeadgenQuoteRow;
  /** The quote's stored settings areas (getBundleQuote quote_settings_json). */
  settings: string | null | undefined;
  shared: ResolvedFunnelPage[];
  versions: { variant: LeadgenFunnelVariantRow; own: ResolvedFunnelPage[]; dyn: Record<string, unknown> | undefined }[];
  /** G2 (S2-T3w, R-h): the funnel has no active version, and `versions` holds only its last archived version, read as
   *  the engine its next version must keep. It is never served. */
  baseline?: true;
}

// Start independent work now. Observe any rejection immediately but throw only where the
// original reader needed this result (an earlier refusal may never need it).
export function ahead<T>(read: Promise<T>): Promise<T> {
  read.catch(() => {});
  return read;
}

// Each funnel is read once; every change is decided over the same reads. `keep` (slice 3.1f): the funnels whose page
// after the save carries a look, public id → original row (decide). `baseline` (G2): a funnel with no active version is
// decided on its last archived version (loadFunnel), so a theme or frame edit cannot switch the engine its next version gets.
async function versionEngines(
  db: D1Database, cache: KVNamespace, funnelIds: readonly number[], changes: readonly EngineChange[], keep?: Map<string, LeadgenFunnelRow>,
  baseline = true,
): Promise<Map<string, Engine[]>[]> {
  const stored = storedReads(db, cache);
  const loaded = (await Promise.all(funnelIds.map(id => loadFunnel(db, id, baseline))))
    .filter((inputs): inputs is FunnelInputs => inputs !== null);
  // A funnel whose page cannot be built (its public config throws, e.g. a malformed public id) is not served, so it has
  // no engine to keep: it is left out of the comparison and the save goes ahead as today.
  const decided = await Promise.all(loaded.map(inputs => Promise.all(changes.map((change, at) =>
    Promise.all(inputs.versions.map(version => decide(inputs, version, change, stored, at === changes.length - 1 ? keep : undefined)))))
    .catch(() => null)));
  return changes.map((_, at) => new Map(loaded.flatMap((inputs, index) =>
    decided[index] ? [[inputs.funnel.public_id, decided[index]![at]!] as const] : [])));
}

async function loadFunnel(db: D1Database, funnelId: number, baseline = true): Promise<FunnelInputs | null> {
  // An older schema without the page or dyn tables has no engine inputs to compare (sections-handlers.ts
  // loadPreviewLivePage reads it as no live page).
  return optional(async () => {
    const funnel = await db.prepare("SELECT * FROM leadgen_funnels WHERE id = ? LIMIT 1").bind(funnelId).first<LeadgenFunnelRow>();
    if (funnel === null) return null;
    // Served versions, the served one first (resolver.ts getControlVariantForFunnel's order); with a running A/B test
    // every active version is served.
    const [bundle, variants] = await Promise.all([
      getBundleQuote(db, funnel.quote_id),
      db.prepare(`SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? AND status = 'active' ORDER BY ${servedFirstSql()}`)
        .bind(funnel.id).all<LeadgenFunnelVariantRow>(),
    ]);
    if (bundle === null) return null;
    const { quote_settings_json: settings, ...quote } = bundle;
    // G2 (S2-T3w): no active version → the last archived one, as the baseline only (never served).
    let rows = variants.results ?? [];
    const archived = rows.length === 0 && baseline
      ? await db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? AND status = 'archived' ORDER BY id DESC LIMIT 1")
        .bind(funnel.id).first<LeadgenFunnelVariantRow>()
      : null;
    if (archived !== null) rows = [archived];
    const [shared, versions] = await Promise.all([
      loadSharedPages(db, quote.id).catch(() => []),
      Promise.all(rows.map(async variant => {
        const [own, { dyn }] = await Promise.all([
          loadVariantPages(db, variant.id),
          resolveQuoteDyn(db, settings, { quoteId: quote.id, funnelId: funnel.id, variantId: variant.id }, funnel.theme_json),
        ]);
        return { variant, own, dyn };
      })),
    ]);
    return { funnel, quote, settings, shared, versions, ...(archived !== null && { baseline: true as const }) };
  }, null);
}

// Slice 3.1e: a version added (fork) or deleted. The page serves the first active version, or each active version
// during an A/B test (resolver.ts loadFunnelEntryVariants), so the funnel keeps its engine when the engines of its
// active versions, in order and each once, stay the same: a new arm draws as the funnel does, and a deleted first
// version's successor draws as it did. G2 (S2-T3w): a funnel with no active version has no page (404); its next version
// keeps the engine of its last archived version (the baseline), and one with no version at all has nothing to keep.
async function servedVersionsRefusal(
  env: { DB: D1Database; CACHE: KVNamespace }, funnelIds: readonly number[], change: EngineChange,
): Promise<EngineRefusal | null> {
  const stored = storedReads(env.DB, env.CACHE);
  const before = new Map<string, Engine[]>();
  const after = new Map<string, Engine[]>();
  for (const inputs of await Promise.all(funnelIds.map(id => loadFunnel(env.DB, id)))) {
    if (inputs === null || inputs.versions.length === 0) continue;
    const edits = (change.served ?? []).filter(edit => edit.funnelId === inputs.funnel.id);
    const copies = await Promise.all(edits.flatMap(edit => edit.copyOf === undefined ? [] : [edit.copyOf])
      .map(id => loadVersion(env.DB, inputs, id)));
    const blanks = await Promise.all(edits.flatMap(edit => edit.blank === undefined ? [] : [edit.blank]).map(async variant =>
      ({ variant, own: [], dyn: (await resolveQuoteDyn(env.DB, inputs.settings,
        { quoteId: inputs.quote.id, funnelId: inputs.funnel.id, variantId: variant.id }, inputs.funnel.theme_json)).dyn })));
    const kept = inputs.baseline ? [] : inputs.versions.filter(version => !edits.some(edit => edit.drop === version.variant.id));
    const served = [...kept, ...copies.filter((copy): copy is FunnelInputs["versions"][number] => copy !== null), ...blanks];
    // A funnel whose page cannot be built is not served: left out, as versionEngines leaves it out.
    const engines = await Promise.all([
      Promise.all(inputs.versions.map(version => decide(inputs, version, {}, stored))),
      Promise.all(served.map(version => decide(inputs, version, change, stored))),
    ]).catch(() => null);
    if (engines === null) continue;
    before.set(inputs.funnel.public_id, [...new Set(engines[0])]);
    after.set(inputs.funnel.public_id, [...new Set(engines[1])]);
  }
  return explainRefusal(env.DB, refuseEngineChange(before, after), before, change);
}

// Slice 3.1e: one stored version of the funnel with its own pages and version-level dyn, as loadFunnel reads each.
async function loadVersion(
  db: D1Database, inputs: FunnelInputs, variantId: number,
): Promise<FunnelInputs["versions"][number] | null> {
  const variant = await db.prepare("SELECT * FROM leadgen_funnel_variants WHERE id = ? AND funnel_id = ? LIMIT 1")
    .bind(variantId, inputs.funnel.id).first<LeadgenFunnelVariantRow>();
  if (variant === null) return null;
  const [own, { dyn }] = await Promise.all([
    loadVariantPages(db, variant.id),
    resolveQuoteDyn(db, inputs.settings, { quoteId: inputs.quote.id, funnelId: inputs.funnel.id, variantId: variant.id }, inputs.funnel.theme_json),
  ]);
  return { variant, own, dyn };
}

// One served version's engine, as serve.ts renderFunnelShell decides it, over the stored inputs with `change` applied.
async function decide(
  inputs: FunnelInputs, version: FunnelInputs["versions"][number], change: EngineChange, stored: ReturnType<typeof storedReads>,
  keep?: Map<string, LeadgenFunnelRow>,
): Promise<Engine> {
  const funnel = change.funnels?.find(row => row.id === inputs.funnel.id) ?? inputs.funnel;
  const variant = change.variants?.find(row => row.id === version.variant.id) ?? version.variant;
  const savedShared = change.pages?.find(saved => saved.quoteId === inputs.quote.id);
  const savedOwn = change.pages?.find(saved => saved.variantId === variant.id);
  const shared = savedShared ? await stored.pages(savedShared.plan) : inputs.shared;
  const own = savedOwn ? await stored.pages(savedOwn.plan) : version.own;
  const pages = dedupeSharedFirstPage(
    [...pagesAfter(shared, change, null), ...pagesAfter(own, change, variant.id)], shared.length);
  const themeId = winningThemeId(jsonRecord(funnel.theme_json), jsonRecord(variant.frame_overrides_json));
  const savedTheme = change.themes?.find(theme => theme.id === themeId);
  // D9/B3: with the funnel's own values beside theme_id on top, as renderFunnelShell decides with them.
  const themeRecord = withFunnelOwnValues(
    themeId === null ? null : savedTheme ? savedTheme.record : await stored.theme(themeId), funnel.theme_json);
  const templateDefaults = await stored.templateDefaults({ funnel, variant, quote: inputs.quote }, change);
  const design = getFunnelDesign(variant.funnel_design_id);
  const composition = resolveFrameComposition({
    frame_config_json: funnel.frame_config_json, theme_json: funnel.theme_json,
    frame_overrides_json: variant.frame_overrides_json, saved_template_defaults: templateDefaults,
  }, design, themeRecord);
  const framePacks = registeredFrameProgressStyle(composition?.frame.progress?.style)?.packs ?? [];
  const savedSettings = (change.quoteSettings ?? []).filter(saved => saved.quoteId === inputs.quote.id);
  const sameLooks = funnel === inputs.funnel || JSON.stringify(jsonRecord(funnel.theme_json)?.part_looks)
    === JSON.stringify(jsonRecord(inputs.funnel.theme_json)?.part_looks);
  const dyn = savedSettings.length === 0 && sameLooks ? version.dyn : (await resolveQuoteDyn(stored.db,
    settingsAfter(inputs.settings, savedSettings), { quoteId: inputs.quote.id, funnelId: funnel.id, variantId: variant.id },
    funnel.theme_json)).dyn;
  // The page's public config, built as sections-handlers.ts previewLiveConfig builds it for the engine route.
  const config = buildPublicConfig({
    site_quote: { id: 0, site_id: "preview", quote_id: inputs.quote.id, enabled: 0, slug: null,
      settings_overrides_json: null, created_at: 0, updated_at: 0 },
    quote: inputs.quote, funnel, variant, sections: sectionsFromPages(pages), pages, ga4_measurement_id: null,
    assignment: singleControlAssignmentDims(variant), ...(dyn !== undefined && { dyn }),
  }, (composition?.effectiveTokens.design ?? design) as FunnelDesign);
  if (keep) {
    const hasLook = (value: unknown) => value != null && stripLooks(value as LeadgenPublicConfig) !== value;
    if (hasLook(config) || (hasLook(jsonRecord(funnel.theme_json)) &&
      (!change.requireStoredLook || hasLook(jsonRecord(inputs.funnel.theme_json))))) {
      keep.set(funnel.public_id, inputs.funnel);
    }
  }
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

// The stored saved-theme records, saved frame-template defaults and sections, read once per guard.
function storedReads(db: D1Database, cache: KVNamespace) {
  const themes = new Map<string, Promise<ThemeRecord | null>>();
  const templates = new Map<string, Promise<EffectiveFrameConfig | null>>();
  const quoteTemplates = new Map<string, Promise<number | null>>();
  const sections = new Map<number, Promise<LeadgenSectionRow | null>>();
  return {
    db,
    theme(id: string) {
      if (!themes.has(id)) themes.set(id, getThemeRecord(cache, id));
      return themes.get(id)!;
    },
    async templateDefaults(
      resolved: { funnel: LeadgenFunnelRow; variant: LeadgenFunnelVariantRow; quote: LeadgenQuoteRow }, change: EngineChange,
    ) {
      // Slice 3.1e: the quote's default template as saved, for a version and funnel without a template of their own.
      const savedDefault = change.quoteDefaultTemplates?.find(saved => saved.quoteId === resolved.quote.id);
      if (savedDefault && (resolved.variant.frame_template_id ?? resolved.funnel.frame_template_id ?? null) === null) {
        return savedDefault.templateId === null ? null : resolveSavedFrameTemplateDefaultsFor(db,
          { ...resolved, variant: { ...resolved.variant, frame_template_id: savedDefault.templateId } });
      }
      // Slice 3.1d: the template this version draws with (resolveSavedFrameTemplateDefaultsFor's order), as saved.
      if ((change.templates ?? []).length > 0) {
        const publicId = resolved.quote.public_id;
        if (!quoteTemplates.has(publicId)) quoteTemplates.set(publicId, optional(async () => (await db.prepare(
          "SELECT frame_template_id AS id FROM leadgen_quote_default_template WHERE quote_public_id = ? LIMIT 1",
        ).bind(publicId).first<{ id: number }>())?.id ?? null, null));
        const id = resolved.variant.frame_template_id ?? resolved.funnel.frame_template_id ?? await quoteTemplates.get(publicId)!;
        const saved = change.templates!.find(template => template.id === id);
        if (saved) return parseSavedFrameTemplateDefaults(saved.frameJson);
      }
      const key = String(resolved.variant.frame_template_id ?? resolved.funnel.frame_template_id ?? "quote " + resolved.quote.public_id);
      if (!templates.has(key)) templates.set(key, resolveSavedFrameTemplateDefaultsFor(db, resolved));
      return templates.get(key)!;
    },
    // Slice 3.1d: a saved page plan as pages of the stored sections (only the sections decide the engine).
    async pages(plan: PagePlan): Promise<ResolvedFunnelPage[]> {
      const ids = [...new Set(plan.flatMap(page => page.slots.flatMap(slot => slot.candidateSectionIds)))]
        .filter(id => !sections.has(id));
      if (ids.length > 0) {
        const rows = db.prepare("SELECT * FROM leadgen_sections WHERE id IN (SELECT value FROM json_each(?))")
          .bind(JSON.stringify(ids)).all<LeadgenSectionRow>();
        for (const id of ids) sections.set(id, rows.then(read => (read.results ?? []).find(row => row.id === id) ?? null));
      }
      return Promise.all(plan.map(async (page, p) => ({
        id: -(3_000_000 + p), public_id: `lgpg_saved_${p}`, position: p, name: null,
        slots: await Promise.all(page.slots.map(async (slot, s) => ({
          id: -(3_000_000 + s), position: s, slot_revision: 0, rules: null, ab_allocations: null,
          candidates: (await Promise.all(slot.candidateSectionIds.map(id => sections.get(id)!)))
            .flatMap(section => section === null ? [] : [{ variant_section_id: -(3_000_000 + section.id), section }]),
        }))),
      })));
    },
  };
}

// Slice 3.1d: the quote's stored settings map (area → stored text, as getBundleQuote reads it) with the saved areas.
function settingsAfter(stored: string | null | undefined, saved: readonly { area: string; json: string | null }[]): string {
  const areas: Record<string, unknown> = jsonRecord(stored) ?? {};
  for (const { area, json } of saved) {
    if (json === null) delete areas[area];
    else areas[area] = json;
  }
  return JSON.stringify(areas);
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
