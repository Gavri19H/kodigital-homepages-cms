import { postDynAlert } from "../../../../../admin/leadgen/dynamic/slack";
import type { Env } from "../../../../../env";
import type { DynScheduledTask } from "../../registry";
import { isConnectorUrl } from "../shared/model";
import type { BuiltRequest } from "./build";
import {
  BACKOFF_MINUTES, claimDueAlerts, dueRetries, finishAlertPosts, finishPermanent, pruneDelivery, retryFailed, retrySucceeded,
} from "./outbox";
import { sendBuilt } from "./send";
import { LOCAL_REASONS, logSend, outcomeOf, type SendOutcome } from "./send-log";

const MAX_DETAILED_ALERTS = 10;
const BATCH_SIZE = 50;
const SEND_FAILED = "Partner request failed";
const INVALID_STORED = "Invalid stored delivery request";
const PERMANENT_ERROR_PREFIX = "Permanent partner failure: ";
const MINUTE_MS = 60_000;
// Reserve two minutes for the send and D1 writes, then let interrupted claims retry.
const RETRY_CLAIM_MS = 2 * MINUTE_MS;
const PRUNE_ALERT_KEY = "leadgen-dyn:l11:v1:last-prune-alert-date";

type RetryRow = Awaited<ReturnType<typeof dueRetries>>[number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isHeaders(value: unknown): value is BuiltRequest["headers"] {
  return isRecord(value) && Object.values(value).every(header => typeof header === "string");
}

function parseRequest(json: string): { request: BuiltRequest; destination: string } | undefined {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (!isRecord(value)) return undefined;

  const { method, url, headers, body, contentType, key } = value;
  if (method !== "GET" && method !== "POST" && method !== "PUT") return undefined;
  if (typeof url !== "string" || !isConnectorUrl(url) || !isHeaders(headers) || typeof key !== "string") return undefined;
  if (body !== undefined && typeof body !== "string") return undefined;
  if (contentType !== undefined && typeof contentType !== "string") return undefined;

  const { host, pathname } = new URL(url);
  return { request: { method, url, headers, body, contentType, key }, destination: `${method} ${host}${pathname}` };
}

async function claimRetry(db: D1Database, row: RetryRow, nextAt: number, nowMs: number): Promise<number | undefined> {
  const claimUntil = Math.max(nextAt + 1, Math.max(nowMs, Date.now()) + RETRY_CLAIM_MS);
  const { meta } = await db.prepare(`
    UPDATE leadgen_dyn_event_retries SET next_at = ?
    WHERE id = ? AND status = 'pending' AND attempts = ? AND next_at = ?
  `).bind(claimUntil, row.id, row.attempts, nextAt).run();
  return (meta.changes ?? 0) > 0 ? claimUntil : undefined;
}

function terminalAlertContext(row: RetryRow): Record<string, unknown> {
  return {
    quote_id: row.quote_id,
    connector: row.connector_name,
    moment: row.moment,
    event_id: row.event_id,
    destination: parseRequest(row.request_json)?.destination ?? null,
    attempts: row.attempts,
    last_status: row.last_status,
    // Partner responses can echo picked values. Only local diagnostics may be copied verbatim.
    last_error: row.last_status === null ? row.last_error ?? SEND_FAILED : "Partner rejected the request with HTTP " + row.last_status,
    first_failed_at: new Date(row.created_at).toISOString(),
    test: Boolean(row.test),
  };
}

async function postDueAlerts(env: Env, nowMs: number, alert: typeof postDynAlert): Promise<void> {
  for (let i = 0; i <= MAX_DETAILED_ALERTS; i++) {
    const summary = i === MAX_DETAILED_ALERTS;
    const leaseUntil = Math.max(nowMs, Date.now()) + RETRY_CLAIM_MS;
    const rows = await claimDueAlerts(env.DB, nowMs, leaseUntil, summary ? BATCH_SIZE - i : 1);
    const first = rows[0];
    if (!first) return;
    let posted = false;
    try {
      posted = summary ? await alert(env, `and ${rows.length} more`, {})
        : await alert(env, `A partner send still fails after ${first.attempts} tries`, terminalAlertContext(first));
    } catch {
      // An interrupted post uses the same retry window as a rejected Slack response.
    }
    await finishAlertPosts(env.DB, rows.map(row => row.id), leaseUntil, posted, nowMs);
  }
}

// A lasting fault fails every hour, so post once per UTC day. The day is kept in KV because the database
// may be what fails. Fixed words only: a database error can quote stored values.
async function alertFailedPrune(env: Env, now: Date, failed: string[]): Promise<void> {
  const day = now.toISOString().slice(0, 10);
  const last = await env.CACHE.get(PRUNE_ALERT_KEY).catch(() => null);
  if (last !== null && last >= day) return;
  const posted = await postDynAlert(env, "The hourly connection clean-up failed. It tries again every hour.", { failed, at: now.toISOString() });
  if (posted) await env.CACHE.put(PRUNE_ALERT_KEY, day);
}

// F7: a retry row has no event name. Read it from the quote's saved cells (cell key = third segment of
// req_key), once per quote per run. Any failure gives "" and never touches delivery.
type EventNames = Map<number, Promise<Map<string, string>>>;

function eventNames(db: D1Database, quoteId: number): Promise<Map<string, string>> {
  return db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'")
    .bind(quoteId).first<{ json: string }>()
    .then((row) => {
      const names = new Map<string, string>();
      const plan: unknown = row ? (JSON.parse(row.json) as { plan?: unknown }).plan : undefined;
      for (const entry of Array.isArray(plan) ? plan : []) {
        for (const cell of isRecord(entry) && Array.isArray(entry.cells) ? entry.cells : []) {
          if (isRecord(cell) && typeof cell.key === "string" && typeof cell.event === "string") names.set(cell.key, cell.event);
        }
      }
      return names;
    })
    .catch(() => new Map<string, string>());
}

async function logRetry(
  db: D1Database, names: EventNames, row: RetryRow, logged: { outcome: SendOutcome; httpStatus: number | null; reason: string | null },
): Promise<void> {
  try {
    let quoteNames = names.get(row.quote_id);
    if (!quoteNames) names.set(row.quote_id, quoteNames = eventNames(db, row.quote_id));
    const event = (await quoteNames).get(row.req_key.split(":")[2] ?? "") ?? "";
    await logSend(db, {
      quoteId: row.quote_id, connectorId: row.connector_id, moment: row.moment, event,
      attempt: row.attempts + 1, test: Boolean(row.test), ...logged,
    });
  } catch {
    // The log never changes counts, claims, alerts or retry rows.
  }
}

export async function runDeliveryRetries(
  env: Env, now: Date, deps?: { fetchImpl?: typeof fetch; alert?: typeof postDynAlert },
): Promise<{ sent: number; failed: number; dead: number }> {
  const nowMs = now.getTime();
  const counts = { sent: 0, failed: 0, dead: 0 };
  const names: EventNames = new Map();
  let rows: Awaited<ReturnType<typeof dueRetries>> = [];
  try {
    rows = await dueRetries(env.DB, nowMs, BATCH_SIZE);
  } catch {
    // A failed load still leaves the hourly prune due.
  }

  for (const row of rows) {
    try {
      const claimUntil = await claimRetry(env.DB, row, row.next_at, nowMs);
      if (claimUntil === undefined) continue;

      let terminal: boolean;
      if (row.last_error?.startsWith(PERMANENT_ERROR_PREFIX)) {
        // The failure was already recorded before the prior terminal write was interrupted.
        const error = row.last_error.slice(PERMANENT_ERROR_PREFIX.length);
        terminal = await finishPermanent(env.DB, { ...row, next_at: claimUntil }, error, nowMs);
      } else {
        const parsed = parseRequest(row.request_json);
        const result: Awaited<ReturnType<typeof sendBuilt>> = parsed
          ? await sendBuilt(env, parsed.request, { connectorId: row.connector_id }, { fetchImpl: deps?.fetchImpl })
            .catch(() => ({ ok: false, error: SEND_FAILED }))
          : { ok: false, error: INVALID_STORED };
        const completionClaim = await claimRetry(env.DB, row, claimUntil, nowMs);
        if (completionClaim === undefined) continue;
        if (result.ok) {
          counts.sent++;
          await retrySucceeded(env.DB, row.id);
          await logRetry(env.DB, names, row, outcomeOf(result));
          continue;
        }

        counts.failed++;
        const error = result.error ?? SEND_FAILED;
        const delay = BACKOFF_MINUTES[row.attempts];
        const permanentDelay = result.permanent ? delay : undefined;
        // Match the outbox's storage cap so recovery can identify the recorded generation.
        const storedError = permanentDelay === undefined ? error : (PERMANENT_ERROR_PREFIX + error).slice(0, 500);
        const state = await retryFailed(env.DB, row.id, row.attempts, result.status, storedError, nowMs);
        terminal = state === "dead";
        if (!terminal && permanentDelay !== undefined) {
          terminal = await finishPermanent(env.DB, {
            id: row.id, attempts: row.attempts + 1, next_at: nowMs + permanentDelay * MINUTE_MS,
            last_status: result.status ?? null, last_error: storedError,
          }, error, nowMs);
        }
        const logged = outcomeOf(result, parsed?.request);
        await logRetry(env.DB, names, row, !parsed ? { ...logged, outcome: "not_sent", reason: LOCAL_REASONS.stored }
          : terminal || result.permanent ? { ...logged, outcome: "refused" } : logged);
      }
      if (terminal) counts.dead++;
    } catch {
      // Continue the batch if one delivery's write fails.
    }
  }

  try {
    await postDueAlerts(env, nowMs, deps?.alert ?? postDynAlert);
  } catch {
    // The next tick can reclaim unfinished notifications. Pruning is independent.
  }

  if (now.getUTCMinutes() === 7) {
    try {
      const failed: string[] = [];
      await pruneDelivery(env.DB, nowMs, cleanUp => failed.push(cleanUp));
      if (failed.length) await alertFailedPrune(env, now, failed);
    } catch {
      // The next hourly run prunes and alerts again.
    }
  }
  return counts;
}

export const RETRY_TASK: DynScheduledTask = {
  lane: "l11",
  name: "l11-delivery-retries",
  async run(env, now) {
    // Neither waits for the other or stops it.
    const results = await Promise.allSettled([
      runDeliveryRetries(env, now),
      import("../../l10/server/finish-paid").then(({ finishPaidPlans }) => finishPaidPlans(env, now)),
    ]);
    for (const result of results) if (result.status === "rejected") throw result.reason;
  },
};
