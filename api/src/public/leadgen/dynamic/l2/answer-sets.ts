import type { DynIssue, DynOptionGroupDef } from "../registry";

// F8 "When picked, set": per answer value, the funnel values that answer writes.
export const ANSWER_SETS_KEY = "answer_sets";
export type AnswerSet = { var: string; value: string };
export type AnswerSets = Record<string, AnswerSet[]>;

// The price country only steers the offer's display currency. The visitor country
// is the one computed ready value it makes sense to overwrite. Checkout values
// (currency, chosen plan) are republished by the checkout itself (l9/client/guards.ts).
export const ANSWER_SET_REFS = ["ready:price_country", "ready:visitor_country"] as const;
const MAX_VALUE = 60;
const MAX_SETS = 10;
const COUNTRY = /^[A-Z]{2}$/;

export const answerSetCountry = (value: unknown): string | undefined => {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  return COUNTRY.test(code) ? code : undefined;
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
        return invalid(`${at}.var`, "Choose Price country or Country.");
      }
      if (rows.some(seen => seen.var === row.var)) return invalid(`${at}.var`, "Set each value once per answer.");
      const { value } = row;
      if (typeof value !== "string" || !value.trim() || [...value].length > MAX_VALUE) {
        return invalid(`${at}.value`, `Enter a value of 1 to ${MAX_VALUE} characters.`);
      }
      const ref = row.var as string;
      if (!ref.endsWith("_country")) {
        rows.push({ var: ref, value });
        continue;
      }
      const country = answerSetCountry(value);
      if (!country) return invalid(`${at}.value`, "Enter a two-letter country code, such as US or GB.");
      rows.push({ var: ref, value: country });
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
