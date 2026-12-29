import type { ProductOffer } from "../../shared/product-offer";

export type PayAttempt = {
  attemptId: string;
  quoteId: number;
  offerId: string;
  productId: string;
  provider: ProductOffer["provider"];
  mode: ProductOffer["mode"];
  kind: "plan" | "addon";
  buyerKey: string;
  status: "created" | "requires_payment" | "succeeded" | "failed" | "canceled" | "pending" | "completed";
  completedAt: number | null;
  providerRef: string | null;
  amountCents: number | null;
  currency: string | null;
  test: number;
  resultJson: string | null;
  createdAt: string;
  updatedAt: string;
};

// Stripe charge units can differ from the currency's display precision (e.g. ISK and HUF).
const stripeChargeUnits: Readonly<Record<string, number>> = {
  BIF: 1, CLP: 1, DJF: 1, GNF: 1, JPY: 1, KMF: 1, KRW: 1, MGA: 1, PYG: 1, RWF: 1,
  VND: 1, VUV: 1, XAF: 1, XOF: 1, XPF: 1,
  BHD: 1000, JOD: 1000, KWD: 1000, OMR: 1000, TND: 1000,
};

export function stripeReceiptAmounts(amountCents: number, currency: string) {
  const code = currency.toUpperCase();
  return { amountCents, currency: code, amount: amountCents / (stripeChargeUnits[code] ?? 100) };
}

const patchColumns = [
  ["status", "status"],
  ["providerRef", "provider_ref"],
  ["amountCents", "amount_cents"],
  ["currency", "currency"],
  ["resultJson", "result_json"],
] as const;
type AttemptPatch = Partial<Pick<PayAttempt, (typeof patchColumns)[number][0]>>;
type NewAttempt = Pick<PayAttempt,
  "attemptId" | "quoteId" | "offerId" | "productId" | "provider" | "mode" | "kind" | "buyerKey"
> & AttemptPatch & { test?: number };

const attemptSelect = `
    SELECT attempt_id AS attemptId, quote_id AS quoteId, offer_id AS offerId,
           product_id AS productId, provider, mode, kind, buyer_key AS buyerKey, status,
           completed_at AS completedAt, provider_ref AS providerRef, amount_cents AS amountCents, currency, test,
           result_json AS resultJson, created_at AS createdAt, updated_at AS updatedAt
    FROM leadgen_dyn_pay_attempts`;

export function getAttempt(db: D1Database, attemptId: string): Promise<PayAttempt | null> {
  return db.prepare(attemptSelect + " WHERE attempt_id = ?").bind(attemptId).first<PayAttempt>();
}

export function stripePurchaseAttempt(db: D1Database, quoteId: number, id: string) {
  return db.prepare(attemptSelect + ` WHERE quote_id = ? AND provider = 'stripe' AND provider_ref = ?
    ORDER BY status = 'succeeded' DESC, status = 'requires_payment' DESC LIMIT 1`).bind(quoteId, id).first<PayAttempt>();
}

/** Stripe plans whose buyer has not come back, the one looked at longest ago first. Unpaid ones are among them. */
export async function unfinishedPlans(db: D1Database, createdAfter: Date, limit: number): Promise<PayAttempt[]> {
  const { results } = await db.prepare(attemptSelect + ` WHERE status = 'requires_payment' AND provider = 'stripe' AND kind = 'plan'
    AND provider_ref IS NOT NULL AND created_at >= ? ORDER BY updated_at, attempt_id LIMIT ?`)
    .bind(createdAfter.toISOString().slice(0, 19).replace("T", " "), limit).all<PayAttempt>();
  return results;
}

/** Sends the attempt to the back of the queue. False: another job or the buyer was faster.
 *  buyerAt keeps the buyer's own time, by which another tab judges whether this one is still paying (intent.ts). */
export async function takeTurn(db: D1Database, { attemptId, updatedAt }: PayAttempt): Promise<boolean> {
  const { meta } = await db.prepare(`UPDATE leadgen_dyn_pay_attempts
    SET result_json = json_set(result_json, '$.buyerAt', COALESCE(json_extract(result_json, '$.buyerAt'), updated_at)),
      updated_at = datetime('now')
    WHERE attempt_id = ? AND status = 'requires_payment' AND updated_at = ?`).bind(attemptId, updatedAt).run();
  return meta.changes === 1;
}

/** What the server knows about telling the connections of a finished plan. Kept in the attempt's result_json, never part of a reply.
 *  due: from when the minute job sends what the page didn't. Gone once it has. sent: per cell when its send began, true when it is over. */
export type PurchaseReport = { browserDue?: true; due?: number; paidAt?: number; sent?: Record<string, number | true> };
/** What the buyer's browser sent by itself when Pay was pressed, as a page's event would carry it. Kept in result_json only until
 *  the purchase is reported, or for as long as the job looks at the attempt. Never in a reply, a log or an alert. */
export type BuyerPage = { url?: string; userAgent: string; clientIp?: string; fbp?: string; fbc?: string };
// A send that began this long ago and isn't over was cut off.
const SEND_CLAIM_MS = 120_000;
const sentName = (cellKey: string) => encodeURIComponent(cellKey);
const sentPath = (cellKey: string) => `$.report.sent."${sentName(cellKey)}"`;

export function purchaseReport({ resultJson }: PayAttempt): PurchaseReport | undefined {
  return (JSON.parse(resultJson ?? "{}") as { report?: PurchaseReport }).report;
}

/** Stores the receipt with its report mark in one write, and keeps what a page already told before there was a receipt. */
export async function storeReceipt(db: D1Database, attemptId: string, amountCents: number, currency: string, resultJson: string): Promise<void> {
  await db.prepare(`UPDATE leadgen_dyn_pay_attempts SET status = 'succeeded', amount_cents = ?, currency = ?, updated_at = datetime('now'),
      result_json = CASE WHEN json_type(result_json, '$.report.sent') IS NULL THEN ?
        ELSE json_set(?, '$.report.sent', json(json_extract(result_json, '$.report.sent'))) END
    WHERE attempt_id = ?`).bind(amountCents, currency, resultJson, resultJson, attemptId).run();
}

/** Finished plans whose connections may not all know yet, the one looked at longest ago first. */
export async function dueReports(db: D1Database, now: Date, since: Date, limit: number): Promise<PayAttempt[]> {
  const { results } = await db.prepare(attemptSelect + ` WHERE status = 'succeeded' AND provider = 'stripe' AND kind = 'plan'
    AND updated_at >= ? AND json_extract(result_json, '$.report.due') BETWEEN ? AND ? ORDER BY updated_at, attempt_id LIMIT ?`)
    .bind(since.toISOString().slice(0, 19).replace("T", " "), since.getTime(), now.getTime(), limit).all<PayAttempt>();
  return results;
}

export async function touchReport(db: D1Database, attemptId: string): Promise<void> {
  await db.prepare("UPDATE leadgen_dyn_pay_attempts SET updated_at = datetime('now') WHERE attempt_id = ?").bind(attemptId).run();
}

async function twice<T>(write: () => Promise<T>): Promise<T> {
  try { return await write(); } catch { return write(); }
}

/** Takes the cells nobody has sent this purchase to. Each key goes to one caller only. */
export async function claimCells(db: D1Database, attemptId: string, cellKeys: string[], now: number): Promise<Set<string>> {
  const claimed = new Set<string>();
  let failure: { error: unknown } | undefined;
  for (const key of new Set(cellKeys)) {
    const path = sentPath(key);
    try {
      const { meta } = await twice(() => db.prepare(`UPDATE leadgen_dyn_pay_attempts
        SET result_json = json_set(COALESCE(result_json, '{}'), ?, CAST(? AS INTEGER))
        WHERE attempt_id = ? AND (json_type(result_json, ?) IS NULL OR
          (json_type(result_json, ?) = 'integer' AND json_extract(result_json, ?) <= ?))`)
        .bind(path, now, attemptId, path, path, path, now - SEND_CLAIM_MS).run());
      if (meta.changes === 1) claimed.add(key);
    } catch (error) {
      failure = { error };
    }
  }
  // What was taken is sent. The rest stays due.
  if (failure && !claimed.size) throw failure.error;
  return claimed;
}

/** The send is over: delivered, waiting among the retries, or refused for good. An unwritten one would be sent again. */
export async function confirmCell(db: D1Database, attemptId: string, cellKey: string): Promise<void> {
  await twice(() => db.prepare("UPDATE leadgen_dyn_pay_attempts SET result_json = json_set(result_json, ?, json('true')) WHERE attempt_id = ?")
    .bind(sentPath(cellKey), attemptId).run());
}

/** The minute job cannot fire browser pixels. Exactly one verified return can do that, even across windows. */
export async function claimBrowserReport(db: D1Database, attemptId: string): Promise<boolean> {
  const { meta } = await db.prepare(`UPDATE leadgen_dyn_pay_attempts
    SET result_json = json_remove(result_json, '$.report.browserDue')
    WHERE attempt_id = ? AND status = 'succeeded' AND json_extract(result_json, '$.report.browserDue') = 1`)
    .bind(attemptId).run();
  return meta.changes === 1;
}

/** Ends the report when every one of these cells is over, and forgets the buyer's browser. What was sent stays, for a buyer who comes back after days. */
export async function settleReport(db: D1Database, attemptId: string, cellKeys: string[]): Promise<void> {
  const attempt = await getAttempt(db, attemptId);
  const sent = attempt && purchaseReport(attempt)?.sent;
  if (!cellKeys.every(key => sent?.[sentName(key)] === true)) return;
  await db.prepare("UPDATE leadgen_dyn_pay_attempts SET result_json = json_remove(result_json, '$.report.due', '$.report.paidAt', '$.page') WHERE attempt_id = ?")
    .bind(attemptId).run();
}

/** Forgets the buyer's browser in attempts of any state that began this long ago, the finished and the never finished. */
export async function forgetOldPages(db: D1Database, createdBefore: Date, limit: number): Promise<void> {
  await db.prepare(`UPDATE leadgen_dyn_pay_attempts SET result_json = json_remove(result_json, '$.page') WHERE attempt_id IN (
      SELECT attempt_id FROM leadgen_dyn_pay_attempts
      WHERE created_at < ? AND CASE WHEN json_valid(result_json) THEN json_type(result_json, '$.page') END IS NOT NULL LIMIT ?)`)
    .bind(createdBefore.toISOString().slice(0, 19).replace("T", " "), limit).run();
}

/** Counts the looks in a row at which the card company or the store gave no answer. */
export async function countMissedLook(db: D1Database, attemptId: string): Promise<number> {
  const row = await db.prepare(`UPDATE leadgen_dyn_pay_attempts
    SET result_json = json_set(result_json, '$.missed', COALESCE(json_extract(result_json, '$.missed'), 0) + 1)
    WHERE attempt_id = ? AND status = 'requires_payment' RETURNING json_extract(result_json, '$.missed') AS missed`).bind(attemptId).first<{ missed: number }>();
  return row?.missed ?? 0;
}

export async function forgetMissedLooks(db: D1Database, { attemptId, resultJson }: PayAttempt): Promise<void> {
  if (!resultJson?.includes('"missed":')) return;
  await db.prepare("UPDATE leadgen_dyn_pay_attempts SET result_json = json_remove(result_json, '$.missed') WHERE attempt_id = ? AND status = 'requires_payment'")
    .bind(attemptId).run();
}

export async function createAttempt(
  db: D1Database, a: NewAttempt,
): Promise<{ created: boolean; attempt: PayAttempt }> {
  const insert = await db.prepare(`
    INSERT INTO leadgen_dyn_pay_attempts
      (attempt_id, quote_id, offer_id, product_id, provider, mode, kind, buyer_key, status,
       provider_ref, amount_cents, currency, test, result_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(attempt_id) DO NOTHING
  `).bind(
    a.attemptId, a.quoteId, a.offerId, a.productId, a.provider, a.mode, a.kind, a.buyerKey,
    a.status ?? "created", a.providerRef ?? null, a.amountCents ?? null, a.currency ?? null,
    a.test ?? 0, a.resultJson ?? null,
  ).run();
  const attempt = await getAttempt(db, a.attemptId);
  if (!attempt) throw new Error("Payment attempt missing after insert");
  return { created: insert.meta.changes === 1, attempt };
}

export async function updateAttempt(db: D1Database, attemptId: string, patch: AttemptPatch): Promise<void> {
  const assignments: string[] = [];
  const values: (string | number | null)[] = [];
  for (const [field, column] of patchColumns) {
    const value = patch[field];
    if (value !== undefined) {
      assignments.push(`${column} = ?`);
      values.push(value);
    }
  }
  if (!assignments.length) return;
  await db.prepare(`
    UPDATE leadgen_dyn_pay_attempts SET ${assignments.join(", ")}, updated_at = datetime('now')
    WHERE attempt_id = ?
  `).bind(...values, attemptId).run();
}

export async function claimFinalizeAlert(db: D1Database, attemptId: string): Promise<number | null> {
  const now = Date.now();
  const retryAt = now + 120_000;
  const result = await db.prepare(`
    UPDATE leadgen_dyn_pay_attempts SET finalize_alert_retry_at = ?
    WHERE attempt_id = ? AND finalize_alert_retry_at <= ?
  `).bind(retryAt, attemptId, now).run();
  return result.meta.changes === 1 ? retryAt : null;
}

export async function finishFinalizeAlert(db: D1Database, attemptId: string, retryAt: number, delivered: boolean): Promise<void> {
  await db.prepare(`
    UPDATE leadgen_dyn_pay_attempts SET finalize_alert_retry_at = ?
    WHERE attempt_id = ? AND finalize_alert_retry_at = ?
  `).bind(delivered ? null : 0, attemptId, retryAt).run();
}

const DEFAULT_TTL_MS = 30_000;
const MIN_TTL_MS = 1_000;
const MAX_TTL_MS = 120_000;

export async function acquireLock(
  db: D1Database, lockKey: string, ttlMs?: number, now = Date.now(),
): Promise<string | null> {
  const requested = ttlMs ?? DEFAULT_TTL_MS;
  const duration = Number.isFinite(requested)
    ? Math.min(MAX_TTL_MS, Math.max(MIN_TTL_MS, requested))
    : DEFAULT_TTL_MS;
  const token = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO leadgen_dyn_pay_locks (lock_key, token, expires_at) VALUES (?, ?, ?)
    ON CONFLICT(lock_key) DO UPDATE SET token = excluded.token, expires_at = excluded.expires_at
    WHERE leadgen_dyn_pay_locks.expires_at <= ?
  `).bind(lockKey, token, Math.ceil(now + duration), now).run();
  const owner = await db.prepare("SELECT token FROM leadgen_dyn_pay_locks WHERE lock_key = ?")
    .bind(lockKey).first<{ token: string }>();
  return owner?.token === token ? token : null;
}

export async function releaseLock(db: D1Database, lockKey: string, token: string): Promise<void> {
  await db.prepare("DELETE FROM leadgen_dyn_pay_locks WHERE lock_key = ? AND token = ?")
    .bind(lockKey, token).run();
}

export class PayLockBusyError extends Error {
  readonly code = "PURCHASE_IN_PROGRESS";

  constructor() {
    super("A payment purchase is already in progress");
    this.name = "PayLockBusyError";
  }
}

export async function withVisitorLock<T>(
  db: D1Database, lockKey: string, fn: (token: string) => Promise<T>, opts?: { ttlMs?: number; now?: () => number },
): Promise<T> {
  const token = await acquireLock(db, lockKey, opts?.ttlMs, opts?.now?.());
  if (token === null) throw new PayLockBusyError();

  let failure: { error: unknown } | undefined;
  try {
    return await fn(token);
  } catch (error) {
    failure = { error };
    throw error;
  } finally {
    try {
      await releaseLock(db, lockKey, token);
    } catch (releaseError) {
      if (!failure) throw releaseError;
      // Keep the payment error primary when releasing its lock also fails.
      if (failure.error !== null && typeof failure.error === "object") {
        Reflect.defineProperty(failure.error, "suppressed", { configurable: true, enumerable: false, value: releaseError });
      }
    }
  }
}

export function getSiteFile(db: D1Database, siteId: string, path: string) {
  return db.prepare(`
    SELECT body, content_type AS contentType FROM leadgen_dyn_site_files WHERE site_id = ? AND path = ?
  `).bind(siteId, path).first<{ body: string; contentType: string }>();
}

export async function putSiteFile(
  db: D1Database, siteId: string, path: string, body: string, contentType = "text/plain",
): Promise<void> {
  await db.prepare(`
    INSERT INTO leadgen_dyn_site_files (site_id, path, body, content_type) VALUES (?, ?, ?, ?)
    ON CONFLICT(site_id, path) DO UPDATE
    SET body = excluded.body, content_type = excluded.content_type, updated_at = datetime('now')
  `).bind(siteId, path, body, contentType).run();
}

export async function deleteSiteFile(db: D1Database, siteId: string, path: string): Promise<void> {
  await db.prepare("DELETE FROM leadgen_dyn_site_files WHERE site_id = ? AND path = ?")
    .bind(siteId, path).run();
}

type ListedSiteFile = { siteId: string; updatedAt: string };

export async function listSiteFiles(db: D1Database, path: string): Promise<ListedSiteFile[]> {
  const { results } = await db.prepare(`
    SELECT site_id AS siteId, updated_at AS updatedAt FROM leadgen_dyn_site_files WHERE path = ?
    ORDER BY updated_at DESC, site_id
  `).bind(path).all<ListedSiteFile>();
  return results;
}
