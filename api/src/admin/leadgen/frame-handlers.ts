// LeadGen v2.5 Quote Builder frame/theme/branding admin API — the 04 §4.8
// route-table rows the quotes module doesn't already own, split out per the
// contract's "or a new frame-handlers.ts if size demands" option:
//
//   GET  /funnels/:id/frame     {frame_config, effective_frame, template_defaults}
//   PUT  /funnels/:id/frame     validate (03 §3.3) → persist → bump (03 §3.1)
//   GET  /funnels/:id/theme     {theme, effective_tokens} (09 §9.2 role table)
//   PUT  /funnels/:id/theme     validate (09 §9.3) → persist → bump
//   GET  /frame-templates       registry projection (04 §4.3 — code, not DB)
//   GET  /sites/:site_id/branding  10 §10.5 (read-only; ALL CMS sites, C4)
//
// Conventions mirror quotes-handlers (03 §8.4/§8.5): auth is router-level
// (Cloudflare Access on /api/admin/*), failures are `{error, fields?}` 4xx
// with the v2.5-additive §3.6 `problems[]`, ids resolve dual (numeric or
// public lgf_), all SQL is .bind()-parameterized. Save-time validation is the
// 14 §14.3 gate: an invalid frame/theme is NEVER persisted (400 + problems);
// warning-severity rows persist WITH the save and ride the response. Every
// successful PUT bumps `content_version` on the funnel's ACTIVE variants —
// the 03 §3.1 cache-propagation rule (the shell/config cache keys already
// carry the content_version axis; no new axis).

import {
  DEFAULT_FRAME_TEMPLATE_ID,
  FRAME_TEMPLATES,
  FRAME_TEMPLATE_IDS,
  computeTemplateApply,
  computeTemplateSwitch,
  effectiveFrame,
  parseSavedFrameTemplateDefaults,
  validateFrameConfig,
  type EffectiveFrameConfig,
  type FrameTemplateDef,
  type StoredFrameConfig,
} from "../../public/leadgen/designs/frames";
import {
  editorThemeJson, funnelOwnThemeValues, isThemeIdRef, resolveTokens, THEME_OWN_VALUE_KEYS,
  themeJsonKind, withFunnelOwnValues, type Problem, type ThemeIdRef, type ThemeJson,
} from "../../public/leadgen/designs/theme";
import { sha256Hex } from "../../public/leadgen/auction/parse";
import { carriedThemeProblems, readThemeForDisplay, validateThemeForSave } from "../../public/leadgen/designs/theme-display";
import { getFunnelDesign } from "../../public/leadgen/designs/registry";
import { resolveEffectiveFrameOnly, resolveSavedFrameTemplateDefaultsFor } from "../../public/leadgen/resolver";
import { resolveSiteBranding } from "../../leadgen/branding";
import { leadgenPublicChange } from "../../edge/leadgen-change";
import { cacheExecutionCtx } from "../../public/html-pipeline";
import { escapeHtml } from "../templates/layout";
import { commitLeadgenContentChange, idSelector, parseJsonColumn, readJsonBody, type AdminContext } from "./offers-handlers";
import { mintPublicId } from "../../leadgen/ids";
import { stateToken } from "./looks-move/token";
// v3.1 §10.1: a funnel's theme_json may reference a KV `lg-funnel-themes`
// record ({theme_id}) instead of the legacy inline shape — this module owns
// the funnel PUT /funnels/:id/theme write path, so it performs the
// "theme_id must exist in the store" check (theme.ts's validateTheme stays
// PURE and only checks structure) and resolves the record for the GET
// projection's effective_tokens.
import { getThemeRecord, mergeLooks, mergeThemeDyn, ownValueWords, themeRecordExists, validateThemeBody } from "./themes-handlers";
import { funnelDrawsLooks, funnelRunsDynEngine } from "./sections-handlers";
import { guardRecord, recordJson, staleRecord, wantsLookVersion } from "./record-etag";

import { engineSwitchRefusal, rowAfterSave } from "../../public/leadgen/look/engine-guard";
import { funnelLooksOf, mergeThemeLooks } from "../../public/leadgen/look/css";
import { MAP_ROWS, type MapRow } from "../../public/leadgen/look/map/index";
import { frameForValidation, funnelLooksWithOldFields } from "../../public/leadgen/look/precedence";
import { bindingHomes, oldFieldOf } from "../../public/leadgen/look/project";
import { markupRecord, setField, withoutReplaced } from "../../public/leadgen/look/reader";
import { dropEmptiedGroups, mergedLooks, planLookSave, removeLeaf } from "../../public/leadgen/look/save";
import { validateLook, type LookKey, type Looks } from "../../public/leadgen/look/shape";
import {
  readBack, controls, frameLookEdits, frameReadBack, frameWithoutEchoes, holdsField, inForce, looklessChoice, settingName, shownField, takeCleared, writeFrameEdits,
  type LookEdit,
} from "../../public/leadgen/look/write-through";
import {
  bumpActiveVariantContentVersions,
  bumpActiveVariantContentVersionsOnly,
  readFunnelVariants,
  resolveFunnelRow,
} from "./quotes-handlers";
import type { LeadgenFrameTemplateRow, LeadgenFunnelRow, LeadgenFunnelVariantRow, LeadgenQuoteRow } from "./db-types";

// ---------------------------------------------------------------------------
// small local helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// A stored 0041 JSON column → the parsed object, or null (absent/corrupt —
// the same defensive read every *_json column takes; invalidity is REPORTED
// by the validators/preflight, never thrown here).
function parsedJsonRecord(raw: string | null | undefined): Record<string, unknown> | null {
  const parsed = parseJsonColumn(raw ?? null);
  return isRecord(parsed) ? parsed : null;
}

// The theme editor resolves swatches against the funnel's base-design head
// (04 §4.8 — `funnel_design_id` stays a Variant field, 03 §3.2). Rework M1
// (§4.3-10): no is_control axis — readFunnelVariants orders variant_label ASC,
// so [0] is the funnel's single active variant (label 'A' with no test). A
// variantless funnel degrades to the default design (the registry fallback).
async function funnelBaseDesignId(db: D1Database, funnel: LeadgenFunnelRow): Promise<string> {
  const variants = await readFunnelVariants(db, funnel.id);
  return variants[0]?.funnel_design_id ?? "default";
}

export function refreshFunnelFrame(c: AdminContext, funnel: LeadgenFunnelRow): Promise<number> {
  if (funnel.status !== "active") return bumpActiveVariantContentVersionsOnly(c.env.DB, funnel.id);
  return bumpActiveVariantContentVersions(c.env.DB, funnel.id, {
    env: c.env, ctx: cacheExecutionCtx(c) as ExecutionContext | undefined,
  });
}

// ---------------------------------------------------------------------------
// GET/PUT /funnels/:id/frame (04 §4.8 rows 1–2)
// ---------------------------------------------------------------------------

// Rework M5 (§5, S2.2 follow-up): resolves a funnel's saved frame-template
// defaults (frame_template_id → leadgen_frame_templates.frame_json) for
// frameProjection's 4th effectiveFrame arg. This route is funnel-only (no
// variant param), so the general M5 order (variant.frame_template_id ??
// funnel.frame_template_id) collapses to funnel.frame_template_id alone —
// reuses resolveFrameTemplateRow below for the actual row fetch (numeric id,
// stringified — the SAME dual public_id/numeric selector that function's own
// route callers use). NULL ftid or a since-deleted/corrupt row ⇒ null ⇒
// frameProjection omits effectiveFrame's 4th arg ⇒ byte-identical legacy.
async function resolveSavedFrameTemplateDefaults(
  db: D1Database,
  ftid: number | null,
): Promise<EffectiveFrameConfig | null> {
  if (ftid === null) return null;
  const row = await resolveFrameTemplateRow(db, String(ftid));
  return row === null ? null : parseSavedFrameTemplateDefaults(row.frame_json);
}

// GET and successful PUTs merge the same sparse view used for validation.
// The editor's optional fields are filled separately, after this merge.
function frameProjection(
  stored: Record<string, unknown> | null,
  savedTemplateDefaults: EffectiveFrameConfig | null,
): Record<string, unknown> {
  const { frame, problems } = effectiveFrame(
    stored as StoredFrameConfig | null,
    undefined,
    undefined,
    savedTemplateDefaults,
  );
  return {
    frame_config: stored,
    effective_frame: frame,
    template_defaults: FRAME_TEMPLATES[frame.template].defaults,
    problems,
  };
}

// The quote boot blob and target picker carry JSON only. Include the same
// two-column revision as record-etag's frame ETag without opting other
// records into versioning. Use the board's synchronous digest here.
export function frameVersion(frame: string | null, theme: string | null): string {
  return `"f-${sha256Hex(frame ?? "null")}.${sha256Hex(theme ?? "null")}"`;
}

// Only this request's transition may advance an open editor. A later GET alone
// cannot say which tab changed the frame. Never send either stored text here.
export function frameChange(before: LeadgenFunnelRow, version: string, projected = false) {
  return { id: before.public_id, previous: frameVersion(before.frame_config_json, before.theme_json), version, projected };
}

function frameChanged(c: AdminContext, before: LeadgenFunnelRow, version: string, projected = false) {
  c.header("X-Frame-Change", JSON.stringify(frameChange(before, version, projected)));
}

function staleEdit(c: AdminContext) {
  return c.json({ error: "Changes were made in another tab or by someone else. Review your changes and press Save again." }, 412);
}

// The guard decides whether a marker is needed. Include it in the same write
// as the change, so losing a revision race cannot leave a marker behind.
async function checkFunnelChange(c: AdminContext, next: LeadgenFunnelRow, requireStoredLook = false) {
  return engineSwitchRefusal(c.env, { funnels: [next], requireStoredLook }, () => {
    next.theme_json = JSON.stringify({ ...parsedJsonRecord(next.theme_json), engine: "dyn" });
  });
}

function frameReply(c: AdminContext, frame: string | null, payload: Record<string, unknown>, theme: string | null,
  before?: LeadgenFunnelRow) {
  const frame_version = frameVersion(frame, theme);
  if (before) frameChanged(c, before, frame_version, true);
  if (wantsLookVersion(c)) c.header("ETag", frame_version);
  return c.json({ ...payload, frame_version });
}

export async function getFunnelFrameHandler(c: AdminContext): Promise<Response> {
  const funnel = await resolveFunnelRow(c.env.DB, c.req.param("id") ?? "");
  if (funnel === null) return c.json({ error: "Not Found" }, 404);
  const stored = parsedJsonRecord(funnel.frame_config_json);
  const view = stored && frameForValidation(stored, funnel.theme_json);
  // The editor projection fills fields from looks. Only the stored texts can undo that projection exactly.
  const snapshot = wantsLookVersion(c) ? {
    frame_record: { frame_config_json: funnel.frame_config_json, theme_json: funnel.theme_json },
  } : {};

  // ?switch_to (04 §4.3, C5) previews a per-group merge and confirmations.
  // The revision covers the stored frame and theme before the switch.
  const switchTo = c.req.query("switch_to");
  if (switchTo !== undefined && switchTo.trim() !== "") {
    const { merged, confirmations } = computeTemplateSwitch(
      view as StoredFrameConfig | null,
      switchTo.trim(),
    );
    return recordJson(c, funnel.frame_config_json, { merged, confirmations, ...snapshot }, funnel.theme_json);
  }

  const savedDefaults = await resolveSavedFrameTemplateDefaults(c.env.DB, funnel.frame_template_id);
  const projection = frameProjection(view, savedDefaults);
  await showFrameLooks(projection, c, funnel, stored, view);
  // Additive §3.6: a stored config's validation rows (e.g. the §4.4 manual-
  // logo warning, or drift errors the preflight also reports) surface on load
  // so the builder opens with the truth. NULL column = legacy → no rows.
  if (view !== null) {
    const validation = validateFrameConfig(view);
    projection["problems"] = [...validation.problems, ...(projection["problems"] as Problem[])];
  }
  return frameReply(c, funnel.frame_config_json, { ...projection, ...snapshot }, funnel.theme_json);
}

export async function putFunnelFrameHandler(c: AdminContext): Promise<Response> {
  const funnel = await resolveFunnelRow(c.env.DB, c.req.param("id") ?? "");
  if (funnel === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);
  const matched = wantsLookVersion(c) && (c.req.header("If-Match") === frameVersion(funnel.frame_config_json, funnel.theme_json)
    || await guardRecord(c, funnel.frame_config_json, funnel.theme_json));
  if (matched instanceof Response) return staleEdit(c);

  // Batch undo validates the original pair, but must never migrate its old fields or reserialize either column.
  if (Object.hasOwn(body, "restore")) {
    if (!matched) return staleEdit(c);
    const restore = body.restore;
    if (Object.keys(body).length !== 1 || !isRecord(restore) || Object.keys(restore).length !== 2) {
      return c.json({ error: "Validation failed" }, 400);
    }
    const { frame_config_json: frame, theme_json: theme } = restore;
    if ((frame !== null && typeof frame !== "string") || (theme !== null && typeof theme !== "string")) {
      return c.json({ error: "Validation failed" }, 400);
    }
    if (theme !== null) {
      const saved = parsedJsonRecord(theme);
      const checked = await prepareThemeBody(c, funnel, { theme_json: saved });
      if (checked instanceof Response) return checked;
    }
    if (frame !== null) {
      const stored = parsedJsonRecord(frame);
      const validation = validateFrameConfig(stored && frameForValidation(stored, theme));
      if (!validation.config) return c.json({ error: "Validation failed", problems: validation.problems }, 400);
    }
    const next = rowAfterSave(funnel, restore);
    const refused = await checkFunnelChange(c, next);
    if (refused) return c.json(refused, 409);
    const update = await c.env.DB.prepare(
      "UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ?, updated_at = MAX(updated_at + 1, unixepoch()) " +
      "WHERE id = ? AND frame_config_json IS ? AND theme_json IS ?",
    ).bind(frame, next.theme_json, funnel.id, funnel.frame_config_json, funnel.theme_json).run();
    if (update.meta.changes === 0) return staleEdit(c);
    const bumped = await refreshFunnelFrame(c, funnel);
    frameChanged(c, funnel, frameVersion(frame, next.theme_json));
    return recordJson(c, frame, { bumped_variants: bumped }, next.theme_json);
  }

  const raw = body["frame_config_json"];
  if (!isRecord(raw)) {
    return c.json(
      { error: "Validation failed", fields: { frame_config_json: "frame_config_json must be a JSON object" } },
      400,
    );
  }

  const cleared = Array.isArray(body.cleared) ? body.cleared.filter(path => typeof path === "string") : [];
  let themeJson: string | undefined;
  try {
    themeJson = await frameLooksThrough(c, funnel, raw, cleared);
  } catch (error) {
    // An invalid item can stop look planning before the normal frame check.
    const validation = validateFrameConfig(frameForValidation(raw, funnel.theme_json));
    if (!validation.config) return c.json({ error: "Validation failed", problems: validation.problems }, 400);
    throw error;
  }
  const view = frameForValidation(raw, themeJson ?? funnel.theme_json);

  // 14 §14.3 save-time gate: error severity → 400 + §3.6 problems, nothing
  // persisted; warnings (§4.4 manual logo, …) persist WITH the save.
  const validation = validateFrameConfig(view);
  if (validation.config === null) {
    return c.json({ error: "Validation failed", problems: validation.problems }, 400);
  }

  const savedDefaults = await resolveSavedFrameTemplateDefaults(c.env.DB, funnel.frame_template_id);

  // DEV-57: Quote Builder re-PUTs the frame on every Save. A byte-identical save
  // returns the same revision without rewriting the row or invalidating the visitor cache.
  const serialized = JSON.stringify(raw);
  if (funnel.frame_config_json === serialized && themeJson === undefined) {
    const projection = frameProjection(view, savedDefaults);
    await showFrameLooks(projection, c, funnel, raw, view);
    projection["problems"] = [...validation.problems, ...(projection["problems"] as Problem[])];
    projection["bumped_variants"] = 0;
    return frameReply(c, serialized, projection, funnel.theme_json);
  }
  const next = rowAfterSave(funnel, { frame_config_json: serialized, theme_json: themeJson });
  const refused = await checkFunnelChange(c, next, !matched);
  if (refused) return c.json(refused, 409);
  const writeTheme = themeJson !== undefined || next.theme_json !== funnel.theme_json;
  if (writeTheme) {
    const problems = carriedThemeProblems(parsedJsonRecord(next.theme_json));
    if (problems.length) return c.json({ error: "Validation failed", problems }, 400);
  }

  // Both a mapped look and a marker replace the entire theme read above, even for an older editor.
  const guarded = matched || writeTheme;
  const update = await c.env.DB.prepare(
    "UPDATE leadgen_funnels SET frame_config_json = ?, " + (writeTheme ? "theme_json = ?, " : "") +
    "updated_at = MAX(updated_at + 1, unixepoch()) WHERE id = ?" +
    (guarded ? " AND frame_config_json IS ? AND theme_json IS ?" : ""),
  ).bind(serialized, ...(writeTheme ? [next.theme_json] : []), funnel.id,
    ...(guarded ? [funnel.frame_config_json, funnel.theme_json ?? null] : [])).run();
  if (guarded && update.meta.changes === 0) return matched ? staleEdit(c) : staleRecord(c);
  // 03 §3.1: the bump is what makes a frame edit reach visitors.
  const bumped = await refreshFunnelFrame(c, funnel);

  const projection = frameProjection(view, savedDefaults);
  await showFrameLooks(projection, c, next, raw, view);
  // A versioned batch needs the accepted write-through for later edits and undo.
  if (writeTheme && wantsLookVersion(c)) projection["theme"] = parsedJsonRecord(next.theme_json);
  projection["problems"] = [...validation.problems, ...(projection["problems"] as Problem[])];
  projection["bumped_variants"] = bumped;
  return frameReply(c, serialized, projection, next.theme_json, funnel);
}

/** The picked choices without a look value ("Medium", "Centre") that differ from what lies below the funnel in any of
 *  its versions: the page template the version draws with, or a look of its saved theme. A pick that equals what lies
 *  below stores nothing, so the setting goes on following the template. */
async function contradictedChoices(c: AdminContext, funnel: LeadgenFunnelRow, raw: Record<string, unknown>,
  theme: Record<string, unknown>, edits: readonly LookEdit[]): Promise<LookEdit[]> {
  const picks = edits.filter(({ row, value }) => looklessChoice(row, value));
  if (!picks.length) return [];
  const db = c.env.DB;
  const quote = await db.prepare("SELECT * FROM leadgen_quotes WHERE id = ?").bind(funnel.quote_id).first<LeadgenQuoteRow>();
  const versions: Pick<LeadgenFunnelVariantRow, "frame_template_id" | "frame_overrides_json">[] = await readFunnelVariants(db, funnel.id);
  const below = await Promise.all((versions.length ? versions : [{ frame_template_id: null, frame_overrides_json: null }]).map(async version => {
    const defaults = await resolveSavedFrameTemplateDefaultsFor(db,
      { funnel, variant: version as LeadgenFunnelVariantRow, quote: quote ?? { public_id: "" } as LeadgenQuoteRow });
    const themeId = parsedJsonRecord(version.frame_overrides_json)?.["theme_id"] ?? theme["theme_id"];
    return { frame: effectiveFrame(raw["template"] as string | undefined, null, null, defaults).frame,
      looks: typeof themeId === "string" ? (await getThemeRecord(c.env.CACHE, themeId))?.looks : undefined };
  }));
  return picks.filter(({ row, value }) => below.some(({ frame, looks }) => {
    const template = row.binding.path!.split(".").reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], frame);
    return (template !== undefined && template !== value) || row.look.some(key => looks?.[row.role]?.[key] !== undefined);
  }));
}

// S2-B3b/B4: on a newer-engine funnel drop echoes, write changed controls through their rows to theme_json.looks
// and clear the corresponding leaves in raw. Return pending theme_json only when a mapped control changed.
/** `emptied`: the fields of number boxes a person emptied (the body's "cleared"); a setting taken back comes as null in `raw`. */
export async function frameLooksThrough(c: AdminContext, funnel: LeadgenFunnelRow, raw: Record<string, unknown>, emptied: readonly string[] = []): Promise<string | undefined> {
  const theme = parsedJsonRecord(funnel.theme_json) ?? {};
  const stored = parsedJsonRecord(funnel.frame_config_json);
  // A cleared control sends null ("Theme: Page", "Same", "Follow the template"): taken out here on either engine.
  const cleared = takeCleared(raw);
  // A box that is emptied comes both ways: one edit.
  const edits = frameLookEdits(stored, raw, theme["looks"], undefined, emptied).filter(edit => !cleared.some(({ row }) => row === edit.row)).concat(cleared);
  const kept = frameWithoutEchoes(stored, raw, theme["looks"]);
  if ((!edits.length && kept === raw) || (await funnelDrawsLooks(c.env.DB, c.env.CACHE, funnel.public_id)) !== true) return undefined;
  let through = edits.length
    ? writeFrameEdits(funnel.public_id, theme, kept, edits, MAP_ROWS, await contradictedChoices(c, funnel, raw, theme, edits)) : undefined;
  // An A/B test with an older version too: that one reads only the page frame. So the pick stays there, and the look
  // over it goes: both versions draw it.
  if (through && (await funnelRunsDynEngine(c.env.DB, c.env.CACHE, funnel.public_id)) === false) {
    const cleared = writeFrameEdits(funnel.public_id, theme, kept, edits.map(edit => ({ ...edit, value: null })))?.theme ?? theme;
    through = JSON.stringify(cleared) === JSON.stringify(theme) ? undefined : { theme: cleared, frame: kept };
  }
  const next = through?.frame ?? kept;
  if (next !== raw) {
    for (const key of Object.keys(raw)) delete raw[key];
    Object.assign(raw, next);
  }
  return through && JSON.stringify(through.theme);
}

// The view already handles layout. Generic read-back would create a missing strip or replace an explicit null.
const otherFrameRows = MAP_ROWS.filter(row => row.binding?.owner === "frame" && !row.binding.owns?.includes("brand_logos.layout"));
const frameLookRows = MAP_ROWS.filter(row => row.kind === "look" && row.role !== "" && row.binding?.owner === "frame");

/** The frame with the funnel's looks read back into their fields; `stored` itself when there are none to show.
 *  `unmatched`: the controls whose own look is none of their options. */
async function frameLooksShown(
  c: AdminContext, funnel: LeadgenFunnelRow,
  stored: Record<string, unknown> | null,
  view: Record<string, unknown> | null,
  unmatched = new Set<string>(),
): Promise<Record<string, unknown> | null> {
  const base = stored ?? {};
  const shown = frameReadBack(view ?? base, parsedJsonRecord(funnel.theme_json)?.["looks"], otherFrameRows, unmatched);
  if (shown === base && !unmatched.size) return stored;
  if ((await funnelDrawsLooks(c.env.DB, c.env.CACHE, funnel.public_id)) !== true) { unmatched.clear(); return stored; }
  return shown === base ? stored : shown;
}

// `unmatched_presets` stays outside the frame config, so no save can store it.
async function showFrameLooks(
  projection: Record<string, unknown>, c: AdminContext, funnel: LeadgenFunnelRow,
  stored: Record<string, unknown> | null,
  view: Record<string, unknown> | null,
): Promise<void> {
  const unmatched = new Set<string>(), themeWidth = new Set<string>();
  const theme = parsedJsonRecord(funnel.theme_json), looks = theme?.["looks"], themeId = theme?.["theme_id"];
  const saved = typeof themeId === "string" ? (await getThemeRecord(c.env.CACHE, themeId))?.looks : undefined;
  const shown = projection["frame_config"] = await frameLooksShown(c, funnel, stored, view, unmatched);
  if (shown === stored && !unmatched.size && (!saved || (await funnelDrawsLooks(c.env.DB, c.env.CACHE, funnel.public_id)) !== true)) return;
  // The looks the page draws (serve.ts), so a number box shows the saved theme's number over the page template's.
  const own = saved ? funnelLooksWithOldFields(funnelLooksOf(theme), saved, theme, stored) : looks as Looks | undefined;
  const drawn = saved ? mergeThemeLooks(saved, own) : own;
  const before = projection["effective_frame"];
  const effective = structuredClone(withoutReplaced(before, drawn, otherFrameRows)) as Record<string, unknown>;
  if (saved) for (const row of otherFrameRows) {
    const field = row.kind === "look" ? shownField(row, {}, drawn) : undefined;
    if (typeof field?.stored === "number") setField(effective, field.path, field.stored);
    // The theme, not the funnel, sets the same width in another way, which this box cannot show.
    else if (row.look_kind === "value" && withoutReplaced(before, saved, [row]) !== before
      && withoutReplaced(before, own, [row]) === before) themeWidth.add(row.control);
  }
  projection["effective_frame"] = markupRecord(effective, drawn, otherFrameRows.filter(row => row.entry === "theme-frame"));
  if (unmatched.size) projection["unmatched_presets"] = [...unmatched];
  const notes = otherFrameRows.flatMap(row => {
    const note = unmatched.size ? inForce(row, stored ?? {}, looks) : undefined;
    return note ? [[row.control, note]] : themeWidth.has(row.control) ? [[row.control, "The theme's width applies."]] : [];
  });
  if (notes.length) projection["unmatched_notes"] = Object.fromEntries(notes);
}

/** The stored frame without the fields a look of the funnel's lies over: there the page draws the look, so a template has
 *  the look to replace. The same frame on a funnel that draws no looks. */
async function frameUnderLooks(c: AdminContext, funnel: LeadgenFunnelRow, stored: Record<string, unknown> | null) {
  const looks = parsedJsonRecord(funnel.theme_json)?.["looks"];
  let out = stored;
  if (stored && looks) for (const row of frameLookRows) {
    const path = bindingHomes(row, stored)[0]?.split(".") ?? [], without = structuredClone(out!), last = path.pop();
    const at = path.reduce<unknown>((group, key) => isRecord(group) ? group[key] : undefined, without);
    if (last === undefined || !isRecord(at) || at[last] === undefined) continue;
    delete at[last];
    if (shownField(row, without, looks)) out = without;
  }
  return out !== stored && (await funnelDrawsLooks(c.env.DB, c.env.CACHE, funnel.public_id)) === true ? out : stored;
}

// An applied template: `merged` was computed from `shown` (the frame with the funnel's looks read back). A look the
// template replaces is cleared, or it would still win on the page; every other look stays one, without a copy in the frame.
function templateLooksThrough(funnel: LeadgenFunnelRow, stored: Record<string, unknown>, shown: Record<string, unknown>,
  merged: Record<string, unknown>, template: EffectiveFrameConfig, inFrame: readonly MapRow[]): { frame: Record<string, unknown>; themeJson?: string; replaced: string[] } {
  const theme = parsedJsonRecord(funnel.theme_json) ?? {};
  const speaks = effectiveFrame(null, null, null, template).frame as unknown as Record<string, unknown>;
  const edits = controls(frameLookRows, stored).flatMap(({ row, source }) => {
    const field = shownField(row, stored, theme["looks"], source);
    if (!field || holdsField(merged, field)) return [];
    // Not shown and not in the template (logo settings without a strip): the look stays as stored.
    const inTemplate = field.path.split(".").reduce<unknown>((at, key) => (at as Record<string, unknown> | null | undefined)?.[key], speaks);
    if (!holdsField(shown, field) && inTemplate == null) return [];
    return [{ row, value: null, ...(source && { selector: { path: source.path, ...(source.row !== undefined && { row: source.row }) } }) }];
  });
  const through = edits.length ? writeFrameEdits(funnel.public_id, theme, merged, edits) : undefined;
  const nextTheme = through?.theme ?? theme;
  return { frame: frameWithoutEchoes(stored, through?.frame ?? merged, nextTheme["looks"]),
    themeJson: through && JSON.stringify(nextTheme),
    // A choice without a look value ("Medium") is stored in the frame, but it is a look the person set all the same.
    replaced: frameLookRows.filter(row => inFrame.includes(row) || (through && edits.some(edit => edit.row === row))).map(row => settingName(row.control)) };
}

/** Apply and Undo depend on the template and both columns of the frame revision. */
const asRead = (funnel: LeadgenFunnelRow) => ({
  where: " WHERE id = ? AND frame_template_id IS ? AND frame_config_json IS ? AND theme_json IS ?",
  row: [funnel.id, funnel.frame_template_id, funnel.frame_config_json, funnel.theme_json ?? null],
});

/** The press sends back what its question was built from and would write (If-Match); without it only the row read counts. */
const askedAbout = (c: AdminContext, revision: string): boolean => (c.req.header("If-Match")?.trim() || revision) === revision;

// {undo}: what an apply that replaced looks answered with. It puts the frame, the looks and the template back in one
// write, and only while the funnel still is as that apply left it. The body comes from a browser, so it is checked like
// any save.
async function undoTemplateApply(c: AdminContext, funnel: LeadgenFunnelRow, undo: unknown): Promise<Response> {
  const invalid = () => c.json({ error: "This Undo can't be used. Reload and choose the template you want." }, 400);
  const changedSince = () => c.json({ error: "The template wasn't applied, or someone saved this funnel since. Undo changed nothing." }, 412);
  if (!isRecord(undo)) return invalid();
  const { frame_template_id: templateId, frame_config_json: frameJson } = undo;
  if (undo["applied_template_id"] !== funnel.frame_template_id ||
    undo["revision"] !== stateToken(funnel.frame_config_json, funnel.theme_json ?? null)) return changedSince();
  if (templateId !== null && (typeof templateId !== "number" || !(await resolveFrameTemplateRow(c.env.DB, String(templateId))))) {
    return c.json({ error: "The template used before no longer exists, so nothing was changed." }, 400);
  }
  if (frameJson !== null && typeof frameJson !== "string") return invalid();
  const errors: Record<string, string> = {};
  const looks = undo["looks"] === null ? null : mergeLooks(undo["looks"], undefined, "funnel", errors);
  if (looks === undefined) return invalid();
  const themeJson = looks ? JSON.stringify({ ...parsedJsonRecord(funnel.theme_json), looks }) : funnel.theme_json ?? null;
  const frame = parsedJsonRecord(frameJson);
  if (Object.keys(errors).length || (frameJson !== null &&
    (!frame || validateFrameConfig(frameForValidation(frame, themeJson)).config === null))) return invalid();
  const next = rowAfterSave(funnel, { frame_template_id: templateId, frame_config_json: frameJson, theme_json: themeJson });
  const refused = await checkFunnelChange(c, next);
  if (refused) return c.json(refused, 409);
  const { where, row } = asRead(funnel);
  const update = await c.env.DB.prepare(
    "UPDATE leadgen_funnels SET frame_template_id = ?, frame_config_json = ?, theme_json = ?, updated_at = MAX(updated_at + 1, unixepoch())" + where,
  ).bind(templateId, frameJson, next.theme_json, ...row).run();
  if (update.meta.changes === 0) return changedSince();
  frameChanged(c, funnel, frameVersion(frameJson, next.theme_json));
  return c.json({ funnel_id: funnel.public_id, frame_template_id: templateId, undone: true, bumped_variants: await refreshFunnelFrame(c, funnel) });
}

// ---------------------------------------------------------------------------
// GET/PUT /funnels/:id/theme (04 §4.8 rows 3–4)
// ---------------------------------------------------------------------------

// Keep the editor's stored theme and resolve its swatches like the visitor page.
// Ignore unknown inline keys. A bad known value falls back to the control variant's base design.
async function themeProjection(
  db: D1Database,
  funnel: LeadgenFunnelRow,
  saved: Record<string, unknown> | null,
  cache: KVNamespace,
): Promise<Record<string, unknown>> {
  // S2-R7: the editor's view of theme_json — no looks / engine marker; a looks-only value reads as no theme.
  const stored = editorThemeJson(saved);
  const problems: Problem[] = [];
  let theme: ThemeJson | ThemeIdRef | null = null;
  if (stored !== null) {
    const validation = readThemeForDisplay(stored);
    problems.push(...validation.problems);
    theme = validation.theme;
  }
  const design = getFunnelDesign(await funnelBaseDesignId(db, funnel));
  // v3.1 §10.1: resolve the same KV record as the page and previews.
  // Missing or deleted records fall back to the base design.
  // The funnel's own values below apply only when the record exists.
  const themeRecord = theme !== null && isThemeIdRef(theme) ? await getThemeRecord(cache, theme.theme_id) : null;
  // D9/B3: the funnel's own values beside theme_id draw on top of its saved theme; `own` (only when it holds any)
  // is what the saved theme's rows show over that record in this funnel's editor (studio-records.ts).
  const tokens = resolveTokens(design, theme, null, withFunnelOwnValues(themeRecord, saved));
  const own = funnelOwnThemeValues(saved);
  const looks = saved && funnelLooksOf(saved);
  const shown = looks && await funnelRunsDynEngine(db, cache, funnel.public_id)
    ? readBack(own ?? stored ?? {}, defaultRows, looks, "theme") : undefined;
  return { theme: themeRecord ? stored : shown ?? stored, effective_tokens: tokens.roles, problems, ...(shown && themeRecord ? { own: shown } : own !== null && { own }) };
}

/** What "Save as a new theme" takes along of a funnel's own: its looks over those of its saved theme, and its own theme
 *  values inside that theme's record. `left` names, in words, what only a funnel can hold. Absent when it has neither. */
async function asNewTheme(cache: KVNamespace, saved: Record<string, unknown> | null): Promise<Record<string, unknown> | undefined> {
  const own: Record<string, unknown> = {}, left = new Set<string>();
  for (const [role, values] of Object.entries(funnelLooksOf(saved) ?? {})) {
    if (!isRecord(values)) { own[role] = values; continue; }
    const kept = Object.entries(values).filter(([key, value]) => {
      const [issue] = validateLook({ [role]: { [key]: value } }, "theme", true);
      if (issue) left.add(issue.message);
      return !issue;
    });
    if (kept.length) own[role] = Object.fromEntries(kept);
  }
  if (!Object.keys(own).length && !left.size && funnelOwnThemeValues(saved) === null) return;
  const themeId = saved?.["theme_id"];
  const record = typeof themeId === "string" ? await getThemeRecord(cache, themeId) : null;
  const looks = mergeThemeLooks(record?.looks, own as Looks);
  return { looks, left: [...left], ...(record && { record: { ...withFunnelOwnValues(record, saved), looks } }) };
}

export async function getFunnelThemeHandler(c: AdminContext): Promise<Response> {
  const funnel = await resolveFunnelRow(c.env.DB, c.req.param("id") ?? "");
  if (funnel === null) return c.json({ error: "Not Found" }, 404);
  const saved = parsedJsonRecord(funnel.theme_json);
  const projection = await themeProjection(c.env.DB, funnel, saved, c.env.CACHE);
  // CR-S6-6: only ?looks=1 adds the funnel's own looks for undo. Both views share the stored revision.
  if (c.req.query("looks") === "1") projection["looks"] = isRecord(saved?.["looks"]) ? saved["looks"] : {};
  const next = await asNewTheme(c.env.CACHE, saved);
  if (next) projection["as_new_theme"] = next;
  const own = funnelOwnThemeValues(saved);
  if (own) projection["own_words"] = ownValueWords(own);
  return recordJson(c, funnel.theme_json, projection);
}

export async function putFunnelThemeHandler(c: AdminContext): Promise<Response> {
  const funnel = await resolveFunnelRow(c.env.DB, c.req.param("id") ?? "");
  if (funnel === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);
  const guarded = wantsLookVersion(c) && await guardRecord(c, funnel.theme_json);
  if (guarded instanceof Response) return staleEdit(c);

  const prepared = await prepareFunnelTheme(c, funnel, body);
  if (prepared instanceof Response) return prepared;
  const { serialized, raw, own } = prepared;
  // DEV-57: as for the frame, a byte-identical save keeps the revision and skips the bump.
  if (funnel.theme_json === serialized) {
    const projection = await themeProjection(c.env.DB, funnel, raw, c.env.CACHE);
    projection["bumped_variants"] = 0;
    return recordJson(c, serialized, projection);
  }
  // Whole themes replace the assignment. Own groups merge into the theme we read.
  let bumped: number | Response;
  if (own) {
    bumped = await putFunnelOwnDyn(c, funnel, serialized);
    if (bumped instanceof Response) return bumped;
  } else {
    const update = await c.env.DB.prepare(
      "UPDATE leadgen_funnels SET theme_json = ?, updated_at = MAX(updated_at + 1, unixepoch()) WHERE id = ?" + (guarded ? " AND theme_json IS ?" : ""),
    ).bind(serialized, funnel.id, ...(guarded ? [funnel.theme_json] : [])).run();
    if (guarded && update.meta.changes === 0) return staleEdit(c);
    bumped = await refreshFunnelFrame(c, funnel);
  }
  frameChanged(c, funnel, frameVersion(funnel.frame_config_json, serialized));
  const projection = await themeProjection(c.env.DB, funnel, raw, c.env.CACHE);
  projection["bumped_variants"] = bumped;
  return recordJson(c, serialized, projection);
}

async function putFunnelOwnDyn(c: AdminContext, funnel: LeadgenFunnelRow, serialized: string | null) {
  // C-37: refresh when any version draws these settings, including a mixed A/B test.
  const draws = await funnelDrawsLooks(c.env.DB, c.env.CACHE, funnel.public_id);
  const update = await c.env.DB.prepare(
    "UPDATE leadgen_funnels SET theme_json = ?, updated_at = MAX(updated_at + 1, unixepoch()) WHERE id = ? AND theme_json IS ?",
  ).bind(serialized, funnel.id, funnel.theme_json ?? null).run();
  if (update.meta.changes === 0) return staleEdit(c);
  return draws === false ? 0 : refreshFunnelFrame(c, funnel);
}

// A group PUT edits the old field, a look PUT edits the key. Compare leaves, since both
// requests can echo an entire group. A preset supplying several keys may still be needed.
const defaultRows = MAP_ROWS.filter(row => row.kind === "look" && row.look.length &&
  (row.binding.owner === "theme" || row.binding.owner === "funnel-theme"));

// The editor sends the settings it was shown, so one missing from a sent group was reset. Its value may be stored as a
// look. A body that names looks speaks for them itself. An inline theme is sent whole, except dyn, which is kept.
function resetDefaults(before: Record<string, unknown>, raw: Record<string, unknown>, sent: Record<string, unknown>) {
  const looks = funnelLooksOf(before), gone: Record<string, Record<string, null>> = {};
  if (!looks || sent.looks !== undefined) return gone;
  for (const row of defaultRows) {
    const groups = bindingHomes(row).map(path => path.split(".")[0]!);
    if (!groups.some(group => Object.hasOwn(sent, group) || (raw.theme_id === undefined && group !== "dyn")) || oldFieldOf(row, raw)) continue;
    for (const key of Object.keys({ ...oldFieldOf(row, before)?.look, ...shownField(row, {}, looks)?.look }) as LookKey[]) {
      if (looks[row.role]?.[key] !== undefined) (gone[row.role] ??= {})[key] = null;
    }
  }
  return gone;
}

async function reconcileDefaults(c: AdminContext, funnel: LeadgenFunnelRow, raw: Record<string, unknown>, sent: unknown) {
  const before = parsedJsonRecord(funnel.theme_json);
  if (!before || before.theme_id !== raw.theme_id) return;
  const gone = isRecord(sent) ? resetDefaults(before, raw, sent) : {}, resets = Object.keys(gone).length > 0;
  const prior = mergedLooks(funnelLooksOf(before), gone), own = mergedLooks(funnelLooksOf(raw), gone);
  const edits = defaultRows.flatMap(row => {
    const key = row.look.find(k => own?.[row.role]?.[k] !== prior?.[row.role]?.[k]) ?? row.look[0]!;
    const field = oldFieldOf(row, raw);
    const value = own?.[row.role]?.[key];
    const changed = value !== prior?.[row.role]?.[key];
    return field && (changed || field.stored !== oldFieldOf(row, before)?.stored)
      ? [{ row, key, value, changed, field }] : [];
  });
  if ((!edits.length && !resets) || !await funnelRunsDynEngine(c.env.DB, c.env.CACHE, funnel.public_id)) return;
  if (resets) {
    if (own) raw.looks = own;
    else delete raw.looks;
  }
  const saved = typeof raw.theme_id === "string" ? await getThemeRecord(c.env.CACHE, raw.theme_id) : undefined;
  const previous = withFunnelOwnValues(saved, before);
  for (const { row, key, value, changed, field } of edits) {
    // The editor copies the preset group on first edit. Its unchanged fields must not replace a look.
    if (!changed && previous && field.stored === oldFieldOf(row, previous)?.stored) continue;
    // Only a look of this very setting would win over the field. Without one the choice stays in the field.
    if (!changed && !(Object.keys(field.look) as LookKey[]).some(k =>
      (own?.[row.role]?.[k] ?? saved?.looks?.[row.role]?.[k]) !== undefined)) continue;
    const plan = planLookSave({ scope: "funnel", targetId: funnel.public_id, current: { theme: raw }, rows: MAP_ROWS,
      role: row.role, changes: changed ? { [key]: value ?? null } : field.look });
    for (const { owner, path } of plan.clear) {
      if (owner === "frame") continue;
      removeLeaf(raw, path);
      dropEmptiedGroups(raw, path, "funnel");
    }
    if (!changed) raw.looks = mergedLooks(raw.looks, plan.looks);
  }
}

// The plan needs the precise bytes its guarded theme PUT will store before it can version the following frame PUT.
export async function prepareFunnelTheme(c: AdminContext, funnel: LeadgenFunnelRow, body: Record<string, unknown>) {
  const prepared = await prepareThemeBody(c, funnel, body);
  if (prepared instanceof Response) return prepared;
  if (prepared.raw) await reconcileDefaults(c, funnel, prepared.raw, body["theme_json"]);
  if ((prepared.raw && JSON.stringify(prepared.raw)) === funnel.theme_json) return { ...prepared, serialized: funnel.theme_json };
  const next = rowAfterSave(funnel, { theme_json: prepared.raw && JSON.stringify(prepared.raw) });
  const refused = await checkFunnelChange(c, next);
  if (refused) return c.json(refused, 409);
  return { ...prepared, serialized: next.theme_json };
}

async function prepareThemeBody(c: AdminContext, funnel: LeadgenFunnelRow, body: Record<string, unknown>) {
  // C-34: {dyn} alone sets only the funnel's own saved-theme style settings, group by group (null clears a group).
  // Looks (draw-api v1 §2, D9/B3): {looks} (alone or with dyn) merges the funnel's own look values per key.
  if (body["theme_json"] === undefined && (body["dyn"] !== undefined || body["looks"] !== undefined)) {
    return prepareFunnelOwnDyn(c, funnel, body["dyn"], body["looks"]);
  }

  const rawBody = body["theme_json"];
  if (!isRecord(rawBody)) {
    return c.json(
      { error: "Validation failed", fields: { theme_json: "theme_json must be a JSON object" } },
      400,
    );
  }

  let raw: Record<string, unknown> = rawBody;
  const storedTheme = parsedJsonRecord(funnel.theme_json);
  // D9/B3: a funnel's own values beside theme_id. Each own group the body names replaces the stored one (null removes
  // it); a group it leaves out is kept while the funnel keeps the same saved theme (an editor that does not show them
  // never clears them) and goes with a switch to another saved theme.
  if (typeof rawBody["theme_id"] === "string") {
    const same = storedTheme?.["theme_id"] === rawBody["theme_id"];
    raw = Object.fromEntries(Object.entries(rawBody)
      .filter(([key, value]) => !((THEME_OWN_VALUE_KEYS as readonly string[]).includes(key) && value === null)));
    for (const key of THEME_OWN_VALUE_KEYS) {
      if (same && rawBody[key] === undefined && storedTheme?.[key] !== undefined) raw[key] = storedTheme[key];
    }
  }
  // 14 §14.3: same validation/versioning rules as the frame PUT. The §9.3
  // custom-hex palette rows are WARNINGS — they persist with the save.
  const validation = validateThemeForSave(raw);
  if (validation.theme === null) {
    return c.json({ error: "Validation failed", problems: validation.problems }, 400);
  }
  if (themeJsonKind(validation.theme) !== "ref") {
    if (raw["dyn"] !== undefined) {
      const errors: Record<string, string> = {};
      mergeThemeDyn(raw["dyn"], undefined, errors, storedTheme?.["dyn"]);
      if (Object.keys(errors).length > 0) return c.json({ error: "Validation failed", fields: errors }, 400);
    } else {
      // C-34: an inline theme saved without the dyn group keeps the funnel's own style settings (editors that do not
      // show them never clear them).
      const stored = parsedJsonRecord(funnel.theme_json);
      if (stored !== null && themeJsonKind(stored) === "inline" && isRecord(stored["dyn"])) {
        raw = { ...raw, dyn: stored["dyn"] };
      }
    }
  }

  // Looks (draw-api v1 §2): the funnel's own looks in a theme_json are checked like a {looks} save. A theme_json
  // without them keeps the stored ones (C-34: an editor that does not show them never clears them), on a saved-theme
  // switch too. The engine marker is never set or cleared here: a body may only repeat the stored one, and a body
  // without it keeps it. Nothing stored → the body is saved as it is (byte-identical to before).
  if (rawBody.part_looks !== undefined && JSON.stringify(rawBody.part_looks) !== JSON.stringify(storedTheme?.part_looks)) {
    return c.json({ error: "Change part looks in the section editor." }, 400);
  }
  if (rawBody["engine"] !== undefined && rawBody["engine"] !== storedTheme?.["engine"]) {
    return c.json(
      {
        error: "Validation failed",
        fields: { engine: "The page engine can't be changed with the theme. Leave it out." },
      },
      400,
    );
  }
  if (rawBody["looks"] !== undefined) {
    const errors: Record<string, string> = {};
    const looks = mergeLooks(rawBody["looks"], undefined, "funnel", errors, storedTheme?.["looks"]);
    if (Object.keys(errors).length > 0) return c.json({ error: "Validation failed", fields: errors }, 400);
    raw = { ...raw };
    if (looks === undefined) delete raw["looks"];
    else raw["looks"] = looks;
  }
  for (const key of ["looks", "engine", "part_looks"] as const) {
    if (rawBody[key] === undefined && storedTheme?.[key] !== undefined) raw = { ...raw, [key]: storedTheme[key] };
  }

  // v3.1 §10.1 assignment write-path: theme_json may be a {theme_id}
  // reference (validateTheme only checked its STRUCTURE, pure/no-KV) — the
  // referenced id must exist in the KV `lg-funnel-themes` store, checked
  // here where CACHE is available. Mirrors the 14 §14.3 "invalid never
  // persisted" rule: an unknown id is a real 400, nothing is written.
  if (isThemeIdRef(validation.theme)) {
    const exists = await themeRecordExists(c.env.CACHE, validation.theme.theme_id);
    if (!exists) {
      return c.json(
        {
          error: "Validation failed",
          problems: [
            {
              path: "theme_json.theme_id",
              scope: "theme",
              severity: "error",
              message: `Theme '${validation.theme.theme_id}' does not exist.`,
            },
          ],
        },
        400,
      );
    }
    // D9/B3: the funnel's own values pass the saved theme's own gate, as a PATCH of that saved theme carrying them
    // would (validateThemeBody over the stored record); nothing shared is written.
    const own = funnelOwnThemeValues(raw);
    const record = own === null ? null : await getThemeRecord(c.env.CACHE, validation.theme.theme_id);
    if (own !== null && record !== null) {
      const { errors } = validateThemeBody(own, withFunnelOwnValues(record, storedTheme));
      if (Object.keys(errors).length > 0) return c.json({ error: "Validation failed", fields: errors }, 400);
    }
  }

  return { serialized: JSON.stringify(raw), raw, own: false };
}

// C-34: PUT /funnels/:id/theme {dyn} — the funnel's own saved-theme style settings (message look, picture tiles…) for
// a funnel with no saved theme. Only the named groups change; the rest of theme_json is kept as stored. Empty → NULL.
// Looks (draw-api v1 §2, D9/B3): {looks} merges the funnel's own look values per key into theme_json.looks — beside
// theme_id when the funnel uses a saved theme, inside its own theme otherwise — and changes no other key.
async function prepareFunnelOwnDyn(
  c: AdminContext,
  funnel: LeadgenFunnelRow,
  patch: unknown,
  looksPatch?: unknown,
) {
  let stored = parsedJsonRecord(funnel.theme_json);
  if (patch !== undefined && stored !== null && themeJsonKind(stored) === "ref") {
    // FULL-V2 (C-34): a saved theme deleted after it was assigned is no saved theme. Every render already draws such
    // a funnel as one with no theme (resolveTokens: an absent record degrades to the base design), so the first own
    // setting replaces the dangling reference and the look changes only by that setting.
    const ref = stored["theme_id"];
    if (typeof ref !== "string" || await themeRecordExists(c.env.CACHE, ref)) {
      return c.json({ error: "This funnel uses a saved theme. Change this setting on that theme." }, 409);
    }
    // The funnel's own looks and its engine marker are not the deleted theme's: they stay.
    const own = Object.fromEntries(Object.entries(stored).filter(([key]) => key === "looks" || key === "engine" || key === "part_looks"));
    stored = Object.keys(own).length > 0 ? own : null;
  }
  const errors: Record<string, string> = {};
  const next: Record<string, unknown> = { ...(stored ?? {}) };
  if (patch !== undefined) {
    const current = { dyn: isRecord(stored?.["dyn"]) ? stored["dyn"] : undefined };
    const dyn = mergeThemeDyn(patch, current as Parameters<typeof mergeThemeDyn>[1], errors);
    delete next["dyn"];
    if (dyn !== undefined) next["dyn"] = dyn;
  }
  if (looksPatch !== undefined) {
    const looks = mergeLooks(looksPatch, stored?.["looks"], "funnel", errors);
    if (looks === undefined) delete next["looks"];
    else next["looks"] = looks;
  }
  if (Object.keys(errors).length > 0) return c.json({ error: "Validation failed", fields: errors }, 400);
  const validation = validateThemeForSave(next);
  if (validation.theme === null) return c.json({ error: "Validation failed", problems: validation.problems }, 400);
  const serialized = Object.keys(next).length === 0 ? null : JSON.stringify(next);
  return { serialized, raw: serialized === null ? null : next, own: true };
}

// ---------------------------------------------------------------------------
// GET /frame-templates (04 §4.8 row 5) — registry projection
// ---------------------------------------------------------------------------

// Small static thumbnail markup per template arrangement (§4.3 "visual
// thumbnails"): a band stack derived from the template's own defaults —
// deterministic registry data, no free CSS (the builder styles the classes).
// R2 P8 M10 — the SAME band stack for a BUILT-IN registry template and for a
// SAVED (`leadgen_frame_templates`) record. It used to take a FrameTemplateDef
// only, so a saved template had no thumbnail to show anywhere and the Templates
// tab fell back to a 3-key text pill of raw enums. The two callers differ only
// in where the complete config and the identity come from:
//   * built-in  → def.defaults (already complete) + def.id + def.arrangement;
//   * saved row → effectiveFrame(family defaults ⊕ the row's sparse frame_json)
//     + the row's public_id, with NO arrangement prose to read.
// R2 P8 FIX ROUND F4 (review-p8-4 F-5) — the arrangement string is NO LONGER a
// trust/benefit trigger, and neither is `trust_strip.placement`. Both were kept
// so the six built-ins emitted byte-identical markup to their pre-M10 selves;
// measured on this branch, that byte-identity was three LIES:
//   * saved row "White + trust bar" — trust_strip.enabled false, placement
//     "footer" → the placement fired the band, and the funnel using it renders
//     NO trust region at all (frame.ts renderTrustStripRegion: `if (!t.enabled)
//     return ""`);
//   * built-in `white-trust` — the same shape, from the same trigger;
//   * built-ins `centered` (arrangement "... → trust strip → ...") and
//     `header-cta` (arrangement "... → benefit bar → ...") — prose describing a
//     region their own defaults switch OFF.
// A thumbnail is a picture of what the template RENDERS, so the predicate is
// now the renderer's own: `enabled`. Three built-in thumbnails lose a band they
// were never entitled to; the picker CSS is untouched.
// R2 P8 F1 (M10, the consumer leg): the bands are derived ONCE, as DATA — a
// class list per band plus the thumb's own root class list. `frameThumbnailHtml`
// below serialises that data to markup for the callers that want markup; the
// Templates tab's island builds the SAME nodes with createElement from
// `thumbnail` (islands here are forbidden `innerHTML`, and re-deriving the bands
// client-side from frame_json would be a SECOND reader of one shape — §4 R1's
// exact defect). One derivation, two renderings; they cannot disagree.
export interface FrameThumbnailData {
  /** The thumb container's class list (background style included). */
  root_class: string;
  /** The identity `data-template-thumb` carries. */
  id: string;
  /** One class list per band span, top to bottom. */
  bands: string[];
}

function frameThumbnailData(id: string, d: EffectiveFrameConfig): FrameThumbnailData {
  const bands: string[] = [];
  if (d.disclosure.enabled && d.disclosure.location === "top_bar") {
    bands.push("lg-tpl-band lg-tpl-disclosure");
  }
  bands.push(`lg-tpl-band lg-tpl-logo lg-tpl-logo--${d.header.logo_align}`);
  if (d.progress.style !== "hidden") {
    bands.push(`lg-tpl-band lg-tpl-progress lg-tpl-progress--${d.progress.style}`);
  }
  bands.push(`lg-tpl-band lg-tpl-slot lg-tpl-slot--${d.section_slot.card}`);
  if (d.trust_strip.enabled) {
    bands.push("lg-tpl-band lg-tpl-trust");
  }
  if (d.benefit_bar.enabled) {
    bands.push("lg-tpl-band lg-tpl-benefit");
  }
  if (d.footer.enabled) {
    bands.push("lg-tpl-band lg-tpl-footer");
  }
  return { root_class: `lg-tpl-thumb lg-tpl-thumb--${id} lg-tpl-thumb--bg-${d.background.style}`, id, bands };
}

function frameThumbnailHtml(id: string, d: EffectiveFrameConfig): string {
  const data = frameThumbnailData(id, d);
  const bands = data.bands.map((cls) => `<span class="${escapeHtml(cls)}"></span>`).join("");
  return (
    `<div class="${escapeHtml(data.root_class)}"` +
    ` data-template-thumb="${escapeHtml(data.id)}" aria-hidden="true">${bands}</div>`
  );
}

function frameTemplateThumbnailHtml(def: FrameTemplateDef): string {
  return frameThumbnailHtml(def.id, def.defaults);
}

// A saved record's thumbnail. The row's frame_json is a SPARSE patch (that is
// what the Templates tab saves), so it is composed through the SAME
// effectiveFrame every other read path uses before any band is derived — a
// sparse row can never leave a group undefined here.
export function savedFrameTemplateThumbnailHtml(row: LeadgenFrameTemplateRow): string {
  const defaults = parseSavedFrameTemplateDefaults(row.frame_json);
  const { frame } = effectiveFrame(null, null, null, defaults);
  return frameThumbnailHtml(row.public_id, frame);
}

// The SAME bands, as data. R2 P8 F1 (M10): the Templates tab's island cannot
// mount `thumbnail_html` — islands here may not use innerHTML — so the wire
// carries the band class lists too and the island builds them with
// createElement. Both keys come from frameThumbnailData, so the picture the
// island paints is the picture this module composed, never a re-derivation.
export function savedFrameTemplateThumbnail(row: LeadgenFrameTemplateRow): FrameThumbnailData {
  const defaults = parseSavedFrameTemplateDefaults(row.frame_json);
  const { frame } = effectiveFrame(null, null, null, defaults);
  return frameThumbnailData(row.public_id, frame);
}

export function listFrameTemplatesHandler(c: AdminContext): Response {
  const items = FRAME_TEMPLATE_IDS.map((id) => {
    const def = FRAME_TEMPLATES[id];
    return {
      id: def.id,
      label: def.label,
      arrangement: def.arrangement,
      thumbnail_html: frameTemplateThumbnailHtml(def),
      defaults: def.defaults,
    };
  });
  return c.json({ items, default_template_id: DEFAULT_FRAME_TEMPLATE_ID });
}

// ---------------------------------------------------------------------------
// GET /sites/:site_id/branding (10 §10.5)
// ---------------------------------------------------------------------------

// Read-only. ALL CMS sites are legal — the preview selector lists every site
// with a status badge and previewing under any site's branding is allowed
// BEFORE activation (C4: branding is read-only site_settings data; nothing
// here creates or requires a leadgen_site_quotes row). Unknown site → 404.
export async function getSiteBrandingHandler(c: AdminContext): Promise<Response> {
  const siteId = (c.req.param("site_id") ?? "").trim();
  if (siteId === "") return c.json({ error: "Not Found" }, 404);
  const site = await c.env.DB.prepare("SELECT id FROM sites WHERE id = ? LIMIT 1")
    .bind(siteId)
    .first<{ id: string }>();
  if (site === null) return c.json({ error: "Not Found" }, 404);

  const branding = await resolveSiteBranding(c.env.DB, siteId);
  return c.json({
    site_id: siteId,
    ...branding,
    // §10.5: has_logo drives the preview-selector + preflight copy (§10.4 —
    // false = the funnel shows the site name as a text mark).
    has_logo: branding.logo_url !== null,
  });
}

// ---------------------------------------------------------------------------
// Rework M5 (§5-M5, §11D) — saved frame templates (leadgen_frame_templates).
// The DB-backed template records the Templates tab creates / saves-as / renames
// / duplicates / deletes (in-use guarded) + the ONE is_default (atomic swap) +
// "Apply to funnel…" (sets leadgen_funnels.frame_template_id). listFrameTemplates
// Handler above stays the CODE registry projection (thumbnails/arrangement);
// these handlers are the persisted saved-template surface.
// ---------------------------------------------------------------------------

function frameTemplateRowToApi(row: LeadgenFrameTemplateRow): Record<string, unknown> {
  return {
    ...row,
    frame_json: parseJsonColumn(row.frame_json),
    is_default: row.is_default !== 0,
    // R2 P8 M10: the SAME `thumbnail_html` key the built-in registry
    // projection (listFrameTemplatesHandler) already returns, so a saved
    // template can be shown with a real picture instead of a raw-enum pill.
    thumbnail_html: savedFrameTemplateThumbnailHtml(row),
    // …and its data-shaped sibling, which is what the admin island can actually
    // mount (see savedFrameTemplateThumbnail).
    thumbnail: savedFrameTemplateThumbnail(row),
  };
}

async function resolveFrameTemplateRow(db: D1Database, idParam: string): Promise<LeadgenFrameTemplateRow | null> {
  const selector = idSelector("frame_template", idParam);
  if (selector === null) return null;
  const sql =
    selector.column === "id"
      ? "SELECT * FROM leadgen_frame_templates WHERE id = ? LIMIT 1"
      : "SELECT * FROM leadgen_frame_templates WHERE public_id = ? LIMIT 1";
  return (await db.prepare(sql).bind(selector.value).first<LeadgenFrameTemplateRow>()) ?? null;
}

// Mirror resolveSavedFrameTemplateDefaultsFor. The global is_default flag
// seeds new funnels. Existing shells inherit only their own quote's default.
async function frameTemplateVersionBump(db: D1Database, templateId: number, nextFrame: string | null) {
  // The public resolver also supports databases from before per-quote defaults.
  const hasDefaults = await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    .bind("leadgen_quote_default_template").first();
  const fallback = hasDefaults
    ? "(SELECT frame_template_id FROM leadgen_quote_default_template WHERE quote_public_id = q.public_id)"
    : "NULL";
  const bump = db.prepare(`UPDATE leadgen_funnel_variants SET content_version = content_version + 1
    WHERE EXISTS (SELECT 1 FROM leadgen_frame_templates WHERE id = ?1 AND (?2 IS NULL OR frame_json IS NOT ?2))
      AND id IN (
        SELECT v.id FROM leadgen_funnel_variants v
        JOIN leadgen_funnels f ON f.id = v.funnel_id JOIN leadgen_quotes q ON q.id = f.quote_id
        WHERE v.status = 'active' AND f.status = 'active'
          AND COALESCE(v.frame_template_id, f.frame_template_id, ` + fallback + `) = ?1
      ) RETURNING id`).bind(templateId, nextFrame);
  return { bump, hasDefaults };
}

// name (≤60, required, unique) + frame_json (a FrameConfig defaults object that
// validateFrameConfig accepts with zero error-severity problems). Returns
// {name, frameJson} or a field error.
async function validateTemplateInput(
  db: D1Database,
  body: Record<string, unknown>,
  existing: LeadgenFrameTemplateRow | null,
): Promise<{ name: string; frameJson: string | null; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  let name = existing?.name ?? "";
  if (existing === null || body["name"] !== undefined) {
    const raw = typeof body["name"] === "string" ? body["name"].trim() : "";
    if (raw === "") errors["name"] = "name is required";
    else if (raw.length > 60) errors["name"] = "name must be at most 60 characters";
    else {
      const clash = await db
        .prepare("SELECT id FROM leadgen_frame_templates WHERE name = ? AND id != ? LIMIT 1")
        .bind(raw, existing?.id ?? -1)
        .first<{ id: number }>();
      if (clash) errors["name"] = `a template named '${raw}' already exists`;
      else name = raw;
    }
  }

  let frameJson: string | null = existing?.frame_json ?? null;
  if (existing === null || body["frame_json"] !== undefined) {
    const raw = body["frame_json"];
    if (!isRecord(raw)) errors["frame_json"] = "frame_json must be a JSON object";
    else {
      takeCleared(raw); // an unsaved "Follow the template" is sent as null
      const validation = validateFrameConfig(raw);
      if (validation.config === null) {
        errors["frame_json"] = "frame_json failed validation";
      } else {
        frameJson = JSON.stringify(raw);
      }
    }
  }
  return { name, frameJson, errors };
}

// GET /frame-template-records — the saved (DB) templates.
export async function listFrameTemplateRecordsHandler(c: AdminContext): Promise<Response> {
  // Match the explicit funnel and variant references in deleteFrameTemplateHandler.
  const rows = await c.env.DB.prepare(`
    WITH template_refs AS (
      SELECT frame_template_id, id AS funnel_id, NULL AS version_id
      FROM leadgen_funnels WHERE frame_template_id IS NOT NULL
      UNION ALL
      SELECT frame_template_id, funnel_id, id AS version_id
      FROM leadgen_funnel_variants WHERE frame_template_id IS NOT NULL
    )
    SELECT t.*, COUNT(DISTINCT r.funnel_id) AS funnel_count, COUNT(r.version_id) AS version_count
    FROM leadgen_frame_templates AS t
    LEFT JOIN template_refs AS r ON r.frame_template_id = t.id
    GROUP BY t.id
    ORDER BY t.is_default DESC, t.id ASC
  `).all<LeadgenFrameTemplateRow & { funnel_count: number; version_count: number }>();
  return c.json({
    items: (rows.results ?? []).map(({ funnel_count, version_count, ...row }) => ({
      ...frameTemplateRowToApi(row),
      used_by: { funnels: funnel_count, versions: version_count },
    })),
  });
}

// GET /frame-template-records/:id
export async function getFrameTemplateHandler(c: AdminContext): Promise<Response> {
  const row = await resolveFrameTemplateRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  return c.json(frameTemplateRowToApi(row));
}

// POST /frame-template-records — create / save-as (name + frame_json).
export async function createFrameTemplateHandler(c: AdminContext): Promise<Response> {
  const body = (await readJsonBody(c)) ?? {};
  const { name, frameJson, errors } = await validateTemplateInput(c.env.DB, body, null);
  if (Object.keys(errors).length > 0 || frameJson === null) {
    return c.json({ error: "Validation failed", fields: errors }, 400);
  }
  const publicId = mintPublicId("frame_template");
  await c.env.DB.prepare(
    "INSERT INTO leadgen_frame_templates (public_id, name, frame_json, is_default) VALUES (?, ?, ?, 0)",
  )
    .bind(publicId, name, frameJson)
    .run();
  const row = await c.env.DB.prepare("SELECT * FROM leadgen_frame_templates WHERE public_id = ? LIMIT 1")
    .bind(publicId)
    .first<LeadgenFrameTemplateRow>();
  if (!row) return c.json({ error: "Insert failed" }, 500);
  return c.json(frameTemplateRowToApi(row), 201);
}

// PATCH /frame-template-records/:id — rename and/or replace frame_json.
export async function updateFrameTemplateHandler(c: AdminContext): Promise<Response> {
  const existing = await resolveFrameTemplateRow(c.env.DB, c.req.param("id") ?? "");
  if (existing === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);
  const { name, frameJson, errors } = await validateTemplateInput(c.env.DB, body, existing);
  if (Object.keys(errors).length > 0) return c.json({ error: "Validation failed", fields: errors }, 400);
  // Slice 3.1d: a save that would switch the engine of a funnel drawn with this template is refused.
  const refused = await engineSwitchRefusal(c.env, { templates: frameJson === null || frameJson === existing.frame_json ? []
    : [{ id: existing.id, frameJson }] });
  if (refused) return c.json(refused, 409);
  const update = c.env.DB.prepare(
    "UPDATE leadgen_frame_templates SET name = ?, frame_json = ?, updated_at = unixepoch() WHERE id = ?",
  ).bind(name, frameJson ?? existing.frame_json, existing.id);
  const { bump } = await frameTemplateVersionBump(c.env.DB, existing.id, frameJson ?? existing.frame_json);
  await commitLeadgenContentChange(c, [update], bump, "leadgen.frame-template.update");
  const row = await c.env.DB.prepare("SELECT * FROM leadgen_frame_templates WHERE id = ? LIMIT 1")
    .bind(existing.id)
    .first<LeadgenFrameTemplateRow>();
  if (!row) return c.json({ error: "Update failed" }, 500);
  return c.json(frameTemplateRowToApi(row));
}

// POST /frame-template-records/:id/duplicate — copy (new lgft_, name "(copy)",
// never the default).
export async function duplicateFrameTemplateHandler(c: AdminContext): Promise<Response> {
  const src = await resolveFrameTemplateRow(c.env.DB, c.req.param("id") ?? "");
  if (src === null) return c.json({ error: "Not Found" }, 404);
  // Find a free "(copy)" name (unique constraint on name).
  let name = `${src.name} (copy)`;
  if (name.length > 60) name = `${src.name.slice(0, 53)} (copy)`;
  for (let n = 2; ; n++) {
    const clash = await c.env.DB.prepare("SELECT id FROM leadgen_frame_templates WHERE name = ? LIMIT 1").bind(name).first<{ id: number }>();
    if (!clash) break;
    name = `${src.name} (copy ${n})`;
    if (name.length > 60) name = `${src.name.slice(0, 48)} (copy ${n})`;
  }
  const publicId = mintPublicId("frame_template");
  await c.env.DB.prepare(
    "INSERT INTO leadgen_frame_templates (public_id, name, frame_json, is_default) VALUES (?, ?, ?, 0)",
  )
    .bind(publicId, name, src.frame_json)
    .run();
  const row = await c.env.DB.prepare("SELECT * FROM leadgen_frame_templates WHERE public_id = ? LIMIT 1")
    .bind(publicId)
    .first<LeadgenFrameTemplateRow>();
  if (!row) return c.json({ error: "Duplicate failed" }, 500);
  return c.json({ ...frameTemplateRowToApi(row), duplicated_from: src.public_id }, 201);
}

// PUT /frame-template-records/:id/default — SET-DEFAULT as an ATOMIC SWAP: clear
// the current default, set this one, in ONE batch (the partial unique index
// uq_lg_frame_templates_default forbids two =1, so clear MUST precede set).
export async function setDefaultFrameTemplateHandler(c: AdminContext): Promise<Response> {
  const row = await resolveFrameTemplateRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE leadgen_frame_templates SET is_default = 0, updated_at = unixepoch() WHERE is_default = 1"),
    c.env.DB.prepare("UPDATE leadgen_frame_templates SET is_default = 1, updated_at = unixepoch() WHERE id = ?").bind(row.id),
  ]);
  const updated = await c.env.DB.prepare("SELECT * FROM leadgen_frame_templates WHERE id = ? LIMIT 1")
    .bind(row.id)
    .first<LeadgenFrameTemplateRow>();
  if (!updated) return c.json({ error: "Update failed" }, 500);
  return c.json(frameTemplateRowToApi(updated));
}

// DELETE /frame-template-records/:id — §4.3-14 in-use guard: a template cannot
// be deleted while a funnel, variant or quote references it (409 naming referrers).
export async function deleteFrameTemplateHandler(c: AdminContext): Promise<Response> {
  const row = await resolveFrameTemplateRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  // The six of migration 0049: every funnel may stand on them.
  if (row.id <= 6) return c.json({ error: "Starting templates stay. Make a copy.", starting_template: true }, 409);
  // X26 takes precedence even when the template is a quote default.
  // Any funnel needing a marker still uses the template, so deletion will be refused.
  // Use the deferred marker callback to keep this check read-only.
  const refused = await engineSwitchRefusal(c.env, { templates: [{ id: row.id, frameJson: null }] }, () => {});
  if (refused) return c.json(refused, 409);
  const funnelRefs = await c.env.DB.prepare(
    "SELECT public_id, funnel_name FROM leadgen_funnels WHERE frame_template_id = ? ORDER BY id ASC",
  )
    .bind(row.id)
    .all<{ public_id: string; funnel_name: string }>();
  const variantRefs = await c.env.DB.prepare(
    `SELECT v.public_id, v.variant_label, f.funnel_name FROM leadgen_funnel_variants v
     LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE v.frame_template_id = ? ORDER BY v.id ASC`,
  )
    .bind(row.id)
    .all<{ public_id: string; variant_label: string; funnel_name: string | null }>();
  const funnels = funnelRefs.results ?? [];
  const variants = variantRefs.results ?? [];
  const { bump, hasDefaults } = await frameTemplateVersionBump(c.env.DB, row.id, null);
  const quotes = hasDefaults ? (await c.env.DB.prepare(
    "SELECT q.public_id, q.quote_name AS name FROM leadgen_quote_default_template d " +
    "JOIN leadgen_quotes q ON q.public_id = d.quote_public_id WHERE d.frame_template_id = ? ORDER BY q.id",
  ).bind(row.id).all<{ public_id: string; name: string }>()).results : [];
  if (funnels.length > 0 || variants.length > 0 || quotes.length > 0) {
    return c.json(
      {
        error: quotes.length
          ? `This template is in use. Choose another default template first in these quotes: ${quotes.map(q => q.name).join(", ")}.`
          : `Can't delete template '${row.name}': it is in use.`,
        // Both 409s expose funnel ids. Keep the named referrers for the Templates panel.
        funnels: funnels.map(f => f.public_id),
        in_use: {
          ...(quotes.length ? { quotes } : {}),
          funnels: funnels.map((f) => ({ public_id: f.public_id, name: f.funnel_name })),
          variants: variants.map((v) => ({ public_id: v.public_id, label: v.variant_label, funnel: v.funnel_name })),
        },
      },
      409,
    );
  }
  const writes = [c.env.DB.prepare("DELETE FROM leadgen_frame_templates WHERE id = ?").bind(row.id)];
  await commitLeadgenContentChange(c, writes, bump, "leadgen.frame-template.delete");
  return c.json({ ok: true, id: row.id, public_id: row.public_id, deleted: true });
}

async function applyFrameTemplateToVariant(
  c: AdminContext, funnel: LeadgenFunnelRow, variantPublicId: unknown,
  templateId: number | null, templateDefaults: EffectiveFrameConfig | null, dryRun: boolean,
): Promise<Response> {
  const db = c.env.DB;
  const variant = typeof variantPublicId === "string"
    ? await db.prepare("SELECT * FROM leadgen_funnel_variants WHERE public_id = ? AND funnel_id = ?")
        .bind(variantPublicId, funnel.id).first<LeadgenFunnelVariantRow>()
    : null;
  if (!variant) return c.json({ error: "Choose a version that belongs to this funnel." }, 400);

  const result = {
    scope: "variant", funnel_id: funnel.public_id, variant_id: variant.public_id, frame_template_id: templateId,
    replaced_customisations: [],
  };
  if (variant.frame_template_id === templateId) {
    return c.json({ ...result, applied: false, bumped_variants: 0, changes: [],
      confirmations: [templateId === null ? "This version already inherits its page template." : "This version already uses this template."] });
  }

  const quote = await db.prepare("SELECT * FROM leadgen_quotes WHERE id = ?").bind(funnel.quote_id).first<LeadgenQuoteRow>();
  if (!quote) return c.json({ error: "Not Found" }, 404);
  const previous = await resolveSavedFrameTemplateDefaultsFor(db, { funnel, variant, quote });
  // Clearing the version's pointer restores its funnel or quote default.
  const next = templateId === null
    ? await resolveSavedFrameTemplateDefaultsFor(db, { funnel, variant: { ...variant, frame_template_id: null }, quote })
    : templateDefaults;
  // The funnel's looks keep winning over any template, so a setting they hold does not move here.
  const stored = parsedJsonRecord(funnel.frame_config_json);
  const shown = await frameLooksShown(c, funnel, stored, stored && frameForValidation(stored, funnel.theme_json));
  const layout = (defaults: EffectiveFrameConfig | null) => resolveEffectiveFrameOnly({
    frame_config_json: shown === stored || (!stored && !defaults) ? funnel.frame_config_json : JSON.stringify(shown), theme_json: funnel.theme_json,
    frame_overrides_json: variant.frame_overrides_json, saved_template_defaults: defaults,
  });
  const before = layout(previous);
  const after = layout(next);
  // Compare the two served layouts. Both include the same authored funnel
  // and version overrides, so the preview only reports what this pointer moves.
  const { changes, confirmations } = before && after
    ? computeTemplateApply(null, after, before)
    : {
        changes: before === after ? [] : [{ path: "template", from: before?.template ?? null, to: after?.template ?? null }],
        confirmations: [after ? "This version will use the template’s page frame." : "This version will use the base design."],
      };
  const preview = { ...result, changes, confirmations: changes.length ? confirmations : ["This version’s layout stays the same."] };
  const revision = stateToken(variant.frame_template_id, changes);
  if (dryRun) return c.json({ ...preview, applied: false, ...(wantsLookVersion(c) && { revision }) });
  if (!askedAbout(c, revision)) return staleRecord(c);
  // Slice 3.1c: a save that would switch the funnel's engine is refused.
  const refused = await engineSwitchRefusal(c.env, { variants: [rowAfterSave(variant, { frame_template_id: templateId })] });
  if (refused) return c.json(refused, 409);

  // As in quotes-handlers.ts:4979, the pointer and cache version move in
  // one statement. The SQL guard also makes concurrent identical applies a no-op.
  const update = await db.prepare(`UPDATE leadgen_funnel_variants
    SET frame_template_id = ?, content_version = content_version + 1
    WHERE id = ? AND funnel_id = ? AND frame_template_id IS ?`)
    .bind(templateId, variant.id, funnel.id, variant.frame_template_id).run();
  const bumped = update.meta.changes;
  if (!bumped) {
    const now = await db.prepare("SELECT frame_template_id FROM leadgen_funnel_variants WHERE id = ?").bind(variant.id).first<{ frame_template_id: number | null }>();
    if (now?.frame_template_id !== templateId) return staleRecord(c); // another template was chosen meanwhile
  }
  if (bumped && funnel.status === "active" && variant.status === "active") {
    await leadgenPublicChange(c.env, cacheExecutionCtx(c) as ExecutionContext | undefined, {
      variantIds: [variant.id], reason: "leadgen.variant.frame-template",
    });
  }
  return c.json({ ...preview, applied: bumped > 0, bumped_variants: bumped, materialised: false });
}

// POST /funnels/:id/apply-template — without a scope, set the funnel's base
// template (leadgen_funnels.frame_template_id), RECONCILE the funnel's own
// frame_config_json with it, and bump its active variants so visitors get the
// new layout (03 §3.1). {template_id:null} clears the pointer (→ the funnel
// falls back to frame_config_json.template, effectiveFrame's behavior) and
// changes no leaf.
//
// R2 P8 M3 / R2-1 — WHY the write is not the pointer alone. The pointer is only
// the BASE layer of effectiveFrame, and a funnel that has ever been saved
// carries a frame_config_json that shadows the leaves it holds: measured on this
// branch against a realistic column (test/leadgen-p8-m3-apply-template.test.ts,
// CHARACTERISATION leg), a pointer-only apply moved 27 of 29 comparable leaves,
// preserving only the operator's 2 own customisations.
//
// R2 P8 FIX ROUND F4 — and WHY that write is a RECONCILE, not a copy.
// computeTemplateApply materialises the template's leaves over the funnel's
// config and then PRUNES the echoes, so the column stops being a full shadow of
// its own base. Same served page (the pruned leaf comes back from the base it
// was copied from); no shadow over a variant's own frame_template_id (F-2: A/B
// arms can differ again); and `replaced_customisations` stops counting a
// previous apply's own writes as the operator's (F-1). See designs/frames.ts for
// the rule and test/leadgen-p8-m3-apply-template.test.ts for the driven counts.
//
// R2 P8-4 FIX ROUND F9 amended that prune, and this note with it. F4 wrote
// "PRUNES every leaf the template's own base already gives" and that is no
// longer what happens: pruning by agreement-with-the-base DELETED
// OPERATOR-AUTHORED VALUES (review-p8-4b F-B, driven — a column holding the
// operator's own `header.logo_align:"left"` lost the leaf to a template whose
// base also said "left", with `replaced_customisations:[]`). The prune now
// drops only what THIS apply materialised, plus an echo the column already
// carried; a leaf the operator authored and this apply does not move is KEPT
// even when the incoming base agrees with it. So the column holds the funnel's
// differences from its template PLUS the operator's own authored leaves — see
// the F9 invariant in designs/frames.ts ("a value the operator chose is never
// silently discarded — preserved in the column, or named in the warning").
//
// `dry_run:true` returns the SAME changes/confirmations with NO write, so the
// Templates tab's confirm dialog can enumerate what this apply really does
// (M3: the four sentences it used to hardcode were all false) instead of
// promising a fixed list.
export async function applyFrameTemplateToFunnelHandler(c: AdminContext): Promise<Response> {
  const funnel = await resolveFunnelRow(c.env.DB, c.req.param("id") ?? "");
  if (funnel === null) return c.json({ error: "Not Found" }, 404);
  const body = (await readJsonBody(c)) ?? {};
  if (body.scope !== undefined && body.scope !== "variant") {
    return c.json({ error: "Choose a valid template scope." }, 400);
  }
  if (body.undo !== undefined) return undoTemplateApply(c, funnel, body.undo);
  const raw = body["template_id"] ?? body["frame_template_id"] ?? null;
  let templateId: number | null = null;
  let templateDefaults: EffectiveFrameConfig | null = null;
  if (raw !== null && raw !== undefined && raw !== "") {
    const tpl = await resolveFrameTemplateRow(c.env.DB, String(raw));
    if (tpl === null) {
      return c.json({ error: "Validation failed", fields: { template_id: "template does not exist" } }, 400);
    }
    templateId = tpl.id;
    templateDefaults = parseSavedFrameTemplateDefaults(tpl.frame_json);
  }

  const dryRun = body["dry_run"] === true || (c.req.query("dry_run") ?? "") === "1";
  if (body.scope === "variant") {
    return applyFrameTemplateToVariant(c, funnel, body.variant_id, templateId, templateDefaults, dryRun);
  }

  const stored = await frameUnderLooks(c, funnel, parsedJsonRecord(funnel.frame_config_json));
  // The funnel's looks count as its own settings: the page draws them over the frame.
  const shown = await frameLooksShown(c, funnel, stored, stored && frameForValidation(stored, funnel.theme_json));
  const currentDefaults = await resolveSavedFrameTemplateDefaults(c.env.DB, funnel.frame_template_id);
  const applied = computeTemplateApply(shown as StoredFrameConfig | null, templateDefaults, currentDefaults);
  const lookRows = frameLookRows.filter(row => applied.replaced_customisations.includes(bindingHomes(row)[0] ?? ""));
  const { frame, themeJson, replaced } = templateDefaults !== null &&
    (shown !== stored || (lookRows.length > 0 && (await funnelDrawsLooks(c.env.DB, c.env.CACHE, funnel.public_id)) === true))
    ? templateLooksThrough(funnel, stored ?? {}, shown ?? {}, applied.merged as Record<string, unknown>, templateDefaults, lookRows)
    : { frame: applied.merged, themeJson: undefined, replaced: [] };
  // Said before the press, by name: these are the looks the write below replaces.
  if (replaced.length) applied.confirmations.push(`It replaces looks you set: ${replaced.join(", ")}. Undo brings them back.`);

  // The reconciled config and the pointer move in ONE statement — a funnel can
  // never be left pointing at a template its own column still contradicts.
  // Nothing to reconcile (clearing the pointer, or a config already equal to
  // what this apply computes) leaves the column exactly as it was.
  const serialized = JSON.stringify(frame);
  const materialise = templateDefaults !== null && (funnel.frame_config_json !== serialized || themeJson !== undefined);
  const next = rowAfterSave(funnel, {
    frame_template_id: templateId, frame_config_json: materialise ? serialized : undefined, theme_json: themeJson,
  });
  // Predict the marker without writing it, including for the preview's lost-answer Undo.
  const refused = await checkFunnelChange(c, next);
  const nextFrame = next.frame_config_json, nextTheme = next.theme_json ?? null;
  // The way back is known before the write: its revision is of the values THIS apply writes, never of a row read later.
  const undo = replaced.length === 0 ? undefined : {
    frame_template_id: funnel.frame_template_id, frame_config_json: funnel.frame_config_json,
    looks: themeJson === undefined ? null : parsedJsonRecord(funnel.theme_json)?.["looks"], // null: none was cleared
    applied_template_id: templateId, revision: stateToken(nextFrame, nextTheme),
  };
  const revision = stateToken(funnel.frame_template_id, funnel.frame_config_json, funnel.theme_json ?? null, nextFrame, nextTheme);

  if (dryRun) {
    return c.json({
      funnel_id: funnel.public_id,
      frame_template_id: templateId,
      applied: false,
      changes: applied.changes,
      replaced_customisations: applied.replaced_customisations,
      confirmations: applied.confirmations,
      ...(wantsLookVersion(c) && { revision }),
      ...(undo && { undo_after: undo }), // the editor keeps it before the press: the answer to the write may never arrive
    });
  }
  if (!askedAbout(c, revision)) return staleRecord(c);

  // Slice 3.1c: a save that would switch the funnel's engine is refused.
  if (refused) return c.json(refused, 409);
  const writeTheme = next.theme_json !== funnel.theme_json;
  const { where, row } = asRead(funnel);
  const update = await c.env.DB.prepare(
    "UPDATE leadgen_funnels SET frame_template_id = ?, " + (materialise ? "frame_config_json = ?, " : "") +
    (writeTheme ? "theme_json = ?, " : "") + "updated_at = MAX(updated_at + 1, unixepoch())" + where,
  ).bind(templateId, ...(materialise ? [nextFrame] : []), ...(writeTheme ? [nextTheme] : []), ...row).run();
  if (update.meta.changes === 0) {
    if (writeTheme && themeJson === undefined) {
      return c.json({ error: "Changes were made in another tab or by someone else. Press Back to preview the template again." }, 412);
    }
    return staleRecord(c);
  }
  if (materialise || writeTheme) frameChanged(c, funnel, frameVersion(nextFrame, nextTheme));
  const bumped = await refreshFunnelFrame(c, funnel);
  const updated = await resolveFunnelRow(c.env.DB, String(funnel.id));
  return c.json({
    funnel_id: funnel.public_id,
    frame_template_id: templateId,
    bumped_variants: bumped,
    applied: true,
    materialised: materialise,
    changes: applied.changes,
    replaced_customisations: applied.replaced_customisations,
    confirmations: applied.confirmations,
    ...(undo && { undo }),
    funnel: updated && { ...updated, theme_json: editorThemeJson(updated.theme_json) }, // S2-R7: the editor's view
  });
}
