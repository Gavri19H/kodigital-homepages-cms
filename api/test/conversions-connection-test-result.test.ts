import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONNECTION_TEST_MESSAGES, connectionTestText } from "../src/admin/conversions/app/connection-test-result";
import { GMAIL_PULL_ERROR_MESSAGES } from "../src/admin/conversions/app/gmail-last-file";
import { corePath, HAS_CONVERSIONS_CORE } from "./helpers/conversions-core-root";

// The engine's Connection test reason codes (including the new
// connection_credential_resave_required and generic_api_* settings codes) are
// shown as plain sentences, never as raw codes.
const NEW_CODES = [
  "connection_credential_resave_required",
  "generic_api_template_invalid",
  "generic_api_success_check_invalid",
  "generic_api_response_invalid",
  "generic_api_body_invalid",
  "generic_api_watermark_invalid",
  "generic_api_record_fields_invalid",
  "generic_api_limits_invalid",
];

describe("Connection test result in plain English", () => {
  it("has a sentence for every engine reason code, without codes or underscores", () => {
    for (const code of [...NEW_CODES, "partner_api_unreachable", "partner_api_auth_rejected", "connection_config_invalid"]) {
      const text = connectionTestText({ status: "failed", code, message: "" });
      expect(text, code).toBe(CONNECTION_TEST_MESSAGES[code]);
      expect(text, code).not.toMatch(/_|code:/u);
    }
    expect(connectionTestText({ status: "failed", code: "connection_credential_resave_required" })).toBe(
      "The saved sign-in details do not fit this sign-in method. Save the credential again.");
  });

  it("explains the company Google account check of a Gmail inbox", () => {
    expect(connectionTestText({ status: "passed", code: "gmail_service_account_token_issued", message: "" }))
      .toBe("Google accepted the company account for this mailbox.");
    expect(connectionTestText({ status: "failed", code: "gmail_service_account_check_unavailable", message: "" }))
      .toBe("The company Google account could not be checked right now. Try again.");
    // The same sentences as the latest file panel.
    for (const code of ["GMAIL_SERVICE_ACCOUNT_DENIED", "GMAIL_SERVICE_ACCOUNT_NOT_CONFIGURED", "GMAIL_SERVICE_ACCOUNT_DOMAIN_DENIED"]) {
      expect(connectionTestText({ status: "failed", code, message: "" }), code).toBe(GMAIL_PULL_ERROR_MESSAGES[code]);
    }
  });

  it.skipIf(!HAS_CONVERSIONS_CORE)("has a sentence for every company Google account code the engine's connection test returns", () => {
    const codes = new Set<string>();
    for (const file of ["apps/core/src/connection-test-port.mjs", "apps/connectors/src/gmail-source-puller.mjs", "apps/connectors/src/google-service-account-token.mjs"]) {
      for (const match of readFileSync(corePath(file), "utf8").matchAll(/'(gmail_service_account_[a-z_]+|GMAIL_SERVICE_ACCOUNT_[A-Z_]+)'/gu)) codes.add(match[1]!);
    }
    expect([...codes].sort()).toEqual([
      "GMAIL_SERVICE_ACCOUNT_DENIED", "GMAIL_SERVICE_ACCOUNT_DOMAIN_DENIED", "GMAIL_SERVICE_ACCOUNT_NOT_CONFIGURED",
      "gmail_service_account_check_unavailable", "gmail_service_account_token_issued",
    ]);
    for (const code of codes) expect(Object.keys(CONNECTION_TEST_MESSAGES), code).toContain(code);
  });

  it("falls back to the service's message, then to a labelled code", () => {
    expect(connectionTestText({ status: "failed", code: "brand_new_code", message: "Plain words from the engine." })).toBe("Plain words from the engine.");
    expect(connectionTestText({ status: "failed", code: "brand_new_code", message: "" })).toBe("Other reason (code: brand_new_code).");
    expect(connectionTestText({ status: "passed", code: "brand_new_ok" })).toBe("The test passed.");
  });

  it("the Connection page shows the sentence", () => {
    const page = readFileSync(new URL("../src/admin/conversions/app/connections.tsx", import.meta.url), "utf8");
    expect(page).toContain("<dt>What happened</dt><dd>{connectionTestText(testResult)}</dd>");
  });
});
