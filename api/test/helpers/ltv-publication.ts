import { expect } from "vitest";
import { validServingJson, type LtvServingJson } from "../../src/public/leadgen/dynamic/l10/server/ltv-value";
const days = ["2026-11-30", "2026-12-01", "2026-12-02"] as const;
const stores = ["stripe", "paypro"] as const;
export function publication(version = "v1"): LtvServingJson {
  const keys: LtvServingJson["keys"] = {};
  for (const [index, family] of ["A", "B", "C", "D"].entries()) {
    for (const store of stores) {
      keys[`${family}|${store}`] = {
        days: Object.fromEntries(days.map((day, dayIndex) => [day, {
          future_cash: [index + (store === "paypro" ? 0.5 : 0), dayIndex + 0.125],
          first_payment_deduction_rate: 0.25,
          renewal_deduction_rate: 0.5,
        }])),
      };
    }
  }
  const doc: LtvServingJson = {
    status: "ok", version, data_version: "daily", model: "ltv13", model_key_version: "keys-v1",
    money_basis: "pre_fee", provider_map_version: "stores-v1", regime_start: days[1],
    calendar_year_days: 365, valid_from: days[0], valid_to: days[2],
    fx_rates_to_usd: { EUR: 1.25, JPY: 0.0067 }, paypro_payout_ratio: 0.8, keys,
  };
  expect(validServingJson(doc)).toBe(true);
  return doc;
}
