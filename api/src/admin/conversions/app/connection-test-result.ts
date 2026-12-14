// Plain-English text for the Connection test result codes the engine returns
// (POST /v1/connections/:id/test and last_test_code). Unknown codes fall back
// to the service's own message, then to "Other reason (code: …)".
import { ERROR_REASON_MESSAGES } from "./api-client";
import { GMAIL_PULL_ERROR_MESSAGES } from "./gmail-last-file";

type Item = Record<string, unknown>;

export const CONNECTION_TEST_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  connection_not_found: "This connection was not found. Refresh the page.",
  connection_archived: "This connection is archived, so it cannot be tested.",
  test_mode_unsupported: "This kind of test is not available for this connection.",
  connection_config_invalid: "Some settings are not valid. Check the settings above and save again.",
  mailbox_email_invalid: ERROR_REASON_MESSAGES.mailbox_email_invalid as string,
  // A Gmail inbox that reads a company mailbox: the test asks Google for access through the company account.
  gmail_service_account_token_issued: "Google accepted the company account for this mailbox.",
  gmail_service_account_check_unavailable: "The company Google account could not be checked right now. Try again.",
  GMAIL_SERVICE_ACCOUNT_DENIED: GMAIL_PULL_ERROR_MESSAGES.GMAIL_SERVICE_ACCOUNT_DENIED as string,
  GMAIL_SERVICE_ACCOUNT_NOT_CONFIGURED: GMAIL_PULL_ERROR_MESSAGES.GMAIL_SERVICE_ACCOUNT_NOT_CONFIGURED as string,
  GMAIL_SERVICE_ACCOUNT_DOMAIN_DENIED: GMAIL_PULL_ERROR_MESSAGES.GMAIL_SERVICE_ACCOUNT_DOMAIN_DENIED as string,
  connection_credential_missing: "No sign-in details are saved. Save them in Authentication first.",
  connection_credential_resave_required: "The saved sign-in details do not fit this sign-in method. Save the credential again.",
  generic_api_template_invalid: "A request setting is not allowed. Keep keys and tokens out of the address, headers and query fields (they belong in Authentication), and use only the listed template words.",
  generic_api_success_check_invalid: "The success check does not fit the response format. Choose a success check that matches the format.",
  generic_api_response_invalid: "The response settings are not valid. The path to the records must start with $.",
  generic_api_body_invalid: "The request body settings are not valid. A POST must send a JSON body and must not set its own content-type header.",
  generic_api_watermark_invalid: "The \"only new records\" settings are not valid. Check the date field it uses and keep the overlap short.",
  generic_api_record_fields_invalid: "The record fields are not valid. The value that marks a deleted record must differ from the values that mark new or changed records.",
  generic_api_limits_invalid: "A limit is set too high. Lower the number of pages read per pull.",
  partner_api_reachable: "The partner's address answered as expected.",
  partner_api_unreachable: "The partner's address could not be reached. Check the address and try again.",
  partner_api_address_refused: "This address is not allowed (for example a private or local address). Use the partner's public https address.",
  partner_api_auth_rejected: "The partner refused the sign-in. Check the saved sign-in details.",
  partner_api_rate_limited: "The partner asked us to slow down. Try again in a few minutes.",
  partner_api_server_error: "The partner's server had an error. Try again later.",
  partner_api_redirect_refused: "The partner's address sent us somewhere else. Use the final address directly.",
  partner_api_status_rejected: "The partner answered with a status the success check does not accept.",
  partner_api_content_type_unexpected: "The partner answered in a different format than the one set here.",
  partner_api_response_too_large: "The partner's answer is too large. Ask for fewer records per page.",
});

/** One plain sentence for a test result. */
export function connectionTestText(result: Item): string {
  const code = typeof result.code === "string" ? result.code : "";
  if (Object.hasOwn(CONNECTION_TEST_MESSAGES, code)) return CONNECTION_TEST_MESSAGES[code] as string;
  if (typeof result.message === "string" && result.message.trim() !== "") return result.message;
  if (result.status === "passed") return "The test passed.";
  return `Other reason (code: ${code || "unknown"}).`;
}
