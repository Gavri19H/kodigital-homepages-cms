// Imports nothing at run time: the build checklist reads these while the offer
// editor, which passes them on, is still loading.

// 05 §5.1 (R4): plain-operator-English labels for ALL 8 eligibility reason
// codes (leadgen/validation.ts LeadgenDynamicIneligibilityReason). Shared by
// the Offer editor banner + list badge, the Quotes preflight panel
// (offer_ineligible block fields) and the Auctions participating-picker
// warning chips — operators never see raw codes.
export const LEADGEN_ELIGIBILITY_REASON_LABELS: Readonly<Record<string, string>> = {
  no_active_schema: "No active fields",
  schema_validation_errors: "Check fields",
  test_untested: "Not tested",
  test_failed: "Test failed",
  endpoint_missing: "Missing live address",
  invalid_headers: "Check request headers",
  carrier_parse_missing: "Missing response rules",
  carrier_parse_invalid: "Check response rules",
} satisfies Record<import("../../leadgen/validation").LeadgenDynamicIneligibilityReason, string>;

export const CLASSIC_ELIGIBILITY_REASON_LABELS: Readonly<Record<string, string>> = {
  no_active_schema: "No active payload schema",
  schema_validation_errors: "Active payload schema has validation errors",
  test_untested: "Provider test has not been run yet",
  test_failed: "Last provider test failed",
  endpoint_missing: "No endpoint configured for the live (production) environment",
  invalid_headers: "A request header cannot resolve (empty name or missing macro/secret reference)",
  carrier_parse_missing: "Response parsing (carrier parse) is not configured",
  carrier_parse_invalid: "Response parsing (carrier parse) configuration is invalid",
};
