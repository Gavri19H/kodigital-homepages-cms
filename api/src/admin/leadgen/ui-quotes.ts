// LeadGen admin UI — Quotes tab (v2.5 redesign-contract 04 + 03 §9.4, Phase-B
// slice B2). The list (Create + filters + timeframe + after-paint analytics
// hydration) and the full-page editor at /admin/leadgen/quotes/:id/edit are
// LIVE. The editor keeps its six sub-tabs — Funnel builder (04 §4.1 FRAME
// STUDIO), Templates, Themes, A/B, Activation, Analytics — each now its own
// module under quotes-tabs/ (LEADGEN-REWORK-03 §12 P3a mechanical split: this
// file is the THIN COMPOSER — imports + List/New page routes + the Editor's
// top-level page assembly + routing between tabs. Behavior-frozen: zero
// rendered-output change, see test/leadgen-p3a-split-parity.test.ts). SSR
// drives the JSON API in-process via ui.ts's apiJson. Inline scripts are
// strict ES5 (layout.ts constraint, asserted by the ES5 parse test — NO
// backticks, NO arrow/const/let, template literals forbidden). Every author
// value is escapeHtml-escaped; JSON blobs are `<`-escaped.

import { storedLookKinds } from "./look-panel/stored-kinds";
import { builderContent } from "./builder-design";
import { SAVE_FETCH } from "./save-fetch";
import { listChoices, listFilter, listFilterBar, listHeader, reportButton, reportCells } from "./builder-list";
import { SCREENS_RULES_SCRIPT } from "./rules-rail";
import { browserAsks } from "./studio/messages";
import {
  adminDestinations,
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
  apiJsonAll,
  branding,
  EMPTY_PAGING,
  leadgenPageShell,
  leadgenStandalonePageShell,
  leadgenListQuery,
  leadgenDestinations,
  pageParam,
  useInspectorV2,
  renderLeadgenTabs,
  statusBadge,
  type ListBody,
  type LeadgenBranding,
  type UiContext,
} from "./ui";
import { listFunnelDesignOptions } from "./quotes-handlers";
import { classicPickerScript } from "./dynamic/var-picker";
import { dynQuoteTabs } from "./dynamic/slots";
import { ensureDynamicRegistered } from "../../public/leadgen/dynamic";
import { type Paging } from "./router";
import { loadVariantPages, type ResolvedFunnelPage } from "../../public/leadgen/resolver";
// R2 P8-6 FIX-FIRST S1 — the rules rail's answer-field universe is derived, not
// re-implemented (see sectionAnswerFieldEntries). `fieldsOf` is THE canonical
// per-node answer-key derivation (leadgen/answers.ts — normalizeAnswers' own,
// and the §6.2 per-offer picker's since P8-5 L1: offers-handlers.ts imports it
// under this same alias, so this is an established admin→leadgen seam, not a
// new layer crossing); collectAnswerKeyClaims + foreignAnswerKeysIn supply the
// section context that makes its Address branch name the key the MARKUP
// carries; flattenComponents is the shared container/QuestionGrid descent.
import { fieldsOf as leadgenAnswerFieldsOf, normalizeAnswerValue } from "../../leadgen/answers";
import type { LeadgenAnswerType } from "../../public/leadgen/components/content-schema";
import {
  collectAnswerKeyClaims,
  foreignAnswerKeysIn,
  // T1: the renderer's OWN per-role address key resolution — probed one role at
  // a time to recover which role a derived key answers (derivedFieldRole).
  leadgenAddressAnswerFields,
} from "../../public/leadgen/components/presets";
import {
  flattenComponents,
  isChildrenBearingType,
  leadgenComponentName,
  leadgenControlLabel,
  LEADGEN_ADDRESS_FIELD_KINDS,
  type LeadgenComponentNode,
} from "../../public/leadgen/components/content-schema";
import {
  RULES_BUILDER_SCRIPT,
  // P3b follow-up (§8.2 RIGHT rail, S3b.2's MOUNT CONTRACT): the composer
  // assembles QuoteRulesRailData (the "tab payload" this file already builds
  // answerFields/quoteDataBlob from) and adds QUOTE_RULES_SCRIPT to the page's
  // scripts bundle; renderQuoteRulesRail itself is called by the board
  // (quotes-tabs/funnel.ts renderBuilderPanel) — and, FULL-FM, by the Studio's
  // rail fragment (leadgenQuoteRoutingRailFragment).
  QUOTE_RULES_SCRIPT,
  renderQuoteRulesRail,
  type QuoteRulesRailAnswerField,
  type QuoteRulesRailData,
  type QuoteRulesRailFunnel,
  // ADJ-N8 — the value→label pairs the rail threads to every sentence surface.
  type RulesBuilderFieldChoice,
} from "./ui-rules-builder";
import {
  type QuoteListItem,
  type RuleNode,
  type VariantNode,
  type SectionRef,
  type AbEntryNode,
  type RuledCaseNode,
  type PageSlotNode,
  type PageNode,
  type StructureBody,
  type BoardPage,
  type AvailableSection,
  type AuctionListItem,
  type ActivationBody,
  PREFLIGHT_BLOCK_CODE_LABELS,
  type FrameGetBody,
  type ThemeGetBody,
  type FrameTemplateItem,
  type OfferListItem,
  PICK_SCRIPT,
  previewSiteOptions,
  renderSiteBranding,
  SITE_BRANDING_SCRIPT,
  LG_QUOTES_STYLES,
  primaryVariantOf,
  findSelectedVariant,
  renderSiteSelect,
  quoteDataBlob,
  renderMediaPickerModal,
} from "./quotes-tabs/shared";
import { withRequestReadCache } from "./request-read-cache";
import { renderBuilderPanel, QUOTE_EDITOR_SCRIPT, PUBLISH_EDITOR_SCRIPT, QUOTE_EDITOR_SCRIPT_V2, PUBLISH_EDITOR_SCRIPT_V2 } from "./quotes-tabs/funnel";
import { renderTemplatesTabPanel, withFrameDefaultOn } from "./quotes-tabs/templates";
import { renderThemesTabPanel } from "./quotes-tabs/themes";
import { renderAbPanel } from "./quotes-tabs/ab";
import { preflightStateAttr, publishChipCounts, renderPublishBadge, renderActivationPanel } from "./quotes-tabs/activation";
import { renderAnalyticsPanel } from "./quotes-tabs/analytics";
import { CLASSIC_ELIGIBILITY_REASON_LABELS, LEADGEN_ELIGIBILITY_REASON_LABELS, eligibilityReasonLabel } from "./ui-offers";
import { buildChecklistHost } from "./inspector/widgets/build-checklist";
import { flowEditorScript } from "./dynamic/l12/flow-editor";
import { LAYOUT_GROUPS, PROGRESS_PANEL_SCRIPT, progressPanelMarkupScript } from "./inspector/progress-panel";
import { renderScreenHost, screenHostScript, THEME_SCREEN_ENTRIES } from "./inspector/screen-host";
import { QUOTE_OFFER_SCREEN_ENTRIES, QUOTE_OFFER_SCREENS_SCRIPT } from "./inspector/quote-offer-screens";
import { headerCounterRows, themeScreenClientScript } from "./inspector/spec/screens-theme";
import { studioRecordsScript } from "./inspector/studio-records";
export {
  PREFLIGHT_BLOCK_CODE_LABELS,
  PROBLEM_SCOPE_ORDER,
  PROBLEM_SCOPE_LABELS,
  PREFLIGHT_PASS_CHECKS,
  ROLE_META,
  BENEFIT_BAR_ICONS,
  FRAME_REGION_LABELS,
  OVERRIDE_GROUP_LABELS,
} from "./quotes-tabs/shared";
export type { RulesBuilderData } from "./quotes-tabs/shared";
export { mappingDotStatus, MAPPING_DOT_TITLES } from "./quotes-tabs/funnel";
export { problemFixLabel } from "./quotes-tabs/activation";

// R8-125: the menu's heading and the name's own title carry the whole name and follow a rename, which writes the h2.
const QUOTE_SETTINGS_TITLE_SCRIPT = `
(function () {
  var title = document.getElementById('lg-quote-title');
  var heading = document.querySelector('[data-quote-settings-title]');
  if (!title || !heading || !window.MutationObserver) return;
  new MutationObserver(function () { title.title = title.textContent; heading.textContent = 'Settings of ' + title.textContent; }).observe(title, { childList: true });
})();`;

// Five tabs over the same panels. The old buttons (.lg-qtab) stay the only ones that open a panel, so every link, saved
// place and script that presses one keeps working; what is picked on top is read from the one that is active.
type QuoteTab = { key: string; label: string };
function quoteTabs(dynamic: readonly QuoteTab[]): string {
  const logic = ["dyn-variables", "dyn-flow", "dyn-popups"];
  const groups: Array<[string, readonly QuoteTab[]]> = [
    ["Screens", [{ key: "builder", label: "Board" }]],
    ["Look", [{ key: "themes", label: "Themes" }, { key: "templates", label: "Templates" }]],
    ["Logic", logic.flatMap(key => dynamic.filter(tab => tab.key === key))],
    ["Data", dynamic.filter(tab => !logic.includes(tab.key))],
    ["Launch", [{ key: "ab", label: "A/B" }, { key: "activation", label: "Activation" }, { key: "analytics", label: "Analytics" }]],
  ];
  return `<nav class="lg-qtabs" aria-label="Funnel editor tabs">
  <div class="lg-qgroups" role="tablist" aria-label="Funnel editor">${groups.map(([name], index) =>
    `<button type="button" role="tab" class="lg-qgroup" data-qgroup="${name}" aria-selected="${index === 0}">${name}</button>`).join("")}</div>${groups.map(([name, tabs]) => `
  <div class="lg-qrow" role="tablist" aria-label="${name}" data-qrow="${name}" hidden>${tabs.map(tab =>
    `<button type="button" role="tab" class="lg-qtab${tab.key === "builder" ? " active" : ""}" data-tab="${escapeHtml(tab.key)}" aria-selected="${tab.key === "builder"}">${escapeHtml(tab.label)}</button>`).join("")}</div>`).join("")}
</nav>`;
}
const QUOTE_TABS_SCRIPT = `
(function () {
  var editor = document.getElementById('lg-quote-editor'), nav = editor && editor.querySelector('.lg-qtabs');
  if (!nav || !window.MutationObserver) return;
  var tabs = Array.prototype.slice.call(nav.querySelectorAll('.lg-qtab')), said = editor.querySelector('[data-insp-host-status]');
  var shownTab = '';
  function sync() {
    var active = nav.querySelector('.lg-qtab.active');
    if (!active) return;
    // A refused theme value is said on its own tab.
    if (shownTab === 'themes' && active.getAttribute('data-tab') !== 'themes') window.__lgThemeRefusalGone();
    shownTab = active.getAttribute('data-tab');
    var group = active.closest('[data-qrow]').getAttribute('data-qrow');
    tabs.forEach(function (tab) { tab.setAttribute('aria-selected', String(tab === active)); });
    Array.prototype.forEach.call(nav.querySelectorAll('.lg-qgroup'), function (tab) {
      tab.setAttribute('aria-selected', String(tab.getAttribute('data-qgroup') === group));
    });
    // One place alone needs no row: Data has none, and under Screens the board's own strip is the row.
    Array.prototype.forEach.call(nav.querySelectorAll('.lg-qrow'), function (row) {
      row.hidden = row.getAttribute('data-qrow') !== group || row.querySelectorAll('.lg-qtab').length < 2;
    });
    // What the tabs' own Save says stands only on the tab where it was pressed; elsewhere it is still read out.
    if (said) said.toggleAttribute('data-elsewhere', said.hasAttribute('data-said-on') && said.getAttribute('data-said-on') !== active.getAttribute('data-tab'));
  }
  // The board's screen is put back into its panel right after the press (quote-offer-screens.ts), so its strip answers then.
  window.__lgBoardTab = function (name) {
    var board = nav.querySelector('[data-tab="builder"]');
    if (!board.classList.contains('active')) board.click();
    return Promise.resolve().then(function () {
      var tab = editor.querySelector('[data-insp-entry="fn-board"] [data-insp-tab-btn="' + name + '"]');
      if (tab) tab.click();
    });
  };
  // Rename funnel and Activity of the menu lead to their one field, which is drawn once the funnel's record is read.
  function openField(name, tries) {
    var field = editor.querySelector('[data-insp-control="fn-board/name/' + name + '"] :is(input,select)');
    if (field && !field.disabled && field.getClientRects().length) { field.scrollIntoView({ block: 'nearest' }); field.focus(); return; }
    if (tries) window.setTimeout(function () { openField(name, tries - 1); }, 100);
  }
  // Looked up at each press: a page may stand without one of them.
  function top(selector) { return editor.querySelector('.lg-editor-head ' + selector); }
  function theMenu() { return top('.builder-context'); }
  function theChecks() { return top('[data-checklist-show]'); }
  function openList() { return top('[data-checklist-body]:not([hidden])'); }
  document.addEventListener('click', function (event) {
    var menu = theMenu(), checks = theChecks();
    if (!menu || !menu.contains(event.target)) return;
    var name = event.target.closest('[data-name-field]'), toChecks = event.target.closest('[data-top-checks]');
    if (!name && !toChecks) return;
    menu.open = false;
    if (toChecks) { if (checks) checks.click(); }
    else window.__lgBoardTab('Name').then(function () { openField(name.getAttribute('data-name-field'), 50); });
  });
  // One thing at a time hangs under the bar. The list is closed here without a click: that one would close Preview again.
  function closeList() {
    openList().hidden = true;
    if (theChecks()) theChecks().setAttribute('aria-expanded', 'false');
  }
  document.addEventListener('click', function (event) {
    if (openList() && !event.target.closest('.lg-editor-head .lg-build-checklist,[data-top-checks]')) closeList();
    if (event.target.closest('.lg-editor-head [data-checklist-hide]')) backToMenu();
    // What the bar's Save stored is said once: the next press on a tab clears it, never a refusal, nor while a save runs.
    var ok = document.getElementById('lg-quote-ok'), save = top('#lg-variant-save');
    if (ok && event.isTrusted && !(save && save.disabled) && event.target.closest('.lg-qgroup,.lg-qtab,[data-insp-tab-btn]')) ok.hidden = true;
  });
  // On a phone the list was opened from the menu, so closing it leads back there.
  function backToMenu() {
    var checks = theChecks(), menu = theMenu();
    if (checks && checks.getClientRects().length) checks.focus();
    else if (menu) menu.querySelector('summary').focus();
  }
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    var menu = theMenu();
    if (openList()) { closeList(); backToMenu(); }
    else if (event.target.closest('.lg-editor-head .lg-build-checklist')) backToMenu();
    if (menu && menu.open) { menu.open = false; menu.querySelector('summary').focus(); }
  });
  // A press in a drawing (a frame of its own) never reaches this page, but it is a press beside what is open.
  if (window.addEventListener) window.addEventListener('blur', function () {
    window.setTimeout(function () {
      var at = document.activeElement, open = top('.builder-context[open]') || openList() || top('#lg-preview:not([hidden])');
      if (open && at && at.tagName === 'IFRAME') at.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }, 0);
  });
  // A line under the bar takes its height from the panel below it, so the panel's own Save stays in the window.
  var barLines = ['lg-quote-error', 'lg-quote-ok'].map(function (id) { return document.getElementById(id); });
  // On a phone the Event plan ends in the middle of a row, so it shows that it goes on: its rows stand up to 2px a line closer or wider.
  // Where that is not enough the table gives up a little, as room under it: Save keeps its place.
  function planEdge() {
    var table = document.querySelector('[data-fo-hosting=scr-event-plan] .event-plan>.table-wrapper');
    if (!table) return;
    function set(tight, cut) {
      table.style.setProperty('--plan-tight', tight + 'px');
      table.style.maxHeight = cut ? table.offsetHeight - cut + 'px' : '';
      table.style.marginBottom = cut ? cut + 'px' : '';
    }
    set(0, 0);
    if (window.innerWidth > 640 || !table.offsetHeight || table.scrollHeight <= table.clientHeight + 1) return;
    // What the table must give up for half a row at its edge; 0: it stands right.
    function over() {
      var top = table.getBoundingClientRect().top + table.clientTop - table.scrollTop, height = table.clientHeight, edge = 0;
      Array.prototype.forEach.call(table.querySelectorAll('tbody tr'), function (row) {
        var box = row.getBoundingClientRect(), start = box.top - top;
        if (box.height && start + box.height * 0.35 <= height) edge = Math.min(height, start + box.height * 0.65);
      });
      return Math.ceil(height - edge);
    }
    var steps = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2], best = 0, least = Infinity;
    for (var i = 0; i < steps.length && least > 0; i++) {
      set(steps[i], 0);
      var cut = over();
      if (cut < least) { least = cut; best = steps[i]; }
    }
    set(best, 0);
    if (least > 0 && least <= 48) set(best, least);
  }
  var planPanel = document.querySelector('[data-panel=dyn-connectors]'), edgeAsked = 0;
  function planLater() {
    if (!edgeAsked) edgeAsked = window.requestAnimationFrame(function () { edgeAsked = 0; planEdge(); });
  }
  if (planPanel) {
    if (window.ResizeObserver) new ResizeObserver(planLater).observe(planPanel);
    new MutationObserver(planLater).observe(planPanel, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-fo-hosting', 'open', 'hidden'] });
  }
  window.addEventListener('resize', planLater);
  function giveRoom() {
    planLater();
    var said = barLines.reduce(function (sum, line) { return sum + (line ? line.offsetHeight : 0); }, 0);
    if (said) editor.style.setProperty('--lg-view', 'calc(100dvh - ' + said + 'px)'); else editor.style.removeProperty('--lg-view');
  }
  if (window.ResizeObserver) { var room = new ResizeObserver(giveRoom); barLines.forEach(function (line) { if (line) room.observe(line); }); }
  // The dot behind the name: on exactly while leaving would ask. The page's one answer (funnel.ts, anythingUnsaved) serves both.
  var unsaved = top('.studio-unsaved'), changed = false; // by hand, or stored by a Save of its own (Settings, Connectors, Pop-up rules, Flow), since the last press on Save
  editor.addEventListener('change', function () { changed = true; });
  document.addEventListener('lg:theme-autosaved', function () { changed = true; });
  editor.addEventListener('click', function (event) { if (event.target.closest('#lg-variant-save')) changed = false; else if (event.target.closest('[data-funnel-settings-save],[data-l11-save],[data-l7-save],[data-l12-save]')) changed = true; }, true);
  function paintUnsaved() {
    if (!window.__lgUnsaved) return;
    window.__lgPanelsSaid();
    var clean = !window.__lgUnsaved(), error = document.getElementById('lg-quote-error');
    // Taken back by hand after a refusal: what the refusal said is no longer so.
    if (clean && changed && error && error.textContent.indexOf('Unsaved changes in ') === 0) error.hidden = true;
    // 'Saved.' goes at the next change as well.
    var ok = document.getElementById('lg-quote-ok');
    if (!clean && ok && ok.textContent.indexOf('Saved.') === 0) ok.hidden = true;
    unsaved.hidden = clean;
  }
  if (unsaved && window.setInterval) window.setInterval(paintUnsaved, 300);
  nav.addEventListener('click', function (event) {
    var group = event.target.closest('.lg-qgroup');
    if (!group) return;
    var name = group.getAttribute('data-qgroup');
    if (name === 'Screens') window.__lgBoardTab('Funnel');
    else nav.querySelector('[data-qrow="' + name + '"] .lg-qtab').click();
  });
  var observer = new MutationObserver(sync);
  tabs.forEach(function (tab) { observer.observe(tab, { attributes: true, attributeFilter: ['class'] }); });
  if (said) observer.observe(said, { attributes: true, attributeFilter: ['data-said-on'] });
  sync();
})();`;

// Resolve a slot's raw-integer section_id (rules_json / ab_allocations_json)
// to the candidate's public_id + name. The loader returns a slot's candidate
// rows in the SAME order preparePages inserted them (fvs.id ASC == insertion
// order == candidateSectionIds order): for an A/B slot that is exactly the
// allocation order; for a ruled slot it is the de-duplicated first-appearance
// order of [each case's section, then the default]. Replaying that de-dup here
// against the parsed rules gives an integer→candidate index that is faithful
// to what the backend stored — no separate id map is needed from the API.
function slotSectionRefIndex(slot: ResolvedFunnelPage["slots"][number]): Map<number, SectionRef> {
  const index = new Map<number, SectionRef>();
  if (slot.ab_allocations !== null) {
    // A/B: candidate k ↔ allocation k (index-aligned).
    slot.ab_allocations.forEach((alloc, k) => {
      const cand = slot.candidates[k];
      if (cand !== undefined) index.set(alloc.section_id, { section_id: cand.section.public_id, section_name: cand.section.section_name });
    });
    return index;
  }
  if (slot.rules !== null) {
    // Ruled: replay the loader's [unique case sections…, default] ordering.
    const order: number[] = [];
    for (const c of slot.rules.cases) if (!order.includes(c.section_id)) order.push(c.section_id);
    if (!order.includes(slot.rules.default_section_id)) order.push(slot.rules.default_section_id);
    order.forEach((sid, k) => {
      const cand = slot.candidates[k];
      if (cand !== undefined) index.set(sid, { section_id: cand.section.public_id, section_name: cand.section.section_name });
    });
    return index;
  }
  return index;
}


function buildPageNodes(pages: readonly ResolvedFunnelPage[]): PageNode[] {
  return pages.map((page) => ({
    name: page.name,
    slots: page.slots.map((slot): PageSlotNode => {
      const kind: PageSlotNode["kind"] = slot.rules !== null ? "ruled" : slot.ab_allocations !== null ? "ab" : "fixed";
      if (kind === "ab" && slot.ab_allocations !== null) {
        const refs = slotSectionRefIndex(slot);
        return {
          slot_revision: slot.slot_revision,
          kind,
          fixed: null,
          ruled: null,
          ab: slot.ab_allocations.map((alloc): AbEntryNode => {
            const ref = refs.get(alloc.section_id);
            return { section_id: ref?.section_id ?? "", section_name: ref?.section_name ?? "", bp: alloc.bp };
          }),
        };
      }
      if (kind === "ruled" && slot.rules !== null) {
        const refs = slotSectionRefIndex(slot);
        const emptyRef: SectionRef = { section_id: "", section_name: "" };
        return {
          slot_revision: slot.slot_revision,
          kind,
          fixed: null,
          ab: null,
          ruled: {
            cases: slot.rules.cases.map((c): RuledCaseNode => {
              const ref = refs.get(c.section_id) ?? emptyRef;
              return { conditions: c.conditions as { groups: unknown[] }, section_id: ref.section_id, section_name: ref.section_name };
            }),
            default_section: refs.get(slot.rules.default_section_id) ?? emptyRef,
          },
        };
      }
      // fixed: exactly one candidate.
      const cand = slot.candidates[0];
      return {
        slot_revision: slot.slot_revision,
        kind: "fixed",
        ab: null,
        ruled: null,
        fixed: cand !== undefined ? { section_id: cand.section.public_id, section_name: cand.section.section_name, num_id: cand.section.id } : { section_id: "", section_name: "" },
      };
    }),
  }));
}


// ---------------------------------------------------------------------------
// List page (03 §9.4)
// ---------------------------------------------------------------------------

const QUOTE_LIST_COLUMNS: ReadonlyArray<{ label: string; numeric?: boolean; metric?: string }> = [
  { label: "Name" },
  // quote-status-labels (2 Dec 2026): active = turned on for ≥1 site, draft =
  // on none, archived = retired (worked out server-side, listQuotesHandler).
  { label: "Status" },
  { label: "Activity" },
  { label: "Verticals" },
  { label: "Variants", numeric: true },
  { label: "A/B status" },
  { label: "Active sites", numeric: true },
  { label: "Visits", numeric: true, metric: "visits" },
  { label: "Completion rate", numeric: true, metric: "completion_rate" },
  { label: "Avg RPS", numeric: true, metric: "avg_rps" },
  { label: "Unfilled rate", numeric: true, metric: "unfilled_rate" },
  { label: "Revenue", numeric: true, metric: "revenue" },
  { label: "Actions" },
];


function abBadge(status: string): string {
  const cls = status === "running" ? "badge badge-published" : "badge badge-draft";
  return `<span class="${cls}" data-ab-status="${escapeHtml(status)}">${escapeHtml(status)}</span>`;
}


function renderQuoteListRow(q: QuoteListItem, builder: boolean): string {
  const verticals = Array.isArray(q.verticals_json) ? q.verticals_json.join(", ") : "";
  const name = escapeHtml(q.quote_name);
  // Round-4 A-2 (row R4-02/R4-38): Edit stays a direct link; Duplicate/Usage/
  // Archive-or-Reactivate move into the shared kebab (renderKebabOpen/
  // KEBAB_CLOSE, layout.ts — the offers-tab pattern promoted). Archive/
  // Reactivate are the PATCH {status} leg (patchQuoteHandler already accepts
  // "status"; never blocked). No "Delete" here: DELETE /quotes/:id only archives
  // too (S0 row 3947). Duplicate → POST /quotes/:id/duplicate; Usage → GET
  // /quotes/:id/usage (new inline panel below, mirrors the Sections pattern).
  const archiveOrReactivate =
    q.status === "archived"
      ? `<button type="button" class="lg-kebab-item" role="menuitem" data-quote-reactivate="${escapeHtml(q.public_id)}" data-entity-name="${name}">Reactivate</button>`
      : `<button type="button" class="lg-kebab-item lg-kebab-danger" role="menuitem" data-quote-archive="${escapeHtml(q.public_id)}" data-entity-name="${name}">Archive</button>`;
  return `<tr data-entity-id="${escapeHtml(q.public_id)}" data-entity-name="${name}">
  <td${builder ? " data-row-name" : ""}>${name}</td>
  <td data-quote-status="${escapeHtml(q.status)}"${builder ? " data-row-status" : ""}>${statusBadge(q.status)}</td>
  <td>${escapeHtml(q.activity)}</td>
  <td>${escapeHtml(verticals)}</td>
  <td class="lg-num"${builder ? ' data-column="Variants"' : ""}>${q.variant_count}</td>
  <td${builder ? ' data-column="A/B"' : ""}>${abBadge(q.ab_status)}</td>
  <td class="lg-num"${builder ? ' data-column="Active sites"' : ""}>${q.active_sites_count}</td>
  ${builder ? reportCells(QUOTE_LIST_COLUMNS) : `<td class="lg-num" data-metric="visits"><span class="skel" aria-hidden="true"></span></td>
  <td class="lg-num" data-metric="completion_rate"><span class="skel" aria-hidden="true"></span></td>
  <td class="lg-num" data-metric="avg_rps"><span class="skel" aria-hidden="true"></span></td>
  <td class="lg-num" data-metric="unfilled_rate"><span class="skel" aria-hidden="true"></span></td>
  <td class="lg-num" data-metric="revenue"><span class="skel" aria-hidden="true"></span></td>`}
  <td${builder ? " data-row-actions" : ""}><div class="table-actions">${builder ? reportButton : ""}
    <a href="/admin/leadgen/quotes/${escapeHtml(q.public_id)}/edit" class="btn btn-sm btn-secondary">Edit</a>
    ${renderKebabOpen(name)}<button type="button" class="lg-kebab-item" role="menuitem" data-quote-duplicate="${escapeHtml(q.public_id)}" data-entity-name="${name}">Duplicate</button>
    <button type="button" class="lg-kebab-item" role="menuitem" data-quote-duplicate-screens="${escapeHtml(q.public_id)}" title="${builder ? "Independent screens" : "The copy gets its own screens, so editing it never changes this funnel"}">${builder ? "Duplicate including screens" : "Duplicate with its own screens"}</button>
    <button type="button" class="lg-kebab-item" role="menuitem" data-quote-usage="${escapeHtml(q.public_id)}" aria-expanded="false">Usage</button>
    ${archiveOrReactivate}${KEBAB_CLOSE}
  </div>${builder ? '<span role="alert" data-quote-action-error></span>' : ""}</td>
</tr>
<tr class="lg-usage-row" data-quote-usage-row="${escapeHtml(q.public_id)}" hidden>
  <td colspan="${QUOTE_LIST_COLUMNS.length}"><div class="lg-usage-panel" data-quote-usage-panel role="status" aria-live="polite"></div></td>
</tr>`;
}


function renderQuotesToolbar(
  filters: { search: string; activity: string; status: string },
  activities: string[],
  dateWindow: DateWindow,
  currentQuery: URLSearchParams,
  total: number | null,
  builder = false,
): string {
  const options = (values: string[], selected: string): string =>
    values
      .map((v) => `<option value="${escapeHtml(v)}"${v === selected ? " selected" : ""}>${escapeHtml(v)}</option>`)
      .join("");
  if (builder) return listHeader("Funnels", total,
    '<a href="/admin/leadgen/quotes/new" class="btn btn-primary" data-create-quote>+ New funnel</a>') + `
  <div class="builder-filters" data-bars-from="470">
    <div class="toolbar-search"><input type="search" name="search" class="form-input" placeholder="Search funnels…" value="${escapeHtml(filters.search)}" aria-label="Search funnels" /></div>
    ${listFilter(currentQuery, "activity", "Activity", filters.activity, listChoices("All activities", activities))}
    ${listFilterBar(currentQuery, "status", "Status", filters.status, [["", "All statuses"], ["draft", "Draft"], ["active", "Active"], ["archived", "Archived"]])}
    ${renderDateWindowControl(dateWindow, currentQuery, true)}
  </div>`;
  const start = `<div class="toolbar">
  <a href="/admin/leadgen/quotes/new" class="btn btn-primary" data-create-quote>+ Create a funnel</a>`;
  return `${start}
  <div class="toolbar-search"><input type="search" name="search" class="form-input" placeholder="Search funnels…" value="${escapeHtml(filters.search)}" aria-label="Search funnels" /></div>
  <div class="toolbar-filters">
    <select name="activity" class="form-select" aria-label="Activity"><option value="">All activities</option>${options(activities, filters.activity)}</select>
    <select name="status" class="form-select" aria-label="Status"><option value="">All statuses</option><option value="draft"${filters.status === "draft" ? " selected" : ""}>draft</option><option value="active"${filters.status === "active" ? " selected" : ""}>active</option><option value="archived"${filters.status === "archived" ? " selected" : ""}>archived</option></select>
  </div>
  ${renderDateWindowControl(dateWindow, currentQuery)}
</div>`;
}


const QUOTE_LIST_STYLES = `
[data-builder] .leadgen-quotes-list [data-row-actions]:has([data-quote-action-error]:not(:empty)){flex-direction:column;align-items:flex-end;gap:0}
body[data-area][data-area]>[data-kebab-menu]:has([data-quote-duplicate]){
  margin-top:4px;border-color:#D6DDE8;
  & .lg-kebab-item{padding:4px 7px;border-radius:6px;font:600 11.5px/17px "Inter",sans-serif;color:#1A1F36}
  & .lg-kebab-item:is(:hover,:focus-visible){background:#EAF0F6}
  & .lg-kebab-danger{color:#C0392B;border-top:1px solid #E4E8EF}
}
`;

const QUOTE_LIST_ACTIONS = `
    var archiveId = el.getAttribute('data-quote-archive');
    var reactivateId = el.getAttribute('data-quote-reactivate');
    var id = dupId || archiveId || reactivateId;
    if (id) {
      // The open menu moves to body. Its opener and the refusal stay in the card.
      var row = document.querySelector('.leadgen-quotes-list tr[data-entity-id="' + id + '"]');
      if (window.lgCloseKebabs) window.lgCloseKebabs();
      if (!row) return;
      var opener = row.querySelector('[data-kebab-toggle]');
      if (opener) opener.focus();
      if (row.getAttribute('aria-busy') === 'true') return;
      var line = row.querySelector('[data-quote-action-error]');
      var list = '/api/admin/leadgen/quotes';
      var url = list + '/' + encodeURIComponent(id);
      var action = dupId ? 'Copy' : archiveId ? 'Archive' : 'Reactivate';
      var refused = dupId ? 'Not duplicated.' : archiveId ? 'Not archived.' : 'Not reactivated.';
      var before = dupId && JSON.parse(document.querySelector('.leadgen-quotes-list').getAttribute('data-quote-ids'));
      var uncertain = function () {
        row.removeAttribute('aria-busy');
        if (dupId) row.setAttribute('data-copy-uncertain', '');
        else row.setAttribute('data-status-uncertain', '');
        line.textContent = 'Save not confirmed. Try again.';
      };
      var hasStatus = function (quote) {
        return quote && quote.public_id === id && ['draft', 'active', 'archived'].indexOf(quote.status) >= 0;
      };
      var read = function (path) {
        return saveFetch(path, { method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { 'Accept': 'application/json' } }).then(function (reply) {
          return reply.ok && !reply.redirected ? reply.json() : null;
        });
      };
      // A new id could be anyone's copy. Show the list without claiming success.
      var seen = Object.create(null);
      var checkList = function (page) {
        read(list + '?page_size=100&page=' + page).then(function (result) {
          if (!result || !Array.isArray(result.items)) { uncertain(); return; }
          for (var i = 0; i < result.items.length; i++) {
            var item = result.items[i];
            if (!item || typeof item.public_id !== 'string' || !item.public_id.trim() ||
                typeof item.id !== 'number' || item.id <= 0) { uncertain(); return; }
            if (before[item.public_id] !== item.id) { window.location.reload(); return; }
            seen[item.public_id] = true;
          }
          if (!result.paging || result.paging.page !== page || typeof result.paging.has_next !== 'boolean') { uncertain(); return; }
          if (result.paging.has_next) {
            if (!result.items.length) { uncertain(); return; }
            checkList(page + 1);
            return;
          }
          if (Object.keys(seen).length !== result.paging.total) { uncertain(); return; }
          row.removeAttribute('data-copy-uncertain');
          send();
        }).catch(uncertain);
      };
      var send = function () {
        row.setAttribute('aria-busy', 'true');
        if (dupId && row.hasAttribute('data-copy-uncertain')) { checkList(1); return; }
        if (!dupId && row.hasAttribute('data-status-uncertain')) {
          read(url).then(function (quote) {
            if (!hasStatus(quote)) { uncertain(); return; }
            row.removeAttribute('data-status-uncertain');
            if ((quote.status === 'archived') === !!archiveId) { window.location.reload(); return; }
            send();
          }).catch(uncertain);
          return;
        }
        line.textContent = '';
        saveFetch(url + (dupId ? '/duplicate' : ''), {
          method: dupId ? 'POST' : 'PATCH', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify(dupId ? (copyScreensId ? { copy_sections: true } : {}) : { status: archiveId ? 'archived' : 'active' })
        }).then(function (reply) {
          if (reply.redirected || reply.status >= 500) { uncertain(); return; }
          return reply.json().catch(function () { return null; }).then(function (quote) {
            if (reply.status >= 400) {
              row.removeAttribute('aria-busy');
              var live = archiveId && reply.status === 409 && quote && Array.isArray(quote.live_sites) && quote.live_sites.length;
              line.textContent = live ? 'Not archived. Turn its sites off first.' : refused + ' Try again.';
              return;
            }
            var done = dupId
              ? quote && typeof quote.public_id === 'string' && quote.public_id.trim() && !before[quote.public_id]
                && quote.duplicated_from && quote.duplicated_from.public_id === id
              : hasStatus(quote) && (quote.status === 'archived') === !!archiveId;
            if (!reply.ok || !done) { uncertain(); return; }
            window.location.reload();
          });
        }).catch(uncertain);
      };
      if (dupId) send();
      else window.__studio.messages.confirmStep({
        title: archiveId ? 'Archive “' + row.getAttribute('data-entity-name') + '”?' : 'Reactivate this funnel?',
        confirm: action, cancel: 'Cancel',
        body: archiveId ? 'You can reactivate it later.' : 'It comes back as a draft.'
      }).then(function (yes) { if (yes) send(); });
      return;
    }
`;

// The questions of the older editor, in the order of the script (browserAsks).
const OLDER_LIST_ASKS = [
  `'Archive \\u201c' + (el.getAttribute('data-entity-name') || 'this funnel') + '\\u201d? It stays in this list and can be reactivated.'`,
  `'Reactivate this funnel?'`,
];

// The list's analytics hydrator and row actions. The old editor keeps its original script.
const quoteListScript = (builder: boolean) => `
(function () {
  function fmtInt(v) { var n = Number(v); if (!isFinite(n)) { n = 0; } return String(Math.round(n)); }
  function fmtMoney(v) { var n = Number(v); if (!isFinite(n)) { n = 0; } return n.toFixed(2); }
  function fmtPct(v) { var n = Number(v); if (!isFinite(n)) { return '\\u2014'; } return (n * 100).toFixed(2) + '%'; }

  function aggregate(funnels) {
    var totals = { visits: 0, completions: 0, unfilled: 0, revenue: 0 };
    var i;
    for (i = 0; i < funnels.length; i++) {
      totals.visits += Number(funnels[i].visits) || 0;
      totals.completions += Number(funnels[i].completions) || 0;
      totals.unfilled += Number(funnels[i].unfilled) || 0;
      totals.revenue += Number(funnels[i].revenue) || 0;
    }
    return totals;
  }

  function cellValue(key, t) {
    if (key === 'visits') { return fmtInt(t.visits); }
    if (key === 'revenue') { return fmtMoney(t.revenue); }
    if (key === 'completion_rate') { return t.visits > 0 ? fmtPct(t.completions / t.visits) : '\\u2014'; }
    if (key === 'avg_rps') { return t.visits > 0 ? fmtMoney(t.revenue / t.visits) : '\\u2014'; }
    if (key === 'unfilled_rate') { return t.visits > 0 ? fmtPct(t.unfilled / t.visits) : '\\u2014'; }
    return '\\u2014';
  }

  function clearChildren(el) { while (el.firstChild) { el.removeChild(el.firstChild); } }

  function fillRow(table, row) {
    var id = row.getAttribute('data-entity-id');
    if (!id) { return; }
    var from = table.getAttribute('data-analytics-from') || '';
    var to = table.getAttribute('data-analytics-to') || '';
    var url = '/api/admin/leadgen/quotes/' + encodeURIComponent(id) + '/analytics?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to);
    fetch(url, { credentials: 'same-origin', headers: { 'Accept': 'application/json' } }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, body: j }; });
    }).then(function (res) {
      var funnels = (res.ok && res.body && res.body.analytics && res.body.analytics.funnels) ? res.body.analytics.funnels : [];
      var totals = aggregate(funnels);
      var cells = row.querySelectorAll('td[data-metric]');
      var i, key;
      for (i = 0; i < cells.length; i++) {
        key = cells[i].getAttribute('data-metric');
        clearChildren(cells[i]);
        cells[i].appendChild(document.createTextNode(cellValue(key, totals)));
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

${builder ? SAVE_FETCH + '\n' : ''}  // Round-4 A-2 kebab rollout (row R4-02/R4-38): Archive/Reactivate are the
  // unrestricted PATCH {status} leg; Delete is the SEPARATE guarded DELETE
  // (surfaces the server's plain-language 409 verbatim); Duplicate is a
  // fire-and-reload POST; Usage is a new inline expandable panel (mirrors
  // the Sections list's existing pattern, ui-sections.ts SECTION_LIST_SCRIPT).
  document.addEventListener('click', function (ev) {
    var el = ev.target;
    if (!el || !el.getAttribute) { return; }
    var copyScreensId = el.getAttribute('data-quote-duplicate-screens');
    var dupId = el.getAttribute('data-quote-duplicate') || copyScreensId;
${builder ? QUOTE_LIST_ACTIONS : `    if (dupId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      fetch('/api/admin/leadgen/quotes/' + encodeURIComponent(dupId) + '/duplicate', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(copyScreensId ? { copy_sections: true } : {})
      }).then(function (r) {
        return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, body: j }; });
      }).then(function (res) {
        if (!res.ok) { window.alert((res.body && res.body.error) || 'Duplicate failed'); return; }
        window.location.reload();
      }).catch(function () { window.alert('Duplicate request failed'); });
      return;
    }
    var archiveId = el.getAttribute('data-quote-archive');
    if (archiveId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      return window.__studio.messages.confirmStep({ title: 'Archive this funnel?', body: 'You can reactivate it later.', confirm: 'Archive', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) { return; }
        fetch('/api/admin/leadgen/quotes/' + encodeURIComponent(archiveId), {
          method: 'PATCH', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({ status: 'archived' })
        }).then(function (r) {
          return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, body: j }; });
        }).then(function (res) {
          if (!res.ok) { window.alert((res.body && res.body.error) || 'Archive failed'); return; }
          window.location.reload();
        }).catch(function () { window.alert('Archive request failed'); });
        return;
      });
    }
    var reactivateId = el.getAttribute('data-quote-reactivate');
    if (reactivateId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      return window.__studio.messages.confirmStep({ title: 'Reactivate this funnel?', body: '', confirm: 'Reactivate', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) { return; }
        fetch('/api/admin/leadgen/quotes/' + encodeURIComponent(reactivateId), {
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
      });
    }
`}    var usageId = el.getAttribute('data-quote-usage');
    if (usageId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      var panelRow = document.querySelector('[data-quote-usage-row="' + usageId + '"]');
      if (!panelRow) { return; }
      var wasHidden = panelRow.hidden;
      panelRow.hidden = !wasHidden;
      el.setAttribute('aria-expanded', wasHidden ? 'true' : 'false');
      if (!wasHidden) { return; }
      var panel = panelRow.querySelector('[data-quote-usage-panel]');
      if (!panel || panel.getAttribute('data-loaded') === 'true') { return; }
      panel.appendChild(document.createTextNode('Loading usage\\u2026'));
      fetch('/api/admin/leadgen/quotes/' + encodeURIComponent(usageId) + '/usage', {
        credentials: 'same-origin', headers: { 'Accept': 'application/json' }
      }).then(function (r) { return r.json(); }).then(function (body) {
        var kinds = (body && body.usage && body.usage.kinds) ? body.usage.kinds : [];
        var labels = { site_activations: 'Site activations', analytics_history: 'Analytics history' };
        clearChildren(panel);
        panel.setAttribute('data-loaded', 'true');
        var total = 0;
        var ki;
        for (ki = 0; ki < kinds.length; ki++) { total += Number(kinds[ki].count) || 0; }
        if (total === 0) {
          panel.appendChild(document.createTextNode('Not in use \\u2014 safe to delete or archive.'));
          return;
        }
        for (ki = 0; ki < kinds.length; ki++) {
          var kind = kinds[ki];
          if (!kind.count) { continue; }
          var head = document.createElement('p');
          head.appendChild(document.createTextNode((labels[kind.kind] || kind.kind) + ': ' + kind.count));
          panel.appendChild(head);
          var items = kind.items || [];
          if (items.length > 0) {
            var list = document.createElement('ul');
            var ii;
            for (ii = 0; ii < items.length; ii++) {
              var li = document.createElement('li');
              li.appendChild(document.createTextNode(items[ii].name || items[ii].public_id || String(items[ii].id)));
              list.appendChild(li);
            }
            panel.appendChild(list);
          }
        }
      }).catch(function () {
        clearChildren(panel);
        panel.appendChild(document.createTextNode('Failed to load usage.'));
      });
    }
  });
}());
`;


export async function leadgenQuotesListPage(c: UiContext): Promise<Response> {
  const builder = useInspectorV2(c);
  const page = pageParam(c);
  const search = c.req.query("search")?.trim() ?? "";
  const activity = c.req.query("activity")?.trim() ?? "";
  const status = c.req.query("status")?.trim() ?? "";
  const timeframe = resolveDateWindow({ range: c.req.query("range"), from: c.req.query("from"), to: c.req.query("to") });
  const currentQuery = leadgenListQuery(c);

  const qs = new URLSearchParams();
  if (page !== "") qs.set("page", page);
  if (search !== "") qs.set("search", search);
  if (activity !== "") qs.set("activity", activity);
  if (status !== "") qs.set("status", status);
  const query = qs.toString();

  const listed = await apiJson<ListBody<QuoteListItem>>(
    c.env,
    `/api/admin/leadgen/quotes${query === "" ? "" : `?${query}`}`,
  );
  const activitiesRes = await apiJson<{ items: string[] }>(c.env, "/api/admin/leadgen/activities");

  const items = listed.ok ? listed.body.items : [];
  const paging: Paging = listed.ok ? listed.body.paging : EMPTY_PAGING;
  // A duplicate may fall outside the current filters or page.
  let quoteIds: Record<string, number> = {};
  if (builder && items.length) {
    const all = search || activity || status || paging.total > items.length
      ? (await c.env.DB.prepare("SELECT id, public_id FROM leadgen_quotes").all<{ id: number; public_id: string }>()).results
      : items;
    quoteIds = Object.fromEntries(all.map(item => [item.public_id, item.id]));
  }
  const empty = builder && (search || activity || status)
    ? "<p>No matching funnels</p>"
    : `<p>No funnels yet${builder ? "" : "."}</p><p class="form-help">Create a funnel to get started.</p>`;
  const rows =
    items.length === 0
      ? `<tr><td colspan="${QUOTE_LIST_COLUMNS.length}"><div class="empty-state">${empty}</div></td></tr>`
      : items.map(item => renderQuoteListRow(item, builder)).join("");

  const headerCells = QUOTE_LIST_COLUMNS.map((col) => {
    const cls = col.numeric === true ? ' class="lg-num"' : "";
    return `<th scope="col"${cls}>${escapeHtml(col.label)}</th>`;
  }).join("");

  const loadErrorHtml = listed.ok
    ? ""
    : `<p class="alert alert-error" role="alert">${escapeHtml(listed.error)}</p>`;

  const content = `${renderLeadgenTabs("quotes", dateWindowSuffix(timeframe))}
${loadErrorHtml}
${renderQuotesToolbar({ search, activity, status }, activitiesRes.ok ? activitiesRes.body.items : [], timeframe, currentQuery, listed.ok ? paging.total : null, builder)}
<div class="${builder ? "builder-results" : "card"}">
  <div class="table-wrapper">
    <table ${builder ? `data-builder-rows data-quote-ids="${escapeHtml(JSON.stringify(quoteIds))}" ` : ""}class="${builder ? "" : "table table--sticky-edges "}leadgen-quotes-list" aria-label="Funnels list" data-lg-analytics data-analytics-from="${escapeHtml(timeframe.from)}" data-analytics-to="${escapeHtml(timeframe.to)}">
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
</div>
${renderListPager({ page: paging.page, per_page: paging.page_size, total: paging.total }, { search, activity, status, ...dateWindowParams(timeframe) })}`;

  return c.html(
    leadgenPageShell({
      list: true,
      builder,
      activePath: "/admin/leadgen/quotes",
      userEmail: branding(c).userEmail,
      conversionsUiEnabled: branding(c).conversionsUiEnabled,
      content,
      styles: LG_QUOTES_STYLES + LG_DATE_WINDOW_STYLES + (builder ? QUOTE_LIST_STYLES : ""),
      scripts: kebabMenuScript + (builder ? quoteListScript(true) : browserAsks(quoteListScript(false), OLDER_LIST_ASKS)) + listFilterScript + LG_DATE_WINDOW_SCRIPT,
    }),
  );
}


// ---------------------------------------------------------------------------
// New-quote page (§10.1-style create → then editor)
// ---------------------------------------------------------------------------

// Round-4 P5b (10A): Activity becomes a select fed by the existing
// GET /activities; an inline "+ Add a new activity…" sentinel reveals a
// free-text escape hatch (the ONLY way to author a brand-new activity, since
// the select is otherwise a closed list of what already exists). Verticals
// becomes a multi-select fed by GET /verticals, with its OWN "+ Add" affordance
// that appends (and selects) a new <option> — never destroying the existing
// selection. The WIRE payload is UNCHANGED: `verticals` still sends a plain
// array of the selected/added strings (parseStringArray, quotes-handlers.ts,
// accepts exactly that shape) — only the AUTHORING affordance changes.
const QUOTE_NEW_SCRIPT = `
(function () {
  var form = document.getElementById('lg-quote-new-form');
  if (!form) { return; }
  var errBox = document.getElementById('lg-quote-new-error');
  var activitySel = document.getElementById('lg-q-activity');
  var activityNew = document.getElementById('lg-q-activity-new');
  if (activitySel && activityNew) {
    activitySel.addEventListener('change', function () {
      var isNew = activitySel.value === '__new__';
      // the SSR default is class="form-input lg-hidden" (display:none) — the
      // native .hidden property does not override that CSS class, so the
      // class itself must flip here (the file's established idiom, e.g.
      // togglePanel/showRegionPanel above).
      activityNew.className = isNew ? 'form-input' : 'form-input lg-hidden';
      if (isNew) { activityNew.focus(); }
    });
  }
  var verticalsSel = document.getElementById('lg-q-verticals');
  var vNewInput = document.getElementById('lg-q-verticals-new');
  var vAddBtn = document.getElementById('lg-q-verticals-add');
  function addVerticalOption(value) {
    var v = (value || '').replace(/^\\s+|\\s+$/g, '');
    if (!v || !verticalsSel) { return; }
    var opts = verticalsSel.options;
    var i;
    for (i = 0; i < opts.length; i++) { if (opts[i].value === v) { opts[i].selected = true; return; } }
    var opt = document.createElement('option');
    opt.value = v;
    opt.appendChild(document.createTextNode(v));
    opt.selected = true;
    verticalsSel.appendChild(opt);
  }
  if (vAddBtn && vNewInput) {
    vAddBtn.addEventListener('click', function () {
      addVerticalOption(vNewInput.value);
      vNewInput.value = '';
      vNewInput.focus();
    });
  }
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var name = (document.getElementById('lg-q-name').value || '').trim();
    var activity = activitySel ? activitySel.value : '';
    if (activity === '__new__') { activity = ((activityNew && activityNew.value) || '').trim(); }
    var verticals = [];
    if (verticalsSel) {
      var vOpts = verticalsSel.options;
      var j;
      for (j = 0; j < vOpts.length; j++) { if (vOpts[j].selected) { verticals.push(vOpts[j].value); } }
    }
    var payload = { quote_name: name, activity: activity, verticals: verticals };
    var btn = document.getElementById('lg-quote-new-save');
    if (btn) { btn.disabled = true; }
    fetch('/api/admin/leadgen/quotes', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, body: j }; });
    }).then(function (res) {
      if (res.ok && res.body && res.body.public_id) {
        window.location.href = '/admin/leadgen/quotes/' + encodeURIComponent(res.body.public_id) + '/edit';
        return;
      }
      if (btn) { btn.disabled = false; }
      if (errBox) {
        var msg = (res.body && res.body.error) ? res.body.error : 'Create failed';
        errBox.textContent = msg;
        errBox.hidden = false;
      }
    }).catch(function () {
      if (btn) { btn.disabled = false; }
      if (errBox) { errBox.textContent = 'Network error'; errBox.hidden = false; }
    });
  });
}());
`;


// T343.2: the newer editor's New funnel. The request is the older page's; the reading before it lets a press whose
// answer was lost find its own funnel, so one intention never makes two.
const NEW_FUNNEL_SCRIPT = String.raw`
(function () {
  var form = document.getElementById('lg-quote-new-form'), button = document.getElementById('lg-quote-new-save');
  var status = document.getElementById('lg-quote-new-error');
  var name = document.getElementById('lg-q-name'), activity = document.getElementById('lg-q-activity');
  var newActivity = document.getElementById('lg-q-activity-new');
  var chips = document.getElementById('lg-q-verticals'), newVertical = document.getElementById('lg-q-verticals-new');
  var api = '/api/admin/leadgen/quotes', busy = false, lost = null, opened = null;
  function all(selector) { return Array.from(chips.querySelectorAll(selector)); }
  function known(word, words) {
    return words.indexOf(word) >= 0 ? word : words.find(function (one) { return one.toLowerCase() === word.toLowerCase(); });
  }
  function picked() { return all('[aria-pressed=true]').map(function (chip) { return chip.value; }); }
  function values() { return JSON.stringify([name.value, activity.value, newActivity.value, newVertical.value, picked()]); }
  function say(box, text) {
    var line = document.getElementById(box.getAttribute('data-line'));
    line.textContent = text;
    line.hidden = !text;
    [box].concat(box === chips ? all('button') : box === activity ? [newActivity] : []).forEach(function (control) {
      if (!text) { control.removeAttribute('aria-invalid'); control.removeAttribute('aria-describedby'); return; }
      if (control.tagName !== 'BUTTON' && control !== chips) control.setAttribute('aria-invalid', 'true');
      control.setAttribute('aria-describedby', line.id);
    });
  }
  function tell(text) { status.textContent = text; status.hidden = !text; }
  function addVertical() {
    var word = newVertical.value.trim();
    if (!word) return false;
    var same = known(word, all('button').map(function (chip) { return chip.value; }));
    var chip = all('button').find(function (one) { return one.value === same; });
    if (!chip) {
      chip = document.createElement('button');
      chip.type = 'button';
      chip.value = chip.textContent = word;
      chips.appendChild(chip);
    }
    chip.setAttribute('aria-pressed', 'true');
    newVertical.value = '';
    say(chips, '');
    return true;
  }
  function read() {
    var typed = newActivity.value.trim();
    var words = Array.from(activity.options).map(function (one) { return one.value; }).filter(function (one) { return one && one !== '__new__'; });
    return { quote_name: name.value.trim(), activity: activity.value === '__new__' ? known(typed, words) || typed : activity.value, verticals: picked() };
  }
  // Shows every missing one at once and goes to the first.
  function refuse(missing) {
    say(name, missing.quote_name ? 'Enter a name.' : '');
    say(activity, missing.activity ? 'Pick an activity.' : '');
    say(chips, missing.verticals ? 'Pick at least one vertical.' : '');
    var first = missing.quote_name ? name : missing.activity ? (activity.value === '__new__' ? newActivity : activity) :
      missing.verticals ? chips.querySelector('button') || newVertical : null;
    if (first) first.focus();
    return !!first;
  }
  function call(path, method, body, signal) {
    return fetch(path, {
      method: method, credentials: 'same-origin', signal: signal || AbortSignal.timeout(15000),
      headers: { 'content-type': 'application/json', 'Accept': 'application/json', ...(method === 'POST' ? { 'Idempotency-Key': lost.key } : {}) },
      body: body && JSON.stringify(body)
    }).then(function (answer) {
      if (answer.status >= 500) throw new Error('no answer');
      if (!answer.ok) return answer.json().catch(function () { return {}; }).then(function (body) { throw { refused: true, status: answer.status, fields: body.fields || {} }; });
      return answer.json();
    });
  }
  // Only reads: refused or endless, it says nothing about a press whose answer was lost.
  function newest(activity) {
    return call(api + '?page_size=100&activity=' + encodeURIComponent(activity), 'GET', undefined, window.AbortSignal ? window.AbortSignal.timeout(15000) : undefined)
      .then(function (body) { return body.items; }, function () { throw new Error('no answer'); });
  }
  function create(sent) {
    return newest(sent.activity).then(function (items) {
      lost = { key: crypto.randomUUID(), sent: sent, after: Math.max.apply(null, [0].concat(items.map(function (one) { return one.id; }))) };
      return call(api, 'POST', sent).catch(function (error) {
        if (error.refused) lost = null; // For sure not stored: the only answer that forgets it.
        throw error;
      });
    });
  }
  // The funnel of the press whose answer was lost: opened, with what was changed since then.
  function send(sent) {
    if (!lost) return create(sent);
    var before = lost;
    return (before.id ? Promise.resolve(before.id) : newest(before.sent.activity).then(function (items) {
      // Replay the same press, even when another author used the same name.
      return call(api, 'POST', before.sent).then(function (quote) { return quote.public_id; });
    })).then(function (id) {
      if (!id) return create(sent);
      before.id = id;
      if (JSON.stringify(sent) === JSON.stringify(before.sent)) return { public_id: id };
      before.sent = null; // Its answer can be lost too: from here on every press sends what stands there.
      return call(api + '/' + encodeURIComponent(id), 'PATCH', sent).then(function () { return { public_id: id }; }, function (error) {
        if (error.status !== 404) throw error;
        lost = null; // Deleted meanwhile.
        return create(sent);
      });
    });
  }
  chips.addEventListener('click', function (event) {
    var chip = event.target.closest('button');
    if (!chip) return;
    chip.setAttribute('aria-pressed', String(chip.getAttribute('aria-pressed') !== 'true'));
    if (picked().length) say(chips, '');
  });
  document.getElementById('lg-q-verticals-add').addEventListener('click', function () { if (!addVertical()) newVertical.focus(); });
  newVertical.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); addVertical(); }
  });
  name.addEventListener('input', function () { say(name, ''); });
  newActivity.addEventListener('input', function () { say(activity, ''); });
  activity.addEventListener('change', function () {
    var isNew = activity.value === '__new__';
    say(activity, '');
    newActivity.classList.toggle('lg-hidden', !isNew);
    if (isNew) newActivity.focus();
  });
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (busy) return;
    tell('');
    addVertical();
    var sent = read(), stood = values();
    if (refuse({ quote_name: !sent.quote_name, activity: !sent.activity, verticals: !sent.verticals.length })) return;
    busy = true;
    button.setAttribute('aria-disabled', 'true');
    send(sent).then(function (body) {
      if (!body || !body.public_id) throw new Error('no answer');
      opened = stood;
      // Typed meanwhile, the browser asks and the person may stay: the next press changes this same funnel.
      lost = { id: body.public_id, sent: sent };
      busy = false;
      button.removeAttribute('aria-disabled');
      window.location.href = '/admin/leadgen/quotes/' + encodeURIComponent(body.public_id) + '/edit';
    }).catch(function (error) {
      busy = false;
      button.removeAttribute('aria-disabled');
      if (!error || !error.refused) { tell('Save not confirmed. Try again.'); return; }
      if (!refuse(error.fields)) tell('Not saved. Try again.');
    });
  });
  // Asks before what was typed is lost, as New product offer does.
  window.setTimeout(function () { opened = values(); }, 0);
  window.addEventListener('beforeunload', function (event) {
    if (opened !== null && values() !== opened) { event.preventDefault(); event.returnValue = ''; }
  });
  // Back from the funnel it opened: an empty page again, not the same one ready to be sent twice.
  window.addEventListener('pageshow', function (event) { if (event.persisted) window.location.reload(); });
}());
`;

function newFunnelContent(activityOptions: string, verticals: string[]): string {
  const line = (id: string) => `<p id="${id}" class="lg-new-line" role="alert" hidden></p>`;
  return `${renderLeadgenTabs("quotes")}
<div class="builder-head lg-new-head">
  <h1>New funnel</h1>
  <a href="/admin/leadgen/quotes" class="builder-crumb">‹ Funnels</a>
  <span id="lg-quote-new-error" role="alert" hidden></span>
  <button type="submit" form="lg-quote-new-form" id="lg-quote-new-save" class="btn btn-primary">Create funnel</button>
</div>
<form id="lg-quote-new-form" novalidate autocomplete="off"><div class="card">
  <div class="form-group">
    <label class="form-label" for="lg-q-name">Funnel name</label>
    <input id="lg-q-name" name="quote_name" class="form-input" aria-required="true" data-line="lg-q-name-line" />
    ${line("lg-q-name-line")}
  </div>
  <div class="form-group">
    <label class="form-label" for="lg-q-activity">Activity</label>
    <select id="lg-q-activity" name="activity" class="form-select" aria-required="true" data-line="lg-q-activity-line">
      <option value="">Choose an activity&#8230;</option>
      ${activityOptions}
      <option value="__new__">+ Add a new activity&#8230;</option>
    </select>
    <input id="lg-q-activity-new" class="form-input lg-hidden" placeholder="New activity name" aria-label="New activity name" />
    ${line("lg-q-activity-line")}
  </div>
  <div class="form-group">
    <span class="form-label" id="lg-q-verticals-label">Verticals</span>
    <div id="lg-q-verticals" role="group" aria-labelledby="lg-q-verticals-label" data-line="lg-q-verticals-line">${verticals.map((v) => `<button type="button" value="${escapeHtml(v)}" aria-pressed="false">${escapeHtml(v)}</button>`).join("")}</div>
    <div class="lg-new-add">
      <input id="lg-q-verticals-new" class="form-input" placeholder="New vertical" aria-label="New vertical name" />
      <button type="button" id="lg-q-verticals-add" class="btn btn-secondary">+ Add</button>
    </div>
    ${line("lg-q-verticals-line")}
  </div>
</div></form>`;
}

export async function leadgenQuotesNewPage(c: UiContext): Promise<Response> {
  const [activitiesRes, verticalsRes] = await Promise.all([
    apiJson<{ items: string[] }>(c.env, "/api/admin/leadgen/activities?in_use=1"),
    apiJson<{ items: string[] }>(c.env, "/api/admin/leadgen/verticals"),
  ]);
  const activities = activitiesRes.ok ? activitiesRes.body.items : [];
  const verticals = verticalsRes.ok ? verticalsRes.body.items : [];
  const activityOptions = activities.map((a) => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`).join("");
  const verticalOptions = verticals.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
  const builder = useInspectorV2(c);
  const content = builder ? newFunnelContent(activityOptions, verticals) : `${renderLeadgenTabs("quotes")}
<div class="lg-editor-head">
  <a href="/admin/leadgen/quotes" class="btn btn-outline">&#8592; Funnels</a>
  <h2 class="lg-editor-title">New funnel</h2>
</div>
<p id="lg-quote-new-error" class="alert alert-error" hidden role="alert"></p>
<div class="card">
  <form id="lg-quote-new-form" novalidate>
    <div class="lg-scalars">
      <div class="form-group">
        <label class="form-label" for="lg-q-name">Funnel name *</label>
        <input id="lg-q-name" name="quote_name" class="form-input" required aria-required="true" />
      </div>
      <div class="form-group">
        <label class="form-label" for="lg-q-activity">Activity *</label>
        <select id="lg-q-activity" name="activity" class="form-select" required aria-required="true">
          <option value="">Choose an activity&#8230;</option>
          ${activityOptions}
          <option value="__new__">+ Add a new activity&#8230;</option>
        </select>
        <input id="lg-q-activity-new" class="form-input lg-hidden" placeholder="New activity name" aria-label="New activity name" />
      </div>
    </div>
    <div class="form-group">
      <label class="form-label" for="lg-q-verticals">Verticals * (select one or more)</label>
      <select id="lg-q-verticals" name="verticals" class="form-select" multiple size="5" required aria-required="true">${verticalOptions}</select>
      <div class="lg-list-row">
        <input id="lg-q-verticals-new" class="form-input" placeholder="Add a new vertical&#8230;" aria-label="New vertical name" />
        <button type="button" id="lg-q-verticals-add" class="btn btn-sm btn-secondary">+ Add</button>
      </div>
      <span class="form-help">Hold Ctrl/Cmd to select more than one, or type a new one and "+ Add".</span>
    </div>
    <button type="submit" id="lg-quote-new-save" class="btn btn-primary">Create funnel</button>
    <span class="form-help">Every funnel starts with one variant.</span>
  </form>
</div>`;
  return c.html(
    leadgenPageShell({
      builder,
      form: true,
      activePath: "/admin/leadgen/quotes",
      userEmail: branding(c).userEmail,
      conversionsUiEnabled: branding(c).conversionsUiEnabled,
      content,
      styles: LG_QUOTES_STYLES,
      scripts: builder ? NEW_FUNNEL_SCRIPT : QUOTE_NEW_SCRIPT,
    }),
  );
}


const DYN_QUOTE_TAB_ORDER = new Map([["variables", 0], ["popups", 1], ["connectors", 2], ["flow", 3]]);

async function renderDynQuoteTabs(db: D1Database, quoteId: number, inspectorV2: boolean) {
  ensureDynamicRegistered();
  const tabs = [...dynQuoteTabs()].sort((a, b) =>
    (DYN_QUOTE_TAB_ORDER.get(a.key) ?? DYN_QUOTE_TAB_ORDER.size) -
    (DYN_QUOTE_TAB_ORDER.get(b.key) ?? DYN_QUOTE_TAB_ORDER.size));
  const panels = await Promise.all(tabs.map(async tab => {
    const body = await tab.render({ db, quoteId });
    return `\n  <div class="lg-qpanel" data-panel="dyn-${escapeHtml(tab.key)}">${body}</div>`;
  }));
  const tabScripts = tabs.map(tab => {
    if (inspectorV2) return tab.script;
    return tab.classicScript ?? (tab.script && classicPickerScript(tab.script));
  });
  const scripts = Array.from(new Set(tabScripts), script => script ? `\n;\n${script}\n` : "").join("");
  return {
    buttons: tabs.map(tab => `\n  <button type="button" class="lg-qtab" data-tab="dyn-${escapeHtml(tab.key)}">${escapeHtml(tab.label)}</button>`).join(""),
    names: tabs.map(tab => ({ key: `dyn-${tab.key}`, label: tab.label })),
    panels: panels.join(""),
    // The tab scripts fetch their data as they start. Start them when a
    // dynamic tab is first shown (a click, a restored #tab=, or a jump), so
    // opening the editor sends exactly the requests it sent before dynamic
    // tabs existed and the existing tabs load without competing with them.
    scripts: scripts ? `\n;(function () {
  var lgDynTabsStarted = false;
  function lgDynTabsStart() {
    if (lgDynTabsStarted) { return; }
    lgDynTabsStarted = true;${scripts}}
  function lgDynTabShown() { return document.querySelector('.lg-qpanel.active[data-panel^="dyn-"]${inspectorV2 ? ',.lg-qpanel.active[data-panel="ab"]' : ''}') !== null; }
  function lgDynTabsWatch() {
    var lgDynPanels = document.querySelectorAll('.lg-qpanel[data-panel^="dyn-"]${inspectorV2 ? ',.lg-qpanel[data-panel="ab"]' : ''}');
    if (lgDynTabShown() || lgDynPanels.length === 0 || typeof MutationObserver === 'undefined') { lgDynTabsStart(); return; }
    var lgDynObserver = new MutationObserver(function () {
      if (lgDynTabShown()) { lgDynObserver.disconnect(); lgDynTabsStart(); }
    });
    for (var i = 0; i < lgDynPanels.length; i++) { lgDynObserver.observe(lgDynPanels[i], { attributes: true, attributeFilter: ['class'] }); }
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', lgDynTabsWatch); } else { lgDynTabsWatch(); }
}());\n` : "",
  };
}

// The activation GET parses JSON for the editor. Keep the occasional value
// that cannot make a lossless round trip through JSON.parse / JSON.stringify.
async function originalActivationJson(db: D1Database, quoteId: number): Promise<Record<string, string>> {
  const rows = await db.prepare(`SELECT site_id, settings_overrides_json FROM leadgen_site_quotes
    WHERE quote_id = ? AND settings_overrides_json IS NOT NULL`).bind(quoteId).all<{ site_id: string; settings_overrides_json: string }>();
  const original: Record<string, string> = Object.create(null);
  for (const { site_id, settings_overrides_json: raw } of rows.results) {
    try {
      const value: unknown = JSON.parse(raw);
      if (value === null || JSON.stringify(value) !== raw) original[site_id] = raw;
    } catch {
      original[site_id] = raw;
    }
  }
  return original;
}

function publishControls(status: string, activation: ActivationBody | null, originalOverrides: Record<string, string>, builder: boolean): string {
  const preflight = activation?.activation_preflight ?? null;
  const { errors, warnings } = publishChipCounts(preflight);
  const blocked = preflight && (!preflight.ok || errors > 0);
  const count = blocked ? errors : warnings;
  const check = preflight ? (blocked ? "Blocked" : "Ready") +
    (count ? ` · ${count} ${blocked ? "error" : "warning"}${count === 1 ? "" : "s"}` : "") : "Check unavailable";
  const choices = ["Draft", "Active", "Archived"].map(label => {
    const value = label.toLowerCase();
    const pressed = value === status;
    return `<button type="button" class="btn btn-sm ${pressed ? "btn-primary" : "btn-outline"}" data-publish-status="${value}" aria-pressed="${pressed}">${label}</button>`;
  }).join("");
  // The new page asks in the look of its other questions; reviewSiteSave writes the title and the lines.
  const question = builder ? `
  <section id="lg-publish-confirm" class="card" aria-labelledby="lg-publish-confirm-title" hidden>
    <h3 id="lg-publish-confirm-title">Publish this funnel?</h3>
    <ul data-publish-changes></ul>
    <div data-publish-answers>
      <button type="button" class="btn btn-outline" data-publish-cancel>Cancel</button>
      <button type="button" class="btn btn-primary" data-publish-anyway>Publish anyway</button>
    </div>
  </section>` : `
  <section id="lg-publish-confirm" class="card" style="border-color:var(--c-warning)" aria-labelledby="lg-publish-confirm-title" hidden>
    <h3 id="lg-publish-confirm-title">Before publishing this live funnel</h3>
    <ul data-publish-changes></ul>
    <div class="table-actions lg-insp-chips" role="group" aria-label="Then">
      <button type="button" class="btn btn-primary" data-publish-anyway>Publish anyway</button>
      <button type="button" class="btn btn-outline" data-publish-cancel>Cancel</button>
    </div>
  </section>`;
  return `${question}
  <section class="card"><h3>Status</h3>
    <div class="form-group"><span class="form-label">Check</span>
      <div id="lg-publish-check"><output>${check}</output>
        ${builder ? `<button type="button" data-check-toggle aria-expanded="false" aria-controls="lg-preflight-panel">Open check ›</button>
        <div id="lg-preflight-panel" class="studio-check" data-check-list data-preflight-state="${preflightStateAttr(preflight)}" hidden></div>`
      : `<button type="button" class="btn btn-sm btn-outline" data-publish-fix-tab="activation" data-publish-fix-sel="#lg-preflight-panel">Open check ›</button>`}
      </div>
    </div>
    <div class="form-group"><span class="form-label">Funnel status</span>
      <div id="lg-publish-status" class="table-actions lg-insp-chips" role="group" aria-label="Funnel status" data-effective-status="${escapeHtml(status)}" data-original-overrides="${escapeHtml(JSON.stringify(originalOverrides))}">${choices}</div>
    </div>
  </section>`;
}

function builderNavigation(brand: LeadgenBranding): string {
  const link = ({ href, label }: { href: string; label: string }) =>
    `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
  return `<details class="builder-navigation">
    <summary aria-label="Toggle navigation">Navigation</summary>
    <nav aria-label="LeadGen sections">${leadgenDestinations().map(link).join("")}</nav>
    <nav aria-label="Admin sections">${adminDestinations(brand.conversionsUiEnabled).map(link).join("")}
      <a href="/" target="_blank" rel="noopener">View Site</a>
    </nav>
    ${brand.userEmail ? `<span class="builder-crumb">${escapeHtml(brand.userEmail)}</span>` : ""}
  </details>`;
}

// The two preflight renderers predate the editor switch. Keep the original captions in
// their classic markup without changing the verdict or any data sent to the browser.
function classicPreflightChecks(html: string, activation: ActivationBody | null): string {
  for (const block of activation?.activation_preflight?.blocks ?? []) {
    if (block.code !== "offer_ineligible" || !block.fields?.length) continue;
    const fields = block.fields;
    const line = (builder: boolean) => PREFLIGHT_BLOCK_CODE_LABELS[block.code] + ": " +
      fields.map(code => eligibilityReasonLabel(code, builder)).join(", ");
    html = html.replaceAll(escapeHtml(line(true)), () => escapeHtml(line(false)));
  }
  return html;
}

function quoteEditorHtml(
  structure: StructureBody,
  selected: VariantNode,
  designs: Array<{ id: string; label: string }>,
  auctions: AuctionListItem[],
  available: AvailableSection[],
  activation: ActivationBody | null,
  originalOverrides: Record<string, string>,
  frame: FrameGetBody | null,
  theme: ThemeGetBody | null,
  templates: FrameTemplateItem[],
  // §10/S5.1: this used to be `routingData: RoutingBuilderData` (rules/offers/
  // sections/variants/field_pages/page_count) — every field EXCEPT `.fields`
  // fed ONLY the now-deleted renderRoutingRulesPanel (verified 0 other
  // consumers: renderBuilderPanel voided the whole object). `.fields` is the
  // one genuinely-consumed piece (renderTemplatesTabPanel's CTA condition
  // picker), so it is threaded directly under its real shape's name.
  answerFields: readonly QuoteRulesRailAnswerField[],
  // P3b follow-up (§8.2 RIGHT rail) — S3b.2's renderQuoteRulesRail input,
  // assembled by leadgenQuoteEditorPage (the SAME "tab payload" function that
  // already builds answerFields/quoteDataBlob) and threaded to the board.
  railData: QuoteRulesRailData,
  dynamicTabs: Awaited<ReturnType<typeof renderDynQuoteTabs>>,
  brand: LeadgenBranding,
  // FIX 8c: whether POST /api/admin/ai/image is usable — false hides the
  // picker's "Generate with AI" affordance (§8.4).
  aiImageAvailable = false,
  // The Templates panel, funnel settings and dynamic tabs share the same editor.
  inspectorV2: boolean,
  // Fix round 2 (fix1d R-i): the kinds a look is stored for at this funnel's scope; their old controls are hidden.
  lookKinds: readonly string[] = [],
): string {
  const q = structure.quote;
  const sites = previewSiteOptions(activation);
  // Every editor that can issue a site activation gets the confirmation.
  // The builder also exposes lifecycle actions before the first site is added.
  const hasPublishControls = sites.length > 0 || dynamicTabs.buttons !== "";
  const funnelPublicId =
    structure.funnels.find((f) => f.funnel_id === selected.funnel_id)?.public_id ??
    structure.funnels[0]?.public_id ??
    "";
  // Rework M1 replacement semantics — see primaryVariantOf's doc comment.
  const ownFunnel = structure.funnels.find((f) => f.funnel_id === selected.funnel_id) ?? null;
  const selectedIsControl = primaryVariantOf(ownFunnel?.variants ?? [selected])?.public_id === selected.public_id;
  const verticalChips = (Array.isArray(q.verticals_json) ? q.verticals_json : [])
    .map((v) => `<span class="lg-chip">${escapeHtml(v)}</span>`)
    .join("");
  const checklist = buildChecklistHost(q.public_id, selected.auction_id, inspectorV2);

  const title = `<h2 class="lg-editor-title" id="lg-quote-title"${inspectorV2 ? ` title="${escapeHtml(q.quote_name)}"` : ""}>${escapeHtml(q.quote_name)}</h2>`;
  const rename = `<span class="lg-rename-editor lg-hidden" id="lg-quote-rename-editor">
      <input class="form-input" id="lg-quote-rename-input" aria-label="Funnel name" />
      <button type="button" class="btn btn-sm btn-primary" id="lg-quote-rename-save">Save name</button>
      <button type="button" class="btn btn-sm btn-outline" id="lg-quote-rename-cancel">Cancel</button>
    </span>`;
  // The same bar over every tab. Publish only opens Activation, which owns preflight and per-site confirmation;
  // the funnel's name and activity are changed in one place, under Screens, Name.
  const head = inspectorV2 ? `<div class="lg-editor-head">
    <a class="lg-top-back" href="/admin/leadgen/quotes" aria-label="Back to Funnels">‹<span> Funnels</span></a>
    ${title}
    <span class="studio-unsaved" role="status" title="Unsaved changes" hidden>Unsaved changes</span>
    ${statusBadge(q.status)}
    <details class="builder-menu builder-context">
      <summary title="Settings" aria-label="Settings">⋯</summary>
      <div class="builder-pop">
        <b role="heading" aria-level="3" data-quote-settings-title>Settings of ${escapeHtml(q.quote_name)}</b>
        <button type="button" id="lg-quote-rename" data-name-field="name">Rename funnel</button>
        <button type="button" data-name-field="activity">Activity</button>
        <button type="button" data-top-checks>Checks</button>
        ${renderPublishBadge(activation?.activation_preflight ?? null, true)}
        ${builderNavigation(brand)}
        <span class="lg-editor-pubid">Reference id: ${escapeHtml(q.public_id)}</span>
      </div>
    </details>
    <span class="lg-editor-spacer"></span>
    ${checklist.html}
    <button type="button" id="lg-preview-show" class="btn btn-outline" aria-label="Preview" aria-expanded="false" aria-controls="lg-preview">▶<span> Preview</span></button>
    <button type="button" id="lg-publish-goto" class="btn btn-outline" data-goto-tab="activation">Publish</button>
    <button type="button" id="lg-variant-save" class="btn btn-primary">Save</button>
    <section id="lg-preview" aria-label="Funnel preview" hidden>
      <label id="lg-site-chip">Preview in ${renderSiteSelect("lg-site-select", sites)}</label>
      <p role="status" hidden></p>
      <div data-preview-stage></div>
    </section>
  </div>` : `<div class="lg-editor-head">
    <a href="/admin/leadgen/quotes" class="btn btn-outline">&#8592; Funnels</a>
    ${title}
    <button type="button" class="btn btn-sm btn-outline" id="lg-quote-rename" aria-label="Rename this funnel" title="Rename">&#9998;</button>
    ${rename}
    ${statusBadge(q.status)}
    <span class="lg-chip" data-quote-activity>Activity: <strong>${escapeHtml(q.activity)}</strong></span>
    ${verticalChips}
    ${renderPublishBadge(activation?.activation_preflight ?? null, inspectorV2)}
    ${checklist.html}
    <span class="lg-editor-spacer"></span>
    <span class="lg-chip" id="lg-site-chip">Preview site: ${renderSiteSelect("lg-site-select", sites)}</span>
    <button type="button" id="lg-variant-save" class="btn btn-primary">Save</button>
    <button type="button" id="lg-publish-goto" class="btn btn-secondary" data-goto-tab="activation">Publish&#8230;</button>
  </div>
  <details class="lg-advanced"><summary>Advanced</summary>
    <p class="form-help">Reference id: <code class="lg-editor-pubid">${escapeHtml(q.public_id)}</code></p>
  </details>`;

  // Round-4 P4b (operator restructure spec): the standalone "Rules" top tab
  // is REMOVED — routing rules now live INSIDE the Funnel builder tab's
  // right-hand column (renderInspectorColumn -> renderRulesPanel). Four tabs,
  // not five. Round-4 P5b (operator restructure spec): "Templates" (the
  // per-element box-picker panels) and "Themes" (the moved theme editor) are
  // promoted to TOP tabs beside Funnel builder/A/B/Activation/Analytics —
  // inserted right after Funnel builder. The canvas toolbar's "Theme" quick-
  // access button JUMPS to the Themes tab (deliverable 1's explicit
  // instruction). §10/S5.1: the OLD canvas-embedded 6-arrangement template
  // picker (renderTemplatePicker, ONCE kept here as a "reported, deliberate
  // deviation" to avoid a canvas-visibility regression) is REMOVED —
  // confirmed zero real callers anywhere; the board's own §8.2 M5 per-
  // funnel-column template picker is the current, live mechanism (quotes-
  // tabs/funnel.ts's `data-template-picker` pickchip).
  const subtabs = inspectorV2 ? quoteTabs(dynamicTabs.names) : `<nav class="lg-qtabs" aria-label="Funnel editor tabs">
  <button type="button" class="lg-qtab active" data-tab="builder">Funnel builder</button>
  <button type="button" class="lg-qtab" data-tab="templates">Templates</button>
  <button type="button" class="lg-qtab" data-tab="themes">Themes</button>
  <button type="button" class="lg-qtab" data-tab="ab">A/B</button>
  <button type="button" class="lg-qtab" data-tab="activation">Activation</button>
  <button type="button" class="lg-qtab" data-tab="analytics">Analytics</button>${dynamicTabs.buttons}
</nav>`;

  const content = `${inspectorV2 ? "" : renderLeadgenTabs("quotes")}
<div id="lg-quote-editor" data-quote-id="${q.id}" data-quote-public-id="${escapeHtml(q.public_id)}" data-variant-public-id="${escapeHtml(selected.public_id)}" data-variant-funnel-id="${escapeHtml(selected.funnel_id)}" data-variant-funnel-variant-id="${escapeHtml(selected.funnel_variant_id)}" data-funnel-public-id="${escapeHtml(funnelPublicId)}">
  ${head}
  <p id="lg-quote-error" class="alert alert-error" hidden role="alert"></p>
  <p id="lg-quote-ok" class="alert alert-success" hidden role="status"></p>
  ${subtabs}
  ${renderBuilderPanel(structure, selected, designs, auctions, available, templates, sites, railData, inspectorV2)}
  ${renderTemplatesTabPanel(selectedIsControl, answerFields, inspectorV2, inspectorV2 ? renderScreenHost(
    // FULL-FN (ruling C-27): the build path is the funnel editor's own screen (its checklist is this editor's top bar).
    // FULL-FO (C-28): Funnel connections and Test links share this host; it moves to their tabs when they open.
    { sectionPublicId: null, quoteId: q.id, live: q.status === "active", ...(lookKinds.length > 0 && { storedLookKinds: lookKinds }) }, [...THEME_SCREEN_ENTRIES, "scr-build-path", ...QUOTE_OFFER_SCREEN_ENTRIES],
    // The page elements are set in Layout alone; their groups lead there.
    { layoutGroups: LAYOUT_GROUPS, panels: [...THEME_SCREEN_ENTRIES.filter(id => id === "theme-progress" || !LAYOUT_GROUPS[id]), "scr-build-path", ...QUOTE_OFFER_SCREEN_ENTRIES] },
  ) : "")}
  ${renderThemesTabPanel(selectedIsControl, sites, inspectorV2)}
  ${renderAbPanel(structure, selected, inspectorV2)}
  ${renderActivationPanel(activation, hasPublishControls ? publishControls(q.status, activation, originalOverrides, inspectorV2) : "", inspectorV2)}${inspectorV2 ? "" : renderSiteBranding(activation)}
  ${renderAnalyticsPanel()}${dynamicTabs.panels}
  ${renderMediaPickerModal(aiImageAvailable)}
  <script type="application/json" id="lg-quote-data">${quoteDataBlob(structure, selected, funnelPublicId, frame, theme, templates, sites, activation, inspectorV2)}</script>
</div>`;

  const page = {
    builder: inspectorV2,
    activePath: "/admin/leadgen/quotes",
    userEmail: brand.userEmail,
    conversionsUiEnabled: brand.conversionsUiEnabled,
    content: inspectorV2 ? content : classicPreflightChecks(content, activation),
    styles: LG_QUOTES_STYLES,
    // P3b follow-up: QUOTE_RULES_SCRIPT (§8.2 RIGHT rail island) added.
    // RULES_BUILDER_SCRIPT stays — renderQuoteRulesRail's own doc comment
    // documents it as a REQUIRED shared dependency (its Conditions section
    // mounts window.lgRulesBuilder). §10/S5.1: ROUTING_RULES_SCRIPT/
    // renderRoutingRulesPanel (the OLD per-variant rules panel this phase
    // removed from render — renderInspectorColumn/renderRulesPanel, deleted
    // with the board rewrite) were CONFIRMED unreachable dead code bound to
    // absent DOM (0 real call sites anywhere) and DELETED entirely, including
    // this concatenation.
    scripts: withFrameDefaultOn(inspectorV2 ? (hasPublishControls ? PUBLISH_EDITOR_SCRIPT_V2 : QUOTE_EDITOR_SCRIPT_V2)
      : (hasPublishControls ? PUBLISH_EDITOR_SCRIPT : QUOTE_EDITOR_SCRIPT)
        .replace(JSON.stringify(LEADGEN_ELIGIBILITY_REASON_LABELS), JSON.stringify(CLASSIC_ELIGIBILITY_REASON_LABELS))) + RULES_BUILDER_SCRIPT + (inspectorV2 ? SCREENS_RULES_SCRIPT : QUOTE_RULES_SCRIPT) + SITE_BRANDING_SCRIPT + dynamicTabs.scripts + checklist.script
      // A funnel whose theme is only a saved-theme assignment edits that saved theme; else its own inline theme.
      + (inspectorV2 ? "\n;\n" + progressPanelMarkupScript(headerCounterRows()) + "\n;\n" + themeScreenClientScript(savedThemeOnly(theme?.theme) ? "theme" : "funnel-theme")
        + "\n;\n" + QUOTE_SETTINGS_TITLE_SCRIPT + "\n;\n" + QUOTE_TABS_SCRIPT + "\n;\n" + PICK_SCRIPT + "\n;\n" + studioRecordsScript() + "\n;\n" + PROGRESS_PANEL_SCRIPT + "\n;\n" + QUOTE_OFFER_SCREENS_SCRIPT + "\n;\n" + screenHostScript(false) + "\n;\n" + flowEditorScript : ""),
  };
  return inspectorV2 ? leadgenStandalonePageShell({ ...page, editor: "quote" }) : leadgenPageShell(page);
}


// Same rule as the inspector's saved-theme provider (studio-records.ts savedThemeUrl).
function savedThemeOnly(theme: Record<string, unknown> | null | undefined): boolean {
  return !!theme && typeof theme.theme_id === "string" && theme.theme_id.trim() !== "" && Object.keys(theme).length === 1;
}

function quoteNotFoundPage(brand: LeadgenBranding, builder: boolean): string {
  const content = `${renderLeadgenTabs("quotes")}
<div class="card"><div class="empty-state">
  <p>Funnel not found.</p>
  <a href="/admin/leadgen/quotes" class="btn btn-primary">Back to Funnels</a>
</div></div>`;
  return leadgenPageShell({
    builder,
    activePath: "/admin/leadgen/quotes",
    userEmail: brand.userEmail,
    conversionsUiEnabled: brand.conversionsUiEnabled,
    content,
    styles: LG_QUOTES_STYLES,
  });
}


// TEMPORARY PRODUCTION DIAGNOSTICS (kept for one more cycle so the SAME log
// line proves whether the overlap actually helped — local timing cannot show it:
// local D1 is in-process, ~0.2 ms a hop, so this page renders in 15 ms here and
// took 8.5-8.9 s in production). Remove once the numbers are confirmed.
let ISOLATE_WARM = false;

export async function leadgenQuoteEditorPage(c: UiContext): Promise<Response> {
  // This page renders by fanning out to nine internal API sub-requests that all
  // share this request's `env` and each re-resolve the same rows — measured 57
  // D1 round trips per render, the same statements 4-8x over, which in
  // production is 8.5-8.9 s of pure waiting. Give THIS request (and therefore
  // its sub-requests) a read cache, on a SHALLOW COPY of env so nothing leaks
  // between requests. See request-read-cache.ts for the write-invalidation,
  // cloning and batch-unwrapping rules.
  const baseEnv = c.env as unknown as { DB?: D1Database };
  if (baseEnv.DB !== undefined) {
    (c as unknown as { env: unknown }).env = { ...c.env, DB: withRequestReadCache(baseEnv.DB) };
  }
  const t0 = Date.now();
  const wasCold = !ISOLATE_WARM;
  ISOLATE_WARM = true;
  const marks: string[] = [];
  const timed = async <T>(label: string, run: () => Promise<T>): Promise<T> => {
    const s = Date.now();
    const out = await run();
    marks.push(`${label}=${Date.now() - s}`);
    return out;
  };
  const idParam = c.req.param("id") ?? "";
  const encodedIdParam = encodeURIComponent(idParam);

  // The page's reads are grouped by what they actually DEPEND ON, not by where
  // they happen to be needed. They used to be eight sequential `await`s, then
  // one big parallel group that still sat behind structure and variantPages —
  // three sequential waves whose measured cost added up exactly:
  //     structure 617 + variantPages 299 + slowest-of-eight 515 = 1,431 ms
  // (production, the owner's real quote). Every wave boundary is ~100 ms x the
  // D1 round-trip depth behind it, so the fix is to have fewer boundaries.
  //
  // WAVE A — issued NOW, alongside structure, because none of these need it:
  // auctions / frame-templates / offers are quote-independent lists, and
  // routing-rules keys off the SAME dual id (numeric or public) already in the
  // URL — listQuoteRoutingRulesHandler resolves it through resolveQuoteRow
  // exactly as the structure call does. apiJson never rejects (it returns
  // {ok:false} on any non-200), so the early 404 returns below cannot leave an
  // orphaned rejection behind.
  const auctionsP = timed("auctions", () =>
    apiJsonAll<AuctionListItem>(c.env, `/api/admin/leadgen/auctions`),
  );
  const templatesP = timed("templates", () =>
    apiJson<{ items: FrameTemplateItem[] }>(c.env, "/api/admin/leadgen/frame-templates"),
  );
  const offersP = timed("offers", () =>
    apiJsonAll<OfferListItem>(c.env, "/api/admin/leadgen/offers"),
  );
  // P3b follow-up (§8.2 RIGHT rail) — the quote's routing rules, for
  // QuoteRulesRailData (S3b.2's renderQuoteRulesRail input, assembled below).
  const routingRulesP = timed("routingRules", () =>
    apiJson<{ items: QuoteRulesRailRuleWire[] }>(c.env, `/api/admin/leadgen/quotes/${encodedIdParam}/routing-rules`),
  );

  const structureRes = await timed("structure", () =>
    apiJson<StructureBody>(c.env, `/api/admin/leadgen/quotes/${encodedIdParam}/structure`),
  );
  if (!structureRes.ok) return c.html(quoteNotFoundPage(branding(c), useInspectorV2(c)), 404);
  const structure = structureRes.body;

  const wanted = c.req.query("variant")?.trim() ?? "";
  const selected = findSelectedVariant(structure, wanted);
  if (selected === null) return c.html(quoteNotFoundPage(branding(c), useInspectorV2(c)), 404);

  const activity = structure.quote.activity;
  const encodedQuote = encodeURIComponent(structure.quote.public_id);

  // --- v2.5 §4.1 studio state (same in-process API the browser XHRs hit) ----
  const funnelPublicId =
    structure.funnels.find((f) => f.funnel_id === selected.funnel_id)?.public_id ??
    structure.funnels[0]?.public_id ??
    "";
  const encodedFunnel = encodeURIComponent(funnelPublicId);

  // WAVE B — everything that genuinely needed the structure first: the selected
  // variant's page tree, and the four reads keyed by this quote's activity, this
  // variant, or this funnel. variantPages was its own wave purely because it was
  // awaited on its own line; it belongs here beside the others.
  //
  // Nothing about the RESULTS changes: same reads, same values, same order of
  // use below; the rendered page is byte-identical (verified by normalising the
  // per-render nonce and diffing the whole document).
  //
  // NOT done here, deliberately: a per-request D1 read cache to also DEDUPE the
  // rows these reads have in common. It was built, measured (58 -> 41 round
  // trips, byte-identical page) and then REMOVED, because wrapping the D1
  // binding in a Proxy broke `db.batch()` on the save path with
  // "batch is not a function" — the native binding does not tolerate a facade.
  // Deduping belongs in the loaders themselves, not around the binding.
  const inspectorV2 = useInspectorV2(c);
  const [variantPages, sectionsRes, activationRes, frameRes, themeRes, dynamicTabs, originalOverrides] = await Promise.all([
    // Round-4 P3b: the FULL page/slot tree for the SELECTED variant (the one the
    // structure panel renders). loadVariantPages is the canonical loader — real
    // pages when the variant has any, else its own synthetic
    // one-fixed-slot-per-section wrap (so a pre-page-model or freshly section-
    // saved variant still renders as ordered single-section pages that round-
    // trip byte-identically). See buildPageNodes.
    timed("variantPages", () => loadVariantPages(c.env.DB, selected.id)),
    timed("sections", () => apiJsonAll<AvailableSection>(c.env, `/api/admin/leadgen/sections?activity=${encodeURIComponent(activity)}&status=active`)),
    timed("activation", () => apiJson<ActivationBody>(c.env, `/api/admin/leadgen/quotes/${encodedQuote}/activation?preflight=stored&variant=${encodeURIComponent(selected.public_id)}`)),
    timed("frame", () => apiJson<FrameGetBody>(c.env, `/api/admin/leadgen/funnels/${encodedFunnel}/frame`)),
    timed("theme", () => apiJson<ThemeGetBody>(c.env, `/api/admin/leadgen/funnels/${encodedFunnel}/theme`)),
    renderDynQuoteTabs(c.env.DB, structure.quote.id, inspectorV2),
    originalActivationJson(c.env.DB, structure.quote.id),
  ]);
  selected.pages = buildPageNodes(variantPages);
  const [auctionsRes, templatesRes, offersRes, routingRulesRes] = await Promise.all([
    auctionsP,
    templatesP,
    offersP,
    routingRulesP,
  ]);

  // B3 rules-builder data: this variant's rules + the internal fields of the
  // activity's Sections (from their content_json components) + Offers.
  // Owner-reported trap (2026-08-09): the library offered sections this quote
  // can NEVER use, and clicking one wedged the builder. The list is fetched by
  // ACTIVITY, but a save is validated against activity AND vertical, so in an
  // "Insurance" quote whose vertical is Car, every Home-vertical section was
  // offered and then refused by PUT /variants/:id with "'X' is in the home
  // Vertical, but this quote's Verticals only include car". Worse, the board
  // keeps the rejected section in its unsaved model, so EVERY later save —
  // including "+ Add page" — resent it and failed the same way, until a reload.
  // Offer only what the save will accept. Fail OPEN: a quote with no verticals
  // recorded keeps the whole activity list rather than showing an empty library.
  const available = quoteAvailableSections(structure, sectionsRes.ok ? sectionsRes.body.items : []);
  const fields = quoteRailAnswerFields(available);
  // §10/S5.1: `fields` (QuoteRulesRailAnswerField[]) is threaded directly —
  // it used to ride inside a `RoutingBuilderData` wrapper object whose OTHER
  // six fields (rules/offers/sections/variants/field_pages/page_count) fed
  // ONLY the now-deleted renderRoutingRulesPanel (verified: renderBuilderPanel
  // voided the whole object; nothing else ever read them). The route_funnel_
  // variant same-funnel-anti-leak comment that used to live here described the
  // deleted panel's OWN variant-target picker — no longer applicable.
  const answerFields: QuoteRulesRailAnswerField[] = fields;

  // P3b follow-up (§8.2 RIGHT rail) — QuoteRulesRailData, the SAME "tab
  // payload assembly" point answerFields/quoteDataBlob already build from
  // (structure/available/offersRes all already loaded above; the ONLY new
  // fetch is the quote's routing rules). FULL-FM: assembled by
  // quoteRulesRailData (below), which the Studio's rail fragment shares.
  const railData = await quoteRulesRailData(
    c.env.DB, structure, available,
    routingRulesRes.ok ? routingRulesRes.body.items : [],
    offersRes.ok ? offersRes.body.items : [], inspectorV2,
  );
  if (!routingRulesRes.ok) railData.rules_unread = true;

  const lookKinds = inspectorV2 ? await storedLookKinds(c.env.DB, c.env.CACHE, { funnelPublicId }).catch(() => []) : [];
  const renderStart = Date.now();
  const html = quoteEditorHtml(
      structure,
      selected,
      listFunnelDesignOptions(),
      auctionsRes.ok ? auctionsRes.body.items : [],
      available,
      activationRes.ok ? activationRes.body : null,
      originalOverrides,
      frameRes.ok ? frameRes.body : null,
      themeRes.ok ? themeRes.body : null,
      templatesRes.ok ? templatesRes.body.items : [],
      answerFields,
      railData,
      dynamicTabs,
      branding(c),
      typeof c.env.OPENAI_API_KEY === "string" && c.env.OPENAI_API_KEY !== "",
      inspectorV2,
      lookKinds,
  );
  marks.push(`render=${Date.now() - renderStart}`);
  console.log(`[EDITORPERF] cold=${wasCold} total=${Date.now() - t0} ${marks.join(" ")} bytes=${html.length}`);
  return c.html(html);
}


// ---------------------------------------------------------------------------
// P3b follow-up (§8.2 RIGHT rail) — assembling S3b.2's QuoteRulesRailData.
// ---------------------------------------------------------------------------

// Owner-reported trap (2026-08-09): the library offered sections this quote
// can NEVER use, and clicking one wedged the builder. The list is fetched by
// ACTIVITY, but a save is validated against activity AND vertical, so in an
// "Insurance" quote whose vertical is Car, every Home-vertical section was
// offered and then refused by PUT /variants/:id with "'X' is in the home
// Vertical, but this quote's Verticals only include car". Worse, the board
// keeps the rejected section in its unsaved model, so EVERY later save —
// including "+ Add page" — resent it and failed the same way, until a reload.
// Offer only what the save will accept. Fail OPEN: a quote with no verticals
// recorded keeps the whole activity list rather than showing an empty library.
function quoteAvailableSections(structure: StructureBody, availableAll: AvailableSection[]): AvailableSection[] {
  const quoteVerticals = new Set(
    (structure.quote.verticals_json ?? []).filter((v): v is string => typeof v === "string" && v !== ""),
  );
  return quoteVerticals.size === 0
    ? availableAll
    : availableAll.filter((s) => typeof s.vertical !== "string" || s.vertical === "" || quoteVerticals.has(s.vertical));
}

// The rules rail's data (S3b.2's renderQuoteRulesRail input) from the quote's
// structure, its usable sections, its routing rules and the offers. Shared by
// the quote editor and (FULL-FM) the Studio's rail fragment below.
async function quoteRulesRailData(
  db: D1Database,
  structure: StructureBody,
  available: AvailableSection[],
  quoteRoutingRules: QuoteRulesRailRuleWire[],
  offers: OfferListItem[],
  screens = false,
): Promise<QuoteRulesRailData> {
  const fields = quoteRailAnswerFields(available);
  const sectionFieldsMap = sectionFieldsByPublicId(available);
  const sharedFieldSet = new Set<string>();
  for (const s of structure.shared_page?.sections ?? []) {
    for (const f of sectionFieldsMap.get(s.section_public_id) ?? []) sharedFieldSet.add(f);
  }
  const liveOffers = await readLiveOffersByFunnel(db, structure.quote.id);
  const railFunnels: QuoteRulesRailFunnel[] = structure.funnels
    .slice()
    .sort((a, b) => (a.display_order ?? a.id) - (b.display_order ?? b.id))
    .map((f) => ({
      id: f.id,
      public_id: f.public_id,
      name: f.funnel_name,
      is_default: structure.quote.default_funnel_id !== null && structure.quote.default_funnel_id !== undefined && f.id === structure.quote.default_funnel_id,
      pages: funnelPageFieldSets(f.active_variant_pages, sectionFieldsMap),
      ...(liveOffers !== null
        ? { live_offer_ids: liveOffers.get(f.id)?.live ?? [], partly_live_offer_ids: liveOffers.get(f.id)?.partly ?? [] }
        : {}),
    }));
  return {
    quote_public_id: structure.quote.public_id,
    rules: quoteRoutingRules.map((r) => ({
      ...(screens ? { etag: r.etag } : {}),
      public_id: r.public_id,
      rule_name: r.rule_name,
      priority: r.priority,
      status: r.status === "disabled" ? "disabled" : "active",
      match_mode: r.match_mode,
      conditions_json: r.conditions_json,
      target_funnel_id: r.target_funnel_id,
      feed_name: r.feed_name,
      value_multiplier: r.value_multiplier,
      redirect_pct: r.redirect_pct,
      target_offer_id: r.target_offer_id,
      redirect_url: r.redirect_url,
      redirect_url_allowlisted: r.redirect_url_allowlisted,
      force_offer_id: r.force_offer_id ?? null,
    })),
    funnels: railFunnels,
    default_funnel_id: structure.quote.default_funnel_id ?? null,
    shared_page_fields: Array.from(sharedFieldSet),
    answer_fields: fields,
    offers: offers.map((o) => ({
      id: o.id,
      name: o.offer_name,
      ...(typeof o.status === "string" ? { status: o.status } : {}),
      ...(typeof o.has_own_click_url === "boolean" ? { has_own_click_url: o.has_own_click_url } : {}),
      // 0068: a send-only Offer is never a Redirect target (offerRowToApi send_only).
      ...((o as { send_only?: unknown }).send_only === true ? { send_only: true } : {}),
    })),
    feed_values: Array.from(new Set(quoteRoutingRules.map((r) => r.feed_name).filter((v): v is string => typeof v === "string" && v !== ""))).sort(),
  };
}

// FULL-FM (fn-routing in the Studio): the quote's routing-rules rail as an HTML
// fragment — the SAME renderQuoteRulesRail(quoteRulesRailData(...)) the quote
// editor draws in its right rail, so the Studio's "Who sees which funnel"
// screen shows and edits every rule through the rail's own island
// (QUOTE_RULES_SCRIPT: GET/POST /quotes/:id/routing-rules, PATCH/DELETE +
// duplicate /routing-rules/:rule_id). Reads only.
export async function leadgenQuoteRoutingRailFragment(c: UiContext): Promise<Response> {
  const encodedIdParam = encodeURIComponent(c.req.param("id") ?? "");
  const [structureRes, offersRes, routingRulesRes] = await Promise.all([
    apiJson<StructureBody>(c.env, `/api/admin/leadgen/quotes/${encodedIdParam}/structure`),
    apiJsonAll<OfferListItem>(c.env, "/api/admin/leadgen/offers"),
    apiJson<{ items: QuoteRulesRailRuleWire[] }>(c.env, `/api/admin/leadgen/quotes/${encodedIdParam}/routing-rules`),
  ]);
  if (!structureRes.ok) return c.text("This funnel could not be found.", 404);
  const structure = structureRes.body;
  const sectionsRes = await apiJsonAll<AvailableSection>(
    c.env, `/api/admin/leadgen/sections?activity=${encodeURIComponent(structure.quote.activity)}&status=active`,
  );
  const railData = await quoteRulesRailData(
    c.env.DB, structure, quoteAvailableSections(structure, sectionsRes.ok ? sectionsRes.body.items : []),
    routingRulesRes.ok ? routingRulesRes.body.items : [],
    offersRes.ok ? offersRes.body.items : [],
  );
  c.header("Cache-Control", "no-store");
  const builder = useInspectorV2(c);
  const rail = renderQuoteRulesRail(railData, builder);
  return c.html(builder ? builderContent(rail) : rail);
}

// FULL-FM: the §21.4 condition builder (window.lgRulesBuilder) the rail's rule
// window mounts for its Conditions. The quote editor inlines it; the Studio
// loads it only when its routing screen opens (it is not on the Studio page).
export function leadgenRulesBuilderScript(c: UiContext): Response {
  c.header("Content-Type", "application/javascript; charset=utf-8");
  c.header("Cache-Control", "no-store");
  return c.body(RULES_BUILDER_SCRIPT);
}

// The wire shape /quotes/:id/routing-rules returns (quoteRoutingRuleRowToApi,
// quotes-handlers.ts): every LeadgenQuoteRoutingRuleRow column rides the
// `...row` spread verbatim except conditions_json (parsed) and
// redirect_url_allowlisted (boolean) — status stays the raw DB string (the
// CHECK-constrained 'active'|'disabled'), narrowed below the SAME defensive way.
interface QuoteRulesRailRuleWire {
  etag: string;
  public_id: string;
  rule_name: string;
  priority: number;
  status: string;
  match_mode: string | null;
  conditions_json: unknown;
  target_funnel_id: number | null;
  feed_name: string | null;
  value_multiplier: number | null;
  redirect_pct: number | null;
  target_offer_id: number | null;
  redirect_url: string | null;
  redirect_url_allowlisted: boolean;
  force_offer_id?: number | null;
}

// 0061 — per funnel of this quote, which offers are LIVE participants of its
// auction for the visitors that funnel actually serves: an active variant →
// its active auction → enabled participating rows of active offers (the same
// filters loadAuctionBundle + serve-auction apply). The SERVED versions follow
// resolver.ts assignVariantForFunnel: with a RUNNING A/B test, its arms (the
// active variants with a traffic share); with none, only the version with
// the largest share (oldest first on ties).
// `live` = live for every served version, `partly` = for some only (a served
// version with no live auction counts as "not live" for its visitors). Feeds
// the rules rail's "Present only this offer" warning. null on a read error,
// which turns the warning off rather than raising a false alarm.
interface FunnelLiveOffers {
  live: number[];
  partly: number[];
}
async function readLiveOffersByFunnel(db: D1Database, quoteId: number): Promise<Map<number, FunnelLiveOffers> | null> {
  try {
    const variants = await db
      .prepare(
        `SELECT f.id AS funnel_id, v.id AS variant_id, v.variant_label AS variant_label,
                v.traffic_allocation_bp AS traffic_allocation_bp,
                EXISTS (SELECT 1 FROM leadgen_funnel_ab_tests t WHERE t.funnel_id = f.id AND t.status = 'running') AS ab_running
           FROM leadgen_funnels f
           JOIN leadgen_funnel_variants v ON v.funnel_id = f.id AND v.status = 'active'
          WHERE f.quote_id = ?
          ORDER BY f.id, CASE WHEN ab_running THEN 0 ELSE v.traffic_allocation_bp END DESC,
                   CASE WHEN ab_running THEN v.variant_label END, v.id`,
      )
      .bind(quoteId)
      .all<{ funnel_id: number; variant_id: number; variant_label: string; traffic_allocation_bp: number | null; ab_running: number }>();
    const pairs = await db
      .prepare(
        `SELECT DISTINCT v.id AS variant_id, ao.offer_id AS offer_id
           FROM leadgen_funnels f
           JOIN leadgen_funnel_variants v ON v.funnel_id = f.id AND v.status = 'active'
           JOIN leadgen_auctions a ON a.id = v.auction_id AND a.status = 'active'
           JOIN leadgen_auction_offers ao ON ao.auction_id = a.id AND ao.enabled = 1
           JOIN leadgen_offers o ON o.id = ao.offer_id AND o.status = 'active'
          WHERE f.quote_id = ?`,
      )
      .bind(quoteId)
      .all<{ variant_id: number; offer_id: number }>();
    const offersByVariant = new Map<number, Set<number>>();
    for (const p of pairs.results ?? []) {
      const set = offersByVariant.get(p.variant_id) ?? new Set<number>();
      set.add(p.offer_id);
      offersByVariant.set(p.variant_id, set);
    }
    const servedByFunnel = new Map<number, number[]>();
    for (const v of variants.results ?? []) {
      const served = servedByFunnel.get(v.funnel_id);
      if (v.ab_running === 1) {
        // a running test's arms: every active variant with a traffic share
        if ((v.traffic_allocation_bp ?? 0) > 0) servedByFunnel.set(v.funnel_id, [...(served ?? []), v.variant_id]);
        else if (served === undefined) servedByFunnel.set(v.funnel_id, []);
      } else if (served === undefined) {
        // no running test: only the largest share, oldest first
        servedByFunnel.set(v.funnel_id, [v.variant_id]);
      }
    }
    const out = new Map<number, FunnelLiveOffers>();
    for (const [funnelId, variantIds] of servedByFunnel) {
      const counts = new Map<number, number>();
      for (const vid of variantIds) for (const oid of offersByVariant.get(vid) ?? []) counts.set(oid, (counts.get(oid) ?? 0) + 1);
      const live: number[] = [];
      const partly: number[] = [];
      for (const [oid, n] of counts) (n === variantIds.length ? live : partly).push(oid);
      out.set(funnelId, { live, partly });
    }
    return out;
  } catch {
    return null;
  }
}

// R2 P1 §① — a QuestionGrid node has no internal_field of its own; each of
// its N children answers its OWN field (owner A.1 #1: "Each one of this
// questions is answering another field"). Both raw content_json walks below
// (the rules-rail answer-field picker + the per-section field map) must see
// those child fields, not just the top-level node's own. One level only — a
// grid child is schema-restricted to a leaf question type, never a nested
// grid, so this never needs to recurse further.
// R2 P1 FIX-FIRST (MINOR 1) — each field WITH the question's own authored words.
// The rules rail renders `answer_fields[].label` verbatim into the rule-card
// sentence (ui-rules-builder qrFieldLabel → qrConditionChips), so a label built
// out of storage ids made the card read "rvw_credit_rvw7q3 is excellent_rvw7q3"
// — raw ids in an operator sentence (§12.4 "raw storage keys never surface").
// `props.label` is the question's OWN words (the same source the studio's grid
// rows and dependency sentences read); a question that has none falls back to
// its field id, so the rail is never blank (T1: DELIBERATE — see the fallback
// itself, in quoteRailAnswerFields).
// R2 P7 (register ADJ-N8) — the OTHER half of the same sentence. MINOR-1 fixed
// the FIELD side; the VALUE side kept printing the stored choice slug, so the
// card read "… is excellent_rvw7q3" — literally the jargon owner A.1 #11C
// named. The rail now carries each choice question's authored value→label map
// (`node.choices`, §13.1, plus the §6.5 "Other" group's own choices, which are
// equally selectable answers), and every sentence surface resolves through it.
interface SectionFieldEntry {
  internal_field: string;
  label: string | null;
  choices: RulesBuilderFieldChoice[];
  // OWNER 2026-10-01 (rules: "Answer from the funnel question"): each choice
  // with the value a rule must STORE to match it — the choice value run
  // through the same answer normalizer the auction uses (75000 stays a number,
  // a yes/no stays a boolean). Own-question fields only; [] for derived ones.
  stored_choices?: Array<{ label: string; stored: string | number | boolean }>;
  answer_type?: string | null;
  // PM follow-up (rules builder): the words a label-less question is asked
  // with — the section's last Question headline above it — and the
  // question's component type, so two such questions can be told apart.
  headline?: string | null;
  component_type?: string | null;
}
function questionLabelOf(node: unknown): string | null {
  if (node === null || typeof node !== "object") return null;
  const props = (node as { props?: unknown }).props;
  if (props === null || typeof props !== "object") return null;
  const label = (props as { label?: unknown }).label;
  return typeof label === "string" && label.trim() !== "" ? label.trim() : null;
}
function pushChoices(raw: unknown, into: RulesBuilderFieldChoice[], seen: Set<string>): void {
  if (!Array.isArray(raw)) return;
  for (const c of raw) {
    if (c === null || typeof c !== "object") continue;
    const v = (c as { value?: unknown }).value;
    if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") continue;
    const label = (c as { label?: unknown }).label;
    if (typeof label !== "string" || label.trim() === "") continue;
    const key = String(v);
    if (seen.has(key)) continue;
    seen.add(key);
    into.push({ value: key, label: label.trim() });
  }
}
// The value a rule stores for each authored choice (see SectionFieldEntry).
function questionStoredChoicesOf(node: unknown): Array<{ label: string; stored: string | number | boolean }> {
  if (node === null || typeof node !== "object") return [];
  // A Yes / No question has no choices array: its two answers are the
  // authored yesLabel / noLabel ("I own" / "I rent") and record true / false.
  if ((node as { type?: unknown }).type === "TwoButtonYesNo") {
    const props = (node as { props?: unknown }).props;
    const p = props !== null && typeof props === "object" ? (props as Record<string, unknown>) : {};
    const word = (v: unknown, fallback: string): string => (typeof v === "string" && v.trim() !== "" ? v.trim() : fallback);
    return [{ label: word(p["yesLabel"], "Yes"), stored: true }, { label: word(p["noLabel"], "No"), stored: false }];
  }
  const answerType = (node as { answer_type?: unknown }).answer_type;
  const lists: unknown[] = [(node as { choices?: unknown }).choices];
  const props = (node as { props?: unknown }).props;
  if (props !== null && typeof props === "object") {
    const other = (props as { other?: unknown }).other;
    if (other !== null && typeof other === "object") lists.push((other as { choices?: unknown }).choices);
  }
  const out: Array<{ label: string; stored: string | number | boolean }> = [];
  const seen = new Set<string>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const c of list) {
      if (c === null || typeof c !== "object") continue;
      const v = (c as { value?: unknown }).value;
      if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") continue;
      const label = (c as { label?: unknown }).label;
      if (typeof label !== "string" || label.trim() === "" || seen.has(String(v))) continue;
      seen.add(String(v));
      const normalized =
        typeof answerType === "string" ? normalizeAnswerValue(v, answerType as LeadgenAnswerType) : v;
      const stored = typeof normalized === "string" || typeof normalized === "number" || typeof normalized === "boolean" ? normalized : v;
      out.push({ label: label.trim(), stored });
    }
  }
  return out;
}

// OWNER 2026-10-01: one section's answer fields for the rules builders
// (rule-fields.ts) — the SAME walk the quote rules rail uses.
export function ruleFieldEntriesOfContent(content: unknown): SectionFieldEntry[] {
  const components =
    content !== null && typeof content === "object" && Array.isArray((content as { components?: unknown }).components)
      ? ((content as { components: unknown[] }).components)
      : [];
  return sectionAnswerFieldEntries(components);
}

function questionChoicesOf(node: unknown): RulesBuilderFieldChoice[] {
  if (node === null || typeof node !== "object") return [];
  const out: RulesBuilderFieldChoice[] = [];
  const seen = new Set<string>();
  pushChoices((node as { choices?: unknown }).choices, out, seen);
  const props = (node as { props?: unknown }).props;
  if (props !== null && typeof props === "object") {
    const other = (props as { other?: unknown }).other;
    if (other !== null && typeof other === "object") {
      pushChoices((other as { choices?: unknown }).choices, out, seen);
    }
  }
  return out;
}
// R2 P8-6 FIX-FIRST T1 — the ROLE's word, never the key's.
//
// S1 built this suffix by TEXT ARITHMETIC on the derived key (strip a leading
// `{own}_`, humanize what is left). That is only ever right by coincidence: the
// key a derivation produces is not required to be `{own}_{role}`, and when it
// is not, the whole raw storage id became the operator's word — exactly the
// §12.4 leak the S1 label work existed to close. MEASURED before this fix
// (npx tsx over quoteRailAnswerFields, api/):
//   NameFieldsGroup props.fields ["p8n_mg_first","p8n_mg_last"]
//     → "Your name — P8n mg first" / "— P8n mg last"   (whole key, humanized)
//   Address internal_field "addr" + props.maps.fills.zip "p8n_mg_postal"
//     (authorable from the real Studio Maps tab, ui-section-studio.ts:3202-3211)
//     → "Where do you live? — P8n mg postal"
//   Address internal_field "p8n_mg" + the same fill → "— Postal"
// and the Studio names those same three keys "Name — First", "Name — Last",
// "Address — ZIP" (ui-section-studio.ts:5596-5615), so the rail and the Studio
// disagreed about one field.
//
// The role is NOT re-derived here from key shape: it is recovered by asking the
// SAME canonical derivation that minted the key which role it belongs to.
// leadgenAddressAnswerFields IS renderAddressAutocompleteQuestion's own
// resolution (props.maps.fills.<slot> override, the P8-5 H1 sibling-collision
// decline, `{base}_{slot}` otherwise), so probing it ONE role at a time — the
// same node, the same base, the same fills, the same foreignAnswerKeys, a
// single-entry fields[] — returns exactly the name that role's box carries in
// the real render. NameFieldsGroup parts are props.fields[0]/[1] (answers.ts
// asStringArray's own filter + its ["first","last"] fallback; the renderer emits
// data-name-field="first"/"last" and collectAnswerKeyClaims claims those two
// only), and a dual_range/from_to slider is `{base}_min`/`{base}_max`.
//
// SEAM (owner ask "reuse the Studio's labelling, not a fourth copy"): the
// Studio's sectionFieldLabels is ES5 BROWSER-ISLAND source living inside
// SECTION_STUDIO_SCRIPT — it reads client `state.content` through the island's
// own walkTree/typeLabel/trimStr. A server-side rail builder cannot call it
// without inverting the layer (server depending on the studio's browser
// runtime), and hoisting it into a shared module means editing
// ui-section-studio.ts, which this slice does not own. So the ROLE WORDS below
// are one copy of the Studio's own literals, pinned to the island source by
// test/leadgen-quotes-ui.test.ts's "the rail's role word IS the Studio's role
// word for the same field" — that test slices the SAME shipped island source
// into node:vm and asserts the derived role word (the text after " — ") on
// the rail's label matches the Studio's, across 12 sub-fields in 4 component
// shapes — a behavioral check of the role word, not a byte-for-byte diff of
// the whole label or file. The two cannot drift silently. Everything with an
// exported operator word already (min/max → leadgenControlLabel, the parent's
// type name → leadgenComponentName) reuses it instead of re-listing it.
const DERIVED_ROLE_WORDS: Readonly<Record<string, string>> = {
  // ui-section-studio.ts:5597 slRoles
  street: "Street",
  street2: "Street 2",
  city: "City",
  state: "State",
  zip: "ZIP",
  // ui-section-studio.ts:5612-5613
  first: "First",
  last: "Last",
};

// The key ONE address role's box carries — leadgenAddressAnswerFields with a
// single-role fields[], so the resolution (and its collision decline) is the
// renderer's, not a copy. m9AddressRenderedFieldName reads base/fills/kind/
// foreign only, never the sibling specs, so a one-role probe is exact.
function addressRoleKey(
  node: LeadgenComponentNode,
  kind: string,
  foreign: ReadonlySet<string>,
): string | undefined {
  const probe = {
    ...node,
    props: { ...(node.props ?? {}), fields: [{ field: kind }] },
  } as LeadgenComponentNode;
  return leadgenAddressAnswerFields(probe, foreign)[0];
}

// Which role of its owning question this derived key answers, or null when the
// question type has no role vocabulary for it.
function derivedFieldRole(
  node: LeadgenComponentNode,
  own: string,
  field: string,
  foreign: ReadonlySet<string>,
): string | null {
  if (node.type === "AddressAutocompleteQuestion") {
    // LAST match wins, matching the Studio's own slRoles loop (it assigns
    // without breaking), so a fill that lands two roles on one key reads the
    // same word in both surfaces. full_address is judged after the slots — it
    // is the whole-address composite, not a role, and the Studio's loop has no
    // entry for it either.
    let role: string | null = null;
    for (const kind of LEADGEN_ADDRESS_FIELD_KINDS) {
      if (kind === "full_address") continue;
      if (addressRoleKey(node, kind, foreign) === field) role = kind;
    }
    if (role !== null) return role;
    return addressRoleKey(node, "full_address", foreign) === field ? "full_address" : null;
  }
  if (node.type === "NameFieldsGroup") {
    const raw = node.props?.["fields"];
    const authored = Array.isArray(raw)
      ? raw.filter((v): v is string => typeof v === "string" && v.trim() !== "")
      : [];
    const parts = authored.length > 0 ? authored : ["first", "last"];
    if (field === parts[0]) return "first";
    if (field === parts[1]) return "last";
    return null;
  }
  if (node.type === "NumberRangeQuestion" && own !== "") {
    if (field === own + "_min") return "min";
    if (field === own + "_max") return "max";
  }
  return null;
}

// A DERIVED sub-field has no node of its own, so it has no props.label to read:
// its operator words are the OWNING question's own words (falling back to that
// question's operator-facing type name, never a storage id — §12.4) plus the
// ROLE's word. "Where do you live? — ZIP", "Percent band — Max",
// "Your name — First".
//
// Two suffix-less cases, both deliberate: a lone `full_address` composite IS
// the whole question (its one key holds the entire address, so the question's
// own words already name it exactly), and a key whose role the derivation does
// not recognise falls back to the parent's words ALONE. The old fallback —
// humanizing the raw key — is the leak this function exists to prevent, so
// "unknown role" must degrade to a less specific TRUE label, never to a
// storage id.
function derivedSubFieldLabel(
  node: LeadgenComponentNode,
  own: string,
  field: string,
  foreign: ReadonlySet<string>,
): string {
  const parent =
    questionLabelOf(node) ?? leadgenComponentName(typeof node.type === "string" ? node.type : "");
  const role = derivedFieldRole(node, own, field, foreign);
  if (role === null || role === "full_address") return parent;
  return parent + " — " + (DERIVED_ROLE_WORDS[role] ?? leadgenControlLabel(role));
}

// ONE section's answer-field universe, in tree order — THE keys a visitor
// actually records, so a rule the operator writes against any of them CAN fire.
//
// R2 P8-6 FIX-FIRST S1 — this replaces a hand-rolled "node.internal_field +
// one level of node.children[].internal_field" walk that was the rail's whole
// universe. MEASURED before the fix (npx tsx over renderSectionComponents vs
// quoteRailAnswerFields/sectionFieldsByPublicId, api/):
//   Address (plain, internal_field p8_addr)   rendered p8_addr_street/_city/
//     /_state/_zip on the four [data-lg-field] input wraps — rail offered ONLY
//     ["p8_addr"] (the wrapper's hydration attribute, which records nothing);
//   Address + a props.maps.fills.zip collision  rail offered ONLY
//     ["p8n_rr2m3_addr","postal_code_x"], missing all four rendered roles —
//     so the ZIP every visitor answers read "(removed field)" / "This rule can
//     never apply" in the rail;
//   dual_range slider (base budget)            rendered budget_min/budget_max,
//     rail offered ONLY ["budget"];
//   NameFieldsGroup                            rail offered NOTHING (the group
//     carries no internal_field of its own);
//   a question nested two containers deep      rail offered NOTHING (the old
//     walk descended exactly one level).
// The clean control was as broken as the collision case — this was never an
// Address-collision edge, it was the whole multi-field/nesting class.
//
// The derivation is NOT re-implemented here. `fieldsOf` (leadgen/answers.ts) is
// the ONE canonical "which answer keys will the visitor record for this node",
// the same function normalizeAnswers runs over the submitted envelope and the
// same one the §6.2 per-offer picker calls (offers-handlers.ts
// readAnswerFieldUniverse) — its own comment names "the field universe, rules
// pickers and per-offer mapping" as its reach, and this rail IS that rules
// picker. It expands an Address into the keys the RENDERER emits, a
// NameFieldsGroup into props.fields[0]/[1] (what engine.ts handleInputEvent's
// data-name-field bridge records), a dual_range/from_to slider into
// {base}_min/{base}_max, and returns NOTHING for a non-producing node (a
// ValidationError REFERENCES a field, it never answers one).
// `collectAnswerKeyClaims` + `foreignAnswerKeysIn` (presets.ts) supply the
// section context that makes the Address branch name the ONE key the markup
// carries instead of hedging across both — a props.maps.fills.<slot> rename
// onto a key a SIBLING already answers is DECLINED by the renderer, so the box
// keeps {base}_{slot}. flattenComponents is the same descent every other
// field-universe consumer uses (containers to depth, QuestionGrid children —
// R2 P1 §① — never the container itself).
//
// Consequences, deliberate and matching the §6.2 picker's own P8-5 L1 ruling:
// an Address's BASE key and a dual slider's BASE key are no longer offered.
// Neither records an answer (both are wrapper hydration attributes — measured
// above), so a rule written against one could never fire; offering it is the
// over-claim that produced the "can never apply" report in the first place.
// PM follow-up (rules builder): the Question headline each question is asked
// under. A headline names the questions after it at ITS level and inside the
// containers that follow it there — never anything outside its own container
// (a headline in a grid or in one column does not name the question after the
// grid or in the next column). Columns / GridContainer lay their DIRECT
// children out as separate cells, so each cell is its own scope there.
const CELL_LAYOUTS: ReadonlySet<string> = new Set(["Columns", "GridContainer"]);
function headlinesOfLeaves(nodes: readonly LeadgenComponentNode[]): Map<LeadgenComponentNode, string | null> {
  const out = new Map<LeadgenComponentNode, string | null>();
  const walk = (level: readonly LeadgenComponentNode[], inherited: string | null): void => {
    let current = inherited;
    for (const node of level) {
      if (node === null || typeof node !== "object") continue;
      const type = (node as { type?: unknown }).type;
      if (type === "QuestionHeadline") {
        const text = (node as { props?: { text?: unknown } }).props?.text;
        current = typeof text === "string" && text.trim() !== "" ? text.trim() : current;
      } else if (isChildrenBearingType(type)) {
        const children = (node as { children?: unknown }).children;
        if (!Array.isArray(children)) continue;
        if (typeof type === "string" && CELL_LAYOUTS.has(type)) {
          for (const cell of children as LeadgenComponentNode[]) walk([cell], current);
        } else {
          walk(children as LeadgenComponentNode[], current);
        }
      } else {
        out.set(node, current);
      }
    }
  };
  walk(nodes, null);
  return out;
}
function sectionAnswerFieldEntries(components: readonly unknown[]): SectionFieldEntry[] {
  const nodes = components as readonly LeadgenComponentNode[];
  const claims = collectAnswerKeyClaims(nodes);
  const headlines = headlinesOfLeaves(nodes);
  const out: SectionFieldEntry[] = [];
  for (const leaf of flattenComponents(nodes)) {
    if (leaf === null || typeof leaf !== "object") continue;
    const own = typeof leaf.internal_field === "string" ? leaf.internal_field : "";
    // ONE section-context set per leaf: the derivation reads it to name the key
    // the markup carries, and derivedSubFieldLabel reads the SAME one to ask
    // which role that key belongs to (a second, differently-built set could
    // resolve a collision the other way and re-open the disagreement).
    const foreign = foreignAnswerKeysIn(claims, leaf);
    for (const spec of leadgenAnswerFieldsOf(leaf, foreign)) {
      if (spec.field === "") continue;
      out.push(
        spec.field === own
          ? {
              internal_field: spec.field,
              label: questionLabelOf(leaf),
              choices: questionChoicesOf(leaf),
              stored_choices: questionStoredChoicesOf(leaf),
              answer_type: typeof (leaf as { answer_type?: unknown }).answer_type === "string" ? ((leaf as { answer_type: string }).answer_type) : null,
              headline: headlines.get(leaf) ?? null,
              component_type: typeof (leaf as { type?: unknown }).type === "string" ? ((leaf as { type: string }).type) : null,
            }
          : {
              internal_field: spec.field,
              // A derived sub-field carries no enum domain of its own ⇒ no
              // choices (the ADJ-N8 value side has nothing to resolve).
              label: derivedSubFieldLabel(leaf, own, spec.field, foreign),
              choices: [],
            },
      );
    }
  }
  return out;
}

// The `components` array of one section's stored content_json, or [] for any
// shape that is not one. ONE reader for both universes below (it was written
// out twice, which is how two callers of the same walk drift apart).
function sectionComponentsOf(section: AvailableSection): unknown[] {
  const content = section.content_json;
  return content !== null &&
    typeof content === "object" &&
    Array.isArray((content as { components?: unknown }).components)
    ? (content as { components: unknown[] }).components
    : [];
}

// The quote's rules-rail answer-field picker data (§8.2 RIGHT rail, B3
// rules-builder): every DISTINCT answer key a visitor can record across the
// activity's available sections' content_json components (a QuestionGrid's own
// children — R2 P1 §① — a container's nested questions, and every multi-field
// question's sub-fields: sectionAnswerFieldEntries above), first-section-wins
// labeled. Extracted to its own function (was inline in the quote-editor GET
// handler) so it is unit-testable without the full request/response wiring.
export function quoteRailAnswerFields(available: readonly AvailableSection[]): QuoteRulesRailAnswerField[] {
  const fieldSeen = new Set<string>();
  const fields: QuoteRulesRailAnswerField[] = [];
  for (const section of available) {
    for (const entry of sectionAnswerFieldEntries(sectionComponentsOf(section))) {
      if (fieldSeen.has(entry.internal_field)) continue;
      fieldSeen.add(entry.internal_field);
      // MINOR 1: the operator's own question words, never the storage id —
      // this string IS the rule card's subject (qrFieldLabel returns it
      // verbatim) and the picker's option text. Section-qualified, because
      // two sections may ask the same question.
      // ADJ-N8: the value side rides with the field side — `choices` is the
      // authored value→label map for a choice question, absent for every
      // free-text/number field (which keeps rendering its value verbatim).
      //
      // T1, DELIBERATE — the `?? entry.internal_field` below STAYS. A question
      // with NO authored props.label reaches the picker as its raw key
      // ("S · p8n_t1_plain", measured), and swapping that for the question's
      // operator type name was tried and REVERTED: measured, the rail has no
      // de-collision numbering (the Studio's sectionFieldLabels adds " (2)" to
      // a repeated base — driven, its picker shows "Address — ZIP (2)" for a
      // second address in one section, and this rail shows no such suffix), so
      // two label-less same-type questions in one section would both read
      // "S · Yes / No" — one unique key traded for two options an operator
      // cannot tell apart. While there is no de-collision here, the id IS the
      // only disambiguator, so it stays until that numbering lands. This is
      // the ONLY surface where the rail prints a storage key, and only when
      // the question carries no words of its own; a DERIVED sub-field never
      // does (derivedSubFieldLabel, above, always has the owning question's
      // words plus the role).
      fields.push(
        entry.choices.length > 0
          ? {
              internal_field: entry.internal_field,
              label: `${section.section_name} · ${entry.label ?? entry.internal_field}`,
              choices: entry.choices,
            }
          : {
              internal_field: entry.internal_field,
              label: `${section.section_name} · ${entry.label ?? entry.internal_field}`,
            },
      );
    }
  }
  return fields;
}

// Each available section's answer-field universe, keyed by public_id — the
// per-page field sets the rail's checkpoint derivation (funnelPageFieldSets →
// rule-checkpoint.ts deriveRuleCheckpoint) resolves "which page collects this
// field?" against, so a field missing HERE is what makes the rail tell an
// operator "This rule can never apply" about a field every visitor answers.
// Factored so the rail's per-funnel per-page fields AND its shared-page-fields
// projection share ONE pass over `available` instead of a third hand-rolled
// copy of the extraction.
//
// R2 P8-6 FIX-FIRST S1: the universe is sectionAnswerFieldEntries' (above) —
// the SAME one the picker offers, so the two halves of the rail cannot
// disagree about which fields exist. (The prior comment here claimed parity
// with a `buildFieldPageMap`; no such function exists anywhere in src/ or
// test/ — a rotted in-file claim, removed rather than re-asserted.)
export function sectionFieldsByPublicId(available: readonly AvailableSection[]): Map<string, string[]> {
  const sectionFields = new Map<string, string[]>();
  for (const s of available) {
    sectionFields.set(
      s.public_id,
      sectionAnswerFieldEntries(sectionComponentsOf(s)).map((e) => e.internal_field),
    );
  }
  return sectionFields;
}

// One funnel's per-page field universe (RuleCheckpointFunnel's caller-built
// shape, rule-checkpoint.ts deriveRuleCheckpoint — QUOTE_RULES_SCRIPT mirrors
// it 1:1 client-side). Unions EVERY slot's candidate sections per page (fixed/
// ab/ruled alike — a page "could" collect a field if ANY resolution collects
// it).
function funnelPageFieldSets(
  pages: readonly BoardPage[] | undefined,
  sectionFields: Map<string, string[]>,
): QuoteRulesRailFunnel["pages"] {
  return (pages ?? []).map((page, idx) => {
    const fields = new Set<string>();
    for (const slot of page.slots) {
      for (const cand of slot.candidates) {
        for (const f of sectionFields.get(cand.section_id) ?? []) fields.add(f);
      }
    }
    return { position: idx, fields: Array.from(fields) };
  });
}
