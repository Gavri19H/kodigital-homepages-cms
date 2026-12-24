import { requestShapeForRetry, type BuiltRequest } from "./build";
import { pruneSendLog } from "./send-log";

export const BACKOFF_MINUTES = [1, 5, 30, 120, 720] as const;

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const MAX_ERROR_LENGTH = 500;
const MAX_ALERT_ATTEMPTS = 3;

// Only newly terminal rows get this counter. Older dead rows may already have alerted.
const QUEUE_ALERT = `request_json = json_patch(
  CASE WHEN json_valid(request_json) THEN request_json ELSE '{}' END, '{"alert_attempts":0}')`;
const ALERT_ATTEMPTS = "CASE WHEN json_valid(request_json) THEN json_extract(request_json, '$.alert_attempts') END";

interface Failure {
  quoteId: number;
  connectorId: string;
  connectorName: string;
  moment: string;
  eventId: string;
  reqKey: string;
  request: BuiltRequest;
  status?: number;
  error: string;
  test: boolean;
}

interface RetryRow {
  id: number;
  quote_id: number;
  connector_id: string;
  connector_name: string;
  moment: string;
  event_id: string;
  req_key: string;
  request_json: string;
  attempts: number;
  next_at: number;
  last_status: number | null;
  last_error: string | null;
  status: "pending" | "dead";
  test: number;
  created_at: number;
}

export async function markSeen(db: D1Database, eventId: string, quoteId: number, now: number): Promise<boolean> {
  const { meta } = await db.prepare(
    "INSERT OR IGNORE INTO leadgen_dyn_event_seen (event_id, quote_id, created_at) VALUES (?, ?, ?)",
  ).bind(eventId, quoteId, now).run();
  return (meta.changes ?? 0) > 0;
}

export async function recordFailure(db: D1Database, row: Failure, now: number): Promise<void> {
  await db.prepare(`
    INSERT INTO leadgen_dyn_event_retries (
      quote_id, connector_id, connector_name, moment, event_id, req_key,
      request_json, next_at, last_status, last_error, test, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(req_key) DO NOTHING
  `).bind(
    row.quoteId, row.connectorId, row.connectorName, row.moment, row.eventId, row.reqKey,
    JSON.stringify(requestShapeForRetry(row.request)), now + BACKOFF_MINUTES[0] * MINUTE_MS,
    row.status ?? null, row.error.slice(0, MAX_ERROR_LENGTH), Number(row.test), now,
  ).run();
}

export async function dueRetries(db: D1Database, now: number, limit = 50): Promise<RetryRow[]> {
  const { results } = await db.prepare(`
    SELECT * FROM leadgen_dyn_event_retries
    WHERE status = 'pending' AND next_at <= ?
    ORDER BY next_at, id LIMIT ?
  `).bind(now, limit).all<RetryRow>();
  return results;
}

export async function retrySucceeded(db: D1Database, id: number): Promise<void> {
  await db.prepare("DELETE FROM leadgen_dyn_event_retries WHERE id = ?").bind(id).run();
}

export async function retryFailed(
  db: D1Database, id: number, attemptsSoFar: number, status: number | undefined, error: string, now: number,
): Promise<"pending" | "dead"> {
  const attempts = attemptsSoFar + 1;
  const delay = BACKOFF_MINUTES[attempts - 1];
  const state = delay === undefined ? "dead" : "pending";
  const nextAt = now + (delay ?? 0) * MINUTE_MS;
  const { meta } = await db.prepare(`
    UPDATE leadgen_dyn_event_retries
    SET attempts = ?, next_at = ?, last_status = ?, last_error = ?, status = ?${state === "dead" ? ", " + QUEUE_ALERT : ""}
    WHERE id = ? AND status = 'pending' AND attempts = ?
  `).bind(attempts, nextAt, status ?? null, error.slice(0, MAX_ERROR_LENGTH), state, id, attemptsSoFar).run();
  return (meta.changes ?? 0) > 0 ? state : "pending";
}

export async function finishPermanent(
  db: D1Database, row: Pick<RetryRow, "id" | "attempts" | "next_at" | "last_status" | "last_error">,
  error: string, nowMs: number,
): Promise<boolean> {
  const { meta } = await db.prepare(`
    UPDATE leadgen_dyn_event_retries SET status = 'dead', next_at = ?, last_error = ?, ${QUEUE_ALERT}
    WHERE id = ? AND status = 'pending' AND attempts = ? AND next_at = ? AND last_status IS ? AND last_error = ?
  `).bind(nowMs, error, row.id, row.attempts, row.next_at, row.last_status, row.last_error).run();
  return (meta.changes ?? 0) > 0;
}

export async function claimDueAlerts(db: D1Database, now: number, leaseUntil: number, limit: number): Promise<RetryRow[]> {
  // Reserve the post and spend its attempt together, including when a Worker stops mid-post.
  const { results } = await db.prepare(`
    UPDATE leadgen_dyn_event_retries
    SET next_at = ?, request_json = json_set(request_json, '$.alert_attempts', ${ALERT_ATTEMPTS} + 1)
    WHERE id IN (
      SELECT id FROM leadgen_dyn_event_retries
      WHERE status = 'dead' AND next_at > 0 AND next_at <= ? AND ${ALERT_ATTEMPTS} < ?
      ORDER BY next_at, id LIMIT ?
    )
    RETURNING *
  `).bind(leaseUntil, now, MAX_ALERT_ATTEMPTS, limit).all<RetryRow>();
  return results;
}

export async function finishAlertPosts(db: D1Database, ids: number[], leaseUntil: number, posted: boolean, now: number): Promise<void> {
  // A zero deadline closes the notification. Only the current claim may reschedule or close it.
  await db.prepare(`
    UPDATE leadgen_dyn_event_retries
    SET next_at = CASE WHEN ${ALERT_ATTEMPTS} < ? THEN ? ELSE 0 END
    WHERE status = 'dead' AND next_at = ? AND id IN (SELECT value FROM json_each(?))
  `).bind(MAX_ALERT_ATTEMPTS, posted ? 0 : now + MINUTE_MS, leaseUntil, JSON.stringify(ids)).run();
}

// Neither clean-up stops the other. The next hourly run tries a failed one again.
export async function pruneDelivery(db: D1Database, now: number, onFailure: (cleanUp: string) => void = () => {}): Promise<void> {
  const deadCutoff = now - 14 * DAY_MS;
  try {
    await db.batch([
      db.prepare("DELETE FROM leadgen_dyn_event_seen WHERE created_at < ?").bind(now - 2 * DAY_MS),
      db.prepare(`DELETE FROM leadgen_dyn_event_retries WHERE status = 'dead' AND created_at < ?
        AND (next_at <= ? OR ${ALERT_ATTEMPTS} IS NULL)`).bind(deadCutoff, deadCutoff),
    ]);
  } catch {
    onFailure("delivery records");
  }
  try {
    await pruneSendLog(db);
  } catch {
    onFailure("connection log");
  }
}
