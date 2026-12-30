// LeadGen admin UI — Sections tab (contract 03 §9.3 + 05 §12–§14, Phase-5
// Stage B). The Sections tab goes LIVE: the list (Create + filters + timeframe
// + after-paint analytics hydration) and the full-page editor at
// /admin/leadgen/sections/:id/edit — LEFT question/answer builder canvas,
// RIGHT inspector (curated §14.8 tokens + the §12.4/§12.11 answer→Offer mapping
// grid), a Desktop/Mobile preview toggle, a states simulator, the Google-Maps
// address-validation toggle (§12.8 — the key is a secret, never embedded), and
// continue-mode + default-boolean controls. SSR drives the JSON API in-process
// via ui.ts's apiJson. Inline scripts are strict ES5 (layout.ts constraint,
// asserted by the ES5 parse test). Every author value is escapeHtml-escaped.

import { storedLookKinds } from "./look-panel/stored-kinds";
import { listChoices, listFilter, listFilterBar, listHeader, reportButton, reportCells } from "./builder-list";
import {
  escapeHtml,
  renderListPager,
  listFilterScript,
  renderKebabOpen,
  KEBAB_CLOSE,
  kebabMenuScript,
} from "../templates/layout";
import {
  resolveDateWindow,
  renderDateWindowControl,
  dateWindowParams,
  dateWindowSuffix,
  LG_DATE_WINDOW_STYLES,
  LG_DATE_WINDOW_SCRIPT,
  type DateWindow,
} from "./date-window";
import {
  apiJson,
  branding,
  EMPTY_PAGING,
  EM_DASH,
  leadgenPageShell,
  leadgenStandalonePageShell,
  leadgenListQuery,
  pageParam,
  useInspectorV2,
  renderLeadgenTabs,
  statusBadge,
  studioActivePill,
  type ListBody,
  type LeadgenBranding,
  type UiContext,
} from "./ui";
import type { Paging } from "./router";
// FULL-FO (C-28): the list's dialog, analytics hydrator and row actions live in a shared module (the Studio's Section
// library screen serves the same code); the list page serves them with their defaults, unchanged.
import {
  SECTION_LIST_STYLES,
  placementFunnelChoices,
  renderSectionPlacementDialog,
  sectionListScript,
  sectionPlacementScript,
  OLDER_SECTION_ASKS,
} from "./sections-list-shared";
import { browserAsks } from "./studio/messages";
// Phase 4 (fix-contract v2.4 08, Slices D1+D2): the editor page assembles the
// Section STUDIO — ui-question-builder.ts is DELETED (the D2 §8.7 mapping
// panel removed its last consumer; the §12.11 grid assertions are ported to
// the studio suite).
import {
  SECTION_STUDIO_SCRIPT,
  SECTION_STUDIO_STYLES,
  renderSectionStudio,
  type CanvasTheme,
  type CanvasPageEngine,
  seededNewSectionContent,
  type StudioMappingSummary as MappingSummary,
  type StudioSectionView,
} from "./ui-section-studio";
// PC-9 (register, P1c): the "New Section" chrome badge below needs the REAL
// topbar height so it floats clear of renderStudioTopBar's 56px bar (that
// function lives in ui-section-studio.ts and is NOT this slice's to touch —
// studio-tokens.ts is a separate, already-exported shared module, so reading
// its token here carries no ownership conflict and can't drift out of sync).
import { STUDIO_GEOMETRY } from "./studio-tokens";
// §30.2 operator-owned browser Maps key — read ONLY to surface the absent-state
// note in the editor (the key value is NEVER embedded; the live geocode is P7).
import { resolveBrowserMapsKey } from "../../leadgen/maps";
import { ensureDynamicRegistered } from "../../public/leadgen/dynamic";
import { dynRuleFieldProviders } from "../../public/leadgen/dynamic/registry";
import { questionRuleFields, type RuleBuilderField } from "./rule-fields";
import { studioSectionBootstrap } from "./inspector/studio-records";
import { studioInspectorEntries } from "./inspector/spec/screens-editor";
import { STUDIO_LIBRARY_SCRIPT } from "./inspector/studio-library";
import { mintPublicId } from "../../leadgen/ids";
import { sectionRevision } from "./section-revision";
import type { LeadgenSectionApi } from "./db-types";
import { idSelector, parseJsonColumn } from "./offers-handlers";
import { resolveTokens, winningThemeId } from "../../public/leadgen/designs/theme";
import { getThemeRecord, themeRecordExists } from "../../public/leadgen/designs/theme-store";
import { getFunnelDesign } from "../../public/leadgen/designs/registry";
import { decideEngine } from "../../public/leadgen/look/engine";
import { funnelPageEngine } from "./sections-handlers";
import { funnelEngines, funnelsDrawingLooks } from "../../public/leadgen/look/engine-guard";
import { picturePreviewBranding } from "./picture-preview-branding";
import { withRequestReadCache } from "./request-read-cache";
import { flattenComponents } from "../../public/leadgen/components/content-schema";

// ---------------------------------------------------------------------------
// API shapes (sections-handlers.ts)
// ---------------------------------------------------------------------------

type SectionListItem = LeadgenSectionApi & {
  question_count: number;
  mapped_offer_count: number;
  completeness: "complete" | "incomplete" | "invalid" | "none";
};

export interface AnswerMapApiRow {
  question_id: string;
  question_key: string;
  internal_field: string;
  // §12.7 normalized answer_type — feeds the §12.11 type_mismatch cell text.
  answer_type: string;
  offer_id: number;
  offer_payload_field_path: string;
  provider_expected_type: string;
  // §8.5 API names (the parsed JSON columns) — NOT the DB `_json` column names.
  output_value_map: unknown;
  value_transform: unknown;
  required_for_offer: boolean;
  default_value: string | null;
  fallback_value: string | null;
  mapping_status: string;
  payload_schema_public_id?: string;
}

// The derived available-offer row (§12.1 rebuild output) carries the per-Offer
// mapping_state + the required-field counts the §12.11 publish verdict reads.
export interface AvailableOfferRow {
  offer_id: number;
  selected: boolean;
  mapping_state: string;
  required_fields_total: number;
  required_fields_mapped: number;
}

// v2.5 07 §7.3 / 12 §12.2 (DEV-55): the per-Offer provider-value projection —
// one row per SELECTED offer; `fields` keys are internal_fields, each carrying
// that offer's mapping path + parsed output_value_map. Chip data ONLY.
export interface OfferValueProjectionRow {
  offer_id: number;
  offer_public_id: string | null;
  offer_name: string;
  fields: Record<string, { path: string; values: Record<string, unknown> | null }>;
}

type SectionDetail = LeadgenSectionApi & {
  available_offers: AvailableOfferRow[];
  answer_maps: AnswerMapApiRow[];
  offer_values?: OfferValueProjectionRow[];
};

// §12.11 / §35: derive the section-level publish verdict + missing-required
// count. The verdict is "own rows only" (#27) and MUST agree with
// sectionValidationStatus() (the authoritative gate): an Offer is `error` when
// its state is invalid/incomplete OR one of this card's own edges is not
// `complete` (missing_required / type_mismatch / orphaned). Required fields
// mapped on other cards are checked per funnel path, so the required counts
// below are plain information and never block. Reading only the aggregated
// available-offer row misses the edge-level errors, so this also scans the
// loaded answer-map edges.
export function mappingSummaryOf(
  availableOffers: readonly AvailableOfferRow[],
  answerMaps: readonly AnswerMapApiRow[],
): MappingSummary {
  let requiredMissing = 0;
  let requiredMappedTotal = 0;
  let requiredFieldsTotal = 0;
  let publishable = true;
  for (const o of availableOffers) {
    const total = o.required_fields_total ?? 0;
    const mapped = o.required_fields_mapped ?? 0;
    requiredFieldsTotal += total;
    requiredMappedTotal += mapped;
    if (total > mapped) requiredMissing += total - mapped;
    if (o.mapping_state === "invalid" || o.mapping_state === "incomplete") publishable = false;
  }
  // Per-edge errors (sectionValidationStatus parity): any edge that is not
  // `complete` makes the Section unpublishable, exactly as the truth machine
  // pushes an `error` reason per non-complete edge.
  for (const m of answerMaps) {
    if (m.mapping_status !== "complete") publishable = false;
  }
  return {
    publishable,
    status: publishable ? "ok" : "error",
    required_missing_total: requiredMissing,
    // v3.1 §4.1: the top-bar "Mapping k / n complete" badge's real numbers.
    required_mapped_total: requiredMappedTotal,
    required_fields_total: requiredFieldsTotal,
  };
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const LG_SECTIONS_STYLES = `
/* R5 grant 1 (register S4-A1/A9/A10): the full-bleed Section Studio editor
   has NO admin-shell chrome to host these above the studio any more — golden
   is a self-contained full-screen editor with nothing above it. Both the
   error surfaces AND the /new "New Section" label now float as small,
   unobtrusive fixed-position affordances instead of pushing content down:
   [hidden] (ADMIN_STYLES' global rule) keeps them at zero layout impact in
   the (overwhelmingly common) no-error case — the golden look is untouched;
   an actual error/warning appears as a floating banner ON TOP of the studio,
   never as chrome ABOVE it.
   PC-9 fix (register, P1c): the pubid badge used to float at top:14px, which
   sits INSIDE renderStudioTopBar's 56px bar (ui-section-studio.ts) and
   painted directly over its "← Sections" back link — the operator's Image8
   overlap. renderStudioTopBar belongs to a different slice's owned region;
   its name input has no placeholder to lean on instead (verified —
   #lg-section-name emits only a value attr, blank for a brand-new
   Section), so dropping the badge would silently remove the "you are
   creating, not editing" signal with nothing replacing it. The safe,
   in-scope fix: keep the badge but clear the topbar entirely by dropping it
   BELOW the bar (topBarHeight + the original 14px margin) instead of the
   page's very top edge — still a floating, non-content-pushing affordance,
   now never over topbar chrome at any viewport width (the bar's height is
   fixed regardless of width). */
.lg-editor-pubid{position:fixed;top:${STUDIO_GEOMETRY.topBarHeight + 14}px;left:14px;z-index:500;color:var(--c-muted);font-size:11px;background:#fff;border:1px solid var(--c-border);border-radius:6px;padding:3px 8px;box-shadow:0 1px 3px rgba(16,24,40,.08)}
#lg-section-error,[data-studio-save-problems]{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:600;max-width:560px;width:calc(100% - 28px);box-shadow:0 4px 16px rgba(16,24,40,.12)}
#lg-section-error{margin:0}
[data-studio-save-problems]{margin:0}
[data-studio-save-problems][hidden]{display:none!important}
/* R4a E3-S1: the row "Usage" action — an inline expandable panel replacing
   window.alert() (same data: GET .../usage, now readable + dismissible). */
.lg-usage-row td{background:var(--c-surface);border-top:0}
.lg-usage-panel{font-size:12.5px;color:var(--c-text)}
.lg-usage-panel ul{margin:6px 0 0;padding-left:18px}
.lg-usage-panel li{margin:2px 0}
${SECTION_STUDIO_STYLES}
`;


// ---------------------------------------------------------------------------
// List page (03 §9.3)
// ---------------------------------------------------------------------------

const SECTION_LIST_COLUMNS: ReadonlyArray<{ label: string; numeric?: boolean; metric?: string }> = [
  { label: "Name" },
  { label: "Activity / Vertical" },
  { label: "Questions", numeric: true },
  { label: "Mapped Offers", numeric: true },
  { label: "Mapping completeness" },
  { label: "Status" },
  { label: "Views", numeric: true, metric: "views" },
  { label: "Continue rate", numeric: true, metric: "continue_rate" },
  { label: "Validation-error rate", numeric: true, metric: "validation_error_rate" },
  { label: "Actions" },
];

function completenessBadge(c: SectionListItem["completeness"]): string {
  const map: Record<string, { cls: string; label: string }> = {
    complete: { cls: "badge badge-published", label: "complete" },
    incomplete: { cls: "badge badge-scheduled", label: "incomplete" },
    invalid: { cls: "badge badge-archived", label: "invalid" },
    none: { cls: "badge badge-draft", label: "no offers" },
  };
  const chosen = map[c] ?? { cls: "badge badge-draft", label: "no offers" };
  return `<span class="${chosen.cls}" data-completeness="${escapeHtml(c)}">${escapeHtml(chosen.label)}</span>`;
}

function renderSectionListRow(s: SectionListItem, editQuery = ""): string {
  const builder = !editQuery;
  const name = escapeHtml(s.section_name);
  // R4a E3-NEW-9: the server supports reactivating via the same general
  // PATCH {status} the editor's Advanced surfaces already use
  // (sections-handlers.ts patchSectionHandler; "status" rides
  // SECTION_PATCH_FIELDS) — an archived row gets a real Reactivate action
  // instead of a disabled Archive button promising nothing.
  const archiveOrReactivate =
    s.status === "archived"
      ? `<button type="button" class="lg-kebab-item" role="menuitem" data-section-reactivate="${escapeHtml(s.public_id)}" data-entity-name="${name}">Reactivate</button>`
      : `<button type="button" class="lg-kebab-item lg-kebab-danger" role="menuitem" data-section-archive="${escapeHtml(s.public_id)}" data-entity-name="${name}">Archive</button>`;
  // Round-4 A-2 (row R4-02/R4-38): Edit stays a direct link; Duplicate/Usage/
  // Archive-or-Reactivate/Delete move into the shared kebab (renderKebabOpen/
  // KEBAB_CLOSE, layout.ts). Duplicate -> POST /sections/:id/duplicate.
  // Fix-round correction: P1c (commit 3943892/4bc4600) gave DELETE
  // /sections/:id a REAL contract — it guards on variant references
  // (leadgen_funnel_variant_sections, already checked before) AND rule
  // references (leadgen_funnel_rules.target_section_id, added in 3943892) ->
  // 409 "This section is used by quotes — archive it instead"; unreferenced
  // -> HARD DELETE (the row + its own answer-map/available-offer children are
  // permanently removed — no more archive-flip on that path). Archive/
  // Reactivate are therefore the SEPARATE, unconditional PATCH {status} leg
  // (patchSectionHandler already accepts "status", SECTION_LIST_SCRIPT below)
  // — Archive can never be refused and never destroys data; Delete is the
  // guarded, permanent one — matching the label the button already carried.
  // Usage keeps its EXISTING inline-panel toggle (data-section-usage + the
  // sibling .lg-usage-row below) untouched — only its button now lives inside
  // the kebab; note the panel itself still renders only body.usage.variants
  // (sectionUsageHandler's response shape), not the newer usage.rules the
  // same P1c commit added — a section blocked ONLY by a rule reference would
  // show "Not used by any funnel variant" in Usage while Delete still 409s, a
  // real but pre-existing display gap outside this deliverable's scope.
  return `<tr data-entity-id="${s.id}" data-entity-name="${name}">
  <td${builder ? " data-row-name" : ""}>${name}</td>
  <td>${escapeHtml(s.activity)} / ${escapeHtml(s.vertical)}</td>
  <td class="lg-num"${builder ? ' data-column="Questions"' : ""}>${s.question_count}</td>
  <td class="lg-num"${builder ? ' data-column="Mapped offers"' : ""}>${s.mapped_offer_count}</td>
  <td${builder ? ' data-column="Mapping"' : ""}>${completenessBadge(s.completeness)}</td>
  <td${builder ? " data-row-status" : ""}>${statusBadge(s.status)}</td>
  ${builder ? reportCells(SECTION_LIST_COLUMNS) : `<td class="lg-num" data-metric="views"><span class="skel" aria-hidden="true"></span></td>
  <td class="lg-num" data-metric="continue_rate"><span class="skel" aria-hidden="true"></span></td>
  <td class="lg-num" data-metric="validation_error_rate"><span class="skel" aria-hidden="true"></span></td>`}
  <td${builder ? " data-row-actions" : ""}><div class="table-actions">${builder ? reportButton : ""}
    <a href="/admin/leadgen/sections/${escapeHtml(s.public_id)}/edit${editQuery}" class="btn btn-sm btn-secondary">Edit</a>
    ${renderKebabOpen(name)}<button type="button" class="lg-kebab-item" role="menuitem" data-section-place="${escapeHtml(s.public_id)}" data-entity-name="${name}" aria-haspopup="dialog">Copy into a funnel…</button>
    <button type="button" class="lg-kebab-item" role="menuitem" data-section-duplicate="${escapeHtml(s.public_id)}" data-entity-name="${name}">Duplicate</button>
    <button type="button" class="lg-kebab-item" role="menuitem" data-section-usage="${escapeHtml(s.public_id)}" aria-expanded="false">Usage</button>
    ${archiveOrReactivate}
    <button type="button" class="lg-kebab-item lg-kebab-danger" role="menuitem" data-section-delete="${escapeHtml(s.public_id)}" data-entity-name="${name}">Delete</button>${KEBAB_CLOSE}
  </div></td>
</tr>
<tr class="lg-usage-row" data-section-usage-row="${escapeHtml(s.public_id)}" hidden>
  <td colspan="${SECTION_LIST_COLUMNS.length}"><div class="lg-usage-panel" data-section-usage-panel role="status" aria-live="polite"></div></td>
</tr>`;
}

function renderSectionsToolbar(
  filters: { search: string; activity: string; vertical: string; status: string; used: string },
  verticals: string[],
  activities: string[],
  dateWindow: DateWindow,
  currentQuery: URLSearchParams,
  total: number | null,
  editQuery = "",
): string {
  const options = (values: string[], selected: string): string =>
    values
      .map((v) => `<option value="${escapeHtml(v)}"${v === selected ? " selected" : ""}>${escapeHtml(v)}</option>`)
      .join("");
  function usedChip(value: string, label: string): string {
    const next = new URLSearchParams(currentQuery);
    next.delete("page");
    if (value === "") next.delete("used");
    else next.set("used", value);
    const active = filters.used === value;
    return `<a href="?${escapeHtml(next.toString())}" class="btn btn-sm ${active ? "btn-primary" : "btn-outline"}"${active ? ' aria-current="true"' : ""}>${escapeHtml(label)}</a>`;
  }
  const usedFilters = `<div class="lg-section-used" role="group" aria-labelledby="lg-section-used-label">
      <span id="lg-section-used-label">Used</span>
      ${usedChip("", "Anywhere")}${usedChip("live", "In a live funnel")}${usedChip("none", "Not used")}
    </div>`;
  if (!editQuery) return listHeader("Sections", total,
    '<a href="/admin/leadgen/sections/new" class="btn btn-primary" data-create-section>+ New section</a>') + `
  <div class="builder-filters" data-bars-from="650">
    <div class="toolbar-search"><input type="search" name="search" class="form-input" placeholder="Search sections…" value="${escapeHtml(filters.search)}" aria-label="Search sections" /></div>
    ${listFilter(currentQuery, "activity", "Activity", filters.activity, listChoices("All activities", activities))}
    ${listFilter(currentQuery, "vertical", "Vertical", filters.vertical, listChoices("All verticals", verticals))}
    ${listFilterBar(currentQuery, "status", "Status", filters.status, [["", "All statuses"], ["active", "Active"], ["archived", "Archived"]])}
    <div class="lg-section-used" role="group" aria-label="Used">${listFilter(currentQuery, "used", "Used", filters.used, [["", "Any usage"], ["live", "In live funnels"], ["none", "Not used"]])}</div>
    ${renderDateWindowControl(dateWindow, currentQuery, true)}
  </div>`;
  const start = `<div class="toolbar">
  <a href="/admin/leadgen/sections/new${editQuery}" class="btn btn-primary" data-create-section>+ Create a Section</a>`;
  return `${start}
  <div class="toolbar-search"><input type="search" name="search" class="form-input" placeholder="Search sections…" value="${escapeHtml(filters.search)}" aria-label="Search sections" /></div>
  <div class="toolbar-filters lg-section-filters">
    <select name="activity" class="form-select" aria-label="Activity"><option value="">All activities</option>${options(activities, filters.activity)}</select>
    <select name="vertical" class="form-select" aria-label="Vertical"><option value="">All verticals</option>${options(verticals, filters.vertical)}</select>
    <select name="status" class="form-select" aria-label="Status"><option value="">All statuses</option><option value="active"${filters.status === "active" ? " selected" : ""}>active</option><option value="archived"${filters.status === "archived" ? " selected" : ""}>archived</option></select>
    ${usedFilters}
  </div>
  ${renderDateWindowControl(dateWindow, currentQuery)}
</div>`;
}


const SECTION_LIST_SCRIPT = sectionListScript();
const SECTION_PLACEMENT_SCRIPT = sectionPlacementScript();
const OLDER_SECTION_SCRIPTS = browserAsks(SECTION_LIST_SCRIPT + SECTION_PLACEMENT_SCRIPT, OLDER_SECTION_ASKS);

export async function leadgenSectionsListPage(c: UiContext): Promise<Response> {
  const page = pageParam(c);
  const search = c.req.query("search")?.trim() ?? "";
  const activity = c.req.query("activity")?.trim() ?? "";
  const vertical = c.req.query("vertical")?.trim() ?? "";
  const status = c.req.query("status")?.trim() ?? "";
  const used = c.req.query("used") ?? "";
  const timeframe = resolveDateWindow({ range: c.req.query("range"), from: c.req.query("from"), to: c.req.query("to") });
  const currentQuery = leadgenListQuery(c);
  const classic = !useInspectorV2(c);
  const editQuery = classic ? "?inspector=1" : "";

  const qs = new URLSearchParams();
  if (page !== "") qs.set("page", page);
  if (search !== "") qs.set("search", search);
  if (activity !== "") qs.set("activity", activity);
  if (vertical !== "") qs.set("vertical", vertical);
  if (status !== "") qs.set("status", status);
  if (used !== "") qs.set("used", used);
  const query = qs.toString();

  const [listed, verticalsRes, activitiesRes, funnels] = await Promise.all([
    apiJson<ListBody<SectionListItem>>(c.env, `/api/admin/leadgen/sections${query === "" ? "" : `?${query}`}`),
    apiJson<{ items: string[] }>(c.env, "/api/admin/leadgen/verticals"),
    apiJson<{ items: string[] }>(c.env, "/api/admin/leadgen/activities"),
    placementFunnelChoices(c.env.DB),
  ]);

  const items = listed.ok ? listed.body.items : [];
  const paging: Paging = listed.ok ? listed.body.paging : EMPTY_PAGING;
  const rows =
    items.length === 0
      ? `<tr><td colspan="${SECTION_LIST_COLUMNS.length}"><div class="empty-state"><p>No sections yet${!classic ? "" : "."}</p><p class="form-help">Create a Section to build a reusable question unit.</p></div></td></tr>`
      : items.map((item) => renderSectionListRow(item, editQuery)).join("");

  const headerCells = SECTION_LIST_COLUMNS.map((col) => {
    const cls = col.numeric === true ? ' class="lg-num"' : "";
    return `<th scope="col"${cls}>${escapeHtml(col.label)}</th>`;
  }).join("");

  const loadErrorHtml = listed.ok
    ? ""
    : `<p class="alert alert-error" role="alert">${escapeHtml(listed.error)}</p>`;

  const content = `${renderLeadgenTabs("sections", dateWindowSuffix(timeframe))}
${loadErrorHtml}
${renderSectionsToolbar({ search, activity, vertical, status, used }, verticalsRes.ok ? verticalsRes.body.items : [], activitiesRes.ok ? activitiesRes.body.items : [], timeframe, currentQuery, listed.ok ? paging.total : null, editQuery)}
<div class="${!classic ? "builder-results" : "card"}">
  <div class="table-wrapper">
    <table ${!classic ? "data-builder-rows " : ""}class="${!classic ? "" : "table table--sticky-edges "}leadgen-sections-list" aria-label="Sections list" data-lg-analytics data-analytics-url-prefix="/api/admin/leadgen/sections/" data-analytics-from="${escapeHtml(timeframe.from)}" data-analytics-to="${escapeHtml(timeframe.to)}">
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
</div>
${renderSectionPlacementDialog(funnels)}
${renderListPager({ page: paging.page, per_page: paging.page_size, total: paging.total }, { search, activity, vertical, status, used, ...dateWindowParams(timeframe), ...(classic && { inspector: "1" }) })}`;

  return c.html(
    leadgenPageShell({
      list: true,
      builder: !classic,
      activePath: "/admin/leadgen/sections",
      userEmail: branding(c).userEmail,
      conversionsUiEnabled: branding(c).conversionsUiEnabled,
      content,
      styles: LG_SECTIONS_STYLES + SECTION_LIST_STYLES + LG_DATE_WINDOW_STYLES,
      scripts: kebabMenuScript + (classic ? OLDER_SECTION_SCRIPTS : SECTION_LIST_SCRIPT + SECTION_PLACEMENT_SCRIPT) + listFilterScript + LG_DATE_WINDOW_SCRIPT,
    }),
  );
}

// ---------------------------------------------------------------------------
// Editor page (03 §9.3 → fix-contract v2.4 08) — the Section STUDIO
// ---------------------------------------------------------------------------

interface EditorData {
  section: SectionDetail | null; // null = new
  summary: MappingSummary;
  // §30.2: whether the operator-owned browser Maps key is configured. false ⇒
  // the editor shows "Maps key not configured — autofill disabled".
  mapsKeyConfigured: boolean;
  // FIX 8c (§8.4): whether the admin AI image route is usable — false hides
  // the media picker's "Generate with AI" affordance.
  aiImageAvailable: boolean;
}

// An empty summary for the /new editor (no offers, nothing to publish yet).
const EMPTY_SUMMARY: MappingSummary = {
  publishable: true,
  status: "ok",
  required_missing_total: 0,
  required_mapped_total: 0,
  required_fields_total: 0,
};

// The #lg-section-data JSON state blob. Serialized + `<`-escaped so a hostile
// author value can never break out of the <script type="application/json">.
// D2 (§8.7): `selected_offers` rides along — the island's save body persists
// the SELECTED set explicitly (a selected-but-unmapped Offer survives a
// studio save; the save path's parseAnswerMaps already consumed it).
// v2.5 §5.2: a NEW Section (null) seeds the BOUND QuestionHeadline +
// Subheadline pair — the blob and the SSR view use the SAME seed so the
// island model matches the served canvas.
// S2-B4: a read-back view (?look_view=1) carries the stored record's revision; the editor's If-Match must be that one.
const lookViewRevision = (s: SectionDetail): string | undefined => {
  const tag = (s as { look_view_revision?: unknown }).look_view_revision;
  return typeof tag === "string" ? tag : undefined;
};

function sectionDataBlob(section: SectionDetail | null, inspectorEnabled: boolean, revision?: string): string {
  const contentJson =
    section === null
      ? seededNewSectionContent()
      : section.content_json !== null
        ? section.content_json
        : { components: [] };
  const data = {
    public_id: section?.public_id ?? null,
    // The new page owns this key across retries. It has no stored section until Save succeeds.
    ...(inspectorEnabled && !section && { creation_id: mintPublicId("section") }),
    content: contentJson,
    answer_maps: section !== null ? section.answer_maps : [],
    selected_offers: (section?.available_offers ?? []).filter((o) => o.selected).map((o) => o.offer_id),
    continue_mode: section?.continue_mode ?? "button",
    address_validation_enabled: section?.address_validation_enabled ?? false,
    // v2.5 wave 2: DEV-55 per-Offer provider-value projection (07 §7.3 chip) +
    // the §9.5 Section-level overrides (Design-overrides drawer mode) — both
    // ADDITIVE keys; the island defaults them when absent (legacy blobs).
    offer_values: section?.offer_values ?? [],
    design_overrides: section?.design_overrides_json ?? null,
    ...(inspectorEnabled && studioSectionBootstrap(section)),
    // The Studio sends this back as If-Match, so a save over another operator's newer save is refused.
    ...(revision && { revision }),
  };
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

// Project the API SectionDetail into the studio's view model. The parsed
// content_json (already an object from the API) is coerced defensively — a
// corrupt/absent body renders the empty studio rather than crashing SSR.
// v2.5 §5.2: NEW Sections seed the bound headline/subheadline nodes.
function toStudioView(section: SectionDetail | null): StudioSectionView {
  const rawContent = section?.content_json;
  const components =
    section === null
      ? seededNewSectionContent().components
      : typeof rawContent === "object" && rawContent !== null && Array.isArray((rawContent as { components?: unknown }).components)
        ? ((rawContent as { components: unknown[] }).components as StudioSectionView["content"]["components"])
        : [];
  return {
    public_id: section?.public_id ?? null,
    section_name: section?.section_name ?? "",
    status: section?.status ?? "active",
    activity: section?.activity ?? "",
    vertical: section?.vertical ?? "",
    headline_text: section?.headline_text ?? "",
    subheadline_text: section?.subheadline_text ?? null,
    continue_mode: section?.continue_mode ?? "button",
    address_validation_enabled: section?.address_validation_enabled ?? false,
    content: { components },
  };
}

// R5 census split (register §A M2 / E.5b): sectionEditorHtml itself
// legitimately calls the golden renderSectionStudio (ui-section-studio.ts),
// but the small chrome it wraps around that call — the "New Section" pubid
// label and the two error/warning alert surfaces — has no golden depiction
// (golden's static mockup shows no new/unsaved/error state). Its OWN
// top-level render* block so golden-allowlist.mjs's scanner can classify it
// independently of the (golden-legit) call to renderSectionStudio.
function renderSectionEditorChrome(isNew: boolean): string {
  return `${isNew ? `<span class="lg-editor-pubid">New Section</span>` : ""}
  <p id="lg-section-error" class="alert alert-error" hidden role="alert"></p>
  <div class="studio-note is-warning" data-studio-save-problems hidden role="status" aria-live="polite"></div>`;
}

async function studioRuleQuoteId(c: UiContext): Promise<number> {
  let param = c.req.query("quote_id");
  if (param === undefined) {
    // Existing links on the quote editor open the bare section edit URL.
    const from = URL.parse(c.req.header("Referer") ?? "");
    if (from?.origin === new URL(c.req.url).origin) {
      param = /^\/admin\/leadgen\/quotes\/([^/]+)\/edit\/?$/.exec(from.pathname)?.[1];
    }
  }
  const selector = idSelector("quote", param ?? "");
  if (!selector) return 0;
  if (typeof selector.value === "number") return selector.value;
  const quote = await c.env.DB.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?")
    .bind(selector.value).first<{ id: number }>();
  return quote?.id ?? 0;
}

// R5-B3: the theme the Studio's "Preview theme" starts at when it is opened from a quote — the one saved theme
// every non-archived funnel variant of that quote uses (variant override over funnel). None or several → none.
// Preview only: the Studio never saves it.
// FULL-V2 (C-34): a saved theme deleted after it was assigned is no saved theme: the preview starts on the funnel's
// own look instead of asking for a theme that no longer exists.
async function studioPreviewThemeId(db: D1Database, cache: KVNamespace, quoteId: number): Promise<string | undefined> {
  if (quoteId <= 0) return undefined;
  const { results } = await db.prepare(
    `SELECT f.theme_json AS funnel_theme_json, v.frame_overrides_json AS frame_overrides_json
       FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
      WHERE f.quote_id = ? AND f.status != 'archived' AND v.status != 'archived'`,
  ).bind(quoteId).all<{ funnel_theme_json: string | null; frame_overrides_json: string | null }>();
  const ids = new Set((results ?? []).map(row =>
    winningThemeId(parseJsonColumn(row.funnel_theme_json), parseJsonColumn(row.frame_overrides_json)) ?? ""));
  const [only] = ids;
  return ids.size === 1 && only && await themeRecordExists(cache, only) ? only : undefined;
}

// R5-REV-D: the design and colour roles POST /sections/preview resolves for theme_id (sections-handlers.ts), for the
// Studio canvas's first paint. The canvas draws the default design (getFunnelDesign(null)).
async function studioCanvasTheme(cache: KVNamespace, themeId: string): Promise<CanvasTheme | undefined> {
  const record = await getThemeRecord(cache, themeId);
  if (record === null) return undefined;
  const tokens = resolveTokens(getFunnelDesign(null), { theme_id: record.id }, null, record);
  // S2-3.5b: the saved theme's looks (no funnel is in scope here, so no funnel's own looks).
  return { design: tokens.design, roles: tokens.roles, ...(record.looks && { looks: record.looks }) };
}

// R-h′ (§6 rule 4): the engine inputs of the page the Studio is opened from, for the canvas's first paint: the quote's
// live funnels, each over its served version (funnelPageEngine, the read funnelRunsDynEngine makes), when they all
// draw with the same engine. No quote, no funnel, or funnels that disagree → none: the section alone decides, as before.
async function studioCanvasEngine(db: D1Database, cache: KVNamespace, quoteId: number): Promise<CanvasPageEngine | undefined> {
  if (quoteId <= 0) return undefined;
  const { results } = await db.prepare("SELECT id, public_id FROM leadgen_funnels WHERE quote_id = ? AND status != 'archived' ORDER BY id")
    .bind(quoteId).all<{ id: number; public_id: string }>();
  // An A/B test with an older and a newer version has no one engine either.
  const ids = (results ?? []).map(row => row.id);
  const reading = Promise.all((results ?? []).map(row => funnelPageEngine(db, cache, row.public_id)));
  reading.catch(() => {}); // awaited below; a failure is thrown there
  const [whole, looks] = await Promise.all([funnelEngines(db, { CACHE: cache }, ids), funnelsDrawingLooks(db, { CACHE: cache }, ids)]);
  if ([...whole].some(([id, engine]) => engine === "classic" && looks.get(id))) return undefined;
  const pages = await reading;
  const engines = new Set(pages.map(page => page === null ? "none" : !page.config ? "dyn"
    : decideEngine({ config: page.config, themeDyn: page.themeDyn, framePacks: page.framePacks, marker: page.marker })));
  const [first] = pages;
  return engines.size === 1 && !engines.has("none") && first ? first : undefined;
}

// R5-H: the new editor opened straight from the Sections list has no quote link. A section that only one funnel
// uses names that funnel's quote, so the show-when picker offers its checkout facts (Exit discount claimed, Coupon
// applied). Sections shared by several quotes, or used by none, keep zero. The classic editor never reads this.
async function sectionOnlyQuoteId(db: D1Database, sectionId: number): Promise<number> {
  const rows = await db.prepare(
    `SELECT DISTINCT COALESCE(fvs.quote_id, f.quote_id) AS quote_id
     FROM leadgen_funnel_variant_sections fvs
     LEFT JOIN leadgen_funnel_variants v ON v.id = fvs.variant_id
     LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
     WHERE fvs.section_id = ? AND COALESCE(fvs.quote_id, f.quote_id) IS NOT NULL
     LIMIT 2`,
  ).bind(sectionId).all<{ quote_id: number }>();
  const ids = rows.results ?? [];
  return ids.length === 1 && Number.isSafeInteger(ids[0]!.quote_id) ? ids[0]!.quote_id : 0;
}

// A ZIP part's "Also fill these questions" picker offers the other screens' questions too: every question of
// every screen the quote shows, with the plain labels the rule pickers use (#14 D1).
async function quoteQuestionFields(db: D1Database, quoteId: number): Promise<RuleBuilderField[]> {
  if (quoteId <= 0) return [];
  const { results } = await db.prepare(
    `SELECT DISTINCT s.id AS id, s.section_name AS section_name, s.content_json AS content_json
     FROM leadgen_funnel_variant_sections fvs
     JOIN leadgen_sections s ON s.id = fvs.section_id
     LEFT JOIN leadgen_funnel_variants v ON v.id = fvs.variant_id
     LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
     WHERE fvs.quote_id = ?1 OR f.quote_id = ?1`,
  ).bind(quoteId).all<{ id: number; section_name: string; content_json: string | null }>();
  return questionRuleFields(results ?? []);
}

async function sectionEditorHtml(data: EditorData, c: UiContext): Promise<string> {
  ensureDynamicRegistered();
  const providers = dynRuleFieldProviders();
  const inspectorEnabled = useInspectorV2(c);
  const quoteId = providers.length || inspectorEnabled ? await studioRuleQuoteId(c) : 0;
  // The section's only quote feeds the Show when picker alone. The editor's own quote context, and the
  // requests it makes, stay those of the link that opened it.
  const ruleQuoteId = inspectorEnabled && quoteId === 0 && data.section !== null && c.req.query("quote_id") === undefined
    ? await sectionOnlyQuoteId(c.env.DB, data.section.id) : quoteId;
  const s = data.section;
  const isNew = s === null;
  const view = toStudioView(s);
  // None of these reads needs another's result: they start together, and each is awaited where its value is used.
  // Those without a fallback still fail the page there; the empty catch only covers an earlier failure.
  const ruleFieldsRead = Promise.all(providers.map(provider => provider.fields({ db: c.env.DB, quoteId: ruleQuoteId })));
  ruleFieldsRead.catch(() => {});
  // #14: the default editor only; the classic ?inspector=1 editor makes no extra query and keeps its bytes (X5).
  const reads = inspectorEnabled ? {
    mapsFillFields: quoteQuestionFields(c.env.DB, ruleQuoteId).catch(() => []),
    branding: flattenComponents(view.content.components).some(part => part.type === "ImageBlock" && part.props?.source === "auto_logo")
      ? picturePreviewBranding(c.env.DB, view.public_id, quoteId) : undefined,
    usage: s ? apiJson<{ live_funnels: number }>(
      c.env, `/api/admin/leadgen/sections/${encodeURIComponent(s.public_id)}/usage`,
    ).catch(() => null) : null,
    // R5-REV-B: opened from the Sections list, the section's only quote picks the start theme too (preview only).
    previewThemeId: studioPreviewThemeId(c.env.DB, c.env.CACHE, ruleQuoteId).catch(() => undefined),
    // Fix round 2 (fix1d R-i): the kinds a look is stored for at the quote's funnel scope; their old controls are hidden.
    lookKinds: storedLookKinds(c.env.DB, c.env.CACHE, { quoteId }).catch(() => []),
    // R-h′: the canvas decides its engine as the visitor page does.
    canvasEngine: studioCanvasEngine(c.env.DB, c.env.CACHE, ruleQuoteId).catch(() => undefined),
    funnelChoices: placementFunnelChoices(c.env.DB),
  } : undefined;
  reads?.branding?.catch(() => {});
  reads?.funnelChoices.catch(() => {});
  const ruleFields = (await ruleFieldsRead).flat();
  const mapsFillFields = reads ? await reads.mapsFillFields : [];
  const ruleQuoteAttr = ruleQuoteId > 0 && ruleFields.length ? ` data-lg-quote-id="${ruleQuoteId}"` : "";
  const overrides = s?.design_overrides_json;
  if (inspectorEnabled && overrides && typeof overrides === "object" && "verticalAlign" in overrides && overrides.verticalAlign === "center") {
    view.design_overrides = { verticalAlign: "center" };
  }
  if (reads?.branding) view.picture_branding = await reads.branding;
  let live = false;
  let usageNotice = "";
  if (reads && s) {
    const usage = await reads.usage;
    const count = usage?.ok ? usage.body?.live_funnels : undefined;
    if (typeof count === "number" && Number.isSafeInteger(count) && count >= 0) {
      live = count > 0;
    } else {
      live = true;
      usageNotice = '<p id="lg-section-usage-warning" class="studio-note is-warning" role="alert">Could not check usage. Keys stay locked.</p>';
    }
  }
  const previewThemeId = await reads?.previewThemeId;
  const lookKinds = reads ? await reads.lookKinds : [];
  const inspector = inspectorEnabled ? {
    entries: studioInspectorEntries(),
    sectionPublicId: view.public_id,
    quoteId: quoteId || null,
    live,
    ...(previewThemeId !== undefined && { themeId: previewThemeId }),
    ...(lookKinds.length > 0 && { storedLookKinds: lookKinds }),
    // FULL-FK (ruling C-25): the full-editor widgets load from their content-hashed chunk file.
    lazyWidgets: true,
  } : undefined;
  // R5-REV-D: the canvas's first paint draws that theme, as its re-render (theme_id) does.
  const savedCanvasTheme = previewThemeId === undefined ? undefined : await studioCanvasTheme(c.env.CACHE, previewThemeId).catch(() => undefined);
  // With no saved theme, the theme carries the engine alone.
  const canvasEngine = await reads?.canvasEngine;
  const canvasTheme: CanvasTheme | undefined = canvasEngine === undefined ? savedCanvasTheme : { ...savedCanvasTheme, engine: canvasEngine };
  // §7.4 "Normal designers see NO ids": the top bar carries the status badge
  // only — the public id lives on the Advanced surfaces (inspector Advanced
  // tab / debug drawer), never in normal-mode chrome.
  // R5 D7 (register S4-B5): the STUDIO topbar uses the golden dot+pill
  // treatment (studioActivePill), not the shared list-page statusBadge —
  // the Sections LIST page (renderSectionListRow above) is UNCHANGED.
  const statusPillHtml = isNew ? "" : studioActivePill((s as SectionDetail).status);

  // R5 grant 1 (register S4-A1/A9/A10): the editor route is a self-contained
  // full-bleed page — no LeadGen sub-tabs row (that belonged to the admin-
  // shell tab strip, gone with the shell) and no visible chrome above the
  // studio (the pubid label + error/warning surfaces float — see
  // LG_SECTIONS_STYLES, renderSectionEditorChrome above). "← Sections" (the
  // studio's OWN top-bar back link, renderStudioTopBar) is the one working
  // way back to the list, matching golden.
  // renderSectionStudio sets the shared script export. Capture this request's script before the next await.
  // Match the canvas's first paint: the page's engine inputs when available, otherwise the edited parts alone.
  const newerEngine = inspectorEnabled && decideEngine({
    config: canvasEngine?.config ?? { sections: [view.content] } as unknown as NonNullable<CanvasPageEngine["config"]>,
    themeDyn: canvasEngine?.themeDyn,
    framePacks: canvasEngine?.framePacks ?? 0,
    marker: canvasEngine?.marker,
  }) === "dyn";
  const studio = renderSectionStudio(view, data.summary, statusPillHtml, data.mapsKeyConfigured, s !== null ? (s.answer_maps ?? []).length : 0, data.aiImageAvailable, ruleFields, inspector, canvasTheme, mapsFillFields, newerEngine);
  const scripts = inspectorEnabled ? SECTION_STUDIO_SCRIPT + "\n;\n" + STUDIO_LIBRARY_SCRIPT : SECTION_STUDIO_SCRIPT;
  const content = `<div id="lg-section-editor"${isNew ? "" : ` data-section-id="${(s as SectionDetail).id}" data-section-public-id="${escapeHtml((s as SectionDetail).public_id)}"`}${ruleQuoteAttr}>
  ${usageNotice}${renderSectionEditorChrome(isNew)}
  ${studio}
  <script type="application/json" id="lg-section-data">${sectionDataBlob(s, inspectorEnabled, s ? lookViewRevision(s) ?? await sectionRevision(s) : undefined)}</script>
</div>`;
  // FULL-FO (C-28): the flag-on Studio's Section library screen runs the Sections list page's own code (shared module):
  // its "Copy into a funnel" dialog, row actions and analytics. The flag-off Studio is unchanged.
  const library = reads
    ? `<style>${SECTION_LIST_STYLES}</style>${renderSectionPlacementDialog(await reads.funnelChoices)}` : "";

  return leadgenStandalonePageShell({
    editor: inspector ? "studio" : undefined,
    content: content + library,
    styles: LG_SECTIONS_STYLES + (inspectorEnabled ? `[data-studio-save-problems]{top:${STUDIO_GEOMETRY.topBarHeight + 14}px}` : ""),
    scripts,
  });
}

// In-shell 404 (mirrors leadgenOfferNotFoundPage).
function sectionNotFoundPage(brand: LeadgenBranding, builder: boolean): string {
  const content = `${renderLeadgenTabs("sections")}
<div class="card"><div class="empty-state">
  <p>Section not found.</p>
  <a href="/admin/leadgen/sections" class="btn btn-primary">Back to Sections</a>
</div></div>`;
  return leadgenPageShell({
    builder,
    activePath: "/admin/leadgen/sections",
    userEmail: brand.userEmail,
    conversionsUiEnabled: brand.conversionsUiEnabled,
    content,
    styles: LG_SECTIONS_STYLES,
  });
}

// /admin/leadgen/sections/new — the studio with an empty Section.
export async function leadgenSectionsNewPage(c: UiContext): Promise<Response> {
  return c.html(
    await sectionEditorHtml(
      {
        section: null,
        summary: EMPTY_SUMMARY,
        mapsKeyConfigured: resolveBrowserMapsKey(c.env) !== null,
        aiImageAvailable: typeof c.env.OPENAI_API_KEY === "string" && c.env.OPENAI_API_KEY !== "",
      },
      c,
    ),
  );
}

// /admin/leadgen/sections/:id/edit — the full-page Section Studio. (The
// per-Offer labels fetch the old mapping grid needed returns with the D2
// §8.7 mapping panel; D1 renders the summary + preserves answer_maps.)
export async function leadgenSectionEditorPage(c: UiContext): Promise<Response> {
  const idParam = c.req.param("id") ?? c.req.query("section") ?? ""; // ?section= : the developer page
  // Its internal requests and reads ask for the same rows: each is read once, for this request only (request-read-cache.ts).
  const db = (c.env as { DB?: D1Database }).DB;
  if (db !== undefined) (c as unknown as { env: unknown }).env = { ...c.env, DB: withRequestReadCache(db) };
  // S2-B4: the editor opens the read-back view (a mapped look control shows its value from the part's new key).
  const got = await apiJson<SectionDetail>(
    c.env,
    `/api/admin/leadgen/sections/${encodeURIComponent(idParam)}?look_view=1`,
  );
  if (!got.ok) {
    return c.html(sectionNotFoundPage(branding(c), useInspectorV2(c)), 404);
  }
  const section = got.body;

  return c.html(
    await sectionEditorHtml(
      {
        section,
        summary: mappingSummaryOf(section.available_offers ?? [], section.answer_maps ?? []),
        mapsKeyConfigured: resolveBrowserMapsKey(c.env) !== null,
        aiImageAvailable: typeof c.env.OPENAI_API_KEY === "string" && c.env.OPENAI_API_KEY !== "",
      },
      c,
    ),
  );
}
