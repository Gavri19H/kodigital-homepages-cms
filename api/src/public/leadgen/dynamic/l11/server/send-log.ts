// F7 connection log: the last sends of each connection, with closed-vocabulary reasons only.
// Nothing here may store a visitor value: reasons are built from a status and two pattern-checked
// platform words that do not occur in the request that was sent.

export type SendOutcome = "accepted" | "refused" | "retrying" | "not_sent" | "browser_sent" | "browser_failed";

export const SEND_LOG_LIMIT = 50;

export const LOCAL_REASONS = {
  missingKey: "missing key",
  build: "could not build",
  timeout: "timed out",
  network: "network error",
  keys: "key lookup failed",
  stored: "invalid stored request",
  browserOk: "network answered",
  browserFail: "network failed",
} as const;

export interface SendLogEntry {
  quoteId: number;
  connectorId: string;
  moment: string;
  event: string;
  outcome: SendOutcome;
  httpStatus?: number | null;
  reason?: string | null;
  attempt?: number;
  test: boolean;
}

const WORD = /^[A-Za-z0-9_.-]{1,40}$/;
const HTTP_REASON = /^HTTP \d{3}(?: · [A-Za-z0-9_.-]{1,40}){0,2}$/;
const LOCAL = new Set<string>(Object.values(LOCAL_REASONS));
const CODE = /"code"\s*:\s*(?:"((?:[^"\\]|\\.)*)"|(-?\d+(?:\.\d+)?))/;
const TYPE = /"type"\s*:\s*"((?:[^"\\]|\\.)*)"/;

// Last guard before storage: anything that is not one of the closed reason shapes is dropped.
function safeReason(reason: string | null | undefined): string | null {
  return reason && (LOCAL.has(reason) || HTTP_REASON.test(reason)) ? reason : null;
}

export async function logSend(db: D1Database, entry: SendLogEntry, now = Date.now()): Promise<void> {
  try {
    await db.prepare(`INSERT INTO leadgen_dyn_send_log
      (quote_id, connector_id, moment, event, outcome, http_status, reason, attempt, test, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
      entry.quoteId, entry.connectorId, entry.moment, entry.event, entry.outcome,
      entry.httpStatus ?? null, safeReason(entry.reason), entry.attempt ?? 1, entry.test ? 1 : 0, now,
    ).run();
  } catch {
    // The log never changes delivery: a failed write is dropped.
  }
}

export async function listSends(
  db: D1Database, quoteId: number, connectorId: string, limit = SEND_LOG_LIMIT,
): Promise<Array<{
  created_at: number; moment: string; event: string; outcome: SendOutcome;
  http_status: number | null; reason: string | null; attempt: number; test: number;
}>> {
  const n = Math.min(SEND_LOG_LIMIT, Math.max(1, Math.trunc(limit) || 1));
  const { results } = await db.prepare(`
    SELECT created_at, moment, event, outcome, http_status, reason, attempt, test
    FROM leadgen_dyn_send_log WHERE quote_id = ? AND connector_id = ?
    ORDER BY id DESC LIMIT ?
  `).bind(quoteId, connectorId, n).all<{
    created_at: number; moment: string; event: string; outcome: SendOutcome;
    http_status: number | null; reason: string | null; attempt: number; test: number;
  }>();
  return results;
}

export async function pruneSendLog(db: D1Database): Promise<void> {
  await db.prepare(`
    DELETE FROM leadgen_dyn_send_log WHERE id IN (
      SELECT id FROM (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY quote_id, connector_id ORDER BY id DESC) AS n
        FROM leadgen_dyn_send_log
      ) WHERE n > ?
    )
  `).bind(SEND_LOG_LIMIT).run();
}

export function platformError(
  excerpt: string | undefined, request?: { url: string; headers?: Record<string, string>; body?: string },
): { code?: string; type?: string } {
  if (!excerpt) return {};
  const sent = request ? [request.url, ...Object.values(request.headers ?? {}), request.body ?? ""] : [];
  const keep = (value: string | undefined) =>
    value !== undefined && WORD.test(value) && !sent.some((part) => part.includes(value)) ? value : undefined;
  const codeMatch = CODE.exec(excerpt);
  const code = keep(codeMatch ? codeMatch[1] ?? codeMatch[2] : undefined);
  const type = keep(TYPE.exec(excerpt)?.[1]);
  return { ...(code !== undefined && { code }), ...(type !== undefined && { type }) };
}

export function sendReason(status: number | undefined, code?: string, type?: string): string | null {
  if (status === undefined || !Number.isInteger(status) || status < 100 || status > 999) return null;
  const words = [code, type].filter((part): part is string => part !== undefined && WORD.test(part));
  return [`HTTP ${status}`, ...words].join(" · ");
}

// One send result → the stored outcome, status and closed-vocabulary reason. The error text itself is
// only searched for two platform words (platformError); it is never stored.
export function outcomeOf(
  result: { ok: boolean; status?: number; error?: string; permanent?: boolean },
  request?: { url: string; headers?: Record<string, string>; body?: string },
): { outcome: SendOutcome; httpStatus: number | null; reason: string | null } {
  const { status } = result;
  const httpStatus = status ?? null;
  if (result.ok) return { outcome: "accepted", httpStatus, reason: sendReason(status) };
  if (status !== undefined) {
    const { code, type } = platformError(result.error, request);
    return { outcome: result.permanent ? "refused" : "retrying", httpStatus, reason: sendReason(status, code, type) };
  }
  if (result.permanent) return { outcome: "not_sent", httpStatus, reason: LOCAL_REASONS.missingKey };
  const reason = result.error === "Request timed out" ? LOCAL_REASONS.timeout
    : result.error === "Could not resolve connector keys" ? LOCAL_REASONS.keys : LOCAL_REASONS.network;
  return { outcome: "retrying", httpStatus, reason };
}
