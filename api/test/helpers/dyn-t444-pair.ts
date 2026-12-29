import { type Stage } from "./t41-stage";
export const offers = ["Oak", "Pine"] as const;
type Offer = typeof offers[number];
export async function makePair(s: Stage) {
  const quote = await s.send("POST", "/quotes", {
    quote_name: "Trees", funnel_name: "Trees", activity: "quote_funnel", verticals: ["life"], status: "active",
  });
  const pair = await s.send("POST", "/auctions", {
    auction_name: "Pair", quote_id: s.rowId("leadgen_quotes", quote.public_id), status: "active",
  });
  const ids = {} as Record<Offer, string>;
  for (const name of offers) {
    const period = { count: 4, unit: "week" };
    const product = { key: "new_1", kind: "subscription", addon: false, name: name === "Oak" ? "Basic" : "Plus",
      regular_cents: name === "Oak" ? 2499 : 1999, interval: period, period, provider_ref: "price_" + name, labels: [] };
    const made = await s.send("POST", "/dyn/l8/offers", {
      name, provider: "stripe", mode: "live", status: "active", products: [product], price_lists: name === "Oak" ? [{ name: "Weekend", kind: "extra", items: [] }] : [],
      codes: { from_link: false, items: [] }, payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } },
      settings: { currency: { code: "USD", show: "offer", rates: [] }, wallets: { apple_pay: false, google_pay: false, paypal: false },
        labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    });
    ids[name] = String(made.id);
  }
  return { id: String(pair.public_id), ids };
}

export async function splitPage(s: Stage) {
  const { id, ids } = await makePair(s);
  const path = "/dyn/l8/auctions/" + id + "/members";
  const pair = (n: number) => ({ members: [{ offer: ids.Oak, share: n }, { offer: ids.Pine, share: 100 - n }] });
  await s.send("PUT", path, pair(42.5));
  const read = () => s.send("GET", path);
  return { id, ids, path, pair, read };
}
