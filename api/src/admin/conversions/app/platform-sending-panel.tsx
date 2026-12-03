// Off / Testing / Live for every ad platform other than Meta (Part B, L8).
// The CMS stores the approval; the engine sends only while it is active.
import { useCallback, useEffect, useState } from "preact/hooks";
import { ConversionsApiError, requestConversionsApi } from "./api-client";
import { approvalNeedsRenewal, metaReleaseNotice, type MetaReleaseSummary } from "./meta-release-notice";
import {
  googleFrom,
  googleMissing,
  platformConfigBody,
  renewConfigBody,
  sameGoogleSettings,
  type Account,
  type GoogleSettings,
} from "./platform-sending-request";
import { CoreWireError, isRecord } from "./product-state";

export const PLATFORM_SENDING_ADAPTERS = ["google_data_manager", "taboola", "outbrain", "newsbreak", "generic_https"] as const;
export type PlatformSendingAdapter = typeof PLATFORM_SENDING_ADAPTERS[number];
type Status = "disabled" | "test_only" | "live";

const STATUS_LABELS: Readonly<Record<Status, string>> = { disabled: "Off", test_only: "Testing", live: "Live" };
const PLATFORM_NAMES: Readonly<Record<PlatformSendingAdapter, string>> = {
  google_data_manager: "Google", taboola: "Taboola", outbrain: "Outbrain", newsbreak: "NewsBreak", generic_https: "the web address",
};
const PROVIDER_CONNECTIONS_PATH = "/api/admin/conversions/provider-connections";

export function isPlatformSendingAdapter(value: string): value is PlatformSendingAdapter {
  return (PLATFORM_SENDING_ADAPTERS as ReadonlyArray<string>).includes(value);
}

interface PlatformView {
  readonly configured: boolean;
  readonly status: Status;
  readonly allowed: ReadonlyArray<Status>;
  readonly settings: Record<string, unknown> | null;
  readonly headRowVersion: number | null;
  readonly release: MetaReleaseSummary | null;
}

const STATUSES: ReadonlyArray<Status> = ["disabled", "test_only", "live"];

function parseView(payload: unknown, id: string, adapter: PlatformSendingAdapter): PlatformView {
  const release = isRecord(payload) ? payload.release : undefined;
  if (!isRecord(payload) || payload.schema_version !== "cms_provider_platform_config_view.v1"
      || payload.connection_id !== id || payload.adapter_type !== adapter || typeof payload.configured !== "boolean"
      || !STATUSES.includes(payload.status as Status)
      || !Array.isArray(payload.allowed_statuses) || !payload.allowed_statuses.every((item) => STATUSES.includes(item as Status))
      || !(payload.settings === null || isRecord(payload.settings))
      || !(payload.head_row_version === null || typeof payload.head_row_version === "number")
      || !(release === null || (isRecord(release) && typeof release.expires_at === "number" && typeof release.ended === "boolean"))) {
    throw new CoreWireError("invalid_response", "The service returned invalid sending settings.");
  }
  return {
    configured: payload.configured,
    status: payload.status as Status,
    allowed: payload.allowed_statuses as Status[],
    settings: payload.settings as Record<string, unknown> | null,
    headRowVersion: payload.head_row_version as number | null,
    release: isRecord(release) ? { expiresAt: release.expires_at as number, ended: release.ended as boolean } : null,
  };
}

const ACCOUNT_TYPES = [
  { value: "GOOGLE_ADS", label: "Google Ads" },
  { value: "DISPLAY_VIDEO_ADVERTISER", label: "Display & Video 360 advertiser" },
  { value: "DISPLAY_VIDEO_PARTNER", label: "Display & Video 360 partner" },
  { value: "GOOGLE_ANALYTICS_PROPERTY", label: "Google Analytics property" },
  { value: "DATA_PARTNER", label: "Data partner" },
];

function AccountFields(props: { prefix: string; label: string; help: string; value: Account | null; optional: boolean; disabled: boolean; onChange: (value: Account | null) => void }) {
  const value = props.value ?? { account_id: "", account_type: "GOOGLE_ADS" };
  const set = (next: Account) => props.onChange(props.optional && next.account_id.trim() === "" ? null : next);
  return <>
    <label class="ko-config-field"><span>{props.label}</span>
      <input value={value.account_id} disabled={props.disabled} autocomplete="off" onInput={(event) => set({ ...value, account_id: event.currentTarget.value.trim() })} />
      <small>{props.help}</small></label>
    <label class="ko-config-field"><span>{props.label} type</span>
      <select value={value.account_type} disabled={props.disabled} onChange={(event) => set({ ...value, account_type: event.currentTarget.value })}>
        {ACCOUNT_TYPES.map((option) => <option value={option.value}>{option.label}</option>)}
      </select></label>
  </>;
}

export function PlatformSendingPanel(props: {
  id: string;
  adapter: PlatformSendingAdapter;
  credentialPresent: boolean;
  canManage: boolean;
}) {
  const path = `${PROVIDER_CONNECTIONS_PATH}/${props.id}/platform/${props.adapter}`;
  const google = props.adapter === "google_data_manager";
  const name = PLATFORM_NAMES[props.adapter];
  const [view, setView] = useState<PlatformView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [status, setStatus] = useState<Status>("disabled");
  const [settings, setSettings] = useState<GoogleSettings>(googleFrom(null));
  const [confirmLive, setConfirmLive] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const show = (next: PlatformView) => {
    setView(next);
    setStatus(next.status);
    setSettings(googleFrom(next.settings));
  };
  const load = useCallback(async () => {
    setState("loading");
    try {
      show(parseView(await requestConversionsApi<unknown>(`platform.settings.read:${props.id}`, path), props.id, props.adapter));
      setState("ready");
      setMessage("");
    } catch (error) {
      setState("error");
      setMessage(error instanceof ConversionsApiError && (error.status === 404 || error.status === 503)
        ? "Sending settings are not available right now."
        : error instanceof ConversionsApiError || error instanceof CoreWireError ? error.message : "The service could not complete this request. Try again.");
    }
  }, [props.id, props.adapter]);
  useEffect(() => { void load(); }, [load]);
  async function save(body: Record<string, unknown>) {
    if (view === null || !props.canManage) return;
    setConfirmLive(false);
    setSaving(true);
    setMessage("Saving…");
    try {
      const payload = await requestConversionsApi<unknown>(`platform.settings.write:${props.id}:${view.headRowVersion ?? "new"}`, path, {
        method: "PUT",
        body,
      });
      show(parseView(payload, props.id, props.adapter));
      setMessage("Sending settings saved.");
    } catch (error) {
      setMessage(error instanceof ConversionsApiError || error instanceof CoreWireError ? error.message : "The service could not complete this request. Try again.");
      // Reload only when the saved settings changed underneath; any other
      // refusal (for example "sign in first") keeps the user's edits.
      if (error instanceof ConversionsApiError && error.code === "resource_changed") void load();
    } finally {
      setSaving(false);
    }
  }
  const saveForm = (nextStatus: Status) => {
    if (view !== null) void save(platformConfigBody(props.adapter, nextStatus, settings, view));
  };
  const notice = view === null ? null : metaReleaseNotice(view.status, view.release);
  const renew = view !== null && approvalNeedsRenewal(view.status, view.release);
  // Renew re-approves what is saved. While the form has unsaved edits it is
  // disabled, so nobody renews thinking their edits are included.
  const unsaved = view !== null && (status !== view.status || (google && !sameGoogleSettings(settings, googleFrom(view.settings))));
  const renewMissing = view === null ? "" : google && !props.credentialPresent ? "Sign in with Google in Authentication first."
    : google ? googleMissing(googleFrom(view.settings)) : "";
  const needsKey = google && status !== "disabled" && !props.credentialPresent;
  const missing = needsKey ? "Sign in with Google in Authentication first."
    : google && status !== "disabled" ? googleMissing(settings) : "";
  const testing = view?.allowed.includes("test_only") === true;
  return (
    <section class="ko-config-section" aria-labelledby="platform-sending-heading">
      <h3 id="platform-sending-heading">Sending to the ad platform</h3>
      <p>{testing
        ? `Off sends nothing. Testing sends each event to ${name} to be checked only; nothing is recorded. Live sends real conversions.`
        : `Off sends nothing. Live sends real conversions to ${name}. This platform has no test mode, so try a Flow on a small offer first.`}</p>
      {state === "loading" && <div class="ko-loading" role="status" aria-busy="true"><span class="ko-spinner" />Loading sending settings…</div>}
      {state === "error" && <p class="ko-inline-error" role="alert">{message} <button class="ko-button ko-button--small" type="button" onClick={() => void load()}>Try again</button></p>}
      {state === "ready" && view !== null && <>
        <dl class="ko-test-result"><dt>Now</dt><dd>{notice?.until ?? STATUS_LABELS[view.status]}</dd></dl>
        {notice?.warning != null && <div class="ko-conversions-state ko-conversions-state--warning" role="alert"><p>{notice.warning}</p>
          {renew && <button class="ko-button ko-button--small" type="button" disabled={saving || !props.canManage || unsaved || renewMissing !== ""} onClick={() => void save(renewConfigBody(props.adapter, view))}>Renew</button>}
          {renew && unsaved && <p class="ko-disabled-reason">Renew keeps the saved settings. Save or undo your changes first.</p>}
        </div>}
        <div class="ko-config-grid">
          <label class="ko-config-field"><span>Sending</span>
            <select value={status} disabled={!props.canManage} onChange={(event) => setStatus(event.currentTarget.value as Status)}>
              {view.allowed.map((option) => <option value={option} disabled={option !== "disabled" && google && !props.credentialPresent}>{STATUS_LABELS[option]}</option>)}
            </select>
            <small>{google && !props.credentialPresent ? "Testing and Live become available after you sign in with Google." : "Live is a separate, confirmed step."}</small></label>
          {google && <>
            <label class="ko-config-field"><span>Destination name</span>
              <input value={settings.destination_reference} disabled={!props.canManage} autocomplete="off" onInput={(event) => setSettings({ ...settings, destination_reference: event.currentTarget.value.trim() })} />
              <small>A short name of your choice for this destination, for example purchase_action.</small></label>
            <AccountFields prefix="operating" label="Receiving account" help="The Google Ads (or other) account ID that receives the conversions, digits only." value={settings.operating_account} optional={false} disabled={!props.canManage} onChange={(value) => setSettings({ ...settings, operating_account: value ?? { account_id: "", account_type: "GOOGLE_ADS" } })} />
            <label class="ko-config-field"><span>Conversion action ID</span>
              <input value={settings.product_destination_id} disabled={!props.canManage} autocomplete="off" onInput={(event) => setSettings({ ...settings, product_destination_id: event.currentTarget.value.trim() })} />
              <small>From Google Ads: Goals, Conversions, the conversion action's ID.</small></label>
            <AccountFields prefix="login" label="Manager account (optional)" help="Only if you reach the receiving account through a manager account." value={settings.login_account} optional disabled={!props.canManage} onChange={(value) => setSettings({ ...settings, login_account: value })} />
            <AccountFields prefix="linked" label="Linked account (optional)" help="Only for a data-partner link." value={settings.linked_account} optional disabled={!props.canManage} onChange={(value) => setSettings({ ...settings, linked_account: value })} />
          </>}
        </div>
        <button class="ko-button ko-button--primary" type="button" disabled={saving || !props.canManage || missing !== ""} onClick={() => {
          if (status === "live" && view.status !== "live") setConfirmLive(true);
          else saveForm(status);
        }}>Save sending settings</button>
        {missing !== "" && <p class="ko-disabled-reason">{missing}</p>}
        {!props.canManage && <p class="ko-disabled-reason">You do not have the connections.manage capability.</p>}
        <p role="status" aria-live="polite">{message}</p>
      </>}
      {confirmLive && (
        <div class="ko-modal-backdrop" role="presentation">
          <section class="ko-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="platform-live-dialog-title">
            <h3 id="platform-live-dialog-title">Switch to Live?</h3>
            <p>Real conversions will be sent to {name} and counted in its reports. The approval lasts one year; you will be warned 30 days before it ends.</p>
            <div class="ko-button-row">
              <button class="ko-button ko-button--danger" type="button" disabled={saving} onClick={() => saveForm("live")}>Yes, go live</button>
              <button class="ko-button" type="button" onClick={() => setConfirmLive(false)}>Cancel</button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
