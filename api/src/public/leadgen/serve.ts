// LeadGen §17.2 / §28 / §30.4 + fix-contract v2.4 03 §3.2 — the PUBLIC `/lg/*`
// funnel runtime shell + client-config + attempt serving (tenant hosts only).
//
// Pipeline (the listicle/serve.ts cacheable-shell mirror for funnels):
//   host→site (public middleware, siteContext) → resolveActivatedFunnel (§17.2
//   host→site→quote→funnel→assigned variant) → (missing/disabled → 404) →
//   leadgenShellKey(site,slug,funnel_id,variant_id,content_version,ab_rev,
//   activation_version) → KV/Cache-API read → cold render → write-through →
//   publicHtmlCacheHeaders (public, max-age=300, swr=86400) + strong ETag +
//   nosniff + 304.
//
// The v2.4 shell (03 §3.2 — SERVER-rendered sections + hydration; the "empty
// mount" false-comfort shell is gone, 11 §11.6):
//   (a) EVERY Section of the resolved variant is server-rendered IN ORDER via
//       the shared renderSectionComponents preset renderer (09 §9.1 — the same
//       code path as admin preview / quote preview / content_html), each in
//       <section data-lg-section data-lg-section-id data-lg-index
//       data-screen-label hidden> with the FIRST section visible — the first
//       question renders without JS (03 §3.11);
//   (b) <script type="application/json" id="lg-config"> carries the public
//       render projection of the sections (buildPublicConfig in-request
//       — variant/test-scoped, ZERO per-visitor fields, so it may ride the
//       visitor-invariant cached body; `<` is <-escaped);
//   (c) <script src="/lg/runtime/{LEADGEN_TEMPLATE_VERSION}.js" defer> — the
//       hydration engine bundle (route: 03 §3.2 runtime-routes row);
//   (d) the Maps browser key rides the MAPS_KEY_SENTINEL response splice ONLY
//       (below) when the key is configured AND an address/ZIP component with
//       Maps enabled exists in the variant.
// The inline pre-hydration stub gives eligible taps visual feedback and queues
// [data-lg-choice]/[data-lg-continue] clicks in window.__LG_PREHYDRATE_QUEUE__
// for the engine to replay. The shell provides data-lg-mount. The engine sets
// data-lg-ready="1" after hydration.
//
// CACHE DISCIPLINE (unchanged, now with the ab_rev axis): the cached body is
// deliberately VISITOR-INVARIANT — per-visitor bits ride response-stream
// sentinel splices only (Maps key §30.4; §16.3 assignment dims). The baked
// #lg-config test dims flip on an A/B start/stop/re-bump WITHOUT a
// content_version move, so the shell key + ETag now carry
// `resolved.assignment.funnel_ab_test_revision` — the same axis
// leadgenConfigKey documents (cache-keys.ts).
//
// A Maps-enabled address/ZIP component gets the referrer-restricted browser
// key after the KV read (§30.2/§30.4). A gateway-selected shell includes that
// script and leaves the assignment sentinel for the visitor's response.
//
// The shell carries the funnel_id (lgf_) and funnel_variant_id (lgn_) as
// DISTINCT data attributes (contract 06 §15.1 G4 — never aliased), branded
// through the funnel.ts prefix-validating constructors.

import { accountWidthCss, type AccountSettings } from "./dynamic/r6-p14/settings";
import { registrationParts } from "./dynamic/r6-p14/form";
import type { Context } from "hono";
import type { Env } from "../../env";
import { answerCardCss, photoCardCss } from "./dynamic/l2/answer-cards";
import { sheetFontCss } from "./dynamic/l7/sheet";
import { parseNumber } from "../../env";
import { VITALS_BEACON } from "../../edge/vitals";
import type { PublicSiteVariables } from "../middleware";
import type { PreparedFunnelBundle } from "./bundle";
import { cacheExecutionCtx } from "../html-pipeline";
import { escapeHtml } from "../../editor/sanitize";
import { REDIRECT_PAGE_SCRIPT } from "./redirect/page-script";
import {
  resolveActivatedFunnel, resolveActivatedFunnelByVariant, routeCandidateSections,
  resolveEntryRedirect,
  parseUtmFromLandingUrl,
  resolveEffectiveFrameOnly,
  resolveSavedFrameTemplateDefaultsFor,
  deriveOs,
  type ResolvedActivatedFunnel,
  type ResolvedFunnelSection,
  type FunnelAssignment,
  type EntryKnownContext,
} from "./resolver";
// Round-4 P4a (D-2): the SAME canonical geo/UA primitives /lg/attempt +
// serve-auction already read (04 §4.2 "bridged, not duplicated") — reused here
// (read-only) to build the ENTRY-KNOWN attributes entry routing evaluates on.
import { readCfSignals, geoFromCf, parseClientUa } from "../../analytics/listicle-quality";
import {
  buildPublicConfig,
  parseSectionComponents,
  parseSectionDesignOverrides,
  projectSectionComponents,
  sectionDynPartId,
  loadAnswerMapVersions,
  type LeadgenPublicConfig,
} from "./config-dto";
import { tabletColumnsCss } from "./dynamic/r6-p07";
import {
  DYN_ANSWER_PAGE_CSS, dynThemeCss, effectiveThemeDyn, funnelOwnDyn, touchSafeAnswerHover, type ThemeDyn, type ThemeRecordDyn,
} from "./designs/theme-dyn";
import { customStickyRow, dynFrameCss } from "./designs/dyn-frame";
import { sha256Hex } from "./auction/parse";
import { LG_DYN_ENGINE_FILE } from "./dynamic/client/dyn-engine.generated";
import { firstScreenMotionCss } from "./dynamic/l5/theme-motion";
import { timerBarCss } from "./dynamic/l3/timer-bar";
import { LG_DYN_PACKS } from "./dynamic/packs.generated";
import { packsFor } from "./dynamic/registry";
import { renderHeaderSlots } from "./dynamic/header-area/render";
import { decideEngine, readEngineMarker } from "./look/engine";
import { LOOK_SCOPE, funnelLooksOf, mergeThemeLooks, partLookSheet, themeLookSheet, type LookPlace, type Looks } from "./look/index";
import { hasPhoneInsetLooks, hasStoredLooks, type LookLevels } from "./look/css";
import { stuckRowPacks } from "./dynamic/looks-css/stuck-now";
import { MAP_ROWS } from "./look/map/index";
import { frameConfigWithLooks, funnelLooksWithOldFields, sectionsWithOldLooks } from "./look/precedence";
import { markupRecord } from "./look/reader";
import { partLookRows } from "./look/write-through";
import { flattenComponents, isChildrenBearingType, LEADGEN_MAX_CONTAINER_DEPTH } from "./components/content-schema";
// R6 SEAM 5 (register F7): the frame-scope check renderVariantSectionsHtml
// below applies at serve time — same catalog the content-schema save-time
// warning (frame_scope_component) already reads.
import { COMPONENT_CATALOG } from "./components/registry";
import { getFunnelDesign, type FunnelDesign } from "./designs/registry";
import { iconListItemsCss } from "./dynamic/iconlist/client/css";
import { dynamicPartCss, dynamicControlCss, funnelChromeCss, FUNNEL_DESIGN_SCOPE_ATTR, stuckLayoutResetCss } from "./designs/default-funnel/styles";
import { LEADGEN_FONT_FACE_CSS, onDemandFontFaceCss } from "./designs/fonts.generated";
import { TEXT_WEIGHTS } from "./components/typography";
// 03 §3.2a / 09 §9.1: the ONE shared renderer — the same presets that power
// admin preview, quote preview, and persisted content_html render the live
// shell sections. Pure over (nodes, design) with a pinned en-US locale, so the
// server-rendered body stays variant-invariant under the cache-key axes.
import {
  collectAnswerKeyClaims,
  foreignAnswerKeysIn,
  isNewMapsShape,
  leadgenAddressAnswerFields,
  renderComponent,
  renderSectionComponents,
  type LeadgenSectionRenderCtx,
} from "./components/presets";
import type { LeadgenComponentNode } from "./components/content-schema";
// F18 Vehicle database: the live vehicle list for "Vehicle database" questions
// (read on the cold path only; nothing is read for a funnel without one).
import { hasVehicleQuestions, loadVehicleRenderData, type VehicleRenderData } from "../../leadgen/vehicles/store";
import { GOOGLE_WITHOUT_PERSONAL_DATA_JS, PERSONAL_RULE_JS, PROTECT_GOOGLE_VIEWS_JS } from "./google-head.generated";
import { personalLinkParameters } from "./personal-answers";
import { CLICKOUT_META_DATASET_RE } from "../../leadgen/clickout-meta";
import { metaKeyForFieldName } from "../../leadgen/meta-hash";
import { botCheckShellScript, botCheckSiteKey } from "./bot-check";
// v2.5 redesign §13.3 composition swap: `frame_config_json` NULL → the
// byte-pinned legacy shell (renderLegacyShell mirrors the historical inline
// root construction 1:1); non-NULL → the ONE composition path renderQuoteFrame
// over resolveTokens + effectiveFrame (13 §13.1 "same functions, never a
// fork"). Cache keys / sentinels / config blob mechanics are UNCHANGED — a
// frame/theme edit reaches visitors via the 03 §3.1 content_version bump.
import { renderLegacyShell, renderQuoteFrame, LG_BANNERS_MOUNT_HTML, type RenderQuoteFrameInput } from "./designs/frame";
import { headerScreenFor } from "./dynamic/l6/progress-types";
import { effectiveFrame, registeredFrameProgressStyle, validateFrameConfig, type EffectiveFrameConfig, type FrameOverrides, type StoredFrameConfig } from "./designs/frames";
import { followTheme, resolveTokens, winningThemeId, withFunnelOwnValues, withoutFunnelOwnValues } from "./designs/theme";
import type {
  EffectiveFunnelDesign,
  EffectiveTokens,
  ThemeJson,
  ThemeRecord,
  ThemeRecordControls,
  VariantThemeOverrides,
} from "./designs/theme";
import { hasInlinePicks, readThemeForDisplay } from "./designs/theme-display";

// v3.1 §10.1/§12 (fix round): the live runtime path resolves a funnel/
// variant's {theme_id} exactly like the admin preview paths do — ONE KV read
// per cold render, hoisted here (the nearest async caller) since
// resolveFrameComposition below stays a PURE, synchronous function (theme.ts's
// own discipline: "PURE — no DB, no Hono, no admin imports", extended here to
// "no KV either"). theme-store.ts is the PUBLIC module the admin CRUD
// (themes-handlers.ts) ALSO reads through — one KV reader, never two.
import { getThemeRecord } from "./designs/theme-store";
import { toFunnelId, toFunnelVariantId } from "../../leadgen/funnel";
import { resolveBrowserMapsKey } from "../../leadgen/maps";
// §16.2 sticky assignment reads the SAME ko_sid session cookie the listicle
// runtime uses (set-if-absent, path=/, Max-Age=1800, SameSite=Lax) — reused
// verbatim so a funnel assignment is sticky per session and never a new cookie.
import { readCookie, genSessionId, sessionCookie } from "../listicle/experiment-pick";
import {
  leadgenShellKey,
  leadgenConfigKey,
  LEADGEN_TEMPLATE_VERSION,
} from "../../cache/cache-keys";
import { publicHtmlCacheHeaders } from "../../cache/cache-control";
import {
  computeEtag,
  getCachedHtml,
  putCachedHtml,
  matchesIfNoneMatch,
} from "../../cache/edge-cache";
import { siteIconHeadTags, DEFAULT_BRAND_COLOR, absoluteOnHost } from "../site-brand";
import { cfTransform } from "../templates/responsive-img";

function funnelOgLogoTag(hostname: string | null, logoUrl: string | null): string {
  if (hostname === null || logoUrl === null) return "";
  let path = logoUrl;
  try {
    const site = new URL(`https://${hostname}`);
    const logo = new URL(logoUrl, logoUrl.startsWith("/") ? site : undefined);
    if (logo.origin === site.origin && logo.pathname.startsWith("/media/")) {
      path = cfTransform(logo.pathname, "width=1200,fit=scale-down") + logo.search + logo.hash;
    }
  } catch {
    // Keep the existing root-relative fallback for unparseable URLs.
  }
  const abs = absoluteOnHost(hostname, path);
  return abs === null ? "" : `<meta property="og:image" content="${escapeHtml(abs)}">`;
}

// X06 (owner Q4): the funnel's tab title is the site's public name (Settings →
// "Site Name", else the site's domain — resolveSiteBranding), then the request
// host; the internal funnel name only when neither is known.
export function funnelTabTitle(resolved: ResolvedActivatedFunnel, siteHostname: string | null): string {
  const siteName = resolved.site_branding?.site_name?.trim() ?? "";
  if (siteName.length > 0) return siteName;
  const host = siteHostname?.trim() ?? "";
  return host.length > 0 ? host : resolved.funnel.funnel_name;
}

type PublicContext = Context<{ Bindings: Env; Variables: PublicSiteVariables }>;

const DEFAULT_TTL_SECONDS = 300;

// The KV shell carries this sentinel in <head>. injectMapsKey replaces it
// after the read, keeping the browser key out of the KV body and ETag.
const MAPS_KEY_SENTINEL = "<!--LG_MAPS_KEY-->";

// The sentinel the cached shell carries for the §16.3 A/B assignment. The
// NON-session assignment dims are injected on the RESPONSE only (never baked into
// the per-variant cached body). The per-SESSION `assignment_bucket` is deliberately
// NOT emitted on this `public` response (m1): the shell is a public, cacheable
// artifact and a per-session datum must not ride it. The P11 quote_view beacon
// recomputes the bucket itself from its own ko_sid + the injected non-session
// funnel_ab_test_id/revision (§16.2 edge/client parity).
const ASSIGN_SENTINEL = "<!--LG_ASSIGN-->";

// /lg/config Cache-Control (contract 03 §4.3 route map): a shared-cache
// s-maxage=1800 on top of the browser max-age=300 + swr=86400. cache-control.ts
// has no s-maxage/JSON helper (GAP reported), so this wire literal + its JSON
// content-type live here, scoped to the leadgen runtime.
const LEADGEN_CONFIG_CACHE_CONTROL =
  "public, max-age=300, s-maxage=1800, stale-while-revalidate=86400";

const NOSNIFF_HEADER = "X-Content-Type-Options";
const NOSNIFF_VALUE = "nosniff";

function leadgenConfigCacheHeaders(etag: string): Headers {
  const h = new Headers();
  h.set("Cache-Control", LEADGEN_CONFIG_CACHE_CONTROL);
  h.set("Content-Type", "application/json; charset=utf-8");
  h.set(NOSNIFF_HEADER, NOSNIFF_VALUE);
  if (etag) h.set("ETag", etag);
  return h;
}

// /lg/attempt is session-specific → no-store (§4.3 / §8.3). cache-control.ts's
// adminCacheHeaders is private,no-store BUT stamps X-Robots-Tag noindex,nofollow
// (admin semantics) — wrong for a public runtime endpoint, so a scoped no-store
// header lives here (GAP reported).
export function leadgenNoStoreHeaders(): Headers {
  const h = new Headers();
  h.set("Cache-Control", "no-store");
  h.set("Content-Type", "application/json; charset=utf-8");
  h.set(NOSNIFF_HEADER, NOSNIFF_VALUE);
  return h;
}

// ---------------------------------------------------------------------------
// ETag material — mirrors each cache key's identity so ETag changes iff the key
// would (the edge-cache.ts computeEtag invariant).
// ---------------------------------------------------------------------------

function leadgenShellEtag(
  siteId: string,
  quoteSlug: string | null,
  funnelId: string,
  funnelVariantId: string,
  contentVersion: number,
  abRev: number,
  activationVersion: number,
  routeVersion = "",
): Promise<string> {
  // Material mirrors leadgenShellKey (variant-scoped + ab_rev'd + activation-
  // versioned, §16.2/§28 + v2.4 03 §3.2) so the ETag changes iff the key would
  // — two assigned variants get DISTINCT ETags; an A/B start/stop/re-bump
  // (which flips the BAKED #lg-config test dims without a content_version
  // move) mints a fresh ETag; and an activation/settings edit (incl. the
  // baked-in GA4 id) does too — a returning visitor never 304-loops a stale
  // shell.
  return computeEtag({
    site_id: siteId,
    path: `/lg/${quoteSlug ?? ""}:${funnelId}:${funnelVariantId}:${abRev}:${activationVersion}${routeVersion && `:${routeVersion}`}`,
    content_version: contentVersion,
    template_version: LEADGEN_TEMPLATE_VERSION,
  });
}

function leadgenConfigEtag(
  siteId: string,
  funnelId: string,
  funnelVariantId: string,
  contentVersion: number,
  abRev: number,
  activationVersion: number,
): Promise<string> {
  // Material = site + funnel + variant + content_version + ab_rev + activation_version,
  // matching leadgenConfigKey so the ETag changes iff the cache key would. site_id is
  // a first-class component (the config bakes in the site-specific ga4 id), so two
  // tenant sites serving the SAME funnel/variant get DISTINCT ETags. ab_rev (the
  // running-test revision, 0 when none) makes a test start/stop/re-bump change the
  // ETag; activation_version (leadgen_site_quotes.updated_at) makes a settings-only
  // GA4-id edit change it too — a conditional GET never 304s a stale body.
  return computeEtag({
    site_id: siteId,
    path: `/lg/config/${funnelId}/${funnelVariantId}/${abRev}/${activationVersion}`,
    content_version: contentVersion,
    template_version: LEADGEN_TEMPLATE_VERSION,
  });
}

// §17.2 reverse resolution for /lg/config + /lg/attempt (variant-id → activation)
// now lives in resolver.ts (resolveActivatedFunnelByVariant, imported above) so
// all §17.2 SQL + the P8 servability/anti-leak rules stay in one module.

// ---------------------------------------------------------------------------
// Maps-key presence + per-request injection (§30.2 / §30.4)
// ---------------------------------------------------------------------------

// True when the funnel has a Maps-enabled address/ZIP component — the only
// place the browser Maps key is needed (§28 + v2.4 03 §3.2d / 08 §8.8).
// Signals, mirroring the presets' data-lg-maps emission exactly:
//   * address_validation_enabled=1 on a section (the global-checkbox compat
//     fallback — the column stays for compat, §8.8);
//   * an AddressAutocompleteQuestion component: Maps-capable UNLESS a v3.1
//     §9.2 NEW-shape config explicitly sets enabled:false (§9.3 per-field
//     precedence — isNewMapsShape/presets.ts, the same check the renderer
//     uses, so this key-injection gate and the rendered data-lg-maps
//     attribute never disagree);
//   * a ZIPInputQuestion with the legacy per-node validate flag, a
//     legacy flat-shape props.maps object (unconditional, §12 no-regression),
//     or a NEW-shape config with enabled:true.
// content_json parses through the shared parseSectionComponents (dedicated
// try/catch per the D1 JSON-parse safety rule — a corrupt blob never throws)
// and the walk runs over the §8.5 canonical flattenComponents projection so a
// Maps-enabled address/ZIP component nested inside a layout container is
// found exactly like a top-level one (flat legacy content is unchanged).
function funnelNeedsMapsKey(resolved: ResolvedActivatedFunnel): boolean {
  for (const rs of resolved.sections) {
    const columnEnabled = rs.section.address_validation_enabled === 1;
    const raw = rs.section.content_json;
    const components =
      typeof raw === "string" && raw !== "" ? flattenComponents(parseSectionComponents(raw)) : [];
    // v3.1 §9.3 (S3-8) per-field precedence: an address/ZIP node carrying its
    // OWN props.maps config is AUTHORITATIVE for THAT field — the legacy Section
    // column (address_validation_enabled) is only a FALLBACK for nodes with no
    // per-field opinion. The old code checked the column FIRST, letting it
    // OVERRIDE a per-field enabled:false (the S3-8 defect); it is now consulted
    // per-node AFTER per-field config, matching sections-handlers.ts's
    // zipValidation leg and the renderer's own per-field decision.
    let sawAddressOrZipField = false;
    for (const c of components) {
      if (c === null || typeof c !== "object") continue;
      const props = c.props ?? {};
      const maps = props["maps"];
      if (c.type === "AddressAutocompleteQuestion") {
        sawAddressOrZipField = true;
        if (isNewMapsShape(maps)) {
          if (maps.enabled === true) return true;
          continue; // explicit enabled:false — per-field wins over the column
        }
        return true; // legacy/absent config — unconditional (§12 no-regression)
      }
      if (c.type === "ZIPInputQuestion") {
        sawAddressOrZipField = true;
        if (isNewMapsShape(maps)) {
          if (maps.enabled === true) return true;
          continue; // per-field wins over the column
        }
        if (props["validate"] === true) return true;
        if (typeof maps === "object" && maps !== null && !Array.isArray(maps)) return true;
        // No per-field opinion — fall back to the legacy Section column.
        if (columnEnabled) return true;
      }
    }
    // Legacy content whose Section column is on but which carries NO address/ZIP
    // field with a per-field opinion: preserve the pre-fix behavior (column ⇒
    // key) so no existing funnel regresses.
    if (columnEnabled && !sawAddressOrZipField) return true;
  }
  return false;
}

// A safe JS string literal for a `<script>` context: JSON quoting + `<`
// neutralized so no `</script>` / markup can be forged from the value.
function jsStringLiteral(value: string): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

// §28 GA4 pass-through — emit the site's GA4 into the shell <head> when the
// resolved activation has a ga4_measurement_id (from settings_overrides_json).
// The STANDARD non-destructive gtag snippet: the async gtag.js loader + the
// inline dataLayer/gtag bootstrap. RULES:
//   (a) `window.dataLayer = window.dataLayer || []` — an existing dataLayer (a
//       site-level GA4 tag, a §27 browser pixel) is NEVER reset;
//   (b) the id is the PER-SITE ga4_measurement_id and the shell is cached per
//       site_id (lg-shell:{site_id}:…), so baking it in is correct and can never
//       carry another tenant's id (the key is site-scoped);
//   (c) absent id ⇒ emit NOTHING;
//   (d) /lg/track is a header-only no-store beacon — it never touches
//       window.dataLayer (proven in leadgen-ga4.spec.ts).
// The measurement id is a URL component in the loader and a raw id in config.
// Both values become JS string literals in the inline script. The shell sets no CSP, so
// no host allowlist is required; if one is ever added it MUST allow
// www.googletagmanager.com.
//   (e) Google is given the address and the referrer without personal data, and no visit is silenced for it (S0-0189, contract
//       X96 (23), X106 (24)). The shell is shared by all visitors, so the browser cleans its own address before the first gtag
//       call. Event values outrank the defaults, so also clean the final address fields of automatic history views.
export function ga4HeadSnippet(measurementId: string | null, filled: readonly string[] = []): string {
  if (measurementId === null) return "";
  const id = measurementId.trim();
  if (id === "") return "";
  const src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
  return (
    "<script>window.dataLayer=window.dataLayer||[];" +
    "function gtag(){dataLayer.push(arguments);}" +
    "(function(w,d){var script;" +
    `var clean=(${PERSONAL_RULE_JS})(${JSON.stringify(filled)}).clean;` +
    `(${PROTECT_GOOGLE_VIEWS_JS})(w,clean);` +
    `gtag("js",new Date());(${GOOGLE_WITHOUT_PERSONAL_DATA_JS})(w,clean,gtag);` +
    `gtag("config",${jsStringLiteral(id)});` +
    "function insert(){if(script)return;" +
    "script=d.createElement('script');script.async=true;" +
    `script.src=${jsStringLiteral(src)};d.head.appendChild(script);}` +
    "if(w.requestAnimationFrame)d.addEventListener('DOMContentLoaded',function(){" +
    "w.requestAnimationFrame(function(){w.setTimeout(insert,0);});},{once:true});" +
    "w.addEventListener('load',insert,{once:true});})(window,document);</script>"
  );
}

// ---------------------------------------------------------------------------
// Facebook (Meta) pixel — owner 2026-10-08: "we want to fire the browser side
// event to facebook, the system should support it in the offer level,
// including the generated click revenue value ... (with all the data we have on
// the user including pii if we are collecting it in the funnel)". Ruling R2
// "Offer + funnel, like [the reference funnel]": funnel level — PageView on
// load, Lead after the first answer, AddToCart when offers show; offer level —
// the Offer's event (Purchase by default) on EVERY click (R1), value = the
// card's bid x multiplier, browser + server sharing ONE event id.
// ---------------------------------------------------------------------------

// The Meta customer-information keys the browser pixel takes as advanced
// matching (the pixel normalises + hashes them itself).
export type LeadgenMetaMatchKey = "em" | "ph" | "fn" | "ln" | "db" | "ct" | "st" | "zp";

export interface LeadgenMetaPixelShell {
  // The funnel's own pixel (leadgen_funnels.meta_pixel_id, digits) or null.
  funnel_pixel_id: string | null;
  // Whether an Offer of THIS funnel's auction has its click event on (fix
  // round 1, review m3 — funnelOfferClickEventOn; never a global "any
  // offer" check) — the click handler is emitted for those cards'
  // data-lg-px* links (banner.ts).
  click_events: boolean;
  // internal_field → Meta key, from THIS funnel's component types, so the
  // shell can hand what the visitor typed to the pixel.
  fields: Record<string, LeadgenMetaMatchKey>;
  // This shell's funnel variant (lgn_…): picks the visitor's stored answers
  // for THIS funnel out of sessionStorage at load (fix round 1, review M3).
  variant_id?: string;
}

// The funnel's pixel id when it is a valid Meta dataset id, else null.
export function funnelMetaPixelId(resolved: ResolvedActivatedFunnel): string | null {
  const raw = (resolved.funnel as { meta_pixel_id?: unknown }).meta_pixel_id;
  const id = typeof raw === "string" ? raw.trim() : "";
  return CLICKOUT_META_DATASET_RE.test(id) ? id : null;
}

// Whether an Offer of THIS funnel's auction (the variant's auction_id — the
// shell is cached per variant, and only that auction's cards can appear on it)
// has its click event switched on with a dataset. Fix round 1 (review m3):
// never a global "any offer" check — a funnel whose auction has no such Offer
// (and no pixel of its own) ships no Meta script at all. Cold render only (the
// shell is cached); fail-closed to "no" on a read error. An Offer switched on
// AFTER a shell was cached gets its browser half once that shell's cache entry
// expires (the server half never depends on the shell).
export async function funnelOfferClickEventOn(db: D1Database, auctionId: number | null | undefined): Promise<boolean> {
  if (typeof auctionId !== "number" || !Number.isInteger(auctionId) || auctionId <= 0) return false;
  try {
    const row = await db
      .prepare(
        "SELECT 1 AS on_ FROM leadgen_auction_offers ao JOIN leadgen_offers o ON o.id = ao.offer_id WHERE ao.auction_id = ? AND ao.enabled = 1 AND o.status = 'active' AND o.clickout_meta_conversion = 1 AND o.clickout_meta_dataset_id IS NOT NULL LIMIT 1",
      )
      .bind(auctionId)
      .first<{ on_: number }>();
    return row !== null;
  } catch {
    return false;
  }
}

// internal_field → Meta key for every contact field the funnel collects, by
// component type: Email/Phone/ZIP inputs, the Name group's two parts, the
// Address's city/state/zip boxes (the SAME rendered key names the answers
// carry — leadgenAddressAnswerFields with the section's claims), a Date
// question only when it is a birth date, and free text only on an
// unmistakable field name (the ONE list in meta-hash.ts, shared with the
// Athena hashing and the auction's hashed user data).
export function metaMatchFieldMap(resolved: ResolvedActivatedFunnel): Record<string, LeadgenMetaMatchKey> {
  const out: Record<string, LeadgenMetaMatchKey> = {};
  const put = (field: unknown, key: LeadgenMetaMatchKey): void => {
    if (typeof field !== "string") return;
    const f = field.trim();
    if (f !== "" && out[f] === undefined) out[f] = key;
  };
  for (const rs of resolved.sections) {
    const raw = rs.section.content_json;
    const nodes = typeof raw === "string" && raw !== "" ? parseSectionComponents(raw) : [];
    if (nodes.length === 0) continue;
    const claims = collectAnswerKeyClaims(nodes);
    for (const leaf of flattenComponents(nodes)) {
      if (leaf === null || typeof leaf !== "object") continue;
      const field = leaf.internal_field;
      switch (leaf.type) {
        case "EmailInputQuestion":
          put(field, "em");
          break;
        case "PhoneInputQuestion":
          put(field, "ph");
          break;
        case "ZIPInputQuestion":
          put(field, "zp");
          break;
        case "DateQuestion":
          if (/birth|dob/i.test(`${field ?? ""} ${leaf.question_key ?? ""}`)) put(field, "db");
          break;
        case "NameFieldsGroup": {
          const parts = Array.isArray(leaf.props?.["fields"]) ? (leaf.props?.["fields"] as unknown[]) : [];
          put(typeof parts[0] === "string" && parts[0].trim() !== "" ? parts[0] : "first", "fn");
          put(typeof parts[1] === "string" && parts[1].trim() !== "" ? parts[1] : "last", "ln");
          break;
        }
        case "AddressAutocompleteQuestion": {
          const foreign = foreignAnswerKeysIn(claims, leaf);
          const kinds: ReadonlyArray<[string, LeadgenMetaMatchKey]> = [["city", "ct"], ["state", "st"], ["zip", "zp"]];
          for (const [kind, key] of kinds) {
            const probe: LeadgenComponentNode = { ...leaf, props: { ...(leaf.props ?? {}), fields: [{ field: kind }] } };
            put(leadgenAddressAnswerFields(probe, foreign)[0], key);
          }
          break;
        }
        case "FreeTextQuestion": {
          const key = metaKeyForFieldName(field);
          if (key !== null) put(field, key);
          break;
        }
        default:
          break;
      }
    }
  }
  return out;
}

// The shell script (ES5, inline, emitted ONLY when the funnel has a pixel or an
// Offer of THIS funnel's auction has its click event on — otherwise the shell
// is byte-identical to v8 apart from the runtime version). It:
//   * loads Meta's fbevents.js (the standard loader) and sets
//     dataProcessingOptions [] before any init;
//   * funnel pixel: init with {external_id: ko_sid} + the contact details this
//     visitor already gave THIS funnel (fix round 1, review M3: a reload mid-
//     funnel — the runtime's sessionStorage snapshot `lg:<attempt>` whose tuple
//     names this variant; no hardcoded country, review m8), PageView on
//     load, Lead once after the visitor's first answer, AddToCart once when the
//     offer cards are first on screen — learned from the runtime's single beacon
//     path through window.__lgOnEvent (events.ts). Each event has its own id.
//     MEASURED LIMITATION (fbevents.js 2.9.415, 2026-10-08): Meta's pixel takes
//     user data only at a pixel's FIRST init — neither a second
//     fbq('init', samePixel, userData) nor fbq('set','userData',…) adds em/ph
//     to later hits. So contact details typed AFTER load never reach the
//     funnel pixel's browser hits; they ride the server half of the click
//     event (clickout-meta.ts, hashed, same event id) — which is also how the
//     reference funnel sends contact data;
//   * normalisation (review m1/m2 — the SAME rules as meta-hash.ts): every
//     value capped to 254 chars before any regex; names → lowercase letters
//     only, Unicode letters kept (a `\p{L}` RegExp built at run time inside
//     try/catch — an engine without the `u` flag keeps the cased letters);
//     city → a-z only; phone → digits, leading zeros / "00" stripped, a
//     10-digit number gets the leading 1; ZIP (fix round 2, review N7) → the
//     first 5 of its digits only, fewer than 5 digits → omitted;
//   * offer click (click + middle-click auxclick, EVERY click — R1): on an
//     <a data-lg-px> card (banner.ts) it mints 'lgc_' + 20 random letters/digits,
//     appends it to the /lg/lc link as `eid` BEFORE the browser navigates (the
//     server sends its half with this same id — clickout-meta.ts), inits the
//     Offer's pixel if not yet inited — with what the visitor typed (advanced
//     matching from `fields`; Meta's pixel only takes user data on init, so a
//     pixel already inited on load (the funnel's own) keeps its init data and
//     the hashed contact details ride the server half, which shares the event
//     id) — and fires trackSingle(pixel, event, {value, currency}, {eventID}).
// Answers are collected from the beacons (answer_click/answer_change) and from
// the runtime's sessionStorage snapshot (`lg:<attempt>`) when quote_complete
// fires — the runtime clears that snapshot right after.
export function metaPixelShellScript(cfg: LeadgenMetaPixelShell): string {
  if (cfg.funnel_pixel_id === null && !cfg.click_events) return "";
  const json = JSON.stringify({ p: cfg.funnel_pixel_id ?? "", f: cfg.fields, v: cfg.variant_id ?? "" }).replace(/</g, "\\u003c");
  const offerOnly = !cfg.funnel_pixel_id;
  return (
    "<script>(function(w,d){var C=" + json + ";" +
    "if(w.__lgPx){return;}w.__lgPx=1;" +
    (offerOnly ? "var loadOfferPixel=" : "!") +
    "function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};" +
    "if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];" +
    "function insert(){if(t)return;t=b.createElement(e);t.async=!0;t.src=v;" +
    "s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s);}" +
    // An offer-only pixel can wait for the first answer's paint. A card click
    // can beat that frame, so let it start the same download immediately.
    (offerOnly
      ? "var scheduled;function later(){f.setTimeout(insert,0);}" +
        "return function(now){if(t||f.fbq!==n||n.callMethod)return;" +
        "if(now){insert();}else if(!scheduled){scheduled=true;" +
        "if(f.requestAnimationFrame)f.requestAnimationFrame(later);else later();}};"
      : "if(f.requestAnimationFrame)b.addEventListener('DOMContentLoaded',function(){" +
        "f.requestAnimationFrame(function(){f.setTimeout(insert,0);});},{once:true});" +
        "f.addEventListener('load',insert,{once:true});") +
    "}(w,d,'script','https://connect.facebook.net/en_US/fbevents.js');" +
    "var I={},A={},M={},H=Object.prototype.hasOwnProperty;" +
    "function rid(){var a='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',s='',i,r=null;" +
    "try{r=w.crypto.getRandomValues(new Uint8Array(20));}catch(x){}" +
    "for(i=0;i<20;i++){s+=a.charAt((r?r[i]:Math.floor(Math.random()*256))%62);}return s;}" +
    "function sid(){var m=d.cookie.match(/(?:^|;\\s*)ko_sid=([^;]*)/);if(!m){return '';}try{return decodeURIComponent(m[1]);}catch(x){return m[1];}}" +
    "function base(){var u={},s=sid();if(s){u.external_id=s;}return u;}" +
    "function user(){var u=base(),k;for(k in A){if(H.call(A,k)){u[k]=A[k];}}return u;}" +
    "function init(p,u){if(I[p]){return;}I[p]=1;w.fbq('init',p,u);}" +
    "function ev(p,n,c,id){try{w.fbq('trackSingle',p,n,c,{eventID:id});}catch(x){}}" +
    "function once(k){if(M[k]){return false;}M[k]=1;try{if(w.sessionStorage.getItem(k)){return false;}w.sessionStorage.setItem(k,'1');}catch(x){}return true;}" +
    "var LR=null;try{LR=new RegExp('[^\\\\p{L}]','gu');}catch(x){}" +
    "function letters(v){v=v.toLowerCase();if(LR){return v.replace(LR,'');}var o='',i,c;" +
    "for(i=0;i<v.length;i++){c=v.charAt(i);if(c.toUpperCase()!==c){o+=c;}}return o;}" +
    "function norm(k,v){v=String(v==null?'':v).slice(0,254).replace(/^\\s+|\\s+$/g,'');if(!v){return '';}" +
    "if(k==='em'){return v.indexOf('@')>0?v.toLowerCase():'';}" +
    "if(k==='ph'){v=v.replace(/\\D/g,'').replace(/^0+/,'');if(v.length===10){v='1'+v;}return v.length>=7?v:'';}" +
    "if(k==='db'){v=v.replace(/\\D/g,'');if(v.length===8&&+v.slice(0,4)<1900){v=v.slice(4)+v.slice(0,4);}return v.length===8?v:'';}" +
    "if(k==='zp'){v=v.replace(/\\D/g,'');return v.length>=5?v.slice(0,5):'';}" +
    "if(k==='st'){v=v.toLowerCase().replace(/[^a-z]/g,'');return v.length===2?v:'';}" +
    "if(k==='ct'){return v.toLowerCase().replace(/[^a-z]/g,'');}" +
    "return letters(v);}" +
    "function take(f,v){var k=H.call(C.f,f)?C.f[f]:'';if(!k){return;}v=norm(k,v);if(v){A[k]=v;}}" +
    "function fromSnap(o){var a=o&&o.answers,f;if(a){for(f in a){if(H.call(a,f)&&a[f]){take(f,a[f].value);}}}}" +
    "function fromStore(att){try{fromSnap(JSON.parse(w.sessionStorage.getItem('lg:'+att)||'null'));}catch(x){}}" +
    "function scan(){var s=w.sessionStorage,n=s.length,i,k,o,b=null,bt=-1;for(i=0;i<n;i++){k=s.key(i);" +
    "if(!k||k.indexOf('lg:')!==0){continue;}try{o=JSON.parse(s.getItem(k)||'null');}catch(x){o=null;}" +
    "if(!o||!o.answers||!o.tuple||(C.v&&o.tuple.funnel_variant_id!==C.v)){continue;}" +
    "if((+o.saved_at||0)>bt){bt=+o.saved_at||0;b=o;}}return b;}" +
    "try{fromSnap(scan());}catch(x){}" +
    "try{w.fbq('dataProcessingOptions',[]);if(C.p){init(C.p,user());ev(C.p,'PageView',{},'lgp_'+rid());}}catch(x){}" +
    "w.__lgOnEvent=function(e){var t=e&&e.event_type,att=(e&&e.funnel_attempt_id)||'';" +
    (offerOnly ? "if(loadOfferPixel&&(t==='answer_click'||t==='quote_complete'))loadOfferPixel();" : "") +
    "if(t==='answer_click'||t==='answer_change'){if(e.internal_field){take(e.internal_field,e.answer_value_normalized);}" +
    "if(C.p&&once('lgpx:lead:'+att)){ev(C.p,'Lead',{},'lgl_'+rid());}}" +
    "if(t==='quote_complete'){fromStore(att);if(C.p&&d.querySelector('a.lg-banner')&&once('lgpx:cart:'+att)){ev(C.p,'AddToCart',{},'lga_'+rid());}}};" +
    "function click(e){if(e.type==='auxclick'&&e.button!==1){return;}" +
    "var a=e.target&&e.target.closest?e.target.closest('a[data-lg-px]'):null;if(!a){return;}" +
    "var p=a.getAttribute('data-lg-px')||'';if(!/^[0-9]{5,20}$/.test(p)){return;}" +
    "var id='lgc_'+rid(),h=(a.getAttribute('href')||'').replace(/([?&])eid=[^&#]*&?/g,'$1').replace(/[?&]$/,'');" +
    "a.setAttribute('href',h+(h.indexOf('?')<0?'?':'&')+'eid='+id);" +
    (offerOnly ? "try{if(loadOfferPixel)loadOfferPixel(true);}catch(x){}" : "") +
    "try{if(!I[p]){init(p,user());}" +
    "var c={currency:a.getAttribute('data-lg-px-currency')||'USD'},v=parseFloat(a.getAttribute('data-lg-px-value')||'');" +
    "if(v>0&&isFinite(v)){c.value=v;}ev(p,a.getAttribute('data-lg-px-event')||'Purchase',c,id);}catch(x){}}" +
    "d.addEventListener('click',click,true);d.addEventListener('auxclick',click,true);" +
    "})(window,document);</script>"
  );
}

// OWNER DEFECT (2026-08-11, live insurissimo funnel): "The Zip box behave weird,
// it shows these signs after typing the first character and doesn't allow you to
// type the 2nd. The only option is to paste a 5 digit number into it."
//
// MEASURED on the live page: after ONE keystroke the ZIP input read
// `disabled: true` and activeElement fell back to BODY, and the element carried
//   class="… gm-err-autocomplete"
//   style="background-image:url(…/api-3/images/icon_error.png)"  ← tiles = the "signs"
//   placeholder="Oops! Something went wrong."
// with `Google Maps JavaScript API error: RefererNotAllowedMapError` logged. None
// of it is ours (this repo never sets `disabled` on a leadgen field): it is
// GOOGLE's auth-failure handling reaching into the input we handed its
// Autocomplete widget and switching it OFF. A paste still worked because one paste
// delivers all five digits in a single event — hence "the only option is to paste".
//
// runtime/maps.ts already degrades gracefully when the SDK is ABSENT or fails to
// LOAD. The third case — it loads fine and then REJECTS the key — had no answer,
// and that is the one that disables the FIRST field of an address funnel and stops
// every visitor. So: whatever we hand to Google we take back. `gm_authFailure` is
// Google's documented hook (RefererNotAllowed / InvalidKey / OverQuota all call
// it), and it rides HERE rather than in the runtime bundle for two reasons: this
// function is already the one place that decides to involve Google at all (no key
// or no address field ⇒ neither the key nor this guard is emitted), and the bundle
// sits at 99.9% of a byte budget whose ceiling is an OWNER decision (D1) that is
// not mine to raise.
//
// The snapshot restores the field EXACTLY when it runs in time, and the
// unconditional part (enable, drop Google's class and background) leaves a WORKING
// field even if it does not — a visitor can always type their ZIP.
// `f` remembers the enhanced field the visitor was last typing in. Google's
// disable BLURS it, so re-enabling alone leaves the caret nowhere and the next
// keystroke goes to the document — measured live: the field was clean and usable
// but the visitor's 2nd and 3rd characters still vanished until they clicked back
// in. Refocus is therefore part of the repair, not a nicety. It is applied ONLY
// when focus was orphaned (activeElement fell back to body/null), so it can never
// steal focus from wherever the visitor has legitimately moved on to.
// Exported so the regression spec can EXECUTE the shipped string rather than a
// copy of it (test/leadgen-maps-auth-guard.test.ts); the served-bytes half —
// that this actually reaches the page, and only when a key does — is asserted in
// test/leadgen-runtime-api.test.ts next to the key-splice tests.
export const MAPS_AUTH_GUARD_JS =
  "(function(){var s=[],f=null;function snap(){" +
  "var n=document.querySelectorAll('[data-lg-maps] [data-lg-input]'),i,e;" +
  // `f` is seeded from the ALREADY-focused element as well as from later focus
  // events: an address funnel's first field is autofocused on load, and calling
  // focus() on an already-focused input fires no focus event — so a listener
  // alone left `f` null in the single most common case (measured live: the field
  // was restored but the caret was not, and the visitor's next keystrokes still
  // went to the document).
  "for(i=0;i<n.length;i++){e=n[i];s.push([e,e.getAttribute('style'),e.placeholder,e.className]);" +
  "if(document.activeElement===e){f=e;}" +
  "e.addEventListener('focus',function(){f=this;});}}" +
  "if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',snap);}else{snap();}" +
  "window.gm_authFailure=function(){" +
  "var n=document.querySelectorAll('[data-lg-maps] [data-lg-input]'),i,j,e,r,a;" +
  "for(i=0;i<n.length;i++){e=n[i];e.disabled=false;" +
  "e.classList.remove('gm-err-autocomplete');e.style.backgroundImage='';" +
  "for(j=0;j<s.length;j++){r=s[j];if(r[0]===e){" +
  "if(r[1]===null){e.removeAttribute('style');}else{e.setAttribute('style',r[1]);}" +
  "e.placeholder=r[2];e.className=r[3];}}}" +
  "a=document.activeElement;" +
  "if(f&&(!a||a===document.body)){try{f.focus();f.setSelectionRange(f.value.length,f.value.length);}catch(x){}}" +
  "};})();";

// Splice the per-request browser Maps key onto the RESPONSE body only. The
// `pristine` shell (the exact bytes cached + ETag'd) carries only the sentinel;
// the key global is set before the bootstrap runs. No address section OR no key
// ⇒ the sentinel is stripped (the key never appears anywhere).
function injectMapsKey(pristine: string, resolved: ResolvedActivatedFunnel, env: Env): string {
  let script = "";
  if (funnelNeedsMapsKey(resolved)) {
    const key = resolveBrowserMapsKey(env);
    if (key !== null) {
      script = `<script>window.__LG_MAPS_KEY__=${jsStringLiteral(key)};${MAPS_AUTH_GUARD_JS}</script>`;
    }
  }
  // Function replacement (not a string): String.prototype.replace expands `$`
  // patterns ($&, $1, $`, …) in a STRING replacement, which would corrupt a
  // `$`-bearing value. A function replacement returns the script verbatim.
  return pristine.replace(MAPS_KEY_SENTINEL, () => script);
}

// Splice the NON-session §16.3 assignment dims onto the RESPONSE body only
// (per-request). window.__LG_ASSIGNMENT__ = { funnel_ab_test_id,
// funnel_ab_test_revision, variant_label, traffic_allocation_bp,
// funnel_variant_id, assignment_bucket: null, assignment_reason } — the P11
// quote_view beacon reads this. All emitted fields are TEST/VARIANT-scoped (not
// per-session); `assignment_bucket` is deliberately null even on the ab_hash path
// (m1): a per-session datum must not ride a `public` cacheable-shell response, so
// the client recomputes the §16.2 bucket from its own ko_sid + funnel_ab_test_id +
// funnel_ab_test_revision (edge/client parity). This matches the cached /lg/config
// DTO, which already omits the per-session bucket. `<` is neutralized so an
// authored variant_label can never forge </script> / markup.
export function injectAssignment(
  html: string,
  assignment: FunnelAssignment,
  funnelVariantId: string,
): string {
  const json = JSON.stringify({
    funnel_ab_test_id: assignment.funnel_ab_test_id,
    funnel_ab_test_revision: assignment.funnel_ab_test_revision,
    variant_label: assignment.variant_label,
    traffic_allocation_bp: assignment.traffic_allocation_bp,
    funnel_variant_id: funnelVariantId,
    assignment_bucket: null,
    // P4a (D-2): an entry-routed request emits `routing_rule:<hash>` (the §16.3
    // attribution key) on THIS response only — never the cacheable body.
    assignment_reason:
      assignment.routing_rule_hash !== undefined && assignment.routing_rule_hash !== ""
        ? `routing_rule:${assignment.routing_rule_hash}`
        : assignment.assignment_reason,
  }).replace(/</g, "\\u003c");
  const script = `<script>window.__LG_ASSIGNMENT__=${json};</script>`;
  return html.replace(ASSIGN_SENTINEL, () => script);
}

// ---------------------------------------------------------------------------
// v2.5 §13.3 frame composition inputs (per-request, cold path only)
// ---------------------------------------------------------------------------

// Dedicated try/catch JSON-object read of a 0041 column (D1 JSON-parse safety:
// a corrupt blob yields null — the legacy path — never a thrown funnel serve).
function parseJsonRecordColumn(raw: string | null | undefined): Record<string, unknown> | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null;
}

// The raw 0041 columns for one (funnel, variant) — the exact fields
// resolveFrameComposition consumes. Both the runtime callers (a
// ResolvedActivatedFunnel) and the admin composed-variant preview
// (quotes-handlers, plain funnel/variant rows) satisfy it structurally.
export interface LeadgenFrameSource {
  frame_config_json: string | null | undefined;
  theme_json: string | null | undefined;
  frame_overrides_json: string | null | undefined;
  // Rework M5 (§5, mini-round): the ALREADY-RESOLVED saved frame-template
  // defaults (resolver.ts resolveSavedFrameTemplateDefaultsFor), threaded
  // straight through resolveFrameComposition into resolveEffectiveFrameOnly's
  // matching field. Optional — a caller that omits it (sections-handlers.ts's
  // preview paths, unchanged) stays byte-identical (A-6a).
  saved_template_defaults?: EffectiveFrameConfig | null;
}

// The resolved v2.5 composition bundle for one (funnel, variant): the effective
// frame + effective tokens, or null on the legacy path. NULL/absent/corrupt/
// structurally-invalid stored config degrades to null (fail-safe: an invalid
// stored frame must never break a revenue-serving page — activation preflight
// is where the invalidity is REPORTED, 14 §14.1). Shared by the shell renderer,
// /lg/config, and the admin composed preview so all three resolve the SAME
// frame + tokens from the same columns (§13.4 parity by construction).
export interface LeadgenFrameComposition {
  frame: EffectiveFrameConfig;
  effectiveTokens: EffectiveTokens;
}

// Round-4 P7fix (narrow default frame, register R4 item 10I): a NULL
// frame_config_json normally takes the exact legacy fork in
// resolveFrameComposition below (return null) — the OVERWHELMING majority of
// frameless funnels (legacy rows AND brand-new funnels that never touched a
// theme) stay byte-identical. The ONE exception carved out there: an operator
// who has EXPLICITLY assigned a theme PRESET (funnel.theme_json.theme_id is a
// real string, written only by PUT /funnels/:id/theme — never a resolved/
// default ThemeRecord, never a bespoke inline theme with no theme_id) expects
// that preset to actually show. A ThemeRecord composes ONLY on the frame path
// (resolveTokens below), so for that narrow case only, the composition is
// synthesized onto this LEAST-CHROME frame: "minimal" (bare slot, no footer,
// no disclosure — the least additional chrome among the 6 named templates;
// see designs/frames.ts FRAME_TEMPLATES) with its header region explicitly
// disabled (none of the 6 ships with header.enabled:false by default —
// baseFrameDefaults() sets header.enabled:true and no template patches it —
// so it is overridden here). designs/frame.ts's renderHeaderRegion does
// `if (!h.enabled) return "";` — no header markup is emitted at all, so this
// can never double-render against a section's own legacy HeaderBar. The admin
// activation preflight's SEPARATE frame-scope-component check
// (quotes-handlers.ts computeQuoteActivationPreflight rows 5/6) is gated on
// "any frame configured" + "section has a scope:frame component" — not on
// which regions are enabled — so a themed funnel that ALSO still carries
// legacy per-section chrome correctly continues to be flagged; that is the
// existing v2.5 contract, not a new regression this introduces.
const NARROW_DEFAULT_THEMED_FRAME_CONFIG_JSON = JSON.stringify({
  version: 1,
  template: "minimal",
  header: { enabled: false },
});

// v3.1 §10.1/§12 (fix round, ADDITIVE 3rd param): `themeRecord` is the
// ALREADY-FETCHED KV record for whichever theme_id won (variant frame_
// overrides_json.theme_id over funnel theme_json.theme_id, winningThemeId) —
// this function performs NO KV I/O itself (stays synchronous/pure); the
// caller resolves it (resolveThemeRecordFor below, on the live path; the
// admin preview/quote-builder call sites do the equivalent). Absent (undefined/
// null) is BYTE-IDENTICAL to today: a NULL/legacy-inline theme_json resolves
// exactly as before, since resolveTokens's 4th arg only changes anything when
// non-null AND the 2nd arg is a {theme_id} ref. resolveThemeRecordFor itself
// is NOT gated on frame_config_json (winningThemeId reads theme_json/
// frame_overrides_json only), so the KV fetch for an explicitly-themed
// frameless funnel already happens correctly upstream today — it was simply
// discarded downstream by the legacy fork; the narrow default below is what
// lets it actually reach the render.
export function resolveFrameComposition(
  source: LeadgenFrameSource,
  design: FunnelDesign,
  themeRecord?: ThemeRecord | null,
): LeadgenFrameComposition | null {
  const rawFrame = parseJsonRecordColumn(source.frame_config_json ?? null);

  // Unknown inline keys are ignored on display. Invalid known values still fall back to the base design.
  const rawTheme = parseJsonRecordColumn(source.theme_json ?? null);
  let theme: ThemeJson | null = null;
  if (rawTheme !== null) {
    // D9/B3: the funnel's own values beside theme_id draw through its saved theme record (withFunnelOwnValues).
    theme = readThemeForDisplay(withoutFunnelOwnValues(rawTheme)).theme;
  }

  let frameSource: LeadgenFrameSource = source;
  if (rawFrame === null) {
    // R4-48 (money-path fail-safe): parseJsonRecordColumn collapses TWO
    // distinct states to the same null — (a) frame_config_json is a TRUE
    // SQL-NULL/absent/blank column (never configured), and (b) the column
    // holds a non-empty string that failed to parse or isn't a plain object
    // (corrupt/schema-invalid). Only (a) is eligible for the narrow default
    // below — a corrupt/invalid frame must stay on the EXACT legacy fail-safe
    // path unconditionally, themed or not (13 §13.3; leadgen-frame-serve.
    // test.ts's "must never break OR ALTER a revenue-serving page" contract,
    // pre-dating this fix). The raw column value is already in hand on
    // `source` — no new query needed to tell the two apart.
    const rawFrameColumn = source.frame_config_json;
    const frameColumnTrulyAbsent = typeof rawFrameColumn !== "string" || rawFrameColumn.trim() === "";
    const explicitThemeId =
      frameColumnTrulyAbsent && rawTheme !== null && typeof rawTheme["theme_id"] === "string"
        ? rawTheme["theme_id"]
        : null;
    // R2 P2 FIX-FIRST (MAJOR-1, adversarial review): the R4 narrow default
    // above admitted ONLY an explicit theme_id PRESET. A funnel whose
    // theme_json carries INLINE design keys instead (palette / typography /
    // scales / button_defaults / card_defaults — what the Themes rail writes
    // for every hand-authored edit, and what the R7 "drop theme_id when
    // overriding" normalization produces the moment an operator touches one
    // control) hit the `return null` below and lost its ENTIRE theme: the
    // Themes canvas stayed byte-identical after a Brand-primary edit and the
    // live /lg page served unthemed. A theme the operator authored is exactly
    // as explicit an intent as a preset they picked, so the SAME least-chrome
    // synthesized frame now carries it. UNCHANGED either side of this:
    //   • frameColumnTrulyAbsent still gates BOTH shapes — a present-but-
    //     corrupt/schema-invalid frame stays on the exact legacy fail-safe
    //     path (R4-48, 13 §13.3), themed or not;
    //   • the funnel must carry a STRUCTURALLY VALID theme (the `theme`
    //     resolved by readThemeForDisplay above, not the raw column) — a drifted/
    //     corrupt theme_json resolves to null here and takes the legacy fork
    //     exactly as before;
    //   • a themeless frameless funnel (the overwhelming legacy majority)
    //     still returns null, byte-identical.
    const inlineDesignKeys: ReadonlyArray<keyof ThemeJson & string> = [
      "palette",
      "typography",
      "scales",
      "button_defaults",
      "card_defaults",
    ];
    const hasInlineDesign =
      frameColumnTrulyAbsent &&
      theme !== null &&
      (hasInlinePicks(theme) || inlineDesignKeys.some((k) => {
        const v = (theme as Record<string, unknown>)[k];
        return typeof v === "object" && v !== null && !Array.isArray(v);
      }));
    // R2 P3 BLOCKER FIX (leg 2 of 2 — "a saved template alone is a frame").
    // P2 (above) taught this gate that an EXPLICIT THEME is design intent
    // worth synthesizing a least-chrome frame for. An APPLIED SAVED TEMPLATE
    // is design intent too — and, unlike a theme, it is a REAL frame of its
    // own (header/slot/footer arrangement + the element-J footer blocks), so
    // it must NOT be replaced by the synthetic narrow default: it IS the
    // frame. `apply template` writes ONLY leadgen_funnels.frame_template_id,
    // leaving frame_config_json NULL, so before this fix EVERY template-seeded
    // funnel fell through the `return null` below and served frameless —
    // footer included (contract §5.4 end-state #6, "renders at the bottom of
    // every funnel page").
    //
    // Precedence when a funnel has BOTH: the saved template wins over the
    // synthetic minimal+header-off default (a real authored frame always beats
    // a fail-safe stand-in), and the theme is UNAFFECTED — theme/tokens ride
    // resolveTokens below, which never reads frameSource.
    //
    // Gating is identical to the two branches above and to
    // resolveEffectiveFrameOnly's own twin check: `frameColumnTrulyAbsent`, so
    // a present-but-corrupt frame_config_json stays on the exact legacy
    // fail-safe path (R4-48, 13 §13.3), saved template or not. A funnel with
    // no template AND no theme still returns null, byte-identical.
    const savedTemplateDefaults = frameColumnTrulyAbsent ? (source.saved_template_defaults ?? null) : null;
    if (savedTemplateDefaults === null) {
      if (explicitThemeId === null && !hasInlineDesign) return null; // legacy funnel (absent+themeless) OR present-but-corrupt frame — exact current behavior (03 §3.1 / 13 §13.3)
      frameSource = { ...source, frame_config_json: NARROW_DEFAULT_THEMED_FRAME_CONFIG_JSON };
    }
    // savedTemplateDefaults !== null ⇒ frameSource stays `source` untouched:
    // resolveEffectiveFrameOnly composes FRAME_TEMPLATES[tpl].defaults ⊕ the
    // saved template ⊕ the variant's frame_overrides_json.
  }

  // Variant frame_overrides_json (§13.2): the `theme.palette` part rides
  // resolveTokens layer 3 (§9.2) — read here (frame-group merging is now
  // resolveEffectiveFrameOnly's job, called below).
  const rawOverrides = parseJsonRecordColumn(source.frame_overrides_json ?? null);
  let overridesTheme: VariantThemeOverrides | null = null;
  if (rawOverrides !== null) {
    const overridesThemeRaw = (rawOverrides as Record<string, unknown>)["theme"];
    if (
      typeof overridesThemeRaw === "object" &&
      overridesThemeRaw !== null &&
      !Array.isArray(overridesThemeRaw)
    ) {
      const palette = (overridesThemeRaw as Record<string, unknown>)["palette"];
      if (typeof palette === "object" && palette !== null && !Array.isArray(palette)) {
        overridesTheme = { palette: palette as VariantThemeOverrides["palette"] };
      }
    }
  }

  const frame = resolveEffectiveFrameOnly(frameSource);
  if (frame === null) return null; // invalid stored frame → fail-safe legacy render
  const effectiveTokens = resolveTokens(design, theme, overridesTheme, themeRecord ?? null);
  return { frame, effectiveTokens };
}

// A ResolvedActivatedFunnel's frame source columns (funnel + assigned variant).
// `savedTemplateDefaults` (Rework M5, mini-round) is an OPTIONAL 2nd arg — the
// two callers feeding resolveFrameComposition resolve it via resolver.ts
// resolveSavedFrameTemplateDefaultsFor on the COLD path and pass it through;
// the theme-KV-only callers (resolveThemeRecordFor) omit it (irrelevant there).
// F11: exported for redirect/screen.ts loadRedirectLook, which resolves the
// redirect look from the SAME composition this shell renders with.
export function frameSourceOf(
  resolved: ResolvedActivatedFunnel,
  savedTemplateDefaults?: EffectiveFrameConfig | null,
): LeadgenFrameSource {
  return {
    frame_config_json: resolved.funnel.frame_config_json,
    theme_json: resolved.funnel.theme_json,
    frame_overrides_json: resolved.variant.frame_overrides_json,
    saved_template_defaults: savedTemplateDefaults,
  };
}

// v3.1 §10.1/§12 (fix round): resolve the WINNING theme_id (variant overrides
// > funnel, winningThemeId — mirrors the existing variant-over-funnel palette
// precedence one layer up) for a frame source and fetch its KV record — AT
// MOST ONE KV read, called once per cold render (see the two call sites
// below, both already gated behind a `cached === null` check exactly like
// loadAnswerMapVersions). Degrades to null (never throws) when: neither side
// carries a theme_id (legacy inline / no theme), or the id no longer exists
// in the store (deleted theme) — resolveFrameComposition/resolveTokens then
// fall back to the legacy default look, the SAME degrade path a NULL theme
// already takes today. A public funnel is NEVER 500'd by an unknown/deleted
// theme_id. F11: exported for redirect/screen.ts loadRedirectLook (same reason).
export async function resolveThemeRecordFor(env: Env, source: LeadgenFrameSource): Promise<ThemeRecord | null> {
  const funnelTheme = parseJsonRecordColumn(source.theme_json ?? null);
  const variantOverrides = parseJsonRecordColumn(source.frame_overrides_json ?? null);
  const id = winningThemeId(funnelTheme, variantOverrides);
  if (id === null) return null;
  // D9/B3: with the funnel's own values beside theme_id on top (designs/theme.ts withFunnelOwnValues).
  return withFunnelOwnValues(await getThemeRecord(env.CACHE, id), funnelTheme);
}

// T-d2: old fields have already been lifted at their own level. Each part overlays the page looks
// independently, including inside a container. HTML, hydration, answer CSS and part packs use these copies.
function markupNodes(nodes: LeadgenComponentNode[], theme?: Looks, depth = 1): LeadgenComponentNode[] {
  let out: LeadgenComponentNode[] | undefined;
  nodes.forEach((node, i) => {
    if (!node || typeof node !== "object") return;
    const looks = theme && node.look ? mergeThemeLooks(theme, node.look) : node.look ?? theme;
    const view = looks ? markupRecord(node, looks, partLookRows(node)) : node;
    const children = depth <= LEADGEN_MAX_CONTAINER_DEPTH && Array.isArray(node.children)
      ? markupNodes(node.children, theme, depth + 1) : node.children;
    if (view !== node || children !== node.children) {
      (out ??= nodes.slice())[i] = children === view.children ? view : { ...view, children };
    }
  });
  return out ?? nodes;
}

type PageMarkup = { nodes: LeadgenComponentNode[]; answers?: ReturnType<typeof projectSectionComponents> };
type PageLooks = LookLevels & { frame?: EffectiveFrameConfig; parts?: readonly unknown[]; place?: LookPlace };

// partLookSheet walks every child. At the renderer's depth limit only leaves still draw.
// Trim corrupt trees for CSS alone, keeping the pack and hydration inputs untouched.
export function drawnParts(parts: readonly unknown[], depth = 1): readonly unknown[] {
  if (depth > LEADGEN_MAX_CONTAINER_DEPTH) {
    const leaves = parts.filter(node => !isChildrenBearingType((node as LeadgenComponentNode | null)?.type));
    return leaves.length === parts.length ? parts : leaves;
  }
  let trimmed: unknown[] | undefined;
  parts.forEach((node, i) => {
    if (!node || typeof node !== "object" || !("children" in node) || !Array.isArray(node.children)) return;
    const children = drawnParts(node.children, depth + 1);
    if (children !== node.children) (trimmed ??= parts.slice())[i] = { ...node, children };
  });
  return trimmed ?? parts;
}

export function hasMultipleContinueButtons(nodes: readonly LeadgenComponentNode[]): boolean {
  return flattenComponents(nodes).filter(node => node?.type === "ContinueButton").length > 1;
}

// The ordered `<section data-lg-section …>` list — wrapper contract EXACTLY
// per 03 §3.2 (data-lg-section + data-lg-section-id + data-lg-index +
// data-screen-label="{i+1:02d} · {headline}", first section not hidden), each
// body through the ONE shared preset renderer with the 03 §3.4 sectionCtx
// (canonical headline/subheadline columns, continue_mode, §9.5 Section
// overrides; plus the frame's §11.5 continue placement fields when a frame is
// configured). EXPORTED: the admin composed-variant preview (quotes-handlers
// renderComposedVariantPreview) renders its slot content through THIS function
// — only the newer-engine visitor shell asks for stored part positions.
// v3.1 §7/§12 (ADDITIVE 4th param, adversarial review MAJOR-1): the
// composition's resolved theme_controls (EffectiveTokens.theme_controls) —
// undefined for a legacy/NULL-theme funnel (byte-identical). Threaded into
// EVERY section's ctx so the §7 field-size resolver's "funnel theme
// default" tier (fieldSizeStyle in components/presets.ts) reads the REAL
// resolved controls instead of always falling back to its own
// DEFAULT_SIZE_THEME_CONTROLS constant — this was the dead-deliverable gap
// (resolveTokens computed theme_controls but no production caller threaded
// it into LeadgenSectionRenderCtx).
// F18 (ADDITIVE 5th param): the live vehicle list (loadVehicleRenderData) for
// "Vehicle database" questions — threaded into EVERY section's ctx.vehicle.
// Absent / null ⇒ no vehicle question here or the list is unreadable (vehicle
// questions then render their typed-answer box); every other node renders
// byte-identically either way. The first Section (the one visible on load) is
// marked ctx.first_page so its Make logos load eagerly.
export function renderVariantSectionsHtml(
  sections: readonly ResolvedFunnelSection[],
  design: FunnelDesign | EffectiveFunnelDesign,
  frame: EffectiveFrameConfig | null,
  themeControls?: ThemeRecordControls,
  vehicle?: VehicleRenderData | null,
  pictureBranding?: LeadgenSectionRenderCtx["picture_branding"],
  markup?: readonly PageMarkup[],
  dynamicVisitor = false,
): string {
  const presetDesign = design as FunnelDesign;
  return sections
    .map((rs, i) => {
      const nodes = markup?.[i]?.nodes ?? parseSectionComponents(
        typeof rs.section.content_json === "string" ? rs.section.content_json : "",
      );
      // R6 SEAM 5 (register F7): the frame owns chrome. When a frame IS present
      // it synthesizes its OWN footer/progress/etc (designs/frame.ts) via the
      // SAME leaf renderers (renderFooterBar/renderStepIndicator) a legacy
      // scope:"frame" node inside this section's content would ALSO emit —
      // double chrome. content-schema.ts flags such a node as a save-time
      // WARNING only (legal in stored content, never blocking), so it can
      // persist from before R3's studio strip; skip it HERE, at render, rather
      // than mutating stored content. A frameless legacy funnel has no frame
      // chrome at all, so its section-embedded frame-scope nodes are the ONLY
      // chrome and must keep rendering — never orphan frameless legacy content.
      // Optional-chained: an unknown/non-catalog type string (legacy/imported/
      // version-skew content — parseSectionComponents does zero type
      // validation and activation preflight never runs the full content
      // validator) must NOT throw here. A throw would 500 EVERY request for
      // this funnel (renderFunnelShell has no try/catch, nothing ever caches)
      // — a full outage, regressing the pre-R6 graceful "" render
      // (renderComponent's default case). An unknown type is KEPT (never
      // filtered out) and falls through to that same default case.
      const renderNodes =
        frame === null ? nodes : nodes.filter((n) => COMPONENT_CATALOG[n.type]?.scope !== "frame");
      const ctx: LeadgenSectionRenderCtx = {
        ...(dynamicVisitor && { dynamicVisitor, storedComponents: nodes }),
        ...(pictureBranding !== undefined && { picture_branding: pictureBranding }),
        headline_text: rs.section.headline_text,
        subheadline_text: rs.section.subheadline_text ?? null,
        continue_mode: rs.section.continue_mode,
        design_overrides: parseSectionDesignOverrides(rs.section.design_overrides_json),
      };
      if (frame !== null) {
        ctx.custom_sticky_row = customStickyRow(frame);
        ctx.continue_placement = frame.section_slot.continue_placement;
        if (dynamicVisitor && rs.section.display_mode === "popup" && hasMultipleContinueButtons(nodes)) {
          ctx.continue_placement = "inside_unit";
        }
        ctx.continue_style_role = frame.section_slot.continue_style_role;
      }
      if (themeControls !== undefined) {
        ctx.theme_controls = themeControls;
      }
      if (vehicle !== undefined && vehicle !== null) {
        ctx.vehicle = vehicle;
        if (i === 0) ctx.first_page = true;
      }
      const label = `${String(i + 1).padStart(2, "0")} · ${rs.section.headline_text}`;
      return (
        `<section data-lg-section data-lg-section-id="${escapeHtml(rs.section.public_id)}"` +
        ` data-lg-index="${i}" data-screen-label="${escapeHtml(label)}"${i === 0 ? "" : " hidden"}>` +
        renderSectionComponents(renderNodes, presetDesign, ctx) +
        `</section>`
      );
    })
    .join("");
}

// ---------------------------------------------------------------------------
// Shell render (pristine, cacheable — visitor-invariant, no secrets)
// ---------------------------------------------------------------------------

// Outside Apple WebKit, show the Continue spinner for one paint and restore it
// before replay. Answer taps go straight to the queue or the hydrated engine.
// Before the engine is ready, a pressed Continue waits in the queue once (its last press) and shows the spinner until
// the press is carried out: the screen went, an answer is missing, or the first request is in. Without an engine the
// spinner ends 3 s after the page has loaded, and after 30 s in any case. x.w is the timer of a Continue that waits;
// readyState is loading, interactive or complete, and only complete sorts before "i". The queue holds a Continue once at most.
// STATIC (no interpolation) so nothing here needs escaping.
const LEADGEN_PREHYDRATE_JS =
  '((d,b,r)=>{try{CSS.supports("(-webkit-touch-callout:none) or (font:-apple-system-body)")||(r=requestAnimationFrame)&&' +
  // Only this listener requires a trusted event: the replayed x.click() goes on to the queue or the engine.
  // focusSection uses the first input. A textarea's native type is "textarea". n ends as that input's type, if there is one;
  // a form control's type is one of a fixed set, and only the eight that open a keyboard hold one of these words.
  'l((x,e,n=x.closest("section[data-lg-section]"),a=x.dataset,v=a.loading)=>{if(e.isTrusted&&a.lgContinue!=null&&o()&&' +
  '!/text|email|tel|number|search|url|password/.test(n&&(n=n.nextElementSibling)&&n.tagName=="SECTION"&&(n=n.querySelector("[data-lg-input]"))&&n.type))' +
  // A Continue that already shows its spinner keeps it: the sign is then set and taken back on an empty object.
  'e.stopImmediatePropagation(),b||(b=1,v=="true"&&(a={}),a.loading="true",r(()=>setTimeout(()=>{b=0;' +
  'v==null?delete a.loading:a.loading=v;x.click()})))})}catch(_){}' +
  // A missing or throwing feature probe leaves the pre-hydration queue active.
  'var k=0,o=r=>(r=d.getElementById("lg-funnel-root"))&&r.getAttribute("data-lg-ready")=="1",' +
  'q=window.__LG_PREHYDRATE_QUEUE__=[];l((x,e)=>{if(o())return x.w&&e.stopImmediatePropagation();' +
  'let a=x.dataset,t=e.timeStamp;if(a.lgContinue!=null&&(q.map((r,i)=>r.el==x&&q.splice(i,1)),a.loading=="false"))' +
  'a.loading="true",x.w=setInterval(()=>{' +
  'if(performance.now()-t>3e4||(o()?x.closest("[hidden]")||d.querySelector(".lg-error:not(p):not([data-lg-error-for])")||' +
  'window.__LG_ENGINE__.getState().funnel_attempt_id:d.readyState<"i"&&++k>30))' +
  'a.loading="false",x.w=clearInterval(x.w)},100);q.push({el:x,t})});' +
  // Both listeners capture clicks on the same controls. l is hoisted: it is used above this line.
  // Of the types a page element's closest can have, only "function" sorts before "g".
  'function l(f){d.addEventListener("click",(e,x=e.target)=>x&&typeof x.closest<"g"&&' +
  '(x=x.closest("[data-lg-choice]:not(option),[data-lg-continue]"))&&f(x,e),!0)}})(document);';

// Meta's capture listener stamps the offer URL and queues Purchase. Give the
// card one paint in the bubble phase, then follow its current URL.
const LEADGEN_OFFER_TAP_JS =
  'document.addEventListener("click",function(e){' +
  'if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||!window.requestAnimationFrame)return;' +
  'var t=e.target,a=t&&t.closest&&t.closest("a.lg-banner");if(!a)return;' +
  'e.preventDefault();a.setAttribute("data-lg-go","");' +
  'setTimeout(function(){if(!document.hidden)a.removeAttribute("data-lg-go");},3000);' +
  'window.requestAnimationFrame(function(){setTimeout(function(){location.href=a.href;},0);});});' +
  '(function(){function clear(){var cards=document.querySelectorAll("[data-lg-go]");' +
  'for(var i=0;i<cards.length;i++)cards[i].removeAttribute("data-lg-go");}' +
  'window.addEventListener("pageshow",clear);' +
  'document.addEventListener("visibilitychange",function(){if(!document.hidden)clear();});})();';

// Build links from the generated face rules so a changed font hash also
// changes its preload. Theme stacks start with the selected, quoted family.
const fontPreloads = (faces: string) => Array.from(faces.matchAll(/src:url\("([^"]+)"\)/g),
  ([, path]) => `<link rel="preload" as="font" type="font/woff2" crossorigin href="${path}">`).join("");
const fontPreloadsByFamily = new Map(Object.entries(LEADGEN_FONT_FACE_CSS).map(([family, faces]) => [
  `'${family}'`, fontPreloads(faces),
]));

// X46: a family's on-demand weights (fonts.generated LEADGEN_FONT_ON_DEMAND_FACE_CSS: Poppins 300/800/900) reach a page,
// rule and preload, only when the funnel STORES that weight (S0: never code-default CSS, such as the card form's AMEX
// wordmark at 800): a *weight value in the theme record (headline_weight, looks text.weight), the frame template, or
// the resolved funnel (its looks, its parts' text_look.weight and number_weight, ...), as a number or a TEXT_WEIGHTS
// name. A funnel that stores none of them keeps its page bytes. ponytail: one read over the stored JSON, not a walk of
// each setting (a weight stored on a part drawn in another family still adds the face); I1 catches a wrong read.
const STORED_WEIGHT = /weight(?:@desktop)?\\*"\s*:\s*\\*"?(\d{3}(?!\d)|light\b|extra_bold\b|black\b)/g;
const storedWeight = (w: string) => w in TEXT_WEIGHTS ? TEXT_WEIGHTS[w as keyof typeof TEXT_WEIGHTS] : Number(w);
const ROBOTS_TAG = '<meta name="robots" content="noindex">';
const pageFontFamilies = (design: FunnelDesign | EffectiveFunnelDesign): ReadonlySet<string> =>
  new Set([design.page.fontFamily, design.page.fontDisplay].map(stack => stack.split(",", 1)[0]!.trim()));
// Exported so the admin previews list the same files as the page.
export function onDemandFonts(design: FunnelDesign | EffectiveFunnelDesign, stored: unknown): string {
  const weights = new Set(Array.from(JSON.stringify(stored).matchAll(STORED_WEIGHT), ([, weight]) => storedWeight(weight!)));
  return Array.from(pageFontFamilies(design), family => onDemandFontFaceCss(family.replace(/^'|'$/g, ""), weights)).join("");
}
function withOnDemandFonts(html: string, faces: string): string {
  return faces ? html.replace(ROBOTS_TAG, `<style>${faces}</style>${fontPreloads(faces)}${ROBOTS_TAG}`) : html;
}

export const DYN_DIMMED_BUTTON_CSS = '#lg-funnel-root .lg-btn:disabled,#lg-funnel-root .lg-btn[aria-disabled="true"]{opacity:.4}';

// The header is visible on first paint. Include its parts in the first pack
// and style scan only, leaving every runtime section and index intact.
function withHeaderParts(config: LeadgenPublicConfig): LeadgenPublicConfig {
  const first = config.sections[0];
  if (!config.header || !first) return config;
  const components = [...config.header.components, ...first.components];
  return { ...config, header: undefined, sections: [{ ...first, components }, ...config.sections.slice(1)] };
}

// Match the prefix added by withHeaderParts, even if the header reuses a section's question id.
function markupPackParts(config: LeadgenPublicConfig, markup?: readonly PageMarkup[]) {
  return markup?.map(({ answers }, i) => i === 0 && config.header && answers
    ? [...config.header.components, ...answers] : answers);
}

// draw-api v1 §8 (review m4): the ONE scope root of the look sheet in all four places (page, canvas, preview, Play).

// The #lg-dyn-theme sheet of a dynamic page. Exported so the admin previews (Studio canvas, Play) draw the
// same saved-theme dyn styles a visitor gets (P15 A1); the visitor bytes are unchanged.
export function dynamicPageCss(
  config: LeadgenPublicConfig, themeRecord: (ThemeRecord & ThemeRecordDyn) | null, roles: EffectiveTokens["roles"],
  framePacks: readonly string[] = [],
  frameCss = "",
  // C-34: the funnel's own theme_json.dyn (a funnel with no saved theme); the saved theme's values win.
  funnelDyn?: ThemeDyn, design?: EffectiveFunnelDesign,
  // draw-api v1 §2/§8: the saved theme's looks and the funnel's own (theme_json.looks; D9: the funnel's value wins per
  // key). Their sheet and the parts' look sheet come LAST; nothing stored → nothing added (bytes unchanged).
  looks?: PageLooks,
  markup?: readonly PageMarkup[],
  marker?: boolean,
  /** The section open in the editor, with its draft's parts: its answer rules come from these, not from the stored ones. */
  draft?: { section: string; components: unknown },
): string {
  const dyn = effectiveThemeDyn(themeRecord, funnelDyn, looks?.funnel);
  const visible = withHeaderParts(config);
  const packs = packsFor(visible, dyn, markupPackParts(config, markup), marker, mergeThemeLooks(looks?.saved, looks?.funnel), { first: markup?.[0]?.nodes, all: looks?.parts });
  const first = [...new Set([...packs.first, ...framePacks])];
  // W2-G2: the source walk funnel dims a waiting Continue to 0.4. Only pages that load the dyn runtime get it; classic
  // pages keep the shared default-funnel token (primaryButton.disabledOpacity 0.6). The id outranks that scoped rule.
  // W2-J: a screen whose Keep on top is "Timer bar" draws its top Sticky area as the slim timer bar
  // (empty for every page that stores none, so those bytes stay as they are).
  const themeCss = dynThemeCss(themeRecord, roles, funnelDyn, looks?.funnel, looks?.frame, config.dyn?.quote?.flow);
  const { breakpoints, spacing } = design ?? getFunnelDesign();
  // S2-T3d: the picked card colours follow the effective look tick (funnel look first, then the saved theme's).
  const place = { place: looks?.place ?? "page" as const, reduce: dyn?.motion?.reduce !== false };
  const tick = mergeThemeLooks(looks?.saved, looks?.funnel).answer_card?.["state.picked.tick"];
  // Saved slots share one row by default. Keep the frame markup unchanged and let explicit looks win.
  const headerSlots = config.header?.slots.length
    ? `${LOOK_SCOPE} :where(.lg-frame-header:not([hidden]):has(>.lg-frame-header-slot)){display:flex;column-gap:${spacing.sm}}` +
      `${LOOK_SCOPE} .lg-frame-header-slot{min-width:0;overflow-wrap:anywhere}` +
      `${LOOK_SCOPE} [data-lg-header-slot="centre"]{flex:1 1 auto}` +
      `${LOOK_SCOPE} [data-lg-header-slot="right"]{margin-inline-start:auto}` +
      `${LOOK_SCOPE} .lg-frame-header-slot>:first-child{margin-top:0}`
    : "";
  return themeCss + (themeCss ? DYN_ANSWER_PAGE_CSS : "") +
    config.sections.map(section => {
      // The editor paints this form from the draft, including an uncapped Auto or Full.
      if (section.section_public_id === draft?.section) return "";
      const settings = section.dyn?.create_account as AccountSettings | undefined;
      return settings?.width_in_row && /^[a-zA-Z0-9_-]+$/.test(section.section_public_id)
        ? accountWidthCss('[data-lg-section-id="' + section.section_public_id + '"]', settings, registrationParts(section.components)) : "";
    }).join("") +
    sheetFontCss(config.sections, dyn?.popups?.font) +
    photoCardCss(dyn?.card_look, tick) + config.sections.map((section, i) =>
      answerCardCss(draft && section.section_public_id === draft.section ? draft.components : markup?.[i]?.answers ?? section.components, design, section.section_public_id, dyn, tick)).join("") +
    (first.includes("l5") ? firstScreenMotionCss(config.sections[0]?.components ?? [], dyn?.motion) : "") +
    // Only suppress automatic focus when the keyboard listener is present to restore the ring.
    frameCss + (first.includes("l3-prefetch") ? dynamicControlCss : "") +
    iconListItemsCss(visible.sections.flatMap(section => section.components)) +
    dynamicPartCss([...first, ...packs.later]) + DYN_DIMMED_BUTTON_CSS + timerBarCss(config) + headerSlots +
    themeLookSheet(LOOK_SCOPE, looks, breakpoints, { design, ...place }) +
    partLookSheet(LOOK_SCOPE, looks?.parts ? drawnParts(looks.parts) : visible.sections.flatMap(section => section.components),
      breakpoints, { design, levels: looks, ...place });
}

function dynamicRuntimeTags(
  config: LeadgenPublicConfig, themeRecord: (ThemeRecord & ThemeRecordDyn) | null, roles: EffectiveTokens["roles"],
  framePacks: readonly string[] = [],
  frameCss = "",
  funnelDyn?: ThemeDyn, design?: EffectiveFunnelDesign,
  looks?: PageLooks,
  markup?: readonly PageMarkup[],
  marker?: boolean,
): string {
  const base = "/lg/runtime/dyn/";
  const engine = base + LG_DYN_ENGINE_FILE;
  const packs = packsFor(withHeaderParts(config), effectiveThemeDyn(themeRecord, funnelDyn, looks?.funnel),
    markupPackParts(config, markup), marker, mergeThemeLooks(looks?.saved, looks?.funnel), { first: markup?.[0]?.nodes, all: looks?.parts });
  const first = [...new Set([...packs.first, ...framePacks])];
  const later = packs.later.filter(pack => !first.includes(pack));
  const packUrls = (names: string[]) => names
    .filter(name => Object.hasOwn(LG_DYN_PACKS, name))
    .map(name => base + LG_DYN_PACKS[name]!.file);
  // packsFor returns disjoint lists in first-use order.
  const scripts = [engine, ...packUrls(first), ...packUrls(later)];
  const css = dynamicPageCss(config, themeRecord, roles, framePacks, frameCss, funnelDyn, design, looks, markup, marker);
  return `<link rel="preload" as="script" href="${engine}">` +
    scripts.map(url => `<script src="${escapeHtml(url)}" defer></script>`).join("") +
    (css ? `<style id="lg-dyn-theme">${css.replace(/</g, "\\3c ")}</style>` : "");
}

export function openingLander(variant: Pick<ResolvedActivatedFunnel["variant"],
  "lander_enabled" | "lander_headline" | "lander_subheadline" | "lander_hero_media_url"> & {
    lander_cta_json: string | Record<string, unknown> | null;
  }) {
  if (!variant.lander_enabled) return "";
  const cta = typeof variant.lander_cta_json === "string" ? parseJsonRecordColumn(variant.lander_cta_json) : variant.lander_cta_json;
  if (cta?.dynamic_popup !== true) return "";
  const title = variant.lander_headline?.trim();
  const sub = variant.lander_subheadline?.trim();
  const picture = variant.lander_hero_media_url;
  const image = picture && /^\/media\/[^\s?#]+$/.test(picture) ? picture : "";
  if (!title && !sub && !image) return "";
  const label = typeof cta?.label === "string" && cta.label.trim() || "Continue";
  return '<dialog data-lg-intro aria-label="Introduction" style="border:0;border-radius:1rem;text-align:center;max-width:min(85vw,36rem)">' +
    (image ? '<img style="max-width:100%" src="' + escapeHtml(image) + '" alt="">' : "") +
    (title ? "<h1>" + escapeHtml(title) + "</h1>" : "") + (sub ? "<p>" + escapeHtml(sub) + "</p>" : "") +
    '<form method="dialog"><button type="submit">' + escapeHtml(label) + "</button></form></dialog>" +
    "<script>document.currentScript.previousElementSibling.showModal()</script>";
}

// What the page needs before its first paint to know a visit l12/client/progress.ts
// brings back: nothing, unless the funnel remembers its visitors or a link opens a screen for anyone.
function savedVisitFor(config: LeadgenPublicConfig): { remembered?: string; screenLinks?: import("./designs/frame").ScreenLinks } {
  const flow = config.dyn?.quote?.flow as { remember?: unknown; links?: { section: string; who: string }[] } | undefined;
  const links = (flow?.links ?? []).filter(link => config.sections.some(section => section.section_public_id === link.section));
  if (!flow?.remember && !links.some(link => link.who === "anyone")) return {};
  return {
    remembered: config.section_order_hash,
    screenLinks: links.length ? { remembers: !!flow?.remember, by: Object.fromEntries(links.map(link => [link.section, link.who === "anyone" ? 1 : 0])) } : undefined,
  };
}

// Render the pristine funnel shell (v2.4 03 §3.2): scoped chrome CSS from the
// resolved design + EVERY Section of the resolved variant server-rendered in
// order inside the data-lg-mount (first section visible — the first question
// renders without JS, 03 §3.11), the #lg-config LeadgenPublicConfig JSON, the
// [data-lg-banners] auction mount, the pre-hydration click-queue stub, and the
// deferred hydration-engine script tag. The funnel_id (lgf_) and
// funnel_variant_id (lgn_) ride as DISTINCT data attributes (G4,
// prefix-branded). VISITOR-INVARIANT: everything here is variant/test-scoped
// (buildPublicConfig carries zero per-visitor fields; renderSectionComponents
// is pure over nodes+design with a pinned locale); per-visitor bits ride the
// sentinel splices only. No secrets; the Maps-key sentinel keeps the browser
// key out of these bytes (§30.4). data-lg-ready is NOT pre-set — the engine
// sets it after hydration.
function renderFunnelShell(
  resolved: ResolvedActivatedFunnel,
  design: FunnelDesign,
  answerMapVersions: Readonly<Record<string, string>>,
  themeRecord: (ThemeRecord & ThemeRecordDyn) | null,
  // Rework M5 (§5, mini-round): pre-resolved by the ONE caller (serveFunnelShell,
  // cold path only) via resolver.ts resolveSavedFrameTemplateDefaultsFor — this
  // function stays synchronous (no DB access of its own), mirroring how
  // themeRecord is already a pre-resolved plain param.
  savedTemplateDefaults: EffectiveFrameConfig | null = null,
  // 2026-10-08 Facebook events: the Meta pixel / click-event shell script
  // config (pre-resolved by the caller — this function stays synchronous).
  // null ⇒ nothing emitted (the pre-v9 bytes apart from the runtime version).
  metaPixel: LeadgenMetaPixelShell | null = null,
  // X14 v2: the site's own host, for the share picture's full address (the
  // shell is cached per site, so it is constant per cache entry).
  siteHostname: string | null = null,
  // F18: the live vehicle list (pre-resolved by the caller, cold path only —
  // this function stays synchronous). null ⇒ no vehicle question, or the list
  // is unreadable: the sections render their typed-answer box and the config
  // carries no `vehicle` key.
  vehicle: VehicleRenderData | null = null,
  // #13: the reCAPTCHA site key when the funnel's bot check is on (botCheckSiteKey); null ⇒ nothing emitted.
  botCheck: { siteKey: string } | null = null,
): string {
  const funnelId = toFunnelId(resolved.funnel.public_id);
  const funnelVariantId = toFunnelVariantId(resolved.variant.public_id);
  const quoteId = resolved.quote.public_id;
  const designId = design.id;
  // D9/B3: the funnel's own values beside theme_id draw on top of its saved theme, for token and dyn settings alike
  // (the record itself when it holds none, as every funnel today; applying it twice changes nothing).
  themeRecord = withFunnelOwnValues(themeRecord, resolved.funnel.theme_json);
  const scope = `[${FUNNEL_DESIGN_SCOPE_ATTR}="${designId}"]`;
  const contentVersion = resolved.variant.content_version;

  // v2.5 §13.3: the ONE fork — a configured frame composes through
  // renderQuoteFrame over the EFFECTIVE tokens; NULL/invalid frame renders the
  // byte-pinned legacy shell over the base design (resolveTokens is identity-
  // free on that path: the pin proves css/config/design_tokens bytes
  // unchanged). resolveTokens keeps design.id, so the scope selector is the
  // same string on both paths.
  let composition = resolveFrameComposition(frameSourceOf(resolved, savedTemplateDefaults), design, themeRecord);
  // A lane's progress style draws with its own packs even before the quote saves settings for it.
  // Built-in styles return no packs, so pages without one render exactly as before.
  const framePacks = registeredFrameProgressStyle(composition?.frame.progress?.style)?.packs ?? [];
  const effectiveDesign: FunnelDesign | EffectiveFunnelDesign =
    composition === null ? design : composition.effectiveTokens.design;
  const firstScreenFamilies = pageFontFamilies(effectiveDesign);
  const chromeCss =
    composition === null
      ? funnelChromeCss(design, scope)
      : funnelChromeCss(composition.effectiveTokens.design, scope, { frameRegions: true });

  // (a) all Sections server-rendered in ORDER via the shared preset renderer
  // (renderVariantSectionsHtml — wrapper contract exactly per 03 §3.2), with
  // the 03 §3.4 sectionCtx; the frame path additionally threads the §11.5
  // continue placement fields from the effective frame's section_slot.
  const page = { themeDyn: themeRecord?.dyn, framePacks: framePacks.length, headerEnabled: !!composition?.frame.header.enabled };
  const marker = readEngineMarker(resolved.funnel.theme_json);
  // C-34: the funnel's own saved-theme style settings (theme_json.dyn), under the saved theme's. C-37: they never
  // switch a page to the dyn engine by themselves; only what already makes it dynamic does (classic stays classic).
  const funnelDyn = funnelOwnDyn(resolved.funnel.theme_json);
  const funnelTheme = parseJsonRecordColumn(resolved.funnel.theme_json);
  const looks = { saved: themeRecord?.looks, theme: themeRecord, funnelTheme,
    funnel: funnelLooksWithOldFields(funnelLooksOf(funnelTheme), themeRecord?.looks, funnelTheme, resolved.funnel.frame_config_json) };
  // Render input = look-inverted old field. Engine decisions = stored config + marker.
  // Keep the stored config for the registry and style sheets. Only #lg-config gets the render projection.
  let config!: LeadgenPublicConfig;
  let dynamicPage = false;
  let drawn = resolved;
  let themeLooks: Looks | undefined;
  let markup: PageMarkup[] | undefined;
  const project = (source: ResolvedActivatedFunnel) => buildPublicConfig(source, effectiveDesign, answerMapVersions,
    vehicle?.snapshot ?? null, page, marker, stored => {
      config = stored;
      if (source === resolved) {
        dynamicPage = decideEngine({ config: stored.header ? { ...stored, header: undefined } : stored,
          themeDyn: page.themeDyn, framePacks: page.framePacks, marker }) === "dyn";
        if (!dynamicPage) return;
        themeLooks = looks.saved || looks.funnel ? mergeThemeLooks(looks.saved, looks.funnel) : undefined;
        // S2-B2: lift old fields at their own precedence before preparing the final drawing.
        drawn = sectionsWithOldLooks(resolved, looks);
        if (stored.header && drawn.header) {
          const header = sectionsWithOldLooks({ sections: drawn.header }, looks).sections;
          if (header !== drawn.header) drawn = { ...drawn, header };
        }
        if (drawn !== resolved) return;
      }
      const changed: LeadgenComponentNode[][] = [];
      markup = [...source.sections, ...(source.popups ?? [])].map(({ section }, i) => {
        const original = parseSectionComponents(section.content_json);
        const nodes = markupNodes(original, themeLooks);
        if (nodes === original) return { nodes };
        changed[i] = nodes;
        return { nodes, answers: projectSectionComponents(nodes) };
      });
      return changed.length ? changed : undefined;
    });
  const initial = project(resolved);
  const hydrationConfig = drawn === resolved ? initial : project(drawn);
  // Read the progress labels first, then invert frame choices on the funnel layer, below variant overrides.
  // A style selected by a look never changes the frame packs chosen above.
  const storedFrame = resolved.funnel.frame_config_json;
  let shownFrame = dynamicPage ? frameConfigWithLooks(storedFrame, looks) as typeof storedFrame : storedFrame;
  if (composition && themeLooks) {
    // With no stored column the composition came from a saved template or the minimal themed frame.
    const frame = parseJsonRecordColumn(shownFrame)
      ?? (savedTemplateDefaults ? {} : parseJsonRecordColumn(NARROW_DEFAULT_THEMED_FRAME_CONFIG_JSON));
    const view = markupRecord(frame, themeLooks, MAP_ROWS.filter(row => row.binding?.owner === "frame"));
    if (view !== frame) shownFrame = JSON.stringify(view);
  }
  // Order 211: a pinned look of the progress row needs the script that marks the row, also on a page with no pinned part.
  const rowPacks = dynamicPage ? stuckRowPacks(themeLooks) : [];
  if (shownFrame !== storedFrame) {
    composition = resolveFrameComposition({ ...frameSourceOf(resolved, savedTemplateDefaults), frame_config_json: shownFrame },
      design, themeRecord);
  }
  const sections = [...drawn.sections, ...(drawn.popups ?? [])];
  const pictureEnabled = dynamicPage;
  const sectionsHtml = renderVariantSectionsHtml(
    sections,
    effectiveDesign,
    composition === null ? null : composition.frame,
    composition === null ? undefined : composition.effectiveTokens.theme_controls,
    vehicle,
    pictureEnabled ? resolved.site_branding ?? null : undefined,
    markup,
    dynamicPage,
  );
  const header = drawn.header?.[0]?.section;
  let headerNodes: LeadgenComponentNode[] = [];
  let headerSlots: RenderQuoteFrameInput["headerSlots"];
  if (dynamicPage && composition?.frame.header.enabled && header && config.header) {
    const nodes = parseSectionComponents(header.content_json);
    const partId = sectionDynPartId(nodes);
    const ctx: LeadgenSectionRenderCtx = {
      headline_text: header.headline_text,
      subheadline_text: header.subheadline_text ?? null,
      design_overrides: parseSectionDesignOverrides(header.design_overrides_json),
      theme_controls: composition.effectiveTokens.theme_controls,
      picture_branding: resolved.site_branding ?? null,
    };
    const answerKeyClaims = collectAnswerKeyClaims(nodes);
    const parts = nodes.map(node => renderComponent(node, effectiveDesign as FunnelDesign, 1, {
      ctx, suppressContinue: false, deferContinue: false, continueSeen: false, deferredContinue: undefined,
      errorBoundFields: new Set(), answerKeyClaims,
    }, partId));
    headerSlots = renderHeaderSlots(parts, config.header.slots);
    if (Object.keys(headerSlots).length) headerNodes = nodes;
  }

  // (b) the client render config, baked in-request
  // (the frame path bakes the EFFECTIVE design tokens — the ones this page
  // renders with, 09 §9.2). `<` → < (the injectAssignment pattern) so an
  // authored value can never forge </script> out of the JSON block.
  const configJson = JSON.stringify(hydrationConfig).replace(/</g, "\\u003c");
  const connectors = config.dyn?.quote?.connectors;
  const fbOwned = typeof connectors === "object" && connectors !== null && "fb_owned" in connectors && connectors.fb_owned === true;

  // The full body inside #lg-funnel-root: legacy = the pinned 1:1 mirror of
  // the historical inline construction; frame = the 13 §13.1 composed page
  // (regions + engine hooks + the sections UNTOUCHED inside the section slot).
  const rootHtml =
    composition === null
      ? renderLegacyShell({
          designId,
          funnelId,
          funnelVariantId,
          quoteId,
          contentVersion,
          sectionsHtml,
          bannersMountHtml: LG_BANNERS_MOUNT_HTML,
        })
      : renderQuoteFrame({
          effectiveTokens: composition.effectiveTokens,
          frame: composition.frame,
          siteBranding: resolved.site_branding ?? null,
          sectionsHtml,
          bannersMountHtml: LG_BANNERS_MOUNT_HTML,
          // 11 §11.1: progress totals = the Funnel Variant's section order.
          sectionCount: (resolved.own_sections ?? resolved.sections).length,
          headerSlots,
          headerScreen: headerScreenFor(config),
          visitorPage: true,
          ...savedVisitFor(config),
          progressCounter: (config.dyn?.quote?.progress as import("./dynamic/l6/progress-types").ProgressSettings | undefined)?.counter,
          root: { funnelId, funnelVariantId, quoteId, contentVersion },
        });

  return withOnDemandFonts((
    "<!doctype html>" +
    '<html lang="en" data-pt="quote">' +
    "<head>" +
    '<meta charset="utf-8">' +
    // Shared by the variant's visitors. The browser supplies its own landing
    // URL and the runtime validates the parsed attempt when it hydrates.
    `<script>{const vid=${jsStringLiteral(funnelVariantId)};` +
    'window.__LG_ATTEMPT_P__={vid,p:(async()=>{try{' +
    'const res=await fetch("/lg/attempt?vid="+encodeURIComponent(vid)+"&u="+encodeURIComponent(location.href),' +
    '{method:"GET",headers:{accept:"application/json"},credentials:"same-origin",cache:"no-store"});' +
    'return res.ok?await res.json():null}catch{return null}})()}}</script>' +
    (dynamicPage
      ? dynamicRuntimeTags(config, themeRecord, composition?.effectiveTokens.roles ?? resolveTokens(design).roles,
        rowPacks.length && composition?.frame.progress?.sticky === true ? [...framePacks, ...rowPacks] : framePacks,
        dynFrameCss(composition?.frame, design.breakpoints, effectiveDesign, hasStoredLooks(looks), hasPhoneInsetLooks(looks)) + stuckLayoutResetCss(design.breakpoints), funnelDyn, effectiveDesign,
        { ...looks, frame: composition?.frame, parts: headerNodes.concat(markup?.flatMap(screen => screen.nodes) ?? []) }, markup, marker) :
      `<link rel="preload" as="script" href="/lg/runtime/${LEADGEN_TEMPLATE_VERSION}.js">` +
      // A request routed to the older Worker can race the gateway's runtime cache fill.
      `<script src="/lg/runtime/${LEADGEN_TEMPLATE_VERSION}.js" defer onerror="this.onerror=null;` +
      `setTimeout(()=>{const retry=document.createElement('script');retry.src=this.src;document.head.appendChild(retry)},400)"></script>`) +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    Array.from(firstScreenFamilies, family => fontPreloadsByFamily.get(family) ?? "").join("") +
    // X06 (owner Q4): funnels are ad landing pages — kept out of Google, and
    // the tab shows the site's public name, never the internal funnel name.
    ROBOTS_TAG +
    `<title>${escapeHtml(funnelTabTitle(resolved, siteHostname))}</title>` +
    // X14 v2: the site's tab icon, phone icon and browser color, and its
    // uploaded logo as the share picture (funnels have none of their own).
    siteIconHeadTags({
      faviconUrl: resolved.site_branding?.favicon_url ?? null,
      brandColor: resolved.site_branding?.brand_color ?? DEFAULT_BRAND_COLOR,
    }) +
    funnelOgLogoTag(siteHostname, resolved.site_branding?.logo_url ?? null) +
    // §28 GA4: the site's measurement id is baked into this per-site-cached shell
    // (absent id ⇒ nothing). Non-destructive: it never resets an existing dataLayer.
    ga4HeadSnippet(resolved.ga4_measurement_id, resolved.ga4_measurement_id ? personalLinkParameters(config, resolved) : []) +
    (metaPixel !== null && !fbOwned ? metaPixelShellScript(metaPixel) : "") +
    (botCheck !== null ? botCheckShellScript(botCheck.siteKey) : "") +
    `<style>${dynamicPage ? touchSafeAnswerHover(chromeCss, scope) : chromeCss}${tabletColumnsCss(rootHtml)}</style>` +
    MAPS_KEY_SENTINEL +
    "</head>" +
    ((composition !== null && followTheme(composition.effectiveTokens)) || dynamicPage
      ? `<body style="margin:0;background-color:${escapeHtml(effectiveDesign.page.backgroundColor)}">`
      : "<body>") +
    (dynamicPage ? openingLander(resolved.variant) : "") +
    rootHtml +
    // (b) the inline config the engine parses FIRST (03 §3.5 init).
    `<script type="application/json" id="lg-config">${configJson}</script>` +
    // Per-request §16.3 assignment dims are spliced here (injectAssignment)
    // BEFORE any script runs so window.__LG_ASSIGNMENT__ is set when the
    // engine initializes.
    ASSIGN_SENTINEL +
    `<script>${LEADGEN_PREHYDRATE_JS}</script>` +
    `<script>${LEADGEN_OFFER_TAP_JS}</script>` +
    // F11: the small redirect script ("After the offer is shown" rules) —
    // OUTSIDE the visitor bundle and outside #lg-funnel-root, inert on every
    // results page the auction did not turn into a redirect screen
    // (redirect/page-script.ts). Static: nothing interpolated.
    `<script>${REDIRECT_PAGE_SCRIPT}</script>` +
    VITALS_BEACON +
    "</body></html>"
  ), onDemandFonts(effectiveDesign, [themeRecord, savedTemplateDefaults,
    resolved.header && !config.header ? { ...resolved, header: undefined } : resolved]));
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

function readFunnelVisitor(c: PublicContext) {
  // §16.2 sticky assignment: read the ko_sid session cookie (generate + set it
  // when absent, same semantics as the listicle runtime) and thread it into the
  // resolver, which runs the deterministic edge hash BEFORE the cache key is
  // built — so a running test decides WHICH variant's cached shell to serve.
  const cookieHeader = c.req.header("Cookie") ?? null;
  let sid = readCookie(cookieHeader, "ko_sid");
  const sidWasAbsent = sid === "";
  if (sidWasAbsent) sid = genSessionId();

  // P4a (D-2) / LeadGen Rework §4.3-3a entry-routing attributes: CF geo state +
  // UA device + M10 os (the SAME deriveOs bucket + the SAME User-Agent header
  // /lg/attempt + /lg/ck derive it from — shell-serve parity so an os-
  // conditioned entry rule selects the funnel identically whether the FIRST
  // request is this shell or a later /lg/attempt) + landing-URL UTM (the
  // request URL carries the ad params) + the server UTC clock. When an
  // entry-plane routing rule matches these, the resolver serves its target
  // funnel (routing ≻ A/B) — and since variantId feeds the cache key below,
  // each routed target caches its OWN shell (no poisoning).
  const geo = geoFromCf(readCfSignals(c.req.raw));
  const userAgent = c.req.header("User-Agent");
  const ua = parseClientUa(userAgent);
  const now = new Date();
  const entryCtx: EntryKnownContext = {
    hour: now.getUTCHours(),
    weekday: now.getUTCDay(),
    os: deriveOs(userAgent),
    ...(geo.state !== "" ? { state: geo.state } : {}),
    ...(ua.device !== "" ? { device: ua.device } : {}),
    ...parseUtmFromLandingUrl(c.req.url),
  };

  return { sid, sidWasAbsent, entryCtx };
}

export async function loadFunnelShellInputs(env: Env, resolved: ResolvedActivatedFunnel) {
  const { sections: routeSections, pages: routePages, version: routeVersion } = await routeCandidateSections(env, resolved);
  const [answerMapVersions, themeRecord, clickEvents] = await Promise.all([
    loadAnswerMapVersions(env.DB, [...resolved.sections, ...routeSections]),
    resolveThemeRecordFor(env, frameSourceOf(resolved)),
    funnelOfferClickEventOn(env.DB, resolved.variant.auction_id),
  ]);
  return { answerMapVersions, themeRecord, clickEvents, ...(routeVersion && { routeSections, routePages, routeVersion }) };
}

// GET /lg (root activation) + GET /lg/:quote_slug — the cacheable funnel shell.
export async function serveFunnelShell(
  c: PublicContext,
  quoteSlug: string | null,
  prepared?: PreparedFunnelBundle | null,
): Promise<Response> {
  const siteContext = c.get("siteContext");
  const variantKey = c.req.header("x-cms-variant");
  // A null bundle means the selected variant is no longer served at this slug.
  const edgeFunnel = prepared === undefined && variantKey?.startsWith("lg:")
    ? await resolveActivatedFunnelByVariant(c.env, siteContext.siteId, variantKey.slice(3), { quoteSlug, includeRoutingRules: true }).catch(() => null)
    : prepared?.resolved ?? null;
  const visitor = edgeFunnel === null ? readFunnelVisitor(c) : null;
  const resolved = visitor === null ? edgeFunnel : await resolveActivatedFunnel(c.env, {
    site_id: siteContext.siteId,
    quote_slug: quoteSlug,
    session_id: visitor.sid,
    entry_ctx: visitor.entryCtx,
  });
  // Disabled / missing activation → 404 (the reserved /lg head never falls
  // through to publicRouter's /:slug catch-all — §17.2 / §4.3).
  if (resolved === null) return c.json({ error: "Not Found" }, 404);

  const design = getFunnelDesign(resolved.variant.funnel_design_id);
  const funnelId = resolved.funnel.public_id;
  const variantId = resolved.variant.public_id; // the ASSIGNED variant (§16.2)
  const contentVersion = resolved.variant.content_version;
  const slug = resolved.site_quote.slug;
  // v2.4 03 §3.2 ab_rev axis: the running test's revision (0 when none). The
  // shell now BAKES the #lg-config test dims, and a start/stop/re-bump flips
  // them WITHOUT a content_version move — without this axis the stale baked
  // dims would serve until TTL (the exact class the leadgenConfigKey comment
  // documents).
  const abRev = resolved.assignment.funnel_ab_test_revision;
  // §28: the activation's updated_at bumps on any enable/disable/slug/settings
  // (incl. the baked-in GA4 id) edit → a fresh key + ETag, so a settings-only
  // GA4 change never serves a stale shell (no content_version move on that path).
  const activationVersion = resolved.site_quote.updated_at;

  // §28 cache correctness: key by the ASSIGNED variant (never the control
  // unconditionally) so a running 2-variant test serves two DISTINCT cached
  // shells — one per assigned variant.
  // The page also holds the funnels an answer rule can lead to: their versions count too.
  const routeVersion = prepared ? prepared.shell.routeVersion ?? "" : (await routeCandidateSections(c.env, resolved)).version;
  const key = leadgenShellKey(siteContext.siteId, slug, funnelId, variantId, contentVersion, abRev, activationVersion) +
    (routeVersion && `:${sha256Hex(routeVersion)}`);
  const etag = await leadgenShellEtag(siteContext.siteId, slug, funnelId, variantId, contentVersion, abRev, activationVersion, routeVersion);

  // A freshly-minted ko_sid rides the RESPONSE (never the cached body) so the
  // assignment is sticky across this session's requests (§16.2).
  const withSession = (headers: Headers): Headers => {
    if (visitor?.sidWasAbsent) headers.append("Set-Cookie", sessionCookie("ko_sid", visitor.sid));
    return headers;
  };

  if (visitor !== null) {
    // The gateway handles both redirects and conditional requests for an edge-selected shell.
    // On a direct visit the sticky redirect takes precedence over If-None-Match (§4.3-9).
    const redirectTo = await resolveEntryRedirect(c.env.DB, resolved.quote, visitor.entryCtx, visitor.sid, resolved.routing_rules);
    if (redirectTo !== null) {
      const rh = new Headers();
      rh.set("Location", redirectTo);
      rh.set("Cache-Control", "no-store");
      rh.set(NOSNIFF_HEADER, NOSNIFF_VALUE);
      return new Response(null, { status: 302, headers: withSession(rh) });
    }

    const ifNoneMatch = c.req.header("If-None-Match") ?? null;
    if (matchesIfNoneMatch(ifNoneMatch, etag)) {
      return new Response(null, { status: 304, headers: withSession(publicHtmlCacheHeaders({ etag })) });
    }
  }

  let pristine: string;
  let vehicleDegraded = false;
  const waitUntil = cacheExecutionCtx(c);
  const cached = prepared ? null : await getCachedHtml(c.env, key, waitUntil);
  if (cached !== null) {
    pristine = cached.body;
  } else {
    const savedTemplateDefaults = resolved.saved_template_defaults ?? null;
    const { answerMapVersions, themeRecord, clickEvents, routeSections, routePages } =
      prepared?.shell ?? await loadFunnelShellInputs(c.env, resolved);
    const page = routeSections === undefined ? resolved
      : { ...resolved, own_sections: resolved.sections, route_pages: routePages, sections: [...resolved.sections, ...routeSections] };
    const pageNodes = page.sections.flatMap((rs) =>
      parseSectionComponents(typeof rs.section.content_json === "string" ? rs.section.content_json : ""),
    );
    // The global vehicle catalogue and its media can publish independently of
    // this site's snapshot. Resolve them at render time as before.
    const vehicle = await loadVehicleRenderData(c.env, pageNodes).catch(() => null);
    const metaPixel: LeadgenMetaPixelShell = {
      funnel_pixel_id: funnelMetaPixelId(resolved),
      click_events: clickEvents,
      fields: {},
      variant_id: resolved.variant.public_id,
    };
    if (metaPixel.funnel_pixel_id !== null || metaPixel.click_events) metaPixel.fields = metaMatchFieldMap(page);
    // F18 Vehicle database — cold path only, like every read above: the live
    // vehicle list for this funnel's "Vehicle database" questions. ONE call for
    // all its Sections; it returns null and reads NOTHING when no Section has a
    // vehicle question, so every other funnel pays nothing. Fail-open: any read
    // failure renders the typed-answer box (the page never breaks, P7).
    // Deliberately NOT part of the shell key / ETag (technical decision, F18):
    // keying on the snapshot would need an R2 read on every funnel request; the
    // 5-minute shell TTL picks up a new snapshot, and the old snapshot's files
    // stay readable for 30+ days, so a cached page never points at a missing
    // lookup.
    // A funnel WITH vehicle questions rendered WITHOUT the list (a failed or
    // missing read) is degraded: its Make / Year / Model are text boxes. It is
    // served, never cached (KV, edge or browser), so the next request retries.
    vehicleDegraded = vehicle === null && hasVehicleQuestions(pageNodes);
    const botKey = botCheckSiteKey(c.env, resolved.funnel);
    pristine = renderFunnelShell(page, design, answerMapVersions, themeRecord, savedTemplateDefaults, metaPixel, siteContext.hostname, vehicle, botKey === null ? null : { siteKey: botKey });
    const ttl = parseNumber(c.env.HTML_CACHE_TTL_SECONDS, DEFAULT_TTL_SECONDS);
    // Write-through stores the PRISTINE shell (visitor-invariant: no Maps key,
    // no per-session assignment dims — only the sentinels).
    if (!prepared && !vehicleDegraded) await putCachedHtml(c.env, key, pristine, { expirationTtl: ttl, etag }, waitUntil);
  }

  // Both paths splice the site's Maps key after the KV read. An edge-selected
  // shell retains the assignment sentinel for the gateway.
  let body = injectMapsKey(pristine, resolved, c.env);
  if (visitor !== null) {
    body = injectAssignment(body, resolved.assignment, toFunnelVariantId(resolved.variant.public_id));
  }
  const headers = withSession(publicHtmlCacheHeaders({ etag }));
  if (vehicleDegraded) {
    // F18: never let a browser or the CDN keep the degraded (text-box) page.
    const h = new Headers(headers);
    h.set("Cache-Control", "no-store");
    h.delete("ETag");
    return new Response(body, { status: 200, headers: h });
  }
  return new Response(body, { status: 200, headers });
}

// GET /lg/config/:funnel_variant_id — the cacheable public client config
// (Stage-A buildPublicConfig; server-only fields stripped, §30.4). 404 for a
// variant not under an enabled activation on this host (never leak a config).
export async function serveLeadgenConfig(c: PublicContext): Promise<Response> {
  const siteContext = c.get("siteContext");
  const variantId = c.req.param("funnel_variant_id") ?? "";
  const resolved = await resolveActivatedFunnelByVariant(c.env, siteContext.siteId, variantId);
  if (resolved === null) return c.json({ error: "Not Found" }, 404);

  const design = getFunnelDesign(resolved.variant.funnel_design_id);
  const funnelId = resolved.funnel.public_id;
  const funnelVariantId = resolved.variant.public_id;
  const contentVersion = resolved.variant.content_version;
  // §16.2 ab_rev axis: the running test's revision (0 on the single_control path).
  // The resolver already detected the running test and surfaced its revision on the
  // assignment dims, so keying by it guarantees the cache identity changes exactly
  // when the baked §16.3 dims do — a start/stop/re-bump mints a fresh key/ETag and
  // never serves the stale pre-transition config body.
  const abRev = resolved.assignment.funnel_ab_test_revision;
  // §28: activation updated_at → a fresh key/ETag on any settings edit (the GA4
  // id lives in settings_overrides_json and does not move content_version).
  const activationVersion = resolved.site_quote.updated_at;

  // site_id + funnel_variant_id are part of the key + ETag material so one
  // funnel activated on two tenant sites can never share a cached config entry
  // (each site bakes in its OWN ga4_measurement_id from settings_overrides_json).
  const key = leadgenConfigKey(siteContext.siteId, funnelId, funnelVariantId, contentVersion, abRev, activationVersion);
  const etag = await leadgenConfigEtag(siteContext.siteId, funnelId, funnelVariantId, contentVersion, abRev, activationVersion);

  const ifNoneMatch = c.req.header("If-None-Match") ?? null;
  if (matchesIfNoneMatch(ifNoneMatch, etag)) {
    return new Response(null, { status: 304, headers: leadgenConfigCacheHeaders(etag) });
  }

  let body: string;
  const waitUntil = cacheExecutionCtx(c);
  const cached = await getCachedHtml(c.env, key, waitUntil);
  if (cached !== null) {
    body = cached.body;
  } else {
    // R6 (v2.4 03 §3.8): per-section answer_mapping_version markers, read at
    // resolve time on the COLD path (the cached body already bakes them).
    const answerMapVersions = await loadAnswerMapVersions(c.env.DB, resolved.sections);
    // v3.1 §10.1/§12: the theme_id KV read — cold path only, mirrors the
    // shell's own placement exactly (resolveThemeRecordFor's doc comment).
    const themeRecord = await resolveThemeRecordFor(c.env, frameSourceOf(resolved));
    // Rework M5 (§5, mini-round): cold-path only, mirrors the shell's own
    // placement (serveFunnelShell's call site) and the same content_version
    // cache-busting coverage documented there.
    const savedTemplateDefaults = await resolveSavedFrameTemplateDefaultsFor(c.env.DB, resolved);
    // v2.5 §13.3: the config route carries the SAME design tokens the shell
    // bakes — the EFFECTIVE design on the frame path, the base design on the
    // legacy path (one resolver, no drift).
    const composition = resolveFrameComposition(frameSourceOf(resolved, savedTemplateDefaults), design, themeRecord);
    const effectiveDesign = composition === null ? design : composition.effectiveTokens.design;
    // buildPublicConfig is the RED-LINE strip point: it copies only whitelisted
    // public fields, so no provider endpoint / token ref / bid strategy / raw
    // schema / signed token / attempt id can appear (proven in
    // leadgen-config-dto.test.ts; re-proven over HTTP in the runtime test).
    const framePacks = registeredFrameProgressStyle(composition?.frame.progress?.style)?.packs ?? [];
    body = JSON.stringify(buildPublicConfig(resolved, effectiveDesign, answerMapVersions, undefined,
      { themeDyn: themeRecord?.dyn, framePacks: framePacks.length, headerEnabled: !!composition?.frame.header.enabled },
      readEngineMarker(resolved.funnel.theme_json)));
    const ttl = parseNumber(c.env.HTML_CACHE_TTL_SECONDS, DEFAULT_TTL_SECONDS);
    await putCachedHtml(c.env, key, body, { expirationTtl: ttl, etag }, waitUntil);
  }
  return new Response(body, { status: 200, headers: leadgenConfigCacheHeaders(etag) });
}

// §10/S5.1: serveLeadgenAttempt (the OLD /lg/attempt V1 handler) deleted —
// confirmed 0 references anywhere (P5 orphan-scan tier-1 GATING; not
// registered on any route). serveLeadgenAttemptV2 (runtime-routes.ts) is the
// LIVE handler actually mounted at leadgenPublicRouter.get("/lg/attempt", …)
// and carries its own mintFunnelAttempt call + full test coverage
// (leadgen-attempt.test.ts, leadgen-auction-runtime.test.ts, leadgen-gates.test.ts).
