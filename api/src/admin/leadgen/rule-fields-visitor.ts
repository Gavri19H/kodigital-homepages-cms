// The visitor facts every rule builder offers, with no admin page imports: inspector/spec/parts-offers.ts
// reads them, and importing rule-fields.ts there (→ ui-quotes → ui-sections → ui-section-studio) closed an
// import cycle that evaluated the Studio before its modules and styles existed (INT-M19 gate fix).
export interface RuleBuilderChoice {
  value: string;
  label: string;
}

export interface RuleBuilderField {
  internal_field: string;
  label: string;
  group: "question" | "visitor";
  // value → label, for reading a stored rule back as words
  choices?: RuleBuilderChoice[];
  // label → the exact value a rule stores (typed), for the answers dropdown
  stored_choices?: Array<{ label: string; stored: string | number | boolean }>;
  hint?: string;
  // PM follow-up: a calendar / clock picker instead of a typed number. The
  // stored value stays a number — date YYYYMMDD (20261031), time HHMM (930).
  input?: "date" | "time";
  // The field's value is a number (a calculation): the Studio saves a typed
  // comparison value as a number, the same way it does for a number answer.
  value_type?: "number";
  // A hidden-typing answer: never sent, so no list offers it. A stored rule keeps its words.
  hidden?: true;
}

const listed = (pairs: ReadonlyArray<readonly [string, string]>) => ({
  choices: pairs.map(([value, label]) => ({ value, label })),
  stored_choices: pairs.map(([value, label]) => ({ label, stored: value })),
});

// Measured 2026-10-01 in production auction logs: the FB placement arrives as
// the `placement` landing parameter with these values.
const FB_PLACEMENTS: ReadonlyArray<readonly [string, string]> = [
  ["Facebook_Mobile_Feed", "Facebook mobile feed"],
  ["Facebook_Mobile_Reels", "Facebook mobile reels"],
  ["Facebook_Desktop_Feed", "Facebook desktop feed"],
  ["Facebook_Stories", "Facebook stories"],
  ["Instagram_Reels", "Instagram reels"],
  ["Threads_Feed", "Threads feed"],
];

export const VISITOR_RULE_FIELDS: readonly RuleBuilderField[] = [
  { internal_field: "state", label: "State", group: "visitor", hint: "two-letter code, e.g. CA" },
  { internal_field: "device", label: "Device", group: "visitor", ...listed([["mobile", "Mobile"], ["tablet", "Tablet"], ["desktop", "Desktop"]]) },
  {
    internal_field: "os",
    label: "OS",
    group: "visitor",
    ...listed([["ios", "iOS"], ["android", "Android"], ["windows", "Windows"], ["macos", "macOS"], ["linux", "Linux"], ["other", "Other"]]),
  },
  { internal_field: "utm_source", label: "UTM Source", group: "visitor" },
  { internal_field: "utm_medium", label: "UTM Medium", group: "visitor" },
  { internal_field: "utm_campaign", label: "UTM Campaign", group: "visitor" },
  { internal_field: "utm_content", label: "UTM Content", group: "visitor" },
  { internal_field: "placement", label: "FB Placement", group: "visitor", ...listed(FB_PLACEMENTS) },
  { internal_field: "date_et", label: "Date (US Eastern)", group: "visitor", input: "date" },
  // hour_et stays in every rule's context (engine.ts) for rules saved before
  // time_et; new rules pick the minute-level time.
  { internal_field: "time_et", label: "Time of day (US Eastern)", group: "visitor", input: "time" },
  {
    internal_field: "weekday_et",
    label: "Day of week (US Eastern)",
    group: "visitor",
    ...listed([
      ["monday", "Monday"], ["tuesday", "Tuesday"], ["wednesday", "Wednesday"], ["thursday", "Thursday"],
      ["friday", "Friday"], ["saturday", "Saturday"], ["sunday", "Sunday"],
    ]),
  },
];

// #13: facts only the server knows (Google reCAPTCHA, Funnel settings). Offered only in auction rules and
// Bucket conditions: never in funnel rules (eligibility / auction entry would turn away a visitor whose
// score is unknown) and never in browser-checked builders (pop-ups, highlights).
export const SERVER_VISITOR_RULE_FIELDS: readonly RuleBuilderField[] = [
  ...VISITOR_RULE_FIELDS,
  { internal_field: "bot_score", label: "Bot score", group: "visitor", value_type: "number",
    hint: "0.1 = likely a bot, 0.9 = likely a person. Needs the bot check on in Funnel settings." },
];
