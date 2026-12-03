import { useCallback, useEffect, useState } from "preact/hooks";
import {
  checkUpload,
  confirmUpload,
  ConversionsApiError,
  initUpload,
  listUploads,
  putUploadFile,
  readUpload,
  UPLOAD_MAX_BYTES,
  UPLOAD_MEDIA_TYPES,
} from "./api-client";
import { CoreWireError, isRecord, unwrapCorePage, unwrapCoreResult } from "./product-state";
import {
  confirmQueueDown,
  confirmSucceeded,
  UPLOAD_RESENT_TEXT,
  UPLOAD_SAVED_NOT_SENT_TEXT,
  uploadIsWaiting,
  uploadWaitingLabel,
  withoutResentWaiting,
} from "./upload-waiting";

type Item = Record<string, unknown>;
type Format = keyof typeof UPLOAD_MEDIA_TYPES;
type Phase = "idle" | "reading" | "uploading" | "checking" | "sending";

const FORMATS: ReadonlyArray<Format> = ["csv", "json", "xlsx"];
const FORMAT_LABELS: Readonly<Record<Format, string>> = { csv: "CSV", json: "JSON", xlsx: "Excel (.xlsx)" };

const STATE_LABELS: Readonly<Record<string, string>> = {
  awaiting_upload: "Waiting for the file",
  receiving: "Receiving the file",
  uploaded: "File received",
  checked: "Checked, ready to send",
  sent: "Sent",
  rejected: "Turned down",
  expired: "Upload link expired",
};

// Why a request was refused (error.reason from the service).
const REFUSAL_MESSAGES: Readonly<Record<string, string>> = {
  no_active_flow: "No live flow reads from this connection yet. Publish one first, then upload again.",
  connection_ambiguous: "More than one live flow reads from this connection. Keep only one, then upload again.",
  format_not_allowed: "This connection does not accept this type of file.",
  file_too_large: "The file is bigger than 20 MB.",
  file_type_not_supported: "Only CSV, JSON and Excel (.xlsx) files can be uploaded.",
  checksum_mismatch: "The file we received does not match the file you chose. Choose it again.",
  not_uploaded: "The file has not finished uploading yet.",
  already_sent: "This upload was already sent.",
  upload_rejected: "This file was turned down. Fix it and upload it again.",
  check_first: "Check the file before you send it.",
  check_again: "Something changed since the check. Check the file again.",
  same_file_already_sent: "This exact file was already sent before, so it cannot be sent again.",
  queue_unavailable: "Sending is not available right now. Try again in a few minutes.",
};

// Why a whole file was turned down (reject_reason on the upload).
const FILE_REASONS: Readonly<Record<string, string>> = {
  file_changed: "The file changed after it was uploaded.",
  no_rows: "The file has no rows.",
  too_many_rows: "The file has too many rows.",
  csv_unreadable: "The CSV file could not be read.",
  json_unreadable: "The JSON file could not be read.",
  xlsx_unreadable: "The Excel file could not be read.",
  xlsx_unsafe: "The Excel file has content we do not allow, such as macros or links.",
  formula_cells: "The Excel file has formulas. Save it with plain values only.",
  not_utf8: "The file is not saved as UTF-8 text.",
  columns_invalid: "The column names are missing, empty or repeated.",
  row_too_large: "One of the rows is too long.",
  file_too_complex: "The file is too complex to read.",
  file_too_large: "The file is too big.",
  file_unreadable: "The file could not be read.",
  no_valid_rows: "None of the rows can be sent.",
  checksum_mismatch: "The file we received does not match the file you chose.",
  length_mismatch: "The file we received is not the same size as the file you chose.",
};

// Why a single row was turned down.
const ROW_REASONS: Readonly<Record<string, string>> = {
  formula_not_allowed: "Has a formula",
  duplicate_in_file: "Appears more than once in the file",
  identity_missing: "Missing the ID used to match it",
  time_missing: "Missing the date and time",
  time_invalid: "Date or time is not valid",
  currency_missing: "Missing the currency",
  currency_invalid: "Currency is not valid",
  currency_mismatch: "Currency does not match the account",
  value_invalid: "Amount is not a valid number",
  value_missing: "Missing the amount",
  record_unreadable: "Row could not be read",
};

function humanize(code: string): string {
  const words = code.replaceAll("_", " ").trim();
  return words === "" ? "Unknown" : words[0]!.toUpperCase() + words.slice(1);
}

export function rowReasonLabel(code: unknown): string {
  return typeof code === "string" ? ROW_REASONS[code] ?? humanize(code) : "Unknown";
}

export function fileReasonLabel(code: unknown): string {
  return typeof code === "string" ? FILE_REASONS[code] ?? humanize(code) : "The file was turned down.";
}

export function uploadStateLabel(state: unknown): string {
  return typeof state === "string" ? STATE_LABELS[state] ?? humanize(state) : "Unknown";
}

/** The status text for an upload, including runs left waiting after a failed send. */
export function uploadStatusText(item: Item | null | undefined): string {
  const waitingLabel = uploadWaitingLabel(item);
  if (waitingLabel !== null) return waitingLabel;
  const label = uploadStateLabel(item?.state);
  return item?.state === "rejected" && item.reject_reason ? `${label}: ${fileReasonLabel(item.reject_reason)}` : label;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ConversionsApiError) {
    return Object.hasOwn(REFUSAL_MESSAGES, error.reason) ? REFUSAL_MESSAGES[error.reason] as string : error.message;
  }
  if (error instanceof CoreWireError) return error.message;
  return fallback;
}

function text(item: Item | null | undefined, key: string, fallback = "—"): string {
  const value = item?.[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : fallback;
}

function count(item: Item | null | undefined, key: string): number | null {
  const value = item?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function records(value: unknown): ReadonlyArray<Item> {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function when(value: unknown): string {
  if (typeof value !== "string") return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function moneyText(view: Item): string {
  const totals = records(view.money_totals);
  return totals.length === 0 ? "—" : totals.map((total) => `${text(total, "total")} ${text(total, "currency", "")}`.trim()).join(", ");
}

function formatOf(name: string): Format | null {
  const match = /\.([A-Za-z0-9]+)$/.exec(name);
  const extension = match?.[1]?.toLowerCase();
  return extension === "csv" || extension === "json" || extension === "xlsx" ? extension : null;
}

function plural(value: number, one: string, many: string): string {
  return `${value.toLocaleString()} ${value === 1 ? one : many}`;
}

async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function uploadView(payload: unknown): Item {
  const result = unwrapCoreResult(payload);
  if (!isRecord(result) || typeof result.upload_id !== "string") {
    throw new CoreWireError("invalid_response", "The service returned an invalid upload.");
  }
  return result;
}

function CheckSummary(props: { view: Item }) {
  const view = props.view;
  const summary = isRecord(view.summary) ? view.summary : null;
  const money = records(view.money_totals);
  const byReason = records(summary?.rejected_by_reason);
  const rejectedRows = records(summary?.rejected_rows);
  const sample = records(summary?.sample).slice(0, 5);
  const rawColumns = summary?.columns;
  const columns = Array.isArray(rawColumns) && rawColumns.every((column) => typeof column === "string")
    ? rawColumns as string[]
    : [...new Set(sample.flatMap((row) => isRecord(row.values) ? Object.keys(row.values) : []))];
  const duplicates = isRecord(summary?.duplicates) ? summary.duplicates : null;
  const seenBefore = count(duplicates, "rows_seen_before") ?? 0;
  const repeated = count(duplicates, "rows_repeated_in_file") ?? 0;
  const sameFileSentAt = duplicates?.same_file_upload_id ? when(duplicates.same_file_sent_at) : null;

  return <section aria-labelledby="upload-summary-heading">
    <h4 id="upload-summary-heading">Check results</h4>
    {view.state === "rejected" && <div class="ko-conversions-state ko-conversions-state--error" role="alert">
      <p>{fileReasonLabel(view.reject_reason)}</p>
    </div>}
    <dl class="ko-test-result">
      <dt>Rows read</dt><dd>{text(view, "rows_total")}</dd>
      <dt>Ready to send</dt><dd>{text(view, "rows_valid")}</dd>
      <dt>Turned down</dt><dd>{text(view, "rows_rejected")}</dd>
    </dl>
    {(seenBefore > 0 || repeated > 0 || sameFileSentAt !== null) && <div class="ko-conversions-state ko-conversions-state--warning" role="note">
      {sameFileSentAt !== null && <p>This exact file was already sent on {sameFileSentAt}. It cannot be sent again.</p>}
      {seenBefore > 0 && <p>{plural(seenBefore, "row was", "rows were")} already sent before.</p>}
      {repeated > 0 && <p>{plural(repeated, "row appears", "rows appear")} more than once in this file.</p>}
    </div>}
    {money.length > 0 && <>
      <h5>Money totals</h5>
      <div class="ko-table-scroll"><table class="ko-resource-table">
        <thead><tr><th>Field</th><th>Currency</th><th>Total</th><th>Rows</th></tr></thead>
        <tbody>{money.map((total) => <tr key={`${text(total, "field")}:${text(total, "currency")}`}>
          <td>{text(total, "field")}</td><td>{text(total, "currency")}</td>
          <td>{text(total, "total")}</td><td>{text(total, "rows")}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
    {byReason.length > 0 && <>
      <h5>Why rows were turned down</h5>
      <div class="ko-table-scroll"><table class="ko-resource-table">
        <thead><tr><th>Reason</th><th>Rows</th></tr></thead>
        <tbody>{byReason.map((entry) => <tr key={text(entry, "reason")}>
          <td>{rowReasonLabel(entry.reason)}</td><td>{text(entry, "count")}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
    {rejectedRows.length > 0 && <>
      <h5>Rows turned down</h5>
      {rejectedRows.length > 100 && <p>Showing the first 100 of {rejectedRows.length.toLocaleString()}.</p>}
      <div class="ko-table-scroll"><table class="ko-resource-table">
        <thead><tr><th>Row</th><th>Reason</th><th>Column</th></tr></thead>
        <tbody>{rejectedRows.slice(0, 100).map((row, index) => <tr key={`${text(row, "row")}:${index}`}>
          <td>{text(row, "row")}</td><td>{rowReasonLabel(row.reason)}</td><td>{text(row, "field")}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
    {sample.length > 0 && <>
      <h5>First {sample.length} rows</h5>
      <div class="ko-table-scroll"><table class="ko-resource-table">
        <thead><tr><th>Row</th><th>Result</th>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
        <tbody>{sample.map((row, index) => {
          const values = isRecord(row.values) ? row.values : {};
          return <tr key={`${text(row, "row")}:${index}`}>
            <td>{text(row, "row")}</td>
            <td>{row.status === "valid" ? "Ready" : `Turned down: ${rowReasonLabel(row.reason)}`}</td>
            {columns.map((column) => <td key={column}>{text(values, column, "")}</td>)}
          </tr>;
        })}</tbody>
      </table></div>
    </>}
  </section>;
}

export function UploadsPanel(props: { connectionId: string; canManage: boolean; allowedFormats?: readonly string[] }) {
  const allowed = FORMATS.filter((format) => props.allowedFormats === undefined
    || props.allowedFormats.length === 0 || props.allowedFormats.includes(format));
  const accept = allowed.map((format) => `.${format}`).join(",");
  const allowedText = allowed.map((format) => FORMAT_LABELS[format]).join(", ");
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [problem, setProblem] = useState("");
  const [current, setCurrent] = useState<Item | null>(null);
  const [history, setHistory] = useState<ReadonlyArray<Item>>([]);
  // Uploads re-sent from this screen: the engine keeps saying "waiting" until a
  // worker picks the runs up, so that flag is hidden for them here.
  const [resentIds, setResentIds] = useState<ReadonlySet<string>>(new Set());
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyProblem, setHistoryProblem] = useState("");
  const [dragging, setDragging] = useState(false);
  const busy = phase !== "idle";

  const loadHistory = useCallback(async (signal?: AbortSignal) => {
    setHistoryLoading(true);
    try {
      const page = unwrapCorePage(await listUploads(props.connectionId, null, signal));
      setHistory(page.items);
      setHistoryCursor(page.nextCursor);
      setHistoryProblem("");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setHistoryProblem(errorMessage(error, "Past uploads could not be loaded. Try again."));
    } finally {
      setHistoryLoading(false);
    }
  }, [props.connectionId]);

  useEffect(() => {
    const controller = new AbortController();
    void loadHistory(controller.signal);
    return () => controller.abort();
  }, [loadHistory]);

  async function loadMoreHistory() {
    if (!historyCursor) return;
    setHistoryLoading(true);
    try {
      const page = unwrapCorePage(await listUploads(props.connectionId, historyCursor));
      setHistory((items) => [...items, ...page.items]);
      setHistoryCursor(page.nextCursor);
    } catch (error) {
      setHistoryProblem(errorMessage(error, "Past uploads could not be loaded. Try again."));
    } finally {
      setHistoryLoading(false);
    }
  }

  async function startUpload(file: File) {
    if (!props.canManage || busy) return;
    setProblem("");
    setCurrent(null);
    const format = formatOf(file.name);
    if (format === null || !allowed.includes(format)) {
      setProblem(`This type of file is not accepted. Choose a ${allowedText} file.`);
      return;
    }
    if (file.size > UPLOAD_MAX_BYTES) {
      setProblem("The file is bigger than 20 MB. Split it into smaller files and upload them one by one.");
      return;
    }
    if (file.size === 0) {
      setProblem("The file is empty.");
      return;
    }
    const mediaType = UPLOAD_MEDIA_TYPES[format];
    try {
      setPhase("reading");
      setStatus("Reading the file…");
      const checksum = await sha256Hex(file);
      const payload = await initUpload({
        connection_id: props.connectionId,
        filename: file.name,
        media_type: mediaType,
        byte_count: file.size,
        checksum,
      });
      const { upload_url: uploadUrl, ticket, ticket_expires_at: _expires, ...init } = uploadView(payload);
      setPhase("uploading");
      setProgress(0);
      setStatus("Sending the file…");
      await putUploadFile(typeof uploadUrl === "string" ? uploadUrl : "", typeof ticket === "string" ? ticket : "", file, mediaType, setProgress);
      setCurrent({ ...init, state: "uploaded" });
      setStatus("File received. Check it before sending.");
      void loadHistory();
    } catch (error) {
      setProblem(errorMessage(error, "The file could not be uploaded. Try again."));
      setStatus("");
    } finally {
      setPhase("idle");
    }
  }

  async function check() {
    if (current === null || !props.canManage || busy) return;
    setProblem("");
    setPhase("checking");
    setStatus("Checking the file…");
    try {
      const view = uploadView(await checkUpload(text(current, "upload_id", ""), text(current, "checksum", "")));
      setCurrent(view);
      setStatus(view.state === "rejected" ? "The check is done. The file was turned down." : "The check is done. Nothing has been sent yet.");
      void loadHistory();
    } catch (error) {
      setProblem(errorMessage(error, "The file could not be checked. Try again."));
      setStatus("");
    } finally {
      setPhase("idle");
    }
  }

  async function send() {
    if (current === null || !props.canManage || busy) return;
    const validRows = count(current, "rows_valid") ?? 0;
    setProblem("");
    setPhase("sending");
    setStatus("Sending the rows…");
    const before = current;
    try {
      const { view, resent } = confirmSucceeded(before, uploadView(await confirmUpload(text(current, "upload_id", ""), text(current, "checksum", ""), validRows)));
      setCurrent(view);
      if (resent) {
        const id = text(view, "upload_id", "");
        setResentIds((ids) => new Set([...ids, id]));
        setStatus(UPLOAD_RESENT_TEXT);
      } else {
        const runs = Array.isArray(view.run_ids) ? view.run_ids.length : 0;
        setStatus(`Done. ${plural(validRows, "row was", "rows were")} sent for processing in ${plural(runs, "run", "runs")}.`);
      }
      void loadHistory();
    } catch (error) {
      const queued = error instanceof ConversionsApiError ? confirmQueueDown(before, error.status, error.reason) : null;
      if (queued !== null) {
        setCurrent(queued);
        setProblem(UPLOAD_SAVED_NOT_SENT_TEXT);
        void loadHistory();
      } else {
        setProblem(errorMessage(error, "The rows could not be sent. Try again."));
      }
      setStatus("");
    } finally {
      setPhase("idle");
    }
  }

  async function open(item: Item) {
    if (busy) return;
    setProblem("");
    setPhase("reading");
    try {
      const view = withoutResentWaiting(uploadView(await readUpload(text(item, "upload_id", ""))), resentIds);
      setCurrent(view);
      setStatus(`Showing ${text(view, "file_name", "the file")}.`);
    } catch (error) {
      setProblem(errorMessage(error, "The upload could not be opened. Try again."));
    } finally {
      setPhase("idle");
    }
  }

  function onFileInput(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file) void startUpload(file);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) void startUpload(file);
  }

  const state = text(current, "state", "");
  const summary = isRecord(current?.summary) ? current.summary : null;
  const duplicates = isRecord(summary?.duplicates) ? summary.duplicates : null;
  const sameFileSent = Boolean(duplicates?.same_file_upload_id);
  const validRows = count(current, "rows_valid") ?? 0;
  const canCheck = props.canManage && !busy && (state === "uploaded" || state === "checked");
  const canSend = props.canManage && !busy && state === "checked" && validRows > 0 && !sameFileSent;
  // A sent upload with runs left waiting can be confirmed again: the service
  // re-sends only the waiting runs and never creates runs twice.
  const waiting = uploadIsWaiting(current);

  return <section class="ko-config-section" aria-labelledby="uploads-heading">
    <h3 id="uploads-heading">Upload a partner report</h3>
    <p>Upload a {allowedText} file up to 20 MB. First we check the file and show you what is inside. Nothing is sent until you press "Confirm and send".</p>
    {!props.canManage && <p class="ko-disabled-reason">You can see past uploads, but you do not have permission to upload files.</p>}

    <div
      class="ko-generated-endpoint"
      style={dragging ? "outline: 2px dashed currentColor; outline-offset: 4px;" : "outline: 1px dashed currentColor; outline-offset: 4px;"}
      onDragOver={(event) => { event.preventDefault(); if (props.canManage && !busy) setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <p>Drag a file here, or choose one.</p>
      <label class="ko-config-field">
        <span>Choose file</span>
        <input type="file" accept={accept} disabled={!props.canManage || busy} onChange={onFileInput} />
      </label>
    </div>

    {phase === "uploading" && <label class="ko-config-field">
      <span>Upload progress</span>
      <progress max={100} value={Math.round(progress * 100)}>{Math.round(progress * 100)}%</progress>
    </label>}
    <p class="ko-product-live" role="status" aria-live="polite">{status}</p>
    {problem && <p class="ko-inline-error" role="alert">{problem}</p>}

    {current !== null && <div class="ko-config-section">
      <dl class="ko-test-result">
        <dt>File</dt><dd>{text(current, "file_name")}</dd>
        <dt>Status</dt><dd>{uploadStatusText(current)}</dd>
      </dl>
      {(state === "checked" || state === "rejected" || state === "sent") && <CheckSummary view={current} />}
      <div class="ko-button-row">
        <button class="ko-button" type="button" disabled={!canCheck} onClick={() => void check()}>
          {phase === "checking" ? "Checking…" : "Check file"}
        </button>
        {state !== "sent" && <button class="ko-button ko-button--primary" type="button" disabled={!canSend} onClick={() => void send()}>
          {phase === "sending" ? "Sending…" : `Confirm and send ${plural(validRows, "row", "rows")}`}
        </button>}
        {waiting && props.canManage && <button class="ko-button ko-button--primary" type="button" disabled={busy} onClick={() => void send()}>
          {phase === "sending" ? "Sending…" : "Confirm again"}
        </button>}
      </div>
      {state === "checked" && sameFileSent && <p class="ko-disabled-reason">This exact file was already sent, so it cannot be sent again.</p>}
      {state === "checked" && !sameFileSent && validRows === 0 && <p class="ko-disabled-reason">There are no rows ready to send.</p>}
    </div>}

    <section aria-labelledby="uploads-history-heading">
      <div class="ko-product-toolbar">
        <h4 id="uploads-history-heading">Past uploads</h4>
        <button class="ko-button" type="button" disabled={historyLoading} onClick={() => void loadHistory()}>Refresh</button>
      </div>
      {historyProblem && <p class="ko-inline-error" role="alert">{historyProblem}</p>}
      {historyLoading && history.length === 0 && <div class="ko-loading" aria-busy="true"><span class="ko-spinner" />Loading past uploads…</div>}
      {!historyLoading && history.length === 0 && !historyProblem && <p>No files have been uploaded to this connection yet.</p>}
      {history.length > 0 && <div class="ko-table-scroll"><table class="ko-resource-table">
        <thead><tr><th>File</th><th>Uploaded by</th><th>When</th><th>Status</th><th>Rows ready / read</th><th>Money</th><th>Open</th></tr></thead>
        <tbody>{history.map((item) => <tr key={text(item, "upload_id")}>
          <td>{text(item, "file_name")}</td>
          <td>{text(item, "uploaded_by")}</td>
          <td>{when(item.created_at)}</td>
          <td>{uploadStatusText(withoutResentWaiting(item, resentIds))}</td>
          <td>{text(item, "rows_valid")} / {text(item, "rows_total")}</td>
          <td>{moneyText(item)}</td>
          <td><button class="ko-button ko-button--small" type="button" disabled={busy} onClick={() => void open(item)}>Open</button></td>
        </tr>)}</tbody>
      </table></div>}
      {historyCursor && <button class="ko-button" type="button" disabled={historyLoading} onClick={() => void loadMoreHistory()}>Show more</button>}
    </section>
  </section>;
}
