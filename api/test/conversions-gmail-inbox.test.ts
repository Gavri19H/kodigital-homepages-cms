import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ERROR_REASON_MESSAGES, requestConversionsApi } from "../src/admin/conversions/app/api-client";
import { CONNECTION_TEST_MESSAGES } from "../src/admin/conversions/app/connection-test-result";
import { createFakeDocument } from "./helpers/fake-dom";
import { corePath, HAS_CONVERSIONS_CORE } from "./helpers/conversions-core-root";

import {
  adapterDefinition,
  adaptersForDirection,
  CONNECTION_CONFIG_SECTIONS,
  connectionAccessView,
  connectionConfigForSave,
  credentialTypesForAdapter,
  defaultConnectionConfig,
  normalizeConnectionConfigField,
  presentConfigField,
} from "../src/admin/conversions/app/connection-catalog";
import { isPulledSource, publishReviewSentence, scheduleLine } from "../src/admin/conversions/app/flow-draft-helpers";
import { GMAIL_PERMANENT_CODES, GMAIL_PULL_ERROR_MESSAGES, gmailLastFileView } from "../src/admin/conversions/app/gmail-last-file";

const connections = readFileSync(new URL("../src/admin/conversions/app/connections.tsx", import.meta.url), "utf8");
const panel = readFileSync(new URL("../src/admin/conversions/app/gmail-last-file-panel.tsx", import.meta.url), "utf8");
const fields = CONNECTION_CONFIG_SECTIONS.gmail_inbox.flatMap((section) => section.fields);
const field = (path: string) => fields.find((item) => item.path === path);

// Engine (kodigital-conversions) files whose codes can reach last_pull.error_code.
function engineGmailSources(): string[] {
  const dir = corePath("packages/source-gmail");
  return [
    ...readdirSync(dir).filter((name) => name.endsWith(".mjs")).map((name) => `${dir}/${name}`),
    corePath("apps/core/src/source-gmail-pull.mjs"),
    corePath("apps/connectors/src/gmail-source-puller.mjs"),
    // Shared modules the Gmail pull imports, which also send codes.
    corePath("packages/source-spreadsheet/pull-common.mjs"),
    corePath("apps/core/src/source-spreadsheet-pull.mjs"),
    corePath("apps/core/src/source-pull-runtime.mjs"),
  ].map((path) => readFileSync(path, "utf8"));
}

const CONNECTION_ID = "0198f0aa-0000-7000-8000-0000000000e1";

// The admin app is browser code (DOM types, JSX) that the worker type-check does not cover, so it is
// imported by a path held in a variable: the test still runs the real code, and tsc stays on the worker lib.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
// Pages still on screen; each test unmounts them and lets their last timers run before the globals go.
const mounted: Array<() => void> = [];
async function unmountPages() {
  while (mounted.length > 0) mounted.pop()!();
  for (let tick = 0; tick < 5; tick += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  vi.unstubAllGlobals();
}

async function importBrowserModule(path: string): Promise<any> {
  return import(/* @vite-ignore */ path);
}

/** Renders the real Connection page for a Gmail inbox, with every service answer stubbed. */
async function renderGmailConnection(input: { config: Record<string, unknown>; credentialPresent: boolean; lastPull?: unknown }) {
  const document = createFakeDocument();
  const requests: string[] = [];
  const connection = {
    connection_id: CONNECTION_ID, public_id: "conn_public", name: "Partner reports", description: "",
    direction: "source", adapter_type: "gmail_inbox", status: "draft", config_schema_version: 1,
    config: JSON.parse(JSON.stringify(input.config)), credential_present: input.credentialPresent,
    credential_version: input.credentialPresent ? 1 : null, last_test_status: null, last_test_code: null,
    last_test_at: null, last_success_at: null, created_at: "2026-11-01T00:00:00.000Z", updated_at: "2026-11-01T00:00:00.000Z",
    archived_at: null, row_version: 1, account_id: "account_one", currency: "USD", last_pull: input.lastPull ?? null,
  };
  const context = {
    schema_version: "cms_conversions_ui_context.v2",
    workspace_id: "0198f0aa-0000-7000-8000-0000000000e2",
    role: "administrator",
    capabilities: ["conversions.view", "connections.manage", "connections.credentials"],
    account_scope: [{ account_id: "account_one", currency: "USD" }],
    reporting_currency: "USD",
    time_zone: "UTC",
    recipient_scope: [{ recipient_id: "0198f0aa-0000-7000-8000-0000000000e3", display_label: "operator@example.test" }],
  };
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", { location: { pathname: `/admin/conversions/connections/${CONNECTION_ID}`, search: "", origin: "https://cms.example.test" } });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url, "https://cms.example.test").pathname;
    requests.push(`${init?.method ?? "GET"} ${path}`);
    const body = path === "/api/admin/conversions/ui-context" ? context
      : path.endsWith("/test") ? { result: { status: "passed", code: "connection_test_passed" } }
        : { result: connection };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }));
  const root = document.createElement("div");
  const { h, render } = await importBrowserModule("preact");
  const { ConnectionsApp } = await importBrowserModule("../src/admin/conversions/app/connections.tsx");
  render(h(ConnectionsApp, { bootstrapActive: false }), root);
  mounted.push(() => render(null, root));
  const settle = async (done: () => boolean) => {
    for (let tick = 0; tick < 200 && !done(); tick += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(done(), `${requests.join(", ")} :: ${text()}`).toBe(true);
  };
  const text = () => root.textContent;
  await settle(() => text().includes("Authentication"));
  return {
    requests,
    settle,
    text,
    buttons: () => root.findAll("button").map((button) => button.textContent),
    button: (label: string) => {
      const found = root.findAll("button").filter((button) => button.textContent === label);
      expect(found).toHaveLength(1);
      return found[0]!;
    },
    /** The form field whose label text (before its help) is this. */
    label: (text: string) => {
      const found = root.findAll("label").filter((label) => label.findAll("span")[0]?.textContent === text);
      expect(found, text).toHaveLength(1);
      return found[0]!;
    },
    /** The text of the page section whose heading is this. */
    section: (heading: string) => {
      const found = root.findAll("section").filter((section) => section.findAll("h3")[0]?.textContent === heading);
      expect(found, heading).toHaveLength(1);
      return found[0]!.textContent;
    },
  };
}

describe("Gmail inbox connection", () => {
  afterEach(unmountPages);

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
      "mailbox_email", "label_name", "sender_email", "subject_contains", "attachment_name_pattern", "file_choice",
      "delimiter", "header_row", "stable_row_id_fields",
      "schedule.type", "schedule.timezone", "schedule.catch_up_policy", "schedule.interval_minutes",
      "schedule.local_time", "schedule.day_of_week", "schedule.day_of_month",
      "timezone", "max_file_bytes", "late_after_minutes",
    ]);
    expect(field("mailbox_email")).toEqual({
      path: "mailbox_email",
      label: "Company mailbox (read without Google sign-in)",
      kind: "text",
      help: "An approved company mailbox (engineers keep the list). The engine reads it through the company Google account; no one needs to sign in. Sender email is required with a company mailbox. Leave empty to use Sign in with Google instead.",
    });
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
    expect(field("header_row")).toMatchObject({ label: "Header row", kind: "number", minimum: 1, maximum: 1_000 });
    expect(field("stable_row_id_fields")).toMatchObject({
      label: "Stable record ID columns",
      kind: "csv",
      help: "The same row in a later file is counted once (for example click_id).",
    });
    expect(field("max_file_bytes")).toMatchObject({ label: "Largest file (bytes)", kind: "number", maximum: 41_943_040 });
    expect(field("late_after_minutes")).toMatchObject({ label: "Warn if no new report for (minutes)", kind: "number", minimum: 15, maximum: 10_080 });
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
        timezone: "UTC",
        catch_up_policy: "skip_and_issue",
        local_time: null,
        day_of_week: null,
        day_of_month: null,
      },
      timezone: "UTC",
      max_file_bytes: 41_943_040,
      late_after_minutes: 180,
    });
  });

  it.skipIf(!HAS_CONVERSIONS_CORE)("uses the engine's own defaults for everything left out", () => {
    const script = `
      const { validateConnectionConfigForAdapter } = await import(process.argv.at(-1));
      process.stdout.write(JSON.stringify(validateConnectionConfigForAdapter(
        { adapter_type: "gmail_inbox", label_name: "Reports", stable_row_id_fields: ["id"] }, "gmail_inbox")));
    `;
    const engine = JSON.parse(execFileSync(process.execPath, [
      "--no-warnings", "--input-type=module", "--eval", script,
      pathToFileURL(corePath("apps/core/src/connection-repository.mjs")).href,
    ], { encoding: "utf8" })) as Record<string, unknown>;
    expect({ ...defaultConnectionConfig("gmail_inbox", "Asia/Jerusalem"), label_name: "Reports" }).toEqual(engine);
  });

  it("says how often a default Gmail Flow runs", () => {
    const connection = { adapter_type: "gmail_inbox", config: defaultConnectionConfig("gmail_inbox", "UTC") };
    expect(scheduleLine(connection)).toBe("Runs every 15 minutes (UTC).");
    expect(scheduleLine({ config: { schedule: { type: "every_30_minutes", timezone: "UTC" } } })).toBe("Runs every 30 minutes (UTC).");
    expect(scheduleLine({ config: { schedule: { type: "every_45_minutes", timezone: "UTC" } } })).toBe("Runs every 45 minutes (UTC).");
    const custom = normalizeConnectionConfigField(connection.config, "schedule.type", "custom");
    expect(scheduleLine({ config: normalizeConnectionConfigField(custom, "schedule.interval_minutes", 90) })).toBe("Runs every 90 minutes (UTC).");
    expect(scheduleLine({ config: { schedule: { type: "custom", timezone: "UTC" } } })).toBe("Runs on a custom interval (UTC).");
  });

  it("trims spaces from the Gmail text settings before saving", () => {
    const config = {
      ...defaultConnectionConfig("gmail_inbox", "UTC"),
      label_name: "  Partner reports ",
      sender_email: " reports@partner.example ",
      subject_contains: "   ",
      attachment_name_pattern: " *.csv",
    };
    expect(connectionConfigForSave("gmail_inbox", config)).toMatchObject({
      label_name: "Partner reports",
      sender_email: "reports@partner.example",
      subject_contains: null,
      attachment_name_pattern: "*.csv",
    });
    const blank = connectionConfigForSave("gmail_inbox", { ...config, attachment_name_pattern: "  " });
    expect(blank).not.toHaveProperty("attachment_name_pattern");
    const sheets = defaultConnectionConfig("google_sheets", "UTC");
    expect(connectionConfigForSave("google_sheets", sheets)).toBe(sheets);
    expect(connections).toContain("config: connectionConfigForSave(model.adapter, model.config),");
  });

  it("saves the company mailbox trimmed and lowercased, and leaves it out when empty", () => {
    const config = { ...defaultConnectionConfig("gmail_inbox", "UTC"), label_name: "Reports" };
    expect(config).not.toHaveProperty("mailbox_email");
    expect(connectionConfigForSave("gmail_inbox", { ...config, mailbox_email: "  Reports@KODigital.io " }))
      .toMatchObject({ mailbox_email: "reports@kodigital.io", label_name: "Reports" });
    for (const empty of ["", "   ", null]) {
      expect(connectionConfigForSave("gmail_inbox", { ...config, mailbox_email: empty }), String(empty)).not.toHaveProperty("mailbox_email");
    }
    expect(connectionConfigForSave("gmail_inbox", config)).not.toHaveProperty("mailbox_email");
    // A form edit that clears the field leaves it out too.
    const cleared = normalizeConnectionConfigField({ ...config, mailbox_email: "a@kodigital.io" }, "mailbox_email", "");
    expect(connectionConfigForSave("gmail_inbox", cleared)).not.toHaveProperty("mailbox_email");
  });

  it("reads a company mailbox without Sign in with Google", async () => {
    const saved = { ...defaultConnectionConfig("gmail_inbox", "UTC"), label_name: "Reports", mailbox_email: "reports@kodigital.io" };
    expect(connectionAccessView("gmail_inbox", saved, false)).toEqual({
      showSignIn: false,
      companyMailboxLine: "Reads reports@kodigital.io through the company Google account.",
      unusedSignInLine: "",
    });
    const page = await renderGmailConnection({ config: saved, credentialPresent: false });
    const auth = page.section("Authentication");
    expect(auth).toContain("Reads reports@kodigital.io through the company Google account.");
    expect(auth).not.toMatch(/sign in|sign-in|No credential is stored/iu);
    expect(page.buttons().filter((label) => /sign in/iu.test(label))).toEqual([]);
  });

  it("shows Sender email as required while Company mailbox has a value", async () => {
    const config = { ...defaultConnectionConfig("gmail_inbox", "UTC"), label_name: "Reports" };
    const sender = field("sender_email")!;
    expect(presentConfigField("gmail_inbox", sender, config)).toBe(sender);
    expect(presentConfigField("gmail_inbox", sender, { ...config, mailbox_email: "   " })).toBe(sender);
    expect(presentConfigField("gmail_inbox", sender, { ...config, mailbox_email: "reports@kodigital.io" })).toMatchObject({
      label: "Sender email (required)", required: true, help: "Required with a company mailbox: only emails from this approved sender are read.",
    });
    const page = await renderGmailConnection({ config: { ...config, mailbox_email: "reports@kodigital.io", sender_email: "reports@partner.example" }, credentialPresent: false });
    const label = page.label("Sender email (required)");
    expect(label.findAll("input")[0]!.hasAttribute("required")).toBe(true);
    const plain = await renderGmailConnection({ config, credentialPresent: false });
    expect(plain.label("Sender email").findAll("input")[0]!.hasAttribute("required")).toBe(false);
  });

  it("notes an earlier Google sign-in that a company mailbox no longer uses", async () => {
    const saved = { ...defaultConnectionConfig("gmail_inbox", "UTC"), label_name: "Reports", mailbox_email: "reports@kodigital.io" };
    expect(connectionAccessView("gmail_inbox", saved, true).unusedSignInLine).toBe("An earlier Google sign-in is saved but not used.");
    const page = await renderGmailConnection({ config: saved, credentialPresent: true });
    expect(page.section("Authentication")).toContain("An earlier Google sign-in is saved but not used.");
    expect(page.buttons().filter((label) => /sign in/iu.test(label))).toEqual([]);
  });

  it("still offers Sign in with Google when no company mailbox is set", async () => {
    const config = defaultConnectionConfig("gmail_inbox", "UTC");
    for (const saved of [config, { ...config, mailbox_email: "   " }, { ...config, mailbox_email: null }, null]) {
      expect(connectionAccessView("gmail_inbox", saved, false)).toEqual({ showSignIn: true, companyMailboxLine: "", unusedSignInLine: "" });
    }
    // Only the Gmail inbox reads a company mailbox.
    expect(connectionAccessView("google_data_manager", { mailbox_email: "reports@kodigital.io" }, true))
      .toEqual({ showSignIn: true, companyMailboxLine: "", unusedSignInLine: "" });
    const page = await renderGmailConnection({ config: { ...config, label_name: "Reports" }, credentialPresent: false });
    expect(page.buttons()).toContain("Sign in with Google");
    expect(page.section("Authentication")).toContain("The mailbox owner signs in once.");
    expect(page.section("Authentication")).not.toContain("through the company Google account");
  });

  it("does not block testing or turning on a company-mailbox connection for a missing credential", async () => {
    const saved = { ...defaultConnectionConfig("gmail_inbox", "UTC"), label_name: "Reports", mailbox_email: "reports@kodigital.io" };
    const page = await renderGmailConnection({ config: saved, credentialPresent: false });
    const test = page.button("Run side-effect-free test");
    expect(test.hasAttribute("disabled")).toBe(false);
    test.dispatch("click");
    await page.settle(() => page.text().includes("The test passed."));
    expect(page.requests.filter((request) => request.endsWith("/test"))).toEqual([`POST /api/admin/conversions/v1/connections/${CONNECTION_ID}/test`]);
    expect(page.section("Test connection")).toContain("The test passed.");
    // Neither Authentication nor the test asks for a sign-in or says a credential is missing.
    for (const heading of ["Authentication", "Test connection"]) {
      expect(page.section(heading), heading).not.toMatch(/sign in|sign-in|No credential is stored|Save them in Authentication/iu);
    }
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
    expect(connections).toContain('model.adapter === "gmail_inbox" && <GmailLastFilePanel lastPull={lastPull} companyMailbox={gmailCompanyMailbox(model.adapter, savedConfig) !== null} />');
  });
});

describe("Gmail inbox latest file panel", () => {
  afterEach(unmountPages);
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
      expect(gmailLastFileView(input)).toEqual({ empty: true, rows: [], tone: "unknown", statusText: "No file read yet.", detail: "", notice: "" });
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
    const failed = gmailLastFileView({ ...healthy, status: "failed", error_code: "GMAIL_LABEL_NOT_FOUND" });
    expect(failed).toMatchObject({ tone: "failed", statusText: "This Gmail label was not found in the mailbox. Check the label name." });
    const unknownCode = gmailLastFileView({ ...healthy, status: "failed", error_code: "something_new" });
    expect(unknownCode.statusText).toBe("The last file could not be read. It is tried again on the next check; if this keeps happening, contact support.");
    expect(unknownCode.statusText).not.toMatch(/check the settings/iu);
    for (const code of ["SOURCE_PULL_TIME_BUDGET", "SOURCE_PULL_PAGE_INVALID", "SOURCE_PULL_RUN_WRITE_FAILED", "SOURCE_PULL_ENQUEUE_FAILED"]) {
      expect(gmailLastFileView({ status: "failed", error_code: code }).statusText, code).toBe("A problem on our side; it is tried again on the next check.");
    }
    expect(gmailLastFileView({ status: "failed", error_code: "PROVIDER_RESPONSE_TOO_LARGE" }).statusText)
      .toBe("Google's answer was larger than our internal limit. If this keeps happening, contact support.");
    expect(unknownCode.statusText).not.toContain("something_new");
    expect(panel).toContain('<span class="ko-inline-error" role="alert">');
    expect(gmailLastFileView({ ...healthy, status: "failed", error_code: "GMAIL_SIGN_IN_EXPIRED" }).statusText)
      .toBe("Google sign-in expired or was removed. Click Sign in with Google again.");
  });

  it.skipIf(!HAS_CONVERSIONS_CORE)("has a plain sentence for every code the engine's Gmail pull returns", () => {
    const codes = new Set<string>(["SPREADSHEET_CREDENTIAL_MISSING", "SPREADSHEET_CREDENTIAL_UNAVAILABLE"]);
    for (const source of engineGmailSources()) {
      for (const match of source.matchAll(/'([A-Z][A-Z0-9]*_[A-Z0-9_]+)'/gu)) codes.add(match[1]!);
    }
    expect(codes.size).toBeGreaterThan(40);
    const fallback = gmailLastFileView({ status: "failed", error_code: "NOT_A_REAL_CODE" }).statusText;
    for (const code of codes) {
      expect(gmailLastFileView({ status: "failed", error_code: code }).statusText, code).not.toBe(fallback);
    }
    for (const text of Object.values(GMAIL_PULL_ERROR_MESSAGES)) expect(text).not.toMatch(/GMAIL_|_/u);
  });

  it("explains the company Google account codes, which the engine treats as permanent", () => {
    const sentences: Record<string, string> = {
      GMAIL_SERVICE_ACCOUNT_NOT_CONFIGURED: "The company Google account is not set up yet. Contact support.",
      GMAIL_SERVICE_ACCOUNT_DENIED: "Google refused access to this mailbox through the company account. Check the address, or ask the Google admin to allow it.",
      GMAIL_SERVICE_ACCOUNT_DOMAIN_DENIED: "This mailbox and sender are not on the approved list, so it cannot be read. Contact support.",
    };
    for (const [code, sentence] of Object.entries(sentences)) {
      expect(GMAIL_PULL_ERROR_MESSAGES[code], code).toBe(sentence);
      expect(gmailLastFileView({ status: "failed", error_code: code }).statusText, code).toBe(sentence);
      expect(GMAIL_PERMANENT_CODES.has(code), code).toBe(true);
      // A stopped email: only support can help, so "Contact support." once and no label advice.
      const detail = gmailLastFileView({ status: "blocked", error_code: code }).detail;
      expect(detail, code).toBe(`Reading stopped at the email received at an unknown time: ${sentence.replace(/\.$/u, "")}.${sentence.endsWith("Contact support.") ? "" : " Contact support."}`);
      expect(detail, code).not.toContain("Gmail label from that email");
      expect(detail.match(/Contact support/gu), code).toHaveLength(1);
    }
  });

  it("says when the mailbox changed", () => {
    expect(gmailLastFileView({ status: "changed", notice: "mailbox_changed" }).notice)
      .toBe("The mailbox changed, so reading starts from its newest report email.");
  });

  it("never mentions Sign in with Google for a company mailbox", () => {
    const codes = [...Object.keys(GMAIL_PULL_ERROR_MESSAGES), "SOMETHING_NEW", "SOMETHING_NEW_UNAVAILABLE"];
    for (const code of codes) {
      for (const status of ["failed", "blocked"]) {
        const view = gmailLastFileView({ status, error_code: code, notice: "stopped_email_no_longer_matches" }, true);
        expect(`${view.statusText} ${view.detail} ${view.notice}`, `${status} ${code}`).not.toMatch(/sign in/iu);
      }
    }
    const refused = "Google refused the company account for this mailbox. Contact support.";
    for (const code of ["GMAIL_SIGN_IN_REJECTED", "GMAIL_SIGN_IN_EXPIRED", "GMAIL_CREDENTIAL_INVALID", "PROVIDER_ACCESS_DENIED", "SPREADSHEET_CREDENTIAL_MISSING", "SPREADSHEET_CREDENTIAL_UNAVAILABLE"]) {
      expect(gmailLastFileView({ status: "failed", error_code: code }, true).statusText, code).toBe(refused);
      // Without a company mailbox the sign-in advice stays.
      expect(gmailLastFileView({ status: "failed", error_code: code }).statusText, code).toMatch(/Sign in with Google/u);
    }
    expect(gmailLastFileView({ status: "failed", error_code: "SOURCE_PULL_CONNECTION_NOT_READY" }, true).statusText)
      .toBe("This connection is not ready to be read yet. Run the connection test.");
  });

  it("shows the latest file panel without sign-in advice when the connection reads a company mailbox", async () => {
    const saved = { ...defaultConnectionConfig("gmail_inbox", "UTC"), label_name: "Reports", mailbox_email: "reports@kodigital.io" };
    const page = await renderGmailConnection({ config: saved, credentialPresent: false, lastPull: { status: "failed", error_code: "GMAIL_SIGN_IN_EXPIRED" } });
    expect(page.section("Latest report file")).toContain("Google refused the company account for this mailbox. Contact support.");
    const plain = await renderGmailConnection({ config: { ...saved, mailbox_email: undefined }, credentialPresent: true, lastPull: { status: "failed", error_code: "GMAIL_SIGN_IN_EXPIRED" } });
    expect(plain.section("Latest report file")).toContain("Click Sign in with Google again.");
  });

  it("asks for Google sign-in when no mailbox is connected, and says when a service is down", () => {
    for (const code of ["SPREADSHEET_CREDENTIAL_MISSING", "SPREADSHEET_CREDENTIAL_UNAVAILABLE"]) {
      expect(gmailLastFileView({ status: "failed", error_code: code }).statusText).toBe("Sign in with Google to connect the mailbox.");
    }
    for (const code of ["SPREADSHEET_PULL_UNAVAILABLE", "PROVIDER_UNAVAILABLE", "SOMETHING_NEW_UNAVAILABLE"]) {
      expect(gmailLastFileView({ status: "failed", error_code: code }).statusText).toBe("Temporarily unavailable; it will try again on the next check.");
    }
  });

  it("shows a blocked email with the time, file name and the reason", () => {
    const view = gmailLastFileView({ ...healthy, status: "blocked", error_code: "GMAIL_FILE_TOO_LARGE" });
    expect(view).toMatchObject({ empty: false, tone: "blocked", statusText: "Stopped at one email" });
    expect(view.detail).toMatch(/^Reading stopped at the email received .+ \(report_2026-12\.csv\): The newest file is bigger than the largest file allowed, so it was not read\. Fix the problem \(for example raise the file size limit\) and it is retried, or remove the Gmail label from that email to continue without it\.$/u);
    expect(view.detail).not.toContain("—");
    const bare = gmailLastFileView({ status: "blocked" });
    expect(bare.detail).toBe("Reading stopped at the email received at an unknown time: The last file could not be read. It is tried again on the next check; if this keeps happening, contact support. "
      + "It keeps retrying. If this goes on for more than a day, contact support.");
    const csv = gmailLastFileView({ status: "blocked", error_code: "GMAIL_CSV_UNREADABLE" }).detail;
    expect(csv).not.toContain("file size limit");
    expect(csv.endsWith("Fix the problem and it is retried, or remove the Gmail label from that email to continue without it.")).toBe(true);
    for (const code of ["GMAIL_FILE_TOO_MANY_PAGES", "GMAIL_ROW_LIMIT"]) {
      const fixed = gmailLastFileView({ status: "blocked", error_code: code }).detail;
      expect(fixed, code).toContain("No setting can fix this. Ask the partner for a smaller file");
      expect(fixed, code).not.toContain("Fix the problem");
    }
    // Not on the engine's permanent list (known or unknown): retried, no label advice.
    for (const code of ["PROVIDER_TIMEOUT", "PROVIDER_RATE_LIMITED", "PROVIDER_UNAVAILABLE", "GMAIL_ATTACHMENT_INVALID", "SOURCE_PULL_TIME_BUDGET", "SOMETHING_NEW"]) {
      const retried = gmailLastFileView({ ...healthy, status: "blocked", error_code: code }).detail;
      expect(retried.endsWith(". It keeps retrying. If this goes on for more than a day, contact support."), code).toBe(true);
      expect(retried, code).not.toContain("remove the Gmail label");
    }
    expect(panel).toContain('<span class="ko-health-pill ko-health-pill--blocked" role="alert">');
  });

  it.skipIf(!HAS_CONVERSIONS_CORE)("gives the fix-or-remove advice only for the codes the engine sends as permanent", () => {
    const files = [
      ...readdirSync(corePath("packages/source-gmail")).filter((name) => name.endsWith(".mjs")).map((name) => corePath(`packages/source-gmail/${name}`)),
      corePath("apps/core/src/source-gmail-pull.mjs"),
      // Connectors raises the company-mailbox (service account) refusals.
      corePath("apps/connectors/src/gmail-source-puller.mjs"),
      corePath("apps/connectors/src/google-service-account-token.mjs"),
    ];
    const permanent = new Set<string>();
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      // gmailFail(code) and the Connectors failure(code) are permanent unless told otherwise; fail(code) only when it says 'permanent'.
      for (const match of source.matchAll(/\b(gmailFail|failure|fail)\(\s*'([A-Z0-9_]+)'\s*(?:,\s*([^)]*?))?\s*\)/gu)) {
        const [, fn, code, retryClass] = match;
        if (retryClass === undefined ? fn === "gmailFail" || fn === "failure" : /'permanent'/u.test(retryClass)) {
          // The engine blocks an email only for permanent GMAIL_ codes (source-gmail-pull.mjs).
          if (code!.startsWith("GMAIL_")) permanent.add(code!);
        }
      }
    }
    expect(permanent.size).toBeGreaterThan(5);
    expect([...GMAIL_PERMANENT_CODES].sort()).toEqual([...permanent].sort());
  });

  it("shows the engine's notices", () => {
    expect(gmailLastFileView({ ...healthy, notice: "stopped_email_no_longer_matches" }).notice)
      .toBe("The stopped email no longer matches your settings, so it was passed over.");
    expect(gmailLastFileView({ ...healthy, notice: "no_new_report_email" }).notice)
      .toBe("No new report email has arrived for a while. Check the sender, subject or file name.");
    expect(gmailLastFileView({ ...healthy, notice: "source_changed_reading_starts_from_newest_email" }).notice).toBe("");
    // Late: amber "No new report" instead of green Healthy.
    expect(gmailLastFileView({ ...healthy, status: "unchanged", notice: "no_new_report_email" })).toMatchObject({ tone: "waiting", statusText: "No new report" });
    expect(gmailLastFileView({ ...healthy, notice: "stopped_email_no_longer_matches" })).toMatchObject({ tone: "healthy", statusText: "Healthy" });
    expect(gmailLastFileView({ ...healthy, notice: null }).notice).toBe("");
    expect(panel).toContain('{view.notice !== "" && <p>{view.notice}</p>}');
  });

  it.skipIf(!HAS_CONVERSIONS_CORE)("knows every notice the engine sets", () => {
    const pull = readFileSync(corePath("apps/core/src/source-gmail-pull.mjs"), "utf8");
    const notices = [...pull.matchAll(/notice = '([a-z0-9_]+)'/gu)].map((match) => match[1]!);
    expect(notices.length).toBeGreaterThan(0);
    for (const notice of notices) expect(gmailLastFileView({ ...healthy, notice }).notice, notice).not.toBe("");
  });

  it("shows a deferred check as waiting, with nothing else known", () => {
    const view = gmailLastFileView({
      observed_at: "2026-12-13T10:15:00Z", status: "deferred", message_received_at: null, attachment_name: null,
      file_bytes: null, file_sha256: null, rows_in_file: null, new_or_changed_rows: null, unchanged_rows: null,
      page_count: null, error_code: null,
    });
    expect(view).toMatchObject({
      empty: false,
      tone: "waiting",
      statusText: "Waiting, will retry",
      detail: "Not enough time in the last check; the file is read on the next one.",
    });
    expect(view.rows.every((row) => row.value === "—")).toBe(true);
    expect(panel).toContain('<span class="ko-health-pill ko-health-pill--waiting">');
  });

  it("survives missing or wrongly typed fields", () => {
    const view = gmailLastFileView({ status: "failed" });
    expect(view.empty).toBe(false);
    expect(view.rows.every((row) => row.value === "—")).toBe(true);
    expect(view.tone).toBe("failed");
    expect(value(gmailLastFileView({ attachment_name: "a.csv" }), "Last file")).toBe("a.csv");
    expect(value(gmailLastFileView({ file_bytes: 1_048_576 }), "Last file")).toBe("1.0 MB");
    expect(value(gmailLastFileView({ file_bytes: 104_858 }), "Last file")).toBe("0.1 MB");
    expect(value(gmailLastFileView({ file_bytes: 51_200 }), "Last file")).toBe("50.0 KB");
    expect(value(gmailLastFileView({ attachment_name: "a.csv", file_bytes: 300 }), "Last file")).toBe("a.csv (300 bytes)");
    expect(value(gmailLastFileView({ file_bytes: 1 }), "Last file")).toBe("1 byte");
    expect(value(gmailLastFileView({ file_bytes: 1_024 }), "Last file")).toBe("1.0 KB");
    expect(value(gmailLastFileView({ message_received_at: "not a date" }), "Received")).toBe("not a date");
    expect(value(gmailLastFileView({ rows_in_file: "12" }), "Rows in file")).toBe("—");
    expect(gmailLastFileView({ status: "weird" })).toMatchObject({ tone: "unknown", statusText: "Not known yet." });
  });
});

describe("Gmail inbox save and publish refusals", () => {
  it.skipIf(!HAS_CONVERSIONS_CORE)("has a plain sentence for every reason the engine refuses Gmail settings with", () => {
    const config = readFileSync(corePath("packages/source-gmail/config.mjs"), "utf8");
    const reasons = [...config.matchAll(/return '([a-z0-9_]+)'/gu)].map((match) => match[1]!);
    expect(reasons).toContain("label_name_invalid");
    for (const reason of reasons) expect(Object.keys(ERROR_REASON_MESSAGES), reason).toContain(reason);
  });

  it("explains a refused company mailbox", async () => {
    expect(ERROR_REASON_MESSAGES.mailbox_email_invalid).toBe("This mailbox and sender are not on the approved list. Ask an engineer to add them, or leave Company mailbox empty and use Sign in with Google.");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      error: { code: "validation_failed", message: "Request validation failed.", reason: "mailbox_email_invalid" },
    }), { status: 422, headers: { "content-type": "application/json" } })));
    await expect(requestConversionsApi("connection.create:gmail-mailbox", "/api/admin/conversions/v1/connections", { method: "POST", body: {} }))
      .rejects.toMatchObject({ status: 422, message: "This mailbox and sender are not on the approved list. Ask an engineer to add them, or leave Company mailbox empty and use Sign in with Google." });
    vi.unstubAllGlobals();
    // The connection test answers with the same sentence.
    expect(CONNECTION_TEST_MESSAGES.mailbox_email_invalid).toBe(ERROR_REASON_MESSAGES.mailbox_email_invalid);
  });

  it("reads the latest file again after a save", () => {
    expect(connections).toContain('if (model.adapter === "gmail_inbox") void reloadLastPull();');
    // Every read is numbered; an older answer that arrives late is ignored.
    expect(connections).toMatch(/async function reloadLastPull\(\) \{[\s\S]*?const read = \+\+lastPullRead\.current;[\s\S]*?if \(read === lastPullRead\.current && isRecord\(result\)\) setLastPull\(result\.last_pull \?\? null\)/u);
    expect(connections).toContain("if (read === lastPullRead.current) setLastPull(result.last_pull ?? null);");
  });

  const identity = "For a Gmail inbox source, the conversion's identity must use the source's stable record ID columns (for example click_id), so a repeated row is counted once.";

  it("explains a Gmail identity refusal on publish review and on a refused request", async () => {
    expect(publishReviewSentence("gmail_row_id_not_event_identity")).toBe(identity);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      error: { code: "precondition_failed", message: "Precondition failed.", reason: "gmail_row_id_not_event_identity" },
    }), { status: 412, headers: { "content-type": "application/json" } })));
    await expect(requestConversionsApi("flow.activate:gmail", "/api/admin/conversions/v1/flows", { method: "POST", body: {} }))
      .rejects.toMatchObject({ status: 412, message: identity });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("explains a stable record ID column name with no Latin letters or digits", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      error: { code: "validation_failed", message: "Request validation failed.", reason: "stable_row_id_field_use_column_position_name_like_col_b" },
    }), { status: 422, headers: { "content-type": "application/json" } })));
    await expect(requestConversionsApi("connection.create:gmail", "/api/admin/conversions/v1/connections", { method: "POST", body: {} }))
      .rejects.toMatchObject({
        status: 422,
        message: "This column name has no Latin letters or digits. Use its position name instead: col_A for the first column, col_B for the second, and so on.",
      });
  });
});
