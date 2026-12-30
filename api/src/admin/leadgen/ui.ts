import { listScript, listStyles } from "./builder-list";
import { formStyles } from "./builder-form";
import { builderContent, builderStyles, editorFontFaces } from "./builder-design";
import { messagesScript, messagesCss } from "./studio/messages";
// LeadGen admin UI shell routes (contract 01 §5 / 03 §9).
//
// Registered on `leadgenUi` and mounted from src/admin/router.ts right next
// to the listicles UI — so the existing `accessAuth` gate on /admin/* and
// the index.ts ADMIN_HOST 404 wall both apply unchanged (03 §9.1). Routes:
//
//   GET /admin/leadgen                 → 302 /admin/leadgen/quotes
//   GET /admin/leadgen/offers          → Offers list + create modal +
//                                        analytics (03 §9.2 — LIVE, Phase-4
//                                        Stage B2; ui-offers.ts)
//   GET /admin/leadgen/offers/new      → the list with the create modal
//                                        auto-open (01 §5.2; static BEFORE
//                                        the :id param sibling)
//   GET /admin/leadgen/offers/:id/edit → the full-page offer editor
//   GET /admin/leadgen/sections        → Sections list scaffold (03 §9.3)
//   GET /admin/leadgen/quotes          → Quotes list scaffold (03 §9.4)
//   GET /admin/leadgen/auction         → Auction list scaffold (03 §9.5 —
//                                        the tab path is SINGULAR per 01 §5.2)
//
// The sections/quotes/auction /new|/:id/edit editor shells are deliberately
// NOT registered — each remaining entity's editor/modal ships in that
// entity's own phase, so those Create buttons render disabled with a visible
// phase note (the listicles Phase-3 pattern; no dead routes, no fake
// surfaces).
//
// Data access: pages render server-side by driving the JSON API in-process
// (`leadgenApi.request(...)` — the exact same handler + SQL path the XHR
// surface runs, no duplicated SQL). Scaffold analytics columns render as
// em-dashes until their endpoints ship; the live Offers list hydrates its
// analytics columns after paint (03 §9.1).

import { Hono } from "hono";
import type { Context } from "hono";
import type { Env } from "../../env";
import { isConversionsUiEnabled } from "../../env";
import type { AccessAuthVariables } from "../../auth/access-auth";
import { ensureDynamicRegistered } from "../../public/leadgen/dynamic";
import { dynAdminPages, dynOfferKinds } from "./dynamic/slots";
import leadgenApi, { dispatchDynAdmin, type Paging } from "./router";
import * as data from "../data";
import { leadgenDeveloperPage } from "./developer/page";
import {
  adminLayout,
  mobileMenuButton,
  adminStandalonePage,
  escapeHtml,
} from "../templates/layout";
// R2 P8-3 FIX ROUND F13 (MAJOR-2) — the clip reveal's SINGLE include site.
// It is handed to adminLayout/adminStandalonePage as this caller's own
// `scripts`, never added to templates/layout.ts's ADMIN_SCRIPTS: those two
// helpers also serve the CONVERSIONS product, and a shell-level include is
// exactly what added 5,477 bytes to every conversions admin page in F10.
import { LG_CLIP_REVEAL_SCRIPT } from "./clip-reveal";
// The cursor rule for every window, on the same terms; before the clip reveal, because tests cut the page script there.
import { LG_WINDOW_FOCUS_SCRIPT } from "./window-focus";
import {
  leadgenOffersListPage,
  leadgenOffersNewPage,
  leadgenOfferEditorPage,
} from "./ui-offers";
import {
  leadgenSectionsListPage,
  leadgenSectionsNewPage,
  leadgenSectionEditorPage,
} from "./ui-sections";
// v3.1 §10 (Concern 2) — Themes manager, Phase D. Reachable from the Section
// Builder's "Manage theme →" / "Preview theme:" affordances (§10.2); a
// standalone full page, not a tab of its own.
import { leadgenThemeManagerPage } from "./ui-theme-manager";
import {
  leadgenQuotesListPage,
  leadgenQuotesNewPage,
  leadgenQuoteEditorPage,
  leadgenQuoteRoutingRailFragment,
  leadgenRulesBuilderScript,
} from "./ui-quotes";
import {
  leadgenAuctionsListPage,
  leadgenAuctionsNewPage,
  leadgenAuctionEditorPage,
} from "./ui-auctions";

export type AdminEnv = { Bindings: Env; Variables: AccessAuthVariables };
export type UiContext = Context<AdminEnv>;

export const leadgenUi = new Hono<AdminEnv>();

// 03 §9.1: the leadgen admin surface is `private, no-store` on BOTH rows of
// the table — router.ts covers /api/admin/leadgen/*; this is the
// /admin/leadgen* HTML-shell half (same 3-line pattern). Registered on the
// two explicit path shapes (bare + wildcard — `/admin/leadgen/*` does not
// match `/admin/leadgen` itself in Hono) so mounting at "/" cannot leak the
// header onto unrelated admin routes.
const shellNoStore = async (
  c: UiContext,
  next: () => Promise<void>,
): Promise<void> => {
  await next();
  c.res.headers.set("Cache-Control", "private, no-store");
  c.res.headers.set("X-Content-Type-Options", "nosniff");
};
leadgenUi.use("/admin/leadgen", shellNoStore);
leadgenUi.use("/admin/leadgen/*", shellNoStore);

export interface LeadgenBranding {
  userEmail?: string;
  conversionsUiEnabled: boolean;
}

export function branding(c: UiContext): LeadgenBranding {
  const access = c.get("access");
  const email =
    access && access.mode === "identity" ? access.email : undefined;
  return {
    ...data.getAdminBranding(email),
    conversionsUiEnabled: isConversionsUiEnabled(c.env.CONVERSIONS_UI_ENABLED),
  };
}

export const EMPTY_PAGING: Paging = {
  page: 1,
  page_size: 25,
  total: 0,
  has_next: false,
  has_prev: false,
};

export type ApiResult<T> = { ok: true; body: T } | { ok: false; error: string };

// Drive the admin JSON API in-process. The sub-app is unauthenticated by
// itself (auth is layered on in admin/router.ts), so an internal request
// with the live env exercises the identical handler + SQL path the browser
// XHRs hit. Non-GET calls pass an init (the offers editor SSR never needs
// one — mutations stay browser-side).
export async function apiJson<T>(env: Env, path: string): Promise<ApiResult<T>> {
  const res = await leadgenApi.request(path, {}, env);
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.status === 200 && body !== null) {
    return { ok: true, body: body as T };
  }
  const errText =
    body !== null && typeof (body as { error?: unknown }).error === "string"
      ? ((body as { error: string }).error)
      : `LeadGen API error (HTTP ${res.status})`;
  return { ok: false, error: errText };
}

// Every row of a paged admin list (all pages merged). The list API accepts
// page_size 1–100 and answers ANY larger ask with its default of 25 (offers-
// handlers.ts parsePaging), so the old `?page_size=200` callers were silently
// served the 25 most recently edited rows — the section library, the rule
// builder's answer fields and the offer pickers dropped everything past 25.
// `path` carries its own filters and no paging params. Capped at 50 pages
// (5000 rows) so a paging bug can never loop.
export const API_MAX_PAGE_SIZE = 100;
export async function apiJsonAll<T>(env: Env, path: string): Promise<ApiResult<ListBody<T>>> {
  const sep = path.includes("?") ? "&" : "?";
  const items: T[] = [];
  let paging: Paging = EMPTY_PAGING;
  for (let page = 1; page <= 50; page++) {
    const res = await apiJson<ListBody<T>>(env, `${path}${sep}page_size=${API_MAX_PAGE_SIZE}&page=${page}`);
    if (!res.ok) return res;
    items.push(...(res.body.items ?? []));
    paging = res.body.paging ?? EMPTY_PAGING;
    if (paging.has_next !== true) break;
  }
  return { ok: true, body: { items, paging } };
}

// Only an explicit opt-out opens the classic editor. Old bookmarks and unknown values use the default.
export function useInspectorV2(c: UiContext): boolean {
  return c.req.query("inspector") !== "1";
}

// Filters and date links copy the current query. Drop obsolete editor switches from bookmarked URLs.
export function leadgenListQuery(c: UiContext): URLSearchParams {
  const params = new URL(c.req.url).searchParams;
  params.delete("inspector");
  return params;
}

export function pageParam(c: UiContext): string {
  const raw = c.req.query("page") ?? "";
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? String(Math.floor(n)) : "";
}

// ---------------------------------------------------------------------------
// Shared tab-shell building blocks (03 §9.1)
// ---------------------------------------------------------------------------

type LeadgenTab = "offers" | "sections" | "quotes" | "auction" | "product";

const TABS: ReadonlyArray<{ key: LeadgenTab; href: string; label: string }> = [
  { key: "offers", href: "/admin/leadgen/offers", label: "Offers" },
  { key: "sections", href: "/admin/leadgen/sections", label: "Sections" },
  { key: "quotes", href: "/admin/leadgen/quotes", label: "Funnels" },
  { key: "auction", href: "/admin/leadgen/auction", label: "Auction" },
];

// F21: the list pages pass their date window ("?range=3d" / "?from=…&to=…",
// date-window.ts dateWindowSuffix) between the four reporting tabs.
export function renderLeadgenTabs(active: LeadgenTab, dateSuffix = ""): string {
  const tabs = leadgenDestinations(dateSuffix);
  const items = tabs.map((t) => {
    const cls = t.key === active ? "leadgen-tab active" : "leadgen-tab";
    const aria = t.key === active ? ' aria-current="page"' : "";
    return `<a href="${escapeHtml(t.href)}" class="${cls}"${aria}>${escapeHtml(t.label)}</a>`;
  }).join("");
  return `<nav class="leadgen-tabs" aria-label="LeadGen sections"${tabs.some(t => t.key === "product") ? ' style="flex-wrap:wrap"' : ""}>${items}</nav>`;
}

export function leadgenDestinations(dateSuffix = "") {
  const tabs = TABS.map(t => ({ ...t, href: t.href + dateSuffix }));
  ensureDynamicRegistered();
  const product = dynOfferKinds().find(kind => kind.key === "product");
  if (product) tabs.push({ key: "product", href: product.href, label: product.label });
  return tabs;
}

export const LEADGEN_STYLES = `
.leadgen-tabs{display:flex;gap:4px;margin-bottom:16px;border-bottom:1px solid var(--c-border)}
.leadgen-tab{padding:8px 16px;color:var(--c-muted);font-weight:500;border-bottom:2px solid transparent;margin-bottom:-1px}
.leadgen-tab:hover{color:var(--c-text);text-decoration:none}
.leadgen-tab.active{color:var(--c-primary);border-bottom-color:var(--c-primary)}
.lg-num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
`;

// One adminLayout wrapper for every LeadGen page (title + base styles) —
// ui-offers.ts composes page-specific styles/scripts on top.
//
// R2 P8-3 FIX ROUND F13 (MAJOR-2): every page built here also gets the clip
// reveal (clip-reveal.ts's header carries the mechanism and the measurements).
// It goes FIRST so that whatever a caller passes stays the last bytes in the
// tag — several vm harnesses slice a page's last script and expect the page's
// own island. Driven before this round, at 375: /admin/leadgen/offers clipped
// 7 of 10 selects (worst +53px), /sections 4 of 4 (+11px), /auction 2 of 3
// (+17px), all with title=null and no way to read the rest.
export function leadgenPageShell(options: {
  list?: boolean;
  form?: boolean;
  builder?: boolean;
  activePath: string;
  userEmail?: string;
  conversionsUiEnabled: boolean;
  content: string;
  styles?: string;
  scripts?: string;
}): string {
  const list = options.builder && options.list;
  // The newer editor's pages with the LeadGen tabs bring their own top row: no title bar, the menu button first in it.
  const tabRow = /<nav class="leadgen-tabs"[^>]*>/;
  const ownTopRow = !!options.builder && tabRow.test(options.content);
  const menuFirst = (html: string) => ownTopRow ? html.replace(tabRow, (row) => row + mobileMenuButton(options.conversionsUiEnabled)) : html;
  return adminLayout({
    title: "LeadGen",
    activePath: options.activePath,
    userEmail: options.userEmail,
    conversionsUiEnabled: options.conversionsUiEnabled,
    ownTopRow,
    content: options.builder ? `<div data-builder>${menuFirst(builderContent(options.content))}</div>` : options.content,
    styles: LEADGEN_STYLES + (options.styles ?? "") + (options.builder ? builderStyles + messagesCss : "") + (list ? listStyles : "") + ((list || (options.builder && (options.form || ownTopRow))) && !options.styles?.includes(editorFontFaces) ? editorFontFaces : "") + (options.builder && options.form ? formStyles : ""),
    scripts: (options.builder ? messagesScript : "") + LG_WINDOW_FOCUS_SCRIPT + LG_CLIP_REVEAL_SCRIPT + (list ? listScript : "") + (options.scripts ?? ""),
  });
}

// R5 grant 1 (register S4-A1/A9/A10): the CHROMELESS sibling of
// leadgenPageShell — no admin sidebar/header, a self-contained full-screen
// surface (the golden Section Studio editor; also reused by the Themes
// manager's in-page-overlay embed, D6). Same LEADGEN_STYLES base (the
// leadgen-tabs/lg-num/etc. rules are harmless if unused) plus adminStandalone
// Page's ADMIN_STYLES, so every .btn/.form-input/.badge/.alert/--c-* class
// the studio markup depends on is still available.
//
// F13 (MAJOR-2): the clip reveal on the same terms as leadgenPageShell above —
// this is the shell the Section Studio and the Themes manager's ?embed=1
// surface use, and the studio's own #lg-preview-theme was measured clipping an
// operator-authored theme name by +35px at 1280 AND 375 with title=null.
export function leadgenStandalonePageShell(options: {
  editor?: "quote" | "studio";
  builder?: boolean;
  content: string;
  styles?: string;
  scripts?: string;
}): string {
  return adminStandalonePage({
    leadgenEditor: options.editor,
    title: "LeadGen",
    content: options.builder ? `<div data-builder>${builderContent(options.content)}</div>` : options.content,
    styles: LEADGEN_STYLES + (options.styles ?? "") + (options.builder ? editorFontFaces + builderStyles + messagesCss : ""),
    scripts: (options.builder ? messagesScript : "") + LG_WINDOW_FOCUS_SCRIPT + LG_CLIP_REVEAL_SCRIPT + (options.scripts ?? ""),
  });
}

// Shared status-badge class mapping (layout.ts badge palette). Used by every
// LeadGen list/editor EXCEPT the Section Studio topbar, which needs the
// golden's own dot+pill treatment — see studioActivePill below (R5 D7,
// register S4-B5) — a SEPARATE function so this shared badge (Offers/Quotes/
// Auctions/Sections-list) and its shared `.badge-*` CSS in templates/
// layout.ts stay completely unchanged.
export function statusBadge(status: string): string {
  const cls =
    status === "active"
      ? "badge badge-published"
      : status === "paused"
        ? "badge badge-scheduled"
        : status === "archived"
          ? "badge badge-archived"
          : "badge badge-draft";
  return `<span class="${cls}">${escapeHtml(status)}</span>`;
}

// R5 D7 (register S4-B5): the Section Studio topbar's status pill, golden
// :40 byte-exact for "active" (dot + pill, color #0E7C3A / background
// #E4F2E9 — the SAME hex studio-tokens.ts's STUDIO_COLOR.success/
// successTint measure from this identical golden region elsewhere in the
// studio). The golden mockup depicts ONLY the active state; paused/archived/
// draft reuse the SAME dot+pill SHAPE with the studio's own existing
// warn/archive/muted tones (studio-tokens.ts STUDIO_COLOR.warnStrong+
// warnTint / archiveText+"#FBEEEC" / muted+issuesChipBg) so every status
// gets a consistent golden-shaped treatment instead of only "active" —
// documented judgment call, not itself a golden-cited value.
const STUDIO_STATUS_PILL_TONE: Record<string, { color: string; bg: string; label: string }> = {
  active: { color: "#0E7C3A", bg: "#E4F2E9", label: "Active" },
  paused: { color: "#8A6D00", bg: "#FDF4E3", label: "Paused" },
  archived: { color: "#8A5050", bg: "#FBEEEC", label: "Archived" },
};
export function studioActivePill(status: string): string {
  const tone = STUDIO_STATUS_PILL_TONE[status] ?? { color: "#5A6470", bg: "#F1F3F7", label: status };
  return `<span class="studio-status-pill" data-studio-status="${escapeHtml(status)}" style="display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:700;color:${tone.color};background:${tone.bg};padding:3px 9px;border-radius:20px"><span style="width:6px;height:6px;border-radius:50%;background:${tone.color}"></span>${escapeHtml(tone.label)}</span>`;
}

// Phase-3 list scaffolding (renderToolbar / renderListTable / leadgenTabPage +
// the per-tab column tables) is retired: all four tabs are now LIVE with their
// own list pages (ui-offers / ui-sections / ui-quotes / ui-auctions). EM_DASH
// stays — the live list renderers import it.
export const EM_DASH = "—";

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

// The LeadGen entry opens the Funnels tab.
leadgenUi.get("/admin/leadgen", (c) =>
  c.redirect("/admin/leadgen/quotes", 302),
);

leadgenUi.get("/admin/leadgen/dyn/*", c => {
  ensureDynamicRegistered();
  const pages = dynAdminPages().map(page => ({ path: page.path, handler: page.render }));
  return dispatchDynAdmin(c, pages, () => c.notFound());
});

export interface ListBody<T> {
  items: T[];
  paging: Paging;
}

// Offers tab — LIVE (Phase-4 Stage B2, contract 03 §9.2 / 04 §10–§11).
// Editor shells registered static-before-param (01 §5.2): /offers/new
// precedes /offers/:id/edit.
leadgenUi.get("/admin/leadgen/offers", leadgenOffersListPage);
leadgenUi.get("/admin/leadgen/offers/new", leadgenOffersNewPage);
leadgenUi.get("/admin/leadgen/offers/:id/edit", leadgenOfferEditorPage);

// Sections tab — LIVE (Phase-5 Stage B, contract 03 §9.3 / 05 §12–§14).
// Editor shells registered static-before-param (01 §5.2): /sections/new
// precedes /sections/:id/edit.
leadgenUi.get("/admin/leadgen/sections", leadgenSectionsListPage);
leadgenUi.get("/admin/leadgen/sections/new", leadgenSectionsNewPage);
leadgenUi.get("/admin/leadgen/sections/:id/edit", leadgenSectionEditorPage);
leadgenUi.get("/admin/leadgen/developer", leadgenDeveloperPage);

// Themes manager — LIVE (Phase D, contract v3.1 §10). Standalone page, not a
// tab: reached from the Section Builder, never from the top-level nav.
leadgenUi.get("/admin/leadgen/themes", leadgenThemeManagerPage);

// Quotes tab — LIVE (Phase-7 Stage B, contract 03 §9.4 / 06 §15–§17).
// Editor shells registered static-before-param (01 §5.2): /quotes/new precedes
// /quotes/:id/edit.
leadgenUi.get("/admin/leadgen/quotes", leadgenQuotesListPage);
leadgenUi.get("/admin/leadgen/quotes/new", leadgenQuotesNewPage);
leadgenUi.get("/admin/leadgen/quotes/:id/edit", leadgenQuoteEditorPage);
// FULL-FM: the quote's routing-rules rail (fragment) and the condition builder script, for the Studio's
// "Who sees which funnel" screen (inspector widgets/funnel-board.ts).
leadgenUi.get("/admin/leadgen/quotes/:id/routing-rail", leadgenQuoteRoutingRailFragment);
leadgenUi.get("/admin/leadgen/rules-builder.js", leadgenRulesBuilderScript);

// Auction tab — LIVE (Phase-9 Stage B, contract 03 §9.5 / 07 §18–§21). The tab
// path is SINGULAR /admin/leadgen/auction (01 §5.2) driving the plural
// /api/admin/leadgen/auctions entity endpoint (03 §8.2). Editor shells register
// static-before-param (01 §5.2): /auction/new precedes /auction/:id/edit.
leadgenUi.get("/admin/leadgen/auction", leadgenAuctionsListPage);
leadgenUi.get("/admin/leadgen/auction/new", leadgenAuctionsNewPage);
leadgenUi.get("/admin/leadgen/auction/:id/edit", leadgenAuctionEditorPage);
