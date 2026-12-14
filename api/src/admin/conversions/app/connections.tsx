import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { ConversionsApiError, requestConversionsApi } from "./api-client";
import {
  ACTION_SOURCE_OPTIONS,
  adapterDefinition,
  adaptersForDirection,
  buildPostbackLink,
  CONNECTION_CONFIG_SECTIONS,
  connectionConfigForSave,
  generatePostbackToken,
  connectionAccessView,
  gmailCompanyMailbox,
  credentialTypesForAdapter,
  defaultConnectionConfig,
  isConfigFieldShown,
  META_DEFAULT_ACTION_SOURCE,
  metaActionSourceWarning,
  normalizeConnectionConfigField,
  presentConfigField,
  type ConfigField,
  type ConnectionAdapter,
  type ConnectionDirection,
} from "./connection-catalog";
import {
  CoreWireError,
  isRecord,
  itemId,
  unwrapConversionsUiContext,
  unwrapCorePage,
  unwrapCoreResult,
  type ConversionsUiContext,
} from "./product-state";
import { loadConnectionArchiveImpacts } from "./connection-archive-impact";
import { POSTBACK_MINIMUM_LINE } from "./flow-draft-helpers";
import { approvalNeedsRenewal, metaReleaseNotice, type MetaReleaseSummary } from "./meta-release-notice";
import { isPlatformSendingAdapter, PlatformSendingPanel } from "./platform-sending-panel";
import { connectionTestText } from "./connection-test-result";
import { ManagedEmailRecipientPanel } from "./managed-email-recipient-panel";
import { GmailLastFilePanel } from "./gmail-last-file-panel";
import { UploadsPanel } from "./uploads";
import { isTokenInLink } from "./connection-credential-default";
import { TestPostbackButton } from "./test-postback-button";
import { ShellFrame } from "./shell";

type Item = Record<string, unknown>;
type RouteMode = { readonly kind: "list" } | { readonly kind: "new" } | { readonly kind: "oauth_callback" } | { readonly kind: "detail"; readonly id: string };

const CONNECTIONS_PATH = "/api/admin/conversions/v1/connections";
const UI_CONTEXT_PATH = "/api/admin/conversions/ui-context";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const PROVIDER_CONNECTIONS_PATH = "/api/admin/conversions/provider-connections";
const META_STATUSES = ["disabled", "test_only", "live"] as const;
type MetaStatus = typeof META_STATUSES[number];
const META_STATUS_LABELS: Readonly<Record<MetaStatus, string>> = { disabled: "Off", test_only: "Testing", live: "Live" };
// One fixed return address for every sign-in: it must be registered, exactly,
// with the provider (Google Cloud console), so it cannot carry the connection id.
// The connection is remembered in this browser tab under the sign-in state.
const OAUTH_CALLBACK_PATH = "/admin/conversions/oauth/callback";
const OAUTH_STATE_STORAGE_PREFIX = "ko-conversions-oauth:";
// Provider sign-in (Connectors OAuth provider): Microsoft Excel, Google Data Manager and Gmail inbox.
// Google Sheets uses a service-account key instead.
const OAUTH_ADAPTERS = new Set<string>(["microsoft_excel", "google_data_manager", "gmail_inbox"]);
const GOOGLE_SIGN_IN_ADAPTERS = new Set<string>(["google_data_manager", "gmail_inbox"]);

function routeMode(): RouteMode {
  if (typeof window === "undefined") return { kind: "list" };
  const path = window.location.pathname;
  if (path === "/admin/conversions/connections/new") return { kind: "new" };
  if (path === OAUTH_CALLBACK_PATH) return { kind: "oauth_callback" };
  const prefix = "/admin/conversions/connections/";
  if (path.startsWith(prefix)) {
    const id = decodeURIComponent(path.slice(prefix.length));
    if (UUID.test(id)) return { kind: "detail", id };
  }
  return { kind: "list" };
}

function errorMessage(error: unknown): string {
  return error instanceof ConversionsApiError || error instanceof CoreWireError
    ? error.message
    : "The service could not complete this request. Try again.";
}

function scalar(item: Item, key: string): string {
  const value = item[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : "—";
}

function getPath(config: Item, path: string): unknown {
  let current: unknown = config;
  for (const segment of path.split(".")) {
    if (!isRecord(current)) return undefined;
    current = current[segment];
  }
  return current;
}

function pairKeys(path: string): readonly [string, string] {
  return path === "query_templates" || path === "header_templates"
    ? ["name", "value_template"]
    : ["source_field", "target_field"];
}

function ConfigFieldEditor(props: {
  field: ConfigField;
  config: Item;
  onChange: (path: string, value: unknown) => void;
}) {
  const value = getPath(props.config, props.field.path);
  const id = `connection-config-${props.field.path.replaceAll(".", "-")}`;
  if (props.field.kind === "pairs") {
    const [firstKey, secondKey] = pairKeys(props.field.path);
    const pairs = Array.isArray(value) ? value.filter(isRecord) : [];
    return (
      <fieldset class="ko-config-field ko-config-pairs">
        <legend>{props.field.label}</legend>
        <p>{props.field.help}</p>
        {pairs.map((pairValue, index) => (
          <div class="ko-pair-row" key={`${props.field.path}-${index}`}>
            <label>
              <span>{props.field.pairLabels?.[0] ?? "Source"}</span>
              <input
                value={String(pairValue[firstKey] ?? "")}
                onInput={(event) => {
                  const next = pairs.map((item, itemIndex) => itemIndex === index
                    ? { ...item, [firstKey]: event.currentTarget.value }
                    : item);
                  props.onChange(props.field.path, next);
                }}
              />
            </label>
            <label>
              <span>{props.field.pairLabels?.[1] ?? "Target"}</span>
              <input
                value={String(pairValue[secondKey] ?? "")}
                onInput={(event) => {
                  const next = pairs.map((item, itemIndex) => itemIndex === index
                    ? { ...item, [secondKey]: event.currentTarget.value }
                    : item);
                  props.onChange(props.field.path, next);
                }}
              />
            </label>
            <button
              class="ko-button ko-button--small"
              type="button"
              onClick={() => props.onChange(props.field.path, pairs.filter((_, itemIndex) => itemIndex !== index))}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          class="ko-button ko-button--small"
          type="button"
          onClick={() => props.onChange(props.field.path, [...pairs, { [firstKey]: "", [secondKey]: "" }])}
        >
          Add row
        </button>
      </fieldset>
    );
  }
  if (props.field.kind === "static") {
    return (
      <div class="ko-config-field">
        <span class="ko-static-label">{props.field.label}</span>
        <output id={id}>{typeof value === "boolean" ? (value ? "Yes" : "No") : String(value ?? "—")}</output>
        <small>{props.field.help}</small>
      </div>
    );
  }
  if (props.field.kind === "boolean") {
    return (
      <label class="ko-config-field ko-checkbox">
        <input
          id={id}
          type="checkbox"
          checked={value === true}
          onChange={(event) => props.onChange(props.field.path, event.currentTarget.checked)}
        />
        <span>{props.field.label}{" "}<small>{props.field.help}</small></span>
      </label>
    );
  }
  let display = "";
  if (props.field.kind === "csv" && Array.isArray(value)) display = value.join(", ");
  else if (value !== null && value !== undefined) display = String(value);
  const update = (raw: string) => {
    if (props.field.kind === "number") {
      props.onChange(props.field.path, raw === "" && props.field.nullable ? null : Number(raw));
      return;
    }
    if (props.field.kind === "csv") {
      const values = raw.split(",").map((item) => item.trim()).filter(Boolean);
      props.onChange(
        props.field.path,
        props.field.path.includes("statuses") ? values.map((item) => Number(item)) : values,
      );
      return;
    }
    if (props.field.kind === "select") {
      props.onChange(props.field.path, typeof value === "number" ? Number(raw) : raw);
      return;
    }
    props.onChange(props.field.path, raw === "" && props.field.nullable ? null : raw);
  };
  return (
    <label class="ko-config-field" for={id}>
      <span>{props.field.label}</span>
      {props.field.kind === "select" ? (
        <select id={id} value={display} onChange={(event) => update(event.currentTarget.value)}>
          {props.field.options?.map((option) => <option value={option.value}>{option.label}</option>)}
        </select>
      ) : props.field.kind === "textarea" ? (
        <textarea id={id} value={display} onInput={(event) => update(event.currentTarget.value)} rows={4} />
      ) : (
        <input
          id={id}
          type={props.field.kind === "number" ? "number" : props.field.kind === "url" ? "url" : "text"}
          value={display}
          min={props.field.minimum}
          max={props.field.maximum}
          required={props.field.required === true}
          onInput={(event) => update(event.currentTarget.value)}
          autocomplete="off"
        />
      )}
      <small>{props.field.help}</small>
    </label>
  );
}

function ConfigEditor(props: {
  adapter: ConnectionAdapter;
  config: Item;
  onChange: (config: Item) => void;
}) {
  return (
    <div class="ko-config-editor">
      {CONNECTION_CONFIG_SECTIONS[props.adapter].map((section) => (
        <section class="ko-config-section" aria-labelledby={`config-${props.adapter}-${section.title.replaceAll(" ", "-")}`}>
          <h3 id={`config-${props.adapter}-${section.title.replaceAll(" ", "-")}`}>{section.title}</h3>
          <p>{section.description}</p>
          <div class="ko-config-grid">
            {section.fields
              .filter((field) => isConfigFieldShown(props.adapter, field, props.config))
              .map((field) => (
              <ConfigFieldEditor
                key={field.path}
                field={presentConfigField(props.adapter, field, props.config)}
                config={props.config}
                onChange={(path, value) => props.onChange(
                  normalizeConnectionConfigField(props.config, path, value),
                )}
              />
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function ConnectionsList(props: { bootstrapActive: boolean }) {
  const [items, setItems] = useState<ReadonlyArray<Item>>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState("");
  const load = useCallback(async () => {
    setState("loading");
    try {
      const payload = await requestConversionsApi<unknown>("connections.list", CONNECTIONS_PATH);
      setItems(unwrapCorePage(payload).items);
      setState("ready");
      setMessage("");
    } catch (error) {
      setState("error");
      setMessage(errorMessage(error));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const visible = items.filter((item) => JSON.stringify(item).toLowerCase().includes(filter.toLowerCase()));
  return (
    <ShellFrame section="connections" bootstrapActive={props.bootstrapActive}>
      <div class="ko-product-toolbar">
        <label class="ko-filter"><span>Filter connections</span><input type="search" value={filter} onInput={(event) => setFilter(event.currentTarget.value)} /></label>
        <div class="ko-button-row">
          <button class="ko-button" type="button" onClick={() => void load()}>Refresh</button>
          <a class="ko-button ko-button--primary" href="/admin/conversions/connections/new">New connection</a>
        </div>
      </div>
      {state === "loading" && <div class="ko-loading" role="status" aria-busy="true"><span class="ko-spinner" />Loading connections…</div>}
      {state === "error" && <div class="ko-conversions-state ko-conversions-state--error" role="alert"><h3>Unable to load</h3><p>{message}</p><button class="ko-button" type="button" onClick={() => void load()}>Try again</button></div>}
      {state === "ready" && visible.length === 0 && <div class="ko-conversions-state" role="status"><h3>No matching connections</h3><p>Create a source or destination Connection to define reusable transport and authentication.</p></div>}
      {state === "ready" && visible.length > 0 && (
        <div class="ko-resource-list">
          <table class="ko-resource-table">
            <thead><tr><th>Name</th><th>Direction</th><th>Adapter</th><th>State</th><th>Last test</th></tr></thead>
            <tbody>{visible.map((item) => {
              const id = itemId(item);
              const adapter = adapterDefinition(scalar(item, "adapter_type"));
              return <tr key={id ?? JSON.stringify(item)}>
                <th>{id === null ? scalar(item, "name") : <a href={`/admin/conversions/connections/${encodeURIComponent(id)}`}>{scalar(item, "name")}</a>}</th>
                <td>{scalar(item, "direction")}</td>
                <td>{adapter?.label ?? scalar(item, "adapter_type")}</td>
                <td>{scalar(item, "status")}</td>
                <td>{scalar(item, "last_test_status")}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      )}
    </ShellFrame>
  );
}

interface EditorModel {
  readonly name: string;
  readonly description: string;
  readonly direction: ConnectionDirection;
  readonly adapter: ConnectionAdapter;
  readonly accountId: string;
  readonly currency: string;
  readonly config: Item;
  readonly rowVersion: number;
}

function blankEditor(context: ConversionsUiContext): EditorModel {
  const account = context.accountScope[0];
  return {
    name: "",
    description: "",
    direction: "source",
    adapter: "generic_api",
    accountId: account?.accountId ?? "",
    currency: account?.currency ?? context.reportingCurrency,
    config: defaultConnectionConfig("generic_api", context.timeZone),
    rowVersion: 0,
  };
}

function editorFromItem(item: Item): EditorModel {
  const adapter = scalar(item, "adapter_type") as ConnectionAdapter;
  const direction = scalar(item, "direction") as ConnectionDirection;
  const config = item.config;
  if (!adapterDefinition(adapter) || !isRecord(config)
      || (direction !== "source" && direction !== "destination")
      || typeof item.row_version !== "number") {
    throw new CoreWireError("invalid_response", "The service returned an invalid Connection.");
  }
  return {
    name: scalar(item, "name") === "—" ? "" : scalar(item, "name"),
    description: scalar(item, "description") === "—" ? "" : scalar(item, "description"),
    direction,
    adapter,
    accountId: scalar(item, "account_id"),
    currency: scalar(item, "currency"),
    config,
    rowVersion: item.row_version,
  };
}

function CredentialPanel(props: {
  id: string;
  adapter: ConnectionAdapter;
  credentialPresent: boolean;
  credentialVersion: number | null;
  /** The saved settings: a Gmail inbox with a company mailbox needs no sign-in. */
  savedConfig: Item | null;
  canManageCredentials: boolean;
  linkToken: boolean;
  onSaved: () => void;
}) {
  const types = credentialTypesForAdapter(props.adapter);
  const initialType = props.linkToken && types.includes("bearer_token") ? "bearer_token" : types[0] ?? "";
  const [type, setType] = useState(initialType);
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [headerName, setHeaderName] = useState("");
  const [generated, setGenerated] = useState(false);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setType(initialType);
    setFirst("");
    setSecond("");
    setHeaderName("");
    setGenerated(false);
  }, [props.adapter, props.linkToken]);
  async function save(event: Event) {
    event.preventDefault();
    if (!props.canManageCredentials) return;
    setSaving(true);
    try {
      let credentialFields: Item;
      if (type === "basic") credentialFields = { credential_type: type, username: first, password: second };
      else if (type === "hmac") credentialFields = { credential_type: type, secret: first };
      else if (type === "service_account") credentialFields = { credential_type: type, client_email: first, private_key: second };
      else if (type === "api_key" && headerName.trim() !== "") credentialFields = { credential_type: type, token: first, header_name: headerName.trim() };
      else credentialFields = { credential_type: type, token: first };
      await requestConversionsApi(`connection.credentials:${props.id}`, `${CONNECTIONS_PATH}/${props.id}/credentials`, {
        method: "POST",
        body: {
          credential_schema_version: 1,
          credential_fields: credentialFields,
          replace_reason: props.credentialPresent ? "operator_replacement" : "initial_setup",
        },
      });
      setFirst("");
      setSecond("");
      setGenerated(false);
      setMessage("Credential saved. Its value was discarded from this screen.");
      props.onSaved();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }
  async function oauth() {
    if (!props.canManageCredentials) return;
    setSaving(true);
    try {
      const redirectUri = `${window.location.origin}${OAUTH_CALLBACK_PATH}`;
      const payload = await requestConversionsApi<unknown>(
        `connection.oauth:${props.id}`,
        `${CONNECTIONS_PATH}/${props.id}/oauth/start`,
        { method: "POST", body: { redirect_uri: redirectUri } },
      );
      const result = unwrapCoreResult(payload);
      if (!isRecord(result) || typeof result.authorization_url !== "string" || typeof result.state_id !== "string") {
        throw new CoreWireError("invalid_response", "The service returned an invalid OAuth start.");
      }
      try {
        window.sessionStorage.setItem(`${OAUTH_STATE_STORAGE_PREFIX}${result.state_id}`,
          JSON.stringify({ connection_id: props.id, redirect_uri: redirectUri }));
      } catch {
        throw new CoreWireError("invalid_response", "This browser blocks the storage needed to finish signing in. Allow site data and try again.");
      }
      window.location.assign(result.authorization_url);
    } catch (error) {
      setMessage(errorMessage(error));
      setSaving(false);
    }
  }
  const oauthAdapter = OAUTH_ADAPTERS.has(props.adapter);
  const googleSignIn = GOOGLE_SIGN_IN_ADAPTERS.has(props.adapter);
  const signInLabel = googleSignIn ? "Sign in with Google" : "Connect with provider";
  const access = connectionAccessView(props.adapter, props.savedConfig, props.credentialPresent);
  if (access.companyMailboxLine !== "") return (
    <section class="ko-config-section" aria-labelledby="connection-credentials-heading">
      <h3 id="connection-credentials-heading">Authentication</h3>
      <p>{access.companyMailboxLine}</p>
      {access.unusedSignInLine !== "" && <p>{access.unusedSignInLine}</p>}
    </section>
  );
  return (
    <section class="ko-config-section" aria-labelledby="connection-credentials-heading">
      <h3 id="connection-credentials-heading">Authentication</h3>
      <p>
        {props.credentialPresent
          ? `A write-only credential is present (version ${props.credentialVersion ?? "unknown"}). Its value can never be viewed or copied.`
          : "No credential is stored. Saving one is separate from the non-secret Connection configuration."}
      </p>
      {!props.canManageCredentials && <p>You do not have the connections.credentials capability.</p>}
      {oauthAdapter && access.showSignIn && <button class="ko-button" type="button" disabled={saving || !props.canManageCredentials} onClick={() => void oauth()}>{props.credentialPresent && googleSignIn ? "Sign in with Google again" : signInLabel}</button>}
      {props.adapter === "google_data_manager" && <p>Signing in lets us send conversions to Google for this account. The key is saved encrypted and can never be viewed.</p>}
      {props.adapter === "gmail_inbox" && <p>The mailbox owner signs in once. KODigital can read mail, never send or delete.</p>}
      {types.length > 0 && (
        <form class="ko-credential-form" onSubmit={save}>
          <label>Credential type<select disabled={!props.canManageCredentials} value={type} onChange={(event) => setType(event.currentTarget.value)}>{types.map((value) => <option value={value}>{value.replaceAll("_", " ")}</option>)}</select></label>
          <label>
            {type === "basic" ? "Username" : type === "service_account" ? "Service-account email" : type === "hmac" ? "HMAC secret" : "Token"}
            <input disabled={!props.canManageCredentials} type={type === "basic" || type === "service_account" || generated ? "text" : "password"} value={first} onInput={(event) => { setFirst(event.currentTarget.value); setGenerated(false); }} autocomplete="off" required />
          </label>
          {props.linkToken && type === "bearer_token" && <>
            <button class="ko-button ko-button--small" type="button" disabled={!props.canManageCredentials} onClick={() => { setFirst(generatePostbackToken()); setGenerated(true); }}>Generate</button>
            {generated && <p class="ko-disabled-reason">Copy this token now and give it to the partner. It will not be shown again after you save it.</p>}
          </>}
          {(type === "basic" || type === "service_account") && <label>{type === "basic" ? "Password" : "Private key"}<textarea disabled={!props.canManageCredentials} value={second} onInput={(event) => setSecond(event.currentTarget.value)} required rows={4} autocomplete="off" />{type === "basic" && props.adapter === "inbound_webhook" && <small>At least 32 characters.</small>}</label>}
          {type === "api_key" && <label>Header name<input disabled={!props.canManageCredentials} type="text" value={headerName} maxLength={64} pattern="[A-Za-z][A-Za-z0-9-]*" placeholder="x-api-key" onInput={(event) => setHeaderName(event.currentTarget.value)} autocomplete="off" /><small>The header the key is sent in. Leave empty for x-api-key.</small></label>}
          <button class="ko-button" type="submit" disabled={saving || !props.canManageCredentials || first.length < 1 || ((type === "basic" || type === "service_account") && second.length < 1)}>Save credentials</button>
        </form>
      )}
      {types.length === 0 && !oauthAdapter && <p>No per-Connection credential is required for this adapter.</p>}
      <p role="status" aria-live="polite">{message}</p>
    </section>
  );
}

function PostbackLinkPanel(props: { origin: string | null; publicId: string; tokenParameter: string }) {
  const [token, setToken] = useState("");
  const [fields, setFields] = useState<ReadonlyArray<{ name: string; value: string }>>([{ name: "click_id", value: "test-123" }]);
  const ready = props.origin !== null && token.trim() !== "";
  return (
    <section class="ko-generated-endpoint" aria-labelledby="postback-link-heading">
      <h3 id="postback-link-heading">Partner link</h3>
      {props.origin === null ? <p>The link address is not set up yet, so the full link cannot be shown.</p> : <>
        <code>{props.origin}/v1/in/{props.publicId}?{props.tokenParameter}=…</code>
        <p>Give this link to the partner, with the saved token in place of “…”. The partner adds the conversion details to the end of the link, for example <code>&amp;click_id=123</code>.</p>
      </>}
      <p>{POSTBACK_MINIMUM_LINE}</p>
      <h4>Try the link</h4>
      <p>Type or paste the token here to build a test link. It stays in this browser tab only: it is not saved and not sent to our service.</p>
      <div class="ko-config-grid">
        <label class="ko-config-field"><span>Token</span><input type="password" value={token} onInput={(event) => setToken(event.currentTarget.value)} autocomplete="off" /><small>The token you saved in Authentication.</small></label>
      </div>
      <fieldset class="ko-config-field ko-config-pairs">
        <legend>Example details</legend>
        {fields.map((field, index) => (
          <div class="ko-pair-row" key={`postback-field-${index}`}>
            <label><span>Field name</span><input value={field.name} onInput={(event) => {
              const name = event.currentTarget.value;
              setFields(fields.map((item, itemIndex) => itemIndex === index ? { ...item, name } : item));
            }} /></label>
            <label><span>Value</span><input value={field.value} onInput={(event) => {
              const value = event.currentTarget.value;
              setFields(fields.map((item, itemIndex) => itemIndex === index ? { ...item, value } : item));
            }} /></label>
            <button class="ko-button ko-button--small" type="button" onClick={() => setFields(fields.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
          </div>
        ))}
        <button class="ko-button ko-button--small" type="button" onClick={() => setFields([...fields, { name: "", value: "" }])}>Add row</button>
      </fieldset>
      <button class="ko-button" type="button" disabled={!ready} onClick={() => {
        if (props.origin === null || token.trim() === "") return;
        window.open(buildPostbackLink({
          origin: props.origin,
          publicId: props.publicId,
          tokenParameter: props.tokenParameter,
          token: token.trim(),
          fields,
        }), "_blank", "noopener");
      }}>Open test link</button>
      <TestPostbackButton url={ready && props.origin !== null ? buildPostbackLink({
        origin: props.origin, publicId: props.publicId, tokenParameter: props.tokenParameter, token: token.trim(), fields,
      }) : null} />
      <p class="ko-disabled-reason">Save the flow draft first; the test creates the preview sample.</p>
    </section>
  );
}

interface MetaProviderView {
  readonly configured: boolean;
  readonly status: MetaStatus;
  readonly datasetId: string | null;
  readonly actionSource: string | null;
  readonly testEventCode: string | null;
  readonly headRowVersion: number | null;
  readonly release: MetaReleaseSummary | null;
}

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function parseMetaProviderView(payload: unknown, connectionId: string): MetaProviderView {
  const release = isRecord(payload) ? payload.release : undefined;
  if (!isRecord(payload) || payload.schema_version !== "cms_meta_provider_config_view.v1"
      || payload.connection_id !== connectionId || typeof payload.configured !== "boolean"
      || !META_STATUSES.includes(payload.status as MetaStatus)
      || !nullableString(payload.dataset_id) || !nullableString(payload.action_source)
      || !nullableString(payload.test_event_code)
      || !(payload.head_row_version === null || typeof payload.head_row_version === "number")
      || !(release === null || (isRecord(release) && typeof release.expires_at === "number"
        && typeof release.ended === "boolean"))) {
    throw new CoreWireError("invalid_response", "The service returned invalid sending settings.");
  }
  return {
    configured: payload.configured,
    status: payload.status as MetaStatus,
    datasetId: payload.dataset_id,
    actionSource: payload.action_source,
    testEventCode: payload.test_event_code,
    headRowVersion: payload.head_row_version as number | null,
    release: isRecord(release) ? { expiresAt: release.expires_at as number, ended: release.ended as boolean } : null,
  };
}

// Plain-English result of the logged live key check (engine result codes).
const KEY_CHECK_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  meta_token_valid: "The saved key works and can read this dataset.",
  meta_token_rejected: "Facebook refused the saved key. Save a new access token in Authentication.",
  meta_permission_denied: "The saved key cannot use this dataset. Give it access in Facebook, or save another key.",
  meta_dataset_not_found: "Facebook cannot find this dataset ID. Check the dataset ID.",
  meta_rate_limited: "Facebook asked us to slow down. Try again in a few minutes.",
  meta_unreachable: "Facebook could not be reached. Try again.",
  meta_response_invalid: "Facebook gave an unexpected answer. Try again.",
  connection_credential_invalid: "The saved key could not be read. Save the access token again.",
  connection_credential_missing: "No key is saved. Save the access token in Authentication.",
  provider_configuration_disabled: "Sending is Off. Choose Testing or Live and save first.",
  provider_configuration_changed: "The sending settings changed. Refresh and try again.",
  provider_configuration_mismatch: "The sending settings do not match this connection. Save them again.",
  provider_credential_alias_inactive: "The saved key is switched off.",
});

function MetaLivePanel(props: { id: string; config: Item; credentialPresent: boolean; canManage: boolean; canCheckKey: boolean }) {
  const path = `${PROVIDER_CONNECTIONS_PATH}/${props.id}/meta`;
  const [view, setView] = useState<MetaProviderView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [status, setStatus] = useState<MetaStatus>("disabled");
  const [datasetId, setDatasetId] = useState("");
  const [actionSource, setActionSource] = useState(META_DEFAULT_ACTION_SOURCE);
  const [testCode, setTestCode] = useState("");
  const [confirmLive, setConfirmLive] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [keyCheck, setKeyCheck] = useState<{ passed: boolean; text: string } | null>(null);
  const show = (next: MetaProviderView) => {
    setView(next);
    setStatus(next.status);
    setDatasetId(next.datasetId ?? (typeof props.config.dataset_id === "string" ? props.config.dataset_id : ""));
    setActionSource(next.actionSource ?? META_DEFAULT_ACTION_SOURCE);
    setTestCode(next.testEventCode ?? (typeof props.config.test_event_code === "string" ? props.config.test_event_code : ""));
  };
  const load = useCallback(async () => {
    setState("loading");
    try {
      show(parseMetaProviderView(await requestConversionsApi<unknown>(`meta.settings.read:${props.id}`, path), props.id));
      setState("ready");
      setMessage("");
    } catch (error) {
      setState("error");
      setMessage(error instanceof ConversionsApiError && (error.status === 404 || error.status === 503)
        ? "Sending settings are not available right now."
        : errorMessage(error));
    }
  }, [props.id]);
  useEffect(() => { void load(); }, [load]);
  async function save() {
    if (view === null || !props.canManage) return;
    setConfirmLive(false);
    setSaving(true);
    setMessage("Saving…");
    try {
      const payload = await requestConversionsApi<unknown>(`meta.settings.write:${props.id}:${view.headRowVersion ?? "new"}`, path, {
        method: "PUT",
        body: {
          schema_version: "cms_meta_provider_config.v1",
          status,
          dataset_id: datasetId.trim() === "" ? null : datasetId.trim(),
          action_source: actionSource,
          test_event_code: status === "test_only" ? testCode.trim() : null,
          expected_head_row_version: view.configured ? view.headRowVersion : null,
        },
      });
      show(parseMetaProviderView(payload, props.id));
      setMessage("Sending settings saved.");
    } catch (error) {
      setMessage(errorMessage(error));
      if (error instanceof ConversionsApiError && error.code === "resource_changed") void load();
    } finally {
      setSaving(false);
    }
  }
  // Logged live key check: reads the dataset from Facebook with the saved key
  // (nothing is sent). Owners and administrators only; each press is audited.
  async function checkKey() {
    if (!props.canCheckKey) return;
    setSaving(true);
    setKeyCheck(null);
    try {
      const payload = await requestConversionsApi<unknown>(`meta.key.check:${props.id}`, `${CONNECTIONS_PATH}/${props.id}/test`, {
        method: "POST",
        body: { test_kind: "live_token_check", sample_limit: 1, expected_side_effect_mode: "non_destructive" },
      });
      const result = unwrapCoreResult(payload);
      if (!isRecord(result) || (result.status !== "passed" && result.status !== "failed") || typeof result.code !== "string") {
        throw new CoreWireError("invalid_response", "The service returned an invalid check result.");
      }
      setKeyCheck({
        passed: result.status === "passed",
        text: KEY_CHECK_MESSAGES[result.code] ?? (result.status === "passed" ? "The key works." : "The key check did not pass."),
      });
    } catch (error) {
      setKeyCheck({ passed: false, text: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  }
  const notice = view === null ? null : metaReleaseNotice(view.status, view.release);
  const renew = view !== null && approvalNeedsRenewal(view.status, view.release);
  const actionSourceWarning = metaActionSourceWarning(actionSource);
  const missing = actionSourceWarning !== null
    ? "Choose Other for Where the conversion happened."
    : status !== "disabled" && datasetId.trim() === ""
      ? "Enter the dataset ID."
      : status === "test_only" && testCode.trim() === "" ? "Enter the test code." : "";
  return (
    <section class="ko-config-section" aria-labelledby="meta-live-heading">
      <h3 id="meta-live-heading">Sending to the ad platform</h3>
      <p>Off sends nothing. Testing sends events marked as tests, which the ad platform does not count. Live sends real events.</p>
      {state === "loading" && <div class="ko-loading" role="status" aria-busy="true"><span class="ko-spinner" />Loading sending settings…</div>}
      {state === "error" && <p class="ko-inline-error" role="alert">{message} <button class="ko-button ko-button--small" type="button" onClick={() => void load()}>Try again</button></p>}
      {state === "ready" && view !== null && <>
        <dl class="ko-test-result">
          <dt>Now</dt><dd>{notice?.until ?? META_STATUS_LABELS[view.status]}</dd>
        </dl>
        {notice?.warning != null && <div class="ko-conversions-state ko-conversions-state--warning" role="alert"><p>{notice.warning}</p>
          {renew && view.status === status && <button class="ko-button ko-button--small" type="button" disabled={saving || !props.canManage || missing !== ""} onClick={() => void save()}>Renew</button>}
        </div>}
        <div class="ko-config-grid">
          <label class="ko-config-field"><span>Sending</span><select value={status} disabled={!props.canManage} onChange={(event) => setStatus(event.currentTarget.value as MetaStatus)}>
            <option value="disabled">Off</option>
            <option value="test_only">Testing</option>
            <option value="live" disabled={!props.credentialPresent}>Live</option>
          </select><small>{props.credentialPresent ? "Live is a separate, confirmed step." : "Live becomes available after the access token is saved in Authentication."}</small></label>
          <label class="ko-config-field"><span>Dataset ID</span><input value={datasetId} disabled={!props.canManage} onInput={(event) => setDatasetId(event.currentTarget.value)} autocomplete="off" /><small>The dataset that receives the events.</small></label>
          <label class="ko-config-field"><span>Where the conversion happened</span><select value={actionSource} disabled={!props.canManage} onChange={(event) => setActionSource(event.currentTarget.value)}>{actionSource === "website" && <option value="website" disabled>Website (not accepted)</option>}{ACTION_SOURCE_OPTIONS.map((option) => <option value={option.value}>{option.label}</option>)}</select><small>Told to Facebook with each event. Every Flow that sends to this connection uses this setting.</small></label>
          {status === "test_only" && <label class="ko-config-field"><span>Test code</span><input value={testCode} disabled={!props.canManage} onInput={(event) => setTestCode(event.currentTarget.value)} autocomplete="off" /><small>From the ad platform's test events screen.</small></label>}
        </div>
        {actionSourceWarning !== null && <div class="ko-conversions-state ko-conversions-state--warning" role="alert"><p>{actionSourceWarning}</p></div>}
        <button class="ko-button ko-button--primary" type="button" disabled={saving || !props.canManage || missing !== "" || (status === "live" && !props.credentialPresent)} onClick={() => {
          if (status === "live" && view.status !== "live") setConfirmLive(true);
          else void save();
        }}>Save sending settings</button>
        {missing !== "" && <p class="ko-disabled-reason">{missing}</p>}
        {!props.canManage && <p class="ko-disabled-reason">You do not have the connections.manage capability.</p>}
        <p role="status" aria-live="polite">{message}</p>
        {view.status !== "disabled" && props.credentialPresent && <div class="ko-config-field">
          <button class="ko-button" type="button" disabled={saving || !props.canCheckKey} onClick={() => void checkKey()}>Check the live key</button>
          <small>{props.canCheckKey
            ? "Asks Facebook, with the saved key, to read this dataset. Nothing is sent. The check is recorded in the activity log."
            : "Only the account owner or an administrator can check the live key."}</small>
          {keyCheck !== null && <p class={keyCheck.passed ? "ko-conversions-state" : "ko-inline-error"} role="status">{keyCheck.text}</p>}
        </div>}
      </>}
      {confirmLive && (
        <div class="ko-modal-backdrop" role="presentation">
          <section class="ko-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="meta-live-dialog-title">
            <h3 id="meta-live-dialog-title">Switch to Live?</h3>
            <p>Real events will be sent to the ad platform and counted in its reports. Test events stop.</p>
            <div class="ko-button-row">
              <button class="ko-button ko-button--danger" type="button" disabled={saving} onClick={() => void save()}>Yes, go live</button>
              <button class="ko-button" type="button" onClick={() => setConfirmLive(false)}>Cancel</button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

function ConnectionEditor(props: { bootstrapActive: boolean; mode: Extract<RouteMode, { kind: "new" | "detail" }> }) {
  const [context, setContext] = useState<ConversionsUiContext | null>(null);
  const [model, setModel] = useState<EditorModel | null>(null);
  const [resource, setResource] = useState<Item | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<Item | null>(null);
  const [impacts, setImpacts] = useState<ReadonlyArray<Item> | null>(null);
  // Read only from the detail response; a save answer may leave it out.
  const [lastPull, setLastPull] = useState<unknown>(null);
  const id = props.mode.kind === "detail" ? props.mode.id : null;
  // Each read of the latest-file panel is numbered; only the newest answer is shown.
  const lastPullRead = useRef(0);
  const load = useCallback(async () => {
    setState("loading");
    try {
      const contextPayload = await requestConversionsApi<unknown>("ui.context", UI_CONTEXT_PATH);
      const nextContext = unwrapConversionsUiContext(contextPayload);
      setContext(nextContext);
      if (id === null) {
        setModel(blankEditor(nextContext));
        setResource(null);
      } else {
        const read = ++lastPullRead.current;
        const payload = await requestConversionsApi<unknown>(`connection.read:${id}`, `${CONNECTIONS_PATH}/${id}`);
        const result = unwrapCoreResult(payload);
        if (!isRecord(result)) throw new CoreWireError("invalid_response", "The service returned an invalid Connection.");
        setResource(result);
        if (read === lastPullRead.current) setLastPull(result.last_pull ?? null);
        setModel(editorFromItem(result));
      }
      setState("ready");
      setMessage("");
    } catch (error) {
      setState("error");
      setMessage(errorMessage(error));
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  // The latest-file panel, read again after a save (a save answer may leave last_pull out).
  async function reloadLastPull() {
    if (id === null) return;
    const read = ++lastPullRead.current;
    try {
      const result = unwrapCoreResult(await requestConversionsApi<unknown>(`connection.read:${id}`, `${CONNECTIONS_PATH}/${id}`));
      // An older read that answers late is ignored.
      if (read === lastPullRead.current && isRecord(result)) setLastPull(result.last_pull ?? null);
    } catch {
      // Keep the panel as it was; the next page load reads it again.
    }
  }
  const definition = model === null ? undefined : adapterDefinition(model.adapter);
  const adapters = useMemo(() => model === null ? [] : adaptersForDirection(model.direction), [model?.direction]);
  const canManage = context?.capabilities.includes("connections.manage") === true;
  const canManageCredentials = context?.capabilities.includes("connections.credentials") === true;
  const savedConfig = resource !== null && isRecord(resource.config) ? resource.config : null;
  const savedAuth = savedConfig !== null && isRecord(savedConfig.auth) ? savedConfig.auth : null;
  const savedLinkToken = savedAuth?.mode === "query_token";
  const savedTokenParameter = typeof savedAuth?.authorization_header === "string" ? savedAuth.authorization_header : "token";

  function changeDirection(direction: ConnectionDirection) {
    if (model === null || context === null) return;
    const adapter = adaptersForDirection(direction)[0]!.value;
    setModel({ ...model, direction, adapter, config: defaultConnectionConfig(adapter, context.timeZone) });
  }
  function changeAdapter(adapter: ConnectionAdapter) {
    if (model === null || context === null) return;
    setModel({ ...model, adapter, config: defaultConnectionConfig(adapter, context.timeZone) });
  }
  async function save(event: Event) {
    event.preventDefault();
    if (model === null) return;
    setSaving(true);
    setMessage("Saving…");
    try {
      const body = {
        ...(id === null ? {} : { row_version: model.rowVersion }),
        name: model.name.trim(),
        ...(model.description.trim() === "" ? {} : { description: model.description.trim() }),
        direction: model.direction,
        adapter_type: model.adapter,
        config_schema_version: 1,
        config: connectionConfigForSave(model.adapter, model.config),
        ...(id === null ? { account_id: model.accountId, currency: model.currency } : {}),
      };
      const payload = await requestConversionsApi<unknown>(
        id === null ? `connection.create:${model.name}` : `connection.update:${id}`,
        id === null ? CONNECTIONS_PATH : `${CONNECTIONS_PATH}/${id}`,
        { method: id === null ? "POST" : "PATCH", body },
      );
      const result = unwrapCoreResult(payload);
      if (!isRecord(result) || typeof result.connection_id !== "string") throw new CoreWireError("invalid_response", "The service returned an invalid Connection.");
      if (id === null) {
        window.location.assign(`/admin/conversions/connections/${encodeURIComponent(result.connection_id)}`);
        return;
      }
      setResource(result);
      setModel(editorFromItem(result));
      setMessage("Connection saved.");
      if (model.adapter === "gmail_inbox") void reloadLastPull();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }
  async function testConnection() {
    if (id === null) return;
    setSaving(true);
    setMessage("Running a side-effect-free test…");
    try {
      const payload = await requestConversionsApi<unknown>(`connection.test:${id}`, `${CONNECTIONS_PATH}/${id}/test`, {
        method: "POST",
        body: { test_kind: "connectivity_probe", sample_limit: 10, expected_side_effect_mode: "none" },
      });
      const result = unwrapCoreResult(payload);
      if (!isRecord(result)) throw new CoreWireError("invalid_response", "The service returned an invalid test result.");
      setTestResult(result);
      setMessage("Side-effect-free test completed.");
      await load();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }
  async function prepareArchive() {
    if (id === null) return;
    setSaving(true);
    try {
      setImpacts(await loadConnectionArchiveImpacts(id));
      setMessage("");
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }
  async function archive() {
    if (id === null || model === null) return;
    setSaving(true);
    try {
      await requestConversionsApi(`connection.archive:${id}`, `${CONNECTIONS_PATH}/${id}/archive`, {
        method: "POST",
        body: { row_version: model.rowVersion, reason: "operator_archive" },
      });
      window.location.assign("/admin/conversions/connections");
    } catch (error) {
      setMessage(errorMessage(error));
      setImpacts(null);
      setSaving(false);
    }
  }

  return (
    <ShellFrame section="connections" bootstrapActive={props.bootstrapActive}>
      <div class="ko-detail-header">
        <a href="/admin/conversions/connections">← All connections</a>
        <h3>{id === null ? "New connection" : model?.name ?? "Connection"}</h3>
        {definition && <p>{definition.purpose}</p>}
      </div>
      {state === "loading" && <div class="ko-loading" role="status" aria-busy="true"><span class="ko-spinner" />Loading Connection editor…</div>}
      {state === "error" && <div class="ko-conversions-state ko-conversions-state--error" role="alert"><h3>Unable to load</h3><p>{message}</p><button class="ko-button" type="button" onClick={() => void load()}>Try again</button></div>}
      {state === "ready" && model !== null && context !== null && (
        <>
          <form class="ko-connection-editor" onSubmit={save}>
            <section class="ko-config-section" aria-labelledby="connection-basics-heading">
              <h3 id="connection-basics-heading">Connection basics</h3>
              <p>A Connection defines reusable transport and authentication only. Mapping, identity, rules, schedules that change business meaning, and outputs belong to a Flow.</p>
              <div class="ko-config-grid">
                <label class="ko-config-field"><span>Name</span><input required maxLength={256} value={model.name} onInput={(event) => setModel({ ...model, name: event.currentTarget.value })} /><small>A clear operator-facing name.</small></label>
                <label class="ko-config-field"><span>Description</span><textarea rows={3} maxLength={2_048} value={model.description} onInput={(event) => setModel({ ...model, description: event.currentTarget.value })} /><small>Optional purpose or ownership note.</small></label>
                <label class="ko-config-field"><span>Direction</span><select value={model.direction} disabled={id !== null} onChange={(event) => changeDirection(event.currentTarget.value as ConnectionDirection)}><option value="source">Source: bring data into KODigital</option><option value="destination">Destination: send eligible events out</option></select><small>Direction cannot be changed after creation.</small></label>
                <label class="ko-config-field"><span>Adapter</span><select value={model.adapter} disabled={id !== null} onChange={(event) => changeAdapter(event.currentTarget.value as ConnectionAdapter)}>{adapters.map((adapter) => <option value={adapter.value}>{adapter.label}</option>)}</select><small>{definition?.purpose}</small></label>
                <label class="ko-config-field"><span>KODigital account</span><select value={model.accountId} disabled={id !== null} onChange={(event) => {
                  const account = context.accountScope.find((candidate) => candidate.accountId === event.currentTarget.value);
                  setModel({ ...model, accountId: event.currentTarget.value, currency: account?.currency ?? context.reportingCurrency });
                }}>{context.accountScope.map((account) => <option value={account.accountId}>{account.accountId} · {account.currency}</option>)}</select><small>This is selected from your permanent CMS authority; it is not a Facebook or provider account.</small></label>
                <div class="ko-config-field"><span class="ko-static-label">Reporting currency</span><output>{model.currency}</output><small>Inherited from the selected authorized KODigital account.</small></div>
              </div>
              {context.accountScope.length === 0 && <p class="ko-inline-error" role="alert">No authorized KODigital account is available. Creation is blocked.</p>}
            </section>
            {id !== null && model.adapter === "managed_email" && <ManagedEmailRecipientPanel publicId={scalar(resource ?? {}, "public_id")} />}
            {id !== null && model.adapter === "inbound_webhook" && savedLinkToken && <PostbackLinkPanel origin={context.postbackOrigin ?? null} publicId={scalar(resource ?? {}, "public_id")} tokenParameter={savedTokenParameter} />}
            {id !== null && model.adapter === "inbound_webhook" && !savedLinkToken && <section class="ko-generated-endpoint"><h3>Generated webhook path</h3><code>/v1/in/{scalar(resource ?? {}, "public_id")}</code><p>Share the full approved public hostname and the separately generated credential only after ingress activation is explicitly authorized.</p></section>}
            <ConfigEditor adapter={model.adapter} config={model.config} onChange={(config) => setModel({ ...model, config })} />
            <div class="ko-sticky-actions">
              <button class="ko-button ko-button--primary" type="submit" disabled={saving || !canManage || model.name.trim() === "" || model.accountId === ""}>{saving ? "Saving…" : id === null ? "Save draft" : "Save changes"}</button>
              {!canManage && <span>You do not have the connections.manage capability.</span>}
              <span role="status" aria-live="polite">{message}</span>
            </div>
          </form>
          {id !== null && resource !== null && (
            <>
              <CredentialPanel
                id={id}
                adapter={model.adapter}
                credentialPresent={resource.credential_present === true}
                credentialVersion={typeof resource.credential_version === "number" ? resource.credential_version : null}
                savedConfig={savedConfig}
                canManageCredentials={canManageCredentials}
                linkToken={model.adapter === "inbound_webhook" && isTokenInLink(model.config)}
                onSaved={() => void load()}
              />
              {model.adapter === "meta" && model.direction === "destination" && (
                <MetaLivePanel
                  id={id}
                  config={model.config}
                  credentialPresent={resource.credential_present === true}
                  canManage={canManage}
                  canCheckKey={canManage && (context.role === "accountable_owner" || context.role === "administrator")}
                />
              )}
              {isPlatformSendingAdapter(model.adapter) && model.direction === "destination" && (
                <PlatformSendingPanel
                  id={id}
                  adapter={model.adapter}
                  credentialPresent={resource.credential_present === true}
                  canManage={canManage}
                />
              )}
              {model.adapter === "gmail_inbox" && <GmailLastFilePanel lastPull={lastPull} companyMailbox={gmailCompanyMailbox(model.adapter, savedConfig) !== null} />}
              {model.adapter === "manual_upload" && <UploadsPanel connectionId={id} canManage={context?.capabilities.includes("flows.manage") === true} allowedFormats={Array.isArray(savedConfig?.allowed_formats) ? savedConfig?.allowed_formats as string[] : undefined} />}
              <section class="ko-config-section" aria-labelledby="connection-test-heading">
                <h3 id="connection-test-heading">Test connection</h3>
                <p>This reads connectivity and a bounded sample only. It records no live conversion and sends no destination event.</p>
                <button class="ko-button" type="button" disabled={saving || !canManage} onClick={() => void testConnection()}>Run side-effect-free test</button>
                {model.adapter === "inbound_webhook" && <p>A passing test turns this connection on, so partners can start sending.</p>}
                {testResult && <dl class="ko-test-result"><dt>Status</dt><dd>{scalar(testResult, "status")}</dd><dt>What happened</dt><dd>{connectionTestText(testResult)}</dd><dt>Code</dt><dd><small>{scalar(testResult, "code")}</small></dd></dl>}
              </section>
              <section class="ko-config-section ko-danger-zone" aria-labelledby="connection-archive-heading">
                <h3 id="connection-archive-heading">Archive Connection</h3>
                <p>Archiving stops this Connection from being selected by new drafts. Existing Flow references must be reviewed first.</p>
                <button class="ko-button" type="button" disabled={saving || !canManage} onClick={() => void prepareArchive()}>Review archive impact</button>
              </section>
            </>
          )}
        </>
      )}
      {impacts !== null && (
        <div class="ko-modal-backdrop" role="presentation">
          <section class="ko-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="archive-dialog-title">
            <h3 id="archive-dialog-title">Archive this Connection?</h3>
            {impacts.length === 0 ? <p>No currently listed Flow references this Connection.</p> : <>
              <p>The following Flow records contain this Connection and may require replacement:</p>
              <ul>{impacts.map((flow) => <li>{scalar(flow, "name")} ({scalar(flow, "status")})</li>)}</ul>
            </>}
            <p>This does not delete credentials, history, or prior run evidence.</p>
            <div class="ko-button-row"><button class="ko-button ko-button--danger" type="button" disabled={saving || !canManage || impacts.length > 0} onClick={() => void archive()}>Archive Connection</button><button class="ko-button" type="button" onClick={() => setImpacts(null)}>Cancel</button></div>
          </section>
        </div>
      )}
    </ShellFrame>
  );
}

// The provider sends the browser back here with ?code&state (or ?error). The
// sign-in is finished through the authenticated JSON route, then the browser
// returns to the connection. The code is removed from the address at once.
function OAuthCallback(props: { bootstrapActive: boolean }) {
  const [message, setMessage] = useState("Finishing the sign-in…");
  const [connectionId, setConnectionId] = useState<string | null>(null);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const code = query.get("code");
    const stateId = query.get("state");
    const providerError = query.get("error");
    window.history.replaceState(null, "", OAUTH_CALLBACK_PATH);
    let saved: unknown = null;
    try {
      if (stateId !== null) {
        const key = `${OAUTH_STATE_STORAGE_PREFIX}${stateId}`;
        saved = JSON.parse(window.sessionStorage.getItem(key) ?? "null");
        window.sessionStorage.removeItem(key);
      }
    } catch { saved = null; }
    const id = isRecord(saved) && typeof saved.connection_id === "string" && UUID.test(saved.connection_id) ? saved.connection_id : null;
    const redirectUri = isRecord(saved) && typeof saved.redirect_uri === "string" ? saved.redirect_uri : null;
    setConnectionId(id);
    if (providerError !== null) { setMessage("The sign-in was cancelled or refused. Nothing was saved."); return; }
    if (code === null || stateId === null || id === null || redirectUri === null) {
      setMessage("This sign-in can't be finished here (it expired or was started in another tab). Start it again from the connection.");
      return;
    }
    void (async () => {
      try {
        await requestConversionsApi(`connection.oauth.complete:${id}:${stateId}`, `${CONNECTIONS_PATH}/${id}/oauth/complete`, {
          method: "POST", body: { state_id: stateId, authorization_code: code, redirect_uri: redirectUri },
        });
        setMessage("Signed in. Returning to the connection…");
        window.location.replace(`/admin/conversions/connections/${encodeURIComponent(id)}`);
      } catch (error) {
        setMessage(error instanceof ConversionsApiError && error.status === 412
          ? "The provider refused the sign-in or it expired. Start it again from the connection. Make sure you allow every permission asked."
          : error instanceof ConversionsApiError && error.status === 503
            ? "Sign-in is not available right now. If this keeps happening, the app keys for this provider are not set up yet."
            : errorMessage(error));
      }
    })();
  }, []);
  return (
    <ShellFrame section="connections" bootstrapActive={props.bootstrapActive}>
      <div class="ko-conversions-state" role="status" aria-live="polite">
        <h3>Sign in</h3>
        <p>{message}</p>
        {connectionId !== null && <a class="ko-button" href={`/admin/conversions/connections/${encodeURIComponent(connectionId)}`}>Back to the connection</a>}
        {connectionId === null && <a class="ko-button" href="/admin/conversions/connections">All connections</a>}
      </div>
    </ShellFrame>
  );
}

export function ConnectionsApp(props: { bootstrapActive: boolean }) {
  const mode = routeMode();
  if (mode.kind === "oauth_callback") return <OAuthCallback bootstrapActive={props.bootstrapActive} />;
  return mode.kind === "list"
    ? <ConnectionsList bootstrapActive={props.bootstrapActive} />
    : <ConnectionEditor bootstrapActive={props.bootstrapActive} mode={mode} />;
}
