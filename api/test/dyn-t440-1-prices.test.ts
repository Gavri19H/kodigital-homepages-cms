import { vaultPut } from "../src/leadgen/dyn-vault";
import { oneTapCharge, priceDeadline } from "../src/public/leadgen/dynamic/l10/server/charged-price";
import { PriceSide } from "./helpers/t07-checkout";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { describe, expect, it, vi } from "vitest";
import { addonComparison } from "../src/public/leadgen/dynamic/l9/client/price";

describe("piece 1", () => {
  it("T440.1-4 S0:CREW-D-LEFTOVERS empty, matching and absent product restrictions", async () => {
    const db = createDb(), worker = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "t07-fixture" };
    const plan = { appId: "extra", ref: "price_extra", introRef: "price_first", name: "Coaching", weeks: 4, price: { regular: 999 } };
    const side = new PriceSide([plan]);
    const product = { id: "extra", kind: "subscription" as const, regular_cents: 999, provider_ref: plan.ref };
    const offer = { id: "lgpo_t440", mode: "test" as const, provider: "stripe" as const, products: [product],
      price_lists: [], label_settings: {}, currency_display: "USD" };
    try {
      await vaultPut(worker.DB, worker, { kind: "product_offer", id: offer.id }, "stripe_secret_key", "sk_test_fixture");
      vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => side.answer(new Request(input, init)));
      for (const [id, products, expected] of [
        ["deleted", [], 999], ["eligible", ["prod_extra"], 499], ["unrestricted", undefined, 499],
      ] as const) {
        side.halfOff(id, products && [...products], false);
        const { amount } = await oneTapCharge(worker, offer, product, 499, id, priceDeadline());
        expect.soft(amount, `Add Coaching with ${id} coupon, saw ${amount}, expected ${expected} cents`).toBe(expected);
      }
    } finally { vi.unstubAllGlobals(); db.close(); }
  });

  it("T440.1-5 S0:ADDON-SAVING-ROUNDED whole percentage below or equal to the saving", () => {
    const usd = { code: "USD", display: "USD", rate: 1, decimals: 2 };
    for (const [now, expected] of [[3000, "37% OFF"], [2400, "50% OFF"], [4760, undefined], [4800, undefined]] as const) {
      const seen = addonComparison(4800, now, usd)?.badge;
      expect.soft(seen, `Open extra at ${now} vs 4800 cents, saw ${seen}, expected ${expected ?? "no badge"}`).toBe(expected);
    }
  });
});
