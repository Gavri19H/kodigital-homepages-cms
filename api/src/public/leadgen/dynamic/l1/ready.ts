import { registerDynReadyVariable, type DynReadyVariable } from "../registry";

function ready(id: string, label: string, valueType: DynReadyVariable["valueType"]): DynReadyVariable {
  return { lane: "l1", group: "Ready-made", id, label, valueType };
}

export const L1_READY_VARIABLES: DynReadyVariable[] = [
  ready("ready:today", "Today", "date"),
  ready("ready:current_year", "This year", "number"),
  ready("ready:visitor_country", "Country", "text"),
  ready("ready:visitor_region", "Region / state", "text"),
  ready("ready:device", "Device", "text"),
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
  ready("ready:seconds_in_quote", "Seconds in the quote", "number"),
];

export function registerL1Ready(): void {
  for (const variable of L1_READY_VARIABLES) registerDynReadyVariable(variable);
}

type Sample = string | number | boolean;

const readyDefaults: Record<string, Sample> = {
  visitor_country: "United States", visitor_region: "California", device: "Mobile", os: "iOS",
  language: "English", referrer: "https://example.com/", user_agent: "Safari", ab_variant: "A",
  screen_number: 2, screen_id: "results", questions_answered: 3, seconds_on_screen: 12, seconds_in_quote: 60,
  fbp: "fb.1.1700000000000.123", fbc: "fb.1.1700000000000.example", visitor_id: "visitor-123",
  test_visit: false, link_discount_code: "WELCOME10", link_referral_code: "WALK2026",
  has_purchased: true, chosen_plan: "Weekly walking plan", price: 29, plan_weeks: 4,
  currency: "USD", account_email: "alex@example.com",
};
const adExamples: Record<string, string> = {
  source: "Instagram", medium: "Social", campaign: "Spring walking plan", content: "Walking video", term: "walking",
};

export function readyDefault(
  variable: Pick<DynReadyVariable, "id" | "valueType">, today: string, pagePath: string,
): Sample {
  const name = variable.id.slice("ready:".length);
  if (name === "today") return today;
  if (name === "current_year") return Number(today.slice(0, 4));
  if (name === "page_url") return pagePath;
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
