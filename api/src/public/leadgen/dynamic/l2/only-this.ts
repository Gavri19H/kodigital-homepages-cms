import { L2_CHOICE_TYPES, L2_KEYS, type OnlyThis } from "./shared/types";

const key = L2_KEYS.onlyThis;
export const ANSWER_ORDER_KEY = "answer_order";
export interface AnswerOrder {
  order?: "as_listed" | "shuffled";
  keep_special_last?: boolean;
}

export function planOnlyThisClicks(selected: string[], tapped: string, only: string[]): string[] {
  if (only.includes(tapped)) return selected.includes(tapped) ? [] : selected.slice();
  return selected.filter(value => only.includes(value));
}

function invalid(path: string, message: string, group: string = key) {
  return { path, code: `invalid_${group}`, message };
}

function isChoiceValue(value: unknown): value is string | number | boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

function readOnlyThis(raw: unknown, node: Record<string, unknown>): OnlyThis | ReturnType<typeof invalid> {
  if (!raw || typeof raw !== "object" || !("values" in raw) || !Array.isArray(raw.values) || !raw.values.length) {
    return invalid("values", "Choose at least one answer that clears the others.");
  }

  const labels = new Map<string, string>();
  const choices = Array.isArray(node.choices) ? node.choices : [];
  for (const choice of choices) {
    if (choice && isChoiceValue(choice.value)) {
      labels.set(String(choice.value), typeof choice.label === "string" ? choice.label : String(choice.value));
    }
  }

  const values = new Set<string>();
  for (const [index, value] of raw.values.entries()) {
    const path = `values[${index}]`;
    if (typeof value !== "string") {
      const name = isChoiceValue(value) ? `"${labels.get(String(value)) ?? value}"` : `answer ${index + 1}`;
      return invalid(path, `Choose ${name} using its "clears the others" checkbox.`);
    }
    const label = labels.get(value);
    if (label === undefined) return invalid(path, `No answer on this question has the saved value "${value}".`);
    if (values.has(value)) return invalid(path, `"${label}" is marked more than once.`);
    values.add(value);
  }
  if (values.size === labels.size) {
    return invalid("values", `Every answer clears the others. Leave at least one unchecked, such as "${labels.get(raw.values[0])}".`);
  }
  return { values: [...values] };
}

function readAnswerOrder(raw: unknown): AnswerOrder | ReturnType<typeof invalid> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return invalid("", "Choose an answer order or clear the setting.", ANSWER_ORDER_KEY);
  }
  const { order, keep_special_last } = raw as Record<string, unknown>;
  if (order === undefined && keep_special_last === undefined) {
    return invalid("", "Choose an answer order or clear the setting.", ANSWER_ORDER_KEY);
  }
  if (order !== undefined && order !== "as_listed" && order !== "shuffled") {
    return invalid("order", "Choose As listed or Shuffled.", ANSWER_ORDER_KEY);
  }
  if (keep_special_last !== undefined && typeof keep_special_last !== "boolean") {
    return invalid("keep_special_last", "Choose whether to keep special answers last.", ANSWER_ORDER_KEY);
  }
  return {
    ...(order !== undefined && { order }),
    ...(keep_special_last !== undefined && { keep_special_last }),
  };
}

// The lane registry checks the group type. Keep this module usable by the browser pack.
export const groups = [
  {
    lane: "l2" as const,
    key,
    forTypes: ["MultiChoiceCardGroup"],
    packs: ["l2"],
    validate(value: unknown, node: Record<string, unknown>) {
      const result = readOnlyThis(value, node);
      return "message" in result ? [result] : [];
    },
    project(value: unknown, node: Record<string, unknown>) {
      const result = readOnlyThis(value, node);
      return "values" in result ? result : undefined;
    },
  },
  {
    lane: "l2" as const,
    key: ANSWER_ORDER_KEY,
    forTypes: L2_CHOICE_TYPES,
    packs: ["l2"],
    validate(value: unknown) {
      const result = readAnswerOrder(value);
      return "message" in result ? [result] : [];
    },
    project(value: unknown) {
      const result = readAnswerOrder(value);
      return "message" in result ? undefined : result;
    },
  },
];
