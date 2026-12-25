import { isAbsoluteHttpUrl } from "../../../../leadgen/validation";
import type { DynIssue, DynPaymentOffer } from "../registry";
import type { Product, ProductOffer } from "../shared/product-offer";
import { parseVarRef } from "../shared/variables";

export const PURCHASE_FACTS = [
  { id: "attempt_id", label: "Payment attempt id" },
  { id: "account_user_id", label: "Customer account id" },
  { id: "site_host", label: "Site domain" },
  { id: "ab_variant", label: "A/B version name" },
  { id: "utm_source", label: "Campaign source" },
  { id: "utm_medium", label: "Campaign medium" },
  { id: "utm_campaign", label: "Campaign name" },
  { id: "utm_content", label: "Campaign content" },
  { id: "utm_term", label: "Campaign search term" },
  { id: "fbp", label: "Facebook browser id" },
  { id: "fbc", label: "Facebook click id" },
  { id: "ttclid", label: "TikTok click id" },
  { id: "tiktok_event_id", label: "TikTok event id" },
  { id: "pinterest_event_id", label: "Pinterest event id" },
  { id: "card_funding", label: "Card funding type" },
  { id: "is_first_time", label: "First-time customer" },
  { id: "first_charge", label: "First charge" },
  { id: "regular_price", label: "Regular price" },
  { id: "applied_coupon_id", label: "Applied coupon id" },
  { id: "terms_accepted_at", label: "Time terms were accepted" },
  { id: "signup_ip", label: "IP address at sign-up" },
  { id: "visitor_id", label: "Visitor id" },
] as const;

export interface OfferLabel {
  name: string;
  source: { text: string } | { fact: (typeof PURCHASE_FACTS)[number]["id"] };
  on: Array<"customer" | "subscription" | "payment">;
}

/** PayPal and the choice layout are off unless set. */
export interface OfferWallets {
  apple_pay: boolean;
  google_pay: boolean;
  paypal?: boolean;
  /** Absent = wallets and card shown together; "choice" = one picked at a time, the first pre-selected. */
  layout?: "choice";
}

export interface OfferSettings {
  wallets: OfferWallets;
  currency: {
    code: string;
    show: "offer" | "visitor";
    rates: Array<{ country: string; currency: string; rate: number; decimals?: number }>;
  };
  labels: OfferLabel[];
  ltv: { enabled: boolean; url?: string; cache_seconds: number; timeout_ms: number };
  /** Off unless set: look up any code from the link as a Stripe promotion code. */
  promo_from_link?: boolean;
}

const productPaymentKeys = ["app_plan_id", "addon_route", "paypro_variant", "plan_type_label", "intro_provider_ref"] as const;
type ProductPaymentFields = Pick<Product, typeof productPaymentKeys[number]>;

export function productPaymentFields(product: ProductPaymentFields): ProductPaymentFields {
  return Object.fromEntries(productPaymentKeys
    .filter(key => product[key] !== undefined)
    .map(key => [key, product[key]]));
}

export interface OfferProduct extends ProductPaymentFields {
  id?: string;
  key?: string;
  name: string;
  kind: "subscription" | "one_time";
  addon: boolean;
  regular_cents: number;
  first_cents?: number;
  interval: { unit: "week" | "month" | "once"; count: number };
  renews_into?: string;
  trial_days?: number;
  provider_ref: string;
  labels: Array<{ name: string; text: string }>;
}

export interface OfferPriceItem {
  product: string;
  price_cents: number;
  provider_ref: string;
}

export interface OfferPriceList {
  id?: string;
  key?: string;
  name: string;
  kind: "sale" | "extra" | "code";
  label?: string;
  starts_at?: string;
  ends_at?: string;
  items: OfferPriceItem[];
}

export interface OfferCode {
  code: string;
  kind: "discount" | "referral";
  list?: string;
}

type PaymentSettings = NonNullable<DynPaymentOffer["payment_settings"]> & { test_user_ids?: string[] };

export interface OfferDoc extends Pick<ProductOffer, "provider" | "mode"> {
  id?: string;
  name: string;
  status?: "active" | "archived";
  products: OfferProduct[];
  price_lists: OfferPriceList[];
  codes: { from_link: boolean; items: OfferCode[] };
  settings: OfferSettings;
  payment_settings?: PaymentSettings;
  label_settings?: { static: Record<string, string>; ab_variant_var?: string };
}

export const PRODUCT_OFFER_KEY_SLOTS = {
  stripe: [
    { slot: "secret_key", label: "Stripe secret key" },
    { slot: "publishable_key", label: "Stripe publishable key" },
    { slot: "app_internal_key", label: "App internal key" },
  ],
  paypro: [
    { slot: "secret_key", label: "PayPro secret key" },
    { slot: "signing_key", label: "PayPro checkout signing key" },
    { slot: "app_internal_key", label: "App internal key" },
  ],
} as const;

/** Every other key comes from the payment provider and carries the name the provider gives it. */
export const isOwnKey = (slot: string): boolean => slot === "app_internal_key";
export const OWN_KEY_NOTE = "Made by us";

// RULING C-32: an offer can keep a key set per mode ("Keys for: Test / Live") next to the shared set. The mode's own
// key is "<mode>_<shared name>"; the checkout reads it for the offer's current mode, else the shared key
// (productOfferKeyGet in leadgen/dyn-vault.ts). Without a mode key the shared key serves both modes, as before.
export function productOfferKeyName<P extends OfferDoc["provider"]>(
  provider: P,
  slot: (typeof PRODUCT_OFFER_KEY_SLOTS)[P][number]["slot"],
  mode?: OfferDoc["mode"],
): string {
  const shared = isOwnKey(slot) ? slot : `${provider}_${slot}`;
  return mode ? productOfferModeKeyName(shared, mode) : shared;
}

/** C-32: the vault name of a mode's own key for a shared key name (e.g. "live_stripe_secret_key"). */
export function productOfferModeKeyName(shared: string, mode: OfferDoc["mode"]): string {
  return `${mode}_${shared}`;
}

export const DEFAULT_OFFER_SETTINGS: OfferSettings = {
  wallets: { apple_pay: false, google_pay: false },
  currency: { code: "USD", show: "offer", rates: [] },
  labels: [],
  ltv: { enabled: false, cache_seconds: 0, timeout_ms: 1000 },
};

/** Reserve the key so the next row in the same offer sees it. */
export function keyFromName(name: string, taken: Set<string>): string {
  const base = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_/, "").slice(0, 40).replace(/_$/, "") || "item";
  let key = base;
  for (let n = 2; taken.has(key); n++) {
    const suffix = `_${n}`;
    key = base.slice(0, 40 - suffix.length).replace(/_$/, "") + suffix;
  }
  taken.add(key);
  return key;
}

type Reader<T> = (value: unknown, path: string, issues: DynIssue[]) => T | undefined;
type Fields<T> = { [K in keyof T]-?: Reader<T[K]> };

function issue(issues: DynIssue[], path: string, message: string): undefined {
  issues.push({ path: path || "offer", code: "invalid_value", message });
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Copy only declared fields. Invalid siblings each get their own issue, while a
// missing object or list has a single issue at the point that needs fixing.
function record<T extends object>(
  message: string,
  fields: Fields<T>,
  check?: (row: Partial<T>, path: string, issues: DynIssue[]) => void,
): Reader<T> {
  return (value, path, issues) => {
    if (!isRecord(value)) return issue(issues, path, message);
    const before = issues.length;
    const row: Partial<T> = {};
    for (const key of Object.keys(fields) as Array<keyof T & string>) {
      const entry = fields[key](value[key], path ? `${path}.${key}` : key, issues);
      if (entry !== undefined) row[key] = entry;
    }
    check?.(row, path, issues);
    // Every required reader above reports an issue for an absent field.
    return issues.length === before ? row as T : undefined;
  };
}

function list<T>(message: string, read: Reader<T>, requireOne = false): Reader<T[]> {
  return (value, path, issues) => {
    if (!Array.isArray(value) || (requireOne && value.length === 0)) return issue(issues, path, message);
    const rows: T[] = [];
    for (const [index, entry] of value.entries()) {
      const row = read(entry, `${path}[${index}]`, issues);
      if (row !== undefined) rows.push(row);
    }
    return rows;
  };
}

function optional<T>(read: Reader<T>): Reader<T | undefined> {
  return (value, path, issues) => value === undefined ? undefined : read(value, path, issues);
}

function defaulted<T>(read: Reader<T>, fallback: T): Reader<T> {
  return (value, path, issues) => value === undefined ? fallback : read(value, path, issues);
}

function text(message: string, accepts?: (value: string) => boolean): Reader<string> {
  return (value, path, issues) =>
    typeof value === "string" && (!accepts || accepts(value)) ? value : issue(issues, path, message);
}

function limitedText(message: string, max: number): Reader<string> {
  return text(message, value => Array.from(value).length <= max);
}

function choice<const T extends string>(options: readonly T[], message: string): Reader<T> {
  return (value, path, issues) => options.find(option => option === value) ?? issue(issues, path, message);
}

function toggle(message: string): Reader<boolean> {
  return (value, path, issues) => typeof value === "boolean" ? value : issue(issues, path, message);
}

function integer(message: string, min: number, max = Number.MAX_SAFE_INTEGER): Reader<number> {
  return (value, path, issues) =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max
      ? value : issue(issues, path, message);
}

function unique(read: Reader<string>, message: string, fold?: (value: string) => string): Reader<string> {
  const seen = new Set<string>();
  return (value, path, issues) => {
    const result = read(value, path, issues);
    if (result === undefined) return undefined;
    const key = fold ? fold(result) : result;
    if (seen.has(key)) return issue(issues, path, message);
    seen.add(key);
    return result;
  };
}

const name = text("Enter a name between 1 and 80 characters.", s => s.trim() !== "" && Array.from(s).length <= 80);
const labelName = text(
  "Use 1 to 64 letters, numbers, dots, dashes or underscores for the label name.",
  s => /^[A-Za-z0-9_.-]{1,64}$/.test(s),
);
const key = text("Choose a valid entry from this offer.", s =>
  s.startsWith("new_") ? s.length > 4 : /^[a-z0-9_]{1,40}$/.test(s));
const price = integer("Enter a price in whole cents, zero or more.", 0);
const providerRef = text("Enter the payment provider’s reference as text.");
const labelText = text("Enter the label value as text.");
const currencyCode = text("Enter a three-letter currency code in capitals.", s => /^[A-Z]{3}$/.test(s));

function savedId(prefix: string, message: string): Reader<string> {
  return text(message, s => s.startsWith(prefix) && s.length > prefix.length);
}

// A calendar date denotes UTC midnight. A time must include the UTC offset.
const date = text("Enter a valid date in UTC.", s => {
  if (!/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|\+00:00))?$/.test(s)) return false;
  const ms = Date.parse(s);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s.slice(0, 10);
});

function endsAfter(start: string, end: string): boolean {
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  if (endMs !== startMs) return endMs > startMs;
  // Date.parse truncates fractional seconds to milliseconds.
  const startDigits = start.match(/\.(\d+)/)?.[1] ?? "";
  const endDigits = end.match(/\.(\d+)/)?.[1] ?? "";
  const precision = Math.max(startDigits.length, endDigits.length);
  return endDigits.padEnd(precision, "0") > startDigits.padEnd(precision, "0");
}

function httpsAddress(s: string): boolean {
  if (!/^https:\/\//i.test(s) || /[\u0000-\u001f\u007f]/.test(s)) return false;
  try {
    return new URL(s).protocol === "https:";
  } catch {
    return false;
  }
}

const fact = choice(PURCHASE_FACTS.map(entry => entry.id), "Choose a purchase detail from the list.");

const labelSource: Reader<OfferLabel["source"]> = (value, path, issues) => {
  if (!isRecord(value) || Object.hasOwn(value, "text") === Object.hasOwn(value, "fact")) {
    return issue(issues, path, "Choose either fixed text or a purchase detail for the label.");
  }
  if (Object.hasOwn(value, "text")) {
    const result = labelText(value.text, `${path}.text`, issues);
    return result === undefined ? undefined : { text: result };
  }
  const result = fact(value.fact, `${path}.fact`, issues);
  return result === undefined ? undefined : { fact: result };
};

const offerLabel = record<OfferLabel>("Complete the purchase label.", {
  name: labelName,
  source: labelSource,
  on: list(
    "Choose at least one place to apply the label.",
    choice(["customer", "subscription", "payment"], "Apply the label to a customer, subscription or payment."),
    true,
  ),
});

const readLtv: Reader<OfferSettings["ltv"]> = (value, path, issues) => {
  const enabled = isRecord(value) && value.enabled === true;
  return record<OfferSettings["ltv"]>("Complete the lifetime value settings.", {
    enabled: toggle("Turn lifetime value lookup on or off."),
    url: enabled ? text("Enter an HTTPS address for lifetime value lookup.", httpsAddress)
      : optional(text("Enter the lifetime value address as text.")),
    cache_seconds: integer("Choose a cache time between 0 and 3600 seconds.", 0, 3600),
    timeout_ms: integer("Choose a wait time between 100 and 10000 milliseconds.", 100, 10000),
  })(value, path, issues);
};

const positiveRate: Reader<number> = (value, path, issues) =>
  typeof value === "number" && Number.isFinite(value) && value > 0
    ? value : issue(issues, path, "Enter an exchange rate greater than zero.");
const ownCurrencyRate = integer("A rate for the offer's own currency is always 1.", 1, 1);

function rateReader(offerCurrency: unknown): Reader<OfferSettings["currency"]["rates"][number]> {
  return (row, path, issues) => {
    const sameCurrency = typeof offerCurrency === "string" && isRecord(row) && row.currency === offerCurrency;
    return record<OfferSettings["currency"]["rates"][number]>("Complete the exchange rate for this country.", {
      country: text("Enter a two-letter country code in capitals.", s => /^[A-Z]{2}$/.test(s)),
      currency: currencyCode,
      rate: sameCurrency ? ownCurrencyRate : positiveRate,
      decimals: optional(integer("Choose between 0 and 4 decimal places.", 0, 4)),
    })(row, path, issues);
  };
}

const settings = record<OfferSettings>("Complete the offer settings.", {
  wallets: record<OfferSettings["wallets"]>("Choose which wallets to offer.", {
    apple_pay: toggle("Turn Apple Pay on or off."),
    google_pay: toggle("Turn Google Pay on or off."),
    paypal: optional(toggle("Turn PayPal on or off.")),
    layout: optional(choice(["choice"], "Show the payment methods together or as a choice.")),
  }),
  currency: (value, path, issues) => record<OfferSettings["currency"]>("Complete the currency settings.", {
    code: currencyCode,
    show: choice(["offer", "visitor"], "Show the offer currency or the visitor’s currency."),
    rates: list("Enter the exchange rates as a list.", rateReader(isRecord(value) ? value.code : undefined)),
  })(value, path, issues),
  labels: list("Enter the purchase labels as a list.", offerLabel),
  ltv: readLtv,
  promo_from_link: optional(toggle("Turn promotion codes from the link on or off.")),
});

const paymentSettings = record<PaymentSettings>("Complete the payment settings.", {
  plan_source: defaulted(choice(["app_account", "offer"], "Choose plans from the app account or this offer."), "offer"),
  identity: defaulted(choice(["app_account", "email"], "Identify the buyer by app account or email."), "email"),
  app_api_base: optional(text("Enter an absolute HTTP or HTTPS address for the app API.", isAbsoluteHttpUrl)),
  test_user_ids: optional(list("Enter the PayPro test user IDs as a list.", text("Enter the test user ID as text."))),
  ltv: optional(record<NonNullable<PaymentSettings["ltv"]>>("Complete the lifetime value settings for payments.", {
    enabled: toggle("Turn payment lifetime value lookup on or off."),
    url: optional(text("Enter an absolute HTTP or HTTPS address for lifetime value lookup.", isAbsoluteHttpUrl)),
  })),
  predicted_value_var: optional(text("Choose an answer, ready variable or calculation for the predicted value.", value => {
    const ref = parseVarRef(value);
    return ref !== null && ref.kind !== "timer";
  })),
  paypro: optional(record<NonNullable<PaymentSettings["paypro"]>>("Complete the PayPro checkout settings.", {
    delivery: choice(["iframe", "redirect"], "Choose an embedded checkout or a redirect for PayPro."),
    page_template: optional(text("Enter the PayPro page template as text.")),
    parent_domain: optional(text("Enter the PayPro parent domain as text.")),
  })),
  fallback_offer_id: optional(savedId("lgpo_", "Choose a saved product offer for the fallback.")),
});

const staticLabelValue = limitedText("Enter a label value of up to 500 characters.", 500);
const staticLabels: Reader<Record<string, string>> = (value, path, issues) => {
  if (!isRecord(value)) return issue(issues, path, "Enter the fixed purchase labels as names and values.");
  const labels: Record<string, string> = {};
  for (const [name, entry] of Object.entries(value)) {
    const entryPath = `${path}.${name}`;
    if (!/^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(name)) {
      issue(issues, entryPath, "Start the label name with a letter and use up to 48 letters, numbers or underscores.");
    } else {
      const label = staticLabelValue(entry, entryPath, issues);
      if (label !== undefined) labels[name] = label;
    }
  }
  return labels;
};

const labelSettings = record<NonNullable<OfferDoc["label_settings"]>>("Complete the purchase label settings.", {
  static: staticLabels,
  ab_variant_var: optional(text("Choose a variable for the A/B version.", value => parseVarRef(value) !== null)),
});

const readInterval: Reader<OfferProduct["interval"]> = (value, path, issues) => {
  const once = isRecord(value) && value.unit === "once";
  return record<OfferProduct["interval"]>("Choose the billing interval.", {
    unit: choice(["week", "month", "once"], "Choose weekly, monthly or one-time billing."),
    count: once ? integer("Use 1 for a one-time payment.", 1, 1)
      : integer("Choose a billing interval between 1 and 52.", 1, 52),
  })(value, path, issues);
};

const productLabel = record<OfferProduct["labels"][number]>("Complete the product label.", {
  name: labelName, text: labelText,
});

function productReader(productReference: Reader<string>): Reader<OfferProduct> {
  return record<OfferProduct>("Complete the product details.", {
    id: optional(unique(savedId("lgpi_", "Choose a saved product."), "Choose each saved product only once.")),
    key: optional(unique(key, "Each product needs a different reference.")),
    name,
    kind: choice(["subscription", "one_time"], "Choose a subscription or a one-time product."),
    addon: toggle("Choose whether this product is an add-on."),
    regular_cents: price,
    first_cents: optional(price),
    interval: readInterval,
    renews_into: optional(productReference),
    trial_days: optional(integer("Enter the trial length in whole days, zero or more.", 0)),
    provider_ref: providerRef,
    labels: list("Enter the product labels as a list.", productLabel),
    intro_provider_ref: optional(providerRef),
    app_plan_id: optional(limitedText("Enter an app plan ID of up to 64 characters.", 64)),
    addon_route: optional(choice(["special", "feature_unlock"], "Choose a special add-on or a feature unlock.")),
    paypro_variant: optional(limitedText("Enter a PayPro variant of up to 32 characters.", 32)),
    plan_type_label: optional(limitedText("Enter a plan type label of up to 32 characters.", 32)),
  });
}

function priceListReader(productReference: Reader<string>): Reader<OfferPriceList> {
  // A product can occur once in each list. Give each list its own set.
  const items: Reader<OfferPriceItem[]> = (value, path, issues) => list(
    "Enter the prices as a list.",
    record<OfferPriceItem>("Complete the price for this product.", {
      product: unique(productReference, "Enter just one price per product in this list."),
      price_cents: price,
      provider_ref: providerRef,
    }),
  )(value, path, issues);
  const readList = record<OfferPriceList>("Complete the price list.", {
    id: optional(unique(savedId("lgpr_", "Choose a saved price list."), "Choose each saved price list only once.")),
    key: optional(unique(key, "Each price list needs a different reference.")),
    name,
    kind: choice(["sale", "extra", "code"], "Choose a sale, extra or code price list."),
    label: optional(text("Enter the sale label as text.")),
    starts_at: optional(date),
    ends_at: optional(date),
    items,
  }, (row, path, issues) => {
    if (row.starts_at !== undefined && row.ends_at !== undefined && !endsAfter(row.starts_at, row.ends_at)) {
      issue(issues, `${path}.ends_at`, "End the sale after its start date.");
    }
  });
  return (value, path, issues) => {
    const row = isRecord(value) && value.kind !== "sale" ? { ...value, starts_at: undefined, ends_at: undefined } : value;
    return readList(row, path, issues);
  };
}

function referenceTo(
  rows: unknown, message: string, include?: (row: Record<string, unknown>) => boolean,
): Reader<string> {
  if (!Array.isArray(rows)) return text(message, s => s !== "");
  const keys = new Set<string>();
  for (const row of rows) {
    if (isRecord(row) && typeof row.key === "string" && row.key !== "" && (!include || include(row))) {
      keys.add(row.key);
    }
  }
  return text(message, s => keys.has(s));
}

// Mirror the billing shapes accepted by L10's requireConfirmablePlan.
function unsupportedBillingField(product: OfferProduct, renewal: OfferProduct | undefined, stripe: boolean) {
  const { unit, count } = product.interval;
  if (unit !== "week" || ![1, 4, 12].includes(count)) return "interval";
  if (count === 4) {
    // The payment step treats an explicit self-renewal as the same plan.
    if (renewal && renewal !== product) return "renews_into";
  } else {
    if (!renewal || renewal.addon || renewal.kind !== "subscription" ||
        renewal.interval.unit !== "week" || renewal.interval.count !== 4) return "renews_into";
    const planId = product.app_plan_id?.trim() ? product.app_plan_id : product.id;
    const renewalId = renewal.app_plan_id?.trim() ? renewal.app_plan_id : renewal.id;
    if (stripe && planId && planId === renewalId) return "renews_into";
  }
  const planType = count === 1 ? "1_week_trial" : `${count}_week`;
  if (stripe && product.plan_type_label !== undefined && product.plan_type_label !== planType) return "plan_type_label";
}

// The codes PayPro's checkout accepts in its link (developers.payproglobal.com, URL parameters).
const payproCurrencies = new Set(("AFN DZD AED ARS AMD AUD AZN BSD BHD BDT BBD BYN BZD BMD BOB BWP BRL GBP BND BGN CAD CVE KYD XOF CLP " +
  "COP CRC HRK CZK DKK DJF DOP XCD EGP EUR FJD GEL GTQ HNL HKD HUF ISK INR IDR ILS JOD KHR KZT KES BAM KRW KWD KGS LAK LBP MOP MKD MYR " +
  "MVR MXN MDL MNT MAD NAD TRY NZD NGN NOK OMR PKR PAB PGK PYG PEN PHP PLN QAR RON RUB SAR RSD SGD ZAR LKR SEK CHF TWD TZS THB TMT TTD " +
  "TND TJS UAH USD UYU UZS YER CNY JPY").split(" "));

// `couponRule: false` reads an offer as it was saved before the coupon rule (used only to tell an untouched Save).
export function validateOfferDoc(value: unknown, options: { couponRule?: boolean } = {}): { doc?: OfferDoc; issues: DynIssue[] } {
  const issues: DynIssue[] = [];
  if (!isRecord(value)) {
    issue(issues, "offer", "Enter the details for a product offer.");
    return { issues };
  }
  // Index the entire document before reading references, including unsaved rows.
  const productReference = referenceTo(value.products, "Choose a product from this offer.");
  // A missing or invalid list kind gets an issue on that list's own field.
  const codeListReference = referenceTo(value.price_lists, "Choose a code price list from this offer.",
    row => row.kind !== "sale" && row.kind !== "extra");
  const code = record<OfferCode>("Complete the discount or referral code.", {
    // SQLite's case-insensitive comparison folds ASCII letters.
    code: unique(text("Enter a discount or referral code using visible characters.", s => s.trim() !== "" && !s.includes("\0")),
      "Use each code only once in this offer.", s => s.replace(/[A-Z]/g, letter => letter.toLowerCase())),
    kind: choice(["discount", "referral"], "Choose a discount or referral code."),
    list: optional(codeListReference),
  });
  const doc = record<OfferDoc>("Enter the details for a product offer.", {
    id: optional(savedId("lgpo_", "Choose a saved product offer.")),
    name,
    provider: choice(["stripe", "paypro"], "Choose Stripe or PayPro."),
    mode: choice(["test", "live"], "Choose test or live mode."),
    status: optional(choice(["active", "archived"], "Choose an active or archived offer.")),
    products: list("Add at least one product to the offer.", productReader(productReference), true),
    price_lists: list("Enter the price lists for the offer.", priceListReader(productReference)),
    codes: record<OfferDoc["codes"]>("Complete the code settings.", {
      from_link: toggle("Choose whether to accept codes from the link."),
      items: list("Enter the discount and referral codes as a list.", code),
    }),
    settings,
    payment_settings: optional(paymentSettings),
    label_settings: optional(labelSettings),
  }, ({ products, provider, payment_settings, settings: read, price_lists }, _path, issues) => {
    if (provider === "paypro" && read?.promo_from_link) {
      issue(issues, "settings.promo_from_link", "Promotion codes from the link work only with Stripe offers.");
    }
    if (options.couponRule !== false && provider === "paypro" && read?.currency && !payproCurrencies.has(read.currency.code)) {
      issue(issues, "settings.currency.code", `PayPro doesn't charge in ${read.currency.code}. Choose another currency.`);
    }
    // The payment step charges a sale or extra price only through its coupon (l10/server/intent.ts readSelection).
    if (options.couponRule !== false && price_lists && Array.isArray(value.price_lists) && price_lists.length === value.price_lists.length) {
      const names = new Map((products ?? []).map(product => [product.key, product.name]));
      for (const [index, priceList] of price_lists.entries()) {
        if (priceList.kind !== "sale" && priceList.kind !== "extra") continue;
        for (const [at, item] of priceList.items.entries()) {
          if (item.provider_ref.trim()) continue;
          issue(issues, `price_lists[${index}].items[${at}].provider_ref`,
            `Enter the coupon ID for ${names.get(item.product) ?? item.product} in "${priceList.name}". Without it, buyers cannot pay this price.`);
        }
      }
    }
    // list() omits malformed rows. Wait for the full product list to keep issue paths at the submitted indices.
    if (!products || !Array.isArray(value.products) || products.length !== value.products.length) return;
    const byKey = new Map(products.map(product => [product.key, product]));
    for (const [index, product] of products.entries()) {
      const oneTime = product.kind === "one_time";
      if (oneTime && !product.addon) {
        issue(issues, `products[${index}].kind`,
          "Payments support one-time products only as add-ons. Turn on Add-on or choose a subscription.");
      }
      if (!product.app_plan_id?.trim()) {
        // The payment offer exposes add-on recurrence through its period or renewal.
        const recurring = product.addon
          ? product.interval.unit !== "once" || product.renews_into !== undefined
          : !oneTime;
        if (!oneTime && payment_settings?.identity === "app_account") {
          issue(issues, `products[${index}].app_plan_id`, "With App account buyers, every plan needs its App plan ID.");
        } else if (recurring && payment_settings?.plan_source === "app_account") {
          issue(issues, `products[${index}].app_plan_id`, "With App account pricing, every plan needs its App plan ID.");
        } else if (provider === "stripe" && product.addon_route) {
          issue(issues, `products[${index}].app_plan_id`, "Enter an App plan ID for this Stripe add-on route.");
        }
      }
      if (oneTime || product.addon) continue;
      const renewal = product.renews_into === undefined ? undefined : byKey.get(product.renews_into);
      const field = unsupportedBillingField(product, renewal, provider === "stripe");
      if (field) issue(issues, `products[${index}].${field}`,
        "Payments support 4 weeks, 1 week then 4 weeks, or 12 weeks then 4 weeks. Change the billing interval or what it renews into.");
    }
  })(value, "", issues);
  return doc ? { doc, issues } : { issues };
}

export interface OfferReadyRow {
  check: string;
  ok: boolean | null;
  detail: string;
  fix?: string;
}

export function planPriceIdCheck(plans: Pick<OfferProduct, "name" | "provider_ref">[]): OfferReadyRow {
  const check = "Every plan has a provider price ID";
  // validateOfferDoc requires a product. Older empty offers need one before checkout.
  if (!plans.length) return { check, ok: false, detail: "0 of 0 plans. Add a plan.", fix: "Add a plan in Plans." };
  // PayPro's checkout (l10/server/paypro.ts:524) treats a whitespace-only reference as missing.
  const missing = plans.filter(plan => !plan.provider_ref?.trim());
  const count = `${plans.length - missing.length} of ${plans.length}`;
  if (!missing.length) return { check, ok: true, detail: count };
  const names = missing.map(plan => plan.name).join(", ");
  return { check, ok: false, detail: `${count}. Missing a provider price ID for ${names}.`,
    fix: "Open Plans and enter the provider price or product ID for each named plan." };
}
