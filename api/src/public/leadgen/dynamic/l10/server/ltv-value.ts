export interface LtvDay {
  future_cash: number[];
  first_payment_deduction_rate: number;
  renewal_deduction_rate: number;
}

export interface LtvRegime {
  regime_start: string;
  calendar_year_days: number;
}

interface LtvSegment {
  attach_probability?: number;
  days: Record<string, LtvDay>;
}

export interface LtvServingJson extends LtvRegime {
  status?: "ok";
  version: string;
  data_version: string;
  model: string;
  model_key_version: string;
  money_basis: "pre_fee" | "net";
  provider_map_version: string;
  valid_from: string;
  valid_to: string;
  fx_rates_to_usd: Record<string, number>;
  paypro_payout_ratio: number;
  keys: Record<string, LtvSegment>;
}

export const LTV13_INPUT_KEYS = [
  "ltv13_version",
  "ltv13_model",
  "ltv13_future_cash_usd",
  "ltv13_deduction_rate",
  "ltv13_fx_rate_to_usd",
] as const;
export const LTV13_KEYS = ["ltv13_value", ...LTV13_INPUT_KEYS, "ltv13_currency"] as const;

interface LtvInput {
  json?: LtvServingJson | null;
  modelKey?: string | null;
  /** UTC calendar day of the first main charge, in YYYY-MM-DD format. */
  purchaseDay?: string | null;
  /** Major currency units before applying the PayPro payout ratio. */
  firstPaymentAmount?: number | null;
  currency?: string | null;
  provider?: "stripe" | "paypro" | null;
}

type LtvStamp = Record<"ltv13_value" | (typeof LTV13_INPUT_KEYS)[number], string>;

function day(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function nonnegative(value: unknown): value is number {
  return finite(value) && value >= 0;
}

function rate(value: unknown): value is number {
  return nonnegative(value) && value <= 1;
}

function nonemptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validRegime(value: unknown): value is LtvRegime {
  return record(value) && day(value.regime_start) && finite(value.calendar_year_days) &&
    Number.isSafeInteger(value.calendar_year_days) && value.calendar_year_days > 0;
}

function validServingShape(value: unknown): value is LtvServingJson {
  return record(value) && validRegime(value) &&
    (value.status === undefined || value.status === "ok") &&
    [value.version, value.data_version, value.model, value.model_key_version, value.provider_map_version].every(nonemptyString) &&
    (value.money_basis === "pre_fee" || value.money_basis === "net") &&
    day(value.valid_from) && day(value.valid_to) && value.valid_from <= value.valid_to &&
    rate(value.paypro_payout_ratio) && record(value.fx_rates_to_usd) && record(value.keys);
}

function validSegment(value: unknown): value is LtvSegment {
  return record(value) &&
    (!("attach_probability" in value) || rate(value.attach_probability)) && record(value.days);
}

function validDay(value: unknown): value is LtvDay {
  return record(value) && Array.isArray(value.future_cash) && Array.from(value.future_cash).every(nonnegative) &&
    rate(value.first_payment_deduction_rate) && rate(value.renewal_deduction_rate);
}

/** Check every exchange rate and every row before caching a publication. */
export function validServingJson(value: unknown): value is LtvServingJson {
  return validServingShape(value) &&
    Object.values(value.fx_rates_to_usd).every(fx => finite(fx) && fx > 0) &&
    Object.values(value.keys).every(segment => validSegment(segment) &&
      Object.entries(segment.days).every(([date, row]) => day(date) && validDay(row)));
}

export function regimeOf(document: unknown): LtvRegime | null {
  if (!validRegime(document)) return null;
  return { regime_start: document.regime_start, calendar_year_days: document.calendar_year_days };
}

export function deriveModelKey(
  plan: { planPeriodDays?: number | null; store?: string | null } | null | undefined,
  purchase: { firstChargeDate?: string | null } | null | undefined,
  regime: LtvRegime | null | undefined,
): string | null {
  if (!plan || !validRegime(regime)) return null;
  const { planPeriodDays, store } = plan;
  const firstChargeDate = purchase?.firstChargeDate;
  if (store !== "stripe" && store !== "paypro") return null;
  if (!finite(planPeriodDays) || !Number.isSafeInteger(planPeriodDays) || planPeriodDays <= 0) return "unmapped";
  if (planPeriodDays === 7) {
    if (!day(firstChargeDate)) return "unmapped";
    return firstChargeDate < regime.regime_start ? "A" : "B";
  }
  if (planPeriodDays === 28) return "C";
  if (planPeriodDays === 84) return "D";
  if (planPeriodDays >= 29 && planPeriodDays <= 31) return "E";
  return planPeriodDays === regime.calendar_year_days ? "F" : `G${planPeriodDays}`;
}

function fixed(value: number): string {
  // Round the decimal representation half-up without overflowing at value * 1e6.
  const [coefficient, exponent = "0"] = Math.abs(value).toString().split("e");
  const [whole, fraction = ""] = coefficient!.split(".");
  const shift = Number(exponent) + 6 - fraction.length;
  let micros = BigInt(whole! + fraction);
  if (shift < 0) {
    const divisor = 10n ** BigInt(-shift);
    micros = (micros + divisor / 2n) / divisor;
  } else {
    micros *= 10n ** BigInt(shift);
  }
  const digits = micros.toString().padStart(7, "0");
  return `${value < 0 && micros > 0n ? "-" : ""}${digits.slice(0, -6)}.${digits.slice(-6)}`;
}

export function evaluateLtv13({
  json, modelKey, purchaseDay, firstPaymentAmount, currency, provider,
}: LtvInput = {}): LtvStamp | null {
  if (!validServingShape(json) || !nonemptyString(modelKey) || !nonemptyString(currency) ||
      !day(purchaseDay) || purchaseDay < json.valid_from || purchaseDay > json.valid_to ||
      (provider !== "stripe" && provider !== "paypro") || !nonnegative(firstPaymentAmount)) return null;

  const segment = Object.hasOwn(json.keys, modelKey) ? json.keys[modelKey] : undefined;
  if (!validSegment(segment)) return null;
  const row = segment.days[purchaseDay];
  const fx = Object.entries(json.fx_rates_to_usd).find(([code]) => code.toUpperCase() === currency.toUpperCase())?.[1];
  if (!validDay(row) || !finite(fx) || fx <= 0) return null;

  let future = 0;
  for (const cash of row.future_cash) future += cash;
  const first = firstPaymentAmount * (provider === "paypro" ? json.paypro_payout_ratio : 1) * fx;
  // The model has already applied renewal deductions to future_cash.
  const value = first * (1 - row.first_payment_deduction_rate) + future;
  if (![first, future, value].every(finite)) return null;
  return {
    ltv13_value: fixed(value),
    ltv13_version: json.version,
    ltv13_model: json.model,
    ltv13_future_cash_usd: String(future),
    ltv13_deduction_rate: String(row.first_payment_deduction_rate),
    ltv13_fx_rate_to_usd: String(fx),
  };
}

const LTV13_DECIMAL = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/iu;
const LTV13_MAX_ABS_EXPONENT = 400;
// Stripe charge units. ISK, UGX, HUF and TWD retain two decimals.
const STRIPE_ZERO_DECIMAL_CURRENCIES = new Set([
  "BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF",
]);

export function isLtv13Decimal(value: unknown): value is string {
  if (typeof value !== "string" || !Number.isFinite(Number(value))) return false;
  const match = LTV13_DECIMAL.exec(value);
  if (match === null) return false;
  const exponent = Number(match[3] ?? 0);
  return Number.isSafeInteger(exponent) && Math.abs(exponent) <= LTV13_MAX_ABS_EXPONENT;
}

interface Decimal {
  units: bigint;
  places: number;
}

function exactDecimal(value: string): Decimal {
  const match = LTV13_DECIMAL.exec(value)!;
  const fraction = match[2] ?? "";
  const exponent = Number(match[3] ?? 0);
  const places = fraction.length - exponent;
  const units = BigInt(`${match[1]}${fraction}`);
  return places < 0 ? { units: units * 10n ** BigInt(-places), places: 0 } : { units, places };
}

export function sameLtv13Decimal(left: string, right: string): boolean {
  if (!isLtv13Decimal(left) || !isLtv13Decimal(right)) return false;
  const a = exactDecimal(left);
  const b = exactDecimal(right);
  return a.units * 10n ** BigInt(b.places) === b.units * 10n ** BigInt(a.places);
}

export function isLtv13DeductionRate(value: unknown): value is string {
  if (!isLtv13Decimal(value)) return false;
  const decimal = exactDecimal(value);
  return decimal.units <= 10n ** BigInt(decimal.places);
}

export function calculateLtv13Value(
  metadata: Readonly<Record<string, string>>,
  amount: number | undefined,
  currency: string | undefined,
): string {
  if (amount === undefined || !Number.isSafeInteger(amount) || amount < 0) throw new Error("INVOICE_AMOUNT_UNKNOWN");
  if (!nonemptyString(currency)) throw new Error("INVOICE_CURRENCY_UNKNOWN");
  if (typeof metadata.ltv13_currency !== "string") throw new Error("MISSING_INPUT:ltv13_currency");
  if (currency.toUpperCase() !== metadata.ltv13_currency.toUpperCase()) throw new Error("CURRENCY_MISMATCH");

  function readDecimal(key: string): Decimal {
    const raw = metadata[key];
    if (raw === undefined) throw new Error(`MISSING_INPUT:${key}`);
    if (!isLtv13Decimal(raw)) throw new Error(`INVALID_INPUT:${key}`);
    return exactDecimal(raw);
  }
  const future = readDecimal("ltv13_future_cash_usd");
  const deduction = readDecimal("ltv13_deduction_rate");
  const fx = readDecimal("ltv13_fx_rate_to_usd");

  // Use a common decimal scale so half-up ties stay exact at six places.
  const places = Math.max(future.places, deduction.places, fx.places);
  const scale = 10n ** BigInt(places);
  const scaled = (decimal: Decimal) => decimal.units * 10n ** BigInt(places - decimal.places);
  const deductionUnits = scaled(deduction);
  const fxUnits = scaled(fx);
  if (deductionUnits > scale) throw new Error("INVALID_INPUT:ltv13_deduction_rate");
  if (fxUnits <= 0n || Number(metadata.ltv13_fx_rate_to_usd) <= 0) throw new Error("INVALID_INPUT:ltv13_fx_rate_to_usd");

  const units = STRIPE_ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 1n : 100n;
  const denominator = units * scale * scale;
  const numerator = BigInt(amount) * fxUnits * (scale - deductionUnits) + units * scaled(future) * scale;
  const micros = (numerator * 1_000_000n + denominator / 2n) / denominator;
  const value = `${micros / 1_000_000n}.${String(micros % 1_000_000n).padStart(6, "0")}`;
  if (!Number.isFinite(Number(value)) || Number(value) < 0) throw new Error("INVALID_RESULT");
  return value;
}
