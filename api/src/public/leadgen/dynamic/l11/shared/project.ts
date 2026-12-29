import { DYN_MOMENTS, type DynMoment } from "../../shared/moments";
import { parseVarRef, SPAN_TOKEN_RE, type VarSpan } from "../../shared/variables";
import { browserDestinationKey, hasVaultReference, isCellEvent, isConnectorUrl, isRegisterMessageText, isRegisterWait,
  pixelGlobal, pixelScriptUrl, REGISTER_MESSAGE_KEYS, SKIP_RETURNING_PURCHASE, type Cell, type CellField, type CellRules, type Connector,
  type ConnectorKind, type ConnectorsArea, type FieldSource, type PixelCall, type Transform } from "./model";

interface ProjectedField {
  n: string;
  s: FieldSource;
  t?: Transform[];
  g?: CellField["group"];
}

export interface ProjectedCell {
  k: string;
  c: "s" | "fb" | "gads" | "al" | "app" | "px";
  /** Pixel connection id, for "px" cells. */
  x?: string;
  e?: string;
  op?: Cell["op"];
  msg?: Cell["messages"];
  wait_s?: number;
  r?: CellRules;
  f?: ProjectedField[];
  v?: string[];
  formatRefs?: string[];
}

export interface PublicConnectorsPlan {
  fb_owned?: true;
  fb?: { pixel_ids: string[] };
  gads?: { tag_id: string };
  al?: { event_key: string };
  app?: { base_url: string };
  px?: Array<{ c: string; u: string; id: string; call: PixelCall }>;
  m: Partial<Record<DynMoment, ProjectedCell[]>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

function publicFilter(value: unknown): value is string[] | undefined {
  return value === undefined || (isStringList(value) && !value.some(hasVaultReference));
}

// Picker spans can survive edits that remove their token from the template.
// Read refs in token order and keep picker-only metadata on the server.
function* usedSpans(source: Extract<FieldSource, { template: string }>): Generator<[string, VarSpan]> {
  if (typeof source.template !== "string" || !isRecord(source.spans)) return;
  const tokens = new RegExp(SPAN_TOKEN_RE);
  let match;
  while ((match = tokens.exec(source.template))) {
    const key = match[1]!;
    if (Object.prototype.hasOwnProperty.call(source.spans, key)) {
      const span = source.spans[key];
      if (span && parseVarRef(span.var)) yield [key, span];
    }
  }
}

function publicSource(source: FieldSource, secretRefs: ReadonlySet<string>, allowPassword: boolean): FieldSource | undefined {
  if ("vault" in source) return undefined;
  if ("const" in source) {
    if (typeof source.const === "string" || typeof source.const === "boolean" || typeof source.const === "number") {
      return { const: source.const };
    }
    return undefined;
  }
  if ("event" in source) return typeof source.event === "string" && !hasVaultReference(source.event) ? { event: source.event } : undefined;
  if (typeof source.template !== "string" || !isRecord(source.spans)) return undefined;

  const spans: Record<string, VarSpan> = Object.create(null);
  for (const [key, span] of usedSpans(source)) {
    if ((!allowPassword && secretRefs.has(span.var)) || hasVaultReference(span.format)) return undefined;
    spans[key] = typeof span.format === "string" ? { var: span.var, format: span.format } : { var: span.var };
  }
  return { template: source.template, spans };
}

function publicRules(cell: Cell, kind: ConnectorKind): CellRules {
  const { rules } = cell;
  const result: CellRules = {};
  if (typeof rules.how_often === "string") result.how_often = rules.how_often;
  for (const key of ["first_purchase_only", "plans_only", "new_accounts_only", "only_if_browser_fired"] as const) {
    if (typeof rules[key] === "boolean") result[key] = rules[key];
  }
  if (isStringList(rules.screens)) result.screens = [...rules.screens];
  if (isStringList(rules.parts)) result.parts = [...rules.parts];
  if (isStringList(rules.popups)) result.popups = [...rules.popups];
  if (kind === "app_account") {
    if (cell.op === "register" && (rules.on_existing === "reset_password" || rules.on_existing === "none")) {
      result.on_existing = rules.on_existing;
    }
    if (cell.op === "profile" && isStringList(rules.existing_fields) && publicFilter(rules.existing_fields)) {
      result.existing_fields = [...rules.existing_fields];
    }
  } else if (rules.on_existing === SKIP_RETURNING_PURCHASE) {
    result.on_existing = rules.on_existing;
  }
  return result;
}

function serverCell(cell: Cell, connector: Connector, secretRefs: ReadonlySet<string>): ProjectedCell {
  const refs = new Set<string>();
  const formatRefs = new Set<string>();
  for (const { source } of cell.fields) {
    if (!("vault" in source) && "template" in source) {
      for (const [, span] of usedSpans(source)) {
        if (secretRefs.has(span.var)) continue;
        refs.add(span.var);
        if (span.format) formatRefs.add(span.var);
      }
    }
  }
  if (connector.preset === "amplitude") {
    refs.add("ready:device_id");
    refs.add("ready:app_user_id");
  } else if (connector.preset === "ga4_server") {
    refs.add("ready:session_id");
    refs.add("ready:app_user_id");
  }
  const result: ProjectedCell = { k: cell.key, c: "s", r: publicRules(cell, connector.kind), v: [...refs] };
  if (formatRefs.size) result.formatRefs = [...formatRefs];
  return result;
}

type BrowserChannel = Exclude<ProjectedCell["c"], "s">;

function browserChannel(plan: PublicConnectorsPlan, connector: Connector): BrowserChannel | undefined {
  switch (connector.kind) {
    case "facebook":
      if (!connector.facebook?.browser) return undefined;
      plan.fb ??= { pixel_ids: [...connector.facebook.pixel_ids] };
      return "fb";
    case "google_ads":
      if (!connector.google_ads) return undefined;
      plan.gads ??= { tag_id: connector.google_ads.tag_id };
      return "gads";
    case "applovin":
      if (!connector.applovin) return undefined;
      plan.al ??= { event_key: connector.applovin.event_key };
      return "al";
    case "app_account":
      if (!connector.app_account) return undefined;
      plan.app ??= { base_url: connector.app_account.base_url };
      return "app";
    case "pixel": {
      if (plan.px?.some(entry => entry.c === connector.id)) return "px";
      const entry = publicPixel(connector);
      if (!entry) return undefined;
      (plan.px ??= []).push(entry);
      return "px";
    }
  }
}

const PIXEL_CALL_KEYS = ["global", "style", "init", "track", "dispatch", "queue", "version", "id_key", "name_var"] as const;

// Copy only the known call settings, and only when no stored value is a saved key reference.
function publicPixel(connector: Connector): NonNullable<PublicConnectorsPlan["px"]>[number] | undefined {
  const spec = connector.pixel;
  if (!isRecord(spec) || !isRecord(spec.call) || typeof spec.script_url !== "string" || typeof spec.pixel_id !== "string"
      || hasVaultReference(spec.script_url) || hasVaultReference(spec.pixel_id)) return undefined;
  const u = pixelScriptUrl(spec);
  if (!isConnectorUrl(u)) return undefined;
  const call: Record<string, string> = {};
  for (const key of PIXEL_CALL_KEYS) {
    const value: unknown = spec.call[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || hasVaultReference(value)) return undefined;
    call[key] = key === "global" ? pixelGlobal(value) : value;
  }
  if (!call.global || !call.track || !call.style) return undefined;
  return { c: connector.id, u, id: spec.pixel_id, call: call as unknown as PixelCall };
}

function usesServerKey(field: CellField): boolean {
  const source = field.source;
  return "vault" in source || ("const" in source && hasVaultReference(source.const))
    || ("template" in source && hasVaultReference(source.template))
    || (Array.isArray(field.transforms) && field.transforms.some(change => typeof change === "object" && hasVaultReference(change?.default)));
}

function browserCell(plan: PublicConnectorsPlan, cell: Cell, connector: Connector, secretRefs: ReadonlySet<string>, hasServerLeg: boolean): ProjectedCell | undefined {
  if (hasVaultReference(cell.event) || hasVaultReference(cell.op) || !publicFilter(cell.rules.require)) return undefined;
  const fields: ProjectedField[] = [];
  const serverFields = new Set<string>();
  for (const field of cell.fields) {
    if (usesServerKey(field)) {
      const secretAnswer = "template" in field.source
        && [...usedSpans(field.source)].some(([, span]) => secretRefs.has(span.var));
      if (hasServerLeg && !secretAnswer) serverFields.add(field.name);
      continue;
    }
    if (hasVaultReference(field.name) || hasVaultReference(field.group)
        || (Array.isArray(field.transforms) && field.transforms.some(hasVaultReference))) continue;
    const source = publicSource(field.source, secretRefs, connector.kind === "app_account" && cell.op === "set_password");
    if (!source) continue;
    const projected: ProjectedField = { n: field.name, s: source };
    if (typeof field.group === "string") projected.g = field.group;
    if (Array.isArray(field.transforms) && field.transforms.length) {
      const transforms: Transform[] = [];
      for (const transform of field.transforms) {
        if (typeof transform === "string") transforms.push(transform);
        else if (typeof transform?.default === "string") transforms.push({ default: transform.default });
      }
      if (transforms.length) projected.t = transforms;
    }
    fields.push(projected);
  }
  const rules = publicRules(cell, connector.kind);
  // The combined Facebook destination checks its vault fields during server delivery.
  // Any other missing prerequisite makes this browser delivery ineligible.
  for (const name of cell.rules.require ?? []) {
    if (fields.some(field => field.n === name)) (rules.require ??= []).push(name);
    else if (!serverFields.has(name)) return undefined;
  }
  const channel = browserChannel(plan, connector);
  if (!channel) return undefined;
  const result: ProjectedCell = { k: cell.key, c: channel, e: cell.event, f: fields, r: rules };
  if (channel === "px") result.x = connector.id;
  if (typeof cell.op === "string") result.op = cell.op;
  if (connector.kind === "app_account" && cell.op === "register") {
    if (isRecord(cell.messages)) {
      for (const key of REGISTER_MESSAGE_KEYS) {
        const text = cell.messages[key];
        if (isRegisterMessageText(text) && !hasVaultReference(text)) (result.msg ??= {})[key] = text;
      }
    }
    if (isRegisterWait(cell.wait_s)) result.wait_s = cell.wait_s;
  }
  return result;
}

export function projectConnectorsArea(area: ConnectorsArea): PublicConnectorsPlan | undefined {
  if (!area || area.v !== 1 || !Array.isArray(area.plan) || !Array.isArray(area.connectors)) return undefined;
  if (area.secret_answers !== undefined && !isStringList(area.secret_answers)) return undefined;
  const connectors = new Map<string, Connector>();
  for (const connector of area.connectors) {
    if (!connector || typeof connector.id !== "string" || connectors.has(connector.id)) return undefined;
    connectors.set(connector.id, connector);
  }
  const secretRefs = new Set((area.secret_answers ?? []).map(key => `answer:${key}`));
  const destinations = new Map<ConnectorKind, string>();
  const cellKeys = new Set<string>();
  const plan: PublicConnectorsPlan = { fb_owned: true, m: {} };
  for (const row of area.plan) {
    if (!row || !DYN_MOMENTS.includes(row.moment) || !Array.isArray(row.cells)) return undefined;
    for (const cell of row.cells) {
      if (!cell || typeof cell.key !== "string" || cellKeys.has(cell.key) || typeof cell.event !== "string"
          || !isRecord(cell.rules) || !Array.isArray(cell.fields)
          || !cell.fields.every(field => field && typeof field.name === "string" && isRecord(field.source))) {
        return undefined;
      }
      cellKeys.add(cell.key);
      const { popups } = cell.rules;
      if (!publicFilter(popups) || popups?.some(id => !id.trim())) continue;
      const connector = connectors.get(cell.connector_id);
      if (!connector || !isCellEvent(cell.event, connector.kind, cell.op) || hasVaultReference(cell.key)
          || hasVaultReference(cell.rules.how_often) || !publicFilter(cell.rules.screens) || !publicFilter(cell.rules.parts)) continue;
      const server = connector.kind === "web"
        || (connector.kind === "facebook" && connector.facebook?.server === true && !cell.rules.browser_only);
      if (connector.kind === "pixel") {
        // Browser-only and keyed by connection id: never part of the one-destination-per-kind map.
        const browser = browserCell(plan, cell, connector, secretRefs, false);
        if (browser) (plan.m[row.moment] ??= []).push(browser);
        continue;
      }
      const destination = browserDestinationKey(connector);
      if (destination !== undefined) {
        const browser = browserCell(plan, cell, connector, secretRefs, server);
        if (browser) {
          const previous = destinations.get(connector.kind);
          if (previous !== undefined && previous !== destination) return undefined;
          destinations.set(connector.kind, destination);
          (plan.m[row.moment] ??= []).push(browser);
        }
      }
      if (server) (plan.m[row.moment] ??= []).push(serverCell(cell, connector, secretRefs));
    }
  }
  // A configured cell owns the pixel even when its browser and server sends are both disabled.
  return cellKeys.size ? plan : undefined;
}
