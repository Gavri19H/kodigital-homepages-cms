// Pure helpers for ad-platform click IDs that "Find our visitor" can read from the
// visitor's landing page address, and for choosing which click ID a destination sends.
// Kept free of UI code so they can be unit tested.

type Item = Record<string, unknown>;

export type ClickIdFill = "gclid" | "wbraid" | "gbraid" | "tblci" | "ob_click_id" | "newsbreak_callback";

export const CLICK_ID_FILLS: ReadonlyArray<{ readonly value: ClickIdFill; readonly label: string }> = Object.freeze([
  { value: "gclid", label: "Google click ID (gclid)" },
  { value: "wbraid", label: "Google iPhone web click ID (wbraid)" },
  { value: "gbraid", label: "Google iPhone app click ID (gbraid)" },
  { value: "tblci", label: "Taboola click ID (tblci)" },
  { value: "ob_click_id", label: "Outbrain click ID" },
  { value: "newsbreak_callback", label: "NewsBreak click callback" },
]);

/** Same prefix the "Find our visitor" box uses for the columns it fills. */
export const CLICK_ID_SOURCE_PREFIX = "kd_visitor_";
export const PARTNER_CLICK_ID_FIELD = "click_id";

const CLICK_ID_VALUES = new Set<string>(CLICK_ID_FILLS.map(({ value }) => value));

/** The click ID each platform needs; Facebook uses its own click ID and is not listed. */
const RECOMMENDED: Readonly<Record<string, ClickIdFill>> = Object.freeze({
  taboola: "tblci",
  outbrain: "ob_click_id",
  newsbreak: "newsbreak_callback",
  google_data_manager: "gclid",
});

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

function lookupOf(draft: Item): Item | null {
  return isRecord(draft.visitor_lookup) ? draft.visitor_lookup : null;
}

function fillOf(lookup: Item | null): string[] {
  return lookup !== null && Array.isArray(lookup.fill) ? lookup.fill.map(String) : [];
}

export function isClickIdFill(value: unknown): value is ClickIdFill {
  return typeof value === "string" && CLICK_ID_VALUES.has(value);
}

function isAutoEntry(field: Item, value: string): boolean {
  return field.canonical_field === value && field.source_field === `${CLICK_ID_SOURCE_PREFIX}${value}`;
}

function entry(value: ClickIdFill): Item {
  return {
    canonical_field: value,
    source_field: `${CLICK_ID_SOURCE_PREFIX}${value}`,
    fixed_value: null,
    required: false,
    transforms: [],
  };
}

/** Click IDs the saved lookup fills, in list order. */
export function chosenClickIds(draft: Item): ClickIdFill[] {
  const fill = new Set(fillOf(lookupOf(draft)));
  return CLICK_ID_FILLS.map(({ value }) => value).filter((value) => fill.has(value));
}

/**
 * Sets which click IDs the lookup fills. Keeps the other details (Facebook click ID, IP, browser)
 * as they are, adds a mapping entry for each chosen click ID that has none, and removes the
 * entries this box added for click IDs no longer chosen. Entries made by hand are never removed.
 * Does nothing while the lookup is off.
 */
export function applyClickIdFills(draft: Item, chosen: ReadonlyArray<ClickIdFill>): Item {
  const lookup = lookupOf(draft);
  if (lookup === null) return draft;
  const picked = new Set<string>(chosen.filter(isClickIdFill));
  const kept = mappingFields(draft).filter((field) => !CLICK_ID_FILLS.some(
    ({ value }) => !picked.has(value) && isAutoEntry(field, value),
  ));
  const missing = CLICK_ID_FILLS.map(({ value }) => value)
    .filter((value) => picked.has(value) && !kept.some((field) => field.canonical_field === value))
    .map(entry);
  const others = fillOf(lookup).filter((value) => !isClickIdFill(value));
  return {
    ...withMappingFields(draft, [...kept, ...missing]),
    visitor_lookup: {
      ...lookup,
      fill: [...others, ...CLICK_ID_FILLS.map(({ value }) => value).filter((value) => picked.has(value))],
    },
  };
}

/**
 * Wraps the "Find our visitor" box's own updates so they never drop the chosen click IDs:
 * the box rewrites the list of details to fill, so the click IDs from `before` are put back.
 * When the box turns the lookup off, the entries added for click IDs are removed too.
 */
export function keepClickIdFills(before: Item, after: Item): Item {
  const chosen = chosenClickIds(before);
  if (chosen.length === 0) return after;
  if (lookupOf(after) === null) {
    return withMappingFields(after, mappingFields(after).filter(
      (field) => !CLICK_ID_FILLS.some(({ value }) => isAutoEntry(field, value)),
    ));
  }
  const already = new Set(chosenClickIds(after));
  return applyClickIdFills(after, [...already, ...chosen.filter((value) => !already.has(value))]);
}

/** The click ID field a platform needs, or null when it has no fixed one. */
export function recommendedClickIdField(adapterType: string): ClickIdFill | null {
  return Object.hasOwn(RECOMMENDED, adapterType) ? RECOMMENDED[adapterType] ?? null : null;
}

/**
 * Choices for "Click ID to send": the partner's click ID field, the platform's own click ID,
 * then any other click ID the Flow maps. Facebook has no choice (it uses its own click ID).
 */
export function destinationClickIdOptions(draft: Item, adapterType: string): Array<{ value: string; label: string }> {
  if (adapterType === "meta") return [];
  const mapped = new Set(mappingFields(draft).map((field) => String(field.canonical_field)));
  const recommended = recommendedClickIdField(adapterType);
  const values = [
    PARTNER_CLICK_ID_FIELD,
    ...(recommended === null ? [] : [recommended]),
    ...CLICK_ID_FILLS.map(({ value }) => value).filter((value) => value !== recommended && mapped.has(value)),
  ];
  return values.map((value) => ({ value, label: clickIdFieldLabel(value, recommended) }));
}

export function clickIdFieldLabel(value: string, recommended: string | null = null): string {
  if (value === PARTNER_CLICK_ID_FIELD) return "Click ID from the partner's report (click_id)";
  const known = CLICK_ID_FILLS.find((fill) => fill.value === value);
  const label = known?.label ?? `Field: ${value}`;
  return value === recommended ? `${label} (recommended)` : label;
}

/** Why the chosen click ID will be empty, or null when the Flow fills or maps it. */
export function clickIdFieldWarning(draft: Item, field: unknown): string | null {
  if (typeof field !== "string" || field === "") return null;
  const mapped = mappingFields(draft).some((item) => item.canonical_field === field && item.source_field !== null);
  if (!mapped) {
    return isClickIdFill(field)
      ? `Nothing fills this click ID yet. Turn on "Find our visitor" and tick it, or map a column to ${field} in the field mapping.`
      : "Nothing fills this click ID yet. Map a column to it in the field mapping.";
  }
  return null;
}

/** Sets the destination's click ID field. */
export function applyDestinationClickId(mapping: Item, field: string): Item {
  return { ...mapping, click_id_field: field === "" ? null : field };
}

/** The empty first choice: nothing looks chosen unless a click ID is saved. */
export const CHOOSE_CLICK_ID_LABEL = "Choose a click ID…";

const PLATFORM_NAMES: Readonly<Record<string, string>> = Object.freeze({
  taboola: "Taboola", outbrain: "Outbrain", newsbreak: "NewsBreak", google_data_manager: "Google",
});

/** True for the platforms that match a conversion to an ad click by its click ID. */
export function needsClickId(adapterType: string): boolean {
  return recommendedClickIdField(adapterType) !== null;
}

export interface MissingClickId {
  readonly index: number;
  readonly adapterType: string;
  readonly sentence: string;
}

/**
 * Switched-on destinations on Taboola, Outbrain, NewsBreak or Google whose "Click ID to send"
 * is empty: the platform could not match those conversions to its ad clicks. A switched-off
 * destination (the same "enabled === true" test as its checkbox) sends nothing, so no warning.
 */
export function missingClickIdDestinations(draft: Item, adapterOf: (connectionId: unknown) => string): MissingClickId[] {
  const destinations = Array.isArray(draft.destinations) ? draft.destinations.filter(isRecord) : [];
  const missing: MissingClickId[] = [];
  destinations.forEach((destination, index) => {
    if (destination.enabled !== true) return;
    const adapterType = adapterOf(destination.connection_id);
    if (!needsClickId(adapterType)) return;
    const mapping = isRecord(destination.mapping) ? destination.mapping : {};
    if (typeof mapping.click_id_field === "string" && mapping.click_id_field !== "") return;
    const name = PLATFORM_NAMES[adapterType] ?? adapterType;
    missing.push({
      index,
      adapterType,
      sentence: `Destination ${index + 1} (${name}) has no click ID to send, so ${name} cannot match these conversions to its ad clicks. Choose one in "Click ID to send".`,
    });
  });
  return missing;
}
