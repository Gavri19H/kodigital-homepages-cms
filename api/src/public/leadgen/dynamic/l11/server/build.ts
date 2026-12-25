import { loopsTestEndings } from "./test-endings";
import { normalizeMetaEmail, normalizeMetaName, normalizeMetaPhone, sha256Hex } from "../../../../../leadgen/meta-hash";
import { deriveFbc } from "../../../../../leadgen/s2s-dispatch";
import { formatValue } from "../../l1/formats";
import type { AdIds } from "../../shared/attribution";
import type { DynEventEnvelope } from "../../shared/moments";
import { SPAN_TOKEN_RE } from "../../shared/variables";
import { personalRule } from "../../../personal-address";
import { isGoogleAnalytics } from "../shared/google";
import { hasVaultReference, type Cell, type CellField, type Connector, type FieldSource, type PresetKey, type WebSpec } from "../shared/model";
import { pickTemplate, UNIT_VALUE_FORMAT, visitorUnitValue, type PickFormatContext } from "../shared/picks";
import { applyTransforms } from "./transforms";

export interface EventContext {
  envelope: DynEventEnvelope;
  values: Record<string, unknown>;
  formatContexts?: Record<string, PickFormatContext>;
  page: { url?: string; referrer?: string; userAgent?: string; clientIp?: string };
}

type Fields = Record<string, unknown>;
type FieldGroups = Record<NonNullable<CellField["group"]>, Fields>;
type Destination = { url: string; body: object };

export interface PresetDef {
  key: PresetKey;
  label: string;
  defaults: WebSpec;
  envelope(ctx: EventContext, groups: FieldGroups, cell: Cell): object | Destination[];
  testMark?(body: Fields, ctx: EventContext): object | void;
}

export interface BuiltRequest {
  method: WebSpec["method"];
  url: string;
  headers: Record<string, string>;
  body?: string;
  contentType?: string;
  key: string;
}

const VAULT_TOKEN = /\{\{vault:([A-Za-z0-9_-]+)\}\}/g;
const TEMPLATE_PART = new RegExp(SPAN_TOKEN_RE.source + "|" + VAULT_TOKEN.source + "|\\{", "g");
const vaultToken = (name: string): string => "{{vault:" + name + "}}";

export function resolveSource(src: FieldSource, ctx: EventContext): unknown {
  if ("const" in src) return src.const;
  if ("vault" in src) return vaultToken(src.vault);
  if ("template" in src) {
    return pickTemplate(src, ({ var: ref, format }) => {
      if (!Object.hasOwn(ctx.values, ref)) return undefined;
      const value = ctx.values[ref];
      if (!format || value === undefined) return value;
      const context = ctx.formatContexts?.[ref] ?? { locale: "en-US" };
      if (format === UNIT_VALUE_FORMAT) return visitorUnitValue(value, context.unit);
      const feetAndInches = format === "unit_visitor" && context.unit?.pair === "cm_ftin" && context.unit.chosen === "alt";
      return formatValue(value, feetAndInches ? "cm_ftin" : format, context);
    });
  }

  const { envelope, page } = ctx;
  switch (src.event) {
    case "event_id": return envelope.event_id;
    case "event_name": return envelope.moment;
    case "ts_ms": return envelope.ts;
    case "ts_s": return Math.floor(envelope.ts / 1000);
    case "ts_iso": {
      const date = new Date(envelope.ts);
      return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
    }
    case "test": return envelope.test;
    case "page_url": return page.url;
    case "referrer": return page.referrer;
    case "user_agent": return page.userAgent;
    case "client_ip": return page.clientIp;
  }
}

export function setPath(target: Fields | unknown[], path: string, value: unknown): void {
  if (value === undefined) return;
  const parts = Array.from(path.matchAll(/([^.[\]]+)|\[(\d+)\]/g), m => m[1] ?? Number(m[2]));
  let node: object = target;
  for (const [i, key] of parts.entries()) {
    const next = parts[i + 1];
    let child: unknown;
    if (next === undefined) {
      // A later sibling path can extend a picked object. Keep the event snapshot intact.
      child = typeof value === "object" && value !== null ? structuredClone(value) : value;
    } else {
      const existing: unknown = Object.hasOwn(node, key) ? Reflect.get(node, key) : undefined;
      const array = typeof next === "number";
      child = existing !== null && typeof existing === "object" && Array.isArray(existing) === array
        ? existing : array ? [] : {};
    }
    // Define an own property even for field names inherited from Object.prototype.
    Object.defineProperty(node, key, { value: child, enumerable: true, writable: true, configurable: true });
    if (next !== undefined) node = child as object;
  }
}

// CAPI contact fields use the CMS's Meta normalizers. A cell can already have
// hashed its field explicitly, in which case that digest goes through once.
async function metaUserField(field: CellField, value: unknown, literalBrace: string): Promise<unknown> {
  if (value === undefined || field.transforms?.includes("sha256") || hasVaultReference(value)) return value;
  const raw = typeof value === "string" ? value.replaceAll(literalBrace, "{") : value;
  let text: string;
  switch (field.name) {
    case "em": text = normalizeMetaEmail(raw); break;
    case "ph": text = normalizeMetaPhone(raw); break;
    case "fn":
    case "ln": text = normalizeMetaName(raw); break;
    case "external_id": text = String(raw ?? "").trim().toLowerCase(); break;
    default: return value;
  }
  return text === "" ? undefined : sha256Hex(text);
}

function facebookContext(user: Fields, ctx: EventContext): void {
  const attribution = ctx.envelope.props.attribution as AdIds | undefined;
  const fbclid = attribution?.latest?.click_ids?.fbclid ?? attribution?.first?.click_ids?.fbclid ?? "";
  const fbc = deriveFbc(fbclid, String(user.fbc ?? attribution?.fbc ?? ""), ctx.envelope.ts);
  if (fbc) user.fbc = fbc;
  if (attribution?.fbp) user.fbp ??= attribution.fbp;
  if (ctx.page.userAgent !== undefined) user.client_user_agent ??= ctx.page.userAgent;
  if (ctx.page.clientIp !== undefined) user.client_ip_address ??= ctx.page.clientIp;
}

const FACEBOOK_WEB: WebSpec = {
  method: "POST", url: "https://graph.facebook.com", headers: [], body: "json",
};

function appendQuery(url: string, query: string): string {
  if (query === "") return url;
  const fragment = url.indexOf("#");
  const base = fragment < 0 ? url : url.slice(0, fragment);
  const separator = !base.includes("?") ? "?" : /[?&]$/.test(base) ? "" : "&";
  return base + separator + query + (fragment < 0 ? "" : url.slice(fragment));
}

function facebookUrl(base: string, version: string, pixel: string): string {
  const suffix = "/" + encodeURIComponent(version) + "/" + encodeURIComponent(pixel) + "/events";
  const url = base.replace(/^[^?#]+/, path => path.endsWith(suffix) ? path : path.replace(/\/+$/, "") + suffix);
  return new URL(url).searchParams.has("access_token") ? url : appendQuery(url, "access_token=" + vaultToken("capi_token"));
}

// Query strings and forms carry scalar parameters. Use the same dot and [n]
// paths as the field picker for nested values, and retain literal preset keys such as ep.screen.
function encodeFields(fields: object): string {
  const params = new URLSearchParams();
  function append(key: string, value: unknown): void {
    if (value === undefined) return;
    if (Array.isArray(value)) {
      if (value.length === 0) params.append(key, "[]");
      value.forEach((item, i) => append(key + "[" + i + "]", item));
    } else if (value !== null && typeof value === "object") {
      const entries = Object.entries(value);
      if (entries.length === 0) params.append(key, "{}");
      for (const [name, item] of entries) append(key + "." + name, item);
    } else {
      params.append(key, String(value));
    }
  }
  for (const [key, value] of Object.entries(fields)) append(key, value);
  // Keep reference names readable in the retry row. The send encodes their values.
  return params.toString().replace(/%7B%7Bvault%3A([A-Za-z0-9_-]+)%7D%7D/g, (_, name: string) => vaultToken(name));
}

function encodeRequest(web: WebSpec, { url, body }: Destination, key: string, literalBrace: string): BuiltRequest {
  const headers: Record<string, string> = Object.fromEntries(web.headers.map(header => [
    header.name, header.vault === undefined ? header.value ?? "" : vaultToken(header.vault),
  ]));
  url = url.replaceAll(literalBrace, "%7B");
  if (web.body === "query") {
    return { key, method: web.method, url: appendQuery(url, encodeFields(body).replaceAll(literalBrace, "%7B")), headers };
  }
  const json = web.body === "json";
  const contentType = json ? "application/json" : "application/x-www-form-urlencoded";
  if (!Object.keys(headers).some(name => name.toLowerCase() === "content-type")) headers["Content-Type"] = contentType;
  const encoded = json ? JSON.stringify(body).replaceAll(literalBrace, "\\u007b") : encodeFields(body).replaceAll(literalBrace, "%7B");
  return { key, method: web.method, url, headers, contentType, body: encoded };
}

// A picked value can contain literal vault syntax. Quote its opening braces
// through interpolation, then write them as ordinary JSON or URL escapes.
// The marker survives case transforms and form encoding and never enters a retry row.
function quoteData<T>(value: T, brace: string): T {
  if (typeof value === "string") return value.replaceAll("{", brace) as T;
  if (value === null || typeof value !== "object") return value;
  let changed = false;
  const entries = Object.entries(value).map(([key, child]) => {
    const name = key.replaceAll("{", brace);
    const quoted: unknown = quoteData(child, brace);
    if (name !== key || quoted !== child) changed = true;
    return [name, quoted] as const;
  });
  if (!changed) return value;
  return (Array.isArray(value) ? entries.map(([, child]) => child) : Object.fromEntries(entries)) as T;
}

async function fieldValue(field: CellField, ctx: EventContext, quotedCtx: EventContext, brace: string): Promise<unknown> {
  const { source, transforms } = field;
  const value = await applyTransforms(resolveSource(source, ctx), transforms);
  if (!hasVaultReference(value)) return typeof value === "object" ? quoteData(value, brace) : value;
  // Preserve complete references authored in the template. Pieces of visitor
  // text and adjacent literal braces must not assemble a new reference.
  const quotedSource = "template" in source
    ? { ...source, template: source.template.replace(TEMPLATE_PART, part => part === "{" ? brace : part) }
    : source;
  return applyTransforms(resolveSource(quotedSource, quotedCtx), transforms);
}

function facebookEnvelope(ctx: EventContext, groups: FieldGroups, cell: Cell): Fields {
  return { data: [{
    event_name: cell.event, event_id: ctx.envelope.event_id, event_time: Math.floor(ctx.envelope.ts / 1000),
    action_source: "website", event_source_url: ctx.page.url, user_data: groups.user_data,
    custom_data: { ...groups.event, ...groups.custom },
  }] };
}

// Use only the configured Amplitude connection's own address endings.
// This affects the event marker alone, never the visitor's permissions,
// the signed test flag, or the payload of a different connection.
function amplitudeTestAddress(setting: string | undefined, groups: FieldGroups, ctx: EventContext): boolean {
  if (!setting) return false;
  const endings = loopsTestEndings(setting);
  const email = groups.set.email ?? groups.event.email ?? groups.user.email ?? ctx.envelope.props.email
    ?? ctx.values["ready:account_email"] ?? groups.custom.user_id;
  return typeof email === "string" && endings.some(ending =>
    ending.startsWith("@") && email.trim().toLowerCase().endsWith(ending));
}

const { holdsMail } = personalRule([]);

/** Google Analytics gets no finished value that holds a mail address (S0-0210). Other partners match visitors by it on purpose. */
function withoutMail(value: unknown): unknown {
  if (typeof value === "string") return holdsMail(value) ? undefined : value;
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(withoutMail).filter(item => item !== undefined);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withoutMail(item)]).filter(([, item]) => item !== undefined));
}

export async function buildCellRequests(connector: Connector, cell: Cell, ctx: EventContext, preset?: PresetDef): Promise<BuiltRequest[]> {
  const fb = connector.kind === "facebook" && connector.facebook?.server ? connector.facebook : undefined;
  if (connector.kind !== "web" && !fb) return [];
  const web = connector.web ?? preset?.defaults ?? (fb && FACEBOOK_WEB);
  if (!web) return [];

  const literalBrace = "_" + crypto.getRandomValues(new Uint32Array(4)).join("_") + "_";
  const quotedCtx = quoteData(ctx, literalBrace);
  const groups: FieldGroups = { event: {}, user: {}, set: {}, set_once: {}, unset: {}, contact: {}, custom: {}, user_data: {} };
  for (const field of cell.fields) {
    const group = (preset || fb) ? field.group ?? "event" : "event";
    let value = await fieldValue(field, ctx, quotedCtx, literalBrace);
    if (fb && group === "user_data") value = await metaUserField(field, value, literalBrace);
    setPath(groups[group], field.name, value);
  }
  if (fb) facebookContext(groups.user_data, quotedCtx);
  // INT-F11c: a plain web address names the cell's event so the receiver can tell
  // events apart. A field the operator names "event" still wins.
  const payload = preset?.envelope(quotedCtx, groups, cell)
    ?? (fb ? facebookEnvelope(quotedCtx, groups, cell) : { event: quoteData(cell.event, literalBrace), ...groups.event });
  const targets: Destination[] = Array.isArray(payload) ? payload
    : [{ url: web.url, body: isGoogleAnalytics(connector) ? withoutMail(payload) as object : payload }];
  const markTest = ctx.envelope.test || (connector.preset === "amplitude" &&
    amplitudeTestAddress(web.test_address_pattern, groups, ctx));
  const requests = targets.map(target => {
    if (!markTest) return target;
    if (preset?.testMark) {
      const body = structuredClone(target.body) as Fields;
      return { ...target, body: preset.testMark(body, quotedCtx) ?? body };
    }
    if (fb) return { ...target, body: { ...target.body, test_event_code: vaultToken("test_event_code") } };
    return target;
  });

  const key = [ctx.envelope.event_id, connector.id, cell.key].join(":");
  if (!fb) return requests.map(request => encodeRequest(web, request, key, literalBrace));
  if (requests.length === 0) return [];
  const pixels = [...new Set(fb.pixel_ids)];
  if (requests.length !== 1 && requests.length !== pixels.length) throw new Error("Expected one Facebook body or one per pixel");
  return pixels.map((pixel, i) => {
    const { url, body } = requests[requests.length === 1 ? 0 : i]!;
    const request = { url: facebookUrl(url, fb.api_version, pixel), body };
    return encodeRequest({ ...web, method: "POST", body: "json" }, request, key + ":" + pixel, literalBrace);
  });
}

export class MissingKeyError extends Error {
  constructor(readonly keyName: string) {
    super("Key " + keyName + " is missing");
    this.name = "MissingKeyError";
  }
}

// Keep the placeholder request available if the sender hands its resolved copy back for retry.
const retryTemplates = new WeakMap<BuiltRequest, BuiltRequest>();

export function requestShapeForRetry(req: BuiltRequest): BuiltRequest {
  const template = retryTemplates.get(req) ?? req;
  return { ...template, headers: { ...template.headers } };
}

export async function resolveSecrets(req: BuiltRequest, lookup: (name: string) => Promise<string | undefined>): Promise<BuiltRequest> {
  const template = requestShapeForRetry(req);
  const values = new Map<string, string>();
  for (const text of [template.url, ...Object.values(template.headers), template.body ?? ""]) {
    for (const [, name] of text.matchAll(VAULT_TOKEN)) {
      if (values.has(name!)) continue;
      const value = await lookup(name!);
      if (value === undefined) throw new MissingKeyError(name!);
      values.set(name!, value);
    }
  }

  const raw = (value: string) => value;
  const replace = (text: string, escape = raw) => text.replace(VAULT_TOKEN, (_, name: string) => escape(values.get(name)!));
  const headers = Object.fromEntries(Object.entries(template.headers).map(([key, value]) => [key, replace(value)]));
  const resolved = { ...template, url: replace(template.url, encodeURIComponent), headers };
  if (template.body !== undefined) {
    const contentType = template.contentType ?? Object.entries(headers).find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "";
    const type = contentType.split(";", 1)[0]!.trim().toLowerCase();
    const escape = type === "application/json" || type.endsWith("+json") ? (s: string) => JSON.stringify(s).slice(1, -1)
      : type === "application/x-www-form-urlencoded" ? encodeURIComponent : raw;
    resolved.body = replace(template.body, escape);
  }
  retryTemplates.set(resolved, template);
  return resolved;
}
