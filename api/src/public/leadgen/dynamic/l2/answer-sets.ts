import type { DynIssue, DynOptionGroupDef, DynReadyVariable } from "../registry";

// F8 "When picked, set": per answer value, the funnel values that answer writes.
export const ANSWER_SETS_KEY = "answer_sets";
export type AnswerSet = { var: string; value: string };
export type AnswerSets = Record<string, AnswerSet[]>;

// CONTRACT §8 F8: price country, currency, plan, a label; the visitor country is the computed ready value an answer may
// overwrite. Price country and currency steer the offer's display currency only (the charge keeps the offer's own);
// the plan preselects an offer plan until the visitor picks one; the label is free text that copy and rules can read.
// The checkout republishes its own facts under other names (ready:currency, ready:plan_key; l9/client/guards.ts).
export const ANSWER_SET_REFS = [
  "ready:price_country", "ready:visitor_country", "ready:price_currency", "ready:price_plan", "ready:answer_label",
] as const;
export type AnswerSetRef = (typeof ANSWER_SET_REFS)[number];
const MAX_VALUE = 60;
const MAX_SETS = 10;

const code = (pattern: RegExp) => (text: string) => (pattern.test(text.toUpperCase()) ? text.toUpperCase() : undefined);
// Assigned ISO 3166-1 alpha-2 codes. The unit selector's country list is only a subset.
const countries = new Set((
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
  "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT " +
  "MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
  "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG " +
  "UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
).split(" "));
const COUNTRY = {
  read: (text: string) => /^[a-z]{2}$/i.test(text) && countries.has(text.toUpperCase()) ? text.toUpperCase() : undefined,
  message: "Enter a two-letter country code, such as US or GB.",
};
const VALUE_RULES: Record<AnswerSetRef, { read: (text: string) => string | undefined; message: string }> = {
  "ready:price_country": COUNTRY,
  "ready:visitor_country": COUNTRY,
  "ready:price_currency": { read: code(/^[A-Z]{3}$/), message: "Enter a three-letter currency code, such as EUR or GBP." },
  "ready:price_plan": {
    read: text => (/^[A-Za-z0-9_-]+$/.test(text) ? text : undefined),
    message: "Enter the plan key from the offer: letters, digits, - or _.",
  },
  "ready:answer_label": { read: text => (text.includes("{{") ? undefined : text), message: 'Use plain text without "{{".' },
};

// The label an answer sets, offered wherever a ready value can be shown or tested.
export const ANSWER_LABEL_READY: DynReadyVariable = {
  lane: "l2", group: "Ready-made", id: "ready:answer_label", label: "Label set by an answer", valueType: "text",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(path: string, message: string): DynIssue {
  return { path, code: "invalid_answer_sets", message };
}

function answerValues(node: Record<string, unknown>): Set<string> {
  if (node.type === "TwoButtonYesNo") return new Set(["true", "false"]);
  const values = new Set<string>();
  for (const choice of Array.isArray(node.choices) ? node.choices : []) {
    if (!isRecord(choice)) continue;
    const { value } = choice;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") values.add(String(value));
  }
  return values;
}

function readAnswerSets(raw: unknown, node: Record<string, unknown>): { sets: AnswerSets } | DynIssue {
  if (!isRecord(raw)) return invalid("", "Choose what each answer sets.");
  const allowed = answerValues(node);
  const sets: AnswerSets = Object.create(null);
  for (const [key, list] of Object.entries(raw)) {
    const path = key;
    if (!allowed.has(key)) return invalid(path, `No answer on this question has the saved value "${key}".`);
    if (!Array.isArray(list) || list.length > MAX_SETS) return invalid(path, `Set up to ${MAX_SETS} values for this answer.`);
    const rows: AnswerSet[] = [];
    for (const [i, row] of list.entries()) {
      const at = `${path}[${i}]`;
      if (!isRecord(row) || !(ANSWER_SET_REFS as readonly unknown[]).includes(row.var)) {
        return invalid(`${at}.var`, "Choose Price country, Country, Currency, Plan or Label.");
      }
      const ref = row.var as AnswerSetRef;
      if (rows.some(seen => seen.var === ref)) return invalid(`${at}.var`, "Set each value once per answer.");
      const text = typeof row.value === "string" ? row.value.trim() : "";
      if (!text || [...text].length > MAX_VALUE) return invalid(`${at}.value`, `Enter a value of 1 to ${MAX_VALUE} characters.`);
      const value = VALUE_RULES[ref].read(text);
      if (value === undefined) return invalid(`${at}.value`, VALUE_RULES[ref].message);
      rows.push({ var: ref, value });
    }
    if (rows.length) sets[key] = rows;
  }
  return { sets };
}

export const groups: DynOptionGroupDef[] = [
  {
    lane: "l2",
    key: ANSWER_SETS_KEY,
    forTypes: [
      "ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "TwoButtonYesNo", "MultiChoiceCardGroup",
      "DropdownQuestion", "SearchableDropdownQuestion",
    ],
    packs: ["l2"],
    validate(value, node) {
      const result = readAnswerSets(value, node);
      return "code" in result ? [result] : [];
    },
    project(value, node) {
      const result = readAnswerSets(value, node);
      return "code" in result ? undefined : result.sets;
    },
  },
];
