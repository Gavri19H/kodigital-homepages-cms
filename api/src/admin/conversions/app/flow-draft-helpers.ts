// Pure Flow-draft helpers for the "Find our visitor" box and the destination value field.
// Kept free of UI code so they can be unit tested.
import { GMAIL_IDENTITY_SENTENCE } from "./api-client";

type Item = Record<string, unknown>;

export type VisitorFill = "fbc" | "client_ip_address" | "client_user_agent";
export type VisitorKeyKind = "click_id" | "session_id" | "funnel_attempt_id";

export interface VisitorLookup {
  readonly key_source_field: string;
  readonly key_kind: VisitorKeyKind;
  readonly event_types: ReadonlyArray<string>;
  readonly fill: ReadonlyArray<VisitorFill>;
}

export const VISITOR_FILLS: ReadonlyArray<{ readonly value: VisitorFill; readonly label: string }> = Object.freeze([
  { value: "fbc", label: "Ad click ID" },
  { value: "client_ip_address", label: "Visitor IP address" },
  { value: "client_user_agent", label: "Visitor browser" },
]);

export const VISITOR_KEY_KINDS: ReadonlyArray<{ readonly value: VisitorKeyKind; readonly label: string }> = Object.freeze([
  { value: "click_id", label: "Click ID from our site" },
  { value: "session_id", label: "Visit ID" },
  { value: "funnel_attempt_id", label: "Funnel attempt ID" },
]);

export const VISITOR_SOURCE_PREFIX = "kd_visitor_";
export const CONSENT_FIELD = "personal_data_consent";
export const EVENT_TYPE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/u;
export const MAX_EVENT_TYPES = 20;

const FILL_VALUES = new Set<string>(VISITOR_FILLS.map(({ value }) => value));
const KEY_KINDS = new Set<string>(VISITOR_KEY_KINDS.map(({ value }) => value));

function isRecord(value: unknown): value is Item {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function mappingFields(draft: Item): Item[] {
  const mapping = draft.mapping;
  return isRecord(mapping) && Array.isArray(mapping.fields) ? mapping.fields.filter(isRecord) : [];
}

function withMappingFields(draft: Item, fields: Item[]): Item {
  const mapping = isRecord(draft.mapping) ? draft.mapping : {};
  return { ...draft, mapping: { ...mapping, fields } };
}

/** The entry "Find our visitor" adds for one filled field. */
export function visitorFillEntry(fill: VisitorFill): Item {
  return {
    canonical_field: fill,
    source_field: `${VISITOR_SOURCE_PREFIX}${fill}`,
    fixed_value: null,
    required: false,
    transforms: [],
  };
}

/** The entry the consent box adds. */
export function consentEntry(): Item {
  return { canonical_field: CONSENT_FIELD, source_field: null, fixed_value: "true", required: false, transforms: [] };
}

function isAutoFillEntry(field: Item, fill: string): boolean {
  return field.canonical_field === fill && field.source_field === `${VISITOR_SOURCE_PREFIX}${fill}`;
}

function isConsentEntry(field: Item): boolean {
  return field.canonical_field === CONSENT_FIELD && field.source_field === null && field.fixed_value === "true";
}

/** Unique source columns in the draft mapping, in order, without the columns this box adds itself. */
export function mappingSourceFields(draft: Item): string[] {
  const seen = new Set<string>();
  for (const field of mappingFields(draft)) {
    const source = field.source_field;
    if (typeof source === "string" && source.trim() !== "" && !source.startsWith(VISITOR_SOURCE_PREFIX)) {
      seen.add(source);
    }
  }
  return [...seen];
}

/** The saved lookup, or null when it is off or not readable. */
export function readVisitorLookup(draft: Item): VisitorLookup | null {
  const value = draft.visitor_lookup;
  if (!isRecord(value) || typeof value.key_source_field !== "string"
      || !KEY_KINDS.has(String(value.key_kind)) || !Array.isArray(value.event_types)) return null;
  const fill = Array.isArray(value.fill)
    ? value.fill.filter((item): item is VisitorFill => FILL_VALUES.has(String(item)))
    : VISITOR_FILLS.map(({ value: item }) => item);
  return {
    key_source_field: value.key_source_field,
    key_kind: value.key_kind as VisitorKeyKind,
    event_types: value.event_types.filter((item): item is string => typeof item === "string"),
    fill,
  };
}

/** Starting choices for the box: the saved lookup, or sensible defaults. */
export function initialVisitorLookup(draft: Item): VisitorLookup {
  return readVisitorLookup(draft) ?? {
    key_source_field: mappingSourceFields(draft)[0] ?? "",
    key_kind: "click_id",
    event_types: [],
    fill: VISITOR_FILLS.map(({ value }) => value),
  };
}

/** The consent box label (FIXES #8): the business relies on a legal basis such as its privacy notice. */
export const CONSENT_LABEL = "We have a legal basis to share visitor data with ad platforms (for example, a privacy notice)";
export const CONSENT_HELP = "Required for Find our visitor. This is your call as the owner; it is sent to the ad platform with every event from this Flow.";

export function hasVisitorConsent(draft: Item): boolean {
  return mappingFields(draft).some(isConsentEntry);
}

/** Why the lookup cannot be turned on yet, or null when it can. */
export function visitorLookupBlocker(draft: Item, spec: VisitorLookup): string | null {
  if (!hasVisitorConsent(draft)) return "Tick the agreement box first.";
  if (!mappingSourceFields(draft).includes(spec.key_source_field)) return "Choose the column that holds the visitor key.";
  if (spec.event_types.length < 1) return "Choose at least one visitor action.";
  if (spec.event_types.length > MAX_EVENT_TYPES) return `Choose at most ${MAX_EVENT_TYPES} visitor actions.`;
  if (!spec.event_types.every((type) => EVENT_TYPE_PATTERN.test(type))) return "One of the chosen visitor actions is not valid.";
  // A lookup may fill only ad click IDs (for example a Taboola-only Flow): those are chosen in
  // the click ID box once the lookup is on, so no Facebook click ID, IP or browser is required here.
  return null;
}

/** A switched-on lookup must fill something: a visitor detail or an ad click ID. */
export function visitorLookupFillProblem(draft: Item): string | null {
  const value = draft.visitor_lookup;
  if (!isRecord(value)) return null;
  return Array.isArray(value.fill) && value.fill.length > 0
    ? null
    : "Find our visitor: choose at least one detail or ad click ID to fill in.";
}

/**
 * Turn the lookup on (spec) or off (null).
 * On: stores the lookup, adds a mapping entry for each chosen detail that has none yet,
 * and removes entries this box added for details no longer chosen.
 * Off: clears the lookup and removes every entry this box added for details.
 * Entries the user made by hand and the consent entry are never removed here.
 */
export function applyVisitorLookup(draft: Item, spec: VisitorLookup | null): Item {
  const chosen = new Set<string>(spec?.fill ?? []);
  const kept = mappingFields(draft).filter((field) => !VISITOR_FILLS.some(
    ({ value }) => !chosen.has(value) && isAutoFillEntry(field, value),
  ));
  if (spec === null) return { ...withMappingFields(draft, kept), visitor_lookup: null };
  const missing = spec.fill
    .filter((fill) => !kept.some((field) => field.canonical_field === fill))
    .map(visitorFillEntry);
  return {
    ...withMappingFields(draft, [...kept, ...missing]),
    visitor_lookup: {
      key_source_field: spec.key_source_field,
      key_kind: spec.key_kind,
      event_types: [...spec.event_types],
      fill: VISITOR_FILLS.map(({ value }) => value).filter((value) => chosen.has(value)),
    },
  };
}

/**
 * Tick or untick the consent box. Unticking also turns the lookup off,
 * because the lookup needs the visitor's agreement.
 */
export function applyVisitorConsent(draft: Item, consent: boolean): Item {
  const fields = mappingFields(draft).filter((field) => field.canonical_field !== CONSENT_FIELD);
  if (consent) return withMappingFields(draft, [...fields, consentEntry()]);
  const withoutConsent = withMappingFields(draft, fields);
  return readVisitorLookup(draft) === null ? withoutConsent : applyVisitorLookup(withoutConsent, null);
}

/**
 * Changes the source column of one mapping entry (FIXES #7). When that column is the visitor key
 * and no other entry still reads the old column, the lookup follows the new name, so the lookup
 * stays on instead of pointing at a column that no longer exists (which the service refuses).
 */
export function renameMappingSource(draft: Item, index: number, value: string): Item {
  const fields = mappingFields(draft);
  const entry = fields[index];
  if (entry === undefined) return draft;
  const before = entry.source_field;
  const next = fields.map((field, itemIndex) => itemIndex === index
    ? { ...field, source_field: value === "" ? null : value, fixed_value: value === "" ? field.fixed_value : null }
    : field);
  const renamed = withMappingFields(draft, next);
  const lookup = readVisitorLookup(draft);
  if (lookup === null || typeof before !== "string" || lookup.key_source_field !== before || value === "") return renamed;
  if (next.some((field) => field.source_field === before)) return renamed;
  return { ...renamed, visitor_lookup: { ...(draft.visitor_lookup as Item), key_source_field: value } };
}

/** Reads the event-type list response {result:{event_types:[...]}}; null when it is not usable. */
export function parseEventTypes(payload: unknown): string[] | null {
  if (!isRecord(payload) || !isRecord(payload.result) || !Array.isArray(payload.result.event_types)) return null;
  return [...new Set(payload.result.event_types.filter(
    (item): item is string => typeof item === "string" && EVENT_TYPE_PATTERN.test(item),
  ))];
}

// ---- Destination value ----

export const DEFAULT_VALUE_FIELD = "effective_value";

/** Fields that can never hold a money value, so they are not offered as the value to send. */
const NON_MONEY_FIELDS = new Set<string>([
  ...VISITOR_FILLS.map(({ value }) => value),
  CONSENT_FIELD,
  "click_id",
  "session_id",
  "attempt_id",
  "funnel_attempt_id",
  // Ad click ids read from the landing address (Part B L13).
  "gclid",
  "wbraid",
  "gbraid",
  "tblci",
  "ob_click_id",
  "newsbreak_callback",
]);

function canHoldMoney(name: string): boolean {
  return !NON_MONEY_FIELDS.has(name)
    && !/(^|_)id$/u.test(name)
    && !/^(click|session|attempt|funnel_attempt)_/u.test(name);
}

/** True when the mapping entry for this canonical field is read as an amount (has the decimal transform). */
export function isAmountField(draft: Item, name: string): boolean {
  const entry = mappingFields(draft).find((field) => field.canonical_field === name);
  return Array.isArray(entry?.transforms)
    && entry.transforms.some((transform) => isRecord(transform) && transform.op === "decimal");
}

function isMappedField(draft: Item, name: string): boolean {
  return mappingFields(draft).some((field) => field.canonical_field === name);
}

/** Mapped fields that are amounts first, then other mapped fields that could hold one. */
function amountFieldChoices(draft: Item): string[] {
  const amounts: string[] = [];
  const others: string[] = [];
  for (const field of mappingFields(draft)) {
    const name = field.canonical_field;
    if (typeof name !== "string" || name.trim() === "") continue;
    if (isAmountField(draft, name)) amounts.push(name);
    else if (canHoldMoney(name)) others.push(name);
  }
  return [...new Set([...amounts, ...others])];
}

/**
 * Value choices: the rule value first, then mapped fields read as amounts, then, for convenience,
 * other mapped fields that could hold money (picking one makes us read it as an amount).
 */
export function destinationValueOptions(draft: Item): string[] {
  return [DEFAULT_VALUE_FIELD, ...amountFieldChoices(draft).filter((name) => name !== DEFAULT_VALUE_FIELD)];
}

/**
 * Plain-English name for a value choice: the mapping entry's own label when it is read as an amount,
 * "Field: <name> (we'll read it as an amount)" for a mapped field not yet read as one, else "Field: <name>".
 */
export function destinationValueLabel(draft: Item, name: string): string {
  if (name === DEFAULT_VALUE_FIELD) return "Value from the partner's report (effective value)";
  if (isMappedField(draft, name) && !isAmountField(draft, name)) return `Field: ${name} (we'll read it as an amount)`;
  const entry = mappingFields(draft).find((field) => field.canonical_field === name);
  const label = entry?.label;
  return typeof label === "string" && label.trim() !== "" ? label.trim() : `Field: ${name}`;
}

export const VALUE_AMOUNT_NOTE = "We read amounts like 12.50, 12,50 and $12.50. An amount in another currency than the Flow's is not sent.";
export const NO_VALUE_LABEL = "Do not send a value";
export const PURCHASE_VALUE_HELP = "Facebook needs an amount for Purchase.";
/** Shown, selected and not choosable, when the saved field is not read as an amount yet. */
export const PICK_AGAIN_VALUE = "?pick-again";
export const PICK_AGAIN_LABEL = "Pick the value again";

/** Makes us read a mapped field as an amount: adds the decimal transform to its entry when missing. */
export function readAsAmount(draft: Item, name: string | null): Item {
  if (name === null || name === "" || name === DEFAULT_VALUE_FIELD
      || !isMappedField(draft, name) || isAmountField(draft, name)) return draft;
  return withMappingFields(draft, mappingFields(draft).map((field) => field.canonical_field === name
    ? { ...field, transforms: [...(Array.isArray(field.transforms) ? field.transforms : []), { op: "decimal" }] }
    : field));
}

/** Facebook refuses a Purchase without an amount, so "Do not send a value" is not offered there. */
export function needsPurchaseValue(mapping: Item, isMeta: boolean): boolean {
  return isMeta && mapping.event_name === "Purchase";
}

/** What the value select shows: "" for no value, the field, or PICK_AGAIN_VALUE for a field not read as an amount. */
export function destinationValueSelected(draft: Item, mapping: Item): string {
  const value = mapping.value_field;
  if (typeof value !== "string" || value === "") return "";
  return value === DEFAULT_VALUE_FIELD || isAmountField(draft, value) ? value : PICK_AGAIN_VALUE;
}

/** Picks the value a destination sends; a mapped field picked here is read as an amount from now on. */
export function applyDestinationValueChoice(draft: Item, index: number, valueField: string): Item {
  if (valueField === PICK_AGAIN_VALUE || !Array.isArray(draft.destinations)) return draft;
  const destinations = draft.destinations.map((destination: unknown, itemIndex) => itemIndex === index && isRecord(destination)
    ? { ...destination, mapping: applyDestinationValue(isRecord(destination.mapping) ? destination.mapping : {}, valueField) }
    : destination);
  return readAsAmount({ ...draft, destinations }, valueField === "" ? null : valueField);
}

/** "Actual payout" choices: mapped amount fields, other mapped fields that could hold money, and the saved field. */
export function ruleValueOptions(draft: Item, current: string): string[] {
  const choices = amountFieldChoices(draft);
  return current === "" || choices.includes(current) ? choices : [current, ...choices];
}

/** What the "Actual payout" select shows: PICK_AGAIN_VALUE for a mapped field not read as an amount yet. */
export function ruleValueSelected(draft: Item, current: string): string {
  return isMappedField(draft, current) && !isAmountField(draft, current) ? PICK_AGAIN_VALUE : current;
}

/** Picks the field an "Actual payout" rule reads; a mapped field picked here is read as an amount from now on. */
export function applyRuleValueField(draft: Item, index: number, field: string): Item {
  const rules = draft.rules;
  if (field === PICK_AGAIN_VALUE || !isRecord(rules) || !Array.isArray(rules.ordered)) return draft;
  const ordered = rules.ordered.map((rule: unknown, itemIndex) => {
    if (itemIndex !== index || !isRecord(rule) || !isRecord(rule.outcome)) return rule;
    const value = isRecord(rule.outcome.value) ? rule.outcome.value : { kind: "field" };
    return { ...rule, outcome: { ...rule.outcome, value: { ...value, field } } };
  });
  return readAsAmount({ ...draft, rules: { ...rules, ordered } }, field);
}

/** Sets value_field and keeps currency_field in step: "currency" when a value is sent, otherwise null. */
export function applyDestinationValue(mapping: Item, valueField: string | null): Item {
  const value = valueField === null || valueField === "" ? null : valueField;
  return { ...mapping, value_field: value, currency_field: value === null ? null : "currency" };
}

/** Meta does not take a click ID field; it needs an action source instead. */
export function applyDestinationKind(mapping: Item, isMeta: boolean): Item {
  if (isMeta) {
    return {
      ...mapping,
      click_id_field: null,
      action_source: typeof mapping.action_source === "string" ? mapping.action_source : "other",
    };
  }
  return { ...mapping, click_id_field: mapping.click_id_field ?? "click_id" };
}

export function defaultDestination(connectionId: string, isMeta: boolean): Item {
  return {
    connection_id: connectionId,
    enabled: false,
    event_filter: { qualification_statuses: ["qualified"], required_fields: ["event_id", "occurred_at"] },
    mapping: {
      event_name: "Purchase", event_id_field: "event_id", event_time_field: "occurred_at",
      value_field: DEFAULT_VALUE_FIELD, currency_field: "currency", click_id_field: isMeta ? null : "click_id",
      source_url_field: null, action_source: "other", query_templates: [], header_templates: [], body_template: null,
    },
    delivery_policy: {
      batch_size: 100, maximum_attempts: 12, maximum_age_seconds: 604800,
      retry_profile: "bounded_24h", unknown_outcome_policy: "hold_for_review", dedupe_mode: "provider_native",
    },
  };
}

/** A Meta destination saved earlier with "website" is switched to "other", which Facebook accepts here. */
export const ACTION_SOURCE_CHANGED_NOTE = "Changed 'Where the conversion happened' to Other, which Facebook accepts.";

export function fixMetaActionSource(draft: Item, isMeta: (connectionId: unknown) => boolean): { draft: Item; changed: boolean } {
  if (!Array.isArray(draft.destinations)) return { draft, changed: false };
  let changed = false;
  const destinations = draft.destinations.map((destination: unknown) => {
    if (!isRecord(destination) || !isRecord(destination.mapping)
        || destination.mapping.action_source !== "website" || !isMeta(destination.connection_id)) return destination;
    changed = true;
    return { ...destination, mapping: { ...destination.mapping, action_source: "other" } };
  });
  return changed ? { draft: { ...draft, destinations }, changed } : { draft, changed };
}

// ---- Conversion time ----

export const DEFAULT_TIME_ZONE = "UTC";
export const DEFAULT_TIME_FIELD = "occurred_at";
export const TIME_HEADING = "When did the conversion happen?";
export const TIME_RECEIVED_LABEL = "When we received it (recommended)";
export const TIME_FIELD_LABEL = "From a field the partner sends";
export const TIME_FIELD_NOTE = "We understand most date formats (for example 2026-11-03T14:05:00Z, 2026-11-03 14:05:00, or a Unix timestamp). "
  + "If the time is missing or unreadable, we use the time we received it.";
export const TIME_ZONE_HELP = "Used only when the partner's time has no time zone.";
export const TIME_STRICT_NOTE = "This Flow reads the time in one exact format and refuses a conversion whose time is missing or unreadable.";
export const TIME_RECOMMENDED_BUTTON = "Use the recommended setting";

/** The time block a new Flow draft sends: the time we received the postback, read forgivingly. */
export function defaultTime(): Item {
  return { occurred_at_field: null, input_format: "auto", timezone: DEFAULT_TIME_ZONE, invalid_policy: "received_at" };
}

function timeOf(draft: Item): Item {
  return isRecord(draft.time) ? draft.time : {};
}

function withoutOccurredAtMapping(draft: Item): Item {
  const fields = mappingFields(draft);
  const kept = fields.filter((field) => field.canonical_field !== "occurred_at");
  return kept.length === fields.length ? draft : withMappingFields(draft, kept);
}

/** True when the conversion time is the time we received the postback. */
export function usesReceivedTime(draft: Item): boolean {
  return timeOf(draft).occurred_at_field === null;
}

/** True for a draft that still reads the partner time strictly (saved before the forgiving setting existed). */
export function needsRecommendedTime(draft: Item): boolean {
  const time = timeOf(draft);
  return time.occurred_at_field !== null && !(time.input_format === "auto" && time.invalid_policy === "received_at");
}

/** The partner field the time is read from, or null when the received time is used. */
export function timeSourceField(draft: Item): string | null {
  const time = timeOf(draft);
  if (time.occurred_at_field === null) return null;
  // On the strict setting an explicit occurred_at mapping entry wins over the time block.
  if (needsRecommendedTime(draft)) {
    const entry = mappingFields(draft).find((field) => field.canonical_field === "occurred_at");
    if (typeof entry?.source_field === "string" && entry.source_field !== "") return entry.source_field;
  }
  return typeof time.occurred_at_field === "string" ? time.occurred_at_field : null;
}

/** Use the time we received the postback. */
export function applyReceivedTime(draft: Item): Item {
  return {
    ...withoutOccurredAtMapping(draft),
    time: { ...timeOf(draft), occurred_at_field: null, input_format: "auto", invalid_policy: "received_at" },
  };
}

/** Read the time from a partner field. A draft still on the strict setting keeps it and only changes the field. */
export function applyFieldTime(draft: Item, field: string): Item {
  if (needsRecommendedTime(draft)) {
    const fields = mappingFields(draft).map((entry) => entry.canonical_field === "occurred_at" && entry.source_field !== null
      ? { ...entry, source_field: field }
      : entry);
    return { ...withMappingFields(draft, fields), time: { ...timeOf(draft), occurred_at_field: field } };
  }
  return {
    ...withoutOccurredAtMapping(draft),
    time: { ...timeOf(draft), occurred_at_field: field, input_format: "auto", invalid_policy: "received_at" },
  };
}

/** One click for a strict draft: keep the field it reads, read it forgivingly, fall back to the received time. */
export function applyRecommendedTime(draft: Item, zones: ReadonlyArray<string> = timeZoneOptions()): Item {
  const timezone = timeOf(draft).timezone;
  return {
    ...withoutOccurredAtMapping(draft),
    time: {
      occurred_at_field: timeSourceField(draft) ?? DEFAULT_TIME_FIELD,
      input_format: "auto",
      timezone: typeof timezone === "string" && zones.includes(timezone) ? timezone : DEFAULT_TIME_ZONE,
      invalid_policy: "received_at",
    },
  };
}

export function applyTimeZone(draft: Item, timezone: string): Item {
  return { ...draft, time: { ...timeOf(draft), timezone } };
}

/** Time zones to choose from: UTC first, then every zone this browser knows, plus the saved one. */
export function timeZoneOptions(saved?: unknown): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  let zones: string[] = [];
  try {
    zones = typeof intl.supportedValuesOf === "function" ? intl.supportedValuesOf("timeZone") : [];
  } catch {
    zones = [];
  }
  const list = new Set<string>([DEFAULT_TIME_ZONE, ...zones]);
  if (typeof saved === "string" && saved !== "") list.add(saved);
  return [...list];
}

/** Partner fields offered for the time: the saved one, the usual name, then the mapped columns. */
export function timeFieldOptions(draft: Item): string[] {
  const saved = timeSourceField(draft);
  return [...new Set([...(saved === null ? [] : [saved]), DEFAULT_TIME_FIELD, ...mappingSourceFields(draft)])];
}

/** One line for the partner link: what a partner must send at minimum. */
export const POSTBACK_MINIMUM_LINE = "At minimum, the partner must send the record id field (set in the Flow's Map fields step, usually id). "
  + "The time field is needed only if the Flow takes the conversion time 'From a field the partner sends'.";

// ---- New drafts and saving ----

/** A rule outcome with no value. */
export function defaultOutcome(status = "invalid"): Item {
  return { status, effective_value_rule: status, value: null };
}

/** A new Flow draft with safe defaults; nothing qualifies until rules are set. */
export function defaultFlowDraft(context: { readonly timeZone: string; readonly reportingCurrency: string }, sourceId: string): Item {
  return {
    name: "",
    description: "",
    product_scope: "both",
    activity_label: "Conversion",
    vertical_label: "All",
    offer_scope: { type: "all", value: "all" },
    primary_connection_id: sourceId,
    primary_config: {
      input_ordinal: 0,
      precedence: { business_version_field: null, business_version_kind: "none", input_priority: 100 },
    },
    identity_namespace: `flow-${crypto.randomUUID()}`,
    identity_fields: ["source_record_id"],
    normalization: {
      fields: [{ source_field: "id", transforms: [{ op: "trim" }, { op: "unicode_nfc" }] }],
    },
    rules: {
      ordered: [{
        id: "default_invalid",
        predicate: { op: "always" },
        outcome: defaultOutcome(),
        on_value_error: null,
      }],
      default_outcome: defaultOutcome(),
    },
    mapping: {
      fields: [{
        canonical_field: "source_record_id",
        source_field: "id",
        fixed_value: null,
        required: true,
        transforms: [{ op: "trim" }, { op: "unicode_nfc" }],
      }],
    },
    // The time block alone decides the conversion time, so there is no occurred_at mapping entry.
    // The time zone is UTC, not the browser's or workspace's: it applies only to partner times without one.
    time: defaultTime(),
    currency: {
      reporting_currency: context.reportingCurrency,
      source_currency_field: null,
      fixed_source_currency: context.reportingCurrency,
      conversion_policy: "same_currency_only",
    },
    patch_inputs: [],
    internal_outputs: {
      canonical_storage: true,
      reporting: true,
      dashboard: false,
      dashboard_revenue: false,
    },
    destinations: [],
  };
}


/** The draft body to send on create or update. The service may return description as null but accepts only text. */
export function draftBodyForSave(draft: Item): Item {
  return { ...draft, description: typeof draft.description === "string" ? draft.description : "" };
}

// ---- Publish review ----

const PAGE_ADDRESS_SENTENCE = "Facebook needs the page address for Website conversions, and this Flow does not send one. "
  + "Open the Facebook connection this Flow sends to (Connections → that connection → Sending to the ad platform), set Where the conversion happened to Other, save, and review again.";

const PUBLISH_REVIEW_SENTENCES: Readonly<Record<string, string>> = Object.freeze({
  ownership_conflict: "Another Flow already sends conversions for these offers. In Basics → Offers, choose only this partner's offers.",
  ownership_scope_unresolved: "Some chosen offers could not be found. In Basics → Offers, check the offer or group reference.",
  ownership_claim_set_not_exact: "The offers this Flow sends for have changed. Run the previews again, then review again.",
  connection_test_not_current: "Run the connection test again (Connections → this connection → Run test).",
  source_input_not_ready: "Open the partner link once (Connections → Try the link) to create a preview sample.",
  destination_not_ready: "A destination is not ready. Open each destination connection, save its credentials, run the test, then review again.",
  source_preview_not_ready: "The source preview did not pass. In Preview real data, choose a sample and run Preview source again.",
  rule_preview_not_ready: "The rules preview did not pass. In Side-effect-free test, run Preview rules again.",
  destination_preview_not_ready: "The destinations preview did not pass. In Side-effect-free test, run Preview destinations again.",
  connection_facts_changed: "A connection changed after the previews ran. Run all previews again, then review again.",
  identity_uniqueness_bounded_sample_only: "Duplicate checks used only the preview sample, not all past data.",
  sample_contains_invalid_rows: "Some rows in the preview sample were not valid. Check the field mapping and rules.",
  sample_contains_duplicate_commands: "The preview sample contains repeated rows. Repeats are counted once.",
  gmail_row_id_not_event_identity: GMAIL_IDENTITY_SENTENCE,
});

const SAMPLE_RECORD_REASONS: Readonly<Record<string, string>> = Object.freeze({
  identity_missing: "the record id",
  time_missing: "the conversion time",
  time_invalid: "a readable conversion time",
  value_missing: "the amount (value)",
  value_invalid: "a readable amount in the Flow's currency",
  currency_missing: "the currency",
  currency_invalid: "a valid 3-letter currency code (for example USD)",
  currency_mismatch: "a currency that matches the Flow's currency",
});

/**
 * Sentence for the sample_record_invalid blocker, from the review's
 * sample_record_issue { sample_index, reason, field }.
 */
export function sampleRecordInvalidSentence(issue: unknown): string {
  const reason = isRecord(issue) && typeof issue.reason === "string" ? issue.reason : null;
  if (reason === "sample_unavailable") {
    return "The test postback could not be read. Send the test link again, then run the previews and review again.";
  }
  const words = reason === null ? undefined : SAMPLE_RECORD_REASONS[reason];
  const field = isRecord(issue) && typeof issue.field === "string" && issue.field !== "" ? issue.field : null;
  const what = words === undefined ? "" : `: ${words}${field === null ? "" : ` (field '${field}')`}`;
  return `The test postback is missing something the Flow needs${what}. Fix the partner link or the mapping, then send the test link again.`;
}

/** Plain-English sentence, with the action to take, for a publish-review blocker or warning code. */
export function publishReviewSentence(code: string, kind: "blocker" | "warning" = "blocker", review?: Item): string {
  if (code === "sample_record_invalid") return sampleRecordInvalidSentence(review?.sample_record_issue);
  const known = PUBLISH_REVIEW_SENTENCES[code];
  if (known !== undefined) return known;
  // The page-address blocker is matched by meaning so any spelling of its code gets the same help.
  if (/page_address|source_url|event_source/u.test(code)) return PAGE_ADDRESS_SENTENCE;
  return kind === "blocker"
    ? `Something blocks publishing (code: ${code}). Contact support with this code.`
    : `Something needs a look (code: ${code}). Contact support with this code.`;
}


// ---- Saving only real changes ----

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (isRecord(value)) {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

/** True when two draft bodies hold the same settings (key order does not matter). FIXES #1. */
export function sameDraft(left: unknown, right: unknown): boolean {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

/** The step to open from the page address (?step=N, 1-based), or null. FIXES #9. */
export function stepFromSearch(search: string, stepCount: number): number | null {
  const raw = new URLSearchParams(search).get("step");
  if (raw === null || !/^[1-9][0-9]?$/u.test(raw)) return null;
  const step = Number(raw) - 1;
  return step < stepCount ? step : null;
}

export const PREVIEWS_CLEARED_NOTE = "Your changes were saved, so the previews must be run again before publishing.";
export const UNSAVED_LEAVE_WARNING = "You have changes that are not saved yet.";

// ---- Delivery settings ----

export const DELIVERY_LIMITS = Object.freeze({
  batchSize: { minimum: 1, maximum: 1000 },
  maximumAttempts: { minimum: 1, maximum: 12 },
  maximumAgeSeconds: { minimum: 60, maximum: 2_592_000 },
});

export const RETRY_PROFILES: ReadonlyArray<{ readonly value: string; readonly label: string }> = Object.freeze([
  { value: "bounded_24h", label: "Keep retrying for up to 24 hours" },
  { value: "provider_default", label: "Use the ad platform's own retry timing" },
]);

export const UNKNOWN_OUTCOME_POLICIES: ReadonlyArray<{ readonly value: string; readonly label: string }> = Object.freeze([
  { value: "hold_for_review", label: "Hold it for a person to review (safest)" },
  { value: "retry_same_identity_if_provider_safe", label: "Send it again with the same event ID, if the platform removes repeats" },
]);

export const DEDUPE_MODES: ReadonlyArray<{ readonly value: string; readonly label: string }> = Object.freeze([
  { value: "provider_native", label: "The ad platform removes repeats by event ID" },
  { value: "idempotency_header", label: "Send a repeat-protection header" },
  { value: "none_with_warning", label: "No repeat protection (not recommended)" },
]);

export const EVENT_STATUSES: ReadonlyArray<{ readonly value: string; readonly label: string }> = Object.freeze([
  { value: "qualified", label: "Qualified" },
  { value: "waiting", label: "Waiting" },
  { value: "ignored", label: "Ignored" },
  { value: "invalid", label: "Invalid" },
]);

const SAFE_FIELD = /^[a-z0-9][a-z0-9_.:-]*$/u;

function intWithin(value: unknown, limits: { minimum: number; maximum: number }): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= limits.minimum && value <= limits.maximum;
}

/** Plain-English problems with one destination's delivery settings and event filter (contract limits). */
export function deliveryProblems(destination: unknown): string[] {
  const problems: string[] = [];
  const item = isRecord(destination) ? destination : {};
  const policy = isRecord(item.delivery_policy) ? item.delivery_policy : {};
  const filter = isRecord(item.event_filter) ? item.event_filter : {};
  if (!intWithin(policy.batch_size, DELIVERY_LIMITS.batchSize)) problems.push("Events per send must be a whole number from 1 to 1000.");
  if (!intWithin(policy.maximum_attempts, DELIVERY_LIMITS.maximumAttempts)) problems.push("Tries must be a whole number from 1 to 12.");
  if (!intWithin(policy.maximum_age_seconds, DELIVERY_LIMITS.maximumAgeSeconds)) problems.push("Oldest event to send must be from 1 minute to 30 days.");
  if (!RETRY_PROFILES.some(({ value }) => value === policy.retry_profile)) problems.push("Choose how long to keep retrying.");
  if (!UNKNOWN_OUTCOME_POLICIES.some(({ value }) => value === policy.unknown_outcome_policy)) problems.push("Choose what to do when we can't tell if a send worked.");
  if (!DEDUPE_MODES.some(({ value }) => value === policy.dedupe_mode)) problems.push("Choose how repeats are prevented.");
  const statuses = Array.isArray(filter.qualification_statuses) ? filter.qualification_statuses : [];
  if (statuses.length < 1) problems.push("Choose at least one kind of event to send.");
  const required = Array.isArray(filter.required_fields) ? filter.required_fields : [];
  if (!required.every((field) => typeof field === "string" && SAFE_FIELD.test(field))) {
    problems.push("Required fields can use only lowercase letters, numbers and _ . : -.");
  }
  if (new Set(required).size !== required.length) problems.push("A required field is listed twice.");
  return problems;
}

/** Seconds shown as a short plain phrase, for example "7 days" or "90 minutes". */
export function describeSeconds(seconds: unknown): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return "";
  if (seconds % 86_400 === 0) return `${seconds / 86_400} day${seconds === 86_400 ? "" : "s"}`;
  if (seconds % 3_600 === 0) return `${seconds / 3_600} hour${seconds === 3_600 ? "" : "s"}`;
  if (seconds % 60 === 0) return `${seconds / 60} minute${seconds === 60 ? "" : "s"}`;
  return `${seconds} seconds`;
}

// ---- Previews kept on the server (FIXES #3) ----

export type PreviewKind = "source-preview" | "rule-preview" | "destination-preview";
export const PREVIEW_KINDS: ReadonlyArray<PreviewKind> = Object.freeze(["source-preview", "rule-preview", "destination-preview"]);

export interface DraftEvidence {
  readonly draftRowVersion: number;
  readonly previews: Readonly<Record<PreviewKind, Item | null>>;
  readonly review: Item | null;
}

/** Reads GET .../drafts/:version/evidence; null when it is not usable. */
export function parseDraftEvidence(payload: unknown): DraftEvidence | null {
  if (!isRecord(payload) || !isRecord(payload.result)) return null;
  const result = payload.result;
  if (typeof result.draft_row_version !== "number" || !isRecord(result.previews)) return null;
  const previews = {} as Record<PreviewKind, Item | null>;
  for (const kind of PREVIEW_KINDS) {
    const value = result.previews[kind];
    previews[kind] = isRecord(value) && value.kind === kind && typeof value.preview_hash === "string" ? value : null;
  }
  return { draftRowVersion: result.draft_row_version, previews, review: isRecord(result.review) ? result.review : null };
}

/** A stored preview that can still be used for publish review. */
export function usablePreview(preview: Item | null | undefined): boolean {
  return isRecord(preview) && preview.current === true && preview.expired !== true;
}

export type ChecklistState = "done" | "failed" | "expired" | "outdated" | "missing";

export interface ChecklistItem {
  readonly kind: PreviewKind;
  readonly label: string;
  readonly state: ChecklistState;
  readonly detail: string;
}

const CHECKLIST_LABELS: Readonly<Record<PreviewKind, string>> = Object.freeze({
  "source-preview": "Pick a sample and preview the source",
  "rule-preview": "Preview the rules",
  "destination-preview": "Preview the destinations",
});

function isExpired(preview: Item, now: number): boolean {
  return preview.expired === true
    || (typeof preview.expires_at === "string" && Date.parse(preview.expires_at) <= now);
}

function previewState(preview: Item | undefined, now: number): ChecklistState {
  if (!isRecord(preview)) return "missing";
  // A preview run in this page has no current flag: it is current while it is shown.
  if (preview.current === false) return "outdated";
  if (isExpired(preview, now)) return "expired";
  if (preview.preview_ready === false) return "failed";
  return "done";
}

const STATE_DETAIL: Readonly<Record<ChecklistState, string>> = Object.freeze({
  done: "Done.",
  failed: "Ran, but did not pass. Open the step to see why.",
  expired: "Ran, but previews last 15 minutes. Run it again.",
  outdated: "Ran before the latest changes. Run it again.",
  missing: "Not run yet.",
});

/** The step-10 checklist, from the previews this page holds (server copies included). */
export function publishChecklist(previews: Readonly<Record<string, Item | undefined>>, now = Date.now()): ChecklistItem[] {
  return PREVIEW_KINDS.map((kind) => {
    const state = previewState(previews[kind], now);
    return { kind, label: CHECKLIST_LABELS[kind], state, detail: STATE_DETAIL[state] };
  });
}

// ---- Run now and schedule (pulled sources) ----

const PULLED_ADAPTERS = new Set<string>(["generic_api", "managed_email", "gmail_inbox", "google_sheets", "microsoft_excel", "internal_clickhouse"]);

/** True for a source we fetch on a schedule (not one the partner pushes to us). */
export function isPulledSource(connection: Item | undefined): boolean {
  return isRecord(connection) && typeof connection.adapter_type === "string" && PULLED_ADAPTERS.has(connection.adapter_type);
}

const SCHEDULE_WORDS: Readonly<Record<string, string>> = Object.freeze({
  every_15_minutes: "every 15 minutes",
  every_30_minutes: "every 30 minutes",
  every_45_minutes: "every 45 minutes",
  hourly: "every hour",
  daily: "every day",
  weekly: "every week",
  monthly: "every month",
  custom: "on a custom interval",
  interval: "on a custom interval",
  manual: "only when someone presses Run now",
});

/** One plain line about when this Flow's source runs, e.g. "Runs every day at 06:00 (UTC)." */
export function scheduleLine(connection: Item | undefined): string {
  const config = isRecord(connection) && isRecord(connection.config) ? connection.config : null;
  const schedule = config !== null && isRecord(config.schedule) ? config.schedule : null;
  if (schedule === null || typeof schedule.type !== "string") return "Runs on the source's schedule.";
  const words = SCHEDULE_WORDS[schedule.type] ?? "on a schedule";
  // The connection form saves "custom"; "interval" is the older name.
  const interval = (schedule.type === "custom" || schedule.type === "interval") && typeof schedule.interval_minutes === "number"
    ? `every ${describeSeconds(schedule.interval_minutes * 60)}` : words;
  const at = typeof schedule.local_time === "string" && schedule.local_time !== "" ? ` at ${schedule.local_time}` : "";
  const zone = typeof schedule.timezone === "string" && schedule.timezone !== "" ? ` (${schedule.timezone})` : "";
  return `Runs ${interval}${at}${zone}.`;
}

/** The newest run of this Flow from the runs list, or null. */
export function latestFlowRun(runs: ReadonlyArray<Item>, flowId: string): Item | null {
  let latest: Item | null = null;
  for (const run of runs) {
    if (run.flow_id !== flowId || typeof run.started_at !== "string") continue;
    if (latest === null || String(run.started_at) > String(latest.started_at)) latest = run;
  }
  return latest;
}

/** The next scheduled run time, when the service reports one (next_run_at on the Flow or its source). */
export function nextRunAt(...items: ReadonlyArray<Item | null | undefined>): string | null {
  for (const item of items) {
    if (isRecord(item) && typeof item.next_run_at === "string" && item.next_run_at !== "") return item.next_run_at;
  }
  return null;
}
