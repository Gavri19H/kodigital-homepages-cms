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
  pageParam,
  renderLeadgenTabs,
  statusBadge,
  studioActivePill,
  type ListBody,
  type LeadgenBranding,
  type UiContext,
} from "./ui";
import type { Paging } from "./router";
// Phase 4 (fix-contract v2.4 08, Slices D1+D2): the editor page assembles the
// Section STUDIO — ui-question-builder.ts is DELETED (the D2 §8.7 mapping
// panel removed its last consumer; the §12.11 grid assertions are ported to
// the studio suite).
import {
  SECTION_STUDIO_SCRIPT,
  SECTION_STUDIO_STYLES,
  renderSectionStudio,
  type CanvasTheme,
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
import { studioSectionBootstrap } from "./inspector/studio-records";
import { studioInspectorEntries } from "./inspector/spec/screens-editor";
import { sectionRevision } from "./section-revision";
import type { LeadgenSectionApi } from "./db-types";
import { idSelector, parseJsonColumn } from "./offers-handlers";
import { resolveTokens, winningThemeId } from "../../public/leadgen/designs/theme";
import { getThemeRecord } from "../../public/leadgen/designs/theme-store";
import { getFunnelDesign } from "../../public/leadgen/designs/registry";
import { picturePreviewBranding } from "./picture-preview-branding";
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
// count. This MUST agree with sectionValidationStatus() (the authoritative
// gate), which flags an Offer `error` on EITHER an aggregated unmapped-required
// count OR a per-edge non-`complete` mapping_status (missing_required /
// type_mismatch / orphaned). Reading only the aggregated available-offer row
// misses the edge-level errors, so this also scans the loaded answer-map edges.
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
    if (o.mapping_state === "invalid" || total > mapped) publishable = false;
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

const SECTION_LIST_STYLES = `
.lg-section-filters{align-items:center;flex-wrap:wrap;max-width:100%}
.lg-section-filters select{width:auto;max-width:100%}
.lg-section-used{display:flex;align-items:center;flex-wrap:wrap;gap:4px}
.lg-section-used .btn{border-radius:999px}
.lg-section-placement{margin:auto;width:min(30rem,calc(100% - 32px));max-height:calc(100% - 32px);overflow:auto;color:var(--c-text)}
.lg-section-placement::backdrop{background:rgba(0,0,0,.35)}
.lg-section-placement h2{margin:0 0 4px}
.lg-section-placement-name{margin:0 0 16px;color:var(--c-muted)}
.lg-section-placement-modes{min-width:0;border:0;padding:0;margin:0 0 16px}
.lg-section-placement-modes .btn{margin:0 0 6px;justify-content:flex-start;text-align:left}
.lg-section-placement-modes .btn:has(:checked){background:var(--c-primary-light);border-color:var(--c-primary)}
.lg-section-placement-modes input{accent-color:var(--c-primary);flex:none}
.lg-section-placement-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:16px}
.lg-section-placement-actions .btn:disabled{opacity:.55;cursor:default}
#lg-section-place-error{white-space:pre-line}
`;

interface PlacementFunnelChoice {
  quote_id: string;
  quote_name: string;
  funnel_id: string;
  funnel_name: string;
}

async function placementFunnelChoices(db: D1Database): Promise<PlacementFunnelChoice[] | null> {
  try {
    const result = await db.prepare(
      `SELECT q.public_id AS quote_id, q.quote_name, f.public_id AS funnel_id, f.funnel_name
         FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id = q.id
        ORDER BY q.updated_at DESC, q.id DESC, f.id ASC`,
    ).all<PlacementFunnelChoice>();
    return result.results ?? [];
  } catch {
    return null;
  }
}

function renderSectionPlacementDialog(funnels: PlacementFunnelChoice[] | null): string {
  const groups = new Map<string, { name: string; options: string[] }>();
  for (const funnel of funnels ?? []) {
    let group = groups.get(funnel.quote_id);
    if (!group) {
      group = { name: funnel.quote_name, options: [] };
      groups.set(funnel.quote_id, group);
    }
    group.options.push(`<option value="${escapeHtml(funnel.funnel_id)}">${escapeHtml(funnel.funnel_name)}</option>`);
  }
  const options = Array.from(groups, ([id, group]) =>
    `<optgroup label="${escapeHtml(group.name)}" data-quote-id="${escapeHtml(id)}">${group.options.join("")}</optgroup>`,
  ).join("");
  return `
<dialog id="lg-section-place" class="card lg-section-placement" aria-labelledby="lg-section-place-title" aria-describedby="lg-section-place-name">
  <h2 id="lg-section-place-title" class="card-title" tabindex="-1" autofocus>Copy into a funnel</h2>
  <p id="lg-section-place-name" class="lg-section-placement-name"></p>
  <form>
    <div id="lg-section-place-choices">
      <div class="form-group">
        <label class="form-label" for="lg-section-place-funnel">Funnel</label>
        <select id="lg-section-place-funnel" class="form-select" required disabled${funnels === null ? " data-load-failed" : ""}>
          <option value="">Choose a funnel</option>${options}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label" for="lg-section-place-page">Put it</label>
        <select id="lg-section-place-page" class="form-select" required disabled></select>
      </div>
      <fieldset id="lg-section-place-mode" class="lg-section-placement-modes">
        <legend class="form-label">Add it as</legend>
        <label class="btn btn-secondary"><input type="radio" name="placement-mode" value="copy" checked> A copy for this funnel</label>
        <label class="btn btn-secondary"><input type="radio" name="placement-mode" value="same"> The same section (changes reach every funnel)</label>
      </fieldset>
    </div>
    <p id="lg-section-place-status" role="status"></p>
    <p id="lg-section-place-error" class="form-error" role="alert" hidden></p>
    <div class="lg-section-placement-actions">
      <button id="lg-section-place-retry" type="button" class="btn btn-secondary" hidden>Try again</button>
      <button id="lg-section-place-cancel" type="button" class="btn btn-secondary">Cancel</button>
      <button id="lg-section-place-add" type="submit" class="btn btn-primary" disabled>Add</button>
    </div>
  </form>
</dialog>`;
}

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

function renderSectionListRow(s: SectionListItem): string {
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
  <td>${name}</td>
  <td>${escapeHtml(s.activity)} / ${escapeHtml(s.vertical)}</td>
  <td class="lg-num">${s.question_count}</td>
  <td class="lg-num">${s.mapped_offer_count}</td>
  <td>${completenessBadge(s.completeness)}</td>
  <td>${statusBadge(s.status)}</td>
  <td class="lg-num" data-metric="views"><span class="skel" aria-hidden="true"></span></td>
  <td class="lg-num" data-metric="continue_rate"><span class="skel" aria-hidden="true"></span></td>
  <td class="lg-num" data-metric="validation_error_rate"><span class="skel" aria-hidden="true"></span></td>
  <td><div class="table-actions">
    <a href="/admin/leadgen/sections/${escapeHtml(s.public_id)}/edit" class="btn btn-sm btn-secondary">Edit</a>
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
  return `<div class="toolbar">
  <a href="/admin/leadgen/sections/new" class="btn btn-primary" data-create-section>+ Create a Section</a>
  <div class="toolbar-search"><input type="search" name="search" class="form-input" placeholder="Search sections…" value="${escapeHtml(filters.search)}" aria-label="Search sections" /></div>
  <div class="toolbar-filters lg-section-filters">
    <select name="activity" class="form-select" aria-label="Activity"><option value="">All activities</option>${options(activities, filters.activity)}</select>
    <select name="vertical" class="form-select" aria-label="Vertical"><option value="">All verticals</option>${options(verticals, filters.vertical)}</select>
    <select name="status" class="form-select" aria-label="Status"><option value="">All statuses</option><option value="active"${filters.status === "active" ? " selected" : ""}>active</option><option value="archived"${filters.status === "archived" ? " selected" : ""}>archived</option></select>
    <div class="lg-section-used" role="group" aria-labelledby="lg-section-used-label">
      <span id="lg-section-used-label">Used</span>
      ${usedChip("", "Anywhere")}${usedChip("live", "In a live funnel")}${usedChip("none", "Not used")}
    </div>
  </div>
  ${renderDateWindowControl(dateWindow, currentQuery)}
</div>`;
}

// The list-page analytics hydrator + row actions (strict ES5).
const SECTION_LIST_SCRIPT = `
(function () {
  function fmtInt(v) { var n = Number(v); if (!isFinite(n)) { n = 0; } return String(Math.round(n)); }
  function fmtPct(v) { var n = Number(v); if (!isFinite(n)) { n = 0; } return (n * 100).toFixed(2) + '%'; }
  var FORMATS = { views: fmtInt, continue_rate: fmtPct, validation_error_rate: fmtPct };

  function clearChildren(el) { while (el.firstChild) { el.removeChild(el.firstChild); } }

  function fillRow(table, row) {
    var id = row.getAttribute('data-entity-id');
    if (!id) { return; }
    var prefix = table.getAttribute('data-analytics-url-prefix') || '';
    var from = table.getAttribute('data-analytics-from') || '';
    var to = table.getAttribute('data-analytics-to') || '';
    var url = prefix + encodeURIComponent(id) + '/analytics?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to);
    fetch(url, { credentials: 'same-origin', headers: { 'Accept': 'application/json' } }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, body: j }; });
    }).then(function (res) {
      var cells = row.querySelectorAll('td[data-metric]');
      var i, key, has, metrics;
      metrics = (res.ok && res.body && res.body.analytics) ? res.body.analytics : {};
      for (i = 0; i < cells.length; i++) {
        key = cells[i].getAttribute('data-metric');
        has = metrics[key] !== undefined && metrics[key] !== null;
        clearChildren(cells[i]);
        cells[i].appendChild(document.createTextNode(has ? (FORMATS[key] || fmtInt)(metrics[key]) : '\\u2014'));
      }
    }).catch(function () {
      var cells = row.querySelectorAll('td[data-metric]');
      var i;
      for (i = 0; i < cells.length; i++) { clearChildren(cells[i]); cells[i].appendChild(document.createTextNode('\\u2014')); }
    });
  }

  var tables = document.querySelectorAll('table[data-lg-analytics]');
  var t, rows, j;
  for (t = 0; t < tables.length; t++) {
    rows = tables[t].querySelectorAll('tbody tr[data-entity-id]');
    for (j = 0; j < rows.length; j++) { fillRow(tables[t], rows[j]); }
  }

  // row actions: archive/reactivate (confirm + response.ok-checked PATCH/
  // DELETE), usage (inline expandable panel — R4a E3-S1, replaces alert()),
  // duplicate + delete (Round-4 A-2 kebab rollout, row R4-02/R4-38).
  document.addEventListener('click', function (ev) {
    var el = ev.target;
    if (!el || !el.getAttribute) { return; }
    var dupId = el.getAttribute('data-section-duplicate');
    if (dupId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      fetch('/api/admin/leadgen/sections/' + encodeURIComponent(dupId) + '/duplicate', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({})
      }).then(function (r) {
        return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, body: j }; });
      }).then(function (res) {
        if (!res.ok) { window.alert((res.body && res.body.error) || 'Duplicate failed'); return; }
        window.location.reload();
      }).catch(function () { window.alert('Duplicate request failed'); });
      return;
    }
    var deleteId = el.getAttribute('data-section-delete');
    if (deleteId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      var deleteName = el.getAttribute('data-entity-name') || 'this section';
      if (!window.confirm('Delete ' + deleteName + '?')) { return; }
      fetch('/api/admin/leadgen/sections/' + encodeURIComponent(deleteId), {
        method: 'DELETE', credentials: 'same-origin', headers: { 'Accept': 'application/json' }
      }).then(function (r) {
        return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, status: r.status, body: j }; });
      }).then(function (res) {
        if (!res.ok) { window.alert((res.body && res.body.error) || ('Delete failed (' + res.status + ')')); return; }
        window.location.reload();
      }).catch(function () { window.alert('Delete request failed'); });
      return;
    }
    var archiveId = el.getAttribute('data-section-archive');
    if (archiveId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      if (!window.confirm('Archive this Section? It can be reactivated later from this list.')) { return; }
      // Fix-round correction: DELETE now HARD-deletes an unreferenced section
      // (P1c commit 3943892/4bc4600) — Archive must use the SEPARATE,
      // unconditional PATCH {status} leg (matching Reactivate just below and
      // the quotes/auctions kebabs) so this button's own confirm text
      // ("can be reactivated later") stays true instead of silently
      // performing an irreversible delete.
      fetch('/api/admin/leadgen/sections/' + encodeURIComponent(archiveId), {
        method: 'PATCH', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ status: 'archived' })
      }).then(function (r) {
        return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, body: j }; });
      }).then(function (res) {
        // R4a E3-NEW-9: check response.ok — a failure shows an error, no
        // silent redirect (previously this .then() had no ok-check at all).
        if (!res.ok) { window.alert((res.body && res.body.error) || 'Archive failed'); return; }
        window.location.reload();
      }).catch(function () { window.alert('Archive request failed'); });
      return;
    }
    // R4a E3-NEW-9: reactivate — the server already supports flipping
    // status back to 'active' via the general PATCH (patchSectionHandler);
    // this is the ONLY new client action, no new server work needed.
    var reactivateId = el.getAttribute('data-section-reactivate');
    if (reactivateId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      if (!window.confirm('Reactivate this Section?')) { return; }
      fetch('/api/admin/leadgen/sections/' + encodeURIComponent(reactivateId), {
        method: 'PATCH', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ status: 'active' })
      }).then(function (r) {
        return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, body: j }; });
      }).then(function (res) {
        if (!res.ok) { window.alert((res.body && res.body.error) || 'Reactivate failed'); return; }
        window.location.reload();
      }).catch(function () { window.alert('Reactivate request failed'); });
      return;
    }
    var usageId = el.getAttribute('data-section-usage');
    if (usageId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      var panelRow = document.querySelector('[data-section-usage-row="' + usageId + '"]');
      if (!panelRow) { return; }
      var wasHidden = panelRow.hidden;
      // toggle: a second click on the SAME row collapses it again.
      panelRow.hidden = !wasHidden;
      el.setAttribute('aria-expanded', wasHidden ? 'true' : 'false');
      if (!wasHidden) { return; }
      var panel = panelRow.querySelector('[data-section-usage-panel]');
      if (!panel || panel.getAttribute('data-loaded') === 'true') { return; }
      panel.appendChild(document.createTextNode('Loading usage\\u2026'));
      fetch('/api/admin/leadgen/sections/' + encodeURIComponent(usageId) + '/usage', {
        credentials: 'same-origin', headers: { 'Accept': 'application/json' }
      }).then(function (r) { return r.json(); }).then(function (body) {
        // Fix-round (P1c commit 3943892 sectionUsageHandler shape): usage
        // carries TWO independent, non-cascading references — variants
        // (a funnel variant orders this section) AND rules (a funnel rule's
        // target_section_id points at it, e.g. show_section/skip_section,
        // WITHOUT the section ever being placed in a variant's order) — the
        // SAME two legs deleteSectionHandler's guard checks, so Usage must
        // show both or an operator sees "not used" here while Delete still
        // 409s. Empty-state fires only when BOTH are empty.
        //
        // Rework M2 (§4.3-1 "shared first page"): body.usage.variants can ALSO
        // carry quote-owned SHARED-PAGE rows (readSectionUsageRows,
        // sections-handlers.ts) — a Section placed on a Quote's shared page
        // directly rather than any one funnel variant's own order. Those rows
        // have no funnel_public_id (there is no single owning funnel), so
        // they are split out here into their own list instead of rendering a
        // misleading "Funnel › Variant ?" line.
        var variants = (body && body.usage && body.usage.variants) ? body.usage.variants : [];
        var rules = (body && body.usage && body.usage.rules) ? body.usage.rules : [];
        clearChildren(panel);
        panel.setAttribute('data-loaded', 'true');
        if (variants.length === 0 && rules.length === 0) {
          panel.appendChild(document.createTextNode('Not used by any funnel variant, shared page, or rule.'));
          return;
        }
        var i, v, r, li;
        var sharedPages = [];
        var funnelVariants = [];
        for (i = 0; i < variants.length; i++) {
          if (variants[i] && !variants[i].funnel_public_id) { sharedPages.push(variants[i]); }
          else { funnelVariants.push(variants[i]); }
        }
        if (sharedPages.length > 0) {
          var shead = document.createElement('p');
          shead.appendChild(document.createTextNode('Used by ' + sharedPages.length + ' shared first page(s):'));
          panel.appendChild(shead);
          var slist = document.createElement('ul');
          for (i = 0; i < sharedPages.length; i++) {
            v = sharedPages[i];
            li = document.createElement('li');
            li.appendChild(document.createTextNode((v.quote_name || 'Quote') + ' \\u203A shared first page'));
            slist.appendChild(li);
          }
          panel.appendChild(slist);
        }
        if (funnelVariants.length > 0) {
          var vhead = document.createElement('p');
          vhead.appendChild(document.createTextNode('Used by ' + funnelVariants.length + ' funnel variant(s):'));
          panel.appendChild(vhead);
          var vlist = document.createElement('ul');
          for (i = 0; i < funnelVariants.length; i++) {
            v = funnelVariants[i];
            li = document.createElement('li');
            li.appendChild(document.createTextNode(
              (v.quote_name || 'Quote') + ' \\u203A ' + (v.funnel_name || v.funnel_public_id || 'Funnel') + ' \\u203A Variant ' + (v.variant_label || '?')
            ));
            vlist.appendChild(li);
          }
          panel.appendChild(vlist);
        }
        if (rules.length > 0) {
          var rhead = document.createElement('p');
          rhead.appendChild(document.createTextNode('Used by ' + rules.length + ' funnel rule(s):'));
          panel.appendChild(rhead);
          var rlist = document.createElement('ul');
          for (i = 0; i < rules.length; i++) {
            r = rules[i];
            li = document.createElement('li');
            li.appendChild(document.createTextNode(r.name || r.public_id || String(r.id)));
            rlist.appendChild(li);
          }
          panel.appendChild(rlist);
        }
      }).catch(function () {
        clearChildren(panel);
        panel.appendChild(document.createTextNode('Failed to load usage.'));
      });
    }
  });
}());
`;

const SECTION_PLACEMENT_SCRIPT = `
(function () {
  var dialog = document.getElementById('lg-section-place');
  var form = dialog.querySelector('form');
  var name = document.getElementById('lg-section-place-name');
  var choices = document.getElementById('lg-section-place-choices');
  var funnel = document.getElementById('lg-section-place-funnel');
  var page = document.getElementById('lg-section-place-page');
  var mode = document.getElementById('lg-section-place-mode');
  var status = document.getElementById('lg-section-place-status');
  var error = document.getElementById('lg-section-place-error');
  var retry = document.getElementById('lg-section-place-retry');
  var cancel = document.getElementById('lg-section-place-cancel');
  var add = document.getElementById('lg-section-place-add');
  var sectionId, returnFocus, retryLoad;
  var revision = 0;
  var placementTarget = null;
  var checking = false;
  var completed = false;

  function request(path, fallback, payload, tag) {
    var options = { credentials: 'same-origin', headers: { 'Accept': 'application/json' } };
    if (payload) {
      options.method = 'POST';
      options.headers['Content-Type'] = 'application/json';
      options.headers['If-Match'] = tag;
      options.body = JSON.stringify(payload);
    }
    return fetch('/api/admin/leadgen' + path, options).then(function (response) {
      return response.json().catch(function () { return null; }).then(function (body) {
        if (response.ok && body) { return body; }
        var fields = (body && body.fields) || {};
        var messages = Object.keys(fields).map(function (key) { return fields[key]; });
        var message = new Error(messages.length ? messages.join('\\n') : ((body && body.error) || fallback));
        message.refused = response.status >= 400 && response.status < 500;
        message.refreshPages = Boolean(fields.page || fields.funnel);
        throw message;
      });
    });
  }

  function setError(message, load) {
    error.textContent = message;
    error.hidden = !message;
    retryLoad = load;
    retry.hidden = !load;
  }

  function option(parent, value, label) {
    var item = document.createElement('option');
    item.value = value;
    item.textContent = label;
    parent.appendChild(item);
  }

  function resetSelect(select, label) {
    select.textContent = '';
    select.disabled = true;
    option(select, '', label);
  }

  function setChecking(value) {
    checking = value;
    funnel.disabled = value;
    page.disabled = value || !placementTarget;
    mode.disabled = value;
    cancel.disabled = value;
    add.disabled = value || !placementTarget || !page.value;
  }

  function selectedFunnel() {
    return funnel.options[funnel.selectedIndex];
  }

  function quotePath(target) {
    return '/quotes/' + encodeURIComponent(target.parentNode.getAttribute('data-quote-id'));
  }

  function readFunnel(target) {
    return request(quotePath(target) + '/structure?placement=1', 'Could not load pages.').then(function (body) {
      for (var i = 0; i < body.funnels.length; i++) {
        var item = body.funnels[i];
        if (item.public_id === target.value) { return item; }
      }
      return null;
    });
  }

  function showPages(item) {
    item.active_variant_pages.forEach(function (entry, index) {
      var number = index + 1;
      var label = 'Page ' + number;
      if (entry.name && entry.name !== label) { label += ' · ' + entry.name; }
      option(page, String(number), label);
    });
    option(page, 'new', 'A new page at the end');
    page.disabled = false;
  }

  function loadPages() {
    var wanted = ++revision;
    var target = selectedFunnel();
    placementTarget = null;
    add.disabled = true;
    setError('');
    resetSelect(page, target.value ? 'Choose a page' : 'Choose a funnel first');
    status.textContent = target.value ? 'Loading pages…' : '';
    if (!target.value) { return; }
    readFunnel(target).then(function (item) {
      if (wanted !== revision || !dialog.open) { return; }
      status.textContent = '';
      if (!item) { setError('This funnel is no longer available. Choose another funnel.'); }
      else if (!item.pages_tag) { setError('This funnel has no active version.', loadPages); }
      else { placementTarget = item; showPages(item); }
    }).catch(function () {
      if (wanted !== revision || !dialog.open) { return; }
      status.textContent = '';
      setError('Could not load pages.', loadPages);
    });
  }

  function liveSites(target) {
    return request('/funnels/' + encodeURIComponent(target.value) + '?live_sites=1', 'Could not check live sites.').then(function (body) {
      if (!Array.isArray(body.live_sites) || !body.live_sites.every(function (site) { return typeof site === 'string' && site.trim(); })) {
        throw new Error('Could not check live sites.');
      }
      return body.live_sites;
    });
  }

  document.addEventListener('click', function (event) {
    var trigger = event.target.closest && event.target.closest('[data-section-place]');
    if (!trigger || dialog.open || completed) { return; }
    var menu = trigger.closest('[data-kebab-menu]');
    returnFocus = menu && document.querySelector('[data-kebab-target="' + menu.id + '"]');
    if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
    sectionId = trigger.getAttribute('data-section-place');
    name.textContent = trigger.getAttribute('data-entity-name');
    ++revision;
    placementTarget = null;
    form.reset();
    funnel.disabled = funnel.options.length === 1;
    add.disabled = true;
    resetSelect(page, 'Choose a funnel first');
    status.textContent = '';
    setError('');
    if (funnel.hasAttribute('data-load-failed')) {
      setError('Could not load funnels.', function () { window.location.reload(); });
    } else if (funnel.disabled) {
      status.textContent = 'There are no funnels to add this section to.';
    }
    dialog.showModal();
  });
  funnel.addEventListener('change', loadPages);
  page.addEventListener('change', function () { add.disabled = !page.value; setError(''); });
  mode.addEventListener('change', function () { if (!retryLoad) { setError(''); } });
  retry.addEventListener('click', function () { if (retryLoad) { retryLoad(); } });
  cancel.addEventListener('click', function () { dialog.close(); });
  dialog.addEventListener('cancel', function (event) { if (checking) { event.preventDefault(); } });
  dialog.addEventListener('close', function () {
    if (dialog.open) { return; }
    if (completed) { window.location.reload(); return; }
    if (returnFocus) { returnFocus.focus(); }
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (checking || completed || !placementTarget || add.disabled) { return; }
    var target = selectedFunnel();
    var position = page.value === 'new' ? 'new' : Number(page.value);
    var placementMode = mode.querySelector('input:checked').value;
    var sent = false;
    setError('');
    setChecking(true);
    status.textContent = 'Checking the funnel…';
    liveSites(target).then(function (sites) {
      if (sites.length && !window.confirm('This funnel is live on ' + sites.join(', ') + '. Add anyway?')) {
        status.textContent = '';
        setChecking(false);
        add.focus();
        return;
      }
      sent = true;
      status.textContent = 'Adding section…';
      return request('/funnels/' + encodeURIComponent(target.value) + '/place-section', 'Could not add the section.', {
        section_id: sectionId, page: position, as: placementMode
      }, placementTarget.pages_tag).then(function (body) {
        var confirmation = body.section.name + ' added to page ' + body.page + ' of ' + target.textContent + '.';
        completed = true;
        choices.hidden = true;
        add.hidden = true;
        cancel.textContent = 'Done';
        cancel.disabled = false;
        checking = false;
        status.textContent = confirmation;
        cancel.focus();
      });
    }).catch(function (failure) {
      status.textContent = '';
      if (failure.refreshPages) { placementTarget = null; }
      setChecking(false);
      if (sent && !failure.refused) {
        setError('Could not confirm the placement. Check the funnel before trying again.');
      } else {
        setError(sent ? failure.message : 'Could not check the funnel. Try Add again.', failure.refreshPages ? loadPages : null);
      }
      if (failure.refreshPages) { retry.focus(); }
      else { add.focus(); }
    });
  });
}());
`;

export async function leadgenSectionsListPage(c: UiContext): Promise<Response> {
  const page = pageParam(c);
  const search = c.req.query("search")?.trim() ?? "";
  const activity = c.req.query("activity")?.trim() ?? "";
  const vertical = c.req.query("vertical")?.trim() ?? "";
  const status = c.req.query("status")?.trim() ?? "";
  const used = c.req.query("used") ?? "";
  const timeframe = resolveDateWindow({ range: c.req.query("range"), from: c.req.query("from"), to: c.req.query("to") });
  const currentQuery = new URL(c.req.url).searchParams;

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
      ? `<tr><td colspan="${SECTION_LIST_COLUMNS.length}"><div class="empty-state"><p>No sections yet.</p><p class="form-help">Create a Section to build a reusable question unit.</p></div></td></tr>`
      : items.map(renderSectionListRow).join("");

  const headerCells = SECTION_LIST_COLUMNS.map((col) => {
    const cls = col.numeric === true ? ' class="lg-num"' : "";
    return `<th scope="col"${cls}>${escapeHtml(col.label)}</th>`;
  }).join("");

  const loadErrorHtml = listed.ok
    ? ""
    : `<p class="alert alert-error" role="alert">${escapeHtml(listed.error)}</p>`;

  const content = `${renderLeadgenTabs("sections", dateWindowSuffix(timeframe))}
${loadErrorHtml}
${renderSectionsToolbar({ search, activity, vertical, status, used }, verticalsRes.ok ? verticalsRes.body.items : [], activitiesRes.ok ? activitiesRes.body.items : [], timeframe, currentQuery)}
<div class="card">
  <div class="table-wrapper">
    <table class="table table--sticky-edges leadgen-sections-list" aria-label="Sections list" data-lg-analytics data-analytics-url-prefix="/api/admin/leadgen/sections/" data-analytics-from="${escapeHtml(timeframe.from)}" data-analytics-to="${escapeHtml(timeframe.to)}">
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
</div>
${renderSectionPlacementDialog(funnels)}
${renderListPager({ page: paging.page, per_page: paging.page_size, total: paging.total }, { search, activity, vertical, status, used, ...dateWindowParams(timeframe) })}`;

  return c.html(
    leadgenPageShell({
      activePath: "/admin/leadgen/sections",
      userEmail: branding(c).userEmail,
      conversionsUiEnabled: branding(c).conversionsUiEnabled,
      content,
      styles: LG_SECTIONS_STYLES + SECTION_LIST_STYLES + LG_DATE_WINDOW_STYLES,
      scripts: kebabMenuScript + SECTION_LIST_SCRIPT + SECTION_PLACEMENT_SCRIPT + listFilterScript + LG_DATE_WINDOW_SCRIPT,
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
function sectionDataBlob(section: SectionDetail | null, inspectorEnabled: boolean, revision?: string): string {
  const contentJson =
    section === null
      ? seededNewSectionContent()
      : section.content_json !== null
        ? section.content_json
        : { components: [] };
  const data = {
    public_id: section?.public_id ?? null,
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
  <div class="alert alert-warning" data-studio-save-problems hidden role="status" aria-live="polite"></div>`;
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
async function studioPreviewThemeId(db: D1Database, quoteId: number): Promise<string | undefined> {
  if (quoteId <= 0) return undefined;
  const { results } = await db.prepare(
    `SELECT f.theme_json AS funnel_theme_json, v.frame_overrides_json AS frame_overrides_json
       FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
      WHERE f.quote_id = ? AND f.status != 'archived' AND v.status != 'archived'`,
  ).bind(quoteId).all<{ funnel_theme_json: string | null; frame_overrides_json: string | null }>();
  const ids = new Set((results ?? []).map(row =>
    winningThemeId(parseJsonColumn(row.funnel_theme_json), parseJsonColumn(row.frame_overrides_json)) ?? ""));
  const [only] = ids;
  return ids.size === 1 && only ? only : undefined;
}

// R5-REV-D: the design and colour roles POST /sections/preview resolves for theme_id (sections-handlers.ts), for the
// Studio canvas's first paint. The canvas draws the default design (getFunnelDesign(null)).
async function studioCanvasTheme(cache: KVNamespace, themeId: string): Promise<CanvasTheme | undefined> {
  const record = await getThemeRecord(cache, themeId);
  if (record === null) return undefined;
  const tokens = resolveTokens(getFunnelDesign(null), { theme_id: record.id }, null, record);
  return { design: tokens.design, roles: tokens.roles };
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

async function sectionEditorHtml(data: EditorData, c: UiContext): Promise<string> {
  ensureDynamicRegistered();
  const providers = dynRuleFieldProviders();
  const inspectorEnabled = c.req.query("inspector") === "2";
  const quoteId = providers.length || inspectorEnabled ? await studioRuleQuoteId(c) : 0;
  // The section's only quote feeds the Show when picker alone. The editor's own quote context, and the
  // requests it makes, stay those of the link that opened it.
  const ruleQuoteId = inspectorEnabled && quoteId === 0 && data.section !== null && c.req.query("quote_id") === undefined
    ? await sectionOnlyQuoteId(c.env.DB, data.section.id) : quoteId;
  const ruleFields = (await Promise.all(providers.map(provider => provider.fields({ db: c.env.DB, quoteId: ruleQuoteId })))).flat();
  const ruleQuoteAttr = ruleQuoteId > 0 && ruleFields.length ? ` data-lg-quote-id="${ruleQuoteId}"` : "";
  const s = data.section;
  const isNew = s === null;
  const view = toStudioView(s);
  if (inspectorEnabled && flattenComponents(view.content.components).some(part => part.type === "ImageBlock" && part.props?.source === "auto_logo")) {
    view.picture_branding = await picturePreviewBranding(c.env.DB, view.public_id, quoteId);
  }
  let live = false;
  let usageNotice = "";
  if (inspectorEnabled && s) {
    const usage = await apiJson<{ live_funnels: number }>(
      c.env, `/api/admin/leadgen/sections/${encodeURIComponent(s.public_id)}/usage`,
    ).catch(() => null);
    const count = usage?.ok ? usage.body?.live_funnels : undefined;
    if (typeof count === "number" && Number.isSafeInteger(count) && count >= 0) {
      live = count > 0;
    } else {
      live = true;
      usageNotice = '<p id="lg-section-usage-warning" class="alert alert-warning" role="alert">Could not check where this section is used — keys stay locked.</p>';
    }
  }
  // R5-REV-B: opened from the Sections list, the section's only quote picks the start theme too (preview only).
  const previewThemeId = inspectorEnabled ? await studioPreviewThemeId(c.env.DB, ruleQuoteId).catch(() => undefined) : undefined;
  const inspector = inspectorEnabled ? {
    entries: studioInspectorEntries(),
    sectionPublicId: view.public_id,
    quoteId: quoteId || null,
    live,
    ...(previewThemeId !== undefined && { themeId: previewThemeId }),
    // FULL-FK (ruling C-25): the full-editor widgets load from their content-hashed chunk file.
    lazyWidgets: true,
  } : undefined;
  // R5-REV-D: the canvas's first paint draws that theme, as its re-render (theme_id) does.
  const canvasTheme = previewThemeId === undefined ? undefined : await studioCanvasTheme(c.env.CACHE, previewThemeId).catch(() => undefined);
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
  const content = `<div id="lg-section-editor"${isNew ? "" : ` data-section-id="${(s as SectionDetail).id}" data-section-public-id="${escapeHtml((s as SectionDetail).public_id)}"`}${ruleQuoteAttr}>
  ${usageNotice}${renderSectionEditorChrome(isNew)}
  ${renderSectionStudio(view, data.summary, statusPillHtml, data.mapsKeyConfigured, s !== null ? (s.answer_maps ?? []).length : 0, data.aiImageAvailable, ruleFields, inspector, canvasTheme)}
  <script type="application/json" id="lg-section-data">${sectionDataBlob(s, inspectorEnabled, s ? await sectionRevision(s) : undefined)}</script>
</div>`;

  return leadgenStandalonePageShell({
    content,
    styles: LG_SECTIONS_STYLES,
    scripts: SECTION_STUDIO_SCRIPT,
  });
}

// In-shell 404 (mirrors leadgenOfferNotFoundPage).
function sectionNotFoundPage(brand: LeadgenBranding): string {
  const content = `${renderLeadgenTabs("sections")}
<div class="card"><div class="empty-state">
  <p>Section not found.</p>
  <a href="/admin/leadgen/sections" class="btn btn-primary">Back to Sections</a>
</div></div>`;
  return leadgenPageShell({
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
  const idParam = c.req.param("id") ?? "";
  const got = await apiJson<SectionDetail>(
    c.env,
    `/api/admin/leadgen/sections/${encodeURIComponent(idParam)}`,
  );
  if (!got.ok) {
    return c.html(sectionNotFoundPage(branding(c)), 404);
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
