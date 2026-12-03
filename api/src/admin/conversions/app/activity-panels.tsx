// Activity panels: recent replays (with progress and polling), the health card
// with "Mark reviewed", the Needs-attention list with Re-send, and the audit log.
import { useCallback, useEffect, useState } from "preact/hooks";
import { ConversionsApiError, requestConversionsApi } from "./api-client";
import {
  actionableErrorShown,
  alertText,
  auditNextBefore,
  auditRow,
  hasActiveReplay,
  AUDIT_NO_PERMISSION_TEXT,
  healthReviewTarget,
  isForbidden,
  isNotAvailableYet,
  NO_PERMISSION_TEXT,
  REPLAY_POLL_MS,
  replayHoldText,
  replayModeLabel,
  replayOutcomeLabel,
  replayProgressText,
  replayReasonText,
  replayStatusLabel,
  resultItems,
  unreviewedAlerts,
} from "./activity-helpers";
import { CoreWireError, isRecord, unwrapCoreResult } from "./product-state";

type Item = Record<string, unknown>;

const NOT_AVAILABLE = "Not available yet. This part of the service has not been switched on.";
const AUDIT_PAGE = 50;

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ConversionsApiError || error instanceof CoreWireError ? error.message : fallback;
}

function text(item: Item, key: string, fallback = "—"): string {
  const value = item[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : fallback;
}

// ---------------------------------------------------------------- Replays

export function RecentReplays(props: { refreshToken: number }) {
  const [replays, setReplays] = useState<ReadonlyArray<Item>>([]);
  const [state, setState] = useState<"loading" | "ready" | "unavailable" | "forbidden" | "error">("loading");
  const [message, setMessage] = useState("");
  const [detail, setDetail] = useState<Item | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);

  const loadList = useCallback(async (signal?: AbortSignal) => {
    try {
      const payload = await requestConversionsApi<unknown>(
        "activity.replays.list",
        "/api/admin/conversions/v1/replays?limit=20",
        { signal },
      );
      setReplays(resultItems(payload).items);
      setState("ready");
      setMessage("");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (isForbidden(error) || isNotAvailableYet(error)) {
        setState(isForbidden(error) ? "forbidden" : "unavailable");
        return;
      }
      setState("error");
      setMessage(errorMessage(error, "Recent replays could not be loaded. Try again."));
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadList(controller.signal);
    return () => controller.abort();
  }, [loadList, props.refreshToken]);

  const active = hasActiveReplay(replays);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => void loadList(), REPLAY_POLL_MS);
    return () => clearInterval(timer);
  }, [active, loadList]);

  async function openDetail(id: string) {
    setDetailBusy(true);
    try {
      const payload = await requestConversionsApi<unknown>(`activity.replay:${id}`, `/api/admin/conversions/v1/replays/${id}`);
      const result = unwrapCoreResult(payload);
      if (!isRecord(result)) throw new CoreWireError("invalid_response", "The service returned an invalid replay.");
      setDetail(result);
    } catch (error) {
      setMessage(errorMessage(error, "This replay could not be loaded. Try again."));
    } finally {
      setDetailBusy(false);
    }
  }

  const detailItems = detail !== null && Array.isArray(detail.items) ? detail.items.filter(isRecord) : [];
  return <section class="ko-config-section" aria-labelledby="activity-recent-replays">
    <h3 id="activity-recent-replays">Recent replays</h3>
    {active && <p>A replay is queued or running. This list updates every 10 seconds.</p>}
    {state === "loading" && <p>Loading recent replays…</p>}
    {state === "unavailable" && <p>{NOT_AVAILABLE}</p>}
    {state === "forbidden" && <p>{NO_PERMISSION_TEXT}</p>}
    {message && <p class="ko-inline-error" role="alert">{message}</p>}
    {state === "ready" && replays.length === 0 && <p>No replays yet.</p>}
    {state === "ready" && replays.length > 0 && <div class="ko-table-scroll"><table class="ko-resource-table">
      <thead><tr><th>Requested</th><th>Kind</th><th>Status</th><th>Progress</th><th>Details</th></tr></thead>
      <tbody>{replays.map((replay) => {
        const id = text(replay, "replay_id", "");
        const hold = replayHoldText(replay.hold_reason);
        return <tr key={id}>
          <td>{text(replay, "requested_at")}</td>
          <td>{replayModeLabel(replay.mode)}</td>
          <td><strong>{replayStatusLabel(replay.status)}</strong>{hold && <div class="ko-replay-hold">{hold}</div>}</td>
          <td>{replayProgressText(replay)}</td>
          <td><button class="ko-button ko-button--small" type="button" disabled={detailBusy || !id} onClick={() => void openDetail(id)}>Details</button></td>
        </tr>;
      })}</tbody>
    </table></div>}
    {detail && <div class="ko-replay-preview" role="region" aria-labelledby="activity-replay-detail">
      <h4 id="activity-replay-detail">Replay {text(detail, "replay_id")}</h4>
      <p><strong>{replayStatusLabel(detail.status)}</strong> · {replayModeLabel(detail.mode)} · {replayProgressText(detail)}</p>
      {replayHoldText(detail.hold_reason) && <p class="ko-replay-hold">{replayHoldText(detail.hold_reason)}</p>}
      {detail.error_code ? <p class="ko-inline-error">The replay stopped with a problem (code: {text(detail, "error_code")}).</p> : null}
      {detailItems.length === 0 ? <p>No records have been handled yet.</p>
        : <div class="ko-table-scroll"><table class="ko-resource-table">
          <thead><tr><th>Delivery</th><th>Result</th><th>Why</th><th>When</th></tr></thead>
          <tbody>{detailItems.map((item, index) => <tr key={`${text(item, "delivery_id")}-${index}`}>
            <td><code>{text(item, "delivery_id")}</code></td>
            <td>{replayOutcomeLabel(item.outcome)}</td>
            <td>{replayReasonText(item.code) || "—"}</td>
            <td>{text(item, "at")}</td>
          </tr>)}</tbody>
        </table></div>}
      <div class="ko-button-row"><button class="ko-button" type="button" onClick={() => setDetail(null)}>Close details</button></div>
    </div>}
  </section>;
}

// ---------------------------------------------------------------- Health

export interface HealthReviewState {
  readonly reviewedThrough: string | null;
  readonly canReview: boolean;
}

export function HealthCard(props: {
  health: Item;
  review: HealthReviewState;
  onReviewed: (reviewedThrough: string) => void;
}) {
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const reviewedThrough = props.review.reviewedThrough;
  const alerts = unreviewedAlerts(props.health, reviewedThrough);
  const showError = actionableErrorShown(props.health, reviewedThrough);
  const target = healthReviewTarget(props.health);
  const days = typeof props.health.window_days === "number" ? props.health.window_days : 7;
  const stuck = typeof props.health.stuck_count === "number" ? props.health.stuck_count : 0;

  async function markReviewed() {
    if (target === null) return;
    setWorking(true);
    try {
      const payload = await requestConversionsApi<unknown>(
        `activity.health-review:${target}`,
        "/api/admin/conversions/health-review",
        { method: "POST", body: { reviewed_through: target } },
      );
      const review = isRecord(payload) && isRecord(payload.review) ? payload.review : null;
      const stored = review !== null && typeof review.reviewed_through === "string" ? review.reviewed_through : target;
      props.onReviewed(stored);
      setMessage("Marked as reviewed. Anything newer will still show here.");
    } catch (error) {
      setMessage(errorMessage(error, "This could not be marked as reviewed. Try again."));
    } finally {
      setWorking(false);
    }
  }

  const statusText = showError
    ? text(props.health, "actionable_error")
    : text(props.health, "status") === "healthy" ? "Processing is healthy." : "No completed source work is available yet.";
  return <section class="ko-config-section" aria-labelledby="activity-health">
    <h3 id="activity-health">Operational health</h3>
    <p>{statusText}</p>
    {alerts.length > 0 && <ul class="ko-alert-list">
      {alerts.map((alert) => <li key={text(alert, "code")} class={`ko-alert ko-alert--${alert.severity === "error" ? "error" : "warning"}`}>
        <strong>{alert.severity === "error" ? "Problem" : "Warning"}:</strong> {alertText(alert)}
        {typeof alert.latest_at === "string" && <small> Latest: {alert.latest_at}</small>}
      </li>)}
    </ul>}
    {stuck > 0 && alerts.length === 0 && <p>{stuck} {stuck === 1 ? "delivery looks" : "deliveries look"} stuck.</p>}
    <p class="ko-form-help">Problems from the last {days} days are shown.{reviewedThrough ? ` Reviewed up to ${reviewedThrough}.` : ""}</p>
    {(alerts.length > 0 || showError) && <div class="ko-button-row">
      <button class="ko-button" type="button" disabled={working || !props.review.canReview || target === null} onClick={() => void markReviewed()}>
        {working ? "Saving…" : "Mark reviewed"}
      </button>
      {!props.review.canReview && <span class="ko-form-help">Only people who can run replays can mark problems as reviewed.</span>}
    </div>}
    {message && <p role="status">{message}</p>}
    <dl class="ko-activity-detail">
      {([
        ["Last success", "last_success_at"], ["Waiting work", "backlog_count"], ["Oldest waiting work", "oldest_work_at"],
        ["Next retry", "next_retry_at"], ["Source delay (seconds)", "upstream_lag_seconds"],
      ] as const).filter(([, key]) => Object.hasOwn(props.health, key)).map(([label, key]) => <div key={key}>
        <dt>{label}</dt><dd>{text(props.health, key, "Not available")}</dd>
      </div>)}
    </dl>
  </section>;
}

// ---------------------------------------------------------------- Needs attention

export function NeedsAttentionPanel(props: {
  items: ReadonlyArray<Item>;
  /** null while loading; "forbidden" when this person may not see the list. */
  available: boolean | "forbidden" | null;
  error: string;
  onChanged: () => void;
}) {
  const [confirm, setConfirm] = useState<Item | null>(null);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");

  async function resend(item: Item) {
    const id = text(item, "id", "");
    if (!id) return;
    setWorking(true);
    try {
      await requestConversionsApi<unknown>(
        `activity.dead-letter.resend:${id}`,
        `/api/admin/conversions/v1/dead-letters/${encodeURIComponent(id)}/resend`,
        { method: "POST", body: {} },
      );
      setMessage("Sent back for delivery. Check the Deliveries tab in a few minutes.");
      setConfirm(null);
      props.onChanged();
    } catch (error) {
      setMessage(error instanceof ConversionsApiError && (error.status === 404 || error.status === 501)
        ? NOT_AVAILABLE
        : errorMessage(error, "This conversion could not be re-sent. Try again."));
    } finally {
      setWorking(false);
    }
  }

  return <section class="ko-config-section" aria-labelledby="activity-attention">
    <h3 id="activity-attention">Needs attention</h3>
    <p>Conversions that could not be delivered after every retry. After the cause is fixed, re-send them from here.</p>
    {props.available === null && <p>Loading…</p>}
    {props.available === false && <p>{NOT_AVAILABLE}</p>}
    {props.available === "forbidden" && <p>{NO_PERMISSION_TEXT}</p>}
    {props.error && <p class="ko-inline-error" role="alert">{props.error}</p>}
    {message && <p role="status">{message}</p>}
    {props.available === true && props.items.length === 0 && <p>Nothing needs attention.</p>}
    {props.available === true && props.items.length > 0 && <div class="ko-table-scroll"><table class="ko-resource-table">
      <thead><tr><th>Last seen</th><th>Where from</th><th>Sending to</th><th>What happened</th><th>Re-send</th></tr></thead>
      <tbody>{props.items.map((item) => <tr key={text(item, "id")}>
        <td>{text(item, "last_seen")}</td>
        <td>{text(item, "source")}</td>
        <td>{text(item, "platform")}</td>
        <td>{text(item, "summary")} <small>(code: {text(item, "code")})</small></td>
        <td><button class="ko-button ko-button--small" type="button" disabled={working} onClick={() => setConfirm(item)}>Re-send…</button></td>
      </tr>)}</tbody>
    </table></div>}
    {confirm && <div class="ko-modal-backdrop" role="presentation">
      <section class="ko-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="attention-confirm-title">
        <h3 id="attention-confirm-title">Re-send this conversion?</h3>
        <p>It will be sent to {text(confirm, "platform", "its destination")} again. Only do this after the cause is fixed: {text(confirm, "summary", "see the problem above")}.</p>
        <div class="ko-button-row">
          <button class="ko-button ko-button--danger" type="button" disabled={working} onClick={() => void resend(confirm)}>{working ? "Re-sending…" : "Confirm re-send"}</button>
          <button class="ko-button" type="button" disabled={working} onClick={() => setConfirm(null)}>Cancel</button>
        </div>
      </section>
    </div>}
  </section>;
}

// ---------------------------------------------------------------- Audit log

export function AuditPanel() {
  const [rows, setRows] = useState<ReadonlyArray<Item>>([]);
  const [before, setBefore] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "unavailable" | "forbidden" | "error">("loading");
  const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false);

  const loadPage = useCallback(async (cursor: string | null, signal?: AbortSignal) => {
    setWorking(true);
    try {
      const query = new URLSearchParams({ limit: String(AUDIT_PAGE) });
      if (cursor) query.set("cursor", cursor);
      const payload = await requestConversionsApi<unknown>(
        `activity.audit:${cursor ?? "first"}`,
        `/api/admin/conversions/v1/audit?${query}`,
        { signal },
      );
      const page = resultItems(payload);
      setRows((current) => cursor ? [...current, ...page.items] : page.items);
      setBefore(auditNextBefore(page.items, page.nextBefore));
      setState("ready");
      setMessage("");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (isForbidden(error) || isNotAvailableYet(error)) {
        setState(isForbidden(error) ? "forbidden" : "unavailable");
        if (isForbidden(error)) setRows([]);
        return;
      }
      setState(cursor ? "ready" : "error");
      setMessage(errorMessage(error, "The audit log could not be loaded. Try again."));
    } finally {
      setWorking(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadPage(null, controller.signal);
    return () => controller.abort();
  }, [loadPage]);

  return <section class="ko-config-section" aria-labelledby="activity-audit">
    <h3 id="activity-audit">Audit log</h3>
    <p>Who changed what, newest first.</p>
    {state === "loading" && <p>Loading the audit log…</p>}
    {state === "unavailable" && <p>{NOT_AVAILABLE}</p>}
    {state === "forbidden" && <p data-audit-no-permission>{AUDIT_NO_PERMISSION_TEXT}</p>}
    {message && <p class="ko-inline-error" role="alert">{message}</p>}
    {state === "ready" && rows.length === 0 && <p>No changes recorded yet.</p>}
    {state === "ready" && rows.length > 0 && <div class="ko-table-scroll"><table class="ko-resource-table">
      <thead><tr><th>When</th><th>Who</th><th>What</th><th>On</th><th>Details</th></tr></thead>
      <tbody>{rows.map((item, index) => {
        const row = auditRow(item, index);
        return <tr key={row.key}><td>{row.time}</td><td>{row.who}</td><td>{row.action}</td><td>{row.resource}</td><td>{row.details || "—"}</td></tr>;
      })}</tbody>
    </table></div>}
    {state === "ready" && before && <button class="ko-button" type="button" disabled={working} onClick={() => void loadPage(before)}>Older</button>}
  </section>;
}
