import { createHmac } from "node:crypto";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import type { DynPaymentOffer } from "../src/public/leadgen/dynamic/registry";
import { CLICK_ID_PARAMS } from "../src/public/leadgen/dynamic/shared/attribution";
import { DYN_MOMENTS, DYN_MOMENT_LABELS, newEventId } from "../src/public/leadgen/dynamic/shared/moments";
import type { Code, PriceList, PriceListItem, Product, ProductOffer } from "../src/public/leadgen/dynamic/shared/product-offer";
import { base64UrlDecode, base64UrlEncode, type TestTokenClaims } from "../src/public/leadgen/dynamic/shared/test-visit";
import { mintTestToken, verifyTestToken } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { DYN_THEME_GROUP_KEYS, EMPTY_THEME_GROUP_DEFAULTS } from "../src/public/leadgen/dynamic/shared/theme-groups";
import {
  evaluateCalc, fillSpans, parseVarRef, validateCalc, type CalcNode, type CalcOp,
} from "../src/public/leadgen/dynamic/shared/variables";

describe("variable references", () => {
  it.each([
    ["answer:car_year", "answer", "car_year"],
    ["ready:today", "ready", "today"],
    ["calc:plan-2", "calc", "plan-2"],
    ["timer:T_01", "timer", "T_01"],
  ])("parses %s", (ref, kind, name) => {
    expect(parseVarRef(ref)).toEqual({ kind, name });
  });

  it("rejects unknown kinds, malformed names, and expressions", () => {
    for (const ref of [
      "", "car_year", "answer:", "custom:today", "Answer:age", "answer:x:y", "answer:x;alert(1)",
      "calc:x + 1", "ready:a.b", "timer:t\n", " answer:x", null, 7,
    ]) {
      expect(parseVarRef(ref), String(ref)).toBeNull();
    }
  });
});

const arities: [CalcOp, number][] = [
  ["add", 2], ["sub", 2], ["mul", 2], ["div", 2], ["pow", 2], ["round", 1],
  ["days_between", 2], ["add_days", 2], ["add_weeks", 2], ["count_chosen", 1], ["if", 2],
];

function rounded(node: CalcNode): CalcNode {
  return { op: "round", args: [node], digits: 2 };
}

function balancedSum(depth: number): CalcNode {
  if (depth === 0) return { num: 1 };
  return { op: "add", args: [balancedSum(depth - 1), balancedSum(depth - 1)] };
}

describe("calculation validation", () => {
  it.each(arities)("enforces the argument count for %s", (op, arity) => {
    const args = Array.from({ length: arity }, () => ({ num: 1 }));
    const node = { op, args, ...(op === "if" ? { cond: { field: "state", op: "eq", value: "CA" } } : {}) };
    expect(validateCalc(node)).toEqual([]);
    expect(validateCalc({ ...node, args: args.slice(1) })).not.toEqual([]);
    expect(validateCalc({ ...node, args: [...args, { num: 2 }] })).not.toEqual([]);
  });

  it("accepts the four leaf shapes and rejects malformed or ambiguous nodes", () => {
    for (const leaf of [{ num: 0 }, { text: "" }, { date: "2026-12-07" }, { var: "ready:today" }]) {
      expect(validateCalc(leaf)).toEqual([]);
    }
    for (const invalid of [
      null, [], "answer:x", {}, { num: "3" }, { num: Infinity }, { text: 3 }, { date: false },
      { var: "answer:x;alert(1)" }, { num: 1, text: "two" }, { op: "add", args: null },
      { op: "round", args: [{ num: 0 }], text: "extra" }, { op: "round", args: [{ num: 0 }], digits: "2" },
    ]) {
      expect(validateCalc(invalid)).not.toEqual([]);
    }
  });

  it("rejects unlisted operations, including inherited object names, inside a tree", () => {
    for (const op of ["average", "constructor", "__proto__", "toString"]) {
      expect(validateCalc({ op: "round", args: [{ op, args: [] }] })).not.toEqual([]);
    }
  });

  it("accepts depth 12 and rejects depth 13, including a caller-supplied starting depth", () => {
    let node: CalcNode = { num: 3 };
    for (let depth = 0; depth < 12; depth++) node = rounded(node);
    expect(validateCalc(node)).toEqual([]);
    expect(validateCalc(rounded(node)).join(" ")).toMatch(/depth.*12/);
    expect(validateCalc({ num: 0 }, 12)).toEqual([]);
    expect(validateCalc(rounded({ num: 0 }), 12)).not.toEqual([]);
  });

  it("counts nodes across sibling subtrees and accepts exactly 64", () => {
    const tree = rounded(balancedSum(5)); // 1 round + 31 adds + 32 leaves.
    expect(validateCalc(tree)).toEqual([]);
    expect(validateCalc(rounded(tree)).join(" ")).toMatch(/64 nodes/);
  });
});

describe("calculation leaves and text spans", () => {
  it("resolves variable leaves and returns typed literals unchanged", () => {
    const chosen = ["one", "two"];
    const scope = vi.fn(() => chosen);
    expect(evaluateCalc({ var: "answer:choices" }, scope)).toBe(chosen);
    expect(evaluateCalc({ num: 0 }, scope)).toBe(0);
    expect(evaluateCalc({ text: "1 + 2" }, scope)).toBe("1 + 2");
    expect(evaluateCalc({ date: "2026-12-07" }, scope)).toBe("2026-12-07");
    expect(scope.mock.calls).toEqual([["answer:choices"]]);
  });

  it("returns undefined for operations without evaluating their arguments", () => {
    const scope = vi.fn();
    for (const [op, arity] of arities) {
      expect(evaluateCalc({ op, args: Array(arity).fill({ var: "answer:age" }) }, scope)).toBeUndefined();
    }
    expect(scope).not.toHaveBeenCalled();
  });

  it("replaces repeated tokens, preserves zero and false, and ignores span formatting", () => {
    const values: Record<string, unknown> = { "answer:n": 0, "answer:b": false, "ready:s": "$&", "calc:z": null };
    const spans = {
      n: { var: "answer:n", format: "percent" }, b: { var: "answer:b" }, s: { var: "ready:s" },
      z: { var: "calc:z" }, u: { var: "timer:unset" },
    };
    expect(fillSpans("{{v:n}}/{{v:b}}/{{v:n}}/{{v:s}}/{{v:z}}/{{v:u}}", spans, ref => values[ref]))
      .toBe("0/false/0/$&//");
  });

  it("leaves malformed tokens literal and resolves only own span keys", () => {
    const key = "a".repeat(32);
    const scope = vi.fn(() => "ok");
    const text = `{{v:${key}}} {{v:${key}a}} {{v:A}} {{v:}} [{{v:missing}}{{v:constructor}}{{v:__proto__}}]`;
    expect(fillSpans(text, { [key]: { var: "ready:today" } }, scope))
      .toBe(`ok {{v:${key}a}} {{v:A}} {{v:}} []`);
    expect(scope.mock.calls).toEqual([["ready:today"]]);
  });
});

describe("shared catalogs", () => {
  it("lists the 31 distinct moments in contract order with a label for each", () => {
    // contract B21, L9b-38
    const ordered = [
      "quote_started screen_seen answer quote_completed button_tapped collapsible_opened slide_changed",
      "scroll_depth time_on_screen popup_shown popup_answered popup_closed popup_converted email_given paywall_seen",
      "plan_picked code_applied checkout_opened payment_info_added payment_failed payment_form_failed",
      "payment_retried purchase addon_viewed addon_accepted addon_declined account_made app_link_opened visual_started part_seen scratch_revealed",
    ].join(" ").split(" ");
    expect(DYN_MOMENTS).toHaveLength(31);
    expect(new Set(DYN_MOMENTS).size).toBe(31);
    expect(DYN_MOMENTS).toEqual(ordered);
    for (const moment of DYN_MOMENTS) expect(DYN_MOMENT_LABELS[moment]).toMatch(/^[A-Z][a-z -]+$/);
  });

  it("generates distinct UUIDs for events", () => {
    const id = newEventId();
    expect(id).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
    expect(newEventId()).not.toBe(id);
  });

  it("generates a v4 event UUID from getRandomValues without randomUUID", () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => {
      bytes.set([0, 1, 2, 3, 4, 5, 0xf6, 7, 0xc8, 9, 10, 11, 12, 13, 14, 15]);
      return bytes;
    });
    vi.stubGlobal("crypto", { getRandomValues });
    try {
      expect(newEventId()).toBe("00010203-0405-4607-8809-0a0b0c0d0e0f");
      expect(getRandomValues).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("defines shared payment offer, product, price-list, and code types", () => {
    expectTypeOf<ProductOffer["provider"]>().toEqualTypeOf<"stripe" | "paypro">();
    expectTypeOf<ProductOffer["mode"]>().toEqualTypeOf<"test" | "live">();
    expectTypeOf<Product["kind"]>().toEqualTypeOf<"subscription" | "one_time" | "addon">();
    expectTypeOf<Pick<Product, "addon_route">>().toEqualTypeOf<{ addon_route?: "special" | "feature_unlock" }>();
    expectTypeOf<Pick<DynPaymentOffer, "wallets" | "ab_variant_var" | "payment_settings">>().toEqualTypeOf<{
      wallets?: { apple_pay: boolean; google_pay: boolean };
      ab_variant_var?: string;
      payment_settings?: {
        plan_source?: "app_account" | "offer";
        identity?: "app_account" | "email";
        app_api_base?: string;
        ltv?: { enabled: boolean; url?: string };
        predicted_value_var?: string;
        paypro?: { delivery: "iframe" | "redirect"; page_template?: string; parent_domain?: string };
        fallback_offer_id?: string;
      };
    }>();
    expectTypeOf<PriceList["items"]>().toEqualTypeOf<PriceListItem[]>();
    expectTypeOf<PriceListItem["product_id"]>().toEqualTypeOf<Product["id"]>();
    expectTypeOf<Code["kind"]>().toEqualTypeOf<"discount" | "referral">();
  });

  it("round-trips a fully populated payment offer through JSON", () => {
    const offer: DynPaymentOffer = {
      id: "offer-monthly",
      name: "Monthly offer",
      provider: "stripe",
      mode: "test",
      currency_display: "USD",
      products: [{
        id: "monthly",
        name: "Monthly plan",
        kind: "subscription",
        regular_cents: 1200,
        first_cents: 600,
        renews_into: "monthly",
        trial_days: 7,
        provider_ref: "price-monthly",
        app_plan_id: "plan-monthly",
        period: { unit: "month", count: 1 },
        addon_route: "special",
        paypro_variant: "monthly-variant",
        plan_type_label: "Monthly",
      }],
      price_lists: [{
        id: "promotion",
        name: "Promotion",
        sale_label_pattern: "First month free",
        ends_at: "2026-12-31T00:00:00Z",
        items: [{ product_id: "monthly", provider_ref: "price-promotion", price_cents: 0 }],
      }],
      label_settings: { checkout: "Subscribe" },
      wallets: { apple_pay: true, google_pay: true },
      ab_variant_var: "ready:offer_variant",
      payment_settings: {
        plan_source: "app_account",
        identity: "app_account",
        app_api_base: "https://app.example/api",
        ltv: { enabled: true, url: "https://app.example/segments" },
        predicted_value_var: "calc:predicted_value",
        paypro: { delivery: "iframe", page_template: "monthly", parent_domain: "checkout.example" },
        fallback_offer_id: "offer-fallback",
      },
    };

    expect(JSON.parse(JSON.stringify(offer))).toStrictEqual(offer);
  });

  it("defines the five click parameters and five empty theme groups", () => {
    expect(CLICK_ID_PARAMS).toEqual(["fbclid", "gclid", "ttclid", "aleid", "alart"]);
    expect(DYN_THEME_GROUP_KEYS).toEqual(["motion", "popups", "visuals", "checkout", "card_look"]);
    expect(Object.keys(EMPTY_THEME_GROUP_DEFAULTS)).toEqual(DYN_THEME_GROUP_KEYS);
    for (const key of DYN_THEME_GROUP_KEYS) expect(EMPTY_THEME_GROUP_DEFAULTS[key]).toEqual({});
  });
});

describe("signed test visits", () => {
  const secret = "test-visit-fixture";
  const now = 1_800_000_000;
  const week = 7 * 24 * 60 * 60;
  const claims = { q: 42, exp: now + 60, test: true };
  // Generated independently with HMAC-SHA256 over the ASCII payload segment.
  const fixture = "eyJxIjo0MiwiZXhwIjoxODAwMDAwMDYwLCJ0ZXN0Ijp0cnVlfQ.KNXRAt1F1jXWld3NJzDgaf3jhlS0KIcQsLU0Q2QM1jk";
  const legacyFixture = "eyJxIjo0MiwiZXhwIjoxODAwMDAwMDYwfQ.DFKk3XFn7BlYEGanr_8iA7s64P4mY31TLkCb0EVT2LY";

  it("round-trips bytes as canonical unpadded base64url", () => {
    const bytes = Uint8Array.from([0xfb, 0xff]);
    expect(base64UrlEncode(bytes)).toBe("-_8");
    expect(base64UrlDecode("-_8")).toEqual(bytes);
    for (const bad of ["+/8=", "-_8=", "-_8\n", "-_9", "A"]) expect(() => base64UrlDecode(bad)).toThrow();
  });

  it("matches the signed wire fixture and verifies the original claims", async () => {
    expectTypeOf<TestTokenClaims["test"]>().toEqualTypeOf<boolean>();
    expect(await mintTestToken(secret, { q: claims.q, exp: claims.exp })).toBe(fixture);
    expect(await mintTestToken(secret, claims)).toBe(fixture);
    expect(await verifyTestToken(secret, fixture, now)).toStrictEqual(claims);
  });

  it("keeps unexpired links minted before the test flag marked as test visits", async () => {
    expect(await verifyTestToken(secret, legacyFixture, now)).toStrictEqual(claims);
    expect(await verifyTestToken(secret, legacyFixture, claims.exp)).toBeNull();
  });

  it("mints equivalent claims from quote options, including a forced offer", async () => {
    const forced = { q: 42, exp: now + week, test: true, force_offer: "offre-été" };
    const token = await mintTestToken(secret, forced.q, { forceOffer: forced.force_offer }, now);
    expect(token).toBe(await mintTestToken(secret, forced));
    expect(await verifyTestToken(secret, token, now)).toStrictEqual(forced);
    const unforced = await mintTestToken(secret, forced.q, {}, now);
    expect(await verifyTestToken(secret, unforced, now)).toStrictEqual({ q: 42, exp: now + week, test: true });
  });

  it("signs an unmarked real-purchase visit and forces an offer only when supplied", async () => {
    const unmarked = { q: 42, exp: now + week, test: false };
    const token = await mintTestToken(secret, 42, { test: false }, now);
    expect(token).toBe(await mintTestToken(secret, unmarked));
    expect(await verifyTestToken(secret, token, now)).toStrictEqual(unmarked);

    const forced = await mintTestToken(secret, 42, { test: false, forceOffer: "offer-b" }, now);
    expect(await verifyTestToken(secret, forced, now)).toStrictEqual({ ...unmarked, force_offer: "offer-b" });
  });

  it("rejects payload edits, signature edits, and a different secret", async () => {
    const [payload, signature] = fixture.split(".");
    const changedPayload = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ ...claims, test: false })));
    expect(await verifyTestToken(secret, `${changedPayload}.${signature}`, now)).toBeNull();
    expect(await verifyTestToken(secret, `${payload}.A${signature!.slice(1)}`, now)).toBeNull();
    expect(await verifyTestToken("other-test-key", fixture, now)).toBeNull();
  });

  it("expires at the exact expiry second and rejects a remaining lifetime over seven days", async () => {
    expect(await verifyTestToken(secret, fixture, claims.exp - 1)).toStrictEqual(claims);
    expect(await verifyTestToken(secret, fixture, claims.exp)).toBeNull();
    expect(await verifyTestToken(secret, fixture, claims.exp + 1)).toBeNull();
    const tooLong = await mintTestToken(secret, { q: 42, exp: now + week + 1 });
    expect(await verifyTestToken(secret, tooLong, now)).toBeNull();
  });

  it("rejects malformed tokens and invalid signed claims", async () => {
    for (const token of ["", ".", "no-signature", "x.!", `${fixture}.extra`, `${fixture}=`]) {
      expect(await verifyTestToken(secret, token, now)).toBeNull();
    }
    for (const invalid of [{ ...claims, q: -1 }, { ...claims, exp: now + 1.5 }]) {
      const token = await mintTestToken(secret, invalid);
      expect(await verifyTestToken(secret, token, now)).toBeNull();
    }
  });

  it("rejects a signed test flag of the wrong type", async () => {
    for (const test of ["false", 0, null]) {
      const payload = Buffer.from(JSON.stringify({ ...claims, test })).toString("base64url");
      const signature = createHmac("sha256", secret).update(payload).digest("base64url");
      expect(await verifyTestToken(secret, `${payload}.${signature}`, now)).toBeNull();
    }
  });
});
