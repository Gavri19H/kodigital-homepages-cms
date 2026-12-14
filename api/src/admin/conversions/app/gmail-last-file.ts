// The "Latest report file" panel of a Gmail inbox source. The engine sends
// `last_pull` on the connection detail (null before the first file). Older
// engine builds leave it out, and any field may be missing, so every value is
// read defensively and shown as "—" when absent.
import { isRecord } from "./product-state";

export type GmailLastFileTone = "healthy" | "waiting" | "failed" | "blocked" | "unknown";

export interface GmailLastFileView {
  /** True when no file has been read yet (null, missing or not an object). */
  readonly empty: boolean;
  readonly rows: ReadonlyArray<{ readonly label: string; readonly value: string }>;
  readonly tone: GmailLastFileTone;
  readonly statusText: string;
  /** A second plain sentence under the status, or "". */
  readonly detail: string;
  /** A note from the engine about this read, or "". */
  readonly notice: string;
}

const NOTICE_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  stopped_email_no_longer_matches: "The stopped email no longer matches your settings, so it was passed over.",
  no_new_report_email: "No new report email has arrived for a while. Check the sender, subject or file name.",
  mailbox_changed: "The mailbox changed, so reading starts from its newest report email.",
});

const OUR_SIDE_RETRY = "A problem on our side; it is tried again on the next check.";
const SIGN_IN_TO_CONNECT = "Sign in with Google to connect the mailbox.";
const TEMPORARILY_UNAVAILABLE = "Temporarily unavailable; it will try again on the next check.";

// Engine codes (kodigital-conversions packages/source-gmail). Any other code
// gets the general sentence below; the code itself is never shown.
export const GMAIL_PULL_ERROR_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  GMAIL_SIGN_IN_EXPIRED: "Google sign-in expired or was removed. Click Sign in with Google again.",
  GMAIL_SIGN_IN_REJECTED: "Google refused the sign-in. Sign in with Google again and allow reading mail.",
  GMAIL_CREDENTIAL_INVALID: "The saved Google sign-in can't be used. Sign in with Google again.",
  GMAIL_SERVICE_ACCOUNT_NOT_CONFIGURED: "The company Google account is not set up yet. Contact support.",
  GMAIL_SERVICE_ACCOUNT_DENIED: "Google refused access to this mailbox through the company account. Check the address, or ask the Google admin to allow it.",
  GMAIL_SERVICE_ACCOUNT_DOMAIN_DENIED: "This mailbox and sender are not on the approved list, so it cannot be read. Contact support.",
  GMAIL_CONFIG_INVALID: "Some settings are not valid. Check the settings above and save again.",
  GMAIL_LABEL_NOT_FOUND: "This Gmail label was not found in the mailbox. Check the label name.",
  GMAIL_NO_MATCHING_EMAIL: "No email under this label matches the sender and subject set here.",
  GMAIL_NO_MATCHING_ATTACHMENT: "The newest matching email has no attachment with a matching name.",
  GMAIL_NO_NEW_REPORT_EMAIL: "No new report email has arrived for a while. Check the sender, subject or file name.",
  GMAIL_FILE_TOO_MANY_PAGES: "The file is too wide or too large to read.",
  GMAIL_FILE_TOO_LARGE: "The newest file is bigger than the largest file allowed, so it was not read.",
  GMAIL_CSV_UNREADABLE: "The newest file could not be read as a CSV file. Check the delimiter and header row.",
  GMAIL_ROW_LIMIT: "The newest file has too many rows to read.",
  GMAIL_STABLE_ID_COLUMN_MISSING: "The newest file has no column with the stable record ID name set here.",
  GMAIL_STABLE_ID_EMPTY: "Some rows in the newest file have an empty stable record ID.",
  GMAIL_DUPLICATE_ROW_ID: "Two rows in the newest file have the same stable record ID.",
  GMAIL_BACKLOG_TOO_LARGE: "Too many new report emails are waiting to be read in order, so reading did not start. Remove the Gmail label from the older emails you do not need, or change the label or sender to start again from the newest email.",
  GMAIL_ATTACHMENT_INVALID: "The attachment could not be downloaded from Gmail. It is tried again on the next check.",
  GMAIL_PULL_FAILED: "Reading the mailbox failed. It is tried again on the next check.",
  GMAIL_PULL_REQUEST_INVALID: "Something went wrong on our side while reading the mailbox. If it keeps happening, ask an engineer to check the Gmail source.",
  GMAIL_PULL_RESULT_INVALID: "Something went wrong on our side while reading the file. If it keeps happening, ask an engineer to check the Gmail source.",
  GMAIL_PULL_STREAM_INVALID: "Something went wrong on our side while reading the file. If it keeps happening, ask an engineer to check the Gmail source.",
  SPREADSHEET_CREDENTIAL_MISSING: SIGN_IN_TO_CONNECT,
  SPREADSHEET_CREDENTIAL_UNAVAILABLE: SIGN_IN_TO_CONNECT,
  SPREADSHEET_PULL_UNAVAILABLE: TEMPORARILY_UNAVAILABLE,
  SPREADSHEET_SOURCE_PULL_DISABLED: "Reading sources is switched off right now. It starts again when it is switched back on.",
  PROVIDER_UNAVAILABLE: TEMPORARILY_UNAVAILABLE,
  PROVIDER_TIMEOUT: "Google took too long to answer. It will try again on the next check.",
  PROVIDER_RESPONSE_INVALID: "Google gave an unexpected answer. It will try again on the next check.",
  // Shared with the spreadsheet sources (packages/source-spreadsheet/pull-common.mjs, apps/core/src/source-spreadsheet-pull.mjs).
  PROVIDER_RATE_LIMITED: "Google is limiting requests; it will try again on the next check.",
  PROVIDER_ACCESS_DENIED: "Google refused access. Click Sign in with Google again.",
  PROVIDER_RESOURCE_NOT_FOUND: "Google could not find the email or file. Check the Gmail label and try again.",
  PROVIDER_REQUEST_REJECTED: "Google refused the request. Check the settings above and save again.",
  PROVIDER_REDIRECT_DENIED: "Google sent us to another address, which is not allowed. It will try again on the next check.",
  PROVIDER_RESPONSE_TOO_LARGE: "Google's answer was larger than our internal limit. If this keeps happening, contact support.",
  // The engine's pull runner (apps/core/src/source-pull-runtime.mjs).
  SOURCE_PULL_TIME_BUDGET: OUR_SIDE_RETRY,
  SOURCE_PULL_PAGE_INVALID: OUR_SIDE_RETRY,
  SOURCE_PULL_RUN_WRITE_FAILED: OUR_SIDE_RETRY,
  SOURCE_PULL_ENQUEUE_FAILED: OUR_SIDE_RETRY,
  SOURCE_PULL_FAILED: OUR_SIDE_RETRY,
  SOURCE_PULL_ADAPTER_UNSUPPORTED: OUR_SIDE_RETRY,
  SOURCE_PULL_CURSOR_INVALID: OUR_SIDE_RETRY,
  SOURCE_PULL_STALE_CURSOR: OUR_SIDE_RETRY,
  SOURCE_PULL_INPUT_INVALID: OUR_SIDE_RETRY,
  SOURCE_PULL_BUSY: "The previous check was still running; it is tried again on the next check.",
  SOURCE_PULL_PAUSED: "Reading this source is paused right now. It starts again when it is switched back on.",
  SOURCE_PULL_DISABLED: "Reading sources is switched off right now. It starts again when it is switched back on.",
  SOURCE_PULL_CONNECTION_CONFIG_INVALID: "Some settings of this connection are not valid. Check the settings above and save again.",
  SOURCE_PULL_CONNECTION_NOT_READY: "This connection is not ready to be read yet. Sign in with Google and run the connection test.",
  SOURCE_PULL_FLOW_NOT_READY: "The Flow that uses this source is not turned on yet.",
  SPREADSHEET_HOST_DENIED: "The address Google gave for the file is not allowed. If it keeps happening, ask an engineer to check the Gmail source.",
  SPREADSHEET_CONNECTION_NOT_FOUND: "This connection was not found. Refresh the page.",
  SPREADSHEET_PULL_FAILED: "Reading the mailbox failed. It is tried again on the next check.",
  SPREADSHEET_PULL_RESULT_INVALID: "Something went wrong on our side while reading the file. If it keeps happening, ask an engineer to check the Gmail source.",
  SPREADSHEET_PROVIDER_INVALID: "Something went wrong on our side while reading the mailbox. If it keeps happening, ask an engineer to check the Gmail source.",
  SPREADSHEET_CONFIG_INVALID: "Some settings are not valid. Check the settings above and save again.",
  SPREADSHEET_RANGE_INVALID: "Some settings are not valid. Check the settings above and save again.",
  SPREADSHEET_HEADER_MISSING: "The file has no header row at the row number set here. Check the header row.",
  SPREADSHEET_HEADER_INVALID: "A column name in the header row can't be read. Check the header row.",
  SPREADSHEET_HEADER_DUPLICATE: "Two columns in the header row have the same name.",
  SPREADSHEET_ROW_LIMIT: "The file has too many rows to read.",
  SPREADSHEET_COLUMN_LIMIT: "The file has too many columns to read.",
  SPREADSHEET_CELL_LIMIT: "The file has too many values to read.",
  SPREADSHEET_CELL_INVALID: "A value in the file can't be read.",
  SPREADSHEET_FIELD_TOO_LARGE: "A value in the file is too long to read.",
  SPREADSHEET_STABLE_ID_COLUMN_MISSING: "The file has no column with the stable record ID name set here.",
  SPREADSHEET_STABLE_ID_EMPTY: "Some rows in the file have an empty stable record ID.",
  DUPLICATE_RECORD_ID: "Two rows in the file have the same stable record ID.",
});

const COMPANY_ACCOUNT_REFUSED = "Google refused the company account for this mailbox. Contact support.";

// With a company mailbox no one signs in, so every sentence that points to
// "Sign in with Google" is replaced here.
const COMPANY_MAILBOX_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  GMAIL_SIGN_IN_EXPIRED: COMPANY_ACCOUNT_REFUSED,
  GMAIL_SIGN_IN_REJECTED: COMPANY_ACCOUNT_REFUSED,
  GMAIL_CREDENTIAL_INVALID: COMPANY_ACCOUNT_REFUSED,
  PROVIDER_ACCESS_DENIED: COMPANY_ACCOUNT_REFUSED,
  SPREADSHEET_CREDENTIAL_MISSING: COMPANY_ACCOUNT_REFUSED,
  SPREADSHEET_CREDENTIAL_UNAVAILABLE: COMPANY_ACCOUNT_REFUSED,
  SOURCE_PULL_CONNECTION_NOT_READY: "This connection is not ready to be read yet. Run the connection test.",
});

/** Company Google account codes: on a stopped email only support can help, so no label advice. */
const SERVICE_ACCOUNT_CODES: ReadonlySet<string> = new Set([
  "GMAIL_SERVICE_ACCOUNT_NOT_CONFIGURED", "GMAIL_SERVICE_ACCOUNT_DENIED", "GMAIL_SERVICE_ACCOUNT_DOMAIN_DENIED",
]);

const FAILED_FALLBACK = "The last file could not be read. It is tried again on the next check; if this keeps happening, contact support.";

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function count(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("en-US") : "—";
}

function fileSize(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  if (value < 1_024) return `${value} ${value === 1 ? "byte" : "bytes"}`;
  // Under 0.1 MB the size is shown in KB, so a small file never reads "0.0 MB".
  return value < 104_858 ? `${(value / 1_024).toFixed(1)} KB` : `${(value / 1_048_576).toFixed(1)} MB`;
}

function when(value: unknown): string {
  const raw = text(value);
  if (raw === null) return "—";
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? raw : date.toLocaleString();
}

/**
 * Codes the engine sends as permanent (its 'permanent' call sites in packages/source-gmail and
 * apps/core/src/source-gmail-pull.mjs): only these get the "fix it or remove the label" advice.
 * Every other code, known or not, is retried by the engine.
 */
export const GMAIL_PERMANENT_CODES: ReadonlySet<string> = new Set([
  "GMAIL_BACKLOG_TOO_LARGE", "GMAIL_CONFIG_INVALID", "GMAIL_CREDENTIAL_INVALID", "GMAIL_CSV_UNREADABLE",
  "GMAIL_DUPLICATE_ROW_ID", "GMAIL_FILE_TOO_LARGE", "GMAIL_FILE_TOO_MANY_PAGES", "GMAIL_LABEL_NOT_FOUND",
  "GMAIL_PULL_REQUEST_INVALID", "GMAIL_ROW_LIMIT", "GMAIL_SERVICE_ACCOUNT_DENIED", "GMAIL_SERVICE_ACCOUNT_DOMAIN_DENIED",
  "GMAIL_SERVICE_ACCOUNT_NOT_CONFIGURED", "GMAIL_STABLE_ID_COLUMN_MISSING", "GMAIL_STABLE_ID_EMPTY",
]);

function errorText(value: unknown, companyMailbox: boolean): string {
  const code = text(value);
  if (code !== null && companyMailbox && Object.hasOwn(COMPANY_MAILBOX_MESSAGES, code)) return COMPANY_MAILBOX_MESSAGES[code] as string;
  if (code !== null && Object.hasOwn(GMAIL_PULL_ERROR_MESSAGES, code)) return GMAIL_PULL_ERROR_MESSAGES[code] as string;
  return code !== null && code.endsWith("_UNAVAILABLE") ? TEMPORARILY_UNAVAILABLE : FAILED_FALLBACK;
}

/** companyMailbox: the connection reads a company mailbox (mailbox_email is saved), so no message asks for a sign-in. */
export function gmailLastFileView(lastPull: unknown, companyMailbox = false): GmailLastFileView {
  if (!isRecord(lastPull)) return { empty: true, rows: [], tone: "unknown", statusText: "No file read yet.", detail: "", notice: "" };
  const name = text(lastPull.attachment_name);
  const size = fileSize(lastPull.file_bytes);
  const file = name !== null && size !== null ? `${name} (${size})` : name ?? size ?? "—";
  let tone: GmailLastFileTone = "unknown";
  let statusText = "Not known yet.";
  let detail = "";
  if (lastPull.status === "deferred") {
    tone = "waiting";
    statusText = "Waiting, will retry";
    detail = "Not enough time in the last check; the file is read on the next one.";
  } else if ((lastPull.status === "changed" || lastPull.status === "unchanged") && lastPull.notice === "no_new_report_email") {
    tone = "waiting";
    statusText = "No new report";
  } else if (lastPull.status === "changed" || lastPull.status === "unchanged") {
    tone = "healthy";
    statusText = "Healthy";
  } else if (lastPull.status === "blocked") {
    tone = "blocked";
    statusText = "Stopped at one email";
    const at = when(lastPull.message_received_at);
    const problem = errorText(lastPull.error_code, companyMailbox).replace(/\.$/u, "");
    const advice = typeof lastPull.error_code === "string" && SERVICE_ACCOUNT_CODES.has(lastPull.error_code)
      ? (problem.endsWith("Contact support") ? "" : "Contact support.")
      : typeof lastPull.error_code !== "string" || !GMAIL_PERMANENT_CODES.has(lastPull.error_code)
      ? "It keeps retrying. If this goes on for more than a day, contact support."
      : lastPull.error_code === "GMAIL_FILE_TOO_MANY_PAGES" || lastPull.error_code === "GMAIL_ROW_LIMIT"
        ? "No setting can fix this. Ask the partner for a smaller file, or remove the Gmail label from that email to continue without it."
        : (lastPull.error_code === "GMAIL_FILE_TOO_LARGE"
          ? "Fix the problem (for example raise the file size limit) and it is retried, "
          : "Fix the problem and it is retried, ")
          + "or remove the Gmail label from that email to continue without it.";
    detail = `Reading stopped at the email received ${at === "—" ? "at an unknown time" : at}${name === null ? "" : ` (${name})`}: ${problem}.${advice === "" ? "" : ` ${advice}`}`;
  } else if (lastPull.status === "failed") {
    tone = "failed";
    statusText = errorText(lastPull.error_code, companyMailbox);
  }
  return {
    empty: false,
    rows: [
      { label: "Last file", value: file },
      { label: "Received", value: when(lastPull.message_received_at) },
      { label: "Rows in file", value: count(lastPull.rows_in_file) },
      { label: "Pieces", value: count(lastPull.page_count) },
      { label: "New or changed", value: count(lastPull.new_or_changed_rows) },
      { label: "Already counted", value: count(lastPull.unchanged_rows) },
    ],
    tone,
    statusText,
    detail,
    notice: typeof lastPull.notice === "string" && Object.hasOwn(NOTICE_MESSAGES, lastPull.notice)
      ? NOTICE_MESSAGES[lastPull.notice] as string
      : "",
  };
}
