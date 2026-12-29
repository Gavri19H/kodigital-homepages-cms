import type { DynIssue } from "../../registry";
import { DYN_MOMENTS } from "../../shared/moments";
import { parseVarRef, SPAN_TOKEN_RE } from "../../shared/variables";
import { BROWSER_KINDS, browserDestinationKey, hasVaultReference, isCellEvent, isConnectorUrl, isRegisterMessageText,
  isRegisterWait, PIXEL_PRESET_KEYS, pixelGlobal, pixelScriptUrl, REGISTER_MESSAGE_KEYS, SKIP_RETURNING_PURCHASE, type Connector,
  type ConnectorKind, type ConnectorsArea } from "./model";
import { isTakenPageName } from "./page-names";
import { META_MATCH_KEYS, pixelFieldIssue } from "./presets";

type Fields = Record<string, unknown>;
type ValidationContext = {
  passwordScreens?: readonly { public_id: string; passwordPart?: string }[];
  secretAnswerKeys?: readonly string[]; popupIds?: readonly string[];
  /** The area this save replaces. What already never works there stays savable; only adding or changing it is refused. */
  stored?: ConnectorsArea };
const KINDS = ["web", "facebook", "google_ads", "applovin", "app_account", "pixel"] as const;
const PRESETS = ["amplitude", "facebook_server", "ga4_server", "loops", "app_account"];
const OPS = ["event", "identify", "register", "profile", "checkout_opened", "set_password"];
const GROUPS = ["event", "user", "set", "set_once", "unset", "contact", "custom", "user_data"];
const TRANSFORMS = ["sha256", "lower", "upper", "trim", "e164", "number", "text", "bool", "iso_date", "unix_s", "unix_ms", "first_word", "after_first_word"];
const EVENT_FACTS = ["event_id", "event_name", "ts_ms", "ts_s", "ts_iso", "page_url", "referrer", "user_agent", "client_ip", "test"];
const FLAGS = ["first_purchase_only", "plans_only", "new_accounts_only", "only_if_browser_fired", "browser_only"];
const FILTERS = ["screens", "parts", "popups", "require", "existing_fields"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9a-z-]+$/i;
// Same key-name rule as leadgen/dyn-vault.ts, which also imports server-only code.
const VAULT_NAME = /^[a-z][a-z0-9_]{1,47}$/;
const VAULT_TOKEN = /\{\{vault:([^{}]*)\}\}/g;
const SPAN_TOKEN = new RegExp(`^(?:${SPAN_TOKEN_RE.source})$`);
const PIXEL_KEYS = ["preset", "script_url", "pixel_id", "call"];
const PIXEL_CALL_KEYS = ["global", "style", "init", "track", "dispatch", "queue", "version", "id_key", "name_var"];
const PIXEL_ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const PIXEL_NAME = /^[A-Za-z_$][A-Za-z0-9_$]{0,31}$/;
const PIXEL_TRACK = /^[A-Za-z_]{1,32}$/;
const PIXEL_RESERVED = ["window", "document", "location", "top", "self", "parent", "eval", "Function", "constructor", "__proto__", "prototype"];

function record(value: unknown): value is Fields {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}

function choice(value: unknown, allowed: readonly string[]): value is string {
  return typeof value === "string" && allowed.includes(value);
}

function populated(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

// OL-07: a quote mark breaks the runner's look-up of the script, browsers load no script from an address with a
// sign-in, and a host without a dot is only on somebody's own network.
function loadsForVisitors(address: string): boolean {
  const { hostname, username, password } = new URL(address);
  return !address.includes('"') && !username && !password && (hostname === "localhost" || hostname.includes("."));
}

// OL-07: client/pixels.ts leaves such a pixel out. A queue pixel's init verb is the name of the vendor's class.
function neverSends(call: Fields, key: string): boolean {
  const value = call[key];
  if (typeof value !== "string") return false;
  if (key === "global") return isTakenPageName(pixelGlobal(value));
  if (key === "name_var") return isTakenPageName(value) || (typeof call.global === "string" && value === pixelGlobal(call.global));
  return key === "init" && call.style === "push" && isTakenPageName(value);
}

function isGa4CollectUrl(value: unknown): boolean {
  return typeof value === "string" && isConnectorUrl(value) && new URL(value).pathname.endsWith("/g/collect");
}

export function validateConnectorsArea(value: unknown, ctx?: ValidationContext): DynIssue[] {
  return validateArea(value, ctx, false);
}

export function validateConnectorsForSave(value: unknown, ctx?: ValidationContext): DynIssue[] {
  return validateArea(value, ctx, true);
}

function validateArea(value: unknown, ctx: ValidationContext | undefined, forSave: boolean): DynIssue[] {
  const issues: DynIssue[] = [];
  function issue(path: string, code: string, message: string): void {
    issues.push({ path, code, message });
  }

  function object(input: unknown, path: string, keys?: readonly string[]): input is Fields {
    if (!record(input)) {
      issue(path, "invalid_object", "Provide the settings as an object.");
      return false;
    }
    if (keys && Object.keys(input).some(key => !keys.includes(key))) {
      issue(path, "unknown_setting", "Remove the unrecognized setting.");
    }
    return true;
  }

  function list(input: unknown, path: string, visit: (item: unknown, itemPath: string) => void): void {
    if (!Array.isArray(input)) {
      issue(path, "invalid_list", "Provide a list.");
      return;
    }
    for (const [i, item] of input.entries()) visit(item, `${path}[${i}]`);
  }

  function name(input: unknown, path: string): void {
    if (!populated(input) || input.length > 60) issue(path, "invalid_name", "Enter a name of 1 to 60 characters.");
  }

  function vault(input: unknown, path: string): void {
    if (typeof input !== "string" || !VAULT_NAME.test(input)) {
      issue(path, "invalid_vault_name", "Use 2 to 48 lowercase letters, digits, or underscores for the saved key name. Start with a letter.");
    }
  }

  function noVault(input: unknown, path: string): void {
    if (hasVaultReference(input)) issue(path, "browser_vault", "Choose a value without a saved key reference here.");
  }

  function inlineVault(input: unknown, path: string, browserOnly = false): void {
    if (typeof input !== "string" || !hasVaultReference(input)) return;
    if (browserOnly) {
      noVault(input, path);
      return;
    }
    const rest = input.replace(VAULT_TOKEN, (_, key: string) => {
      vault(key, path);
      return " ";
    });
    if (hasVaultReference(rest)) issue(path, "invalid_vault_name", "Close each saved key reference with two braces.");
  }

  function url(input: unknown, path: string, publicAccount = false): void {
    if (!isConnectorUrl(input, publicAccount)) {
      const message = publicAccount ? "Enter an HTTPS app address without credentials or saved keys." : "Enter an HTTPS address.";
      issue(path, "invalid_url", message + " HTTP is allowed for localhost or 127.0.0.1.");
    }
    if (!publicAccount) inlineVault(input, path);
  }

  function web(input: unknown, path: string, preset: unknown): void {
    if (!object(input, path, ["method", "url", "headers", "body", "test_addresses_only", "test_address_pattern"])) return;
    if (preset === "ga4_server") {
      if (!isGa4CollectUrl(input.url)) issue(path + ".url", "invalid_url", "Enter an HTTPS address ending in /g/collect. HTTP is allowed for localhost or 127.0.0.1.");
      inlineVault(input.url, path + ".url");
    } else {
      url(input.url, path + ".url");
    }
    if (!choice(input.method, ["GET", "POST", "PUT"])) issue(path + ".method", "invalid_method", "Choose GET, POST, or PUT.");
    if (!choice(input.body, ["json", "query", "form"])) issue(path + ".body", "invalid_body", "Choose JSON, address parameters, or a form.");
    if (input.test_addresses_only !== undefined && typeof input.test_addresses_only !== "boolean") {
      issue(path + ".test_addresses_only", "invalid_flag", "Choose whether to send only to test addresses.");
    }
    if (input.test_address_pattern !== undefined && typeof input.test_address_pattern !== "string") {
      issue(path + ".test_address_pattern", "invalid_pattern", "Enter test email endings separated by commas.");
    }
    list(input.headers, path + ".headers", (header, p) => {
      if (!object(header, p, ["name", "value", "vault"])) return;
      if (typeof header.name !== "string" || !HEADER_NAME.test(header.name)) {
        issue(p + ".name", "invalid_header", "Use a valid HTTP header name without spaces.");
      }
      if (header.value !== undefined && typeof header.value !== "string") issue(p + ".value", "invalid_value", "Enter a text value for the header.");
      inlineVault(header.value, p + ".value");
      if (header.vault !== undefined) vault(header.vault, p + ".vault");
      if (header.value !== undefined && header.vault !== undefined) issue(p, "ambiguous_header", "Choose a plain value or a saved key for the header.");
    });
  }

  function facebook(input: unknown, path: string): void {
    if (!object(input, path, ["pixel_ids", "browser", "server", "api_version"])) return;
    if (Array.isArray(input.pixel_ids) && (input.pixel_ids.length < 1 || input.pixel_ids.length > 10)) {
      issue(path + ".pixel_ids", "pixel_count", "Choose between 1 and 10 Facebook pixel IDs.");
    }
    list(input.pixel_ids, path + ".pixel_ids", (id, p) => {
      if (typeof id !== "string" || !/^\d{5,20}$/.test(id)) issue(p, "invalid_pixel", "Enter a pixel ID of 5 to 20 digits.");
    });
    for (const key of ["browser", "server"]) {
      if (typeof input[key] !== "boolean") issue(path + "." + key, "invalid_flag", "Choose whether to send from this destination.");
    }
    if (!populated(input.api_version)) issue(path + ".api_version", "invalid_version", "Enter the Facebook API version.");
  }

  function pixel(input: unknown, path: string, connection: unknown, stored: Connector["pixel"]): void {
    if (!object(input, path, PIXEL_KEYS)) return;
    const label = populated(connection) ? connection + ": " : "";
    for (const key of PIXEL_KEYS) noVault(input[key], path + "." + key);
    if (input.preset !== undefined && !choice(input.preset, PIXEL_PRESET_KEYS)) issue(path + ".preset", "invalid_preset", "Choose a supported pixel preset.");
    if (typeof input.pixel_id !== "string" || !PIXEL_ID.test(input.pixel_id) || PIXEL_RESERVED.includes(input.pixel_id)) {
      issue(path + ".pixel_id", "invalid_pixel", "Enter a pixel ID of 1 to 64 letters, digits, dots, colons, dashes, or underscores.");
    }
    const address = typeof input.script_url === "string" && typeof input.pixel_id === "string"
      ? pixelScriptUrl({ script_url: input.script_url, pixel_id: input.pixel_id }) : undefined;
    if (!isConnectorUrl(address)) issue(path + ".script_url", "invalid_url", "Enter an HTTPS script address. HTTP is allowed for localhost or 127.0.0.1.");
    // Stored settings stay readable for repair, so these two are asked only when saving.
    else if (forSave && input.script_url !== stored?.script_url && !loadsForVisitors(address!)) {
      issue(path + ".script_url", "unusable_address", `${label}Use a public script address.`);
    }
    const call = input.call;
    if (!object(call, path + ".call", PIXEL_CALL_KEYS)) return;
    for (const key of PIXEL_CALL_KEYS) noVault(call[key], path + ".call." + key);
    if (!choice(call.style, ["fn", "method", "push"])) issue(path + ".call.style", "invalid_style", "Choose function, method, or queue calls.");
    for (const key of ["global", "init", "dispatch", "queue", "name_var", "track"]) {
      const value = call[key];
      if (value === undefined && key !== "global" && key !== "track") continue;
      const pattern = key === "track" ? PIXEL_TRACK : PIXEL_NAME;
      const name = key === "global" && typeof value === "string" ? pixelGlobal(value) : value;
      if (typeof name !== "string" || !pattern.test(name) || PIXEL_RESERVED.includes(name)) {
        issue(path + ".call." + key, "invalid_pixel_name", "Use 1 to 32 letters, digits, $ or underscores, not starting with a digit and not a reserved browser name.");
      } else if (forSave && neverSends(call, key) && !(stored && stored.call[key as "global"] === value && neverSends({ ...stored.call }, key))) {
        issue(path + ".call." + key, "pixel_name_taken", `${label}the browser or the page already uses the name "${value}", so this pixel never sends. Enter the name from the pixel's own code.`);
      }
    }
    if (call.version !== undefined && (typeof call.version !== "string" || !/^[0-9.]{1,8}$/.test(call.version))) {
      issue(path + ".call.version", "invalid_version", "Enter a version of up to 8 digits and dots.");
    }
    if (call.id_key !== undefined && (typeof call.id_key !== "string" || !/^[A-Za-z_]{1,16}$/.test(call.id_key))) {
      issue(path + ".call.id_key", "invalid_pixel_name", "Use 1 to 16 letters or underscores for the ID setting name.");
    }
  }

  const connectors = new Map<string, Connector>();
  const ids = new Set<string>();
  const keys = new Set<string>();
  const secrets = new Set(ctx?.secretAnswerKeys);
  const popupIds = ctx?.popupIds && new Set(ctx.popupIds);
  const browserSettings = new Map<ConnectorKind, string>();
  const storedPixels = new Map(ctx?.stored?.connectors.map(item => [item.id, item.pixel]));
  const storedCells = new Map(ctx?.stored?.plan.flatMap(row => row.cells).map(item => [item.key, item]));
  // The answers the field being checked already read in the stored cell.
  let keptAnswers = new Set<string>();
  let cellCount = 0;

  function connector(input: unknown, path: string): void {
    const issueCount = issues.length;
    if (!object(input, path, ["id", "name", "kind", "preset", ...KINDS])) return;
    if (typeof input.id !== "string" || !UUID.test(input.id)) {
      issue(path + ".id", "invalid_id", "Use a connector ID in UUID format.");
    } else {
      if (ids.has(input.id.toLowerCase())) issue(path + ".id", "duplicate_id", "Each connector needs its own ID.");
      ids.add(input.id.toLowerCase());
    }
    name(input.name, path + ".name");
    if (!choice(input.kind, KINDS)) issue(path + ".kind", "invalid_kind", "Choose a supported connector.");
    if (input.preset !== undefined && !choice(input.preset, PRESETS)) issue(path + ".preset", "invalid_preset", "Choose a supported preset.");
    if (input.kind === "web" || input.web !== undefined || input.preset === "ga4_server") web(input.web, path + ".web", input.preset);
    if (input.kind === "facebook" || input.facebook !== undefined) facebook(input.facebook, path + ".facebook");
    if (input.kind === "google_ads" || input.google_ads !== undefined) {
      const ads = input.google_ads;
      if (object(ads, path + ".google_ads", ["tag_id"]) && (typeof ads.tag_id !== "string" || !/^AW-\d+$/.test(ads.tag_id))) {
        issue(path + ".google_ads.tag_id", "invalid_tag", "Enter a Google Ads tag starting with AW- followed by digits.");
      }
    }
    if (input.kind === "applovin" || input.applovin !== undefined) {
      const al = input.applovin;
      if (object(al, path + ".applovin", ["event_key"])) {
        if (!populated(al.event_key)) issue(path + ".applovin.event_key", "invalid_key", "Enter the AppLovin event key.");
        noVault(al.event_key, path + ".applovin.event_key");
      }
    }
    if (input.kind === "app_account" || input.app_account !== undefined) {
      const app = input.app_account;
      if (object(app, path + ".app_account", ["base_url"])) url(app.base_url, path + ".app_account.base_url", true);
    }
    if (input.kind === "pixel" || input.pixel !== undefined) pixel(input.pixel, path + ".pixel", input.name, storedPixels.get(input.id as string));
    if (issues.length === issueCount && typeof input.id === "string") {
      connectors.set(input.id, input as Fields & Connector);
    }
  }

  function checkDestination(target: Connector, path: string): void {
    const destination = browserDestinationKey(target);
    if (destination === undefined) return;
    const previous = browserSettings.get(target.kind);
    if (previous !== undefined && previous !== destination) {
      issue(path, "browser_destination_conflict", "Choose the same browser destination for active connectors of this kind.");
    } else {
      browserSettings.set(target.kind, destination);
    }
  }

  function spans(input: unknown, path: string, allowSecret: boolean): void {
    if (!object(input, path)) return;
    for (const [key, span] of Object.entries(input)) {
      const p = path + "." + key;
      if (!SPAN_TOKEN.test(`{{v:${key}}}`)) issue(p, "invalid_span_key", "Use 1 to 32 lowercase letters, digits, or underscores for the variable slot.");
      if (!object(span, p, ["var", "format"])) continue;
      const ref = parseVarRef(span.var);
      if (!ref) issue(p + ".var", "invalid_variable", "Choose a variable for this field.");
      if (ref?.kind === "answer" && secrets.has(ref.name) && !allowSecret && !keptAnswers.has(span.var as string)) {
        issue(p + ".var", "secret_answer", "A hidden-typing answer can only be used to set an app account password.");
      }
      if (span.format !== undefined && typeof span.format !== "string") issue(p + ".format", "invalid_format", "Choose a text format.");
      noVault(span.format, p + ".format");
    }
  }

  function source(input: unknown, path: string, allowSecret: boolean, browserOnly: boolean): void {
    if (!object(input, path, ["template", "spans", "const", "vault", "event"])) return;
    const templateSource = "template" in input || "spans" in input;
    const alternatives = ["const", "vault", "event"].filter(k => k in input).length + Number(templateSource);
    if (alternatives !== 1) issue(path, "invalid_source", "Choose exactly one source for the field.");
    if (templateSource) {
      inlineVault(input.template, path + ".template", browserOnly);
      if (typeof input.template !== "string") issue(path + ".template", "invalid_template", "Provide text for the variable template.");
      spans(input.spans, path + ".spans", allowSecret);
      if (typeof input.template === "string" && record(input.spans)) {
        const slots = input.spans;
        const tokens = new RegExp(SPAN_TOKEN_RE.source, "g");
        let token: RegExpExecArray | null;
        while ((token = tokens.exec(input.template)) !== null) {
          if (!Object.prototype.hasOwnProperty.call(slots, token[1]!)) {
            issue(path + ".template", "missing_span", "Choose a variable for each slot in the template.");
            break;
          }
        }
      }
    }
    inlineVault(input.const, path + ".const", browserOnly);
    if ("const" in input && !(typeof input.const === "string" || typeof input.const === "boolean" || Number.isFinite(input.const))) {
      issue(path + ".const", "invalid_constant", "Enter text, a number, or a true or false value.");
    }
    if ("vault" in input) {
      vault(input.vault, path + ".vault");
      if (browserOnly) issue(path + ".vault", "browser_vault", "Saved keys can only be used in fields sent from the server.");
    }
    if ("event" in input && !choice(input.event, EVENT_FACTS)) issue(path + ".event", "invalid_event_fact", "Choose a supported event detail.");
  }

  function field(input: unknown, path: string, allowSecret: boolean, browserOnly: boolean): void {
    if (!object(input, path, ["name", "source", "transforms", "group"])) return;
    name(input.name, path + ".name");
    noVault(input.name, path + ".name");
    source(input.source, path + ".source", allowSecret, browserOnly);
    if (input.group !== undefined && !choice(input.group, GROUPS)) issue(path + ".group", "invalid_group", "Choose a supported field group.");
    if (input.transforms !== undefined) list(input.transforms, path + ".transforms", (change, p) => {
      if (choice(change, TRANSFORMS)) return;
      if (record(change) && Object.keys(change).length === 1 && typeof change.default === "string") {
        inlineVault(change.default, p + ".default", browserOnly);
        return;
      }
      issue(p, "invalid_transform", "Choose a supported field change or enter default text.");
    });
  }

  function rules(input: unknown, path: string, moment: unknown, kind: unknown, op: unknown, fieldNames: ReadonlySet<string>): void {
    if (!object(input, path, ["how_often", "on_existing", ...FLAGS, ...FILTERS])) return;
    for (const key of FLAGS) {
      if (input[key] !== undefined && typeof input[key] !== "boolean") issue(path + "." + key, "invalid_flag", "Choose whether this rule applies.");
    }
    for (const key of FILTERS) {
      if (input[key] !== undefined) list(input[key], path + "." + key, (item, p) => {
        if (key === "popups") {
          if (!populated(item) || popupIds?.has(item) === false) issue(p, "invalid_popup", "Choose a pop-up of this funnel.");
          return;
        }
        if (typeof item !== "string") issue(p, "invalid_filter", "Choose a text value for this rule.");
        else if (key === "require" && !fieldNames.has(item)) issue(p, "unknown_field", "Choose a required field from this cell.");
        else if (key === "existing_fields" && !fieldNames.has(item)) issue(p, "unknown_field", "Choose a field from this cell.");
        noVault(item, p);
      });
    }
    if (input.how_often !== undefined && !choice(input.how_often, ["always", "page", "session"])) {
      issue(path + ".how_often", "invalid_frequency", "Choose every time, once per page, or once per visit.");
    }
    if (input.only_if_browser_fired !== undefined && kind !== "facebook") {
      issue(path + ".only_if_browser_fired", "facebook_rule", "Only Facebook cells can depend on a browser pixel firing.");
    }
    if (input.browser_only !== undefined && kind !== "facebook") {
      issue(path + ".browser_only", "facebook_rule", "Only Facebook cells can choose browser-only delivery.");
    }
    if (input.existing_fields !== undefined && (kind !== "app_account" || op !== "profile")) {
      issue(path + ".existing_fields", "invalid_existing_rule", "Only an app account answers save can choose the fields sent for an existing account.");
    }
    if (input.on_existing === SKIP_RETURNING_PURCHASE) {
      if (moment !== "purchase" || kind === "app_account") {
        issue(path + ".on_existing", "invalid_existing_rule", "Choose this rule for a purchase event.");
      }
    } else if (input.on_existing !== undefined && (kind !== "app_account" || op !== "register" || !choice(input.on_existing, ["reset_password", "none"]))) {
      issue(path + ".on_existing", "invalid_existing_rule", "When registering an app account, choose whether to send a password reset.");
    }
  }

  function registerMessages(input: unknown, path: string): void {
    if (!object(input, path, REGISTER_MESSAGE_KEYS)) return;
    const entries = Object.entries(input);
    if (!entries.length) issue(path, "empty_messages", "Enter at least one sign-up message.");
    for (const [key, text] of entries) {
      const fieldPath = path + "." + key;
      if (!isRegisterMessageText(text)) issue(fieldPath, "invalid_message", "Enter a message of up to 120 characters.");
      noVault(text, fieldPath);
    }
  }

  function cell(input: unknown, path: string, moment: unknown): void {
    if (!object(input, path, ["key", "connector_id", "event", "op", "fields", "rules", "messages", "wait_s"])) return;
    if (!populated(input.key)) issue(path + ".key", "invalid_key", "Enter a key for this cell.");
    else if (keys.has(input.key)) issue(path + ".key", "duplicate_key", "Each cell needs its own key.");
    else keys.add(input.key);
    noVault(input.key, path + ".key");
    const target = typeof input.connector_id === "string" ? connectors.get(input.connector_id) : undefined;
    if (!target) issue(path + ".connector_id", "unknown_connector", "Choose a connector from this funnel.");
    else if (target.kind !== "pixel") checkDestination(target, path + ".connector_id");
    const kind = target?.kind;
    if (!isCellEvent(input.event, kind, input.op)) {
      issue(path + ".event", "invalid_name", "Enter an event name of 1 to 60 characters.");
    }
    noVault(input.event, path + ".event");
    if (input.op !== undefined && !choice(input.op, OPS)) issue(path + ".op", "invalid_action", "Choose a supported action.");
    if (forSave && kind === "app_account" && input.op === "set_password" && ctx?.secretAnswerKeys?.length) {
      const rules = input.rules as { parts?: unknown; screens?: unknown } | undefined;
      const allows = (ids: unknown, id: string) => !Array.isArray(ids) || !ids.length || ids.includes(id);
      const reachable = moment === "button_tapped" && ctx.passwordScreens?.some(screen =>
        screen.passwordPart && allows(rules?.parts, screen.passwordPart) && allows(rules?.screens, screen.public_id));
      const kept = ctx.stored?.plan.find(row => row.moment === moment)?.cells.find(cell => cell.key === input.key);
      if (!reachable && (!kept || JSON.stringify(kept) !== JSON.stringify(input))) {
        issue(path + ".op", "password_tap", "Choose the Create account button for hidden typing.");
      }
    }
    const register = kind === "app_account" && input.op === "register";
    if (input.messages !== undefined) {
      if (register) registerMessages(input.messages, path + ".messages");
      else issue(path + ".messages", "invalid_messages", "Set sign-up messages only for app account registration.");
    }
    if (input.wait_s !== undefined) {
      if (!register) issue(path + ".wait_s", "invalid_wait", 'Set "Wait at most" only for app account registration.');
      else if (!isRegisterWait(input.wait_s)) issue(path + ".wait_s", "invalid_wait", "Enter a whole number of seconds from 1 to 120.");
    }
    if (Array.isArray(input.fields) && input.fields.length > 40) issue(path + ".fields", "field_count", "Use at most 40 fields in a cell.");
    const browserOnlyRule = record(input.rules) && input.rules.browser_only === true;
    const browserOnly = (kind !== undefined && (BROWSER_KINDS.has(kind) || kind === "pixel"))
      || (kind === "facebook" && (browserOnlyRule || (target?.facebook?.browser === true && !target.facebook.server)));
    const fieldNames = new Set<string>();
    const ga4 = forSave && target?.preset === "ga4_server";
    const tids: Partial<Record<"event" | "custom", boolean>> = {};
    const storedCell = typeof input.key === "string" ? storedCells.get(input.key) : undefined;
    const sameCell = storedCell?.connector_id === input.connector_id && storedCell?.op === input.op;
    list(input.fields, path + ".fields", (item, p) => {
      keptAnswers = new Set(sameCell && record(item) ? storedCell!.fields.flatMap(({ name: old, source: from }) =>
        old === item.name && "spans" in from ? Object.values(from.spans).map(span => span.var) : []) : []);
      field(item, p, kind === "app_account" && input.op === "set_password", browserOnly);
      if (!record(item) || typeof item.name !== "string") return;
      if (forSave && item.name.toLowerCase() === "funnel_source"
        && !(target?.preset === "amplitude" && item.name === "funnel_source"
          && record(item.source) && item.source.const === "Join-funnel")
        && !(sameCell && storedCell?.fields.some(old => old.name === item.name && JSON.stringify(old) === JSON.stringify(item)))) {
        issue(p + ".name", "reserved_property", "Choose another name. funnel_source is reserved.");
      }
      fieldNames.add(item.name);
      if (forSave && kind === "facebook" && META_MATCH_KEYS.includes(item.name) && item.group !== "user_data") {
        issue(p + ".group", "meta_user_group", "Choose User data for the Facebook matching field " + item.name + ".");
      }
      if (ga4 && item.name.startsWith("ep.")) {
        issue(p + ".name", "ga_ep_prefix", "Remove the ep. prefix from the field name. Google Analytics adds it when sending.");
      }
      const group = item.group ?? "event";
      if (ga4 && item.name === "tid" && (group === "event" || group === "custom")) {
        const literal = record(item.source) ? item.source.const : undefined;
        const hasDefault = Array.isArray(item.transforms) && item.transforms.some(t => record(t) && populated(t.default));
        tids[group] = typeof literal !== "string" || populated(literal) || hasDefault;
      }
    });
    // Stored plans with incomplete partner mappings stay readable for repair.
    if (forSave && Array.isArray(input.fields)) {
      if (ga4 && !(tids.custom ?? tids.event)) {
        issue(path + ".fields", "ga_tid_missing", "Choose a tid field for the Google Analytics measurement ID.");
      }
      const message = pixelFieldIssue(kind, input.event, input.fields);
      if (message) issue(path + ".fields", "missing_pixel_field", message);
    }
    rules(input.rules, path + ".rules", moment, kind, input.op, fieldNames);
  }

  try {
    if ((JSON.stringify(value)?.length ?? 0) > 200_000) {
      return [{ path: "connectors", code: "area_size", message: "Use at most 200,000 characters for the connectors and event plan." }];
    }
  } catch {
    return [{ path: "connectors", code: "invalid_json", message: "Provide settings that can be saved as JSON." }];
  }
  if (!object(value, "connectors", ["v", "connectors", "plan", "secret_answers"])) return issues;
  if (value.v !== 1) issue("v", "invalid_version", "Use version 1 of the connector settings.");
  if (value.secret_answers !== undefined) list(value.secret_answers, "secret_answers", (key, p) => {
    if (typeof key !== "string") issue(p, "invalid_question_key", "Choose a question key.");
    else if (ctx?.secretAnswerKeys === undefined) secrets.add(key);
  });
  list(value.connectors, "connectors", connector);
  list(value.plan, "plan", (row, path) => {
    if (!object(row, path, ["moment", "cells"])) return;
    if (!choice(row.moment, DYN_MOMENTS)) issue(path + ".moment", "invalid_moment", "Choose a supported moment.");
    if (Array.isArray(row.cells)) cellCount += row.cells.length;
    list(row.cells, path + ".cells", (item, p) => cell(item, p, row.moment));
  });
  if (cellCount > 300) issue("plan", "cell_count", "Use at most 300 cells in the event plan.");
  return issues;
}
