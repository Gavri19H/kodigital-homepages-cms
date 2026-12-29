// Three small CMS-only Conversions routes (not proxied to Core):
//   POST /api/admin/conversions/double-count-check  read-only warnings for
//        shared Meta datasets in Conversions and LeadGen
//   GET|POST /api/admin/conversions/health-review   "Mark reviewed" on health
//   POST /api/admin/conversions/test-postback       send one test postback to
//        this engine's own inbound link, from the server
// Auth, flag and header handling follow router.ts (ui-context / meta routes).
// Mark reviewed and the test postback each write append-only rows to
// conversion_admin_action_audit (migration 0083): who, which workspace (and
// inbound link), when, and the result.
// Nothing in this file logs: a postback link carries its secret token.
import { Hono } from "hono";
import type { Context } from "hono";
import type { AccessAuthVariables } from "../../auth/access-auth";
import { isConversionsUiEnabled, type Env } from "../../env";
import { CLICKOUT_META_DATASET_RE, clickoutMetaEventName } from "../../leadgen/clickout-meta";
import { getEnabledPlatformByTrafficSource, type MediaPlatformRow } from "../../leadgen/s2s-dispatch";
import { createUuidV7 } from "./actor-envelope";
import {
  PermanentAuthorityError,
  resolvePermanentConversionsActor,
  type CmsConversionsCapability,
  type PermanentConversionsAuthority,
} from "./permanent-authority";
import { validateProviderConnectionSnapshotJson, type ProviderConnectionStatus } from "./provider-credential-aliases";
import { checkSameOriginJsonWrite } from "./same-origin";

type ConversionsEnv = { Bindings: Env; Variables: AccessAuthVariables };
type ConversionsContext = Context<ConversionsEnv>;

export const conversionsNativeRoutes = new Hono<ConversionsEnv>();

export const DOUBLE_COUNT_MAX_DESTINATIONS = 6;
export const DOUBLE_COUNT_MAX_WARNINGS = 50;
export const HEALTH_REVIEW_FUTURE_LEEWAY_MS = 60_000;
export const TEST_POSTBACK_HOST = "post.kodigital.app";
export const TEST_POSTBACK_TIMEOUT_MS = 10_000;
const MAX_REQUEST_BYTES = 16_384;
const MAX_TEST_POSTBACK_REQUEST_BYTES = 32_768;
const MAX_TEST_POSTBACK_URL = 8_192;
const MAX_TEST_POSTBACK_BODY_BYTES = 16_384;
const MAX_UPSTREAM_READ_BYTES = 65_536;
const SUMMARY_CHARS = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INBOUND_PATH = /^\/v1\/in\/[0-9a-f-]{36}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const STATUSES = new Set<ProviderConnectionStatus>(["disabled", "test_only", "live"]);

const MESSAGES = Object.freeze({
  access: "Conversions access is unavailable.",
  forbidden: "You do not have permission for this action. Ask the accountable owner.",
  invalid_request: "Some values are missing or not valid.",
  invalid_url: "Use the inbound link from this connection (it starts with https://post.kodigital.app/v1/in/).",
  postback_unreachable: "The postback link could not be reached. Try again.",
  unavailable: "The service is unavailable. Try again.",
});

class NativeRouteError extends Error {
  constructor(
    readonly status: 400 | 403 | 415 | 502 | 503,
    readonly code: "invalid_request" | "invalid_url" | "forbidden" | "postback_unreachable" | "unavailable",
  ) {
    super("conversions native route rejected");
    this.name = "NativeRouteError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function onlyKeys(value: Record<string, unknown>, allowed: ReadonlyArray<string>): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function notFound(c: ConversionsContext): Response {
  c.header("Cache-Control", "no-store");
  c.header("X-Robots-Tag", "noindex, nofollow");
  return c.json({ error: "Not Found" }, 404);
}

function errorResponse(c: ConversionsContext, error: unknown): Response {
  if (error instanceof PermanentAuthorityError) {
    return c.json({ error: { code: error.kind, message: MESSAGES.access } }, error.kind === "forbidden" ? 403 : 503);
  }
  if (error instanceof NativeRouteError) {
    return c.json({ error: { code: error.code, message: MESSAGES[error.code] } }, error.status);
  }
  return c.json({ error: { code: "unavailable", message: MESSAGES.unavailable } }, 503);
}

// Flag check, no-store headers, same-site JSON for writes, permanent actor and
// one capability; every failure becomes the router.ts error shape.
function guarded(
  capability: CmsConversionsCapability,
  handler: (c: ConversionsContext, authority: PermanentConversionsAuthority) => Promise<Response>,
): (c: ConversionsContext) => Promise<Response> {
  return async (c) => {
    if (!isConversionsUiEnabled(c.env.CONVERSIONS_UI_ENABLED)) return notFound(c);
    c.header("Cache-Control", "no-store");
    c.header("X-Content-Type-Options", "nosniff");
    try {
      if (c.req.method !== "GET" && c.req.method !== "HEAD") {
        const verdict = checkSameOriginJsonWrite(c.req.raw);
        if (verdict === "cross_origin") throw new NativeRouteError(403, "forbidden");
        if (verdict === "not_json") throw new NativeRouteError(415, "invalid_request");
      }
      const authority = await resolvePermanentConversionsActor(c.env, c.get("access"));
      if (!authority.cmsCapabilities.includes(capability)) throw new NativeRouteError(403, "forbidden");
      return await handler(c, authority);
    } catch (error) {
      return errorResponse(c, error);
    }
  };
}

async function readJsonBody(request: Request, maxBytes: number): Promise<unknown> {
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(type)) throw new NativeRouteError(415, "invalid_request");
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) throw new NativeRouteError(400, "invalid_request");
  try {
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength < 2 || bytes.byteLength > maxBytes) throw new Error("size");
    return JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)) as unknown;
  } catch {
    throw new NativeRouteError(400, "invalid_request");
  }
}

// ---------------------------------------------------------------------------
// Route 1: double-count guard (read-only)
// ---------------------------------------------------------------------------

export interface DoubleCountRequest {
  destinationConnectionIds: ReadonlyArray<string>;
  offerScope: { type: "all" | "offer" | "offer_group"; value: string };
  productScope: "listicles" | "leadgen" | "both";
  googleAds?: Array<{ offer_id: string; label: string; tag_id: string }>;
  pixelIds?: ReadonlyArray<string>;
}

export interface DoubleCountWarning {
  offer_id: string;
  offer_label: string;
  dataset_id: string;
  destination_connection_id: string;
  event_name: string;
}

export type PixelWarning = { dataset_id: string; message: string } & (
  | { source: "google_ads"; offer_id: string; destination_connection_id: string }
  | { source: "meta_destination"; destination_connection_id: string; status: ProviderConnectionStatus }
  | { source: "offer_click"; offer_id: string; offer_label: string; event_name: string }
  | { source: "facebook_postback"; event_name: "Purchase" }
);

export function parseDoubleCountRequest(value: unknown): DoubleCountRequest {
  const invalid = () => new NativeRouteError(400, "invalid_request");
  if (!isRecord(value) || !onlyKeys(value, ["destination_connection_ids", "offer_scope", "product_scope", "pixel_ids", "google_ads"])) throw invalid();
  const ids = value.destination_connection_ids;
  if (!Array.isArray(ids) || ids.length > DOUBLE_COUNT_MAX_DESTINATIONS
      || ids.some((id) => typeof id !== "string" || !UUID.test(id))
      || new Set(ids).size !== ids.length) throw invalid();
  const google = value.google_ads;
  if (google !== undefined && (!Array.isArray(google) || google.length > DOUBLE_COUNT_MAX_DESTINATIONS
    || google.some(row => !isRecord(row) || !onlyKeys(row, ["offer_id", "label", "tag_id"])
      || typeof row.offer_id !== "string" || !row.offer_id || row.offer_id.length > 256
      || typeof row.label !== "string" || !row.label || row.label.length > 256
      || typeof row.tag_id !== "string" || !/^AW-[0-9]{1,20}$/.test(row.tag_id)))) throw invalid();
  const pixels = value.pixel_ids;
  if (pixels !== undefined && (!Array.isArray(pixels) || pixels.length > DOUBLE_COUNT_MAX_DESTINATIONS
      || pixels.some(id => typeof id !== "string" || !CLICKOUT_META_DATASET_RE.test(id))
      || new Set(pixels).size !== pixels.length)) throw invalid();
  const scope = value.offer_scope;
  if (!isRecord(scope) || Object.keys(scope).length !== 2 || !onlyKeys(scope, ["type", "value"])
      || (scope.type !== "all" && scope.type !== "offer" && scope.type !== "offer_group")
      || typeof scope.value !== "string" || scope.value.length < 1 || scope.value.length > 256) throw invalid();
  const product = value.product_scope ?? "both";
  if (product !== "listicles" && product !== "leadgen" && product !== "both") throw invalid();
  return {
    destinationConnectionIds: ids as string[],
    offerScope: { type: scope.type, value: scope.value },
    productScope: product,
    ...(google !== undefined && { googleAds: google }),
    ...(pixels !== undefined && { pixelIds: pixels as string[] }),
  };
}

function purchasePostbackPixel(platform: MediaPlatformRow | null): string | null {
  if (!platform || !URL.canParse(platform.postback_url_template)) return null;
  const url = new URL(platform.postback_url_template);
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  // s2s-dispatch.ts:208-209 defaults the configured event to Purchase.
  const configuredEvent = platform.event_name?.trim() || "Purchase";
  if ((url.hostname === "www.facebook.com" || url.hostname === "facebook.com") && /^\/tr\/?$/.test(url.pathname)) {
    const event = url.searchParams.get("ev");
    return (event === "{event_name}" ? configuredEvent : event) === "Purchase" ? url.searchParams.get("id") : null;
  }
  if (url.hostname === "graph.facebook.com" && configuredEvent === "Purchase") {
    return /^\/(?:v\d+\.\d+\/)?(\d+)\/events\/?$/.exec(url.pathname)?.[1] ?? null;
  }
  return null;
}

export async function findDoubleCountWarnings(
  db: D1Database,
  workspaceId: string,
  request: DoubleCountRequest,
): Promise<Array<DoubleCountWarning | PixelWarning>> {
  // On-click Meta events are a LeadGen feature; Listicles never send them.
  const pixels = new Set(request.pixelIds);
  if (request.productScope === "listicles" || (!pixels.size && !request.destinationConnectionIds.length)) return [];
  const pixelWarnings: PixelWarning[] = [];
  let heads: Array<Record<string, unknown>>;
  try {
    const result = await db.prepare(`SELECT h.destination_connection_id,h.workspace_id,h.status,v.adapter_type,v.snapshot_json
FROM conversion_provider_connection_heads h
JOIN conversion_provider_connection_versions v
  ON v.destination_connection_id=h.destination_connection_id
 AND v.config_version=h.current_config_version
WHERE h.workspace_id=?1 AND v.workspace_id=?1 AND v.adapter_type IN ('meta','google_data_manager')
  AND (h.destination_connection_id IN (SELECT value FROM json_each(?2))
    ${pixels.size ? "OR json_extract(v.snapshot_json,'$.connection.dataset_id') IN (SELECT value FROM json_each(?3))" : ""})
ORDER BY h.destination_connection_id`)
      .bind(workspaceId, JSON.stringify(request.destinationConnectionIds), ...(pixels.size ? [JSON.stringify(request.pixelIds)] : []))
      .all<Record<string, unknown>>();
    if (!result.success || !Array.isArray(result.results)) throw new Error("heads");
    heads = result.results;
  } catch {
    throw new NativeRouteError(503, "unavailable");
  }
  // Disabled destinations still count: switching one back on would double-count.
  const destinationsByDataset = new Map<string, string[]>();
  for (const head of heads) {
    const connectionId = head.destination_connection_id;
    if (typeof connectionId !== "string" || head.workspace_id !== workspaceId
        || !STATUSES.has(head.status as ProviderConnectionStatus)) continue;
    if (head.adapter_type === "google_data_manager") {
      if (!request.googleAds?.length || !request.destinationConnectionIds.includes(connectionId)
        || request.offerScope.type !== "offer" || typeof head.snapshot_json !== "string") continue;
      const snapshot = JSON.parse(head.snapshot_json);
      for (const ad of request.googleAds) {
        if (ad.offer_id === request.offerScope.value && snapshot?.connection?.destination_reference === ad.label) {
          pixelWarnings.push({ source: "google_ads", dataset_id: ad.tag_id, offer_id: ad.offer_id,
            destination_connection_id: connectionId, message: "Google Ads may count this offer twice." });
        }
      }
      continue;
    }
    const snapshot = validateProviderConnectionSnapshotJson(head.snapshot_json, {
      adapterType: "meta",
      workspaceId,
      destinationConnectionId: connectionId,
      status: head.status as ProviderConnectionStatus,
    });
    if (snapshot === undefined) continue;
    const datasetId = (snapshot.value.connection as Record<string, unknown>).dataset_id;
    if (typeof datasetId !== "string") continue;
    if (request.destinationConnectionIds.includes(connectionId)) {
      destinationsByDataset.set(datasetId, [...(destinationsByDataset.get(datasetId) ?? []), connectionId]);
    }
    if (pixels.has(datasetId)) {
      pixelWarnings.push({
        source: "meta_destination", dataset_id: datasetId, destination_connection_id: connectionId,
        status: snapshot.status,
        message: `Conversions Meta destination ${connectionId} uses Facebook pixel ${datasetId}. A flow using it could also report Purchase.`,
      });
    }
  }
  if (!destinationsByDataset.size && !pixels.size) return pixelWarnings.slice(0, DOUBLE_COUNT_MAX_WARNINGS);

  if (pixels.size) {
    const datasetId = purchasePostbackPixel(await getEnabledPlatformByTrafficSource(db, "facebook"));
    if (datasetId && pixels.has(datasetId)) {
      pixelWarnings.push({ source: "facebook_postback", dataset_id: datasetId, event_name: "Purchase",
        message: `The Facebook postback is configured to report Purchase to pixel ${datasetId}.` });
    }
  }

  // Offer groups are not defined anywhere yet, so "offer_group" warns about every offer (conservative).
  const byOffer = request.offerScope.type === "offer";
  const datasets = [...new Set([...destinationsByDataset.keys(), ...pixels])];
  // In a mixed request, a large number of pixel-only offers must not crowd
  // the original selected-destination warnings out of the bounded result.
  const prioritizeSelected = pixels.size > 0 && destinationsByDataset.size > 0;
  let offers: Array<Record<string, unknown>>;
  try {
    const result = await db.prepare(`SELECT public_id,offer_name,offer_type,clickout_meta_dataset_id,clickout_meta_event_name
FROM leadgen_offers
WHERE clickout_meta_conversion=1 AND status!='archived'
  AND clickout_meta_dataset_id IN (SELECT value FROM json_each(?))
  ${byOffer ? "AND public_id=?" : ""}
ORDER BY ${prioritizeSelected ? "clickout_meta_dataset_id IN (SELECT value FROM json_each(?)) DESC, " : ""}public_id
LIMIT ${DOUBLE_COUNT_MAX_WARNINGS}`)
      .bind(JSON.stringify(datasets), ...(byOffer ? [request.offerScope.value] : []),
        ...(prioritizeSelected ? [JSON.stringify([...destinationsByDataset.keys()])] : []))
      .all<Record<string, unknown>>();
    if (!result.success || !Array.isArray(result.results)) throw new Error("offers");
    offers = result.results;
  } catch {
    throw new NativeRouteError(503, "unavailable");
  }
  const warnings: DoubleCountWarning[] = [];
  for (const offer of offers) {
    if (typeof offer.public_id !== "string" || typeof offer.clickout_meta_dataset_id !== "string") continue;
    const eventName = clickoutMetaEventName({
      clickout_meta_event_name: typeof offer.clickout_meta_event_name === "string" ? offer.clickout_meta_event_name : null,
      offer_type: typeof offer.offer_type === "string" ? offer.offer_type : "",
    });
    const label = typeof offer.offer_name === "string" ? offer.offer_name : offer.public_id;
    if (pixels.has(offer.clickout_meta_dataset_id)) {
      pixelWarnings.push({
        source: "offer_click", offer_id: offer.public_id, offer_label: label,
        dataset_id: offer.clickout_meta_dataset_id, event_name: eventName,
        message: `Offer ${label} also reports ${eventName} to Facebook pixel ${offer.clickout_meta_dataset_id} when the visitor clicks.`,
      });
    }
    for (const connectionId of destinationsByDataset.get(offer.clickout_meta_dataset_id) ?? []) {
      warnings.push({
        offer_id: offer.public_id,
        offer_label: label,
        dataset_id: offer.clickout_meta_dataset_id,
        destination_connection_id: connectionId,
        event_name: eventName,
      });
    }
  }
  warnings.sort((a, b) => (a.offer_id < b.offer_id ? -1 : a.offer_id > b.offer_id ? 1
    : a.destination_connection_id < b.destination_connection_id ? -1
      : a.destination_connection_id > b.destination_connection_id ? 1 : 0));
  return [...warnings, ...pixelWarnings].slice(0, DOUBLE_COUNT_MAX_WARNINGS);
}

conversionsNativeRoutes.post("/api/admin/conversions/double-count-check", guarded("conversions.view", async (c, authority) => {
  const request = parseDoubleCountRequest(await readJsonBody(c.req.raw, MAX_REQUEST_BYTES));
  return c.json({ warnings: await findDoubleCountWarnings(c.env.DB, authority.workspaceId, request) });
}));

// ---------------------------------------------------------------------------
// Route 2: health "Mark reviewed"
// ---------------------------------------------------------------------------

export interface HealthReview {
  reviewed_through: string;
  reviewed_by: string;
  reviewed_at: string;
  row_version: number;
}

function healthReviewFromRow(row: Record<string, unknown> | null): HealthReview | null {
  if (row === null) return null;
  if (typeof row.reviewed_through !== "string" || !ISO_UTC.test(row.reviewed_through)
      || typeof row.reviewed_by !== "string" || typeof row.reviewed_at !== "string"
      || !ISO_UTC.test(row.reviewed_at) || !Number.isSafeInteger(row.row_version)
      || (row.row_version as number) < 1) throw new NativeRouteError(503, "unavailable");
  return {
    reviewed_through: row.reviewed_through,
    reviewed_by: row.reviewed_by,
    reviewed_at: row.reviewed_at,
    row_version: row.row_version as number,
  };
}

// Canonical UTC text (toISOString), or undefined when not a real time, not in
// the 4-digit-year shape, or later than now + 60 seconds.
export function normalizeReviewedThrough(value: unknown, nowMillis: number): string | undefined {
  if (typeof value !== "string" || value.length < 1 || value.length > 64) return undefined;
  const millis = new Date(value).getTime();
  if (!Number.isFinite(millis) || millis > nowMillis + HEALTH_REVIEW_FUTURE_LEEWAY_MS) return undefined;
  const normalized = new Date(millis).toISOString();
  return ISO_UTC.test(normalized) ? normalized : undefined;
}

const HEALTH_REVIEW_COLUMNS = "reviewed_through,reviewed_by,reviewed_at,row_version";

conversionsNativeRoutes.get("/api/admin/conversions/health-review", guarded("conversions.view", async (c, authority) => {
  let row: Record<string, unknown> | null;
  try {
    row = await c.env.DB.prepare(`SELECT ${HEALTH_REVIEW_COLUMNS} FROM conversion_health_reviews WHERE workspace_id=?1`)
      .bind(authority.workspaceId).first<Record<string, unknown>>();
  } catch {
    throw new NativeRouteError(503, "unavailable");
  }
  return c.json({
    review: healthReviewFromRow(row),
    can_review: authority.cmsCapabilities.includes("activity.replay"),
  });
}));

conversionsNativeRoutes.post("/api/admin/conversions/health-review", guarded("activity.replay", async (c, authority) => {
  const body = await readJsonBody(c.req.raw, MAX_REQUEST_BYTES);
  const nowMillis = Date.now();
  if (!isRecord(body) || Object.keys(body).length !== 1) throw new NativeRouteError(400, "invalid_request");
  const reviewedThrough = normalizeReviewedThrough(body.reviewed_through, nowMillis);
  if (reviewedThrough === undefined) throw new NativeRouteError(400, "invalid_request");
  const db = c.env.DB;
  const reviewedAt = new Date(nowMillis).toISOString();
  let row: Record<string, unknown> | null;
  try {
    // One batch: the review and its audit row are saved together or not at all.
    // Never moves back: the stored moment is the later of the saved and the given one.
    // The stored row comes back from the batch itself (RETURNING), so there is no
    // separate read that could fail after the save; the audit row records the
    // stored moment, not the requested one.
    const [saved] = await db.batch([
      db.prepare(`INSERT INTO conversion_health_reviews(workspace_id,${HEALTH_REVIEW_COLUMNS})
VALUES(?1,?2,?3,?4,1)
ON CONFLICT(workspace_id) DO UPDATE SET
  reviewed_through=max(conversion_health_reviews.reviewed_through,excluded.reviewed_through),
  reviewed_by=excluded.reviewed_by,
  reviewed_at=excluded.reviewed_at,
  row_version=conversion_health_reviews.row_version+1
RETURNING ${HEALTH_REVIEW_COLUMNS}`)
        .bind(authority.workspaceId, reviewedThrough, authority.principalId, reviewedAt),
      db.prepare(`INSERT INTO conversion_admin_action_audit(
  audit_id,workspace_id,principal_id,action,target_id,result,http_status,detail,created_at)
VALUES(?1,?2,?3,'health_review',NULL,'saved',NULL,
  (SELECT reviewed_through FROM conversion_health_reviews WHERE workspace_id=?2),?4)`)
        .bind(createUuidV7(nowMillis), authority.workspaceId, authority.principalId, Math.floor(nowMillis / 1_000)),
    ]);
    row = (saved?.results?.[0] as Record<string, unknown> | undefined) ?? null;
  } catch {
    throw new NativeRouteError(503, "unavailable");
  }
  const review = healthReviewFromRow(row);
  if (review === null) throw new NativeRouteError(503, "unavailable");
  return c.json({ review, can_review: true });
}));

// ---------------------------------------------------------------------------
// Route 3: send a test postback from the server
// ---------------------------------------------------------------------------

export interface TestPostbackRequest {
  url: URL;
  method: "GET" | "POST";
  body: Record<string, unknown> | null;
}

// Only this engine's own inbound link: https://post.kodigital.app/v1/in/<id>.
export function parseTestPostbackUrl(value: unknown): URL | undefined {
  if (typeof value !== "string" || value.length < 1 || value.length > MAX_TEST_POSTBACK_URL) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  return url.protocol === "https:" && url.hostname === TEST_POSTBACK_HOST && url.port === ""
    && url.username === "" && url.password === "" && url.hash === ""
    && INBOUND_PATH.test(url.pathname) && url.href.length <= MAX_TEST_POSTBACK_URL ? url : undefined;
}

export function parseTestPostbackRequest(value: unknown): TestPostbackRequest {
  const invalid = () => new NativeRouteError(400, "invalid_request");
  if (!isRecord(value) || !onlyKeys(value, ["url", "method", "body"])) throw invalid();
  const method = value.method ?? "GET";
  if (method !== "GET" && method !== "POST") throw invalid();
  let body: Record<string, unknown> | null = null;
  if (value.body !== undefined) {
    if (method !== "POST" || !isRecord(value.body)
        || new TextEncoder().encode(JSON.stringify(value.body)).byteLength > MAX_TEST_POSTBACK_BODY_BYTES) throw invalid();
    body = value.body;
  }
  const url = parseTestPostbackUrl(value.url);
  if (url === undefined) throw new NativeRouteError(400, "invalid_url");
  return { url, method, body };
}

// Every query value of 8+ characters (the token, click ids) is hidden from the
// summary, in both its decoded and its as-typed (encoded) form.
export function redactQueryValues(text: string, url: URL): string {
  const secrets = new Set<string>();
  for (const [, value] of url.searchParams) {
    if (value.length >= 8) {
      secrets.add(value);
      secrets.add(encodeURIComponent(value));
    }
  }
  for (const pair of url.search.replace(/^\?/, "").split("&")) {
    const raw = pair.slice(pair.indexOf("=") + 1);
    if (pair.includes("=") && raw.length >= 8) secrets.add(raw);
  }
  let result = text;
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) result = result.split(secret).join("[hidden]");
  return result;
}

async function readUpstreamText(response: Response): Promise<string> {
  if (response.body === null) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < MAX_UPSTREAM_READ_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(bytes.subarray(0, MAX_UPSTREAM_READ_BYTES));
}

type TestPostbackResult = "sending" | "accepted" | "refused" | "unreachable";

function testPostbackAudit(
  db: D1Database,
  authority: PermanentConversionsAuthority,
  request: TestPostbackRequest,
  result: TestPostbackResult,
  httpStatus: number | null,
): D1PreparedStatement {
  const nowMillis = Date.now();
  return db.prepare(`INSERT INTO conversion_admin_action_audit(
  audit_id,workspace_id,principal_id,action,target_id,result,http_status,detail,created_at)
VALUES(?1,?2,?3,'test_postback',?4,?5,?6,?7,?8)`)
    .bind(createUuidV7(nowMillis), authority.workspaceId, authority.principalId,
      request.url.pathname.slice("/v1/in/".length), result, httpStatus, request.method, Math.floor(nowMillis / 1_000));
}

conversionsNativeRoutes.post("/api/admin/conversions/test-postback", guarded("connections.manage", async (c, authority) => {
  const request = parseTestPostbackRequest(await readJsonBody(c.req.raw, MAX_TEST_POSTBACK_REQUEST_BYTES));
  // The 'sending' row comes first: if it cannot be written, nothing is sent.
  try {
    await testPostbackAudit(c.env.DB, authority, request, "sending", null).run();
  } catch {
    throw new NativeRouteError(503, "unavailable");
  }
  let upstream: Response;
  try {
    upstream = await globalThis.fetch(request.url.href, {
      method: request.method,
      redirect: "manual",
      signal: AbortSignal.timeout(TEST_POSTBACK_TIMEOUT_MS),
      ...(request.body === null ? {} : {
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request.body),
      }),
    });
  } catch {
    await testPostbackAudit(c.env.DB, authority, request, "unreachable", null).run().catch(() => undefined);
    throw new NativeRouteError(502, "postback_unreachable");
  }
  // An answer came back: it is recorded as accepted or refused with its status
  // even when its text cannot be read (the summary is then empty).
  const text = await readUpstreamText(upstream).catch(() => "");
  // The outcome row is best effort: the postback has already gone out, and the
  // 'sending' row already records who sent it, where and when.
  await testPostbackAudit(c.env.DB, authority, request, upstream.ok ? "accepted" : "refused",
    Math.min(599, Math.max(100, upstream.status))).run().catch(() => undefined);
  // Redact before cutting, so a token split at the cut can never leak a prefix.
  return c.json({
    status: upstream.status,
    ok: upstream.ok,
    summary: redactQueryValues(text, request.url).slice(0, SUMMARY_CHARS),
  });
}));
