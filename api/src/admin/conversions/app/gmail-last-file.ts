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
  source_changed_reading_starts_from_newest_email: "You changed the label or sender, so reading starts from the newest email.",
});

// Engine codes (kodigital-conversions packages/source-gmail). Any other code
// gets the general sentence below; the code itself is never shown.
export const GMAIL_PULL_ERROR_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  GMAIL_SIGN_IN_EXPIRED: "Google sign-in expired or was removed. Click Sign in with Google again.",
  GMAIL_SIGN_IN_REJECTED: "Google refused the sign-in. Sign in with Google again and allow reading mail.",
  GMAIL_CREDENTIAL_INVALID: "The saved Google sign-in can't be used. Sign in with Google again.",
  GMAIL_CONFIG_INVALID: "Some settings are not valid. Check the settings above and save again.",
  GMAIL_LABEL_NOT_FOUND: "This Gmail label was not found in the mailbox. Check the label name.",
  GMAIL_NO_MATCHING_EMAIL: "No email under this label matches the sender and subject set here.",
  GMAIL_NO_MATCHING_ATTACHMENT: "The newest matching email has no attachment with a matching name.",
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
});

const FAILED_FALLBACK = "The last file could not be read. Check the settings above and try again.";

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function count(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("en-US") : "—";
}

function megabytes(value: unknown): string | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? `${(value / 1_048_576).toFixed(1)} MB`
    : null;
}

function when(value: unknown): string {
  const raw = text(value);
  if (raw === null) return "—";
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? raw : date.toLocaleString();
}

function errorText(value: unknown): string {
  const code = text(value);
  return code !== null && Object.hasOwn(GMAIL_PULL_ERROR_MESSAGES, code)
    ? GMAIL_PULL_ERROR_MESSAGES[code] as string
    : FAILED_FALLBACK;
}

export function gmailLastFileView(lastPull: unknown): GmailLastFileView {
  if (!isRecord(lastPull)) return { empty: true, rows: [], tone: "unknown", statusText: "No file read yet.", detail: "", notice: "" };
  const name = text(lastPull.attachment_name);
  const size = megabytes(lastPull.file_bytes);
  const file = name !== null && size !== null ? `${name} (${size})` : name ?? size ?? "—";
  let tone: GmailLastFileTone = "unknown";
  let statusText = "Not known yet.";
  let detail = "";
  if (lastPull.status === "deferred") {
    tone = "waiting";
    statusText = "Waiting, will retry";
    detail = "Not enough time in the last check; the file is read on the next one.";
  } else if (lastPull.status === "changed" || lastPull.status === "unchanged") {
    tone = "healthy";
    statusText = "Healthy";
  } else if (lastPull.status === "blocked") {
    tone = "blocked";
    statusText = "Stopped at one email";
    const at = when(lastPull.message_received_at);
    const problem = errorText(lastPull.error_code).replace(/\.$/u, "");
    detail = `Reading stopped at the email received ${at === "—" ? "at an unknown time" : at}${name === null ? "" : ` (${name})`}: ${problem}. `
      + "Fix the problem (for example raise the file size limit) and it is retried, or remove the Gmail label from that email to continue without it.";
  } else if (lastPull.status === "failed") {
    tone = "failed";
    statusText = errorText(lastPull.error_code);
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
