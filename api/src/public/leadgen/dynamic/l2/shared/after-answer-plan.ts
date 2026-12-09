import { SPAN_TOKEN_RE } from "../../shared/variables";
import type { AfterAnswer, SpanText } from "./types";

export const AFTER_ANSWER_TYPED_TYPES: readonly string[] = [
  "NumberInputQuestion", "NumberRangeQuestion", "DateQuestion", "EmailInputQuestion", "PhoneInputQuestion",
  "NameFieldsGroup", "AddressAutocompleteQuestion", "ZIPInputQuestion", "FreeTextQuestion", "CurrencyInputQuestion", "QuestionGrid",
];

export function acceptsValidMessage(type: unknown, tickBox: unknown): boolean {
  if (type === "TwoButtonYesNo") return tickBox !== null && typeof tickBox === "object" && !Array.isArray(tickBox);
  return typeof type === "string" && AFTER_ANSWER_TYPED_TYPES.includes(type);
}

interface AfterAnswerPlan {
  message?: SpanText;
  moveAfterMs?: number;
  popup?: string;
  goTo?: string;
}

export function planAfterAnswer(cfg: AfterAnswer, previous: unknown, value: unknown): AfterAnswerPlan {
  if (cfg.then === "go_to") {
    const targets = cfg.go_to;
    if (!targets) return {};
    const key = typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "*";
    const screen = Object.prototype.hasOwnProperty.call(targets, key) ? targets[key] : targets["*"];
    return screen ? { goTo: screen } : {};
  }
  if (Array.isArray(value)) {
    const before = new Set(Array.isArray(previous) ? previous.map(String) : []);
    // The engine appends a new selection. A removal has no new value.
    value = value.filter(item => !before.has(String(item))).pop();
  }
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return {};

  const key = String(value);
  const plan: AfterAnswerPlan = {};
  if (cfg.then === "popup") {
    if (cfg.popup && (!cfg.popup_for?.length || cfg.popup_for.includes(key))) plan.popup = cfg.popup;
    return plan;
  }
  if (cfg.then === "message_stay" || cfg.then === "message_move") {
    if (cfg.messages && Object.prototype.hasOwnProperty.call(cfg.messages, key)) plan.message = cfg.messages[key];
  }
  if ((cfg.then === "move_after" || cfg.then === "message_move") && cfg.delay_ms !== undefined) {
    plan.moveAfterMs = cfg.delay_ms;
  }
  return plan;
}

export function stripVarTokens(text: string): string {
  return text.replace(SPAN_TOKEN_RE, "");
}
