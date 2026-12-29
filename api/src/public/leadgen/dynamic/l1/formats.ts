import type { VarSpan } from "../shared/variables";
import { finiteNumber, isoDateMillis, roundNumber } from "./calc";

const ROUND_DIGITS = { whole: 0, dec1: 1, dec2: 2 } as const;
type SpanRound = keyof typeof ROUND_DIGITS;
export type ValueSpan = VarSpan & { round?: SpanRound };

type ValueType = "number" | "money" | "date" | "text" | "bool" | "timer" | "choice";
type FormatContext = {
  locale: string;
  round?: SpanRound;
  currency?: string;
  choices?: ReadonlyArray<{ value: unknown; label: string }>;
  unit?: { base: string; alt: string; factor: number; chosen: "base" | "alt" };
};

export const FORMAT_DEFS: ReadonlyArray<{ id: string; label: string; for: ReadonlyArray<ValueType> }> = [
  { id: "as_is", label: "As is", for: ["number", "money", "date", "text", "bool", "timer", "choice"] },
  { id: "whole", label: "Whole number", for: ["number"] },
  { id: "dec1", label: "1 decimal", for: ["number"] },
  { id: "dec2", label: "2 decimals", for: ["number"] },
  { id: "two_digits", label: "Two digits (07)", for: ["number"] },
  { id: "percent", label: "Percent (0.15 \u2192 15%)", for: ["number"] },
  { id: "thousands", label: "12,345", for: ["number"] },
  { id: "compact", label: "Short (500K)", for: ["number"] },
  { id: "kg_lbs", label: "kg shown in lbs", for: ["number"] },
  { id: "lbs_kg", label: "lbs shown in kg", for: ["number"] },
  { id: "cm_in", label: "cm shown in inches", for: ["number"] },
  { id: "cm_ftin", label: "cm shown in ft + in", for: ["number"] },
  { id: "unit_visitor", label: "In the visitor's unit", for: ["number"] },
  { id: "date_md_long", label: "March 1", for: ["date"] },
  { id: "date_md_short", label: "Mar 1", for: ["date"] },
  { id: "date_long", label: "March 1, 2027", for: ["date"] },
  { id: "date_medium", label: "Mar 01, 2027", for: ["date"] },
  { id: "weekday", label: "Monday", for: ["date"] },
  { id: "month", label: "March", for: ["date"] },
  { id: "month_year_code", label: "mar27", for: ["date"] },
  { id: "year", label: "2027", for: ["date"] },
  { id: "money", label: "$12.34", for: ["money", "number"] },
  { id: "money_whole", label: "$12", for: ["money", "number"] },
  { id: "mmss", label: "07:04", for: ["timer", "number"] },
  { id: "hmmss", label: "1:02:03", for: ["timer", "number"] },
  { id: "minutes", label: "7 min", for: ["timer", "number"] },
  { id: "words", label: "As words", for: ["choice", "text", "number", "bool"] },
  { id: "yesno", label: "Yes / No", for: ["bool"] },
  // The operator's own joining word follows a colon in the stored format: "list: y ".
  { id: "list", label: "A, B and C", for: ["choice"] },
  { id: "list_each", label: "A and B and C", for: ["choice"] },
  { id: "text_lower", label: "lower case", for: ["text", "choice"] },
  { id: "text_capitalised", label: "Capitalised", for: ["text", "choice"] },
  { id: "text_caps", label: "CAPITALS", for: ["text", "choice"] },
  { id: "country_name", label: "Country name (IL \u2192 Israel)", for: ["text", "choice"] },
];

export const SLIDER_FORMAT_IDS: readonly string[] = /* @__PURE__ */ FORMAT_DEFS.flatMap(({ id }) =>
  ["thousands", "compact", "money", "money_whole"].includes(id) ? [id] : []);

// Only the value of a unit the visitor chose has unit names to spell, so this format is
// offered where its spellings can be typed ("unit_label:lbs=lb"), not in every text picker.
export const UNIT_LABEL_FORMAT = { id: "unit_label", label: "Unit name, your spelling", for: ["text"] } as const;

// Shared option words keep the visitor pack small.
const [long, short, numeric] = ["long", "short", "numeric"] as const;
const dateOptions: Record<string, Intl.DateTimeFormatOptions> = {
  date_md_long: { month: long, day: numeric },
  date_md_short: { month: short, day: numeric },
  date_long: { month: long, day: numeric, year: numeric },
  date_medium: { month: short, day: "2-digit", year: numeric },
  weekday: { weekday: long },
  month: { month: long },
  month_year_code: { month: short },
  date_month_caps: { month: short },
  year: { year: numeric },
};
const compactOptions = { style: "decimal", notation: "compact" } as const;

// Own-property lookup, so a stored id never reaches an Object.prototype member.
export function ownValue<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

export function isSpanRound(value: unknown): value is SpanRound {
  return typeof value === "string" && ownValue(ROUND_DIGITS, value) !== undefined;
}

function asText(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (Array.isArray(value)) return value.map(asText).join(", ");
  const text = String(value);
  return /^(NaN|-?Infinity|undefined)$/.test(text) ? "" : text;
}

export function isLettersFormat(id: string | undefined): boolean {
  return id === "text_lower" || id === "text_capitalised" || id === "text_caps";
}

export function formatLetters(text: string, id: string, locale: string): string {
  try {
    if (id === "text_lower") return text.toLocaleLowerCase(locale);
    if (id === "text_caps") return text.toLocaleUpperCase(locale);
    if (id === "text_capitalised") {
      return text.replace(/(\p{L})([\p{L}\p{M}\p{N}'\u2019]*)/gu,
        (_, first: string, rest: string) => first.toLocaleUpperCase(locale) + rest);
    }
  } catch (error) {
    // Keep the displayed words if a stored language tag is malformed.
    if (!(error instanceof RangeError)) throw error;
  }
  return text;
}

// A two-letter country code shown as its name in the page language; anything else stays as stored.
function countryName(value: unknown, locale: string): string {
  const code = asText(value).trim();
  if (!/^[A-Za-z]{2}$/.test(code)) return asText(value);
  // Typed locally: the runtime lib target predates Intl.DisplayNames.
  const Names = (Intl as { DisplayNames?: new (locale: string | undefined, options: object) => { of(code: string): string | undefined } }).DisplayNames;
  if (!Names) return code;
  try {
    return new Names(locale || undefined, { type: "region", fallback: "none" }).of(code.toUpperCase()) ?? code;
  } catch (error) {
    // A runtime without DisplayNames, or a malformed stored language tag, keeps the code.
    if (error instanceof RangeError || error instanceof TypeError) return code;
    throw error;
  }
}

function roundedWithSuffix(value: number, suffix: string, round?: SpanRound): string {
  if (!Number.isFinite(value)) return "";
  const text = round ? fixed(value, ROUND_DIGITS[round]) : String(Math.round(value));
  return text && text + suffix;
}

function clockTime(seconds: number, withHours: boolean): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const pad = (part: number) => String(part).padStart(2, "0");
  const end = pad(total % 60);
  return withHours ? `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${end}` : `${pad(minutes)}:${end}`;
}

function fixed(value: number, digits: number): string {
  const rounded = roundNumber(value, digits);
  return rounded === undefined ? "" : rounded.toFixed(digits);
}

const numberFormats: Record<string, (value: number, ctx: FormatContext) => string> = {
  whole: n => fixed(n, 0),
  dec1: n => fixed(n, 1),
  dec2: n => fixed(n, 2),
  two_digits: n => fixed(n, 0).padStart(2, "0"),
  percent: n => roundedWithSuffix(n * 100, "%"),
  thousands: (n, ctx) => new Intl.NumberFormat(ctx.locale, { maximumFractionDigits: 0 }).format(n),
  compact: (n, ctx) => new Intl.NumberFormat(ctx.locale, compactOptions).format(n),
  kg_lbs: (n, { round }) => roundedWithSuffix(n * 2.205, " lbs", round),
  lbs_kg: (n, { round }) => roundedWithSuffix(n / 2.205, " kg", round),
  cm_in: (n, { round }) => roundedWithSuffix(n / 2.54, " in", round),
  cm_ftin: (n, { round }) => {
    const digits = round ? ROUND_DIGITS[round] : 0;
    const inches = roundNumber(n / 2.54, digits);
    return inches === undefined ? "" : `${Math.floor(inches / 12)} ft ${(inches % 12).toFixed(digits)} in`;
  },
  unit_visitor: (n, { unit, round }) => {
    if (!unit) return round ? fixed(n, ROUND_DIGITS[round]) : String(n);
    if (unit.chosen === "alt") return roundedWithSuffix(n * unit.factor, " " + unit.alt, round);
    return roundedWithSuffix(n, " " + unit.base, round);
  },
  mmss: n => clockTime(n, false),
  hmmss: n => clockTime(n, true),
  minutes: n => Math.ceil(n / 60) + " min",
};

function formatMoney(value: unknown, whole: boolean, ctx: FormatContext): string {
  const money = typeof value === "object" && value !== null
    ? value as { amount?: unknown; currency?: unknown }
    : undefined;
  const amount = finiteNumber(money ? money.amount : value);
  const currency = money?.currency ?? ctx.currency ?? "USD";
  if (amount === undefined || typeof currency !== "string") return "";
  const options: Intl.NumberFormatOptions = { style: "currency", currency };
  if (whole) options.maximumFractionDigits = 0;
  return new Intl.NumberFormat(ctx.locale, options).format(amount);
}

export function formatValue(value: unknown, format: string | undefined, ctx: FormatContext): string {
  if (value === undefined || value === null) return "";
  // Text the operator typed for this format follows the first colon.
  const [formatId = "", words = ""] = (format || "").split(/:(.*)/);
  const choices = ctx.choices;
  const label = (item: unknown) => {
    // Native selects record strings even for numeric or boolean choices.
    const choice = choices && (choices.find(option => option.value === item)
      ?? (typeof item === "string" && choices.find(option => String(option.value) === item)));
    return choice ? choice.label : asText(item);
  };
  if (formatId === "list" || formatId === "list_each") {
    // "A, B and C" or "A and B and C"; the joiner is used exactly as typed.
    const items = ([] as unknown[]).concat(value).map(label);
    const last = items.pop();
    const joiner = words || " and ";
    return items.length ? items.join(formatId === "list" ? ", " : joiner) + joiner + last : last || "";
  }
  const letters = isLettersFormat(formatId);
  if (letters || (choices && (!formatId || formatId === "words"))) {
    const text = Array.isArray(value) ? value.map(label).join(", ") : label(value);
    return letters ? formatLetters(text, formatId, ctx.locale) : text;
  }
  if (formatId === "unit_label") {
    // "lbs=lb/kg=kilograms": a unit name the visitor can choose, then the operator's spelling.
    const name = asText(value);
    const pair = name && words.split("/").find(part => part.indexOf(name + "=") === 0);
    return pair ? pair.slice(name.length + 1) : name;
  }
  if (formatId === "country_name") return countryName(value, ctx.locale);
  if (!formatId || formatId === "as_is") return asText(value);
  if (formatId === "yesno") return value && value !== "false" && value !== "0" ? "Yes" : "No";
  try {
    const options = ownValue(dateOptions, formatId);
    if (options) {
      const ms = isoDateMillis(value);
      if (ms === undefined) return "";
      if (formatId === "month_year_code") {
        const month = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(ms);
        return month.toLowerCase() + new Date(ms).toISOString().slice(2, 4);
      }
      const date = new Intl.DateTimeFormat(ctx.locale, { ...options, timeZone: "UTC" }).format(ms);
      return formatId === "date_month_caps" ? date.toLocaleUpperCase(ctx.locale) : date;
    }
    if (formatId === "money" || formatId === "money_whole") return formatMoney(value, formatId === "money_whole", ctx);
    const toText = ownValue(numberFormats, formatId);
    if (!toText) return asText(value);
    const n = finiteNumber(value);
    return n === undefined ? "" : toText(n, ctx);
  } catch (error) {
    // Intl rejects malformed locale and currency codes in stored data.
    if (error instanceof RangeError) return "";
    throw error;
  }
}
