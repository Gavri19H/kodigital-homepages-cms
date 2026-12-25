import { isAnswered } from "../../../runtime/dependencies";
import { ECOMMERCE_REF, ecommerceOf } from "../shared/ecommerce";
import { splitName } from "../shared/picks";
import type { ProjectedCell, PublicConnectorsPlan } from "../shared/project";
import type { Runners } from "./core";
import { googleWithoutPersonalData } from "../../../google-address";
import { partnerAddress, partnerRule, partnerValues } from "./page-address";
import { pickBrowserTemplate } from "./picks";

type Context = Parameters<Runners["pixel"]>[1];
type Field = NonNullable<ProjectedCell["f"]>[number];
type Fields = Record<string, unknown>;
type VendorCall = (...args: unknown[]) => void;
type Bootstrap = VendorCall & { callMethod?: VendorCall; performOperation?: VendorCall };
type PixelWindow = Window & {
  fbq?: Bootstrap;
  _fbq?: Bootstrap;
  gtag?: VendorCall;
  dataLayer?: unknown[];
  axon?: Bootstrap;
};

const matchingKeys = ["em", "fn", "ln", "ph", "external_id"];
const customKeys = [
  "value", "currency", "content_name", "content_ids", "content_type", "order_id",
  "transaction_id", "predicted_ltv", "actual_amount", "ltv_model",
];

function trimmed(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value !== "number" && !trimmed(value)) return;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function resolveField(field: Field, ctx: Context, fbMatching: boolean): unknown {
  const source = field.s;
  let value: unknown;
  if ("template" in source) {
    value = pickBrowserTemplate(source, ctx.values);
  } else if ("const" in source) {
    value = source.const;
  } else if ("event" in source) {
    switch (source.event) {
      case "event_id": value = ctx.eventId; break;
      case "ts_ms": value = Date.now(); break;
      case "page_url": value = partnerAddress(window.location.href); break;
    }
  }
  for (const transform of field.t ?? []) {
    if (value === undefined) return undefined;
    switch (transform) {
      case "lower": value = String(value ?? "").toLowerCase(); break;
      case "upper": value = String(value ?? "").toUpperCase(); break;
      case "trim": if (typeof value === "string") value = value.trim(); break;
      case "text": value = String(value ?? ""); break;
      case "number": value = finiteNumber(value); break;
      case "first_word":
      case "after_first_word": value = splitName(value, transform); break;
      case "sha256": if (fbMatching) break; return undefined;
      default: return undefined;
    }
  }
  return value;
}

// D11: each script this pack added, keyed by address: undefined while loading, then its load (true) / error (false).
const scripts = new Map<string, boolean | undefined>();
function loadScript(src: string) {
  if (document.querySelector('script[src="' + src + '"]')) return;
  const script = document.createElement("script");
  script.async = true;
  script.setAttribute("src", src);
  scripts.set(src, undefined);
  script.addEventListener("load", () => scripts.set(src, true));
  script.addEventListener("error", () => scripts.set(src, false));
  document.head.appendChild(script);
  return script;
}

// Browser notes: cells whose vendor was really called, waiting for their script to settle.
// They ride the next server POST that already happens (core.ts deliver); no request of their own.
const NOTE_LIMIT = 50;
const NOTES_KEPT = 4 * NOTE_LIMIT;
const notes: Array<{ k: string; m: string; src: string }> = [];
function note(cell: ProjectedCell, ctx: Context, src: string) {
  // A script this pack did not add (a page's own tag) cannot be observed: no note.
  if (!ctx.moment || !scripts.has(src)) return;
  notes.push({ k: cell.k, m: ctx.moment, src });
  if (notes.length > NOTES_KEPT) notes.shift();
}

export function drainNotes(): Array<{ k: string; m: string; a: boolean }> {
  const settled: Array<{ k: string; m: string; a: boolean }> = [];
  for (let i = 0; i < notes.length && settled.length < NOTE_LIMIT;) {
    const { k, m, src } = notes[i]!;
    const a = scripts.get(src);
    if (a === undefined) { i++; continue; }
    settled.push({ k, m, a });
    notes.splice(i, 1);
  }
  return settled;
}

// Both SDKs drain real arguments objects, then install their dispatch method
// on the bootstrap function so callers holding it can continue to use it.
function bootstrap(method: "callMethod" | "performOperation", queue: IArguments[]): Bootstrap {
  const call: Bootstrap = function (...args) {
    if (call[method]) call[method]!(...args);
    else queue.push(arguments);
  };
  return call;
}

const FACEBOOK_SCRIPT = "https://connect.facebook.net/en_US/fbevents.js";
const facebookIds = new Set<string>();
let processingOptionsSet = false;
function facebook(win: PixelWindow, ids: string[], event: string, eventId: string, fields: Fields, user: Fields) {
  if (!win.fbq) {
    const queue: IArguments[] = [];
    const fbq = bootstrap("callMethod", queue);
    Object.assign(fbq, { push: fbq, loaded: true, version: "2.0", queue });
    loadScript(FACEBOOK_SCRIPT);
    win.fbq = fbq;
    win._fbq ??= fbq;
  }
  if (!processingOptionsSet) {
    win.fbq("dataProcessingOptions", []);
    processingOptionsSet = true;
  }
  const matching: Fields = {};
  for (const key of matchingKeys) {
    const value = trimmed(user[key]);
    if (value) matching[key] = value.toLowerCase();
  }
  const hasMatching = Object.keys(matching).length > 0;
  // Keep the live key order first. Older cells can have matching fields in the default group.
  const custom = Object.fromEntries([...customKeys, ...Object.keys(fields)]
    .filter(key => fields[key] !== undefined && !matchingKeys.includes(key))
    .map(key => [key, fields[key]]));
  const fired: string[] = [];
  for (const id of new Set(ids)) {
    try {
      const first = !facebookIds.has(id);
      if (first) win.fbq("set", "autoConfig", false, id);
      if (first || hasMatching) {
        win.fbq("init", id, matching);
        facebookIds.add(id);
      }
      win.fbq("trackSingle", id, event, custom, { eventID: eventId });
      fired.push(id);
    } catch { /* Other pixels can still receive their copy of this event. */ }
  }
  return fired;
}

// Whole-list picks and individual cart fields can be combined in the same cell.
function commerceItems(fields: Fields, axonValue?: number): Fields[] | undefined {
  const rows: Record<string, Fields> = Object.create(null);
  if (Array.isArray(fields.items)) fields.items.forEach((item, i) => { rows[i] = { ...item }; });
  for (const [name, value] of Object.entries(fields)) {
    const path = /^items\[(\d+)\]\.(item_id|item_name|price|quantity)$/.exec(name);
    if (path) (rows[path[1]!] ??= {})[path[2]!] = value;
  }
  const items: Fields[] = [];
  for (const row of Object.values(rows)) {
    const itemId = trimmed(row.item_id);
    if (!itemId) return;
    const item: Fields = { item_id: itemId };
    const name = trimmed(row.item_name);
    if (name) item.item_name = name;
    const price = finiteNumber(row.price) ?? axonValue;
    const quantity = finiteNumber(row.quantity) ?? (axonValue === undefined ? undefined : 1);
    if (price !== undefined) item.price = price;
    if (quantity !== undefined) item.quantity = quantity;
    items.push(item);
  }
  return items.length ? items : undefined;
}

const googleTags = new Set<string>();
const googleScript = (tag: string) => "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(tag);
function googleAds(win: PixelWindow, tag: string, label: string, fields: Fields, user: Fields, props: Fields): boolean {
  const transaction = trimmed(fields.transaction_id);
  if (!transaction) return false;
  win.dataLayer ??= [];
  win.gtag ??= function () { win.dataLayer!.push(arguments); };
  if (!googleTags.has(tag)) {
    loadScript(googleScript(tag));
    win.gtag("js", new Date());
    googleWithoutPersonalData(win, partnerRule(), win.gtag);
    win.gtag("config", tag, { send_page_view: false });
    googleTags.add(tag);
  }
  const payload: Fields = { send_to: tag + "/" + label, transaction_id: transaction };
  const amount = finiteNumber(fields.value);
  if (amount !== undefined) payload.value = amount;
  const items = commerceItems(fields);
  if (items) payload.items = items;
  const currency = trimmed(fields.currency);
  if (currency) payload.currency = currency.toUpperCase();
  const email = trimmed(user.email_address);
  if (email) payload.user_data = { email_address: email.toLowerCase() };
  win.gtag("event", "conversion", payload);
  if (props.google_conversion === "withheld_unknown") props.google_conversion = "sent";
  return true;
}

// The live Axon connector's accepted ISO 4217 currencies, including funds.
const currencies = new Set((
  "AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BOV BRL BSD BTN BWP BYN BZD " +
  "CAD CDF CHE CHF CHW CLF CLP CNY COP COU CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP " +
  "GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS " +
  "KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR " +
  "MWK MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB " +
  "RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD " +
  "TWD TZS UAH UGX USD USN UYI UYU UYW UZS VED VES VND VUV WST XAD XAF XAG XAU XBA XBB XBC XBD " +
  "XCD XCG XDR XOF XPD XPF XPT XSU XUA YER ZAR ZMW ZWG"
).split(" "));

const AXON_SCRIPT = "https://s.axon.ai/pixel.js";
const axonKeys = new Set<string>();
function appLovin(win: PixelWindow, key: string, event: string, fields: Fields, user: Fields, props: Fields): boolean {
  const code = trimmed(fields.currency);
  if (!code || !/^[A-Za-z]{3}$/.test(code)) return false;
  const currency = code.toUpperCase();
  const value = finiteNumber(fields.value);
  if (!currencies.has(currency) || value === undefined || value < 0) return false;
  const payload: Fields = { value, currency };
  const purchase = event === "purchase";
  if (event !== "page_view") {
    const items = commerceItems(fields, value);
    if (!items) return false;
    // Walk 6620ff0 analytics.ts:587–589,609. Checkout publishes the receipt's planType as plan_type.
    const contentName = purchase ? trimmed(props.content_name) : undefined;
    const planId = (purchase ? trimmed(props.planId) : undefined) ?? trimmed(props.plan_id) ?? contentName;
    const planItem = items.length === 1 ? items[0] : items.find(item => item.item_id === planId);
    if (planItem && !planItem.item_name) {
      const planType = (purchase ? trimmed(props.planType) : undefined) ?? trimmed(props.plan_type);
      const name = planType ?? contentName?.match(/^plan_(.+)$/u)?.[1];
      if (name) planItem.item_name = name;
    }
    payload.items = items;
  }
  if (purchase) {
    const transaction = trimmed(fields.transaction_id);
    if (!transaction) return false;
    const flag = trimmed(fields.is_new_customer)?.toLowerCase();
    const newCustomer = flag === "false" || flag === "true" ? flag === "true" : fields.is_new_customer;
    Object.assign(payload, {
      transaction_id: transaction, shipping: finiteNumber(fields.shipping) ?? 0, tax: finiteNumber(fields.tax) ?? 0,
      is_new_customer: newCustomer ?? true,
    });
    const email = trimmed(user.email)?.toLowerCase();
    const userId = trimmed(user.user_id);
    const userData: Fields = {};
    if (email) userData.email = email;
    if (userId && userId.length >= 6) userData.user_id = userId;
    if (Object.keys(userData).length) payload.user_data = userData;
  }
  if (!win.axon) {
    const operationQueue: IArguments[] = [];
    const axon = bootstrap("performOperation", operationQueue);
    Object.assign(axon, { operationQueue, ts: Date.now(), eventKey: key });
    loadScript(AXON_SCRIPT);
    win.axon = axon;
  }
  if (!axonKeys.has(key)) {
    win.axon("init", key);
    axonKeys.add(key);
  }
  win.axon("track", event, payload);
  return true;
}

type PixelEntry = NonNullable<PublicConnectorsPlan["px"]>[number];
type Vendor = any;
const pixelGlobals = new Set<string>();
const pixelIds = new Set<string>();

function send(vendor: Vendor, style: string, verb: string, args: unknown[]) {
  if (style === "fn") vendor(verb, ...args);
  else if (style === "method") vendor[verb](...args);
  else vendor.push(verb, ...args);
}

// One runner for every saved pixel connection: a stub that queues calls until the vendor script answers.
function customPixel(entry: PixelEntry, event: string, fields: Fields): boolean {
  const host = window as Vendor;
  const { global, style, init, track, dispatch, queue, version, id_key, name_var } = entry.call;
  if (!pixelGlobals.has(global)) {
    // Every setting that names a page global: never take a name the page already has (its own runtime, a handler
    // set to null, an inherited property) or the pixel's own global.
    if (global in host || (name_var !== undefined && (name_var === global || name_var in host))) return false;
    let stub: Vendor;
    if (style === "fn") {
      const calls: unknown[][] = [];
      // Real arrays: some scripts read the queue as arrays, the rest replay it with apply.
      stub = (...args: unknown[]) => { if (dispatch && stub[dispatch]) stub[dispatch](...args); else calls.push(args); };
      stub[queue ?? "queue"] = calls;
      if (version) stub.version = version;
    } else {
      stub = [];
      if (style === "method") for (const verb of [init, track]) if (verb) stub[verb] = (...args: unknown[]) => { [].push.call(stub, [verb, ...args] as never); };
    }
    host[global] = stub;
    if (name_var) host[name_var] = global;
    pixelGlobals.add(global);
  }
  const script = loadScript(entry.u);
  const key = global + " " + entry.id;
  if (!pixelIds.has(key)) {
    pixelIds.add(key);
    const q = host[global];
    if (style === "method") {
      // Record the id the way TikTok's base code does.
      (q._i ??= {})[entry.id] = Object.assign([], { _u: entry.u.split("?")[0] });
      (q._t ??= {})[entry.id] = Date.now();
      (q._o ??= {})[entry.id] = {};
    }
    if (style !== "push") { if (init) send(q, style, init, [entry.id]); }
    else if (init) script?.addEventListener("load", () => {
      if (typeof host[init] === "function") host[global] = new host[init]({ [id_key ?? "id"]: entry.id, q: host[global] });
    });
  }
  send(host[global], style, track, [event, { ...fields }]);
  return true;
}

export function runPixelCell(cell: ProjectedCell, ctx: Context): string[] {
  if (ctx.test || !cell.e || cell.c === "s" || cell.c === "app") return [];
  const read = partnerValues(ctx.values);
  ctx = { ...ctx, values: ref => ref === ECOMMERCE_REF ? read(ref) ?? ecommerceOf(ctx.props) : read(ref) };
  const { plan } = ctx;
  const win = window as PixelWindow;
  const fields: Fields = Object.create(null);
  const user: Fields = Object.create(null);
  const custom: Fields = Object.create(null);
  try {
    for (const field of cell.f ?? []) {
      const groupedUser = field.g === "user" || field.g === "user_data";
      const value = resolveField(field, ctx, cell.c === "fb" && groupedUser && matchingKeys.includes(field.n));
      if (value === undefined) continue;
      if (cell.c !== "fb" && field.n.startsWith("user_data.")) user[field.n.slice(10)] = value;
      else if (groupedUser) user[field.n] = value;
      else if (cell.c === "fb" && field.g === "custom") custom[field.n] = value;
      else if (cell.c !== "fb" || !field.g || field.g === "event") fields[field.n] = value;
    }
    if (cell.c === "fb") Object.assign(fields, custom);
    if (cell.r?.require?.some(name => !isAnswered(fields[name]) && !isAnswered(user[name.replace(/^user_data\./, "")]))) return [];
    if (cell.c === "fb" && plan.fb?.pixel_ids.length) {
      const fired = facebook(win, plan.fb.pixel_ids, cell.e, ctx.eventId, fields, user);
      if (fired.length) note(cell, ctx, FACEBOOK_SCRIPT);
      return fired;
    }
    if (cell.c === "gads" && plan.gads && googleAds(win, plan.gads.tag_id, cell.e, fields, user, ctx.props)) {
      note(cell, ctx, googleScript(plan.gads.tag_id));
    }
    if (cell.c === "al" && plan.al && appLovin(win, plan.al.event_key, cell.e, fields, user, ctx.props)) note(cell, ctx, AXON_SCRIPT);
    const pixel = cell.c === "px" ? plan.px?.find(entry => entry.c === cell.x) : undefined;
    if (pixel && customPixel(pixel, cell.e, fields)) note(cell, ctx, pixel.u);
  } catch { /* A refused SDK load or call leaves the purchase's delivery status intact. */ }
  return [];
}
