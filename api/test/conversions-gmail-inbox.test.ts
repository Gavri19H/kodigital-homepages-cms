import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  adapterDefinition,
  adaptersForDirection,
  CONNECTION_CONFIG_SECTIONS,
  credentialTypesForAdapter,
  defaultConnectionConfig,
  normalizeConnectionConfigField,
} from "../src/admin/conversions/app/connection-catalog";
import { isPulledSource } from "../src/admin/conversions/app/flow-draft-helpers";
import { gmailLastFileView } from "../src/admin/conversions/app/gmail-last-file";

const connections = readFileSync(new URL("../src/admin/conversions/app/connections.tsx", import.meta.url), "utf8");
const panel = readFileSync(new URL("../src/admin/conversions/app/gmail-last-file-panel.tsx", import.meta.url), "utf8");
const fields = CONNECTION_CONFIG_SECTIONS.gmail_inbox.flatMap((section) => section.fields);
const field = (path: string) => fields.find((item) => item.path === path);

describe("Gmail inbox connection", () => {
  it("is listed as a source with its plain purpose", () => {
    expect(adapterDefinition("gmail_inbox")).toEqual({
      value: "gmail_inbox",
      label: "Gmail inbox",
      direction: "source",
      purpose: "Read the newest report file from a Gmail label every few minutes.",
    });
    expect(adaptersForDirection("source").map((item) => item.value)).toContain("gmail_inbox");
    expect(adaptersForDirection("destination").map((item) => item.value)).not.toContain("gmail_inbox");
    expect(isPulledSource({ adapter_type: "gmail_inbox" })).toBe(true);
  });

  it("shows the exact form fields", () => {
    expect(fields.map((item) => item.path)).toEqual([
      "label_name", "sender_email", "subject_contains", "attachment_name_pattern", "file_choice",
      "delimiter", "header_row", "stable_row_id_fields",
      "schedule.type", "schedule.timezone", "schedule.catch_up_policy", "schedule.interval_minutes",
      "schedule.local_time", "schedule.day_of_week", "schedule.day_of_month",
      "timezone", "max_file_bytes",
    ]);
    expect(field("label_name")).toMatchObject({ label: "Gmail label", kind: "text", help: "Only emails under this label are read." });
    expect(field("label_name")?.nullable).toBeUndefined();
    expect(field("sender_email")).toMatchObject({ label: "Sender email", kind: "text", nullable: true, help: "Only read emails from this address. Leave blank for any sender." });
    expect(field("subject_contains")).toMatchObject({ label: "Subject contains", kind: "text", nullable: true });
    expect(field("attachment_name_pattern")).toMatchObject({ label: "Attachment name", kind: "text", help: "Use * as a wildcard." });
    expect(field("file_choice")).toMatchObject({
      label: "Which file to process",
      kind: "select",
      options: [{ value: "newest_only", label: "Newest file only (for month-to-date reports)" }],
    });
    expect(field("delimiter")).toMatchObject({ label: "CSV delimiter", kind: "text" });
    expect(field("header_row")).toMatchObject({ label: "Header row", kind: "number", minimum: 1 });
    expect(field("stable_row_id_fields")).toMatchObject({
      label: "Stable record ID columns",
      kind: "csv",
      help: "The same row in a later file is counted once (for example click_id).",
    });
    expect(field("max_file_bytes")).toMatchObject({ label: "Largest file (bytes)", kind: "number", maximum: 41_943_040 });
    // Same schedule fields as Google Sheets.
    const sheetsSchedule = CONNECTION_CONFIG_SECTIONS.google_sheets.flatMap((section) => section.fields)
      .filter((item) => item.path.startsWith("schedule."));
    expect(fields.filter((item) => item.path.startsWith("schedule."))).toEqual(sheetsSchedule);
  });

  it("starts from the agreed defaults, checked every 15 minutes", () => {
    expect(defaultConnectionConfig("gmail_inbox", "Asia/Jerusalem")).toEqual({
      adapter_type: "gmail_inbox",
      label_name: "",
      sender_email: null,
      subject_contains: null,
      attachment_name_pattern: "*.csv",
      file_choice: "newest_only",
      delimiter: ",",
      header_row: 1,
      stable_row_id_fields: ["id"],
      schedule: {
        type: "every_15_minutes",
        timezone: "Asia/Jerusalem",
        catch_up_policy: "serial_24h_then_issue",
        local_time: null,
        day_of_week: null,
        day_of_month: null,
      },
      timezone: "Asia/Jerusalem",
      max_file_bytes: 41_943_040,
    });
  });

  it("builds the config the engine expects from form edits", () => {
    let config = defaultConnectionConfig("gmail_inbox", "UTC");
    config = normalizeConnectionConfigField(config, "label_name", "Partner reports");
    config = normalizeConnectionConfigField(config, "sender_email", "reports@partner.example");
    config = normalizeConnectionConfigField(config, "stable_row_id_fields", ["click_id"]);
    config = normalizeConnectionConfigField(config, "schedule.type", "hourly");
    expect(config).toMatchObject({
      adapter_type: "gmail_inbox",
      label_name: "Partner reports",
      sender_email: "reports@partner.example",
      subject_contains: null,
      file_choice: "newest_only",
      stable_row_id_fields: ["click_id"],
      schedule: { type: "hourly", local_time: null, day_of_week: null, day_of_month: null },
      max_file_bytes: 41_943_040,
    });
    expect(config.schedule).not.toHaveProperty("interval_minutes");
  });

  it("signs in with Google only", () => {
    expect(credentialTypesForAdapter("gmail_inbox")).toEqual([]);
    expect(connections).toMatch(/OAUTH_ADAPTERS = new Set<string>\(\[[^\]]*"gmail_inbox"/u);
    expect(connections).toMatch(/GOOGLE_SIGN_IN_ADAPTERS = new Set<string>\(\["google_data_manager", "gmail_inbox"\]\)/u);
    expect(connections).toContain('props.credentialPresent && googleSignIn ? "Sign in with Google again" : signInLabel');
    expect(connections).toContain("The mailbox owner signs in once. KODigital can read mail, never send or delete.");
    expect(connections).toContain('model.adapter === "gmail_inbox" && <GmailLastFilePanel lastPull={lastPull} />');
  });
});

describe("Gmail inbox latest file panel", () => {
  const healthy = {
    observed_at: "2026-12-13T10:15:00Z",
    status: "changed",
    message_received_at: "2026-12-13T10:02:00Z",
    attachment_name: "report_2026-12.csv",
    file_bytes: 3_145_728,
    file_sha256: "a".repeat(64),
    rows_in_file: 12_345,
    new_or_changed_rows: 210,
    unchanged_rows: 12_135,
    page_count: 3,
    error_code: null,
  };
  const value = (view: ReturnType<typeof gmailLastFileView>, label: string) =>
    view.rows.find((row) => row.label === label)?.value;

  it("says no file was read yet when the engine sends null or nothing", () => {
    for (const input of [null, undefined, "x", []]) {
      expect(gmailLastFileView(input)).toEqual({ empty: true, rows: [], tone: "unknown", statusText: "No file read yet." });
    }
    expect(panel).toContain("No file read yet.");
  });

  it("shows a healthy file", () => {
    const view = gmailLastFileView(healthy);
    expect(view.empty).toBe(false);
    expect(view.rows.map((row) => row.label)).toEqual(["Last file", "Received", "Rows in file", "Pieces", "New or changed", "Already counted"]);
    expect(value(view, "Last file")).toBe("report_2026-12.csv (3.0 MB)");
    expect(value(view, "Received")).not.toBe("—");
    expect(value(view, "Rows in file")).toBe("12,345");
    expect(value(view, "Pieces")).toBe("3");
    expect(value(view, "New or changed")).toBe("210");
    expect(value(view, "Already counted")).toBe("12,135");
    expect(view).toMatchObject({ tone: "healthy", statusText: "Healthy" });
    expect(gmailLastFileView({ ...healthy, status: "unchanged", new_or_changed_rows: 0 })).toMatchObject({ tone: "healthy", statusText: "Healthy" });
    expect(panel).toContain('<span class="ko-health-pill">');
  });

  it("shows a failed read in plain English", () => {
    const failed = gmailLastFileView({ ...healthy, status: "failed", error_code: "gmail_label_not_found" });
    expect(failed).toMatchObject({ tone: "failed", statusText: "This Gmail label was not found in the mailbox. Check the label name." });
    const unknownCode = gmailLastFileView({ ...healthy, status: "failed", error_code: "something_new" });
    expect(unknownCode.statusText).toBe("The last file could not be read. Check the settings above and try again.");
    expect(unknownCode.statusText).not.toContain("something_new");
    expect(panel).toContain('<span class="ko-inline-error" role="alert">');
  });

  it("survives missing or wrongly typed fields", () => {
    const view = gmailLastFileView({ status: "failed" });
    expect(view.empty).toBe(false);
    expect(view.rows.every((row) => row.value === "—")).toBe(true);
    expect(view.tone).toBe("failed");
    expect(value(gmailLastFileView({ attachment_name: "a.csv" }), "Last file")).toBe("a.csv");
    expect(value(gmailLastFileView({ file_bytes: 1_048_576 }), "Last file")).toBe("1.0 MB");
    expect(value(gmailLastFileView({ message_received_at: "not a date" }), "Received")).toBe("not a date");
    expect(value(gmailLastFileView({ rows_in_file: "12" }), "Rows in file")).toBe("—");
    expect(gmailLastFileView({ status: "weird" })).toMatchObject({ tone: "unknown", statusText: "Not known yet." });
  });
});
