import type { DynMoment } from "../../shared/moments";
import type { VarSpan } from "../../shared/variables";

export type ConnectorKind = "web" | "facebook" | "google_ads" | "applovin" | "app_account" | "pixel";
export type PresetKey = "amplitude" | "facebook_server" | "ga4_server" | "loops" | "app_account";

export interface WebSpec {
  method: "GET" | "POST" | "PUT";
  url: string;
  headers: Array<{ name: string; value?: string; vault?: string }>;
  body: "json" | "query" | "form";
  test_addresses_only?: boolean;
  /** Regular expression source. Defaults to `@(example|test)\.com$`. */
  test_address_pattern?: string;
}

export interface FacebookSpec {
  pixel_ids: string[];
  browser: boolean;
  server: boolean;
  api_version: string;
}

export type PixelPresetKey = "tiktok" | "snapchat" | "pinterest" | "x" | "bing" | "reddit" | "quora";
export const PIXEL_PRESET_KEYS: readonly PixelPresetKey[] = ["tiktok", "snapchat", "pinterest", "x", "bing", "reddit", "quora"];

/** How the vendor script is called: the vendor's global, its call style, and the verbs it understands. */
export interface PixelCall {
  global: string;
  style: "fn" | "method" | "push";
  init?: string;
  track: string;
  dispatch?: string;
  queue?: string;
  version?: string;
  id_key?: string;
  /** Window property some loaders read to find the global's name (set to `global` before the script loads). */
  name_var?: string;
}

/** A browser-only pixel: script address (may hold "{id}") + pixel id + call shape. */
export interface PixelSpec {
  preset?: PixelPresetKey;
  script_url: string;
  pixel_id: string;
  call: PixelCall;
}

export function pixelGlobal(name: string): string {
  return name.replace(/^window\./, "");
}

export function pixelScriptUrl(spec: Pick<PixelSpec, "script_url" | "pixel_id">): string {
  return spec.script_url.split("{id}").join(encodeURIComponent(spec.pixel_id));
}

export interface Connector {
  id: string;
  name: string;
  kind: ConnectorKind;
  preset?: PresetKey;
  web?: WebSpec;
  facebook?: FacebookSpec;
  google_ads?: { tag_id: string };
  applovin?: { event_key: string };
  app_account?: { base_url: string };
  pixel?: PixelSpec;
}

export type Transform =
  | "sha256" | "lower" | "upper" | "trim" | "e164" | "number" | "text" | "bool"
  | "iso_date" | "unix_s" | "unix_ms" | "first_word" | "after_first_word" | { default: string };

export type FieldSource =
  | { template: string; spans: Record<string, VarSpan> }
  | { const: string | number | boolean }
  | { vault: string }
  | { event: "event_id" | "event_name" | "ts_ms" | "ts_s" | "ts_iso" | "page_url"
      | "referrer" | "user_agent" | "client_ip" | "test" };

export interface CellField {
  name: string;
  source: FieldSource;
  transforms?: Transform[];
  group?: "event" | "user" | "set" | "set_once" | "unset" | "contact" | "custom" | "user_data";
}

export const SKIP_RETURNING_PURCHASE = "skip_returning_purchase";

export interface CellRules {
  how_often?: "always" | "page" | "session";
  first_purchase_only?: boolean;
  plans_only?: boolean;
  new_accounts_only?: boolean;
  browser_only?: boolean;
  only_if_browser_fired?: boolean;
  screens?: string[];
  parts?: string[];
  /** Selected pop-up section public IDs. Omit to match any pop-up. */
  popups?: string[];
  require?: string[];
  /** App-account profile saves: for an existing account, send only these field names. */
  existing_fields?: string[];
  /** Registration can reset an existing account's password. Purchase cells can skip a confirmed returning buyer. */
  on_existing?: "reset_password" | "none" | typeof SKIP_RETURNING_PURCHASE;
}

export function skipsReturningPurchase(rules: CellRules, moment: DynMoment, acquisition: unknown): boolean {
  return moment === "purchase" && rules.on_existing === SKIP_RETURNING_PURCHASE && acquisition === "returning";
}

export const REGISTER_MESSAGE_KEYS = ["signup_failed", "already_has_account", "taking_too_long", "paypro_pending"] as const;

export interface Cell {
  key: string;
  connector_id: string;
  event: string;
  op?: "event" | "identify" | "register" | "profile" | "checkout_opened" | "set_password";
  /** Overrides for individual visitor messages during app account registration. */
  messages?: Partial<Record<(typeof REGISTER_MESSAGE_KEYS)[number], string>>;
  /** Maximum time in seconds to wait for this app account registration. */
  wait_s?: number;
  fields: CellField[];
  rules: CellRules;
}

export interface PlanRow {
  moment: DynMoment;
  cells: Cell[];
}

export interface ConnectorsArea {
  v: 1;
  connectors: Connector[];
  plan: PlanRow[];
  /** Server-only question keys collected from hidden-typing components when the quote is saved. */
  secret_answers?: string[];
}

// Facebook has a browser leg only when its connector enables it.
export const BROWSER_KINDS: ReadonlySet<ConnectorKind> = new Set(["google_ads", "applovin", "app_account"]);

export function hasVaultReference(value: unknown): boolean {
  return typeof value === "string" && value.includes("{{vault:");
}

export function isRegisterMessageText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && [...value].length <= 120;
}

export function isRegisterWait(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 120;
}

export function isConnectorUrl(value: unknown, publicAccount = false): boolean {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    if (publicAccount && (url.username || url.password || hasVaultReference(value))) return false;
    return url.protocol === "https:"
      || (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1"));
  } catch {
    return false;
  }
}

export function isCellEvent(value: unknown, kind: unknown, op: unknown): boolean {
  if (value === "" && kind === "app_account") {
    return op === "register" || op === "profile" || op === "checkout_opened" || op === "set_password";
  }
  return typeof value === "string" && value.trim().length > 0 && value.length <= 60;
}

// The public plan carries one destination per browser kind; pixel connections are
// keyed by connection id instead, so they never share this rule. Compare Facebook's
// pixel set independently of the order the editor happened to save it in.
export function browserDestinationKey(connector: Connector): string | undefined {
  let destination: unknown;
  switch (connector.kind) {
    case "facebook": {
      const fb = connector.facebook;
      if (fb?.browser === true && Array.isArray(fb.pixel_ids) && fb.pixel_ids.every(id => typeof id === "string" && !hasVaultReference(id))) {
        return JSON.stringify([...new Set(fb.pixel_ids)].sort());
      }
      return undefined;
    }
    case "google_ads":
      destination = connector.google_ads?.tag_id;
      break;
    case "applovin":
      destination = connector.applovin?.event_key;
      break;
    case "app_account":
      destination = connector.app_account?.base_url;
      if (!isConnectorUrl(destination, true)) return undefined;
      break;
    case "pixel":
      return undefined;
  }
  return typeof destination === "string" && destination.length > 0 && !hasVaultReference(destination) ? destination : undefined;
}
