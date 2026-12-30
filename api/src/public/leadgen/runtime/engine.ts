// LeadGen runtime — engine orchestrator (fix-contract v2.4 03 §3.2 engine.ts
// row; lifecycle §3.5 steps 1–8; preview duties 09 §9.1; A/B dims 10 §10.4).
//
// BUNDLE ENTRY: scripts/build-leadgen-runtime.ts esbuilds THIS file (IIFE,
// es2019, minified) into engine-bundle.generated.ts, served at
// GET /lg/runtime/{LEADGEN_TEMPLATE_VERSION}.js. The auto-boot at the bottom
// is guarded by typeof checks so importing this module under node stays
// inert (vitest tests the DOM-free cores directly; THIS module is exercised
// by the Group-1 Playwright suite).
//
// Shell contract consumed (03 §3.2 serve.ts row — a sibling slice renders it):
//   * <script type="application/json" id="lg-config"> — LeadgenPublicConfig;
//   * window.__LG_ATTEMPT_P__ — optional first attempt GET started in the head;
//   * window.__LG_ASSIGNMENT__ — per-request A/B dims (bucket null; the
//     client recomputes it via the ab-hash.ts §16.2 contract, see
//     computeAssignmentBucket);
//   * window.__LG_PREHYDRATE_QUEUE__ — clicks queued by the inline stub
//     before hydration; REPLAYED on init;
//   * sections server-rendered as [data-lg-section] blocks with §3.3 hooks;
//   * `data-lg-preview="1"` → preview mode (09 §9.1): real beacons suppressed
//     (would-fire events postMessage'd to the parent for the Studio panel),
//     auction call disabled, validation/dependencies/state identical.
//
// 03 §3.9 hard boundaries: no framework; no localStorage (sessionStorage
// only); no non-/lg network calls; GA4 untouched; no Listicles state.

import { attr, attrIf, isArray, isEl, isInput, isStr, near, qs, qsa, setAttr, txt } from "./short";
import {
  flattenGridChildren,
  LgStateStore,
  scanForRestorableSnapshot,
  storageKeyForAttempt,
  type LgAnswerEntry,
  type LgBindingTuple,
  type LgComponentConfig,
  type LgConditional,
  type LgPublicConfig,
  type LgSectionConfig,
  type LgStorageAdapter,
} from "./state";
import {
  conditionMet,
  buildCtxFields,
  evaluateComponents,
  hiddenAnswerFields,
  visibleSectionIndexes,
  type LgConditionGroup,
  type LgDependencyState,
} from "./dependencies";
import { formatKindFor, normalizeUsPhone, validateSection } from "./validation";
import { LgBeaconClient, ulidLike, type LgSendFn, type LgEnvelopeBase } from "./events";
import * as render from "./render";
import { INPUT_SEL } from "./render";
import { wireMapsFields } from "./maps";
import {
  observeImpressions,
  postAuction,
  type LgAuctionRequest,
  type LgAuctionResponse,
} from "./auction-client";
import { lgSearch, vehicleNames, vehicleQs, vehicleScan } from "./vehicle";
/*LG_DYN*/ import type { LgDynEngineApi, LgDynRuntime, LgDynSection } from "../dynamic/client/hooks";
import type { PublicConnectorsPlan } from "../dynamic/l11/shared/project";
import { validateValue, type LgSectionValidationFailure } from "./validation";
import type { PopupSection } from "../dynamic/l7/client/popup";
import { usesVariableSettings } from "../dynamic/l1/client/rules"; /*END_LG_DYN*/
/*LG_DYN*/ if (__LG_DYN__) {
  var dynamic = (window as unknown as { __LG_DYN__?: LgDynRuntime }).__LG_DYN__!;
} /*END_LG_DYN*/

export const LG_ENGINE_VERSION = "25"; // tracks LEADGEN_TEMPLATE_VERSION (cache-keys.ts)

const LG_ATTEMPT_URL = "/lg/attempt";
const SESSION_COOKIE = "ko_sid";
const SESSION_COOKIE_MAX_AGE = 1800; // listicle runtime.ts convention
const ANSWER_CHANGE_DEBOUNCE_MS = 400;
// §3.5.8: retry ×2 with backoff, then the inline notice.
const ATTEMPT_RETRY_DELAYS_MS = [800, 2400];
const AUCTION_RETRY_DELAYS_MS = [1000, 3000];
const FRIENDLY_ERROR =
  "We're having trouble loading the next step. Please check your connection and try again.";

// §4.2 (P6 S6.3 FIX-FIRST closure — MAJOR): the FULL non-answer-producing type
// class, used by hiddenFields() below to keep chrome/control/affordance/layout
// nodes from counting as "owners" of an internal_field for dependency-hiding
// purposes. Server parity: answers.ts fieldsOf drops this WHOLE class
// unconditionally (`if (produces === null) return [];`) — never one named
// type — and content-schema.ts's own save-gate comment (~:2959) says it
// straight: "Non-producing nodes (ValidationError, HelperText, …) legitimately
// REFERENCE a question's internal_field" (its uniqueness gate is
// `catalog.produces !== null`, nothing narrower), so ANY of these 29 types can
// be authored bound to a producing field's internal_field and reach save (a
// real POST /sections accepts it). The ORIGINAL closure-round fix here
// filtered only `type === "ValidationError"`, which under-covered the class —
// e.g. an always-visible HelperText bound to a hidden field's internal_field
// leaked that field's default into the auction projection exactly like
// ValidationError did (reviewer-reproduced MAJOR).
//
// This is a literal, NOT an import of registry.ts's COMPONENT_CATALOG (a
// ~27KB catalog of props/validation/capabilityExample text that would blow
// the engine's byte cap) — its membership is instead PINNED to the registry
// by a dedicated vitest coherence test (test/leadgen-rework-runtime.test.ts,
// "non-producing type list == registry produces===null") that imports
// COMPONENT_CATALOG directly (registry.ts has zero imports/worker-type refs,
// so it type-checks under tsconfig.runtime.json — confirmed by probe) and
// fails the build the instant a new produces:null type is added to the
// registry without a matching update here. R2 P1 §① closes exactly that: the
// registry's QuestionGrid entry is `produces: null` (the container itself
// answers no field) — this list was not updated when that entry landed
// (S1a, registry.ts only), so the coherence test failed the instant this
// slice touched engine.ts. Adding it here is a defense-in-depth no-op for
// hiddenFields() specifically (flattenGridChildren, state.ts, already
// removes the container from `section.components` at construction — by the
// time hiddenFields() filters this list, no "QuestionGrid" entry is ever
// present to filter), kept for the SAME reason every other produces:null
// type is listed: coherence with the registry, not live behavior here.
export const NON_ANSWER_PRODUCING_TYPES: readonly string[] = [
  "ProgressBar", "HeaderLogo", "BackButton", "DisclosureLink", "StepIndicator",
  "CategoryLabel", "QuestionHeadline", "Subheadline",
  "ContinueButton", "AutoAdvanceButton",
  "ReassuranceBadge", "SuccessState", "SecureFormBadge", "TrustBar", "LogoStrip",
  "HelperText", "ValidationError", "LegalNote", "TextBlock", "ImageBlock",
  "Stack", "GridContainer", "Columns", "CardPanel", "BackgroundPanel", "Spacer",
  "HeaderBar", "FooterBar", "QuestionGrid",
];

// ---------------------------------------------------------------------------
// Browser adapters (kept OUT of the DOM-free cores)
// ---------------------------------------------------------------------------

function readCookie(name: string): string {
  try {
    const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
    if (m === null) return "";
    try {
      return decodeURIComponent(m[1] || "");
    } catch {
      return m[1] || "";
    }
  } catch {
    return "";
  }
}

function randBytes(n: number): Uint8Array {
  const bytes = new Uint8Array(n);
  try {
    crypto.getRandomValues(bytes);
  } catch {
    for (let i = 0; i < n; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

// ko_sid: read the readable session cookie (Path=/, Max-Age=1800,
// SameSite=Lax — NOT httpOnly; experiment-pick.ts/listicle runtime
// convention); mint + set it when absent, exactly like the listicle client.
function resolveSessionId(): string {
  const existing = readCookie(SESSION_COOKIE);
  if (existing !== "") return existing;
  let sid = "";
  try {
    sid = crypto.randomUUID();
  } catch {
    sid = `ko-${Date.now().toString(36)}-${ulidLike(Date.now(), randBytes).slice(10).toLowerCase()}`;
  }
  try {
    document.cookie = `${SESSION_COOKIE}=${encodeURIComponent(sid)};path=/;max-age=${SESSION_COOKIE_MAX_AGE};SameSite=Lax`;
  } catch {
    /* cookie write best-effort */
  }
  return sid;
}

// 11 §11.2 history_fallback leg: true iff document.referrer is a same-origin
// URL (the only case a browser history.back() stays on this site). Guarded —
// a malformed referrer / sandboxed context yields false, never a throw.
function sameOriginReferrer(): boolean {
  try {
    const ref = document.referrer;
    return ref !== "" && new URL(ref).origin === location.origin;
  } catch {
    return false;
  }
}

// sessionStorage behind the adapter (private-mode access can throw — every
// call is guarded; a throwing storage degrades to "no persistence").
function sessionStorageAdapter(): LgStorageAdapter {
  return {
    get(key) {
      try {
        return window.sessionStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        window.sessionStorage.setItem(key, value);
      } catch {
        /* quota/privacy → volatile state */
      }
    },
    remove(key) {
      try {
        window.sessionStorage.removeItem(key);
      } catch {
        /* ignore */
      }
    },
    keys() {
      try {
        const out: string[] = [];
        for (let i = 0; i < window.sessionStorage.length; i++) {
          const k = window.sessionStorage.key(i);
          if (k !== null) out.push(k);
        }
        return out;
      } catch {
        return [];
      }
    },
  };
}

// Real transport: navigator.sendBeacon first (survives unload), fetch
// keepalive fallback (03 §3.2 events.ts row).
function browserSender(): LgSendFn {
  return (url, body) => {
    try {
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        const blob = new Blob([body], { type: "application/json" });
        if (navigator.sendBeacon(url, blob)) return true;
      }
    } catch {
      /* fall through to fetch */
    }
    try {
      return fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        keepalive: true,
        body,
      }).then(
        (res) => res.ok || res.status === 204,
        () => false,
      );
    } catch {
      return false;
    }
  };
}

// Preview transport (09 §9.1): would-fire events go to the parent frame for
// the Studio "events that would fire" panel — NEVER to production ingest
// (10 §10.5). Message shape: { type: "lg-preview-event", events: [...] }.
function previewSender(): LgSendFn {
  return (_url, body) => {
    try {
      let events: unknown = [];
      try {
        events = (JSON.parse(body) as { events?: unknown }).events || [];
      } catch {
        events = [];
      }
      window.parent.postMessage({ type: "lg-preview-event", events }, "*");
      return true;
    } catch {
      return true; // preview transport never retries
    }
  };
}

// §16.2 client bucket recomputation (10 §10.4) — MUST equal ab-hash.ts
// abBucket: SHA-256 over `${test_id}:${revision}:${session_id}`, first 4
// digest bytes as a big-endian uint32, % 10000. crypto.subtle unavailable /
// failing → null (bucket rides as "" — never a wrong value).
export async function computeAssignmentBucket(
  abTestId: string,
  revision: number,
  sessionId: string,
): Promise<number | null> {
  try {
    const data = new TextEncoder().encode(`${abTestId}:${revision}:${sessionId}`);
    const digest = await crypto.subtle.digest("SHA-256", data);
    return new DataView(digest).getUint32(0) % 10000;
  } catch {
    return null;
  }
}

type LgAcquisitionKey =
  | "utm_source"
  | "utm_medium"
  | "utm_content"
  | "fbclid"
  | "cpc"
  | "placement"
  | "sub1"
  | "sub2"
  | "sub3"
  | "sub4"
  | "sub5";

function acquisitionParams(search: string): Partial<Record<LgAcquisitionKey, string>> {
  const out: Partial<Record<LgAcquisitionKey, string>> = {};
  try {
    const params = new URLSearchParams(search);
    const keys: LgAcquisitionKey[] = [
      "utm_source",
      "utm_medium",
      "utm_content",
      "fbclid",
      "cpc",
      "placement",
      "sub1",
      "sub2",
      "sub3",
      "sub4",
      "sub5",
    ];
    for (const key of keys) {
      const v = params.get(key);
      if (v !== null && v !== "") out[key] = v;
    }
  } catch {
    /* malformed search → no acquisition dims */
  }
  return out;
}

// ---------------------------------------------------------------------------
// /lg/attempt (§3.5.1 / §3.8) — vid + u ALWAYS (u persists the original
// landing traffic params server-side), no-store, retry ×2 (§3.5.8).
// ---------------------------------------------------------------------------

// Round-4 P3a (D-3): one resolved slot winner off the /lg/attempt page_plan
// echo (attempt.ts ResolvedSlotWinner, mirrored locally — runtime/ stays
// dependency-free). slot_id rides as a NUMBER on the wire (resolver.ts's
// plain internal id); the engine stringifies it for the analytics dim.
interface LgPlanWinner {
  page_id: string;
  slot_id: number;
  section_public_id: string;
  assignment_reason: string;
}

interface LgAttempt {
  funnel_attempt_id: string;
  signed_config_token: string;
  // The session id the server BOUND into the signed tuple (echoed by
  // /lg/attempt — minted server-side when the ko_sid cookie was absent, e.g.
  // cookie-blocked visitors). The engine must use EXACTLY this value for
  // /lg/auction or the v2 session binding rejects (422 tampered).
  session_id?: string;
  expires_at?: number;
  // 10C conditional-display ctx the server MAY echo (visitor geo/device) for
  // __state/__device rules — tolerant of absence (the emitting server leg is a
  // P3/P4 seam; until then a rule on those keys is fail-closed). Merged only
  // into the evaluation map, NEVER sent back to /lg/auction. Always present
  // (parseAttemptCtx returns {} rather than a null/undefined this.ctx would
  // need an extra branch to distinguish from its OWN {} default).
  ctx: { state?: string; device?: string };
  // Round-4 P3a: the resolved page plan (flat, per-slot winners) — ABSENT
  // for a legacy/no-page-model funnel (byte-identical fallback: every
  // section counts as its own page, exactly pre-P3a).
  page_plan?: LgPlanWinner[];
  // Round-4 P4a (D-2): the ANCHOR section_public_id of every page at which to
  // POST /lg/ck (a mid-funnel routing rule's fields are all known
  // there) — the anchor is always `currentSection()`'s id when that page is
  // entered (P3a same-screen-page model), so the gate is a direct membership
  // check, no page-number lookup. ABSENT/empty when the variant has no
  // checkpoint-plane routing rules. Short key `cps` (see attempt.ts FunnelAttempt.cps).
  cps?: string[];
  // Round-4 P4a-adj (P5a runtime seam #1): the SERVER-evaluated conditional-CTA
  // verdict (attempt.ts FunnelAttempt.cc) — the ids of frame cta_slots[] whose
  // `condition` currently matches. The engine never evaluates a condition
  // itself; it only applies this id list (applyCtaVerdict).
  cc?: string[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

// Tolerant parse of the OPTIONAL /lg/attempt ctx echo (10C). Only non-empty
// string state/device are adopted; anything else (or absence) yields {} —
// byte-lean unconditional adoption (this.ctx's own default IS {}, so a
// null/undefined distinction here bought nothing) — so __state/__device stay
// fail-closed.
function parseAttemptCtx(raw: unknown): { state?: string; device?: string } {
  const r = (raw || {}) as Record<string, unknown>;
  const out: { state?: string; device?: string } = {};
  for (const key of ["state", "device"] as const) {
    const value = r[key];
    if (isStr(value) && value) out[key] = value;
  }
  return out;
}

// The shell hands off parsed JSON. Both transports use the same validation.
async function fetchAttemptOnce(funnelVariantId: string, first = false): Promise<LgAttempt | null> {
  try {
    const shell = window as Window & { __LG_ATTEMPT_P__?: { vid: string; p: Promise<unknown> } };
    const shared = first && shell.__LG_ATTEMPT_P__;
    let raw: unknown;
    if (shared && shared.vid === funnelVariantId) {
      delete shell.__LG_ATTEMPT_P__;
      raw = await shared.p;
    } else {
      const url = `${LG_ATTEMPT_URL}?vid=${encodeURIComponent(funnelVariantId)}&u=${encodeURIComponent(location.href)}`;
      const res = await fetch(url, {
        method: "GET",
        headers: { accept: "application/json" },
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!res.ok) return null;
      raw = await res.json();
    }
    if (!raw || typeof raw !== "object") return null;
    const { funnel_attempt_id, signed_config_token, session_id, expires_at, ctx, page_plan, cps, cc } =
      raw as Partial<LgAttempt>;
    if (!isStr(funnel_attempt_id) || !funnel_attempt_id) return null;
    return {
      funnel_attempt_id,
      signed_config_token: isStr(signed_config_token) ? signed_config_token : "",
      session_id: isStr(session_id) && session_id ? session_id : undefined,
      expires_at: typeof expires_at === "number" ? expires_at : undefined,
      ctx: parseAttemptCtx(ctx),
      page_plan: isArray(page_plan) && page_plan.length ? page_plan : undefined,
      cps: isArray(cps) ? cps : undefined,
      cc: isArray(cc) ? cc : undefined,
    };
  } catch {
    return null;
  }
}

// Round-4 P4a (D-2): POST /lg/ck (no-store, same-origin). The server
// FIRST validates the signed binding (422 on tamper → treated as no switch);
// on a route match it returns the re-issued binding + target plan + resume.
// Any failure → null (the engine continues the current plan unrouted — fail-
// open for UX; the server re-derives the routing authoritatively at auction).
// Short wire keys (see maybeSwitch): sw=switched, k=re-issued token, v=target
// funnel_variant_id, so=section_order_hash, cv=content_version, ar=the
// routing_rule:<hash> assignment_reason (already server-computed; the client
// adopts it verbatim for post-switch analytics — 07 §16.3/P4a "completion
// belongs to the variant serving the last page"), pp=target page plan,
// r=resume section_public_id ("" => auction). A discriminated union so TS
// narrows every switch field to a required value after the `sw !== true`
// guard — no runtime `?? default` fallbacks (byte-lean; the server contract
// always emits them on a switch).
type LgCheckpointResult =
  | { sw: false; cc?: string[] }
  | { sw: true; k: string; v: string; so: string; cv: number; ar: string; pp: LgPlanWinner[]; r: string; cc?: string[] };

async function fetchAttemptWithRetry(funnelVariantId: string): Promise<LgAttempt | null> {
  let attempt = await fetchAttemptOnce(funnelVariantId, true);
  for (const delay of ATTEMPT_RETRY_DELAYS_MS) {
    if (attempt !== null) break;
    await sleep(delay);
    attempt = await fetchAttemptOnce(funnelVariantId);
  }
  return attempt;
}

// LeadGen Rework §6.9 — the compiled MASK contract a phone field carries when
// the author set a digit-group format (config-dto buildPhoneContract →
// client_validation.phone.{scaffold,digit_count}). Absent (legacy preset /
// no phone_format) ⇒ null, so a legacy phone keeps the no-mask save path
// (normalizeUsPhone; X09: 10 digits on the US check). Module-level (no `this`) so it is byte-cheap at each call.
function phoneMask(component: LgComponentConfig | null): { scaffold: string; count: number } | null {
  if (component === null) return null;
  const cv = component.client_validation;
  const phone = cv !== undefined && cv !== null ? (cv as Record<string, unknown>)["phone"] : undefined;
  if (phone === null || typeof phone !== "object") return null;
  const scaffold = (phone as Record<string, unknown>)["scaffold"];
  const count = (phone as Record<string, unknown>)["digit_count"];
  return isStr(scaffold) && scaffold !== "" && typeof count === "number"
    ? { scaffold, count }
    : null;
}

// Fill a mask scaffold ("(___) ___-____") left-to-right with `digits`: each
// "_" is a digit slot (content-schema parsePhoneMaskPattern, M8), every other
// char is a literal kept verbatim. Returns the display text + the caret index
// of the FIRST still-empty slot (§6.9 "caret always at the first empty slot";
// scaffold length when every slot is filled).
function fillMaskScaffold(scaffold: string, digits: string): { text: string; caret: number } {
  let text = "";
  let di = 0;
  let caret = -1;
  for (let i = 0; i < scaffold.length; i++) {
    const ch = scaffold.charAt(i);
    if (ch === "_") {
      if (di < digits.length) {
        text += digits.charAt(di);
        di++;
      } else {
        if (caret === -1) caret = text.length;
        text += "_";
      }
    } else {
      text += ch;
    }
  }
  return { text, caret: caret === -1 ? text.length : caret };
}

// What a typed text is stored as (a masked phone: applyPhoneMask instead).
// m12: ZIP-format inputs STORE the trimmed value at capture (" 90210" →
// "90210") so the client-passing answer also passes the server's strict
// /^\d{5}$/ — validation semantics on either side stay unchanged.
// PC-A4 (P4b): a VALID phone stores its normal form, only on pass — an invalid
// entry keeps the raw text so the visitor sees what they typed alongside the
// (now visible) error. Idempotent.
// X09 (owner, 2026-10-20 + 2026-11-08): a valid US/Canada answer on the
// default US check (no phone_format, or the 'nanp' preset — the only
// 'digits' contract a US number can pass) is stored as its 10
// national digits, never with "+1"; "+1" is added per Offer field by
// the payload Output format "Phone with country code"
// (formatPhoneE164). The 'e164_intl' preset and custom rules keep the
// E.164 form exactly as before (owner decision 2026-11-08).
function asStored(component: LgComponentConfig | null, value: unknown): unknown {
  if (!component || !isStr(value)) return value;
  const kind = formatKindFor(component);
  if (kind === "zip") return value.trim();
  const us = kind === "phone" ? normalizeUsPhone(value) : null;
  if (us === null) return value;
  const c = (component.client_validation || {})["phone"] as { normalize?: unknown } | undefined;
  return c && c.normalize !== "digits" ? "+1" + us : us;
}

// X131: did the visitor change this field before the script ran, or did the
// browser put the text back? A browser that can't tell (no such property or
// selector: it throws) counts as put back. A tap alone also makes the box the
// active one: without one `input` event on the page nothing was typed.
function typedIn(input: Element): boolean {
  try {
    return navigator.userActivation.hasBeenActive &&
      (input === document.activeElement && (performance.eventCounts as unknown as Map<string, number> | undefined)?.get("input") !== 0 || input.matches(":user-valid,:user-invalid"));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// §6.8 sliders — the MOVING half (R2 P4 S4b)
//
// S4a painted the five types' anatomy (presets.ts) and their CSS (styles.ts);
// the `single` and `stepper` shapes already move for free (the native input
// overlays its own track → `input` → render.updateRangeDisplay writes the fill
// width + `.lg-range-value` text, and the fill's child `.lg-range-handle`
// rides that width). The two shapes below have geometry the single-value
// updater cannot express, so the engine owns it:
//
//   from_to / dual_range — ONE track, TWO real range inputs. The fill must span
//     BETWEEN the two values (left AND width) and each handle's pill must read
//     its OWN handle. render.updateRangeDisplay is single-value (it writes
//     width from one input and would collapse the span), so these types are
//     routed here INSTEAD of it.
//   radial — the arc + ring handle are driven by ONE custom property,
//     `--lg-deg` on `.lg-range-radial-outer` (styles.ts: the conic-gradient
//     stop AND the handle's rotate() both read it). S4a's centre-value fix
//     made the CENTRE follow the value; this makes the ARC follow it too.
// ---------------------------------------------------------------------------

// Every numeric slider attribute is server-rendered (presets.ts always emits
// min/max/step); `|| fallback` covers a missing attr AND an empty one.
function attrNum(el: Element, name: string, fallback: number): number {
  return Number(attr(el, name) || fallback);
}

const ARIA_NOW = "aria-valuenow";
const AUCTION = "data-lg-auction";
const SEL_DIAL = ".lg-range-radial-outer";
const SEL_OTHER = "[data-lg-other-panel]";
// Links and typing boxes (a list opens, it answers nothing by itself).
const NO_ANSWER = "a[href],textarea,select,input:not([type=range]):not([type=checkbox]):not([type=radio])";

// R2 P4 FIX-FIRST-2 (N-1): true ONLY while the dispatch in flight is an `input`
// event — the visitor is mid-keystroke. F-1 made syncDualRange mirror the
// clamped value into every from_to box INCLUDING the one being typed into, so
// the one-step anti-deadlock clamp was committed into that box on each
// keystroke and the caret jumped behind it: with From=35000, typing "6" rewrote
// the To box to "40000", the next "0" made "400000" → clamped to the max, and
// 60000 became unreachable (the buyer got 100000). The box being typed into is
// therefore left alone WHILE typing and reconciled on `change` (blur/Enter —
// the SAME listener, with typing back to false), which is where F-1's guarantee
// is observable: at COMMIT the box, the rails, the pills and the recorded
// answer all agree. Every other surface — rails, aria, pills, fill, and the
// RECORDED answer — still carries the clamped value on every keystroke, so a
// mid-typing submit can never bill an unclamped number. Module scope, like
// dialDrag: one engine per page, and it is set and cleared around a single
// synchronous handleInputEvent call.
let typing = false;

// CLAMP RULE (from_to + dual_range): the MOVED control yields to its
// neighbour, which NEVER moves — so min <= max always holds (no crossing) and
// handleInputEvent, which records ONLY the moved control's field, can never
// leave a moved neighbour showing a number the store and the /lg/auction body
// do not carry. How far it yields depends on HOW it was moved (P8-5 J1):
//
//   RAIL (both dual_range handles, plus from_to's two rails) — the dragged
//     handle stops ONE `step` short of its neighbour. A rail's value is always
//     on the browser's own step grid, so one-step-short IS the no-crossing rule
//     there. P8-6 S2 narrows it to exactly that: a handle CROSSING its
//     neighbour stops a step short, a handle already SITTING on its neighbour
//     (only reachable through a zero-gap typed commit) stays put instead of
//     being shoved a step away from a number the visitor typed. See `gap`.
//   TYPED number box (from_to only — dual_range is handles-only) — the gap is
//     ZERO: `step` is the RAIL's granularity, never a constraint on a number a
//     visitor typed. Measured on the live funnel (min="0" max="100000"
//     step="5000"): the one-step gap turned a typed max of 40 into 5000 in the
//     box AND in the POST /lg/auction body, and a typed max of 100 against a
//     typed min of 20000 into 25000 — above the visitor's own min. Now only a
//     REAL ordering conflict (typed max below the current min, or typed min
//     above the current max) corrects anything, and it corrects to the
//     neighbour's exact value — the nearest legal number, not one step past it.
//     That correction is never silent: the box, the rail, the pill and the
//     recorded answer all move to it together at commit (F-1 below).
//
// A ZERO gap DOES put the two thumbs on one pixel, and one `step` of gap is
// often narrower than a thumb anyway (28px), so the one-step rule never bought
// pointer separation either: measured on the live funnel, a typed max of 40
// leaves both rails reading 0 with both handle boxes at x=463..491, and before
// P8-6 Q4 a real drag started on the MIN handle moved the MAX (40 -> 50000 on
// the wire) because the two rails tie on z-index and DOM order gave the press
// to the max. Pointer separation is NOT this function's job and never was: the
// track is partitioned between the two rails at the midpoint of --lg-a/--lg-b
// OR the min thumb's right edge, whichever is further right, so a COINCIDENT
// pair — one circle, no pixel-based answer — belongs to the min alone
// (styles.ts clips the max rail's hit area; P8-6 S2 corrects Q4's plain
// midpoint, which at coincidence still handed the shared centre to the max).
// That is why those two properties are published on the WRAP below rather
// than on the fill. What IS this function's job is making the press the min
// then receives harmless — see `gap`.
//
// Returns the value of the moved control so handleInputEvent records what the
// pair agreed on, never a raw crossing value; null = not a two-handle slider
// (caller falls back to updateRangeDisplay).
export function syncDualRange(wrap: Element, moved: HTMLInputElement): string | null {
  const rail = qsa(wrap, ".lg-range-input-dual") as unknown as HTMLInputElement[];
  const hi = rail[1];
  // A cleared from_to number field is left alone (never re-filled mid-typing).
  if (hi === undefined || moved.value === "") return null;
  const lo = rail[0] as HTMLInputElement;
  // from_to's two labelled number fields (the ONLY .lg-input inside a two-handle
  // wrapper); dual_range is handles-only, so this list is empty there.
  const num = qsa(wrap, ".lg-input") as unknown as HTMLInputElement[];
  const min = attrNum(lo, "min", 0);
  const max = attrNum(lo, "max", 100);
  const step = attrNum(lo, "step", 1);
  const top = moved === hi || moved === num[1];
  const fit = (n: number): number => (n >= min ? (n > max ? max : n) : min);
  // The neighbour's value is read from its NUMBER BOX where one exists, and
  // only from its rail otherwise (dual_range, or a box the visitor cleared —
  // `||` falls through on the empty string). `step` is the rail's grid and the
  // browser enforces it: measured in Chrome, a rail with min=0/max=100000/
  // step=5000 sanitizes an assigned 42000 to 40000 and an assigned 40 to 0,
  // while the number box keeps both verbatim. Reading the rail back would
  // therefore mirror 40000 into a box whose RECORDED answer is 42000 — the
  // F-1 divergence in reverse, and on the same money path.
  const nb = num[top ? 0 : 1];
  const mv = fit(Number(moved.value));
  const other = fit(Number((nb === undefined ? "" : nb.value) || (top ? lo : hi).value));
  let a = top ? other : mv;
  let b = top ? mv : other;
  // The gap the moved control keeps from its neighbour (CLAMP RULE above): one
  // `step` for a rail thumb, zero for a typed box. Identity, not `moved.type`:
  // the two labelled boxes are the only non-rail inputs in a two-handle wrap.
  //
  // P8-6 S2: also zero when the moved control ALREADY SITS ON its neighbour.
  // One step short is a NO-CROSSING rule, never a repulsion rule, and `own` —
  // the moved side's own labelled box, which carries its last committed value
  // — is what says which it is. Driven on the live from_to with the two
  // handles coincident at 20000 (the state the ordering correction itself
  // produces) and the press on the shared circle: without this, a drag with
  // the clamp behind it moved the control the visitor was NOT dragging away
  // from the value they typed: DRIVEN, a leftward drag on that circle posted
  // max=25000 for a typed 20000. Once the circle belongs to the min
  // (styles.ts) the same hole faces the other way — with this line reverted,
  // a rightward drag on the min returns 15000 for a typed 20000 (the sabotage
  // red on the S2 test). With it, a drag the neighbour fully absorbs records
  // nothing at all. A genuine crossing is untouched: `own` still reads the far
  // side, so a min dragged up through a max of 40000 still parks at 35000.
  const own = num[top ? 1 : 0];
  const gap = moved === own || (own !== undefined && Number(own.value) === other) ? 0 : step;
  if (top) {
    if (b < a + gap) b = fit(a + gap);
  } else if (a > b - gap) {
    a = fit(b - gap);
  }
  // The fill + both pills are emitted by the SAME presets.ts template literal
  // that emitted the two rails found above, so they are never absent here.
  const span = max - min || 1;
  const pa = Math.round(((a - min) / span) * 100);
  const pb = Math.round(((b - min) / span) * 100);
  const fs = (qs(wrap, ".lg-range-fill") as HTMLElement).style;
  fs.left = pa + "%";
  fs.width = pb - pa + "%";
  // R2 P4 FIX-FIRST (F-2): publish the two handle POSITIONS the fill was just
  // placed from. styles.ts's pill rules read them to slide each readout inward
  // in proportion to how close its handle is to that end of the track, so a
  // driven handle can never push its pill off the card (measured: the min pill
  // ran to x=393 at a 375 viewport). Same already-computed percentages, no new
  // geometry; unset (server render, both handles at the rails) the CSS
  // fallbacks 0/100 reproduce the at-rest anchoring byte-for-byte.
  //
  // P8-6 Q4: written on the WRAP, not on the fill. The pills are inside the
  // fill so they still inherit these unchanged, and the two RAILS — siblings
  // of the fill, which therefore could never see a property set on it — now
  // inherit them too. styles.ts partitions the max rail's hit area at the
  // midpoint of the two so a press on a stacked pair of thumbs reaches the
  // handle the visitor aimed at (see the CLAMP RULE note above).
  const ws = (wrap as HTMLElement).style;
  ws.setProperty("--lg-a", `${pa}`);
  ws.setProperty("--lg-b", `${pb}`);
  // One pass per side (0 = min/left, 1 = max/right): the rail carries the
  // clamped value + aria; from_to's labelled number field mirrors it (R2 P4
  // FIX-FIRST F-1: never mirroring left the box reading a number that never
  // left the browser while the rail, the pill and the /lg/auction payload all
  // carried the clamped one — the visitor saw 90000, the buyer was billed
  // 35000) — every field EXCEPT one still being typed into, which is mirrored
  // at `change` instead (FIX-FIRST-2 / N-1, see `typing`). dual_range has no
  // such field, hence the undefined test. The handle's OWN pill carries its
  // readout, byte-identical to the server's formatRangeValue (presets.ts).
  const pill = qsa(wrap, ".lg-range-handle-value");
  const cur = attr(wrap, "data-currency") || "";
  [a, b].forEach((v, i) => {
    const s = `${v}`;
    const rl = i ? hi : lo;
    rl.value = s;
    setAttr(rl, ARIA_NOW, s);
    const nu = num[i];
    if (nu !== undefined && !(typing && nu === moved)) nu.value = s;
    (pill[i] as Element).textContent = cur + v.toLocaleString("en-US");
  });
  return `${top ? b : a}`;
}

// Route one changed slider control to its type's visual sync. Returns the
// clamped answer value (the two-handle types) or null (every other type — the
// caller then runs the single-value render.updateRangeDisplay).
//
// radial is handled inline: its ONE live property is `--lg-deg` on
// `.lg-range-radial-outer` — 0deg is 12 o'clock sweeping clockwise (the
// conic-gradient's own axis, which the ring handle's rotate() reads too), so a
// single write moves the arc AND the handle. `single`/`stepper` fall through to
// syncDualRange, which finds no `.lg-range-input-dual` rails and returns null —
// the same answer an explicit type test gives, for fewer bytes.
function syncSlider(input: HTMLInputElement): string | null {
  const wrap = near(input, ".lg-range");
  if (wrap === null) return null;
  const outer = qs(wrap, SEL_DIAL) as HTMLElement | null;
  if (outer === null) return syncDualRange(wrap, input);
  const min = attrNum(input, "min", 0);
  const span = attrNum(input, "max", 100) - min || 1;
  outer.style.setProperty("--lg-deg", Math.round(((Number(input.value) - min) / span) * 360) + "deg");
  return null;
}

// §6.8 radial: the dial under a pointer drag as [outer, input] (null = no
// drag). One engine per page, so module scope is the cheapest correct home.
let dialDrag: [Element, HTMLInputElement] | null = null;

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

interface LgAssignmentGlobal {
  funnel_ab_test_id?: string;
  funnel_ab_test_revision?: number;
  variant_label?: string;
  traffic_allocation_bp?: number;
  funnel_variant_id?: string;
  assignment_bucket?: number | null;
  assignment_reason?: string;
}

export class LgEngine {
  declare readonly preview: boolean;
  declare private readonly root: HTMLElement;
  declare private readonly config: LgPublicConfig;
  declare private readonly store: LgStateStore;
  declare private readonly beacons: LgBeaconClient;
  declare private readonly firedImpressions: Set<string>;
  declare private readonly debounceTimers: Record<string, ReturnType<typeof setTimeout> | undefined>;
  declare private finalized: boolean;
  /*LG_DYN*/ declare private ended?: "filled" | "unfilled" | "pending" | LgAuctionResponse; // The end the visitor went back from: shown, still loading, or come since. /*END_LG_DYN*/
  // The last press that could answer or continue, the last one on Back, and whether the page has moved on since `tap`.
  declare private tap?: { timeStamp: number; clientX?: number; clientY?: number };
  declare private back?: MouseEvent;
  declare private went?: boolean;
  // Only during the one mint: hold attribution and one page action until the
  // shared await in init has installed the binding and authoritative page.
  declare private earlyEvents: Array<() => void> | null;
  declare private resume?: () => void;
  /*LG_DYN*/ declare private paidNext?: { section: LgSectionConfig; destination: string; waiting?: boolean; checking?: boolean };
  declare private dynRecheck?: Array<() => void>;
  private paidNextPending(): boolean {
    return !!(this.paidNext?.checking || (this.earlyEvents && this.paidNext?.waiting));
  } /*END_LG_DYN*/
  declare private drafts: Array<[string, LgAnswerEntry]>;
  // 10C ctx (geo/device) captured from the /lg/attempt echo — merged into the
  // evaluation map by evalAnswers(), never persisted, never sent to /lg/auction.
  declare private ctx: { state?: string; device?: string };
  // Round-4 P3a: section_public_id -> [pageIndex, slotId, reason] (a tuple —
  // byte-lean, no object-literal keys). null when the attempt carried no
  // page_plan (legacy funnel — every section counts as its own page,
  // byte-identical to pre-P3a). pageIds[pageIndex] is the page's public_id
  // (analytics dim); its length is the progress denominator.
  declare private planMeta: Map<string, [number, string, string]> | null;
  declare private pageIds: string[];
  // Round-4 P4a (D-2): the server-computed checkpoint-page anchor section ids
  // to POST /lg/ck at. Short field name (`ckpts`) — private class
  // fields compile to a `__publicField` polyfill call per occurrence (esbuild
  // es2019 target has no native class-field syntax), so the string name
  // itself is repeated, unmangled, at every use site; the checkpoint-call
  // leg's byte budget makes this the same tradeoff as the wire-protocol short
  // keys elsewhere in this leg. A checkpoint SWITCH overwrites config's
  // binding fields in place (funnel_variant_id/section_order_hash/
  // content_version) so buildAuctionRequest + every config reader see the
  // TARGET, and CLEARS `ckpts` (below) — no separate "already switched" flag:
  // the ≤1-hop invariant means no further checkpoint is ever evaluated once
  // one has fired, so an emptied `ckpts` is both the resume-navigation input
  // AND the switched signal.
  declare private ckpts: string[];
  /*LG_DYN*/ // After a switch: the first variant, its checkpoints, the pages passed and the answers they gave.
  declare private route: { from: string; ckpts: string[]; passed: string[]; answers: string } | undefined;
  // After a switch the target plan's order leads, not the page's (funnels can share screens).
  declare private order: number[] | undefined;
  declare private reloaded: number | undefined; // The screen a reload interrupted, until the rule is asked again.
  private inOrder(indices: number[]): number[] {
    const { order } = this;
    return order ? indices.sort((a, b) => order.indexOf(a) - order.indexOf(b)) : indices;
  }
  private answersOf(sections: string[]): string {
    return JSON.stringify(Object.entries(this.store.state.answers)
      .filter(([, entry]) => sections.includes(entry.section_public_id)).map(([field, entry]) => [field, String(entry.value)]).sort());
  } /*END_LG_DYN*/

  constructor(root: HTMLElement, config: LgPublicConfig, preview: boolean) {
    this.firedImpressions = new Set<string>();
    this.debounceTimers = {};
    this.finalized = false;
    this.earlyEvents = [];
    this.drafts = [];
    this.ctx = {};
    this.planMeta = null;
    this.pageIds = [];
    this.ckpts = [];
    this.root = root;
    this.config = config;
    // R2 P1 §① boot-time flatten (state.ts flattenGridChildren) — BEFORE
    // anything below reads a section's components, so every reader (this
    // class's own lookups + dependencies.ts/validation.ts) sees each grid
    // child as first-class with no further changes.
    for (const section of this.secs) {
      /*LG_DYN*/ if (__LG_DYN__) {
        // A grid can carry its own decoration as well as decorated children.
        (section as LgDynSection).lgGrids = section.components.filter(comp => comp.children);
      } /*END_LG_DYN*/
      section.components = flattenGridChildren(section.components);
    }
    this.preview = preview;
    this.store = new LgStateStore({ storage: sessionStorageAdapter(), now: () => Date.now() });
    this.beacons = new LgBeaconClient({
      send: preview ? previewSender() : browserSender(),
      now: () => Date.now(),
      rand: randBytes,
      schedule: (fn, ms) => setTimeout(fn, ms),
      cancel: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    });
  }

  // ----- §3.5.1 init ------------------------------------------------------

  async init(): Promise<void> {
    const config = this.config;
    const sessionId = resolveSessionId();
    const pageViewId = ulidLike(Date.now(), randBytes);
    const tuple = this.bindingTuple();

    // A/B dims (10 §10.4): the spliced per-request assignment global wins;
    // the cacheable config carries the same variant-scoped values as backup.
    const assignment = (window as unknown as { __LG_ASSIGNMENT__?: LgAssignmentGlobal })
      .__LG_ASSIGNMENT__;
    const assigned = <K extends "funnel_ab_test_id" | "funnel_ab_test_revision" | "variant_label" | "assignment_reason">(key: K) =>
      assignment?.[key] ?? config[key];
    const abTestId = assigned("funnel_ab_test_id");
    const abRevision = assigned("funnel_ab_test_revision");
    const { href, search } = location;

    // Start both asynchronous reads now. Neither is needed to bind an input.
    const mint: LgAttempt | Promise<LgAttempt | null> = this.preview
      ? { funnel_attempt_id: `att_preview_${ulidLike(Date.now(), randBytes)}`, signed_config_token: "", ctx: {} }
      : fetchAttemptWithRetry(config.funnel_variant_id);
    const bucket = abTestId ? computeAssignmentBucket(abTestId, abRevision, sessionId) : null;
    const { store, root, beacons } = this;
    const { state } = store;
    const storage = sessionStorageAdapter();
    // Scan now, but delay storage cleanup until the new attempt succeeds.
    const staleKeys: string[] = [];
    const hit = !this.preview && scanForRestorableSnapshot({
      ...storage, remove: (key) => staleKeys.push(key),
    }, tuple);
    if (hit) store.adoptSnapshot(hit.snapshot);
    // What the visitor entered before this script ran: noted here, because packs
    // and slider pairs rewrite fields. serve.ts draws only the first section
    // visible, so a changed field in hidden markup was restored by the browser.
    // Changed = the value differs from a fresh copy of the field as drawn. An
    // empty phone pattern a reload brought back is no entry.
    // X131: over a stored answer only what the visitor typed counts (`kept` = it doesn't).
    const early: Array<[input: HTMLInputElement, value: string, kept: boolean]> = [];
    const fresh = document.createElement("p");
    qsa<HTMLInputElement>(root, INPUT_SEL).forEach((input) => {
      const { value } = input;
      fresh.innerHTML = input.outerHTML;
      const drawn = fresh.firstElementChild as HTMLInputElement | null;
      if (drawn && value !== drawn.value && !/^\W*_[\W_]*$/.test(value) && !near(input, "[hidden]")) {
        early.push([input, value, !!store.getAnswer(this.questionAt(input).field) && !typedIn(input)]);
      }
    });
    /*LG_DYN*/ if (__LG_DYN__) {
      if (usesVariableSettings(config)) {
        // Resolve picker references for the engine's own dependency and Continue
        // checks. The answer store stays keyed by the recorded field.
        const evalAnswers = this.evalAnswers.bind(this);
        this.evalAnswers = () => new Proxy(evalAnswers(), {
          get(target, key) {
            if (isStr(key) && key.startsWith("answer:")) return dynamic.vars(key);
            return Reflect.get(target, key);
          },
        });
        // The component pass runs immediately before the page/section Continue gate.
        // Keep each ruled button's own verdict when the latter permits Continue.
        const applyContinue = this.applyContinueVisibility.bind(this);
        this.applyContinueVisibility = (section, el, last) => {
          const hidden = last ? qsa(el, "[data-lg-continue][data-lg-node][hidden]") : [];
          applyContinue(section, el, last);
          hidden.forEach(button => render.toggleHidden(button, false));
        };
      }
      this.dynRecheck = [];
      const api: LgDynEngineApi & {
        sectionValid(index: number): boolean;
        pageValid(): boolean;
        onRecheck(cb: () => void): void;
      } = {
        config,
        answers: () => store.answerValues(),
        entry: field => store.getAnswer(field),
        recordAnswer: (field, value, questionId, host) => {
          // Named answers share the question field namespace (content-schema.ts, reserved_internal_field).
          if (!field.trim() || field.startsWith("__")) return;
          store.recordUserAnswer(field, value, this.answerMeta(questionId, this.sectionConfigFor(host)));
          dynamic.c("answer", field, value);
          this.afterAnswerMutation();
        },
        takeBack: (picks, saved) => {
          const { answers } = store.state;
          const taken: typeof answers = {};
          const keys = new Set<string>();
          const all = [...picks] as HTMLInputElement[];
          for (const pick of all) {
            const { questionEl, component } = this.questionAt(pick);
            const field = attrIf(near(pick, "[data-lg-field]"), "data-lg-field") || component?.internal_field || "";
            // A Make also saved the list it was picked from (vAns).
            for (const name of config.vehicle ? [field, field + "_snapshot"] : [field]) {
              const entry = answers[name];
              if (entry) taken[name] = entry;
              delete answers[name];
              if (saved?.[name]) answers[name] = saved[name]!;
            }
            keys.add(field).add(component?.question_key || field);
            const value = answers[field]?.value;
            // A Year / Model goes, and comes back, with the Make / Year it hangs on.
            if ((taken[field] || value !== undefined) && !pick.hasAttribute("data-lg-vehicle")) {
              all.push(...vehicleQs(root, field) as HTMLInputElement[]);
            }
            if (questionEl) render.applySelectionClasses(questionEl, value ?? []);
            const sectionEl = near(pick, render.SECTION_SEL);
            if (value !== undefined && sectionEl) render.setFieldError(sectionEl, field, null);
            if (!pick.matches(INPUT_SEL)) continue;
            pick.value = String(txt(value ?? attr(pick, "value")));
            // An Other list can't show a main choice.
            if ((pick as unknown as HTMLSelectElement).selectedIndex < 0) pick.value = "";
            // Draw a slider once, when its last control stands: a rail alone would round a typed box.
            const controls = near(pick, ".lg-range")?.querySelectorAll(INPUT_SEL);
            if (controls && controls[controls.length - 1] === pick && syncSlider(pick) === null) render.updateRangeDisplay(pick);
          }
          dynamic.c("takenBack", [...keys], !!saved);
          this.afterAnswerMutation();
          return taken;
        },
        current: () => this.si,
        sectionEl: i => render.sectionElementAt(root, i),
        sectionValid: index => {
          const section = this.secs[index];
          if (!section) return false;
          const deps = this.dependencyState(section);
          const failures = validateSection(section.components, this.evalAnswers(), deps.components);
          if (failures.length) {
            const sectionEl = render.sectionElementAt(this.root, index);
            if (sectionEl) this.dynWaiveNoDate(sectionEl, failures);
          }
          return failures.length === 0;
        },
        pageValid: () => this.visiblePageIndices().every(i => this.secs[i] === undefined || api.sectionValid(i)),
        onRecheck: cb => { this.dynRecheck?.push(cb); },
        next: destination => {
          const section = this.cur;
          if (destination && section && !this.paidNextPending()) this.paidNext = { section, destination };
          this.handleContinue(root);
        },
        order: () => this.order,
        goTo: i => {
          if ((this.finalized && !this.ended) || i === this.si || !this.visibleIndexes().includes(i)) return;
          store.pushBack(this.si);
          store.setSectionIndex(i);
          this.enterPage(null);
          this.persist();
        },
        back: () => this.handleBack(),
      };
      dynamic.c("boot", api);
      addEventListener("popstate", () => dynamic.c("back"));
    } /*END_LG_DYN*/
    const normalizeSection = () => {
      const visible = this.visibleIndexes();
      const next = visible.find((i) => i >= this.si);
      store.setSectionIndex(next === undefined ? visible[visible.length - 1] || 0 : next);
    };
    // A saved section may depend on context still in flight. Keep its place
    // for the first paint, with its component visibility evaluated as usual.
    const savedPage = hit && this.cur ? [this.si] : undefined;
    if (!savedPage) normalizeSection();
    const start = this.si;

    this.bindListeners();
    /*LG_DYN*/ if (__LG_DYN__) {
      // Address autocomplete rides the l1-maps pack, served only to pages with an address or ZIP question.
      (dynamic as LgDynRuntime & { maps?: typeof wireMapsFields }).maps?.(root, { emit: (type, fields) => this.enqueue(type, this.cur, fields) });
    } else /*END_LG_DYN*/
    wireMapsFields(root, { emit: (type, fields) => this.enqueue(type, this.cur, fields) });
    // The noted entries count like entries made now, on their own screen only.
    // The stored answers go in first: a slider end reads its neighbour's box.
    this.paint();
    if (this.visiblePageIndices().includes(0)) for (const [input, value, kept] of early) {
      if (kept) continue;
      input.value = value;
      /*LG_DYN*/ // A secret or replaced field lost its mark at boot: only its own pack may read it.
      if (!__LG_DYN__ || input.matches(INPUT_SEL)) /*END_LG_DYN*/
      if (this.handleInputEvent(input, true)) continue;
      /*LG_DYN*/ if (__LG_DYN__) {
        // The packs hear of it as of a later entry. A ZIP lookup leaves the noted fields alone.
        for (const type of ["input", "change"]) input.dispatchEvent(new CustomEvent(type, { bubbles: true, detail: early }));
      } /*END_LG_DYN*/
    }
    this.enterPage(null, false, true, savedPage);
    setAttr(root, "data-lg-ready", "1");
    this.exposeEngine();
    this.replayPrehydrateQueue();

    // Final flush on page exit (sendBeacon path).
    try {
      // One press moves one screen on. The one question: does this press answer or continue a screen the visitor
      // hasn't seen yet? Unseen = the page moved on since a press at the same place within 400 ms. A pack's own
      // answer parts have no common mark, so a press counts as an answer unless it is one of NO_ANSWER.
      // Nothing else needs it: Back, links and closing a pop-up give no answer and move no screen on,
      // and what is typed, or a key's or screen reader's click (no detail), is meant for the screen it is on.
      // On the window, because serve.ts takes a Continue press at the document.
      let late = false;
      for (const type of ["pointerdown", "click"]) addEventListener(type, (raw) => {
        const ev = raw as MouseEvent;
        const { target } = ev;
        const click = type === "click";
        if (!isEl(target) || click && !ev.detail) return;
        // Back is never held up and never the press that counts. Only its place is kept: it brings a screen too.
        if (near(target, "[data-lg-back]")) {
          if (click) this.back = ev;
          return;
        }
        if (near(target, NO_ANSWER)
          /*LG_DYN*/ || __LG_DYN__ && near(target, "[data-lg-dyn-popup-x],[data-lg-dyn-close],.lg-dyn-popup-backdrop") /*END_LG_DYN*/
        ) return;
        // The click of a press held up at its pointerdown is held up too, however long the finger stayed.
        const hold = click && late || this.went && [this.tap, this.back].some((tap) => tap && ev.timeStamp - tap.timeStamp < 400 &&
          // An early press has no place (NaN).
          !(Math.hypot(ev.clientX - tap.clientX!, ev.clientY - tap.clientY!) > 40));
        late = !click && !!hold;
        if (hold) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
        } else if (click) {
          this.went = false;
          this.tap = ev;
        }
      }, true);
      addEventListener("pagehide", () => beacons.flush());
      addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") beacons.flush();
      });
    } catch {
      /* listeners best-effort */
    }

    const [attempt, assignmentBucket] = await Promise.all([mint, bucket]);
    const events = this.earlyEvents;
    this.earlyEvents = null;
    const boundSession = (attempt && attempt.session_id) || sessionId;
    const attemptId = (attempt && attempt.funnel_attempt_id) || "";
    const identity = { session_id: boundSession, page_view_id: pageViewId, funnel_attempt_id: attemptId };
    store.bindIdentity({
      ...identity,
      signed_config_token: (attempt && attempt.signed_config_token) || "",
      tuple,
    });
    beacons.setEnvelope({
      ...identity,
      quote_id: config.quote_id,
      funnel_id: config.funnel_id,
      funnel_variant_id: config.funnel_variant_id,
      section_order_hash: config.section_order_hash,
      funnel_ab_test_id: abTestId,
      funnel_ab_test_revision: abRevision,
      variant_label: assigned("variant_label"),
      assignment_reason: assigned("assignment_reason"),
      url: href,
      referer: document.referrer,
      language: typeof navigator !== "undefined" ? navigator.language || "" : "",
      ...acquisitionParams(search),
      assignment_bucket: assignmentBucket === null ? "" : String(assignmentBucket),
    });
    const restored = attempt && hit;
    /*LG_DYN*/ if (__LG_DYN__ && restored) {
      // The bound snapshot already identifies the section that supplied each answer.
      const answeredSections = new Set(Object.values(restored.snapshot.answers).map(entry => entry.section_public_id));
      for (const section of config.sections as PopupSection[]) {
        if (section.display_mode === "popup" && answeredSections.has(section.section_public_id)) section.lgPopupOpened = true;
      }
    } /*END_LG_DYN*/
    if (attempt) {
      this.ctx = attempt.ctx;
      if (attempt.page_plan) this.applyPlan(attempt.page_plan);
      this.ckpts = attempt.cps || [];
      if (attempt.cc) this.applyCtaVerdict(attempt.cc);
      if (hit && hit.key !== storageKeyForAttempt(attemptId)) staleKeys.push(hit.key);
      for (const key of staleKeys) storage.remove(key);
    } else {
      state.back_stack = [];
      // Drop the saved choices painted before the failure. enterPage below
      // repaints the fallback page with this visit's edits and defaults.
      if (hit) {
        render.applySelectionClasses(root, []);
        this.paint(hit.snapshot.answers);
      }
    }

    // adoptSnapshot shares the saved entries. A user write replaces its
    // entry, so only edits from this visit need the resolved slot check.
    const { answers } = state;
    const edits = this.drafts;
    for (const pair of Object.entries(answers)) {
      const [field, entry] = pair;
      const saved = hit && hit.snapshot.answers[field];
      if (attempt && entry === saved) continue;
      if (entry !== saved && entry.answer_source !== "default_applied") edits.push(pair);
      if (attempt && saved) answers[field] = saved;
      else delete answers[field];
    }
    store.setSectionIndex(restored ? restored.snapshot.section_index : 0);

    // Reapply the initial page's defaults against the bound state. A provisional
    // default on a losing slot never enters the binding or its analytics.
    if (edits.length && this.si === start && this.visibleIndexes().includes(start)) {
      this.applySectionDefaults(config.sections[start]!);
    }
    this.applyDrafts(true);

    /*LG_DYN*/ // A reload on a screen of the funnel an answer led to: ask the rule again from its page.
    const shown = this.cur as PopupSection | null;
    // A screen both funnels hold does not tell them apart: the switch left a mark.
    const asked = config.sections.findIndex(s => s.section_public_id === this.ckpts[this.ckpts.length - 1]);
    const marked = this.routeMark() === config.funnel_variant_id && state.back_stack.includes(asked);
    const routed = __LG_DYN__ && restored && this.planMeta && this.ckpts.length > 0 && shown &&
      (marked || !this.planMeta.has(shown.section_public_id)) && !shown.lgPopupOpened;
    if (!restored) this.routeMark("");
    this.reloaded = routed ? this.si : undefined;
    if (routed) store.setSectionIndex(Math.max(0, asked));
    /*END_LG_DYN*/
    normalizeSection();
    this.enterPage(null, false, this.si !== start);
    /*LG_DYN*/ if (__LG_DYN__) this.dynRecheck?.forEach(cb => cb()); /*END_LG_DYN*/
    if (restored || edits.length) this.persist();
    const section = this.cur;
    this.enqueue("quote_view", section);
    this.enqueue("section_view", section);
    // The views precede early input events, which in turn precede navigation.
    if (events) for (const emit of events) emit();
    const go = this.resume;
    this.resume = undefined;
    if (go) go();
    if (!attempt) render.showRuntimeNotice(this.currentSectionEl() || root, FRIENDLY_ERROR);
    /*LG_DYN*/ if (routed) void this.maybeSwitch(); /*END_LG_DYN*/
  }

  // Defer attribution, including the Meta hook, until the session, bucket and
  // slot dimensions are known. Capture the section the visitor interacted with.
  private enqueue(type: string, section: LgSectionConfig | null, fields?: Record<string, unknown>): void {
    const emit = (): void => {
      this.beacons.enqueue(type, { ...this.sectionDims(section), ...fields });
    };
    if (this.earlyEvents) this.earlyEvents.push(emit);
    else emit();
  }

  // The flat shell lists all candidates. Only the attempt tells us which
  // sections share a page, which slots won, and where a checkpoint is due.
  // Retain one navigation intent and revalidate it on its original section.
  private waitForPlan(section: LgSectionConfig | null, go: () => void): boolean {
    if (!this.earlyEvents) return false;
    this.went = true;
    this.resume = () => { if (this.cur === section) go(); };
    return true;
  }

  // An edit to a losing candidate stays in memory. Its answer is eligible
  // only if a later checkpoint actually selects that section. At mint, edits
  // win over a snapshot. After a switch, keep any newer visitor answer.
  private applyDrafts(initial: boolean): void {
    const { answers } = this.store.state;
    const updates: typeof this.drafts = [];
    const drafts = this.drafts;
    this.drafts = [];
    for (const pair of drafts) {
      const [field, entry] = pair;
      /*LG_DYN*/ deferUnselectedSlot: /*END_LG_DYN*/
      if (this.planMeta && !this.planMeta.has(entry.section_public_id)) {
        /*LG_DYN*/ if (__LG_DYN__ && this.secs.some((section: PopupSection) =>
          section.lgPopupOpened && section.section_public_id === entry.section_public_id)) {
          // Attached pop-ups sit outside the plan. Replay their visitor edits with the selected slots.
          break deferUnselectedSlot;
        } /*END_LG_DYN*/
        this.drafts.push(pair);
        continue;
      }
      const saved = answers[field];
      if (initial || !saved || saved.answer_source === "default_applied" || saved.answered_at < entry.answered_at) {
        if (this.config.vehicle && (!saved || String(saved.value) !== String(entry.value))) {
          this.clearVehicleDependents(field);
        }
        updates.push(pair);
      }
    }
    // Invalidate saved vehicle dependents before overlaying any new answers.
    for (const [field, entry] of updates) answers[field] = entry;
  }

  // ----- config/derived helpers -------------------------------------------

  private bindingTuple(): LgBindingTuple {
    const { funnel_variant_id, section_order_hash, content_version } = this.config;
    return { funnel_variant_id, section_order_hash, content_version };
  }

  // The current step pointer — one read-alias for the store's section index
  // (read in ~6 places; the writer stays store.setSectionIndex).
  /** The sections of the page. */
  private get secs(): LgSectionConfig[] {
    return this.config.sections;
  }

  private get si(): number {
    return this.store.state.section_index;
  }

  // The {question_id, section_public_id} write-meta both answer handlers build
  // identically — one shape, two call sites.
  private answerMeta(
    questionId: string,
    section: LgSectionConfig | null,
  ): { question_id: string; section_public_id: string } {
    return { question_id: questionId, section_public_id: (section && section.section_public_id) || "" };
  }

  /** The current section. */
  private get cur(): LgSectionConfig | null {
    return this.secs[this.si] || null;
  }

  private currentSectionEl(): HTMLElement | null {
    return render.sectionElementAt(this.root, this.si);
  }

  private sectionConfigFor(el: Element | null): LgSectionConfig | null {
    if (el === null) return null;
    const sectionEl = near(el, render.SECTION_SEL);
    if (sectionEl === null) return this.cur;
    const id = attr(sectionEl, "data-lg-section-id") || "";
    const byId = this.secs.find((s) => s.section_public_id === id);
    if (byId !== undefined) return byId;
    const index = Number(attr(sectionEl, "data-lg-index"));
    return this.secs[Number.isNaN(index) ? -1 : index] || this.cur;
  }

  private questionAt(target: Element) {
    const questionEl = near(target, render.QUESTION_SEL);
    const questionId = (questionEl && attr(questionEl, "data-lg-question")) || "";
    const section = this.sectionConfigFor(target);
    const component = this.componentByQuestionId(section, questionId);
    let field: string = txt(attrIf(near(target, "[data-lg-field]"), "data-lg-field") ?? component?.internal_field);
    // PC-A2 (P4b): NameFieldsGroup carries no single internal_field, so its two
    // sub-inputs (data-name-field="first"/"last") were captured NOWHERE — the
    // group's answers were silently lost and its `required` never enforceable.
    // Map the sub-input's slot to the group's configured field (props.fields,
    // default first/last), so each sub-answer is recorded under its real field
    // (matching the server's answers.ts fieldsOf) and validateSection's
    // group-required check can see it. Address parts already carry their own
    // [data-lg-field] boxes (renderAddressFieldSet), so this generic capture
    // records them without a bridge — only the name slots need one.
    if (field === "") {
      const slot = attr(target, "data-name-field");
      if (slot && component?.type === "NameFieldsGroup") {
        const fields = component.props?.["fields"];
        const idx = slot === "first" ? 0 : 1;
        field = isArray(fields) && isStr(fields[idx]) ? (fields[idx] as string) : slot;
      }
    }
    return { questionEl, questionId, section, component, field };
  }

  // T455: the page's boxes, lists and sliders show the stored answers,
  // defaults included. Silent: nothing is told or stored. A field without an
  // answer stays as it is, and so does a text that is stored as the answer
  // already (a phone as typed). `gone` = answers the visit just lost: their
  // fields go back to how they were drawn.
  private paint(gone?: LgEngine["store"]["state"]["answers"]): void {
    const sliders = new Set<Element>();
    qsa<HTMLInputElement>(this.root, INPUT_SEL).forEach((input) => {
      const { questionEl, component, field } = this.questionAt(input);
      const entry = this.store.getAnswer(field);
      const mask = phoneMask(component);
      const wrap = near(input, ".lg-range");
      if (
        /*LG_DYN*/ (__LG_DYN__ && /box|radio|file/.test(input.type)) || /*END_LG_DYN*/
        // §6.9: a masked phone always shows the fill scaffold, the EMPTY
        // template on first entry (the visitor sees "(215) ___-____").
        (entry ? gone && gone[field] !== entry : !mask || gone || questionEl === input) ||
        // vehicle.ts draws its own questions.
        (this.config.vehicle && near(input, "[data-lg-vehicle]")) ||
        // Mid-typing a slider's box differs from its clamped answer (`typing`).
        (!gone && !this.earlyEvents && wrap?.contains(document.activeElement))
      ) return;
      const answer = "" + txt(gone ? attr(input, "value") : entry?.value);
      const shown = mask ? fillMaskScaffold(mask.scaffold, answer.replace(/\D/g, "")).text : answer;
      const differs = input.value !== shown && (mask || asStored(component, input.value) !== answer);
      // An emptied From / To box leaves its rail where it is.
      if (differs && (shown || input.type !== "range")) {
        input.value = shown;
        // An Other list can't show a main choice.
        if ((input as unknown as HTMLSelectElement).selectedIndex < 0) input.value = "";
      }
      if (wrap && (differs || (attr(input, ARIA_NOW) || answer) !== answer)) sliders.add(wrap);
      const trigger = input.value && near(input, SEL_OTHER) && qs(questionEl!, "[data-lg-other-trigger]");
      if (trigger) render.openOtherPanel(trigger);
    });
    // Drawn once all its controls stand, from the last box that holds a number:
    // a rail alone would round a typed one.
    sliders.forEach((wrap) => {
      const empty: HTMLInputElement[] = [];
      let last: HTMLInputElement | undefined;
      qsa<HTMLInputElement>(wrap, INPUT_SEL).forEach((input) => {
        if (input.value) last = input;
        else empty.push(input);
      });
      if (last && syncSlider(last) === null) render.updateRangeDisplay(last);
      for (const input of empty) input.value = "";
    });
  }

  private sectionDims(section: LgSectionConfig | null): Record<string, unknown> {
    if (section === null) return {};
    // Round-4 P3a: page_id/slot_id/slot_assignment_reason ride alongside the
    // existing dims when this section resolved from a page plan (absent for
    // a legacy funnel — leadgen-events.ts defaults them to "").
    const meta = this.planMeta?.get(section.section_public_id);
    return {
      section_id: section.section_public_id,
      section_index: section.section_index,
      continue_mode: section.continue_mode,
      section_mapping_version: section.section_mapping_version,
      answer_mapping_version: section.answer_mapping_version,
      ...(meta !== undefined
        ? { page_id: this.pageIds[meta[0]] || "", slot_id: meta[1], slot_assignment_reason: meta[2] }
        : {}),
    };
  }

  private componentByQuestionId(
    section: LgSectionConfig | null,
    questionId: string,
  ): LgComponentConfig | null {
    const scan = (s: LgSectionConfig): LgComponentConfig | null =>
      s.components.find((component) => component.question_id === questionId) || null;
    if (section !== null) {
      const hit = scan(section);
      if (hit !== null) return hit;
    }
    for (const s of this.secs) {
      const hit = scan(s);
      if (hit !== null) return hit;
    }
    return null;
  }

  // The condition-evaluation map: the persisted answers UNION the 10C ctx
  // fields (__page/__hour/__weekday + __state/__device when the attempt echoed
  // them). ALL show/hide/require/continue/section-visibility reads go through
  // this ONE map so a component's visibility is computed identically everywhere
  // (never a divergence between what's shown and what's auction-projected). The
  // ctx keys live ONLY in this transient object — the store (which the auction
  // projection + persistence read) is never given a `__` key, so they can never
  // reach the wire nor a progress/answered count.
  private evalAnswers(): Record<string, unknown> {
    return {
      ...this.store.answerValues(),
      ...buildCtxFields({
        page: this.si,
        now: new Date(),
        state: this.ctx.state,
        device: this.ctx.device,
      }),
    };
  }

  private dependencyState(section: LgSectionConfig): LgDependencyState {
    return evaluateComponents(section.components, this.evalAnswers());
  }

  private hiddenFields(): Set<string> {
    // §4.2: a dependency-hidden component's answer is EXCLUDED from the auction
    // projection + persistence. hiddenAnswerFields treats a field as hidden only
    // when EVERY component owning that internal_field is hidden — but a
    // non-answer-producing node (NON_ANSWER_PRODUCING_TYPES above) can bind a
    // producing field's internal_field purely to reference it (an error slot,
    // helper/legal copy, …) while carrying no conditional of its own, so it is
    // always "visible" and would un-hide a field whose real producing input IS
    // hidden — leaking that input's default_applied / user answer into
    // /lg/auction + sessionStorage. Dropping the FULL non-producing class here
    // mirrors the server's produces-null answer-space model (answers.ts
    // fieldsOf). Consumers of this set: buildAuctionRequest → store.auctionAnswers,
    // and persist → store.serialize.
    const sections = this.secs.map((s) => ({
      ...s,
      components: s.components.filter((c) => !NON_ANSWER_PRODUCING_TYPES.includes(c.type)),
    }));
    /*LG_DYN*/ if (__LG_DYN__) {
      for (const section of sections as PopupSection[]) {
        const conditions = section.lgPopupConditions;
        if (section.lgPopupOpened && conditions) {
          // Only the step walk needs the synthetic gate. Keep each producer's authored condition.
          section.components = section.components.map(part => ({ ...part, conditional: conditions.get(part.question_id) }));
        }
      }
      // A named Scratch reveal owns an answer even though its layout has no internal_field.
      // Give the existing hidden-field projection the same owner and condition as a question.
      // In an opened pop-up it takes its own condition back, like a question beside it (L7b-23).
      (this.secs as PopupSection[]).forEach((section, i) => {
        const opened = section.lgPopupOpened ? section.lgPopupConditions : undefined;
        for (const part of section.components) {
          const field = (part as { dyn?: { scratch?: { saved_as?: string } } }).dyn?.scratch?.saved_as;
          if (!field) continue;
          const conditional = opened ? opened.get(part.question_id) : part.conditional;
          sections[i]!.components.push({ ...part, conditional, internal_field: field });
        }
      });
    } /*END_LG_DYN*/
    return hiddenAnswerFields(sections, this.evalAnswers());
  }

  // Round-4 P3a: intersect dependency-visible indices with the resolved
  // plan's WINNING sections — a non-winning slot candidate (server-rendered
  // hidden, per the visitor-invariant shell design) is never walkable, never
  // counted, never auction-projected. planMeta null (legacy funnel /
  // attempt-fetch failure) -> no filter, byte-identical to pre-P3a.
  private visibleIndexes(): number[] {
    const { sections } = this.config;
    const all = visibleSectionIndexes(sections, this.evalAnswers());
    const meta = this.planMeta;
    /*LG_DYN*/ if (__LG_DYN__ && meta && this.order) return this.inOrder(all.filter(i => meta.has(sections[i]!.section_public_id))); /*END_LG_DYN*/
    // visibleSectionIndexes returns only indexes of existing sections.
    return meta ? all.filter((i) => meta.has(sections[i]!.section_public_id)) : all;
  }

  private persist(): void {
    if (this.preview || this.earlyEvents) return;
    this.store.persist(this.hiddenFields());
  }

  // ----- listeners ---------------------------------------------------------

  private bindListeners(): void {
    this.root.addEventListener("click", (raw) => {
      const target = raw.target;
      if (!isEl(target)) return;
      const choice = near(target, render.CHOICE_SEL);
      // A customizable select exposes the tapped option. Its select records the change.
      if (choice && choice.localName !== "option" && this.root.contains(choice)) {
        this.handleChoiceActivation(choice);
        return;
      }
      // §6.8 stepper: a −/＋ button steps its sibling range input.
      const step = near(target, "[data-lg-step]");
      if (step && this.root.contains(step)) {
        this.handleStepper(step);
        return;
      }
      const other = near(target, "[data-lg-other-trigger]");
      if (other) {
        render.openOtherPanel(other);
        return;
      }
      // F18: [data-lg-vgo] = a vehicle typed-answer box's own Continue in a
      // "Go to next" Section (presets.ts vehicleTextInput) — same path.
      const cont = near(target, "[data-lg-continue],[data-lg-vgo]");
      if (cont) {
        this.handleContinue(cont);
        return;
      }
      const back = near(target, "[data-lg-back]");
      if (back) {
        this.handleBack();
      }
    });

    const onInput = (raw: Event): void => {
      const target = raw.target;
      if (!isEl(target)) return;
      // Searchable dropdown: the search box narrows its list (vehicle.ts).
      if (target.hasAttribute("data-lg-dropdown-search")) return lgSearch(target as HTMLInputElement);
      if (near(target, INPUT_SEL) === null) return;
      // FIX-FIRST-2 (N-1): the ONE place the two dispatches differ. `input` =
      // mid-keystroke (syncDualRange must not rewrite the box under the caret);
      // `change` = the commit (blur/Enter) where it must. Cleared straight after
      // the synchronous call so the engine's other handleInputEvent callers
      // (mask keydown, dial drag, restore) always run in commit mode.
      typing = raw.type === "input";
      this.handleInputEvent(target);
      typing = false;
    };
    this.root.addEventListener("input", onInput);
    this.root.addEventListener("change", onInput, true);

    // §6.9 mask fill: Backspace on a masked phone clears the LAST FILLED DIGIT
    // (never a mask literal sitting before the caret). Drop it from the current
    // digits, rewrite the field, then route through the normal input path
    // (records the raw digits + re-fills + re-parks the caret). Non-mask fields
    // never match phoneMask → the browser's native Backspace is untouched.
    this.root.addEventListener("keydown", (raw) => {
      const ev = raw as { target?: unknown; key?: string; preventDefault?: () => void };
      if (ev.key !== "Backspace" || !isEl(ev.target)) return;
      const input = near(ev.target, INPUT_SEL);
      if (input === null || !isInput(input)) return;
      const mask = phoneMask(this.questionAt(input).component);
      if (mask === null) return;
      if (ev.preventDefault !== undefined) ev.preventDefault();
      input.value = fillMaskScaffold(mask.scaffold, input.value.replace(/\D/g, "").slice(0, -1)).text;
      this.handleInputEvent(input);
    });

    // §6.8 radial: the visitor grabs the RING, not an input — the real
    // <input type=range> is pointer-events:none/opacity:0 over the dial
    // (styles.ts) precisely so the dial's own pixels are the hit area. Grab =
    // jump to the angle under the pointer + focus the (still focusable) input,
    // so the SAME control then answers the native ↑↓←→/Home/End/PageUp/PageDown
    // keys the §6.8 keyboard rail requires and :focus-within paints the dial's
    // focus ring. Move/up ride the DOCUMENT so a drag that leaves the card
    // keeps tracking, exactly like a native thumb drag.
    // Map the pointer to the dragged dial's value: the angle from the dial's
    // CENTRE, clockwise from 12 o'clock (the SAME axis --lg-deg feeds — see
    // syncSlider), scaled across [min,max] and snapped to `step`. Routing the
    // result through the real input + handleInputEvent means the drag records,
    // re-renders the centre value, re-stamps aria-valuenow and re-draws the arc
    // through the EXACT path a keypress uses — one behaviour, not two.
    const dialTo = (ev: { clientX: number; clientY: number; buttons?: number }): void => {
      const grab = dialDrag;
      if (grab === null) return;
      // The button came up somewhere we never saw (the drag ended) — release.
      if (ev.buttons === 0) {
        dialDrag = null;
        return;
      }
      const input = grab[1];
      const box = grab[0].getBoundingClientRect();
      const turn =
        Math.atan2(ev.clientX - box.left - box.width / 2, box.top + box.height / 2 - ev.clientY) /
        (Math.PI * 2); // -0.5..0.5 of a turn, 0 = 12 o'clock, + = clockwise
      const min = attrNum(input, "min", 0);
      const max = attrNum(input, "max", 100);
      const step = attrNum(input, "step", 1) || 1;
      // turn ∈ [0,1) ⇒ the snap never falls below min; only the top edge can
      // overshoot (a span that is not a whole number of steps), so one Math.min
      // is the whole clamp here.
      const v =
        "" + Math.min(max, min + Math.round((((turn + 1) % 1) * (max - min)) / step) * step);
      if (v === input.value) return;
      input.value = v;
      this.handleInputEvent(input);
    };
    // The dial ring and its centre are the only pointer targets inside
    // `.lg-range-radial-outer` (the real input over them is pointer-events:none,
    // the handle too — styles.ts), so ONE closest() both hit-tests the dial and
    // hands back the element whose box the angle is measured from.
    this.root.addEventListener("pointerdown", (raw) => {
      const ev = raw as { target?: unknown; clientX: number; clientY: number };
      const t = ev.target;
      const outer = isEl(t) ? near(t, SEL_DIAL) : null;
      // EVERY pointerdown re-decides what (if anything) is being dragged, so a
      // press anywhere else releases a stale grab — the drag can never resume
      // on a dial the visitor already let go of.
      dialDrag = null;
      if (outer === null) return;
      const input = qs((outer.parentElement as Element), ".lg-range-radial-input") as HTMLInputElement;
      dialDrag = [outer, input];
      // The (still focusable) input becomes the keyboard control for the dial
      // the visitor just grabbed, and paints :focus-within's ring (styles.ts).
      input.focus();
      dialTo(ev); // a real pointerdown carries buttons=1 — never the release edge
    });
    // The release edge is `buttons === 0` inside dialTo (covers pointerup,
    // pointercancel and a button let go outside the window) — one test on the
    // move stream instead of two more listeners.
    document.addEventListener("pointermove", dialTo as unknown as EventListener);
  }

  private replayPrehydrateQueue(): void {
    const queue = (window as unknown as { __LG_PREHYDRATE_QUEUE__?: Array<Element & { el?: Element; t?: number }> })
      .__LG_PREHYDRATE_QUEUE__;
    if (!isArray(queue)) return;
    for (const item of queue.splice(0)) {
      // The inline stub queues `{el, t}` (serve.ts LEADGEN_PREHYDRATE_JS);
      // a bare Element stays tolerated.
      const el = item.el || item;
      // The stub notes the wall clock, events carry the page's own: only the press's age crosses over. An age
      // no press on this page can have means that the wall clock was set meanwhile: then it counts from now.
      const now = performance.now();
      const age = Date.now() - item.t!;
      this.tap = { timeStamp: age > 0 && age < now ? now - age : now };
      this.went = false;
      const choice = near(el, render.CHOICE_SEL);
      if (choice !== null) this.handleChoiceActivation(choice);
      else if (near(el, "[data-lg-continue]") !== null) this.handleContinue(el);
      else if (near(el, "[data-lg-other-trigger]") !== null) render.openOtherPanel(el);
    }
  }

  // ----- answers (§3.4 / §3.5.3) ------------------------------------------

  // Same-screen pages: an answer anywhere on the page can drive a
  // conditional ANYWHERE ELSE on the SAME page (both simultaneously on
  // screen), so every visible section of the current page re-checks its own
  // component/Continue visibility — not just the one the edit occurred in.
  // lastInPage (the page's one Continue-bearing section, coordinator ruling
  // 2026-07-20) is recomputed fresh -- an answer here can itself flip which
  // section is last-visible within the page.
  private afterAnswerMutation(): void {
    const pageIndices = this.currentPageIndices();
    const visible = this.visibleIndexes();
    let lastInPage: number | undefined;
    for (const i of pageIndices) if (visible.indexOf(i) !== -1) lastInPage = i;
    for (const i of pageIndices) {
      const section = this.secs[i];
      const sectionEl = section !== undefined ? render.sectionElementAt(this.root, i) : null;
      if (section === undefined || sectionEl === null) continue;
      render.applyComponentVisibility(sectionEl, this.dependencyState(section).components);
      this.applyContinueVisibility(section, sectionEl, i === lastInPage);
    }
    this.updateProgressUi();
    this.persist();
  }

  // Coordinator ruling (2026-07-20): a multi-section page shows Continue on
  // ONLY its LAST dependency-visible section — one gate per page, not N
  // (that single Continue already validates + advances the WHOLE page, see
  // handleContinue/advance). Single-section pages are the length-1 case
  // (isLastInPage is always true), unaffected. `isLastInPage` composes with
  // the section's own continue_visible_when — both must pass.
  //
  // P4c (register PC-12): section-level Continue visibility. `continue_
  // visible_when` is not part of the declared LgSectionConfig shape (kept a
  // hand-maintained LOCAL mirror per the state.ts module header) — it is
  // read here via a narrow, defensive cast, exactly like an untyped JSON
  // field the config legitimately carries. Absent ⇒ treated as "no condition
  // authored", i.e. visible whenever isLastInPage alone says so (pre-P4c:
  // Continue was unconditionally visible; now composed with the P3a
  // last-in-page gate above, so this can no longer stay a true no-op — an
  // explicit `true` here is what RE-shows a Continue this SAME feature may
  // have hidden on the section's prior turn as a non-last section).
  private applyContinueVisibility(section: LgSectionConfig, sectionEl: Element, isLastInPage: boolean): void {
    const cond = (
      section as unknown as { continue_visible_when?: LgConditional | LgConditionGroup }
    ).continue_visible_when;
    render.setContinueVisible(
      sectionEl,
      isLastInPage && (cond === undefined || conditionMet(cond, this.evalAnswers())),
    );
  }

  // F18 Vehicle database (vehicle.ts; markup: presets.ts renderVehicleQuestion).
  // Runs just before a vehicle question's answer is recorded: a Year saves as
  // a number; a Make also saves the snapshot it was picked from (spec L4,
  // `<make field>_snapshot`); a changed Make / Year clears the answers that
  // depend on it, then (once this answer is recorded) refills those questions
  // — which starts the ONE lookup for the picked make right away — and the
  // {make}/{year} headline names are replaced again. Any other question
  // returns its value untouched.
  private vAns(
    q: Element | null,
    field: string,
    value: unknown,
    meta: { question_id: string; section_public_id: string },
  ): unknown {
    const asks = q && attr(q, "data-lg-vehicle");
    if (!asks) return value;
    const store = this.store;
    const v = this.config.vehicle;
    const prev = store.getAnswer(field);
    if (asks === "year" && /^\d{4}$/.test(value as string)) value = Number(value);
    // Without the live list every vehicle question is a plain text box: no
    // snapshot, no links between them (the headline names still apply).
    const changed = !!v && "" + (prev && prev.value) !== "" + value;
    if (v && asks === "make") store.recordUserAnswer(field + "_snapshot", v.snapshot, meta);
    if (changed) this.clearVehicleDependents(field);
    void Promise.resolve().then(() => {
      if (changed) this.vScan(this.root, field);
      this.vNames();
    });
    return value;
  }

  private clearVehicleDependents(field: string): void {
    for (const question of vehicleQs(this.root, field)) {
      delete this.store.state.answers[attr(question, "data-lg-field") || ""];
    }
  }

  private vNames(): void {
    vehicleNames(this.root, this.store.answerValues());
  }

  // vehicle.ts vehicleScan over `root` (a shown section on page entry, or the
  // whole funnel for the questions depending on a just-changed `only` field).
  private vScan(root: Element, only?: string): void {
    vehicleScan(
      root,
      this.config.vehicle,
      () => this.store.answerValues(),
      (id) => this.componentByQuestionId(null, id),
      only,
    );
  }

  private handleChoiceActivation(choiceEl: Element): void {
    const { questionEl, questionId, section, component } = this.questionAt(choiceEl);
    const internalField =
      txt(component?.internal_field ??
      attrIf(near(choiceEl, "[data-lg-field]"), "data-lg-field"));
    if (internalField === "") return;

    // Typed value: the attribute is a string; the config round-trips the
    // authored type (number/boolean choices stay typed for eq-parity).
    //
    // P4c INVESTIGATION NOTE — RESOLVED (conductor fix, register PC-12,
    // 2026-07-17): a TwoButtonYesNo carries no `choices` array, so
    // choiceConfig is always undefined for it and this fallback records the
    // RAW STRING "true"/"false" — never a real boolean — for a LIVE click,
    // while a conditional/requiredWhen/continue_visible_when authored through
    // ANY typed studio picker against a boolean `when` field stores a REAL
    // boolean (typedScalar's boolean branch). The RECORDING here is
    // DELIBERATELY left unchanged (ruling: fix the evaluator, not the
    // recording — coercing this fallback to a real boolean would change the
    // TYPE of value flowing into the auction payload, a money-path risk, and
    // would ripple through already-shipped E2E fixtures that assert the raw
    // string — leadgen-fix-p1-seed.ts, leadgen-p3a-placement.gesture.spec.ts
    // x2, leadgen-runtime-inputs.gesture.spec.ts). Instead the DEPENDENCY
    // EVALUATOR treats true≡"true"/false≡"false" for eq/neq/in/not_in, so a
    // picker-authored rule against this field's live-clicked string DOES fire
    // correctly (Show-if/Require-if/Continue-visibility all resolve through
    // it) — see runtime/dependencies.ts's module header for the full ruling.
    // FULL PARITY (same-day follow-up, commit eb06ddd): the identical
    // normalizeBoolShape treatment also landed in payload.ts's conditionalMet
    // (payload.ts:1089) — the SAME evaluator payload-build's node-drop and
    // auction-rules.ts's conditionsMatch (offer/carrier eligibility) share —
    // so client and server now agree on the full boolean/string equivalence
    // grid (see leadgen-runtime-engine.test.ts's dedicated cross-product).
    // There is no remaining server-side gap. leadgen-p3a-placement.gesture.
    // spec.ts's "grounded via a live debug probe" fixture and leadgen-p4c-
    // rules.gesture.spec.ts's choice-based workaround remain valid (string-
    // vs-string was never the broken case); leadgen-p4a-behavior.spec.ts /
    // the p4c-rules spec's leg 4 prove the previously-stuck boolean-picker-
    // vs-live-click case now reveals live.
    const attrValue = attr(choiceEl, "data-lg-choice") || "";
    const choiceConfig = component?.choices?.find((c) => String(c.value) === attrValue);
    let value: unknown = choiceConfig !== undefined ? choiceConfig.value : attrValue;

    // Multi-select components toggle membership (answer is an array).
    const multi = component?.answer_type === "array" || component?.props?.["multiple"] === true;
    if (multi) {
      const existing = this.store.getAnswer(internalField)?.value;
      const list = isArray(existing) ? [...existing] : [];
      const pos = list.findIndex((v) => v === value);
      if (pos === -1) list.push(value);
      else list.splice(pos, 1);
      value = list;
    }

    const meta = this.answerMeta(questionId, section);
    value = this.vAns(questionEl, internalField, value, meta);
    const write = this.store.recordUserAnswer(internalField, value, meta);
    /*LG_DYN*/ if (__LG_DYN__) {
      // Clear a shown error only for a nonempty selection that meets the field's rules.
      if (multi && questionEl?.classList.contains(render.ERROR_CLASS) && validateValue(component, value, true).length === 0) {
        const sectionEl = near(choiceEl, render.SECTION_SEL);
        if (sectionEl !== null) render.setFieldError(sectionEl, internalField, null);
      }
      dynamic.c("answer", (component && component.question_key) || internalField, value);
    } /*END_LG_DYN*/
    if (questionEl !== null) {
      render.applySelectionClasses(questionEl, value);
      // §6.5: choosing a BASE choice resets any authored "Other" select back to
      // its "Choose…" placeholder — the two share ONE answer domain (mutual
      // exclusion), so the picked Other option must stop DISPLAYING as selected.
      // presets.ts renders the <select> with data-lg-other-panel AND data-lg-input
      // on the SAME element, so this selects that element directly (a DESCENDANT
      // selector "[data-lg-other-panel] [data-lg-input]" never matched it, so the
      // reset silently no-op'd on the live funnel). No-op for a question with no
      // [data-lg-other-panel].
      const otherSel = qs(questionEl, "[data-lg-other-panel]");
      if (otherSel !== null && "value" in otherSel) (otherSel as { value: string }).value = "";
    }
    this.afterAnswerMutation();

    this.enqueue("answer_click", section, {
      question_id: questionId,
      question_key: txt(component?.question_key),
      internal_field: internalField,
      answer_id: txt(choiceConfig?.analytics_id),
      answer_value_normalized: isArray(value) ? value.map(String).join(",") : String(value),
      answer_source: write.entry.answer_source,
    });

    if (!multi) this.autoGo(section);
  }

  // §3.5.4 auto-advance: single-question sections advance on answer_click
  // after validation; multi-question sections require Continue regardless.
  // Round-4 P3a: auto-advance is authorable ONLY for single-SECTION pages
  // (a multi-slot page must always be walked via Continue, even when its
  // current section itself would otherwise qualify) — pageIndicesFor(...)
  // .length<=1 is a no-op true when planMeta is null (legacy: every
  // section IS its own page). F18: also run after a pick from an "Other"
  // list (handleInputEvent) — a "Go to next" Section has no Continue, so a
  // visitor who picked from the list was stuck.
  private autoGo(section: LgSectionConfig | null): void {
    if (
      section !== null &&
      section.continue_mode === "auto_advance" &&
      this.pageIndicesFor(section.section_public_id).length <= 1
    ) {
      const deps = this.dependencyState(section);
      const interactive = section.components.filter(
        (c, i) =>
          (c.internal_field || "") !== "" && deps.components[i]?.visible === true,
      );
      if (interactive.length === 1 && this.sectionPassesAt(this.secs.indexOf(section), section)) {
        /*LG_DYN*/ if (__LG_DYN__) {
          if (this.paidNextPending()) return;
          if (!this.earlyEvents && dynamic.c("beforeNext", this.si) === false) return;
        } /*END_LG_DYN*/
        if (!this.waitForPlan(section, () => this.autoGo(section))) this.advance();
      }
    }
  }

  // §6.9 mask fill: reformat `input` to the scaffold filled with the caller's
  // `digits` (stripped to digits + truncated to the mask length), park the
  // caret at the first empty slot, and RETURN the raw digit string to record.
  // Direct DOM writes (value/caret): the fill UX is an engine concern —
  // render.ts owns no mask helper.
  private applyPhoneMask(
    input: HTMLInputElement,
    mask: { scaffold: string; count: number },
    digits: string,
  ): string {
    const raw = digits.replace(/\D/g, "").slice(0, mask.count);
    const filled = fillMaskScaffold(mask.scaffold, raw);
    input.value = filled.text;
    try {
      input.setSelectionRange(filled.caret, filled.caret);
    } catch {
      /* setSelectionRange unsupported on this input — the value is still correct */
    }
    return raw;
  }

  // §6.8 stepper: the −/＋ buttons step their sibling range input by its
  // REQUIRED `step` (clamped to min/max), then route through the normal input
  // path so the value records + the value text/fill + aria-valuenow update
  // exactly like a drag. data-lg-step = "dec" | "inc".
  private handleStepper(stepEl: Element): void {
    const input = near(stepEl, render.QUESTION_SEL)?.querySelector(INPUT_SEL);
    if (!isInput(input)) return;
    const step = attrNum(input, "step", 1) || 1;
    const min = attrNum(input, "min", 0);
    const max = attrNum(input, "max", 100);
    // A NaN/blank current value lands on min (`NaN >= min` is false), exactly
    // as the pre-S4b Number.isFinite ladder did.
    const n = Number(input.value) + (attr(stepEl, "data-lg-step") === "dec" ? -step : step);
    /*LG_DYN*/ if (__LG_DYN__) {
      if (near(input, render.QUESTION_SEL)?.hasAttribute("data-l1-number-stepper")) {
        let next = min;
        if (input.value.trim() && Number.isFinite(Number(input.value))) {
          const [stepDigits, stepPower = "0"] = String(step).split("e");
          const places = Math.max(0, (stepDigits!.split(".")[1]?.length ?? 0) - Number(stepPower));
          // Shift in decimal so fractional steps, including 1e-7, round at their own precision.
          const [digits, power = "0"] = String(n).split("e");
          const scaled = Number(digits + "e" + (Number(power) + places));
          next = Math.abs(scaled) <= Number.MAX_SAFE_INTEGER ? Number(Math.round(scaled) + "e-" + places) : n;
        }
        input.value = String(Math.max(min, Math.min(max, next)));
        this.handleInputEvent(input);
        return;
      }
    } /*END_LG_DYN*/
    input.value = "" + (n >= min ? (n > max ? max : n) : min);
    this.handleInputEvent(input);
  }

  // Round-4 P3a same-screen pages (D-3 operator amendment, 2026-07-20): every
  // config.sections index sharing sectionId's PAGE (structural — regardless
  // of current dependency visibility), in ascending order. planMeta null
  // (legacy funnel) degrades to [thatSection'sOwnIndex] — the byte-identical
  // single-section-page case every call site below composes over.
  private pageIndicesFor(sectionId: string): number[] {
    const meta = this.planMeta;
    if (meta === null) {
      const i = this.secs.findIndex((s) => s.section_public_id === sectionId);
      return i === -1 ? [] : [i];
    }
    const anchor = meta.get(sectionId);
    if (!anchor) return [];
    const out: number[] = [];
    this.secs.forEach((section, index) => {
      const slot = meta.get(section.section_public_id);
      if (slot && slot[0] === anchor[0]) out.push(index);
    });
    /*LG_DYN*/ if (__LG_DYN__) return this.inOrder(out); /*END_LG_DYN*/
    return out;
  }

  private currentPageIndices(): number[] {
    const indices = this.pageIndicesFor(txt(this.cur?.section_public_id));
    return indices.length > 0 ? indices : [this.si];
  }

  private visiblePageIndices(): number[] {
    const visible = this.visibleIndexes();
    return this.currentPageIndices().filter((i) => visible.includes(i));
  }

  // Round-4 P4a (D-2): (re)build the page-plan lookup from a flat winners list
  // (init AND a checkpoint switch share this — the P3 plan-application machinery).
  private applyPlan(winners: LgPlanWinner[]): void {
    const meta = new Map<string, [number, string, string]>();
    const ids: string[] = [];
    for (const w of winners) {
      let page = ids.indexOf(w.page_id);
      if (page === -1) page = ids.push(w.page_id) - 1;
      meta.set(w.section_public_id, [page, String(w.slot_id), w.assignment_reason]);
    }
    this.planMeta = meta;
    this.pageIds = ids;
  }

  // Round-4 P4a-adj (P5a runtime seam #1, CTA visibility): trivial APPLIER —
  // the server already evaluated every conditional CTA's condition (attempt.ts
  // computeCtaVerdict); this never parses/evaluates a condition itself. Reuses
  // applyComponentVisibility UNCHANGED (its own `sectionEl.querySelector` works
  // over ANY Element, not just a section) against every [data-lg-cta-condition]
  // element found anywhere in the frame — display-only, never touches section
  // visibility/progress. Re-hides an id NOT in `cc` too (a prior verdict's
  // match can be superseded by a later one — see the checkpoint call site).
  private applyCtaVerdict(cc: string[]): void {
    render.applyComponentVisibility(
      this.root,
      Array.from(qsa(this.root, "[data-lg-cta-condition]"), (el) => {
        const id = attr(el, "data-lg-node") || "";
        return { question_id: id, visible: cc.includes(id) };
      }),
    );
  }

  // Round-4 P4a (D-2): on a page-complete crossing a routing CHECKPOINT (and
  // not already switched — the ≤1-hop guard, checked by the ONE caller
  // handleContinue), POST answers to /lg/ck. On a switch outcome:
  // adopt the re-issued binding, swap the remaining page plan + re-baseline
  // progress (reusing applyPlan), stamp the target variant + routing reason
  // on subsequent events, and resume at the target's first unanswered-
  // required page (or finalize when all satisfied). OWNS its own fallback
  // (calls `advance()` itself on any non-switch outcome) so the caller is a
  // plain fire-and-forget — fail-open: any non-switch continues the CURRENT
  // plan unrouted (the server re-derives authoritatively at auction; the
  // server's OWN ≤1-hop check in leadgen_routing_outcomes is the
  // authoritative guard regardless of any client-side double-call). Short
  // wire keys (k/f/v/s/a request; sw/k/v/so/cv/pp/r response) — the P4a
  // /lg/ck protocol is server+engine-internal; short keys keep the
  // client leg inside its byte budget (esbuild does not mangle object keys).
  /*LG_DYN*/ private routeMark(from?: string): string | null {
    try {
      if (from !== undefined) sessionStorage.setItem("lgd:routed", from);
      return sessionStorage.getItem("lgd:routed");
    } catch {
      return null;
    }
  } /*END_LG_DYN*/
  private async maybeSwitch(): Promise<void> {
    const store = this.store;
    const cfg = this.config;
    const ov = cfg.funnel_variant_id; // the ORIGIN variant — read once, reused below
    const sec = this.cur;
    /*LG_DYN*/ const paid = __LG_DYN__ ? this.paidNext : undefined; /*END_LG_DYN*/
    const st = store.state;
    let out: LgCheckpointResult | null = null;
    this.went = true;
    // `currentSection()` is always the page's ANCHOR when entered (P3a
    // same-screen-page model — store.setSectionIndex is set to the page's
    // FIRST visible section) — a direct section-id membership check, no
    // page-number lookup needed (byte-lean; see checkpointPageAnchors).
    // Inlined (single call site) — credentials default to same-origin
    // (cookies ride); a POST is never served from / written to the HTTP
    // cache (both omitted). `res.ok` is deliberately NOT checked — EVERY
    // /lg/ck response (200/400/404/422) is valid JSON without a
    // `sw:true` field except an actual switch, so any non-2xx already falls
    // through the `out.sw !== true` check below; only a genuine network/parse
    // failure throws (caught). Any failure (gate/network/parse/non-switch) =>
    // out stays null => the ONE fallback below fires the unchanged
    // synchronous advance (fail-open).
    /*LG_DYN*/ const { route, reloaded } = this;
    this.reloaded = undefined;
    const same = route !== undefined && route.answers === this.answersOf(route.passed); /*END_LG_DYN*/
    if (
      /*LG_DYN*/ !same && /*END_LG_DYN*/
      sec !== null && this.ckpts.includes(sec.section_public_id)
    ) {
      /*LG_DYN*/ if (paid) paid.checking = true; /*END_LG_DYN*/
      try {
        const res = await fetch("/lg/ck", {
          method: "POST",
          body: JSON.stringify({
            k: st.signed_config_token,
            f: st.funnel_attempt_id,
            v: ov, // always the (pre-switch) entry variant
            s: st.session_id,
            a: store.auctionAnswers(this.hiddenFields()),
          }),
        });
        out = (await res.json()) as LgCheckpointResult;
      } catch {
        /* out stays null */
      }
      /*LG_DYN*/ if (paid) paid.checking = false; /*END_LG_DYN*/
    }
    // P4a-adj: a CTA verdict rides EVERY /lg/ck response (switch or not) —
    // a checkpoint page transition is the moment an answer-conditioned CTA
    // becomes evaluable at all (v1 semantics, see runtime-routes.ts).
    if (out !== null && out.cc !== undefined) this.applyCtaVerdict(out.cc);
    if (out === null || out.sw !== true) {
      // Another press has moved the page on, or back, in the meantime. A switch is
      // carried out all the same: the server has recorded it.
      if (this.cur !== sec) return;
      /*LG_DYN*/ if (paid && paid !== this.paidNext) return; /*END_LG_DYN*/
      this.advance();
      return;
    }
    /*LG_DYN*/ if (paid === this.paidNext && paid) this.paidNext = undefined; /*END_LG_DYN*/
    // §16.3 attribution: patch the beacon envelope ONCE (LgBeaconClient.
    // setEnvelope, events.ts — its own docstring: "subsequent events carry the
    // newest values") with the TARGET funnel_variant_id + its routing
    // assignment_reason + the ORIGIN id (`ov`, captured above) — every event
    // from here on (continue_click, section_view, quote_complete, …)
    // automatically carries it via the beacon client's envelope
    // (§16.3 "completion belongs to the variant serving the last page"
    // applies to the full client event stream). `routed_from_variant` is NOT
    // part of events.ts's OWN LgEnvelopeBase (not this leg's file to extend)
    // — the `as Partial<LgEnvelopeBase>` assertion (type-only, erased, zero
    // runtime bytes) suppresses the excess-property literal check for this
    // ONE extra key; the runtime spread inside setEnvelope/enqueue still
    // copies it through to the actual wire payload unchanged (TS types never
    // affect what a plain object spread actually carries at runtime).
    this.beacons.setEnvelope({ funnel_variant_id: out.v, assignment_reason: out.ar, routed_from_variant: ov } as Partial<LgEnvelopeBase>);
    /*LG_DYN*/ if (route) this.beacons.setEnvelope({ routed_from_variant: route.from === out.v ? undefined : route.from } as Partial<LgEnvelopeBase>); /*END_LG_DYN*/
    // Overwrite config's binding fields IN PLACE with the target's so the
    // auction (buildAuctionRequest) re-validates against the TARGET; the
    // re-issued token rides the store (a plain field write — memory-only, sent
    // ONLY to /lg/auction). store.tuple is intentionally NOT updated (never
    // read post-init; a mid-switch reload re-derives from the server).
    cfg.funnel_variant_id = out.v;
    cfg.section_order_hash = out.so;
    cfg.content_version = out.cv;
    st.signed_config_token = out.k;
    /*LG_DYN*/ if (__LG_DYN__) {
      const from = route?.from ?? ov, ckpts = route?.ckpts ?? this.ckpts;
      const { back_stack } = st, at = back_stack.indexOf(this.si);
      const shown = new Set([...(at < 0 ? back_stack : back_stack.slice(0, at)), this.si].flatMap(i => this.pageIndicesFor(cfg.sections[i]!.section_public_id)));
      const passed = [...shown].map(i => cfg.sections[i]!.section_public_id);
      const { pp } = out;
      // Pages passed come first, so Back finds them and none is shown twice.
      const kept = [...(this.planMeta ?? [])].filter(([id]) => passed.includes(id))
        .map(([id, [page, slot, reason]]) => ({ section_public_id: id, page_id: this.pageIds[page]!, slot_id: slot, assignment_reason: reason }) as unknown as LgPlanWinner);
      const plan = [...kept, ...pp.filter(w => !passed.includes(w.section_public_id))];
      this.applyPlan(plan);
      this.order = plan.map(w => cfg.sections.findIndex(s => s.section_public_id === w.section_public_id));
      this.applyDrafts(false);
      const home = out.v === from;
      this.route = home ? undefined : { from, ckpts, passed, answers: this.answersOf(passed) };
      this.ckpts = home ? ckpts : ckpts.filter(id => passed.includes(id));
      this.routeMark(home ? "" : from);
      if (home) { this.advance(); return; }
      const visible = this.visibleIndexes(), idOf = (i: number) => cfg.sections[i]!.section_public_id;
      if (reloaded !== undefined && visible.includes(reloaded)) {
        store.setSectionIndex(reloaded);
        this.enterPage(null);
        this.persist();
        return;
      }
      // A screen answered here before (Back, another answer) is shown again in its place, as Continue would.
      const given = new Set(Object.values(st.answers).map(entry => entry.section_public_id));
      const again = visible.find(i => !passed.includes(idOf(i)) && (idOf(i) === out.r || given.has(idOf(i))));
      if (again !== undefined) out.r = idOf(this.pageIndicesFor(idOf(again)).find(i => visible.includes(i))!);
    } else { /*END_LG_DYN*/
    this.applyPlan(out.pp);
    this.applyDrafts(false);
    this.ckpts = []; // ≤1-hop: no further checkpoint is ever evaluated after a switch
    /*LG_DYN*/ } /*END_LG_DYN*/
    if (out.r === "") {
      void this.finalize();
      return;
    }
    /*LG_DYN*/ if (__LG_DYN__ && st.back_stack[st.back_stack.length - 1] !== this.si) store.pushBack(this.si); /*END_LG_DYN*/
    // `r` is a server-guaranteed WINNING section of the target plan (so it is in
    // planMeta → walkable); jump straight to it (a defensive Math.max clamps
    // a -1 "not found" up to 0 — the first — same as an explicit ternary,
    // fewer bytes).
    store.setSectionIndex(Math.max(cfg.sections.findIndex((s) => s.section_public_id === out.r), 0));
    this.enterPage(null);
    this.persist();
  }

  // `early` = entered before the script ran: true when that is the stored answer already.
  private handleInputEvent(target: Element, early?: boolean): boolean | void {
    const input = near(target, INPUT_SEL) || target;
    const { questionEl, questionId, section, component, field: internalField } = this.questionAt(input);
    if (internalField === "") return;

    const { type, checked, value: text } = input as HTMLInputElement;
    let value: unknown = type === "checkbox" ? checked : text || "";

    // §6.8 (S4b): a slider moves its own type-specific visuals here — BEFORE
    // the answer is recorded, so a from_to/dual handle dragged past its
    // neighbour records the CLAMPED value (syncDualRange's rule), never the raw
    // crossing one. A non-null return also means the two-handle geometry (fill
    // left+width, per-handle pills) is already written, so the single-value
    // render.updateRangeDisplay below MUST be skipped — it would rewrite the
    // fill's width from one handle and collapse the span.
    let dual: string | null = null;
    if (isInput(input)) {
      dual = syncSlider(input);
      if (dual !== null) value = dual;
    }

    const mask = phoneMask(component);
    // §6.9: an authored mask drives the FILL UX — reformat the scaffold,
    // park the caret at the first empty slot, and RECORD THE RAW DIGITS
    // (never the scaffold display, never E.164): the compiled ^\d{n}$
    // contract gates completeness on exactly this raw digit string.
    value = mask && isInput(input)
      ? this.applyPhoneMask(input, mask, text)
      : asStored(component, value);

    if (early && "" + this.store.answerValues()[internalField] === "" + value) return true;
    const meta = this.answerMeta(questionId, section);
    value = this.vAns(questionEl, internalField, value, meta);
    const write = this.store.recordUserAnswer(internalField, value, meta);
    /*LG_DYN*/ if (__LG_DYN__) {
      dynamic.c("answer", (component && component.question_key) || internalField, value);
    } /*END_LG_DYN*/
    // S2-3 (register §C): a range slider moves its own visible value text +
    // filled track live as it is dragged (input fires continuously).
    if (isInput(input) && input.type === "range" && dual === null) {
      render.updateRangeDisplay(input);
    }
    // §6.8: keep aria-valuenow live on EVERY slider handle — updateRangeDisplay
    // covers the single .lg-range case; a from_to/dual role=slider handle (incl.
    // a number input outside a .lg-range) is stamped here so assistive tech
    // always reads the current value (role=slider + aria-valuemin/max are
    // server-static; aria-valuenow is the one dynamic axis the engine owns).
    if (attr(input, "role") === "slider") {
      setAttr(input, ARIA_NOW, String(value));
    }
    // §6.5: an authored "Other" select records like a base choice; picking it
    // must DESELECT every base choice. The other value is unique vs the base
    // values (save-gate), so applySelectionClasses(value) clears them all.
    // Scoped to the panel's own question; no-op for any non-Other input.
    const other = questionEl !== null && near(input, SEL_OTHER) !== null;
    if (other) render.applySelectionClasses(questionEl as Element, value);
    // Editing clears the field's stale error immediately — the INPUT's own
    // section (same-screen pages: not necessarily this.si's anchor section).
    const sectionEl = near(input, render.SECTION_SEL);
    if (sectionEl !== null) render.setFieldError(sectionEl, internalField, null);
    this.afterAnswerMutation();

    // Debounced answer_change (§3.5.3). One change, one event: leaving the
    // box reports the value once more, which is no change (T455).
    if (write.transition !== "unchanged") {
      clearTimeout(this.debounceTimers[internalField]);
      this.debounceTimers[internalField] = setTimeout(() => {
        this.enqueue("answer_change", section, {
          question_id: questionId,
          question_key: txt(component?.question_key),
          internal_field: internalField,
          answer_value_normalized: String(txt(this.store.getAnswer(internalField)?.value)),
          answer_source: write.entry.answer_source,
        });
      }, ANSWER_CHANGE_DEBOUNCE_MS);
    }

    // F18: a pick from an "Other" list advances a "Go to next" Section exactly
    // like a card tap — on the select's `change` only (a <select> also fires
    // `input`; `typing` marks that one), so one pick advances once.
    if (other && !typing) this.autoGo(section);
  }

  // ----- validation + navigation (§3.5.4–5) --------------------------------
  /*LG_DYN*/ private dynWaiveNoDate(sectionEl: Element, failures: LgSectionValidationFailure[]): void {
    // The pack marks only an explicitly checked No specific date row for this visit.
    qsa(sectionEl, "[data-l1-no-date]").forEach(choice => {
      const id = attrIf(qs(choice, 'input[type="date"]'), "data-lg-question");
      const required = failures.findIndex(failure => failure.question_id === id && failure.code === "required");
      if (required !== -1) failures.splice(required, 1);
    });
  } /*END_LG_DYN*/

  // Validates ONE section AT A GIVEN INDEX (same-screen pages: the section
  // being checked is not necessarily this.si's anchor — every visible
  // section of the current page is checked in turn by handleContinue below).
  private sectionPassesAt(index: number, section: LgSectionConfig): boolean {
    const deps = this.dependencyState(section);
    const failures = validateSection(section.components, this.evalAnswers(), deps.components);
    const sectionEl = render.sectionElementAt(this.root, index);
    if (sectionEl !== null) render.clearFieldErrors(sectionEl);
    /*LG_DYN*/ if (__LG_DYN__ && sectionEl && failures.length) this.dynWaiveNoDate(sectionEl, failures); /*END_LG_DYN*/
    if (failures.length === 0) return true;

    const seen = new Set<string>();
    for (const failure of failures) {
      /*LG_DYN*/ if (__LG_DYN__) {
        // Earlier formatters can produce the required literal from a wrong-answer template.
        // The registry forwards the failure code to formatters that distinguish the two.
        const formatValidationText: (
          name: "formatText", text: string, part: LgComponentConfig, code: typeof failure.code
        ) => string | undefined = dynamic.c;
        const part = this.componentByQuestionId(section, failure.question_id)!;
        const text = formatValidationText("formatText", failure.message, part, failure.code);
        if (text !== undefined) failure.message = text;
      } /*END_LG_DYN*/
      const { internal_field, question_id, message, code } = failure;
      if (seen.has(internal_field)) continue;
      seen.add(internal_field);
      if (sectionEl) render.setFieldError(sectionEl, internal_field, message);
      this.enqueue("validation_error", section, { question_id, internal_field, answer_value_normalized: code });
    }
    return false;
  }

  // Round-4 P3a same-screen pages (D-3 operator amendment): Continue gates
  // the WHOLE PAGE — every VISIBLE section of the current page must pass
  // (composing sectionPassesAt over each; a single-section/legacy page is
  // the length-1 case, byte-identical to pre-amendment). Every section's
  // errors paint (no early return), so the visitor sees every outstanding
  // field across the page in one pass, not one section at a time.
  private handleContinue(button: Element, replay = false): void {
    /*LG_DYN*/ if (__LG_DYN__ && this.paidNextPending()) return; /*END_LG_DYN*/
    const section = this.cur;
    if (!replay) this.enqueue("continue_click", section);
    let allPass = true;
    for (const i of this.visiblePageIndices()) {
      const section = this.secs[i];
      if (section === undefined) continue;
      if (!this.sectionPassesAt(i, section)) allPass = false;
    }
    /*LG_DYN*/ if (__LG_DYN__ && allPass && this.earlyEvents && this.paidNext) this.paidNext.waiting = true; /*END_LG_DYN*/
    if (!allPass || this.waitForPlan(section, () => {
      // A newly revealed sibling can own Continue now, or ctx can hide it.
      if (!near(button, "[hidden]")) this.handleContinue(button, true);
    })) return;
    /*LG_DYN*/ if (__LG_DYN__) {
      if (dynamic.c("beforeNext", this.si) === false) return;
      // Walk controller.ts:3245–3256 starts the password save on a valid form submit.
      const quote = (this.config as LgPublicConfig & { dyn?: { quote?: { connectors?: PublicConnectorsPlan } } }).dyn?.quote;
      const taps = quote?.connectors?.m.button_tapped;
      const submit = taps && near(button, "[data-lg-continue]");
      const part = attrIf(submit, "data-question-id");
      const screen = attrIf(submit?.closest(render.SECTION_SEL), "data-lg-section-id") ?? section?.section_public_id;
      if (submit && part && screen && taps?.some(cell => {
        if (cell.op !== "set_password" || (cell.r?.screens?.length && !cell.r.screens.includes(screen)) ||
          (cell.r?.parts?.length && !cell.r.parts.includes(part))) return false;
        if (cell.r?.screens?.length || cell.r?.parts?.length) return true;
        const source = cell.f?.find(field => field.n === "password")?.s;
        if (!source || !("template" in source)) return false;
        const picked = Object.values(source.spans).map(span => span.var);
        const namesFor = (dynamic as LgDynRuntime & { answerRefNames?: (input: LgComponentConfig) => string[] }).answerRefNames;
        return this.visiblePageIndices().some(i => flattenGridChildren(this.secs[i]!.components)
          .some(input => namesFor?.(input).some(name => picked.includes("answer:" + name))));
      })) {
        dynamic.emit("button_tapped", { section: screen, part, action: "continue",
          label: txt((qs(submit, ".lg-btn-label") ?? submit).textContent) });
      }
    } /*END_LG_DYN*/
    // Round-4 P4a (D-2): a routing-enabled funnel (checkpoint pages present)
    // routes the page-complete through the /lg/ck evaluation first
    // (it owns its own advance() fallback on any non-switch); every OTHER
    // funnel — AND this one once switched (maybeSwitch clears `ckpts`, the
    // ≤1-hop invariant) — takes the unchanged SYNCHRONOUS advance
    // (byte-neutral — no routing rules => `ckpts` is empty).
    this.ckpts.length > 0 ? void this.maybeSwitch() : this.advance();
  }

  // 11 §11.2 history_fallback (v2.5, additive + default-safe): armed ONLY when
  // a frame-rendered back region carries data-history-fallback="true" (legacy
  // shells emit none → both legs below behave exactly as before) AND the
  // referrer is same-origin AND this is not the Studio preview iframe.
  private historyFallbackArmed(): boolean {
    if (this.preview) return false;
    if (qs(this.root, '[data-history-fallback="true"]') === null) return false;
    return sameOriginReferrer();
  }

  private handleBack(): void {
    if (this.waitForPlan(this.cur, () => this.handleBack())) return;
    /*LG_DYN*/ if (__LG_DYN__) {
      if (dynamic.c("back")) return;
      const { root } = this;
      // From the end: the last screen is still the current one.
      const end = attr(root, AUCTION);
      if (this.finalized && end && end !== "error") {
        this.ended = end as "filled";
        for (const name of ["data-lg-complete", AUCTION]) root.removeAttribute(name);
        this.enterPage("back");
        this.persist();
        return;
      }
    } /*END_LG_DYN*/
    const previous = this.store.popBack();
    if (previous === undefined) {
      // §11.2: empty back stack + same-origin referrer → browser history.
      if (this.historyFallbackArmed()) {
        try {
          history.back();
        } catch {
          /* best-effort */
        }
      }
      return;
    }
    this.store.setSectionIndex(previous);
    this.enterPage("back");
    this.persist();
  }

  // Round-4 P3a same-screen pages: advancing skips PAST the ENTIRE current
  // page (its structural last index, regardless of per-section visibility —
  // pageIndicesFor is ascending, so its own last entry IS that boundary) to
  // the next VISIBLE section, which by construction belongs to the NEXT
  // page. A single-section/legacy page's "structural last index" is just
  // itself, so this is byte-identical to the pre-amendment per-section walk.
  private advance(): void {
    const section = this.cur;
    const current = this.si;
    this.enqueue("section_continue", section, {
      continued_to_next_section: true,
    });
    /*LG_DYN*/ const destination = __LG_DYN__ ? this.paidNext?.destination : undefined;
    if (destination) this.paidNext = undefined; /*END_LG_DYN*/

    const pageIndices = this.currentPageIndices();
    const lastOfPage = pageIndices[pageIndices.length - 1] ?? current;
    /*LG_DYN*/ const { order } = this; /*END_LG_DYN*/
    const nextIndex = this.visibleIndexes().find((i) =>
      /*LG_DYN*/ __LG_DYN__ && order ? order.indexOf(i) > order.indexOf(lastOfPage) : /*END_LG_DYN*/
      i > lastOfPage);

    if (nextIndex === undefined) {
      // §3.5.6: advancing past the LAST visible PAGE — and never before —
      // triggers the auction.
      void this.finalize();
      return;
    }
    this.store.pushBack(current);
    /*LG_DYN*/ if (destination) {
      const visible = this.visibleIndexes();
      const target = visible.find(i => {
        const section = this.secs[i]!;
        return section.section_public_id === destination && !("display_mode" in section && section.display_mode === "popup");
      });
      // A named section can be a sibling on a same-screen page. Enter at its
      // first visible section, as an ordinary Continue to that page would.
      const anchor = target !== undefined && !pageIndices.includes(target)
        ? this.pageIndicesFor(destination).find(i => visible.includes(i)) : undefined;
      this.store.setSectionIndex(anchor ?? nextIndex);
    } else /*END_LG_DYN*/
    this.store.setSectionIndex(nextIndex);
    this.enterPage(null);
    this.persist();
  }

  // Round-4 P3a same-screen pages (D-3 operator amendment, 2026-07-20): show
  // EVERY dependency-visible section of the CURRENT page TOGETHER (this.si
  // is the page's anchor — set by the caller via store.setSectionIndex
  // immediately before calling this); a single-section/legacy page is the
  // length-1 case, byte-identical to the pre-amendment one-section-at-a-time
  // behavior. Applies defaults, shows the sections, progress/back/focus
  // (focus the FIRST shown section), section_view per shown section
  // (nav="back" on back-nav).
  private enterPage(
    nav: "back" | null,
    fireView = true,
    focus = true,
    visibleInPage = this.visiblePageIndices(),
  ): void {
    /*LG_DYN*/ if (__LG_DYN__ && this.paidNext && this.cur !== this.paidNext.section) this.paidNext = undefined; /*END_LG_DYN*/
    for (const i of visibleInPage) {
      const section = this.secs[i];
      if (section !== undefined) this.applySectionDefaults(section);
    }
    // Before the sections show: the packs read their fields then.
    this.paint();

/*LG_DYN*/ if (__LG_DYN__) {
      // Boot paints twice. A goTo can also target a sibling already on this screen.
      var openingScreen = fireView && this.currentSectionEl()?.hidden;
    } /*END_LG_DYN*/
    const shownEls = render.showPageSections(this.root, visibleInPage);
    const [first] = shownEls;
    for (let k = 0; k < visibleInPage.length; k++) {
      const i = visibleInPage[k];
      const section = i !== undefined ? this.secs[i] : undefined;
      const sectionEl = shownEls[k];
      if (section === undefined || sectionEl === undefined) continue;
      render.applyComponentVisibility(sectionEl, this.dependencyState(section).components);
      this.applyContinueVisibility(section, sectionEl, k === visibleInPage.length - 1);
      // F18: the page's vehicle questions catch up with the answers (a Make
      // re-selects its saved make after a reload; Year / Model show their
      // make's choices — one cached lookup — or the typed-answer box when it
      // is not there within 1 second). No-op without the live list.
      this.vScan(sectionEl);
      // Restore selection classes for restored/default answers.
      for (const component of section.components) {
        const field = component.internal_field;
        if (field === undefined || field === "") continue;
        const entry = this.store.getAnswer(field);
        const questionEl = qs(sectionEl, `[data-lg-question="${component.question_id.replace(/["\\\]]/g, "\\$&")}"]`);
        if (questionEl === null) continue;
        // E1-NEW-4 (register §E.2): paint the selected state for ANY answered
        // question on entry (restored OR default_applied). The old `component
        // .choices !== undefined` guard skipped TwoButtonYesNo — config-dto
        // never projects `choices` for it (its yes/no buttons carry data-lg-
        // choice but no choice array), so its default fired an
        // answer_default_applied beacon yet NEVER showed selected.
        // applySelectionClasses is a safe no-op on a question with no
        // [data-lg-choice] children (text/select/range), so dropping the guard
        // is both the fix and byte-lean (no regression for choice-array types,
        // which already matched entry.value against their choices).
        if (entry !== undefined) {
          render.applySelectionClasses(questionEl, entry.value);
        }
      }
    }
    // 11 §11.6: back mounts may be FRAME-level (outside the swapped section
    // elements) since v2.5 — scope the visibility toggle to the funnel ROOT
    // so one state drives every [data-lg-back] mount (per-section legacy
    // mounts toggle identically; hidden sections make it a no-op visually).
    // §11.2: an armed history fallback keeps the affordance visible on an
    // empty stack (the click walks browser history instead).
    render.setBackVisible(
      this.root,
      this.store.state.back_stack.length > 0 || this.historyFallbackArmed(),
    );
    if (focus) this.went = true;
    if (focus && first && first.isConnected) render.focusSection(first);
/*LG_DYN*/ if (__LG_DYN__) {
      if (openingScreen) window.scrollTo?.({ top: 0, behavior: "instant" });
    } /*END_LG_DYN*/
    // F18: {make}/{year} in the headlines (vehicle.ts vehicleNames).
    this.vNames();
    this.updateProgressUi();
    if (fireView) {
      for (const i of visibleInPage) {
        this.enqueue("section_view", this.secs[i] || null, nav ? { nav } : undefined);
      }
    }
  }

  // §3.4: on section entry any default_answer is applied ONCE as
  // default_applied (+ answer_default_applied beacon).
  private applySectionDefaults(section: LgSectionConfig): void {
    for (const component of section.components) {
      const field = component.internal_field;
      if (field === undefined || field === "" || component.default_answer === undefined) continue;
      const write = this.store.applyDefault(field, component.default_answer.value, {
        question_id: component.question_id,
        section_public_id: section.section_public_id,
      });
      /*LG_DYN*/ if (__LG_DYN__) {
        if (write) dynamic.c("answer", component.question_key || field, write.entry.value);
      } /*END_LG_DYN*/
      if (write !== null && !this.earlyEvents) {
        this.enqueue("answer_default_applied", section, {
          question_id: component.question_id,
          question_key: txt(component.question_key),
          internal_field: field,
          answer_value_normalized: String(write.entry.value),
          answer_source: "default_applied",
        });
      }
    }
  }

  // Round-4 P3a: progress counts PAGES (denominator = the resolved plan
  // length; numerator = the current section's page index) when a plan
  // exists — a multi-slot page's internal section-to-section transitions
  // keep the SAME page number (the visitor only sees it tick up crossing a
  // PAGE boundary). planMeta null (legacy) falls through to the unchanged
  // per-SECTION count, byte-identical to pre-P3a.
  private updateProgressUi(): void {
    const visible = this.visibleIndexes();
    const pos = visible.indexOf(this.si);
    const section = this.cur;
    // `||`/explicit checks not `?.`/`??` (this file's es2019 build target
    // transpiles chained `?.`/`??` into far costlier ternary chains; this is
    // a 3-link chain).
    const meta = this.planMeta !== null && section !== null ? this.planMeta.get(section.section_public_id) : undefined;
    const page = meta !== undefined ? meta[0] : undefined;
    const total = page !== undefined ? this.pageIds.length : visible.length;
    const current = page !== undefined ? page + 1 : pos === -1 ? 1 : pos + 1;
    render.updateProgress(this.root, current, total);
    // 11 §11.3 footer show_on: first = the first VISIBLE section/page (pos -1
    // normalizes to step 1, matching updateProgress); final = the last one
    // (the banners-view leg rides showCompletionState). The `pos !== -1`
    // guard is load-bearing ONLY on the no-plan path (a plan-resolved
    // section is never pos-ambiguous).
    render.updateFooterVisibility(this.root, current <= 1, page !== undefined ? current === total : pos !== -1 && current === total, current);
  }

  // ----- §3.6 auction -------------------------------------------------------

  private buildAuctionRequest(): LgAuctionRequest {
    const hidden = this.hiddenFields();
    const versions: Record<string, string> = {};
    for (const section of this.secs) {
      versions[section.section_public_id] = section.answer_mapping_version;
    }
    // P4a (D-2): a checkpoint SWITCH already overwrote config's binding fields
    // in place with the target's, so these read the TARGET after a switch (the
    // re-issued token binds it; the server re-validates + re-derives from THERE,
    // never the client echo) and the origin variant before one — byte-identical
    // to pre-P4a on the no-switch path.
    const { state } = this.store;
    return {
      ...this.bindingTuple(),
      funnel_attempt_id: state.funnel_attempt_id,
      signed_config_token: state.signed_config_token,
      answers: this.store.auctionAnswers(hidden),
      answer_mapping_versions: versions,
      session_id: state.session_id,
      page_view_id: state.page_view_id,
    };
  }

  private async finalize(): Promise<void> {
    this.went = true;
    if (this.finalized) { // §3.6 the auction call happens exactly once
      /*LG_DYN*/ const { ended } = this;
      if (__LG_DYN__ && ended) {
        // Back from the end and on again: the same end, nothing is sent. The packs know the end by "pending".
        this.ended = undefined;
        setAttr(this.root, AUCTION, "pending");
        if (!isStr(ended)) this.completeWithAuction(ended, true);
        else if (ended !== "pending") {
          render.showCompletionState(this.root, ended);
          this.store.clearPersisted();
        }
      } /*END_LG_DYN*/
      return;
    }
    this.finalized = true;
    this.store.setAuction({ status: "pending" });
    // OWNER 2026-09-16 — the buffering screen. `pending` was a STORE-ONLY state:
    // nothing on screen changed for the whole provider round trip (1.9s on his
    // own business-loans run), so the visitor kept staring at the form they had
    // just submitted. Stamping the root is the entire runtime cost — styles.ts
    // owns the rest at (0,3,0): it hides the sections and force-shows the
    // SSR-baked [data-lg-buffering] mount past the terminal [hidden] guard.
    // Raised BEFORE the POST (as the reference funnel shows its loading step,
    // then calls fetchListings), so it covers the whole wait including
    // the §3.5.8 retries. Both exits below overwrite this attribute, which is
    // what takes the screen back down — on the error exit that also restores
    // the visitor's own page, with no DOM work and no re-fired section_view.
    setAttr(this.root, AUCTION, "pending");

    if (this.preview) {
      // 09 §9.1: the auction call is DISABLED in preview; the would-fire
      // completion event still reaches the Studio panel via the transport.
      this.store.setAuction({ status: "unfilled" });
      render.showCompletionState(this.root, "unfilled");
      this.beacons.enqueue("quote_complete", { auction_unfilled_reason: "preview_disabled" });
      return;
    }

    const request = this.buildAuctionRequest();
    // A failed mint has already shown the inline notice. A later submit
    // takes the existing HTTP-error exit without posting an unbound lead.
    let outcome = request.funnel_attempt_id ? await postAuction(request) : { ok: false, kind: "http" } as const;
    for (
      let i = 0;
      !outcome.ok && (outcome.kind === "network" || outcome.kind === "malformed") &&
      i < AUCTION_RETRY_DELAYS_MS.length;
      i++
    ) {
      await sleep(AUCTION_RETRY_DELAYS_MS[i] ?? 1000);
      outcome = await postAuction(request);
    }

    if (!outcome.ok) {
      // §3.5.8: inline notice inside the funnel card; beacons continue. The
      // data-lg-auction flip below is also what takes the buffering screen down
      // and puts the visitor's own page back, so the notice lands in a VISIBLE
      // section (a blank page is exactly what §3.5.8 exists to prevent).
      this.store.setAuction({ status: "error" });
      setAttr(this.root, AUCTION, "error");
      render.showRuntimeNotice(this.currentSectionEl() || this.root, FRIENDLY_ERROR);
      /*LG_DYN*/ this.ended = undefined; /*END_LG_DYN*/
      this.finalized = outcome.kind === "tampered"; // network errors may retry via Continue
      return;
    }

    this.completeWithAuction(outcome.response);
  }

  private completeWithAuction(
    response: LgAuctionResponse,
    /*LG_DYN*/ told?: boolean, /*END_LG_DYN*/
  ): void {
    const filled = response.unfilled !== true && response.banners_html !== "";
    this.store.setAuction({
      status: filled ? "filled" : "unfilled",
      ...(response.auction_result_id !== "" ? { auction_result_id: response.auction_result_id } : {}),
      ...(response.banner_render_id !== "" ? { banner_render_id: response.banner_render_id } : {}),
    });

    /*LG_DYN*/ // The visitor went back meanwhile: the end waits for the next Continue, only its event goes now.
    const away = __LG_DYN__ && this.ended;
    if (away) this.ended = response;
    else /*END_LG_DYN*/
    // A funnel redirect rule matched (`go`): no banners by design, so the
    // buffering screen stays up until the navigation below — this used to show
    // an empty results page and never leave it.
    if (!response.go) render.showCompletionState(this.root, filled ? "filled" : "unfilled");
    const mount = filled
      /*LG_DYN*/ && !away /*END_LG_DYN*/
      ? render.injectBanners(this.root, response.banners_html) : null;

    // §3.5.6: quote_complete fires when the auction response is received —
    // filled or unfilled. State is cleared on quote_complete (§3.2 state row).
    /*LG_DYN*/ if (!told) /*END_LG_DYN*/
    this.beacons.enqueue("quote_complete", {
      auction_result_id: response.auction_result_id,
      banner_render_id: response.banner_render_id,
    });
    /*LG_DYN*/ if (away) return; /*END_LG_DYN*/
    this.store.clearPersisted();
    // The queued beacons flush on pagehide (sendBeacon), so leaving now keeps
    // the quote_complete above. replace(), not assign(): the redirect stands
    // in for the funnel, so Back from the target leaves the finished funnel
    // behind instead of restoring it mid-buffering.
    if (response.go) return location.replace(response.go);

    // §3.6 impressions: ≥50% for ≥1s, exactly once per
    // (page_view_id, banner_render_id, slot_index) per event type.
    if (mount !== null && response.impressions.length > 0) {
      observeImpressions(mount, response.impressions, {
        pageViewId: this.store.state.page_view_id,
        firedSet: this.firedImpressions,
        fire: (imp) => {
          this.beacons.enqueue(imp.event_type, {
            offer_id: imp.offer_id,
            placement_id: imp.placement_id,
            carrier_key: imp.carrier_key || "",
            carrier_position: imp.slot_index,
            auction_result_id: imp.auction_result_id,
            banner_render_id: imp.banner_render_id,
          });
        },
      });
    }
  }

  // ----- test surface (§3.2 engine row) ------------------------------------

  private exposeEngine(): void {
    const { store, beacons } = this;
    const { state } = store;
    (window as unknown as { __LG_ENGINE__?: unknown }).__LG_ENGINE__ = {
      version: LG_ENGINE_VERSION,
      preview: this.preview,
      getState: () => ({
        session_id: state.session_id,
        page_view_id: state.page_view_id,
        funnel_attempt_id: state.funnel_attempt_id,
        section_index: state.section_index,
        back_stack: [...state.back_stack],
        auction: { ...state.auction },
      }),
      getAnswers: () => store.answerValues(),
      getBeaconStats: () => ({
        sentBatches: beacons.sentBatches,
        sentEvents: beacons.sentEvents,
        droppedEvents: beacons.droppedEvents,
        pending: beacons.pendingCount(),
      }),
    };
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

export async function bootLeadgenRuntime(): Promise<void> {
  const byId = document.getElementById("lg-funnel-root");
  const mount = qs(document, "[data-lg-mount]");
  const root =
    byId ??
    (mount !== null && mount.parentElement instanceof HTMLElement ? mount.parentElement : null) ??
    (mount instanceof HTMLElement ? mount : null);
  if (root === null) return;

  const configEl = document.getElementById("lg-config");
  let config: LgPublicConfig | null = null;
  if (configEl !== null) {
    // Dedicated try/catch: a corrupt inline config renders the notice, never
    // a blank page / thrown boot.
    try {
      config = JSON.parse(configEl.textContent || "") as LgPublicConfig;
    } catch {
      config = null;
    }
  }
  if (config === null || !isArray(config.sections)) {
    render.showRuntimeNotice(root, FRIENDLY_ERROR);
    return;
  }

  const preview =
    attr(root, "data-lg-preview") === "1" ||
    qs(document, '[data-lg-preview="1"]') !== null;

  const engine = new LgEngine(root, config, preview);
  try {
    await engine.init();
  } catch {
    // Any unexpected init failure degrades to the §3.5.8 notice — the
    // server-rendered first section stays visible either way.
    render.showRuntimeNotice(root, FRIENDLY_ERROR);
  }
}

// Auto-boot in a real browser only — importing this module under node/vitest
// stays inert (no DOM globals touched at module scope beyond typeof checks).
/*LG_DYN*/ scheduleBoot: /*END_LG_DYN*/
if (typeof window !== "undefined" && typeof document !== "undefined") {
  const start = (): void => {
    void bootLeadgenRuntime();
  };
  /*LG_DYN*/ if (__LG_DYN__) {
    // The deferred engine runs at interactive, ahead of the deferred packs.
    if (document.readyState === "complete") start();
    else document.addEventListener("DOMContentLoaded", start, { once: true });
    break scheduleBoot;
  } /*END_LG_DYN*/
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
}
