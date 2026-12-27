import type { Context } from "hono";
import type { Env } from "../../../../../env";
import { productOfferKeyGet } from "../../../../../leadgen/dyn-vault";
import type { DynPaymentOffer } from "../../registry";
import type { Product } from "../../shared/product-offer";
import { base64UrlEncode } from "../../shared/test-visit";
import {
  hasBlockingMonetaryReceipt, PAYPRO_COMPLETED_LEASE_MS, PaymentInputError, payProMonetaryReceipts, projectedPayProLease, resolveBuyer,
  verifiedPayProDeclineOrderId,
} from "./identity";
import { checkoutFunnelSource } from "./labels";
import { buildPayProLtv13Attribution, ltvEligible, readLtvPublication } from "./ltv";
import { isLtv13Decimal, isLtv13DeductionRate, LTV13_KEYS } from "./ltv-value";
import { checkTicket, couponFor, findProduct, loadPaymentOffer, OfferError, offerKey, readTestFlag, resolveOfferPlan } from "./offer";
import { configuredAppPlanId, requirePlanId } from "./plans";
import { createAttempt, getAttempt, PayLockBusyError, withVisitorLock, type PayAttempt } from "./store";

type PaymentContext = Context<{ Bindings: Env }>;
type Kind = "primary" | "upsell";
type Summary = { listPriceCents: number; introDiscountCents: number; totalTodayCents: number; currency: string };
type BuyerLock = { key: string; token: string };

const HOLDS_BUYER_LOCK = `EXISTS (SELECT 1 FROM leadgen_dyn_pay_locks WHERE lock_key = ? AND token = ? AND expires_at > ?)`;
const lockParams = (lock: BuyerLock): [string, string, number] => [lock.key, lock.token, Date.now()];

const ATTRIBUTION_KEYS = [
  "ab_variant", "funnel_source", "fbc", "fbp", "tiktok_event_id",
  ...LTV13_KEYS, "plan_type", "site_host",
] as const;
const LTV_KEYS: ReadonlySet<string> = new Set(LTV13_KEYS);
const UNVERIFIED_BUYER = "paypro:unverified"; // Outside the app's user ID alphabet.
const PAYPRO_UNPAID_LEASE_MS = 5 * 60_000;
const EXCLUDED_US_REGIONS = new Set([
  "AL", "AZ", "CA", "CO", "CT", "DC", "FL", "IA", "KS",
  "KY", "NE", "NV", "ND", "OH", "OK", "TX", "VT", "WV",
]);
export const PAYPRO_TECHNICAL_FAILURE_REASONS: ReadonlySet<string> = new Set([
  "load_failure", "timeout", "catalog_unconfigured", "eligibility_unavailable",
  "checkout_unavailable", "auth_failure", "session_unavailable",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

const MINT_FAILURES = new Set([
  "LOCK_HELD", "LOCK_ACQUIRE_FAILED", "LOCK_RELEASE_FAILED",
  "PAYPRO_LEASE_CHANGED", "PAYPRO_ATTEMPT_REUSED", "PAYPRO_CHECKOUT_LEASE_INVALID",
]);

function errorResponse(error: unknown, operation: "mint" | "completed" | "technical_failure" = "mint"): Response {
  const failure = error instanceof OfferError || error instanceof PaymentInputError ? error :
    error instanceof PayLockBusyError ? new OfferError(error.code, 409) : new OfferError("CHECKOUT_UNAVAILABLE", operation === "completed" ? 503 : 500);
  if (failure.status >= 500) {
    const cause = error instanceof Error ? error.cause ?? error : error;
    const label = cause instanceof Error && MINT_FAILURES.has(cause.message) ? cause.message.toLowerCase() : "other";
    console.info(`paypro_${operation}_refused`, { status: failure.status, code: failure.code, failure: label });
  }
  const message = failure.code === "PURCHASE_ALREADY_ACTIVE" ? "You already have an active membership." :
    "We couldn't complete this checkout request. Please try again.";
  return json({ error: { code: failure.code, message } }, failure.status);
}

function pending(reason: "lease" | "hold_open" | "completed" | "monetary_evidence_unresolved" = "lease", orderId?: string | null): Response {
  return json({ error: {
    code: "PAYPRO_PENDING", message: "Your PayPro checkout is awaiting confirmation.",
    reason, orderId: orderId ?? undefined,
  } }, 409);
}

async function readBody(c: PaymentContext) {
  const body = await c.req.json<unknown>().catch(() => null);
  if (!isRecord(body)) throw new OfferError("INVALID_REQUEST", 400);
  return body;
}

function isCents(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function parseSummary(value: unknown): Summary | undefined {
  if (!isRecord(value) || Object.keys(value).length !== 4) return undefined;
  const { listPriceCents, introDiscountCents, totalTodayCents, currency } = value;
  if (!isCents(listPriceCents) || !isCents(introDiscountCents) || !isCents(totalTodayCents) ||
      listPriceCents - introDiscountCents !== totalTodayCents ||
      typeof currency !== "string" || !/^[A-Za-z]{3}$/u.test(currency)) return undefined;
  return { listPriceCents, introDiscountCents, totalTodayCents, currency: currency.toUpperCase() };
}

function validLtvLabels(labels: Record<string, unknown>) {
  if (Object.keys(labels).some(key => key.startsWith("ltv13_") && !LTV_KEYS.has(key))) return false;
  return LTV13_KEYS.every(key => {
    const value = labels[key];
    if (typeof value !== "string" || value.length > 200) return false;
    if (key === "ltv13_currency") return /^[a-z]{3}$/iu.test(value);
    if (key === "ltv13_model" || key === "ltv13_version") return value.trim() !== "";
    return key === "ltv13_deduction_rate" ? isLtv13DeductionRate(value) : isLtv13Decimal(value);
  });
}

function parseAttribution(labels: unknown): Record<string, string> {
  const attribution: Record<string, string> = {};
  if (labels === undefined) return attribution;
  if (!isRecord(labels)) throw new OfferError("INVALID_REQUEST", 400);
  const includeLtv = validLtvLabels(labels);
  for (const key of ATTRIBUTION_KEYS) {
    const value = labels[key];
    if (value === undefined || (LTV_KEYS.has(key) && !includeLtv)) continue;
    if (typeof value !== "string") throw new OfferError("INVALID_REQUEST", 400);
    attribution[key] = value.slice(0, 200);
  }
  return attribution;
}

function validId(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= limit;
}

function parseMint(body: Record<string, unknown>) {
  const { kind, product_id, attempt_id, replaces_attempt_id, locale } = body;
  if ((kind !== "primary" && kind !== "upsell") || !validId(product_id, 200) || !validId(attempt_id, 64) ||
      (replaces_attempt_id !== undefined && (!validId(replaces_attempt_id, 64) || replaces_attempt_id === attempt_id)) ||
      (locale !== undefined && (typeof locale !== "string" || locale.length > 16 || !/^[a-z]{2}(-[a-z]{2})?$/i.test(locale)))) {
    throw new OfferError("INVALID_REQUEST", 400);
  }
  return {
    kind, productId: product_id, attemptId: attempt_id, replacesAttemptId: replaces_attempt_id, locale,
    attribution: parseAttribution(body.labels), summary: parseSummary(body.summary),
  } as const;
}

interface CheckoutUrlInput {
  productId: string; planId: string; userId: string; email: string; attemptId: string; kind: Kind;
  signingKey: string; testMode: boolean; secretKey?: string;
  locale?: string; parentDomain?: string; pageTemplate?: string; couponCode?: string; variant?: string;
  attribution?: Readonly<Record<string, string>>; summary?: Summary;
}

export async function buildPayProCheckoutUrl(input: CheckoutUrlInput): Promise<string> {
  const planId = requirePlanId(input.planId);
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(input.signingKey),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  async function sign(message: string) {
    const bytes = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
    return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
  }

  const url = new URL("https://store.payproglobal.com/checkout");
  const params = url.searchParams;
  const prefix = input.locale?.trim().toLowerCase().split(/[-_]/u)[0];
  params.set("products[1][id]", input.productId);
  params.set("currency", "USD");
  params.set("language", prefix === "jp" || prefix === "ja" ? "ja" : prefix === "es" ? "es" : "en");
  params.set("billing-email", input.email);
  if (input.parentDomain?.trim()) params.set("parent-domain", input.parentDomain.trim());
  if (input.pageTemplate) params.set("page-template", input.pageTemplate);
  if (input.couponCode !== undefined) params.set("coupon-code-to-add", input.couponCode);
  params.set("x-userId", input.userId);
  params.set("x-sig", await sign("v1:" + input.userId));
  params.set("x-attemptId", input.attemptId);
  params.set("x-attemptSig", await sign(JSON.stringify(["paypro-attempt-v1", input.userId.toLowerCase(), input.attemptId])));
  params.set("x-planId", planId);
  if (input.kind === "upsell") {
    params.set("x-kind", "upsell");
    if (input.variant !== undefined) params.set("x-variant", input.variant);
  }
  for (const name of ATTRIBUTION_KEYS) {
    const value = input.attribution?.[name];
    if (value !== undefined) params.set("x-" + name, value.slice(0, 200));
  }
  if (input.testMode && input.secretKey) {
    params.set("use-test-mode", "true");
    params.set("secret-key", input.secretKey);
  }
  const summary = parseSummary(input.summary);
  if (summary) {
    params.set("mt-list", String(summary.listPriceCents));
    params.set("mt-save", String(summary.introDiscountCents));
    params.set("mt-total", String(summary.totalTodayCents));
    params.set("mt-cur", summary.currency);
  }
  return url.toString();
}

// The account API serves both a bare status and a { success, data } envelope.
function statusRecords(payload: unknown): Record<string, unknown>[] {
  if (!isRecord(payload) || (payload.data !== undefined && !isRecord(payload.data))) return [];
  const records = isRecord(payload.data) ? [payload, payload.data] : [payload];
  return records.some(row => row.success === false || row.error !== undefined) ? [] : records;
}

function pendingPayProOrderId(records: Record<string, unknown>[]) {
  const pendingOrder = records.at(-1)?.pendingPayproOrder;
  if (isRecord(pendingOrder) && typeof pendingOrder.orderId === "string" && pendingOrder.orderId.trim()) {
    return pendingOrder.orderId;
  }
}

function excludedPayProRegion(request: Request): boolean {
  const country = request.cf?.country;
  const region = request.cf?.regionCode;
  if (typeof country !== "string" || !country.trim() || typeof region !== "string" || !region.trim()) return true;
  return country.trim().toUpperCase() === "US" && EXCLUDED_US_REGIONS.has(region.trim().toUpperCase());
}

function statusTime(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(new Date(value).getTime()) ? value : undefined;
  if (typeof value !== "string") return undefined;
  const parts = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(value);
  const time = Date.parse(value);
  if (!parts || !Number.isFinite(time) || Number(parts[2]) > 23 || Number(parts[3]) > 59 || Number(parts[4]) > 59 ||
      Number(parts[5]) > 23 || Number(parts[6]) > 59 ||
      new Date(parts[1] + "T00:00:00Z").toISOString().slice(0, 10) !== parts[1]) return undefined;
  return time;
}

function subscriptionLive(sub: unknown): boolean | undefined {
  if (sub === null) return false;
  if (!isRecord(sub) || (sub.currentPeriodEnd != null && statusTime(sub.currentPeriodEnd) === undefined)) return undefined;
  const endedAt = statusTime(sub.payproAccessEndedAt);
  if (sub.payproAccessEndedAt !== undefined && endedAt === undefined) return undefined;
  switch (sub.status) {
    case "active": case "trialing": case "past_due": return true;
    case "canceled": return endedAt === undefined || endedAt > Date.now();
    case "unpaid": case "incomplete": case "incomplete_expired": return false;
    default: return undefined;
  }
}

function hasLivePrimary(records: Record<string, unknown>[]): boolean | undefined {
  let trueFlag = false;
  let falseFlag = false;
  let bothFalse = false;
  let live: boolean | undefined;
  for (const row of records) {
    const { hasPrimarySubscription, isPremium } = row;
    if ([row.success, hasPrimarySubscription, isPremium].some(v => v !== undefined && typeof v !== "boolean")) return undefined;
    trueFlag ||= hasPrimarySubscription === true || isPremium === true;
    falseFlag ||= hasPrimarySubscription === false || isPremium === false;
    bothFalse ||= hasPrimarySubscription === false && isPremium === false;
    for (const key of ["primarySubscription", "primary", "subscription"]) {
      if (row[key] === undefined) continue;
      const active = subscriptionLive(row[key]);
      if (active === undefined) return undefined;
      live = active || live === true;
    }
  }
  if (trueFlag) return true;
  if (bothFalse) return false;
  return falseFlag ? undefined : live;
}

function addonEntitlement(product: Product) {
  return product.addon_route ?? (product.paypro_variant ? "feature_unlock" : "special");
}

// A pre-existing entitlement cannot be evidence that this new checkout succeeded.
function requireAvailableAddon(status: Record<string, unknown>, product: Product) {
  const primary = status.primarySubscription !== undefined ? status.primarySubscription :
    status.primary !== undefined ? status.primary : status.subscription !== undefined ? status.subscription : status;
  const active = (value: unknown) => typeof value === "string" && ["active", "trialing", "past_due"].includes(value);
  if (!isRecord(primary) || primary.provider !== "payproglobal" ||
      !(active(primary.status) || primary === status && primary.status === undefined && status.hasPrimarySubscription === true)) {
    throw new OfferError("UPSELL_REQUIRES_PAYPRO_PRIMARY", 409);
  }
  if (primary.cancelAtPeriodEnd !== undefined && typeof primary.cancelAtPeriodEnd !== "boolean") {
    throw new OfferError("ELIGIBILITY_UNAVAILABLE", 503);
  }
  if (primary.cancelAtPeriodEnd) throw new OfferError("UPGRADE_BLOCKED_AFTER_CANCEL", 409);
  if (addonEntitlement(product) === "feature_unlock") {
    const unlocks = status.purchasedFeatureUnlocks;
    if (unlocks !== undefined && (!Array.isArray(unlocks) || unlocks.some(value => typeof value !== "string"))) {
      throw new OfferError("ELIGIBILITY_UNAVAILABLE", 503);
    }
    if (unlocks?.some((value: string) => ["sleep_reset", "belly_reset", "bundle"].includes(value))) {
      throw new OfferError("UPSELL_ALREADY_OWNED", 409);
    }
    if (!["bundle", "sleep", "belly"].includes(product.paypro_variant ?? "")) throw new OfferError("CATALOG_UNCONFIGURED", 503);
  } else {
    const special = status.specialSubscription;
    if (special != null && (!isRecord(special) || !validId(special.status, 64))) throw new OfferError("ELIGIBILITY_UNAVAILABLE", 503);
    if (isRecord(special) && active(special.status)) throw new OfferError("UPSELL_ALREADY_OWNED", 409);
  }
}

// The add-on can follow a just-paid primary while its unpaid or completed lease still blocks.
// Only the app's live PayPro order and an applied receipt for that order identify the settled attempt.
async function settlePrimaryLease(
  db: D1Database, buyer: Awaited<ReturnType<typeof accountBuyer>>, status: Record<string, unknown> | undefined,
  trustedReceipts: boolean, lock: BuyerLock,
) {
  const primary = status?.primarySubscription ?? status?.primary ?? status?.subscription;
  if (!isRecord(primary) || primary.provider !== "payproglobal" || subscriptionLive(primary) !== true ||
      typeof primary.providerOrderId !== "string" || !primary.providerOrderId.trim() || !Array.isArray(status?.payproMonetaryReceipts)) return;
  // A reversal can arrive while the primary still looks active and its original charge receipt remains applied.
  if (Array.isArray(status.payproOrderOutcomes) && status.payproOrderOutcomes.some(row =>
    isRecord(row) && row.orderId === primary.providerOrderId && (row.outcome === "refunded" || row.outcome === "charged_back"))) return;
  for (const receipt of status.payproMonetaryReceipts) {
    if (isRecord(receipt) && receipt.applied === true && receipt.orderId === primary.providerOrderId &&
        typeof receipt.at === "string" && statusTime(receipt.at) !== undefined && validId(receipt.attemptId, 64)) {
      await db.prepare(`UPDATE leadgen_dyn_pay_attempts SET status = 'succeeded', provider_ref = ?, updated_at = datetime('now')
        WHERE buyer_key = ? AND attempt_id = ? AND provider = 'paypro' AND kind = 'plan'
          AND (status = 'pending' OR (status = 'completed' AND ?))
          AND COALESCE(json_extract(result_json, '$.accountBase'), ?) = ? AND ${HOLDS_BUYER_LOCK}`)
        .bind(primary.providerOrderId, buyer.userId, receipt.attemptId, Number(trustedReceipts),
          buyer.base, buyer.base, ...lockParams(lock)).run();
      return;
    }
  }
}

async function readSubscriptionStatus(base: string, authorization: string) {
  try {
    const response = await fetch(base.replace(/\/+$/u, "") + "/stripe/subscription/status", {
      method: "GET", headers: { Authorization: authorization }, redirect: "manual", cache: "no-store",
      signal: AbortSignal.timeout(6_000),
    });
    if (response.ok) return statusRecords(await response.json());
    await response.body?.cancel();
  } catch { /* Unreadable account status cannot authorize another checkout. */ }
  return [];
}

async function accountBuyer(c: PaymentContext, configuredBase: string | undefined) {
  const base = configuredBase?.trim().replace(/\/+$/u, "");
  const authorization = c.req.header("Authorization");
  const buyer = await resolveBuyer({ identity: "app_account", appApiBase: base, authorization });
  if (!base || !authorization || !buyer.userId) throw new PaymentInputError("ACCOUNT_UNAVAILABLE");
  return { userId: buyer.userId, email: buyer.email, base, authorization };
}

async function bearerDigest(attemptId: string, authorization: string) {
  const token = authorization.replace(/^Bearer +/iu, "");
  const input = new TextEncoder().encode(JSON.stringify([attemptId, token]));
  return base64UrlEncode(new Uint8Array(await crypto.subtle.digest("SHA-256", input)));
}

async function verifyAttemptBuyer(db: D1Database, attempt: PayAttempt, buyer: Awaited<ReturnType<typeof accountBuyer>>, priceListId?: string | null) {
  const denied = () => new OfferError("ATTEMPT_NOT_OWNER", 403);
  const saved = attemptResult(attempt);
  if (priceListId !== undefined && saved.priceListId !== undefined && saved.priceListId !== priceListId) throw denied();
  if (attempt.buyerKey === buyer.userId) return attempt;
  if (attempt.buyerKey !== UNVERIFIED_BUYER || attempt.status !== "failed" ||
      saved.bearerDigest !== await bearerDigest(attempt.attemptId, buyer.authorization)) throw denied();

  // A recovered profile authenticates the bearer that originally encountered the outage.
  await db.prepare(`UPDATE leadgen_dyn_pay_attempts SET buyer_key = ?, result_json = json_remove(result_json, '$.bearerDigest'), updated_at = datetime('now')
    WHERE attempt_id = ? AND buyer_key = ? AND status = 'failed'`)
    .bind(buyer.userId, attempt.attemptId, UNVERIFIED_BUYER).run();
  const claimed = await getAttempt(db, attempt.attemptId);
  if (claimed?.buyerKey !== buyer.userId) throw denied();
  return claimed;
}

export function payProTestBuyer(offer: DynPaymentOffer, userId: string, unforced: boolean): boolean {
  const settings = offer.payment_settings;
  const ids = settings && "test_user_ids" in settings ? settings.test_user_ids : undefined;
  return offer.mode === "test" && unforced && Array.isArray(ids) &&
    ids.some(id => typeof id === "string" && id.trim() === userId);
}

async function ltvAttribution(env: Env, offer: DynPaymentOffer, product: Product, summary?: Summary) {
  const settings = offer.payment_settings;
  if (!summary || !settings?.ltv?.enabled) return;
  try {
    const plan = await resolveOfferPlan(env, offer, product);
    if (!ltvEligible(plan, settings.ltv, settings.plan_source ?? "offer")) return;
    const publication = await readLtvPublication(settings.ltv.url, fetch, undefined, offer.forecast);
    if (publication) return buildPayProLtv13Attribution({
      json: publication, plan, purchasedAtMs: Date.now(), currency: summary.currency, chargeCents: summary.totalTodayCents,
    });
  } catch (error) {
    if (!(error instanceof PaymentInputError)) throw error;
  }
}

type PlanLease = { attemptId: string; status: "pending" | "completed"; mintedAt: number; orderId: string | null; completedAt: number | null };
type Retirement = Pick<PlanLease, "attemptId" | "status" | "orderId" | "completedAt"> & { declineOrder?: string };

async function checkPrimaryMint(
  db: D1Database, buyer: Awaited<ReturnType<typeof accountBuyer>>, records: Record<string, unknown>[], live: boolean | undefined,
  input: ReturnType<typeof parseMint>, retire: Retirement[], lock: BuyerLock,
): Promise<Response | undefined> {
  const now = Date.now();
  const { results: leases } = await db.prepare(`SELECT attempt_id AS attemptId, status, provider_ref AS orderId,
      round(unixepoch(created_at, 'subsec') * 1000) AS mintedAt, completed_at AS completedAt,
      json_extract(result_json, '$.accountBase') AS accountBase
    FROM leadgen_dyn_pay_attempts WHERE buyer_key = ? AND provider = 'paypro' AND kind = 'plan'
      AND (status = 'pending' OR (status = 'completed' AND completed_at > ?))`)
    .bind(buyer.userId, now - PAYPRO_COMPLETED_LEASE_MS).all<PlanLease & { accountBase: string | null }>();
  const sameAccount = (lease: typeof leases[number]) => lease.accountBase === null || lease.accountBase === buyer.base;
  if (live) {
    const resolved = projectedPayProLease(records[0], leases.filter(sameAccount));
    if (resolved) {
      const changed = await db.prepare(`UPDATE leadgen_dyn_pay_attempts SET status = 'succeeded', provider_ref = ?, updated_at = datetime('now')
        WHERE buyer_key = ? AND attempt_id = ? AND provider = 'paypro' AND kind = 'plan'
          AND status IN ('pending', 'completed') AND ${HOLDS_BUYER_LOCK}`)
        .bind(resolved.orderId, buyer.userId, resolved.attemptId, ...lockParams(lock)).run();
      if (changed.meta.changes !== 1) throw new PayLockBusyError();
    }
    throw new OfferError("PURCHASE_ALREADY_ACTIVE", 409);
  }
  const receipts = payProMonetaryReceipts(records[0]);
  // The app can journal OrderCharged or TrialCharge before projecting a primary. An unpaid
  // lease from another quote, even an expired one, may identify that same buyer's charge.
  for (const lease of leases) {
    if (!Number.isSafeInteger(lease.mintedAt)) throw new OfferError("ELIGIBILITY_UNAVAILABLE", 503);
    if (lease.status === "pending" && (!sameAccount(lease) || hasBlockingMonetaryReceipt(receipts, lease))) {
      return pending("monetary_evidence_unresolved", lease.orderId);
    }
  }

  const holdClear = records.every(row => row.pendingPayproOrder == null);
  let replaced = false;
  for (const lease of leases) {
    const replacing = input.replacesAttemptId === lease.attemptId;
    if (lease.status === "completed") {
      const orderId = sameAccount(lease) ? verifiedPayProDeclineOrderId(records[0], lease, live, receipts) : undefined;
      if (!orderId || (input.replacesAttemptId !== undefined && !replacing)) return pending("completed", lease.orderId);
      if (input.attemptId === lease.attemptId) throw new OfferError("INVALID_REQUEST", 400);
      retire.push({ ...lease, declineOrder: orderId });
    } else {
      const open = lease.mintedAt + PAYPRO_UNPAID_LEASE_MS > now;
      if (open && (!replacing || live !== false || !holdClear)) return pending("lease", lease.orderId);
      if (!open && (replacing || input.replacesAttemptId === undefined) && (live !== false || !holdClear)) {
        throw new OfferError("ELIGIBILITY_UNAVAILABLE", 503);
      }
      if (replacing) retire.push(lease);
    }
    replaced ||= replacing;
  }
  if (input.replacesAttemptId !== undefined && !replaced) return pending();
  if (live === undefined) throw new OfferError("ELIGIBILITY_UNAVAILABLE", 503);
}

async function issueCheckout(
  db: D1Database, attempt: PayAttempt, retire: Retirement[], lock: BuyerLock, metadata: { field: string; value: string },
) {
  // One conditional write retires the observed checkouts and opens the successor together.
  // The snapshot is evaluated before any update, including when a slow catalog read outlasts the lock.
  const result = await db.prepare(`WITH retiring AS (
      SELECT value ->> '$.attemptId' AS id, value ->> '$.status' AS status, value ->> '$.orderId' AS order_id,
        value ->> '$.completedAt' AS completed_at, value ->> '$.declineOrder' AS decline_order FROM json_each(?)
    ), permitted AS MATERIALIZED (
      SELECT attempt_id FROM leadgen_dyn_pay_attempts AS successor
      WHERE attempt_id = ? AND buyer_key = ? AND status IN ('created','failed') AND ${HOLDS_BUYER_LOCK}
        AND NOT EXISTS (SELECT 1 FROM retiring r LEFT JOIN leadgen_dyn_pay_attempts old ON old.attempt_id = r.id
          WHERE old.buyer_key IS NOT successor.buyer_key OR old.status IS NOT r.status
            OR old.provider_ref IS NOT r.order_id OR old.completed_at IS NOT r.completed_at)
    ), transitions AS (
      SELECT attempt_id AS id, 'pending' AS next_status, NULL AS decline_order FROM permitted
      UNION ALL SELECT id, 'canceled', decline_order FROM retiring WHERE EXISTS (SELECT 1 FROM permitted)
    )
    UPDATE leadgen_dyn_pay_attempts AS a SET status = t.next_status, updated_at = datetime('now'),
      created_at = CASE WHEN t.next_status = 'pending' THEN datetime('now', 'subsec') ELSE a.created_at END,
      result_json = CASE WHEN t.next_status = 'pending' THEN json_set(COALESCE(a.result_json, '{}'), ?, ?) ELSE a.result_json END,
      provider_ref = COALESCE(t.decline_order, a.provider_ref)
    FROM transitions t WHERE a.attempt_id = t.id`)
    .bind(JSON.stringify(retire), attempt.attemptId, attempt.buyerKey, ...lockParams(lock), metadata.field, metadata.value).run();
  if (result.meta.changes !== retire.length + 1) throw new PayLockBusyError();
}

async function mintCheckout(
  c: PaymentContext, input: ReturnType<typeof parseMint>, offer: DynPaymentOffer, product: Product,
  buyer: Awaited<ReturnType<typeof accountBuyer>>, attempt: PayAttempt, couponCode: string | undefined, lock: BuyerLock,
  unforced: boolean,
) {
  const db = c.env.DB;
  const records = await readSubscriptionStatus(buyer.base, buyer.authorization);
  const orderId = pendingPayProOrderId(records);
  if (orderId !== undefined) return pending("hold_open", orderId);
  const live = hasLivePrimary(records);
  const retire: Retirement[] = [];
  let entitlementKey: string | null = null;
  let addonEvidence: { priorOrders: string[]; entitlementOnlyMs: number } | undefined;
  if (input.kind === "primary") {
    const blocked = await checkPrimaryMint(db, buyer, records, live, input, retire, lock);
    if (blocked) return blocked;
  } else {
    if (live === undefined) throw new OfferError("ELIGIBILITY_UNAVAILABLE", 503);
    const status = records.at(-1)!;
    const journal = payProMonetaryReceipts(records[0]);
    requireAvailableAddon(status, product);
    await settlePrimaryLease(db, buyer, status, journal !== null, lock);
    // The app exposes one coaching row and one set of feature unlocks across all its offers.
    // Two checkouts for the same entitlement cannot independently confirm from that account-wide state.
    entitlementKey = JSON.stringify([buyer.base.replace(/\/+$/u, ""), addonEntitlement(product)]);
    const prior = await db.prepare(`SELECT attempt_id AS attemptId, quote_id, offer_id, product_id, status, provider_ref AS orderId,
      completed_at AS completedAt,
      round(unixepoch(created_at, 'subsec') * 1000) AS mintedAt FROM leadgen_dyn_pay_attempts
      WHERE buyer_key = ? AND provider = 'paypro' AND kind = 'addon' AND status = 'pending'
      AND (json_extract(result_json, '$.addonEntitlement') = ? OR
        (json_extract(result_json, '$.addonEntitlement') IS NULL AND offer_id = ? AND product_id = ?))`)
      .bind(buyer.userId, entitlementKey, offer.id, product.id)
      .all<PlanLease & { quote_id: number; offer_id: string; product_id: string }>();
    const replacing = (row: typeof prior.results[number]) => row.attemptId === input.replacesAttemptId &&
      row.quote_id === attempt.quoteId && row.offer_id === offer.id && row.product_id === product.id;
    const receipts = Array.isArray(status.payproMonetaryReceipts) ? status.payproMonetaryReceipts : [];
    const outcomes = Array.isArray(status.payproOrderOutcomes) ? status.payproOrderOutcomes : [];
    let unresolved = false;
    for (const row of prior.results) {
      const matching = outcomes.filter(order => isRecord(order) && order.attemptId === row.attemptId);
      const declined = matching.length > 0 && matching.every(order => order.outcome === "declined" && validId(order.orderId, 200));
      if (declined || replacing(row)) {
        if (!Number.isSafeInteger(row.mintedAt) || hasBlockingMonetaryReceipt(journal, row)) return pending("monetary_evidence_unresolved");
        if (records.some(record => record.pendingPayproOrder != null)) return pending();
        retire.push(row);
        if (declined) continue;
      }
      if (row.mintedAt + PAYPRO_UNPAID_LEASE_MS > Date.now() && !replacing(row)) return pending();
      unresolved = true;
    }
    const priorOrders = receipts.flatMap(row =>
      isRecord(row) && row.applied === true && validId(row.orderId, 200) ? [row.orderId] : []);
    // A stale checkout can still settle at the provider after its lease expires.
    // Its successor must correlate a receipt with its own attempt.
    addonEvidence = { priorOrders, entitlementOnlyMs: unresolved ? 0 : 5 * 60_000 };
    const lease = await db.prepare(`SELECT status FROM leadgen_dyn_pay_attempts
      WHERE buyer_key = ? AND provider = 'paypro' AND kind = 'plan'
        AND ((status = 'pending' AND round(unixepoch(created_at, 'subsec') * 1000) > ?) OR
          (status = 'completed' AND completed_at > ?)) LIMIT 1`)
      .bind(buyer.userId, Date.now() - PAYPRO_UNPAID_LEASE_MS, Date.now() - PAYPRO_COMPLETED_LEASE_MS)
      .first<{ status: "pending" | "completed" }>();
    if (lease) return pending(lease.status === "completed" ? "completed" : "lease");
  }
  if (!product.provider_ref?.trim()) throw new OfferError("CATALOG_UNCONFIGURED", 503);
  if (attempt.status !== "created" && attempt.status !== "failed") throw new OfferError("ATTEMPT_SUPERSEDED", 409);
  const settings = offer.payment_settings;
  const paypro = settings?.paypro;
  const secretKey = payProTestBuyer(offer, buyer.userId, unforced)
    ? await productOfferKeyGet(db, c.env, offer.id, "paypro_secret_key", offer.mode) : undefined; // C-32: mode key, else shared
  const testMode = offer.mode === "test";
  if (testMode && !secretKey?.trim()) throw new OfferError("PAYPRO_TEST_ACCESS_DENIED", 403);
  const signingKey = await offerKey(c.env, offer, "paypro_signing_key");
  const attribution = {
    ...input.attribution, ...await ltvAttribution(c.env, offer, product, input.summary), site_host: new URL(c.req.url).hostname,
    funnel_source: checkoutFunnelSource(offer.label_settings, input.attribution),
  };
  const checkoutUrl = await buildPayProCheckoutUrl({
    ...input, productId: product.provider_ref, planId: configuredAppPlanId(product.app_plan_id) ?? product.id,
    variant: product.paypro_variant,
    userId: buyer.userId, email: buyer.email, parentDomain: paypro?.parent_domain, pageTemplate: paypro?.page_template,
    attribution, couponCode, testMode, signingKey, secretKey,
  });
  // Keep the trusted identity authority with the minted plan even if the offer later changes or is archived.
  await issueCheckout(db, attempt, retire, lock, entitlementKey === null
    ? { field: "$.accountBase", value: buyer.base }
    : { field: "$.addonEntitlement", value: entitlementKey });
  return json({ checkoutUrl, delivery: paypro?.delivery ?? "iframe", testMode, attemptId: input.attemptId, addonEvidence });
}

export async function mintHandler(c: PaymentContext): Promise<Response> {
  try {
    const body = await readBody(c);
    const standalone = body.ticket === undefined && body.price_list_id === undefined;
    const ticket = standalone ? undefined : await checkTicket(c.env, body);
    if (!validId(body.quote_id, 200) || !validId(body.offer_id, 200)) throw new OfferError("OFFER_TICKET_INVALID", 403);
    const input = parseMint(body);
    const db = c.env.DB;
    const quote = await db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").bind(body.quote_id).first<{ id: number }>();
    if (!quote) throw new OfferError("QUOTE_NOT_FOUND", 404);
    const offer = await loadPaymentOffer(c.env, body.offer_id);
    // A standalone test host can exercise the regular catalog without an L8 auction.
    if (offer.id !== body.offer_id || standalone && offer.mode !== "test") throw new OfferError("OFFER_TICKET_INVALID", 403);
    if (offer.provider !== "paypro") throw new OfferError("PAYPRO_INELIGIBLE", 400);
    const product = findProduct(offer, input.productId);
    const addon = product.kind === "addon" || !!product.addon_route || !!product.paypro_variant;
    if (addon !== (input.kind === "upsell")) throw new OfferError("PAYPRO_INELIGIBLE", 400);
    const priceListId = typeof body.price_list_id === "string" ? body.price_list_id : undefined;
    const couponCode = couponFor(offer, priceListId, product.id);
    if (priceListId !== undefined && !couponCode) throw new OfferError("PRICE_LIST_NOT_ALLOWED", 403);
    const selection = {
      attemptId: input.attemptId, quoteId: quote.id, offerId: offer.id, productId: product.id, provider: "paypro",
      mode: offer.mode, kind: input.kind === "primary" ? "plan" : "addon", test: Number(await readTestFlag(c.env, c.req.raw, quote.id)),
    } as const;
    const buyer = await accountBuyer(c, offer.payment_settings?.app_api_base).catch(async error => {
      const authorization = c.req.header("Authorization");
      if (error instanceof PaymentInputError && error.code === "ACCOUNT_UNAVAILABLE" && authorization && offer.payment_settings?.app_api_base?.trim()) {
        const digest = await bearerDigest(input.attemptId, authorization);
        await createAttempt(db, { ...selection, buyerKey: UNVERIFIED_BUYER, status: "failed",
          resultJson: JSON.stringify({ bearerDigest: digest, priceListId: priceListId ?? null }) });
      }
      throw error;
    });
    const key = "buyer:" + buyer.userId;
    return await withVisitorLock(db, key, async token => {
      const lock = { key, token };
      // Existing members' add-ons follow the provider of their primary, even off arm.
      if (input.kind === "primary" && excludedPayProRegion(c.req.raw)) {
        return json({ error: {
          code: "PAYPRO_OFF_ARM", reason: "region", message: "Please continue with the available payment option.",
        } }, 409);
      }
      // Bind the authenticated selection before checking the provider catalog, eligibility or keys.
      // Only a successful mint owns a live lease. A technical failure retains its owner for the halt report.
      const { created, attempt: stored } = await createAttempt(db, { ...selection, buyerKey: buyer.userId });
      if (stored.quoteId !== quote.id || stored.offerId !== offer.id || stored.productId !== product.id ||
          stored.provider !== "paypro" || stored.mode !== offer.mode || stored.kind !== selection.kind) {
        throw new OfferError("ATTEMPT_NOT_OWNER", 403);
      }
      const attempt = await verifyAttemptBuyer(db, stored, buyer, priceListId ?? null);
      // Standalone and pre-flag tickets cannot attest an unforced visitor.
      const response = await mintCheckout(c, input, offer, product, buyer, attempt, couponCode, lock, ticket?.f === false).catch(errorResponse);
      if (response.status >= 500 && attempt.status === "created") {
        await db.prepare(`UPDATE leadgen_dyn_pay_attempts SET status = 'failed', updated_at = datetime('now')
          WHERE attempt_id = ? AND status = 'created' AND ${HOLDS_BUYER_LOCK}`).bind(attempt.attemptId, ...lockParams(lock)).run();
      } else if (!response.ok && created) {
        // A business refusal issued no checkout and is not a technical failure the browser can report.
        await db.prepare(`DELETE FROM leadgen_dyn_pay_attempts WHERE attempt_id = ? AND status = 'created' AND ${HOLDS_BUYER_LOCK}`)
          .bind(attempt.attemptId, ...lockParams(lock)).run();
      }
      return response;
    }, { ttlMs: 120_000 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function completedHandler(c: PaymentContext): Promise<Response> {
  try {
    if (!/^Bearer +\S+$/iu.test(c.req.header("Authorization") ?? "")) throw new PaymentInputError("ACCOUNT_MISSING");
    const { quote_id, attempt_id, outcome } = await readBody(c);
    if (!validId(quote_id, 200) || !validId(attempt_id, 64) || (outcome !== undefined && outcome !== "completed")) {
      throw new OfferError("INVALID_REQUEST", 400);
    }
    const notOpen = () => new OfferError("PAYPRO_ATTEMPT_NOT_FOUND", 404);
    const db = c.env.DB;
    const attempt = await db.prepare(`SELECT a.offer_id AS offerId, a.buyer_key AS buyerKey,
        json_extract(a.result_json, '$.accountBase') AS accountBase
      FROM leadgen_dyn_pay_attempts a JOIN leadgen_quotes q ON q.id = a.quote_id
      WHERE a.attempt_id = ? AND q.public_id = ? AND a.provider = 'paypro' AND a.kind = 'plan'`)
      .bind(attempt_id, quote_id).first<{ offerId: string; buyerKey: string; accountBase: string | null }>();
    if (!attempt) throw notOpen();
    // Older minted rows predate the stored authority. New checkouts never take it from this request or a later offer edit.
    let base = attempt.accountBase ?? undefined;
    if (base === undefined) {
      const offer = await loadPaymentOffer(c.env, attempt.offerId);
      if (offer.id !== attempt.offerId || offer.provider !== "paypro") throw notOpen();
      base = offer.payment_settings?.app_api_base;
    }
    const buyer = await accountBuyer(c, base);
    if (buyer.userId !== attempt.buyerKey) throw notOpen();
    const key = "buyer:" + buyer.userId;
    return await withVisitorLock(db, key, async token => {
      const now = Date.now();
      // Expiry alone doesn't retire an unpaid checkout. Only the latest minted primary
      // can complete, and a replay can neither renew nor resurrect its first completion.
      const updated = await db.prepare(`UPDATE leadgen_dyn_pay_attempts
        SET status = 'completed', completed_at = COALESCE(completed_at, ?),
          updated_at = CASE WHEN status = 'pending' THEN datetime('now') ELSE updated_at END
        WHERE attempt_id = ? AND buyer_key = ? AND (status = 'pending' OR (status = 'completed' AND completed_at > ?))
          AND attempt_id = (SELECT attempt_id FROM leadgen_dyn_pay_attempts
            WHERE buyer_key = ? AND provider = 'paypro' AND kind = 'plan' AND status IN ('pending','completed','succeeded','canceled')
            ORDER BY created_at DESC, rowid DESC LIMIT 1) AND ${HOLDS_BUYER_LOCK}`)
        .bind(now, attempt_id, buyer.userId, now - PAYPRO_COMPLETED_LEASE_MS, buyer.userId, key, token, now).run();
      if (updated.meta.changes !== 1) throw notOpen();
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    });
  } catch (error) {
    return errorResponse(error, "completed");
  }
}

export function payProReturnOutcome(orderStatus: string | undefined) {
  const status = orderStatus?.trim().toLowerCase();
  if (status?.startsWith("declined") || status === "canceled" || status === "cancelled") return "declined";
  if (status?.startsWith("waiting")) return "waiting";
  if (status === "processed" || status === "fulfilled" || status === "completed") return "completed";
  return status === "review" ? "review" : "unknown";
}

async function returnOrderStatus(request: Request) {
  const type = request.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase();
  const limit = 65_536;
  if (request.method !== "POST" || type !== "application/x-www-form-urlencoded" || !request.body ||
      !(Number(request.headers.get("Content-Length") ?? 0) <= limit)) return;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });
  try {
    let bytes = 0;
    let form = "";
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) {
        const statuses = new URLSearchParams(form + decoder.decode()).getAll("ORDER_STATUS");
        return statuses.length === 1 ? statuses[0] : undefined;
      }
      bytes += chunk.value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        return;
      }
      form += decoder.decode(chunk.value, { stream: true });
    }
  } catch { /* Malformed returns carry no verified order status. */ }
  finally { reader.releaseLock(); }
}

function returnLocation(cookie: string, outcome: string) {
  const value = /(?:^|;\s*)lg_pp_ret=([^;]*)/u.exec(cookie)?.[1];
  const path = value?.startsWith("/") && !value.startsWith("//") && value.length <= 4096 && value.split(/[?#]/u, 1)[0]!.length <= 512 &&
    !/[\\\u0000-\u001f\u007f]/u.test(value) ? value : "/";
  const hash = path.indexOf("#");
  const target = hash < 0 ? path : path.slice(0, hash);
  const separator = !target.includes("?") ? "?" : /[?&]$/u.test(target) ? "" : "&";
  return target + separator + "lg_pp_return=1&outcome=" + outcome + (hash < 0 ? "" : path.slice(hash));
}

export async function returnHandler(c: PaymentContext): Promise<Response> {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (c.req.method !== "GET" && c.req.method !== "POST") {
    headers.set("Allow", "GET, POST");
    return new Response(null, { status: 405, headers });
  }
  const status = await returnOrderStatus(c.req.raw);
  const outcome = payProReturnOutcome(status);
  if (outcome === "unknown" && status !== undefined) {
    const label = status.trim().toLowerCase();
    console.warn(JSON.stringify({ code: "paypro_return_unknown_status",
      orderStatus: label === "refunded" || label === "chargeback" ? status.trim() : "[redacted]" }));
  }
  headers.set("Location", returnLocation(c.req.header("Cookie") ?? "", outcome));
  return new Response(null, { status: 303, headers });
}

async function forwardHalt(base: string, key: string, reason: string, attemptId: string) {
  const url = base.replace(/\/+$/u, "") + "/billing/paypro/technical-failure";
  const body = JSON.stringify({ source: "funnel", reason, attemptId, occurredAt: new Date().toISOString() });
  for (let i = 0; i < 2; i++) {
    try {
      const response = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json", "x-internal-api-key": key },
        body, redirect: "manual", signal: AbortSignal.timeout(3_000),
      });
      await response.body?.cancel().catch(() => undefined);
      if (response.ok) return;
      console.warn(JSON.stringify({ code: "paypro_halt_rejected", status: response.status }));
      if (response.status < 500 || response.status >= 600) return;
    } catch {
      console.warn(JSON.stringify({ code: "paypro_halt_failed" }));
    }
  }
}

function attemptResult(attempt: PayAttempt): Record<string, unknown> {
  const result: unknown = JSON.parse(attempt.resultJson ?? "{}");
  if (!isRecord(result)) throw new OfferError("CHECKOUT_UNAVAILABLE", 500);
  return result;
}

async function scheduleHalt(c: PaymentContext, attempt: PayAttempt, offer: DynPaymentOffer, base: string, reason: string) {
  if (attemptResult(attempt).halt_sent === true) return;
  const db = c.env.DB;
  const key = await offerKey(c.env, offer, "app_internal_key");
  const ctx = c.executionCtx;
  const claim = async () => {
    // A mint retry uses the buyer lock. Patch only our flag on the current document.
    const claimed = await db.prepare(`UPDATE leadgen_dyn_pay_attempts SET
        result_json = json_set(COALESCE(result_json, '{}'), '$.halt_sent', json('true')), updated_at = datetime('now')
      WHERE attempt_id = ? AND buyer_key = ? AND COALESCE(json_extract(result_json, '$.halt_sent'), 0) <> 1`)
      .bind(attempt.attemptId, attempt.buyerKey).run();
    if (claimed.meta.changes === 1) {
      ctx.waitUntil(forwardHalt(base, key, reason, attempt.attemptId));
      return;
    }
    const current = await getAttempt(db, attempt.attemptId);
    if (!current || current.buyerKey !== attempt.buyerKey || attemptResult(current).halt_sent !== true) {
      throw new OfferError("ATTEMPT_NOT_OWNER", 403);
    }
  };

  // Concurrent reports only contend with a claim for this same attempt. A 202 follows its durable write.
  for (let retry = 0; ; retry++) {
    try {
      return await withVisitorLock(db, "paypro-halt:" + attempt.attemptId, claim);
    } catch (error) {
      if (!(error instanceof PayLockBusyError)) throw error;
      const current = await getAttempt(db, attempt.attemptId);
      if (current && attemptResult(current).halt_sent === true) return;
      if (retry === 5) throw error;
      await new Promise(resolve => setTimeout(resolve, 25 * 2 ** retry));
    }
  }
}

export async function technicalFailureHandler(c: PaymentContext): Promise<Response> {
  try {
    const { quote_id, attempt_id, reason } = await readBody(c);
    if (typeof quote_id !== "string" || !validId(attempt_id, 64) ||
        typeof reason !== "string" || !PAYPRO_TECHNICAL_FAILURE_REASONS.has(reason)) throw new OfferError("INVALID_REQUEST", 400);
    const denied = () => new OfferError("ATTEMPT_NOT_OWNER", 403);
    const db = c.env.DB;
    const attempt = await getAttempt(db, attempt_id);
    if (!attempt || attempt.provider !== "paypro" || attempt.status === "created") throw denied();
    const quote = await db.prepare("SELECT public_id FROM leadgen_quotes WHERE id = ?").bind(attempt.quoteId).first<{ public_id: string }>();
    if (quote?.public_id !== quote_id) throw denied();
    const offer = await loadPaymentOffer(c.env, attempt.offerId);
    if (offer.id !== attempt.offerId || offer.provider !== "paypro" || offer.mode !== attempt.mode) throw denied();
    const buyer = await accountBuyer(c, offer.payment_settings?.app_api_base);
    const owned = await verifyAttemptBuyer(db, attempt, buyer);
    await scheduleHalt(c, owned, offer, buyer.base, reason);
    return json({ accepted: true }, 202);
  } catch (error) {
    return errorResponse(error, "technical_failure");
  }
}
