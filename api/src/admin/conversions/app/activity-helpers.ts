// Plain-English helpers for the Activity page: replay progress, health alerts
// and "Mark reviewed", the Needs-attention list and the audit log. Pure
// functions only, so they can be tested without a browser.
import { ConversionsApiError } from "./api-client";
import { isRecord } from "./product-state";

type Item = Record<string, unknown>;

export const REPLAY_POLL_MS = 10_000;

const REPLAY_STATUS_LABELS: Readonly<Record<string, string>> = Object.freeze({
  queued: "Queued",
  running: "Running",
  completed: "Finished",
  completed_with_issues: "Finished with issues",
  failed: "Failed",
});

const REPLAY_HOLD_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  replay_switch_off: "Waiting: the Replay switch on the Controls page is off.",
  emergency_stop: "Waiting: the emergency stop on the Controls page is on.",
  external_redelivery_not_released: "Waiting: sending again to ad platforms is not switched on yet.",
  delivery_disabled: "Waiting: sending to destinations is switched off on the Controls page.",
});

const REPLAY_ITEM_OUTCOMES: Readonly<Record<string, string>> = Object.freeze({
  redelivered: "Sent again",
  skipped: "Skipped",
  failed: "Failed",
  recorded: "Reporting updated",
});

const REPLAY_REASONS: Readonly<Record<string, string>> = Object.freeze({
  already_delivered: "Already delivered, so it was not sent again.",
  cancelled: "The delivery was cancelled.",
  in_flight: "A send was already in progress.",
  changed_since_preview: "The record changed after the preview, so it was left alone.",
  outcome_unknown_unsafe: "We could not tell if the last send arrived, so sending again could count it twice.",
  attempts_exhausted: "It already used all of its send attempts.",
  event_changed: "The conversion changed after the replay was requested.",
  destination_not_configured: "The destination is no longer set up.",
  prepare_failed: "The send could not be prepared.",
  reporting_only: "Reporting only: nothing is sent to ad platforms.",
});

function str(item: Item, key: string): string | null {
  return typeof item[key] === "string" && item[key] !== "" ? item[key] as string : null;
}

function num(item: Item, key: string): number {
  return typeof item[key] === "number" && Number.isFinite(item[key]) ? item[key] as number : 0;
}

function timeOf(value: string | null): number {
  if (value === null) return Number.NaN;
  return Date.parse(value);
}

export function replayStatusLabel(status: unknown): string {
  return typeof status === "string" && Object.hasOwn(REPLAY_STATUS_LABELS, status)
    ? REPLAY_STATUS_LABELS[status] as string
    : "Unknown";
}

export function replayHoldText(reason: unknown): string | null {
  if (reason === null || reason === undefined || reason === "") return null;
  return typeof reason === "string" && Object.hasOwn(REPLAY_HOLD_MESSAGES, reason)
    ? REPLAY_HOLD_MESSAGES[reason] as string
    : `Waiting (code: ${String(reason)}).`;
}

export function replayOutcomeLabel(outcome: unknown): string {
  return typeof outcome === "string" && Object.hasOwn(REPLAY_ITEM_OUTCOMES, outcome)
    ? REPLAY_ITEM_OUTCOMES[outcome] as string
    : "Unknown";
}

export function replayReasonText(code: unknown): string {
  if (code === null || code === undefined || code === "") return "";
  return typeof code === "string" && Object.hasOwn(REPLAY_REASONS, code)
    ? REPLAY_REASONS[code] as string
    : `Other reason (code: ${String(code)}).`;
}

export function replayModeLabel(mode: unknown): string {
  return mode === "external_redelivery" ? "Send again to ad platforms" : "Rebuild reporting only";
}

/** "12 of 40 done: 10 sent again, 1 skipped, 1 failed". */
export function replayProgressText(view: Item): string {
  const progress = isRecord(view.progress) ? view.progress : {};
  const total = num(progress, "total") || num(view, "estimated_count");
  const redelivered = num(progress, "redelivered");
  const skipped = num(progress, "skipped");
  const failed = num(progress, "failed");
  const done = redelivered + skipped + failed;
  const sentWord = view.mode === "external_redelivery" ? "sent again" : "updated";
  return `${done} of ${total} done: ${redelivered} ${sentWord}, ${skipped} skipped, ${failed} failed`;
}

export function isReplayActive(view: Item): boolean {
  return view.status === "queued" || view.status === "running";
}

export function hasActiveReplay(views: ReadonlyArray<Item>): boolean {
  return views.some(isReplayActive);
}

/** Items from either { result: { items } } or { items }; also the optional "next before" cursor. */
export function resultItems(payload: unknown): { items: ReadonlyArray<Item>; nextBefore: string | null } {
  const result = isRecord(payload) && isRecord(payload.result) ? payload.result : payload;
  if (!isRecord(result) || !Array.isArray(result.items)) return { items: [], nextBefore: null };
  const items = result.items.filter(isRecord);
  // Core's list routes (dead letters, audit) page with next_cursor.
  const raw = typeof result.next_cursor === "string" && result.next_cursor !== "" ? result.next_cursor : result.next_before;
  const nextBefore = typeof raw === "string" && raw !== "" ? raw : null;
  return { items, nextBefore };
}

/** A route that is not switched on yet answers 404 or 501. A 403 is a refusal, not this. */
export function isNotAvailableYet(error: unknown): boolean {
  return error instanceof ConversionsApiError && (error.status === 404 || error.status === 501);
}

/** The signed-in person may not see this (403). */
export function isForbidden(error: unknown): boolean {
  return error instanceof ConversionsApiError && error.status === 403;
}

export const NO_PERMISSION_TEXT = "You don't have permission to see this. Ask the accountable owner if you need it.";
export const AUDIT_NO_PERMISSION_TEXT = "You don't have permission to see the audit log. Only people who can manage connections can see it.";

// ---- Health alerts and "Mark reviewed" ----

const ALERT_TEXT: Readonly<Record<string, (count: number) => string>> = Object.freeze({
  delivery_failures: (count: number) => `${count} ${count === 1 ? "delivery" : "deliveries"} failed in the last 7 days.`,
  run_failures: (count: number) => `${count} source ${count === 1 ? "run" : "runs"} failed in the last 7 days.`,
  outcome_unknown: (count: number) => `${count} ${count === 1 ? "delivery has" : "deliveries have"} an unknown result: we could not tell if ${count === 1 ? "it" : "they"} arrived.`,
  stuck_deliveries: (count: number) => `${count} ${count === 1 ? "delivery is" : "deliveries are"} stuck and not moving.`,
  replay_held: (count: number) => `${count} ${count === 1 ? "replay is" : "replays are"} waiting for a switch on the Controls page.`,
});

export function healthAlerts(health: Item | null): ReadonlyArray<Item> {
  return health !== null && Array.isArray(health.alerts) ? health.alerts.filter(isRecord) : [];
}

export function alertText(alert: Item): string {
  const code = str(alert, "code") ?? "";
  if (Object.hasOwn(ALERT_TEXT, code)) return (ALERT_TEXT[code] as (count: number) => string)(num(alert, "count"));
  return str(alert, "message") ?? `Something needs a look (code: ${code || "unknown"}).`;
}

/** True when this moment is already covered by "Mark reviewed". A missing time is never hidden. */
export function isReviewed(at: string | null, reviewedThrough: string | null): boolean {
  const atTime = timeOf(at);
  const reviewedTime = timeOf(reviewedThrough);
  return Number.isFinite(atTime) && Number.isFinite(reviewedTime) && atTime <= reviewedTime;
}

export function unreviewedAlerts(health: Item | null, reviewedThrough: string | null): ReadonlyArray<Item> {
  return healthAlerts(health).filter((alert) => !isReviewed(str(alert, "latest_at"), reviewedThrough));
}

export function actionableErrorShown(health: Item | null, reviewedThrough: string | null): boolean {
  if (health === null || str(health, "actionable_error") === null) return false;
  return !isReviewed(str(health, "actionable_error_at"), reviewedThrough);
}

/** The newest problem time on screen: what "Mark reviewed" covers. */
export function healthReviewTarget(health: Item | null): string | null {
  if (health === null) return null;
  let newest: string | null = null;
  for (const at of [str(health, "actionable_error_at"), ...healthAlerts(health).map((alert) => str(alert, "latest_at"))]) {
    if (at !== null && Number.isFinite(timeOf(at)) && (newest === null || timeOf(at) > timeOf(newest))) newest = at;
  }
  return newest;
}

export function attentionBannerText(alertCount: number, heldCount: number): string | null {
  const parts: string[] = [];
  if (alertCount > 0) parts.push(`${alertCount} health ${alertCount === 1 ? "alert" : "alerts"}`);
  if (heldCount > 0) parts.push(`${heldCount} ${heldCount === 1 ? "conversion" : "conversions"} waiting to be re-sent`);
  return parts.length === 0 ? null : `Needs a look: ${parts.join(" and ")}.`;
}

// ---- Audit log ----

const SUMMARY_LIMIT = 120;

export function safeMetadataSummary(value: unknown): string {
  if (!isRecord(value)) return "";
  const parts: string[] = [];
  for (const [key, entry] of Object.entries(value)) {
    if (entry === null || typeof entry === "object") continue;
    parts.push(`${key.replaceAll("_", " ")}: ${String(entry)}`);
  }
  const summary = parts.join(", ");
  return summary.length > SUMMARY_LIMIT ? `${summary.slice(0, SUMMARY_LIMIT - 1)}…` : summary;
}

export interface AuditRow {
  readonly key: string;
  readonly time: string;
  readonly who: string;
  readonly action: string;
  readonly resource: string;
  readonly details: string;
}

export function auditRow(item: Item, index: number): AuditRow {
  const resourceType = str(item, "resource_type");
  const resourceId = str(item, "resource_id");
  return {
    key: str(item, "audit_id") ?? `row-${index}`,
    time: str(item, "occurred_at") ?? str(item, "created_at") ?? "—",
    who: str(item, "actor_email") ?? str(item, "actor_id") ?? "—",
    action: (str(item, "action") ?? "—").replaceAll("_", " "),
    resource: [resourceType?.replaceAll("_", " "), resourceId].filter((part) => part).join(" ") || "—",
    details: safeMetadataSummary(item.safe_metadata),
  };
}

/** The audit route's own cursor (GET /audit returns next_cursor); null when there are no more rows. */
export function auditNextBefore(_items: ReadonlyArray<Item>, nextBefore: string | null): string | null {
  return nextBefore;
}
