// LeadGen §8.3 / §4.3 — the PUBLIC `/lg/*` runtime router (Phase 7 Stage C).
// Mounted from index.ts next to analyticsRouter (BEFORE the ADMIN_HOST safety
// net + publicRouter's `/:slug` catch-all), so the reserved `/lg` head never
// collides with the public content router — exactly how analyticsRouter mounts
// ahead of publicRouter.
//
// Site-specific handlers serve TENANT hosts only: publicSiteContextMiddleware resolves host→site
// and 404s the ADMIN_HOST (its resolveSiteContextFromRequest short-circuits the
// admin host to null), so mounting ahead of the admin-host net is safe — an
// admin-host /lg request gets the middleware's safe 404, never a shell.
//
// The middleware is scoped to `/lg` + `/lg/*` (NOT `*`): mounted at "/", this
// router must run its host→site resolution ONLY for /lg requests and otherwise
// fall through cleanly to the next app (the admin-host net, then publicRouter).
//
// Reserved head: /lg/attempt + /lg/config (P7), /lg/auction (P10), /lg/track +
// /lg/lc (P11 Stage B), and now /lg/pb/:provider + /lg/px/:token (P13 Stage B)
// are all registered BEFORE the single-segment /lg/:quote_slug param route so
// the slug catch never swallows them. /lg/pb + /lg/auction run the §30.4
// runtimeRequestGuard (blocklist → rate limit → bot) BEFORE any money write /
// provider fetch; a block returns the guard's typed status (no-store) and the
// auction/ingest never runs.

import { Hono } from "hono";
import type { Context, ExecutionContext as HonoExecutionContext } from "hono";
import { TrieRouter } from "hono/router/trie-router";
import { decodeBase64 } from "hono/utils/encode";
import type { Env } from "../../env";
import { isAdminHost } from "../../site/site-context";
import type { WaitUntilContext } from "../../wait-until-context";
import { cacheExecutionCtx } from "../html-pipeline";
import { publicSiteContextMiddleware, type PublicSiteVariables } from "../middleware";
import { loadFunnelAttemptInputs, loadPreparedFunnelBundle } from "./bundle";
import { LEADGEN_FONT_FILES } from "./designs/fonts.generated";
import { serveFunnelShell, serveLeadgenConfig, leadgenNoStoreHeaders } from "./serve";
import { serveLeadgenAuction } from "./serve-auction";
import { runtimeRequestGuard, type GuardOutcome } from "./runtime-guard";
import { ingestProviderPostback, ingestBrowserPixel } from "./postback";
import { leadgenTrackRouter } from "../../analytics/leadgen-track";
import { REDIRECT_MARK_CLEAR_COOKIE, resolveLeadgenClick, type LeadgenClickInput } from "./click";
import { sendClickoutMetaConversion, type ClickoutMetaOffer } from "../../leadgen/clickout-meta";
import { readFbpCookie } from "../../leadgen/meta-hash";
import { safeErrorName } from "../../safety/safe-error";
import {
  mintFunnelAttempt,
  verifyConfigTokenDetailed,
  computeAttemptBindingExtras,
  type ConfigTokenTuple,
} from "./attempt";
import { computeSectionOrderHash, parseSectionComponents } from "./config-dto";
import { readVehicleSource, vehicleSnapshotFieldOf } from "../../leadgen/vehicles/props";
import {
  resolveActivatedFunnelByVariant,
  parseUtmFromLandingUrl,
  loadQuoteRoutingRules,
  evaluateQuoteEntryRouting,
  evaluateQuoteCheckpointRouting,
  entryMatchImpliesFunnel,
  resolveFunnelEntryVariant,
  computeResumeSection,
  expandWithGridChildren,
  resolveEffectiveFrameOnly,
  resolveSavedFrameTemplateDefaultsFor,
  buildFrameCtaCtx,
  computeCtaVerdict,
  deriveOs,
  type EntryKnownContext,
  type ResolvedActivatedFunnel,
} from "./resolver";
import { genSessionId, readCookie, sessionCookie } from "../listicle/experiment-pick";
// Round-4 P3a (D-3 pages model): the SAME canonical geo/UA primitives
// runtime-context.ts's ONE builder + serve-auction.ts's rule-dims already
// read (04 §4.2 "bridged, not duplicated") — reused here, read-only, for the
// slot-rule/A-B plan resolution's entry-known state/device signals + the
// P2a ctx echo.
import { readCfSignals, geoFromCf, parseClientUa, computeTrafficQuality } from "../../analytics/listicle-quality";
import { buildLeadgenRuntimeContext } from "../../leadgen/runtime-context";
import { LEADGEN_PREVIOUS_TEMPLATE_VERSION, LEADGEN_TEMPLATE_VERSION } from "../../cache/cache-keys";
import { LEADGEN_RUNTIME_JS } from "./runtime/engine-bundle.generated";
import { LEADGEN_PREVIOUS_RUNTIME_JS } from "./runtime/engine-bundle-previous";
import { ensureDynamicRegistered } from "./dynamic";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "./dynamic/client/dyn-engine.generated";
import { LG_DYN_LEGACY_FILES } from "./dynamic/client/dyn-legacy.generated";
import { LG_DYN_PACKS } from "./dynamic/packs.generated";
import { dynPublicRoutes } from "./dynamic/registry";
import { withoutReturnWords } from "./dynamic/l10/shared/bank-return";
import type { LeadgenCapOffer } from "../../leadgen/caps";
import type { LeadgenParsedCarrier } from "./auction/parse";
import type { LeadgenEvent } from "../../analytics/leadgen-events";

type PublicContext = Context<{ Bindings: Env; Variables: PublicSiteVariables }>;

const leadgenPublicRouter = new Hono<{ Bindings: Env; Variables: PublicSiteVariables }>();

// Live funnels and Studio previews use the same font files on their own host.
// Their contents are build artifacts, so a cold font request needs no site lookup.
leadgenPublicRouter.on("GET", ["/lg/fonts/:file", "/lg/runtime/lgfonts/:file"], (c) => {
  const path = c.req.path.replace(/^\/lg\/fonts\//, "/lg/runtime/lgfonts/");
  const base64 = LEADGEN_FONT_FILES.get(path);
  if (base64 === undefined) {
    if (path === c.req.path) c.header("Cache-Control", "no-store");
    return c.notFound();
  }
  const headers = new Headers({
    "Content-Type": "font/woff2",
    "Cache-Control": "public, max-age=31536000, immutable",
  });
  // Studio also renders into sandboxed srcdoc frames with an opaque origin.
  if (isAdminHost(new URL(c.req.url).hostname, c.env)) headers.set("Access-Control-Allow-Origin", "*");
  return new Response(decodeBase64(base64), { headers });
});

// Only the gateway can supply these headers, after validating the active host
// snapshot. Otherwise resolve the tenant exactly as for every other /lg route.
leadgenPublicRouter.get("/lg/attempt", (c, next) => {
  const siteId = c.req.header("x-cms-site-id");
  if (siteId && c.req.header("x-cms-snap-built-at") && !isAdminHost(new URL(c.req.url).hostname, c.env)) {
    return serveLeadgenAttemptV2(c, siteId);
  }
  return publicSiteContextMiddleware(c, next);
}, c => serveLeadgenAttemptV2(c, c.get("siteContext").siteId));

// Hono binds each lane's named parameters on the original request. This mount
// owns tenant resolution so even an unknown site's response is no-store.
leadgenPublicRouter.mount("/lg/dyn", async (request, env: Env, ctx?: HonoExecutionContext) => {
  ensureDynamicRegistered();
  const api = new Hono<{ Bindings: Env; Variables: PublicSiteVariables }>({ router: new TrieRouter() });
  api.use("*", publicSiteContextMiddleware);
  for (const route of dynPublicRoutes()) {
    if (route.method === request.method) {
      api.on(route.method, "/lg/dyn/" + route.path.replace(/^\//, ""), route.handler);
    }
  }
  api.notFound(c => c.json({ error: "Not Found" }, 404));
  const result = await api.fetch(request, env, ctx);
  const response = new Response(result.body, result);
  response.headers.set("Cache-Control", "no-store");
  return response;
}, { replaceRequest: false });

leadgenPublicRouter.use("/lg", publicSiteContextMiddleware);
leadgenPublicRouter.use("/lg/*", publicSiteContextMiddleware);

// ---------------------------------------------------------------------------
// GET /lg/attempt — the v2 mint (fix-contract v2.4 04 §4.2 + 05 §5.3).
// ---------------------------------------------------------------------------

// m6: the landing URL is persisted INSIDE the signed token payload — cap it
// so an attacker-length `u` param can never bloat every subsequent signed
// token/auction body. Truncate at the last query-param boundary inside the
// cap when one exists (a clean param list beats a mid-value slice); hard
// slice otherwise.
const LANDING_URL_MAX_CHARS = 4096;

function capLandingUrl(url: string): string {
  if (url.length <= LANDING_URL_MAX_CHARS) return url;
  const cut = url.slice(0, LANDING_URL_MAX_CHARS);
  const queryStart = cut.indexOf("?");
  const lastAmp = cut.lastIndexOf("&");
  if (queryStart !== -1 && lastAmp > queryStart) return cut.slice(0, lastAmp);
  return cut;
}

// The funnel page's ORIGINAL URL: the `u` query param the client engine sends
// (GET /lg/attempt?vid=…&u=<encodeURIComponent(location.href)>), with the
// SAME-ORIGIN Referer header as the fallback when `u` is absent. Anything
// unparseable / cross-origin degrades to "" (no attempt context — the token
// still mints; traffic macros then resolve empty). What the bank's return adds
// (the payment's secret among it) never enters the token. Capped at 4096 chars (m6).
function resolveAttemptLandingUrl(c: PublicContext): string {
  const u = c.req.query("u") ?? "";
  if (u !== "") {
    try {
      return capLandingUrl(withoutReturnWords(new URL(u).toString()));
    } catch {
      /* fall through to the Referer fallback */
    }
  }
  const referer = c.req.header("Referer") ?? c.req.header("Referrer") ?? "";
  if (referer !== "") {
    try {
      const parsed = new URL(referer);
      const requestHost = new URL(c.req.url).host;
      if (parsed.host === requestHost) return capLandingUrl(withoutReturnWords(parsed.toString()));
    } catch {
      /* not a usable fallback */
    }
  }
  return "";
}

// v2 /lg/attempt: mints { funnel_attempt_id, signed_config_token } with the
// R9 v2 tuple (session_id + answer_mapping_hash + auction_config_version
// crypto-bound) and the 04 §4.2 attempt context (the traffic slice persisted
// as the landing URL inside the SIGNED payload — the token is the carrier, no
// new tables). Accepts `funnel_variant_id` (existing) and the client engine's
// short `vid` alias. no-store (§8.3 — session-specific, never cached).
//
// m2 (cookie-blocked visitors): the response ECHOES the `session_id` the
// tuple bound. When no ko_sid cookie rode the request (blocked/first hit),
// the route MINTS one, binds THAT, echoes it, and best-effort Set-Cookies it
// — the engine then posts exactly the bound value to /lg/auction, so the v2
// session binding verifies (200) instead of rejecting a client-minted id the
// server never bound (422).
async function serveLeadgenAttemptV2(c: PublicContext, siteId: string): Promise<Response> {
  const variantId = c.req.query("funnel_variant_id") ?? c.req.query("vid") ?? "";
  const inputs = await loadFunnelAttemptInputs(c.env, c.req.raw.headers, siteId, variantId, cacheExecutionCtx(c));
  if (inputs === null) {
    return new Response(JSON.stringify({ error: "Not Found" }), {
      status: 404,
      headers: leadgenNoStoreHeaders(),
    });
  }
  const { resolved, binding } = inputs;
  let sessionId = readCookie(c.req.header("Cookie") ?? null, "ko_sid");
  const sessionWasAbsent = sessionId === "";
  if (sessionWasAbsent) sessionId = genSessionId();
  const landingUrl = resolveAttemptLandingUrl(c);
  // Round-4 P3a: the entry-known signals a slot RULE/A-B may resolve on
  // (state/geo, device) + the P2a ctx echo — derived via the canonical
  // helpers, never a fresh regex (04 §4.2 "bridged, not duplicated"). UTM
  // comes from the SAME resolved landing URL the signed token persists (the
  // client's own page URL — ad-traffic query params land there).
  const now = Date.now();
  const entryCtx = requestEntryCtx(c, landingUrl, now);
  const attempt = await mintFunnelAttempt(c.env, resolved, now, {
    session_id: sessionId,
    landing_url: landingUrl,
    entry_ctx: entryCtx,
  }, binding);

  // LeadGen Rework §4.3-4/§4.3-9/§4.3-10: if THIS served variant's FUNNEL was
  // pre-selected by an ENTRY-plane quote rule, record the server-authoritative
  // routing OUTCOME keyed by the freshly-minted attempt id — the source of
  // truth the S2S value_multiplier graft + the /lg/auction completion-ownership
  // check read (never a client echo). routed_from_variant is NULL (entry pre-
  // dates any source variant); routed_to_variant is FILLED with the assigned
  // variant NOW (funnel entry, §4.3-10 — so the auction completion-ownership
  // check matches the served variant); routed_to_funnel is the served funnel's
  // public id (F-D, NOT NULL); feed_name rides the matched rule (M10/D3).
  // Best-effort: a failure never blocks the mint (the auction re-derives from
  // the signed binding regardless; only the attribution is skipped).
  //
  // OPEN CONCERN (documented, unchanged from P4a): this RE-EVALUATES the entry
  // rules over a FRESH entryCtx from THIS /lg/attempt request, independently of
  // resolveActivatedFunnel's EARLIER shell-time evaluation (a separate HTTP
  // request). geo/device/os/UTM are stable across the two near-simultaneous
  // requests; only an hour/weekday-conditioned rule straddling a clock boundary
  // could disagree — a narrow attribution-only edge (never the served content,
  // which the shell locked in). A shell→attempt rule-hash channel would close it.
  //
  // S6.2 fix round: entryMatchImpliesFunnel (not a raw `===`) — the winner may
  // now carry NO funnel action (redirect-only/feed-only, §4.3-9); such a
  // winner implies its funnel choice fell through to the quote's default
  // funnel (§4.3-7), so the outcome is recorded when the served funnel IS that
  // default, not only when the match names it directly (a raw `match.
  // target_funnel_id === resolved.funnel.id` would always be false for a null
  // target_funnel_id and silently drop this winner's feed_name/multiplier).
  try {
    const match = evaluateQuoteEntryRouting(resolved.routing_rules ?? [], entryCtx, {
      quote_public_id: resolved.quote.public_id,
      session_id: sessionId,
    });
    if (match !== null && entryMatchImpliesFunnel(match, resolved.funnel.id, resolved.quote.default_funnel_id)) {
      await recordRoutingOutcome(c.env.DB, {
        funnel_attempt_id: attempt.funnel_attempt_id,
        session_id: sessionId,
        from: null,
        to: resolved.variant.public_id,
        to_funnel: resolved.funnel.public_id,
        hash: match.hash,
        multiplier: match.value_multiplier,
        feed_name: match.feed_name,
        force_offer_id: match.force_offer_id,
        plane: "entry",
      });
    }
  } catch (err) {
    // Best-effort — never blocks the mint. Logged: a lost outcome silently
    // drops this attempt's traffic tag, FB multiplier and "Present only".
    console.log(
      JSON.stringify({
        event: "leadgen_routing_outcome_write_failed",
        plane: "entry",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }

  const headers = leadgenNoStoreHeaders();
  if (sessionWasAbsent) headers.append("Set-Cookie", sessionCookie("ko_sid", sessionId));
  return new Response(JSON.stringify({ ...attempt, session_id: sessionId }), {
    status: 200,
    headers,
  });
}

// ---------------------------------------------------------------------------
// POST /lg/ck — the P4a (D-2) mid-funnel routing evaluation endpoint.
// ---------------------------------------------------------------------------
//
// The engine POSTs here (no-store) when it completes a page the server flagged
// as a routing CHECKPOINT (attempt echo `checkpoint_pages`). The endpoint:
//   1. VALIDATES the incoming §19.1 signed binding FIRST (HMAC via attempt.ts
//      verifyConfigTokenDetailed, requireSigned — the money path). A mismatch
//      => 422 + traffic_quality_flag='tampered', ZERO effects (roast MAJOR-3).
//   2. Re-normalizes the posted answers server-side (drops any client `__` ctx
//      keys) and builds the entry attributes from the request + the VERIFIED
//      landing URL (never the raw request body).
//   3. Evaluates the ENTRY (bound) variant's CHECKPOINT-plane routing rules by
//      priority; ≤1 switch per attempt (an existing checkpoint outcome refuses).
//   4. On a match: re-resolves the target's plan, re-issues the signed binding
//      under the SAME attempt id, records the SERVER-authoritative outcome, and
//      responds with the outcome + re-issued binding + target plan + the prefix
//      -rule resume section (or "" => straight to auction).
// /lg/auction re-derives the variant from the re-issued token (server truth,
// never client echo); the S2S multiplier graft reads the recorded outcome.

// Build the request's ENTRY-KNOWN attributes: CF geo state + UA device + the
// VERIFIED landing-URL UTM + server UTC clock. The SAME primitives serve.ts /
// serve-auction already read (04 §4.2 "bridged, not duplicated").
function requestEntryCtx(c: PublicContext, landingUrl: string, now: number): EntryKnownContext {
  const geo = geoFromCf(readCfSignals(c.req.raw));
  const userAgent = c.req.header("User-Agent");
  const ua = parseClientUa(userAgent);
  const d = new Date(now);
  return {
    hour: d.getUTCHours(),
    weekday: d.getUTCDay(),
    // M10: os is server-derived from the User-Agent EXACTLY where state/device
    // derive, joining the entry-known routing universe (§4.3-3a).
    os: deriveOs(userAgent),
    ...(geo.state !== "" ? { state: geo.state } : {}),
    ...(ua.device !== "" ? { device: ua.device } : {}),
    ...parseUtmFromLandingUrl(landingUrl),
  };
}

// Server-side re-normalization of the posted answers into the field→value map
// the §21.4 evaluator reads. Accepts BOTH the auction wire shape ({value,
// answer_source}) and a bare scalar. Client `__`-prefixed synthetic keys are
// DROPPED — the server derives entry attributes itself; a client can never
// inject `__state`/`__device` etc. into rule evaluation (money-path guard).
// Review minor-5: the variant's known internal_field universe, server-side —
// reused, not reinvented. Same TWO primitives resolver.ts's fieldToPageIndex
// already builds its own internal_field map from (parseSectionComponents +
// expandWithGridChildren over each candidate section's content_json); a
// dedicated collectKnownFields exists too (content-schema.ts, ~2424) but it
// is a PRIVATE nested helper inside validateSectionContent's save-time gate,
// not exported, so it is not reusable here. R2 P1 §①: expandWithGridChildren
// (resolver.ts) adds the ONE extra level expandPublicComponents itself never
// walks — a QuestionGrid's own children each answer their OWN field (owner
// A.1 #1), so a checkpoint-plane routing rule on a grid child's field is now
// in this known-field set exactly like a top-level field (still no layout-
// container descent — checkpoint rules stay scoped to real answer fields,
// same as before this fix).
// F18: a Vehicle database Make question also records
// `${internal_field}_snapshot` (spec L4), so that one extra key is known here
// too. Deliberately ONLY that key: other sub-fields (Address, Name, sliders)
// keep today's checkpoint behaviour.
export function checkpointKnownFields(current: ResolvedActivatedFunnel): ReadonlySet<string> {
  const known = new Set<string>();
  for (const s of current.sections) {
    for (const node of parseSectionComponents(s.section.content_json ?? "")) {
      for (const comp of expandWithGridChildren(node)) {
        if (comp.internal_field !== undefined && comp.internal_field !== "") known.add(comp.internal_field);
        if (comp.internal_field !== undefined && comp.internal_field !== "") {
          const vehicle = readVehicleSource(String(comp.type), (comp as { props?: unknown }).props);
          if (vehicle !== null && vehicle.asks === "make") known.add(vehicleSnapshotFieldOf(comp.internal_field));
        }
      }
    }
  }
  return known;
}

// Review minor-5 (checkpoint answer injection): a posted key was previously
// kept verbatim whenever it didn't start with `__` — so a client could post
// e.g. `state` (an ENTRY-known attribute, not a section answer field at all)
// and have it silently override the server-derived CF geo in the merged
// evaluation context (evaluateCheckpointRouting's `{...entryFlatCtx(ctx),
// ...answers}` spread lets a later key win). `knownFields` restricts the
// posted answers to the variant's OWN internal_field universe — an
// entry-known name like `state`/`device`/`utm_source` is never a real
// section field, so it can never ride through as a spoofed "answer" again;
// a genuine, unknown/renamed field is dropped rather than trusted, which is
// the safe direction (it can only suppress a match, never fabricate one).
function normalizeCheckpointAnswers(raw: unknown, knownFields: ReadonlySet<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (raw === null || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (k.startsWith("__")) continue;
    if (!knownFields.has(k)) continue;
    if (v !== null && typeof v === "object" && "value" in (v as Record<string, unknown>)) {
      out[k] = (v as { value: unknown }).value;
    } else {
      out[k] = v;
    }
  }
  return out;
}

function checkpointJson(obj: unknown, status: number): Response {
  return new Response(JSON.stringify(obj), { status, headers: leadgenNoStoreHeaders() });
}

// The SERVER-recorded routing outcome (INSERT OR REPLACE — one row per attempt,
// the §4.3-5 PK guard). The auction (routed_to_variant completion check) + S2S
// (value_multiplier) read THIS. LeadGen Rework / F-D shape: routed_from_variant
// NULLable (NULL on the entry plane), routed_to_variant NULLable (the assigned
// variant, filled at funnel entry §4.3-10), routed_to_funnel NOT NULL (funnel
// public id), feed_name NULLable (M10/D3 stamp), force_offer_id NULLable (0061
// "Present only this offer" — /lg/auction narrows its participants to it).
async function recordRoutingOutcome(
  db: D1Database,
  row: {
    funnel_attempt_id: string;
    session_id: string;
    from: string | null;
    to: string | null;
    to_funnel: string;
    hash: string;
    multiplier: number | null;
    feed_name: string | null;
    force_offer_id: number | null;
    plane: "entry" | "checkpoint";
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT OR REPLACE INTO leadgen_routing_outcomes
         (funnel_attempt_id, session_id, routed_from_variant, routed_to_variant,
          routed_to_funnel, matched_rule_hash, value_multiplier, feed_name, force_offer_id, plane, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, unixepoch())`,
    )
    .bind(
      row.funnel_attempt_id,
      row.session_id,
      row.from,
      row.to,
      row.to_funnel,
      row.hash,
      row.multiplier,
      row.feed_name,
      row.force_offer_id,
      row.plane,
    )
    .run();
}

// Short wire keys (the P4a /lg/ck protocol is engine+server-internal;
// short keys keep the CLIENT engine leg inside its byte budget — esbuild does
// not mangle object keys, so long echoed key names would blow the bundle cap):
//   REQUEST  k=signed_config_token, f=funnel_attempt_id, v=funnel_variant_id,
//            s=session_id, a=answers
//   RESPONSE sw=switched, k=re-issued token, v=target funnel_variant_id,
//            so=section_order_hash, cv=content_version, ar=assignment_reason,
//            pp=target page plan, r=resume section_public_id ("" => auction)
interface CheckpointBody {
  k?: unknown;
  f?: unknown;
  v?: unknown;
  s?: unknown;
  a?: unknown;
}

async function serveLeadgenCheckpoint(c: PublicContext): Promise<Response> {
  const siteContext = c.get("siteContext");
  let body: CheckpointBody;
  try {
    body = (await c.req.json()) as CheckpointBody;
  } catch {
    return checkpointJson({ error: "bad request" }, 400);
  }
  const token = typeof body.k === "string" ? body.k : "";
  const faid = typeof body.f === "string" ? body.f : "";
  const currentVariantId = typeof body.v === "string" ? body.v : "";
  const sessionId = typeof body.s === "string" ? body.s : "";

  // Anti-leak reverse lookup of the CURRENT (entry/bound) variant on THIS site.
  const current = await resolveActivatedFunnelByVariant(c.env, siteContext.siteId, currentVariantId);
  if (current === null) return checkpointJson({ error: "Not Found" }, 404);

  // (1) §19.1 binding validation FIRST — recompute the EXACT tuple the current
  // variant minted + constant-time-verify (requireSigned). ANY mismatch =>
  // 422 tampered, ZERO effects (no rule evaluation, no writes, no re-issue).
  const extras = await computeAttemptBindingExtras(c.env, current);
  const expected: ConfigTokenTuple = {
    funnel_variant_id: current.variant.public_id,
    section_order_hash: computeSectionOrderHash(current),
    content_version: current.variant.content_version,
    funnel_attempt_id: faid,
    session_id: sessionId,
    answer_mapping_hash: extras.answer_mapping_hash,
    auction_config_version: extras.auction_config_version,
  };
  const verified = await verifyConfigTokenDetailed(c.env, token, expected, { requireSigned: true });
  if (!verified.ok) {
    return checkpointJson({ error: "tampered", traffic_quality_flag: "tampered" }, 422);
  }

  const db = c.env.DB;

  // (2) server-side answer re-normalization + request-derived entry attributes,
  // and the CURRENT frame's CTA verdict (re-evaluated at this page transition
  // against entry ctx UNION answers). Computed up-front so a CTA verdict still
  // updates on a blocked / non-matching checkpoint (CTA visibility and routing
  // are independent axes). `noSwitch` is the sticky/no-match response — it
  // carries the refreshed CTA verdict.
  const answers = normalizeCheckpointAnswers(body.a, checkpointKnownFields(current));
  const entryCtx = requestEntryCtx(c, verified.landing_url, Date.now());
  const ctaCtx = { ...buildFrameCtaCtx(entryCtx, 0), ...answers };
  // Rework M5 (mini-round): precedence variant.frame_template_id ?? funnel.
  // frame_template_id, via the shared resolver.ts helper.
  const currentSavedTemplateDefaults = await resolveSavedFrameTemplateDefaultsFor(c.env.DB, current);
  const currentFrame = resolveEffectiveFrameOnly({
    frame_config_json: current.funnel.frame_config_json,
    theme_json: current.funnel.theme_json,
    frame_overrides_json: current.variant.frame_overrides_json,
    saved_template_defaults: currentSavedTemplateDefaults,
  });
  const ccCurrent = currentFrame !== null ? computeCtaVerdict(currentFrame.cta_slots, ctaCtx) : [];
  const noSwitch = (): Response =>
    checkpointJson(ccCurrent.length > 0 ? { sw: false, cc: ccCurrent } : { sw: false }, 200);

  // (3a) §4.3-5 ONE-outcome-per-attempt PK guard + §4.3-6 sticky: once ANY
  // routing outcome exists for this attempt (entry OR checkpoint), no rule
  // re-evaluates — changing a shared/funnel answer after routing does NOT
  // re-route (the changed answer still records + flows to the payload/auction).
  // Dedicated try/catch (D1 safety): an unreadable outcomes table degrades to
  // "no prior" (fail-safe — it can only ever suppress a positive match, never
  // fabricate a switch). A refreshed CTA verdict still rides the sticky response.
  // One exception (X93): an ANSWER's outcome is decided anew when the visitor
  // goes back and answers differently, but only for the variant they are in now.
  let prior: { plane: string; routed_from_variant: string | null; routed_to_variant: string | null; created_at: number } | null;
  try {
    prior = await db
      .prepare("SELECT plane, routed_from_variant, routed_to_variant, created_at FROM leadgen_routing_outcomes WHERE funnel_attempt_id = ? LIMIT 1")
      .bind(faid)
      .first<NonNullable<typeof prior>>();
  } catch {
    prior = null;
  }
  if (prior !== null) {
    if (prior.plane !== "checkpoint" || prior.routed_from_variant === null ||
        prior.routed_to_variant !== current.variant.public_id) return noSwitch();
    // After the lead is sent nothing moves.
    try {
      const sent = await db
        .prepare("SELECT 1 AS n FROM leadgen_auction_result_log WHERE created_at >= ? AND session_id = ? AND funnel_attempt_id = ? LIMIT 1")
        .bind(prior.created_at, sessionId, faid)
        .first<{ n: number }>();
      if (sent !== null) return noSwitch();
    } catch {
      return noSwitch();
    }
  }

  // (3b) evaluate the QUOTE's CHECKPOINT-plane routing rules (shared-page or
  // in-funnel, §4.3-3b/c) over entry ctx UNION the re-normalized answers.
  const match = evaluateQuoteCheckpointRouting(
    await loadQuoteRoutingRules(db, current.quote.id),
    entryCtx,
    answers,
    { quote_public_id: current.quote.public_id, session_id: sessionId },
  );
  // S6.2: QuoteRoutingMatch.target_funnel_id widened to `number | null` (the
  // ENTRY evaluator now returns action-only winners too) — but
  // evaluateQuoteCheckpointRouting's OWN filter is UNCHANGED (still requires
  // target_funnel_id !== null to be a checkpoint-plane candidate at all), so
  // this narrow is a pure type-safety statement, never reachable at runtime.
  // The checkpoint-plane analogue (a feed/redirect-only winner pre-empting a
  // lower-priority funnel-carrying checkpoint rule) is a real, structurally
  // identical latent gap but is OUT OF SCOPE for this fix round — see the
  // S6.2 follow-up report's open concern (no defined "matched, no switch, but
  // still record" outcome shape for /lg/ck today).
  const targetFunnelId = match?.target_funnel_id ?? null;
  if (targetFunnelId === null && prior === null) return noSwitch();

  // §4.3-8: resolve the target FUNNEL's entry variant (A/B applies at funnel
  // entry), then its full bundle (shared page + variant pages). Same-quote
  // guard: a quote rule may only route within its own quote's funnels. A changed
  // answer that no rule names brings the visitor's first variant back.
  if (prior !== null && targetFunnelId === current.funnel.id) return noSwitch();
  const targetVariantId = targetFunnelId === null
    ? prior!.routed_from_variant
    : (await resolveFunnelEntryVariant(db, targetFunnelId, sessionId))?.public_id ?? null;
  if (targetVariantId === null) return noSwitch();
  const target = await resolveActivatedFunnelByVariant(c.env, siteContext.siteId, targetVariantId);
  if (target === null || target.quote.id !== current.quote.id) return noSwitch();

  // (4) re-issue the binding for the target under the SAME attempt id.
  const now = Date.now();
  const reissued = await mintFunnelAttempt(c.env, target, now, {
    session_id: sessionId,
    landing_url: verified.landing_url,
    entry_ctx: entryCtx,
    funnel_attempt_id: faid,
  });
  // §4.3-8 resume: the target plan's first page with an unanswered visible
  // required field (else its last page). The shared page's required fields are
  // already answered, so resume lands inside the target funnel — never re-asking
  // the shared page.
  const resume = computeResumeSection(reissued.page_plan ?? [], target.pages ?? [], answers, current.pages ?? []);

  // The recorded outcome IS the §4.3-5 PK guard + the S2S multiplier + the
  // auction completion-ownership source of truth — a WRITE failure must refuse
  // the switch (fail CLOSED): reporting sw:true without a durable row would let
  // a retried checkpoint switch AGAIN and would drop the attribution.
  // routed_from_variant = the origin variant; routed_to_variant = the target's
  // assigned variant (§4.3-10); routed_to_funnel = the target funnel public id
  // (F-D); feed_name rides the matched rule (M10/D3).
  try {
    // Back in the first funnel without a rule = an unrouted visit: no outcome.
    if (match === null || targetFunnelId === null) {
      await db.prepare("DELETE FROM leadgen_routing_outcomes WHERE funnel_attempt_id = ?").bind(faid).run();
    } else await recordRoutingOutcome(db, {
      funnel_attempt_id: faid,
      session_id: sessionId,
      from: prior?.routed_from_variant ?? current.variant.public_id,
      to: target.variant.public_id,
      to_funnel: target.funnel.public_id,
      hash: match.hash,
      multiplier: match.value_multiplier,
      feed_name: match.feed_name,
      force_offer_id: match.force_offer_id,
      plane: "checkpoint",
    });
  } catch {
    return noSwitch();
  }

  // The TARGET's own CTA verdict — a DIFFERENT frame than the origin's (the
  // whole point of routing to another funnel name/variant), re-evaluated
  // against the SAME entry ctx UNION answers (reissued.cc from mintFunnelAttempt
  // above lacks the answers half, so it is not reused here).
  const targetSavedTemplateDefaults = await resolveSavedFrameTemplateDefaultsFor(c.env.DB, target);
  const targetFrame = resolveEffectiveFrameOnly({
    frame_config_json: target.funnel.frame_config_json,
    theme_json: target.funnel.theme_json,
    frame_overrides_json: target.variant.frame_overrides_json,
    saved_template_defaults: targetSavedTemplateDefaults,
  });
  const ccTarget = targetFrame !== null ? computeCtaVerdict(targetFrame.cta_slots, ctaCtx) : [];

  return checkpointJson(
    {
      sw: true,
      k: reissued.signed_config_token,
      v: target.variant.public_id,
      so: computeSectionOrderHash(target),
      cv: target.variant.content_version,
      ar: match === null || targetFunnelId === null ? target.assignment.assignment_reason : `routing_rule:${match.hash}`,
      pp: reissued.page_plan ?? [],
      r: resume,
      ...(ccTarget.length > 0 ? { cc: ccTarget } : {}),
    },
    200,
  );
}

// ---------------------------------------------------------------------------
// /lg/lc — the P11 governed click resolver route (§19 step 16 / §4.3 no-store).
// ---------------------------------------------------------------------------

// Hono's c.executionCtx GETTER throws where no ExecutionContext exists (unit-
// test harnesses); the resolver's Firehose emit rides waitUntil, so the context
// is captured once behind a no-op fallback (the listicles/leadgen idiom).
function safeExecutionCtx(c: { executionCtx: WaitUntilContext }): WaitUntilContext {
  try {
    return c.executionCtx;
  } catch {
    return {
      waitUntil(): void {
        /* no-op outside workerd */
      },
    };
  }
}

// Dedicated JSON parse (D1 JSON-parse safety) — a corrupt blob degrades to null,
// never throws (the click must resolve fail-open).
function parseJsonSafe(raw: string | null): unknown {
  if (raw === null || raw === "") return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

// Pick the winning carrier out of a persisted parsed_carriers_json array by its
// carrier_key. Its http(s) click_url is the resolver's primary destination
// (07 §20 "a usable provider click_url wins"); its name/bid stamp the events.
function findParsedCarrier(parsedCarriersJson: string | null, carrierKey: string): LeadgenParsedCarrier | null {
  const parsed = parseJsonSafe(parsedCarriersJson);
  if (!Array.isArray(parsed)) return null;
  for (const entry of parsed) {
    if (
      entry !== null &&
      typeof entry === "object" &&
      (entry as { carrier_key?: unknown }).carrier_key === carrierKey
    ) {
      return entry as LeadgenParsedCarrier;
    }
  }
  return null;
}

// The click context the /lg/lc resolver needs, loaded from persistence by the
// opaque ids the governed banner href carries (ck/aiid/brid/slot/faid + the
// path offer_id). ALL reads are .bind()-parameterized over fixed tables and
// fail-open (a load miss degrades to a null field; the resolver still mints the
// click_id, counts the click, and either 302s or safely does not).
interface LoadedClickContext {
  offer: LeadgenCapOffer | null;
  offer_name: string;
  banner_url_template: string | null;
  carrier: LeadgenParsedCarrier | null;
  response_context: unknown;
  removal_scope: "offer" | "carrier";
  auction_id: number | null;
  session_id: string | null;
  funnel_id: string | null;
  funnel_variant_id: string | null;
  // The 04 §4.6 REDACTED macro snapshot persisted at auction time
  // (leadgen_auction_result_log.macro_context_json — session/traffic/offer
  // keys only; {} when absent/corrupt).
  macro_snapshot: Record<string, string>;
  event_context: Partial<LeadgenEvent>;
}

// SOURCE OF THE CLICK CONTEXT (documented, §19 step 16 / RED LINE 1):
//   * OFFER (banner_url_template + the §10.6 cap projection + the numeric id the
//     clicked row FKs) ← leadgen_offers by public_id.
//   * WINNING CARRIER + {response:*} CONTEXT ← leadgen_provider_request_log by
//     (auction_instance_id, offer_public_id): parsed_carriers_json yields the
//     carrier (its provider click_url WINS when http(s)); response_redacted_json
//     is the durable, non-sensitive projection {response:<path>} resolves over
//     (redactPii passes non-PII body fields through byte-identical; the FULL raw
//     response is NEVER persisted unredacted — RED LINE 1 keeps it in the 72h AES
//     debug blob only). A required {response:*} whose field is absent there
//     resolves required-missing → safe non-302 (the click still counts), which is
//     exactly §10.5's click-time required-missing semantics.
//   * removal_scope + numeric auction id + funnel/variant/session event dims ←
//     leadgen_auction_result_log by auction_instance_id → leadgen_auctions by its
//     auction_config_id (public_id).
// Request-derived canonical macros beyond {click_id} (which the resolver injects
// from the freshly-minted id) are NOT carried on the governed href, so a
// banner_url_template referencing other canonical macros resolves them empty at
// click time — the dominant destination is the provider click_url or a
// {response:*}+{click_id} template, neither of which needs them.
async function loadLeadgenClickContext(
  db: D1Database,
  params: { offerPublicId: string; auctionInstanceId: string; carrierKey: string },
): Promise<LoadedClickContext> {
  const out: LoadedClickContext = {
    offer: null,
    offer_name: "",
    banner_url_template: null,
    carrier: null,
    response_context: null,
    removal_scope: "offer",
    auction_id: null,
    session_id: null,
    funnel_id: null,
    funnel_variant_id: null,
    macro_snapshot: {},
    event_context: {},
  };

  // Offer: the cap projection (LeadgenCapOffer) + banner_url_template + a couple
  // of safe event dims. `id` is the FK for the remove-clicked row.
  if (params.offerPublicId !== "") {
    try {
      const row = await db
        .prepare(
          "SELECT id, banner_url_template, offer_name, provider, cap_enabled, cap_amount, cap_timezone, cap_count_by, cap_fallback_offer_id, cap_fallback_url FROM leadgen_offers WHERE public_id = ? LIMIT 1",
        )
        .bind(params.offerPublicId)
        .first<{
          id: number;
          banner_url_template: string | null;
          offer_name: string;
          provider: string | null;
          cap_enabled: number;
          cap_amount: number | null;
          cap_timezone: string | null;
          cap_count_by: "clicks" | "conversions" | null;
          cap_fallback_offer_id: number | null;
          cap_fallback_url: string | null;
        }>();
      if (row !== null) {
        out.offer = {
          id: row.id,
          cap_enabled: row.cap_enabled,
          cap_amount: row.cap_amount,
          cap_timezone: row.cap_timezone,
          cap_count_by: row.cap_count_by,
          cap_fallback_offer_id: row.cap_fallback_offer_id,
          cap_fallback_url: row.cap_fallback_url,
        };
        out.offer_name = row.offer_name;
        out.banner_url_template = row.banner_url_template;
        out.event_context.offer_id = params.offerPublicId;
        out.event_context.offer_name = row.offer_name;
        if (row.provider !== null) out.event_context.provider = row.provider;
      }
    } catch {
      // fail-open: an offer-load miss just leaves the resolver without a cap /
      // template (a usable carrier click_url can still 302).
    }
  }

  // Winning carrier + {response:*} context from the redacted provider log.
  if (params.auctionInstanceId !== "" && params.offerPublicId !== "") {
    try {
      const row = await db
        .prepare(
          "SELECT parsed_carriers_json, response_redacted_json FROM leadgen_provider_request_log WHERE auction_instance_id = ? AND offer_public_id = ? LIMIT 1",
        )
        .bind(params.auctionInstanceId, params.offerPublicId)
        .first<{ parsed_carriers_json: string | null; response_redacted_json: string | null }>();
      if (row !== null) {
        out.carrier = findParsedCarrier(row.parsed_carriers_json, params.carrierKey);
        out.response_context = parseJsonSafe(row.response_redacted_json);
      }
    } catch {
      // fail-open.
    }
  }

  // Result log → funnel/variant/session dims + the 04 §4.6 macro snapshot +
  // auction_config_id → the auction's removal_scope + numeric id.
  if (params.auctionInstanceId !== "") {
    try {
      const row = await db
        .prepare(
          "SELECT auction_config_id, session_id, funnel_id, funnel_variant_id, macro_context_json FROM leadgen_auction_result_log WHERE auction_instance_id = ? LIMIT 1",
        )
        .bind(params.auctionInstanceId)
        .first<{
          auction_config_id: string | null;
          session_id: string | null;
          funnel_id: string | null;
          funnel_variant_id: string | null;
          macro_context_json: string | null;
        }>();
      if (row !== null) {
        out.session_id = row.session_id;
        // Dedicated try/catch parse (D1 JSON safety): corrupt → {} → the click
        // still resolves with fresh request-scoped macros only.
        const snapshot = parseJsonSafe(row.macro_context_json);
        if (snapshot !== null && typeof snapshot === "object" && !Array.isArray(snapshot)) {
          for (const [k, v] of Object.entries(snapshot as Record<string, unknown>)) {
            if (typeof v === "string" && v !== "") out.macro_snapshot[k] = v;
          }
        }
        if (row.funnel_id !== null) {
          out.funnel_id = row.funnel_id;
          out.event_context.funnel_id = row.funnel_id;
        }
        if (row.funnel_variant_id !== null) {
          out.funnel_variant_id = row.funnel_variant_id;
          out.event_context.funnel_variant_id = row.funnel_variant_id;
        }
        if (row.auction_config_id !== null) {
          out.event_context.auction_config_id = row.auction_config_id;
          const auction = await db
            .prepare("SELECT id, removal_scope FROM leadgen_auctions WHERE public_id = ? LIMIT 1")
            .bind(row.auction_config_id)
            .first<{ id: number; removal_scope: "offer" | "carrier" }>();
          if (auction !== null) {
            out.auction_id = auction.id;
            out.removal_scope = auction.removal_scope === "carrier" ? "carrier" : "offer";
          }
        }
      }
    } catch {
      // fail-open.
    }
  }

  return out;
}

// 0058/0064 click Meta event. The Offer's clickout columns are read HERE,
// inside waitUntil, rather than in loadLeadgenClickContext's offer SELECT: a
// failure of this read (or of the whole Meta send) must never cost the click
// its cap increment, its suppression row or its 302, and it adds no D1 read to
// the visitor's path. Every Offer reaches this; any Offer with the switch on
// sends (0064 — clickout-meta.ts decides and logs why not). `SELECT *` so a
// database a column behind (pre-0064) still reads: absent columns default.
//
// Fix round 1 (review M4): `replayCapped` is the click's replay-cap decision
// (click.ts) — a click over the cap sends nothing (clickout-meta.ts
// "replay_capped"). Awaited inside this background task only.
function scheduleClickoutMeta(
  c: PublicContext,
  execCtx: WaitUntilContext,
  offerPublicId: string,
  click: Parameters<typeof sendClickoutMetaConversion>[3],
  replayCapped: Promise<boolean>,
): void {
  if (offerPublicId === "") return;
  const env = c.env;
  const work = (async () => {
    let offer: ClickoutMetaOffer | null = null;
    try {
      const row = await env.DB.prepare("SELECT * FROM leadgen_offers WHERE public_id = ? LIMIT 1")
        .bind(offerPublicId)
        .first<Record<string, unknown>>();
      offer = row === null ? null : clickoutOfferFromRow(row);
    } catch (err) {
      // Not silent: a failed read here means a switched-on Offer sent nothing.
      console.error(JSON.stringify({
        message: "leadgen clickout meta conversion",
        offer_id: offerPublicId,
        status: "failed",
        reason: `offer_read_error:${safeErrorName(err)}`,
      }));
      return;
    }
    // The common case — the switch is off — returns silently: no log line per
    // ordinary click.
    if (offer === null || offer.clickout_meta_conversion !== 1) return;
    const capped = await replayCapped.catch(() => false);
    await sendClickoutMetaConversion(env, env.DB, offer, { ...click, capped });
  })().catch(() => undefined);
  try {
    execCtx.waitUntil(work);
  } catch {
    void work;
  }
}

// The ClickoutMetaOffer projection of a leadgen_offers row (?? defaults keep a
// pre-0064 row — no multiplier column — reading as multiplier 1).
function clickoutOfferFromRow(row: Record<string, unknown>): ClickoutMetaOffer {
  const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return {
    public_id: str(row["public_id"]) ?? "",
    offer_type: str(row["offer_type"]),
    clickout_meta_conversion: num(row["clickout_meta_conversion"]) ?? 0,
    clickout_meta_dataset_id: str(row["clickout_meta_dataset_id"]),
    clickout_meta_event_name: str(row["clickout_meta_event_name"]),
    clickout_meta_value: num(row["clickout_meta_value"]),
    clickout_meta_value_multiplier: num(row["clickout_meta_value_multiplier"]) ?? 1,
    clickout_meta_test_event_code: str(row["clickout_meta_test_event_code"]),
    static_bid_currency: str(row["static_bid_currency"]),
  };
}

// GET /lg/lc/:offer_id — resolve the governed click, mint the click_id, count it
// (cap + remove-clicked + carrier_click/offer_click), and 302 to the resolved
// destination. NEVER 302 to a broken/non-http URL: a required-missing / unsafe /
// no-target resolution returns a safe 204 no-redirect (the click STILL counted).
// no-store (§4.3). Tenant-host only (the /lg mount middleware 404s the admin host).
async function serveLeadgenClick(c: PublicContext): Promise<Response> {
  const offerPublicId = c.req.param("offer_id") ?? "";
  const carrierKey = c.req.query("ck") ?? "";
  const auctionInstanceId = c.req.query("aiid") ?? "";
  const bannerRenderId = c.req.query("brid") ?? "";
  const slotRaw = c.req.query("slot") ?? "";
  const funnelAttemptId = c.req.query("faid") ?? "";
  const slot = /^\d+$/.test(slotRaw) ? Number(slotRaw) : null;

  const execCtx = safeExecutionCtx(c);
  const ctx = await loadLeadgenClickContext(c.env.DB, { offerPublicId, auctionInstanceId, carrierKey });

  // 04 §4.6 click-time macros: FRESH request-scoped values from THIS click
  // request (ip/ua/url/referer/language/device family/geo — via the ONE
  // canonical builder) ⊕ the PERSISTED auction snapshot (session/traffic/offer
  // keys — persisted wins) ⊕ the freshly-minted click_id (injected by
  // resolveLeadgenClick — always fresh) ⊕ {response:*} from the persisted
  // winner response (resolved downstream, unchanged).
  const freshCtx = buildLeadgenRuntimeContext(c.req.raw, {
    session_id: ctx.session_id ?? "",
    page_view_id: "",
    funnel_attempt_id: funnelAttemptId,
    quote: "",
    funnel: ctx.funnel_id ?? "",
    variant: ctx.funnel_variant_id ?? "",
    offer: { offer_id: offerPublicId, offer_name: ctx.offer_name },
  });
  const canonicalMacros: Record<string, string> = { ...freshCtx.macros };
  for (const [key, value] of Object.entries(ctx.macro_snapshot)) {
    if (value !== "") canonicalMacros[key] = value; // persisted wins for snapshot keys
  }

  // §4.7.5 attribution consistency: the click events (→ CH → S2S dispatch)
  // carry the SAME persisted-snapshot traffic dims the auction payload used.
  const ec = ctx.event_context;
  ec.utm_source = canonicalMacros["utm_source"] ?? "";
  ec.utm_medium = canonicalMacros["utm_medium"] ?? "";
  ec.utm_content = canonicalMacros["utm_content"] ?? "";
  ec.traffic_source = canonicalMacros["traffic_source"] ?? "";
  ec.placement = canonicalMacros["placement"] ?? "";
  ec.cpc = canonicalMacros["cpc"] ?? "";
  ec.fbc = canonicalMacros["fbc"] ?? "";
  ec.fbclid = canonicalMacros["fbclid"] ?? "";
  ec.sub1 = canonicalMacros["sub1"] ?? "";
  ec.sub2 = canonicalMacros["sub2"] ?? "";
  ec.sub3 = canonicalMacros["sub3"] ?? "";
  ec.sub4 = canonicalMacros["sub4"] ?? "";
  ec.sub5 = canonicalMacros["sub5"] ?? "";
  // Fix round 2 (review N3): the click's traffic quality, computed EXACTLY as
  // /lg/px computes it (postback.ts ingestBrowserPixel: the CF edge signals,
  // the User-Agent, the cookies — ko_internal=1 — and the request + Referer
  // URLs). Stamped on the click event; a non-clean click books nothing and
  // sends nothing to Facebook (click.ts / clickout-meta.ts).
  const quality = computeTrafficQuality({
    cf: readCfSignals(c.req.raw),
    userAgent: c.req.header("User-Agent"),
    cookieHeader: c.req.header("Cookie"),
    urls: [c.req.url, c.req.header("Referer") ?? ""],
  });
  ec.is_bot = quality.is_bot;
  ec.is_internal = quality.is_internal;
  ec.is_preview = quality.is_preview;
  ec.traffic_quality_flag = quality.traffic_quality_flag;

  const input: LeadgenClickInput = {
    offer_public_id: offerPublicId,
    carrier_key: carrierKey,
    auction_instance_id: auctionInstanceId,
    banner_render_id: bannerRenderId,
    slot,
    funnel_attempt_id: funnelAttemptId,
    session_id: ctx.session_id,
    auction_id: ctx.auction_id,
    carrier: ctx.carrier,
    banner_url_template: ctx.banner_url_template,
    response_macro_fallbacks: null,
    response_context: ctx.response_context,
    canonical_macros: canonicalMacros,
    offer: ctx.offer,
    removal_scope: ctx.removal_scope,
    event_context: ec,
    // OWNER 2026-10-08: the click events carry the visitor's live `_fbp`
    // (click.ts reads it shape-checked from this header).
    request_cookie_header: c.req.header("Cookie") ?? null,
  };

  const result = await resolveLeadgenClick(c.env, execCtx, input);

  // F11: the page's own click carried the hidden redirect mark for THIS card
  // — delete it in the reply (both the 302 and the safe 204). Any other click
  // leaves the cookie alone.
  const replyHeaders = (base: Record<string, string>): Headers => {
    const headers = new Headers(base);
    if (result.redirect_mark) headers.append("Set-Cookie", REDIRECT_MARK_CLEAR_COOKIE);
    return headers;
  };

  // 302 to the resolved destination (no-store). The Response ctor THROWS on a
  // control char in Location — resolveLeadgenClick already gates to a safe
  // http(s) URL, but the construction is guarded so a click never 500s.
  if (result.redirect && result.destination_url !== null) {
    let redirect: Response | null = null;
    try {
      redirect = new Response(null, {
        status: 302,
        headers: replyHeaders({
          Location: result.destination_url,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        }),
      });
    } catch {
      // fall through to the safe no-redirect — the click was already counted.
    }
    if (redirect !== null) {
      // 0058/0064: a SUCCESSFUL click on an Offer with the switch on sends
      // Meta the server half of the click event. Entirely on waitUntil — the
      // visitor's 302 never waits on it. Only the click's own facts go in: the
      // browser-minted event id (`eid`, so Meta pairs it with the pixel's
      // half), the visitor's `_fbp` cookie and which card was clicked. The
      // visitor's Meta identifiers, contact hashes and the card's bid are read
      // from the auction that showed the banner — never from this request,
      // whose query string anyone can write.
      scheduleClickoutMeta(c, execCtx, offerPublicId, {
        click_id: result.click_id,
        auction_instance_id: auctionInstanceId,
        funnel_attempt_id: funnelAttemptId,
        ip: freshCtx.request.ip,
        ua: freshCtx.request.ua,
        page_url: freshCtx.request.referer,
        host: new URL(c.req.url).host,
        eid: c.req.query("eid") ?? "",
        fbp: readFbpCookie(c.req.header("Cookie") ?? null),
        carrier_key: carrierKey,
        slot,
        traffic_quality_flag: quality.traffic_quality_flag,
      }, result.replay_capped);
      return redirect;
    }
  }
  // required-missing / unsafe / no-target → safe non-302 (never a broken URL).
  return new Response(null, {
    status: 204,
    headers: replyHeaders({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }),
  });
}

// POST /lg/track — the P11 beacon. Reuses the Stage-A leadgenTrackRouter handler
// verbatim (fire-and-forget, always 204, fail-open, §22.5) and stamps the §4.3
// no-store posture onto the mount (the handler itself is header-agnostic). The
// /lg/* middleware above already ran (tenant-host; admin host → 404) before this
// direct route, so the beacon is public + tenant-scoped + never body-reflecting.
async function serveLeadgenTrack(c: PublicContext): Promise<Response> {
  let execCtx: HonoExecutionContext | undefined;
  try {
    execCtx = c.executionCtx;
  } catch {
    execCtx = undefined;
  }
  const res = await leadgenTrackRouter.fetch(c.req.raw, c.env, execCtx);
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(res.body, { status: res.status, headers });
}

// §30.4 guard-block response: the guard's typed status (403 blocklist/bot, 429
// rate-limit), no-store, no body reflection — returned BEFORE the auction runs /
// any money write happens (mirrors serve-auction's no-provider-call posture).
function guardBlockResponse(guard: Extract<GuardOutcome, { ok: false }>): Response {
  return new Response(JSON.stringify({ error: "blocked", reason: guard.reason }), {
    status: guard.status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// POST /lg/auction with the §30.4 guard retrofitted FIRST: a block short-circuits
// to the guard's status (no-store) WITHOUT running the auction (no provider call,
// no writes) — exactly serve-auction.ts's tamper/no-auction posture.
async function serveLeadgenAuctionGuarded(c: PublicContext): Promise<Response> {
  const guard = await runtimeRequestGuard(c.env, c.req.raw);
  if (!guard.ok) return guardBlockResponse(guard);
  return serveLeadgenAuction(c);
}

// POST/GET /lg/pb/:provider — the §25 provider postback. The §30.4 guard runs
// FIRST (before any money write); a block returns the guard's status no-store.
async function serveLeadgenPostback(c: PublicContext): Promise<Response> {
  // §30.4 guard with skipBotDetection: a provider postback is a datacenter IP +
  // non-browser UA, so the browser-IVT bot arm would 403 every legitimate
  // tokened provider (silent revenue loss). blocklist + rate-limit still run;
  // the per-provider token (§30.2) is this endpoint's legitimate-vs-abuse auth.
  const guard = await runtimeRequestGuard(c.env, c.req.raw, { skipBotDetection: true });
  if (!guard.ok) return guardBlockResponse(guard);
  const provider = c.req.param("provider") ?? "";
  return ingestProviderPostback(c.env, safeExecutionCtx(c), provider, c.req.raw);
}

// GET /lg/px/:token — the §27 browser pixel (no guard per §30.4, which scopes the
// guard to /lg/auction + /lg/pb; the pixel books only CLEAN traffic + a 1x1 GIF).
async function serveLeadgenPixel(c: PublicContext): Promise<Response> {
  const token = c.req.param("token") ?? "";
  return ingestBrowserPixel(c.env, safeExecutionCtx(c), token, c.req.raw);
}

// Static/two-segment /lg heads BEFORE the single-segment /lg/:quote_slug param
// route so `attempt` / `config/:id` / `auction` / `track` and the 3-segment
// `lc/:offer_id` + `pb/:provider` + `px/:token` are never swallowed by the slug
// catch. /lg/auction (P10 §19) + /lg/track (P11 §22) + /lg/pb (P13 §25) are POST
// + no-store; /lg/lc (P11 §19.16) + /lg/px (P13 §27) are GET.
// GET /lg/runtime/:version.js — the committed hydration bundle (03 §3.2).
// Immutable-cacheable ONLY at the CURRENT template version (the shell embeds
// /lg/runtime/{LEADGEN_TEMPLATE_VERSION}.js, so a version bump changes the URL
// and can never serve a stale engine); any other version → 404 no-store.
// Version history: 1→2 v2.4 Fix-P4 (#88, preset-output change); 2→3 v2.5
// redesign (the engine bytes changed three times — frame dots/back-button/
// history wiring, footer show_on, aria-valuetext re-stamp — so the immutable
// URL must move or a year-cached pre-v2.5 engine keeps running new shells).
function runtimeScript(js: string | undefined): Response {
  if (js === undefined) {
    return new Response(JSON.stringify({ error: "Not Found" }), {
      status: 404,
      headers: leadgenNoStoreHeaders(),
    });
  }
  return new Response(js, {
    status: 200,
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// The page script by number. A page of the previous release keeps the script it was made with (leadgen-runtime-version-pin.test.ts: its digest).
export const RUNTIME_FILES: Readonly<Record<string, string>> = {
  [`${LEADGEN_TEMPLATE_VERSION}.js`]: LEADGEN_RUNTIME_JS,
  [`${LEADGEN_PREVIOUS_TEMPLATE_VERSION}.js`]: LEADGEN_PREVIOUS_RUNTIME_JS,
};
leadgenPublicRouter.get("/lg/runtime/:version_js", c => {
  const file = c.req.param("version_js");
  return runtimeScript(Object.hasOwn(RUNTIME_FILES, file) ? RUNTIME_FILES[file] : undefined);
});
leadgenPublicRouter.get("/lg/runtime/dyn/:file", c => {
  const file = c.req.param("file");
  // Current manifest first; otherwise the previous release's engine/packs at
  // their exact hashed URLs, so shells published by that release keep working
  // until republished (scripts/build-dyn-legacy.ts).
  const current = file === LG_DYN_ENGINE_FILE ? LG_DYN_ENGINE_JS :
    Object.values(LG_DYN_PACKS).find(pack => pack.file === file)?.js;
  // F-IA-C4 diagnostic only. Bypass the new sticky footer branch in the served L3 pack.
  if (current && file === LG_DYN_PACKS["l3-stick"]!.file) {
    const guard = 'i.classList.contains("lg-continue")&&!i.hasAttribute("data-lg-stick-overlay")';
    if (current.split(guard).length !== 2) throw new Error("Expected one L3 bottom footer branch");
    return runtimeScript(current.replace(guard, "false"));
  }
  return runtimeScript(current ?? (Object.hasOwn(LG_DYN_LEGACY_FILES, file) ? LG_DYN_LEGACY_FILES[file] : undefined));
});
leadgenPublicRouter.get("/lg/config/:funnel_variant_id", (c) => serveLeadgenConfig(c));
// P4a (D-2): mid-funnel routing evaluation (POST, no-store). Registered ahead
// of the /lg/:quote_slug catch-all like the other reserved /lg heads.
leadgenPublicRouter.post("/lg/ck", (c) => serveLeadgenCheckpoint(c));
leadgenPublicRouter.post("/lg/auction", (c) => serveLeadgenAuctionGuarded(c));
leadgenPublicRouter.post("/lg/track", (c) => serveLeadgenTrack(c));
leadgenPublicRouter.get("/lg/lc/:offer_id", (c) => serveLeadgenClick(c));
// P13 §25/§27: the revenue-intake routes, registered BEFORE /lg/:quote_slug.
leadgenPublicRouter.post("/lg/pb/:provider", (c) => serveLeadgenPostback(c));
leadgenPublicRouter.get("/lg/pb/:provider", (c) => serveLeadgenPostback(c));
leadgenPublicRouter.get("/lg/px/:token", (c) => serveLeadgenPixel(c));
async function serveQuoteShell(c: PublicContext, quoteSlug: string | null): Promise<Response> {
  const variant = c.req.header("x-cms-variant");
  const prepared = variant?.startsWith("lg:")
    ? await loadPreparedFunnelBundle(c.env, c.req.raw.headers, c.get("siteContext").siteId, variant.slice(3),
      cacheExecutionCtx(c), quoteSlug)
    : undefined;
  return serveFunnelShell(c, quoteSlug, prepared);
}

leadgenPublicRouter.get("/lg", (c) => serveQuoteShell(c, null));
leadgenPublicRouter.get("/lg/:quote_slug", (c) => serveQuoteShell(c, c.req.param("quote_slug")));

export { leadgenPublicRouter };
export default leadgenPublicRouter;
