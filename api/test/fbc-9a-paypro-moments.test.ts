import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { GLOBAL_ACCOUNT } from "../src/public/leadgen/dynamic/shared/actions";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const dynamic = "../src/public/leadgen/dynamic/";
const hosted = "https://store.payproglobal.com/checkout";
const quote = "lgq_checkout";
const offer = { id: "lgpo_membership", provider: "paypro" };
const product = { id: "lgpi_week", key: "weekly" };
const ticket = "fixture-ticket";
const packUrl = (name: string) => "/lg/runtime/dyn/" + LG_DYN_PACKS["l10-" + name]!.file;
const flush = () => vi.advanceTimersByTimeAsync(0);
type Fields = Record<string, unknown>;
type Delivery = "iframe" | "redirect";
type Options = { refuse?: boolean; mintGate?: Promise<void>; loseStorage?: boolean; blockPack?: boolean; fallback?: boolean };

class CheckoutElement extends MiniNode {
  get isConnected() { return !!this.closest("body"); }
  get dataset() { return { lgDynId: this.getAttribute("data-lg-dyn-id") }; }
  override remove() { this.parentNode?.removeChild(this); }
}

async function checkout(delivery: Delivery, options: Options = {}) {
  vi.resetModules();
  const trace: string[] = [];
  const moments: { name: string; props: Fields }[] = [];
  const mints: Fields[] = [];
  const failures: Fields[] = [];
  const document = miniDocument("<html><head></head><body></body></html>");
  document.createElement = tag => {
    if (tag === "iframe") trace.push("iframe");
    return new CheckoutElement(tag);
  };
  const slot = document.body!.appendChild(document.createElement("div"));
  slot.setAttribute("data-lg-dyn-id", "checkout");
  const values = new Map<string, string>();
  const storage = {
    get length() { return values.size; },
    key: (i: number) => [...values.keys()][i] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  const location = Object.assign(new URL("https://quote.test/pay"), { assign: vi.fn(() => trace.push("redirect")) });
  const win = Object.assign(new EventTarget(), { location, sessionStorage: storage, setTimeout, clearTimeout,
    [GLOBAL_ACCOUNT]: { userId: "member", accessToken: "fixture-token" } });
  const confirmCard = vi.fn(() => new Promise<never>(() => {}));
  if (options.fallback) Object.assign(win, { Stripe: () => ({
    elements: () => ({ create: () => ({ mount() {}, on() {} }), submit: async () => ({}) }),
    createPaymentMethod: async () => ({ paymentMethod: { id: "pm_fixture" } }), confirmPayment: confirmCard,
  }) });
  for (const name of ["payment_info_added", "payment_form_failed", "purchase"]) {
    win.addEventListener(name, event => {
      moments.push({ name, props: (event as CustomEvent<Fields>).detail });
      trace.push(name);
    });
  }
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", document);
  vi.stubGlobal("sessionStorage", storage);
  vi.stubGlobal("dispatchEvent", win.dispatchEvent.bind(win));
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = init.body && JSON.parse(String(init.body));
    switch (url) {
      case "/lg/dyn/pay/prepare":
        return Response.json({ mode: body.use_fallback ? "test" : "live", identity: "app_account", productKind: "subscription",
          productName: "Weekly membership", appPlanId: "app-week", planType: "weekly", amountCents: 1450, currency: "usd",
          wallets: { apple_pay: false, google_pay: false }, appApiBase: "https://account.test",
          ...(body.use_fallback ? { provider: "stripe", stripePackUrl: packUrl("stripe"), publishableKey: "pk_test_fixture" }
            : { provider: "paypro", payproPackUrl: packUrl("paypro"),
              ...(options.fallback && { fallback: { offerId: "lgpo_card", productId: "lgpi_card" } }) }) },
        { headers: { "X-Lg-Checkout-Pack": packUrl("checkout"), "X-Lg-Form-Pack": packUrl("form") } });
      case "/lg/dyn/pay/paypro/mint":
        mints.push(body);
        trace.push("mint");
        await options.mintGate;
        if (options.refuse) return Response.json({ error: { code: "PAYPRO_PENDING" } }, { status: 409 });
        if (options.loseStorage) values.clear();
        trace.push("mint accepted");
        return Response.json({ delivery, checkoutUrl: hosted, attemptId: body.attempt_id });
      case "/lg/dyn/pay/paypro/technical-failure":
        failures.push(body);
        return Response.json({ accepted: true }, { status: 202 });
      case "/lg/dyn/pay/stripe/intent":
        return Response.json({ attemptId: body.attempt_id, subscriptionId: "sub_fixture", clientSecret: "pi_card_secret_fixture",
          type: "payment", finalize_token: "fixture-proof", amountCents: 1450, currency: "usd" });
      case "https://account.test/stripe/subscription/status":
        return Response.json({ success: true, data: { hasPrimarySubscription: true, primarySubscription: {
          provider: "payproglobal", planId: "app-week", providerOrderId: "fixture-order", status: "active",
        } } });
      default: throw new Error("Unexpected mock request " + url);
    }
  });

  await import(dynamic + "client/registry");
  const runtime = (win as typeof win & { __LG_DYN__: {
    c(hook: string, engine: unknown): void;
    loadPack(url: string): Promise<void>;
    payment: { mount(el: MiniNode, request: Fields, callbacks: { success(): void; fail(): void }): void };
  } }).__LG_DYN__;
  runtime.loadPack = async url => {
    const name = ["checkout", "form", "paypro", "stripe"].find(name => packUrl(name) === url);
    if (!name || name === "paypro" && options.blockPack) throw new Error("Unavailable mock pack " + url);
    await import(dynamic + "l10/client/pack-" + name);
  };
  await import(dynamic + "l10/client/pack");
  const source = { offer: offer.id };
  const part = { type: "Checkout", dyn_id: "checkout", props: { source } };
  const config = { quote_id: quote, funnel_variant_id: "variant", variant_label: "A", sections: [{ section_public_id: "paywall", components: [part] }] };
  const engine = { config, current: () => 0, sectionEl: () => null, next: vi.fn() };
  runtime.c("boot", engine);
  const pay = await import(dynamic + "l9/client/pay");
  pay.bindPaymentOffers({ setPaymentInFlight: vi.fn() });
  const request = pay.buildPaymentRequest({ offer, ticket, currency: { code: "USD" } }, product, { cents: 1450 }, config);
  function mount(caller: "checkout" | "enabled" | "disabled" | "absent" = "checkout") {
    slot.textContent = "";
    if (caller === "checkout") {
      pay.mountPayment(slot, runtime, engine, {}, source, request, Date.now(), 0, () => true, vi.fn(), { offer_id: offer.id });
    } else {
      const { emit_moments, checkoutSource, ...legacy } = request;
      runtime.payment.mount(slot, caller === "absent" ? legacy : { ...legacy, emit_moments: caller === "enabled" },
        { success: vi.fn(), fail: vi.fn() });
    }
  }
  async function payButton(caller?: Parameters<typeof mount>[0]) {
    mount(caller);
    const button = () => slot.querySelector(".lg-dyn-pay-submit");
    await vi.waitFor(() => expect(button()?.disabled).toBe(false));
    return button()!;
  }
  const events = (name: string) => moments.filter(moment => moment.name === name).map(moment => moment.props);
  return { slot, mount, payButton, events, trace, mints, failures, location, confirmCard };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

// Walk 6620ff0 src/client/controller.ts:2165,2190–2195 reports the hosted handoff once per attempt.
it.each(["iframe", "redirect"] as const)("emits one payment-info event at the %s handoff for the real Checkout request", async delivery => {
  let accept!: () => void;
  const mintGate = new Promise<void>(resolve => { accept = resolve; });
  const page = await checkout(delivery, { mintGate });
  const pay = await page.payButton();
  pay.click();
  pay.click();
  await flush();
  expect(page.trace).toEqual(["mint"]);
  accept();
  await flush();
  expect(page.mints).toMatchObject([{ kind: "primary", offer_id: offer.id, product_id: product.id, ticket }]);
  if (delivery === "redirect") expect(page.location.assign).toHaveBeenCalledExactlyOnceWith(hosted);
  else expect(page.slot.querySelector("iframe")?.getAttribute("src")).toBe(hosted + "?exfo=742");
  expect(page.events("payment_info_added")).toEqual([{ provider: "paypro", payment_method: "hosted_checkout",
    plan_id: "app-week", plan_type: "weekly", amount: 14.5, currency: "USD" }]);
  expect(page.trace).toEqual(["mint", "mint accepted", "payment_info_added", delivery]);
});

it.each(["checkout", "enabled"] as const)("omits payment info for a refused mint (%s request)", async caller => {
  const page = await checkout("redirect", { refuse: true });
  (await page.payButton(caller)).click();
  await flush();
  expect(page.mints).toHaveLength(1);
  expect(page.location.assign).not.toHaveBeenCalled();
  expect(page.events("payment_info_added")).toEqual([]);
});

it("omits payment info when a valid mint cannot hand off to the redirect", async () => {
  const page = await checkout("redirect", { loseStorage: true });
  (await page.payButton()).click();
  await flush();
  expect(page.location.assign).not.toHaveBeenCalled();
  expect(page.failures).toMatchObject([{ reason: "session_unavailable" }]);
  expect(page.events("payment_info_added")).toEqual([]);
});

it("reports two errors from the same iframe once and reports a new attempt independently", async () => {
  const page = await checkout("iframe");
  for (let attempt = 1; attempt <= 2; attempt++) {
    (await page.payButton()).click();
    await flush();
    const frame = page.slot.querySelector("iframe")!;
    frame.fire("error");
    frame.fire("error");
    await flush();
    expect(page.failures).toHaveLength(attempt);
    expect(page.failures.at(-1)).toEqual({ quote_id: quote, attempt_id: page.mints.at(-1)!.attempt_id, reason: "load_failure" });
    expect(page.events("payment_form_failed")).toHaveLength(attempt);
    expect(page.events("payment_form_failed").at(-1)).toEqual({ provider: "paypro", reason: "load_failure" });
  }
  expect(new Set(page.mints.map(mint => mint.attempt_id)).size).toBe(2);
  expect(page.events("payment_info_added")).toHaveLength(2);
});

it.each(["absent", "disabled"] as const)("preserves PayPro's existing behaviour when emit_moments is %s", async caller => {
  const page = await checkout("iframe");
  (await page.payButton(caller)).click();
  await flush();
  page.slot.querySelector("iframe")!.fire("error");
  await flush();
  expect(page.trace).toEqual(caller === "absent"
    ? ["payment_info_added", "mint", "mint accepted", "iframe", "payment_form_failed"]
    : ["mint", "mint accepted", "iframe"]);
  expect(page.failures).toHaveLength(1);
});

it("publishes one Checkout purchase with its offer and plan after the hosted order settles", async () => {
  const page = await checkout("iframe");
  (await page.payButton()).click();
  await flush();
  await vi.advanceTimersByTimeAsync(3000);
  expect(page.events("purchase")).toEqual([expect.objectContaining({
    offer_id: offer.id, plan_key: product.key, purchase_kind: "plan", transaction_id: "paypro_fixture-order",
  })]);
});

it("keeps the Checkout as receipt owner when a failed iframe sends the shopper to the card fallback", async () => {
  const page = await checkout("iframe", { fallback: true });
  (await page.payButton()).click();
  await flush();
  page.slot.querySelector("iframe")!.fire("error");
  await vi.waitFor(() => expect(page.slot.querySelector(".lg-dyn-pay-submit")?.disabled).toBe(false));
  page.slot.querySelector(".lg-dyn-pay-submit")!.click();
  await flush();
  expect(page.confirmCard).toHaveBeenCalledOnce();
  const { loadAttempt } = await import(dynamic + "l10/client/common");
  expect(loadAttempt(quote)).toMatchObject({ paymentMethod: "card", useFallback: true, checkoutSource: offer.id, emitMoments: false });
  expect(page.events("payment_info_added").map(props => props.payment_method)).toEqual(["hosted_checkout", "card"]);
  expect(page.events("purchase")).toEqual([]);
});

it("reports a blocked PayPro pack once per Checkout load, including a manual retry", async () => {
  const page = await checkout("iframe", { blockPack: true });
  page.mount();
  for (let load = 1; load <= 2; load++) {
    await vi.waitFor(() => expect(page.events("payment_form_failed")).toHaveLength(load));
    expect(page.events("payment_form_failed").at(-1)).toEqual({ provider: "paypro", reason: "load_failure" });
    if (load === 1) page.slot.querySelector(".lg-dyn-pay-retry")!.click();
  }
  expect(page.mints).toEqual([]);
});

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
it.skipIf(!existsSync(liveCopy) && process.env.REQUIRE_LIVE_COPY !== "1")("keeps every W0 live-copy section on the classic runtime", async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const { ensureDynamicRegistered } = await import("../src/public/leadgen/dynamic");
  const { dynComponents, usesDynamic, packsFor } = await import("../src/public/leadgen/dynamic/registry");
  const { buildPublicConfig } = await import("../src/public/leadgen/config-dto");
  const { getFunnelDesign } = await import("../src/public/leadgen/designs/registry");
  const { makeResolved } = await import("./helpers/leadgen-analytics-harness");
  ensureDynamicRegistered();
  expect(dynComponents().some(part => part.type === "Checkout")).toBe(true);
  const rows: LeadgenSectionRow[] = JSON.parse(readFileSync(liveCopy, "utf8"));
  expect(rows.length).toBeGreaterThan(0);
  const resolved = makeResolved();
  const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
  resolved.quote.public_id = "lgq_" + id;
  resolved.funnel.public_id = "lgf_" + id;
  resolved.variant.public_id = "lgn_" + id;
  const design = getFunnelDesign("default");
  for (const section of rows) {
    const config = buildPublicConfig({ ...resolved, sections: [{ section, position: 0 }] }, design);
    expect(usesDynamic(config), section.public_id).toBe(false);
    expect(packsFor(config), section.public_id).toEqual({ first: [], later: [] });
  }
  console.info(`W0 live copy: ${rows.length} sections select the classic runtime and zero dynamic packs.`);
});
