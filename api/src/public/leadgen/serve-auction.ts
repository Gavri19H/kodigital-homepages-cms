// LeadGen §19 runtime — POST /lg/auction (contract 03 §8.3, no-store; 07 §19 +
// §19.1 anti-tamper + §28 non-blocking; 09 §30.3/§30.4). Phase 10 STAGE B.
//
// The money-path funnel-terminal endpoint: the client POSTs its signed binding
// + raw answers after the last section; the server re-validates the binding
// (RED LINE 2 — a mismatch is 422 + traffic_quality_flag='tampered', NO provider
// calls, NO writes), re-normalizes the answers server-side (RED LINE 3 — never
// trust client values), runs the §19 auction (runAuction), and returns the
// rendered banners. Every write (result log + redacted provider log + the
// AES-encrypted debug_ref blob, RED LINE 1) is registered on ctx.waitUntil so it
// never blocks the response and fails open (§28).
//
// Served on TENANT hosts only (the /lg mount's publicSiteContextMiddleware 404s
// the admin host). The funnel is resolved from the request's funnel_variant_id
// via the P7 anti-leak reverse lookup (resolveActivatedFunnelByVariant) — a
// foreign / non-activated variant is a clean 404, never a config oracle.
//
// The response is no-store JSON carrying ONLY the rendered banners + a status
// (no explain trace, no provider internals, no secrets — the §19.2 trace is the
// admin-only /auctions/:id/simulate view). Backfill XOR obfuscation (§30.4) is
// DEFERRED (reported): the core §19 pipeline + backfill land here; the optional
// XOR wire-obfuscation of the backfill payload is a follow-up hardening.

import type { Context } from "hono";
import { readEnvSecret, type Env } from "../../env";
import { D1Timing, elapsedMs, sessionReadDb, timingNow } from "../../db/read-session";
import type { PublicSiteVariables } from "../middleware";
import { readCookie } from "../listicle/experiment-pick";
import { BOT_TOKEN_COOKIE, botCheckSiteKey, readBotScore } from "./bot-check";
import { decideEngine } from "./look/engine";
import { buildPublicConfig } from "./config-dto";
import { getFunnelDesign } from "./designs/registry";
import { frameSourceOf, leadgenNoStoreHeaders, resolveThemeRecordFor } from "./serve";
import { bundleShares, fillFromSource, presentCards, presentEmptyReserves, reserveSource, wantsDynamicCards } from "./dynamic/auction-presentation";
import { resolveActivatedFunnelByVariant, type ResolvedActivatedFunnel } from "./resolver";
import {
  loadAuctionBundle,
  persistAuctionResult,
  runAuction,
  validateAntiTamper,
  type AuctionBundle,
  type AntiTamperInput,
} from "./auction/engine";
import { emitLeadgenRecords, type LeadgenEvent } from "../../analytics/leadgen-events";
import { computeTrafficQuality, readCfSignals } from "../../analytics/listicle-quality";
import { settleSendOnlyLeads } from "./send-only-leads";
import { resolveLeadgenFunnelNames } from "../../analytics/leadgen-enrich";
import type { ClickedRef } from "../../leadgen/auction-core";
// v3.1 §9 (S3-5 + S3-6): the server-side Maps validate leg + auction facet.
import {
  collectMapsAuctionFields,
  deriveAuctionFacet,
  normalizeAnswers,
  type LeadgenMapsFieldEnrichment,
  type LeadgenRawAnswers,
} from "../../leadgen/answers";
import { validateAddress, GOOGLE_MAPS_SERVER_KEY, type LeadgenLocationFacet } from "../../leadgen/maps";
import type { LeadgenSectionContent } from "./components/content-schema";
import { offerHasOwnClickUrl } from "../../leadgen/macros";
import { sha256Hex } from "../../leadgen/meta-hash";
import type { LeadgenAuctionRow, LeadgenEnvironment } from "../../admin/leadgen/db-types";
import { loadRedirectLook, renderRedirectScreen, type RedirectLook } from "./redirect/screen";
import { checkVehicleRawAnswers, vehicleQuestionsOfSections } from "../../leadgen/vehicle-answers";

type PublicContext = Context<{ Bindings: Env; Variables: PublicSiteVariables }>;

// The live funnel always calls provider PRODUCTION endpoints (staging is the
// admin Test tool / a simulate opt-in).
const RUNTIME_ENVIRONMENT: LeadgenEnvironment = "production";

function jsonNoStore(payload: unknown, status: number, setCookie?: string): Response {
  const headers = leadgenNoStoreHeaders();
  if (setCookie !== undefined) headers.append("Set-Cookie", setCookie);
  return new Response(JSON.stringify(payload), { status, headers });
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Derive the SERVER-side rule dims (never trusted from the client body): device
// from the User-Agent, geo from the Cloudflare request properties. The lead's
// DECLARED geo (answered state/zip/city) is merged OVER these in the engine, so
// these only fill dims the lead did not answer (07 §21.4 device/geo).
function buildRequestContext(c: PublicContext): Record<string, unknown> {
  const ctx: Record<string, unknown> = {};
  const ua = c.req.header("User-Agent") ?? "";
  if (ua !== "") {
    const lower = ua.toLowerCase();
    ctx["device"] = /mobi|android|iphone|ipod/.test(lower)
      ? "mobile"
      : /ipad|tablet/.test(lower)
        ? "tablet"
        : "desktop";
  }
  const cf = (c.req.raw as { cf?: Record<string, unknown> }).cf;
  if (isRecord(cf)) {
    if (typeof cf["country"] === "string") ctx["country"] = cf["country"];
    if (typeof cf["regionCode"] === "string") ctx["state"] = cf["regionCode"];
    if (typeof cf["city"] === "string") ctx["city"] = cf["city"];
    if (typeof cf["postalCode"] === "string") ctx["zip"] = cf["postalCode"];
  }
  return ctx;
}

// The active auction config for the resolved variant (variant.auction_id →
// leadgen_auctions). null when the variant has no/paused auction.
async function loadAuctionRow(db: D1Database, auctionId: number): Promise<LeadgenAuctionRow | null> {
  const row = await db
    .prepare("SELECT * FROM leadgen_auctions WHERE id = ? AND status = 'active' LIMIT 1")
    .bind(auctionId)
    .first<LeadgenAuctionRow>();
  return row ?? null;
}

// 03 §3.6: the client engine POSTs answers as
// Record<internal_field, {value, answer_source}>. Unwrap the envelope into the
// raw-value map normalizeAnswers consumes (RED LINE 3 re-normalizes them
// server-side regardless); bare raw values are accepted too (legacy shape).
function unwrapAnswers(raw: Record<string, unknown>): LeadgenRawAnswers {
  const out: Record<string, unknown> = {};
  for (const [field, entry] of Object.entries(raw)) {
    if (isRecord(entry) && "value" in entry) {
      out[field] = entry["value"];
    } else {
      out[field] = entry;
    }
  }
  return out as LeadgenRawAnswers;
}

// The already-clicked offers/carriers for this funnel attempt (07 §18.7 remove-
// clicked). Joined to the Offer public_id the engine keys on.
async function loadClickedOffers(db: D1Database, funnelAttemptId: string): Promise<ClickedRef[]> {
  if (funnelAttemptId === "") return [];
  const rows = await db
    .prepare(
      `SELECT o.public_id AS offer_public_id, c.carrier_key AS carrier_key
         FROM leadgen_session_clicked_offers c
         JOIN leadgen_offers o ON o.id = c.offer_id
        WHERE c.funnel_attempt_id = ?`,
    )
    .bind(funnelAttemptId)
    .all<{ offer_public_id: string; carrier_key: string }>();
  return (rows.results ?? []).map((r) => ({ offer_public_id: r.offer_public_id, carrier_key: r.carrier_key }));
}

// 0061 "Present only this offer": the offer a matched routing rule narrowed
// this attempt's auction to (stamped on its routing outcome at /lg/attempt or
// /lg/ck), else null. The attempt id is the POSTed one; runAuction applies the
// narrowing only after its anti-tamper step has verified that id against the
// signed token. A read error falls back to the normal auction (logged): the
// feature is a QA narrowing, and an unreadable outcome row must never empty
// the result page of ordinary traffic.
async function loadPresentOnlyOfferId(db: D1Database, funnelAttemptId: string): Promise<number | null> {
  if (funnelAttemptId === "") return null;
  try {
    const row = await db
      .prepare("SELECT force_offer_id FROM leadgen_routing_outcomes WHERE funnel_attempt_id = ? LIMIT 1")
      .bind(funnelAttemptId)
      .first<{ force_offer_id: number | null }>();
    return typeof row?.force_offer_id === "number" ? row.force_offer_id : null;
  } catch (err) {
    console.log(JSON.stringify({ event: "leadgen_present_only_read_failed", error: err instanceof Error ? err.message : String(err) }));
    return null;
  }
}

// Where a matched funnel redirect rule (redirect_direct_offer, status
// "redirect") sends the visitor — the first of these that can land: an Offer
// target with its own URL → the same-origin governed
// click route (/lg/lc resolves the offer's destination, counts the click and
// 302s — the path every banner click takes), bound to this attempt and auction
// instance for attribution; an allowlisted raw URL (the engine only passes one
// whose rule is allowlisted) → that URL, http(s) only. null = nowhere safe to
// go: the client then shows its normal no-offers state. The client used to
// ignore the redirect entirely and leave a blank results page.
async function redirectDestination(
  db: D1Database,
  redirect: { target_offer_id: number | null; redirect_url: string | null },
  ids: { funnel_attempt_id: string; auction_instance_id: string },
): Promise<string | null> {
  if (redirect.target_offer_id !== null) {
    try {
      const offer = await db
        .prepare("SELECT public_id, banner_url_template FROM leadgen_offers WHERE id = ? LIMIT 1")
        .bind(redirect.target_offer_id)
        .first<{ public_id: string; banner_url_template: string | null }>();
      // No URL of its own (a provider Offer): /lg/lc could only answer 204 —
      // fall through to the rule's allowlisted URL, if it has one.
      if (offer !== null && offer.public_id !== "" && offerHasOwnClickUrl(offer.banner_url_template)) {
        const q = new URLSearchParams({ aiid: ids.auction_instance_id, faid: ids.funnel_attempt_id });
        return `/lg/lc/${encodeURIComponent(offer.public_id)}?${q.toString()}`;
      }
    } catch {
      /* an unreadable offer row never sends the visitor to it */
    }
  }
  if (redirect.redirect_url !== null) {
    try {
      const u = new URL(redirect.redirect_url);
      return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
    } catch {
      return null;
    }
  }
  return null;
}

// Parse a section's content_json to the component list the Maps legs read
// (dedicated try/catch — a corrupt blob yields no Maps fields, never throws;
// the D1 JSON-parse safety rule).
function sectionContentForMaps(contentJson: string): LeadgenSectionContent {
  try {
    const parsed = JSON.parse(contentJson) as unknown;
    if (isRecord(parsed) && Array.isArray(parsed["components"])) {
      return { components: parsed["components"] } as LeadgenSectionContent;
    }
  } catch {
    /* corrupt content_json — no Maps fields */
  }
  return { components: [] } as LeadgenSectionContent;
}

// v3.1 §9 (S3-5 + S3-6) — the server-side Maps legs, run on the money path
// BEFORE the auction payload build. Two effects, both fail-open and gated:
//   * GEOCODE: for each ZIP-family field carrying EITHER job (validate OR
//     auction — adversarial-review MAJOR F1: an auction-only field still
//     needs the server-side geocode to enrich its facet with state/city, §9
//     "Emits a resolved location facet (state/city/ZIP)" — gating this on
//     validate alone left an auction-only field ZIP-only even WITH the key,
//     contradicting the Maps-tab degradation note's own promise), run
//     validateAddress on the NORMALIZED ZIP. Absent GOOGLE_MAPS_SERVER_KEY ⇒
//     the whole leg is SKIPPED (no KV read, no fetch) so a keyless funnel
//     behaves byte-identically to pre-R4b; an `ok` result records its
//     {city,state} enrichment.
//   * VALIDATE (S3-5) drop: an `invalid` result DROPS the answer ONLY when the
//     field carries the validate job (the SAME "invalid answer is omitted"
//     discipline normalizeAnswers already uses — never a new rejection
//     channel) — validate is the only job with rejection semantics. An
//     auction-only field never drops on a malformed ZIP: it simply derives no
//     facet (deriveLocationFacet's own ZIP check yields null) and the answer
//     is kept. The drop rides the RAW answers the engine re-normalizes, so it
//     flows into BOTH the payload build (RED LINE 3) and the facet.
//   * FACET (S3-6): deriveAuctionFacet builds the ZIP location facet for the
//     auction-job fields (ZIP-only without the key OR on a geocode no_op;
//     state/city-enriched with a successful geocode).
// validateAddress is itself total (never throws), so this never throws either.
async function applyMapsAuctionLegs(
  env: Env,
  resolved: ResolvedActivatedFunnel,
  rawAnswers: LeadgenRawAnswers,
): Promise<{ rawAnswers: LeadgenRawAnswers; locationFacet: Record<string, unknown> | null }> {
  const hasServerKey = readEnvSecret(env, GOOGLE_MAPS_SERVER_KEY) !== undefined;
  const working: Record<string, unknown> = { ...rawAnswers };
  const enrichment: Record<string, LeadgenMapsFieldEnrichment> = {};

  // Validate leg — gated on the server key so a keyless funnel is a pure no-op.
  if (hasServerKey) {
    for (const rs of resolved.sections) {
      const content = sectionContentForMaps(rs.section.content_json);
      const fields = collectMapsAuctionFields(content);
      if (fields.length === 0) continue;
      const { answers } = normalizeAnswers(content, working as LeadgenRawAnswers);
      for (const f of fields) {
        // collectMapsAuctionFields only returns fields with validate and/or
        // auction true (never neither) — both jobs need the geocode; only
        // validate has rejection semantics (MAJOR F1 fix below).
        const zipVal = answers[f.zipField];
        if (typeof zipVal !== "string") continue;
        const result = await validateAddress(env, { zip: zipVal });
        if (result.status === "invalid") {
          // Only the VALIDATE job drops the answer on a malformed ZIP; an
          // auction-only field keeps it (no facet derives, but nothing is
          // rejected — auction carries no rejection semantics).
          if (f.validate) delete working[f.zipField]; // omit the invalid answer (drop discipline)
        } else if (result.status === "ok") {
          const e: LeadgenMapsFieldEnrichment = {};
          if (typeof result.city === "string" && result.city !== "") e.city = result.city;
          if (typeof result.state === "string" && result.state !== "") e.state = result.state;
          if (e.city !== undefined || e.state !== undefined) enrichment[f.zipField] = e;
        }
        // no_op ⇒ leave the answer intact (a geocode miss is not a rejection).
      }
    }
  }

  // Facet leg — derived from the (post-drop) answers + any server enrichment.
  let locationFacet: LeadgenLocationFacet | null = null;
  for (const rs of resolved.sections) {
    const content = sectionContentForMaps(rs.section.content_json);
    const { answers } = normalizeAnswers(content, working as LeadgenRawAnswers);
    locationFacet = deriveAuctionFacet(content, answers, enrichment);
    if (locationFacet !== null) break;
  }
  // Spread the facet into a fresh record so it merges as bare rule dims
  // ({zip,state,city}) in the engine's eval context (the interface itself has
  // no index signature).
  return {
    rawAnswers: working as LeadgenRawAnswers,
    locationFacet: locationFacet === null ? null : { ...locationFacet },
  };
}

// F18 Vehicle database — the server-side answer check, the sibling of the Maps
// validate leg above and run on the money path BEFORE the auction: a Make /
// Year / Model answer that claims a database id the visitor's snapshot doesn't
// have for that make (and year) is DROPPED (the same "invalid answer is
// omitted" discipline — never a new rejection), so a forged id never reaches a
// Provider. Typed text (the lookup failed and the question became a text box,
// owner decision Q6) is kept. FAIL-OPEN: a vehicle file that can't be read
// keeps the answer. Reads nothing when the funnel has no vehicle question.
// Exported for the tests.
export async function applyVehicleAnswerCheck(
  env: Env,
  resolved: ResolvedActivatedFunnel,
  rawAnswers: LeadgenRawAnswers,
): Promise<LeadgenRawAnswers> {
  const questions = vehicleQuestionsOfSections(resolved.sections.map((rs) => rs.section));
  if (questions.length === 0) return rawAnswers;
  const checked = await checkVehicleRawAnswers(env, questions, rawAnswers);
  return checked.rawAnswers as LeadgenRawAnswers;
}

// Only opted-in splits need to identify the runtime. A resolved quote
// payload is already sufficient for usesDynamic. Look up the theme only
// when neither the quote nor any public component answers that question.
// #11: true = this page shows dynamic cards (null = it does not). The engine then makes its own
// fill adjustments for the share it picks (A8); the bundle is not changed.
export function dynamicCardBundle(env: Env, resolved: ResolvedActivatedFunnel, bundle: AuctionBundle) {
  return wantsDynamicCards(bundle.auction, bundleShares(bundle)) ? prepareDynamicCards(env, resolved) : null;
}

async function prepareDynamicCards(env: Env, resolved: ResolvedActivatedFunnel): Promise<true | null> {
  try {
    if (!resolved.dyn || !Object.keys(resolved.dyn).length) {
      const config = buildPublicConfig(resolved, getFunnelDesign(resolved.variant.funnel_design_id), {});
      // R-h′ (§6 rule 4): the visitor page's own inputs, as serve.ts renderFunnelShell decides: the funnel's marker, then
      // (only when the config and marker leave it classic) the winning theme's dyn groups and the frame's progress packs,
      // from the bundle's saved template (no new read). Inputs only add "dyn", so the cheap first check is safe.
      const [{ readEngineMarker }, { resolveFrameComposition }, { registeredFrameProgressStyle }] = await Promise.all([
        import("./look/engine"), import("./serve"), import("./designs/frames")]);
      const marker = readEngineMarker(resolved.funnel.theme_json);
      if (decideEngine({ config, themeDyn: null, framePacks: 0, marker }) !== "dyn") {
        const themeRecord = await resolveThemeRecordFor(env, frameSourceOf(resolved));
        const composition = resolveFrameComposition(frameSourceOf(resolved, resolved.saved_template_defaults ?? null),
          getFunnelDesign(resolved.variant.funnel_design_id), themeRecord);
        const framePacks = registeredFrameProgressStyle(composition?.frame.progress?.style)?.packs ?? [];
        if (decideEngine({ config, themeDyn: themeRecord?.dyn, framePacks: framePacks.length, marker }) !== "dyn") return null;
      }
    }
    return true;
  } catch {
    // Run the untouched auction. Never retry an auction or partner bid.
    return null;
  }
}

// T14: the page asks again when an answer got lost. The first request for a key takes the row of its hash
// (leadgen_auction_replies) and stores its reply there; the same key again gets that reply, and no partner is asked twice.
// Every query runs on the plain c.env.DB (the primary), never on the read session. A failed query (no table yet): run as before.
const REPLY_KEEP_SECONDS = 3600;
const REPLY_LOOK_EVERY_MS = 250;
const REPLY_WAIT_EXTRA_MS = 5000;

// `mine`: this request holds the row, so it stores its reply or deletes the row. `claim` never rejects; true = run the auction.
interface OnceRequest { hash: string; mine: boolean; claim: Promise<boolean> | null }

function logOnceFailed(step: string, err: unknown): void {
  console.error(JSON.stringify({ event: "leadgen_auction_once_failed", step, error: err instanceof Error ? err.message : String(err) }));
}

async function claimRequest(db: D1Database, once: OnceRequest, bodyText: string): Promise<boolean> {
  try {
    once.hash = await sha256Hex(bodyText);
    const now = Math.floor(Date.now() / 1000);
    const [, added] = await db.batch([
      db.prepare("DELETE FROM leadgen_auction_replies WHERE created_at < ?").bind(now - REPLY_KEEP_SECONDS),
      db.prepare("INSERT OR IGNORE INTO leadgen_auction_replies (request_hash, created_at) VALUES (?, ?)").bind(once.hash, now),
    ]);
    once.mine = added?.meta.changes === 1;
    return once.mine;
  } catch (err) {
    logOnceFailed("claim", err);
    return true;
  }
}

// Partners are asked in parallel, but a waterfall's tiers run one after another, each with the full timeout.
// A timeout of 0 means 2.5 s to the partner call (auction/fetch.ts, DEFAULT_TIMEOUT_MS).
function longestPartnerWait(timeoutMs: number, waterfalls: AuctionBundle["waterfalls"]): number {
  const tiers = Math.max(0, ...(waterfalls ?? []).map((w) => w.tiers.filter((t) => t.offer_ids.length > 0).length));
  return Math.max(timeoutMs, tiers * (timeoutMs || 2500));
}

// The first try's reply, or null = run the auction here.
async function earlierReply(db: D1Database, once: OnceRequest, bodyText: string, waitMs: number): Promise<string | null> {
  const until = Date.now() + waitMs;
  try {
    while (!(await once.claim)) {
      const row = await db.prepare("SELECT reply_json FROM leadgen_auction_replies WHERE request_hash = ?")
        .bind(once.hash).first<{ reply_json: string | null }>();
      if (row !== null && row.reply_json !== null) return row.reply_json;
      if (!(Date.now() < until)) {
        once.mine = true; // the first try died: this one takes its row over
        return null;
      }
      // No row: the first try failed and gave it back.
      if (row === null) once.claim = claimRequest(db, once, bodyText);
      else await new Promise((resolve) => setTimeout(resolve, REPLY_LOOK_EVERY_MS));
    }
  } catch (err) {
    logOnceFailed("look", err);
  }
  return null;
}

async function settleRequest(db: D1Database, once: OnceRequest, answer: Promise<Response>): Promise<void> {
  let reply: string | null = null;
  try {
    const res = await answer;
    if (res.status === 200) reply = await res.clone().text();
  } catch {
    /* the caller gets the exception; here it only means: no reply to store */
  }
  await once.claim;
  if (!once.mine) return;
  try {
    if (reply !== null) {
      await db.prepare("UPDATE leadgen_auction_replies SET reply_json = ? WHERE request_hash = ? AND reply_json IS NULL").bind(reply, once.hash).run();
      return;
    }
  } catch (err) {
    logOnceFailed("store", err); // e.g. a reply over D1's 2 MB: give the row back
  }
  try {
    await db.prepare("DELETE FROM leadgen_auction_replies WHERE request_hash = ? AND reply_json IS NULL").bind(once.hash).run();
  } catch (err) {
    logOnceFailed("delete", err);
  }
}

// POST /lg/auction. The whole work, from the claim to the stored reply, is one promise in waitUntil before any partner is
// asked: a cut connection doesn't stop it. The answer doesn't wait for the storing.
export async function serveLeadgenAuction(c: PublicContext): Promise<Response> {
  const once: OnceRequest = { hash: "", mine: false, claim: null };
  const answer = answerAuction(c, once);
  const settled = settleRequest(c.env.DB, once, answer);
  try {
    c.executionCtx.waitUntil(settled);
  } catch {
    void settled; /* no ExecutionContext (harness) */
  }
  return answer;
}

// The §19 runtime. no-store (§8.3). Non-blocking writes on
// ctx.waitUntil (§28). Never throws into the router.
async function answerAuction(c: PublicContext, once: OnceRequest): Promise<Response> {
  const siteContext = c.get("siteContext");
  // F27 speed guard: every results request records how long it took, how much
  // of it was the database (the same D1 timer the page builds use) and how
  // long the slowest partner took — saved with the result after the response
  // (leadgen_auction_result_log.timing_json). `env` is the request's view of
  // the bindings with the timed database; the after-response writes use
  // c.env, so they never count.
  const startedAt = timingNow();
  const dbTiming = new D1Timing();
  const env: Env = { ...c.env, DB: sessionReadDb(c.env.DB, undefined, dbTiming) };

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return jsonNoStore({ error: "Invalid JSON body" }, 400);
  }
  if (!isRecord(body)) return jsonNoStore({ error: "Invalid JSON body" }, 400);

  const variantId = asString(body["funnel_variant_id"]);
  if (variantId === "") return jsonNoStore({ error: "funnel_variant_id is required" }, 400);

  // P7 anti-leak reverse lookup: a foreign / non-activated variant → 404 (never
  // a cross-tenant config oracle).
  const resolved = await resolveActivatedFunnelByVariant(env, siteContext.siteId, variantId);
  if (resolved === null) return jsonNoStore({ error: "Not Found" }, 404);
  // #13: a reCAPTCHA token is used once. On a switched-on funnel every reply
  // below clears the cookie it came in; a switched-off funnel's replies are unchanged.
  const clearBotToken =
    botCheckSiteKey(c.env, resolved.funnel) !== null && readCookie(c.req.header("Cookie") ?? null, BOT_TOKEN_COOKIE) !== ""
      ? `${BOT_TOKEN_COOKIE}=; Path=/lg/auction; Max-Age=0; SameSite=Strict${new URL(c.req.url).protocol === "https:" ? "; Secure" : ""}`
      : undefined;

  // The variant's auction config. No auction → nothing to run (200, empty).
  const auctionId = resolved.variant.auction_id;
  if (auctionId === null) return jsonNoStore({ status: "no_auction", banners: [], banners_html: "" }, 200, clearBotToken);
  const auction = await loadAuctionRow(env.DB, auctionId);
  if (auction === null) return jsonNoStore({ status: "no_auction", banners: [], banners_html: "" }, 200, clearBotToken);
  const sessionId = asString(body["session_id"]) || readCookie(c.req.header("Cookie") ?? null, "ko_sid") || null;
  const rawAnswers = isRecord(body["answers"]) ? unwrapAnswers(body["answers"]) : {};
  // Reloads change the attempt binding and answer sources within a visit.
  let bodyText: string;
  if (sessionId === null) {
    bodyText = JSON.stringify(body);
  } else {
    const key = { ...body };
    delete key["funnel_attempt_id"];
    delete key["signed_config_token"];
    delete key["page_view_id"];
    key["session_id"] = sessionId;
    key["answers"] = Object.fromEntries(Object.entries(rawAnswers).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
    bodyText = JSON.stringify(key);
  }
  once.claim = claimRequest(c.env.DB, once, bodyText); // T14: beside the reads below
  // #13: the Bot score check runs alongside the reads below (never rejects; undefined = unknown).
  // Only when the switch is on and a token came in (clearBotToken set); otherwise no work at all.
  const botScore = clearBotToken !== undefined
    ? readBotScore(c.env, resolved.funnel, c.req.header("Cookie") ?? null, new URL(c.req.url).hostname)
    : undefined;

  // The signed anti-tamper binding + the UNTRUSTED raw answers. session_id /
  // page_view_id are the POSTed values (04 §4.2 — session_id is v2
  // crypto-bound by the tuple, so a forged session rejects at step 1).
  const funnelAttemptId = asString(body["funnel_attempt_id"]);
  const pageViewId = asString(body["page_view_id"]);
  // Legacy ARRAY shape only for the pre-v2 equality check; the 03 §3.6 Record
  // shape (section_public_id → version) is accepted but NOT equality-checked
  // here — the v2 answer_mapping_hash tuple field is its cryptographic gate.
  const answerMappingVersions = Array.isArray(body["answer_mapping_versions"])
    ? (body["answer_mapping_versions"] as unknown[]).filter((v): v is string | number => typeof v === "string" || typeof v === "number")
    : undefined;
  const auctionConfigVersion =
    typeof body["auction_config_version"] === "string" || typeof body["auction_config_version"] === "number"
      ? (body["auction_config_version"] as string | number)
      : undefined;
  const binding: AntiTamperInput = {
    funnel_variant_id: variantId,
    funnel_attempt_id: funnelAttemptId,
    section_order_hash: asString(body["section_order_hash"]),
    signed_config_token: asString(body["signed_config_token"]),
    ...(answerMappingVersions !== undefined ? { answer_mapping_versions: answerMappingVersions } : {}),
    ...(auctionConfigVersion !== undefined ? { auction_config_version: auctionConfigVersion } : {}),
    session_id: sessionId,
  };

  // F27: the visitor key the engine places the visitor by (session, else the
  // funnel attempt — runAuction's own order), so the visitor's earlier share
  // rides the rules' round trip.
  const bundle = await loadAuctionBundle(env.DB, auction, resolved.variant.id, {
    visitorKey: sessionId !== null && sessionId !== "" ? sessionId : funnelAttemptId,
  });
  const clicked = await loadClickedOffers(env.DB, funnelAttemptId);
  const presentOnlyOfferId = await loadPresentOnlyOfferId(env.DB, funnelAttemptId);
  const requestContext = buildRequestContext(c);
  const score = botScore === undefined ? undefined : await botScore;
  if (score !== undefined) requestContext["bot_score"] = score;
  // Send-only Offers (0068, T8 / D2): the visitor's traffic quality, computed
  // EXACTLY as the click route computes it (runtime-routes.ts /lg/lc): the CF
  // edge signals, the User-Agent, the cookies (ko_internal=1) and the request
  // + Referer URLs. Team and preview traffic never posts a send-only Offer;
  // only clean traffic books or reports one (settleSendOnlyLeads). Every other
  // Offer is unaffected by it.
  const trafficQuality = computeTrafficQuality({
    cf: readCfSignals(c.req.raw),
    userAgent: c.req.header("User-Agent"),
    cookieHeader: c.req.header("Cookie"),
    urls: [c.req.url, c.req.header("Referer") ?? ""],
  });

  // v3.1 §9 (S3-5 + S3-6): run the server-side Maps validate leg (drops invalid
  // ZIPs, gated on the server key) + derive the auction location facet, BEFORE
  // the auction runs — the (possibly filtered) answers feed the engine's
  // re-normalization/payload build, the facet feeds the middle tier of the eval
  // context (declared answer > facet > CF geo).
  const maps = await applyMapsAuctionLegs(env, resolved, rawAnswers);
  // F18: drop vehicle answers whose id isn't in the visitor's vehicle list.
  const checkedAnswers = await applyVehicleAnswerCheck(env, resolved, maps.rawAnswers);

  const pendingCards = dynamicCardBundle(env, resolved, bundle);
  const dynamicCards = pendingCards && await pendingCards;
  // T14: the longest partner wait this auction can have (a share may carry its own timeout and waterfall), plus 5 s.
  const shares = bundleShares(bundle);
  const longest = Math.max(
    longestPartnerWait(auction.timeout_ms, shares.length === 0 ? bundle.waterfalls : undefined),
    ...shares.map((share) => longestPartnerWait(share.settings.timeout_ms, bundle.buckets?.share_rules[String(share.id)]?.waterfalls)),
  );
  const earlier = await earlierReply(c.env.DB, once, bodyText, longest + REPLY_WAIT_EXTRA_MS);
  const tampered = () =>
    jsonNoStore({ error: "auction binding validation failed", traffic_quality_flag: "tampered" }, 422, clearBotToken);
  if (earlier !== null) {
    const verdict = await validateAntiTamper(env, resolved, auction, binding);
    if (!verdict.ok) return tampered();
    return jsonNoStore(JSON.parse(earlier), 200, clearBotToken);
  }
  let result = await runAuction(
    env,
    {
      resolved,
      bundle,
      environment: RUNTIME_ENVIRONMENT,
      binding,
      session_id: sessionId,
      raw_answers: checkedAnswers,
      request_context: requestContext,
      location_facet: maps.locationFacet ?? undefined,
      // 04 §4.7 site 1: the live request feeds the canonical context builder's
      // request/cf slices; the traffic slice comes from the VERIFIED token's
      // landing_url inside the engine. Overrides are NEVER accepted here (B5
      // is the admin Test tool's alone — this public route reads none).
      runtime: { source: c.req.raw, page_view_id: pageViewId },
      clicked,
      present_only_offer_id: presentOnlyOfferId,
      traffic_quality: trafficQuality,
      ...(dynamicCards ? { dynamic_cards: true as const } : {}),
    },
    { dryRun: false },
  );

  // RED LINE 2: a tampered binding is 422 + tampered flag, NO writes.
  if (result.status === "tampered") {
    return tampered();
  }

  let bannersHtml = result.banners_html;
  if (dynamicCards) {
    // "Fill from offer" reads the share the engine used (result.settings).
    const source = reserveSource(bundle, result);
    if (source) {
      result = await fillFromSource(env.DB, source, result, clicked, c.req.raw, resolved);
    }
    bannersHtml = presentCards(auction, result);
  } else if (result.click_hide) {
    // #11 L-K11: "When nothing else is left" cards wait hidden on a classic page too.
    bannersHtml = presentEmptyReserves(auction, result);
  }

  // F11 — "Redirect to offer" → "After the offer is shown": the engine set
  // the open instruction (the first matching "After" rule whose Offer has a
  // card here, visitor inside its "Redirect %" draw). The normal cards are wrapped into the
  // redirect screen (the banner or the animation only, in the look of the
  // funnel Template's "L · Redirect"); the page shell's small redirect script
  // runs the countdown and clicks the card's own link. Built BEFORE the writes
  // and telemetry below so they match what the page really gets. Fail-open
  // twice: the look read and the render each fall back — a results page never
  // fails because of a redirect screen. When no screen can be built, the
  // visitor gets today's page: the instruction is dropped from the reply and
  // the two redirect events are not sent (nothing opened). The result-log
  // record keeps "opened" — the visitor was assigned to that half — so the
  // read-out stays an honest comparison of the two halves as assigned.
  if (result.redirect_after !== undefined) {
    let look: RedirectLook | null = null;
    try {
      look = await loadRedirectLook(env, resolved);
    } catch (err) {
      console.warn(
        JSON.stringify({ event: "leadgen_redirect_look_read_failed", error: err instanceof Error ? err.message : String(err) }),
      );
      look = null;
    }
    let screen: string | null = null;
    try {
      const out = renderRedirectScreen({ banners_html: bannersHtml, instruction: result.redirect_after, look });
      if (out !== bannersHtml) screen = out;
    } catch (err) {
      console.warn(
        JSON.stringify({ event: "leadgen_redirect_screen_failed", error: err instanceof Error ? err.message : String(err) }),
      );
    }
    if (screen !== null) {
      bannersHtml = screen;
    } else {
      console.warn(
        JSON.stringify({ event: "leadgen_redirect_screen_not_shown", rule_id: result.redirect_after.rule_public_id }),
      );
      delete result.redirect_after;
      result.events = result.events.filter(
        (e) => e.event_type !== "redirect_rule_triggered" && e.event_type !== "direct_offer_redirect",
      );
    }
  }

  // Send-only Offers (0068, D7 + D13): book each accepted CPL lead's fixed
  // price once per funnel attempt and Offer, and claim the once-only
  // lead_sent event of every accepted lead — AWAITED before the reply
  // (GUARDRAILS C-009: the claim is the next retry's dedupe input), never on
  // waitUntil. settleSendOnlyLeads never throws and logs every failure; the
  // visitor gets the page either way. The attempt id is the anti-tamper-
  // verified one (runAuction step 1 passed).
  let leadSentEvents: LeadgenEvent[] = [];
  if (result.send_only_accepted !== undefined && result.send_only_accepted.length > 0) {
    try {
      const settled = await settleSendOnlyLeads(env.DB, result.send_only_accepted, {
        funnel_attempt_id: funnelAttemptId,
        traffic_quality: trafficQuality,
        now: new Date(),
      });
      leadSentEvents = settled.events;
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "leadgen_send_only_settle_failed",
          funnel_attempt_id: funnelAttemptId,
          auction_instance_id: result.auction_instance_id,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }

  // F27 speed guard: the request's timings, saved with the result. total_ms
  // runs to here (everything after is the reply itself and after-response
  // work); partner_ms is the slowest partner's answer.
  if (result.result_log_row !== null) {
    if (score !== undefined) result.result_log_row.bot_score = score;
    try {
      let partnerMs: number | null = null;
      for (const row of result.provider_log_rows) {
        if (typeof row.latency_ms === "number" && Number.isFinite(row.latency_ms)) {
          partnerMs = Math.max(partnerMs ?? 0, row.latency_ms);
        }
      }
      result.result_log_row.timing_json = JSON.stringify({
        total_ms: Math.round(elapsedMs(startedAt)),
        db_ms: Math.round(dbTiming.wallMs),
        db_round_trips: dbTiming.rounds,
        db_calls: dbTiming.calls,
        partner_ms: partnerMs,
        partners: result.provider_log_rows.length,
        buckets: bundle.buckets !== undefined,
        buckets_db_ms: bundle.buckets !== undefined ? Math.round(bundle.buckets.db_ms * 100) / 100 : null,
      });
    } catch {
      // a timing record never breaks the response
    }
  }

  // §28 non-blocking, fail-open writes: result log + redacted provider log + the
  // AES debug_ref blob (RED LINE 1). Registered on ctx.waitUntil; a harness
  // without an ExecutionContext lets the promise settle on its own.
  const writes = persistAuctionResult(c.env, result).catch(() => {
    /* fail-open (§28): a write failure never breaks the response */
  });
  try {
    c.executionCtx.waitUntil(writes);
  } catch {
    void writes;
  }

  // 10 §10.2: the SERVER emits the auction-path telemetry (auction_start,
  // per-offer request/response/timeout/error, carrier_eligible/filtered,
  // filled/unfilled — §5.4-stamped). Clients never own auction truth.
  // Fail-open like every beacon (emitLeadgenRecords no-ops without stream).
  // OWNER 2026-10-08: each event also carries the frame template that renders
  // this funnel (+ the quote / funnel names), resolved on waitUntil AFTER the
  // response (cached D1 lookups) — a lookup failure only leaves them "".
  let telemetryCtx: { waitUntil(p: Promise<unknown>): void } | undefined;
  try {
    telemetryCtx = c.executionCtx;
  } catch {
    telemetryCtx = undefined; /* no ExecutionContext (harness) ⇒ no telemetry, as before */
  }
  if (telemetryCtx === undefined && leadSentEvents.length > 0) {
    console.error(
      JSON.stringify({
        event: "leadgen_send_only_lead_sent_not_emitted",
        reason: "no_execution_context",
        funnel_attempt_id: funnelAttemptId,
        offer_ids: leadSentEvents.map((e) => e.offer_id),
      }),
    );
  }
  if (telemetryCtx !== undefined) {
    const env = c.env;
    // + the send-only lead_sent events claimed above (same pipeline).
    const events = [...result.events, ...leadSentEvents];
    const telemetry = (async () => {
      try {
        const names = await resolveLeadgenFunnelNames(env.DB, {
          quote_id: resolved.quote.public_id,
          funnel_id: resolved.funnel.public_id,
          funnel_variant_id: resolved.variant.public_id,
        });
        for (const e of events) {
          if (e.quote_name === "") e.quote_name = names.quote_name;
          if (e.funnel_name === "") e.funnel_name = names.funnel_name;
          e.template_id = names.template_id;
          e.template_name = names.template_name;
        }
      } catch {
        /* fail-open: the events go out without the names */
      }
      const sends: Promise<unknown>[] = [];
      emitLeadgenRecords(env, { waitUntil: (p) => void sends.push(p) }, events);
      await Promise.all(
        sends.map((p) =>
          Promise.resolve(p).catch((err: unknown) => {
            // Send-only (0068): a lead_sent event is sent ONCE (its booking
            // claim is already taken), so a lost send must leave a trace the
            // ledger can be reconciled against. Other events stay fail-open.
            if (leadSentEvents.length > 0) {
              console.error(
                JSON.stringify({
                  event: "leadgen_send_only_lead_sent_emit_failed",
                  funnel_attempt_id: funnelAttemptId,
                  offer_ids: leadSentEvents.map((e) => e.offer_id),
                  error: err instanceof Error ? err.message : String(err),
                }),
              );
            }
            return undefined;
          }),
        ),
      );
    })().catch(() => {
      /* fail-open: telemetry never breaks the auction response */
    });
    try {
      telemetryCtx.waitUntil(telemetry);
    } catch {
      void telemetry;
    }
  }

  // 03 §3.6 response: banners_html (existing) + auction_result_id +
  // banner_render_id + impressions[] (R7 — the server half the client engine
  // beacons on viewability) + unfilled?:true.
  const unfilled = result.status === "unfilled" || result.status === "no_bid";
  const go =
    result.status === "redirect" && result.redirect !== null
      ? await redirectDestination(c.env.DB, result.redirect, {
          funnel_attempt_id: funnelAttemptId,
          auction_instance_id: result.auction_instance_id,
        })
      : null;
  return jsonNoStore(
    {
      status: result.status,
      auction_instance_id: result.auction_instance_id,
      auction_result_id: result.auction_result_id,
      banner_render_id: result.banner_render_ids[0] ?? "",
      banners_css: result.banners_css,
      banners_html: bannersHtml,
      banners: result.banners.map((b) => ({
        slot: b.slot,
        carrier_key: b.carrier_key,
        offer_public_id: b.offer_public_id,
        source: b.source,
        bid: b.bid,
        click_url: b.click_url,
      })),
      impressions: result.impression_rows,
      unfilled_reason: result.explain.unfilled_reason,
      ...(unfilled ? { unfilled: true as const } : {}),
      // Send-only (0068): no card, an accepted lead — banners_html is the
      // Offer's non-clickable banner and the reply is a normal "ok".
      ...(result.fill_reason !== undefined ? { fill_reason: result.fill_reason } : {}),
      ...(result.redirect !== null ? { redirect: result.redirect } : {}),
      ...(go !== null ? { go } : {}),
      // F11: the open instruction itself (the screen above already carries
      // what the page needs; this is the record of it).
      ...(result.redirect_after !== undefined ? { redirect_after: result.redirect_after } : {}),
    },
    200,
    clearBotToken,
  );
}
