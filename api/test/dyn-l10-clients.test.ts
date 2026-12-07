import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { PaymentInputError, resolveBuyer } from "../src/public/leadgen/dynamic/l10/server/identity";
import {
  clearPlanCache, resolvePlanFromAppAccount, resolvePlanFromOffer,
} from "../src/public/leadgen/dynamic/l10/server/plans";
import {
  createStripeApi, STRIPE_API_VERSION, StripeApiError, stripeApiBase,
} from "../src/public/leadgen/dynamic/l10/server/stripe-api";

const appBase = "https://accounts.example.test/app";
const stripeBase = "https://provider.example.test/stripe";
const credential = "unit-test-credential";

afterEach(() => vi.restoreAllMocks());

function expectedPairs(value: unknown, key = ""): [string, string][] {
  if (value === undefined) return [];
  if (value === null || typeof value !== "object") return [[key, String(value ?? "")]];
  return Object.entries(value).flatMap(([field, child]) => {
    const scalarList = Array.isArray(value) && (child === null || typeof child !== "object");
    const nextKey = key ? `${key}[${scalarList ? "" : field}]` : field;
    return expectedPairs(child, nextKey);
  });
}

describe("Stripe REST client", () => {
  it("encodes nested subscription parameters as Stripe form pairs", async () => {
    const params = {
      metadata: { userId: "user_42", previous: null, note: "a+b & 10% / €", omitted: undefined },
      items: [{ price: "price_a", quantity: 0 }, { price: "price_b", tax_rates: ["tx_a", "tx_b"] }],
      expand: ["latest_invoice.confirmation_secret", "customer"],
      automatic_tax: { enabled: false },
      nested: [[true, null], [{ flags: [false] }]],
    };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: "sub_a" }));
    const api = createStripeApi(credential, { fetchImpl });
    const result = await api.call<{ id: string }>({ method: "POST", path: "/v1/subscriptions", params });

    expect(result).toEqual({ id: "sub_a" });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe("https://api.stripe.com/v1/subscriptions");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Content-Type")).toBe("application/x-www-form-urlencoded");

    const body = String(init?.body);
    const expected = new URLSearchParams(expectedPairs(params));
    expect(body).toBe(expected.toString());
    const decoded = new URLSearchParams(body);
    expect([...decoded]).toEqual([...expected]);
    expect(decoded.get("metadata[userId]")).toBe("user_42");
    expect(decoded.get("metadata[previous]")).toBe("");
    expect(decoded.get("items[0][price]")).toBe("price_a");
    expect(decoded.getAll("expand[]")).toEqual(params.expand);
    expect(decoded.get("nested[1][0][flags][]")).toBe("false");
  });

  it("sends the pinned version, bearer and caller's customer idempotency key", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: "cus_a" }));
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await createStripeApi(credential, { fetchImpl }).call({
      method: "POST", path: "/v1/customers", params: { metadata: { userId: "user_42" } },
      idempotencyKey: "pw-cust-user_42",
    });
    const [, init] = fetchImpl.mock.calls[0]!;
    const headers = new Headers(init?.headers);
    expect(headers.get("Authorization")).toBe(`Bearer ${credential}`);
    expect(STRIPE_API_VERSION).toBe("2025-10-29.clover");
    expect(headers.get("Stripe-Version")).toBe(STRIPE_API_VERSION);
    expect(headers.get("Idempotency-Key")).toBe("pw-cust-user_42");
    expect(init?.redirect).toBe("manual");
    expect(timeout).toHaveBeenCalledWith(15_000);
    expect(init?.signal).toBe(timeout.mock.results[0]?.value);
  });

  it.each([
    ["test", stripeBase],
    ["live", "https://api.stripe.com"],
  ] as const)("uses the %s base and puts GET parameters in the URL", async (mode, expectedBase) => {
    const env = { DYN_STRIPE_API_BASE: stripeBase + "/" } as Env;
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ data: [] }));
    const api = createStripeApi(credential, { base: stripeApiBase(env, mode), fetchImpl });
    await api.call({ method: "GET", path: "/v1/customers?limit=1", params: { email: "a+b@example.test" } });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe(expectedBase + "/v1/customers?limit=1&email=a%2Bb%40example.test");
    expect(init?.body).toBeUndefined();
    expect(new Headers(init?.headers).has("Idempotency-Key")).toBe(false);
  });

  it("defaults to Stripe in test mode when the override is unset or empty", () => {
    expect(stripeApiBase({} as Env, "test")).toBe("https://api.stripe.com");
    expect(stripeApiBase({ DYN_STRIPE_API_BASE: "" } as Env, "test")).toBe("https://api.stripe.com");
  });

  it("sends DELETE parameters in the body and accepts an empty 204 response", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    const api = createStripeApi(credential, { fetchImpl });
    await expect(api.call({
      method: "DELETE", path: "/v1/subscriptions/sub_a", params: { prorate: false },
    })).resolves.toBeUndefined();
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe("https://api.stripe.com/v1/subscriptions/sub_a");
    expect(init?.method).toBe("DELETE");
    expect(String(init?.body)).toBe("prorate=false");
  });

  it("maps a 402 card error and its Stripe request ID", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      error: { type: "card_error", code: "card_declined", decline_code: "insufficient_funds", message: "Declined" },
    }, { status: 402, headers: { "Request-Id": "req_decline" } }));
    const result = createStripeApi(credential, { fetchImpl }).call({ method: "POST", path: "/v1/payment_intents" });
    await expect(result).rejects.toBeInstanceOf(StripeApiError);
    await expect(result).rejects.toMatchObject({
      status: 402, type: "card_error", code: "card_declined", declineCode: "insufficient_funds",
      message: "Declined", requestId: "req_decline",
    });
  });

  it("keeps the configured key out of provider, non-JSON and transport errors", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: {
        type: credential, code: credential, decline_code: credential, message: `Invalid key: ${credential}`,
      } }, { status: 401, headers: { "Request-Id": credential } }))
      .mockResolvedValueOnce(new Response(credential, { status: 502 }))
      .mockRejectedValueOnce(new Error(credential));
    const api = createStripeApi(credential, { fetchImpl });
    for (const status of [401, 502, 0]) {
      const error: unknown = await api.call({ method: "GET", path: "/v1/customers" }).catch(reason => reason);
      expect(error).toBeInstanceOf(StripeApiError);
      expect(error).toMatchObject({ status });
      expect(String(error)).not.toContain(credential);
      expect(JSON.stringify(error)).not.toContain(credential);
    }
  });

  it("maps expiry of the configured abort signal to a timeout", async () => {
    const fetchImpl = vi.fn<typeof fetch>((_url, init) => new Promise((_resolve, reject) => {
      const signal = init!.signal!;
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }));
    const api = createStripeApi(credential, { timeoutMs: 5, fetchImpl });
    const result = api.call({ method: "GET", path: "/v1/customers" });
    await expect(result).rejects.toBeInstanceOf(StripeApiError);
    await expect(result).rejects.toMatchObject({ status: 0, code: "timeout" });
  });
});

const accountInput = { identity: "app_account", authorization: "Bearer profile-token", appApiBase: appBase } as const;

describe("buyer identity", () => {
  it("reads the authenticated profile and forwards its bearer with a six-second deadline", async () => {
    const user = { id: "Ab_-".repeat(8), email: "member@example.test" };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ success: true, data: { user } }));
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await expect(resolveBuyer({
      ...accountInput, appApiBase: appBase + "/", email: "other@example.test", fetchImpl,
    })).resolves.toStrictEqual({ userId: user.id, email: user.email });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe(appBase + "/users/profile");
    expect(init?.method).toBe("GET");
    expect(new Headers(init?.headers).get("Authorization")).toBe(accountInput.authorization);
    expect(init?.redirect).toBe("manual");
    expect(timeout).toHaveBeenCalledWith(6_000);
    expect(init?.signal).toBe(timeout.mock.results[0]?.value);
  });

  it.each([
    [401, "ACCOUNT_INVALID", 401], [403, "ACCOUNT_INVALID", 401], [500, "ACCOUNT_UNAVAILABLE", 503],
  ] as const)("maps profile HTTP %i to %s", async (httpStatus, code, status) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: httpStatus }));
    const result = resolveBuyer({ ...accountInput, fetchImpl });
    await expect(result).rejects.toBeInstanceOf(PaymentInputError);
    await expect(result).rejects.toMatchObject({ code, status });
  });

  it("rejects missing or malformed bearer headers before fetching", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    for (const authorization of [undefined, null, "Basic token", "Bearer ", "Bearer one two"]) {
      await expect(resolveBuyer({ ...accountInput, authorization, fetchImpl })).rejects.toMatchObject({
        code: "ACCOUNT_MISSING", status: 401,
      });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects unavailable or malformed profiles, including IDs unsafe for customer lookup", async () => {
    const email = "member@example.test";
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("offline"));
    const profiles = [
      { success: false, data: { user: { id: "member", email } } },
      { success: true, data: { id: "member", email } },
      { success: true, data: { user: { id: "two words", email } } },
      { success: true, data: { user: { id: "a".repeat(33), email } } },
      { success: true, data: { user: { id: "member" } } },
    ];
    for (const profile of profiles) fetchImpl.mockResolvedValueOnce(Response.json(profile));
    for (let i = 0; i < profiles.length + 1; i++) {
      await expect(resolveBuyer({ ...accountInput, fetchImpl })).rejects.toMatchObject({
        code: "ACCOUNT_UNAVAILABLE", status: 503,
      });
    }
  });

  it("normalizes an email buyer locally and rejects missing or invalid addresses", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const input = { ...accountInput, identity: "email", fetchImpl } as const;
    await expect(resolveBuyer({ ...input, email: "  Buyer+One@Example.Test " }))
      .resolves.toStrictEqual({ email: "buyer+one@example.test" });
    await expect(resolveBuyer(input)).rejects.toMatchObject({ code: "ACCOUNT_MISSING", status: 401 });
    for (const email of ["x@y", "x@@y.z", "x y@z.test"]) {
      await expect(resolveBuyer({ ...input, email })).rejects.toMatchObject({ code: "ACCOUNT_INVALID", status: 401 });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

const plan = {
  _id: "plan_week", name: "Weekly", type: "subscription", category: "join", currency: "usd",
  interval: "week", intervalCount: 1, price: 1999, firstChargePrice: 0, stripePriceId: "price_week",
  metadata: { intro_stripe_price_id: "price_intro" },
};

function catalog(entries: unknown[] = [plan]): Response {
  return Response.json({ success: true, data: entries });
}

describe("app-account plans", () => {
  beforeEach(clearPlanCache);

  it.each(["", " \t "])("rejects a blank plan ID %j before requesting the App catalog", async id => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(catalog([{ ...plan, _id: id }]));
    await expect(resolvePlanFromAppAccount(appBase, id, fetchImpl)).rejects.toMatchObject({ code: "PLAN_NOT_FOUND", status: 404 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("selects the exact catalog ID and projects the provider's prices and billing period", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(catalog([
      { ...plan, _id: "plan_week_extended", price: 4500 }, plan,
    ]));
    await expect(resolvePlanFromAppAccount(appBase, plan._id, fetchImpl)).resolves.toStrictEqual({
      planId: plan._id, name: "Weekly", category: "join", currency: "usd", interval: "week", intervalCount: 1,
      price: 1999, firstChargePrice: 0, stripePriceId: "price_week", introStripePriceId: "price_intro",
    });
    for (const id of ["plan_we", "Plan_week", plan.name, plan.stripePriceId]) {
      await expect(resolvePlanFromAppAccount(appBase, id, fetchImpl)).rejects.toMatchObject({
        code: "PLAN_NOT_FOUND", status: 404,
      });
    }
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe(appBase + "/stripe/plans");
    expect(init?.method).toBe("GET");
    expect(new Headers(init?.headers).has("Authorization")).toBe(false);
  });

  it("reuses one catalog across IDs for 60 seconds and refreshes at expiry", async () => {
    const other = { ...plan, _id: "plan_other", firstChargePrice: null };
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(catalog([plan, other]))
      .mockResolvedValueOnce(catalog([{ ...plan, price: 2199 }]));
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
    await resolvePlanFromAppAccount(appBase, plan._id, fetchImpl);
    now.mockReturnValue(60_999);
    const cached = await resolvePlanFromAppAccount(appBase + "/", other._id, fetchImpl);
    expect(cached.firstChargePrice).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    now.mockReturnValue(61_000);
    expect((await resolvePlanFromAppAccount(appBase, plan._id, fetchImpl)).price).toBe(2199);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("keeps separate catalogs for different app bases", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(catalog())
      .mockResolvedValueOnce(catalog([{ ...plan, price: 2500 }]));
    await resolvePlanFromAppAccount(appBase, plan._id, fetchImpl);
    expect((await resolvePlanFromAppAccount(appBase + "-two", plan._id, fetchImpl)).price).toBe(2500);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("excludes malformed entries while keeping valid plans in a mixed catalog", async () => {
    const overrides = [
      { type: undefined }, { interval: "year" }, { intervalCount: 0 }, { intervalCount: 1.5 },
      { price: "1999" }, { firstChargePrice: "0" }, { stripePriceId: null },
      { transitionsTo: null }, { trialDays: "7" }, { metadata: { intro_stripe_price_id: 5 } },
    ];
    const malformed = overrides.map((fields, index) => ({ ...plan, ...fields, _id: "bad_" + index }));
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(catalog([...malformed, plan]));
    for (const { _id } of malformed) {
      await expect(resolvePlanFromAppAccount(appBase, _id, fetchImpl)).rejects.toMatchObject({
        code: "PLAN_NOT_FOUND", status: 404,
      });
    }
    await expect(resolvePlanFromAppAccount(appBase, plan._id, fetchImpl)).resolves.toMatchObject({ planId: plan._id });
  });

  it("maps transport, HTTP, JSON and envelope failures to 502 without caching them", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(new Response("{"))
      .mockResolvedValueOnce(Response.json({ success: true, data: {} }))
      .mockResolvedValueOnce(Response.json({ success: false, data: [plan] }))
      .mockResolvedValueOnce(catalog());
    for (let i = 0; i < 5; i++) {
      const result = resolvePlanFromAppAccount(appBase, plan._id, fetchImpl);
      await expect(result).rejects.toBeInstanceOf(PaymentInputError);
      await expect(result).rejects.toMatchObject({ code: "PLANS_UPSTREAM", status: 502 });
    }
    await expect(resolvePlanFromAppAccount(appBase, plan._id, fetchImpl)).resolves.toMatchObject({ planId: plan._id });
  });
});

describe("offer plans", () => {
  const product = { id: "product_month", name: "Membership", regular_cents: 3500, provider_ref: "price_month" };

  it("uses the offer's product, currency, first charge and billing period", () => {
    expect(resolvePlanFromOffer({ ...product, first_cents: 0, period: { unit: "month", count: 2 } }, "eur"))
      .toStrictEqual({
        planId: product.id, name: product.name, category: "", price: 3500, firstChargePrice: 0, currency: "eur",
        stripePriceId: product.provider_ref, interval: "month", intervalCount: 2,
      });
  });

  it("defaults a missing period to four weeks and leaves an absent first charge unspecified", () => {
    const resolved = resolvePlanFromOffer(product, "usd");
    expect(resolved).toMatchObject({ interval: "week", intervalCount: 4 });
    expect(resolved.firstChargePrice).toBeUndefined();
  });
});
