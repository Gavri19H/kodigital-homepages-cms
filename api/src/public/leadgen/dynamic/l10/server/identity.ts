const paymentErrorStatus = {
  ACCOUNT_MISSING: 401,
  ACCOUNT_INVALID: 401,
  ACCOUNT_UNAVAILABLE: 503,
  PLAN_NOT_FOUND: 404,
  PLANS_UPSTREAM: 502,
  STATUS_UNAVAILABLE: 503,
  PAYPRO_PENDING: 409,
  PURCHASE_ALREADY_ACTIVE: 409,
} as const;

export class PaymentInputError extends Error {
  readonly status: number;

  constructor(readonly code: keyof typeof paymentErrorStatus, options?: ErrorOptions) {
    super(code, options);
    this.name = "PaymentInputError";
    this.status = paymentErrorStatus[code];
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const CUSTOMER_USER_ID = /^[A-Za-z0-9_-]{1,32}$/u;

interface ProfileResponse {
  success?: unknown;
  data?: { user?: { id?: unknown; email?: unknown; hasUsedSpecialFirstTimeDiscount?: unknown } };
}

export function purchaseLockKey(buyer: { userId?: string }, attemptId: string): string {
  return buyer.userId ? "buyer:" + buyer.userId : "attempt:" + attemptId;
}

export async function resolveBuyer(input: {
  identity: "app_account" | "email";
  appApiBase?: string;
  authorization?: string | null;
  email?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ userId?: string; email: string; hasUsedSpecialFirstTimeDiscount?: boolean }> {
  if (input.identity === "email") {
    const email = input.email?.trim().toLowerCase();
    if (!email) throw new PaymentInputError("ACCOUNT_MISSING");
    if (!EMAIL.test(email)) throw new PaymentInputError("ACCOUNT_INVALID");
    return { email };
  }

  const { authorization, appApiBase, fetchImpl = fetch } = input;
  if (!authorization || !/^Bearer +\S+$/iu.test(authorization)) throw new PaymentInputError("ACCOUNT_MISSING");
  if (!appApiBase) throw new PaymentInputError("ACCOUNT_UNAVAILABLE");

  let response: Response;
  let profile: ProfileResponse | undefined;
  try {
    response = await fetchImpl(`${appApiBase.replace(/\/+$/u, "")}/users/profile`, {
      method: "GET",
      headers: { Authorization: authorization },
      signal: AbortSignal.timeout(6_000),
      redirect: "manual",
    });
    if (response.ok) profile = await response.json<ProfileResponse>();
  } catch (cause) {
    throw new PaymentInputError("ACCOUNT_UNAVAILABLE", { cause });
  }
  if (response.status === 401 || response.status === 403) throw new PaymentInputError("ACCOUNT_INVALID");

  const user = profile?.data?.user;
  if (profile?.success !== true || typeof user?.id !== "string" || !CUSTOMER_USER_ID.test(user.id) ||
      typeof user.email !== "string" || !EMAIL.test(user.email)) {
    throw new PaymentInputError("ACCOUNT_UNAVAILABLE");
  }
  return { userId: user.id, email: user.email,
    ...(typeof user.hasUsedSpecialFirstTimeDiscount === "boolean" && { hasUsedSpecialFirstTimeDiscount: user.hasUsedSpecialFirstTimeDiscount }) };
}

type StatusRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is StatusRecord => typeof value === "object" && value !== null && !Array.isArray(value);
const primaryFields = ["primarySubscription", "primary", "subscription"] as const;

async function readCardAccountStatus(base: string, authorization: string) {
  let payload: unknown;
  try {
    const response = await fetch(base.replace(/\/+$/u, "") + "/stripe/subscription/status", {
      method: "GET", headers: { Authorization: authorization }, redirect: "manual", cache: "no-store",
      signal: AbortSignal.timeout(6_000),
    });
    if (response.ok) payload = await response.json();
    else await response.body?.cancel();
  } catch (cause) {
    throw new PaymentInputError("STATUS_UNAVAILABLE", { cause });
  }
  if (!isRecord(payload) || (payload.data !== undefined && !isRecord(payload.data))) throw new PaymentInputError("STATUS_UNAVAILABLE");
  const records = isRecord(payload.data) ? [payload, payload.data] : [payload];
  if (records.some(row => (row.success !== undefined && row.success !== true) || row.error !== undefined)) {
    throw new PaymentInputError("STATUS_UNAVAILABLE");
  }
  let positive = false;
  let negative = false;
  let bothNegative = false;
  let liveRow: boolean | undefined;
  const ended: StatusRecord[] = [];
  for (const row of records) {
    const hold = row.pendingPayproOrder;
    if (hold != null) {
      if (isRecord(hold) && typeof hold.orderId === "string" && hold.orderId.trim()) throw new PaymentInputError("PAYPRO_PENDING");
      throw new PaymentInputError("STATUS_UNAVAILABLE");
    }
    const flags = [row.hasPrimarySubscription, row.isPremium];
    if (flags.some(val => val !== undefined && typeof val !== "boolean")) throw new PaymentInputError("STATUS_UNAVAILABLE");
    positive ||= flags.includes(true);
    negative ||= flags.includes(false);
    bothNegative ||= flags.every(val => val === false);
    for (const key of primaryFields) {
      const primary = row[key];
      if (primary === undefined) continue;
      if (primary === null) { liveRow ??= false; continue; }
      if (!isRecord(primary)) throw new PaymentInputError("STATUS_UNAVAILABLE");
      const active = ["active", "trialing", "past_due"].some(status => status === primary.status);
      if (active && primary.provider === "payproglobal") return { live: true, activePayPro: true, ended, payload };
      const terminal = ["canceled", "incomplete_expired", "unpaid"].some(status => status === primary.status);
      if (!active && !terminal && primary.status !== "incomplete") throw new PaymentInputError("STATUS_UNAVAILABLE");
      const end = primary.payproAccessEndedAt === undefined ? undefined : accountTime(primary.payproAccessEndedAt);
      if ((end !== undefined && !Number.isFinite(end)) ||
          (primary.currentPeriodEnd != null && !Number.isFinite(accountTime(primary.currentPeriodEnd)))) {
        throw new PaymentInputError("STATUS_UNAVAILABLE");
      }
      liveRow = liveRow === true || active || (primary.status === "canceled" && (end === undefined || end > Date.now()));
      if (terminal && primary.provider === "payproglobal") ended.push(primary);
    }
  }
  const live = positive ? true : bothNegative ? false : negative ? undefined : liveRow;
  if (live === undefined) throw new PaymentInputError("STATUS_UNAVAILABLE");
  return { live, activePayPro: false, ended, payload };
}

function accountTime(value: unknown): number {
  if (typeof value === "number") return new Date(value).getTime();
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.test(value)) return NaN;
  const time = Date.parse(value);
  const date = value.slice(0, 10);
  return Number.isFinite(time) && new Date(date + "T00:00:00Z").toISOString().startsWith(date) ? time : NaN;
}

function journalEvent(row: unknown) {
  if (!isRecord(row) || typeof row.orderId !== "string" || !row.orderId.trim() || typeof row.at !== "string" ||
      (row.attemptId !== null && (typeof row.attemptId !== "string" || !row.attemptId.trim() || row.attemptId.length > 64))) return;
  const at = accountTime(row.at);
  if (Number.isFinite(at)) return { attemptId: row.attemptId, orderId: row.orderId, at, applied: row.applied, outcome: row.outcome };
}

function authenticatedJournal(payload: unknown) {
  if (isRecord(payload) && payload.success === true && payload.error === undefined && isRecord(payload.data) &&
      payload.data.error === undefined && payload.data.success !== false) return payload.data;
}

type Receipt = { attemptId: string | null; at: number; orderId: string; applied: boolean };
type LeaseEvidence = { attemptId: string; mintedAt: number; orderId: string | null };

// Validate the whole authenticated feed once. Repeated deliveries and unapplied charges are valid evidence.
export function payProMonetaryReceipts(payload: unknown): Receipt[] | null {
  const entries = authenticatedJournal(payload)?.payproMonetaryReceipts;
  if (!Array.isArray(entries)) return null;
  const receipts: Receipt[] = [];
  for (const row of entries) {
    const receipt = journalEvent(row);
    if (!receipt || typeof receipt.applied !== "boolean") return null;
    receipts.push({ attemptId: receipt.attemptId, at: receipt.at, orderId: receipt.orderId, applied: receipt.applied });
  }
  return receipts;
}

export function hasBlockingMonetaryReceipt(receipts: Receipt[] | null, lease: Pick<LeaseEvidence, "attemptId" | "mintedAt">): boolean {
  return receipts === null || receipts.some(r => r.attemptId === lease.attemptId || (r.attemptId === null && r.at >= lease.mintedAt));
}

// The live lock retains one checkout. Historical CMS leases need an order or signed receipt to disambiguate them.
export function projectedPayProLease(payload: unknown, leases: readonly LeaseEvidence[]) {
  if (!leases.length || !isRecord(payload) || (payload.data !== undefined && !isRecord(payload.data))) return;
  const records = isRecord(payload.data) ? [payload, payload.data] : [payload];
  if (records.some(row => row.success === false || row.error !== undefined || row.pendingPayproOrder != null)) return;
  const primaries = records.flatMap(row => primaryFields.map(key => row[key])).filter(isRecord)
    .filter(primary => primary.provider === "payproglobal" && ["active", "trialing", "past_due"].some(status => primary.status === status));
  const primary = primaries[0];
  if (!primary || primaries.some(other => other.providerOrderId !== primary.providerOrderId || other.createdAt !== primary.createdAt)) return;
  const orderId = typeof primary.providerOrderId === "string" && primary.providerOrderId.trim() ? primary.providerOrderId : null;
  if (orderId !== null && records.some(row => Array.isArray(row.payproOrderOutcomes) && row.payproOrderOutcomes.some(outcome =>
    isRecord(outcome) && outcome.orderId === orderId && (outcome.outcome === "refunded" || outcome.outcome === "charged_back")))) return;

  const receipts = payProMonetaryReceipts(payload);
  if (authenticatedJournal(payload)?.payproMonetaryReceipts !== undefined && receipts === null) return;
  const claims = receipts?.filter(r => r.orderId === orderId && r.attemptId !== null) ?? [];
  if (claims.length && !claims.some(r => r.applied)) return;
  const ids = new Set(claims.map(r => r.attemptId));
  for (const lease of leases) {
    if (lease.orderId !== null && lease.orderId === orderId) ids.add(lease.attemptId);
  }
  if (ids.size > 1) return;
  const sole = leases.length === 1 ? leases[0] : undefined;
  const value = primary.createdAt;
  const createdAt = typeof value === "string" ? Date.parse(value) : typeof value === "number" ? value : NaN;
  const byCreation = sole && Number.isFinite(createdAt) && createdAt > sole.mintedAt ? sole : undefined;
  const lease = ids.size ? leases.find(row => ids.has(row.attemptId)) : byCreation;
  if (lease && (lease.orderId === null || orderId === null || lease.orderId === orderId)) {
    return { attemptId: lease.attemptId, orderId: orderId ?? lease.orderId };
  }
}

export const PAYPRO_COMPLETED_LEASE_MS = 24 * 60 * 60_000;
type FallbackSelection = { quoteId: number; offerId: string; productId: string };
type PayProLease = LeaseEvidence & {
  fallbackAttempt: number; reported: number | null; status: string; completedAt: number | null; accountBase: string | null;
};

export function verifiedPayProDeclineOrderId(payload: unknown, lease: LeaseEvidence, live: boolean | undefined, receipts: Receipt[] | null) {
  const journal = authenticatedJournal(payload);
  if (!isRecord(payload) || payload.pendingPayproOrder != null || journal?.pendingPayproOrder !== null ||
      live !== false || !Array.isArray(journal.payproOrderOutcomes)) return;
  const orders = new Set<string>();
  const matching: string[] = [];
  for (const row of journal.payproOrderOutcomes) {
    const event = journalEvent(row);
    if (!event || orders.has(event.orderId) ||
        (event.outcome !== "declined" && event.outcome !== "refunded" && event.outcome !== "charged_back")) return;
    orders.add(event.orderId);
    if (event.outcome === "declined" && event.attemptId === lease.attemptId &&
        (lease.orderId === null || lease.orderId === event.orderId)) matching.push(event.orderId);
  }
  if (matching.length === 1 && !hasBlockingMonetaryReceipt(receipts, lease)) return matching[0];
}

// Called under the same buyer lock as PayPro mint. Check receipts even for an expired unpaid checkout:
// an OrderCharged or TrialCharge can be journaled before the app projects the subscription.
export async function checkCardAccount(
  db: D1Database, base: string, authorization: string, userId: string, fallback?: FallbackSelection,
) {
  const accountBase = base.replace(/\/+$/u, "");
  const status = await readCardAccountStatus(base, authorization);
  const { results } = await db.prepare(`WITH buyer_plans AS (
      SELECT rowid AS seq, attempt_id, quote_id, offer_id, product_id, status, provider_ref, created_at, completed_at, result_json
      FROM leadgen_dyn_pay_attempts WHERE buyer_key = ? AND provider = 'paypro' AND kind = 'plan'
    ), source AS (
      SELECT attempt_id FROM buyer_plans WHERE quote_id = ? AND offer_id = ? AND product_id = ?
      ORDER BY created_at DESC, seq DESC LIMIT 1
    )
    SELECT p.attempt_id AS attemptId, p.status, p.provider_ref AS orderId, round(unixepoch(p.created_at, 'subsec') * 1000) AS mintedAt,
      p.completed_at AS completedAt,
      json_extract(p.result_json, '$.halt_sent') AS reported, json_extract(p.result_json, '$.accountBase') AS accountBase,
      source.attempt_id IS NOT NULL AS fallbackAttempt
    FROM buyer_plans p LEFT JOIN source ON p.attempt_id = source.attempt_id
    WHERE p.status IN ('pending','completed') OR source.attempt_id IS NOT NULL`)
    .bind(userId, fallback?.quoteId ?? null, fallback?.offerId ?? null, fallback?.productId ?? null).all<PayProLease>();
  if (status.activePayPro) {
    const retained = results.filter(row => (row.accountBase === null || row.accountBase === accountBase) &&
      (row.status === "pending" || (row.status === "completed" && row.completedAt !== null && row.completedAt + PAYPRO_COMPLETED_LEASE_MS > Date.now())));
    const projected = projectedPayProLease(status.payload, retained);
    if (projected) {
      const lease = retained.find(row => row.attemptId === projected.attemptId)!;
      const settled = await db.prepare(`UPDATE leadgen_dyn_pay_attempts SET status = 'succeeded', provider_ref = ?, updated_at = datetime('now')
        WHERE buyer_key = ? AND attempt_id = ? AND status = ? AND completed_at IS ? AND provider_ref IS ? AND provider = 'paypro' AND kind = 'plan'`)
        .bind(projected.orderId, userId, lease.attemptId, lease.status, lease.completedAt, lease.orderId).run();
      if (settled.meta.changes !== 1) throw new PaymentInputError("STATUS_UNAVAILABLE");
    }
    throw new PaymentInputError("PURCHASE_ALREADY_ACTIVE");
  }
  if (!results.length && !fallback) return;
  const receipts = payProMonetaryReceipts(status.payload);
  if (fallback && !results.some(row => row.fallbackAttempt) && (receipts === null || receipts.length)) throw new PaymentInputError("PAYPRO_PENDING");
  const retire: D1PreparedStatement[] = [];
  for (const lease of results) {
    const leaseReceipts = lease.accountBase === null || lease.accountBase === accountBase ? receipts : null;
    if (!Number.isSafeInteger(lease.mintedAt)) throw new PaymentInputError("STATUS_UNAVAILABLE");
    const completed = lease.status === "completed";
    if (completed) {
      if (lease.completedAt === null || !Number.isSafeInteger(lease.completedAt)) throw new PaymentInputError("STATUS_UNAVAILABLE");
      if (lease.completedAt + PAYPRO_COMPLETED_LEASE_MS <= Date.now()) continue;
    } else {
      // The fallback source can be a settled purchase whose order has since ended. Its journal entry remains after expiry.
      const endedPurchase = lease.status === "succeeded" && !status.live && lease.orderId !== null &&
        status.ended.some(primary => primary.providerOrderId === lease.orderId);
      const unresolved = endedPurchase ? leaseReceipts?.filter(r => r.orderId !== lease.orderId) ?? null : leaseReceipts;
      if (hasBlockingMonetaryReceipt(unresolved, lease)) throw new PaymentInputError("PAYPRO_PENDING");
    }
    if (!completed && lease.status !== "pending") continue;
    const unpaidOpen = lease.mintedAt + 300_000 > Date.now();
    if (!completed && !unpaidOpen && !lease.fallbackAttempt) continue;
    const needsDecline = completed || lease.orderId !== null;
    const declineOrder = needsDecline ? verifiedPayProDeclineOrderId(status.payload, lease, status.live, leaseReceipts) : undefined;
    const reported = lease.fallbackAttempt && lease.reported === 1;
    const canRetire = needsDecline ? declineOrder !== undefined :
      reported || status.ended.some(primary => accountTime(primary.createdAt) > lease.mintedAt);
    if (!status.live && canRetire) {
      retire.push(db.prepare(`UPDATE leadgen_dyn_pay_attempts SET status = 'canceled', provider_ref = ?, updated_at = datetime('now')
        WHERE buyer_key = ? AND attempt_id = ? AND status = ? AND provider_ref IS ? AND completed_at IS ?
          AND provider = 'paypro' AND kind = 'plan'`)
        .bind(declineOrder ?? lease.orderId, userId, lease.attemptId, lease.status, lease.orderId, lease.completedAt));
    } else if (completed || lease.orderId || unpaidOpen || (lease.fallbackAttempt && status.live)) {
      throw new PaymentInputError("PAYPRO_PENDING");
    }
  }
  // Check every lease before releasing any of them. A failed compare-and-update cannot authorize Stripe.
  if (retire.length && (await db.batch(retire)).some(result => result.meta.changes !== 1)) {
    throw new PaymentInputError("STATUS_UNAVAILABLE");
  }
}
