const API_PREFIX = "/api/admin/conversions/v1";
const UI_CONTEXT_PATH = "/api/admin/conversions/ui-context";
const META_PROVIDER_PATH = /^\/api\/admin\/conversions\/provider-connections\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(?:meta|platform\/(?:google_data_manager|taboola|outbrain|newsbreak|generic_https))$/u;
const APPROVAL_HEALTH_PATH = "/api/admin/conversions/provider-approval-health";
// CMS-only JSON routes (not proxied to Core), each with the only methods it accepts.
const NATIVE_PATH_METHODS: Readonly<Record<string, ReadonlyArray<string>>> = Object.freeze({
  "/api/admin/conversions/double-count-check": ["POST"],
  "/api/admin/conversions/health-review": ["GET", "POST"],
  "/api/admin/conversions/test-postback": ["POST"],
});
// POSTs that only read (nothing to repeat safely): sent without an
// idempotency key, so nothing is remembered per call. The double-count check
// runs on every Flow edit; a remembered key per edit would pile up forever.
const READ_ONLY_POST_PATHS: ReadonlySet<string> = new Set(["/api/admin/conversions/double-count-check"]);
/** Flow publish refused (error.reason, or a publish-review blocker): a Gmail inbox input's identity is not its stable record ID columns. */
export const GMAIL_IDENTITY_SENTENCE = "For a Gmail inbox source, the conversion's identity must use the source's stable record ID columns (for example click_id), so a repeated row is counted once.";
/** Plain-English messages for the service's error reasons (error.reason) on a draft save. */
export const ERROR_REASON_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  visitor_lookup_consent_required: "Tick the consent box in 'Find our visitor' to send visitor details to Facebook.",
  time_timezone_invalid: "Choose a time zone from the list.",
  value_field_not_numeric: "The value field must be an amount. Pick it again so we read it as an amount.",
  report_query_disabled: "Reports are switched off right now. Ask an admin to turn reporting on.",
  report_data_not_ready: "Report data is not ready yet. The reporting tables are still being set up.",
  report_query_timeout: "The report took too long. Try a shorter date range or fewer columns.",
  report_query_too_large: "This report reads too much data. Try a shorter date range or add a filter.",
  report_data_changed: "New data arrived while the report ran. Run it again.",
  report_query_unavailable: "The report service is unavailable. Try again in a few minutes.",
  recipient_domain_not_allowed: "Reports can only be emailed to approved company addresses (by default @kodigital.io).",
  recipient_email_invalid: "Enter a valid email address.",
  recipient_address_mismatch: "This recipient already uses a different email address. Add the new address as a new recipient.",
  recipient_already_verified: "This address is already confirmed.",
  recipient_archived: "This recipient was removed. Add the address again as a new recipient.",
  recipient_code_recently_sent: "A code was sent less than a minute ago. Check your inbox, then try again.",
  recipient_code_locked: "Too many wrong codes. This code is locked: send a new code, then type the newest one.",
  gmail_row_id_not_event_identity: GMAIL_IDENTITY_SENTENCE,
  // Gmail inbox settings refused on save (engine packages/source-gmail/config.mjs).
  label_name_invalid: "Enter the Gmail label name (up to 225 characters, no spaces at the start or end).",
  sender_email_invalid: "Enter one sender email address, for example reports@partner.com, or leave it blank.",
  subject_contains_invalid: "The subject text must be 200 characters or fewer, with no spaces at the start or end. Leave it blank for any subject.",
  attachment_name_pattern_invalid: "Enter an attachment name of up to 128 characters, with no / or \\ and at most three *, for example *.csv.",
  file_choice_invalid: "Choose \"Newest file only\" for Which file to process.",
  delimiter_invalid: "The CSV delimiter must be one character, for example a comma. A quote mark is not allowed.",
  header_row_invalid: "The header row must be a whole number from 1 to 1000.",
  stable_row_id_fields_invalid: "Enter 1 to 8 different stable record ID column names, each up to 128 characters.",
  max_file_bytes_invalid: "The largest file must be a whole number of bytes from 1 to 41943040 (40 MB).",
  mailbox_email_invalid: "This mailbox and sender are not on the approved list. Ask an engineer to add them, or leave Company mailbox empty and use Sign in with Google.",
  late_after_minutes_invalid: "Warn if no new report must be a whole number of minutes from 15 to 10080 (7 days).",
  config_invalid: "Some settings are not valid. Check the settings and save again.",
  stable_row_id_field_use_column_position_name_like_col_b: "This column name has no Latin letters or digits. Use its position name instead: col_A for the first column, col_B for the second, and so on.",
  // Only when the service names this reason; any other 503 keeps the general text.
  recipient_code_email_failed: "The confirmation email could not be sent, so that code was cancelled. Try again in a minute. If it keeps failing, ask an engineer to check the report email sender.",
});

/** Plain-English text for 409 codes that are not "this item changed": the user's edits stay on screen. */
export const CONFLICT_CODE_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  sign_in_required: "Sign in with Google first, then save again.",
  credential_alias_inactive: "The saved sign-in or key for this platform is switched off. Turn it back on, then save again.",
});

/** The confirmation email for a recipient could not be sent (error.reason recipient_code_email_failed); the code was cancelled. */
export const RECIPIENT_CODE_EMAIL_FAILED = ERROR_REASON_MESSAGES.recipient_code_email_failed as string;
const pendingIdempotencyKeys = new Map<string, string>();
let fallbackSequence = 0;

export class ConversionsApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** The service's error.reason, when it gave one; "" otherwise. */
  readonly reason: string;

  constructor(status: number, code: string, message: string, reason = "") {
    super(message);
    this.name = "ConversionsApiError";
    this.status = status;
    this.code = code;
    this.reason = reason;
  }
}

function stableKey(action: string): string {
  const existing = pendingIdempotencyKeys.get(action);
  if (existing !== undefined) return existing;
  fallbackSequence += 1;
  const generated = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `ko-local-${Date.now().toString(36)}-${fallbackSequence.toString(36)}`;
  pendingIdempotencyKeys.set(action, generated);
  return generated;
}

/** Plain-English text for a refused (403) action, chosen by the action key's prefix. */
export function forbiddenMessage(action: string): string {
  if (action.startsWith("ownership.release")) return "Only the accountable owner can release ownership.";
  if (action.startsWith("ownership.activate") || action.startsWith("ownership.correct")) {
    return "Only the accountable owner can change offer ownership.";
  }
  return "You do not have permission for this action. Ask the accountable owner.";
}

function requirePath(path: string, method: string): string {
  const nativeMethods = Object.hasOwn(NATIVE_PATH_METHODS, path) ? NATIVE_PATH_METHODS[path] : undefined;
  if (nativeMethods !== undefined) {
    if (!nativeMethods.includes(method)) {
      throw new ConversionsApiError(0, "invalid_path", "The requested local API path is invalid.");
    }
    return path;
  }
  const metaProviderPath = META_PROVIDER_PATH.test(path);
  // The provider sending-settings paths accept only GET and PUT; PUT is accepted nowhere else.
  if (metaProviderPath ? method !== "GET" && method !== "PUT" : method === "PUT") {
    throw new ConversionsApiError(0, "invalid_path", "The requested local API path is invalid.");
  }
  if (path === APPROVAL_HEALTH_PATH && method !== "GET") {
    throw new ConversionsApiError(0, "invalid_path", "The requested local API path is invalid.");
  }
  if (!path.startsWith(`${API_PREFIX}/`) && path !== API_PREFIX && path !== UI_CONTEXT_PATH && !metaProviderPath
      && path !== APPROVAL_HEALTH_PATH) {
    throw new ConversionsApiError(0, "invalid_path", "The requested local API path is invalid.");
  }
  const parsed = new URL(path, "https://local.kodigital.invalid");
  if (parsed.origin !== "https://local.kodigital.invalid" || parsed.pathname.includes("..")) {
    throw new ConversionsApiError(0, "invalid_path", "The requested local API path is invalid.");
  }
  return `${parsed.pathname}${parsed.search}`;
}

export async function requestConversionsApi<T>(
  action: string,
  path: string,
  options: { method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const mutation = method !== "GET" && !(method === "POST" && READ_ONLY_POST_PATHS.has(path));
  const headers = new Headers({ Accept: "application/json" });
  if (method !== "GET") headers.set("Content-Type", "application/json");
  if (mutation) headers.set("Idempotency-Key", stableKey(action));
  let response: Response;
  try {
    response = await fetch(requirePath(path, method), {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      redirect: "error",
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ConversionsApiError(0, "dependency_unavailable", "The local service is unavailable. Try again.");
  }
  const contentType = response.headers.get("content-type") ?? "";
  let payload: unknown = null;
  if (response.status !== 204) {
    try {
      payload = contentType.includes("application/json") ? await response.json() : await response.text();
    } catch {
      throw new ConversionsApiError(response.status, "invalid_response", "The service returned an unreadable response.");
    }
  }
  if (!response.ok) {
    const candidate = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
    const nestedError = candidate.error && typeof candidate.error === "object"
      ? candidate.error as Record<string, unknown>
      : null;
    const code = typeof nestedError?.code === "string"
      ? nestedError.code
      : typeof candidate.error_code === "string"
        ? candidate.error_code
        : typeof candidate.error === "string" ? candidate.error : "request_failed";
    const serviceMessage = typeof nestedError?.message === "string" ? nestedError.message : null;
    const reason = typeof nestedError?.reason === "string" ? nestedError.reason : "";
    throw new ConversionsApiError(
      response.status,
      code,
      Object.hasOwn(ERROR_REASON_MESSAGES, reason)
        ? ERROR_REASON_MESSAGES[reason] as string
        : response.status === 403
          ? forbiddenMessage(action)
        : code === "connection_name_taken"
          ? "A connection with this name already exists. Choose another name."
        : Object.hasOwn(CONFLICT_CODE_MESSAGES, code)
          ? CONFLICT_CODE_MESSAGES[code] as string
        : response.status === 409 || response.status === 412 || code === "resource_changed"
          ? "This item changed. Refresh it before trying again."
          : code === "precondition_failed"
            ? "A required readiness check blocked this action. Review the emergency stop, ownership, and Connection test status."
          : serviceMessage ?? "The request could not be completed. Try again.",
      reason,
    );
  }
  if (mutation) pendingIdempotencyKeys.delete(action);
  return payload as T;
}

export function clearCompletedIdempotencyKey(action: string): void {
  pendingIdempotencyKeys.delete(action);
}

/** How many keys are remembered for retries (for tests). */
export function pendingIdempotencyKeyCount(): number {
  return pendingIdempotencyKeys.size;
}

// ---------------------------------------------------------------------------
// Manual upload (partner report files).
// The CMS proxy only carries small JSON bodies, so the file bytes go straight
// from the browser to the public upload ingress with a one-time ticket.
// ---------------------------------------------------------------------------

const UPLOADS_PATH = `${API_PREFIX}/uploads`;
const UPLOAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const UPLOAD_URL_PATH = /\/v1\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const UPLOAD_MAX_BYTES = 20_971_520;
export const UPLOAD_MEDIA_TYPES: Readonly<Record<"csv" | "json" | "xlsx", string>> = Object.freeze({
  csv: "text/csv",
  json: "application/json",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
});

export interface UploadInitBody {
  readonly connection_id: string;
  readonly filename: string;
  readonly media_type: string;
  readonly byte_count: number;
  readonly checksum: string;
}

function uploadIdPath(uploadId: string, suffix = ""): string {
  if (!UPLOAD_ID.test(uploadId)) {
    throw new ConversionsApiError(0, "invalid_path", "The requested local API path is invalid.");
  }
  return `${UPLOADS_PATH}/${uploadId}${suffix}`;
}

// A refusal (4xx) is final for that attempt, so the next try gets a fresh
// idempotency key. Network and server errors keep the key so a retry can
// never send the same file twice.
async function uploadMutation<T>(action: string, path: string, body: unknown): Promise<T> {
  try {
    return await requestConversionsApi<T>(action, path, { method: "POST", body });
  } catch (error) {
    if (error instanceof ConversionsApiError && error.status >= 400 && error.status < 500) {
      clearCompletedIdempotencyKey(action);
    }
    throw error;
  }
}

export function listUploads(connectionId: string, cursor: string | null = null, signal?: AbortSignal): Promise<unknown> {
  const query = new URLSearchParams({ connection_id: connectionId, limit: "50" });
  if (cursor) query.set("cursor", cursor);
  return requestConversionsApi<unknown>(`uploads.list:${connectionId}`, `${UPLOADS_PATH}?${query}`, { signal });
}

export function initUpload(body: UploadInitBody): Promise<unknown> {
  return uploadMutation<unknown>(
    `uploads.init:${body.connection_id}:${body.checksum}:${body.byte_count}`,
    `${UPLOADS_PATH}/init`,
    body,
  );
}

/** The dry run: reads the uploaded file and reports what would be sent. Nothing is sent. */
export function checkUpload(uploadId: string, checksum: string): Promise<unknown> {
  return uploadMutation<unknown>(`uploads.complete:${uploadId}`, uploadIdPath(uploadId, "/complete"), { checksum });
}

export function confirmUpload(uploadId: string, checksum: string, validRows: number): Promise<unknown> {
  return uploadMutation<unknown>(
    `uploads.confirm:${uploadId}`,
    uploadIdPath(uploadId, "/confirm"),
    { checksum, valid_rows: validRows },
  );
}

export function readUpload(uploadId: string, signal?: AbortSignal): Promise<unknown> {
  return requestConversionsApi<unknown>(`uploads.read:${uploadId}`, uploadIdPath(uploadId), { signal });
}

const INGRESS_ERROR_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  ticket_invalid: "The upload link is not valid any more. Choose the file again.",
  ticket_expired: "The upload link expired. Choose the file again.",
  ticket_used: "This upload link was already used. Choose the file again.",
  file_too_large: "The file is bigger than 20 MB.",
  length_mismatch: "The file changed while it was being sent. Choose it again.",
  checksum_mismatch: "The file changed while it was being sent. Choose it again.",
  ingress_paused: "Uploads are paused right now. Try again later.",
  origin_not_allowed: "Uploads are not allowed from this page.",
});

/** The public upload ingress; the page's connect-src allows only this host. */
export const UPLOAD_HOST = "post.kodigital.app";

/** Only an https link on UPLOAD_HOST with the path /v1/uploads/<id> (no port, credentials, query or fragment) is allowed. */
export function isAllowedUploadUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return parsed.protocol === "https:" && parsed.hostname === UPLOAD_HOST && parsed.port === ""
    && parsed.username === "" && parsed.password === ""
    && parsed.search === "" && parsed.hash === "" && UPLOAD_URL_PATH.test(parsed.pathname);
}

export interface UploadPutResult {
  readonly upload_id: string;
  readonly state: string;
  readonly byte_count: number;
  readonly checksum: string;
}

// The worker type library has no XMLHttpRequest, so describe the part we use.
// XMLHttpRequest (not fetch) is needed to report upload progress.
interface UploadXhr {
  status: number;
  responseText: string;
  upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null };
  onload: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
  open(method: string, url: string): void;
  setRequestHeader(name: string, value: string): void;
  send(body: Blob): void;
}

/** PUT the file bytes straight to the upload ingress, reporting progress from 0 to 1. */
export function putUploadFile(
  url: string,
  ticket: string,
  file: Blob,
  mediaType: string,
  onProgress?: (fraction: number) => void,
): Promise<UploadPutResult> {
  if (!isAllowedUploadUrl(url)) {
    return Promise.reject(new ConversionsApiError(0, "invalid_upload_url", "The service returned an upload link we cannot use."));
  }
  return new Promise((resolve, reject) => {
    const Xhr = (globalThis as unknown as { XMLHttpRequest?: new () => UploadXhr }).XMLHttpRequest;
    if (Xhr === undefined) {
      reject(new ConversionsApiError(0, "upload_unsupported", "This browser cannot upload files."));
      return;
    }
    const request = new Xhr();
    request.open("PUT", url);
    request.setRequestHeader("Authorization", `Bearer ${ticket}`);
    request.setRequestHeader("Content-Type", mediaType);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress?.(Math.min(1, event.loaded / event.total));
    };
    request.onload = () => {
      let payload: unknown = null;
      try {
        payload = typeof request.responseText === "string" && request.responseText !== ""
          ? JSON.parse(request.responseText) : null;
      } catch {
        payload = null;
      }
      const record = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
      if (request.status >= 200 && request.status < 300) {
        if (typeof record.upload_id !== "string" || typeof record.state !== "string") {
          reject(new ConversionsApiError(request.status, "invalid_response", "The upload service returned an unreadable response."));
          return;
        }
        onProgress?.(1);
        resolve(record as unknown as UploadPutResult);
        return;
      }
      const nested = record.error && typeof record.error === "object" ? record.error as Record<string, unknown> : {};
      const code = typeof nested.code === "string" ? nested.code : "upload_failed";
      reject(new ConversionsApiError(
        request.status,
        code,
        Object.hasOwn(INGRESS_ERROR_MESSAGES, code)
          ? INGRESS_ERROR_MESSAGES[code] as string
          : "The file could not be sent. Try again.",
      ));
    };
    request.onerror = () => reject(new ConversionsApiError(0, "upload_network_error", "The file could not be sent. Check your connection and try again."));
    request.onabort = () => reject(new ConversionsApiError(0, "upload_aborted", "The upload was stopped."));
    request.send(file);
  });
}
