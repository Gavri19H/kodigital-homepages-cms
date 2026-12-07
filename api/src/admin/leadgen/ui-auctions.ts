// LeadGen admin UI — the contract 03 §9.5 **Auction** tab (Phase 9 Stage B):
// the LIST (Create + filters + timeframe + §18.9 analytics columns) and the
// full-page EDITOR (Settings / Participating Offers / Rules / Banner builder /
// Simulator[P10 placeholder] / Analytics).
//
// Server-rendered; every page drives the JSON API in-process via apiJson (the
// exact handler + SQL the XHR surface hits — no duplicated SQL). Inline scripts
// are strict ES5 (no arrow/const/let/async/await/backtick — leadgen-auctions-
// ui.test.ts token-scans + node --checks them). All author/API text is
// escapeHtml-escaped; the editor carries an unsaved-changes guard. The tab path
// is SINGULAR /admin/leadgen/auction (01 §5.2) driving the plural /auctions API.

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
  renderDateWindowHiddenInputs,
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
  pageParam,
  renderLeadgenTabs,
  statusBadge,
  type ListBody,
  type LeadgenBranding,
  type UiContext,
} from "./ui";
import type { Paging } from "./router";
import { CANONICAL_CARRIER_FIELDS } from "../../public/leadgen/designs/banner-default/styles";
import { BANNER_DESIGNS } from "../../public/leadgen/designs/registry";
import { LEADGEN_ELIGIBILITY_REASON_LABELS } from "./ui-offers";
import { ensureDynamicRegistered } from "../../public/leadgen/dynamic";
import type { auctionRowToApi } from "./auctions-handlers";
import { dynWinnerLogicOptions, type DynWinnerLogicOption } from "./dynamic/slots";
import { DYN_SETTINGS_FIELDS_SCRIPT } from "./ui-theme-manager";
import type { LeadgenAuctionApi, LeadgenAuctionRuleApi } from "./db-types";
// Rework §13-D5: the four auction-domain funnel-rule types' editor is RELOCATED
// to the Auction tab via the NEW self-contained, REST-driven
// renderRelocatedRulesEditor/RELOCATED_RULES_SCRIPT (ui-rules-builder.ts) — its
// OWN quote/funnel/variant picker + CRUD wiring against GET/POST
// /variants/:id/rules, PATCH/DELETE /variants/:id/rules/:rule_id, POST
// .../duplicate, reusing the SAME reusable §21.4 condition-builder mount
// (window.lgRulesBuilder / RULES_BUILDER_SCRIPT). §10/S5.1: the ORIGINAL
// per-variant condition-envelope editor this comment used to describe
// (renderRoutingRulesPanel + ROUTING_RULES_SCRIPT) had ZERO real callers left
// in any served page by the time of this removal sweep (the quote/variant
// editor's own concatenation of it targeted DOM the board rewrite had already
// deleted) — it was removed entirely, not "kept because a physical move was
// TDZ-blocked." The relocated editor here was ALREADY the real §13-D5
// replacement; nothing in this file changes as a result.
import {
  RULES_BUILDER_SCRIPT,
  conditionsSentence,
  parseStoredConditions,
  renderRelocatedRulesEditor,
  ruleValueText,
  RELOCATED_RULES_SCRIPT,
  type RelocatedRuleQuote,
} from "./ui-rules-builder";
import type { RuleBuilderField } from "./rule-fields";

// ---------------------------------------------------------------------------
// Shared shapes (the API responses this UI consumes)
// ---------------------------------------------------------------------------

type Auction = ReturnType<typeof auctionRowToApi>;

interface AuctionListItem extends Auction {
  quote_name: string | null;
  quote_public_id: string | null;
  participating_count: number;
}

interface QuoteOption {
  id: number;
  public_id: string;
  quote_name: string;
  activity: string;
  verticals_json: string[] | unknown;
}

interface ParticipatingOffer {
  offer_placement_id: number;
  offer_id: number;
  offer_public_id: string | null;
  offer_name: string | null;
  provider: string | null;
  activity: string | null;
  vertical: string | null;
  offer_type: string | null;
  offer_status: string | null;
  cap_enabled: boolean;
  placement_public_id: string | null;
  placement_external_id: string | null;
  schema_version: number | null;
  last_test_status: string | null;
  static_order: number | null;
  static_bid_override: number | null;
  enabled: boolean;
}

interface BannerConfig {
  auction_id: number;
  mode: string;
  field_map_json: unknown;
  banner_config_json: unknown;
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const LG_AUCTIONS_STYLES = `
.lg-editor-head{display:flex;align-items:center;gap:12px;margin-bottom:12px;flex-wrap:wrap}
.lg-editor-title{margin:0;font-size:20px}
.lg-editor-pubid{color:var(--c-muted);font-size:12px}
.lg-editor-spacer{flex:1}
.lg-atabs{display:flex;gap:4px;margin:12px 0;border-bottom:1px solid var(--c-border);flex-wrap:wrap}
.lg-atab{padding:8px 14px;color:var(--c-muted);font-weight:500;border-bottom:2px solid transparent;margin-bottom:-1px;background:none;border-top:none;border-left:none;border-right:none;cursor:pointer}
.lg-atab.active{color:var(--c-primary);border-bottom-color:var(--c-primary)}
.lg-apanel{display:none}
.lg-apanel.active{display:block}
.lg-scalars{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}
@media (max-width:640px){.lg-scalars{grid-template-columns:1fr}}
.lg-floor-input{display:flex;align-items:center;gap:6px}
.lg-affix{color:var(--c-muted);font-weight:600}
.lg-warn{background:var(--c-warn-bg,#fff4e5);color:var(--c-warn,#8a5300);border:1px solid var(--c-warn,#e0a04a);border-radius:6px;padding:10px 12px;margin:8px 0;font-size:13px}
.lg-part-row{display:flex;align-items:center;gap:8px;padding:8px;border:1px solid var(--c-border);border-radius:6px;margin-bottom:6px;flex-wrap:wrap}
.lg-part-row .lg-grow{flex:1;min-width:140px}
.lg-elig-warn{display:inline-block;background:var(--c-danger-bg,#fdecea);color:var(--c-danger,#8a1f11);border:1px solid var(--c-danger,#e5a49a);border-radius:9999px;padding:2px 10px;font-size:12px}
.lg-static-only{display:none}
.lg-auction-static .lg-static-only{display:inline-flex}
.lg-rule-row{border:1px solid var(--c-border);border-radius:6px;padding:10px;margin-bottom:8px}
.lg-waterfall-tiers{margin:6px 0;padding:0;list-style:none}
.lg-waterfall-tiers li{margin:2px 0}
.lg-tier{border:1px dashed var(--c-border);border-radius:6px;padding:8px 10px;margin-bottom:8px}
.lg-tier-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px}
.lg-tier-offers{display:flex;flex-wrap:wrap;gap:4px 16px}
.lg-tier-offers .lg-check{min-width:0;overflow-wrap:anywhere}
.lg-rule-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
@media (max-width:640px){.lg-rule-grid{grid-template-columns:1fr}}
.lg-banner-mode-panel{display:none}
.lg-banner-mode-panel.active{display:block}
.lg-fieldmap-row{display:flex;align-items:center;gap:8px;margin-bottom:6px}
.lg-fieldmap-row .lg-fieldmap-key{min-width:140px;font-weight:600}
.lg-num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.lg-sim-summary{font-weight:600;margin:10px 0 4px}
.lg-sim-offer{border:1px solid var(--c-border);border-radius:6px;padding:10px 12px;margin:8px 0}
.lg-sim-offer-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:4px}
.lg-sim-offer-head>strong{min-width:0;overflow-wrap:anywhere}
.lg-sim-eligible{font-size:12px;padding:2px 10px;border-radius:9999px;background:var(--c-success-bg,#e8f7ee);color:var(--c-success,#186a3b);border:1px solid var(--c-success,#7dcb9a)}
.lg-sim-excluded{font-size:12px;padding:2px 10px;border-radius:9999px;background:var(--c-danger-bg,#fdecea);color:var(--c-danger,#8a1f11);border:1px solid var(--c-danger,#e5a49a)}
.lg-sim-reason{color:var(--c-danger,#8a1f11);font-size:13px;margin:2px 0}
.lg-sim-fields{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:4px 0}
.lg-sim-chip{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;padding:2px 8px;border:1px solid var(--c-border);border-radius:9999px;background:var(--c-bg-alt)}
.lg-sim-payload{background:var(--c-bg-alt,#f5f6f8);border:1px solid var(--c-border);border-radius:6px;padding:10px;font-size:12px;overflow-x:auto;white-space:pre;max-height:280px}
/* X03: the Status filter's starting choice "Active and paused" is its longest
   label; keep it readable (the shared toolbar lets selects shrink), and let the
   filters wrap on a phone instead of squeezing every label. */
.toolbar-filters select[name="status"]{flex:0 0 auto;width:auto}
@media (max-width:640px){.toolbar-filters{flex-wrap:wrap}}
/* X03 Delete window (the Offers delete window's look, scoped to this page) */
.lg-adel-modal{position:fixed;inset:0;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;z-index:1000;padding:16px}
.lg-adel-modal[hidden]{display:none}
.lg-adel-content{background:#fff;border-radius:8px;padding:24px;max-width:480px;width:100%;max-height:90vh;overflow-y:auto;box-shadow:0 10px 25px rgba(0,0,0,0.15)}
.lg-adel-content .modal-title{margin:0 0 16px;font-size:18px;font-weight:600}
.lg-adel-content .modal-actions{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin-top:16px}
.lg-adel-content [data-adel-blocked]{margin:0}
.lg-adel-content [data-adel-blocked] a{color:inherit;text-decoration:underline}
`;

// ---------------------------------------------------------------------------
// List page (03 §9.5)
// ---------------------------------------------------------------------------

interface ListColumn {
  label: string;
  numeric?: boolean;
  metric?: string;
}

const AUCTION_LIST_COLUMNS: ReadonlyArray<ListColumn> = [
  { label: "Name" },
  { label: "Quote" },
  { label: "Type" },
  { label: "Winner logic" },
  { label: "Offers", numeric: true },
  { label: "Multi-offer / Backfill" },
  // X03: every row shows its status (the Offers / Quotes / Sections lists
  // already do), so an Archive or a Delete visibly changes something.
  { label: "Status" },
  { label: "Auctions", numeric: true, metric: "auctions" },
  { label: "Fill rate", numeric: true, metric: "fill_rate" },
  { label: "Avg imp/auction", numeric: true, metric: "avg_imp_per_auction" },
  { label: "Avg bid", numeric: true, metric: "avg_bid" },
  { label: "Avg RPC", numeric: true, metric: "avg_rpc" },
  { label: "Revenue", numeric: true, metric: "revenue" },
  { label: "Actions" },
];

const EM_DASH = "—";

const BUILTIN_WINNER_OPTIONS: Array<[string, string]> = [
  ["highest_bid", "Highest bid"], ["average_bid", "Average bid"], ["sum_bids", "Sum of bids"],
];

function additionalWinnerOptions(): readonly DynWinnerLogicOption[] {
  ensureDynamicRegistered();
  return dynWinnerLogicOptions().filter(option => !BUILTIN_WINNER_OPTIONS.some(([key]) => key === option.key));
}

function renderAuctionListRow(a: AuctionListItem, options: readonly DynWinnerLogicOption[]): string {
  const quoteLabel = a.quote_name ?? EM_DASH;
  const name = escapeHtml(a.auction_name);
  const analyticsCells = AUCTION_LIST_COLUMNS.filter((col) => col.metric !== undefined)
    .map((col) => `<td class="lg-num" data-metric="${escapeHtml(col.metric ?? "")}">${EM_DASH}</td>`)
    .join("");
  // Round-4 A-2 (row R4-02/R4-38): Edit stays a direct link; Usage/Archive-
  // or-Reactivate/Delete move into the shared kebab (renderKebabOpen/
  // KEBAB_CLOSE, layout.ts). No Duplicate — auctions have no duplicate
  // endpoint (router.ts). Archive/Reactivate are the unrestricted PATCH
  // {status} leg (patchAuctionHandler/buildAuctionSettings already accept
  // "status"); Delete is the SEPARATE guarded DELETE /auctions/:id
  // (X03: the list's Delete window sends ?mode=hard — a real delete only when
  // no Funnel variant uses the Auction and it never ran; otherwise a 409 the
  // window explains, with "Archive instead").
  const archiveOrReactivate =
    a.status === "archived"
      ? `<button type="button" class="lg-kebab-item" role="menuitem" data-auction-reactivate="${escapeHtml(a.public_id)}" data-entity-name="${name}">Reactivate</button>`
      : `<button type="button" class="lg-kebab-item lg-kebab-danger" role="menuitem" data-auction-archive="${escapeHtml(a.public_id)}" data-entity-name="${name}">Archive</button>`;
  return `<tr data-entity-id="${escapeHtml(a.public_id)}" data-entity-name="${name}">
  <td>${name}</td>
  <td>${escapeHtml(quoteLabel)}</td>
  <td>${escapeHtml(a.auction_type)}</td>
  <td>${escapeHtml(options.find(option => option.key === a.dyn_winner_logic)?.label ?? a.winner_logic)}</td>
  <td class="lg-num">${a.participating_count}</td>
  <td>${escapeHtml(a.multi_offer)} / ${escapeHtml(a.backfill)}</td>
  <td>${statusBadge(a.status)}</td>
  ${analyticsCells}
  <td><div class="table-actions">
    <a href="/admin/leadgen/auction/${escapeHtml(a.public_id)}/edit" class="btn btn-sm btn-secondary">Edit</a>
    ${renderKebabOpen(name)}<button type="button" class="lg-kebab-item" role="menuitem" data-auction-usage="${escapeHtml(a.public_id)}" aria-expanded="false">Usage</button>
    ${archiveOrReactivate}
    <button type="button" class="lg-kebab-item lg-kebab-danger" role="menuitem" data-auction-delete="${escapeHtml(a.public_id)}" data-entity-name="${name}" data-auction-status="${escapeHtml(a.status)}">Delete</button>${KEBAB_CLOSE}
  </div></td>
</tr>
<tr class="lg-usage-row" data-auction-usage-row="${escapeHtml(a.public_id)}" hidden>
  <td colspan="${AUCTION_LIST_COLUMNS.length}"><div class="lg-usage-panel" data-auction-usage-panel role="status" aria-live="polite"></div></td>
</tr>`;
}

function renderAuctionsToolbar(
  filters: { search: string; type: string; status: string },
  dateWindow: DateWindow,
  currentQuery: URLSearchParams,
): string {
  const typeOpt = (val: string, label: string): string =>
    `<option value="${escapeHtml(val)}"${val === filters.type ? " selected" : ""}>${escapeHtml(label)}</option>`;
  const statusOpt = (val: string, label: string): string =>
    `<option value="${escapeHtml(val)}"${val === filters.status ? " selected" : ""}>${escapeHtml(label)}</option>`;
  return `<div class="toolbar">
  <a href="/admin/leadgen/auction/new" class="btn btn-primary" data-create-auction>+ Create an Auction</a>
  <form class="toolbar-filters" data-list-filter method="get">
    <input type="search" name="search" class="form-input" placeholder="Search auctions…" value="${escapeHtml(filters.search)}" aria-label="Search auctions" />
    <select name="type" class="form-select" aria-label="Auction type">${typeOpt("", "All types")}${typeOpt("static", "Static")}${typeOpt("dynamic", "Dynamic")}</select>
    <select name="status" class="form-select" aria-label="Status">${statusOpt("active_paused", "Active and paused")}${statusOpt("all", "All statuses")}${statusOpt("active", "Active")}${statusOpt("paused", "Paused")}${statusOpt("archived", "Archived")}</select>
    ${renderDateWindowHiddenInputs(dateWindow)}
  </form>
  ${renderDateWindowControl(dateWindow, currentQuery)}
</div>`;
}

// ---------------------------------------------------------------------------
// X03 Delete window (owner 2026-11-18: a real delete, the Offers pattern)
// ---------------------------------------------------------------------------
//
// Type the Auction's name → "Delete" turns on → DELETE ?mode=hard. 200 → the
// row is gone ("Auction deleted"). 409 → the window says why, in plain words:
// used by a Funnel (links to its Quote) or it already ran; "Archive instead"
// when it isn't archived yet. Texts are the approved X03 plan's (Section 4).
function renderAuctionDeleteModal(): string {
  return `<div id="lg-auction-delete-modal" class="lg-adel-modal" hidden role="dialog" aria-modal="true" aria-labelledby="lg-adel-title">
  <div class="lg-adel-content">
    <h2 id="lg-adel-title" class="modal-title">Delete this Auction?</h2>
    <form id="lg-adel-form" novalidate>
      <div class="form-group" data-adel-confirm>
        <label for="lg-adel-input" class="form-label">Type <strong data-adel-name></strong> to confirm. This can't be undone.</label>
        <input id="lg-adel-input" type="text" class="form-input" autocomplete="off" />
      </div>
      <p class="alert alert-error" role="alert" data-adel-blocked hidden></p>
      <p class="alert alert-error" role="alert" data-adel-error hidden></p>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-adel-cancel>Cancel</button>
        <button type="button" class="btn btn-primary" data-adel-archive hidden>Archive instead</button>
        <button type="submit" class="btn btn-danger" data-adel-submit disabled aria-disabled="true">Delete</button>
      </div>
    </form>
  </div>
</div>`;
}

export async function leadgenAuctionsListPage(c: UiContext): Promise<Response> {
  const page = pageParam(c);
  const search = c.req.query("search")?.trim() ?? "";
  const type = c.req.query("type")?.trim() ?? "";
  // X03 (owner 2026-11-18): the list opens on "Active and paused" — archived
  // Auctions show only when "Archived" or "All statuses" is picked. An absent
  // or empty ?status= means the starting choice (the API keeps "no status" =
  // every Auction for its other callers; the page sends active_paused/all).
  // An unknown value (an old bookmark) falls back to the starting choice too,
  // instead of a load error with no rows.
  const rawStatus = c.req.query("status")?.trim() ?? "";
  const status = ["active_paused", "all", "active", "paused", "archived"].includes(rawStatus) ? rawStatus : "active_paused";
  const timeframe = resolveDateWindow({ range: c.req.query("range"), from: c.req.query("from"), to: c.req.query("to") });
  const currentQuery = new URL(c.req.url).searchParams;

  const qs = new URLSearchParams();
  if (page !== "") qs.set("page", page);
  if (search !== "") qs.set("search", search);
  if (type !== "") qs.set("type", type);
  if (status !== "") qs.set("status", status);
  const query = qs.toString();

  const listed = await apiJson<ListBody<AuctionListItem>>(
    c.env,
    `/api/admin/leadgen/auctions${query === "" ? "" : `?${query}`}`,
  );

  const items = listed.ok ? listed.body.items : [];
  const paging: Paging = listed.ok ? listed.body.paging : EMPTY_PAGING;
  // The "archived are hidden" hint only when archived Auctions really exist;
  // an empty CMS keeps the honest "No auctions yet."
  let archivedHidden = false;
  if (listed.ok && items.length === 0 && status === "active_paused" && search === "" && type === "") {
    const archived = await apiJson<ListBody<AuctionListItem>>(c.env, "/api/admin/leadgen/auctions?status=archived&page_size=1");
    archivedHidden = archived.ok && archived.body.paging.total > 0;
  }
  const winnerOptions = additionalWinnerOptions();
  const rows =
    items.length === 0
      ? archivedHidden
        ? `<tr><td colspan="${AUCTION_LIST_COLUMNS.length}"><div class="empty-state"><p>No active or paused Auctions.</p><p class="form-help">Archived Auctions are hidden. Pick "All statuses" or "Archived" in the Status filter to see them, or create an Auction.</p></div></td></tr>`
        : `<tr><td colspan="${AUCTION_LIST_COLUMNS.length}"><div class="empty-state"><p>No auctions yet.</p><p class="form-help">Create an Auction to configure winner logic, participating offers, rules, and banners.</p></div></td></tr>`
      : items.map(a => renderAuctionListRow(a, winnerOptions)).join("");

  const headerCells = AUCTION_LIST_COLUMNS.map((col) => {
    const cls = col.numeric === true ? ' class="lg-num"' : "";
    return `<th scope="col"${cls}>${escapeHtml(col.label)}</th>`;
  }).join("");

  const loadErrorHtml = listed.ok
    ? ""
    : `<p class="alert alert-error" role="alert">${escapeHtml(listed.error)}</p>`;

  const content = `${renderLeadgenTabs("auction", dateWindowSuffix(timeframe))}
${loadErrorHtml}
${renderAuctionsToolbar({ search, type, status }, timeframe, currentQuery)}
<div class="card">
  <div class="table-wrapper">
    <table class="table table--sticky-edges leadgen-auctions-list" aria-label="Auctions list" data-lg-analytics data-analytics-from="${escapeHtml(timeframe.from)}" data-analytics-to="${escapeHtml(timeframe.to)}">
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
</div>
${renderListPager({ page: paging.page, per_page: paging.page_size, total: paging.total }, { search, type, status, ...dateWindowParams(timeframe) })}
${renderAuctionDeleteModal()}`;

  return c.html(
    leadgenPageShell({
      activePath: "/admin/leadgen/auction",
      userEmail: branding(c).userEmail,
      conversionsUiEnabled: branding(c).conversionsUiEnabled,
      content,
      styles: LG_AUCTIONS_STYLES + LG_DATE_WINDOW_STYLES,
      scripts: kebabMenuScript + AUCTION_LIST_SCRIPT + listFilterScript + LG_DATE_WINDOW_SCRIPT,
    }),
  );
}

const AUCTION_LIST_SCRIPT = `
(function () {
  function fmtInt(v) { var n = Number(v); if (!isFinite(n)) { return '\\u2014'; } return String(Math.round(n)); }
  function fmtMoney(v) { var n = Number(v); if (!isFinite(n)) { return '\\u2014'; } return n.toFixed(2); }
  function fmtPct(v) { var n = Number(v); if (v === null || v === undefined || !isFinite(n)) { return '\\u2014'; } return (n * 100).toFixed(2) + '%'; }

  var FMT = { auctions: 'int', fill_rate: 'pct', avg_imp_per_auction: 'money', avg_bid: 'money', avg_rpc: 'money', revenue: 'money' };
  function cellText(key, value) {
    if (value === null || value === undefined) { return '\\u2014'; }
    var f = FMT[key] || 'money';
    if (f === 'int') { return fmtInt(value); }
    if (f === 'pct') { return fmtPct(value); }
    return fmtMoney(value);
  }

  function clearChildren(el) { while (el.firstChild) { el.removeChild(el.firstChild); } }

  function fillRow(table, row) {
    var id = row.getAttribute('data-entity-id');
    if (!id) { return; }
    var from = table.getAttribute('data-analytics-from') || '';
    var to = table.getAttribute('data-analytics-to') || '';
    var url = '/api/admin/leadgen/auctions/' + encodeURIComponent(id) + '/analytics?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to);
    fetch(url, { credentials: 'same-origin', headers: { 'Accept': 'application/json' } }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, body: j }; });
    }).then(function (res) {
      var a = (res.ok && res.body && res.body.analytics) ? res.body.analytics : {};
      var cells = row.querySelectorAll('td[data-metric]');
      var i, key;
      for (i = 0; i < cells.length; i++) {
        key = cells[i].getAttribute('data-metric');
        clearChildren(cells[i]);
        cells[i].appendChild(document.createTextNode(cellText(key, a[key])));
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

  // X03 Delete window: type the name, then DELETE ?mode=hard (the Offers
  // pattern). A 409 explains itself: used by a Funnel (with links) or already
  // ran; "Archive instead" only while the Auction isn't archived yet.
  var delModal = document.getElementById('lg-auction-delete-modal');
  var delForm = document.getElementById('lg-adel-form');
  var delInput = document.getElementById('lg-adel-input');
  var delTarget = { id: '', name: '', status: '', opener: null };
  function delPart(attr) { return delModal ? delModal.querySelector('[' + attr + ']') : null; }
  function showDeleteError(msg) {
    var e = delPart('data-adel-error');
    if (!e) { return; }
    clearChildren(e);
    if (msg) { e.appendChild(document.createTextNode(msg)); e.hidden = false; } else { e.hidden = true; }
  }
  function syncDelete() {
    var btn = delPart('data-adel-submit');
    if (!btn) { return; }
    var ok = !!delInput && delTarget.name !== '' && String(delInput.value || '') === delTarget.name;
    btn.disabled = !ok;
    btn.setAttribute('aria-disabled', ok ? 'false' : 'true');
  }
  function closeDeleteWindow() {
    if (!delModal || delModal.hidden) { return; }
    delModal.hidden = true;
    if (delTarget.opener && delTarget.opener.focus) { try { delTarget.opener.focus(); } catch (e) {} }
  }
  function openDeleteWindow(id, name, status, opener) {
    if (!delModal) { return; }
    delTarget = { id: id, name: name, status: status, opener: opener || null };
    var nameEl = delPart('data-adel-name');
    if (nameEl) { clearChildren(nameEl); nameEl.appendChild(document.createTextNode(name)); }
    var confirmEl = delPart('data-adel-confirm');
    if (confirmEl) { confirmEl.hidden = false; }
    var blocked = delPart('data-adel-blocked');
    if (blocked) { clearChildren(blocked); blocked.hidden = true; }
    var archiveBtn = delPart('data-adel-archive');
    if (archiveBtn) { archiveBtn.hidden = true; archiveBtn.disabled = false; }
    var submitBtn = delPart('data-adel-submit');
    if (submitBtn) { submitBtn.hidden = false; }
    showDeleteError('');
    if (delInput) { delInput.value = ''; }
    syncDelete();
    delModal.hidden = false;
    if (delInput) { delInput.focus(); }
  }
  // The 409 body carries reason ("in_use" | "has_history"), the Auction's
  // status and, when in use, the variants with links to their Quote.
  function showBlocked(body) {
    var blocked = delPart('data-adel-blocked');
    var confirmEl = delPart('data-adel-confirm');
    var submitBtn = delPart('data-adel-submit');
    var archiveBtn = delPart('data-adel-archive');
    if (!blocked) { return; }
    clearChildren(blocked);
    var archived = (body && body.status ? body.status : delTarget.status) === 'archived';
    var reason = body && body.reason ? body.reason : '';
    var variants = body && body.usage && body.usage.variants ? body.usage.variants : [];
    if (reason === 'in_use' && variants.length > 0) {
      blocked.appendChild(document.createTextNode('This Auction is used by '));
      var i;
      for (i = 0; i < variants.length; i++) {
        if (i > 0) { blocked.appendChild(document.createTextNode(', ')); }
        var v = variants[i] || {};
        var label = String(v.name || v.public_id || '');
        var href = String(v.link || '');
        if (href.charAt(0) === '/' && href.charAt(1) !== '/') {
          var a = document.createElement('a');
          a.setAttribute('href', href);
          a.appendChild(document.createTextNode(label));
          blocked.appendChild(a);
        } else {
          blocked.appendChild(document.createTextNode(label));
        }
      }
      blocked.appendChild(document.createTextNode(archived ? '.' : '. Archive it instead.'));
    } else if (archived) {
      blocked.appendChild(document.createTextNode("Already archived. It has history, so it can't be deleted."));
    } else {
      blocked.appendChild(document.createTextNode((body && body.error) || "This Auction has already run, so it can't be deleted. Archive it instead."));
    }
    blocked.hidden = false;
    if (confirmEl) { confirmEl.hidden = true; }
    if (submitBtn) { submitBtn.hidden = true; }
    if (archiveBtn) { archiveBtn.hidden = archived; }
  }
  function toast(msg, kind) {
    if (window.showToast) { window.showToast(msg, kind); }
  }
  if (delInput) { delInput.addEventListener('input', syncDelete); }
  if (delModal) {
    delModal.addEventListener('click', function (ev) {
      if (ev.target === delModal) { closeDeleteWindow(); return; }
      var t = ev.target;
      if (t && t.closest && t.closest('[data-adel-cancel]')) { closeDeleteWindow(); return; }
      var arch = t && t.closest ? t.closest('[data-adel-archive]') : null;
      if (arch) {
        arch.disabled = true;
        fetch('/api/admin/leadgen/auctions/' + encodeURIComponent(delTarget.id), {
          method: 'PATCH', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({ status: 'archived' })
        }).then(function (r) {
          return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, body: j }; });
        }).then(function (res) {
          if (!res.ok) { arch.disabled = false; showDeleteError((res.body && res.body.error) || 'Archive failed.'); return; }
          closeDeleteWindow();
          toast('Auction archived', 'success');
          window.setTimeout(function () { window.location.reload(); }, 600);
        }).catch(function () { arch.disabled = false; showDeleteError('Network error. The Auction was not archived.'); });
      }
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && delModal && !delModal.hidden) { closeDeleteWindow(); }
    });
  }
  if (delForm) {
    delForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var submitBtn = delPart('data-adel-submit');
      if (!submitBtn || submitBtn.disabled || submitBtn.hidden) { return; }
      submitBtn.disabled = true;
      showDeleteError('');
      fetch('/api/admin/leadgen/auctions/' + encodeURIComponent(delTarget.id) + '?mode=hard', {
        method: 'DELETE', credentials: 'same-origin', headers: { 'Accept': 'application/json' }
      }).then(function (r) {
        return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, status: r.status, body: j }; });
      }).then(function (res) {
        if (res.ok) {
          closeDeleteWindow();
          var row = document.querySelector('tr[data-entity-id="' + delTarget.id + '"]');
          var usageRow = document.querySelector('[data-auction-usage-row="' + delTarget.id + '"]');
          if (row && row.parentNode) { row.parentNode.removeChild(row); }
          if (usageRow && usageRow.parentNode) { usageRow.parentNode.removeChild(usageRow); }
          toast('Auction deleted', 'success');
          window.setTimeout(function () { window.location.reload(); }, 600);
          return;
        }
        if (res.status === 409) { showBlocked(res.body); return; }
        syncDelete();
        showDeleteError((res.body && res.body.error) || ('Delete failed (' + res.status + ').'));
      }).catch(function () {
        syncDelete();
        showDeleteError('Network error. The Auction was not deleted.');
      });
    });
  }

  // Round-4 A-2 kebab rollout (row R4-02/R4-38): Archive/Reactivate are the
  // unrestricted PATCH {status} leg (previously Archive silently DELETEd
  // with no res.ok check at all — a blocked/failed archive reloaded the page
  // with no error shown; fixed here as part of the restructure); Delete is
  // the SEPARATE guarded DELETE (surfaces the server's plain-language 409
  // verbatim); Usage is a new inline expandable panel (mirrors the Sections
  // list's existing pattern, ui-sections.ts SECTION_LIST_SCRIPT). No
  // Duplicate — auctions have no duplicate endpoint.
  document.addEventListener('click', function (ev) {
    var el = ev.target;
    if (!el || !el.getAttribute) { return; }
    var archiveId = el.getAttribute('data-auction-archive');
    if (archiveId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      if (!window.confirm('Archive this Auction?')) { return; }
      fetch('/api/admin/leadgen/auctions/' + encodeURIComponent(archiveId), {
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
    }
    var reactivateId = el.getAttribute('data-auction-reactivate');
    if (reactivateId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      if (!window.confirm('Reactivate this Auction?')) { return; }
      fetch('/api/admin/leadgen/auctions/' + encodeURIComponent(reactivateId), {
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
    var deleteId = el.getAttribute('data-auction-delete');
    if (deleteId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      openDeleteWindow(deleteId, el.getAttribute('data-entity-name') || '', el.getAttribute('data-auction-status') || '', el);
      return;
    }
    var usageId = el.getAttribute('data-auction-usage');
    if (usageId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      var panelRow = document.querySelector('[data-auction-usage-row="' + usageId + '"]');
      if (!panelRow) { return; }
      var wasHidden = panelRow.hidden;
      panelRow.hidden = !wasHidden;
      el.setAttribute('aria-expanded', wasHidden ? 'true' : 'false');
      if (!wasHidden) { return; }
      var panel = panelRow.querySelector('[data-auction-usage-panel]');
      if (!panel || panel.getAttribute('data-loaded') === 'true') { return; }
      panel.appendChild(document.createTextNode('Loading usage\\u2026'));
      fetch('/api/admin/leadgen/auctions/' + encodeURIComponent(usageId) + '/usage', {
        credentials: 'same-origin', headers: { 'Accept': 'application/json' }
      }).then(function (r) { return r.json(); }).then(function (body) {
        var kinds = (body && body.usage && body.usage.kinds) ? body.usage.kinds : [];
        clearChildren(panel);
        panel.setAttribute('data-loaded', 'true');
        var total = 0;
        var ki;
        for (ki = 0; ki < kinds.length; ki++) { total += Number(kinds[ki].count) || 0; }
        if (total === 0) {
          panel.appendChild(document.createTextNode('Not used by any live funnel variant. It can be archived, and deleted if it never ran.'));
          return;
        }
        for (ki = 0; ki < kinds.length; ki++) {
          var kind = kinds[ki];
          if (!kind.count) { continue; }
          var head = document.createElement('p');
          head.appendChild(document.createTextNode('Funnel variants referencing this auction: ' + kind.count));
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

// ---------------------------------------------------------------------------
// New-auction page (§10.1-style create → then editor)
// ---------------------------------------------------------------------------

export async function leadgenAuctionsNewPage(c: UiContext): Promise<Response> {
  // Quote attribution picker feed — any quote is attributable (draft quotes are
  // still being built; the auction attributes to the Quote, not its lifecycle).
  const quotesRes = await apiJsonAll<QuoteOption>(c.env, "/api/admin/leadgen/quotes");
  const quotes = quotesRes.ok ? quotesRes.body.items : [];
  const quoteOptions = quotes
    .map((q) => `<option value="${q.id}">${escapeHtml(q.quote_name)} (${escapeHtml(q.activity)})</option>`)
    .join("");

  const content = `${renderLeadgenTabs("auction")}
<div class="lg-editor-head">
  <a href="/admin/leadgen/auction" class="btn btn-outline">&#8592; Auctions</a>
  <h2 class="lg-editor-title">New Auction</h2>
</div>
<p id="lg-auction-new-error" class="alert alert-error" hidden role="alert"></p>
<div class="card">
  <form id="lg-auction-new-form" novalidate>
    <div class="lg-scalars">
      <div class="form-group">
        <label class="form-label" for="lg-a-name">Auction name *</label>
        <input id="lg-a-name" name="auction_name" class="form-input" required aria-required="true" />
      </div>
      <div class="form-group">
        <label class="form-label" for="lg-a-quote">Quote attribution *</label>
        <select id="lg-a-quote" name="quote_id" class="form-select" required aria-required="true">
          <option value="">Select a Quote…</option>
          ${quoteOptions}
        </select>
      </div>
    </div>
    <div class="form-group">
      <label class="form-label" for="lg-a-type">Auction type *</label>
      <select id="lg-a-type" name="auction_type" class="form-select">
        <option value="static">Static (no provider request)</option>
        <option value="dynamic">Dynamic (provider bids)</option>
      </select>
    </div>
    <button type="submit" id="lg-auction-new-save" class="btn btn-primary">Create Auction</button>
    <span class="form-help">The full winner logic, participating offers, rules, and banner are configured in the editor.</span>
  </form>
</div>`;
  return c.html(
    leadgenPageShell({
      activePath: "/admin/leadgen/auction",
      userEmail: branding(c).userEmail,
      conversionsUiEnabled: branding(c).conversionsUiEnabled,
      content,
      styles: LG_AUCTIONS_STYLES,
      scripts: AUCTION_NEW_SCRIPT,
    }),
  );
}

const AUCTION_NEW_SCRIPT = `
(function () {
  var form = document.getElementById('lg-auction-new-form');
  if (!form) { return; }
  var errBox = document.getElementById('lg-auction-new-error');
  function showErr(text) { if (errBox) { errBox.textContent = text; errBox.hidden = false; } }
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var name = (document.getElementById('lg-a-name').value || '').trim();
    var quoteRaw = (document.getElementById('lg-a-quote').value || '').trim();
    var type = (document.getElementById('lg-a-type').value || 'static').trim();
    if (!name) { showErr('Auction name is required.'); return; }
    if (!quoteRaw) { showErr('Quote attribution is required.'); return; }
    var payload = { auction_name: name, quote_id: parseInt(quoteRaw, 10), auction_type: type };
    var btn = document.getElementById('lg-auction-new-save');
    if (btn) { btn.disabled = true; }
    fetch('/api/admin/leadgen/auctions', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, body: j }; });
    }).then(function (res) {
      if (res.ok && res.body && res.body.public_id) {
        window.location.href = '/admin/leadgen/auction/' + encodeURIComponent(res.body.public_id) + '/edit';
      } else {
        if (btn) { btn.disabled = false; }
        var msg = (res.body && res.body.error) ? res.body.error : 'Create failed.';
        showErr(msg);
      }
    }).catch(function () { if (btn) { btn.disabled = false; } showErr('Network error.'); });
  });
}());
`;

// ---------------------------------------------------------------------------
// Editor page (03 §9.5) — six-tab full-page editor
// ---------------------------------------------------------------------------

function selectField(
  id: string,
  label: string,
  current: string,
  options: ReadonlyArray<[string, string]>,
  dataAttr = "",
): string {
  const opts = options
    .map(([val, text]) => `<option value="${escapeHtml(val)}"${val === current ? " selected" : ""}>${escapeHtml(text)}</option>`)
    .join("");
  return `<div class="form-group">
  <label class="form-label" for="${id}">${escapeHtml(label)}</label>
  <select id="${id}" class="form-select"${dataAttr}>${opts}</select>
</div>`;
}

function numberField(id: string, label: string, value: number, step = "1", min = "0"): string {
  return `<div class="form-group">
  <label class="form-label" for="${id}">${escapeHtml(label)}</label>
  <input id="${id}" type="number" class="form-input" step="${escapeHtml(step)}" min="${escapeHtml(min)}" value="${escapeHtml(String(value))}" />
</div>`;
}

function toggleField(id: string, label: string, ischecked: boolean): string {
  return `<div class="form-group">
  <label class="lg-check"><input type="checkbox" id="${id}"${ischecked ? " checked" : ""} /> ${escapeHtml(label)}</label>
</div>`;
}

// §18.3 floor: BOTH labels + the %-suffix / currency-prefix are rendered; the
// pair for the CURRENT floor_type is shown, the other hidden. The editor script
// toggles them when floor_type changes ("Floor (% of top bid)" `%`-suffixed vs
// "Floor (minimum bid)" currency-prefixed).
function renderFloorField(floorType: string, floorValue: number): string {
  const isPct = floorType !== "absolute_bid";
  return `<div class="form-group" data-floor-group>
  <label class="form-label">
    <span data-floor-label-pct${isPct ? "" : " hidden"}>Floor (% of top bid)</span>
    <span data-floor-label-abs${isPct ? " hidden" : ""}>Floor (minimum bid)</span>
  </label>
  <div class="lg-floor-input">
    <span class="lg-affix" data-floor-prefix${isPct ? " hidden" : ""}>$</span>
    <input id="lg-a-floor-value" type="number" class="form-input" step="0.01" min="0" value="${escapeHtml(String(floorValue))}" />
    <span class="lg-affix" data-floor-suffix${isPct ? "" : " hidden"}>%</span>
  </div>
</div>`;
}

function bannerDesignOptions(current: string): ReadonlyArray<[string, string]> {
  const keys = Object.keys(BANNER_DESIGNS);
  const seen = new Set<string>();
  const opts: Array<[string, string]> = [];
  if (!keys.includes(current)) opts.push([current, `${current} (current)`]);
  for (const k of keys) {
    if (seen.has(k)) continue;
    seen.add(k);
    opts.push([k, k]);
  }
  return opts;
}

function renderSettingsPanel(
  a: Auction, participating: ParticipatingOffer[], quoteName: string | null, quoteOptions: string,
  winnerOptions: readonly DynWinnerLogicOption[],
): string {
  const activeWinner = winnerOptions.find(option => option.key === a.dyn_winner_logic);
  const choices = [...BUILTIN_WINNER_OPTIONS, ...winnerOptions.map<[string, string]>(option => [option.key, option.label])];
  const settingsBlocks = winnerOptions.map(option => {
    const active = option === activeWinner;
    const values = active ? a.dyn_settings_json ?? {} : {};
    return `<div data-dyn-winner="${escapeHtml(option.key)}" data-dyn-values="${escapeHtml(JSON.stringify(values))}"${active ? "" : " hidden"}>${option.settingsHtml ?? ""}</div>`;
  }).join("");
  // mixed_payout_warn (§18.1): the participating set mixes payout types.
  const payoutTypes = Array.from(new Set(participating.map((p) => p.offer_type).filter((t): t is string => typeof t === "string")));
  const mixed = payoutTypes.length > 1;
  const showWarn = a.mixed_payout_warn && mixed;
  const warnBanner = showWarn
    ? `<div class="lg-warn" data-mixed-payout-warn>Mixed payout types (${escapeHtml(payoutTypes.join(", "))}) in the participating set. <code>percentage_of_max</code> compares USD-normalized bids of different payout types — recommend <strong>absolute_bid</strong> (or per-type floors) for a mixed set.</div>`
    : "";

  return `<div class="lg-apanel active" data-panel="settings">
  ${warnBanner}
  <fieldset class="card">
    <legend>Attribution &amp; type</legend>
    <div class="lg-scalars">
      <div class="form-group">
        <label class="form-label" for="lg-a-name">Auction name</label>
        <input id="lg-a-name" class="form-input" value="${escapeHtml(a.auction_name)}" />
      </div>
      <div class="form-group">
        <label class="form-label" for="lg-a-quote">Quote attribution${quoteName ? ` — <span class="form-help">${escapeHtml(quoteName)}</span>` : ""}</label>
        <select id="lg-a-quote" class="form-select">${quoteOptions}</select>
      </div>
    </div>
    <div class="lg-scalars">
      ${selectField("lg-a-type", "Auction type", a.auction_type, [["static", "Static"], ["dynamic", "Dynamic"]], " data-auction-type")}
      ${selectField("lg-a-winner", "Winner logic", activeWinner?.key ?? a.winner_logic, choices, a.dyn_winner_logic ? " data-saved-dyn-winner" : "")}
    </div>${settingsBlocks}
  </fieldset>

  <fieldset class="card">
    <legend>Floor</legend>
    <div class="lg-scalars">
      ${selectField("lg-a-floor-type", "Floor type", a.floor_type, [["percentage_of_max", "Percentage of top bid"], ["absolute_bid", "Absolute bid"]], " data-floor-type")}
      ${renderFloorField(a.floor_type, a.floor_value)}
    </div>
  </fieldset>

  <fieldset class="card">
    <legend>Surfacing, multi-offer &amp; limits</legend>
    <div class="lg-scalars">
      ${selectField("lg-a-multi", "Multi-offer", a.multi_offer, [["disabled", "Disabled (winner only)"], ["enabled", "Enabled (all, bid order)"], ["enabled_unique", "Enabled (unique by carrier)"]])}
      ${selectField("lg-a-render", "Render mode", a.render_mode, [["all_at_once", "All at once"], ["progressive", "Progressive"]])}
    </div>
    ${toggleField("lg-a-surface-static", "Surface static/CPL-bid offers alongside the winner", a.surface_static_bid_offers)}
    <div class="lg-scalars">
      ${numberField("lg-a-slots", "Banner slots count", a.banner_slots_count)}
      ${numberField("lg-a-max-per-offer", "Max carriers per offer", a.max_carriers_per_offer)}
    </div>
    <div class="lg-scalars">
      ${numberField("lg-a-max-total", "Max total carriers", a.max_total_carriers)}
      ${numberField("lg-a-timeout", "Provider timeout (ms)", a.timeout_ms, "1", "0")}
    </div>
  </fieldset>

  <fieldset class="card">
    <legend>Backfill</legend>
    <div class="lg-scalars">
      ${selectField("lg-a-backfill", "Backfill", a.backfill, [["disabled", "Disabled"], ["enabled", "Enabled"], ["enabled_unique", "Enabled (unique by carrier)"]])}
      ${selectField("lg-a-backfill-trigger", "Backfill trigger", a.backfill_trigger, [["on_slot_exhaustion", "On slot exhaustion"], ["on_click", "On click"], ["on_dismiss", "On dismiss"]])}
    </div>
    ${numberField("lg-a-backfill-source", "Backfill source offer id (blank/0 = all remaining)", a.backfill_source_offer_id ?? 0, "1", "0")}
  </fieldset>

  <fieldset class="card">
    <legend>Remove-clicked &amp; normalization</legend>
    ${toggleField("lg-a-remove-clicked", "Remove clicked offers", a.remove_clicked_offers)}
    <div class="lg-scalars">
      ${selectField("lg-a-removal-scope", "Removal scope", a.removal_scope, [["offer", "Offer (whole clicked offer)"], ["carrier", "Carrier (only the clicked carrier)"]])}
      ${numberField("lg-a-norm-version", "Carrier normalization version", a.carrier_normalization_version, "1", "1")}
    </div>
  </fieldset>

  <fieldset class="card">
    <legend>Banner design &amp; warnings</legend>
    <div class="lg-scalars">
      ${selectField("lg-a-banner-design", "Banner design", a.banner_design_id, bannerDesignOptions(a.banner_design_id))}
      ${toggleField("lg-a-mixed-warn", "Warn on mixed payout types", a.mixed_payout_warn)}
    </div>
  </fieldset>
</div>`;
}

function renderParticipatingRow(p: ParticipatingOffer): string {
  const schemaV = p.schema_version === null || p.schema_version === undefined ? EM_DASH : `v${p.schema_version}`;
  const lastTest = p.last_test_status ?? "untested";
  return `<div class="lg-part-row" data-placement-id="${p.offer_placement_id}" data-offer-id="${p.offer_id}" data-offer-public-id="${escapeHtml(p.offer_public_id ?? "")}">
  <span class="lg-grow" data-offer-name>${escapeHtml(p.offer_name ?? String(p.offer_id))}</span>
  <span class="form-help">${escapeHtml(p.provider ?? "")}</span>
  <span class="form-help" data-offer-type>${escapeHtml(p.offer_type ?? "")}</span>
  ${statusBadge(p.offer_status ?? "active")}
  <span class="form-help" title="Cap">${p.cap_enabled ? "cap on" : "no cap"}</span>
  <span class="form-help" title="Schema version">${escapeHtml(schemaV)}</span>
  <span class="form-help" data-last-test title="Last test">${escapeHtml(lastTest)}</span>
  <label class="lg-static-only form-help">order <input type="number" class="form-input" data-static-order min="0" step="1" value="${p.static_order === null ? "" : escapeHtml(String(p.static_order))}" style="width:70px" /></label>
  <label class="lg-static-only form-help">bid <input type="number" class="form-input" data-static-bid min="0" step="0.01" value="${p.static_bid_override === null ? "" : escapeHtml(String(p.static_bid_override))}" style="width:80px" /></label>
  <label class="lg-check"><input type="checkbox" data-part-enabled${p.enabled ? " checked" : ""} /> enabled</label>
  <button type="button" class="btn btn-sm btn-danger" data-remove-participating>Remove</button>
</div>`;
}

function renderParticipatingPanel(a: LeadgenAuctionApi, participating: ParticipatingOffer[], activity: string, verticals: string[]): string {
  const rows = participating.map(renderParticipatingRow).join("");
  const empty = participating.length === 0 ? `<p class="form-help" data-participating-empty>No participating offers yet — search and add offers matching the Quote's activity/vertical.</p>` : "";
  const vertOptions = verticals.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
  return `<div class="lg-apanel" data-panel="participating">
  <div class="card">
    <h3>Participating Offers</h3>
    <div class="toolbar" data-offer-picker data-activity="${escapeHtml(activity)}">
      <input type="search" id="lg-a-offer-search" class="form-input" placeholder="Search offers…" aria-label="Search offers to add" />
      <select id="lg-a-offer-vertical" class="form-select" aria-label="Filter by vertical"><option value="">Any vertical</option>${vertOptions}</select>
      <button type="button" class="btn btn-secondary" id="lg-a-offer-search-btn">Search</button>
    </div>
    <ul id="lg-a-offer-results" class="lg-picker-results" aria-live="polite"></ul>
    <div id="lg-a-participating-list" class="lg-auction-${escapeHtml(a.auction_type)}">
      ${empty}${rows}
    </div>
    <button type="button" class="btn btn-primary" id="lg-a-participating-save">Save participating offers</button>
    <p id="lg-a-participating-msg" class="form-help" hidden></p>
    <p class="form-help" data-eligibility-note>Ineligible dynamic offers do not block saving this auction (drafts may reference not-yet-ready offers), but they block activating any Quote this auction serves.</p>
  </div>
</div>`;
}

// 0062: "50% of traffic" — the share a rule (or waterfall) applies to.
function shareLabel(pct: number | null): string {
  return pct === null ? "all traffic" : `${Number(pct.toFixed(2))}% of traffic`;
}

// Offer names by offer id, from the participating set (one offer may take part
// with several placements — the name is the same).
function offerNamesById(participating: ParticipatingOffer[]): Map<number, string> {
  const names = new Map<number, string>();
  for (const p of participating) {
    if (!names.has(p.offer_id)) names.set(p.offer_id, p.offer_name ?? `offer ${p.offer_id}`);
  }
  return names;
}

// The offers the auction really runs: an enabled participation of an active
// offer (the engine's loader rule). A waterfall skips every other offer.
function liveOfferIds(participating: ParticipatingOffer[]): Set<number> {
  const live = new Set<number>();
  for (const p of participating) if (p.enabled && (p.offer_status ?? "active") === "active") live.add(p.offer_id);
  return live;
}

function tierOfferList(offerIds: readonly number[], names: Map<number, string>, live: Set<number>): string {
  return offerIds
    .map((id) => {
      const name = names.get(id);
      if (name === undefined) return `<span class="form-help">offer ${id} (no longer participating — skipped)</span>`;
      if (!live.has(id)) return `${escapeHtml(name)} <span class="form-help">(not running in this auction — skipped)</span>`;
      return escapeHtml(name);
    })
    .join(" + ");
}

// OWNER 2026-10-01 (PM: "create effective ruling"): a rule's IF in words, with
// the builder's own sentence ("Matches when Industry is Retail."); the raw
// JSON only when the stored shape is beyond the builder.
function ifSentence(conditions: unknown, fields: readonly RuleBuilderField[]): string {
  const parsed = parseStoredConditions(conditions);
  if (!parsed.ok) return `<code>${escapeHtml(JSON.stringify(conditions ?? {}))}</code>`;
  const byField = new Map(fields.map((f) => [f.internal_field, f]));
  const text = conditionsSentence(
    parsed.rows,
    (field) => byField.get(field)?.label ?? field,
    // the field's own answer words; a date / time reads "1 Oct 2026" / "9:30"
    (field, value) => ruleValueText(byField.get(field), value),
  );
  return escapeHtml(text);
}

// OWNER 2026-10-01: switch a rule off and on without deleting it.
function ruleToggleButton(r: LeadgenAuctionRuleApi): string {
  return `<button type="button" class="btn btn-sm btn-secondary" data-toggle-rule="${escapeHtml(r.public_id)}" data-rule-enabled="${r.enabled ? "1" : "0"}">${r.enabled ? "Disable" : "Enable"}</button>`;
}

// F15 (owner 2026-10-04): change a rule in place. "Edit rule" loads the rule's
// saved values (the #lg-a-rules-data blob below) into the "Add a rule" form,
// whose "Save changes" sends PATCH …/rules/:rule_id — the rule keeps its id and
// is never deleted and re-added.
function ruleEditButton(r: LeadgenAuctionRuleApi): string {
  return `<button type="button" class="btn btn-sm btn-secondary" data-edit-rule="${escapeHtml(r.public_id)}">Edit rule</button>`;
}

// The saved values "Edit rule" puts back into the form, keyed by the rule's
// public id. `<` is escaped so the JSON can never close its script tag.
function rulesEditData(rules: LeadgenAuctionRuleApi[]): string {
  const data: Record<string, unknown> = {};
  for (const r of rules) {
    data[r.public_id] = {
      rule_level: r.rule_level,
      action: r.action,
      priority: r.priority,
      traffic_share_pct: r.traffic_share_pct,
      tiers: (r.tiers ?? []).map((t) => t.offer_ids),
      target_offer_id: r.target_offer_id,
      carrier_match_json: r.carrier_match_json ?? null,
      conditions_json: r.conditions_json ?? { groups: [] },
      strictly_override: Boolean(r.strictly_override),
      enabled: Boolean(r.enabled),
    };
  }
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function renderWaterfallRow(r: LeadgenAuctionRuleApi, names: Map<number, string>, live: Set<number>, fields: readonly RuleBuilderField[]): string {
  const conditions = JSON.stringify(r.conditions_json ?? {});
  const tiers = r.tiers ?? [];
  const tierItems = tiers
    .map((t, i) => {
      const together = t.offer_ids.length > 1 ? ` <span class="form-help">(shown together)</span>` : "";
      return `<li data-waterfall-tier="${i + 1}">Tier ${i + 1}: ${tierOfferList(t.offer_ids, names, live)}${together}</li>`;
    })
    .join("");
  const hasConditions = (r.conditions_json?.groups ?? []).length > 0;
  return `<div class="lg-rule-row" data-rule-id="${escapeHtml(r.public_id)}" data-rule-level="offer" data-rule-action="waterfall">
  <div class="lg-rule-grid">
    <span><strong>Waterfall</strong></span>
    <span data-rule-share>${escapeHtml(shareLabel(r.traffic_share_pct))}</span>
    <span>priority ${r.priority}${r.enabled ? "" : " · disabled"}</span>
  </div>
  <ol class="lg-waterfall-tiers" data-waterfall-tiers>${tierItems}</ol>
  <p class="form-help">${hasConditions ? `Only visitors matching: ${ifSentence(r.conditions_json, fields)} The rest of this share gets the normal auction.` : "Every visitor in this share."}</p>
  ${ruleToggleButton(r)}
  ${ruleEditButton(r)}
  <button type="button" class="btn btn-sm btn-danger" data-delete-rule="${escapeHtml(r.public_id)}">Delete rule</button>
</div>`;
}

// PM follow-up (2026-10-02, "THEN shows raw words like include_only"): the
// action in the operator's words. include_only / allow_list are one action
// and exclude / block_list another (auction-rules.ts INCLUDE/EXCLUDE_ACTIONS);
// the list says what happens to THIS rule's offers or carriers.
const RULE_LEVEL_WORDS: Record<string, string> = { offer: "Offer-level", tier: "Tier-level", carrier: "Carrier-level" };
function ruleThenWords(level: string, action: string): string {
  const show = action === "include_only" || action === "allow_list";
  const hide = action === "exclude" || action === "block_list";
  if (!show && !hide) return action;
  if (level === "tier") return show ? "show only these offers, together" : "hide these offers";
  if (level === "carrier") return show ? "show only the matching carriers" : "hide the matching carriers";
  return show ? "show only this offer" : "hide this offer";
}

function renderRuleRow(r: LeadgenAuctionRuleApi, names: Map<number, string>, live: Set<number>, fields: readonly RuleBuilderField[]): string {
  const conditions = JSON.stringify(r.conditions_json ?? { groups: [] });
  const carrierMatch = r.carrier_match_json === null || r.carrier_match_json === undefined ? "" : JSON.stringify(r.carrier_match_json);
  return `<div class="lg-rule-row" data-rule-id="${escapeHtml(r.public_id)}" data-rule-level="${escapeHtml(r.rule_level)}">
  <div class="lg-rule-grid">
    <span><strong>${escapeHtml(RULE_LEVEL_WORDS[r.rule_level] ?? r.rule_level)}</strong> rule</span>
    <span data-rule-then>THEN <strong>${escapeHtml(ruleThenWords(r.rule_level, r.action))}</strong></span>
    <span>priority ${r.priority}${r.strictly_override ? " · overrides other rules" : ""}${r.enabled ? "" : " · disabled"}${r.traffic_share_pct !== null ? ` · <span data-rule-share>${escapeHtml(shareLabel(r.traffic_share_pct))}</span>` : ""}</span>
  </div>
  ${
    r.rule_level === "tier"
      ? `<p class="form-help" data-rule-tier-offers>offers: ${tierOfferList(r.tiers?.[0]?.offer_ids ?? [], names, live)} ${r.action === "include_only" || r.action === "allow_list" ? "(shown together)" : "(hidden)"}</p>`
      : r.rule_level === "offer"
        ? `<p class="form-help" data-rule-target>offer: ${r.target_offer_id === null ? EM_DASH : tierOfferList([r.target_offer_id], names, live)}</p>`
        : `<p class="form-help">carrier match: <code>${escapeHtml(carrierMatch || "{}")}</code></p>`
  }
  <p class="form-help">IF: ${ifSentence(r.conditions_json, fields)}</p>
  ${ruleToggleButton(r)}
  ${ruleEditButton(r)}
  <button type="button" class="btn btn-sm btn-danger" data-delete-rule="${escapeHtml(r.public_id)}">Delete rule</button>
</div>`;
}

// OWNER 2026-10-01: how much of the traffic the enabled waterfalls take.
function renderWaterfallCoverage(waterfalls: LeadgenAuctionRuleApi[]): string {
  const enabled = waterfalls.filter((w) => w.enabled && w.traffic_share_pct !== null);
  if (enabled.length === 0) return "";
  const coveredBp = enabled.reduce((sum, w) => sum + Math.round((w.traffic_share_pct ?? 0) * 100), 0);
  const covered = coveredBp / 100;
  const rest = (10000 - coveredBp) / 100;
  return `<p class="form-help" data-waterfall-coverage>Waterfalls cover <strong>${covered}%</strong> of traffic${rest > 0 ? `; the other ${rest}% get the normal auction` : ""}. Each visitor keeps the same path for their whole session.</p>`;
}

function renderTierTemplate(participating: ParticipatingOffer[]): string {
  const live = liveOfferIds(participating);
  const names = new Map([...offerNamesById(participating)].filter(([id]) => live.has(id)));
  const types = new Map<number, string>();
  for (const p of participating) if (!types.has(p.offer_id)) types.set(p.offer_id, p.offer_type ?? "");
  const boxes = [...names.entries()]
    .map(([id, name]) => `<label class="lg-check"><input type="checkbox" data-tier-offer value="${id}" /> ${escapeHtml(name)}${types.get(id) ? ` <span class="form-help">${escapeHtml(types.get(id) ?? "")}</span>` : ""}</label>`)
    .join("");
  const offers = boxes === "" ? `<p class="form-help">Add (or enable) participating offers first (Participating Offers tab).</p>` : boxes;
  return `<template id="lg-r-tier-template"><div class="lg-tier" data-tier>
  <div class="lg-tier-head"><strong data-tier-label>Tier 1</strong><button type="button" class="btn btn-sm btn-secondary" data-tier-remove>Remove tier</button></div>
  <div class="lg-tier-offers">${offers}</div>
</div></template>`;
}

// OWNER 2026-10-01 (PM): pick offers by NAME — the old "Target offer id" was
// a number box that dropped the letters of a pasted "lgo_…" id.
function liveOfferOptions(participating: ParticipatingOffer[]): Array<[number, string]> {
  const live = liveOfferIds(participating);
  return [...offerNamesById(participating)].filter(([id]) => live.has(id));
}

function renderRulesPanel(rules: LeadgenAuctionRuleApi[], participating: ParticipatingOffer[], fields: readonly RuleBuilderField[] = [], fieldsFailed = false): string {
  const names = offerNamesById(participating);
  const live = liveOfferIds(participating);
  const waterfalls = rules.filter((r) => r.action === "waterfall");
  const offerRules = rules.filter((r) => r.rule_level === "offer" && r.action !== "waterfall");
  const tierRules = rules.filter((r) => r.rule_level === "tier");
  const carrierRules = rules.filter((r) => r.rule_level === "carrier");
  const row = (r: LeadgenAuctionRuleApi): string => renderRuleRow(r, names, live, fields);
  const offerChoices = liveOfferOptions(participating);
  const targetOptions = offerChoices.map(([id, name]) => `<option value="${id}">${escapeHtml(name)}</option>`).join("");
  const groupBoxes = offerChoices
    .map(([id, name]) => `<label class="lg-check"><input type="checkbox" data-tier-group-offer value="${id}" /> ${escapeHtml(name)}</label>`)
    .join("");
  // `<` can never close the carrier script tag.
  const fieldsJson = JSON.stringify(fields).replace(/</g, "\\u003c");
  const rulesHtml =
    rules.length === 0
      ? `<p class="form-help" data-rules-empty>No rules yet.</p>`
      : `${waterfalls.length > 0 ? `<h4>Waterfalls</h4>${renderWaterfallCoverage(waterfalls)}${waterfalls.map((w) => renderWaterfallRow(w, names, live, fields)).join("")}` : ""}
${tierRules.length > 0 ? `<h4>Tier-level</h4>${tierRules.map(row).join("")}` : ""}
<h4>Offer-level</h4>${offerRules.map(row).join("") || `<p class="form-help">None.</p>`}
<h4>Carrier-level</h4>${carrierRules.map(row).join("") || `<p class="form-help">None.</p>`}`;
  return `<div class="lg-apanel" data-panel="rules">
  <div class="card">
    <h3>Rules — IF/THEN for offers, tiers and carriers</h3>
    <div id="lg-a-rules-list">${rulesHtml}</div>
    <script type="application/json" id="lg-a-rules-data">${rulesEditData(rules)}</script>
    <p id="lg-a-rules-msg" class="form-help" hidden></p>
  </div>
  <div class="card" id="lg-a-rule-builder">
    <h4 id="lg-a-rule-heading">Add a rule</h4>
    <div class="lg-rule-grid">
      <div class="form-group" data-rule-level-field>
        <label class="form-label" for="lg-r-level">Rule level</label>
        <select id="lg-r-level" class="form-select" data-rule-level-select><option value="offer">Offer-level</option><option value="tier">Tier-level (a group of offers)</option><option value="carrier">Carrier-level</option></select>
      </div>
      <div class="form-group">
        <label class="form-label" for="lg-r-action">THEN action</label>
        <select id="lg-r-action" class="form-select"><option value="include_only">Show only</option><option value="exclude">Hide</option><option value="allow_list">Allow list (same as Show only)</option><option value="block_list">Block list (same as Hide)</option><option value="waterfall">Waterfall — offer tiers</option></select>
      </div>
      <div class="form-group">
        <label class="form-label" for="lg-r-priority">Priority</label>
        <input id="lg-r-priority" type="number" class="form-input" step="1" value="100" />
      </div>
    </div>
    <div class="form-group">
      <label class="form-label" for="lg-r-share">Share of traffic (%)</label>
      <input id="lg-r-share" type="number" class="form-input" min="0.01" max="100" step="0.01" placeholder="all traffic" />
      <p class="form-help" data-rule-share-help>Leave blank to apply to all traffic. Each visitor keeps the same share for their whole session.</p>
    </div>
    <div class="form-group" data-rule-waterfall-field hidden>
      <label class="form-label">Tiers — the visitor sees the first tier that shows a result</label>
      <p class="form-help">Tier 2 is only called if Tier 1 shows nothing, and so on. An offer counts only if the visitor meets its own rules (regions, cap, the rules above). A tier with several offers shows them together, like an offerwall. The waterfalls of an auction split its traffic: together they cover at most 100%.</p>
      <div id="lg-r-tiers" data-waterfall-tiers-editor></div>
      <button type="button" class="btn btn-sm btn-secondary" id="lg-r-tier-add">+ Add tier</button>
      ${renderTierTemplate(participating)}
    </div>
    <div class="form-group" data-rule-offer-field>
      <label class="form-label" for="lg-r-target-offer">Target offer</label>
      <select id="lg-r-target-offer" class="form-select"><option value="">${offerChoices.length > 0 ? "— choose an offer —" : "Add participating offers first"}</option>${targetOptions}</select>
    </div>
    <div class="form-group" data-rule-tier-field hidden>
      <label class="form-label">Tier offers</label>
      <p class="form-help">When the conditions match: <strong>Show only</strong> shows only these offers, all together (like an offerwall); <strong>Hide</strong> hides them.</p>
      <div class="lg-tier-offers" data-tier-group-offers>${groupBoxes || `<p class="form-help">Add (or enable) participating offers first (Participating Offers tab).</p>`}</div>
    </div>
    <div class="form-group" data-rule-carrier-field hidden>
      <label class="form-label" for="lg-r-carrier-match">Carrier match JSON (carrier-level)</label>
      <textarea id="lg-r-carrier-match" class="form-input" rows="2" placeholder='{"carrier_keys":["acme"]}'></textarea>
    </div>
    <div class="form-group">
      <label class="form-label">IF — conditions</label>
      <p class="form-help">Pick a funnel question and its answer, or a visitor fact (state, OS, UTM, FB placement, date, time of day). No conditions = always.</p>
      ${fieldsFailed ? `<p class="alert alert-error" data-rule-fields-error>Could not load this auction's funnel questions — reload the page to try again.</p>` : ""}
      <div id="lg-r-cond-mount" data-rule-cond-mount></div>
      <input type="hidden" id="lg-r-conditions" value='{"groups":[]}' />
      <script type="application/json" id="lg-r-cond-fields">${fieldsJson}</script>
    </div>
    <label class="lg-check" data-rule-strictly-field><input type="checkbox" id="lg-r-strictly" /> Overrides other rules</label>
    <label class="lg-check"><input type="checkbox" id="lg-r-enabled" checked /> enabled</label>
    <div><button type="button" class="btn btn-primary" id="lg-a-rule-add">Add rule</button> <button type="button" class="btn btn-outline" id="lg-a-rule-cancel" hidden>Cancel</button></div>
    <p id="lg-a-rule-msg" class="form-help" hidden></p>
  </div>
</div>`;
}

function renderBannerPanel(banner: BannerConfig): string {
  const mode = banner.mode === "manual" ? "manual" : "automatic";
  const fieldMap = (banner.field_map_json && typeof banner.field_map_json === "object") ? (banner.field_map_json as Record<string, unknown>) : {};
  const config = (banner.banner_config_json && typeof banner.banner_config_json === "object") ? (banner.banner_config_json as Record<string, unknown>) : {};
  const cfg = (key: string): string => {
    const v = config[key];
    return typeof v === "string" ? v : "";
  };
  const fieldMapRows = CANONICAL_CARRIER_FIELDS.map((field) => {
    const slot = typeof fieldMap[field] === "string" ? (fieldMap[field] as string) : "";
    return `<div class="lg-fieldmap-row">
    <span class="lg-fieldmap-key">${escapeHtml(field)}</span>
    <input class="form-input" data-fieldmap-key="${escapeHtml(field)}" placeholder="banner slot id (blank = unmapped)" value="${escapeHtml(slot)}" />
  </div>`;
  }).join("");
  return `<div class="lg-apanel" data-panel="banner">
  <div class="card">
    <h3>Banner builder</h3>
    <div class="form-group">
      <label class="form-label">Mode</label>
      <label class="lg-check"><input type="radio" name="lg-banner-mode" value="manual" data-banner-mode${mode === "manual" ? " checked" : ""} /> Manual (static banner_config_json)</label>
      <label class="lg-check"><input type="radio" name="lg-banner-mode" value="automatic" data-banner-mode${mode === "automatic" ? " checked" : ""} /> Automatic (canonical Carrier field → slot map)</label>
    </div>

    <div class="lg-banner-mode-panel${mode === "manual" ? " active" : ""}" data-banner-panel="manual">
      <div class="lg-scalars">
        <div class="form-group"><label class="form-label" for="lg-b-headline">Headline</label><input id="lg-b-headline" class="form-input" data-banner-config="headline" value="${escapeHtml(cfg("headline"))}" /></div>
        <div class="form-group"><label class="form-label" for="lg-b-subheadline">Subheadline</label><input id="lg-b-subheadline" class="form-input" data-banner-config="subheadline" value="${escapeHtml(cfg("subheadline"))}" /></div>
      </div>
      <div class="lg-scalars">
        <div class="form-group"><label class="form-label" for="lg-b-logo">Logo URL</label><input id="lg-b-logo" class="form-input" data-banner-config="logo" value="${escapeHtml(cfg("logo"))}" /></div>
        <div class="form-group"><label class="form-label" for="lg-b-legal">Legal</label><input id="lg-b-legal" class="form-input" data-banner-config="legal" value="${escapeHtml(cfg("legal"))}" /></div>
      </div>
    </div>

    <div class="lg-banner-mode-panel${mode === "automatic" ? " active" : ""}" data-banner-panel="automatic">
      <p class="form-help">Maps ONLY the canonical normalized Carrier fields → banner slot ids. Saved provider sample responses configure each Offer's parser, not raw auction maps.</p>
      <div id="lg-a-fieldmap">${fieldMapRows}</div>
    </div>

    <div class="lg-scalars">
      <div class="form-group"><label class="form-label" for="lg-b-cta">Button text</label><input id="lg-b-cta" class="form-input" data-banner-config="cta" placeholder="VIEW MY RATE" value="${escapeHtml(cfg("cta"))}" /><p class="form-help">Shown on every card, in both modes. Blank uses VIEW MY RATE.</p></div>
      <div class="form-group"><label class="form-label" for="lg-b-badge">Winner badge text</label><input id="lg-b-badge" class="form-input" data-banner-config="badge" placeholder="BEST MATCH FOR YOU" value="${escapeHtml(cfg("badge"))}" /><p class="form-help">The pill on the top card only. Blank uses BEST MATCH FOR YOU.</p></div>
    </div>

    <button type="button" class="btn btn-primary" id="lg-a-banner-save">Save banner</button>
    <p id="lg-a-banner-msg" class="form-help" hidden></p>
  </div>
</div>`;
}

// §7.6 (S1) simulate trace — a DRY-RUN readout. POSTs sample answers/context
// to /auctions/:id/simulate and renders, per considered offer, the additive
// fields: redacted payload_preview (pretty), parser id + carrier parse
// version, expected response fields, placement id used, and the eligibility
// verdict + exclusion reason (via the reused eligibilityLabel). Nothing is
// WRITTEN in dry-run (no logs, revenue or cap increments) — but the
// staging-environment carrier resolve DOES fire (DEV-40 MAJOR-5), so the
// note must not claim "no provider calls".
// PM follow-up (review): the funnel whose rules a simulation runs — a real
// visitor always comes through one, and its Eligibility / disqualification /
// redirect rules decide before any offer is asked.
interface SimFunnel {
  funnel_variant_id: string;
  variant_label: string | null;
  funnel_name: string | null;
  quote_name: string | null;
}

function renderSimulatorPanel(rules: LeadgenAuctionRuleApi[], participating: ParticipatingOffer[], funnels: readonly SimFunnel[] = []): string {
  const funnelPicker =
    funnels.length === 0
      ? ""
      : `<div class="form-group">
      <label class="form-label" for="lg-sim-funnel">Funnel</label>
      <select id="lg-sim-funnel" class="form-select" data-sim-funnel>
        ${funnels
          .map((f) => {
            // "Home Insurance | Match" already names its quote — no "Home Insurance — Home Insurance | Match"
            const quote = (f.quote_name ?? "").trim();
            const funnel = (f.funnel_name ?? "").trim();
            const name = (funnel !== "" && quote !== "" && !funnel.toLowerCase().startsWith(quote.toLowerCase()) ? `${quote} — ${funnel}` : funnel || quote) || f.funnel_variant_id;
            return `<option value="${escapeHtml(f.funnel_variant_id)}">${escapeHtml(f.variant_label ? `${name} (variant ${f.variant_label})` : name)}</option>`;
          })
          .join("")}
        <option value="none">No funnel (auction rules only)</option>
      </select>
      <p class="form-help">The funnel's own rules (Eligibility, disqualification, redirects) run first, like for a real visitor.</p>
    </div>`;
  // 0062: pick the waterfall path to simulate (only shown when there is one).
  const names = offerNamesById(participating);
  const waterfalls = rules.filter((r) => r.action === "waterfall" && r.enabled);
  const waterfallPicker =
    waterfalls.length === 0
      ? ""
      : `<div class="form-group">
      <label class="form-label" for="lg-sim-waterfall">Waterfall path</label>
      <select id="lg-sim-waterfall" class="form-select" data-sim-waterfall>
        <option value="auto">By visitor share (like a new visitor)</option>
        ${waterfalls
          .map((w) => {
            const path = (w.tiers ?? []).map((t) => t.offer_ids.map((id) => names.get(id) ?? `offer ${id}`).join(" + ")).join(" → ");
            return `<option value="${escapeHtml(w.public_id)}">${escapeHtml(`${shareLabel(w.traffic_share_pct)}: ${path}`)}</option>`;
          })
          .join("")}
        <option value="none">Normal auction (no waterfall)</option>
      </select>
    </div>`;
  return `<div class="lg-apanel" data-panel="simulator">
  <div class="card">
    <h3>Simulator (dry-run)</h3>
    <p class="form-help" data-simulator-dryrun>Dry-run explainability trace against sample answers. No writes; staging-only carrier resolve.</p>
    ${funnelPicker}
    ${waterfallPicker}
    <div class="form-group">
      <label class="form-label" for="lg-sim-answers">Sample answers (JSON, optional)</label>
      <textarea id="lg-sim-answers" class="form-textarea" rows="4" data-sim-answers placeholder='{"zip":"90210"}' aria-label="Sample answers JSON"></textarea>
    </div>
    <div class="form-group">
      <label class="form-label" for="lg-sim-context">Request context (JSON, optional)</label>
      <textarea id="lg-sim-context" class="form-textarea" rows="2" data-sim-context placeholder='{"state":"CA"}' aria-label="Request context JSON"></textarea>
    </div>
    <button type="button" class="btn btn-primary" id="lg-a-simulate">Run simulation (dry-run)</button>
    <p id="lg-sim-msg" class="form-help" hidden></p>
    <div id="lg-sim-results" data-simulate-results hidden></div>
  </div>
</div>`;
}

function renderAnalyticsPanel(): string {
  return `<div class="lg-apanel" data-panel="analytics">
  <div class="card">
    <h3>Auction analytics</h3>
    <div class="table-wrapper">
      <table class="table" id="lg-a-analytics-table" aria-label="Auction analytics">
        <thead><tr>
          <th scope="col">Auctions</th><th scope="col" class="lg-num">Impressions</th><th scope="col" class="lg-num">Avg imp/auction</th>
          <th scope="col" class="lg-num">Avg bid</th><th scope="col" class="lg-num">Avg RPC</th><th scope="col" class="lg-num">Avg clicks/auction</th>
          <th scope="col" class="lg-num">Fill rate</th><th scope="col" class="lg-num">Unfilled rate</th><th scope="col" class="lg-num">Timeout rate</th>
          <th scope="col" class="lg-num">Below-floor rate</th><th scope="col" class="lg-num">Malformed rate</th><th scope="col" class="lg-num">No-bid rate</th>
          <th scope="col" class="lg-num">Carrier CTR</th><th scope="col" class="lg-num">Avg latency</th><th scope="col" class="lg-num">Provider error rate</th><th scope="col" class="lg-num">Revenue</th>
        </tr></thead>
        <tbody id="lg-a-analytics-body"><tr><td colspan="16" class="form-help">Loading…</td></tr></tbody>
      </table>
    </div>
  </div>
</div>`;
}

function auctionDataBlob(a: LeadgenAuctionApi): string {
  const data = { auction_public_id: a.public_id, auction_id: a.id, auction_type: a.auction_type };
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function auctionEditorHtml(
  a: Auction,
  participating: ParticipatingOffer[],
  rules: LeadgenAuctionRuleApi[],
  banner: BannerConfig,
  quoteName: string | null,
  quoteOptions: string,
  activity: string,
  verticals: string[],
  brand: LeadgenBranding,
  relocatedQuotes: RelocatedRuleQuote[],
  defaultQuotePublicId: string | null,
  ruleFields: RuleBuilderField[] | null = [],
  simFunnels: readonly SimFunnel[] = [],
): string {
  const winnerOptions = additionalWinnerOptions();
  const head = `<div class="lg-editor-head">
    <a href="/admin/leadgen/auction" class="btn btn-outline">&#8592; Auctions</a>
    <h2 class="lg-editor-title">${escapeHtml(a.auction_name)}</h2>
    <code class="lg-editor-pubid">${escapeHtml(a.public_id)}</code>${statusBadge(a.status)}
    <span class="lg-editor-spacer"></span>
    <button type="button" id="lg-a-save" class="btn btn-primary">Save settings</button>
  </div>`;

  const subtabs = `<nav class="lg-atabs" aria-label="Auction editor tabs">
  <button type="button" class="lg-atab active" data-tab="settings">Settings</button>
  <button type="button" class="lg-atab" data-tab="participating">Participating Offers</button>
  <button type="button" class="lg-atab" data-tab="rules">Rules</button>
  <button type="button" class="lg-atab" data-tab="banner">Banner builder</button>
  <button type="button" class="lg-atab" data-tab="simulator">Simulator</button>
  <button type="button" class="lg-atab" data-tab="analytics">Analytics</button>
</nav>`;

  const content = `${renderLeadgenTabs("auction")}
<div id="lg-auction-editor" data-auction-id="${a.id}" data-auction-public-id="${escapeHtml(a.public_id)}" data-auction-type="${escapeHtml(a.auction_type)}">
  ${head}
  <p id="lg-auction-error" class="alert alert-error" hidden role="alert"></p>
  <p id="lg-auction-ok" class="alert alert-success" hidden role="status"></p>
  ${subtabs}
  ${renderSettingsPanel(a, participating, quoteName, quoteOptions, winnerOptions)}
  ${renderParticipatingPanel(a, participating, activity, verticals)}
  ${renderRulesPanel(rules, participating, ruleFields ?? [], ruleFields === null)}
  ${renderRelocatedFunnelRulesPanel(relocatedQuotes, defaultQuotePublicId)}
  ${renderBannerPanel(banner)}
  ${renderSimulatorPanel(rules, participating, simFunnels)}
  ${renderAnalyticsPanel()}
  <script type="application/json" id="lg-auction-data">${auctionDataBlob(a)}</script>
</div>`;

  return leadgenPageShell({
    activePath: "/admin/leadgen/auction",
    userEmail: brand.userEmail,
    conversionsUiEnabled: brand.conversionsUiEnabled,
    content,
    styles: LG_AUCTIONS_STYLES,
    // §13-D5: RULES_BUILDER_SCRIPT (window.lgRulesBuilder, the shared §21.4
    // condition builder) + RELOCATED_RULES_SCRIPT (the relocated editor's OWN
    // picker + REST-driven CRUD) power the panel mounted above.
    scripts: auctionEditorScript(winnerOptions.length > 0 || a.dyn_winner_logic != null) + RULES_BUILDER_SCRIPT + RELOCATED_RULES_SCRIPT,
  });
}

function auctionNotFoundPage(brand: LeadgenBranding): string {
  const content = `${renderLeadgenTabs("auction")}
<div class="card"><div class="empty-state">
  <p>Auction not found.</p>
  <a href="/admin/leadgen/auction" class="btn btn-primary">Back to Auctions</a>
</div></div>`;
  return leadgenPageShell({
    activePath: "/admin/leadgen/auction",
    userEmail: brand.userEmail,
    conversionsUiEnabled: brand.conversionsUiEnabled,
    content,
    styles: LG_AUCTIONS_STYLES,
  });
}

function parseVerticals(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === "string");
  return [];
}

export async function leadgenAuctionEditorPage(c: UiContext): Promise<Response> {
  const idParam = c.req.param("id") ?? "";
  const auctionRes = await apiJson<Auction>(c.env, `/api/admin/leadgen/auctions/${encodeURIComponent(idParam)}`);
  if (!auctionRes.ok) return c.html(auctionNotFoundPage(branding(c)), 404);
  const a = auctionRes.body;

  const encoded = encodeURIComponent(a.public_id);
  const offersRes = await apiJson<{ items: ParticipatingOffer[] }>(c.env, `/api/admin/leadgen/auctions/${encoded}/offers`);
  const rulesRes = await apiJson<{ items: LeadgenAuctionRuleApi[] }>(c.env, `/api/admin/leadgen/auctions/${encoded}/rules`);
  const bannerRes = await apiJson<BannerConfig>(c.env, `/api/admin/leadgen/auctions/${encoded}/banner`);
  // OWNER 2026-10-01: the IF builder's fields — the questions of the funnels
  // that run this auction + the visitor facts (rule-fields.ts).
  const ruleFieldsRes = await apiJson<{ fields: RuleBuilderField[] }>(c.env, `/api/admin/leadgen/auctions/${encoded}/rule-fields`);
  const funnelsRes = await apiJson<{ items: SimFunnel[] }>(c.env, `/api/admin/leadgen/auctions/${encoded}/funnels`);
  const quotesRes = await apiJsonAll<QuoteOption>(c.env, "/api/admin/leadgen/quotes");

  const quotes = quotesRes.ok ? quotesRes.body.items : [];
  const attributedQuote = quotes.find((q) => q.id === a.quote_id) ?? null;
  const activity = attributedQuote?.activity ?? "";
  const verticals = attributedQuote ? parseVerticals(attributedQuote.verticals_json) : [];
  const quoteOptions = quotes
    .map((q) => `<option value="${q.id}"${q.id === a.quote_id ? " selected" : ""}>${escapeHtml(q.quote_name)} (${escapeHtml(q.activity)})</option>`)
    .join("");
  // §13-D5 wiring round: the relocated rules editor's quote/funnel/variant
  // picker reuses this SAME already-loaded quotes list (id/public_id/quote_
  // name/activity — the shape RelocatedRuleQuote mirrors exactly); the auction's
  // OWN attributed quote pre-selects (common case), any quote stays reachable.
  const relocatedQuotes: RelocatedRuleQuote[] = quotes.map((q) => ({
    id: q.id,
    public_id: q.public_id,
    quote_name: q.quote_name,
    activity: q.activity,
  }));
  const defaultQuotePublicId = attributedQuote?.public_id ?? null;

  const banner: BannerConfig = bannerRes.ok ? bannerRes.body : { auction_id: a.id, mode: "automatic", field_map_json: {}, banner_config_json: null };

  return c.html(
    auctionEditorHtml(
      a,
      offersRes.ok ? offersRes.body.items : [],
      rulesRes.ok ? rulesRes.body.items : [],
      banner,
      attributedQuote?.quote_name ?? null,
      quoteOptions,
      activity,
      verticals,
      branding(c),
      relocatedQuotes,
      defaultQuotePublicId,
      ruleFieldsRes.ok ? ruleFieldsRes.body.fields : null,
      funnelsRes.ok ? funnelsRes.body.items : [],
    ),
  );
}

// ---------------------------------------------------------------------------
// Editor inline script (strict ES5) — tabs, floor-label switch, settings save,
// participating picker + replace-set save, rule add/delete, banner mode + save,
// analytics load, unsaved-changes guard.
// ---------------------------------------------------------------------------

const DYN_WINNER_SCRIPT = `
  var winnerPicker = byId('lg-a-winner');
  var winnerBlocks = root.querySelectorAll('[data-dyn-winner]');
  function syncWinnerSettings() {
    var selected = null;
    for (var i = 0; i < winnerBlocks.length; i++) {
      var block = winnerBlocks[i];
      block.hidden = block.getAttribute('data-dyn-winner') !== winnerPicker.value;
      if (!block.hidden) { selected = block; }
    }
    return selected;
  }
  var currentBlock = syncWinnerSettings();
  var clearDynOnBuiltin = !!currentBlock;
  if (currentBlock) {
    var stored = JSON.parse(currentBlock.getAttribute('data-dyn-values'));
    var fields = currentBlock.querySelectorAll('input[name], select[name], textarea[name]');
    for (var fi = 0; fi < fields.length; fi++) {
      var field = fields[fi];
      var name = field.getAttribute('name');
      if (!Object.prototype.hasOwnProperty.call(stored, name)) { continue; }
      var value = stored[name];
      var type = field.getAttribute('type');
      if (type === 'checkbox') { field.checked = value === true; }
      else if (type === 'radio') { field.checked = field.value === String(value); }
      else if (field.multiple && field.options && Array.isArray(value)) {
        for (var oi = 0; oi < field.options.length; oi++) {
          field.options[oi].selected = value.indexOf(field.options[oi].value) !== -1;
        }
      } else { field.value = value == null ? '' : String(value); }
    }
  }
  winnerPicker.addEventListener('change', function () {
    if (syncWinnerSettings() || winnerPicker.hasAttribute('data-saved-dyn-winner')) { clearDynOnBuiltin = true; }
  });
  function applyWinnerSettings(payload) {
    var block = syncWinnerSettings();
    if (block) {
      delete payload.winner_logic;
      payload.dyn_winner_logic = winnerPicker.value;
      payload.dyn_settings_json = readDynSettings(block);
    } else if (clearDynOnBuiltin) {
      payload.dyn_winner_logic = null;
    }
  }
`;

function auctionEditorScript(hasDynWinners: boolean): string {
  return `
(function () {
  var root = document.getElementById('lg-auction-editor');
  if (!root) { return; }
  var auctionId = root.getAttribute('data-auction-public-id') || '';
  var apiBase = '/api/admin/leadgen/auctions/' + encodeURIComponent(auctionId);
  var dirty = false;
  function markDirty() { dirty = true; }
  function byId(id) { return document.getElementById(id); }
  function showMsg(id, text, ok) { var el = byId(id); if (el) { el.textContent = text; el.hidden = false; el.className = ok ? 'alert alert-success' : 'alert alert-error'; } }
  function hide(id) { var el = byId(id); if (el) { el.hidden = true; } }
  function val(id) { var el = byId(id); return el ? (el.value || '') : ''; }
  function numVal(id) { var v = val(id).trim(); if (v === '') { return null; } var n = Number(v); return isFinite(n) ? n : null; }
  function isChecked(id) { var el = byId(id); return el ? !!el.checked : false; }
  function setHidden(sel, hidden) { var el = root.querySelector(sel); if (el) { if (hidden) { el.setAttribute('hidden', 'hidden'); } else { el.removeAttribute('hidden'); } } }
  function makeEl(tag, cls) { var e = document.createElement(tag); if (cls) { e.className = cls; } return e; }

  // --- sub-tab switching ----------------------------------------------------
  var tabs = root.querySelectorAll('.lg-atab');
  var panels = root.querySelectorAll('.lg-apanel');
  function activate(name) {
    var i;
    for (i = 0; i < tabs.length; i++) { tabs[i].className = tabs[i].getAttribute('data-tab') === name ? 'lg-atab active' : 'lg-atab'; }
    for (i = 0; i < panels.length; i++) { panels[i].className = panels[i].getAttribute('data-panel') === name ? 'lg-apanel active' : 'lg-apanel'; }
    if (name === 'analytics') { loadAnalytics(); }
  }
  var ti;
  for (ti = 0; ti < tabs.length; ti++) {
    tabs[ti].addEventListener('click', function () { activate(this.getAttribute('data-tab')); });
  }

  // --- floor label switch (§18.3) -------------------------------------------
  var floorType = byId('lg-a-floor-type');
  function syncFloor() {
    var isPct = (floorType ? floorType.value : 'percentage_of_max') !== 'absolute_bid';
    setHidden('[data-floor-label-pct]', !isPct);
    setHidden('[data-floor-label-abs]', isPct);
    setHidden('[data-floor-suffix]', !isPct);
    setHidden('[data-floor-prefix]', isPct);
  }
  if (floorType) { floorType.addEventListener('change', function () { syncFloor(); markDirty(); }); }
  syncFloor();

  // --- static-only participating inputs follow auction_type -----------------
  var typeSel = byId('lg-a-type');
  var partList = byId('lg-a-participating-list');
  function syncStatic() {
    if (!partList) { return; }
    var tp = typeSel ? typeSel.value : root.getAttribute('data-auction-type');
    partList.className = 'lg-auction-' + tp;
  }
  if (typeSel) { typeSel.addEventListener('change', function () { syncStatic(); markDirty(); }); }
  syncStatic();

  // dirty tracking on any input/change within the editor
  root.addEventListener('input', markDirty);
  root.addEventListener('change', markDirty);

  // --- Settings save (PATCH every §18.1 field) ------------------------------${hasDynWinners ? DYN_SETTINGS_FIELDS_SCRIPT + DYN_WINNER_SCRIPT : ""}
  function saveSettings() {
    var payload = {
      auction_name: val('lg-a-name').trim(),
      quote_id: numVal('lg-a-quote'),
      auction_type: val('lg-a-type'),
      winner_logic: val('lg-a-winner'),
      floor_type: val('lg-a-floor-type'),
      floor_value: numVal('lg-a-floor-value'),
      multi_offer: val('lg-a-multi'),
      render_mode: val('lg-a-render'),
      surface_static_bid_offers: isChecked('lg-a-surface-static'),
      banner_slots_count: numVal('lg-a-slots'),
      max_carriers_per_offer: numVal('lg-a-max-per-offer'),
      max_total_carriers: numVal('lg-a-max-total'),
      timeout_ms: numVal('lg-a-timeout'),
      backfill: val('lg-a-backfill'),
      backfill_trigger: val('lg-a-backfill-trigger'),
      remove_clicked_offers: isChecked('lg-a-remove-clicked'),
      removal_scope: val('lg-a-removal-scope'),
      carrier_normalization_version: numVal('lg-a-norm-version'),
      banner_design_id: val('lg-a-banner-design'),
      mixed_payout_warn: isChecked('lg-a-mixed-warn')
    };
    ${hasDynWinners ? "applyWinnerSettings(payload);\n    " : ""}var bs = numVal('lg-a-backfill-source');
    payload.backfill_source_offer_id = (bs && bs > 0) ? bs : null;
    hide('lg-auction-error'); hide('lg-auction-ok');
    fetch(apiBase, {
      method: 'PATCH', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (res.ok) { dirty = false; showMsg('lg-auction-ok', 'Settings saved.', true); }
        else { showMsg('lg-auction-error', (res.body && res.body.error) ? res.body.error : 'Save failed.', false); }
      }).catch(function () { showMsg('lg-auction-error', 'Network error.', false); });
  }
  var saveBtn = byId('lg-a-save');
  if (saveBtn) { saveBtn.addEventListener('click', saveSettings); }

  // --- Participating offers: picker + replace-set save ----------------------
  function addParticipatingRow(offer) {
    if (!partList) { return; }
    var empty = partList.querySelector('[data-participating-empty]');
    if (empty && empty.parentNode) { empty.parentNode.removeChild(empty); }
    if (partList.querySelector('[data-placement-id="' + offer.placement_id + '"]')) { return; }
    var row = makeEl('div', 'lg-part-row');
    row.setAttribute('data-placement-id', String(offer.placement_id));
    row.setAttribute('data-offer-id', String(offer.offer_id));

    var name = makeEl('span', 'lg-grow');
    name.setAttribute('data-offer-name', 'y');
    name.appendChild(document.createTextNode(offer.offer_name || String(offer.offer_id)));

    var type = makeEl('span', 'form-help');
    type.setAttribute('data-offer-type', 'y');
    type.appendChild(document.createTextNode(offer.offer_type || ''));

    var orderLabel = makeEl('label', 'lg-static-only form-help');
    orderLabel.appendChild(document.createTextNode('order '));
    var orderInput = makeEl('input', 'form-input');
    orderInput.type = 'number'; orderInput.min = '0'; orderInput.step = '1';
    orderInput.setAttribute('data-static-order', 'y'); orderInput.style.width = '70px';
    orderLabel.appendChild(orderInput);

    var bidLabel = makeEl('label', 'lg-static-only form-help');
    bidLabel.appendChild(document.createTextNode('bid '));
    var bidInput = makeEl('input', 'form-input');
    bidInput.type = 'number'; bidInput.min = '0'; bidInput.step = '0.01';
    bidInput.setAttribute('data-static-bid', 'y'); bidInput.style.width = '80px';
    bidLabel.appendChild(bidInput);

    var enLabel = makeEl('label', 'lg-check');
    var enInput = makeEl('input', '');
    enInput.type = 'checkbox'; enInput.checked = true; enInput.setAttribute('data-part-enabled', 'y');
    enLabel.appendChild(enInput); enLabel.appendChild(document.createTextNode(' enabled'));

    var rm = makeEl('button', 'btn btn-sm btn-danger');
    rm.type = 'button'; rm.setAttribute('data-remove-participating', 'y');
    rm.appendChild(document.createTextNode('Remove'));

    row.appendChild(name); row.appendChild(type); row.appendChild(orderLabel);
    row.appendChild(bidLabel); row.appendChild(enLabel); row.appendChild(rm);
    partList.appendChild(row);
    markDirty();
  }

  function pickOffer(offer) {
    // /offers/search returns offers, not placements; resolve the default
    // placement (offer detail is ordered is_default-first) then add the row.
    fetch('/api/admin/leadgen/offers/' + encodeURIComponent(offer.id), { credentials: 'same-origin', headers: { 'Accept': 'application/json' } })
      .then(function (r) { return r.json(); })
      .then(function (detail) {
        var placements = (detail && detail.placements) ? detail.placements : [];
        var def = placements.length > 0 ? placements[0] : null;
        var k;
        for (k = 0; k < placements.length; k++) { if (placements[k].is_default) { def = placements[k]; break; } }
        if (!def) { return; }
        addParticipatingRow({ placement_id: def.id, offer_id: offer.id, offer_name: offer.offer_name, offer_type: offer.offer_type });
      });
  }

  function runOfferSearch() {
    var picker = root.querySelector('[data-offer-picker]');
    if (!picker) { return; }
    var activity = picker.getAttribute('data-activity') || '';
    var q = val('lg-a-offer-search').trim();
    var vertical = val('lg-a-offer-vertical').trim();
    var url = '/api/admin/leadgen/offers/search?q=' + encodeURIComponent(q) + '&activity=' + encodeURIComponent(activity);
    if (vertical) { url += '&vertical=' + encodeURIComponent(vertical); }
    var results = byId('lg-a-offer-results');
    fetch(url, { credentials: 'same-origin', headers: { 'Accept': 'application/json' } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var items = (j && j.items) ? j.items : [];
        if (!results) { return; }
        while (results.firstChild) { results.removeChild(results.firstChild); }
        var i;
        for (i = 0; i < items.length; i++) {
          (function (offer) {
            var li = makeEl('li', '');
            var b = makeEl('button', 'btn btn-sm btn-outline');
            b.type = 'button';
            b.appendChild(document.createTextNode('Add ' + (offer.offer_name || offer.public_id)));
            b.addEventListener('click', function () { pickOffer(offer); });
            li.appendChild(b);
            results.appendChild(li);
          }(items[i]));
        }
      });
  }
  var searchBtn = byId('lg-a-offer-search-btn');
  if (searchBtn) { searchBtn.addEventListener('click', runOfferSearch); }

  root.addEventListener('click', function (ev) {
    var el = ev.target;
    if (!el || !el.getAttribute) { return; }
    if (el.getAttribute('data-remove-participating') !== null) {
      var row = el;
      while (row && row.className && row.className.indexOf('lg-part-row') < 0) { row = row.parentNode; }
      if (row && row.parentNode) { row.parentNode.removeChild(row); markDirty(); }
    }
  });

  // --- 05 5.1 site 2: per-offer eligibility warnings off the PUT response ---
  // Operator labels for the 8 reason codes; chips are rebuilt on every save
  // (createTextNode only — no HTML injection). Ineligible offers block QUOTE
  // activation, never this auction save.
  var ELIGIBILITY_REASON_LABELS = ${JSON.stringify(LEADGEN_ELIGIBILITY_REASON_LABELS)};
  function eligibilityLabel(code) { return ELIGIBILITY_REASON_LABELS[code] || String(code || '').replace(/_/g, ' '); }

  function clearEligibilityChips() {
    if (!partList) { return; }
    var chips = partList.querySelectorAll('[data-offer-warning]');
    var i;
    for (i = 0; i < chips.length; i++) { if (chips[i].parentNode) { chips[i].parentNode.removeChild(chips[i]); } }
  }

  // m10: rows are matched by ATTRIBUTE EQUALITY (querySelectorAll + exact
  // getAttribute compare), never by interpolating the id into a CSS selector
  // string — a quote/bracket in a public id can neither throw nor mismatch.
  function findRowByAttr(attr, value) {
    if (!partList) { return null; }
    var rows = partList.querySelectorAll('[' + attr + ']');
    var k;
    for (k = 0; k < rows.length; k++) {
      if (rows[k].getAttribute(attr) === String(value)) { return rows[k]; }
    }
    return null;
  }

  function renderEligibilityWarnings(warnings, items) {
    clearEligibilityChips();
    if (!partList || !warnings) { return 0; }
    // warnings carry the offer PUBLIC id; rows are matched on it directly
    // (data-offer-public-id) with a numeric-id fallback via the items map.
    var publicToNumeric = {};
    var i;
    if (items) {
      for (i = 0; i < items.length; i++) {
        if (items[i] && items[i].offer_public_id) { publicToNumeric[items[i].offer_public_id] = items[i].offer_id; }
      }
    }
    var shown = 0;
    for (i = 0; i < warnings.length; i++) {
      var w = warnings[i];
      if (!w || !w.offer_id) { continue; }
      var row = findRowByAttr('data-offer-public-id', w.offer_id);
      if (!row && publicToNumeric[w.offer_id] !== undefined) {
        row = findRowByAttr('data-offer-id', publicToNumeric[w.offer_id]);
      }
      if (!row) { continue; }
      var reasons = w.reasons || [];
      var labels = [];
      var j;
      for (j = 0; j < reasons.length; j++) { labels.push(eligibilityLabel(reasons[j])); }
      var chip = makeEl('span', 'lg-elig-warn');
      chip.setAttribute('data-offer-warning', w.offer_id);
      chip.appendChild(document.createTextNode('Ineligible: ' + labels.join(' \\u00b7 ')));
      row.appendChild(chip);
      shown++;
    }
    return shown;
  }

  function saveParticipating() {
    if (!partList) { return; }
    var rows = partList.querySelectorAll('.lg-part-row');
    var offers = [];
    var i;
    for (i = 0; i < rows.length; i++) {
      var pid = parseInt(rows[i].getAttribute('data-placement-id'), 10);
      var orderEl = rows[i].querySelector('[data-static-order]');
      var bidEl = rows[i].querySelector('[data-static-bid]');
      var enEl = rows[i].querySelector('[data-part-enabled]');
      var entry = { offer_placement_id: pid, enabled: enEl ? !!enEl.checked : true };
      if (orderEl && orderEl.value !== '') { entry.static_order = parseInt(orderEl.value, 10); }
      if (bidEl && bidEl.value !== '') { entry.static_bid_override = Number(bidEl.value); }
      offers.push(entry);
    }
    fetch(apiBase + '/offers', {
      method: 'PUT', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ offers: offers })
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        var el2 = byId('lg-a-participating-msg');
        var warned = 0;
        if (res.ok) {
          warned = renderEligibilityWarnings(res.body && res.body.warnings, res.body && res.body.items);
        }
        if (el2) {
          el2.hidden = false;
          el2.textContent = res.ok
            ? (warned > 0
              ? 'Saved. ' + warned + ' offer(s) are ineligible for live auction \\u2014 they block QUOTE activation, not this save.'
              : 'Participating offers saved.')
            : ((res.body && res.body.error) ? res.body.error : 'Save failed.');
        }
        if (res.ok) { dirty = false; }
      });
  }
  var partSave = byId('lg-a-participating-save');
  if (partSave) { partSave.addEventListener('click', saveParticipating); }

  // --- Rules add/delete -----------------------------------------------------
  var ruleLevelSel = byId('lg-r-level');
  // 0062 offer waterfall: tiers of participating offers. An offer ticked in
  // one tier is greyed out in the others (it can sit in one tier only).
  var ruleActionSel = byId('lg-r-action');
  var tiersHost = byId('lg-r-tiers');
  function tierNodes() { return tiersHost ? tiersHost.querySelectorAll('[data-tier]') : []; }
  function syncTiers() {
    var tiers = tierNodes();
    var taken = {};
    var i, j, boxes, label;
    for (i = 0; i < tiers.length; i++) {
      label = tiers[i].querySelector('[data-tier-label]');
      if (label) { label.textContent = 'Tier ' + (i + 1); }
      boxes = tiers[i].querySelectorAll('[data-tier-offer]');
      for (j = 0; j < boxes.length; j++) { if (boxes[j].checked) { taken[boxes[j].value] = i; } }
    }
    for (i = 0; i < tiers.length; i++) {
      boxes = tiers[i].querySelectorAll('[data-tier-offer]');
      for (j = 0; j < boxes.length; j++) {
        boxes[j].disabled = !boxes[j].checked && taken[boxes[j].value] !== undefined && taken[boxes[j].value] !== i;
      }
    }
  }
  function addTier() {
    var tpl = byId('lg-r-tier-template');
    if (!tpl || !tpl.content || !tiersHost) { return; }
    tiersHost.appendChild(document.importNode(tpl.content, true));
    syncTiers();
  }
  function collectTiers() {
    var out = [];
    var tiers = tierNodes();
    var i, j, boxes, ids;
    for (i = 0; i < tiers.length; i++) {
      ids = [];
      boxes = tiers[i].querySelectorAll('[data-tier-offer]');
      for (j = 0; j < boxes.length; j++) { if (boxes[j].checked) { ids.push(parseInt(boxes[j].value, 10)); } }
      out.push({ offer_ids: ids });
    }
    return out;
  }
  if (tiersHost) {
    tiersHost.addEventListener('click', function (ev) {
      var el = ev.target;
      if (!el || !el.getAttribute || el.getAttribute('data-tier-remove') === null) { return; }
      var tier = el.closest ? el.closest('[data-tier]') : null;
      if (tier && tier.parentNode) { tier.parentNode.removeChild(tier); }
      syncTiers();
    });
    tiersHost.addEventListener('change', syncTiers);
  }
  var tierAddBtn = byId('lg-r-tier-add');
  if (tierAddBtn) { tierAddBtn.addEventListener('click', addTier); }

  function syncRuleFields() {
    var isWaterfall = ruleActionSel ? ruleActionSel.value === 'waterfall' : false;
    if (isWaterfall && ruleLevelSel) { ruleLevelSel.value = 'offer'; }
    var lvl = ruleLevelSel ? ruleLevelSel.value : 'offer';
    setHidden('[data-rule-level-field]', isWaterfall);
    setHidden('[data-rule-offer-field]', isWaterfall || lvl !== 'offer');
    setHidden('[data-rule-tier-field]', isWaterfall || lvl !== 'tier');
    setHidden('[data-rule-carrier-field]', isWaterfall || lvl !== 'carrier');
    setHidden('[data-rule-strictly-field]', isWaterfall);
    setHidden('[data-rule-waterfall-field]', !isWaterfall);
    var shareHelp = root.querySelector('[data-rule-share-help]');
    if (shareHelp) {
      shareHelp.textContent = isWaterfall
        ? 'Required: the share of visitors who get this waterfall. Each visitor keeps the same path for their whole session.'
        : 'Leave blank to apply to all traffic. Each visitor keeps the same share for their whole session.';
    }
    if (isWaterfall && tierNodes().length === 0) { addTier(); addTier(); }
  }
  if (ruleLevelSel) { ruleLevelSel.addEventListener('change', syncRuleFields); }
  if (ruleActionSel) { ruleActionSel.addEventListener('change', syncRuleFields); }
  syncRuleFields();

  // OWNER 2026-10-01 (PM): the IF conditions use the visual builder — the
  // funnel's questions and their answers, plus visitor facts — instead of a
  // raw JSON box. The builder script loads after this one, so mount on the
  // next tick. Its JSON lands in the hidden #lg-r-conditions.
  function mountConditionBuilder() {
    var condMount = byId('lg-r-cond-mount');
    var condOut = byId('lg-r-conditions');
    if (!condMount || !condOut || !window.lgRulesBuilder) { return; }
    var fields = [];
    var fieldsEl = byId('lg-r-cond-fields');
    try { fields = JSON.parse(fieldsEl ? fieldsEl.textContent : '[]') || []; } catch (e) { fields = []; }
    while (condMount.firstChild) { condMount.removeChild(condMount.firstChild); }
    try { window.lgRulesBuilder.mount(condMount, condOut.value, condOut, { fields: fields }); } catch (e2) { /* the hidden JSON still saves */ }
  }
  window.setTimeout(mountConditionBuilder, 0);
  function tierGroupOfferIds() {
    var out = [];
    var boxes = root.querySelectorAll('[data-tier-group-offer]');
    var i;
    for (i = 0; i < boxes.length; i++) { if (boxes[i].checked) { out.push(parseInt(boxes[i].value, 10)); } }
    return out;
  }

  // A 400's field messages read better than "Validation failed".
  function errorText(body, fallback) {
    if (body && body.fields) {
      var parts = [];
      var k;
      for (k in body.fields) { if (Object.prototype.hasOwnProperty.call(body.fields, k)) { parts.push(String(body.fields[k])); } }
      if (parts.length) { return parts.join(' \\u00b7 '); }
    }
    return (body && body.error) ? body.error : fallback;
  }

  function parseJsonField(id, fallback) {
    var raw = val(id).trim();
    if (raw === '') { return fallback; }
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  // F15: "Edit rule" puts a saved rule back into this form; "Save changes"
  // then PATCHes it in place (same id), "Cancel" returns the form to "Add a
  // rule". The saved values ride the #lg-a-rules-data blob.
  var rulesData = {};
  (function () {
    var el = byId('lg-a-rules-data');
    try { rulesData = JSON.parse(el ? el.textContent : '{}') || {}; } catch (e) { rulesData = {}; }
  }());
  var editingRuleId = null;
  var editingMissing = [];
  var ruleHeading = byId('lg-a-rule-heading');
  var ruleAddBtn = byId('lg-a-rule-add');
  var ruleCancelBtn = byId('lg-a-rule-cancel');
  function setField(id, value) { var el = byId(id); if (el) { el.value = value; } }
  function setChecked(id, on) { var el = byId(id); if (el) { el.checked = !!on; } }
  function clearTiers() { while (tiersHost && tiersHost.firstChild) { tiersHost.removeChild(tiersHost.firstChild); } }
  function hideMsg(id) { var el = byId(id); if (el) { el.hidden = true; el.textContent = ''; } }
  function dropTempTarget() {
    var temp = root.querySelector('[data-rule-temp-target]');
    if (temp && temp.parentNode) { temp.parentNode.removeChild(temp); }
  }
  // Ticks the given offers on the boxes found by selector; returns the ids no
  // box exists for (offers no longer running in this auction).
  function tickOffers(scope, selector, ids) {
    var boxes = scope.querySelectorAll(selector);
    var want = {};
    var found = {};
    var missing = [];
    var i;
    for (i = 0; i < ids.length; i++) { want[String(ids[i])] = true; }
    for (i = 0; i < boxes.length; i++) {
      boxes[i].checked = want[boxes[i].value] === true;
      if (boxes[i].checked) { found[boxes[i].value] = true; }
    }
    for (i = 0; i < ids.length; i++) { if (found[String(ids[i])] !== true) { missing.push(ids[i]); } }
    return missing;
  }
  function setConditions(conditions) {
    var condOut = byId('lg-r-conditions');
    if (condOut) { condOut.value = JSON.stringify(conditions || { groups: [] }); }
    mountConditionBuilder();
  }
  function setRuleMode(editing) {
    if (ruleHeading) { ruleHeading.textContent = editing ? 'Edit rule' : 'Add a rule'; }
    if (ruleAddBtn) { ruleAddBtn.textContent = editing ? 'Save changes' : 'Add rule'; }
    if (ruleCancelBtn) { ruleCancelBtn.hidden = !editing; }
  }
  function resetRuleForm(keepBuilder) {
    editingRuleId = null;
    editingMissing = [];
    dropTempTarget();
    clearTiers();
    setField('lg-r-level', 'offer');
    setField('lg-r-action', 'include_only');
    setField('lg-r-priority', '100');
    setField('lg-r-share', '');
    setField('lg-r-target-offer', '');
    setField('lg-r-carrier-match', '');
    tickOffers(root, '[data-tier-group-offer]', []);
    setChecked('lg-r-strictly', false);
    setChecked('lg-r-enabled', true);
    syncRuleFields();
    if (!keepBuilder) { setConditions({ groups: [] }); }
    hideMsg('lg-a-rule-msg');
    setRuleMode(false);
  }
  function startEditRule(ruleId) {
    var rule = rulesData[ruleId];
    if (!rule) { showMsg('lg-a-rules-msg', 'This rule could not be loaded. Reload the page and try again.', false); return; }
    resetRuleForm(true);
    editingRuleId = ruleId;
    var isWaterfall = rule.action === 'waterfall';
    var missing = [];
    setField('lg-r-level', isWaterfall ? 'offer' : rule.rule_level);
    setField('lg-r-action', rule.action);
    setField('lg-r-priority', String(rule.priority));
    setField('lg-r-share', rule.traffic_share_pct === null || rule.traffic_share_pct === undefined ? '' : String(rule.traffic_share_pct));
    if (isWaterfall) {
      var t, tiers = rule.tiers || [];
      for (t = 0; t < tiers.length; t++) {
        addTier();
        var nodes = tierNodes();
        missing = missing.concat(tickOffers(nodes[nodes.length - 1], '[data-tier-offer]', tiers[t] || []));
      }
      syncTiers();
    } else if (rule.rule_level === 'tier') {
      missing = tickOffers(root, '[data-tier-group-offer]', (rule.tiers && rule.tiers[0]) || []);
    } else if (rule.rule_level === 'offer' && rule.target_offer_id !== null && rule.target_offer_id !== undefined) {
      var target = byId('lg-r-target-offer');
      var want = String(rule.target_offer_id);
      setField('lg-r-target-offer', want);
      if (target && target.value !== want) {
        // The target left this auction: keep it, so saving doesn't drop it.
        var opt = document.createElement('option');
        opt.value = want;
        opt.textContent = 'offer ' + want + ' (not running in this auction)';
        opt.setAttribute('data-rule-temp-target', '1');
        target.appendChild(opt);
        target.value = want;
      }
    } else if (rule.rule_level === 'carrier') {
      setField('lg-r-carrier-match', rule.carrier_match_json ? JSON.stringify(rule.carrier_match_json) : '');
    }
    setChecked('lg-r-strictly', rule.strictly_override);
    setChecked('lg-r-enabled', rule.enabled);
    syncRuleFields();
    setConditions(rule.conditions_json);
    setRuleMode(true);
    editingMissing = missing;
    if (missing.length > 0) {
      var note = byId('lg-a-rule-msg');
      if (note) {
        note.textContent = 'Offer ' + missing.join(', ') + ' no longer runs in this auction, so it is left out. Saving removes it from this rule.';
        note.className = 'alert alert-warning';
        note.hidden = false;
      }
    }
    var builder = byId('lg-a-rule-builder');
    if (builder && builder.scrollIntoView) { builder.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    var first = isWaterfall ? ruleActionSel : ruleLevelSel;
    // no scroll from focus: it would cut the smooth scroll to the heading short
    if (first && first.focus) { first.focus({ preventScroll: true }); }
  }
  function saveRule() {
    var lvl = val('lg-r-level');
    var conditions = parseJsonField('lg-r-conditions', { groups: [] });
    if (conditions === null) { showMsg('lg-a-rule-msg', 'Conditions must be valid JSON.', false); return; }
    var share = numVal('lg-r-share');
    var editing = editingRuleId !== null;
    var payload;
    if (val('lg-r-action') === 'waterfall') {
      payload = {
        rule_level: 'offer',
        action: 'waterfall',
        conditions_json: conditions,
        priority: numVal('lg-r-priority'),
        enabled: isChecked('lg-r-enabled'),
        traffic_share_pct: share,
        tiers: collectTiers()
      };
    } else {
      payload = {
        rule_level: lvl,
        action: val('lg-r-action'),
        conditions_json: conditions,
        priority: numVal('lg-r-priority'),
        strictly_override: isChecked('lg-r-strictly'),
        enabled: isChecked('lg-r-enabled')
      };
      // An edit always sends the share: a cleared box means "all traffic"
      // again, which leaving it out would not change.
      if (share !== null || editing) { payload.traffic_share_pct = share; }
      if (lvl === 'offer') { payload.target_offer_id = numVal('lg-r-target-offer'); }
      else if (lvl === 'tier') { payload.tier_offer_ids = tierGroupOfferIds(); }
      else if (editing && val('lg-r-carrier-match').trim() === '') {
        // an edit leaves an empty carrier match as it was saved
      } else {
        var cm = parseJsonField('lg-r-carrier-match', {});
        if (cm === null) { showMsg('lg-a-rule-msg', 'Carrier match must be valid JSON.', false); return; }
        payload.carrier_match_json = cm;
      }
    }
    if (editing && editingMissing.length > 0 && !window.confirm('Offer ' + editingMissing.join(', ') + ' no longer runs in this auction. Save without it?')) { return; }
    var url = editing ? apiBase + '/rules/' + encodeURIComponent(editingRuleId) : apiBase + '/rules';
    if (ruleAddBtn) { ruleAddBtn.disabled = true; }
    fetch(url, {
      method: editing ? 'PATCH' : 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, body: j }; }); })
      .then(function (res) {
        if (res.ok) { dirty = false; window.location.reload(); return; }
        if (ruleAddBtn) { ruleAddBtn.disabled = false; }
        var msg = errorText(res.body, editing ? 'Save failed.' : 'Add failed.');
        showMsg('lg-a-rule-msg', (res.status === 409 ? 'Conflict: ' : '') + msg, false);
      }, function () {
        if (ruleAddBtn) { ruleAddBtn.disabled = false; }
        showMsg('lg-a-rule-msg', editing ? 'Save failed. Check your connection and try again.' : 'Add failed. Check your connection and try again.', false);
      });
  }
  if (ruleAddBtn) { ruleAddBtn.addEventListener('click', saveRule); }
  if (ruleCancelBtn) { ruleCancelBtn.addEventListener('click', function () { resetRuleForm(false); }); }

  root.addEventListener('click', function (ev) {
    var el = ev.target;
    if (!el || !el.getAttribute) { return; }
    var editId = el.getAttribute('data-edit-rule');
    if (editId) { startEditRule(editId); return; }
    // Disable / Enable a rule in place (turning a waterfall back on re-checks
    // that all waterfalls together stay within 100%).
    var toggleId = el.getAttribute('data-toggle-rule');
    if (toggleId) {
      var turnOn = el.getAttribute('data-rule-enabled') !== '1';
      el.disabled = true;
      fetch(apiBase + '/rules/' + encodeURIComponent(toggleId), {
        method: 'PATCH', credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ enabled: turnOn })
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (res.ok) { dirty = false; window.location.reload(); return; }
          el.disabled = false;
          showMsg('lg-a-rules-msg', errorText(res.body, 'Could not change the rule.'), false);
        });
      return;
    }
    var delId = el.getAttribute('data-delete-rule');
    if (delId) {
      if (!window.confirm('Delete this rule?')) { return; }
      fetch(apiBase + '/rules/' + encodeURIComponent(delId), {
        method: 'DELETE', credentials: 'same-origin', headers: { 'Accept': 'application/json' }
      }).then(function () { dirty = false; window.location.reload(); });
    }
  });

  // --- Banner mode toggle + save --------------------------------------------
  var modeRadios = root.querySelectorAll('[data-banner-mode]');
  function currentBannerMode() {
    var i;
    for (i = 0; i < modeRadios.length; i++) { if (modeRadios[i].checked) { return modeRadios[i].value; } }
    return 'automatic';
  }
  function syncBannerMode() {
    var mode = currentBannerMode();
    var mp = root.querySelector('[data-banner-panel="manual"]');
    var ap = root.querySelector('[data-banner-panel="automatic"]');
    if (mp) { mp.className = mode === 'manual' ? 'lg-banner-mode-panel active' : 'lg-banner-mode-panel'; }
    if (ap) { ap.className = mode === 'automatic' ? 'lg-banner-mode-panel active' : 'lg-banner-mode-panel'; }
  }
  var mri;
  for (mri = 0; mri < modeRadios.length; mri++) { modeRadios[mri].addEventListener('change', function () { syncBannerMode(); markDirty(); }); }
  syncBannerMode();

  function saveBanner() {
    var mode = currentBannerMode();
    var payload = { mode: mode };
    if (mode === 'automatic') {
      var map = {};
      var inputs = root.querySelectorAll('[data-fieldmap-key]');
      var i;
      for (i = 0; i < inputs.length; i++) {
        var k = inputs[i].getAttribute('data-fieldmap-key');
        var fv = (inputs[i].value || '').trim();
        if (fv !== '') { map[k] = fv; }
      }
      payload.field_map_json = map;
    }
    // Card copy is saved in BOTH modes: the shared fields (button text, winner
    // badge text) apply to an automatic auction too, so an automatic mode that
    // skipped this save left them unauthorable while the renderer still read
    // them. Manual mode also saves its static headline/subheadline/logo/legal.
    var config = {};
    var cfgInputs = root.querySelectorAll('[data-banner-config]');
    var j;
    for (j = 0; j < cfgInputs.length; j++) {
      var ck = cfgInputs[j].getAttribute('data-banner-config');
      var cv = (cfgInputs[j].value || '').trim();
      if (cv !== '') { config[ck] = cv; }
    }
    payload.banner_config_json = config;
    fetch(apiBase + '/banner', {
      method: 'PUT', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json().then(function (j2) { return { ok: r.ok, body: j2 }; }); })
      .then(function (res) {
        var el3 = byId('lg-a-banner-msg');
        if (el3) { el3.hidden = false; el3.textContent = res.ok ? 'Banner saved.' : ((res.body && res.body.error) ? res.body.error : 'Save failed.'); }
        if (res.ok) { dirty = false; }
      });
  }
  var bannerSave = byId('lg-a-banner-save');
  if (bannerSave) { bannerSave.addEventListener('click', saveBanner); }

  // --- Analytics load (§18.9) -----------------------------------------------
  var analyticsLoaded = false;
  function fmtNum(v, digits) { if (v === null || v === undefined) { return '\\u2014'; } var n = Number(v); if (!isFinite(n)) { return '\\u2014'; } return n.toFixed(digits); }
  function fmtPct2(v) { if (v === null || v === undefined) { return '\\u2014'; } var n = Number(v); if (!isFinite(n)) { return '\\u2014'; } return (n * 100).toFixed(2) + '%'; }
  function loadAnalytics() {
    if (analyticsLoaded) { return; }
    analyticsLoaded = true;
    fetch(apiBase + '/analytics', { credentials: 'same-origin', headers: { 'Accept': 'application/json' } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var a2 = (j && j.analytics) ? j.analytics : {};
        var body = byId('lg-a-analytics-body');
        if (!body) { return; }
        var cells = [
          String(a2.auctions || 0), fmtNum(a2.impressions, 0), fmtNum(a2.avg_imp_per_auction, 2),
          fmtNum(a2.avg_bid, 2), fmtNum(a2.avg_rpc, 2), fmtNum(a2.avg_clicks_per_auction, 2),
          fmtPct2(a2.fill_rate), fmtPct2(a2.unfilled_rate), fmtPct2(a2.timeout_rate),
          fmtPct2(a2.below_floor_rate), fmtPct2(a2.malformed_response_rate), fmtPct2(a2.no_bid_rate),
          fmtPct2(a2.carrier_ctr), fmtNum(a2.average_latency, 0), fmtPct2(a2.provider_error_rate), fmtNum(a2.revenue, 2)
        ];
        while (body.firstChild) { body.removeChild(body.firstChild); }
        var tr = document.createElement('tr');
        var i;
        for (i = 0; i < cells.length; i++) {
          var td = document.createElement('td');
          td.className = 'lg-num';
          td.appendChild(document.createTextNode(cells[i]));
          tr.appendChild(td);
        }
        body.appendChild(tr);
      });
  }

  // --- §7.6 simulate (S1) — dry-run explainability trace --------------------
  function parseSimJson(id) {
    var raw = val(id).replace(/^\\s+|\\s+$/g, '');
    if (raw === '') { return {}; }
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  function prettyJson(v) { try { return JSON.stringify(v, null, 2); } catch (e) { return String(v); } }
  function simChips(parent, values) {
    var i;
    for (i = 0; i < values.length; i++) {
      var c = makeEl('span', 'lg-sim-chip');
      c.appendChild(document.createTextNode(String(values[i])));
      parent.appendChild(c);
    }
  }
  // Per considered Offer: verdict + reason(s), parser id + version, expected
  // response fields, and the redacted payload preview (server-masked).
  function renderSimOffer(host, offer) {
    var card = makeEl('div', 'lg-sim-offer');
    card.setAttribute('data-sim-offer', offer.offer_id || '');
    var head = makeEl('div', 'lg-sim-offer-head');
    var title = makeEl('strong');
    title.appendChild(document.createTextNode(offer.offer_id || '(offer)'));
    head.appendChild(title);
    if (offer.placement_id) {
      var pl = makeEl('span', 'form-help');
      pl.appendChild(document.createTextNode('placement ' + offer.placement_id));
      head.appendChild(pl);
    }
    var elig = offer.eligibility;
    var excluded = !!offer.excluded_reason || (elig && elig.eligible === false);
    // Send-only Offers (0068): the Offer's own line replaces the plain
    // Eligible/Excluded verdict — "not sent from the Simulator", "Lead sent
    // (no card)" or "Not accepted: <reason>" (the server words it).
    var so = offer.send_only || null;
    var soText = { not_sent: 'Send-only \\u00b7 not sent', accepted: 'Lead sent', not_accepted: 'Not accepted' };
    var verdict = makeEl('span', so ? (so.status === 'accepted' ? 'lg-sim-eligible' : 'lg-sim-excluded') : (excluded ? 'lg-sim-excluded' : 'lg-sim-eligible'));
    verdict.setAttribute('data-sim-verdict', so ? ('send_only_' + so.status) : (excluded ? 'excluded' : 'eligible'));
    verdict.appendChild(document.createTextNode(so ? (soText[so.status] || 'Send-only') : (excluded ? 'Excluded' : 'Eligible')));
    head.appendChild(verdict);
    card.appendChild(head);
    if (so && so.label) {
      var sop = makeEl('p', 'lg-sim-reason');
      sop.setAttribute('data-sim-send-only', so.status || '');
      sop.appendChild(document.createTextNode(so.label));
      card.appendChild(sop);
    }

    var reasons = [];
    if (offer.excluded_reason && offer.excluded_reason !== 'send_only_not_sent_simulator') { reasons.push(offer.excluded_reason); }
    if (elig && elig.reasons && elig.reasons.length) { reasons = reasons.concat(elig.reasons); }
    if (reasons.length) {
      var rp = makeEl('p', 'lg-sim-reason');
      var rt = [], ri;
      for (ri = 0; ri < reasons.length; ri++) { rt.push(eligibilityLabel(reasons[ri])); }
      rp.appendChild(document.createTextNode('Reason: ' + rt.join(' \\u00b7 ')));
      card.appendChild(rp);
    }
    if (offer.parser_id || offer.carrier_parse_version) {
      var pp = makeEl('p', 'form-help');
      pp.appendChild(document.createTextNode('Parser: ' + (offer.parser_id || '\\u2014') + (offer.carrier_parse_version ? ' (v' + offer.carrier_parse_version + ')' : '')));
      card.appendChild(pp);
    }
    if (offer.expected_response_fields && offer.expected_response_fields.length) {
      var ef = makeEl('div', 'lg-sim-fields');
      var lbl = makeEl('span', 'form-help');
      lbl.appendChild(document.createTextNode('Expected response fields: '));
      ef.appendChild(lbl);
      simChips(ef, offer.expected_response_fields);
      card.appendChild(ef);
    }
    if (offer.payload_preview !== undefined && offer.payload_preview !== null) {
      var plabel = makeEl('p', 'form-help');
      plabel.appendChild(document.createTextNode('Payload preview (redacted):'));
      card.appendChild(plabel);
      var pre = makeEl('pre', 'lg-sim-payload');
      pre.setAttribute('data-sim-payload', '');
      pre.appendChild(document.createTextNode(typeof offer.payload_preview === 'string' ? offer.payload_preview : prettyJson(offer.payload_preview)));
      card.appendChild(pre);
    }
    host.appendChild(card);
  }
  // X10 decision 4: "<carrier> from <hidden offer>: same carrier as <kept offer>".
  function simDuplicateLine(dup) { var d = dup || {}; var dr = d.dropped || {}; var kp = d.kept || {}; return (d.carrier_name || dr.carrier_key || 'carrier') + ' from ' + (dr.offer_name || dr.offer_id || 'an offer') + ': same carrier as ' + (kp.offer_name || kp.offer_id || 'another offer'); }
  function renderSimulate(body) {
    var host = byId('lg-sim-results');
    if (!host) { return; }
    while (host.firstChild) { host.removeChild(host.firstChild); }
    host.hidden = false;
    var summary = makeEl('p', 'lg-sim-summary');
    summary.appendChild(document.createTextNode('Status: ' + (body.status || '\\u2014') +
      (body.winner && body.winner.offer_id ? ' \\u00b7 winner ' + body.winner.offer_id : '') +
      (body.fill_reason === 'lead_sent' ? ' \\u00b7 lead sent' + (body.lead_sent && body.lead_sent.offer_id ? ' (' + body.lead_sent.offer_id + ', no card)' : ' (no card)') : '') +
      (body.unfilled_reason ? ' \\u00b7 unfilled: ' + body.unfilled_reason : '')));
    host.appendChild(summary);
    // 0062: which waterfall path ran and what each tier did.
    var wf = body.waterfall;
    var wfLine = makeEl('p', 'form-help');
    wfLine.setAttribute('data-sim-waterfall-result', '');
    // PM follow-up (review N4): the funnel's own rules can end the visit before
    // any auction — then no waterfall or auction ran, so say why instead.
    var endedBy = {
      not_eligible: 'the visitor matches none of the funnel\u2019s Eligibility rules',
      disqualified: 'a funnel Disqualification rule matched',
      no_auction_entry: 'no Auction-entry rule of the funnel matched',
      redirect: 'a funnel Redirect rule sends the visitor away'
    };
    var endedReason = (body.status === 'disqualified' || body.status === 'redirect') ? endedBy[body.unfilled_reason] : undefined;
    if (endedReason) {
      wfLine.setAttribute('data-sim-ended-by-funnel', '');
      wfLine.appendChild(document.createTextNode('Ended before the auction: ' + endedReason + '. No offer was asked and no waterfall ran.'));
    } else if (!wf) {
      wfLine.appendChild(document.createTextNode('Waterfall: none for this visitor \\u2014 the normal auction ran.'));
    } else if (wf.no_offers_left) {
      wfLine.appendChild(document.createTextNode('Waterfall (' + wf.traffic_share_pct + '% of traffic): none of its offers takes part in this auction any more \\u2014 the normal auction ran.'));
    } else if (!wf.conditions_matched) {
      wfLine.appendChild(document.createTextNode('Waterfall: this visitor is in its ' + wf.traffic_share_pct + '% share but does not match its IF conditions \\u2014 the normal auction ran.'));
    } else {
      var outcomes = { shown: 'shown', no_result: 'showed nothing', no_qualifying_offer: 'no offer qualified (not called)', not_reached: 'not called' };
      var parts = [];
      var ti2;
      for (ti2 = 0; ti2 < wf.tiers.length; ti2++) {
        parts.push('Tier ' + wf.tiers[ti2].tier + ': ' + (outcomes[wf.tiers[ti2].outcome] || wf.tiers[ti2].outcome));
      }
      wfLine.appendChild(document.createTextNode('Waterfall (' + wf.traffic_share_pct + '% of traffic' + (wf.forced ? ', chosen here' : '') + '): ' +
        parts.join(' \\u2192 ') + (wf.served_tier ? '' : ' \\u2014 no tier showed a result.')));
    }
    host.appendChild(wfLine);
    var note = makeEl('p', 'form-help');
    note.setAttribute('data-sim-dryrun-note', '');
    note.appendChild(document.createTextNode('Dry-run \\u2014 no writes; staging-only carrier resolve.'));
    host.appendChild(note);
    // X10 decision 4 (owner 2026-11-05): one line per copy hidden because the
    // same carrier was already on the page, e.g. "Kin from AdsByMoneyHome:
    // same carrier as QuinStreetHome".
    var dups = body.carriers_deduplicated || [];
    if (dups.length) {
      var dupHead = makeEl('p', 'form-help');
      dupHead.setAttribute('data-sim-duplicates', '');
      dupHead.appendChild(document.createTextNode('Same carrier shown once (' + dups.length + ' hidden):'));
      host.appendChild(dupHead);
      var dupList = makeEl('ul', 'lg-sim-duplicates');
      var di;
      for (di = 0; di < dups.length; di++) {
        var dupItem = makeEl('li');
        dupItem.setAttribute('data-sim-duplicate', '');
        dupItem.appendChild(document.createTextNode(simDuplicateLine(dups[di])));
        dupList.appendChild(dupItem);
      }
      host.appendChild(dupList);
    }
    // S1 (07 §7.6): the per-offer explainability (redacted payload_preview,
    // parser id/version, expected fields, exclusion reason) rides the additive
    // offers_payload_explain array — NOT offers_considered (which is only
    // offer_id + placement_id). Read the explain array; fall back to the bare
    // considered list only when the server omits it.
    var considered = (body.offers_payload_explain && body.offers_payload_explain.length)
      ? body.offers_payload_explain
      : (body.offers_considered || []);
    if (!considered.length) {
      var none = makeEl('p', 'form-help');
      none.appendChild(document.createTextNode('No offers considered.'));
      host.appendChild(none);
      return;
    }
    var i;
    for (i = 0; i < considered.length; i++) { renderSimOffer(host, considered[i]); }
  }
  function runSimulate() {
    var answers = parseSimJson('lg-sim-answers');
    var context = parseSimJson('lg-sim-context');
    if (answers === null) { showMsg('lg-sim-msg', 'Sample answers must be valid JSON.', false); return; }
    if (context === null) { showMsg('lg-sim-msg', 'Request context must be valid JSON.', false); return; }
    hide('lg-sim-msg');
    var btn = byId('lg-a-simulate');
    if (btn) { btn.disabled = true; }
    fetch(apiBase + '/simulate', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ sample_answers: answers, context: context, waterfall: byId('lg-sim-waterfall') ? val('lg-sim-waterfall') : 'auto', funnel_variant_id: byId('lg-sim-funnel') ? val('lg-sim-funnel') : undefined })
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, body: j }; }); })
      .then(function (res) {
        if (btn) { btn.disabled = false; }
        if (!res.ok) { showMsg('lg-sim-msg', (res.body && res.body.error) ? res.body.error : ('Error ' + res.status), false); return; }
        renderSimulate(res.body || {});
      }).catch(function () {
        if (btn) { btn.disabled = false; }
        showMsg('lg-sim-msg', 'Simulation failed.', false);
      });
  }
  var simBtn = byId('lg-a-simulate');
  if (simBtn) { simBtn.addEventListener('click', runSimulate); }

  // --- unsaved-changes guard ------------------------------------------------
  window.addEventListener('beforeunload', function (ev) {
    if (dirty) { ev.preventDefault(); ev.returnValue = ''; return ''; }
  });
}());
`;
}


// ---------------------------------------------------------------------------
// D5 mount, wiring round — the relocated four-type editor (renderRelocated
// RulesEditor + RELOCATED_RULES_SCRIPT, DEFINED in ui-rules-builder.ts and
// imported above) mounted in the Auction editor Rules tab, bound to REAL data:
// S1.4 landed the variant-scoped rule CRUD (GET/POST /variants/:id/rules,
// PATCH/DELETE /variants/:id/rules/:rule_id, POST .../duplicate pre-existing).
// The panel carries its OWN quote -> funnel -> variant picker (populated from
// EXISTING endpoints only -- GET /quotes/:id/funnels, GET /sections?activity=,
// GET /offers -- no new read endpoint needed) since the Auction tab has no
// variant context of its own.
// ---------------------------------------------------------------------------
export function renderRelocatedFunnelRulesPanel(
  quotes: RelocatedRuleQuote[],
  defaultQuotePublicId: string | null,
): string {
  return `<div class="lg-apanel" data-panel="rules" data-pin="d5-funnel-eligibility-rules">
  <h3>Funnel eligibility rules</h3>
  <p class="form-help">Relocated from the funnel builder (\u00a713-D5): rules that gate who is eligible, disqualified, enters the auction, or is redirected to a direct offer. Pick the quote, funnel and variant to manage.</p>
  ${renderRelocatedRulesEditor({ quotes, default_quote_public_id: defaultQuotePublicId })}
</div>`;
}
