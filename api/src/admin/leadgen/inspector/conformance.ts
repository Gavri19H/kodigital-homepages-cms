import { containsPlaceholder, PLACEHOLDER_SAVE_ERROR } from "../../../ai/site-audience";
import { validateSection } from "../../../leadgen/sections";
import { validateOfferCreate } from "../../../leadgen/validation";
import { LEADGEN_THEME_ROLES, REQUIRED_FIELDS, validateSectionContent } from "../../../public/leadgen/components/content-schema";
import { COMPONENT_CATALOG, type ComponentType } from "../../../public/leadgen/components/registry";
import { validateFrameConfig } from "../../../public/leadgen/designs/frames";
import { FUNNEL_TOKEN_ROLE_LABELS, isThemeIdRef, validateTheme, type ThemeRecord } from "../../../public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../../../public/leadgen/dynamic";
import type { KeyDef } from "../../../public/leadgen/dynamic/keys";
import { defaultVisualProps, type VisualKind } from "../../../public/leadgen/dynamic/l6/visual-model";
import { DEFAULT_OFFER_SETTINGS, validateOfferDoc } from "../../../public/leadgen/dynamic/l8/model";
import { CHECKOUT_DEFAULTS } from "../../../public/leadgen/dynamic/l9/model";
import { dynComponents, dynOptionGroups, dynQuoteAreas, dynSectionFields } from "../../../public/leadgen/dynamic/registry";
import { MEDIA_PENDING_REF } from "../../../public/view-models/media-url";
import { ALLOWED_SETTINGS_KEYS, validateScriptField } from "../../../settings/custom-html";
import { asIntId, buildAuctionSettings, DEFAULT_SETTINGS as auctionDefaults, trimmedString } from "../auctions-handlers";
import { dynLibraryTiles } from "../dynamic/slots";
import { collectScalarUpdates } from "../offers-handlers";
import { ADD_PART_TYPES } from "../studio/add-part";
import { validateThemeBody } from "../themes-handlers";
import { collect, isUnchanged, load, resolveRowPath, touch } from "./binder";
import { entryForNode } from "./engine";
import { multiChoiceLabels } from "./render";
import { TYPE_MAPS } from "./spec";
import { PENDING_CONTROLS } from "./spec/pending";
import type {
  Binding, CatalogueControl, CatalogueEntry, ControlId, ExecLane, InspectorWidgetDef, ScalarBinding, SpecFile, SwapBinding,
} from "./types";

export interface ConformanceProblem {
  check: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  lane: ExecLane | null;
  entry: string | null;
  control: ControlId | null;
  message: string;
}

export interface ConformanceInput {
  catalogue: readonly CatalogueEntry[];
  specs: readonly SpecFile[];
  keys: readonly KeyDef[];
  widgets: readonly InspectorWidgetDef[];
  liveSections: readonly unknown[];
  /** Copied leadgen_funnels rows and leadgen_dyn_quote_settings rows ({ area, json }), when available. */
  liveFunnels?: readonly unknown[];
  liveQuoteAreas?: readonly unknown[];
}

type Report = (check: ConformanceProblem["check"], lane: ExecLane | null, entry: string | null,
  control: ControlId | null, message: string) => void;
type Fields = Record<string, unknown>;
type Part = Fields & { type: string; props?: Fields };
type Sample = { node: Part; content: Fields; nodePath: string; mapKey?: string };
type LivePart = Sample & { entry: string | null; location: string };
type Selection = { input: unknown; stored: unknown; path: string };

function isObject(value: unknown): value is Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Compare registry list suffixes as binder segments so each row is a dot-delimited child of its list.
function canonicalPath(path: string): string {
  return path.replace(/\[\](?=\.|\[\]|$)/g, ".$row");
}

function readPath(record: unknown, path: string): unknown {
  for (const key of path.split(".")) {
    if (record === null || typeof record !== "object" || !Object.hasOwn(record, key)) return undefined;
    record = (record as Fields)[key];
  }
  return record;
}

// Compute the expected JSON independently of the binder, including siblings and key order.
function withValue<T extends Fields>(record: T, path: string, value: unknown): T {
  const copy = structuredClone(record);
  let parent: Fields = copy;
  const keys = path.split(".");
  const last = keys.pop()!;
  for (const key of keys) {
    let child = Object.hasOwn(parent, key) ? parent[key] : undefined;
    if (child === null || typeof child !== "object") {
      if (value === undefined) return copy;
      child = {};
      Object.defineProperty(parent, key, { value: child, enumerable: true, configurable: true, writable: true });
    }
    parent = child as Fields;
  }
  if (value === undefined) delete parent[last];
  else Object.defineProperty(parent, last, { value, enumerable: true, configurable: true, writable: true });
  return copy;
}

function readLiveParts(rows: readonly unknown[], report: Report): LivePart[] {
  const parts: LivePart[] = [];
  function visit(content: Fields, listPath: string, location: string): void {
    const nodes = readPath(content, listPath);
    if (!Array.isArray(nodes)) {
      report(7, null, null, null, `${location} must be a component array.`);
      return;
    }
    nodes.forEach((node: unknown, index) => {
      const at = `${location}[${index}]`;
      const nodePath = `${listPath}.${index}`;
      if (!isObject(node) || typeof node.type !== "string") {
        report(7, null, null, null, `${at} has no component type.`);
        return;
      }
      try {
        const part = node as Part;
        parts.push({ node: part, content, nodePath, entry: entryForNode(part), location: at });
      } catch (error) {
        report(7, null, null, null, `${at} could not resolve its entry. ${error}`);
      }
      if (node.children !== undefined) visit(content, nodePath + ".children", at + ".children");
    });
  }
  rows.forEach((row, index) => {
    const rowId = isObject(row) ? row.id : null;
    const location = `Section ${typeof rowId === "number" || typeof rowId === "string" ? rowId : index}`;
    if (!isObject(row) || typeof row.content_json !== "string") {
      report(7, null, null, null, `${location} has no content_json string.`);
      return;
    }
    try {
      const content: unknown = JSON.parse(row.content_json);
      if (isObject(content)) visit(content, "components", location + " components");
      else report(7, null, null, null, `${location} has no section content object.`);
    } catch (error) {
      report(7, null, null, null, `${location} could not read content_json. ${error}`);
    }
  });
  return parts;
}

function* walkControls(controls: readonly CatalogueControl[]): Generator<CatalogueControl> {
  for (const control of controls) {
    yield control;
    if (control.items) yield* walkControls(control.items);
  }
}

function recordMatches(key: KeyDef, binding: ScalarBinding, entry: string, id: ControlId): boolean {
  if (key.record === binding.owner) return true;
  if (binding.owner !== "part" || !key.record.startsWith("part-type:")) return false;
  const type = key.record.slice("part-type:".length);
  if (binding.forTypes) return binding.forTypes.length > 0 && binding.forTypes.every(t => t === type);
  return key.backs.includes(id) || samplesForEntry(entry, [type]).length > 0;
}

function scalarPaths(binding: ScalarBinding): string[] {
  if (binding.presence || !binding.valueMap) return [binding.path];
  return [...new Set([binding.path, ...binding.valueMap.map(item => item.path ?? binding.path)])];
}

// Model a selected list row when probing a row picker. Missing rows have no writable path.
function samplePaths(record: Fields, binding: ScalarBinding): Map<string, string> {
  const paths = new Map<string, string>();
  for (const template of scalarPaths(binding)) {
    const path = resolveRowPath(record, template, binding.row ?? 0);
    if (path !== undefined) paths.set(template, path);
  }
  return paths;
}

// Compute the selection independently of collect. An alternate path can be a child
// of another option's path. Its loaded container and unowned siblings must survive.
function expectedSelection<T extends Fields>(record: T, paths: readonly string[], path: string, value: unknown,
  pick: { binding?: ScalarBinding; input?: unknown } = {}) {
  let edited = record;
  const writes: string[] = [];
  const { binding, input } = pick;
  // A scalar preset supersedes its custom value. Choosing the displayed
  // custom value itself must leave the record and change list untouched.
  if (Array.isArray(binding?.clears)) {
    const siblings = binding.clears.filter(key => readPath(record, key) !== undefined);
    if (siblings.some(key => readPath(record, key) === input)) return { record, paths: [] };
    for (const key of siblings) {
      edited = withValue(edited, key, undefined);
      writes.push(key);
    }
  }
  // Any pick empties the older places of the same choice (types.ts `older`); their parents stay.
  for (const older of new Set(binding?.older?.map(item => item.path))) {
    if (readPath(record, older) === undefined) continue;
    edited = withValue(edited, older, undefined);
    writes.push(older);
  }
  for (const other of paths) {
    if (value !== undefined && (path === other || path.startsWith(other + "."))) continue;
    const current = readPath(record, other);
    if (current === undefined) continue;
    if (current !== null && typeof current === "object" && paths.some(child => child.startsWith(other + "."))) continue;
    edited = withValue(edited, other, undefined);
    writes.push(other);
    // A default may remove the last setting in an optional group. Require
    // each emptied parent in the edit list, stopping at props or any sibling.
    if (binding?.pruneEmpty) {
      const keys = other.split(".");
      while (keys.length > 1) {
        keys.pop();
        const parent = keys.join(".");
        const left = readPath(edited, parent);
        if (parent === "props" || !isObject(left) || Object.keys(left).length) break;
        edited = withValue(edited, parent, undefined);
        writes.push(parent);
      }
    }
  }
  // WC-4: model the binder's per-option clears and the parent object stored around a first write (binder.ts collect).
  const row = binding?.row ?? 0;
  const optionClears = binding?.clears && !Array.isArray(binding.clears) ? binding.clears as Readonly<Record<string, readonly string[]>> : undefined;
  if (optionClears && typeof input === "string" && Object.hasOwn(optionClears, input)) {
    for (const template of optionClears[input]!) {
      const cleared = resolveRowPath(edited, template, row);
      if (cleared === undefined || readPath(edited, cleared) === undefined) continue;
      edited = withValue(edited, cleared, undefined);
      writes.push(cleared);
    }
  }
  for (const seed of binding?.parent === undefined ? [] : [binding.parent].flat()) {
    const parent = resolveRowPath(edited, seed.path, row);
    if (value === undefined || !parent || !path.startsWith(parent + ".") || readPath(edited, parent) !== undefined) continue;
    edited = withValue(edited, parent, structuredClone(seed.value));
    writes.push(parent);
  }
  if (value !== undefined && JSON.stringify(readPath(edited, path)) !== JSON.stringify(value)) {
    edited = withValue(edited, path, value);
    writes.push(path);
  }
  // Writing the selected parent can restore a child cleared above. Only net edits were saved.
  const changedPaths = writes.filter(p => JSON.stringify(readPath(record, p)) !== JSON.stringify(readPath(edited, p)));
  return { record: edited, paths: changedPaths.sort() };
}

// Values in the record are distinct from the operator's input (mapped labels and scaled numbers).
function selections(binding: ScalarBinding, control: CatalogueControl): Selection[] {
  const path = binding.path;
  if (binding.presence) return [{ input: true, stored: binding.presence.on, path }];
  if (binding.valueMap) {
    // A repeated option is a read alias (P08: every saved Scratch cover reads as "Scratch to reveal"); picking the
    // option writes its first entry, as the binder does (binder.ts valueMap.find).
    return binding.valueMap.filter((item, index, all) => item.option !== binding.absentOption &&
        all.findIndex(other => other.option === item.option) === index)
      .map(item => ({ input: item.option, stored: item.stored, path: item.path ?? path }));
  }
  if (binding.colour) return LEADGEN_THEME_ROLES.map(role => ({ input: role, stored: role, path }));
  // A saved colour uses the hex swatch. The catalogue's drawn text describes its use.
  const swatch = binding.owner === "theme" && control.t === "color" ? control.swatch : undefined;
  const seed = typeof binding.seed === "object" ? binding.seed.value : swatch ?? control.drawn;
  let inputs: unknown[];
  if (binding.number || control.t === "num") {
    const { min = -Infinity, max = Infinity, step = 1, scale = 1 } = binding.number ?? {};
    const start = Math.max(min, Math.min(max, typeof seed === "number" ? seed : 1));
    return [start, start + step, start - step].filter(n => n >= min && n <= max)
      .map(input => ({ input, stored: input * scale, path }));
  }
  if (control.t === "toggle") inputs = [true, false];
  else inputs = [seed, "Conformance", "Edited"];
  return inputs.filter(input => input != null && input !== binding.absentOption)
    .map(input => ({ input, stored: input, path }));
}

function mergeProps(base: Fields, overrides: Fields): Fields {
  const props = { ...base, ...overrides };
  for (const [key, value] of Object.entries(overrides)) {
    const previous = base[key];
    if (isObject(previous) && isObject(value)) props[key] = mergeProps(previous, value);
  }
  return props;
}

// For types absent from the copy, start with the fields used by the Studio's makeNode.
// The section validator still decides acceptance.
export function sampleForType(type: string, mapKey: string, entry: string, tileProps?: Fields): Sample {
  let node: Part = { type, question_id: "conformance" };
  if (Object.hasOwn(REQUIRED_FIELDS, type)) {
    const required = REQUIRED_FIELDS[type as ComponentType];
    if (required.internalField) node.internal_field = "field_conformance";
    if (required.choices) {
      node.choices = [1, 2].map(n => ({
        label: `Option ${n}`, value: `option_${n}`, analytics_id: `option_${n}`,
        ...(required.choiceIcon ? { icon: "★" } : {}),
        ...(required.choiceImage ? { imageMediaId: MEDIA_PENDING_REF, image_alt: `Option ${n}` } : {}),
      }));
    }
    const props: Fields = {};
    for (const key of required.textProps ?? []) props[key] = key === "logoMediaId" ? MEDIA_PENDING_REF : "Conformance";
    for (const key of required.numericProps ?? []) props[key] = key === "max" ? 100 : 0;
    if (Object.keys(props).length) node.props = props;
  }
  // A "children.N.type=T&…" key (a stored group told apart by its boxes, e.g. Contact) needs every term:
  // each named box is built from its own type's sample, with its own ids; a "!path" term leaves the path absent.
  const terms = mapKey.startsWith(type + "?") ? mapKey.slice(type.length + 1).split("&") : [];
  if (terms.length > 1 && terms.some(term => /^children\.\d+\.type=/.test(term))) {
    const children: Part[] = [];
    for (const term of terms) {
      if (term.startsWith("!")) continue; // "!path" = the path stays absent on the sample
      const at = term.indexOf("=");
      const box = /^children\.(\d+)\.type$/.exec(term.slice(0, at));
      if (!box) { node = withValue(node, term.slice(0, at), term.slice(at + 1)); continue; }
      const child = sampleForType(term.slice(at + 1), term.slice(at + 1), entry).node;
      child.question_id = "conformance_" + box[1];
      if (child.internal_field !== undefined) child.internal_field = "field_conformance_" + box[1];
      children[Number(box[1])] = child;
    }
    node = { ...node, children };
    return { node, content: { components: [node] }, nodePath: "components.0", mapKey };
  }
  // Type:kind is the stored props.kind discriminator. Keep the entire equality value, including any '='.
  const suffix = mapKey.slice(type.length + 1);
  const predicate = mapKey.startsWith(type + ":") ? "props.kind=" + suffix : suffix;
  const equals = predicate.indexOf("=");
  const path = predicate.slice(0, equals < 0 ? undefined : equals);
  const value = equals < 0 ? true : predicate.slice(equals + 1);
  if (type === "Visual") {
    const kind = path === "props.kind" && typeof value === "string" ? value : "line";
    node.props = defaultVisualProps(kind as VisualKind);
  } else if (type === "Checkout") {
    // A saved Checkout needs a source. Its Show defaults also type the boolean routing predicate.
    node.props = { ...CHECKOUT_DEFAULTS, source: { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV" } };
  } else if (type === "Timer") {
    // A saved Timer needs a picked Funnel › Values timer (dynamic/timer/model.ts). Values assigns ids t1, t2, … (l1/area.ts).
    node.props = { timer_id: "t1" };
  } else if (type === "BigNumber") {
    ensureDynamicRegistered();
    node.props = dynLibraryTiles().find(tile => tile.defaultType === type)?.defaultProps;
  }
  if (tileProps) node.props = mergeProps(node.props ?? {}, tileProps);
  if (path) {
    const stored = readPath(node, path);
    if (value === true) {
      if (stored == null || stored === false) {
        const tile = ADD_PART_TYPES[entry];
        const defaults = tile?.defaultProps;
        // The tile may supply siblings required by its discriminator, such as the icon list's body text role.
        if (tile?.type === type && defaults) node.props = { ...defaults, ...node.props };
        const initial = readPath({ props: defaults }, path);
        node = withValue(node, path, initial == null || initial === false ? true : initial);
        // studio/add-part.ts:457–463 fills the required right picture after the operator picks it.
        if (entry === "part-beforeafter" && path === "props.dyn.compare") {
          node = withValue(node, path + ".right", "conformance/after.webp");
        }
      }
    } else if (stored === undefined || String(stored) !== value) {
      // Equality compares String(stored), but the component validator still expects its stored type.
      let replacement: string | number | boolean = value;
      if (typeof stored === "number") {
        const number = Number(value);
        if (Number.isFinite(number) && String(number) === value) replacement = number;
      } else if (typeof stored === "boolean" && (value === "true" || value === "false")) {
        replacement = value === "true";
      }
      node = withValue(node, path, replacement);
    }
  }
  return { node, content: { components: [node] }, nodePath: "components.0", mapKey };
}

function samplesForEntry(entry: string, types: readonly string[], allowUnmapped = false): Sample[] {
  const typeMap: Record<string, string> = Object.assign(Object.create(null), ...TYPE_MAPS);
  const entryKeys = Object.keys(typeMap).filter(key => typeMap[key] === entry);
  const samples: Sample[] = [];
  for (const type of types) {
    const keys = entryKeys.filter(key => key === type || key.startsWith(type + ":") || key.startsWith(type + "?"));
    if (!keys.length && !allowUnmapped && entryForNode({ type }) !== entry) continue;
    for (const key of keys.length ? keys : [type]) {
      const sample = sampleForType(type, key, entry);
      // An explicit forTypes also serves views with no type-map key, even if the primary panel owns this type's route.
      if ((allowUnmapped && !keys.length) || entryForNode(sample.node) === entry) samples.push(sample);
    }
  }
  return samples;
}

function objectColumn(row: Fields, column: string): Fields | undefined {
  const raw = row[column];
  const value: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (value == null) return undefined;
  if (!isObject(value)) throw new Error(`Expected an object in ${column} of row ${row.id ?? row.area}.`);
  return value;
}

// The Themes manager's create body (ui-theme-manager.ts, wireNewTheme). Saved themes live in KV.
export const savedThemeSample = {
  name: "New theme",
  roles: {
    brand_primary: "#1B3A5C", accent: "#2E6BB0", page_bg: "#FFFFFF", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
} satisfies Omit<ThemeRecord, "id">;

function checkStoredValues<T extends Fields>(binding: ScalarBinding, control: CatalogueControl, records: readonly T[],
  reject: (edited: T, path: string, index: number) => string | undefined): string | undefined {
  const choices = selections(binding, control);
  const fixed = (binding.valueMap !== undefined || binding.presence !== undefined) && choices.length > 0;
  // Unmapped controls (including a clear-only binding) can demonstrate acceptance with a stored value.
  const probes = fixed ? choices : [{ path: binding.path, stored: choices[0]?.stored }];
  for (const probe of probes) {
    let reason: string | undefined;
    const accepted = records.some((record, index) => {
      const paths = samplePaths(record, binding);
      const path = paths.get(probe.path);
      if (!paths.has(binding.path) || path === undefined) {
        reason = "no list row to validate";
        return false;
      }
      const value = fixed ? probe.stored : readPath(record, path) ?? probe.stored;
      reason = value === undefined ? "no stored value to validate"
        : reject(expectedSelection(record, [...paths.values()], path, value, { binding, input: "input" in probe ? probe.input : undefined }).record, path, index);
      return reason === undefined;
    });
    if (!accepted) return `Validator refused ${probe.path} (${reason}).`;
  }
}

// A saved product offer of the editor's shape (model.ts:108–117). Its plan carries an
// App plan ID so the App account choices are valid (model.ts:543–548).
export const productOfferSample = {
  name: "Conformance", provider: "stripe", mode: "test", settings: DEFAULT_OFFER_SETTINGS,
  products: [{ key: "plan", name: "Four weeks", kind: "subscription", addon: false, regular_cents: 1800,
    interval: { unit: "week", count: 4 }, provider_ref: "price_conformance", app_plan_id: "plan_conformance", labels: [] }],
  price_lists: [], codes: { from_link: false, items: [] }, payment_settings: { app_api_base: "https://example.com" },
};

// Versioned quote-area records of the saved shape. Each connector record holds one connector
// at row 0, the row the editor selects (dynamic/l11/shared/model.ts:7–33).
export const quoteAreaSamples: Record<string, Fields[]> = {
  flow: [{ v: 1 }],
  connectors: [
    { kind: "web", name: "Web address", web: { url: "https://example.com/collect", method: "POST", body: "json", headers: [] } },
    { kind: "facebook", name: "Facebook", preset: "facebook_server",
      web: { url: "https://graph.facebook.com", method: "POST", body: "json", headers: [] },
      facebook: { pixel_ids: ["123456789012345"], browser: true, server: true, api_version: "v20.0" } },
    { kind: "google_ads", name: "Google Ads", google_ads: { tag_id: "AW-123456789" } },
    { kind: "applovin", name: "AppLovin", applovin: { event_key: "conformance-event-key" } },
    { kind: "app_account", name: "App account", app_account: { base_url: "https://example.com" } },
    { kind: "pixel", name: "Pixel", pixel: { script_url: "https://example.com/pixel.js?id={id}", pixel_id: "P1",
      call: { global: "px", style: "fn", init: "init", track: "track" } } },
  ].map((connector, index) => ({ v: 1, connectors: [{ id: `00000000-0000-4000-8000-00000000000${index}`, ...connector }], plan: [] })),
};

function checkOfferField(edited: Fields, path: string): string | undefined {
  // Supply the other required create fields underneath the probe. A provider with a static bid
  // lets either calls_provider_api or bid_source change independently (validation.ts:225).
  const { errors, value } = validateOfferCreate({
    offer_name: "Conformance", activity: "quote_funnel", vertical: "auto", placements: ["conformance"],
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", calls_provider_api: true,
    bid_source: "static", cap_enabled: false, ...edited,
  });
  if (value === null) return Object.values(errors)[0];
  if (Object.hasOwn(value, path)) return;

  // Status and the other PATCH-only scalars use the offer editor's field checks (offers-handlers.ts:1166).
  const updates = collectScalarUpdates(edited, errors);
  return Object.values(errors)[0] ?? (updates.has(path) ? undefined : `Unknown offer field ${path}`);
}

function checkSplitField(edited: Fields, path: string): string | undefined {
  // The split save checks its name and attribution separately from settings (auctions-handlers.ts:502-522).
  if (path === "auction_name") return trimmedString(edited[path]) === null ? "auction_name is required" : undefined;
  if (path === "quote_id" || path === "funnel_id" || path === "funnel_variant_id") {
    const id = asIntId(edited[path]);
    if (typeof id === "symbol" || (id === null && path === "quote_id")) return `${path} must be an integer id`;
    return;
  }
  // #11 (D2): the click choice is checked by the split save itself, outside the settings (patchAuctionHandler).
  if (path === "click_behavior") {
    return edited[path] === "keep" || edited[path] === "new_tab_hide" ? undefined : "click_behavior must be one of keep|new_tab_hide";
  }
  const { errors, value } = buildAuctionSettings(edited, auctionDefaults);
  return Object.values(errors)[0] ?? (Object.hasOwn(value, path) ? undefined : `Unknown split setting ${path}`);
}

function checkSiteSetting(edited: Fields, path: string): string | undefined {
  if (!ALLOWED_SETTINGS_KEYS.has(path)) return `unknown setting key: '${path}'`;
  const value = edited[path];
  if (typeof value !== "string") return `value for '${path}' must be a string`;
  // PATCH /api/admin/settings checks placeholders on these four site texts (admin/api.ts:673,721).
  if (["site_name", "audience", "tagline", "site_description"].includes(path) && containsPlaceholder(value)) {
    return PLACEHOLDER_SAVE_ERROR;
  }
  return validateScriptField(path, value).reason;
}

// The record a quote area's editor starts from when no copied row is supplied.
// Flow: GET /dyn/l12/flow falls back to { v: 1 } (dynamic/l12/area.ts readL12Settings); like the
// synthesized choice rows in sampleForType, one saved link gives links.$row.* a row to probe (L10-25).
function emptyQuoteArea(area: string): Fields {
  if (area === "flow") return { v: 1, links: [{ id: "intro", section: "welcome", who: "returning" }] };
  return {};
}

function checkExisting(binding: ScalarBinding, control: CatalogueControl, entry: string,
  parts: readonly LivePart[], input: ConformanceInput): string | undefined {
  ensureDynamicRegistered();
  const owner = binding.owner;
  // FULL-FJ (C-22): the offer screens' own record owners are checked exactly as the shared "offer" owner was.
  if (owner === "offer" || owner === "lead-offer" || owner === "traffic-split" || owner === "product-offer") {
    const split = binding.key.startsWith("existing:leadgen_auctions.") ||
      (entry === "scr-traffic-split" && canonicalPath(binding.key) === canonicalPath("existing:" + binding.path));
    if (entry === "scr-product-offer") {
      return checkStoredValues(binding, control, [productOfferSample], edited => validateOfferDoc(edited).issues[0]?.message);
    }
    return checkStoredValues(binding, control, [{}], split ? checkSplitField : checkOfferField);
  }
  if (owner === "site") return checkStoredValues(binding, control, [{}], checkSiteSetting);
  if (owner === "theme") {
    return checkStoredValues(binding, control, [savedThemeSample], edited => {
      const first = Object.entries(validateThemeBody(edited).errors)[0];
      return first && `${first[0]}: ${first[1]}`;
    });
  }
  if (owner === "frame" || owner === "funnel-theme") {
    const column = owner === "frame" ? "frame_config_json" : "theme_json";
    const records = (input.liveFunnels ?? []).filter(isObject).map(row => objectColumn(row, column))
      .filter(isObject).filter(record => owner === "frame" || !isThemeIdRef(record));
    const validate = owner === "frame" ? validateFrameConfig : validateTheme;
    return checkStoredValues(binding, control, records.length ? records : [{}], edited => {
      const problem = validate(edited).problems.find(p => p.severity === "error");
      return problem && `${problem.severity} at ${problem.path}: ${problem.message}`;
    });
  }
  if (owner === "section") {
    // Registry keys are relative to dyn_json. The Studio exposes that object as dyn and the timing column as continue_timing.
    const records: Fields[] = input.liveSections.filter(isObject).map(row => {
      const dyn = objectColumn(row, "dyn_json");
      return { ...dyn, ...row, dyn, design_overrides: objectColumn(row, "design_overrides_json"),
        continue_timing: objectColumn(row, "continue_timing_json") };
    });
    return checkStoredValues(binding, control, records.length ? records : [{}], (edited, path) => {
      // The two strip text columns (ui-section-studio.ts SAVE_FIELD_CONTROL_IDS) go through the section save validator.
      if (path === "headline_text" || path === "subheadline_text") {
        return validateSection({ [path]: readPath(edited, path) ?? null }).errors[path];
      }
      const [root, child] = path.split(".");
      if (["section_name", "activity", "vertical"].includes(path) || root === "design_overrides") {
        // PATCH merges the edited override bag over design_overrides_json before validateSection.
        // Supply the other required fields when conformance runs without a copied row.
        const { errors } = validateSection({
          section_name: "Conformance", activity: "quote_funnel", vertical: "auto", headline_text: "Conformance",
          content: { components: [{ type: "ContinueButton", question_id: "continue" }] },
          ...edited, design_overrides_json: edited.design_overrides,
        });
        return Object.values(errors)[0];
      }
      const key = root === "dyn" ? child : root;
      const field = dynSectionFields().find(def => def.key === key);
      if (!field) return `Unknown section field for ${path}`;
      const fieldPath = root === "dyn" ? "dyn." + key : field.key;
      const issue = field.validate(readPath(edited, fieldPath))[0];
      return issue && `${issue.code} at ${fieldPath}${issue.path ? "." + issue.path : ""}: ${issue.message}`;
    });
  }
  if (owner.startsWith("quote-area:")) {
    const key = owner.slice("quote-area:".length);
    const area = dynQuoteAreas().find(def => def.area === key);
    if (!area) return `Unknown quote area "${key}" for ${binding.path}.`;
    const records = (input.liveQuoteAreas ?? []).filter(isObject).filter(row => row.area === key)
      .map(row => objectColumn(row, "json")).filter(isObject);
    if (key === "popups" && binding.path.startsWith("rules.$row.") && !records.some(row => Array.isArray(row.rules) && row.rules.length)) {
      // Optional rules have no row on an untouched funnel. Exercise their real validator on a selectable rule.
      records.push({ rules: [{ id: "sample", popup: "lgs_example", trigger: { kind: "manual" } }] });
    }
    return checkStoredValues(binding, control, records.length ? records : [emptyQuoteArea(key), ...quoteAreaSamples[key] ?? []], edited => {
      const issue = area.validate(edited)[0];
      return issue && `${issue.code} at ${owner}${issue.path ? "." + issue.path : ""}: ${issue.message}`;
    });
  }

  const samples: Sample[] = parts.filter(({ entry: resolved, node }) =>
    (resolved === entry || (resolved === null && binding.forTypes !== undefined)) &&
    (!binding.forTypes || binding.forTypes.includes(node.type)));
  if (!samples.length) {
    const types = binding.forTypes ?? [...Object.keys(COMPONENT_CATALOG), ...dynComponents().map(def => def.type)];
    samples.push(...samplesForEntry(entry, types, binding.forTypes !== undefined));
  }
  if (!samples.length) return `No component type to validate ${binding.path} for ${entry}.`;

  return checkStoredValues(binding, control, samples.map(sample => sample.node), (node, path, index) => {
    const sample = samples[index]!;
    const groupKey = path.startsWith("props.dyn.") ? path.split(".")[2] : undefined;
    const group = groupKey === undefined ? undefined : dynOptionGroups().find(def => def.key === groupKey);
    if (groupKey !== undefined && !group) return `Unknown option group "${groupKey}" for ${path}.`;
    if (group && group.forTypes !== "*" && !group.forTypes.includes(node.type)) {
      return `${group.key} is unavailable on ${node.type}`;
    }
    function validate(candidate: Part): string | undefined {
      const [issue] = group
        ? group.validate(readPath(candidate, "props.dyn." + group.key), candidate)
        : validateSectionContent(withValue(sample.content, sample.nodePath, candidate)).errors;
      return issue && `${issue.code} at ${issue.path} on ${candidate.type}`;
    }
    const problem = validate(node);
    if (!problem || sample.mapKey === undefined) return problem;

    // Only a refused synthetic sample can borrow the entry's Studio defaults.
    // Replay the same selection so a tile cannot replace the value under test.
    const defaults = ADD_PART_TYPES[entry]?.defaultProps;
    if (!defaults) return problem;
    const seeded = sampleForType(sample.node.type, sample.mapKey, entry, defaults).node;
    const paths = samplePaths(seeded, binding);
    const targets = [...paths.values()];
    if (!paths.has(binding.path) || !targets.includes(path)) return problem;
    return validate(expectedSelection(seeded, targets, path, readPath(node, path), { binding }).record);
  });
}

function checkOptions(binding: ScalarBinding | SwapBinding, control: CatalogueControl, issue: (message: string) => void): void {
  // Colour selects can restrict the theme palette to roles accepted by their owner (e.g. paired pop-up colours).
  if (control.t === "color" && !control.options && binding.kind === "scalar" && binding.colour === "theme-role" && binding.valueMap) {
    for (const choice of binding.valueMap) {
      const role = LEADGEN_THEME_ROLES.find(role => role === choice.stored);
      if (!role || FUNNEL_TOKEN_ROLE_LABELS[role] !== choice.option) issue(`Invalid theme role or label for "${choice.option}".`);
    }
    return;
  }
  const labels = control.options?.map(option => option.label) ?? [];
  const mapped = new Set<string>();
  if (binding.kind === "swap") {
    ensureDynamicRegistered();
    for (const { option, type } of binding.options) {
      if (mapped.has(option)) issue(`Duplicate swap option "${option}".`);
      mapped.add(option);
      if (!Object.hasOwn(COMPONENT_CATALOG, type) && !dynComponents().some(def => def.type === type)) {
        issue(`Swap option "${option}" names unregistered component type "${type}".`);
      }
    }
  } else {
    const optionLabels = (option: string): string[] => {
      if (!binding.multi) return [option];
      const picked = multiChoiceLabels(option, labels);
      if (picked.every(label => labels.includes(label)) && labels.filter(label => picked.includes(label)).join(" + ") !== option) {
        issue(`Multi-pick "${option}" must join its labels once in catalogue order.`);
      }
      return picked;
    };
    for (const item of binding.valueMap ?? []) {
      for (const label of optionLabels(item.option)) mapped.add(label);
    }
    if (control.options && binding.absentOption !== undefined) {
      for (const label of optionLabels(binding.absentOption)) {
        if (!labels.includes(label)) issue(`Absent option "${label}" is absent from the catalogue.`);
      }
    }
  }
  for (const option of mapped) {
    if (!labels.includes(option)) issue(`Mapped option "${option}" is absent from the catalogue.`);
  }
  for (const label of labels) {
    if (binding.kind === "scalar" && !binding.multi && label === binding.absentOption) continue;
    if (binding.unavailable?.includes(label)) continue;
    if (!mapped.has(label)) issue(`Catalogue option "${label}" has no stored mapping.`);
  }
}

function unexpectedControl(id: string): never {
  throw new Error(`Unexpected binder callback for ${id}.`);
}

function typedBinding(binding: ScalarBinding, type: string): ScalarBinding {
  const path = binding.typePaths && Object.hasOwn(binding.typePaths, type) ? binding.typePaths[type] : undefined;
  return path === undefined ? binding : { ...binding, path, forTypes: [type], typePaths: undefined };
}

function checkLivePart(part: LivePart, lane: ExecLane, controls: ReadonlyMap<ControlId, CatalogueControl>,
  untyped: Record<ControlId, Binding>, report: Report): void {
  // WC-4: a typePaths binding is checked at the path this part's type stores.
  const entryBindings = Object.fromEntries(Object.entries(untyped).map(([id, b]) =>
    [id, b.kind === "scalar" ? typedBinding(b, part.node.type) : b]));
  const applicable = Object.entries(entryBindings).filter(([, b]) => {
    if (b.kind === "widget") return (b.owner ?? "part") === "part" && (!b.forTypes || b.forTypes.includes(part.node.type));
    return b.kind !== "scalar" || (b.owner === "part" && (!b.forTypes || b.forTypes.includes(part.node.type)));
  });
  if (!applicable.length) return;
  const bindings = Object.fromEntries(applicable);
  const issue = (id: string, message: string) => report(7, lane, part.entry, id, `${part.location} — ${message}`);
  const original = JSON.stringify(part.node);
  try {
    const state = load(part.node, { live: true });
    const result = collect(state, bindings, unexpectedControl, unexpectedControl);
    if (result.changed !== false || result.paths.length || !isUnchanged(state, result.record) ||
        JSON.stringify(result.record) !== original) {
      // Attribute an untouched change (including an unmatched stored value) to its actual binding.
      const changedPaths = new Set(result.paths.map(canonicalPath));
      const affected = applicable.filter(([, b]) => {
        const paths = b.kind === "scalar" ? [...samplePaths(part.node, b).values()] : b.kind === "widget" ? b.owns : [];
        return paths.some(path => changedPaths.has(canonicalPath(path)) ||
          JSON.stringify(readPath(result.record, path)) !== JSON.stringify(readPath(part.node, path)));
      });
      for (const [id] of affected.length ? affected : applicable) issue(id, "Untouched collect did not preserve the original JSON and change state.");
    }
  } catch (error) {
    for (const [id] of applicable) issue(id, `Untouched collect failed. ${error}`);
  }

  for (const [id, binding] of applicable) {
    if (binding.kind !== "scalar") continue;
    const targets = samplePaths(part.node, binding);
    const path = targets.get(binding.path);
    if (path === undefined) continue;
    const paths = [...new Set(targets.values())];
    const probeBindings = { ...bindings, [id]: { ...binding, row: binding.row ?? 0 } };
    const probe = (before: Part, pick: Selection): void => {
      const expected = expectedSelection(before, paths, pick.path, pick.stored, { binding, input: pick.input });
      const expectedJson = JSON.stringify(expected.record);
      const state = load(before, { live: true });
      touch(state, id);
      if (binding.lock) for (const owned of paths) touch(state, "unlock:" + owned);
      const result = collect(state, probeBindings, key => key === id ? pick.input : unexpectedControl(key), unexpectedControl);
      if (JSON.stringify([...result.paths].sort()) !== JSON.stringify(expected.paths)) {
        issue(id, `Selecting "${pick.input}" expected paths ${JSON.stringify(expected.paths)}, received ${JSON.stringify(result.paths)}.`);
      } else if (result.changed !== (expectedJson !== JSON.stringify(before)) || JSON.stringify(result.record) !== expectedJson) {
        issue(id, `Selecting "${pick.input}" did not produce the expected record and change state at ${pick.path}.`);
      }
    };
    try {
      const old = readPath(part.node, path);
      const choices = selections(binding, controls.get(id)!).flatMap(pick => {
        const target = targets.get(pick.path);
        return target === undefined ? [] : [{ ...pick, path: target }];
      });
      if (binding.presence) {
        const on = binding.presence.on;
        if (on === undefined) {
          issue(id, `Switching on must supply a value for ${path}.`);
          continue;
        }
        const present = old === undefined ? withValue(part.node, path, on) : part.node;
        probe(withValue(part.node, path, undefined), { input: true, stored: on, path });
        probe(present, { input: true, stored: readPath(present, path), path });
        probe(present, { input: false, stored: undefined, path });
        continue;
      }
      const different = choices.find(item => JSON.stringify(item.stored) !== JSON.stringify(old));
      const picks = binding.valueMap ? choices : different ? [different] : choices.slice(0, 1);
      for (const pick of picks) {
        if (pick.stored === undefined) {
          issue(id, `Selecting "${pick.input}" supplies no value for ${pick.path}.`);
          continue;
        }
        let before = part.node;
        const other = choices.find(item => item.path !== pick.path);
        if (other && paths.every(p => p === pick.path || readPath(before, p) === undefined)) {
          // Exercise the switch from the other storage location even if neither was present in this copy.
          before = withValue(before, other.path, other.stored);
        } else if (!other && JSON.stringify(readPath(before, pick.path)) === JSON.stringify(pick.stored)) {
          before = withValue(before, pick.path, undefined);
        }
        probe(before, pick);
      }
      if (binding.absentOption !== undefined) {
        const clear = { input: binding.absentOption, stored: undefined, path };
        const before = paths.some(p => readPath(part.node, p) !== undefined)
          ? part.node : withValue(part.node, path, choices[0]?.stored ?? "Custom (kept)");
        probe(before, clear);
        for (const alternate of paths.filter(p => p !== path)) {
          const choice = choices.find(item => item.path === alternate);
          if (choice) probe(withValue(before, alternate, choice.stored), clear);
        }
      }
    } catch (error) {
      issue(id, `Could not exercise ${path}. ${error}`);
    }
  }
}

export function checkConformance(input: ConformanceInput): ConformanceProblem[] {
  const problems: ConformanceProblem[] = [];
  const report: Report = (check, lane, entry, control, message) => problems.push({ check, lane, entry, control, message });
  const entries = new Set(input.catalogue.map(entry => entry.id));
  const controls = new Map<ControlId, CatalogueControl>();
  const entryOf = new Map<ControlId, string>();
  for (const entry of input.catalogue) {
    for (const control of walkControls(entry.controls)) {
      controls.set(control.id, control);
      entryOf.set(control.id, entry.id);
    }
  }
  const owners = new Map<string, ExecLane[]>();
  for (const spec of input.specs) {
    for (const entry of spec.entries) {
      owners.set(entry, [...(owners.get(entry) ?? []), spec.lane]);
      if (!entries.has(entry)) report(3, spec.lane, entry, null, "Spec declares an entry absent from the catalogue.");
    }
  }
  for (const entry of entries) {
    const lanes = owners.get(entry) ?? [];
    if (!lanes.length) report(3, null, entry, null, "No spec declares this entry.");
    if (lanes.length > 1) {
      for (const lane of new Set(lanes)) report(3, lane, entry, null, `Entry declared more than once (lanes ${lanes.join(", ")}).`);
    }
  }

  const keys = new Map(input.keys.map(key => [key.id, { ...key, path: canonicalPath(key.path) }]));
  const widgets = new Set(input.widgets.map(widget => widget.id));
  const claims = new Map<ControlId, number>();
  const bound = new Set<ControlId>();
  const pendingWithoutReason = new Set<ControlId>();
  const parts = readLiveParts(input.liveSections, report);
  for (const spec of input.specs) {
    function claim(id: ControlId): void {
      const entry = entryOf.get(id);
      claims.set(id, (claims.get(id) ?? 0) + 1);
      if (entry === undefined) {
        const prefix = id.split("/")[0]!;
        report(2, spec.lane, entries.has(prefix) ? prefix : null, id, "Spec names a control absent from the catalogue.");
      } else if (!spec.entries.includes(entry)) {
        const lanes = owners.get(entry);
        report(3, spec.lane, entry, id, lanes
          ? `This spec claims a control from another spec (owner lane ${lanes.join(", ")}).`
          : "This spec claims a control whose entry has no owner.");
      }
    }
    for (const id of spec.pending) {
      claim(id);
      const reason = spec.pendingReasons?.[id] ?? PENDING_CONTROLS[id];
      if (typeof reason !== "string" || !reason.trim()) pendingWithoutReason.add(id);
    }
    const byEntry = new Map<string, Record<ControlId, Binding>>();
    for (const [id, binding] of Object.entries(spec.bindings)) {
      claim(id);
      bound.add(id);
      const entry = entryOf.get(id);
      if (binding.kind === "widget") {
        if (!widgets.has(binding.widget)) report(6, spec.lane, entry ?? null, id, `Unknown widget "${binding.widget}".`);
        for (const covered of new Set(binding.covers)) {
          bound.add(covered);
          if (covered !== id) claim(covered);
          if (!entry || entryOf.get(covered) !== entry) {
            report(6, spec.lane, entry ?? null, covered, `Widget at ${id} covers a control outside its entry.`);
          }
        }
      }
      if (entry === undefined) continue;
      const bindings = byEntry.get(entry) ?? Object.create(null) as Record<ControlId, Binding>;
      bindings[id] = binding;
      byEntry.set(entry, bindings);
      const control = controls.get(id)!;
      if (binding.kind === "swap") checkOptions(binding, control, message => report(5, spec.lane, entry, id, message));
      if (binding.kind !== "scalar") continue;
      try {
        const existing = binding.key.startsWith("existing:");
        const key = keys.get(binding.key);
        const bindingPath = canonicalPath(binding.path);
        // The key catalogue names fields inside dyn_json relative to that column.
        // The two dedicated section columns keep their top-level Studio paths.
        const sectionDyn = key?.record === "section" && binding.owner === "section" && bindingPath.startsWith("dyn.") &&
          !["dyn", "display_mode", "continue_timing"].includes(key.path.split(".")[0]!);
        const storedPath = sectionDyn ? bindingPath.slice("dyn.".length) : bindingPath;
        const child = key !== undefined && storedPath.startsWith(key.path + ".");
        if (!existing && (!key || (!child && key.path !== storedPath) || !recordMatches(key, binding, entry, id))) {
          report(4, spec.lane, entry, id, `Key "${binding.key}" does not match ${binding.owner} at ${binding.path}.`);
        } else if (existing || child || sectionDyn) {
          const probe = child && key.record.startsWith("part-type:") && !binding.forTypes
            ? { ...binding, forTypes: [key.record.slice("part-type:".length)] } : binding;
          const problem = checkExisting(probe, control, entry, parts, input);
          if (problem) report(4, spec.lane, entry, id, problem);
          for (const type of Object.keys(binding.typePaths ?? {})) {
            const typed = checkExisting(typedBinding(binding, type), control, entry, parts, input);
            if (typed) report(4, spec.lane, entry, id, typed);
          }
        }
      } catch (error) {
        report(4, spec.lane, entry, id, `Could not validate ${binding.path}. ${error}`);
      }
      checkOptions(binding, control, message => report(5, spec.lane, entry, id, message));
    }
    for (const part of parts) {
      const bindings = part.entry === null ? undefined : byEntry.get(part.entry);
      if (bindings) checkLivePart(part, spec.lane, controls, bindings, report);
    }
  }
  for (const spec of input.specs) {
    for (const id of Object.keys(spec.pendingReasons ?? {})) {
      if (bound.has(id) || !spec.pending.includes(id)) {
        report(1, spec.lane, entryOf.get(id) ?? null, id, bound.has(id)
          ? "A bound control has a local pending reason."
          : "A local pending reason names a control outside this spec's pending list.");
      }
    }
  }
  for (const [id, control] of controls) {
    if (control.t === "note" || control.t === "group") continue;
    const count = claims.get(id) ?? 0;
    if (count === 1 && !pendingWithoutReason.has(id)) continue;
    const entry = entryOf.get(id)!;
    for (const lane of new Set(owners.get(entry) ?? [null])) {
      report(1, lane, entry, id, count === 1
        ? "Pending control needs a nonblank reason in pendingReasons or PENDING_CONTROLS."
        : `Expected one binding or pending slot, found ${count}.`);
    }
  }
  return problems;
}

export function formatProblems(problems: readonly ConformanceProblem[]): string {
  const groups = new Map<string, string[]>();
  for (const { lane, entry, control, check, message } of problems) {
    const name = lane ?? "unassigned";
    const lines = groups.get(name) ?? [];
    lines.push(`  [${check}] ${control ?? entry ?? "Live sections"} — ${message}`);
    groups.set(name, lines);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
    .map(([lane, lines]) => [`Lane ${lane}`, ...lines].join("\n")).join("\n");
}
