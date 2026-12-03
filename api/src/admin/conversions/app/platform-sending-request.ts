// Pure parts of the "Sending to the ad platform" panel (Part B, L8): the
// Google settings shape, what is missing, and the exact save request. Renew
// re-approves what is SAVED; it never sends half-typed form edits.
import { isRecord } from "./product-state";

export interface Account { account_id: string; account_type: string }
export interface GoogleSettings {
  destination_reference: string;
  operating_account: Account;
  login_account: Account | null;
  linked_account: Account | null;
  product_destination_id: string;
}

export interface SavedPlatformState {
  readonly configured: boolean;
  readonly status: "disabled" | "test_only" | "live";
  readonly settings: Record<string, unknown> | null;
  readonly headRowVersion: number | null;
}

function account(value: unknown): Account | null {
  return isRecord(value) && typeof value.account_id === "string" && typeof value.account_type === "string"
    ? { account_id: value.account_id, account_type: value.account_type } : null;
}

export function googleFrom(settings: Record<string, unknown> | null): GoogleSettings {
  return {
    destination_reference: typeof settings?.destination_reference === "string" ? settings.destination_reference : "",
    operating_account: account(settings?.operating_account) ?? { account_id: "", account_type: "GOOGLE_ADS" },
    login_account: account(settings?.login_account),
    linked_account: account(settings?.linked_account),
    product_destination_id: typeof settings?.product_destination_id === "string" ? settings.product_destination_id : "",
  };
}

export function googleMissing(settings: GoogleSettings): string {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(settings.destination_reference)) return "Enter the destination name (letters, numbers, dots, dashes).";
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(settings.operating_account.account_id)) return "Enter the Google account that receives the conversions.";
  if (!/^[A-Za-z0-9._:/-]{1,256}$/.test(settings.product_destination_id)) return "Enter the conversion action ID.";
  for (const extra of [settings.login_account, settings.linked_account]) {
    if (extra !== null && !/^[A-Za-z0-9._-]{1,128}$/.test(extra.account_id)) return "Check the optional account IDs.";
  }
  return "";
}

export function sameGoogleSettings(a: GoogleSettings, b: GoogleSettings): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function platformConfigBody(
  adapter: string,
  status: SavedPlatformState["status"],
  settings: GoogleSettings,
  saved: SavedPlatformState,
): Record<string, unknown> {
  return {
    schema_version: "cms_provider_platform_config.v1",
    adapter_type: adapter,
    status,
    settings: adapter === "google_data_manager" ? settings : {},
    expected_head_row_version: saved.configured ? saved.headRowVersion : null,
  };
}

/** Renew: the saved mode and the saved settings, never the form's unsaved edits. */
export function renewConfigBody(adapter: string, saved: SavedPlatformState): Record<string, unknown> {
  return platformConfigBody(adapter, saved.status, googleFrom(saved.settings), saved);
}
