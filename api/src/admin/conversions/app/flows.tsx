import { MetaEventPicker } from "./meta-event-picker";
import { DoubleCountWarning } from "./double-count-warning";
import { DestinationClickIdPicker, MissingClickIdNotice, VisitorClickIdsEditor } from "./visitor-click-ids-editor";
import { keepClickIdFills } from "./visitor-click-ids";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { ConversionsApiError, requestConversionsApi } from "./api-client";
import { collectCorePages } from "./core-pages";
import {
  ACTION_SOURCE_CHANGED_NOTE,
  applyDestinationKind,
  applyDestinationValueChoice,
  applyFieldTime,
  applyReceivedTime,
  applyRecommendedTime,
  applyTimeZone,
  applyVisitorConsent,
  applyVisitorLookup,
  CONSENT_HELP,
  CONSENT_LABEL,
  DEDUPE_MODES,
  DEFAULT_TIME_FIELD,
  defaultDestination,
  defaultFlowDraft,
  DELIVERY_LIMITS,
  deliveryProblems,
  describeSeconds,
  EVENT_STATUSES,
  isPulledSource,
  latestFlowRun,
  nextRunAt,
  parseDraftEvidence,
  PREVIEW_KINDS,
  PREVIEWS_CLEARED_NOTE,
  publishChecklist,
  renameMappingSource,
  RETRY_PROFILES,
  sameDraft,
  scheduleLine,
  stepFromSearch,
  UNKNOWN_OUTCOME_POLICIES,
  UNSAVED_LEAVE_WARNING,
  usablePreview,
  type PreviewKind,
  destinationValueLabel,
  destinationValueOptions,
  destinationValueSelected,
  draftBodyForSave,
  fixMetaActionSource,
  hasVisitorConsent,
  initialVisitorLookup,
  MAX_EVENT_TYPES,
  mappingSourceFields,
  needsPurchaseValue,
  needsRecommendedTime,
  NO_VALUE_LABEL,
  parseEventTypes,
  PICK_AGAIN_LABEL,
  PICK_AGAIN_VALUE,
  publishReviewSentence,
  PURCHASE_VALUE_HELP,
  readVisitorLookup,
  TIME_FIELD_LABEL,
  TIME_FIELD_NOTE,
  TIME_HEADING,
  TIME_RECEIVED_LABEL,
  TIME_RECOMMENDED_BUTTON,
  TIME_STRICT_NOTE,
  TIME_ZONE_HELP,
  timeFieldOptions,
  timeSourceField,
  timeZoneOptions,
  usesReceivedTime,
  VALUE_AMOUNT_NOTE,
  visitorLookupBlocker,
  visitorLookupFillProblem,
  VISITOR_FILLS,
  VISITOR_KEY_KINDS,
  type VisitorLookup,
} from "./flow-draft-helpers";
import {
  CoreWireError,
  isRecord,
  itemId,
  unwrapConversionsUiContext,
  unwrapCoreResult,
  type ConversionsUiContext,
} from "./product-state";
import { ShellFrame } from "./shell";
import { QualificationEditor } from "./flow-rule-editor";
import { validateRules, validateTransforms } from "./flow-rule-helpers";
import { TransformListEditor } from "./flow-transform-editor";

type Item = Record<string, unknown>;
type FlowRoute = { kind: "list" | "new" } | { kind: "detail"; id: string };

const FLOWS_PATH = "/api/admin/conversions/v1/flows";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SAFE_REASON = /^[a-z][a-z0-9_.:-]{0,127}$/;
const STEPS = [
  "Basics",
  "Primary source",
  "Preview real data",
  "Identify events",
  "Qualification",
  "Map fields",
  "Patch inputs",
  "Choose outputs",
  "Side-effect-free test",
  "Offer ownership and publish",
] as const;

type LifecycleAction = "pause" | "resume" | "rollback" | "archive" | "run";

const LIFECYCLE_WORDS: Readonly<Record<LifecycleAction, { reason: string; working: string; done: string; title: string; confirm: string }>> = Object.freeze({
  pause: { reason: "operator_pause", working: "Pausing Flow…", done: "Flow is paused. Deliveries still waiting were cancelled where possible.", title: "Pause this Flow?", confirm: "Confirm pause" },
  resume: { reason: "operator_resume", working: "Resuming Flow…", done: "Flow is running.", title: "Resume this Flow?", confirm: "Confirm resume" },
  rollback: { reason: "operator_rollback", working: "Rolling back Flow…", done: "Rolled back. The Flow is paused: press Resume to start.", title: "Roll back to an earlier version?", confirm: "Confirm rollback" },
  archive: { reason: "operator_archive", working: "Archiving Flow…", done: "Flow archived.", title: "Archive this Flow?", confirm: "Confirm archive" },
  run: { reason: "operator_manual_run", working: "Starting a run…", done: "Run started. It shows in the run list below when it finishes.", title: "Run this Flow now?", confirm: "Confirm run" },
});

/** Problems that would make the service refuse a save; shown instead of sending a doomed save. */
function draftProblems(draft: Item): string[] {
  const problems = [...validateRules(draft).all];
  const fillProblem = visitorLookupFillProblem(draft);
  if (fillProblem !== null) problems.push(fillProblem);
  const transformLists: Array<[string, unknown]> = [];
  const mapping = isRecord(draft.mapping) && Array.isArray(draft.mapping.fields) ? draft.mapping.fields : [];
  mapping.forEach((field) => { if (isRecord(field)) transformLists.push([`Map fields → ${String(field.canonical_field || "a field")}`, field.transforms]); });
  const normalization = isRecord(draft.normalization) && Array.isArray(draft.normalization.fields) ? draft.normalization.fields : [];
  normalization.forEach((field) => { if (isRecord(field)) transformLists.push([`Identify events → ${String(field.source_field || "a column")}`, field.transforms]); });
  for (const [where, transforms] of transformLists) {
    for (const problem of validateTransforms(Array.isArray(transforms) ? transforms : [])) {
      problems.push(`${where}: ${problem}`);
    }
  }
  const destinations = Array.isArray(draft.destinations) ? draft.destinations : [];
  destinations.forEach((destination, index) => {
    for (const problem of deliveryProblems(destination)) problems.push(`Destination ${index + 1}: ${problem}`);
  });
  return problems;
}

function flowRoute(): FlowRoute {
  if (typeof window === "undefined") return { kind: "list" };
  const path = window.location.pathname;
  if (path === "/admin/conversions/flows/new") return { kind: "new" };
  const prefix = "/admin/conversions/flows/";
  if (path.startsWith(prefix)) {
    const id = decodeURIComponent(path.slice(prefix.length));
    if (UUID.test(id)) return { kind: "detail", id };
  }
  return { kind: "list" };
}

function message(error: unknown): string {
  return error instanceof ConversionsApiError || error instanceof CoreWireError
    ? error.message
    : "The service could not complete this request. Try again.";
}

function text(item: Item, key: string): string {
  const value = item[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : "—";
}

function exactDraft(value: unknown): Item {
  if (!isRecord(value) || typeof value.name !== "string"
      || typeof value.version !== "number" || typeof value.row_version !== "number"
      || !Array.isArray(value.identity_fields) || !isRecord(value.mapping)
      || !isRecord(value.rules) || !Array.isArray(value.patch_inputs)
      || !Array.isArray(value.destinations)) {
    throw new CoreWireError("invalid_response", "The service returned an invalid Flow draft.");
  }
  const {
    flow_id: ignoredFlow,
    flow_version_id: ignoredVersion,
    version: ignoredNumber,
    row_version: ignoredRow,
    status: ignoredStatus,
    config_hash: ignoredHash,
    created_at: ignoredCreated,
    ...body
  } = value;
  void ignoredFlow; void ignoredVersion; void ignoredNumber; void ignoredRow;
  void ignoredStatus; void ignoredHash; void ignoredCreated;
  return body;
}

function connectionName(connections: ReadonlyArray<Item>, id: string): string {
  return text(connections.find((item) => item.connection_id === id) ?? {}, "name");
}

async function loadCoreCollection(key: string, path: string): Promise<ReadonlyArray<Item>> {
  return collectCorePages((cursor, pageNumber) => {
    const parameters = new URLSearchParams({ limit: "100" });
    if (cursor !== null) parameters.set("cursor", cursor);
    return requestConversionsApi<unknown>(`${key}:page:${pageNumber}`, `${path}?${parameters.toString()}`);
  });
}

function FlowsList(props: { bootstrapActive: boolean }) {
  const [items, setItems] = useState<ReadonlyArray<Item>>([]);
  const [context, setContext] = useState<ConversionsUiContext | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const load = useCallback(async () => {
    setState("loading");
    try {
      const [contextPayload, nextItems] = await Promise.all([
        requestConversionsApi<unknown>("ui.context", "/api/admin/conversions/ui-context"),
        loadCoreCollection("flows.list", FLOWS_PATH),
      ]);
      setContext(unwrapConversionsUiContext(contextPayload));
      setItems(nextItems);
      setState("ready");
    } catch (cause) {
      setError(message(cause));
      setState("error");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const canManage = context?.capabilities.includes("flows.manage") === true;
  const visible = items.filter((item) => JSON.stringify(item).toLowerCase().includes(filter.toLowerCase()));
  return <ShellFrame section="flows" bootstrapActive={props.bootstrapActive}>
    <div class="ko-product-toolbar">
      <label class="ko-filter"><span>Filter Flows</span><input type="search" value={filter} onInput={(event) => setFilter(event.currentTarget.value)} /></label>
      <div class="ko-button-row"><button class="ko-button" type="button" onClick={() => void load()}>Refresh</button>{canManage ? <a class="ko-button ko-button--primary" href="/admin/conversions/flows/new">New Flow</a> : <button class="ko-button ko-button--primary" type="button" disabled>New Flow</button>}</div>
    </div>
    {context !== null && !canManage && <p class="ko-disabled-reason">You do not have the flows.manage capability required to create a Flow.</p>}
    {state === "loading" && <div class="ko-loading" role="status" aria-busy="true"><span class="ko-spinner" />Loading Flows…</div>}
    {state === "error" && <div class="ko-conversions-state ko-conversions-state--error" role="alert"><h3>Unable to load</h3><p>{error}</p><button class="ko-button" type="button" onClick={() => void load()}>Try again</button></div>}
    {state === "ready" && visible.length === 0 && <div class="ko-conversions-state"><h3>No matching Flows</h3><p>A Flow turns source rows into stable conversion events, applies qualification, and chooses internal and external outputs.</p></div>}
    {state === "ready" && visible.length > 0 && <div class="ko-resource-list"><table class="ko-resource-table"><thead><tr><th>Name</th><th>Status</th><th>Version</th><th>Updated</th></tr></thead><tbody>{visible.map((item) => {
      const id = itemId(item);
      return <tr key={id ?? JSON.stringify(item)}><th>{id ? <a href={`/admin/conversions/flows/${id}`}>{text(item, "name")}</a> : text(item, "name")}</th><td>{text(item, "status")}</td><td>{text(item, "latest_version")}</td><td>{text(item, "updated_at")}</td></tr>;
    })}</tbody></table></div>}
  </ShellFrame>;
}

function StringListEditor(props: {
  label: string;
  help: string;
  values: ReadonlyArray<string>;
  onChange: (values: string[]) => void;
}) {
  return <label class="ko-config-field"><span>{props.label}</span><input value={props.values.join(", ")} onInput={(event) => props.onChange(event.currentTarget.value.split(",").map((value) => value.trim()).filter(Boolean))} /><small>{props.help}</small></label>;
}

function MappingEditor(props: { draft: Item; setDraft: (draft: Item) => void }) {
  const mapping = props.draft.mapping as { fields: Item[] };
  const fields = mapping.fields;
  return <section class="ko-wizard-card"><h4>Canonical field mapping</h4><p>Each canonical field must come from exactly one source column or one safe fixed value. Identity, time, and money cannot be silently guessed.</p>
    {fields.map((field, index) => <div class="ko-mapping-row" key={`${field.canonical_field}-${index}`}>
      <label>Canonical field<input value={String(field.canonical_field ?? "")} onInput={(event) => {
        const next = fields.map((item, itemIndex) => itemIndex === index ? { ...item, canonical_field: event.currentTarget.value } : item);
        props.setDraft({ ...props.draft, mapping: { fields: next } });
      }} /></label>
      <label>Source column<input value={String(field.source_field ?? "")} onInput={(event) => {
        props.setDraft(renameMappingSource(props.draft, index, event.currentTarget.value));
      }} /></label>
      <label>Fixed value<input value={String(field.fixed_value ?? "")} onInput={(event) => {
        const value = event.currentTarget.value;
        const next = fields.map((item, itemIndex) => itemIndex === index ? { ...item, fixed_value: value || null, source_field: value ? null : item.source_field } : item);
        props.setDraft({ ...props.draft, mapping: { fields: next } });
      }} /></label>
      <TransformListEditor label={`Steps for ${String(field.canonical_field || "this field")}`} transforms={Array.isArray(field.transforms) ? field.transforms : []} onChange={(transforms) => {
        const next = fields.map((item, itemIndex) => itemIndex === index ? { ...item, transforms } : item);
        props.setDraft({ ...props.draft, mapping: { fields: next } });
      }} />
      <label class="ko-checkbox"><input type="checkbox" checked={field.required === true} onChange={(event) => {
        const next = fields.map((item, itemIndex) => itemIndex === index ? { ...item, required: event.currentTarget.checked } : item);
        props.setDraft({ ...props.draft, mapping: { fields: next } });
      }} /><span>Required</span></label>
      <button class="ko-button ko-button--small" type="button" disabled={fields.length <= 1} onClick={() => props.setDraft({ ...props.draft, mapping: { fields: fields.filter((_, itemIndex) => itemIndex !== index) } })}>Remove</button>
    </div>)}
    <button class="ko-button ko-button--small" type="button" onClick={() => props.setDraft({ ...props.draft, mapping: { fields: [...fields, { canonical_field: "", source_field: "", fixed_value: null, required: false, transforms: [] }] } })}>Add mapped field</button>
  </section>;
}

const EVENT_TYPES_PATH = "/api/admin/conversions/v1/lookup/event-types";

function VisitorLookupEditor(props: { draft: Item; setDraft: (draft: Item) => void }) {
  const saved = readVisitorLookup(props.draft);
  const [pending, setPending] = useState<VisitorLookup>(() => initialVisitorLookup(props.draft));
  const [eventTypes, setEventTypes] = useState<ReadonlyArray<string>>([]);
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");
  const [note, setNote] = useState("");
  const spec = saved ?? pending;
  const consent = hasVisitorConsent(props.draft);
  const sourceFields = mappingSourceFields(props.draft);
  const loadEventTypes = useCallback(async () => {
    setListState("loading");
    try {
      const types = parseEventTypes(await requestConversionsApi<unknown>("lookup.event-types", EVENT_TYPES_PATH));
      if (types === null) throw new CoreWireError("invalid_response", "The service returned an invalid list.");
      setEventTypes(types);
      setListState("ready");
    } catch {
      setListState("error");
    }
  }, []);
  useEffect(() => { void loadEventTypes(); }, [loadEventTypes]);
  function change(next: VisitorLookup) {
    if (saved === null) {
      setPending(next);
      setNote("");
      return;
    }
    const blocker = visitorLookupBlocker(props.draft, next);
    if (blocker !== null) {
      setNote(blocker);
      return;
    }
    setNote("");
    props.setDraft(applyVisitorLookup(props.draft, next));
  }
  function toggle(on: boolean) {
    if (on) {
      const blocker = visitorLookupBlocker(props.draft, pending);
      if (blocker !== null) {
        setNote(blocker);
        return;
      }
      setNote("");
      props.setDraft(applyVisitorLookup(props.draft, pending));
    } else {
      if (saved !== null) setPending(saved);
      setNote("");
      props.setDraft(applyVisitorLookup(props.draft, null));
    }
  }
  const shownTypes = [...new Set([...eventTypes, ...spec.event_types])];
  return <section class="ko-wizard-card" aria-labelledby="visitor-lookup-heading"><h4 id="visitor-lookup-heading">Find our visitor</h4>
    <p>When a partner reports a conversion, we can find the matching visit on our own site and fill in details that help the ad platform match the person. Only empty values are filled in. Nothing is looked up while this is off.</p>
    <label class="ko-checkbox"><input type="checkbox" checked={consent} onChange={(event) => {
      if (!event.currentTarget.checked && saved !== null) setPending(saved);
      props.setDraft(applyVisitorConsent(props.draft, event.currentTarget.checked));
    }} /><span>{CONSENT_LABEL}{" "}<small>{CONSENT_HELP}</small></span></label>
    <label class="ko-checkbox"><input type="checkbox" checked={saved !== null} onChange={(event) => toggle(event.currentTarget.checked)} /><span>Find our visitor for each conversion</span></label>
    <div class="ko-config-grid">
      <label class="ko-config-field"><span>Column with the visitor key</span><select value={spec.key_source_field} onChange={(event) => change({ ...spec, key_source_field: event.currentTarget.value })}><option value="">Choose a column</option>{sourceFields.map((field) => <option value={field}>{field}</option>)}</select><small>A column from the field mapping above that the partner sends back to us.</small></label>
      <label class="ko-config-field"><span>What the key is</span><select value={spec.key_kind} onChange={(event) => change({ ...spec, key_kind: event.currentTarget.value as VisitorLookup["key_kind"] })}>{VISITOR_KEY_KINDS.map((kind) => <option value={kind.value}>{kind.label}</option>)}</select><small>The kind of ID our site passed to the partner.</small></label>
    </div>
    <h4>Visitor actions to match</h4>
    <p>Only visits where the visitor did one of these actions are matched. Choose up to {MAX_EVENT_TYPES}.</p>
    {listState === "loading" && <div class="ko-loading" role="status" aria-busy="true"><span class="ko-spinner" />Loading visitor actions…</div>}
    {listState === "error" && <p class="ko-inline-error" role="alert">The list of visitor actions is not available right now. <button class="ko-button ko-button--small" type="button" onClick={() => void loadEventTypes()}>Try again</button></p>}
    {listState === "ready" && shownTypes.length === 0 && <p class="ko-disabled-reason">No visitor actions were found yet.</p>}
    <div class="ko-output-options">{shownTypes.map((type) => {
      const checked = spec.event_types.includes(type);
      return <label class="ko-checkbox"><input type="checkbox" checked={checked} disabled={!checked && spec.event_types.length >= MAX_EVENT_TYPES} onChange={(event) => change({
        ...spec,
        event_types: event.currentTarget.checked ? [...spec.event_types, type] : spec.event_types.filter((item) => item !== type),
      })} /><span>{type.replaceAll("_", " ")}</span></label>;
    })}</div>
    <h4>Details to fill in</h4>
    <div class="ko-output-options">{VISITOR_FILLS.map((fill) => {
      const checked = spec.fill.includes(fill.value);
      return <label class="ko-checkbox"><input type="checkbox" checked={checked} onChange={(event) => change({
        ...spec,
        fill: event.currentTarget.checked ? [...spec.fill, fill.value] : spec.fill.filter((item) => item !== fill.value),
      })} /><span>{fill.label}</span></label>;
    })}</div>
    {note !== "" && <p class="ko-disabled-reason" role="status">{note}</p>}
  </section>;
}

function TimeEditor(props: { draft: Item; setDraft: (draft: Item) => void }) {
  const time = props.draft.time as Item;
  const received = usesReceivedTime(props.draft);
  const strict = needsRecommendedTime(props.draft);
  const [field, setField] = useState(() => timeSourceField(props.draft) ?? DEFAULT_TIME_FIELD);
  const zones = timeZoneOptions(time.timezone);
  const fields = [...new Set([field, ...timeFieldOptions(props.draft)])];
  return <section class="ko-wizard-card" aria-labelledby="flow-time-heading"><h4 id="flow-time-heading">{TIME_HEADING}</h4>
    <div class="ko-output-options" role="radiogroup" aria-labelledby="flow-time-heading">
      <label class="ko-checkbox"><input type="radio" name="flow-time-source" checked={received} onChange={() => props.setDraft(applyReceivedTime(props.draft))} /><span>{TIME_RECEIVED_LABEL}</span></label>
      <label class="ko-checkbox"><input type="radio" name="flow-time-source" checked={!received} onChange={() => props.setDraft(applyFieldTime(props.draft, field))} /><span>{TIME_FIELD_LABEL}</span></label>
    </div>
    {!received && <div class="ko-config-grid">
      <label class="ko-config-field"><span>Field with the conversion time</span><select value={timeSourceField(props.draft) ?? field} onChange={(event) => {
        setField(event.currentTarget.value);
        props.setDraft(applyFieldTime(props.draft, event.currentTarget.value));
      }}>{fields.map((name) => <option value={name}>{name}</option>)}</select><small>The name of the field in the partner's postback.</small></label>
    </div>}
    {!received && !strict && <p class="ko-disabled-reason">{TIME_FIELD_NOTE}</p>}
    {strict && <div class="ko-disabled-reason" role="status"><p>{TIME_STRICT_NOTE}</p><button class="ko-button ko-button--small" type="button" onClick={() => props.setDraft(applyRecommendedTime(props.draft, zones))}>{TIME_RECOMMENDED_BUTTON}</button></div>}
    <div class="ko-config-grid">
      <label class="ko-config-field"><span>Time zone</span><select value={String(time.timezone ?? "")} onChange={(event) => props.setDraft(applyTimeZone(props.draft, event.currentTarget.value))}>{zones.map((zone) => <option value={zone}>{zone}</option>)}</select><small>{TIME_ZONE_HELP}</small></label>
    </div>
  </section>;
}

function numberOrNaN(text: string): number {
  return text.trim() === "" ? Number.NaN : Number(text);
}

/** Delivery settings and event filter for one destination, checked against the contract limits. */
function DeliverySettingsEditor(props: { destination: Item; onChange: (destination: Item) => void }) {
  const policy = isRecord(props.destination.delivery_policy) ? props.destination.delivery_policy : {};
  const filter = isRecord(props.destination.event_filter) ? props.destination.event_filter : {};
  const statuses = Array.isArray(filter.qualification_statuses) ? filter.qualification_statuses.map(String) : [];
  const required = Array.isArray(filter.required_fields) ? filter.required_fields.map(String) : [];
  const problems = deliveryProblems(props.destination);
  const [open, setOpen] = useState(problems.length > 0);
  const setPolicy = (patch: Item) => props.onChange({ ...props.destination, delivery_policy: { ...policy, ...patch } });
  const setFilter = (patch: Item) => props.onChange({ ...props.destination, event_filter: { ...filter, ...patch } });
  const numberField = (label: string, key: string, limits: { minimum: number; maximum: number }, help: string) => (
    <label class="ko-config-field"><span>{label}</span><input type="number" inputMode="numeric" min={limits.minimum} max={limits.maximum} step={1}
      value={typeof policy[key] === "number" && Number.isFinite(policy[key]) ? String(policy[key]) : ""}
      onInput={(event) => setPolicy({ [key]: numberOrNaN(event.currentTarget.value) })} /><small>{help}</small></label>
  );
  return <details class="ko-delivery-settings" open={open || problems.length > 0} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>Delivery settings{problems.length > 0 ? ` (${problems.length} to fix)` : ""}</summary>
    <div class="ko-config-grid">
      {numberField("Events per send", "batch_size", DELIVERY_LIMITS.batchSize, "How many events go in one request, 1 to 1000.")}
      {numberField("Tries", "maximum_attempts", DELIVERY_LIMITS.maximumAttempts, "How many times we try to send one event, 1 to 12.")}
      {numberField("Oldest event to send (seconds)", "maximum_age_seconds", DELIVERY_LIMITS.maximumAgeSeconds,
        `Older events are not sent. 60 (1 minute) to 2592000 (30 days).${describeSeconds(policy.maximum_age_seconds) === "" ? "" : ` Now: ${describeSeconds(policy.maximum_age_seconds)}.`}`)}
      <label class="ko-config-field"><span>Retrying</span><select value={String(policy.retry_profile ?? "")} onChange={(event) => setPolicy({ retry_profile: event.currentTarget.value })}>{RETRY_PROFILES.map((option) => <option value={option.value}>{option.label}</option>)}</select><small>What happens after a failed send.</small></label>
      <label class="ko-config-field"><span>When we can't tell if a send worked</span><select value={String(policy.unknown_outcome_policy ?? "")} onChange={(event) => setPolicy({ unknown_outcome_policy: event.currentTarget.value })}>{UNKNOWN_OUTCOME_POLICIES.map((option) => <option value={option.value}>{option.label}</option>)}</select><small>For example when the connection drops before the platform answers.</small></label>
      <label class="ko-config-field"><span>Preventing repeats</span><select value={String(policy.dedupe_mode ?? "")} onChange={(event) => setPolicy({ dedupe_mode: event.currentTarget.value })}>{DEDUPE_MODES.map((option) => <option value={option.value}>{option.label}</option>)}</select><small>How the platform knows an event was already counted.</small></label>
    </div>
    <fieldset class="ko-delivery-filter"><legend>Which events to send</legend>
      <div class="ko-output-options">{EVENT_STATUSES.map((option) => <label class="ko-checkbox"><input type="checkbox" checked={statuses.includes(option.value)} onChange={(event) => setFilter({
        qualification_statuses: event.currentTarget.checked
          ? EVENT_STATUSES.map(({ value }) => value).filter((value) => value === option.value || statuses.includes(value))
          : statuses.filter((value) => value !== option.value),
      })} /><span>{option.label}</span></label>)}</div>
      <label class="ko-config-field"><span>Fields an event must have</span><input value={required.join(", ")} onChange={(event) => setFilter({
        required_fields: event.currentTarget.value.split(",").map((value) => value.trim()).filter(Boolean),
      })} /><small>Separate with commas. Events missing any of these are not sent.</small></label>
    </fieldset>
    {problems.length > 0 && <ul class="ko-inline-error" role="alert">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
  </details>;
}

function FlowWizard(props: { bootstrapActive: boolean; route: Extract<FlowRoute, { kind: "new" | "detail" }> }) {
  const id = props.route.kind === "detail" ? props.route.id : null;
  const [context, setContext] = useState<ConversionsUiContext | null>(null);
  const [connections, setConnections] = useState<ReadonlyArray<Item>>([]);
  const [runs, setRuns] = useState<ReadonlyArray<Item>>([]);
  const [draft, setDraftState] = useState<Item | null>(null);
  const [flowState, setFlowState] = useState<Item | null>(null);
  const [version, setVersion] = useState(1);
  const [rowVersion, setRowVersion] = useState(0);
  const [step, setStep] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [sampleReference, setSampleReference] = useState("");
  const [patchSampleReferences, setPatchSampleReferences] = useState<Record<number, string>>({});
  const [previews, setPreviews] = useState<Record<string, Item>>({});
  const [publishToken, setPublishToken] = useState("");
  const [draftMutable, setDraftMutable] = useState(true);
  const [lifecycleAction, setLifecycleAction] = useState<LifecycleAction | null>(null);
  const [lifecycleReason, setLifecycleReason] = useState("");
  const [rollbackTarget, setRollbackTarget] = useState(1);
  const [serverPreviews, setServerPreviews] = useState<Record<string, Item>>({});
  const [serverReview, setServerReview] = useState<Item | null>(null);
  const [versions, setVersions] = useState<ReadonlyArray<Item> | null>(null);
  const [justPublished, setJustPublished] = useState(false);
  const [previewNote, setPreviewNote] = useState("");
  const draftRef = useRef<Item | null>(null);
  // The draft as the service last saved it: only real changes are saved (FIXES #1).
  const savedRef = useRef<Item | null>(null);
  const failedRef = useRef<Item | null>(null);
  const stepFromAddress = useRef(true);
  const evidenceGeneration = useRef(0);
  const sourceConnections = useMemo(() => connections.filter((item) => item.direction === "source" && item.status !== "archived"), [connections]);
  const destinationConnections = useMemo(() => connections.filter((item) => item.direction === "destination" && item.status !== "archived"), [connections]);
  const destinationAdapterOf = (connectionId: unknown) => String(destinationConnections.find((connection) => connection.connection_id === connectionId)?.adapter_type ?? "");
  const [actionSourceNote, setActionSourceNote] = useState(false);
  const canManage = context?.capabilities.includes("flows.manage") === true;
  const canReviewPublish = context?.capabilities.includes("flows.publish") === true;
  // F23: publishing follows "flows.publish" alone, so every administrator can
  // publish. Ownership operations stay with the accountable owner.
  const canCommitPublish = canReviewPublish;
  const patchInputs = Array.isArray(draft?.patch_inputs) ? draft.patch_inputs as Item[] : [];
  const patchSamplesReady = patchInputs.every((_, index) => UUID.test(patchSampleReferences[index + 1] ?? ""));
  const invalidateEvidence = () => {
    evidenceGeneration.current += 1;
    setPreviews({});
    setPublishToken("");
  };
  const isMetaIn = (list: ReadonlyArray<Item>) => (connectionId: unknown) => list
    .some((connection) => connection.connection_id === connectionId && connection.adapter_type === "meta");
  // A Facebook destination saved earlier as "website" is switched to "other" before it is sent.
  const currentForSave = (): Item => {
    const current = draftRef.current as Item;
    const fixed = fixMetaActionSource(current, isMetaIn(connections));
    if (!fixed.changed) return current;
    draftRef.current = fixed.draft;
    setDraftState(fixed.draft);
    setActionSourceNote(true);
    return fixed.draft;
  };
  const setDraft = (value: Item) => {
    draftRef.current = value;
    setDraftState(value);
    setDirty(id === null || savedRef.current === null || !sameDraft(value, savedRef.current));
  };
  // Leaving the page with unsaved edits asks first (FIXES #2).
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = UNSAVED_LEAVE_WARNING;
      return UNSAVED_LEAVE_WARNING;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const load = useCallback(async () => {
    evidenceGeneration.current += 1;
    setState("loading");
    let migrated = false;
    try {
      const [contextPayload, nextConnections, nextRuns] = await Promise.all([
        requestConversionsApi<unknown>("ui.context", "/api/admin/conversions/ui-context"),
        loadCoreCollection("connections.for-flow", "/api/admin/conversions/v1/connections"),
        loadCoreCollection("runs.for-flow", "/api/admin/conversions/v1/runs"),
      ]);
      const nextContext = unwrapConversionsUiContext(contextPayload);
      setContext(nextContext);
      setConnections(nextConnections);
      setRuns(nextRuns);
      let restored: Record<string, Item> = {};
      let restoredSample = "";
      let restoredPatchSamples: Record<number, string> = {};
      let stored: Record<string, Item> = {};
      let storedReview: Item | null = null;
      if (id === null) {
        const initial = defaultFlowDraft(nextContext, String(nextConnections.find((item) => item.direction === "source")?.connection_id ?? ""));
        draftRef.current = initial;
        savedRef.current = null;
        setDraftState(initial);
        setDraftMutable(true);
      } else {
        const flowPayload = await requestConversionsApi<unknown>(`flow.read:${id}`, `${FLOWS_PATH}/${id}`);
        const flow = unwrapCoreResult(flowPayload);
        if (!isRecord(flow)) throw new CoreWireError("invalid_response", "The service returned an invalid Flow.");
        setFlowState(flow);
        const latestVersion = typeof flow.latest_version === "number" ? flow.latest_version : 1;
        const draftPayload = await requestConversionsApi<unknown>(`flow.draft.read:${id}:${latestVersion}`, `${FLOWS_PATH}/${id}/drafts/${latestVersion}`);
        const result = unwrapCoreResult(draftPayload);
        if (!isRecord(result)) throw new CoreWireError("invalid_response", "The service returned an invalid Flow draft.");
        const mutable = flow.latest_version_status === "draft";
        const loaded = exactDraft(result);
        const fixed = fixMetaActionSource(loaded, isMetaIn(nextConnections));
        migrated = mutable && fixed.changed;
        const body = migrated ? fixed.draft : loaded;
        draftRef.current = body;
        savedRef.current = loaded;
        setDraftState(body);
        setVersion(latestVersion);
        setRowVersion(Number(result.row_version));
        setDraftMutable(flow.latest_version_status === "draft");
        // Previews and the last review are kept on the server (FIXES #3); an older service has no such route.
        const [evidencePayload, nextVersions] = await Promise.all([
          mutable
            ? requestConversionsApi<unknown>(`flow.evidence:${id}:${latestVersion}`, `${FLOWS_PATH}/${id}/drafts/${latestVersion}/evidence`).catch(() => null)
            : Promise.resolve(null),
          loadCoreCollection(`flow.versions:${id}`, `${FLOWS_PATH}/${id}/versions`).catch(() => null),
        ]);
        setVersions(nextVersions);
        const evidence = parseDraftEvidence(evidencePayload);
        if (evidence !== null) {
          for (const kind of PREVIEW_KINDS) {
            const preview = evidence.previews[kind];
            if (preview === null) continue;
            stored[kind] = preview;
            if (usablePreview(preview)) restored[kind] = preview;
          }
          storedReview = evidence.review;
          const source = evidence.previews["source-preview"];
          if (source !== null && typeof source.sample_reference === "string") {
            restoredSample = source.sample_reference;
            if (Array.isArray(source.patch_sample_references)) {
              restoredPatchSamples = Object.fromEntries(source.patch_sample_references
                .filter((item): item is Item => isRecord(item) && typeof item.input_ordinal === "number" && typeof item.sample_reference === "string")
                .map((item) => [Number(item.input_ordinal), String(item.sample_reference)]));
            }
          }
        }
      }
      // A switched Facebook setting makes the draft differ from the saved one: autosave saves it,
      // and that save makes the restored previews out of date.
      if (migrated) { restored = {}; }
      setPreviews(restored);
      setServerPreviews(stored);
      setServerReview(storedReview);
      setSampleReference(restoredSample);
      setPublishToken("");
      setPatchSampleReferences(restoredPatchSamples);
      setPreviewNote("");
      if (stepFromAddress.current) {
        stepFromAddress.current = false;
        const fromAddress = stepFromSearch(window.location.search, STEPS.length);
        if (fromAddress !== null) {
          setStep(fromAddress);
          window.history.replaceState(null, "", window.location.pathname);
        }
      }
      // A switched Facebook setting is saved by autosave.
      setDirty(migrated);
      setActionSourceNote(migrated);
      setState("ready");
      setStatus("");
    } catch (error) {
      setStatus(message(error));
      setState("error");
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  // Saves only real changes (FIXES #1). `to` is the step to open after a successful save or when
  // nothing changed; both "Save and continue" and the step buttons use it (FIXES #2).
  async function persist({ to }: { to?: number } = {}): Promise<boolean> {
    if (draftRef.current === null || saving) return false;
    const changed = id === null || savedRef.current === null || !sameDraft(draftRef.current, savedRef.current);
    if (!changed) {
      setDirty(false);
      if (to !== undefined) setStep(to);
      return true;
    }
    if (!canManage || !draftMutable) return false;
    const current = currentForSave();
    const problems = draftProblems(current);
    if (problems.length > 0) {
      setStatus(`Not saved yet: ${problems[0]}${problems.length > 1 ? ` (and ${problems.length - 1} more on this Flow)` : ""}`);
      return false;
    }
    if (id === null && (String(current.name).trim() === "" || String(current.primary_connection_id) === "")) {
      setStatus("Not saved yet: give the Flow a name and choose its source first.");
      return false;
    }
    setSaving(true);
    setStatus("Saving draft…");
    try {
      const payload = await requestConversionsApi<unknown>(
        id === null ? `flow.create:${String(current.name)}` : `flow.autosave:${id}:${version}`,
        id === null ? FLOWS_PATH : `${FLOWS_PATH}/${id}/drafts/${version}`,
        { method: id === null ? "POST" : "PATCH", body: id === null ? draftBodyForSave(current) : { row_version: rowVersion, ...draftBodyForSave(current) } },
      );
      const result = unwrapCoreResult(payload);
      if (!isRecord(result) || typeof result.flow_id !== "string") throw new CoreWireError("invalid_response", "The service returned an invalid Flow save.");
      failedRef.current = null;
      if (id === null) {
        setDirty(false);
        setStatus("Draft saved.");
        // The first save opens the saved Flow on the next step, not back on step 1 (FIXES #9).
        const next = (to ?? step) + 1;
        window.location.assign(`/admin/conversions/flows/${result.flow_id}?step=${next}`);
        return true;
      }
      if (typeof result.row_version === "number") setRowVersion(result.row_version);
      const before = savedRef.current;
      savedRef.current = current;
      // Every save makes earlier previews out of date: clear them and say so.
      const hadPreviews = Object.keys(previews).length > 0 || publishToken !== "";
      invalidateEvidence();
      setServerPreviews((value) => Object.fromEntries(Object.entries(value).map(([kind, preview]) => [kind, { ...preview, current: false }])));
      setServerReview(null);
      if (!sameDraft(before?.patch_inputs, current.patch_inputs)) setPatchSampleReferences({});
      setPreviewNote(hadPreviews ? PREVIEWS_CLEARED_NOTE : "");
      const savedCurrentDraft = draftRef.current === current;
      if (savedCurrentDraft) {
        setDirty(false);
        setStatus("Draft saved.");
        if (to !== undefined) setStep(to);
      } else {
        setDirty(true);
        setStatus("Earlier edits saved; saving your latest changes…");
      }
      return true;
    } catch (error) {
      failedRef.current = current;
      setStatus(`Not saved: ${message(error)}`);
      return false;
    } finally {
      setSaving(false);
    }
  }
  useEffect(() => {
    if (id === null || !dirty || saving || !canManage || !draftMutable) return;
    // A save the service refused is not retried until the draft changes again.
    if (failedRef.current !== null && failedRef.current === draftRef.current) return;
    const timer = window.setTimeout(() => { void persist(); }, 1_000);
    return () => window.clearTimeout(timer);
  }, [canManage, dirty, draftMutable, id, saving, rowVersion, version, draft]);

  /** Moves to another step; real changes are saved first, and unsaved ones are never dropped silently. */
  async function goToStep(target: number) {
    if (target < 0 || target >= STEPS.length || target === step && !dirty) return;
    if (!dirty || !draftMutable || !canManage || saving) {
      setStep(target);
      return;
    }
    if (id === null && (String(draftRef.current?.name ?? "").trim() === "" || String(draftRef.current?.primary_connection_id ?? "") === "")) {
      // Nothing can be saved before the Flow has a name and a source; edits stay on this page.
      setStep(target);
      return;
    }
    const saved = await persist({ to: target });
    if (!saved && window.confirm(`${UNSAVED_LEAVE_WARNING} Go to "${STEPS[target]}" anyway? Your changes stay on this page until they are saved.`)) {
      setStep(target);
    }
  }

  async function createNextDraft() {
    if (id === null || draftRef.current === null || saving || !canManage || draftMutable) return;
    const current = currentForSave();
    setSaving(true);
    setStatus("Creating a new immutable draft version…");
    try {
      const payload = await requestConversionsApi<unknown>(
        `flow.draft.create:${id}:${version + 1}`,
        `${FLOWS_PATH}/${id}/drafts`,
        { method: "POST", body: draftBodyForSave(current) },
      );
      const result = unwrapCoreResult(payload);
      if (!isRecord(result) || typeof result.version !== "number"
          || typeof result.row_version !== "number") {
        throw new CoreWireError("invalid_response", "The service returned an invalid Flow draft.");
      }
      setVersion(result.version);
      setRowVersion(result.row_version);
      setDraftMutable(true);
      savedRef.current = current;
      setServerPreviews({});
      setServerReview(null);
      setJustPublished(false);
      setDirty(false);
      setPatchSampleReferences({});
      invalidateEvidence();
      setStatus(`Draft version ${result.version} created.`);
    } catch (error) {
      setStatus(message(error));
    } finally {
      setSaving(false);
    }
  }

  async function preview(kind: PreviewKind): Promise<boolean> {
    if (id === null || !UUID.test(sampleReference) || !patchSamplesReady
        || dirty || !canManage || !draftMutable) return false;
    const generation = evidenceGeneration.current;
    setSaving(true);
    try {
      const payload = await requestConversionsApi<unknown>(`flow.${kind}:${id}:${version}`, `${FLOWS_PATH}/${id}/drafts/${version}/${kind}`, {
        method: "POST",
        body: {
          draft_row_version: rowVersion,
          sample_reference: sampleReference,
          patch_sample_references: patchInputs.map((_, index) => ({
            input_ordinal: index + 1,
            sample_reference: patchSampleReferences[index + 1],
          })),
          requested_sample_count: 25,
        },
      });
      if (generation !== evidenceGeneration.current) return false;
      const result = unwrapCoreResult(payload);
      if (!isRecord(result) || typeof result.preview_hash !== "string"
          || result.evaluation_status !== "evaluated"
          || result.production_effects !== false) {
        throw new CoreWireError("invalid_response", "The service returned an invalid preview.");
      }
      setPreviews((current) => {
        const { "publish-preview": ignoredReview, ...rest } = current;
        void ignoredReview;
        return { ...rest, [kind]: result };
      });
      setPublishToken("");
      setPreviewNote("");
      setStatus(`${kind.replace("-", " ")} evaluated the archived sample with no production effects.`);
      return true;
    } catch (error) {
      if (generation === evidenceGeneration.current) setStatus(message(error));
      return false;
    } finally {
      setSaving(false);
    }
  }
  /** Runs the three previews again with the saved sample, in order, stopping at the first failure. */
  async function runAllPreviews() {
    for (const kind of PREVIEW_KINDS) {
      // eslint-disable-next-line no-await-in-loop
      if (!await preview(kind)) return;
    }
  }
  async function reviewPublish() {
    if (id === null || dirty || !canReviewPublish || !draftMutable) return;
    const generation = evidenceGeneration.current;
    setSaving(true);
    try {
      const payload = await requestConversionsApi<unknown>(`flow.publish-preview:${id}:${version}`, `${FLOWS_PATH}/${id}/drafts/${version}/publish-preview`, {
        method: "POST",
        body: {
          draft_row_version: rowVersion,
          source_preview_hash: String(previews["source-preview"]?.preview_hash ?? ""),
          rule_preview_hash: String(previews["rule-preview"]?.preview_hash ?? ""),
          destination_preview_hash: String(previews["destination-preview"]?.preview_hash ?? ""),
        },
      });
      if (generation !== evidenceGeneration.current) return;
      const result = unwrapCoreResult(payload);
      if (!isRecord(result) || !["ready", "blocked"].includes(String(result.decision))
          || (result.decision === "ready" && typeof result.preview_token !== "string")
          || (result.decision === "blocked" && result.preview_token !== null)
          || result.production_effects !== false) {
        throw new CoreWireError("invalid_response", "The service returned an invalid publish review.");
      }
      setPreviews((current) => ({ ...current, "publish-preview": result }));
      setPublishToken(result.decision === "ready" ? String(result.preview_token) : "");
      setStatus(result.decision === "ready"
        ? "Ownership and publish review is current for this exact draft."
        : "Publish review found blockers. Resolve them and run all previews again.");
    } catch (error) {
      if (generation === evidenceGeneration.current) setStatus(message(error));
    } finally {
      setSaving(false);
    }
  }
  async function publish() {
    if (id === null || publishToken === "" || !canCommitPublish || !draftMutable) return;
    setSaving(true);
    try {
      await requestConversionsApi(`flow.publish:${id}:${version}`, `${FLOWS_PATH}/${id}/drafts/${version}/publish`, {
        method: "POST", body: { preview_token: publishToken, reason: "operator_publish" },
      });
      await load();
      setJustPublished(true);
      setStatus("Published. The Flow is paused, so nothing is sent yet: press Resume to start.");
    } catch (error) {
      setStatus(message(error));
    } finally {
      setSaving(false);
    }
  }

  async function applyLifecycleAction() {
    if (id === null || lifecycleAction === null || saving || !SAFE_REASON.test(lifecycleReason)) return;
    const action = lifecycleAction;
    if (action === "run" ? !canManage : !canReviewPublish) return;
    if (action === "rollback" && (!Number.isSafeInteger(rollbackTarget) || rollbackTarget < 1)) return;
    setSaving(true);
    setStatus(LIFECYCLE_WORDS[action].working);
    try {
      const body = action === "rollback"
        ? { row_version: rowVersion, target_version: rollbackTarget, reason: lifecycleReason }
        : action === "run"
          ? { reason: lifecycleReason }
          : { row_version: rowVersion, reason: lifecycleReason };
      const payload = await requestConversionsApi<unknown>(
        `flow.${action}:${id}:${rowVersion}`,
        `${FLOWS_PATH}/${id}/${action}`,
        { method: "POST", body },
      );
      const result = unwrapCoreResult(payload);
      const expected = action === "archive" ? ["archived"] : action === "run" ? ["queued", "running"] : ["active", "paused"];
      if (!isRecord(result) || !expected.includes(String(result.status))
          || (action !== "run" && typeof result.row_version !== "number")) {
        throw new CoreWireError("invalid_response", "The service returned an invalid Flow result.");
      }
      setLifecycleAction(null);
      setLifecycleReason("");
      if (action === "archive") {
        window.location.assign("/admin/conversions/flows");
        return;
      }
      setJustPublished(false);
      await load();
      setStatus(LIFECYCLE_WORDS[action].done);
    } catch (error) {
      setStatus(message(error));
    } finally {
      setSaving(false);
    }
  }
  function openLifecycle(action: LifecycleAction, target?: number) {
    if (target !== undefined) setRollbackTarget(target);
    setLifecycleReason(LIFECYCLE_WORDS[action].reason);
    setLifecycleAction(action);
  }

  const primaryConnection = connections.find((item) => item.connection_id === draft?.primary_connection_id);
  const pulledSource = isPulledSource(primaryConnection);
  const lastRun = id === null ? null : latestFlowRun(runs, id);
  const nextRun = nextRunAt(flowState, primaryConnection);

  function renderStep() {
    if (draft === null || context === null) return null;
    const primary = draft.primary_config as Item;
    const precedence = primary.precedence as Item;
    const normalization = draft.normalization as { fields: Item[] };
    const currency = draft.currency as Item;
    const internal = draft.internal_outputs as Item;
    if (step === 0) return <section class="ko-wizard-card"><h4>What business conversion does this Flow represent?</h4><div class="ko-config-grid">
      <label class="ko-config-field"><span>Name</span><input required value={String(draft.name)} onInput={(event) => setDraft({ ...draft, name: event.currentTarget.value })} /><small>Operator-facing Flow name.</small></label>
      <label class="ko-config-field"><span>Description</span><textarea rows={3} value={String(draft.description ?? "")} onInput={(event) => setDraft({ ...draft, description: event.currentTarget.value })} /><small>Purpose and owner notes.</small></label>
      <label class="ko-config-field"><span>Product scope</span><select value={String(draft.product_scope)} onChange={(event) => setDraft({ ...draft, product_scope: event.currentTarget.value })}><option value="both">Listicles and LeadGen</option><option value="listicles">Listicles</option><option value="leadgen">LeadGen</option></select><small>Which product facts this Flow may create.</small></label>
      <label class="ko-config-field"><span>Activity label</span><input value={String(draft.activity_label)} onInput={(event) => setDraft({ ...draft, activity_label: event.currentTarget.value })} /><small>Versioned label shown in reporting.</small></label>
      <label class="ko-config-field"><span>Vertical label</span><input value={String(draft.vertical_label)} onInput={(event) => setDraft({ ...draft, vertical_label: event.currentTarget.value })} /><small>Versioned label shown in reporting.</small></label>
      <label class="ko-config-field"><span>Offer scope</span><select value={String((draft.offer_scope as Item).type)} onChange={(event) => setDraft({ ...draft, offer_scope: { type: event.currentTarget.value, value: event.currentTarget.value === "all" ? "all" : "" } })}><option value="all">All offers</option><option value="offer">One namespaced offer</option><option value="offer_group">One offer group</option></select><small>Publishing later claims this scope for each selected output.</small></label>
      {(draft.offer_scope as Item).type !== "all" && <label class="ko-config-field"><span>Offer or group reference</span><input value={String((draft.offer_scope as Item).value)} onInput={(event) => setDraft({ ...draft, offer_scope: { ...(draft.offer_scope as Item), value: event.currentTarget.value } })} /><small>Use the current CMS namespaced stable reference.</small></label>}
    </div></section>;
    if (step === 1) return <section class="ko-wizard-card"><h4>Choose the primary source</h4><p>The primary source owns initial event state. Patch sources cannot create or erase unowned identity.</p><div class="ko-config-grid">
      <label class="ko-config-field"><span>Source Connection</span><select value={String(draft.primary_connection_id)} onChange={(event) => setDraft({ ...draft, primary_connection_id: event.currentTarget.value })}><option value="">Select a source</option>{sourceConnections.map((connection) => <option value={String(connection.connection_id)}>{text(connection, "name")} · {text(connection, "adapter_type")}</option>)}</select><small>Only non-archived source Connections are shown.</small></label>
      <label class="ko-config-field"><span>Business version column</span><input value={String(precedence.business_version_field ?? "")} onInput={(event) => setDraft({ ...draft, primary_config: { ...primary, precedence: { ...precedence, business_version_field: event.currentTarget.value || null, business_version_kind: event.currentTarget.value ? "integer" : "none" } } })} /><small>Optional reliable source version used before received time.</small></label>
      <label class="ko-config-field"><span>Business version type</span><select value={String(precedence.business_version_kind)} onChange={(event) => setDraft({ ...draft, primary_config: { ...primary, precedence: { ...precedence, business_version_kind: event.currentTarget.value, business_version_field: event.currentTarget.value === "none" ? null : precedence.business_version_field || "version" } } })}><option value="none">None</option><option value="integer">Integer</option><option value="timestamp">Timestamp</option></select><small>Defines deterministic source precedence.</small></label>
      <label class="ko-config-field"><span>Input priority</span><input type="number" min={0} max={10_000} value={String(precedence.input_priority)} onInput={(event) => setDraft({ ...draft, primary_config: { ...primary, precedence: { ...precedence, input_priority: Number(event.currentTarget.value) } } })} /><small>Used only after explicit ownership and business version.</small></label>
    </div>{sourceConnections.length === 0 && <p class="ko-inline-error">Create and safely test a source Connection first.</p>}</section>;
    if (step === 2) {
      const eligibleRuns = runs.filter((run) => run.preview_sample_ready === true
        && (run.connection_id === draft.primary_connection_id || run.flow_id === id));
      return <section class="ko-wizard-card"><h4>Select archived real data</h4><p>Preview reads only the exact immutable archived sample, verifies its manifest and parser context, and evaluates this saved draft without creating events, reports, dashboard rows, deliveries, or external requests.</p>
        <label class="ko-config-field"><span>Archived sample</span><select value={sampleReference} onChange={(event) => {
          setSampleReference(event.currentTarget.value);
          invalidateEvidence();
          setStatus("Archived sample changed. Run every preview again.");
        }}><option value="">Select a recent source run</option>{UUID.test(sampleReference) && !eligibleRuns.some((run) => run.run_id === sampleReference) && <option value={sampleReference}>Sample used by the last preview</option>}{eligibleRuns.map((run) => <option value={String(run.run_id)}>{text(run, "started_at")} · {text(run, "status")}</option>)}</select><small>A recent run is the bounded source-sample reference; changing it invalidates every prior preview and publish review.</small></label>
        {patchInputs.map((patch, index) => {
          const patchRuns = runs.filter((run) => run.preview_sample_ready === true
            && run.connection_id === patch.connection_id);
          return <label class="ko-config-field"><span>Patch input {index + 1} archived sample</span><select value={patchSampleReferences[index + 1] ?? ""} onChange={(event) => {
            const value = event.currentTarget.value;
            setPatchSampleReferences((current) => ({ ...current, [index + 1]: value }));
            invalidateEvidence();
            setStatus("Patch sample changed. Run every preview again.");
          }}><option value="">Select a recent patch-source run</option>{patchRuns.map((run) => <option value={String(run.run_id)}>{text(run, "started_at")} · {text(run, "status")}</option>)}</select><small>This immutable sample is evaluated in patch-input order after the primary sample.</small></label>;
        })}
        <button class="ko-button" type="button" disabled={id === null || dirty || !UUID.test(sampleReference) || !patchSamplesReady || saving} onClick={() => void preview("source-preview")}>Preview source</button>
        {id === null && <p class="ko-disabled-reason">Save the initial draft before previewing.</p>}{dirty && <p class="ko-disabled-reason">Wait for autosave or click Save draft before previewing.</p>}{eligibleRuns.length === 0 && <p class="ko-disabled-reason">No archived source run is available for this Connection yet.</p>}
        {previews["source-preview"] && <PreviewResult value={previews["source-preview"]} />}
      </section>;
    }
    if (step === 3) return <section class="ko-wizard-card"><h4>Define stable event identity</h4><p>These ordered canonical fields identify one logical conversion across snapshots, patches, and credential replacement. Changing them after publication creates a new identity namespace and requires migration review.</p><div class="ko-config-grid">
      <label class="ko-config-field"><span>Identity namespace</span><input value={String(draft.identity_namespace)} onInput={(event) => setDraft({ ...draft, identity_namespace: event.currentTarget.value })} /><small>Stable namespace for this logical source contract.</small></label>
      <StringListEditor label="Ordered identity fields" help="One to eight canonical fields; order is significant." values={draft.identity_fields as string[]} onChange={(values) => setDraft({ ...draft, identity_fields: values })} />
    </div><h4>Source normalization</h4>{normalization.fields.map((field, index) => <div class="ko-field-pair"><label>Source column<input value={String(field.source_field)} onInput={(event) => setDraft({ ...draft, normalization: { fields: normalization.fields.map((item, itemIndex) => itemIndex === index ? { ...item, source_field: event.currentTarget.value } : item) } })} /></label><TransformListEditor label="Steps" transforms={Array.isArray(field.transforms) ? field.transforms : []} onChange={(transforms) => setDraft({ ...draft, normalization: { fields: normalization.fields.map((item, itemIndex) => itemIndex === index ? { ...item, transforms } : item) } })} /></div>)}
      <button class="ko-button ko-button--small" type="button" onClick={() => setDraft({ ...draft, normalization: { fields: [...normalization.fields, { source_field: "", transforms: [] }] } })}>Add normalized source field</button>
    </section>;
    if (step === 4) return <QualificationEditor draft={draft} setDraft={setDraft} />;
    if (step === 5) return <><MappingEditor draft={draft} setDraft={setDraft} /><VisitorLookupEditor draft={draft} setDraft={(next) => setDraft(keepClickIdFills(draft, next))} /><VisitorClickIdsEditor draft={draft} setDraft={setDraft} /><TimeEditor draft={draft} setDraft={setDraft} /><section class="ko-wizard-card"><h4>Currency</h4><div class="ko-config-grid">
      <label class="ko-config-field"><span>Reporting currency</span><output>{String(currency.reporting_currency)}</output><small>Inherited from permanent workspace authority.</small></label>
      <label class="ko-config-field"><span>Source currency column</span><input value={String(currency.source_currency_field ?? "")} onInput={(event) => setDraft({ ...draft, currency: { ...currency, source_currency_field: event.currentTarget.value || null, fixed_source_currency: event.currentTarget.value ? null : context.reportingCurrency } })} /><small>Leave blank to use the fixed workspace currency.</small></label>
      <label class="ko-config-field"><span>Conversion policy</span><select value={String(currency.conversion_policy)} onChange={(event) => setDraft({ ...draft, currency: { ...currency, conversion_policy: event.currentTarget.value } })}><option value="same_currency_only">Reject different currency</option><option value="daily_reporting_date_rate">Convert using reporting-date rate</option></select><small>Money never silently becomes zero. Foreign-currency rows block publish until the required reporting-date rates are available.</small></label>
    </div></section></>;
    if (step === 6) {
      const patches = draft.patch_inputs as Item[];
      return <section class="ko-wizard-card"><h4>Optional patch inputs</h4><p>Each patch declares one exact match key, its own stable row identity, fields it owns, explicit-null permission, and deterministic precedence.</p>{patches.map((patch, index) => {
        const adapterConfig = patch.adapter_config as Item;
        const patchPrecedence = adapterConfig.precedence as Item;
        const matching = patch.matching_key as Item;
        const sourceIdentity = patch.source_identity as Item;
        return <fieldset class="ko-rule-card"><legend>Patch input {index + 1}</legend>
          <label>Source Connection<select value={String(patch.connection_id)} onChange={(event) => setDraft({ ...draft, patch_inputs: patches.map((item, itemIndex) => itemIndex === index ? { ...item, connection_id: event.currentTarget.value } : item) })}>{sourceConnections.map((connection) => <option value={String(connection.connection_id)}>{text(connection, "name")}</option>)}</select></label>
          <label>Operation<select value={String(patch.operation)} onChange={(event) => setDraft({ ...draft, patch_inputs: patches.map((item, itemIndex) => itemIndex === index ? { ...item, operation: event.currentTarget.value } : item) })}><option value="patch">Patch existing event only</option><option value="upsert" disabled>Upsert unavailable until semantic proof is composed</option></select><small>Existing upsert drafts remain visible but cannot pass publish review.</small></label>
          <label>Match-key name<input value={String(matching.name)} onInput={(event) => setDraft({ ...draft, patch_inputs: patches.map((item, itemIndex) => itemIndex === index ? { ...item, matching_key: { ...matching, name: event.currentTarget.value } } : item) })} /></label>
          <label>Patch source match column<input value={String(matching.source_field)} onInput={(event) => setDraft({ ...draft, patch_inputs: patches.map((item, itemIndex) => itemIndex === index ? { ...item, matching_key: { ...matching, source_field: event.currentTarget.value } } : item) })} /></label>
          <label>Canonical match field<input value={String(matching.canonical_field)} onInput={(event) => setDraft({ ...draft, patch_inputs: patches.map((item, itemIndex) => itemIndex === index ? { ...item, matching_key: { ...matching, canonical_field: event.currentTarget.value } } : item) })} /></label>
          <TransformListEditor label="Steps for the match key" transforms={Array.isArray(matching.transforms) ? matching.transforms : []} onChange={(transforms) => setDraft({ ...draft, patch_inputs: patches.map((item, itemIndex) => itemIndex === index ? { ...item, matching_key: { ...matching, transforms } } : item) })} />
          <StringListEditor label="Stable patch-row ID fields" help="Identifies one patch source row." values={sourceIdentity.stable_row_id_fields as string[]} onChange={(values) => setDraft({ ...draft, patch_inputs: patches.map((item, itemIndex) => itemIndex === index ? { ...item, source_identity: { stable_row_id_fields: values } } : item) })} />
          <StringListEditor label="Owned canonical fields" help="Patch cannot change identity, source record ID, or occurred-at." values={patch.owned_fields as string[]} onChange={(values) => setDraft({ ...draft, patch_inputs: patches.map((item, itemIndex) => itemIndex === index ? { ...item, owned_fields: values } : item) })} />
          <StringListEditor label="Explicit-null fields" help="Must be a subset of owned fields." values={patch.explicit_null_fields as string[]} onChange={(values) => setDraft({ ...draft, patch_inputs: patches.map((item, itemIndex) => itemIndex === index ? { ...item, explicit_null_fields: values } : item) })} />
          <label>Business version column<input value={String(patchPrecedence.business_version_field ?? "")} onInput={(event) => setDraft({ ...draft, patch_inputs: patches.map((item, itemIndex) => itemIndex === index ? { ...item, adapter_config: { ...adapterConfig, precedence: { ...patchPrecedence, business_version_field: event.currentTarget.value || null, business_version_kind: event.currentTarget.value ? "integer" : "none" } } } : item) })} /></label>
          <button class="ko-button ko-button--small" type="button" onClick={() => setDraft({ ...draft, patch_inputs: patches.filter((_, itemIndex) => itemIndex !== index) })}>Remove patch input</button>
        </fieldset>;
      })}<button class="ko-button ko-button--small" type="button" disabled={patches.length >= 3 || sourceConnections.length === 0} onClick={() => setDraft({ ...draft, patch_inputs: [...patches, {
        connection_id: String(sourceConnections[0]?.connection_id ?? ""),
        adapter_config: { input_ordinal: patches.length + 1, precedence: { business_version_field: null, business_version_kind: "none", input_priority: 90 - patches.length }, mapping: { fields: [{ canonical_field: "payout_amount", source_field: "payout", fixed_value: null, required: false, transforms: [{ op: "decimal" }] }] } },
        matching_key: { name: "click_id", source_field: "click_id", canonical_field: "click_id", transforms: [{ op: "trim" }] },
        source_identity: { stable_row_id_fields: ["id"] },
        owned_fields: ["payout_amount"], operation: "patch", explicit_null_fields: [],
      }] })}>Add patch input</button></section>;
    }
    if (step === 7) {
      const destinations = draft.destinations as Item[];
      const valueOptions = destinationValueOptions(draft);
      const isMetaConnection = (connectionId: unknown) => destinationConnections
        .some((connection) => connection.connection_id === connectionId && connection.adapter_type === "meta");
      return <section class="ko-wizard-card"><h4>Internal outputs</h4><div class="ko-output-options">
        <label class="ko-checkbox"><input type="checkbox" checked disabled /><span>Canonical storage (required)</span></label>
        <label class="ko-checkbox"><input type="checkbox" checked={internal.reporting === true} onChange={(event) => setDraft({ ...draft, internal_outputs: { ...internal, reporting: event.currentTarget.checked } })} /><span>Reporting</span></label>
        <label class="ko-checkbox"><input type="checkbox" checked={internal.dashboard === true} onChange={(event) => setDraft({ ...draft, internal_outputs: { ...internal, dashboard: event.currentTarget.checked, dashboard_revenue: event.currentTarget.checked ? internal.dashboard_revenue : false } })} /><span>Dashboard conversion overlay</span></label>
        <label class="ko-checkbox"><input type="checkbox" checked={internal.dashboard_revenue === true} disabled={internal.dashboard !== true} onChange={(event) => setDraft({ ...draft, internal_outputs: { ...internal, dashboard_revenue: event.currentTarget.checked } })} /><span>Dashboard revenue overlay</span></label>
      </div><h4>External destinations</h4><p>Each selected destination starts disabled. Preview shows the redacted payload, native identity, age-window decision, fan-out, and retry dedupe safety before publish.</p><DoubleCountWarning draft={draft} />
      {destinations.map((destination, index) => {
        const destinationMapping = destination.mapping as Item;
        const isMeta = isMetaConnection(destination.connection_id);
        const valueSelected = destinationValueSelected(draft, destinationMapping);
        const purchase = needsPurchaseValue(destinationMapping, isMeta);
        return <fieldset class="ko-rule-card"><legend>Destination {index + 1}</legend>
        <label>Destination Connection<select value={String(destination.connection_id)} onChange={(event) => {
          const connectionId = event.currentTarget.value;
          setDraft({ ...draft, destinations: destinations.map((item, itemIndex) => itemIndex === index ? { ...item, connection_id: connectionId, mapping: applyDestinationKind(item.mapping as Item, isMetaConnection(connectionId)) } : item) });
        }}>{destinationConnections.map((connection) => <option value={String(connection.connection_id)}>{text(connection, "name")} · {text(connection, "adapter_type")}</option>)}</select></label>
        <label>Value to send<select value={valueSelected} onChange={(event) => setDraft(applyDestinationValueChoice(draft, index, event.currentTarget.value))}>{valueSelected === PICK_AGAIN_VALUE && <option value={PICK_AGAIN_VALUE} disabled>{PICK_AGAIN_LABEL}</option>}{valueOptions.map((field) => <option value={field}>{destinationValueLabel(draft, field)}</option>)}<option value="" disabled={purchase}>{NO_VALUE_LABEL}</option></select>{purchase && <small class="ko-disabled-reason">{PURCHASE_VALUE_HELP}</small>}<small>{VALUE_AMOUNT_NOTE}</small><small>The currency comes from the currency setting in the Map fields step.</small></label>
        <DestinationClickIdPicker draft={draft} adapterType={String(destinationConnections.find((connection) => connection.connection_id === destination.connection_id)?.adapter_type ?? "")} mapping={destinationMapping} setMapping={(mapping) => setDraft({ ...draft, destinations: destinations.map((item, itemIndex) => itemIndex === index ? { ...item, mapping } : item) })} />
        {isMeta && <p class="ko-disabled-reason">Where the conversion happened is set on the Facebook connection (Connections → this connection → Sending to the ad platform). This Flow uses that setting.</p>}
        <label class="ko-checkbox"><input type="checkbox" checked={destination.enabled === true} onChange={(event) => setDraft({ ...draft, destinations: destinations.map((item, itemIndex) => itemIndex === index ? { ...item, enabled: event.currentTarget.checked } : item) })} /><span>Eligible after publish and control activation</span></label>
        {isMeta
          ? <MetaEventPicker id={`meta-event-name-${index}`} value={String((destination.mapping as Item).event_name ?? "")} onChange={(value) => setDraft({ ...draft, destinations: destinations.map((item, itemIndex) => itemIndex === index ? { ...item, mapping: { ...(item.mapping as Item), event_name: value } } : item) })} />
          : <label>Provider event name<input value={String((destination.mapping as Item).event_name)} onInput={(event) => setDraft({ ...draft, destinations: destinations.map((item, itemIndex) => itemIndex === index ? { ...item, mapping: { ...(item.mapping as Item), event_name: event.currentTarget.value } } : item) })} /></label>}
        <DeliverySettingsEditor destination={destination} onChange={(next) => setDraft({ ...draft, destinations: destinations.map((item, itemIndex) => itemIndex === index ? next : item) })} />
        <button class="ko-button ko-button--small" type="button" onClick={() => setDraft({ ...draft, destinations: destinations.filter((_, itemIndex) => itemIndex !== index) })}>Remove destination</button>
      </fieldset>;
      })}
      <button class="ko-button ko-button--small" type="button" disabled={destinationConnections.length === 0 || destinations.length >= 6} onClick={() => {
        const connectionId = String(destinationConnections[0]?.connection_id ?? "");
        setDraft({ ...draft, destinations: [...destinations, defaultDestination(connectionId, isMetaConnection(connectionId))] });
      }}>Add destination</button>{destinationConnections.length === 0 && <p class="ko-disabled-reason">Create and test a destination Connection first.</p>}</section>;
    }
    if (step === 8) return <section class="ko-wizard-card"><h4>Side-effect-free rule and destination proof</h4><p>These previews evaluate the same archived sample through the rule engine and pure destination engine. They expose identity, arithmetic, suppression, fan-out, age, and dedupe readiness while preparing no dispatch and making no external request.</p>
      <div class="ko-button-row"><button class="ko-button" type="button" disabled={id === null || dirty || !UUID.test(sampleReference) || !patchSamplesReady || saving} onClick={() => void preview("rule-preview")}>Preview rules</button><button class="ko-button" type="button" disabled={id === null || dirty || !UUID.test(sampleReference) || !patchSamplesReady || saving} onClick={() => void preview("destination-preview")}>Preview destinations</button></div>
      {(!UUID.test(sampleReference) || !patchSamplesReady) && <p class="ko-disabled-reason">Return to Preview real data and select every required archived sample.</p>}
      {previews["rule-preview"] && <PreviewResult value={previews["rule-preview"]} />}{previews["destination-preview"] && <PreviewResult value={previews["destination-preview"]} />}
    </section>;
    const review = previews["publish-preview"];
    const checklist = publishChecklist(Object.fromEntries(PREVIEW_KINDS.map((kind) => [kind, previews[kind] ?? serverPreviews[kind]])));
    const allPreviews = checklist.every((item) => item.state === "done");
    const canRunPreviews = id !== null && !dirty && UUID.test(sampleReference) && patchSamplesReady && !saving && canManage && draftMutable;
    const storedReview = review === undefined && serverReview !== null && serverReview.current === true && serverReview.expired !== true ? serverReview : null;
    return <section class="ko-wizard-card"><h4>Ownership review and publish</h4><DoubleCountWarning draft={draft} /><MissingClickIdNotice draft={draft} adapterOf={destinationAdapterOf} />
      {justPublished && flowState?.status === "paused" && <div class="ko-published-paused" role="status"><p><strong>Published. It is paused:</strong> nothing is sent until you press Resume.</p><button class="ko-button ko-button--primary" type="button" disabled={saving || !canReviewPublish || props.bootstrapActive} onClick={() => openLifecycle("resume")}>Resume</button></div>}
      {draftMutable && <>
      <p>Before publishing, run the three previews on the same sample, then run Review publish. Previews are kept for this draft, so anyone can pick up where you left off; each one lasts 15 minutes.</p>
      <ol class="ko-publish-checklist" aria-label="Before you publish">
        {checklist.map((item) => <li key={item.kind} data-state={item.state}>
          <span class="ko-check-mark" aria-hidden="true">{item.state === "done" ? "✓" : "○"}</span>
          <span><strong>{item.label}</strong>{" "}<span class="ko-check-detail">{item.state === "done" ? "Done" : item.detail}</span></span>
          {item.state !== "done" && <button class="ko-button ko-button--small" type="button" disabled={!canRunPreviews} onClick={() => void preview(item.kind)}>{item.state === "missing" ? "Run" : "Run again"}</button>}
        </li>)}
        <li data-state={publishToken !== "" ? "done" : "missing"}><span class="ko-check-mark" aria-hidden="true">{publishToken !== "" ? "✓" : "○"}</span><span><strong>Review publish</strong>{" "}<span class="ko-check-detail">{publishToken !== "" ? "Ready to publish" : "Run it after the previews pass."}</span></span></li>
      </ol>
      {!allPreviews && <div class="ko-button-row"><button class="ko-button" type="button" disabled={!canRunPreviews} onClick={() => void runAllPreviews()}>Run all previews</button></div>}
      {!allPreviews && !UUID.test(sampleReference) && <p class="ko-disabled-reason">No sample is chosen yet. <button class="ko-button ko-button--small" type="button" onClick={() => void goToStep(2)}>Choose a sample</button></p>}
      {dirty && <p class="ko-disabled-reason">Save your changes before running previews.</p>}
      {!canManage && <p class="ko-disabled-reason">Running previews needs the flows.manage capability.</p>}
      {previewNote !== "" && <p class="ko-disabled-reason" role="status">{previewNote}</p>}
      <button class="ko-button" type="button" disabled={!allPreviews || dirty || saving || id === null || !canReviewPublish || !draftMutable} onClick={() => void reviewPublish()}>Review publish</button>
      {!canReviewPublish && <p class="ko-disabled-reason">You do not have the flows.publish capability required for publish review.</p>}
      {storedReview !== null && <div class="ko-disabled-reason" role="status"><p>A review was run at {text(storedReview, "created_at")}{storedReview.created_by_me === true ? " by you" : ""}: {storedReview.decision === "ready" ? "ready to publish" : "blocked"}. {storedReview.decision === "ready" ? "Press Review publish again to get a fresh approval in this page." : ""}</p>
        {Array.isArray(storedReview.blockers) && storedReview.blockers.length > 0 && <ul>{storedReview.blockers.map((code) => <li key={String(code)}>{publishReviewSentence(String(code), "blocker", storedReview)}</li>)}</ul>}</div>}
      {review && <><dl class="ko-test-result"><dt>Decision</dt><dd>{text(review, "decision")}</dd><dt>Ownership scopes</dt><dd>{text(review, "ownership_scope_count")}</dd><dt>Ownership conflicts</dt><dd>{text(review, "ownership_conflict_count")}</dd><dt>Blockers</dt><dd>{Array.isArray(review.blockers) ? review.blockers.length : "—"}</dd><dt>Warnings</dt><dd>{Array.isArray(review.warnings) ? review.warnings.length : "—"}</dd><dt>Expires</dt><dd>{text(review, "expires_at")}</dd></dl>
        {Array.isArray(review.blockers) && review.blockers.length > 0 && <div class="ko-inline-error" role="alert"><p>Publishing is blocked. Fix these, then run Review publish again:</p><ul>{review.blockers.map((code) => <li key={String(code)}>{publishReviewSentence(String(code), "blocker", review)}</li>)}</ul></div>}
        {Array.isArray(review.warnings) && review.warnings.length > 0 && <div class="ko-disabled-reason"><p>Good to know:</p><ul>{review.warnings.map((code) => <li key={String(code)}>{publishReviewSentence(String(code), "warning")}</li>)}</ul></div>}</>}
      <button class="ko-button ko-button--primary" type="button" disabled={publishToken === "" || saving || !canCommitPublish || !draftMutable} onClick={() => void publish()}>Publish exact reviewed draft</button>
      {publishToken === "" && <p class="ko-disabled-reason">A current successful publish review is required.</p>}
      <p class="ko-disabled-reason">A new Flow starts paused after publishing. You then press Resume to start sending.</p>
      </>}
    </section>;
  }

  return <ShellFrame section="flows" bootstrapActive={props.bootstrapActive}>
    <div class="ko-detail-header"><a href="/admin/conversions/flows">← All Flows</a><h3>{draft ? String(draft.name || "New Flow") : "Flow"}</h3><p>Ten contract steps from reusable source transport to immutable published conversion logic.</p></div>
    {state === "loading" && <div class="ko-loading" role="status" aria-busy="true"><span class="ko-spinner" />Loading Flow wizard…</div>}
    {state === "error" && <div class="ko-conversions-state ko-conversions-state--error" role="alert"><h3>Unable to load</h3><p>{status}</p><button class="ko-button" type="button" onClick={() => void load()}>Try again</button></div>}
    {state === "ready" && flowState !== null && ["active", "paused"].includes(String(flowState.status)) && <section class="ko-config-section" aria-labelledby="flow-lifecycle-heading">
      <h3 id="flow-lifecycle-heading">Flow lifecycle</h3>
      <p>Current state: <strong>{text(flowState, "status")}</strong>. {flowState.status === "paused" ? "Nothing is sent while the Flow is paused. Resume checks the emergency stop, offer ownership and every destination before it starts." : "The Flow is running. Pause stops new runs and cancels deliveries that are still waiting."}</p>
      <dl class="ko-test-result"><dt>Active version</dt><dd>{(versions ?? []).find((item) => item.is_active === true)?.version !== undefined ? `Version ${String((versions ?? []).find((item) => item.is_active === true)?.version)}` : text(flowState, "active_version_id")}</dd></dl>
      <div class="ko-button-row">
        {flowState.status === "active" && <button class="ko-button ko-button--danger" type="button" disabled={saving || !canReviewPublish} onClick={() => openLifecycle("pause")}>Pause Flow</button>}
        {flowState.status === "paused" && <button class="ko-button ko-button--primary" type="button" disabled={saving || !canReviewPublish || props.bootstrapActive} onClick={() => openLifecycle("resume")}>Resume Flow</button>}
      </div>
      {!canReviewPublish && <p class="ko-disabled-reason">You do not have the flows.publish capability required for Flow lifecycle actions.</p>}
      {props.bootstrapActive && <p class="ko-disabled-reason">Resume and rollback require permanent operator authority. Safe pause remains available.</p>}
      {pulledSource && <div class="ko-run-now" aria-labelledby="flow-run-heading">
        <h4 id="flow-run-heading">Runs</h4>
        <p data-testid="flow-schedule-line">{scheduleLine(primaryConnection)}{" "}{lastRun !== null ? `Last run: ${text(lastRun, "started_at")} (${text(lastRun, "status")}).` : "No runs yet."}{" "}{nextRun !== null ? `Next run: ${nextRun}.` : ""}</p>
        <button class="ko-button" type="button" disabled={saving || !canManage || props.bootstrapActive || flowState.status !== "active"} onClick={() => openLifecycle("run")}>Run now</button>
        {flowState.status !== "active" && <p class="ko-disabled-reason">Run now is available while the Flow is running (not paused).</p>}
        {!canManage && <p class="ko-disabled-reason">Run now needs the flows.manage capability.</p>}
      </div>}
    </section>}
    {state === "ready" && draft && <div class="ko-flow-wizard">
      <nav class="ko-step-rail" aria-label="Flow steps"><ol>{STEPS.map((label, index) => <li><button type="button" aria-current={step === index ? "step" : undefined} disabled={saving} onClick={() => void goToStep(index)}><span>{index + 1}</span>{" "}{label}</button></li>)}</ol></nav>
      <main class="ko-step-content"><div class="ko-current-step"><span>Step {step + 1} of {STEPS.length}</span><h3>{STEPS[step]}</h3></div>
        {!draftMutable && <div class="ko-conversions-state"><h3>Published version {version} is immutable</h3><p>Create a new draft version before changing this Flow.</p><button class="ko-button ko-button--primary" type="button" disabled={saving || !canManage} onClick={() => void createNextDraft()}>Create new draft version</button>{!canManage && <p class="ko-disabled-reason">You do not have the flows.manage capability.</p>}</div>}
        {actionSourceNote && <p class="ko-disabled-reason" role="status">{ACTION_SOURCE_CHANGED_NOTE}</p>}
        {draftMutable && !canManage && step !== STEPS.length - 1 && <p class="ko-disabled-reason">This draft is read-only because you do not have the flows.manage capability.</p>}
        <fieldset class="ko-wizard-step-fieldset" disabled={saving || (!draftMutable && step !== STEPS.length - 1) || (step !== STEPS.length - 1 && !canManage)}>{renderStep()}</fieldset>
        <div class="ko-wizard-actions"><button class="ko-button" type="button" disabled={step === 0 || saving} onClick={() => void goToStep(step - 1)}>Back</button><button class="ko-button ko-button--primary" type="button" disabled={saving || !draftMutable || !canManage || String(draft.name).trim() === "" || String(draft.primary_connection_id) === "" || (step === STEPS.length - 1 && !dirty)} onClick={() => void (step === STEPS.length - 1 ? persist() : goToStep(step + 1))}>{saving ? "Saving…" : step === STEPS.length - 1 ? "Save draft" : dirty || id === null ? "Save and continue" : "Continue"}</button><span role="status" aria-live="polite">{status}{dirty ? " Unsaved changes." : ""}</span></div>
      </main>
    </div>}
    {state === "ready" && id !== null && versions !== null && versions.length > 0 && <section class="ko-config-section" aria-labelledby="flow-versions-heading">
      <h3 id="flow-versions-heading">Versions</h3>
      <div class="ko-resource-list"><table class="ko-resource-table ko-versions-table"><thead><tr><th>Version</th><th>State</th><th>Created</th><th>Published</th><th><span class="ko-conversions-sr-only">Actions</span></th></tr></thead><tbody>
        {versions.map((item) => {
          const number = Number(item.version);
          const canRollBack = item.status === "published" && item.is_active !== true && flowState !== null
            && ["active", "paused"].includes(String(flowState.status));
          return <tr key={String(item.flow_version_id ?? number)}>
            <th data-label="Version">Version {text(item, "version")}</th>
            <td data-label="State">{item.is_active === true ? "Live version" : item.status === "draft" ? "Draft (not published)" : "Published earlier"}</td>
            <td data-label="Created">{text(item, "created_at")}</td>
            <td data-label="Published">{typeof item.published_at === "string" ? item.published_at : "—"}</td>
            <td>{canRollBack && <button class="ko-button ko-button--small" type="button" disabled={saving || !canReviewPublish || props.bootstrapActive} onClick={() => openLifecycle("rollback", number)}>Roll back to version {number}</button>}</td>
          </tr>;
        })}
      </tbody></table></div>
      <p class="ko-disabled-reason">Rolling back makes an earlier published version live again and leaves the Flow paused until you press Resume.</p>
    </section>}
    {state === "ready" && id !== null && flowState !== null && flowState.status !== "archived" && <section class="ko-config-section" aria-labelledby="flow-archive-heading">
      <h3 id="flow-archive-heading">Archive</h3>
      {flowState.active_version_id === null || flowState.active_version_id === undefined
        ? <><p>Archiving hides this Flow from daily use. It was never published, so nothing stops sending.</p><div class="ko-button-row"><button class="ko-button ko-button--danger" type="button" disabled={saving || !canReviewPublish} onClick={() => openLifecycle("archive")}>Archive Flow</button></div>{!canReviewPublish && <p class="ko-disabled-reason">Archiving needs the flows.publish capability.</p>}</>
        : <p class="ko-disabled-reason">A Flow that has been published can't be archived. Pause it instead.</p>}
    </section>}
    {lifecycleAction !== null && <div class="ko-modal-backdrop" role="presentation">
      <section class="ko-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="flow-lifecycle-dialog-title">
        <h3 id="flow-lifecycle-dialog-title">Confirm Flow {lifecycleAction}</h3>
        <p><strong>{LIFECYCLE_WORDS[lifecycleAction].title}</strong></p>
        {lifecycleAction === "pause" && <p>This stops new runs and cancels deliveries that are still waiting. Sends already made stay as they are.</p>}
        {lifecycleAction === "resume" && <p>The Flow starts sending only after the service checks the emergency stop, offer ownership and every destination again.</p>}
        {lifecycleAction === "rollback" && <p>Version {rollbackTarget} becomes the live version again. The Flow stays paused until you press Resume.</p>}
        {lifecycleAction === "archive" && <p>The Flow is hidden from daily use. This can't be undone from this page.</p>}
        {lifecycleAction === "run" && <p>We fetch new rows from the source now, instead of waiting for the next scheduled run. Qualified conversions are sent as usual.</p>}
        <label class="ko-config-field"><span>Reason (short code)</span><input value={lifecycleReason} pattern="[a-z][a-z0-9_.:-]{0,127}" onInput={(event) => setLifecycleReason(event.currentTarget.value)} /><small>Saved in the change history. Lowercase letters, numbers and _ . : -</small></label>
        <div class="ko-button-row">
          <button class={`ko-button${lifecycleAction === "pause" || lifecycleAction === "archive" ? " ko-button--danger" : " ko-button--primary"}`} type="button" disabled={saving || !SAFE_REASON.test(lifecycleReason)} onClick={() => void applyLifecycleAction()}>{LIFECYCLE_WORDS[lifecycleAction].confirm}</button>
          <button class="ko-button" type="button" disabled={saving} onClick={() => { setLifecycleAction(null); setLifecycleReason(""); }}>Cancel</button>
        </div>
      </section>
    </div>}
  </ShellFrame>;
}

function PreviewResult(props: { value: Item }) {
  return <><p class="ko-disabled-reason">Side-effect-free archived-sample evaluation. Dispatch prepared: {text(props.value, "dispatch_prepared_count")}; external requests: {text(props.value, "external_requests_made")}.</p><dl class="ko-preview-summary"><dt>Seen</dt><dd>{text(props.value, "seen")}</dd><dt>Qualified</dt><dd>{text(props.value, "qualified")}</dd><dt>Waiting</dt><dd>{text(props.value, "waiting")}</dd><dt>Ignored</dt><dd>{text(props.value, "ignored")}</dd><dt>Invalid</dt><dd>{text(props.value, "invalid")}</dd><dt>Duplicate</dt><dd>{text(props.value, "duplicate")}</dd><dt>Ambiguous</dt><dd>{text(props.value, "ambiguous")}</dd><dt>Conflicts</dt><dd>{text(props.value, "conflict")}</dd><dt>Effective value</dt><dd>{text(props.value, "effective_value")}</dd>{props.value.destination_evaluation_status === "evaluated" && <><dt>Destinations ready</dt><dd>{text(props.value, "destination_ready_count")} / {text(props.value, "destination_count")}</dd><dt>Fan-out</dt><dd>{text(props.value, "fanout_count")}</dd><dt>Suppressed</dt><dd>{text(props.value, "suppression_count")}</dd></>}</dl></>;
}

export function FlowsApp(props: { bootstrapActive: boolean }) {
  const route = flowRoute();
  return route.kind === "list"
    ? <FlowsList bootstrapActive={props.bootstrapActive} />
    : <FlowWizard bootstrapActive={props.bootstrapActive} route={route} />;
}
