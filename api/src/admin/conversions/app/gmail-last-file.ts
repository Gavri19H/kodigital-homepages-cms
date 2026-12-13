// The "Latest report file" panel of a Gmail inbox source. The engine sends
// `last_pull` on the connection detail (null before the first file). Older
// engine builds leave it out, and any field may be missing, so every value is
// read defensively and shown as "—" when absent.
import { isRecord } from "./product-state";

export type GmailLastFileTone = "healthy" | "failed" | "unknown";

export interface GmailLastFileView {
  /** True when no file has been read yet (null, missing or not an object). */
  readonly empty: boolean;
  readonly rows: ReadonlyArray<{ readonly label: string; readonly value: string }>;
  readonly tone: GmailLastFileTone;
  readonly statusText: string;
}

export const GMAIL_PULL_ERROR_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  connection_credential_missing: "Nobody has signed in to the mailbox yet. Use \"Sign in with Google\" in Authentication.",
  connection_credential_invalid: "The Google sign-in no longer works. Sign in with Google again.",
  gmail_label_not_found: "This Gmail label was not found in the mailbox. Check the label name.",
  gmail_no_matching_file: "No email under this label has a matching attachment yet.",
  gmail_file_too_large: "The newest file is bigger than the largest file allowed, so it was not read.",
  gmail_csv_invalid: "The newest file could not be read as a CSV file. Check the delimiter and header row.",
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

export function gmailLastFileView(lastPull: unknown): GmailLastFileView {
  if (!isRecord(lastPull)) return { empty: true, rows: [], tone: "unknown", statusText: "No file read yet." };
  const name = text(lastPull.attachment_name);
  const size = megabytes(lastPull.file_bytes);
  const file = name !== null && size !== null ? `${name} (${size})` : name ?? size ?? "—";
  let tone: GmailLastFileTone = "unknown";
  let statusText = "Not known yet.";
  if (lastPull.status === "changed" || lastPull.status === "unchanged") {
    tone = "healthy";
    statusText = "Healthy";
  } else if (lastPull.status === "failed") {
    const code = text(lastPull.error_code);
    tone = "failed";
    statusText = code !== null && Object.hasOwn(GMAIL_PULL_ERROR_MESSAGES, code)
      ? GMAIL_PULL_ERROR_MESSAGES[code] as string
      : FAILED_FALLBACK;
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
  };
}
