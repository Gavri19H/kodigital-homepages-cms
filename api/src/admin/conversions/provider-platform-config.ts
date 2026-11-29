// The CMS writer of sending approval for every ad platform other than Meta
// (Part B, L8): Google Data Manager, Taboola, Outbrain, NewsBreak and generic
// HTTPS. Meta keeps its own module (provider-meta-config.ts) unchanged.
//
// One PUT writes, in a single D1 batch and exactly like the Meta writer: the
// credential alias (Google, first activation only), a new immutable
// configuration version, the revocation of any active release, a new release
// for the chosen mode, one append-only audit row and, last, the head. Every
// statement is guarded by the head still being exactly as read, so a lost race
// writes nothing. The engine reads this state through the signed provider
// authority, which hands Core a released snapshot only while a release is
// active.
import type { Env } from "../../env";
import { canonicalJson, createUuidV7, isUuidV7 } from "./actor-envelope";
import { coreConnectionStoredSignIn } from "./core-connection-sign-in";
import type { PermanentConversionsAuthority } from "./permanent-authority";
import {
  blobSha256Hex,
  sha256Hex,
  validateProviderConnectionSnapshotJson,
  type ProviderConnectionStatus,
} from "./provider-credential-aliases";

export const PLATFORM_CONFIG_REQUEST_SCHEMA = "cms_provider_platform_config.v1";
export const PLATFORM_CONFIG_VIEW_SCHEMA = "cms_provider_platform_config_view.v1";
export const PLATFORM_TEST_RELEASE_SECONDS = 86_400;
export const PLATFORM_LIVE_RELEASE_SECONDS = 31_536_000;

export const PLATFORM_ADAPTERS = Object.freeze([
  "google_data_manager", "taboola", "outbrain", "newsbreak", "generic_https",
] as const);
export type PlatformAdapter = (typeof PLATFORM_ADAPTERS)[number];

// Per-platform rules. Only Google has a real test mode at the platform
// (validateOnly: Google checks the events and records nothing). The others
// have no test mode, so they can only be Off or Live. Only Google stores a
// signed-in key; the others carry their settings in the Flow.
export const PLATFORM_RULES: Readonly<Record<PlatformAdapter, {
  readonly statuses: ReadonlyArray<ProviderConnectionStatus>;
  readonly credential: boolean;
}>> = Object.freeze({
  google_data_manager: Object.freeze({ statuses: Object.freeze(["disabled", "test_only", "live"] as const), credential: true }),
  taboola: Object.freeze({ statuses: Object.freeze(["disabled", "live"] as const), credential: false }),
  outbrain: Object.freeze({ statuses: Object.freeze(["disabled", "live"] as const), credential: false }),
  newsbreak: Object.freeze({ statuses: Object.freeze(["disabled", "live"] as const), credential: false }),
  generic_https: Object.freeze({ statuses: Object.freeze(["disabled", "live"] as const), credential: false }),
});

const MAX_BODY_BYTES = 4_096;
const REQUEST_KEYS = Object.freeze([
  "schema_version", "adapter_type", "status", "settings", "expected_head_row_version",
]);
const GOOGLE_SETTINGS_KEYS = Object.freeze([
  "destination_reference", "operating_account", "login_account", "linked_account", "product_destination_id",
]);
const ACCOUNT_ID = /^[A-Za-z0-9._-]{1,128}$/;
const ACCOUNT_TYPE = /^[A-Z][A-Z0-9_]{1,63}$/;
const DESTINATION_REFERENCE = /^[A-Za-z0-9._-]{1,128}$/;
const PRODUCT_DESTINATION = /^[A-Za-z0-9._:/-]{1,256}$/;
const STATUSES = new Set<ProviderConnectionStatus>(["disabled", "test_only", "live"]);
const GOOGLE_PURPOSE = "google_oauth_access_token";

export type PlatformConfigErrorCode =
  | "invalid_request" | "status_not_offered" | "not_found" | "resource_changed"
  | "credential_alias_inactive" | "sign_in_required" | "connection_unavailable" | "unavailable";

export class PlatformProviderConfigError extends Error {
  constructor(readonly status: 400 | 404 | 409 | 415 | 503, readonly code: PlatformConfigErrorCode) {
    super("platform provider configuration request rejected");
    this.name = "PlatformProviderConfigError";
  }
}

export type PlatformSettings = Readonly<Record<string, unknown>>;

export interface PlatformProviderConfigView {
  readonly schema_version: typeof PLATFORM_CONFIG_VIEW_SCHEMA;
  readonly connection_id: string;
  readonly adapter_type: PlatformAdapter;
  readonly configured: boolean;
  readonly status: ProviderConnectionStatus;
  readonly allowed_statuses: ReadonlyArray<ProviderConnectionStatus>;
  readonly settings: PlatformSettings | null;
  readonly head_row_version: number | null;
  readonly config_version: number | null;
  readonly release: null | {
    readonly release_mode: "provider_test" | "provider_live";
    readonly expires_at: number;
    readonly ended: boolean;
  };
}

interface PlatformConfigRequest {
  adapter_type: PlatformAdapter;
  status: ProviderConnectionStatus;
  settings: PlatformSettings;
  expected_head_row_version: number | null;
}

interface CurrentState {
  head: null | {
    workspaceId: string;
    status: ProviderConnectionStatus;
    rowVersion: number;
    configVersion: number;
    snapshotJson: string;
  };
  maxConfigVersion: number;
  foreignVersions: number;
  alias: null | { aliasId: string; workspaceId: string; status: unknown; secretPresent: unknown };
  release: null | { releaseMode: unknown; expiresAt: unknown; status: unknown };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(value: Record<string, unknown>, expected: ReadonlyArray<string>): boolean {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index]);
}

function hexBytes(hex: string): Uint8Array {
  return Uint8Array.from(hex.match(/../g)!, (part) => Number.parseInt(part, 16));
}

export function isPlatformAdapter(value: unknown): value is PlatformAdapter {
  return typeof value === "string" && (PLATFORM_ADAPTERS as ReadonlyArray<string>).includes(value);
}

function productAccount(value: unknown): { account_id: string; account_type: string } | undefined {
  if (!isRecord(value) || !exactKeys(value, ["account_id", "account_type"])
      || typeof value.account_id !== "string" || !ACCOUNT_ID.test(value.account_id)
      || typeof value.account_type !== "string" || !ACCOUNT_TYPE.test(value.account_type)) return undefined;
  return { account_id: value.account_id, account_type: value.account_type };
}

function parseSettings(adapter: PlatformAdapter, value: unknown): PlatformSettings {
  if (!isRecord(value)) throw new PlatformProviderConfigError(400, "invalid_request");
  if (adapter !== "google_data_manager") {
    if (Object.keys(value).length !== 0) throw new PlatformProviderConfigError(400, "invalid_request");
    return Object.freeze({});
  }
  const operating = productAccount(value.operating_account);
  const login = value.login_account === null ? null : productAccount(value.login_account);
  const linked = value.linked_account === null ? null : productAccount(value.linked_account);
  if (!exactKeys(value, GOOGLE_SETTINGS_KEYS)
      || typeof value.destination_reference !== "string" || !DESTINATION_REFERENCE.test(value.destination_reference)
      || typeof value.product_destination_id !== "string" || !PRODUCT_DESTINATION.test(value.product_destination_id)
      || operating === undefined || login === undefined || linked === undefined) {
    throw new PlatformProviderConfigError(400, "invalid_request");
  }
  return Object.freeze({
    destination_reference: value.destination_reference,
    operating_account: operating,
    login_account: login,
    linked_account: linked,
    product_destination_id: value.product_destination_id,
  });
}

export function parsePlatformProviderConfigRequest(value: unknown, adapter: PlatformAdapter): PlatformConfigRequest {
  if (!isRecord(value) || !exactKeys(value, REQUEST_KEYS)
      || value.schema_version !== PLATFORM_CONFIG_REQUEST_SCHEMA
      || value.adapter_type !== adapter
      || typeof value.status !== "string" || !STATUSES.has(value.status as ProviderConnectionStatus)
      || (value.expected_head_row_version !== null
        && (!Number.isSafeInteger(value.expected_head_row_version)
          || (value.expected_head_row_version as number) < 1
          || (value.expected_head_row_version as number) > 2_147_483_647))) {
    throw new PlatformProviderConfigError(400, "invalid_request");
  }
  const status = value.status as ProviderConnectionStatus;
  if (!PLATFORM_RULES[adapter].statuses.includes(status)) {
    throw new PlatformProviderConfigError(400, "status_not_offered");
  }
  return {
    adapter_type: adapter,
    status,
    settings: parseSettings(adapter, value.settings),
    expected_head_row_version: value.expected_head_row_version as number | null,
  };
}

export async function readPlatformProviderConfigBody(request: Request): Promise<unknown> {
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(type)) throw new PlatformProviderConfigError(415, "invalid_request");
  try {
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength < 2 || bytes.byteLength > MAX_BODY_BYTES) throw new Error("size");
    return JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)) as unknown;
  } catch {
    throw new PlatformProviderConfigError(400, "invalid_request");
  }
}

async function loadState(env: Env, workspaceId: string, connectionId: string, adapter: PlatformAdapter): Promise<CurrentState> {
  try {
    const [head, versions, alias, release] = await Promise.all([
      env.DB.prepare(`SELECT h.workspace_id,h.status,h.row_version,h.current_config_version,
       h.current_snapshot_sha256,v.adapter_type,v.snapshot_json,v.snapshot_sha256
FROM conversion_provider_connection_heads h
JOIN conversion_provider_connection_versions v
  ON v.destination_connection_id=h.destination_connection_id
 AND v.config_version=h.current_config_version
WHERE h.destination_connection_id=?1`).bind(connectionId).first<Record<string, unknown>>(),
      env.DB.prepare(`SELECT COALESCE(MAX(config_version),0) AS max_version,
       COALESCE(SUM(CASE WHEN workspace_id!=?2 OR adapter_type!=?3 THEN 1 ELSE 0 END),0) AS foreign_versions
FROM conversion_provider_connection_versions WHERE destination_connection_id=?1`)
        .bind(connectionId, workspaceId, adapter).first<Record<string, unknown>>(),
      env.DB.prepare(`SELECT credential_alias_id,workspace_id,adapter_type,purpose,status,secret_present
FROM conversion_provider_credential_aliases
WHERE destination_connection_id=?1
ORDER BY credential_alias_id LIMIT 2`).bind(connectionId).all<Record<string, unknown>>(),
      env.DB.prepare(`SELECT release_mode,expires_at,status FROM conversion_provider_execution_releases
WHERE destination_connection_id=?1 AND status IN ('active','expired')
ORDER BY status='active' DESC,activated_at DESC,release_id DESC LIMIT 1`).bind(connectionId).first<Record<string, unknown>>(),
    ]);
    if (versions === null || !Number.isSafeInteger(versions.max_version)
        || !Number.isSafeInteger(versions.foreign_versions)) throw new Error("versions");
    if (!alias.success || !Array.isArray(alias.results) || alias.results.length > 1) throw new Error("alias");
    const aliasRow = alias.results[0];
    // A key reference stored for any other platform (or a platform with no
    // key) means this connection id is not this platform's.
    if (aliasRow !== undefined && (!PLATFORM_RULES[adapter].credential
        || aliasRow.adapter_type !== adapter || aliasRow.purpose !== GOOGLE_PURPOSE)) {
      throw new PlatformProviderConfigError(404, "not_found");
    }
    let headState: CurrentState["head"] = null;
    if (head !== null) {
      const headHash = blobSha256Hex(head.current_snapshot_sha256);
      if (head.adapter_type !== adapter || head.workspace_id !== workspaceId) {
        throw new PlatformProviderConfigError(404, "not_found");
      }
      if (typeof head.snapshot_json !== "string" || headHash === undefined
          || headHash !== blobSha256Hex(head.snapshot_sha256)
          || await sha256Hex(head.snapshot_json) !== headHash
          || !STATUSES.has(head.status as ProviderConnectionStatus)
          || !Number.isSafeInteger(head.row_version) || !Number.isSafeInteger(head.current_config_version)) {
        throw new Error("head");
      }
      headState = {
        workspaceId: head.workspace_id,
        status: head.status as ProviderConnectionStatus,
        rowVersion: head.row_version as number,
        configVersion: head.current_config_version as number,
        snapshotJson: head.snapshot_json,
      };
    }
    return {
      head: headState,
      maxConfigVersion: versions.max_version as number,
      foreignVersions: versions.foreign_versions as number,
      alias: aliasRow === undefined ? null : {
        aliasId: String(aliasRow.credential_alias_id),
        workspaceId: String(aliasRow.workspace_id),
        status: aliasRow.status,
        secretPresent: aliasRow.secret_present,
      },
      release: release === null ? null : {
        releaseMode: release.release_mode, expiresAt: release.expires_at, status: release.status,
      },
    };
  } catch (error) {
    if (error instanceof PlatformProviderConfigError) throw error;
    throw new PlatformProviderConfigError(503, "unavailable");
  }
}

function settingsFromSnapshot(adapter: PlatformAdapter, connection: Record<string, unknown>): PlatformSettings {
  if (adapter !== "google_data_manager") return Object.freeze({});
  return Object.freeze(Object.fromEntries(GOOGLE_SETTINGS_KEYS.map((key) => [key, connection[key]])));
}

function viewFromState(
  workspaceId: string,
  connectionId: string,
  adapter: PlatformAdapter,
  state: CurrentState,
  nowSeconds: number,
): PlatformProviderConfigView {
  if (state.foreignVersions > 0 || (state.alias !== null && state.alias.workspaceId !== workspaceId)) {
    throw new PlatformProviderConfigError(404, "not_found");
  }
  const allowed = PLATFORM_RULES[adapter].statuses;
  if (state.head === null) {
    return Object.freeze({
      schema_version: PLATFORM_CONFIG_VIEW_SCHEMA, connection_id: connectionId, adapter_type: adapter,
      configured: false, status: "disabled", allowed_statuses: allowed, settings: null,
      head_row_version: null, config_version: null, release: null,
    });
  }
  const snapshot = validateProviderConnectionSnapshotJson(state.head.snapshotJson, {
    adapterType: adapter,
    workspaceId: state.head.workspaceId,
    destinationConnectionId: connectionId,
    status: state.head.status,
  });
  if (snapshot === undefined) throw new PlatformProviderConfigError(503, "unavailable");
  const release = state.head.status !== "disabled" && state.release !== null
    && (state.release.releaseMode === "provider_test" || state.release.releaseMode === "provider_live")
    && Number.isSafeInteger(state.release.expiresAt)
    ? {
      release_mode: state.release.releaseMode,
      expires_at: state.release.expiresAt as number,
      ended: state.release.status !== "active" || (state.release.expiresAt as number) <= nowSeconds,
    } as const
    : null;
  return Object.freeze({
    schema_version: PLATFORM_CONFIG_VIEW_SCHEMA,
    connection_id: connectionId,
    adapter_type: adapter,
    configured: true,
    status: state.head.status,
    allowed_statuses: allowed,
    settings: settingsFromSnapshot(adapter, snapshot.value.connection as Record<string, unknown>),
    head_row_version: state.head.rowVersion,
    config_version: state.head.configVersion,
    release,
  });
}

export async function getPlatformProviderConfig(
  env: Env,
  authority: PermanentConversionsAuthority,
  connectionId: string,
  adapter: unknown,
  nowMillis = Date.now(),
): Promise<PlatformProviderConfigView> {
  if (!isUuidV7(connectionId) || !isPlatformAdapter(adapter)) throw new PlatformProviderConfigError(404, "not_found");
  return viewFromState(authority.workspaceId, connectionId, adapter,
    await loadState(env, authority.workspaceId, connectionId, adapter), Math.floor(nowMillis / 1_000));
}

export function platformSnapshotJson(
  workspaceId: string,
  connectionId: string,
  request: PlatformConfigRequest,
  aliasId: string | null,
): string {
  const adapter = request.adapter_type;
  const keyed = PLATFORM_RULES[adapter].credential && request.status !== "disabled";
  const core = {
    schema_version: "destination_connection.v1",
    adapter_type: adapter,
    adapter_major_version: 1,
    contract_variant: `${adapter}.v1`,
    workspace_id: workspaceId,
    destination_connection_id: connectionId,
    account_public_id: connectionId,
    status: request.status,
    test_verified: false,
    credential_present: keyed,
  };
  const connection: Record<string, unknown> = adapter === "google_data_manager" ? {
    core_connection: core,
    ...request.settings,
    credential_alias: keyed ? {
      schema_version: "destination_provider_credential_alias.v1",
      credential_alias_id: aliasId,
      purpose: GOOGLE_PURPOSE,
    } : null,
  } : { core_connection: core };
  return canonicalJson({
    schema_version: "destination_provider_connection_snapshot.v1",
    adapter_type: adapter,
    connection,
    production_execution_released: false,
  });
}

function isConflict(error: unknown): boolean {
  const message = error instanceof Error ? `${error.message} ${String((error as { cause?: unknown }).cause ?? "")}` : "";
  return /UNIQUE constraint|PRIMARY KEY|FOREIGN KEY constraint|SQLITE_CONSTRAINT/i.test(message);
}

export async function putPlatformProviderConfig(
  env: Env,
  authority: PermanentConversionsAuthority,
  connectionId: string,
  adapter: unknown,
  body: unknown,
  nowMillis = Date.now(),
): Promise<PlatformProviderConfigView> {
  if (!isUuidV7(connectionId) || !isPlatformAdapter(adapter)) throw new PlatformProviderConfigError(404, "not_found");
  const request = parsePlatformProviderConfigRequest(body, adapter);
  const workspaceId = authority.workspaceId;
  const principalId = authority.principalId;
  const nowSeconds = Math.floor(nowMillis / 1_000);
  const state = await loadState(env, workspaceId, connectionId, adapter);
  viewFromState(workspaceId, connectionId, adapter, state, nowSeconds);
  if ((state.head === null) !== (request.expected_head_row_version === null)
      || (state.head !== null && state.head.rowVersion !== request.expected_head_row_version)) {
    throw new PlatformProviderConfigError(409, "resource_changed");
  }
  const active = request.status !== "disabled";
  const keyed = PLATFORM_RULES[adapter].credential && active;
  if (keyed && state.alias !== null && (state.alias.status !== "test_only" || state.alias.secretPresent !== 1)) {
    throw new PlatformProviderConfigError(409, "credential_alias_inactive");
  }
  // The key reference is recorded as present only when the engine really holds
  // a stored Google sign-in for this connection (checked on every Testing or
  // Live save, so a sign-in removed since is noticed too).
  if (keyed) {
    const signIn = await coreConnectionStoredSignIn(env, authority, connectionId, adapter);
    if (signIn === "missing") throw new PlatformProviderConfigError(409, "sign_in_required");
    if (signIn === "connection_unavailable") throw new PlatformProviderConfigError(503, "connection_unavailable");
    if (signIn !== "present") throw new PlatformProviderConfigError(503, "unavailable");
  }
  const aliasId = keyed ? state.alias?.aliasId ?? createUuidV7(nowMillis) : null;
  const snapshotJson = platformSnapshotJson(workspaceId, connectionId, request, aliasId);
  if (validateProviderConnectionSnapshotJson(snapshotJson, { adapterType: adapter, status: request.status }) === undefined) {
    throw new PlatformProviderConfigError(400, "invalid_request");
  }
  const snapshotHash = hexBytes(await sha256Hex(snapshotJson));
  const configVersion = state.maxConfigVersion + 1;
  if (configVersion > 2_147_483_647) throw new PlatformProviderConfigError(409, "resource_changed");
  const releaseId = active ? createUuidV7(nowMillis) : null;
  const releaseMode = request.status === "live" ? "provider_live" : "provider_test";
  const releaseSeconds = request.status === "live" ? PLATFORM_LIVE_RELEASE_SECONDS : PLATFORM_TEST_RELEASE_SECONDS;
  const approvalHash = hexBytes(await sha256Hex(
    `${canonicalJson(body)}\n${principalId}\n${String(nowSeconds)}`,
  ));
  const db = env.DB;
  const guardValues: unknown[] = state.head === null ? [connectionId] : [connectionId, workspaceId, state.head.rowVersion];
  const guard = (n: number): string => state.head === null
    ? `NOT EXISTS(SELECT 1 FROM conversion_provider_connection_heads WHERE destination_connection_id=?${n})`
    : `EXISTS(SELECT 1 FROM conversion_provider_connection_heads
  WHERE destination_connection_id=?${n} AND workspace_id=?${n + 1} AND row_version=?${n + 2})`;
  const statements: D1PreparedStatement[] = [];
  if (keyed && state.alias === null) {
    statements.push(db.prepare(`INSERT INTO conversion_provider_credential_aliases(
  credential_alias_id,workspace_id,destination_connection_id,adapter_type,purpose,status,secret_present,
  created_at,created_by_principal_id,updated_at,updated_by_principal_id,row_version
) SELECT ?1,?2,?3,'google_data_manager','${GOOGLE_PURPOSE}','test_only',1,?4,?5,?4,?5,1 WHERE ${guard(6)}`)
      .bind(aliasId, workspaceId, connectionId, nowSeconds, principalId, ...guardValues));
  }
  statements.push(db.prepare(`INSERT INTO conversion_provider_connection_versions(
  workspace_id,destination_connection_id,config_version,adapter_type,account_public_id,snapshot_json,
  snapshot_sha256,credential_alias_id,credential_purpose,created_at,created_by_principal_id
) SELECT ?1,?2,?3,?4,?2,?5,?6,?7,?8,?9,?10 WHERE ${guard(11)}`).bind(workspaceId, connectionId, configVersion, adapter,
    snapshotJson, snapshotHash, aliasId, keyed ? GOOGLE_PURPOSE : null, nowSeconds, principalId, ...guardValues));
  statements.push(db.prepare(`UPDATE conversion_provider_execution_releases
SET status='revoked',updated_at=max(updated_at,?2),updated_by_principal_id=?3,row_version=row_version+1
WHERE destination_connection_id=?1 AND status='active' AND ${guard(4)}`)
    .bind(connectionId, nowSeconds, principalId, ...guardValues));
  if (active) {
    statements.push(db.prepare(`INSERT INTO conversion_provider_execution_releases(
  release_id,workspace_id,destination_connection_id,config_version,source_snapshot_sha256,
  adapter_type,account_public_id,release_mode,approval_packet_sha256,status,
  activated_at,expires_at,activated_by_principal_id,updated_at,updated_by_principal_id,row_version
) SELECT ?1,?2,?3,?4,?5,?6,?3,?7,?8,'active',?9,?10,?11,?9,?11,1 WHERE ${guard(12)}`)
      .bind(releaseId, workspaceId, connectionId, configVersion, snapshotHash, adapter, releaseMode, approvalHash,
        nowSeconds, nowSeconds + releaseSeconds, principalId, ...guardValues));
  }
  statements.push(db.prepare(`INSERT INTO conversion_provider_change_audit(
  audit_id,workspace_id,destination_connection_id,principal_id,action,from_status,to_status,
  config_version,release_id,created_at
) SELECT ?1,?2,?3,?4,'provider_configure',?5,?6,?7,?8,?9 WHERE ${guard(10)}`)
    .bind(createUuidV7(nowMillis), workspaceId, connectionId, principalId, state.head?.status ?? null,
      request.status, configVersion, releaseId, nowSeconds, ...guardValues));
  const headIndex = statements.length;
  if (state.head === null) {
    statements.push(db.prepare(`INSERT INTO conversion_provider_connection_heads(
  destination_connection_id,workspace_id,current_config_version,current_snapshot_sha256,status,updated_at,row_version
) SELECT ?1,?2,?3,?4,?5,?6,1 WHERE ${guard(7)}`)
      .bind(connectionId, workspaceId, configVersion, snapshotHash, request.status, nowSeconds, ...guardValues));
  } else {
    statements.push(db.prepare(`UPDATE conversion_provider_connection_heads
SET current_config_version=?3,current_snapshot_sha256=?4,status=?5,updated_at=max(updated_at,?6),
    row_version=row_version+1
WHERE destination_connection_id=?1 AND workspace_id=?2 AND row_version=?7`)
      .bind(connectionId, workspaceId, configVersion, snapshotHash, request.status, nowSeconds, state.head.rowVersion));
  }
  let results: D1Result[];
  try {
    results = await db.batch(statements);
  } catch (error) {
    throw isConflict(error)
      ? new PlatformProviderConfigError(409, "resource_changed")
      : new PlatformProviderConfigError(503, "unavailable");
  }
  if (results[headIndex]?.meta?.changes !== 1) throw new PlatformProviderConfigError(409, "resource_changed");
  return getPlatformProviderConfig(env, authority, connectionId, adapter, nowMillis);
}

// Activity health hook (for the Activity screen): every sending approval, on
// any platform, that has ended or ends within 30 days while sending is on.
export const APPROVAL_RENEW_WARNING_SECONDS = 30 * 86_400;
export const APPROVAL_HEALTH_SCHEMA = "cms_provider_approval_health.v1";

export interface ProviderApprovalHealthItem {
  readonly connection_id: string;
  readonly adapter_type: string;
  readonly status: "test_only" | "live";
  readonly expires_at: number | null;
  readonly state: "ending_soon" | "ended";
}

export async function getProviderApprovalHealth(
  env: Env,
  authority: PermanentConversionsAuthority,
  nowMillis = Date.now(),
): Promise<{ schema_version: typeof APPROVAL_HEALTH_SCHEMA; items: ReadonlyArray<ProviderApprovalHealthItem> }> {
  const nowSeconds = Math.floor(nowMillis / 1_000);
  let rows: Array<Record<string, unknown>>;
  try {
    const result = await env.DB.prepare(`SELECT h.destination_connection_id,v.adapter_type,h.status,
  (SELECT r.expires_at FROM conversion_provider_execution_releases r
    WHERE r.destination_connection_id=h.destination_connection_id AND r.config_version=h.current_config_version
      AND r.status='active' ORDER BY r.activated_at DESC LIMIT 1) AS expires_at
FROM conversion_provider_connection_heads h
JOIN conversion_provider_connection_versions v
  ON v.destination_connection_id=h.destination_connection_id AND v.config_version=h.current_config_version
WHERE h.workspace_id=?1 AND h.status IN ('test_only','live')
ORDER BY h.destination_connection_id LIMIT 500`).bind(authority.workspaceId).all<Record<string, unknown>>();
    if (!result.success || !Array.isArray(result.results)) throw new Error("health");
    rows = result.results;
  } catch {
    throw new PlatformProviderConfigError(503, "unavailable");
  }
  const items: ProviderApprovalHealthItem[] = [];
  for (const row of rows) {
    const expiresAt = Number.isSafeInteger(row.expires_at) ? row.expires_at as number : null;
    const state = expiresAt === null || expiresAt <= nowSeconds ? "ended"
      : row.status === "live" && expiresAt - nowSeconds <= APPROVAL_RENEW_WARNING_SECONDS ? "ending_soon" : null;
    if (state === null || typeof row.destination_connection_id !== "string" || typeof row.adapter_type !== "string") continue;
    items.push(Object.freeze({
      connection_id: row.destination_connection_id,
      adapter_type: row.adapter_type,
      status: row.status as "test_only" | "live",
      expires_at: expiresAt,
      state,
    }));
  }
  return { schema_version: APPROVAL_HEALTH_SCHEMA, items: Object.freeze(items) };
}
