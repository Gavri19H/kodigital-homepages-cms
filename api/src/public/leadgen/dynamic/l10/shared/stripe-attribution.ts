export const stripeTags = ["utm_source", "utm_campaign", "utm_medium", "utm_content", "utm_term"] as const;
export const stripeTouches = ["first", "latest"] as const;

export function stripeAttribution(raw: Record<string, unknown>): Record<string, string> {
  // Keep operator-defined click ID names inside each touch's value.
  const keys = ["lg_link_discount_code", "lg_link_referral_code",
    ...["source", "click_ids", ...stripeTags].flatMap(field => stripeTouches.map(touch => "lg_" + touch + "_" + field))];
  const result: Record<string, string> = {};
  for (const key of keys) {
    const value = raw[key];
    if (typeof value !== "string") continue;
    const bounded = value.trim().slice(0, 500).replace(/[\uD800-\uDBFF]$/u, "").trimEnd();
    if (bounded) result[key] = bounded;
  }
  return result;
}
