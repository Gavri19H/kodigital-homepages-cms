import { PRICE_BOX, PRICE_BOX_ATTRS } from "./box-limits";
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

import { bannerTag, bucketOrderTag, bucketTag, offersTag, ruleTag, SEND_TAGGED, settingsTag, shownSettings } from "./auction-tags";
import { editorFontFaces } from "./builder-design";
import { listFilterBar, listHeader, reportButton, reportCells } from "./builder-list";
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
  leadgenListQuery,
  pageParam,
  useInspectorV2,
  renderLeadgenTabs,
  statusBadge,
  type ListBody,
  type LeadgenBranding,
  type UiContext,
} from "./ui";
import type { Paging } from "./router";
import { CANONICAL_CARRIER_FIELDS } from "../../public/leadgen/designs/banner-default/styles";
import { BANNER_DESIGNS } from "../../public/leadgen/designs/registry";
import { CLASSIC_ELIGIBILITY_REASON_LABELS, LEADGEN_ELIGIBILITY_REASON_LABELS, TYPED_NUMBER_SOURCE } from "./ui-offers";
import { ensureDynamicRegistered } from "../../public/leadgen/dynamic";
import { dynAdminPages, dynBannerDesigns } from "./dynamic/slots";
import type { LeadgenAuctionApi, LeadgenAuctionRuleApi } from "./db-types";
import type { AuctionBucketApi, AuctionShareApi } from "./auction-buckets-handlers";
import { rulesHaveShares, type AuctionOfferCapToday } from "./auctions-handlers";
import { embedFn } from "./embed-fn";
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
  RELOCATED_RULES_SCRIPT_WITH_VERSION,
  renderRelocatedRulesScript,
  type RelocatedRuleQuote,
} from "./ui-rules-builder";
import { confirmCss } from "./studio/messages";
import type { RuleBuilderField } from "./rule-fields";

// ---------------------------------------------------------------------------
// Shared shapes (the API responses this UI consumes)
// ---------------------------------------------------------------------------

interface AuctionListItem extends LeadgenAuctionApi {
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
  cap_today?: AuctionOfferCapToday;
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
.lg-inline{display:flex;align-items:center;gap:8px;margin-top:6px}.lg-inline .form-input{width:110px}.lg-inline .form-help{margin:0;white-space:nowrap}.lg-inline .lg-insp-chips{width:auto}
@media (max-width:640px){.lg-scalars{grid-template-columns:1fr}}
.lg-floor-input{display:flex;align-items:center;gap:6px}
.lg-affix{color:var(--c-muted);font-weight:600}
.lg-warn{background:var(--c-warn-bg,#fff4e5);color:var(--c-warn,#8a5300);border:1px solid var(--c-warn,#e0a04a);border-radius:6px;padding:10px 12px;margin:8px 0;font-size:13px}
.lg-part-row{display:flex;align-items:center;gap:8px;padding:8px;border:1px solid var(--c-border);border-radius:6px;margin-bottom:6px;flex-wrap:wrap}
.lg-part-row .lg-grow{flex:1;min-width:140px}
.lg-elig-warn{display:inline-block;background:var(--c-danger-bg,#fdecea);color:var(--c-danger,#8a1f11);border:1px solid var(--c-danger,#e5a49a);border-radius:9999px;padding:2px 10px;font-size:12px}
.lg-static-only{display:inline-flex}
.lg-rule-row{border:1px solid var(--c-border);border-radius:6px;padding:10px;margin-bottom:8px}
.lg-waterfall-tiers{margin:6px 0;padding:0;list-style:none}
.lg-waterfall-tiers li{margin:2px 0}
.lg-tier{border:1px dashed var(--c-border);border-radius:6px;padding:8px 10px;margin-bottom:8px}
.lg-tier-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px}
.lg-tier-offers{display:flex;flex-wrap:wrap;gap:4px 16px}
.lg-tier-offers .lg-check{min-width:0;overflow-wrap:anywhere}
.lg-rule-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
@media (max-width:640px){.lg-rule-grid{grid-template-columns:1fr}}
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
/* F27 Auction Buckets (plan Section 3): the Buckets list, the Bucket form, a
   share's rules and the Simulator's Bucket lines. Same tokens as the rest of
   the editor; share colours 4 and up repeat the set. */
.lg-bk-card h3{margin:0 0 4px}
.lg-bk-card>.form-help{margin:0 0 8px}
.lg-bk-row{border:1px solid var(--c-border);border-radius:6px;padding:12px;margin:10px 0;display:flex;flex-direction:column;gap:8px;background:var(--c-bg);min-width:0}
.lg-bk-row.lg-bk-off{background:var(--c-bg-alt)}
.lg-bk-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.lg-bk-num{width:24px;height:24px;border-radius:50%;background:var(--c-primary-light);color:var(--c-primary);font-weight:600;font-size:12px;display:inline-flex;align-items:center;justify-content:center;flex:none}
.lg-bk-name{flex:1;min-width:120px;overflow-wrap:anywhere}
.lg-bk-if{margin:0;overflow-wrap:anywhere}
.lg-bk-bar{display:flex;height:30px;border-radius:6px;overflow:hidden;border:1px solid var(--c-border)}
.lg-bk-bar span{display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:600;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 4px;min-width:0}
.lg-bk-c0{background:#2563eb}.lg-bk-c1{background:#7c3aed}.lg-bk-c2{background:#0891b2}
.lg-bk-shares{display:flex;flex-direction:column;gap:6px}
.lg-bk-share{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px}
.lg-bk-dot{width:10px;height:10px;border-radius:3px;flex:none}
.lg-bk-share-text{flex:1;min-width:120px;overflow-wrap:anywhere}
.lg-bk-actions{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.lg-bk-actions .btn{gap:0}
.lg-bk-del{background:var(--c-bg);color:#b91c1c;border-color:#fecaca}
.lg-bk-del:hover{background:#fef2f2}
.lg-bk-info{background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;border-radius:6px;padding:8px 10px;font-size:13px;margin:8px 0}
.lg-bk-err{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:6px;padding:8px 10px;font-size:13px;margin:6px 0}
.lg-bk-err[hidden],.lg-bk-info[hidden]{display:none}
.lg-bk-empty{border:1px dashed var(--c-border);border-radius:8px;padding:22px;text-align:center;display:flex;flex-direction:column;gap:8px;align-items:center}
.lg-bk-empty .form-help{margin:0;max-width:560px}
.lg-bk-crumb{font-size:13px;color:var(--c-muted);margin:0 0 6px;overflow-wrap:anywhere}
.lg-bk-crumb b{color:var(--c-text)}
.lg-bk-sharerow{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:6px}
.lg-bk-sharerow [data-bk-share-name]{flex:1 1 220px;min-width:0;width:auto}
.lg-bk-pct{display:inline-flex;align-items:center;gap:4px;flex:none}
.lg-bk-pct .form-input{width:96px}
.lg-bk-sharerow .lg-bk-err{flex:1 1 100%;margin:0}
.lg-bk-total{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px}
.lg-bk-total-ok{background:#d1fae5;color:#065f46}
.lg-bk-total-bad{background:#fee2e2;color:#991b1b}
.form-input.lg-bk-invalid{border-color:var(--c-error);box-shadow:0 0 0 3px #fee2e2}
/* The IF builder's rows in the Bucket form (mockup 2): one line per condition
   (the builder's own structural layout, scoped here; the rule form is as before). */
#lg-bk-cond-mount .lg-rb-sentence{font-style:italic;color:var(--c-muted);margin:0 0 8px}
#lg-bk-cond-mount .lg-rb-cluster{border:1px solid var(--c-border);border-radius:6px;padding:8px;margin:4px 0}
#lg-bk-cond-mount .lg-rb-andsep,#lg-bk-cond-mount .lg-rb-orsep{font-weight:600;text-transform:uppercase;font-size:11px;letter-spacing:.06em;color:var(--c-muted);margin:6px 4px}
#lg-bk-cond-mount .lg-rb-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0}
#lg-bk-cond-mount .lg-rb-row .form-select,#lg-bk-cond-mount .lg-rb-row .form-input{width:auto;min-width:96px;flex:1 1 150px}
#lg-bk-cond-mount .lg-rb-val{display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap;flex:1 1 150px;min-width:0}
#lg-bk-cond-mount .lg-rb-cardactions{margin-top:8px}
.lg-bk-trace{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px;background:var(--c-bg);border:1px solid var(--c-border);border-radius:6px;padding:10px;display:flex;flex-direction:column;gap:3px;margin:8px 0;overflow-wrap:anywhere}
@media (max-width:640px){
  .lg-bk-wide{display:none}
  .lg-bk-sharerow [data-bk-share-name]{flex-basis:100%}
  #lg-bk-cond-mount .lg-rb-row .form-select,#lg-bk-cond-mount .lg-rb-row .form-input,#lg-bk-cond-mount .lg-rb-val{flex-basis:100%}
  .lg-bk-share .btn,.lg-bk-actions .btn{min-height:32px}
}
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
  // #11 (review 12): who wins and the card counts are per Bucket share now, so the list no longer shows them.
  { label: "Offers", numeric: true },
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
const AUCTION_TYPE_LABELS = { static: "Static", dynamic: "Dynamic" };

function renderAuctionListRow(a: AuctionListItem, builder: boolean): string {
  const quoteLabel = a.quote_name ?? EM_DASH;
  const name = escapeHtml(a.auction_name);
  const analyticsCells = builder ? reportCells(AUCTION_LIST_COLUMNS, EM_DASH) : AUCTION_LIST_COLUMNS.filter((col) => col.metric !== undefined)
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
  <td${builder ? " data-row-name" : ""}>${name}</td>
  <td${builder ? ' data-column="Funnel"' : ""}>${escapeHtml(quoteLabel)}</td>
  <td>${escapeHtml(builder ? AUCTION_TYPE_LABELS[a.auction_type] : a.auction_type)}</td>
  <td class="lg-num"${builder ? ' data-column="Offers"' : ""}>${a.participating_count}</td>
  <td${builder ? " data-row-status" : ""}>${statusBadge(a.status)}</td>
  ${analyticsCells}
  <td${builder ? " data-row-actions" : ""}><div class="table-actions">${builder ? reportButton : ""}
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
  total: number | null,
  builder = false,
): string {
  const typeOpt = (val: string, label: string): string =>
    `<option value="${escapeHtml(val)}"${val === filters.type ? " selected" : ""}>${escapeHtml(label)}</option>`;
  const statusOpt = (val: string, label: string): string =>
    `<option value="${escapeHtml(val)}"${val === filters.status ? " selected" : ""}>${escapeHtml(label)}</option>`;
  if (builder) return listHeader("Auctions", total,
    '<a href="/admin/leadgen/auction/new" class="btn btn-primary" data-create-auction>+ New auction</a>') + `
  <div class="builder-filters" data-bars-from="660">
    <form class="toolbar-filters" data-list-filter method="get">
      <input type="search" name="search" class="form-input" placeholder="Search auctions…" value="${escapeHtml(filters.search)}" aria-label="Search auctions" />
      ${filters.type ? `<input type="hidden" name="type" value="${escapeHtml(filters.type)}">` : ""}
      ${filters.status === "active_paused" ? "" : `<input type="hidden" name="status" value="${escapeHtml(filters.status)}">`}
      ${renderDateWindowHiddenInputs(dateWindow)}
    </form>
    ${listFilterBar(currentQuery, "type", "Auction type", filters.type, [["", "All types"], ...Object.entries(AUCTION_TYPE_LABELS)])}
    ${listFilterBar(currentQuery, "status", "Status", filters.status, [["active_paused", "Active and paused"], ["all", "All statuses"], ["active", "Active"], ["paused", "Paused"], ["archived", "Archived"]])}
    ${renderDateWindowControl(dateWindow, currentQuery, true)}
  </div>`;
  const start = `<div class="toolbar">
  <a href="/admin/leadgen/auction/new" class="btn btn-primary" data-create-auction>+ Create an Auction</a>`;
  return `${start}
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
function renderAuctionDeleteModal(builder = false): string {
  return `<div id="lg-auction-delete-modal" class="lg-adel-modal" hidden role="dialog" aria-modal="true" aria-labelledby="lg-adel-title">
  <div class="lg-adel-content">
    <h2 id="lg-adel-title" class="modal-title"${builder ? ' title="Delete this Auction?"' : ""}>${builder ? "Delete auction permanently" : "Delete this Auction?"}</h2>
    <form id="lg-adel-form" novalidate>
      <div class="form-group" data-adel-confirm>
        <label for="lg-adel-input" class="form-label">${builder ? 'Confirm name · <strong data-adel-name></strong>' : "Type <strong data-adel-name></strong> to confirm. This can't be undone."}</label>
        <input id="lg-adel-input"${builder ? ` title="Type to confirm. This can't be undone."` : ""} type="text" class="form-input" autocomplete="off" />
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
  const parts = await auctionsListParts(c, useInspectorV2(c));
  const content = `${renderLeadgenTabs("auction", dateWindowSuffix(parts.timeframe))}
${parts.loadErrorHtml}
${parts.toolbar}
${parts.card}
${parts.pager}
${parts.modal}`;

  return c.html(
    leadgenPageShell({
      list: true,
      builder: useInspectorV2(c),
      activePath: "/admin/leadgen/auction",
      userEmail: branding(c).userEmail,
      conversionsUiEnabled: branding(c).conversionsUiEnabled,
      content,
      styles: LG_AUCTIONS_STYLES + LG_DATE_WINDOW_STYLES,
      scripts: kebabMenuScript + auctionListScript(useInspectorV2(c)) + listFilterScript + LG_DATE_WINDOW_SCRIPT,
    }),
  );
}

// The split list page's pieces (filters from the address): also drawn on a split's own page (FULL-FN).
async function auctionsListParts(c: UiContext, builder = false) {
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
  const currentQuery = leadgenListQuery(c);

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
  const rows =
    items.length === 0
      ? builder
        ? `<tr><td colspan="${AUCTION_LIST_COLUMNS.length}"><div class="empty-state">${archivedHidden
          ? 'No active or paused auctions · <a href="?status=archived">Archived auctions</a>' : "No auctions yet"}</div></td></tr>`
        : archivedHidden
        ? `<tr><td colspan="${AUCTION_LIST_COLUMNS.length}"><div class="empty-state"><p>No active or paused Auctions.</p><p class="form-help">Archived Auctions are hidden. Pick "All statuses" or "Archived" in the Status filter to see them, or create an Auction.</p></div></td></tr>`
        : `<tr><td colspan="${AUCTION_LIST_COLUMNS.length}"><div class="empty-state"><p>No auctions yet.</p><p class="form-help">Create an Auction to configure winner logic, participating offers, rules, and banners.</p></div></td></tr>`
      : items.map(item => renderAuctionListRow(item, builder)).join("");

  const headerCells = AUCTION_LIST_COLUMNS.map((col) => {
    const cls = col.numeric === true ? ' class="lg-num"' : "";
    return `<th scope="col"${cls}>${escapeHtml(col.label)}</th>`;
  }).join("");

  const loadErrorHtml = listed.ok
    ? ""
    : `<p class="alert alert-error" role="alert">${escapeHtml(listed.error)}</p>`;

  return {
    timeframe,
    loadErrorHtml,
    toolbar: renderAuctionsToolbar({ search, type, status }, timeframe, currentQuery, listed.ok ? paging.total : null, builder),
    card: `<div class="${builder ? "builder-results" : "card"}">
  <div class="table-wrapper">
    <table ${builder ? "data-builder-rows " : ""}class="${builder ? "" : "table table--sticky-edges "}leadgen-auctions-list" aria-label="Auctions list" data-lg-analytics data-analytics-from="${escapeHtml(timeframe.from)}" data-analytics-to="${escapeHtml(timeframe.to)}">
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
</div>`,
    pager: renderListPager({ page: paging.page, per_page: paging.page_size, total: paging.total }, { search, type, status, ...dateWindowParams(timeframe) }),
    modal: renderAuctionDeleteModal(builder),
  };
}

const auctionListScript = (builder: boolean) => `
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
${builder ? `      return window.__studio.messages.confirmStep({ title: 'Archive this auction?', body: '', confirm: 'Archive', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) { return; }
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
      });` : `      if (!window.confirm('Archive this Auction?')) { return; }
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
      return;`}
    }
    var reactivateId = el.getAttribute('data-auction-reactivate');
    if (reactivateId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
${builder ? `      return window.__studio.messages.confirmStep({ title: 'Reactivate this auction?', body: '', confirm: 'Reactivate', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) { return; }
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
      });` : `      if (!window.confirm('Reactivate this Auction?')) { return; }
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
      return;`}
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
    <button type="submit" id="lg-auction-new-save" class="btn btn-primary">Create Auction</button>
    <span class="form-help">The full winner logic, participating offers, rules, and banner are configured in the editor.</span>
  </form>
</div>`;
  return c.html(
    leadgenPageShell({
      builder: useInspectorV2(c),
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
    if (!name) { showErr('Auction name is required.'); return; }
    if (!quoteRaw) { showErr('Quote attribution is required.'); return; }
    var payload = { auction_name: name, quote_id: parseInt(quoteRaw, 10) };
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

// #11: the editor's chips (.studio-segmented.lg-insp-chips, one
// button[data-insp-option][aria-pressed] per choice) over a hidden input that
// holds the value, so the page's scripts (and the inspector) read and set it
// like any input. A pressed chip uses the page's primary button look.
// `shown` presses another chip than the stored value (display only).
function chipButtons(id: string, label: string, current: string, options: ReadonlyArray<[string, string]>, shown = current): string {
  const buttons = options
    .map(([val, text]) => {
      const on = val === shown;
      return `<button type="button" class="btn btn-sm ${on ? "btn-primary" : "btn-secondary"}" data-insp-option="${escapeHtml(val)}" aria-pressed="${on ? "true" : "false"}">${escapeHtml(text)}</button>`;
    })
    .join("");
  return `<div class="studio-segmented lg-insp-chips" role="group" aria-label="${escapeHtml(label)}" data-chips-for="${id}">${buttons}</div><input type="hidden" id="${id}" value="${escapeHtml(current)}" />`;
}

function chipsField(id: string, label: string, current: string, options: ReadonlyArray<[string, string]>, help = "", attrs = "", shown = current): string {
  return `<div class="form-group lg-insp-control"${attrs}>
  <span class="form-label">${escapeHtml(label)}</span>
  ${chipButtons(id, label, current, options, shown)}${help ? `\n  <p class="form-help">${escapeHtml(help)}</p>` : ""}
</div>`;
}

// #11: the editor's switch (label.lg-insp-toggle > input[role=switch]).
function switchField(id: string, label: string, on: boolean, attrs = ""): string {
  return `<div class="form-group lg-insp-control"${attrs}>
  <label class="lg-check lg-insp-toggle"><input type="checkbox" role="switch" id="${id}"${on ? " checked" : ""} /> ${escapeHtml(label)}</label>
</div>`;
}

function bannerDesignOptions(current: string): ReadonlyArray<[string, string]> {
  const keys = [...Object.keys(BANNER_DESIGNS), ...dynBannerDesigns().map(entry => entry.id)];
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

export function mixedPayoutWarning(enabled: boolean, offers: { offer_type?: string | null }[]) {
  const types = [...new Set(offers.map(p => p.offer_type).filter((t): t is string => !!t))];
  return enabled && types.length > 1 ? types : [];
}

// #11: the auction keeps only the page: name, quote, look, and one new
// choice, "When a card is clicked". Who wins and how many cards show (with the
// warn switch) moved to each Bucket share; "Type" is gone (each offer says how
// it gets a price); "Remove offers once clicked" and "Remove" left the screen
// (their stored values stay frozen, K5).
function renderSettingsPanel(a: LeadgenAuctionApi, quoteName: string | null, quoteOptions: string): string {
  ensureDynamicRegistered();
  const memberPage = dynAdminPages().find(page => page.path === "l8/auctions/:id");
  const memberLink = memberPage
    ? `<a class="btn btn-sm btn-secondary" href="/admin/leadgen/dyn/${escapeHtml(memberPage.path.replace(":id", encodeURIComponent(a.public_id)))}">${escapeHtml(memberPage.title)}</a>`
    : "";
  return `<div class="lg-apanel active" data-panel="settings">
  <fieldset class="card">
    <legend>Attribution</legend>
    <div class="lg-scalars">
      <div class="form-group">
        <label class="form-label" for="lg-a-name">Auction name</label>
        <input id="lg-a-name" class="form-input" value="${escapeHtml(a.auction_name)}" />
      </div>
      <div class="form-group">
        <label class="form-label" for="lg-a-quote">Quote attribution${quoteName ? ` — <span class="form-help">${escapeHtml(quoteName)}</span>` : ""}</label>
        <select id="lg-a-quote" class="form-select">${quoteOptions}</select>
      </div>
    </div>${memberLink}
  </fieldset>

  <fieldset class="card">
    <legend>Page</legend>
    <div class="lg-scalars">
      ${selectField("lg-a-render", "Render mode", a.render_mode, [["all_at_once", "All at once"], ["progressive", "Progressive"]])}
      ${selectField("lg-a-banner-design", "Banner design", a.banner_design_id, bannerDesignOptions(a.banner_design_id))}
    </div>
    ${numberField("lg-a-norm-version", "Carrier normalization version", a.carrier_normalization_version, "1", "1")}
    ${chipsField("lg-a-click", "When a card is clicked", a.click_behavior === "new_tab_hide" ? "new_tab_hide" : "keep", [
      ["keep", "Keep the page as it is"],
      ["new_tab_hide", "Open the partner in a new tab and hide that card"],
    ], 'Not allowed with an "After the offer is shown" redirect rule.', " data-click-behavior")}
    <p class="form-help" data-moved-note>Who wins and how many cards show is set per Bucket share, in Who goes where.</p>
  </fieldset>
</div>`;
}

function renderParticipatingRow(p: ParticipatingOffer, builder: boolean): string {
  const schemaV = p.schema_version === null || p.schema_version === undefined ? EM_DASH : `v${p.schema_version}`;
  const lastTest = p.last_test_status ?? "untested";
  const today = p.cap_today;
  const capCount = today
    ? ` · ${today.count} / ${today.amount ?? EM_DASH} ${today.count_by} today${today.exceeded ? " (cap reached)" : ""}`
    : " · Today's count unavailable";
  return `<div class="lg-part-row" data-placement-id="${p.offer_placement_id}" data-offer-id="${p.offer_id}" data-offer-public-id="${escapeHtml(p.offer_public_id ?? "")}">
  <span class="lg-grow" data-offer-name>${escapeHtml(p.offer_name ?? String(p.offer_id))}</span>
  <span class="form-help">${escapeHtml(p.provider ?? "")}</span>
  <span class="form-help" data-offer-type>${escapeHtml(p.offer_type ?? "")}</span>
  ${statusBadge(p.offer_status ?? "active")}
  <span class="form-help" title="Cap">${p.cap_enabled ? "cap on" + escapeHtml(capCount) : "no cap"}</span>
  <span class="form-help" title="Schema version">${escapeHtml(schemaV)}</span>
  <span class="form-help" data-last-test title="Last test">${escapeHtml(lastTest)}</span>
  <label class="lg-static-only form-help">order <input type="number" class="form-input" data-static-order min="0" step="1" value="${p.static_order === null ? "" : escapeHtml(String(p.static_order))}" style="width:70px" /></label>
  <label class="lg-static-only form-help">bid <input ${builder ? PRICE_BOX_ATTRS : 'type="number"'} class="form-input" data-static-bid min="0" step="0.01" value="${p.static_bid_override === null ? "" : escapeHtml(String(p.static_bid_override))}" style="width:80px" /></label>
  <label class="lg-check"><input type="checkbox" data-part-enabled${p.enabled ? " checked" : ""} /> enabled</label>
  <button type="button" class="btn btn-sm btn-danger" data-remove-participating>Remove</button>
</div>`;
}

function renderParticipatingPanel(a: LeadgenAuctionApi, participating: ParticipatingOffer[], activity: string, verticals: string[], builder: boolean): string {
  const rows = participating.map((p) => renderParticipatingRow(p, builder)).join("");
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
    <div id="lg-a-participating-list">
      ${empty}${rows}
    </div>
    <button type="button" class="btn btn-primary" id="lg-a-participating-save">Save participating offers</button>
    <p id="lg-a-participating-msg" class="form-help" hidden></p>
    <p class="form-help" data-eligibility-note>${builder ? "Ineligible offers · Save allowed · Activation blocked" : "Ineligible dynamic offers do not block saving this auction (drafts may reference not-yet-ready offers), but they block activating any Quote this auction serves."}</p>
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

// F27: inside a Bucket share a waterfall covers the whole share (the split is
// set on the shares), so the row says "whole share" instead of a traffic %.
function renderWaterfallRow(
  r: LeadgenAuctionRuleApi,
  names: Map<number, string>,
  live: Set<number>,
  fields: readonly RuleBuilderField[],
  inShare = false,
): string {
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
    <span data-rule-share>${inShare ? "whole share" : escapeHtml(shareLabel(r.traffic_share_pct))}</span>
    <span>order ${r.priority}${r.enabled ? "" : " · disabled"}</span>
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
const RULE_LEVEL_WORDS: Record<string, string> = { offer: "Offer-level", tier: "Tier-level", carrier: "Companies" };
function ruleThenWords(level: string, action: string): string {
  const show = action === "include_only" || action === "allow_list";
  const hide = action === "exclude" || action === "block_list";
  if (!show && !hide) return action;
  if (level === "tier") return show ? "show only these offers, together" : "hide these offers";
  if (level === "carrier") return show ? "show only" : "hide";
  return show ? "show only this offer" : "hide this offer";
}

// #11 (screens section 4): a company rule reads "Companies · THEN hide Progressive, Geico · from any offer".
export function ruleCompanies(match: unknown): string {
  const m = (match ?? {}) as { carrier_names?: unknown; carrier_keys?: unknown };
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : []);
  const all = [...list(m.carrier_names), ...list(m.carrier_keys)];
  return all.length > 0 ? all.join(", ") : "every company";
}

function renderRuleRow(r: LeadgenAuctionRuleApi, names: Map<number, string>, live: Set<number>, fields: readonly RuleBuilderField[]): string {
  const conditions = JSON.stringify(r.conditions_json ?? { groups: [] });
  const company = r.rule_level === "carrier";
  const showOnly = r.action === "include_only" || r.action === "allow_list";
  // For a company rule strictly_override is "If none of them is there" (Show only only; 1 = Show nothing, K10).
  const override = !r.strictly_override ? "" : company ? "" : " · overrides other rules";
  const ifNone = company && showOnly ? ` · if none of them is there: ${r.strictly_override ? "show nothing" : "show the others"}` : "";
  return `<div class="lg-rule-row" data-rule-id="${escapeHtml(r.public_id)}" data-rule-level="${escapeHtml(r.rule_level)}">
  <div class="lg-rule-grid">
    <span><strong>${escapeHtml(RULE_LEVEL_WORDS[r.rule_level] ?? r.rule_level)}</strong>${company ? "" : " rule"}</span>
    <span data-rule-then>THEN <strong>${escapeHtml(ruleThenWords(r.rule_level, r.action))}${company ? ` ${escapeHtml(ruleCompanies(r.carrier_match_json))}` : ""}</strong></span>
    <span>order ${r.priority}${override}${r.enabled ? "" : " · disabled"}${r.traffic_share_pct !== null ? ` · <span data-rule-share>${escapeHtml(shareLabel(r.traffic_share_pct))}</span>` : ""}</span>
  </div>
  ${
    r.rule_level === "tier"
      ? `<p class="form-help" data-rule-tier-offers>offers: ${tierOfferList(r.tiers?.[0]?.offer_ids ?? [], names, live)} ${r.action === "include_only" || r.action === "allow_list" ? "(shown together)" : "(hidden)"}</p>`
      : r.rule_level === "offer"
        ? `<p class="form-help" data-rule-target>offer: ${r.target_offer_id === null ? EM_DASH : tierOfferList([r.target_offer_id], names, live)}</p>`
        : `<p class="form-help" data-rule-companies>from ${r.target_offer_id === null ? "any offer" : tierOfferList([r.target_offer_id], names, live)}${ifNone}</p>`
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

// ---------------------------------------------------------------------------
// F27 Auction Buckets (migration 0084, plan "Auction Buckets" Section 3).
//
// The Rules tab has three modes:
//   - no Buckets: a "Buckets" card (empty state, mockup 4) above today's
//     rules, which stay exactly as they are;
//   - Buckets (mockup 1): the Buckets list replaces today's flat rules list
//     (in an Auction with Buckets every rule sits in a share);
//   - a share's rules (?share=lgas_…, mockup 3): today's rules screen for that
//     one share, with a breadcrumb and "← Back to Buckets".
// Bucket and share names are operator input: every one is escapeHtml-escaped
// here and set with textContent in the script. They appear only in the Admin.
// ---------------------------------------------------------------------------

export interface BucketsView {
  // GET /auctions/:id/buckets answered (false on a load error).
  loaded: boolean;
  // #11: the database keeps rules in shares (0084+); a database before that has no Buckets and flat rules.
  rulesInShares?: boolean;
  buckets: AuctionBucketApi[];
  // Rules that sit in no share (they don't run while the Auction has Buckets).
  auctionRuleCount: number;
  // /admin/leadgen/auction/:id/edit
  editorPath: string;
  // The share whose rules are open (?share=…), or null.
  share: { bucket: AuctionBucketApi; share: AuctionShareApi } | null;
  // ?share=… named a share that no longer exists.
  shareMissing: boolean;
  // #11: the auction's click choice ("When nothing else is left" needs
  // new_tab_hide, K11) and the companies partners sent lately (rule form).
  clickBehavior?: string;
  companiesSeen?: CompanySeen[];
}

export interface CompanySeen {
  name: string;
  key: string;
}

// #11 (C7): the rule form's Companies tag box. A company picked with a name
// saves into carrier_names (matched case-blind, auction-rules.ts); one that
// came with a key only saves into carrier_keys. Embedded into the page script
// (embedFn), so it stays ES5.
export function companyTagsToMatch(tags: CompanySeen[]): { carrier_names?: string[]; carrier_keys?: string[] } {
  var names: string[] = [];
  var keys: string[] = [];
  for (var i = 0; i < tags.length; i++) {
    var tag = tags[i] as CompanySeen;
    var name = String(tag.name || "").trim();
    var key = String(tag.key || "").trim();
    if (name !== "") names.push(name);
    else if (key !== "") keys.push(key);
  }
  var out: { carrier_names?: string[]; carrier_keys?: string[] } = {};
  if (names.length > 0) out.carrier_names = names;
  if (keys.length > 0) out.carrier_keys = keys;
  return out;
}

// The other way, to edit a saved rule: names first, then keys.
export function matchToCompanyTags(match: unknown): CompanySeen[] {
  var m = (match && typeof match === "object" ? match : {}) as { carrier_names?: unknown; carrier_keys?: unknown };
  var out: CompanySeen[] = [];
  var names = Array.isArray(m.carrier_names) ? m.carrier_names : [];
  var keys = Array.isArray(m.carrier_keys) ? m.carrier_keys : [];
  for (var i = 0; i < names.length; i++) out.push({ name: String(names[i]), key: "" });
  for (var j = 0; j < keys.length; j++) out.push({ name: "", key: String(keys[j]) });
  return out;
}

function pctText(pct: number): string {
  return String(Number(Number(pct).toFixed(2)));
}

function countWords(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function bucketHasConditions(b: AuctionBucketApi): boolean {
  const groups = b.conditions_json?.groups;
  return Array.isArray(groups) && groups.length > 0;
}

function shareColorClass(i: number): string {
  return `lg-bk-c${i % 3}`;
}

function shareRulesHref(editorPath: string, sharePublicId: string): string {
  return `${editorPath}?share=${encodeURIComponent(sharePublicId)}`;
}

function bucketsTabHref(editorPath: string): string {
  return `${editorPath}?tab=rules`;
}

// #11: a share's one-line summary, e.g. "Highest bid · 10% floor · winner only ·
// 5 cards, 1 per offer · waterfall" (or "· 2 rules").
const WINNER_WORDS: Record<string, string> = { highest_bid: "Highest bid", average_bid: "Average bid", sum_bids: "Sum of bids" };
const SHOW_WORDS: Record<string, string> = { disabled: "winner only", enabled: "all, by bid", enabled_unique: "one per company" };
export function shareSummary(s: Pick<AuctionShareApi, "settings" | "rule_count" | "has_waterfall">): string {
  const suffix = s.has_waterfall ? "waterfall" : countWords(s.rule_count, "rule", "rules");
  const st = s.settings;
  if (!st) return suffix;
  const value = Number(Number(st.floor_value).toFixed(2));
  const floor = st.floor_type === "absolute_bid" ? `$${value} floor` : `${value}% floor`;
  const cards = st.show_at_most === 0 ? "no card limit" : countWords(st.show_at_most, "card", "cards");
  const perOffer = st.per_offer_at_most === 0 ? "no limit per offer" : `${st.per_offer_at_most} per offer`;
  return `${WINNER_WORDS[st.winner_logic] ?? st.winner_logic} · ${floor} · ${SHOW_WORDS[st.multi_offer] ?? st.multi_offer} · ${cards}, ${perOffer} · ${suffix}`;
}

const LAST_BUCKET_LINE = "Everyone else · always last · no conditions";

// The data the script needs to fill the Bucket form, move Buckets and fill the
// Simulator's share list. `<` is escaped so the JSON can never close its tag.
function bucketsDataBlob(buckets: readonly AuctionBucketApi[]): string {
  const data = {
    buckets: buckets.map((b) => ({
      public_id: b.public_id,
      name: b.name,
      enabled: b.enabled,
      conditions_json: b.conditions_json ?? { groups: [] },
      shares: b.shares.map((s) => ({ public_id: s.public_id, name: s.name, share_pct: s.share_pct, summary: shareSummary(s) })),
    })),
  };
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function renderBucketRow(
  b: AuctionBucketApi,
  index: number,
  total: number,
  lastEnabledIndex: number,
  fields: readonly RuleBuilderField[],
  editorPath: string,
): string {
  const id = escapeHtml(b.public_id);
  const name = escapeHtml(b.name);
  const hasConditions = bucketHasConditions(b);
  // #11 (C2): the last Bucket catches everyone else; it can't be moved, turned
  // off or deleted (the server refuses it too).
  const isLast = index === total - 1;
  const ifLine = hasConditions
    ? `IF: ${ifSentence(b.conditions_json, fields)}`
    : isLast
      ? LAST_BUCKET_LINE
      : index === 0
        ? "No conditions: every visitor."
        : "No conditions: every visitor who didn't match a Bucket above.";
  const bar = b.shares
    .map((s, j) => {
      const label = escapeHtml(`${s.name} · ${pctText(s.share_pct)}%`);
      return `<span class="${shareColorClass(j)}" style="width:${pctText(s.share_pct)}%" title="${label}">${label}</span>`;
    })
    .join("");
  const shareLines = b.shares
    .map(
      (s, j) => `<div class="lg-bk-share" data-share-row="${escapeHtml(s.public_id)}">
        <i class="lg-bk-dot ${shareColorClass(j)}" aria-hidden="true"></i>
        <span class="lg-bk-share-text">${escapeHtml(s.name)}<span class="lg-bk-wide"> · ${pctText(s.share_pct)}% · <span data-share-summary>${escapeHtml(shareSummary(s))}</span></span> · <b>${s.visitors_since_edit}</b> ${s.visitors_since_edit === 1 ? "visitor" : "visitors"}<span class="lg-bk-wide"> since last edit</span></span>
        <a class="btn btn-sm btn-secondary" href="${escapeHtml(shareRulesHref(editorPath, s.public_id))}" data-open-share-rules="${escapeHtml(s.public_id)}">Open</a>
      </div>`,
    )
    .join("");
  // Plan Section 3 mockup 4: a catch-all above other turned-on Buckets hides them.
  const unreachable =
    b.enabled && !hasConditions && index < lastEnabledIndex
      ? `<p class="lg-bk-info" data-bucket-warning="unreachable">This Bucket has no conditions, so no Bucket below it can ever be reached. Move it to the end of the list.</p>`
      : "";
  const upDisabled = index === 0 ? " disabled" : "";
  const downDisabled = index >= total - 2 ? " disabled" : "";
  return `<div class="lg-bk-row${b.enabled ? "" : " lg-bk-off"}" data-bucket-row="${id}">
    <div class="lg-bk-head"><span class="lg-bk-num">${index + 1}</span><strong class="lg-bk-name">${name}</strong>${
      b.enabled
        ? `<span class="badge badge-published" data-bucket-state="on">On</span>`
        : `<span class="badge badge-draft" data-bucket-state="off">Off</span>`
    }</div>
    <p class="form-help lg-bk-if" data-bucket-if>${ifLine}</p>
    ${unreachable}
    <div class="lg-bk-bar" data-bucket-bar>${bar}</div>
    <div class="lg-bk-shares">${shareLines}</div>
    <div class="lg-bk-actions">
      <button type="button" class="btn btn-sm btn-secondary" data-bucket-edit="${id}">Edit<span class="lg-bk-wide">&nbsp;bucket</span></button>${
        isLast
          ? ""
          : `
      <button type="button" class="btn btn-sm btn-secondary" data-bucket-move="up" data-bucket-id="${id}" aria-label="Move ${name} up"${upDisabled}>&#8593;</button>
      <button type="button" class="btn btn-sm btn-secondary" data-bucket-move="down" data-bucket-id="${id}" aria-label="Move ${name} down"${downDisabled}>&#8595;</button>
      <button type="button" class="btn btn-sm btn-secondary" data-bucket-toggle="${id}" data-bucket-enabled="${b.enabled ? "1" : "0"}">${b.enabled ? "Turn off" : "Turn on"}</button>
      <button type="button" class="btn btn-sm lg-bk-del" data-bucket-delete="${id}" data-bucket-name="${name}">Delete</button>`
      }
    </div>
  </div>`;
}

// The Buckets card at the top of the Rules tab: the list (mockup 1), the empty
// state (mockup 4) or a load error. Not shown while a share's rules are open.
function renderBucketsCard(view: BucketsView, fields: readonly RuleBuilderField[], builder: boolean): string {
  const missing = view.shareMissing
    ? `<p class="${builder ? "studio-note is-warning" : "alert alert-warning"}" data-share-missing>That share wasn't found. It may have been deleted. Here are the Buckets.</p>`
    : "";
  const msg = `<p id="lg-bk-msg" class="lg-bk-err" role="alert" hidden></p>`;
  if (!view.loaded) {
    return `<div class="card lg-bk-card" data-buckets-error>
    <h3>Buckets</h3>
    ${missing}
    <p class="alert alert-error" role="alert">Couldn't load the Buckets. Reload the page to try again.</p>
  </div>`;
  }
  if (view.buckets.length === 0) {
    return `<div class="card lg-bk-card" data-buckets-empty>
    <h3>Buckets</h3>
    ${missing}
    <div class="lg-bk-empty">
      <strong>No Buckets yet</strong>
      <p class="form-help">Add a Bucket with no conditions: it catches every visitor, and its share sets who wins and how many cards show. This Auction's rules move into that share.</p>
      <button type="button" class="btn btn-sm btn-primary" data-bucket-add>+ Add first bucket</button>
    </div>
    ${msg}
  </div>`;
  }
  const buckets = view.buckets;
  let lastEnabledIndex = -1;
  buckets.forEach((b, i) => {
    if (b.enabled) lastEnabledIndex = i;
  });
  const rows = buckets.map((b, i) => renderBucketRow(b, i, buckets.length, lastEnabledIndex, fields, view.editorPath)).join("");
  const notes: string[] = [];
  if (lastEnabledIndex === -1) {
    notes.push(`<p class="lg-bk-info" data-bucket-warning="all-off">Every Bucket is turned off, so every visitor gets this Auction with no rules.</p>`);
  } else if (bucketHasConditions(buckets[lastEnabledIndex]!)) {
    notes.push(
      `<p class="lg-bk-info" data-bucket-warning="no-catch-all">Visitors who match no Bucket get this Auction with no rules. To give them rules, add a last Bucket with no conditions.</p>`,
    );
  }
  if (view.auctionRuleCount > 0) {
    notes.push(
      `<p class="lg-bk-info" data-bucket-warning="outside-rules">${countWords(view.auctionRuleCount, "rule", "rules")} of this Auction ${view.auctionRuleCount === 1 ? "sits" : "sit"} outside its Buckets. ${view.auctionRuleCount === 1 ? "It doesn't" : "They don't"} run while the Auction has Buckets.</p>`,
    );
  }
  return `<div class="card lg-bk-card" data-buckets-list>
    <h3>Buckets</h3>
    ${missing}
    <p class="form-help">After the funnel is finished, each visitor goes to the first Bucket their answers match. Inside a Bucket, visitors take turns between its shares.</p>
    ${rows}
    ${notes.join("\n    ")}
    <div class="lg-bk-actions"><button type="button" class="btn btn-sm btn-primary" data-bucket-add>+ Add bucket</button></div>
    ${msg}
  </div>`;
}

// Add / edit a Bucket (mockup 2). Hidden until "+ Add bucket" or "Edit bucket";
// the script fills it from the #lg-bk-data blob and mounts the same IF builder
// the rule form uses (window.lgRulesBuilder). `fieldsBlob` carries the IF
// builder's fields when the rule form (which normally holds them) is absent.
function renderBucketForm(fieldsFailed: boolean, fieldsBlob: string): string {
  return `<div class="card lg-bk-card" id="lg-bk-form" data-bucket-form hidden>
    <p class="lg-bk-crumb">Who goes where › <b data-bk-form-title>Add bucket</b></p>
    <div class="form-group">
      <label class="form-label" for="lg-bk-name">Bucket name</label>
      <input id="lg-bk-name" class="form-input" maxlength="80" autocomplete="off" />
      <p class="lg-bk-err" data-bk-error="name" role="alert" hidden></p>
    </div>
    <p class="form-help" data-bk-last-line hidden>${LAST_BUCKET_LINE}</p>
    <div class="form-group" data-bk-cond-group>
      <label class="form-label">IF the visitor's answers match (all of these)</label>
      ${fieldsFailed ? `<p class="alert alert-error" data-rule-fields-error>Could not load this auction's funnel questions — reload the page to try again.</p>` : ""}
      <div id="lg-bk-cond-mount" data-bk-cond-mount></div>
      <input type="hidden" id="lg-bk-conditions" value='{"groups":[]}' />
      ${fieldsBlob}
      <p class="form-help">The same condition builder as today's rules. Leave empty to take every visitor who reaches this Bucket.</p>
      <p class="lg-bk-err" data-bk-error="conditions_json" role="alert" hidden></p>
    </div>
    <div class="form-group">
      <label class="form-label">Shares (must add up to 100%)</label>
      <div id="lg-bk-shares" class="lg-scalars" data-bk-shares></div>
      <div class="lg-bk-total">
        <button type="button" class="btn btn-sm btn-secondary" id="lg-bk-share-add">+ Add share</button>
        <span class="lg-editor-spacer"></span>
        <span class="badge lg-bk-total-ok" id="lg-bk-total" data-bk-total>Total 100%</span>
      </div>
      <p class="form-help" data-bk-split-help>To split offers by percentage, give each offer its own share: open the share and add a rule that shows only that offer.</p>
      <p class="form-help">A new share starts as a copy of the first.</p>
      <p class="lg-bk-err" data-bk-error="shares" role="alert" hidden></p>
      <template id="lg-bk-share-template"><div class="lg-bk-sharerow" data-bk-share-row>
        <input class="form-input" data-bk-share-name maxlength="80" autocomplete="off" aria-label="Share name" />
        <p class="form-help" data-bk-share-summary hidden></p>
        <span class="lg-bk-pct"><input type="number" class="form-input" data-bk-share-pct min="0.01" max="100" step="0.01" aria-label="Share of the Bucket (%)" /><span class="lg-affix">%</span></span>
        <a class="btn btn-sm btn-secondary" data-bk-share-open hidden>Open</a>
        <button type="button" class="btn btn-sm btn-secondary" data-bk-share-up aria-label="Move share up">&#8593;</button>
        <button type="button" class="btn btn-sm btn-secondary" data-bk-share-down aria-label="Move share down">&#8595;</button>
        <button type="button" class="btn btn-sm lg-bk-del" data-bk-share-remove aria-label="Remove share">&#10005;</button>
        <p class="lg-bk-err" data-bk-share-error role="alert" hidden></p>
      </div></template>
    </div>
    <p class="lg-bk-err" data-bk-error="form" role="alert" hidden></p>
    <div class="lg-bk-actions">
      <button type="button" class="btn btn-primary" id="lg-bk-save">Save bucket</button>
      <button type="button" class="btn btn-outline" id="lg-bk-cancel">Cancel</button>
    </div>
    <p class="form-help" data-bk-note><span data-bk-note-restart>Saving restarts this Bucket's turn count. </span>Changes are live as soon as they're saved, as with rules today. Try them in the Simulator first.</p>
  </div>`;
}

// #11 (C7, screens section 3): the share page's top card, "how this share's
// auction runs": the settings that left the auction. Saved with the Bucket
// (PATCH …/buckets/:id, every share as it is plus this one's settings), which
// keeps the Bucket's turn counts (settings only, C1).
function renderShareSettingsCard(view: BucketsView, participating: ParticipatingOffer[], builder: boolean): string {
  if (view.share === null) return "";
  const { bucket, share } = view.share;
  const st = share.settings;
  if (!st) return "";
  const offers = [...offerNamesById(participating)];
  const sourceOptions: Array<[string, string]> = [["", "All remaining"], ...offers.map(([id, name]): [string, string] => [String(id), name])];
  if (st.backfill_source_offer_id !== null && !offers.some(([id]) => id === st.backfill_source_offer_id)) {
    sourceOptions.push([String(st.backfill_source_offer_id), `offer ${st.backfill_source_offer_id} (not in this auction)`]);
  }
  const clickHide = view.clickBehavior === "new_tab_hide";
  const triggers: Array<[string, string]> = [
    ["on_slot_exhaustion", "When slots run out"],
    ["on_click", "On click"],
    ["on_dismiss", "On close"],
  ];
  if (clickHide || st.backfill_trigger === "on_nothing_left") triggers.push(["on_nothing_left", "When nothing else is left"]);
  // auction-core.ts:540: with "All, one per company", fill never repeats a company.
  const fillShown = st.multi_offer === "enabled_unique" && st.backfill === "enabled" ? "enabled_unique" : st.backfill;
  const payoutTypes = mixedPayoutWarning(st.mixed_payout_warn === 1, participating);
  const warn = payoutTypes.length > 0
    ? `<div class="${builder ? "studio-note is-warning" : "lg-warn"}" data-mixed-payout-warn>Mixed payouts · ${escapeHtml(payoutTypes.join(", "))} · Prefer a fixed amount for the lowest accepted bid</div>`
    : "";
  const shares = bucket.shares.map((s) => ({ public_id: s.public_id, name: s.name, share_pct: s.share_pct }));
  const blob = JSON.stringify({ bucket: bucket.public_id, share: share.public_id, shares }).replace(/</g, "\\u003c");
  const limit = (id: string, label: string, value: number, help: string): string => `<div class="form-group lg-insp-control">
      <label class="form-label" for="${id}">${escapeHtml(label)}</label>
      <div class="lg-inline"><input id="${id}" type="number" class="form-input" min="1" step="1" value="${value === 0 ? "" : value}"${value === 0 ? " disabled" : ""} /><span class="form-help">cards</span>
      <div class="studio-segmented lg-insp-chips" role="group" aria-label="${escapeHtml(label)}: no limit"><button type="button" class="btn btn-sm ${value === 0 ? "btn-primary" : "btn-secondary"}" data-insp-option="nolimit" data-share-nolimit="${id}" aria-pressed="${value === 0 ? "true" : "false"}">No limit</button></div></div>
      <p class="form-help">${escapeHtml(help)}</p>
    </div>`;
  return `<div class="card" data-share-settings>
    ${warn}
    <div class="lg-scalars">
      <div class="form-group lg-insp-control">
        <label class="form-label" for="lg-s-timeout">Wait for partners at most</label>
        <div class="lg-inline"><input id="lg-s-timeout" type="number" class="form-input" min="0" step="1" value="${st.timeout_ms}" /><span class="form-help">ms</span></div>
      </div>
      ${chipsField("lg-s-winner", "Winner", st.winner_logic, [["highest_bid", "Highest bid"], ["average_bid", "Average bid"], ["sum_bids", "Sum of bids"]])}
    </div>
    <div class="form-group lg-insp-control">
      <span class="form-label">Lowest accepted bid</span>
      ${chipButtons("lg-s-floor-type", "Lowest accepted bid", st.floor_type, [["percentage_of_max", "% of the top bid"], ["absolute_bid", "A fixed amount"]])}
      <div class="lg-inline"><input id="lg-s-floor-value" ${builder ? PRICE_BOX_ATTRS : 'type="number"'} class="form-input" min="0" step="0.01" value="${Number(Number(st.floor_value).toFixed(2))}" aria-label="Lowest accepted bid value" /><span class="form-help">counts</span>
      ${chipButtons("lg-s-floor-counts", "Lowest accepted bid counts", st.floor_counts, [["all", "All offers"], ["bidding", "Only offers that bid"]])}</div>
    </div>
    ${switchField("lg-s-warn", "Warn when offers are paid differently", st.mixed_payout_warn === 1)}
    ${chipsField("lg-s-multi", "Show", st.multi_offer, [["disabled", "The winner only"], ["enabled", "All, by bid"], ["enabled_unique", "All, one per company"]], "A waterfall step always shows all its offers.")}
    ${switchField("lg-s-surface", "Include fixed-price offers", st.surface_static_bid_offers === 1)}
    <div class="lg-scalars">
      ${limit("lg-s-show", "Show at most", st.show_at_most, "Most cards a visitor sees at once.")}
      ${limit("lg-s-per-offer", "From one offer, at most", st.per_offer_at_most, "Most cards one partner can fill.")}
    </div>
    ${chipsField("lg-s-backfill", "Fill empty slots", st.backfill, [["disabled", "Off"], ["enabled", "On"], ["enabled_unique", "On, never repeat a company"]], "", "", fillShown)}
    <div class="lg-scalars">
      ${selectField("lg-s-trigger", "Fill them", st.backfill_trigger, triggers)}
      ${selectField("lg-s-source", "Fill from offer", st.backfill_source_offer_id === null ? "" : String(st.backfill_source_offer_id), sourceOptions)}
    </div>
    <script type="application/json" id="lg-s-data">${blob}</script>
    <button type="button" class="btn btn-primary" id="lg-s-save">Save</button>
    <p id="lg-s-msg" class="form-help" hidden></p>
  </div>`;
}

export function renderRulesPanel(
  rules: LeadgenAuctionRuleApi[],
  participating: ParticipatingOffer[],
  fields: readonly RuleBuilderField[] = [],
  fieldsFailed = false,
  // F27: null = the Rules tab exactly as before Buckets.
  view: BucketsView | null = null,
  builder = false,
): string {
  const inShare = view !== null && view.share !== null;
  const listMode = view !== null && !inShare && view.loaded && view.buckets.length > 0;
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
  const fieldsBlob = `<script type="application/json" id="lg-r-cond-fields">${fieldsJson}</script>`;
  const rulesHtml =
    rules.length === 0
      ? `<p class="form-help" data-rules-empty>No rules yet.</p>`
      : `${waterfalls.length > 0 ? `<h4>Waterfalls</h4>${inShare ? "" : renderWaterfallCoverage(waterfalls)}${waterfalls.map((w) => renderWaterfallRow(w, names, live, fields, inShare)).join("")}` : ""}
${tierRules.length > 0 ? `<h4>Tier-level</h4>${tierRules.map(row).join("")}` : ""}
<h4>Offer-level</h4>${offerRules.map(row).join("") || `<p class="form-help">None.</p>`}
<h4>Companies</h4>${carrierRules.map(row).join("") || `<p class="form-help">None.</p>`}`;

  // Buckets list mode: no flat rules list and no rule form (every rule sits in
  // a share; its "Open" opens it).
  if (listMode && view !== null) {
    return `<div class="lg-apanel" data-panel="rules">
  ${renderBucketsCard(view, fields, builder)}
  ${renderBucketForm(fieldsFailed, fieldsBlob)}
</div>`;
  }

  const bucketsTop = view !== null && !inShare ? `${renderBucketsCard(view, fields, builder)}\n  ${view.loaded ? renderBucketForm(fieldsFailed, "") : ""}` : "";
  // #11: rules belong to a share, so when the buckets fail to load there is no rule list or rule form to show.
  if (view !== null && !inShare && !view.loaded && view.rulesInShares) return `<div class="lg-apanel" data-panel="rules">\n  ${bucketsTop}\n</div>`;
  const rulesCard =
    inShare && view !== null && view.share !== null
      ? `<div class="card" data-share-rules>
    <h3>Rules</h3>
    <p class="form-help">These run only for visitors in this share.</p>
    <div id="lg-a-rules-list">${rulesHtml}</div>
    <script type="application/json" id="lg-a-rules-data">${rulesEditData(rules)}</script>
    <p id="lg-a-rules-msg" class="form-help" hidden></p>
    <div class="lg-bk-actions">
      <button type="button" class="btn btn-sm btn-primary" id="lg-a-share-add-rule">+ Add a rule</button>
      <a class="btn btn-sm btn-secondary" href="${escapeHtml(bucketsTabHref(view.editorPath))}" data-back-to-buckets>&#8592; Back to Buckets</a>
    </div>
  </div>`
      : `<div class="card">
    <h3>Rules — IF/THEN for offers, tiers and carriers</h3>
    <div id="lg-a-rules-list">${rulesHtml}</div>
    <script type="application/json" id="lg-a-rules-data">${rulesEditData(rules)}</script>
    <p id="lg-a-rules-msg" class="form-help" hidden></p>
  </div>`;
  const waterfallHelp = inShare
    ? "Inside a share, a waterfall covers the whole share, because the split is set on the shares."
    : "The waterfalls of an auction split its traffic: together they cover at most 100%.";
  // #11: the share page opens with the crumb, then how this share's auction
  // runs (screens section 3), then its rules.
  const shareTop =
    inShare && view !== null && view.share !== null
      ? `<p class="lg-bk-crumb" data-share-crumb><a href="${escapeHtml(bucketsTabHref(view.editorPath))}">Who goes where</a> › ${escapeHtml(view.share.bucket.name)} › <b>${escapeHtml(view.share.share.name)} (${pctText(view.share.share.share_pct)}%)</b></p>
  ${renderShareSettingsCard(view, participating, builder)}`
      : "";
  const companies = view?.companiesSeen ?? [];
  const companyList = companies
    .map((co) => `<option value="${escapeHtml(co.name || co.key)}" data-company-name="${escapeHtml(co.name)}" data-company-key="${escapeHtml(co.key)}"></option>`)
    .join("");
  const fromOfferOptions = offerChoices.map(([id, name]) => `<option value="${id}">${escapeHtml(name)}</option>`).join("");
  return `<div class="lg-apanel" data-panel="rules">
  ${bucketsTop}
  ${shareTop}
  ${rulesCard}
  <div class="card" id="lg-a-rule-builder"${inShare ? " hidden" : ""}>
    <h4 id="lg-a-rule-heading">Add a rule</h4>
    ${chipsField("lg-r-level", "Applies to", "offer", [["offer", "One offer"], ["tier", "A group of offers"], ["carrier", "Companies"]], "", " data-rule-level-field")}
    ${chipsField("lg-r-action", "Then", "include_only", [["include_only", "Show only"], ["exclude", "Hide"], ["waterfall", "Waterfall"]], "Hide acts before the floor and the winner. Show only acts after the floor and before the winner.")}
    <div class="form-group">
      <label class="form-label" for="lg-r-priority">Order</label>
      <input id="lg-r-priority" type="number" class="form-input" step="1" value="100" />
    </div>
    <div class="form-group" data-rule-waterfall-field hidden>
      <label class="form-label">Tiers — the visitor sees the first tier that shows a result</label>
      <p class="form-help">Tier 2 is only called if Tier 1 shows nothing, and so on. An offer counts only if the visitor meets its own rules (regions, cap, the rules above). A tier with several offers shows them together, like an offerwall. ${waterfallHelp}</p>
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
    <div data-rule-carrier-field hidden>
      <div class="form-group lg-insp-control">
        <label class="form-label" for="lg-r-company-input">Companies</label>
        <div id="lg-r-company-tags" data-company-tags></div>
        <input id="lg-r-company-input" class="form-input" list="lg-r-companies-seen" autocomplete="off" placeholder="Type a company and press Enter" />
        <datalist id="lg-r-companies-seen">${companyList}</datalist>
      </div>
      <div class="form-group lg-insp-control">
        <label class="form-label" for="lg-r-from-offer">From offer</label>
        <select id="lg-r-from-offer" class="form-select"><option value="">Any offer</option>${fromOfferOptions}</select>
      </div>
      ${chipsField("lg-r-none", "If none of them is there", "1", [["1", "Show nothing"], ["0", "Show the others"]], "", " data-rule-none-field")}
    </div>
    <div class="form-group">
      <label class="form-label">IF — conditions</label>
      <p class="form-help">Pick a funnel question and its answer, or a visitor fact (state, OS, UTM, FB placement, date, time of day). No conditions = always.</p>
      ${fieldsFailed ? `<p class="alert alert-error" data-rule-fields-error>Could not load this auction's funnel questions — reload the page to try again.</p>` : ""}
      <div id="lg-r-cond-mount" data-rule-cond-mount></div>
      <input type="hidden" id="lg-r-conditions" value='{"groups":[]}' />
      ${fieldsBlob}
    </div>
    ${switchField("lg-r-strictly", "Overrides other rules", false, " data-rule-strictly-field")}
    <label class="lg-check"><input type="checkbox" id="lg-r-enabled" checked /> On</label>
    <div><button type="button" class="btn btn-primary" id="lg-a-rule-add">Add rule</button> <button type="button" class="btn btn-outline" id="lg-a-rule-cancel" hidden>Cancel</button></div>
    <p id="lg-a-rule-msg" class="form-help" hidden></p>
  </div>
</div>`;
}

// #11 (K6): cards are always made from each offer's own card: the "By hand"
// mode and its four boxes (headline, subheadline, logo, small print) are gone,
// and the save always sends automatic (the server refuses manual).
function renderBannerPanel(banner: BannerConfig): string {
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
    <p class="form-help" data-card-text-help>A card's text comes from its offer: the partner's reply, or the offer's own "Card the visitor sees".</p>

    <div data-banner-panel="automatic">
      <p class="form-help">Maps ONLY the canonical normalized Carrier fields → banner slot ids. Saved provider sample responses configure each Offer's parser, not raw auction maps.</p>
      <div id="lg-a-fieldmap">${fieldMapRows}</div>
    </div>

    <div class="lg-scalars">
      <div class="form-group"><label class="form-label" for="lg-b-cta">Button text</label><input id="lg-b-cta" class="form-input" data-banner-config="cta" placeholder="VIEW MY RATE" value="${escapeHtml(cfg("cta"))}" /><p class="form-help">Shown on every card. Blank uses VIEW MY RATE.</p></div>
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

function renderSimAnswerPicker(funnels: readonly SimFunnel[], fields: readonly RuleBuilderField[] | null): string {
  if (funnels.length === 0 && fields && !fields.some(f => f.group === "question")) return "";
  return `
    <fieldset id="lg-sim-answer-picker" class="form-group"${fields === null ? " data-questions-unavailable" : ""}>
      <legend>Answers</legend>
      <div class="lg-scalars">
        <div>
          <label class="form-label" for="lg-sim-question">Add an answer</label>
          <select id="lg-sim-question" class="form-select" disabled><option value="">Choose a question</option></select>
        </div>
        <div id="lg-sim-answer-value" hidden>
          <label class="form-label" for="lg-sim-answer">Answer</label>
          <div id="lg-sim-answer-control"></div>
        </div>
      </div>
      <p id="lg-sim-answer-error" class="alert alert-error" role="alert" hidden></p>
    </fieldset>`;
}

function renderSimulatorPanel(
  rules: LeadgenAuctionRuleApi[],
  participating: ParticipatingOffer[],
  funnels: readonly SimFunnel[] = [],
  // F27: the Auction's Buckets (empty = no Buckets: the Simulator as before).
  buckets: readonly AuctionBucketApi[] = [],
  answerPicker = "",
  builder = false,
): string {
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
  // F27: with Buckets the waterfall comes from the share the run is placed in
  // (its first waterfall whose IF matches), so the old by-share picker is
  // replaced by the Bucket / share pickers below.
  const waterfalls = buckets.length > 0 ? [] : rules.filter((r) => r.action === "waterfall" && r.enabled);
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
  // F27 (mockup 5): force a Bucket and share, or let the run be placed like
  // the next visitor. The share list follows the chosen Bucket (script).
  const bucketPicker =
    buckets.length === 0
      ? ""
      : `<div class="lg-scalars" data-sim-buckets>
      <div class="form-group">
        <label class="form-label" for="lg-sim-bucket">Bucket</label>
        <select id="lg-sim-bucket" class="form-select" data-sim-bucket>
          <option value="">Automatic: first match</option>
          ${buckets
            .map((b) => `<option value="${escapeHtml(b.public_id)}">${escapeHtml(b.enabled ? b.name : `${b.name} (turned off)`)}</option>`)
            .join("")}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label" for="lg-sim-share">Share</label>
        <select id="lg-sim-share" class="form-select" data-sim-share disabled>
          <option value="">Automatic: next in turn</option>
        </select>
      </div>
    </div>
    <p class="form-help" data-sim-buckets-help>You can also force a Bucket and share, to test a path that isn't next in turn.</p>`;
  return `<div class="lg-apanel" data-panel="simulator">
  <div class="card">
    <h3>Simulator (dry-run)</h3>
    <p class="form-help" data-simulator-dryrun>${builder ? "Staging carrier lookup · No writes" : "Dry-run explainability trace against sample answers. No writes; staging-only carrier resolve."}</p>
    ${funnelPicker}
    ${bucketPicker}
    ${waterfallPicker}${answerPicker}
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

// This picker edits the simulator's existing JSON input. The Run button reads
// that input on every try, including edits made by hand.
const SIM_ANSWER_PICKER_SCRIPT = `
(function () {
  var picker = document.getElementById('lg-sim-answer-picker');
  if (!picker) { return; }
  var funnel = document.getElementById('lg-sim-funnel');
  var question = document.getElementById('lg-sim-question');
  var valueGroup = document.getElementById('lg-sim-answer-value');
  var control = document.getElementById('lg-sim-answer-control');
  var raw = document.getElementById('lg-sim-answers');
  var error = document.getElementById('lg-sim-answer-error');
  var fields = Object.create(null);
  var requestNumber = 0;

  function option(select, value, label) {
    var node = document.createElement('option');
    node.value = value;
    node.textContent = label;
    select.appendChild(node);
    return node;
  }
  function readAnswers() {
    try {
      var answers = JSON.parse(raw.value.trim() || '{}');
      if (answers && typeof answers === 'object' && !Array.isArray(answers)) { return answers; }
    } catch (e) { /* keep the operator's text for correction */ }
    return null;
  }
  function renderAnswer() {
    var field = fields[question.value];
    valueGroup.hidden = !field;
    control.textContent = '';
    var answers = readAnswers();
    error.hidden = answers !== null;
    if (!answers) { error.textContent = 'Sample answers must be a JSON object.'; }
    if (!field) { return; }
    var key = field.internal_field;
    var current = answers && Object.prototype.hasOwnProperty.call(answers, key) ? answers[key] : undefined;
    var choices = field.stored_choices && field.stored_choices.length ? field.stored_choices : field.choices || [];
    var listed = choices.length > 0;
    var input = document.createElement(listed ? 'select' : 'input');
    input.setAttribute('id', 'lg-sim-answer');
    input.className = listed ? 'form-select' : 'form-input';
    if (listed) {
      option(input, '', 'Choose an answer');
      choices.forEach(function (choice) {
        var value = choice.stored !== undefined ? choice.stored : choice.value;
        option(input, JSON.stringify(value), choice.label);
      });
      if (current !== undefined) {
        var saved = JSON.stringify(current);
        input.value = saved;
        if (input.value !== saved) {
          option(input, saved, 'Custom (kept)').disabled = true;
          input.value = saved;
        }
      }
    } else {
      input.value = current === undefined ? '' : String(current);
    }
    function writeAnswer() {
      var updated = readAnswers();
      if (!updated) { error.textContent = 'Sample answers must be a JSON object.'; error.hidden = false; return; }
      if (input.value === '') {
        delete updated[key];
      } else {
        var value = listed ? JSON.parse(input.value) : input.value;
        if (!listed && field.value_type === 'number' && value.trim() !== '' && isFinite(Number(value))) { value = Number(value); }
        Object.defineProperty(updated, key, { value: value, enumerable: true, writable: true, configurable: true });
      }
      raw.value = JSON.stringify(updated, null, 2);
      error.hidden = true;
    }
    input.addEventListener('change', writeAnswer);
    if (!listed) { input.addEventListener('input', writeAnswer); }
    control.appendChild(input);
  }
  function fillQuestions(list, message) {
    fields = Object.create(null);
    question.textContent = '';
    var prompt = option(question, '', 'Choose a question');
    list.forEach(function (field) {
      if (field.group !== 'question') { return; }
      fields[field.internal_field] = field;
      option(question, field.internal_field, field.label);
    });
    question.value = '';
    question.disabled = Object.keys(fields).length === 0;
    if (question.disabled) { prompt.textContent = message || 'No questions available'; }
    renderAnswer();
  }
  function loadQuestions() {
    var variant = funnel ? funnel.value : '';
    var request = ++requestNumber;
    if (!variant || variant === 'none') {
      var source = document.getElementById('lg-r-cond-fields');
      var failed = picker.hasAttribute('data-questions-unavailable');
      fillQuestions(source ? JSON.parse(source.textContent) : [], failed ? 'Could not load questions' : '');
      return;
    }
    fillQuestions([], 'Loading questions…');
    fetch('/api/admin/leadgen/variants/' + encodeURIComponent(variant) + '/rule-fields', {
      credentials: 'same-origin', headers: { 'Accept': 'application/json' }
    }).then(function (response) {
      if (!response.ok) { throw new Error('Could not load questions'); }
      return response.json();
    }).then(function (body) {
      if (request === requestNumber) { fillQuestions(body.fields); }
    }).catch(function () {
      if (request === requestNumber) { fillQuestions([], 'Could not load questions'); }
    });
  }
  // These transient controls live inside the editor's unsaved-changes guard.
  function stopDirtyEvent(event) { event.stopPropagation(); }
  picker.addEventListener('input', stopDirtyEvent);
  picker.addEventListener('change', stopDirtyEvent);
  question.addEventListener('change', renderAnswer);
  raw.addEventListener('input', renderAnswer);
  if (funnel) { funnel.addEventListener('change', loadQuestions); }
  loadQuestions();
}());
`;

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

// F27: the tab the editor opens on. Analytics loads on click only, so it is
// not a starting tab.
type EditorTab = "settings" | "participating" | "rules" | "banner" | "simulator" | "analytics";
const START_TABS: readonly EditorTab[] = ["settings", "participating", "rules", "banner", "simulator"];

function parseStartTab(raw: string | undefined): EditorTab {
  const t = (raw ?? "").trim();
  return (START_TABS as readonly string[]).includes(t) ? (t as EditorTab) : "settings";
}

function funnelBackPath(raw: string | undefined, requestUrl: string): string | undefined {
  const prefix = "/admin/leadgen/";
  if (!raw?.startsWith(prefix)) return undefined;
  const base = new URL(requestUrl);
  const target = new URL(raw, base);
  return target.origin === base.origin && target.pathname.startsWith(prefix) ? raw : undefined;
}

// Every panel is rendered as `<div class="lg-apanel" data-panel="…"` (Settings
// with " active"); move "active" to the starting tab's panels. Author text is
// escaped, so it can never contain this markup.
function openOnTab(panelsHtml: string, tab: EditorTab): string {
  if (tab === "settings") return panelsHtml;
  return panelsHtml
    .split('<div class="lg-apanel active" data-panel="settings"')
    .join('<div class="lg-apanel" data-panel="settings"')
    .split(`<div class="lg-apanel" data-panel="${tab}"`)
    .join(`<div class="lg-apanel active" data-panel="${tab}"`);
}

function auctionDataBlob(a: LeadgenAuctionApi): string {
  const data = { auction_public_id: a.public_id, auction_id: a.id, auction_type: a.auction_type };
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function auctionEditorHtml(
  a: LeadgenAuctionApi,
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
  // F27: the Buckets view of the Rules tab (null = as before) and the tab the
  // page opens on (?tab=…, or Rules when a share's rules are open).
  extra: {
    buckets?: BucketsView | null;
    startTab?: EditorTab;
    defaultVersionPublicId?: string;
    backPath?: string;
    canPickCappedOffer?: boolean;
    // FULL-FN (C-27): the screens' host plus the split list's own pieces.
    native?: { host: string; list: string; styles: string; scripts: string };
    tags?: Record<string, string>;
    shown?: Record<string, unknown>;
  } = {},
): string {
  const bucketsView = extra.buckets ?? null;
  const startTab: EditorTab = extra.startTab ?? "settings";
  const backLink = extra.backPath
    ? `\n    <a href="${escapeHtml(extra.backPath)}" class="btn btn-outline">← Back to the funnel</a>`
    : "";
  const head = `<div class="lg-editor-head">${backLink}
    <a href="/admin/leadgen/auction" class="btn btn-outline">&#8592; Auctions</a>
    <h2 class="lg-editor-title">${escapeHtml(a.auction_name)}</h2>
    <code class="lg-editor-pubid">${escapeHtml(a.public_id)}</code>${statusBadge(a.status)}
    <span class="lg-editor-spacer"></span>
    <button type="button" id="lg-a-save" class="btn btn-primary">Save settings</button>
  </div>`;

  const tabButton = (tab: EditorTab, label: string): string =>
    `<button type="button" class="lg-atab${tab === startTab ? " active" : ""}" data-tab="${tab}">${label}</button>`;
  const subtabs = `<nav class="lg-atabs" aria-label="Auction editor tabs">
  ${tabButton("settings", "Settings")}
  ${tabButton("participating", "Participating Offers")}
  ${tabButton("rules", "Who goes where")}
  ${tabButton("banner", "Banner builder")}
  ${tabButton("simulator", "Simulator")}
  ${tabButton("analytics", "Analytics")}
</nav>`;

  const simBuckets = bucketsView !== null && bucketsView.loaded ? bucketsView.buckets : [];
  const answerPicker = renderSimAnswerPicker(simFunnels, ruleFields);
  const sharePublicId = bucketsView?.share?.share.public_id ?? "";
  const panels = openOnTab(
    `${renderSettingsPanel(a, quoteName, quoteOptions)}
  ${renderParticipatingPanel(a, participating, activity, verticals, !!extra.native)}
  ${renderRulesPanel(rules, participating, ruleFields ?? [], ruleFields === null, bucketsView, !!extra.native)}
  ${renderRelocatedFunnelRulesPanel(relocatedQuotes, defaultQuotePublicId, extra.defaultVersionPublicId, !!extra.native)}
  ${renderBannerPanel(banner)}
  ${renderSimulatorPanel(rules, participating, simFunnels, simBuckets, answerPicker, !!extra.native)}
  ${renderAnalyticsPanel()}`,
    startTab,
  );
  const content = `${renderLeadgenTabs("auction")}
<div id="lg-auction-editor" data-auction-id="${a.id}" data-auction-public-id="${escapeHtml(a.public_id)}" data-auction-type="${escapeHtml(a.auction_type)}"${sharePublicId !== "" ? ` data-share-id="${escapeHtml(sharePublicId)}"` : ""}>
  ${extra.native ? extra.native.host : ""}${head}
  <p id="lg-auction-error" class="alert alert-error" hidden role="alert"></p>
  <p id="lg-auction-ok" class="alert alert-success" hidden role="status"></p>
  ${subtabs}
  ${panels}
  <script type="application/json" id="lg-auction-data">${auctionDataBlob(a)}</script>${extra.native ? `
  <script type="application/json" id="lg-auction-tags">${JSON.stringify(extra.tags ?? {})}</script>` : ""}${extra.native && extra.shown ? `
  <script type="application/json" id="lg-auction-shown">${JSON.stringify(extra.shown).replace(/</g, "\\u003c")}</script>` : ""}
  ${simBuckets.length > 0 ? `<script type="application/json" id="lg-bk-data">${bucketsDataBlob(simBuckets)}</script>` : ""}
</div>${extra.native ? extra.native.list : ""}`;

  return leadgenPageShell({
    builder: !!extra.native,
    form: !!extra.native,
    activePath: "/admin/leadgen/auction",
    userEmail: brand.userEmail,
    conversionsUiEnabled: brand.conversionsUiEnabled,
    content,
    styles: LG_AUCTIONS_STYLES + (extra.native ? extra.native.styles + confirmCss + ".studio-confirm>b{overflow-wrap:anywhere}.studio-confirm>p:empty{margin:0 0 12px}" : ""),
    // §13-D5: RULES_BUILDER_SCRIPT (window.lgRulesBuilder, the shared §21.4
    // condition builder) + RELOCATED_RULES_SCRIPT (the relocated editor's OWN
    // picker + REST-driven CRUD) power the panel mounted above.
    scripts: auctionEditorScript(!!extra.canPickCappedOffer, !!extra.native) + (answerPicker ? SIM_ANSWER_PICKER_SCRIPT : "") + RULES_BUILDER_SCRIPT +
      (extra.native ? renderRelocatedRulesScript(!!extra.defaultVersionPublicId, true) + extra.native.scripts :
        extra.defaultVersionPublicId ? RELOCATED_RULES_SCRIPT_WITH_VERSION : RELOCATED_RULES_SCRIPT),
  });
}

function auctionNotFoundPage(brand: LeadgenBranding, builder: boolean): string {
  const content = `${renderLeadgenTabs("auction")}
<div class="card"><div class="empty-state">
  <p>Auction not found.</p>
  <a href="/admin/leadgen/auction" class="btn btn-primary">Back to Auctions</a>
</div></div>`;
  return leadgenPageShell({
    builder,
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
  const auctionRes = await apiJson<LeadgenAuctionApi>(c.env, `/api/admin/leadgen/auctions/${encodeURIComponent(idParam)}`);
  if (!auctionRes.ok) return c.html(auctionNotFoundPage(branding(c), useInspectorV2(c)), 404);
  const a = auctionRes.body;

  const encoded = encodeURIComponent(a.public_id);
  const offersRes = await apiJson<{ items: ParticipatingOffer[] }>(c.env, `/api/admin/leadgen/auctions/${encoded}/offers`);
  const participating = offersRes.ok ? offersRes.body.items : [];
  // F27 Buckets. ?share=<lgas_…> opens that share's rules (the Rules tab);
  // without it the rules listed are the ones in no share — every rule of an
  // Auction without Buckets, exactly as before.
  const bucketsRes = await apiJson<{ items: AuctionBucketApi[]; auction_rule_count: number }>(
    c.env,
    `/api/admin/leadgen/auctions/${encoded}/buckets`,
  );
  const buckets = bucketsRes.ok && Array.isArray(bucketsRes.body.items) ? bucketsRes.body.items : [];
  const shareParam = c.req.query("share")?.trim() ?? "";
  let openShare: BucketsView["share"] = null;
  for (const bucket of buckets) {
    const share = bucket.shares.find((s) => s.public_id === shareParam);
    if (shareParam !== "" && share !== undefined) openShare = { bucket, share };
  }
  const rulesPath =
    openShare !== null
      ? `/api/admin/leadgen/auctions/${encoded}/rules?share=${encodeURIComponent(openShare.share.public_id)}`
      : `/api/admin/leadgen/auctions/${encoded}/rules`;
  const rulesRes = await apiJson<{ items: LeadgenAuctionRuleApi[]; companies_seen?: CompanySeen[] }>(c.env, rulesPath);
  const bucketsView: BucketsView = {
    loaded: bucketsRes.ok,
    rulesInShares: bucketsRes.ok || await rulesHaveShares(c.env.DB),
    buckets,
    auctionRuleCount: bucketsRes.ok ? Number(bucketsRes.body.auction_rule_count) || 0 : 0,
    editorPath: `/admin/leadgen/auction/${encoded}/edit`,
    share: openShare,
    shareMissing: bucketsRes.ok && shareParam !== "" && openShare === null,
    clickBehavior: a.click_behavior,
    companiesSeen: rulesRes.ok ? rulesRes.body.companies_seen ?? [] : [],
  };
  const startTab: EditorTab = shareParam !== "" ? "rules" : parseStartTab(c.req.query("tab"));
  const bannerRes = await apiJson<BannerConfig>(c.env, `/api/admin/leadgen/auctions/${encoded}/banner`);
  // OWNER 2026-10-01: the IF builder's fields — the questions of the funnels
  // that run this auction + the visitor facts (rule-fields.ts).
  const ruleFieldsRes = await apiJson<{ fields: RuleBuilderField[] }>(c.env, `/api/admin/leadgen/auctions/${encoded}/rule-fields`);
  const funnelsRes = await apiJson<{ items: SimFunnel[] }>(c.env, `/api/admin/leadgen/auctions/${encoded}/funnels`);
  const quotesRes = await apiJsonAll<QuoteOption>(c.env, "/api/admin/leadgen/quotes");

  const quotes = quotesRes.ok ? quotesRes.body.items : [];
  const attributedQuote = quotes.find((q) => q.id === a.quote_id) ?? null;
  const activity = attributedQuote?.activity ?? "";
  // The search picker can add an offer before it belongs to the auction's GET
  // /offers list. Include its cap readout only when there is a capped offer
  // to pick (searchOffersHandler, offers-handlers.ts:1013–1024).
  const canPickCappedOffer = participating.some(offer => offer.cap_enabled) || await c.env.DB
    .prepare("SELECT 1 FROM leadgen_offers WHERE cap_enabled = 1 AND status = 'active' AND (? = '' OR activity = ?) LIMIT 1")
    .bind(activity, activity)
    .first().then(row => row != null, () => true);
  const verticals = attributedQuote ? parseVerticals(attributedQuote.verticals_json) : [];
  const quoteOptions = quotes
    .map((q) => `<option value="${q.id}"${q.id === a.quote_id ? " selected" : ""}>${escapeHtml(q.quote_name)} (${escapeHtml(q.activity)})</option>`)
    .join("");
  // The relocated rules picker takes its initial quote from a funnel link
  // when that public ID is in the existing list. Otherwise it opens on the
  // auction's attributed quote. The Settings picker keeps that attribution.
  const relocatedQuotes: RelocatedRuleQuote[] = quotes.map((q) => ({
    id: q.id,
    public_id: q.public_id,
    quote_name: q.quote_name,
    activity: q.activity,
  }));
  const quoteParam = c.req.query("quote");
  const requestedQuote = relocatedQuotes.find((q) => q.public_id === quoteParam);
  const defaultQuotePublicId = (requestedQuote ?? attributedQuote)?.public_id ?? null;

  // What this window shows: each Save sends the tag of its own record.
  const tags: Record<string, string> = {
    settings: await settingsTag(a),
    ...(offersRes.ok && { offers: await offersTag(participating) }),
    ...(bannerRes.ok && { banner: await bannerTag(bannerRes.body) }),
    order: await bucketOrderTag(buckets),
  };
  for (const rule of rulesRes.ok ? rulesRes.body.items : []) tags[`rule:${rule.public_id}`] = await ruleTag(rule);
  for (const bucket of buckets) tags[`bucket:${bucket.public_id}`] = await bucketTag(bucket);

  const banner: BannerConfig = bannerRes.ok ? bannerRes.body : { auction_id: a.id, mode: "automatic", field_map_json: {}, banner_config_json: null };

  return c.html(
    auctionEditorHtml(
      a,
      participating,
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
      {
        buckets: bucketsView,
        startTab,
        defaultVersionPublicId: c.req.query("version") || undefined,
        backPath: funnelBackPath(c.req.query("back"), c.req.url),
        canPickCappedOffer,
        native: useInspectorV2(c) ? await nativeSplitHost(c, a) : undefined,
        tags,
        shown: {
          "traffic-split": shownSettings(a),
          ...(bannerRes.ok && { "offer-banner": { banner_config_json: bannerRes.body.banner_config_json ?? null } }),
        },
      },
    ),
  );
}

// FULL-FN (ruling C-27): the Auction / traffic split editor and the funnel eligibility and redirect
// rules screens are drawn on this page. Their List tab, Used by › Delete window and List › New split are the split
// list's and New page's own: the list (filters, rows, Delete window, scripts) is on the page too, and New split keeps
// its page head and Create button while its three fields are the screen's own New split fields (no field drawn twice).
async function nativeSplitHost(c: UiContext, a: LeadgenAuctionApi) {
  const native = await import("./inspector/native-host");
  const parts = await auctionsListParts(c);
  const name = escapeHtml(a.auction_name);
  const id = escapeHtml(a.public_id);
  const newSplit = `<div data-native-new-split><div class="lg-editor-head">
  <a href="/admin/leadgen/auction" class="btn btn-outline">&#8592; Back</a>
  <h2 class="lg-editor-title">New split</h2>
</div>
<div class="card">
  <form id="lg-auction-new-form" novalidate>
    <p class="form-help">Fill in the New split fields above (name and quote), then create it.</p>
    <button type="submit" id="lg-auction-new-save" class="btn btn-primary">Create and open</button>
    <p class="form-help" role="status" data-native-new-split-status hidden></p>
  </form>
</div></div>`;
  const createScript = `
(function () {
  var form = document.getElementById('lg-auction-new-form');
  if (!form) return;
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var inspector = window.__LG_INSPECTOR__;
    if (inspector && inspector.nativeCreateSplit) inspector.nativeCreateSplit();
  });
}());`;
  return {
    host: native.renderNativeHost("traffic-split", a.auction_name),
    // The list's filters reload this page (with the new inspector) on the filtered list.
    list: `<div data-insp-native-hidden><div data-native-split-list>${parts.toolbar}${parts.card}`
      + `<button type="button" hidden data-native-auction-delete data-auction-delete="${id}" data-entity-name="${name}" data-auction-status="${escapeHtml(a.status)}">Delete</button></div>`
      + `${parts.modal}${newSplit}</div>`,
    styles: editorFontFaces + LG_DATE_WINDOW_STYLES,
    scripts: kebabMenuScript + auctionListScript(true) + listFilterScript + LG_DATE_WINDOW_SCRIPT + createScript
      + native.nativeHostScripts("traffic-split"),
  };
}

// ---------------------------------------------------------------------------
// Editor inline script (strict ES5) — tabs, floor-label switch, settings save,
// participating picker + replace-set save, rule add/delete, banner mode + save,
// analytics load, unsaved-changes guard.
// ---------------------------------------------------------------------------

const auctionEditorScript = (canPickCappedOffer: boolean, builder: boolean) => `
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
${builder ? SEND_TAGGED : ""}  function val(id) { var el = byId(id); return el ? (el.value || '') : ''; }
  function numVal(id) { var v = val(id).trim(); if (v === '') { return null; } var n = Number(v); return isFinite(n) ? n : null; }
  function isChecked(id) { var el = byId(id); return el ? !!el.checked : false; }
  function setHidden(sel, hidden) { var el = root.querySelector(sel); if (el) { if (hidden) { el.setAttribute('hidden', 'hidden'); } else { el.removeAttribute('hidden'); } } }
  function makeEl(tag, cls) { var e = document.createElement(tag); if (cls) { e.className = cls; } return e; }
  // F27: the share whose rules are open (?share=lgas_\u2026), or ''.
  var shareId = root.getAttribute('data-share-id') || '';
  var editorPath = '/admin/leadgen/auction/' + encodeURIComponent(auctionId) + '/edit';
  // The nearest element (the target or a parent inside the editor) carrying attr.
  function closestWith(el, attr) {
    var node = el;
    while (node && node !== root && node.getAttribute) {
      if (node.getAttribute(attr) !== null) { return node; }
      node = node.parentNode;
    }
    return null;
  }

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

  // --- #11 chips: a chip sets its hidden input and fires its change --------
  function syncChips() {
    var groups = root.querySelectorAll('[data-chips-for]');
    var i, j;
    for (i = 0; i < groups.length; i++) {
      var input = byId(groups[i].getAttribute('data-chips-for'));
      var current = input ? input.value : '';
      // auction-core.ts:540: with "All, one per company" fill never repeats a company.
      if (input && input.id === 'lg-s-backfill' && current === 'enabled' && val('lg-s-multi') === 'enabled_unique') { current = 'enabled_unique'; }
      var buttons = groups[i].querySelectorAll('[data-insp-option]');
      for (j = 0; j < buttons.length; j++) {
        var on = buttons[j].getAttribute('data-insp-option') === current;
        buttons[j].setAttribute('aria-pressed', on ? 'true' : 'false');
        buttons[j].className = 'btn btn-sm ' + (on ? 'btn-primary' : 'btn-secondary');
      }
    }
  }
  function setChoice(id, value) {
    var input = byId(id);
    if (!input) { return; }
    input.value = value;
    syncChips();
    var ev = document.createEvent('Event');
    ev.initEvent('change', true, true);
    input.dispatchEvent(ev);
  }
  root.addEventListener('click', function (ev) {
    var chip = closestWith(ev.target, 'data-insp-option');
    var group = chip ? closestWith(chip, 'data-chips-for') : null;
    if (!group || chip.disabled) { return; }
    setChoice(group.getAttribute('data-chips-for'), chip.getAttribute('data-insp-option'));
  });

  // #11: the per-auction price and order show for every offer (no Type).
  var partList = byId('lg-a-participating-list');

  // dirty tracking on any input/change within the editor
${builder ? `  function markAuctionDirty(event) {
    if (!event.target.closest('#lg-frr-root')) { markDirty(); }
  }
  root.addEventListener('input', markAuctionDirty);
  root.addEventListener('change', markAuctionDirty);` : `  root.addEventListener('input', markDirty);
  root.addEventListener('change', markDirty);`}

  // --- Settings save (PATCH every §18.1 field) ------------------------------
  function saveSettings() {
    // #11: only what the auction still holds (the rest moved to the shares).
    var payload = {
      auction_name: val('lg-a-name').trim(),
      quote_id: numVal('lg-a-quote'),
      render_mode: val('lg-a-render'),
      carrier_normalization_version: numVal('lg-a-norm-version'),
      banner_design_id: val('lg-a-banner-design'),
      click_behavior: val('lg-a-click') || 'keep'
    };
    hide('lg-auction-error'); hide('lg-auction-ok');
    ${builder ? "sendTagged('settings', " : "fetch("}apiBase, {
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
    ${builder ? "bidInput.type = 'text'; bidInput.inputMode = 'decimal'; bidInput.setAttribute('data-price-box', '');" : "bidInput.type = 'number';"} bidInput.min = '0'; bidInput.step = '0.01';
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
        addParticipatingRow({ placement_id: def.id, offer_id: offer.id, offer_name: offer.offer_name, offer_type: offer.offer_type });${canPickCappedOffer ? `
        var row = partList && partList.querySelector('[data-placement-id="' + def.id + '"]');
        if (!detail.cap_enabled || !row || row.querySelector('[title="Cap"]')) { return; }
        var capText = makeEl('span', 'form-help');
        capText.setAttribute('title', 'Cap');
        capText.textContent = 'cap on';
        row.appendChild(capText);
        fetch('/api/admin/leadgen/offers/' + encodeURIComponent(offer.id) + '/cap', { credentials: 'same-origin' })
          .then(function (r) { if (!r.ok) { throw new Error('Cap unavailable'); } return r.json(); })
          .then(function (body) {
            var cap = body.cap;
            if (!cap.cap_enabled) { capText.textContent = 'no cap'; return; }
            // Same effective count as caps.ts:65 (a missing count_by counts clicks).
            var unit = cap.cap_count_by === 'conversions' ? 'conversions' : 'clicks';
            var count = unit === 'conversions' ? cap.conversion_count : cap.click_count;
            capText.textContent = 'cap on · ' + count + ' / ' + (cap.cap_amount === null ? '—' : cap.cap_amount)
              + ' ' + unit + ' today' + (cap.exceeded ? ' (cap reached)' : '');
          }).catch(function () { capText.textContent = "cap on · Today's count unavailable"; });` : ""}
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
  var ELIGIBILITY_REASON_LABELS = ${JSON.stringify(builder ? LEADGEN_ELIGIBILITY_REASON_LABELS : CLASSIC_ELIGIBILITY_REASON_LABELS)};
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

${builder ? PRICE_BOX + "\n" : ""}${TYPED_NUMBER_SOURCE}  function ${builder ? "participatingOffers" : "saveParticipating"}() {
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
      var order = typedNumber(orderEl, null);
      if (order !== null) { entry.static_order = order; }
      if (bidEl && bidEl.value !== '') { entry.static_bid_override = ${builder ? "typedNumber(bidEl, null)" : "Number(bidEl.value)"}; }
      offers.push(entry);
    }
    ${builder ? `return offers;
  }
  // Compare the exact PUT body, including placement ids, order, bids and enabled
  // flags. A search, an unchanged list or an undone edit has no write to do.
  var savedOffers = JSON.stringify(participatingOffers());
  var savingOffers = null;
  root.participation = {
    changed: function () { return savedOffers !== JSON.stringify(participatingOffers()); },
    save: saveParticipating
  };
  function saveParticipating() {
    if (savingOffers) return savingOffers;
    var offers = participatingOffers();
    var submitted = JSON.stringify(offers);
    if (submitted === savedOffers) return Promise.resolve();
    savingOffers = ` : ""}${builder ? "sendTagged('offers', " : "fetch("}apiBase + '/offers', {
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
              ? ${builder ? `'Saved · Ineligible offers · ' + warned + ' · Activation blocked'` : `'Saved. ' + warned + ' offer(s) are ineligible for live auction \\u2014 they block QUOTE activation, not this save.'`}
              : 'Participating offers saved.')
            : errorText(res.body, 'Save failed.');
        }
        if (res.ok) { dirty = false; }${builder ? `
        if (!res.ok) throw new Error(errorText(res.body, 'Could not save offers.'));
        savedOffers = submitted;
        return el2 && el2.textContent;
      }).finally(function () {
        savingOffers = null;
      });
    return savingOffers;` : `
      });`}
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
    // #11: "Overrides other rules" is for offer rules only; "If none of them
    // is there" for Companies + Show only; Companies have no waterfall.
    setHidden('[data-rule-strictly-field]', isWaterfall || lvl !== 'offer');
    setHidden('[data-rule-none-field]', lvl !== 'carrier' || (ruleActionSel ? ruleActionSel.value : '') !== 'include_only');
    var wfChip = root.querySelector('[data-chips-for="lg-r-action"] [data-insp-option="waterfall"]');
    if (wfChip) { wfChip.hidden = lvl === 'carrier'; }
    setHidden('[data-rule-waterfall-field]', !isWaterfall);
    if (isWaterfall && tierNodes().length === 0) { addTier(); addTier(); }
    syncChips();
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
  // #11: the Companies tag box. A pick from the suggestions keeps its name and
  // key; typed text is a name. companyTagsToMatch picks names or keys.
  var companyTagsToMatch = ${embedFn(companyTagsToMatch)};
  var matchToCompanyTags = ${embedFn(matchToCompanyTags)};
  var companyTags = [];
  var companyInput = byId('lg-r-company-input');
  var companyHost = byId('lg-r-company-tags');
  function drawCompanyTags() {
    if (!companyHost) { return; }
    while (companyHost.firstChild) { companyHost.removeChild(companyHost.firstChild); }
    var i;
    for (i = 0; i < companyTags.length; i++) {
      var tag = makeEl('span', 'badge');
      tag.appendChild(document.createTextNode(companyTags[i].name || companyTags[i].key));
      var x = makeEl('button', 'btn btn-sm btn-outline');
      x.type = 'button';
      x.setAttribute('data-company-remove', String(i));
      x.setAttribute('aria-label', 'Remove ' + (companyTags[i].name || companyTags[i].key));
      x.textContent = '\u00d7';
      tag.appendChild(x);
      companyHost.appendChild(tag);
    }
  }
  function addCompany(text) {
    var raw = String(text || '').trim();
    if (raw === '') { return; }
    var tag = { name: raw, key: '' };
    var opts = root.querySelectorAll('#lg-r-companies-seen option');
    var i;
    for (i = 0; i < opts.length; i++) {
      if (opts[i].value === raw) { tag = { name: opts[i].getAttribute('data-company-name') || '', key: opts[i].getAttribute('data-company-key') || '' }; break; }
    }
    for (i = 0; i < companyTags.length; i++) {
      if (companyTags[i].name.toLowerCase() === tag.name.toLowerCase() && companyTags[i].key === tag.key) { return; }
    }
    companyTags.push(tag);
    drawCompanyTags();
  }
  if (companyInput) {
    companyInput.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter') { return; }
      ev.preventDefault();
      addCompany(companyInput.value);
      companyInput.value = '';
    });
    companyInput.addEventListener('change', function () { addCompany(companyInput.value); companyInput.value = ''; });
  }
  if (companyHost) {
    companyHost.addEventListener('click', function (ev) {
      var idx = ev.target && ev.target.getAttribute ? ev.target.getAttribute('data-company-remove') : null;
      if (idx === null) { return; }
      companyTags.splice(parseInt(idx, 10), 1);
      drawCompanyTags();
    });
  }
  function setCompanyTags(tags) { companyTags = tags || []; drawCompanyTags(); }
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
${builder ? `  var editingRuleId = null, initialRule = '';
  function ruleFormValue() {
    return JSON.stringify([companyTags, Array.prototype.map.call(ruleBuilderCard.querySelectorAll('input,select,textarea'), function (box) {
      return [box.value, box.checked];
    })]);
  }` : "  var editingRuleId = null;"}
  var editingMissing = [];
  var ruleHeading = byId('lg-a-rule-heading');
  var ruleAddBtn = byId('lg-a-rule-add');
  var ruleCancelBtn = byId('lg-a-rule-cancel');
  function setField(id, value) { var el = byId(id); if (el) { el.value = value; } }
  function setChecked(id, on) { var el = byId(id); if (el) { el.checked = !!on; } }
  function clearTiers() { while (tiersHost && tiersHost.firstChild) { tiersHost.removeChild(tiersHost.firstChild); } }
  function hideMsg(id) { var el = byId(id); if (el) { el.hidden = true; el.textContent = ''; } }
  function dropTempTarget() {
    root.querySelectorAll('[data-rule-temp-target]').forEach(function (temp) { if (temp.parentNode) { temp.parentNode.removeChild(temp); } });
  }
  // Select an offer in a rule's offer dropdown. An offer that left this
  // auction (or is paused here) is kept as a temporary option, so saving
  // doesn't drop it (the offer rule and the company rule's "From offer").
  function keepOffer(id, want) {
    var sel = byId(id);
    setField(id, want);
    if (sel && want !== '' && sel.value !== want) {
      var opt = document.createElement('option');
      opt.value = want;
      opt.textContent = 'offer ' + want + ' (not running in this auction)';
      opt.setAttribute('data-rule-temp-target', '1');
      sel.appendChild(opt);
      sel.value = want;
    }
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
    setField('lg-r-target-offer', '');
    setField('lg-r-from-offer', '');
    setField('lg-r-none', '1');
    setCompanyTags([]);
    tickOffers(root, '[data-tier-group-offer]', []);
    setChecked('lg-r-strictly', false);
    setChecked('lg-r-enabled', true);
    syncRuleFields();
    if (!keepBuilder) { setConditions({ groups: [] }); }
    hideMsg('lg-a-rule-msg');
    setRuleMode(false);
  }
  // F27: in a share's rules the form stays closed until "+ Add a rule" or
  // "Edit rule" (plan mockup 3).
  var ruleBuilderCard = byId('lg-a-rule-builder');
  function showRuleBuilder() { if (ruleBuilderCard) { ruleBuilderCard.hidden = false; } }
  function startEditRule(ruleId) {
    var rule = rulesData[ruleId];
    if (!rule) { showMsg('lg-a-rules-msg', 'This rule could not be loaded. Reload the page and try again.', false); return; }
    showRuleBuilder();
    resetRuleForm(true);
    editingRuleId = ruleId;
    var isWaterfall = rule.action === 'waterfall';
    var missing = [];
    setField('lg-r-level', isWaterfall ? 'offer' : rule.rule_level);
    // #11: an old allow_list / block_list rule opens as include_only / exclude.
    setField('lg-r-action', rule.action === 'allow_list' ? 'include_only' : rule.action === 'block_list' ? 'exclude' : rule.action);
    setField('lg-r-priority', String(rule.priority));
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
      keepOffer('lg-r-target-offer', String(rule.target_offer_id));
    } else if (rule.rule_level === 'carrier') {
      setCompanyTags(matchToCompanyTags(rule.carrier_match_json));
      keepOffer('lg-r-from-offer', rule.target_offer_id === null || rule.target_offer_id === undefined ? '' : String(rule.target_offer_id));
      setField('lg-r-none', rule.strictly_override ? '1' : '0');
    }
    setChecked('lg-r-strictly', rule.strictly_override);
    setChecked('lg-r-enabled', rule.enabled);
    syncRuleFields();
    setConditions(rule.conditions_json);
    setRuleMode(true);
    editingMissing = missing;
${builder ? "    initialRule = ruleFormValue();\n" : ""}    if (missing.length > 0) {
      var note = byId('lg-a-rule-msg');
      if (note) {
${builder ? `        note.textContent = 'Saving removes inactive offers from this rule.';
        note.className = 'studio-note is-warning';` : `        note.textContent = 'Offer ' + missing.join(', ') + ' no longer runs in this auction, so it is left out. Saving removes it from this rule.';
        note.className = 'alert alert-warning';`}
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
${builder ? "    if (editingRuleId !== null && initialRule === ruleFormValue()) { return; }\n" : ""}    var lvl = val('lg-r-level');
    var conditions = parseJsonField('lg-r-conditions', { groups: [] });
    if (conditions === null) { showMsg('lg-a-rule-msg', 'Conditions must be valid JSON.', false); return; }
    var editing = editingRuleId !== null;
    var payload;
    if (val('lg-r-action') === 'waterfall') {
      payload = {
        rule_level: 'offer',
        action: 'waterfall',
        conditions_json: conditions,
        priority: numVal('lg-r-priority'),
        enabled: isChecked('lg-r-enabled'),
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
      if (lvl === 'offer') { payload.target_offer_id = numVal('lg-r-target-offer'); }
      else if (lvl === 'tier') { payload.tier_offer_ids = tierGroupOfferIds(); delete payload.strictly_override; }
      else {
        // an edit leaves a rule saved with no companies as it was
        if (companyTags.length > 0) { payload.carrier_match_json = companyTagsToMatch(companyTags); }
        else if (!editing) { showMsg('lg-a-rule-msg', 'Pick at least one company.', false); return; }
        payload.target_offer_id = numVal('lg-r-from-offer');
        // "If none of them is there" (Show only): Show nothing = strict (K10).
        // A Hide rule has no such choice: its saved value is left alone.
        if (payload.action === 'include_only') { payload.strictly_override = val('lg-r-none') !== '0'; }
        else { delete payload.strictly_override; }
      }
    }
    // F27: a rule added in a share's rules is saved in that share.
    if (shareId !== '' && !editing) { payload.share_id = shareId; }
${builder ? `    return (editing && editingMissing.length > 0 ? window.__studio.messages.confirmStep({ title: 'Save without inactive offers?', body: 'Offer ' + editingMissing.join(', ') + ' no longer runs in this auction.', confirm: 'Save', cancel: 'Cancel' }) : Promise.resolve(true)).then(function (yes) {
      if (!yes) { return; }
      var url = editing ? apiBase + '/rules/' + encodeURIComponent(editingRuleId) : apiBase + '/rules';
      if (ruleAddBtn) { ruleAddBtn.disabled = true; }
      sendTagged(editing ? 'rule:' + editingRuleId : 'rule', url, {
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
          showMsg('lg-a-rule-msg', !editing ? 'Save not confirmed. Try again.' : editing ? 'Save failed. Check your connection and try again.' : 'Add failed. Check your connection and try again.', false);
        });
    });` : `    if (editing && editingMissing.length > 0 && !window.confirm('Offer ' + editingMissing.join(', ') + ' no longer runs in this auction. Save without it?')) { return; }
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
      });`}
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
      ${builder ? "sendTagged('rule:' + toggleId, " : "fetch("}apiBase + '/rules/' + encodeURIComponent(toggleId), {
        method: 'PATCH', credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ enabled: turnOn })
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (res.ok) { dirty = false; window.location.reload(); return; }
          el.disabled = false;
          showMsg('lg-a-rules-msg', errorText(res.body, 'Could not change the rule.'), false);${builder ? "\n          focusBack(el, 0);" : ""}
        });
      return;
    }
    var delId = el.getAttribute('data-delete-rule');
    if (delId) {
${builder ? `      return window.__studio.messages.confirmStep({ title: 'Delete this rule?', body: '', confirm: 'Delete', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) { return; }
        sendTagged('rule:' + delId, apiBase + '/rules/' + encodeURIComponent(delId), {
          method: 'DELETE', credentials: 'same-origin', headers: { 'Accept': 'application/json' }
        }).then(function (r) {
          if (r.status === 412) { return r.json().then(function (j) { showMsg('lg-a-rules-msg', errorText(j, ''), false); }); }
          dirty = false; window.location.reload();
        });
      });` : `      if (!window.confirm('Delete this rule?')) { return; }
      fetch(apiBase + '/rules/' + encodeURIComponent(delId), {
        method: 'DELETE', credentials: 'same-origin', headers: { 'Accept': 'application/json' }
      }).then(function () { dirty = false; window.location.reload(); });`}
    }
  });

  // --- F27 Buckets: "+ Add a rule" in a share, the Buckets list, the form ---
  var shareAddRuleBtn = byId('lg-a-share-add-rule');
  if (shareAddRuleBtn) {
    shareAddRuleBtn.addEventListener('click', function () {
      if (editingRuleId !== null) { resetRuleForm(false); }
      showRuleBuilder();
      if (ruleBuilderCard && ruleBuilderCard.scrollIntoView) { ruleBuilderCard.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      if (ruleActionSel && ruleActionSel.focus) { ruleActionSel.focus({ preventScroll: true }); }
    });
  }

  // --- #11 the share page's settings card -----------------------------------
  root.addEventListener('click', function (ev) {
    var btn = closestWith(ev.target, 'data-share-nolimit');
    if (!btn) { return; }
    var input = byId(btn.getAttribute('data-share-nolimit'));
    var on = btn.getAttribute('aria-pressed') !== 'true';
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.className = 'btn btn-sm ' + (on ? 'btn-primary' : 'btn-secondary');
    if (input) { input.disabled = on; if (!on && input.value === '') { input.value = '1'; } }
  });
  function shareLimit(id) {
    var btn = root.querySelector('[data-share-nolimit="' + id + '"]');
    if (btn && btn.getAttribute('aria-pressed') === 'true') { return 0; }
    return numVal(id);
  }
  var shareSave = byId('lg-s-save');
  if (shareSave) {
    shareSave.addEventListener('click', function () {
      var data = {};
      try { data = JSON.parse(byId('lg-s-data').textContent) || {}; } catch (e) { data = {}; }
      var source = val('lg-s-source');
      var settings = {
        timeout_ms: numVal('lg-s-timeout'),
        winner_logic: val('lg-s-winner'),
        floor_type: val('lg-s-floor-type'),
        floor_value: numVal('lg-s-floor-value'),
        floor_counts: val('lg-s-floor-counts'),
        mixed_payout_warn: isChecked('lg-s-warn'),
        multi_offer: val('lg-s-multi'),
        surface_static_bid_offers: isChecked('lg-s-surface'),
        show_at_most: shareLimit('lg-s-show'),
        per_offer_at_most: shareLimit('lg-s-per-offer'),
        backfill: val('lg-s-backfill'),
        backfill_trigger: val('lg-s-trigger'),
        backfill_source_offer_id: source === '' ? null : parseInt(source, 10)
      };
      var shares = [];
      var i, list = data.shares || [];
      for (i = 0; i < list.length; i++) {
        var one = { public_id: list[i].public_id, name: list[i].name, share_pct: list[i].share_pct };
        if (list[i].public_id === data.share) { one.settings = settings; }
        shares.push(one);
      }
      shareSave.disabled = true;
      ${builder ? "sendTagged('bucket:' + data.bucket, " : "fetch("}apiBase + '/buckets/' + encodeURIComponent(data.bucket || ''), {
        method: 'PATCH', credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ shares: shares })
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          shareSave.disabled = false;
          if (res.ok) { dirty = false; window.location.reload(); return; }
          showMsg('lg-s-msg', errorText(res.body, 'Save failed.'), false);${builder ? "\n          focusBack(shareSave, 0);" : ""}
        }, function () {
          shareSave.disabled = false;
          showMsg('lg-s-msg', 'Save failed. Check your connection and try again.', false);${builder ? "\n          focusBack(shareSave, 0);" : ""}
        });
    });
  }

  // The Auction's Buckets in Admin order (#lg-bk-data): the form's values,
  // the new order on a move and the Simulator's share list.
  var bkBuckets = [];
  (function () {
    var el = byId('lg-bk-data');
    var parsed = null;
    try { parsed = JSON.parse(el ? el.textContent : 'null'); } catch (e) { parsed = null; }
    bkBuckets = parsed && parsed.buckets && parsed.buckets.length ? parsed.buckets : [];
  }());
  function findBucket(id) {
    var i;
    for (i = 0; i < bkBuckets.length; i++) { if (bkBuckets[i].public_id === id) { return bkBuckets[i]; } }
    return null;
  }
  // After a change: back to the Buckets list, on the Rules tab.
  function goToBuckets() { dirty = false; window.location.assign(editorPath + '?tab=rules'); }
  function bkListMsg(text) {
    var el = byId('lg-bk-msg');
    if (!el) { if (text) { window.alert(text); } return; }
    el.textContent = text || '';
    el.hidden = !text;
${builder ? `    if (text && el.scrollIntoView) { el.style.scrollMargin = '12px'; el.scrollIntoView({ block: 'nearest' }); } // it stands under all the Buckets
` : ""}  }
  function bkSend(method, path, body) {
    var init = { method: method, credentials: 'same-origin', headers: { 'Accept': 'application/json' } };
    if (body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
${builder ? `    // '/buckets/order' is the order, '/buckets/<id>' the one Bucket.
    var one = path.split('/')[2] || '';
    // Until reload, moves and the edit form still start from the displayed order and Bucket.
    // A switch sends only enabled, which the form never sends.
    init.keepTag = one === 'order' || (method === 'PATCH' && !!body.shares);
` : ""}    return ${builder ? "sendTagged(one === 'order' ? 'order' : 'bucket:' + decodeURIComponent(one), " : "fetch("}apiBase + path, init).then(function (r) {
      return r.json().catch(${builder ? `function (err) {
        // A cut-off update can still have a 200 header. Keep the editor open for the lost answer.
        if (r.ok && (method === 'PATCH' || method === 'PUT')) { throw err; }
        return null;
      }` : "function () { return null; }"}).then(function (j) { return { ok: r.ok, status: r.status, body: j }; });
    });
  }
  function bkAction(btn, method, path, body, failText) {
    if (btn) { btn.disabled = true; }
    bkListMsg('');
    bkSend(method, path, body).then(function (res) {
      if (res.ok) { goToBuckets(); return; }
      if (btn) { btn.disabled = false; }
      bkListMsg(errorText(res.body, failText));${builder ? "\n      if (btn) { focusBack(btn, 0); }" : ""}
    }, function () {
      if (btn) { btn.disabled = false; }
      bkListMsg(failText);${builder ? `
      if (btn) {
        var move = btn.getAttribute('data-bucket-move');
        var toggle = btn.getAttribute('data-bucket-toggle');
        var selector = move ? '[data-bucket-id="' + btn.getAttribute('data-bucket-id') + '"][data-bucket-move="' + move + '"]'
          : toggle ? '[data-bucket-toggle="' + toggle + '"]' : '';
        if (!selector) { focusBack(btn, 0); return; }
        window.requestAnimationFrame(function () {
          var current = root.querySelector(selector);
          if (current) { focusBack(current, 0); }
        });
      }` : ""}
    });
  }

  var bkForm = byId('lg-bk-form');
  var bkSharesHost = byId('lg-bk-shares');
  var bkEditing = null;
  var bkLastPct = null;
  var BK_MAX_SHARES = 10;
  function bkPart(sel) { return bkForm ? bkForm.querySelector(sel) : null; }
  function bkError(key, text) {
    var el = bkPart('[data-bk-error="' + key + '"]');
    if (!el) { return; }
    el.textContent = text || '';
    el.hidden = !text;
  }
  function bkMarkInvalid(el, on) {
    if (!el || !el.classList) { return; }
    if (on) { el.classList.add('lg-bk-invalid'); } else { el.classList.remove('lg-bk-invalid'); }
  }
  function bkRows() { return bkSharesHost ? bkSharesHost.querySelectorAll('[data-bk-share-row]') : []; }
  function bkClearErrors() {
    if (!bkForm) { return; }
    var errs = bkForm.querySelectorAll('[data-bk-error], [data-bk-share-error]');
    var bad = bkForm.querySelectorAll('.lg-bk-invalid');
    var i;
    for (i = 0; i < errs.length; i++) { errs[i].textContent = ''; errs[i].hidden = true; }
    for (i = 0; i < bad.length; i++) { bkMarkInvalid(bad[i], false); }
  }
  function bkPctOf(row) {
    var input = row.querySelector('[data-bk-share-pct]');
    var raw = input ? String(input.value || '').trim() : '';
    if (raw === '') { return null; }
    var n = Number(raw);
    return isFinite(n) ? n : null;
  }
  function bkTotalText(bp) { return String(Math.round(bp) / 100); }
  // Live total: the badge, the red message (the server's own words) and the
  // last edited % box in red while the shares don't add up to 100%.
  function bkSync() {
    var rows = bkRows();
    var totalBp = 0;
    var i;
    for (i = 0; i < rows.length; i++) {
      var pct = bkPctOf(rows[i]);
      if (pct !== null && pct > 0) { totalBp += Math.round(pct * 100); }
      var up = rows[i].querySelector('[data-bk-share-up]');
      var down = rows[i].querySelector('[data-bk-share-down]');
      var rm = rows[i].querySelector('[data-bk-share-remove]');
      if (up) { up.disabled = i === 0; }
      if (down) { down.disabled = i === rows.length - 1; }
      if (rm) { rm.disabled = rows.length <= 1; }
    }
    var addBtn = byId('lg-bk-share-add');
    if (addBtn) { addBtn.disabled = rows.length >= BK_MAX_SHARES; }
    var ok = totalBp === 10000;
    var totalEl = byId('lg-bk-total');
    if (totalEl) {
      totalEl.textContent = 'Total ' + bkTotalText(totalBp) + '%';
      totalEl.className = 'badge ' + (ok ? 'lg-bk-total-ok' : 'lg-bk-total-bad');
    }
    bkError('shares', ok ? '' : 'Shares must add up to 100%. They add up to ' + bkTotalText(totalBp) + '% now.');
    for (i = 0; i < rows.length; i++) {
      var pin = rows[i].querySelector('[data-bk-share-pct]');
      if (pin === bkLastPct) { bkMarkInvalid(pin, !ok); }
    }
    return totalBp;
  }
  function bkNextName() {
    var rows = bkRows();
    var used = {};
    var letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    var i;
    for (i = 0; i < rows.length; i++) {
      var n = rows[i].querySelector('[data-bk-share-name]');
      if (n) { used[String(n.value || '').trim()] = true; }
    }
    for (i = 0; i < letters.length; i++) { if (!used['Share ' + letters.charAt(i)]) { return 'Share ' + letters.charAt(i); } }
    return 'Share';
  }
  function bkAddRow(share) {
    var tpl = byId('lg-bk-share-template');
    if (!tpl || !tpl.content || !bkSharesHost) { return null; }
    bkSharesHost.appendChild(document.importNode(tpl.content, true));
    var rows = bkRows();
    var row = rows[rows.length - 1];
    var nameEl = row.querySelector('[data-bk-share-name]');
    var pctEl = row.querySelector('[data-bk-share-pct]');
    if (share && share.public_id) { row.setAttribute('data-public-id', share.public_id); }
    // #11: a saved share shows its summary and opens its page; a new one
    // starts as a copy of the first (the server copies it on save).
    var summaryEl = row.querySelector('[data-bk-share-summary]');
    var openEl = row.querySelector('[data-bk-share-open]');
    if (share && share.public_id && share.summary && summaryEl) { summaryEl.textContent = String(share.summary); summaryEl.hidden = false; }
    if (share && share.public_id && openEl) { openEl.setAttribute('href', editorPath + '?share=' + encodeURIComponent(share.public_id)); openEl.hidden = false; }
    if (nameEl) { nameEl.value = share && share.name ? String(share.name) : ''; }
    if (pctEl) { pctEl.value = share && share.share_pct !== null && share.share_pct !== undefined ? String(share.share_pct) : ''; }
    return row;
  }
  // The IF builder: the same one (and the same fields) as the rule form.
  function bkMountConditions(conditions) {
    var mount = byId('lg-bk-cond-mount');
    var out = byId('lg-bk-conditions');
    if (!out) { return; }
    out.value = JSON.stringify(conditions || { groups: [] });
    if (!mount || !window.lgRulesBuilder) { return; }
    var fields = [];
    var fieldsEl = byId('lg-r-cond-fields');
    try { fields = JSON.parse(fieldsEl ? fieldsEl.textContent : '[]') || []; } catch (e) { fields = []; }
    while (mount.firstChild) { mount.removeChild(mount.firstChild); }
    try { window.lgRulesBuilder.mount(mount, out.value, out, { fields: fields }); } catch (e2) { /* the hidden JSON still saves */ }
  }
  function bkSetListHidden(on) {
    var cards = root.querySelectorAll('[data-buckets-list], [data-buckets-empty]');
    var i;
    for (i = 0; i < cards.length; i++) { cards[i].hidden = on; }
  }
  // "+ Add bucket" (bucketId null) or "Edit bucket".
  function bkOpen(bucketId) {
    if (!bkForm) { return; }
    var b = bucketId ? findBucket(bucketId) : null;
    if (bucketId && !b) { bkListMsg('This Bucket could not be loaded. Reload the page and try again.'); return; }
    bkEditing = b ? b.public_id : null;
    bkLastPct = null;
    bkClearErrors();
    bkListMsg('');
    var title = bkPart('[data-bk-form-title]');
    if (title) { title.textContent = b ? 'Edit bucket' : 'Add bucket'; }
    var restart = bkPart('[data-bk-note-restart]');
    if (restart) { restart.hidden = !b; }
    // #11: the last Bucket catches everyone else: no conditions to set.
    var isLast = !!b && bkBuckets.length > 0 && bkBuckets[bkBuckets.length - 1].public_id === b.public_id;
    var condGroup = bkPart('[data-bk-cond-group]');
    var lastLine = bkPart('[data-bk-last-line]');
    if (condGroup) { condGroup.hidden = isLast; }
    if (lastLine) { lastLine.hidden = !isLast; }
    var nameEl = byId('lg-bk-name');
    if (nameEl) { nameEl.value = b ? String(b.name || '') : ''; }
    while (bkSharesHost && bkSharesHost.firstChild) { bkSharesHost.removeChild(bkSharesHost.firstChild); }
    var shares = b && b.shares && b.shares.length ? b.shares : [{ name: 'Share A', share_pct: 100 }];
    var i;
    for (i = 0; i < shares.length; i++) { bkAddRow(shares[i]); }
    bkSync();
    bkMountConditions(b ? b.conditions_json : { groups: [] });
    var saveBtn2 = byId('lg-bk-save');
    if (saveBtn2) { saveBtn2.disabled = false; }
    bkSetListHidden(true);
    bkForm.hidden = false;
    if (bkForm.scrollIntoView) { bkForm.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    if (nameEl && nameEl.focus) { nameEl.focus({ preventScroll: true }); }
  }
  function bkClose() {
    if (!bkForm) { return; }
    bkForm.hidden = true;
    bkEditing = null;
    bkSetListHidden(false);
  }
  // A 400's field messages go next to their fields; anything else (a 500's
  // "Couldn't save. Nothing was changed. Try again.") under the form.
  function bkShowErrors(body) {
    var fields = body && body.fields ? body.fields : null;
    var rows = bkRows();
    var rest = [];
    var shown = false;
    var k, m, text, row, slot;
    if (fields) {
      for (k in fields) {
        if (!Object.prototype.hasOwnProperty.call(fields, k)) { continue; }
        text = String(fields[k]);
        m = /^shares\\[(\\d+)\\](?:\\.(\\w+))?$/.exec(k);
        row = m ? rows[Number(m[1])] : null;
        if (row) {
          slot = row.querySelector('[data-bk-share-error]');
          if (slot) { slot.textContent = slot.textContent ? slot.textContent + ' ' + text : text; slot.hidden = false; shown = true; }
          if (m[2] === 'name') { bkMarkInvalid(row.querySelector('[data-bk-share-name]'), true); }
          if (m[2] === 'share_pct') { bkMarkInvalid(row.querySelector('[data-bk-share-pct]'), true); }
        } else if (k === 'name' || k === 'conditions_json' || k === 'shares') {
          bkError(k, text);
          shown = true;
          if (k === 'name') { bkMarkInvalid(byId('lg-bk-name'), true); }
          if (k === 'shares' && bkLastPct) { bkMarkInvalid(bkLastPct, true); }
        } else {
          rest.push(text);
        }
      }
    }
    if (rest.length > 0 || !shown) {
      bkError('form', rest.length > 0 ? rest.join(' ') : ((body && body.error) || "Couldn't save. Nothing was changed. Try again."));
    }
  }
  function bkSave() {
    if (!bkForm) { return; }
    bkClearErrors();
    var conditions = null;
    try { conditions = JSON.parse(val('lg-bk-conditions') || '{"groups":[]}'); } catch (e) { conditions = null; }
    if (conditions === null || typeof conditions !== 'object') {
      bkError('conditions_json', 'These conditions could not be read. Remove them and add them again.');
      return;
    }
    var shares = [];
    var rows = bkRows();
    var i;
    for (i = 0; i < rows.length; i++) {
      var nameIn = rows[i].querySelector('[data-bk-share-name]');
      var entry = { name: nameIn ? String(nameIn.value || '').trim() : '', share_pct: bkPctOf(rows[i]) };
      var pid = rows[i].getAttribute('data-public-id');
      if (pid) { entry.public_id = pid; }
      shares.push(entry);
    }
    var payload = { name: val('lg-bk-name').trim(), conditions_json: conditions, shares: shares };
    var btn = byId('lg-bk-save');
    if (btn) { btn.disabled = true; }
    bkSend(bkEditing ? 'PATCH' : 'POST', bkEditing ? '/buckets/' + encodeURIComponent(bkEditing) : '/buckets', payload).then(function (res) {
      if (res.ok) { goToBuckets(); return; }
      if (btn) { btn.disabled = false; }
      bkShowErrors(res.body);${builder ? "\n      if (btn) { focusBack(btn, 0); }" : ""}
    }, function () {
      if (btn) { btn.disabled = false; }
      bkError('form', ${builder ? "!bkEditing ? 'Save not confirmed. Try again.' : " : ""}"Couldn't save. Check your connection and try again.");${builder ? `
      window.requestAnimationFrame(function () {
        var current = byId('lg-bk-save');
        if (current) { focusBack(current, 0); }
      });` : ""}
    });
  }
  var bkSaveBtn = byId('lg-bk-save');
  if (bkSaveBtn) { bkSaveBtn.addEventListener('click', bkSave); }
  var bkCancelBtn = byId('lg-bk-cancel');
  if (bkCancelBtn) { bkCancelBtn.addEventListener('click', bkClose); }
  var bkAddShareBtn = byId('lg-bk-share-add');
  if (bkAddShareBtn) {
    bkAddShareBtn.addEventListener('click', function () {
      if (bkRows().length >= BK_MAX_SHARES) { return; }
      var rest = 10000 - bkSync();
      var row = bkAddRow({ name: bkNextName(), share_pct: rest > 0 ? rest / 100 : null });
      bkSync();
      var nameEl = row ? row.querySelector('[data-bk-share-name]') : null;
      if (nameEl && nameEl.focus) { nameEl.focus(); }
    });
  }
  if (bkSharesHost) {
    bkSharesHost.addEventListener('click', function (ev) {
      var t = ev.target;
      var row = closestWith(t, 'data-bk-share-row');
      if (!row) { return; }
      if (closestWith(t, 'data-bk-share-up')) {
        if (row.previousElementSibling) { bkSharesHost.insertBefore(row, row.previousElementSibling); }
      } else if (closestWith(t, 'data-bk-share-down')) {
        if (row.nextElementSibling) { bkSharesHost.insertBefore(row.nextElementSibling, row); }
      } else if (closestWith(t, 'data-bk-share-remove')) {
        if (bkRows().length > 1) { bkSharesHost.removeChild(row); }
      } else {
        return;
      }
      markDirty();
      bkSync();
    });
    bkSharesHost.addEventListener('input', function (ev) {
      var t = ev.target;
      if (t && t.getAttribute && t.getAttribute('data-bk-share-pct') !== null) { bkLastPct = t; }
      bkSync();
    });
  }
  // The Buckets list: add, edit, move up / down, turn off / on, delete.
  root.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!t) { return; }
    if (closestWith(t, 'data-bucket-add')) { bkOpen(null); return; }
    var edit = closestWith(t, 'data-bucket-edit');
    if (edit) { bkOpen(edit.getAttribute('data-bucket-edit')); return; }
    var move = closestWith(t, 'data-bucket-move');
    if (move) {
      var id = move.getAttribute('data-bucket-id') || '';
      var order = [];
      var at = -1;
      var i;
      for (i = 0; i < bkBuckets.length; i++) { order.push(bkBuckets[i].public_id); if (bkBuckets[i].public_id === id) { at = i; } }
      var to = move.getAttribute('data-bucket-move') === 'up' ? at - 1 : at + 1;
      if (at < 0 || to < 0 || to >= order.length) { return; }
      order[at] = order[to];
      order[to] = id;
      bkAction(move, 'PUT', '/buckets/order', { order: order }, "Couldn't move the Bucket. Nothing was changed. Try again.");
      return;
    }
    var toggle = closestWith(t, 'data-bucket-toggle');
    if (toggle) {
      bkAction(toggle, 'PATCH', '/buckets/' + encodeURIComponent(toggle.getAttribute('data-bucket-toggle') || ''),
        { enabled: toggle.getAttribute('data-bucket-enabled') !== '1' }, "Couldn't change the Bucket. Nothing was changed. Try again.");
      return;
    }
    var del = closestWith(t, 'data-bucket-delete');
    if (del) {
${builder ? `      return window.__studio.messages.confirmStep({ title: 'Delete the Bucket "' + (del.getAttribute('data-bucket-name') || '') + '"?', body: 'Its shares and their rules stop running. The rules stay saved, but no visitor gets them.', confirm: 'Delete', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) { return; }
        bkAction(del, 'DELETE', '/buckets/' + encodeURIComponent(del.getAttribute('data-bucket-delete') || ''), undefined, "Couldn't delete the Bucket. Nothing was changed. Try again.");
      });` : `      if (!window.confirm('Delete the Bucket "' + (del.getAttribute('data-bucket-name') || '') + '"? Its shares and their rules stop running. The rules stay saved, but no visitor gets them.')) { return; }
      bkAction(del, 'DELETE', '/buckets/' + encodeURIComponent(del.getAttribute('data-bucket-delete') || ''), undefined, "Couldn't delete the Bucket. Nothing was changed. Try again.");`}
    }
  });

  // --- Banner save (#11: always automatic) ----------------------------------
  function saveBanner() {
    var payload = { mode: 'automatic' };
    var map = {};
    var inputs = root.querySelectorAll('[data-fieldmap-key]');
    var i;
    for (i = 0; i < inputs.length; i++) {
      var k = inputs[i].getAttribute('data-fieldmap-key');
      var fv = (inputs[i].value || '').trim();
      if (fv !== '') { map[k] = fv; }
    }
    payload.field_map_json = map;
    // The card copy left: button text and winner badge text.
    var config = {};
    var cfgInputs = root.querySelectorAll('[data-banner-config]');
    var j;
    for (j = 0; j < cfgInputs.length; j++) {
      var ck = cfgInputs[j].getAttribute('data-banner-config');
      var cv = (cfgInputs[j].value || '').trim();
      if (cv !== '') { config[ck] = cv; }
    }
    payload.banner_config_json = config;
    // Resolves with '' once the server has said yes, else with the reason (native-host.ts).
    return ${builder ? "sendTagged('banner', " : "fetch("}apiBase + '/banner', {
      method: 'PUT', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json().then(function (j2) { return { ok: r.ok, body: j2 }; }); })
      .then(function (res) {
        var el3 = byId('lg-a-banner-msg');
        var reason = res.ok ? '' : ((res.body && res.body.error) ? res.body.error : 'Save failed.');
        if (el3) { el3.hidden = false; el3.textContent = reason || 'Banner saved.'; }
        if (res.ok) { dirty = false; }
        return reason;
      }, function () { return 'Save failed.'; });
  }
  var bannerSave = byId('lg-a-banner-save');
  if (bannerSave) { bannerSave.lgSave = saveBanner; bannerSave.addEventListener('click', saveBanner); }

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
  // F27 (plan mockup 5): where the run was placed. The Bucket picked is always
  // the first in the list whose conditions match; "#N" is its place in the
  // list. A forced Bucket or share reads "chosen by you".
  function simPct(n) { var x = Number(n); return isFinite(x) ? String(Math.round(x * 100) / 100) : '?'; }
  function simBucketLines(bk, forcedBucketId) {
    var b = bk || {};
    if (!b.matched) { return ["No Bucket matched these answers, so none of this Auction's rules ran."]; }
    var checked = b.buckets_checked || [];
    var pos = 0;
    var i;
    for (i = 0; i < checked.length; i++) { if (checked[i] && checked[i].bucket_id === b.bucket_id) { pos = i + 1; break; } }
    var bucketHow = forcedBucketId && forcedBucketId === b.bucket_id ? 'chosen by you' : (pos > 0 ? '#' + pos + ' in the list, the first one these answers match' : 'the first one these answers match');
    var shareHow = b.source === 'forced' ? 'chosen by you'
      : b.source === 'memory' ? 'the share this visitor had before'
      : b.source === 'fallback' ? "picked by chance, because the turn counts couldn't be read (the test doesn't count as a turn)"
      : "next in turn (the test doesn't count as a turn)";
    var lines = [
      'Bucket: ' + (b.bucket_name || b.bucket_id || '') + ' (' + bucketHow + ')',
      'Share: ' + (b.share_name || b.share_id || '') + ' \\u00b7 ' + simPct(b.share_pct) + '%, ' + shareHow
    ];
    if (b.share_count_before !== null && b.share_count_before !== undefined) {
      lines.push('Visitors in this share since its Bucket was last edited: ' + b.share_count_before + '.');
    }
    return lines;
  }
  // The Share list follows the chosen Bucket ("Automatic" = next in turn).
  var simBucketSel = byId('lg-sim-bucket');
  var simShareSel = byId('lg-sim-share');
  var lastSimBucket = '';
  function simFillShares() {
    if (!simShareSel) { return; }
    while (simShareSel.firstChild) { simShareSel.removeChild(simShareSel.firstChild); }
    var auto = document.createElement('option');
    auto.value = '';
    auto.textContent = 'Automatic: next in turn';
    simShareSel.appendChild(auto);
    var b = simBucketSel ? findBucket(simBucketSel.value) : null;
    var shares = b && b.shares ? b.shares : [];
    var i;
    for (i = 0; i < shares.length; i++) {
      var opt = document.createElement('option');
      opt.value = shares[i].public_id;
      opt.textContent = shares[i].name + ' \\u00b7 ' + simPct(shares[i].share_pct) + '%';
      simShareSel.appendChild(opt);
    }
    simShareSel.disabled = !b;
  }
  if (simBucketSel) { simBucketSel.addEventListener('change', simFillShares); }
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
    // F27: the Bucket and share this run was placed in (only with Buckets).
    if (body.bucket) {
      var bkBox = makeEl('div', 'lg-bk-trace');
      bkBox.setAttribute('data-sim-bucket-result', '');
      var bkLines = simBucketLines(body.bucket, lastSimBucket);
      var bli;
      for (bli = 0; bli < bkLines.length; bli++) {
        var bkSpan = makeEl('span');
        bkSpan.appendChild(document.createTextNode(bkLines[bli]));
        bkBox.appendChild(bkSpan);
      }
      host.appendChild(bkBox);
    }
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
    // F27: inside a Bucket share a waterfall covers the whole share.
    var inShareRun = !!(body.bucket && body.bucket.matched);
    var wfShareText = wf ? (inShareRun ? 'whole share' : wf.traffic_share_pct + '% of traffic') : '';
    if (endedReason) {
      wfLine.setAttribute('data-sim-ended-by-funnel', '');
      wfLine.appendChild(document.createTextNode('Ended before the auction: ' + endedReason + '. No offer was asked and no waterfall ran.'));
    } else if (!wf) {
      wfLine.appendChild(document.createTextNode('Waterfall: none for this visitor \\u2014 the normal auction ran.'));
    } else if (wf.no_offers_left) {
      wfLine.appendChild(document.createTextNode('Waterfall (' + wfShareText + '): none of its offers takes part in this auction any more \\u2014 the normal auction ran.'));
    } else if (!wf.conditions_matched) {
      wfLine.appendChild(document.createTextNode(inShareRun
        ? 'Waterfall: this visitor does not match its IF conditions \\u2014 the normal auction ran.'
        : 'Waterfall: this visitor is in its ' + wf.traffic_share_pct + '% share but does not match its IF conditions \\u2014 the normal auction ran.'));
    } else {
      var outcomes = { shown: 'shown', no_result: 'showed nothing', no_qualifying_offer: 'no offer qualified (not called)', not_reached: 'not called' };
      var parts = [];
      var ti2;
      for (ti2 = 0; ti2 < wf.tiers.length; ti2++) {
        parts.push('Tier ' + wf.tiers[ti2].tier + ': ' + (outcomes[wf.tiers[ti2].outcome] || wf.tiers[ti2].outcome));
      }
      wfLine.appendChild(document.createTextNode('Waterfall (' + wfShareText + (wf.forced ? ', chosen here' : '') + '): ' +
        parts.join(' \\u2192 ') + (wf.served_tier ? '' : ' \\u2014 no tier showed a result.')));
    }
    host.appendChild(wfLine);
    var note = makeEl('p', 'form-help');
    note.setAttribute('data-sim-dryrun-note', '');
    note.appendChild(document.createTextNode(${builder ? `'Staging carrier lookup · No writes'` : `'Dry-run \\u2014 no writes; staging-only carrier resolve.'`}));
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
    lastSimBucket = simBucketSel ? val('lg-sim-bucket') : '';
    var btn = byId('lg-a-simulate');
    if (btn) { btn.disabled = true; }
    fetch(apiBase + '/simulate', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ sample_answers: answers, context: context, waterfall: byId('lg-sim-waterfall') ? val('lg-sim-waterfall') : 'auto', funnel_variant_id: byId('lg-sim-funnel') ? val('lg-sim-funnel') : undefined,
        bucket_id: simBucketSel ? lastSimBucket : undefined, share_id: simShareSel ? val('lg-sim-share') : undefined })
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
  defaultVersionPublicId?: string,
  native = false,
): string {
  return `<div class="lg-apanel" data-panel="rules" data-pin="d5-funnel-eligibility-rules">
  <h3>Funnel eligibility rules</h3>
  <p class="form-help">Relocated from the funnel builder (\u00a713-D5): rules that gate who is eligible, disqualified, enters the auction, or is redirected to a direct offer. Pick the quote, funnel and variant to manage.</p>
  ${renderRelocatedRulesEditor({ quotes, default_quote_public_id: defaultQuotePublicId, default_version_public_id: defaultVersionPublicId }, native)}
</div>`;
}
