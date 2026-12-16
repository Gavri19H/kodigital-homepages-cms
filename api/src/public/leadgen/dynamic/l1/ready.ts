import { registerDynReadyVariable, type DynReadyVariable } from "../registry";
import { finiteNumber, isoDateMillis } from "./calc";

function ready(id: string, label: string, valueType: DynReadyVariable["valueType"]): DynReadyVariable {
  return { lane: "l1", group: "Ready-made", id, label, valueType };
}

export const L1_READY_VARIABLES: DynReadyVariable[] = [
  ready("ready:today", "Today", "date"),
  ready("ready:current_year", "This year", "number"),
  ready("ready:visitor_country", "Country", "text"),
  ready("ready:visitor_region", "Region / state (code)", "text"),
  ready("ready:visitor_region_name", "Region / state", "text"),
  ready("ready:visitor_city", "City", "text"),
  ready("ready:device", "Device", "text"),
  ready("ready:device_type", "Device (mobile or desktop)", "text"),
  ready("ready:os", "Operating system", "text"),
  ready("ready:language", "Language", "text"),
  ready("ready:page_url", "Page address", "text"),
  ready("ready:referrer", "Came from (referrer)", "text"),
  ready("ready:user_agent", "Browser", "text"),
  ready("ready:ab_variant", "A/B variant", "text"),
  ready("ready:screen_number", "Screen number", "number"),
  ready("ready:screen_id", "Screen id", "text"),
  ready("ready:questions_answered", "Questions answered", "number"),
  ready("ready:seconds_on_screen", "Seconds on this screen", "number"),
  ready("ready:seconds_in_quote", "Seconds in the funnel", "number"),
];

export function registerL1Ready(): void {
  for (const variable of L1_READY_VARIABLES) registerDynReadyVariable(variable);
}

type Sample = string | number | boolean;

const readyDefaults: Record<string, Sample> = {
  visitor_country: "US", visitor_region: "CA", visitor_region_name: "California", visitor_city: "Los Angeles", device: "Mobile", device_type: "mobile", os: "iOS",
  language: "English", referrer: "https://example.com/", user_agent: "Safari", ab_variant: "A",
  screen_number: 2, screen_id: "results", questions_answered: 3, seconds_on_screen: 12, seconds_in_quote: 60,
  fbp: "fb.1.1700000000000.123", fbc: "fb.1.1700000000000.example", visitor_id: "visitor-123",
  test_visit: false, link_discount_code: "WELCOME10", link_referral_code: "WALK2026",
  has_purchased: true, chosen_plan: "Weekly walking plan", price: 29, plan_weeks: 4,
  currency: "USD", account_email: "alex@example.com",
  plan_id: "lgpi_01J9W5TBHJ2WVSVKBK3X9W3N9A", plan_key: "four", plan_days: 28, plan_type: "4_week",
  regular_price: 36.25, discount_pct: 20, offer_status: "available", offer_arm: "fixed",
  link_code: "SOURCE20", link_code_kind: "discount", payment_provider: "stripe",
  transaction_id: "sub_plan", charged_amount: 29, charged_currency: "USD", first_purchase: "first",
  addon_name: "Move Club Coaching", addon_amount: 14.95, predicted_value: 93, final_predicted_value: 112,
  payment_method: "card", payment_error: "Card declined", card_funding: "credit", checkout_coupon_id: "Z4OV52SU",
};
const adExamples: Record<string, string> = {
  source: "Instagram", medium: "Social", campaign: "Spring walking plan", content: "Walking video", term: "walking",
};

export function readyDefault(
  variable: Pick<DynReadyVariable, "id" | "valueType"> & { example?: string }, today: string, pagePath: string,
): Sample {
  const name = variable.id.slice("ready:".length);
  if (name === "today") return today;
  if (name === "current_year") return Number(today.slice(0, 4));
  if (name === "page_url") return pagePath;
  const example = variable.example;
  if (example !== undefined) {
    switch (variable.valueType) {
      case "text": return example;
      case "date":
        if (isoDateMillis(example) !== undefined) return example;
        break;
      case "bool":
        if (/^(yes|true|1)$/i.test(example.trim())) return true;
        if (/^(no|false|0)$/i.test(example.trim())) return false;
        break;
      case "number": case "money": {
        const value = finiteNumber(example);
        if (value !== undefined) return value;
        break;
      }
    }
  }
  if (Object.hasOwn(readyDefaults, name)) return readyDefaults[name]!;
  const ad = /^ad_(?:first|latest)_(source|medium|campaign|content|term)$/.exec(name);
  if (ad) return adExamples[ad[1]!]!;
  if (name.startsWith("click_")) return "click-123";
  switch (variable.valueType) {
    case "bool": return false;
    case "date": return today;
    case "number": case "money": return 1;
    case "text": return "Example";
  }
}
