import { protectedName } from "../../../../../leadgen/copy-name";
import type { DynMoment } from "../../shared/moments";
import { SCREEN_REPORT_NAME } from "../../l12/client/back";
import type { EventContext, PresetDef } from "../server/build";
import { SKIP_RETURNING_PURCHASE, skipsReturningPurchase, type Cell, type CellField, type CellRules, type FacebookSpec, type FieldSource,
  type PresetKey, type Transform, type WebSpec } from "./model";

type Fields = Record<string, unknown>;
type Group = NonNullable<CellField["group"]>;
type Groups = Parameters<PresetDef["envelope"]>[1];
type WalkCell = Omit<Cell, "key" | "connector_id">;
type WalkPlan = Partial<Record<DynMoment, WalkCell[]>>;
type AccountOp = Exclude<NonNullable<Cell["op"]>, "identify" | "event">;

export interface L11Preset extends PresetDef {
  kind: "web" | "facebook" | "app_account";
  help: string;
  keyFields: Array<{ name: string; label: string }>;
  groups: Group[];
  defaultCells: WalkPlan;
  facebook?: FacebookSpec;
  operations?: Record<AccountOp, { method: "POST" | "PUT"; path: string; fields: CellField[] }>;
}

function picked(name: string, ref: string, group?: Group, transforms?: Transform[]): CellField {
  return {
    name, source: { template: "{{v:x}}", spans: { x: { var: ref } } },
    ...(group && { group }), ...(transforms && { transforms }),
  };
}
function ready(name: string, variable = name, group?: Group, transforms?: Transform[]): CellField {
  return picked(name, "ready:" + variable, group, transforms);
}
function moment(name: string, prop = name, group?: Group, transforms?: Transform[]): CellField {
  return ready(name, "m_" + prop, group, transforms);
}
function answer(name: string, question = name, group?: Group, transforms?: Transform[]): CellField {
  return picked(name, "answer:" + question, group, transforms);
}
function fixed(name: string, value: string | number | boolean, group?: Group): CellField {
  return { name, source: { const: value }, ...(group && { group }) };
}
function fact(name: string, event: Extract<FieldSource, { event: string }>["event"], group?: Group): CellField {
  return { name, source: { event }, ...(group && { group }) };
}
function walkCell(event: string, fields: CellField[], rules: CellRules = {}): WalkCell {
  return { event, fields, rules };
}
function record(value: unknown): Fields {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
}
function httpUrl(value: unknown): URL | undefined {
  if (typeof value !== "string" || !value || value.length > 2048) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") return url;
  } catch { /* Optional transport metadata. */ }
  return undefined;
}
function normalizedEmail(value: unknown): string | undefined {
  const email = typeof value === "string" && value.trim().toLowerCase();
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : undefined;
}

const utmKeys = ["source", "medium", "campaign", "content", "term"];
const normalized: Transform[] = ["trim", "lower"];
const hashed: Transform[] = ["trim", "lower", "sha256"];
const version = fixed("funnel_version", "v3");
const funnelSource = "Join-funnel";
const walkContext = [
  // Walk 6620ff0, analytics.ts:1149 and runtime.ts:432 use the current screen's readable name.
  ready("locale", "language"), picked("step", SCREEN_REPORT_NAME), fixed("funnel_source", funnelSource),
  fixed("funnel_version", "v3", "custom"),
  ready("attribution", "ad_ids"), fact("page_referrer", "referrer"),
];
const amplitudeIds = [ready("device_id", "device_id", "custom"), ready("user_id", "app_user_id", "custom")];
const personProps = [
  "email", "first_name", "funnel_version", "quiz_completed", "paid_user", "plan_type", "purchase_amount",
  "purchase_date", "primary_goal", "activity_level", "age_range", "walking_history", "weight_pattern",
  "pain_points", "main_barrier", "motivation", "reward_preference", "physical_barriers",
];
const initialTraits = [
  "utm_campaign", "utm_content", "utm_id", "utm_medium", "utm_source", "utm_term", "referrer",
  "referring_domain", "dclid", "gbraid", "gclid", "fbclid", "ko_click_id", "li_fat_id", "msclkid",
  "rdt_cid", "ttclid", "twclid", "wbraid",
];
const landingRefs = Object.fromEntries([
  ...utmKeys.map(key => ["utm_" + key, "ad_first_" + key] as const),
  ...["ttclid", "fbclid", "gclid"].map(key => [key, "click_" + key] as const),
]);

function picks(field: CellField, ref: string): boolean {
  const { source } = field;
  return "spans" in source && Object.entries(source.spans).some(([slot, span]) =>
    source.template === "{{v:" + slot + "}}" && span.var === ref);
}

function walkLocale(language: unknown): string {
  const code = String(language ?? "").toLowerCase().split(/[-_]/)[0];
  if (code === "ja" || code === "jp") return "jp";
  return code === "es" ? "es" : "en";
}

function purchaseValue(fields: Fields, cell: Cell): void {
  if (fields.value === undefined && cell.fields.some(f => f.name === "value" && picks(f, "ready:predicted_value"))) {
    const value = fields.predicted_ltv ?? fields.actual_amount;
    if (value !== undefined) fields.value = value;
  }
}

// The carrier stores two touches. Analytics partners consume the live flat
// attribution record, including the most recent known value of each click ID.
function attributionRecord(value: unknown): Fields {
  const source = record(value);
  if (!("first" in source || "latest" in source)) return { ...source };
  const first = record(source.first), latest = record(source.latest);
  const touch = (entry: Fields, prefix: string): [string, unknown][] =>
    Object.entries(record(entry.utm)).map(([key, val]) => [prefix + key, val]);
  return Object.fromEntries([
    ...touch(first, ""), ...touch(latest, "last_"), ...Object.entries(record(first.click_ids)),
    ...Object.entries(record(latest.click_ids)), ...["fbp", "fbc"].filter(k => source[k]).map(k => [k, source[k]]),
    // A mapped dotted field may extend the original carrier (e.g. the hashed visitor ID).
    ...Object.entries(source).filter(([k]) => !["first", "latest", "fbp", "fbc"].includes(k)),
  ]);
}

function commonEvent(ctx: EventContext, groups: Groups, cell: Cell): Fields {
  const event = { ...groups.event };
  if (cell.fields.some(f => f.name === "attribution" && picks(f, "ready:ad_ids"))) {
    event.attribution = attributionRecord({
      ...record(ctx.envelope.props.attribution), ...record(event.attribution),
    });
  }
  if (groups.custom.funnel_version !== undefined) event.funnel_version ??= groups.custom.funnel_version;
  if (cell.fields.some(f => f.name === "locale" && picks(f, "ready:language"))) event.locale = walkLocale(event.locale);
  if (event.locale === "es" && event.funnel_source === funnelSource) event.funnel_source = "Join-funnel-es";
  if (ctx.envelope.moment === "purchase" && cell.fields.some(f =>
    (f.group ?? "event") === "event" && f.name === "google_conversion" && picks(f, "ready:m_google_conversion"))) {
    // The Google Ads cell learns the result after the moment's picker values have been published.
    event.google_conversion = ctx.envelope.props.google_conversion ?? "withheld_unknown";
  }
  if (cell.event === "purchase") purchaseValue(event, cell);
  if (!event.page_referrer) delete event.page_referrer;
  delete event.page_location;
  delete event.client_user_agent;
  return event;
}

function ampIdentify(groups: Groups, cell: Cell): Fields {
  const set = { ...groups.set }, setOnce = { ...groups.set_once }, unset = { ...groups.unset };
  // L12's source picker can describe an organic referrer even without utm_source.
  // I1 records only tagged acquisition in that slot.
  const landing = record(groups.custom.attribution);
  if ("first" in landing && cell.fields.some(f => f.name === "initial_utm_source" && picks(f, "ready:ad_first_source"))) {
    const utm = record(record(landing.first).utm);
    const source = typeof utm.utm_source === "string" ? utm.utm_source.trim() : "";
    setOnce.initial_utm_source = source || "EMPTY";
    if (cell.fields.some(f => f.name === "utm_source" && picks(f, "ready:ad_first_source"))) {
      if (source) set.utm_source = source;
      else delete set.utm_source;
    }
  }
  // A landing trait has a first-touch slot even without an acquisition value.
  // Its corresponding current property must be removed in that case.
  for (const key of initialTraits) {
    if (setOnce["initial_" + key] === "EMPTY" && (set[key] === undefined || set[key] === "")) {
      delete set[key];
      unset[key] ??= "-";
    }
  }
  if (cell.fields.some(f => f.name === "pain_points" && picks(f, "answer:stress_symptoms"))) {
    set.pain_points = [...(Array.isArray(set.pain_points) ? set.pain_points : []),
      ...(Array.isArray(groups.custom.physical_barriers) ? groups.custom.physical_barriers : [])];
  }
  const traits: Fields = {};
  if (Object.keys(set).length) traits.$set = set;
  if (Object.keys(setOnce).length) traits.$setOnce = setOnce;
  if (Object.keys(unset).length) traits.$unset = unset;
  return traits;
}

function walkAmplitudeProperties(properties: Fields, ctx: EventContext, cell: Cell): void {
  // Keep walk-specific value conversions attached to the corresponding picks.
  // An operator can still send a different field or a constant under the same event name.
  if (cell.event === "lead" || cell.event === "funnel_started") {
    for (const key of utmKeys) {
      const name = "utm_" + key;
      if (cell.fields.some(f => f.name === name)) properties[name] ??= key === "source" ? "direct" : null;
    }
    if (cell.fields.some(f => f.name === "has_name" && picks(f, "answer:first_name"))) {
      properties.has_name = Boolean(String(properties.has_name ?? "").trim());
    }
    if (cell.fields.some(f => f.name === "device_type" && "event" in f.source && f.source.event === "user_agent")) {
      properties.device_type = /Mobi/.test(ctx.page.userAgent ?? "") ? "mobile" : "desktop";
    }
  }
  if (cell.event === "quiz_answer") {
    if (properties.step_name === "reward_preference") properties.step_number = 31;
    if (typeof properties.answer === "number" && ["height", "current_weight", "goal_weight", "birth_year"].includes(String(properties.step_name))) {
      properties.answer = String(properties.answer);
    }
  }
  if (cell.event === "quiz_completed" && cell.fields.some(f => f.name === "pain_points" && picks(f, "answer:stress_symptoms"))) {
    properties.pain_points = [...(Array.isArray(properties.pain_points) ? properties.pain_points : []),
      ...(Array.isArray(properties.physical_barriers) ? properties.physical_barriers : [])];
  }
  if (cell.event === "app_download" && cell.fields.some(f => f.name === "store" && picks(f, "ready:m_url"))) {
    const host = httpUrl(properties.store)?.hostname;
    if (host === "play.google.com") properties.store = "play_store";
    else if (host === "apps.apple.com" || host === "itunes.apple.com") properties.store = "app_store";
    else if (properties.platform === "android") properties.store = "play_store";
    else if (properties.platform === "ios") properties.store = "app_store";
    else delete properties.store;
    if (properties.platform === "other") properties.platform = "desktop";
  }
}

// A moment can carry several events, even two $identify cells. Hash both keys
// with FNV-1a-128 so a retry rebuilds the same UUID for any transaction ID.
function amplitudeCellId(eventId: string, cellKey: string): string {
  let hash = 0x6c62272e07bb014262b821756295c58dn;
  for (const byte of new TextEncoder().encode(JSON.stringify([eventId, cellKey]))) {
    hash = BigInt.asUintN(128, (hash ^ BigInt(byte)) * 0x1000000000000000000013bn);
  }
  const hex = hash.toString(16).padStart(32, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
}

function amplitudeEnvelope(ctx: EventContext, groups: Groups, cell: Cell): object {
  const { device_id, user_id, ...properties } = commonEvent(ctx, groups, cell);
  const identify = cell.op === "identify";
  const entry: Fields = {
    event_type: identify ? "$identify" : cell.event,
    device_id: groups.custom.device_id ?? device_id ?? ctx.values["ready:device_id"] ?? ctx.envelope.visitor_id,
    insert_id: !identify && cell.event === "purchase" ? ctx.envelope.event_id : amplitudeCellId(ctx.envelope.event_id, cell.key),
    time: ctx.envelope.ts,
  };
  const userId = groups.custom.user_id ?? user_id ?? ctx.values["ready:app_user_id"] ?? normalizedEmail(identify ? groups.set.email : properties.email);
  if (userId) entry.user_id = userId;
  if (identify) {
    entry.user_properties = ampIdentify(groups, cell);
  } else {
    const page = httpUrl(ctx.page.url) ?? httpUrl(groups.event.page_location);
    if (cell.event === "page_view" && properties.page !== undefined) {
      properties.page = httpUrl(properties.page)?.pathname ?? properties.page;
    }
    if (page) properties.site_host ??= page.hostname;
    walkAmplitudeProperties(properties, ctx, cell);
    const user = { ...Object.fromEntries(personProps.filter(k => groups.event[k] !== undefined).map(k => [k, properties[k]])), ...groups.user };
    if (Object.keys(user).length) entry.user_properties = user;
    entry.event_properties = properties;
  }
  return { api_key: "{{vault:api_key}}", events: [entry] };
}

function markAmplitude(body: Fields): void {
  for (const entry of body.events as Fields[]) entry.event_properties = { ...record(entry.event_properties), test: true };
}

const customKeys = [
  "value", "currency", "content_name", "order_id", "predicted_ltv", "actual_amount", "ltv_model", "transaction_id", "ecommerce",
];
export const META_MATCH_KEYS = ["em", "fn", "ln", "ph", "external_id"];
const metaUserKeys = [...META_MATCH_KEYS, "fbp", "fbc", "client_user_agent", "client_ip_address"];
function facebookEnvelope(ctx: EventContext, groups: Groups, cell: Cell): object {
  if (cell.rules.browser_only || skipsReturningPurchase(cell.rules, ctx.envelope.moment, ctx.envelope.props.first_purchase)) return [];
  const custom = { ...groups.event, ...groups.custom };
  // Older plans can still have a matching field outside the hashed user_data group.
  for (const key of META_MATCH_KEYS) delete custom[key];
  if (cell.event === "Purchase") purchaseValue(custom, cell);
  if (cell.event === "ViewContent" && custom.content_name === undefined) custom.content_name = "quiz_v3_results";
  if (cell.event === "CompleteRegistration") {
    if (custom.value === undefined) custom.value = 0;
    if (custom.currency === undefined) custom.currency = "USD";
    if (custom.status === undefined) custom.status = true;
  }
  const data: Fields = {
    event_name: cell.event, event_time: Math.floor(ctx.envelope.ts / 1000), event_id: ctx.envelope.event_id,
    action_source: "website", user_data: Object.fromEntries(metaUserKeys.filter(k => groups.user_data[k]).map(k => [k, groups.user_data[k]])),
  };
  const page = httpUrl(ctx.page.url);
  if (page) data.event_source_url = page.href;
  if (Object.keys(custom).length) {
    const ordered = Object.fromEntries(customKeys.filter(k => Object.hasOwn(custom, k)).map(k => [k, custom[k]]));
    data.custom_data = { ...ordered, ...custom };
  }
  return { data: [data] };
}

// A plan name, content name or coupon name is product data. Only contact and
// personal identifier fields require a hash. Apply the rule inside picked objects too.
const personName = /^(?:(?:user|contact|customer|buyer|billing|shipping|account|lead)[_-]?)?(?:e[-_]?mail(?:[_-]?address)?|em|ph|phone(?:[_-]?number)?|telephone|mobile(?:[_-]?(?:phone|number))?|(?:first|last|full|given|family)[_-]?name|name|fn|ln|external[_-]?id)$/i;
const personObject = /^(?:users?|contacts?|customers?|buyers?|people|person|profile|billing|shipping|accounts?|leads?)(?:[_-]?(?:data|address))?$/i;
function gaValue(value: unknown, path: string, digestPaths: Set<string>): unknown {
  const parts = path.split(/[.[\]]+/).filter(Boolean);
  const key = protectedName(parts.pop() ?? "");
  const personal = key.toLowerCase() === "name" && parts.length ? parts.some(p => personObject.test(protectedName(p))) : personName.test(key);
  if (personal) {
    return digestPaths.has(path) && typeof value === "string" && /^[a-f0-9]{64}$/i.test(value) ? value : undefined;
  }
  if (Array.isArray(value)) return value.map((v, i) => gaValue(v, path + "[" + i + "]", digestPaths));
  if (value !== null && typeof value === "object") {
    const entries: [string, unknown][] = [];
    for (const [name, child] of Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) {
      const safe = gaValue(child, path + "." + name, digestPaths);
      if (safe !== undefined) entries.push([name, safe]);
    }
    return Object.fromEntries(entries);
  }
  return value;
}

function ga4Envelope(ctx: EventContext, groups: Groups, cell: Cell): object {
  const { tid, cid, uid, page_referrer, ...properties } = commonEvent(ctx, groups, cell);
  const sessionId = groups.custom.cid ?? cid ?? ctx.values["ready:session_id"];
  const accountId = groups.custom.uid ?? uid ?? ctx.values["ready:app_user_id"];
  const params: Fields = {
    v: 2, tid: groups.custom.tid ?? tid, cid: sessionId, en: cell.event,
    "ep.event_id": ctx.envelope.event_id, "ep.session_id": sessionId, "ep.occurred_at": new Date(ctx.envelope.ts).toISOString(),
  };
  if (accountId) params.uid = accountId;
  const page = httpUrl(ctx.page.url) ?? httpUrl(groups.event.page_location), referrer = httpUrl(page_referrer ?? ctx.page.referrer);
  if (page) params.dl = page.href;
  if (referrer) params.dr = referrer.href;
  const digests = new Set<string>();
  for (const field of cell.fields) {
    if (field.group && field.group !== "event") continue;
    // An overwrite of an object also overwrites its previously hashed children.
    for (const path of digests) {
      if (path === field.name || path.startsWith(field.name + ".") || path.startsWith(field.name + "[")) digests.delete(path);
    }
    if (field.transforms?.includes("sha256")) digests.add(field.name);
  }
  for (const [key, value] of Object.entries(properties)) {
    if (["fbp", "fbc", "user_agent", "payment_provider", "paypro_arm_reason"].includes(key)) continue;
    const safe = gaValue(value, key, digests);
    if (safe !== undefined) params["ep." + key] = safe !== null && typeof safe === "object" ? JSON.stringify(safe) : String(safe);
  }
  return params;
}

const perPage: CellRules = { how_often: "page" };
const resultsScreen: CellRules = { screens: ["results"] };
const paywallScreen: CellRules = { screens: ["paywall"] };
const coachingScreen: CellRules = { screens: ["coaching_upsell"] };
const acceleratorScreen: CellRules = { screens: ["exclusive_offer"] };
const planOnly: CellRules = { plans_only: true };
// Walk 6620ff0, analytics.ts:1177–1183, allows Meta for a plan purchase unless the resolved answer is returning.
const nonReturningPlanPurchase: CellRules = { ...planOnly, on_existing: SKIP_RETURNING_PURCHASE };
const paymentArm = [ready("payment_provider"), moment("paypro_arm_reason")];
const planFields = [moment("plan_type"), moment("plan_id"), moment("price")];
const needsPlan: CellRules = { require: ["plan_type", "plan_id", "price"] };
const firstUtms = utmKeys.map(key => ready("utm_" + key, "ad_first_" + key));
const quizTraits = [
  answer("primary_goal"), answer("activity_level", "activity"), answer("age_range", "age"),
  answer("walking_history"), answer("weight_pattern"), answer("pain_points", "stress_symptoms"),
];
const signupFields = [moment("email"), moment("firstName", "first_name"), answer("lastName", "last_name"),
  moment("em", "email", "event", normalized), moment("fn", "first_name", "event", ["trim"])];
const purchaseFields = [
  ready("email", "account_email"), ready("em", "account_email", "event", normalized),
  fact("transactionId", "event_id"), fact("transaction_id", "event_id"), fact("order_id", "event_id"),
  moment("amount"), moment("actual_amount", "amount"), moment("currency"), moment("provider"),
  moment("content_name"), moment("ecommerce"), ...paymentArm,
];
const forecast = [ready("value", "predicted_value"), moment("predicted_ltv", "predicted_value"), fixed("ltv_model", "join_b_flat")];
const addonPurchase = [version, ...purchaseFields, ...forecast, moment("planId", "addon_id"),
  moment("contentName", "content_name"), fixed("google_conversion", "not_eligible")];

// These are the screen and question keys of the walk. All values in the saved
// cells are ordinary picker fields and the builder can rebind them to its quote.
const interstitials: Array<[string, string, number]> = [
  ["interstitial_metabolism", "metabolism", 6], ["interstitial_sleep", "sleep", 9],
  ["interstitial_science", "science", 12], ["weight_projection", "weight_projection", 18],
  ["interstitial_reframe", "reframe", 21], ["personalized_blockers", "personalized_blockers", 14],
  ["testimonial_review", "testimonial_review", 14], ["interstitial_rewards", "rewards", 30],
  ["journey_story", "journey_story", 20],
];
const paywallParts = ["transformation", "science", "plans", "testimonials", "features", "faq", "guarantee", "customer_reviews", "plans_bottom"];
const quizScreens = ["motivation", "age", "activity", "stress_symptoms", "sleep", "physical_barriers", "target_zones",
  "height", "current_weight", "goal_weight", "birth_year", "target_date", "walking_history", "weight_pattern",
  "primary_goal", "main_barrier", "commitment_check", "reward_preference"];
const headline = answer("headline_variant", "headline_variant", "event", [{ default: "default" }]);
const offerTraits = [answer("main_barrier"), answer("stress_symptoms"), answer("primary_goal"), ready("plan_type")];
const exitFields = [ready("plan", "plan_type"), moment("trigger", "rule"), ...paymentArm];
const paywallFields = [version, moment("ab_variant"), ready("back_from_payment", "back_from_payment", "event", [{ default: "false" }, "bool"]),
  moment("paypro_reason"), ...paymentArm];

const canonicalWalk: WalkPlan = {
  quote_started: [walkCell("page_view", [version, fact("page", "page_url")], perPage)],
  screen_seen: [
    walkCell("step_viewed", [version, moment("step_index", "position")]),
    ...interstitials.map(([screen, id, index]) => walkCell("interstitial_viewed",
      [version, fixed("interstitial_id", id), fixed("step_index", index)], { screens: [screen] })),
    walkCell("plan_loading_started", [version], { screens: ["plan_loading"] }),
    walkCell("results_viewed", [version], resultsScreen),
  ],
  answer: [
    walkCell("funnel_started", [version, moment("motivation", "answer"), ...firstUtms,
      { ...fact("referrer", "referrer"), transforms: [{ default: "direct" }] }, fact("device_type", "user_agent")], { ...perPage, screens: ["motivation"] }),
    // Walk analytics.ts:1595–1598 uses the same screen for step_name.
    walkCell("quiz_answer", [version, picked("step_name", SCREEN_REPORT_NAME), moment("step_number", "position"), moment("answer")],
      { screens: quizScreens }),
  ],
  quote_completed: [walkCell("quiz_completed", [version, ...quizTraits, answer("main_barrier"), answer("reward_preference"),
    answer("physical_barriers"), answer("birth_year"), answer("goal_weight_kg", "goal_weight"), answer("height_cm", "height"),
    answer("motivation"), answer("sleep_quality", "sleep"), answer("stress_symptoms"), answer("target_zones"),
    moment("total_questions_answered", "total_answered"), moment("total_time_ms"), answer("weight_kg", "current_weight"),
    picked("weight_to_lose_kg", "calc:weight_to_lose_kg")], perPage)],
  email_given: [walkCell("lead", [version, fixed("has_email", true), answer("has_name", "first_name"), ...firstUtms])],
  paywall_seen: [walkCell("paywall_view", paywallFields), walkCell("paywall_viewed", paywallFields)],
  plan_picked: [walkCell("select_plan", [version, ...planFields, ...paymentArm], needsPlan)],
  checkout_opened: [walkCell("begin_checkout", [version, ...planFields, moment("value", "price"), moment("currency"),
    moment("payment_provider", "provider"), moment("paypro_arm_reason")], needsPlan)],
  payment_info_added: [walkCell("add_payment_info", [version, moment("plan_type"), moment("amount"), moment("currency"),
    moment("payment_method"), ready("ab_variant"), moment("provider"), ...paymentArm])],
  purchase: [walkCell("purchase", [version, ...purchaseFields, answer("firstName", "first_name"),
    answer("fn", "first_name", "event", ["trim"]), moment("planId", "plan_id"), moment("planName", "plan_name"),
    moment("planType", "plan_type"), moment("firstAcquisition", "first_purchase"), moment("google_conversion"),
    ...forecast], planOnly)],
  account_made: [walkCell("account_created", [version, ...signupFields, ...paymentArm])],
  code_applied: [walkCell("stripe_promo_validated", [version, moment("promo_code", "code", "event", ["trim", "upper"]),
    moment("discount_percent"), moment("coupon_display_name", "label"), moment("stripe_coupon_id"), fixed("surface", "paywall")],
    { require: ["promo_code"] })],
  payment_failed: [walkCell("payment_failed", [version, moment("error_message"), moment("payment_method"), ready("plan_type"),
    moment("provider"), moment("reason"), ...paymentArm])],
  payment_form_failed: [walkCell("stripe_load_failed", [version, moment("provider"), moment("reason"), ...paymentArm])],
  payment_retried: [walkCell("stripe_retry_clicked", [version, moment("provider"), ...paymentArm])],
  addon_viewed: [
    walkCell("coaching_upsell_viewed", [version, moment("price")], { ...coachingScreen, require: ["price"] }),
    walkCell("upsell_viewed", [headline, ...offerTraits, answer("sleep_quality", "sleep"), answer("walking_history")], coachingScreen),
    walkCell("accelerator_upsell_viewed", [fixed("headline_variant", "protocol_choice_v1"), ...offerTraits, answer("target_zones"),
      ready("coaching_upsell_accepted", "addon_bought")], acceleratorScreen),
  ],
  addon_accepted: [
    walkCell("upsell_accepted", [headline, ready("plan_type"), ...paymentArm], coachingScreen),
    walkCell("accelerator_upsell_accepted", [version, ready("email", "account_email"), fixed("hasAccelerator", true),
      moment("planId", "addon_id"), moment("contentName", "content_name"), moment("amount"), moment("currency"),
      moment("addOn", "addon_name"), fact("transactionId", "event_id"), ...paymentArm], acceleratorScreen),
    walkCell("purchase", [...addonPurchase, fixed("hasCoaching", true), fixed("coaching", "yes"), headline, ready("plan_type")], coachingScreen),
    walkCell("purchase", [...addonPurchase, fixed("hasAccelerator", true), moment("addOn", "addon_name")], acceleratorScreen),
  ],
  addon_declined: [walkCell("upsell_declined", [headline, ready("plan_type")], coachingScreen),
    walkCell("accelerator_upsell_declined", [version, ready("email", "account_email"), fixed("addOn", "none")], acceleratorScreen)],
  app_link_opened: [walkCell("app_download", [version, moment("platform"), moment("store", "url")])],
  part_seen: [walkCell("paywall_section_viewed", [version, moment("section", "part_name")], { ...paywallScreen, parts: paywallParts })],
  collapsible_opened: [walkCell("faq_expanded", [version, moment("question", "text"), moment("index")], paywallScreen)],
  slide_changed: [walkCell("testimonial_swiped", [version, moment("index"), answer("age_group", "age")],
    { ...paywallScreen, require: ["age_group"] })],
  scroll_depth: [walkCell("paywall_scroll_depth", [version, moment("depth")], paywallScreen)],
  time_on_screen: [walkCell("paywall_time_spent", [version, moment("seconds")], paywallScreen)],
  popup_shown: [walkCell("exit_intent_shown", [version, ...exitFields, answer("primaryGoal", "primary_goal"),
    answer("mainBarrier", "main_barrier")], paywallScreen)],
  popup_converted: [walkCell("exit_intent_converted", [version, ...exitFields, ready("exitPrice", "price"),
    ready("originalPrice", "regular_price")], paywallScreen)],
  popup_closed: [walkCell("exit_intent_dismissed", [version, ...exitFields], paywallScreen)],
};

const gaEvents = new Set(["results_viewed", "select_plan", "begin_checkout", "add_payment_info", "purchase",
  "account_created", "stripe_promo_validated"]);
function analyticsPlan(partner: "amplitude" | "ga4_server"): WalkPlan {
  const ga = partner === "ga4_server";
  // Walk 6620ff0, src/events/destinations.ts:308–311,323: a configured ID is required and supplies tid.
  const transport = ga ? [ready("tid", "ga4_measurement_id", "custom"), ready("cid", "session_id", "custom"),
    ready("uid", "app_user_id", "custom")] : amplitudeIds;
  const common = [...transport, ...walkContext, ready("attribution.external_id", "visitor_id", "event", ga ? hashed : undefined)];
  const plan: WalkPlan = {};
  for (const [key, cells] of Object.entries(canonicalWalk)) {
    const events = cells.filter(cell => !ga || gaEvents.has(cell.event));
    if (events.length) plan[key as DynMoment] = events.map(cell => {
      const contextFields = cell.fields.some(field => field.name === "funnel_version")
        ? common.filter(field => field.name !== "funnel_version") : common;
      const rules = ga ? { ...cell.rules, require: [...(cell.rules.require ?? []), "tid"] } : cell.rules;
      return { ...cell, fields: [...contextFields, ...cell.fields], rules };
    });
  }
  return plan;
}

function identify(fields: CellField[], userId: CellField, rules: CellRules = {}): WalkCell {
  return { event: "$identify", op: "identify", fields: [ready("device_id", "device_id", "custom"), userId, ...fields], rules };
}
const anonymous = fixed("user_id", "", "custom");
const emailUser = moment("user_id", "email", "custom", normalized);
const amplitudeWalk = analyticsPlan("amplitude");
amplitudeWalk.quote_started!.unshift(identify([
  ready("attribution", "ad_ids", "custom"),
  ...initialTraits.map(key => landingRefs[key]
    ? ready("initial_" + key, landingRefs[key], "set_once", ["trim", { default: "EMPTY" }])
    : fixed("initial_" + key, "EMPTY", "set_once")),
  ...Object.entries(landingRefs).map(([key, ref]) => ready(key, ref, "set", ["trim"])),
], anonymous, perPage));
amplitudeWalk.quote_completed!.push(identify([...quizTraits.map(field => ({ ...field, group: "set" as const })),
  answer("physical_barriers", "physical_barriers", "custom"), fixed("quiz_completed", true, "set"), fact("quiz_completed_at", "ts_iso", "set")], anonymous, perPage));
amplitudeWalk.email_given!.push(
  identify([moment("email", "email", "set", normalized), fact("first_identified_at", "ts_iso", "set_once")], emailUser),
  identify([answer("first_name", "first_name", "set", ["trim", { default: "" }]), fixed("funnel_version", "v3", "set"),
    fixed("quiz_completed", true, "set")], emailUser),
);
amplitudeWalk.purchase!.push(identify([fixed("paid_user", true, "set"), moment("plan_type", "plan_type", "set"),
  moment("purchase_amount", "amount", "set"), fact("purchase_date", "ts_iso", "set")], ready("user_id", "app_user_id", "custom"), planOnly));

const metaVisitor = ready("external_id", "visitor_id", "user_data", hashed);
const metaContext = [metaVisitor, ready("fbp", "fbp", "user_data"),
  ready("fbc", "fbc", "user_data"), fact("client_user_agent", "user_agent", "user_data"), fact("client_ip_address", "client_ip", "user_data")];
const metaSession: CellRules = { how_often: "session", only_if_browser_fired: true };
const facebookWalk: WalkPlan = {
  quote_started: [walkCell("PageView", [], { how_often: "page", browser_only: true })],
  email_given: [walkCell("Lead", [metaVisitor, moment("em", "email", "user_data", hashed),
    answer("fn", "first_name", "user_data", hashed)], { how_often: "session", browser_only: true })],
  screen_seen: [walkCell("ViewContent", [...metaContext, fixed("content_name", "quiz_v3_results", "custom")], { ...metaSession, ...resultsScreen })],
  // Walk 6620ff0 runtime.ts:394–399 reads the visitor's entered email even while sign-up is pending.
  checkout_opened: [walkCell("InitiateCheckout", [...metaContext, answer("em", "email", "user_data", hashed),
    moment("value", "price", "custom"), moment("currency", "currency", "custom")], { ...metaSession, require: ["value"] })],
  purchase: [walkCell("Purchase", [...metaContext, ready("em", "account_email", "user_data", hashed),
    answer("fn", "first_name", "user_data", hashed), ready("value", "predicted_value", "custom"), moment("actual_amount", "amount", "custom"),
    moment("currency", "currency", "custom"), moment("content_name", "content_name", "custom"),
    fact("order_id", "event_id", "custom"), fact("transaction_id", "event_id", "custom"),
    moment("predicted_ltv", "predicted_value", "custom"), fixed("ltv_model", "join_b_flat", "custom"),
    moment("ecommerce", "ecommerce", "custom")], { ...nonReturningPlanPurchase, only_if_browser_fired: true })],
  account_made: [walkCell("CompleteRegistration", [...metaContext, moment("em", "email", "user_data", hashed),
    moment("fn", "first_name", "user_data", hashed), answer("ln", "last_name", "user_data", hashed),
    fixed("value", 0, "custom"), fixed("currency", "USD", "custom"), fixed("status", true, "custom")], metaSession)],
};

type PixelKind = "google_ads" | "applovin";
const itemFields = ["items", "items[0].item_id", "items[0].item_name", "items[0].price", "items[0].quantity"];
export const PIXEL_FIELDS: Record<PixelKind, string[]> = {
  google_ads: ["transaction_id", "value", "currency", "user_data.email_address", ...itemFields],
  applovin: ["value", "currency", ...itemFields, "transaction_id", "shipping", "tax", "is_new_customer", "user_data.email", "user_data.user_id"],
};

// This function is also embedded in the ES5 cell editor. Keep it self-contained.
export function pixelFieldIssue(
  kind: unknown, event: unknown, fields: ReadonlyArray<{ name?: unknown; group?: unknown; source?: unknown }>,
): string | undefined {
  if (kind !== "google_ads" && kind !== "applovin") return;
  var mapped: Record<string, boolean> = Object.create(null);
  var itemRows: string[] = [];
  for (var i = 0; i < fields.length; i++) {
    var field = fields[i];
    if (!field || typeof field.name !== "string" || field.group === "user" || field.group === "user_data") continue;
    var source = field.source;
    var constant = source && typeof source === "object" && "const" in source ? source.const : undefined;
    mapped[field.name] = typeof constant !== "string" || constant.trim().length > 0;
    var item = /^(items\[\d+\])\.(item_id|item_name|price|quantity)$/.exec(field.name);
    if (item) itemRows.push(item[1]!);
  }
  var missing: string[] = [];
  if ((kind === "google_ads" || event === "purchase") && !mapped.transaction_id) missing.push("a transaction ID");
  if (kind === "applovin") {
    if (!mapped.value) missing.push("a value");
    if (!mapped.currency) missing.push("a currency");
    if (event !== "page_view") {
      var missingId = !mapped.items && itemRows.length === 0;
      for (var row = 0; row < itemRows.length; row++) {
        // An explicit item ID overrides the ID from a picked list, including a blank fixed ID.
        var id = mapped[itemRows[row] + ".item_id"];
        if (id === false || (!mapped.items && !id)) missingId = true;
      }
      if (missingId) missing.push("an item ID for each item");
    }
  }
  if (missing.length) return "For " + (kind === "google_ads" ? "Google Ads" : "AppLovin") + ", choose " + missing.join(", ") + ".";
}

// Google Ads requires a confirmed first plan purchase (analytics.ts:446–448). AppLovin uses the same check (574–576).
const firstPlanPurchase = { ...nonReturningPlanPurchase, first_purchase_only: true };
const pixelCharge = [moment("transaction_id"), moment("value", "amount"), moment("currency")];
const itemQuantity = fixed("items[0].quantity", 1);

function axonPlan(event: string): WalkCell {
  return walkCell(event, [
    moment("items[0].item_id", "plan_id"), moment("items[0].item_name", "plan_type"),
    ready("items[0].price", "price"), itemQuantity, ready("value", "price"), ready("currency"),
  ]);
}

export const PIXEL_WALK: Record<PixelKind, WalkPlan> = {
  google_ads: {
    purchase: [walkCell("DQO-CI2ym_EcEOTsv8NE", [...pixelCharge, ready("user_data.email_address", "account_email")], firstPlanPurchase)],
  },
  applovin: {
    paywall_seen: [axonPlan("view_item")],
    plan_picked: [axonPlan("add_to_cart")],
    checkout_opened: [axonPlan("begin_checkout")],
    purchase: [walkCell("purchase", [
      ...pixelCharge, moment("items[0].item_id", "plan_id"), moment("items[0].item_name", "plan_type"),
      moment("items[0].price", "amount"), itemQuantity, fixed("shipping", 0), fixed("tax", 0), fixed("is_new_customer", true),
      ready("user_data.email", "account_email"), ready("user_data.user_id", "app_user_id"),
    ], firstPlanPurchase)],
  },
};

const contactAnswers: Record<string, string> = {
  primaryGoal: "primary_goal", mainBarrier: "main_barrier", rewardPreference: "reward_preference", activityLevel: "activity",
  walkingHistory: "walking_history", sleepQuality: "sleep", motivation: "motivation", commitment: "commitment_check",
};
const answerWords: Record<string, string> = {
  confidence: "feel confident in your own skin", health_energy: "boost your energy and improve your health",
  clothes_fit: "fit into your favorite clothes again", sleep_stress: "sleep better and reduce stress",
  lose_motivation: "losing motivation", no_results_fast: "not seeing results fast enough", too_busy: "being too busy",
  uncertainty: "not knowing where to start", starbucks: "a Starbucks gift card", amazon: "an Amazon gift card",
  nike: "a Nike gift card", surprise: "a surprise reward", community: "Supportive community", gift_cards: "Earning gift cards",
  guidance: "Personalized guidance", all: "All of the above", absolutely: "Yes, I can do that!", think_so: "I think so",
  not_sure: "I'm not sure yet", sedentary: "Mostly sitting", light: "Light activity", active: "Regularly active",
  never: "Not really", lapsed: "I used to, but stopped", occasionally: "Sometimes", regularly: "Yes, almost daily",
  drained: "I wake up exhausted", wake_during_night: "I wake up a lot", struggle_to_sleep: "I struggle to fall asleep",
  refreshed: "I sleep great", ok: "I sleep okay", knee_pain: "Knee or joint pain", back_pain: "Back pain",
  foot_pain: "Foot or ankle issues", none: "None",
};
const loopsLocale = [fixed("funnelSource", funnelSource, "contact"), ready("funnelLocale", "language", "contact")];
const jpOnlyLocale = loopsLocale.map(field => ({ ...field, group: "custom" as const }));
const contactEmail = ready("email", "account_email", "contact", normalized);
const contactNames = [moment("email", "email", "contact", normalized), moment("firstName", "first_name", "contact"),
  answer("lastName", "last_name", "contact")];
const needsEmail: CellRules = { require: ["email"] };
const loopsWalk: WalkPlan = {
  email_given: [walkCell("lead_captured", [moment("email", "email", "contact", normalized), answer("firstName", "first_name", "contact"),
    ...loopsLocale, ...Object.entries(contactAnswers).map(([name, question]) => answer(name, question, "contact")),
    answer("ageGroup", "age", "contact"), answer("physicalBarriers", "physical_barriers", "contact"),
    answer("weight", "current_weight", "contact", ["number"]), answer("weightGoal", "goal_weight", "contact", ["number"]),
    picked("weightToLose", "calc:weight_to_lose_kg", "contact", ["number"]),
    ready("weightUnit", "unit_current_weight", "contact", [{ default: "kg" }]), answer("targetDate", "target_date", "contact"),
    ...utmKeys.map(key => ready("utm" + key[0]!.toUpperCase() + key.slice(1), "ad_first_" + key, "contact")),
    fact("submissionId", "event_id"), fixed("quizCompleted", true), fact("captureDate", "ts_iso")],
    { ...needsEmail, new_accounts_only: true })],
  purchase: [walkCell("planPurchased", [contactEmail, fixed("hasPurchased", true, "contact"), moment("planType", "plan_type", "contact"),
    fixed("funnelStage", "customer", "contact"), fixed("userGroup", "customer", "contact"), ...loopsLocale,
    moment("planName", "plan_name"), moment("amount"), moment("planType", "plan_type"), moment("provider")], { ...needsEmail, ...planOnly })],
  account_made: ["nameCaptured", "accountCreated"].map(name => walkCell(name, [...contactNames, ...jpOnlyLocale], needsEmail)),
  addon_accepted: [
    walkCell("coachingPurchased", [contactEmail, fixed("hasCoaching", true, "contact"), fixed("coaching", "yes", "contact"),
      ...loopsLocale, moment("amount")], { ...needsEmail, ...coachingScreen }),
    walkCell("acceleratorPurchased", [contactEmail, fixed("hasAccelerator", true, "contact"), moment("addOn", "addon_name", "contact"),
      ...loopsLocale, moment("amount"), moment("selectedOption", "addon_name")], { ...needsEmail, ...acceleratorScreen }),
  ],
  addon_declined: [walkCell("coachingSkipped", [contactEmail, fixed("coaching", "no", "contact"), ...jpOnlyLocale],
    { ...needsEmail, ...coachingScreen }),
  walkCell("acceleratorSkipped", [contactEmail, fixed("addOn", "none", "contact"), ...jpOnlyLocale], { ...needsEmail, ...acceleratorScreen })],
};

function asWords(value: string): string {
  return Object.prototype.hasOwnProperty.call(answerWords, value) ? answerWords[value]! : value;
}
function loopsEnvelope(ctx: EventContext, groups: Groups, cell: Cell): object {
  const contact = { ...groups.contact }, event = { ...groups.event };
  if (cell.fields.some(f => f.name === "funnelLocale" && f.group === "contact" && picks(f, "ready:language"))) {
    contact.funnelLocale = walkLocale(contact.funnelLocale);
  }
  if (walkLocale(groups.custom.funnelLocale) === "jp") {
    contact.funnelLocale ??= "jp";
    contact.funnelSource ??= groups.custom.funnelSource;
  }
  if (contact.funnelLocale === "es" && contact.funnelSource === funnelSource) contact.funnelSource = "Join-funnel-es";
  if (cell.event === "lead_captured") {
    for (const name of Object.keys(contactAnswers)) {
      if (typeof contact[name] === "string") contact[name] = asWords(contact[name]);
    }
    if (Array.isArray(contact.physicalBarriers)) {
      const words = contact.physicalBarriers.map(item => asWords(String(item))).join(", ");
      if (words) contact.physicalBarriers = words;
      else delete contact.physicalBarriers;
    }
    const pounds = ["lb", "lbs", "alt"].includes(String(contact.weightUnit));
    if (contact.weightUnit !== undefined) contact.weightUnit = pounds ? "lb" : "kg";
    for (const name of ["weight", "weightGoal", "weightToLose"]) {
      const kg = contact[name];
      if (typeof kg === "number") contact[name] = Math.round(kg * (pounds ? 2.205 : 1));
    }
    if (event.submissionId === ctx.envelope.event_id) {
      event.submissionId = ctx.envelope.ts + "-" + ctx.envelope.event_id.replace(/-/g, "").slice(0, 8);
    }
  }
  return { ...contact, email: contact.email ?? event.email, eventName: cell.event, eventProperties: event };
}

const profileFields = [
  answer("height", "height"), answer("heightUnit", "height_unit"), answer("weight", "current_weight"),
  answer("originWeight", "current_weight"), answer("weightUnit", "weight_unit"), picked("age", "calc:age"),
  ...Object.entries(contactAnswers).map(([name, question]) => answer(name, question)), answer("physicalBarriers", "physical_barriers"),
  answer("targetDate", "target_date"), fixed("funnelSource", funnelSource), ...firstUtms, ready("metaFbp", "fbp"), ready("metaFbc", "fbc"),
];
const accountNames = [answer("firstName", "first_name"), answer("lastName", "last_name")];
const profileGoal = answer("goal", "goal_weight");
// The initial walk save uses weightGoal and ageGroup. The account form uses goal and the entered names.
const afterRegistration = [...profileFields, answer("weightGoal", "goal_weight"), answer("ageGroup", "age")];
const accountOps: NonNullable<L11Preset["operations"]> = {
  register: { method: "POST", path: "/auth/register", fields: [moment("email", "email", undefined, normalized), fixed("name", ""),
    ready("referralCode", "link_referral_code")] },
  profile: { method: "PUT", path: "/users/profile", fields: [...profileFields, ...accountNames, profileGoal] },
  checkout_opened: { method: "POST", path: "/users/checkout-opened", fields: utmKeys.map(key => ready("visit.utm_" + key, "ad_first_" + key)) },
  set_password: { method: "PUT", path: "/users/profile", fields: [...profileFields, ...accountNames, profileGoal, answer("email"), answer("password")] },
};
function accountCell(op: AccountOp, rules: CellRules = {}, fields = accountOps[op].fields): WalkCell {
  return { event: "", op, fields, rules };
}
function postJson(url: string): WebSpec {
  return { method: "POST", url, headers: [], body: "json" };
}

export const PRESETS: Record<PresetKey, L11Preset> = {
  amplitude: {
    key: "amplitude", kind: "web", label: "Amplitude", help: "Send events and update visitor profiles in Amplitude.",
    defaults: postJson("https://api2.amplitude.com/2/httpapi"), groups: ["event", "user", "set", "set_once", "unset", "custom"],
    keyFields: [{ name: "api_key", label: "Amplitude API key" }], defaultCells: amplitudeWalk,
    envelope: amplitudeEnvelope, testMark: markAmplitude,
  },
  facebook_server: {
    key: "facebook_server", kind: "facebook", label: "Facebook", help: "Send events to the Facebook pixels you choose.",
    defaults: postJson("https://graph.facebook.com"), facebook: { pixel_ids: [], browser: true, server: true, api_version: "v20.0" },
    groups: ["user_data", "custom"], keyFields: [{ name: "capi_token", label: "Access token" }, { name: "test_event_code", label: "Test event code" }],
    defaultCells: facebookWalk, envelope: facebookEnvelope, testMark: body => ({ ...body, test_event_code: "{{vault:test_event_code}}" }),
  },
  ga4_server: {
    key: "ga4_server", kind: "web", label: "Google Analytics (server)", help: "Send events to your Google Analytics collection address.",
    defaults: { method: "POST", url: "", body: "query", headers: [{ name: "Content-Type", value: "text/plain;charset=UTF-8" }] },
    groups: ["event", "custom"], keyFields: [], defaultCells: analyticsPlan("ga4_server"), envelope: ga4Envelope,
    testMark: body => ({ ...body, _dbg: "1" }),
  },
  loops: {
    key: "loops", kind: "web", label: "Loops", help: "Update a contact and send an event to Loops.",
    defaults: { ...postJson("https://app.loops.so/api/v1/events/send"), test_addresses_only: false,
      headers: [{ name: "Authorization", value: "Bearer {{vault:api_key}}" }] },
    groups: ["contact", "event", "custom"], keyFields: [{ name: "api_key", label: "Loops API key" }], defaultCells: loopsWalk, envelope: loopsEnvelope,
  },
  app_account: {
    key: "app_account", kind: "app_account", label: "App account", help: "Create an app account, save answers, record checkout and set a password.",
    defaults: postJson(""), groups: [], keyFields: [], operations: accountOps, envelope: () => [],
    defaultCells: {
      email_given: [accountCell("register", { ...needsEmail, on_existing: "reset_password" }), accountCell("profile", {}, afterRegistration)],
      checkout_opened: [accountCell("checkout_opened")],
      // Walk 6620ff0 controller.ts:3245–3256 saves on submit and announces account creation after success.
      button_tapped: [accountCell("set_password", { ...perPage, require: ["password"] })],
    },
  },
};
