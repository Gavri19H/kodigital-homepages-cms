import type { DynReadyVariable } from "../../registry";

type ValueType = DynReadyVariable["valueType"];
type ReadyVariable = DynReadyVariable & { example: string };

function ready(key: string, label: string, group: string, example: string, valueType: ValueType = "text"): ReadyVariable {
  return { lane: "l11", id: `ready:${key}`, label, group, valueType, example };
}

function momentVariables(valueType: ValueType, examples: Record<string, string>): ReadyVariable[] {
  return Object.entries(examples).map(([key, example]) =>
    ready(`m_${key}`, `This moment: ${key.replaceAll("_", " ")}`, "This moment", example, valueType));
}

export const L11_READY: ReadyVariable[] = [
  ready("account_email", "Account email", "App account", "alex@example.com"),
  ready("already_customer", "Already a customer", "App account", "No", "bool"),
  ready("app_user_id", "App user ID", "App account", "customer-123"),
  ready("session_id", "Session ID", "Visitor", "ec37e808-99ac-4b4a-9e0a-0dbe22c35015"),
  ready("device_id", "Device ID", "Visitor", "5a109159-b0a2-46c0-8fb6-7b980d0db2a3"),
  ready("ga4_measurement_id", "Measurement ID of this site", "Visit", "G-AB12CD34EF"),
  // L12 stores the visit's whole ad record (first and latest touch, click ids, fbp/fbc).
  ready("ad_ids", "All ad details (first and latest)", "Visit", "source, campaign and click ids"),
  ...momentVariables("text", {
    screen_id: "lgs_01J9W5TBHJ2WVSVKBK3X9W3N9A", screen_name: "What matters most to you?",
    question_key: "primary_goal", answer: "health_energy", answer_words: "More energy", first_answer: "true",
    part_name: "primary_goal", email: "walker@example.test", first_name: "Alex",
    part: "download_button", text: "What is included in my plan?", section: "lgs_01J9W5TBHJ2WVSVKBK3X9W3N9B",
    action: "link", label: "Download the app", platform: "ios", url: "https://apps.apple.com/app/id1234567890",
    kind: "line", visual_name: "Weight projection", popup: "lgs_01J9W5TBHJ2WVSVKBK3X9W3N9C",
    rule: "r1", source: "rule:r1", reason: "escape",
    plan_ids: "four,twelve", ab_variant: "twelve_default", plan_id: "twelve", plan_name: "12-Week Plan",
    plan_type: "12_week", currency: "CAD", provider: "stripe", addon_ids: "coaching,accelerator",
    addon_id: "coaching", code: "SOURCE20", payment_method: "card", error_message: "Card declined",
    transaction_id: "sub_plan", first_purchase: "first", card_funding: "credit", content_name: "plan_12_week",
    addon_name: "Move Club Coaching", google_conversion: "sent",
    ecommerce: "items, value and currency of the plan or add-on",
  }),
  ...momentVariables("number", {
    position: "3", seconds: "12", depth: "50", index: "2", total_answered: "16", total_time_ms: "46123",
    price: "37.25", amount: "37.25", discount_percent: "20",
  }),
  ...momentVariables("money", { predicted_value: "93" }),
];
