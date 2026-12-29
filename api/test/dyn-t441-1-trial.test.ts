import { describe, it } from "vitest";
import { planDescriptions } from "../src/admin/leadgen/dynamic/l8/ui-offer-settings";
import { DEFAULT_OFFER_SETTINGS, type OfferProduct } from "../src/public/leadgen/dynamic/l8/model";

describe("piece 1", () => {
  const base: OfferProduct = { key: "new_1", name: "Plan A", kind: "subscription", addon: false,
    regular_cents: 2499, interval: { unit: "week", count: 4 }, labels: [], provider_ref: "price_t29plana" };
  const doc = { provider: "stripe" as const, settings: DEFAULT_OFFER_SETTINGS };
  const trial = { ...base, trial_days: 7, first_cents: 999 };
  const another: OfferProduct = { ...base, key: "new_2", name: "Plan B", provider_ref: "price_t29extra" };
  function check(action: string, products: OfferProduct[], expected: string | RegExp) {
    const line = planDescriptions(products, doc, true)[0]!;
    if (!line.brief || !(typeof expected === "string" ? line.brief === expected : expected.test(line.brief)))
      throw Error(action + " saw " + (line.brief || line.full) + " expected " + expected);
  }
  it("T441.1-13 S0:OFFER-TRIAL-LINE initial trial", () =>
    check("Open trial", [trial], "Trial 7 days, USD 9.99 · then 24.99 / 4 weeks"));
  it("T441.1-13 S0:OFFER-TRIAL-LINE equal amounts", () =>
    check("Open same plan", [{ ...trial, first_cents: 2499 }], /^Trial 7 days, USD 24\.99 \/ 4 weeks$/));
  it("T441.1-13 S0:OFFER-TRIAL-LINE renews into another", () =>
    check("Open different renewal", [{ ...trial, interval: { unit: "week", count: 1 }, renews_into: "new_2" }, another],
      "Trial 7 days, USD 9.99 · then 24.99 / 4 weeks"));
  it("T441.1-13 S0:OFFER-TRIAL-LINE same amount on another plan", () =>
    check("Open different plan at equal price", [{ ...trial, first_cents: 2499, interval: { unit: "week", count: 1 }, renews_into: "new_2" }, another],
      "Trial 7 days, USD 24.99 · then 24.99 / 4 weeks"));
  it("T441.1-13 S0:OFFER-TRIAL-LINE old one-time", () =>
    check("Open old one-time", [{ ...base, addon: true, kind: "one_time", interval: { unit: "once", count: 1 } }], "USD 24.99 once"));
});
