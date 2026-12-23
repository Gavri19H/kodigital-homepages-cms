// LeadGen computed variable registry (fix-contract v2.4 04 §4.4 — R3/B8).
//
// THE registry is the ONLY source of computed keys: payload.ts save-time
// validation rejects any `source:"computed"` key outside this table
// (`computed_unknown_key`), and the runtime context builder
// (runtime-context.ts) populates `ctx.computed` exclusively from these
// resolvers. The Phase-2 admin dropdown renders each entry as
// `label — description (example)` — free-text computed keys are gone.
//
// Resolvers are PURE over the LeadgenComputedInput: `now` is the ms-epoch
// captured ONCE per context build (so every computed field of one payload
// agrees on the instant), `timezone` is the visitor timezone from
// `request.cf` (cloudflare.timezone), "" when the edge did not supply one.
// The `*_est` pair formats in `America/New_York` via Intl, which applies
// EST/EDT (daylight-saving) automatically.

import { hourInTimezone } from "../analytics/listicle-quality";

export type LeadgenComputedOutputType = "string" | "number";

// The resolver input (04 §4.2 "COMPUTED_REGISTRY resolvers over
// (now, cloudflare.timezone)").
export interface LeadgenComputedInput {
  // ms epoch, captured once per context build.
  now: number;
  // Visitor IANA timezone (cloudflare.timezone), "" when absent.
  timezone: string;
}

export interface LeadgenComputedVar {
  key: string;
  label: string;
  description: string;
  outputType: LeadgenComputedOutputType;
  example: string;
  resolver: (ctx: LeadgenComputedInput) => string | number;
}

const DAY_NAMES = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

// Lowercase English weekday in an IANA timezone. Mirrors hourInTimezone's
// documented fail-safe: an invalid/absent tz falls back to UTC.
function dayOfWeekInTimezone(tz: string, at: Date): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz === "" ? "UTC" : tz,
      weekday: "long",
    })
      .format(at)
      .toLowerCase();
  } catch {
    return DAY_NAMES[at.getUTCDay()] ?? "";
  }
}

const EASTERN_TZ = "America/New_York";

// OWNER 2026-10-01 (rules on Date / Time of day): the ONE clock auction and
// funnel rules test, US Eastern (owner ruling). date_et is YYYYMMDD as a
// number so "between" / "greater than" work; hour_et is 0–23; weekday_et is a
// lowercase English day name. time_et (PM follow-up: "Time of day" with
// minutes) is HHMM as a number — 930 is 9:30, 1745 is 17:45 — so "between 930
// and 1700" works; Eastern offsets are whole hours, so its minute is UTC's.
export function easternRuleClock(nowMs: number): { date_et: number; hour_et: number; time_et: number; weekday_et: string } {
  const at = new Date(nowMs);
  let date = Number(at.toISOString().slice(0, 10).replace(/-/g, ""));
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: EASTERN_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
    const part = (t: string): string => parts.find((p) => p.type === t)?.value ?? "";
    const ymd = Number(`${part("year")}${part("month")}${part("day")}`);
    if (Number.isInteger(ymd) && ymd > 19000101) date = ymd;
  } catch {
    /* UTC date above */
  }
  const hour = hourInTimezone(EASTERN_TZ, at);
  return { date_et: date, hour_et: hour, time_et: hour * 100 + at.getUTCMinutes(), weekday_et: dayOfWeekInTimezone(EASTERN_TZ, at) };
}

// PM follow-up (review m1): a Date / Time of day condition must name a real
// date / time. An empty date picker stored 0, which saved a rule that could
// never match ("Date is 0"). 0 is a real time (0:00); the "is empty" sugar
// (value "") is left to the generic checks.
export function ruleClockConditionError(group: {
  field?: unknown;
  op?: unknown;
  value?: unknown;
  values?: unknown;
  from?: unknown;
  to?: unknown;
}): string | null {
  const field = group.field;
  if (field !== "date_et" && field !== "time_et") return null;
  const op = group.op;
  const values: unknown[] =
    op === "range" ? [group.from, group.to] : op === "in" || op === "not_in" ? (Array.isArray(group.values) ? group.values : []) : [group.value];
  // a list with no dates / times picked never matches either (confirmation review N1)
  if ((op === "in" || op === "not_in") && values.length === 0) {
    return field === "date_et" ? "Date (US Eastern): pick a date" : "Time of day (US Eastern): pick a time";
  }
  for (const n of values) {
    if (n === "") continue;
    if (field === "date_et" ? !isRuleDate(n) : !isRuleTime(n)) {
      return field === "date_et" ? "Date (US Eastern): pick a date" : "Time of day (US Eastern): pick a time";
    }
  }
  return null;
}
function isRuleDate(n: unknown): boolean {
  if (typeof n !== "number" || !Number.isInteger(n)) return false;
  const y = Math.floor(n / 10000);
  const m = Math.floor(n / 100) % 100;
  const d = n % 100;
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}
function isRuleTime(n: unknown): boolean {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 2359 && n % 100 < 60;
}

// Shared resolver bodies for the contract's alias rows (unix_timestamp is an
// alias of request_timestamp; current_date_utc of today_date_utc) — aliases
// can never drift because they ARE the same function.
const resolveRequestTimestamp = (ctx: LeadgenComputedInput): number => Math.floor(ctx.now / 1000);
// The computed values that are epoch SECONDS. A date format reads a number as
// epoch milliseconds, so payload.ts scales these before formatting them.
export const LEADGEN_COMPUTED_EPOCH_SECONDS_KEYS: ReadonlySet<string> = new Set([
  "request_timestamp",
  "unix_timestamp",
]);
const resolveTodayDateUtc = (ctx: LeadgenComputedInput): string =>
  new Date(ctx.now).toISOString().slice(0, 10);

// The 12 computed variables — EXACTLY the 04 §4.4 table.
const COMPUTED_VARS: readonly LeadgenComputedVar[] = [
  {
    key: "request_timestamp",
    label: "Request timestamp (s)",
    description: "Unix epoch seconds at request time",
    outputType: "number",
    example: "1783468800",
    resolver: resolveRequestTimestamp,
  },
  {
    key: "request_timestamp_ms",
    label: "Request timestamp (ms)",
    description: "Unix epoch milliseconds at request time",
    outputType: "number",
    example: "1783468800123",
    resolver: (ctx) => ctx.now,
  },
  {
    key: "unix_timestamp",
    label: "Unix timestamp",
    description: "Alias of request_timestamp (epoch seconds)",
    outputType: "number",
    example: "1783468800",
    resolver: resolveRequestTimestamp,
  },
  {
    key: "iso_timestamp",
    label: "ISO-8601 timestamp",
    description: "Request time as an ISO-8601 UTC string",
    outputType: "string",
    example: "2026-07-08T14:00:00.000Z",
    resolver: (ctx) => new Date(ctx.now).toISOString(),
  },
  {
    key: "today_date_utc",
    label: "Today’s date (UTC)",
    description: "Request date in UTC (YYYY-MM-DD)",
    outputType: "string",
    example: "2026-07-08",
    resolver: resolveTodayDateUtc,
  },
  {
    key: "current_date_utc",
    label: "Current date (UTC)",
    description: "Alias of today_date_utc (YYYY-MM-DD)",
    outputType: "string",
    example: "2026-07-08",
    resolver: resolveTodayDateUtc,
  },
  {
    key: "current_datetime_utc",
    label: "Current datetime (UTC)",
    description: "Request datetime in UTC (YYYY-MM-DD HH:mm:ss)",
    outputType: "string",
    example: "2026-07-08 14:00:00",
    resolver: (ctx) => new Date(ctx.now).toISOString().slice(0, 19).replace("T", " "),
  },
  {
    key: "current_hour_utc",
    label: "Current hour (UTC)",
    description: "Hour of day in UTC (0–23)",
    outputType: "number",
    example: "14",
    resolver: (ctx) => new Date(ctx.now).getUTCHours(),
  },
  {
    key: "current_hour_est",
    label: "Current hour (EST)",
    description: "Hour of day in America/New_York, DST-aware (0–23)",
    outputType: "number",
    example: "9",
    resolver: (ctx) => hourInTimezone(EASTERN_TZ, new Date(ctx.now)),
  },
  {
    key: "current_day_of_week_utc",
    label: "Day of week (UTC)",
    description: "Lowercase English weekday in UTC",
    outputType: "string",
    example: "wednesday",
    resolver: (ctx) => DAY_NAMES[new Date(ctx.now).getUTCDay()] ?? "",
  },
  {
    key: "current_day_of_week_est",
    label: "Day of week (EST)",
    description: "Lowercase English weekday in America/New_York, DST-aware",
    outputType: "string",
    example: "wednesday",
    resolver: (ctx) => dayOfWeekInTimezone(EASTERN_TZ, new Date(ctx.now)),
  },
  {
    key: "timezone",
    label: "Visitor timezone",
    description: "Visitor IANA timezone from the Cloudflare edge, empty when unknown",
    outputType: "string",
    example: "Europe/Berlin",
    resolver: (ctx) => ctx.timezone,
  },
] as const;

export const COMPUTED_REGISTRY: Readonly<Record<string, LeadgenComputedVar>> = Object.fromEntries(
  COMPUTED_VARS.map((v) => [v.key, v]),
);

// Registry key list in table order (validation messages + the Phase-2
// grouped dropdown).
export const LEADGEN_COMPUTED_KEYS: readonly string[] = COMPUTED_VARS.map((v) => v.key);

const COMPUTED_KEY_SET: ReadonlySet<string> = new Set(LEADGEN_COMPUTED_KEYS);

// Set-backed guard (never `key in COMPUTED_REGISTRY` — prototype-chain names
// like "constructor" must not read as registry hits).
export function isLeadgenComputedKey(key: string): boolean {
  return COMPUTED_KEY_SET.has(key);
}

// Resolve EVERY registry key over one input — the eager-all-12 population
// the context builder uses (see runtime-context.ts for the eager-vs-lazy
// note). Pure: same input ⇒ same output.
export function resolveAllComputed(input: LeadgenComputedInput): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const v of COMPUTED_VARS) {
    out[v.key] = v.resolver(input);
  }
  return out;
}
