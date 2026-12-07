import type { DynReadyVariable } from "../../registry";

type ValueType = DynReadyVariable["valueType"];

function ready(key: string, label: string, group: string, valueType: ValueType = "text"): DynReadyVariable {
  return { lane: "l11", id: `ready:${key}`, label, group, valueType };
}

function momentVariables(valueType: ValueType, ...keys: string[]): DynReadyVariable[] {
  return keys.map(key => ready(`m_${key}`, `This moment: ${key.replaceAll("_", " ")}`, "This moment", valueType));
}

export const L11_READY: DynReadyVariable[] = [
  ready("account_email", "Account email", "App account"),
  ready("already_customer", "Already a customer", "App account", "bool"),
  ready("app_user_id", "App user ID", "App account"),
  ready("session_id", "Session ID", "Visitor"),
  ready("device_id", "Device ID", "Visitor"),
  ...momentVariables("text",
    "screen_id", "screen_name", "question_key", "answer", "answer_words", "first_answer", "part_name", "email", "first_name",
    "part", "text", "section", "action", "label", "platform", "url", "kind", "visual_name", "popup", "rule", "source", "reason",
    "plan_ids", "ab_variant", "plan_id", "plan_name", "plan_type", "currency", "provider", "addon_ids", "addon_id", "code",
    "payment_method", "error_message", "transaction_id", "first_purchase", "card_funding", "content_name", "addon_name"),
  ...momentVariables("number",
    "position", "seconds", "depth", "index", "total_answered", "total_time_ms", "price", "amount", "discount_percent"),
  ...momentVariables("money", "predicted_value"),
];
