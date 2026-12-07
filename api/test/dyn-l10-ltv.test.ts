import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildPayProLtv13Attribution, buildStripeLtv13Stamp, DEFAULT_LTV_PUBLICATION_URL,
  ltvDiagnostic, ltvEligible, readLtvPublication,
} from "../src/public/leadgen/dynamic/l10/server/ltv";
import {
  calculateLtv13Value, deriveModelKey, evaluateLtv13, isLtv13Decimal, isLtv13DeductionRate,
  LTV13_INPUT_KEYS, LTV13_KEYS, regimeOf, sameLtv13Decimal, validServingJson, type LtvServingJson,
} from "../src/public/leadgen/dynamic/l10/server/ltv-value";
import type { ResolvedPlan } from "../src/public/leadgen/dynamic/l10/server/plans";

const days = ["2026-11-30", "2026-12-01", "2026-12-02"] as const;
const stores = ["stripe", "paypro"] as const;
const plan: ResolvedPlan = {
  planId: "weekly", name: "Weekly", category: "join", interval: "week", intervalCount: 1,
  price: 4900, firstChargePrice: 990, stripePriceId: "price_weekly", currency: "EuR",
};
// Just before midnight on December 1 in UTC, already December 2 in this offset.
const purchasedAtMs = Date.parse("2026-12-02T00:30:00+02:00");

function publication(version = "v1"): LtvServingJson {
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

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("purchase labels", () => {
  it("stamps the Stripe invoice charge and retains the plan currency spelling", () => {
    const inputKeys = [
      "ltv13_version", "ltv13_model", "ltv13_future_cash_usd", "ltv13_deduction_rate", "ltv13_fx_rate_to_usd",
    ];
    expect(LTV13_INPUT_KEYS).toEqual(inputKeys);
    expect(LTV13_KEYS).toEqual(["ltv13_value", ...inputKeys, "ltv13_currency"]);
    const input = { json: publication(), plan, purchasedAtMs, currency: "eur" };
    const stamp = buildStripeLtv13Stamp({ ...input, chargedAmountCents: 2100 });
    expect(stamp).toStrictEqual({
      ltv13_version: "v1", ltv13_model: "ltv13", ltv13_future_cash_usd: "2.125",
      ltv13_deduction_rate: "0.25", ltv13_fx_rate_to_usd: "1.25", ltv13_currency: "EuR", ltv13_value: "21.812500",
    });
    expect(Object.keys(stamp!).sort()).toEqual([...LTV13_KEYS].sort());
    const { ltv13_value, ...inputs } = stamp!;
    expect(ltv13_value).toBe(calculateLtv13Value(inputs, 2100, "eur"));
    expect(buildStripeLtv13Stamp({ ...input, chargedAmountCents: 0 })?.ltv13_value).toBe("2.125000");
  });

  it("builds the seven PayPro attribution values from its charge and payout ratio", () => {
    const input = { json: publication(), plan, purchasedAtMs, currency: "EuR" };
    const stamp = buildPayProLtv13Attribution({ ...input, chargeCents: 2100 });
    expect(stamp).toStrictEqual({
      ltv13_version: "v1", ltv13_model: "ltv13", ltv13_future_cash_usd: "2.625",
      ltv13_deduction_rate: "0.25", ltv13_fx_rate_to_usd: "1.25", ltv13_currency: "EuR", ltv13_value: "18.375000",
    });
    expect(Object.keys(stamp!).sort()).toEqual([...LTV13_KEYS].sort());
    expect(buildPayProLtv13Attribution({ ...input, chargeCents: 0 })?.ltv13_value).toBe("2.625000");
  });

  it.each([
    ["monthly", { ...plan, interval: "month" }, { enabled: true }, "offer"],
    ["non-join app account", { ...plan, category: "other" }, { enabled: true }, "app_account"],
    ["disabled", plan, { enabled: false }, "app_account"],
    ["unconfigured", plan, undefined, "offer"],
  ] as const)("omits stamps for a %s purchase", (_name, selectedPlan, settings, source) => {
    const eligible = ltvEligible(selectedPlan, settings, source);
    expect(eligible).toBe(false);
    const input = { json: publication(), plan: selectedPlan, purchasedAtMs, currency: "EuR" };
    expect(eligible ? buildStripeLtv13Stamp({ ...input, chargedAmountCents: 100 }) : undefined).toBeUndefined();
    expect(eligible ? buildPayProLtv13Attribution({ ...input, chargeCents: 100 }) : undefined).toBeUndefined();
  });

  it("accepts enabled weekly app-account join plans and weekly offer plans without a category", () => {
    expect(ltvEligible(plan, { enabled: true }, "app_account")).toBe(true);
    expect(ltvEligible({ ...plan, category: "" }, { enabled: true }, "offer")).toBe(true);
  });

  it("omits the entire stamp when the model day or invoice inputs are unavailable", () => {
    const input = { json: publication(), plan, purchasedAtMs, currency: "eur" };
    const outside = Date.parse("2026-12-03T00:00:00Z");
    const monthly: ResolvedPlan = { ...plan, interval: "month" };
    expect(buildStripeLtv13Stamp({ ...input, plan: monthly, chargedAmountCents: 100 })).toBeUndefined();
    expect(buildPayProLtv13Attribution({ ...input, plan: monthly, chargeCents: 100 })).toBeUndefined();
    expect(buildStripeLtv13Stamp({ ...input, purchasedAtMs: outside, chargedAmountCents: 100 })).toBeUndefined();
    expect(buildPayProLtv13Attribution({ ...input, purchasedAtMs: outside, chargeCents: 100 })).toBeUndefined();
    expect(buildStripeLtv13Stamp({ ...input, currency: "jpy", chargedAmountCents: 100 })).toBeUndefined();
    expect(buildStripeLtv13Stamp({ ...input, chargedAmountCents: 1.5 })).toBeUndefined();
    expect(buildPayProLtv13Attribution({ ...input, chargeCents: NaN })).toBeUndefined();
  });

  it("keeps a 200-character PayPro attribution and omits an overlong one as a set", () => {
    const input = { plan, purchasedAtMs, chargeCents: 0, currency: "EuR" };
    const version = "v".repeat(200);
    expect(buildPayProLtv13Attribution({ ...input, json: publication(version) })?.ltv13_version).toBe(version);
    expect(buildPayProLtv13Attribution({ ...input, json: publication(version + "v") })).toBeUndefined();
  });

  it("preserves exact decimal comparison, six-place half-up ties and zero-decimal charge units", () => {
    expect(isLtv13Decimal("1e-400")).toBe(true);
    expect(isLtv13Decimal("1e-401")).toBe(false);
    expect(isLtv13DeductionRate("1.0000000000000000001")).toBe(false);
    expect(sameLtv13Decimal("10e-1", "1.00")).toBe(true);
    expect(sameLtv13Decimal("1.0000000000000000001", "1")).toBe(false);
    const inputs = { ltv13_future_cash_usd: "5e-7", ltv13_deduction_rate: "0", ltv13_fx_rate_to_usd: "1" };
    expect(calculateLtv13Value({ ...inputs, ltv13_currency: "EUR" }, 1, "eur")).toBe("0.010001");
    expect(calculateLtv13Value({ ...inputs, ltv13_currency: "JPY" }, 1, "jpy")).toBe("1.000001");
  });
});

describe("public segments publication", () => {
  it("reads the live default with a manual redirect policy and a 1500 ms deadline", async () => {
    const doc = publication();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json(doc));
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await expect(readLtvPublication(undefined, fetchImpl)).resolves.toEqual(doc);
    expect(DEFAULT_LTV_PUBLICATION_URL).toBe("https://move-club-ltv-model.s3.us-east-2.amazonaws.com/segments/current.json");
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe(DEFAULT_LTV_PUBLICATION_URL);
    expect(init?.method ?? "GET").toBe("GET");
    expect(init?.redirect).toBe("manual");
    expect(timeout).toHaveBeenCalledWith(1500);
    expect(init?.signal).toBe(timeout.mock.results[0]?.value);
  });

  it("rejects HTTP errors, redirects, malformed JSON and invalid publication rows", async () => {
    const doc = publication();
    const badRow = { ...doc, keys: { ...doc.keys, unused: { days: { [days[0]]: {} } } } };
    expect(validServingJson(badRow)).toBe(false);
    const responses = [
      new Response(null, { status: 404 }), new Response(null, { status: 302 }),
      new Response("{"), Response.json({ ...doc, status: undefined }), Response.json(badRow),
    ];
    for (const response of responses) {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response);
      await expect(readLtvPublication("https://ltv.example/invalid", fetchImpl)).resolves.toBeUndefined();
      expect(fetchImpl).toHaveBeenCalledOnce();
    }
  });

  it("accepts the 131072-character boundary and omits an oversized valid publication", async () => {
    const doc = publication();
    const body = JSON.stringify(doc).padEnd(131_072, " ");
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(body))
      .mockResolvedValueOnce(new Response(body + " "));
    await expect(readLtvPublication("https://ltv.example/limit", fetchImpl)).resolves.toEqual(doc);
    await expect(readLtvPublication("https://ltv.example/oversize", fetchImpl)).resolves.toBeUndefined();
  });

  it("returns undefined when the lookup times out", async () => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    const fetchImpl = vi.fn<typeof fetch>((_url, init) => new Promise((_resolve, reject) => {
      init!.signal!.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
    }));
    const read = readLtvPublication("https://ltv.example/timeout", fetchImpl);
    controller.abort();
    await expect(read).resolves.toBeUndefined();
  });

  it("drops a valid body that finishes after the deadline", async () => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    const bytes = new TextEncoder().encode(JSON.stringify(publication()));
    const body = new ReadableStream<Uint8Array>({
      pull(stream) {
        controller.abort();
        stream.enqueue(bytes);
        stream.close();
      },
    }, { highWaterMark: 0 });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(body));
    await expect(readLtvPublication("https://ltv.example/slow-body", fetchImpl)).resolves.toBeUndefined();
  });

  it("caches a publication for exactly 60 seconds and isolates other publication URLs", async () => {
    vi.useFakeTimers();
    const a = publication("a1");
    const b = publication("b1");
    const updated = publication("a2");
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(a))
      .mockResolvedValueOnce(Response.json(updated))
      .mockResolvedValueOnce(Response.json(b));
    const url = "https://ltv.example/ttl-a";
    await expect(readLtvPublication(url, fetchImpl)).resolves.toEqual(a);
    vi.advanceTimersByTime(59_999);
    await expect(readLtvPublication(url, fetchImpl)).resolves.toEqual(a);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    await expect(readLtvPublication(url, fetchImpl)).resolves.toEqual(updated);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await expect(readLtvPublication("https://ltv.example/ttl-b", fetchImpl, "a1")).resolves.toEqual(b);
    await expect(readLtvPublication(url, fetchImpl)).resolves.toEqual(updated);
    await expect(readLtvPublication(url, fetchImpl, "a1")).resolves.toEqual(a);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("rotates overlapping refreshes in the order their publications are observed", async () => {
    vi.useFakeTimers();
    let finishPending!: (response: Response) => void;
    const pendingResponse = new Promise<Response>(done => { finishPending = done; });
    const first = publication("v1");
    const second = publication("v2");
    const third = publication("v3");
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(first))
      .mockReturnValueOnce(pendingResponse)
      .mockResolvedValueOnce(Response.json(second));
    const url = "https://ltv.example/overlapping";
    await expect(readLtvPublication(url, fetchImpl)).resolves.toEqual(first);
    vi.advanceTimersByTime(60_000);
    const pendingRead = readLtvPublication(url, fetchImpl);
    await expect(readLtvPublication(url, fetchImpl)).resolves.toEqual(second);
    finishPending(Response.json(third));
    await expect(pendingRead).resolves.toEqual(third);
    await expect(readLtvPublication(url, fetchImpl)).resolves.toEqual(third);
    await expect(readLtvPublication(url, fetchImpl, "v2")).resolves.toEqual(second);
    await expect(readLtvPublication(url, fetchImpl, "v1")).resolves.toEqual(third);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("retains only the preceding version, including across a same-version refresh", async () => {
    vi.useFakeTimers();
    const first = publication("one");
    const second = publication("two");
    const third = publication("three");
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(first))
      .mockResolvedValueOnce(Response.json(second))
      .mockResolvedValueOnce(Response.json(second))
      .mockResolvedValueOnce(Response.json(third));
    const url = "https://ltv.example/rolling";
    await expect(readLtvPublication(url, fetchImpl)).resolves.toEqual(first);
    vi.advanceTimersByTime(60_000);
    await expect(readLtvPublication(url, fetchImpl, "one")).resolves.toEqual(first);
    await expect(readLtvPublication(url, fetchImpl, "unknown")).resolves.toEqual(second);
    vi.advanceTimersByTime(60_000);
    await expect(readLtvPublication(url, fetchImpl, "one")).resolves.toEqual(first);
    vi.advanceTimersByTime(60_000);
    await expect(readLtvPublication(url, fetchImpl, "one")).resolves.toEqual(third);
    await expect(readLtvPublication(url, fetchImpl, "two")).resolves.toEqual(second);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("includes the lookup reason and response size in the caller's alert", () => {
    const reason = "ltv_lookup_response_too_large";
    const alert = ltvDiagnostic(reason, { length: 131_073 });
    expect(alert.text.trim()).not.toBe("");
    expect(alert.context).toMatchObject({ length: 131_073 });
    expect(JSON.stringify(alert)).toContain(reason);
  });
});

const referenceRoot = process.env.DYN_L10_REF;
describe.skipIf(!referenceRoot || !existsSync(referenceRoot))("live LTV parity", () => {
  it.each(stores)("matches %s evaluation and invoice arithmetic across plans, days, amounts and currencies", async (provider) => {
    const root = referenceRoot!;
    const value = await import(/* @vite-ignore */ resolve(root, "src/ltv/value.ts"));
    const schema = await import(/* @vite-ignore */ resolve(root, "payment-worker/src/schema.ts"));
    const json = publication();
    for (const intervalCount of [1, 4, 12]) {
      for (const purchaseDay of days) {
        const period = { planPeriodDays: intervalCount * 7, store: provider };
        const purchase = { firstChargeDate: purchaseDay };
        const family = value.deriveModelKey(period, purchase, value.regimeOf(json));
        expect(deriveModelKey(period, purchase, regimeOf(json))).toBe(family);
        for (const currency of ["eur", "JPY"]) {
          for (const minor of [0, 1, 2101, 123456]) {
            const input = {
              json, modelKey: `${family}|${provider}`, purchaseDay, provider, currency,
              firstPaymentAmount: minor / (currency === "JPY" ? 1 : 100),
            };
            const expected = value.evaluateLtv13(input);
            const label = `${input.modelKey} ${purchaseDay} ${minor} ${currency}`;
            expect(expected, label).not.toBeNull();
            expect(evaluateLtv13(input), label).toStrictEqual(expected);
            const metadata = { ...expected, ltv13_currency: currency };
            expect(calculateLtv13Value(metadata, minor, currency), label).toBe(schema.calculateLtv13Value(metadata, minor, currency));
          }
        }
      }
    }
  });
});
