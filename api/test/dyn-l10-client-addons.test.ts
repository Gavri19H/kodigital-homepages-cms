import { randomUUID } from "node:crypto";
import { createContext, runInContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL, GLOBAL_ACCOUNT } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const quote = "lgq_classes";
const request = {
  offerId: "lgpo_class", planId: "lgpi_extra", priceListId: "lgpr_special",
  mode: "one_tap" as const, ticket: "signed-list", productKey: "extra",
};
const app = "https://account.example.test/app";
const pay = "/lg/dyn/pay/";
const apiPaths = { special: "/stripe/subscription/special", feature_unlock: "/stripe/payment/feature-unlock" };
const utm = {
  utm_source: "search", utm_medium: "cpc", utm_campaign: "january", utm_content: "class", utm_term: "walk",
};
const firstClicks = { ttclid: "first-click", gclid: "google-first", fbclid: "fb-first", aleid: "applovin", alart: "campaign" };
const previous = {
  attemptId: "previous-card-attempt", section: 1, offerId: "lgpo_class", planId: "lgpi_primary",
  subscriptionId: "sub_first", paymentMethod: "card", succeeded: true,
};
const receipt = { status: "succeeded", transactionId: "pi_extra", amountCents: 1279, currency: "eur" };
type Fields = Record<string, unknown>;
type Call = { url: string; method: string; body: Fields; raw?: BodyInit | null; headers: Headers };
type Respond = (call: Call) => Response | Promise<Response>;
type Route = keyof typeof apiPaths;
type Host = {
  mount(el: MiniNode, req: typeof request & { emit_moments?: boolean; texts?: Record<string, string> }, cb: {
    success(result: Fields): void; fail(reason: string): void;
  }): void;
};

class PaymentNode extends MiniNode {
  get isConnected() {
    let node: MiniNode = this;
    while (node.parentNode) node = node.parentNode;
    return node.nodeType === 9;
  }
  override remove() { this.parentNode?.removeChild(this); }
}

function packUrl(name: string) {
  const pack = LG_DYN_PACKS[name];
  return pack && "/lg/runtime/dyn/" + pack.file;
}

function openPage(options: {
  route?: Route; paypro?: boolean; email?: boolean; account?: boolean; emitMoments?: boolean;
  texts?: Record<string, string>; preparedCurrency?: string; refreshIssuer?: string;
  amountCents?: number; currency?: string; href?: string; storage?: Map<string, string>; listPrices?: Record<string, number>;
  returned?: (result: Fields) => void; autoMount?: boolean; beforePrepare?: () => Promise<void>;
  previous?: Fields; respond: Respond;
}) {
  const { route, paypro, email } = options;
  const document = miniDocument("<html><head></head><body></body></html>");
  document.createElement = tag => new PaymentNode(tag);
  const location = Object.assign(new URL(options.href ?? "https://quote.example.test/checkout"), { assign: vi.fn() });
  const storage = options.storage ?? new Map<string, string>();
  if (options.previous) storage.set("lg-dyn-pay:" + quote, JSON.stringify(options.previous));
  const ids = vi.fn(randomUUID);
  const calls: Call[] = [];
  const fetch = async (input: string, init: RequestInit = {}) => {
    const call = { url: new URL(input, location).href, headers: new Headers(init.headers),
      method: init.method ?? "GET", raw: init.body, body: init.body ? JSON.parse(String(init.body)) as Fields : {} };
    calls.push(call);
    if (call.url === location.origin + pay + "prepare") {
      await options.beforePrepare?.();
      return Response.json({
        provider: paypro ? "paypro" : "stripe", mode: "test", identity: email ? "email" : "app_account",
        productKind: "addon", addonRoute: route, amountCents: options.listPrices?.[String(call.body.price_list_id)] ?? 2400, currency: options.preparedCurrency ?? "usd",
        productName: "Extra class", appPlanId: "app_extra", appApiBase: app + "/", abVariantVar: "calc:variant",
        publishableKey: paypro ? undefined : "pk_test_addon", wallets: { apple_pay: true, google_pay: true },
        stripePackUrl: packUrl("l10-stripe"), addonPackUrl: call.body.mode === "one_tap" ? packUrl(paypro ? "l10-paypro-addons" : "l10-addons") : undefined,
        payproPackUrl: packUrl("l10-paypro"), paypro: paypro ? { delivery: "redirect" } : undefined,
      }, { headers: { "X-Lg-Checkout-Pack": packUrl("l10-checkout") ?? "", "X-Lg-Form-Pack": packUrl("l10-form") ?? "" } });
    }
    return options.respond(call);
  };
  const engine = {
    config: { quote_id: quote, sections: [{ components: [{ type: "EmailInputQuestion", internal_field: "buyer" }] }],
      dyn: { quote: { connectors: { app: { base_url: options.refreshIssuer } } } } },
    current: () => 2, goTo: vi.fn(), sectionEl: () => document.body, answers: () => ({ buyer: "visitor@example.test" }),
  };
  let boot!: (api: typeof engine) => void;
  const trace: string[] = [];
  const moments: { name: string; props: Fields }[] = [];
  const runtime = {
    payment: undefined as Host | undefined, actions: options.returned ? { purchase_returned: options.returned } : {}, vars: () => "variant-b",
    register(_name: string, hooks: { boot(api: typeof engine): void }) { boot = hooks.boot; },
    emit(name: string, props: Fields) { moments.push({ name, props }); trace.push(name); },
    loadPack: vi.fn(async (url: string) => {
      const pack = Object.values(LG_DYN_PACKS).find(entry => url === "/lg/runtime/dyn/" + entry.file);
      if (!pack) throw new Error("Unknown test pack");
      runInContext(pack.js, sandbox);
    }),
  };
  const readyWrites = vi.fn();
  const events = new EventTarget();
  const nextAction = vi.fn(async () => ({ paymentIntent: { id: "pi_extra", status: "succeeded" } }));
  const confirmPayment = vi.fn(async (_options: { clientSecret: string; redirect: string; confirmParams: { return_url: string } }) =>
    ({ paymentIntent: { id: "pi_app_confirmed", status: "succeeded" } }));
  const retrievePaymentIntent = vi.fn(async (_secret: string) => ({
    paymentIntent: { id: "pi_app_confirmed", status: "succeeded", amount: 2400, amount_received: 2400, currency: "usd" },
  }));
  const elements = vi.fn();
  const Stripe = vi.fn(() => ({ handleNextAction: nextAction, confirmPayment, retrievePaymentIntent, elements }));
  const window = {
    __LG_DYN__: runtime, [GLOBAL_ACCOUNT]: options.account === false ? undefined :
      { accessToken: "visitor-token", userId: options.refreshIssuer ? "fixture-member" : undefined },
    [DYN_ADS_GLOBAL]: {
      first: { utm, click_ids: firstClicks }, latest: { utm: { utm_source: "later" }, click_ids: { gclid: "last-click" } },
      fbp: "browser-id", fbc: "click-id",
    },
    [DYN_READY_GLOBAL]: new Proxy({}, { set() { readyWrites(); return true; } }),
    location, history: { replaceState: (_state: unknown, _title: string, href: string) => { location.href = href; } },
    document, fetch, crypto: { randomUUID: ids }, Stripe: undefined as typeof Stripe | undefined,
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key),
    },
    URL, URLSearchParams, Headers, AbortController, setTimeout, clearTimeout, Event, CustomEvent,
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
  };
  const sandbox = createContext(Object.assign(window, { window }));
  runInContext(LG_DYN_PACKS.l10!.js, sandbox);
  const engineUrl = location.href;
  boot(engine);
  function mount(start = true, selection?: { priceListId: string; amountCents: number }) {
    const el = new PaymentNode("div");
    document.body!.appendChild(el);
    const success = vi.fn((_result: Fields) => { trace.push("success"); });
    const fail = vi.fn((_reason: string) => { trace.push("fail"); });
    const req = { ...request, texts: options.texts, amountCents: options.amountCents, currency: options.currency, emit_moments: options.emitMoments, ...selection };
    if (start) runtime.payment!.mount(el, req, { success, fail });
    return { el, success, fail };
  }
  async function loadSdk() {
    await vi.waitFor(() => expect(document.head!.querySelector("script")?.getAttribute("src")).toBe("https://js.stripe.com/v3/"));
    window.Stripe = Stripe;
    document.head!.querySelector("script")!.fire("load");
  }
  return { ...mount(options.autoMount), mount, calls, ids, document, location, engineUrl, storage, moments, trace, readyWrites, Stripe, runtime, engine, sandbox,
    elements, nextAction, confirmPayment, retrievePaymentIntent, loadSdk };
}

describe("one-tap add-ons through the shipped payment host", () => {
  it.each(["special", "feature_unlock"] as const)("P3 #55 keeps the identical %s charge and idempotency key after a 401", async route => {
    const issuer = "https://signin.example.test";
    const storage = new Map([["lg-dyn-acct:" + quote, JSON.stringify({
      userId: "fixture-member", accessToken: "visitor-token", refreshToken: "fixture-refresh",
    })]]);
    const p = openPage({ route, storage, refreshIssuer: issuer, respond(call) {
      if (call.url === issuer + "/auth/refresh") return Response.json({ success: true, data: { accessToken: "renewed" } });
      if (call.headers.get("authorization") === "Bearer visitor-token") return new Response(null, { status: 401 });
      const data = route === "special" ? { subscriptionId: "sub_extra", firstChargeAmount: 0 } :
        { paymentIntentId: "pi_unlock", status: "succeeded" };
      return Response.json({ success: true, data });
    } });
    await vi.waitFor(() => expect(p.success).toHaveBeenCalledOnce());
    const charges = p.calls.filter(call => call.url === app + apiPaths[route]);
    expect(charges).toHaveLength(2);
    expect(charges.map(call => call.headers.get("authorization"))).toEqual(["Bearer visitor-token", "Bearer renewed"]);
    expect(charges[1]!.raw).toBe(charges[0]!.raw);
    expect(charges.map(call => call.headers.get("X-Idempotency-Key"))).toEqual([p.ids.mock.results[0]!.value, p.ids.mock.results[0]!.value]);
    expect(p.calls.filter(call => call.url === issuer + "/auth/refresh").map(call => call.body)).toEqual([{ refreshToken: "fixture-refresh" }]);
    expect(p.ids).toHaveBeenCalledTimes(1);
  });

  it.each(["special", "feature_unlock"] as const)("posts the live %s request and publishes the receipt before success", async route => {
    const coaching = route === "special";
    const data = coaching ? { subscriptionId: "sub_extra", firstChargeAmount: 0 } : { paymentIntentId: "pi_unlock", status: "succeeded" };
    const p = openPage({ route, respond: () => Response.json({ success: true, data }) });
    await vi.waitFor(() => expect(p.success).toHaveBeenCalledTimes(1));
    const external = p.calls.filter(call => call.url.startsWith(app));
    expect(external).toHaveLength(1);
    const [call] = external as [Call];
    expect([call.method, call.url]).toEqual(["POST", app + apiPaths[route]]);
    expect(call.headers.get("Content-Type")).toBe("application/json");
    expect(call.headers.get("Authorization")).toBe("Bearer visitor-token");
    expect(p.ids).toHaveBeenCalledTimes(1);
    expect(call.headers.get("X-Idempotency-Key")).toBe(p.ids.mock.results[0]!.value);
    expect(call.body).toEqual({ planId: "app_extra", ...utm });
    const result = {
      transactionId: coaching ? "sub_extra" : "pi_unlock", amount: coaching ? 0 : 24, currency: "USD", provider: "stripe",
      addonId: request.planId, addonName: "Extra class", contentName: coaching ? "coaching" : "Extra class",
    };
    expect(p.success.mock.calls[0]![0]).toMatchObject(result);
    expect(p.moments.filter(m => ["addon_accepted", "purchase"].includes(m.name))).toEqual([
      { name: "addon_accepted", props: expect.objectContaining({ transaction_id: result.transactionId,
        addon_id: result.addonId, addon_name: result.addonName, content_name: result.contentName, amount: result.amount }) },
    ]);
    expect(p.trace.indexOf("addon_accepted")).toBeLessThan(p.trace.indexOf("success"));
    expect(p.readyWrites).not.toHaveBeenCalled();
    expect(p.document.querySelector("input,form,iframe,script,.lg-dyn-pay-form,.lg-dyn-pay-card")).toBeNull();
    expect(p.Stripe).not.toHaveBeenCalled();
  });

  it("shows the edited one-tap sign-in and retry copy", async () => {
    const p = openPage({ route: "special", account: false, texts: { addon_sign_in: "Iniciar sesi\u00f3n", retry: "Reintentar" },
      respond: () => { throw new Error("Unexpected charge"); } });
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledWith("account_missing"));
    expect(p.el.querySelector('[role="alert"]')?.textContent).toBe("Iniciar sesi\u00f3n");
    expect(p.el.querySelector(".lg-dyn-pay-retry")?.textContent).toBe("Reintentar");
  });

  it("delivers the direct one-tap receipt in KRW major units", async () => {
    const p = openPage({ previous, preparedCurrency: "KRW",
      respond: () => Response.json({ ...receipt, amountCents: 1279, currency: "krw" }) });
    await vi.waitFor(() => expect(p.success).toHaveBeenCalledOnce());
    expect(p.success.mock.calls[0]![0]).toMatchObject({ amount: 1279, currency: "KRW" });
    expect(p.moments.find(m => m.name === "addon_accepted")?.props.amount).toBe(1279);
  });

  it("declines a missing account before the authenticated request", async () => {
    const p = openPage({ route: "special", account: false, respond: () => { throw new Error("Unexpected charge"); } });
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledWith("account_missing"));
    expect(p.calls.filter(call => call.url.startsWith(app))).toHaveLength(0);
    expect(p.success).not.toHaveBeenCalled();
  });

  it("shows a decline, retries with a fresh key, and leaves both success moments to L9", async () => {
    const respond = vi.fn<Respond>()
      .mockResolvedValueOnce(Response.json({ success: false, message: "Your card was declined." }))
      .mockResolvedValueOnce(Response.json({ success: true, data: { subscriptionId: "sub_retry", firstChargeAmount: 7.25 } }));
    const p = openPage({ route: "special", emitMoments: false, respond });
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledWith("declined"));
    expect(p.el.querySelector('[role="alert"]')?.textContent).toMatch(/declined/i);
    p.el.querySelectorAll("button").find(b => !b.hidden && /try again|retry/i.test(b.textContent))!.click();
    await vi.waitFor(() => expect(p.success).toHaveBeenCalledTimes(1));
    const keys = respond.mock.calls.map(([call]) => call.headers.get("X-Idempotency-Key"));
    expect(keys).toEqual(p.ids.mock.results.map(result => result.value));
    expect(new Set(keys).size).toBe(2);
    expect(p.success.mock.calls[0]![0]).toMatchObject({ transactionId: "sub_retry", amount: 7.25, addonId: request.planId });
    expect(p.trace.filter(name => name === "payment_failed" || name === "payment_retried")).toEqual(["payment_failed", "payment_retried"]);
    expect(p.moments.filter(m => m.name === "addon_accepted" || m.name === "purchase")).toEqual([]);
    expect(p.readyWrites).not.toHaveBeenCalled();
  });

  it("checks Special's price on each retry, keeping the lost request's key and stopping at a new total", async () => {
    const listPrices = { [request.priceListId]: 2400 };
    const respond = vi.fn<Respond>().mockRejectedValueOnce(new TypeError("Lost reply"))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    const p = openPage({ route: "special", listPrices, amountCents: 2400, currency: "USD", respond });
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledTimes(1));
    p.el.querySelector(".lg-dyn-pay-retry")!.click();
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledTimes(2));
    listPrices[request.priceListId] = 3200;
    p.el.querySelector(".lg-dyn-pay-retry")!.click();
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledTimes(3));
    const prepare = p.location.origin + pay + "prepare", charge = app + apiPaths.special;
    expect(p.calls.map(call => call.url)).toEqual([prepare, charge, prepare, charge, prepare]);
    expect(p.ids).toHaveBeenCalledOnce();
    expect(respond.mock.calls.map(([call]) => call.headers.get("X-Idempotency-Key"))).toEqual(
      [p.ids.mock.results[0]!.value, p.ids.mock.results[0]!.value]);
    expect(p.el.querySelector('[role="alert"]')?.textContent).toMatch(/32.*again/);
    expect(p.success).not.toHaveBeenCalled();
  });

  it("locks Add throughout Try again and discards another preparation that finishes after success", async () => {
    let release!: () => void, finish!: (reply: Response) => void;
    const beforePrepare = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const respond = vi.fn<Respond>().mockResolvedValueOnce(new Response(null, { status: 402 }))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const p = openPage({ route: "special", autoMount: false, respond, beforePrepare });
    // Use the shipped L9 controls with the real L10 host, omitting the plan cards.
    let renderComponent!: (component: object, host: MiniNode) => void;
    Object.assign(p.runtime, { register(_name: string, hooks: { renderComponent: typeof renderComponent }) {
      renderComponent = hooks.renderComponent;
    } });
    runInContext(LG_DYN_PACKS["l9-onetap"]!.js, p.sandbox);
    const product = { id: request.planId, key: request.productKey, name: "Extra class" };
    const answer = { offer: { id: request.offerId, provider: "stripe" }, currency: { code: "USD" }, ticket: request.ticket };
    const mountPayment = vi.fn((slot: MiniNode, runtime: { payment: Host }, _engine, _state, _source, req: typeof request) =>
      runtime.payment.mount(slot.appendChild(new PaymentNode("div")), req, p));
    Object.assign(p.el, { l9OneTap({ render }: { render: (...args: unknown[]) => void }) {
      render(p.el, {}, { answer }, {}, [product], product, { cents: 2400, list: { id: request.priceListId } },
        p.runtime, p.engine, (s: string) => s, () => true, vi.fn(), {}, Date.now(), 0, { renderPlans: vi.fn(), mountPayment });
    } });
    renderComponent({}, p.el);
    const add = p.el.querySelector("[data-l9-add]") as PaymentNode & { onclick(): void };
    add.onclick();
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledWith("declined"));
    expect(add.disabled).toBe(false);
    beforePrepare.mockRejectedValueOnce(new TypeError("Price lookup interrupted"));
    p.el.querySelector(".lg-dyn-pay-retry")!.click();
    expect(add.disabled).toBe(true);
    add.onclick();
    expect(mountPayment).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledTimes(2));
    expect(add.disabled).toBe(false);
    p.el.querySelector(".lg-dyn-pay-retry")!.click();
    expect(add.disabled).toBe(true);
    await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(2));
    expect(add.disabled).toBe(true);
    // A second host can already be preparing the same purchase even with Add disabled.
    beforePrepare.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const late = p.mount();
    await vi.waitFor(() => expect(beforePrepare).toHaveBeenCalledTimes(4));
    finish(Response.json({ success: true, data: { subscriptionId: "sub_retry" } }));
    await vi.waitFor(() => expect(p.success).toHaveBeenCalledOnce());
    release();
    await vi.waitFor(() => expect(late.fail).toHaveBeenCalledOnce());
    expect(respond).toHaveBeenCalledTimes(2);
    expect(p.ids).toHaveBeenCalledTimes(2);
    expect(late.success).not.toHaveBeenCalled();
  });

  it("waits for an app-issued feature-unlock challenge before reporting the purchase", async () => {
    const p = openPage({ route: "feature_unlock", respond: () => Response.json({ success: true,
      data: { paymentIntentId: "pi_app_confirmed", clientSecret: "fixture_challenge", status: "requires_action" } }) });
    await p.loadSdk();
    await vi.waitFor(() => expect(p.success).toHaveBeenCalledTimes(1));
    expect(p.confirmPayment).toHaveBeenCalledWith(expect.objectContaining({ clientSecret: "fixture_challenge", redirect: "if_required" }));
    expect(p.success.mock.calls[0]![0]).toMatchObject({ transactionId: "pi_app_confirmed" });
    expect(p.elements).not.toHaveBeenCalled();
  });

  it("retries the feature's bank challenge without submitting another feature-unlock charge", async () => {
    const respond = vi.fn<Respond>(() => Response.json({ success: true, data: {
      paymentIntentId: "pi_app_confirmed", status: "requires_action", clientSecret: "fixture_challenge",
    } }));
    const p = openPage({ route: "feature_unlock", respond });
    p.confirmPayment.mockRejectedValueOnce(new TypeError("Bank connection interrupted"));
    await p.loadSdk();
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledWith("technical"));
    p.el.querySelectorAll("button").find(b => !b.hidden && /try again|retry/i.test(b.textContent))!.click();
    await vi.waitFor(() => expect(p.success).toHaveBeenCalledTimes(1));
    expect(respond).toHaveBeenCalledTimes(1);
    expect(p.confirmPayment).toHaveBeenCalledTimes(2);
    expect(p.ids).toHaveBeenCalledTimes(1);
  });

  it("waits to start bank authentication until the original purchase can be recovered after a reload", async () => {
    const storage = new Map<string, string>();
    const full = vi.spyOn(storage, "set").mockImplementation(() => { throw new Error("Storage full"); });
    const respond = vi.fn<Respond>(() => Response.json({ success: true, data: {
      paymentIntentId: "pi_app_confirmed", status: "requires_action", clientSecret: "pi_app_confirmed_secret_fixture",
    } }));
    const p = openPage({ storage, route: "feature_unlock", respond });
    await p.loadSdk();
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledExactlyOnceWith("technical"));
    expect(p.confirmPayment).not.toHaveBeenCalled();
    full.mockRestore();
    p.el.querySelectorAll("button").find(button => !button.hidden && /try again|retry/i.test(button.textContent))!.click();
    await vi.waitFor(() => expect(p.success).toHaveBeenCalledTimes(1));
    expect(respond).toHaveBeenCalledTimes(1);
    expect(p.confirmPayment).toHaveBeenCalledTimes(1);
  });

  it.each(["special", "feature_unlock"] as const)("delivers a %s bank redirect once from the original Stripe intent", async route => {
    const secret = "pi_app_confirmed_secret_fixture";
    const coaching = route === "special";
    const data = coaching ? { subscriptionId: "sub_redirect", firstChargeAmount: 24 } :
      { paymentIntentId: "pi_app_confirmed", status: "requires_action" };
    const start = openPage({ route, respond: () => Response.json({ success: true, data: { ...data, clientSecret: secret } }) });
    start.confirmPayment.mockImplementationOnce(() => new Promise(() => {}));
    await start.loadSdk();
    await vi.waitFor(() => expect(start.confirmPayment).toHaveBeenCalledTimes(1));
    const back = new URL(start.confirmPayment.mock.calls[0]![0].confirmParams.return_url);
    back.searchParams.set("payment_intent", "pi_app_confirmed");
    back.searchParams.set("payment_intent_client_secret", secret);
    back.searchParams.set("redirect_status", "succeeded");
    const stored = JSON.stringify([...start.storage]);
    expect(stored).not.toContain(secret);
    expect(stored).not.toContain("visitor-token");
    const returned = vi.fn();
    const respond = vi.fn<Respond>();
    const options = { route, storage: start.storage, autoMount: false, returned, href: back.href, respond };
    const resumed = openPage(options);
    expect(resumed.engineUrl).not.toContain(secret);
    expect(resumed.location.search).not.toContain("client_secret");
    if (!coaching) resumed.retrievePaymentIntent.mockResolvedValueOnce({
      paymentIntent: { id: "pi_different_purchase", status: "succeeded", amount: 2400, amount_received: 2400, currency: "usd" },
    });
    await resumed.loadSdk();
    if (!coaching) {
      await vi.waitFor(() => expect(resumed.document.body!.querySelector('[role="alert"]')?.textContent).toMatch(/verify/i));
      expect(returned).not.toHaveBeenCalled();
      const fresh = openPage({ route, respond, storage: start.storage, href: resumed.location.href });
      await vi.waitFor(() => expect(fresh.fail).toHaveBeenCalledExactlyOnceWith("technical"));
      expect(respond).not.toHaveBeenCalled();
      resumed.document.body!.querySelectorAll("button").find(b => !b.hidden && /try again|retry/i.test(b.textContent))!.click();
    }
    await vi.waitFor(() => expect(returned).toHaveBeenCalledTimes(1));
    expect(resumed.retrievePaymentIntent.mock.calls.map(([value]) => value)).toEqual(coaching ? [secret] : [secret, secret]);
    expect(returned).toHaveBeenCalledWith(expect.objectContaining({
      mode: "one_tap", offerId: request.offerId, planId: request.planId, provider: "stripe",
      transactionId: coaching ? "sub_redirect" : "pi_app_confirmed", amount: 24, addonId: request.planId,
    }));
    expect(resumed.confirmPayment).not.toHaveBeenCalled();
    expect(resumed.moments.filter(m => m.name === "purchase" || m.name === "addon_accepted")).toEqual([]);
    const refresh = openPage({ ...options, href: resumed.location.href });
    expect(refresh.calls).toEqual([]);
    expect(respond).not.toHaveBeenCalled();
    expect(returned).toHaveBeenCalledTimes(1);
  });

  it("removes bank query credentials and sends no receipt when the original checkout is missing", () => {
    const returned = vi.fn();
    const p = openPage({ autoMount: false, returned, respond: vi.fn<Respond>(),
      href: "https://quote.example.test/checkout?ref=class&payment_intent=pi_other&payment_intent_client_secret=fixture&redirect_status=succeeded" });
    expect(new URL(p.engineUrl).search).toBe("?ref=class");
    expect(p.location.search).toBe("?ref=class");
    expect(p.calls).toEqual([]);
    expect(returned).not.toHaveBeenCalled();
  });

  it("keeps a lost feature-unlock response unconfirmed without offering to charge again", async () => {
    const respond = vi.fn<Respond>().mockRejectedValue(new TypeError("Network interrupted"));
    const p = openPage({ route: "feature_unlock", respond });
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledExactlyOnceWith("technical"));
    expect(respond).toHaveBeenCalledTimes(1);
    expect(p.el.querySelector('[role="alert"]')?.textContent).toMatch(/check/i);
    expect(p.el.querySelectorAll("button").filter(b => !b.hidden)).toEqual([]);
    expect(p.success).not.toHaveBeenCalled();
    p.el.remove();
    const next = p.mount();
    await vi.waitFor(() => expect(next.fail).toHaveBeenCalledExactlyOnceWith("technical"));
    expect(respond).toHaveBeenCalledTimes(1);
    expect(next.success).not.toHaveBeenCalled();
  });

  it("sends the signed selection, email and last successful card attempt to the CMS and verifies the same charge after 3DS", async () => {
    const respond = vi.fn<Respond>()
      .mockResolvedValueOnce(Response.json({ status: "requires_action", clientSecret: "pi_extra_secret_fixture" }))
      .mockResolvedValueOnce(Response.json(receipt));
    const p = openPage({ email: true, previous, respond });
    await p.loadSdk();
    await vi.waitFor(() => expect(p.success).toHaveBeenCalledTimes(1));
    expect(respond).toHaveBeenCalledTimes(2);
    const [charge, verify] = respond.mock.calls.map(([call]) => call) as [Call, Call];
    expect([charge.method, charge.url]).toEqual(["POST", p.location.origin + pay + "stripe/one-tap"]);
    expect(charge.headers.has("Authorization")).toBe(false);
    expect(charge.body).toEqual({
      quote_id: quote, offer_id: request.offerId, product_id: request.planId, ticket: request.ticket, price_list_id: request.priceListId,
      email: "visitor@example.test", previous_attempt_id: previous.attemptId, attempt_id: p.ids.mock.results[0]!.value,
      labels: { ...utm, funnel_source: "join", fbp: "browser-id", fbc: "click-id", ttclid: "first-click", ab_variant: "variant-b" },
    });
    expect([verify.url, verify.body]).toEqual([charge.url, charge.body]);
    expect(p.ids).toHaveBeenCalledTimes(1);
    expect(p.nextAction).toHaveBeenCalledExactlyOnceWith({ clientSecret: "pi_extra_secret_fixture" });
    expect(p.success.mock.calls[0]![0]).toMatchObject({
      transactionId: receipt.transactionId, amount: 12.79, currency: "EUR", provider: "stripe",
      addonId: request.planId, addonName: "Extra class", contentName: "Extra class",
    });
    expect(p.elements).not.toHaveBeenCalled();
    expect(p.el.querySelector("form,input,.lg-dyn-pay-card")).toBeNull();
  });

  it("requires a successful card purchase before starting a direct charge", async () => {
    const respond = vi.fn<Respond>();
    const p = openPage({ previous: { ...previous, succeeded: false }, respond });
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledTimes(1));
    expect(respond).not.toHaveBeenCalled();
    expect(p.Stripe).not.toHaveBeenCalled();
    expect(p.success).not.toHaveBeenCalled();
  });

  it("verifies an email buyer's original CMS attempt after a full-page bank challenge", async () => {
    const secret = "pi_extra_secret_fixture";
    const charged = vi.fn<Respond>(() => Response.json({ status: "requires_action", clientSecret: secret }));
    const start = openPage({ previous, email: true, respond: charged });
    start.nextAction.mockImplementationOnce(() => new Promise(() => {}));
    await start.loadSdk();
    await vi.waitFor(() => expect(start.nextAction).toHaveBeenCalledTimes(1));
    expect(JSON.stringify([...start.storage])).not.toMatch(/_secret_|visitor@example|signed-list|visitor-token/);
    const attempt = charged.mock.calls[0]![0].body.attempt_id;
    const back = new URL(start.location);
    back.searchParams.set("payment_intent", "pi_extra");
    back.searchParams.set("payment_intent_client_secret", secret);
    back.searchParams.set("redirect_status", "succeeded");
    const verified = vi.fn<Respond>(() => Response.json(receipt));
    const returned = vi.fn();
    const resumed = openPage({ email: true, autoMount: false, returned, href: back.href, storage: start.storage, respond: verified });
    expect(resumed.location.search).not.toContain("client_secret");
    await vi.waitFor(() => expect(returned).toHaveBeenCalledTimes(1));
    expect(verified).toHaveBeenCalledTimes(1);
    expect(verified.mock.calls[0]![0]).toMatchObject({ url: resumed.location.origin + pay + "stripe/one-tap", body: {
      quote_id: quote, attempt_id: attempt, previous_attempt_id: previous.attemptId, verify_only: true, email: "visitor@example.test",
    } });
    expect(returned).toHaveBeenCalledWith(expect.objectContaining({ transactionId: receipt.transactionId, amount: 12.79, currency: "EUR" }));
    expect(resumed.Stripe).not.toHaveBeenCalled();
    expect(charged).toHaveBeenCalledTimes(1);
  });

  it("retries an indeterminate direct response with the original attempt", async () => {
    const respond = vi.fn<Respond>().mockRejectedValueOnce(new TypeError("Network unavailable")).mockResolvedValueOnce(Response.json(receipt));
    const p = openPage({ previous, respond });
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledWith("technical"));
    p.el.querySelectorAll("button").find(b => !b.hidden && /try again|retry/i.test(b.textContent))!.click();
    await vi.waitFor(() => expect(p.success).toHaveBeenCalledTimes(1));
    expect(respond.mock.calls.map(([call]) => call.body.attempt_id)).toEqual([p.ids.mock.results[0]!.value, p.ids.mock.results[0]!.value]);
    expect(p.ids).toHaveBeenCalledTimes(1);
    expect(p.document.head!.querySelector("script")).toBeNull();
  });

  it.each(["cms", "special"] as const)("reuses the %s charge across a fresh Add tap after losing its response", async arm => {
    const special = arm === "special";
    const respond = vi.fn<Respond>().mockRejectedValueOnce(new TypeError("Connection lost after payment"))
      .mockResolvedValueOnce(Response.json(special ? { success: true, data: { subscriptionId: "sub_retry" } } : receipt));
    const p = openPage({ route: special ? "special" : undefined, previous, respond });
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledExactlyOnceWith("technical"));
    p.el.remove();
    const next = p.mount();
    await vi.waitFor(() => expect(next.success).toHaveBeenCalledTimes(1));
    const [first, second] = respond.mock.calls.map(([call]) => call) as [Call, Call];
    expect(first.body).toEqual(second.body);
    expect(first.headers.get("X-Idempotency-Key")).toBe(second.headers.get("X-Idempotency-Key"));
    expect(special ? first.headers.get("X-Idempotency-Key") : first.body.attempt_id).toBe(p.ids.mock.results[0]!.value);
    expect(p.ids).toHaveBeenCalledTimes(1);
    expect(p.success).not.toHaveBeenCalled();
  });

  it("only verifies the previous CMS attempt when a fresh Add tap accepts a different price", async () => {
    const respond = vi.fn<Respond>().mockRejectedValueOnce(new TypeError("Lost charge response"))
      .mockResolvedValueOnce(Response.json({ error: { code: "ONE_TAP_NOT_ALLOWED", message: "Charge unavailable." } }, { status: 403 }));
    const p = openPage({ previous, respond, listPrices: { [request.priceListId]: 1800, sale: 900 }, amountCents: 1800 });
    await vi.waitFor(() => expect(p.fail).toHaveBeenCalledOnce());
    const next = p.mount(true, { priceListId: "sale", amountCents: 900 });
    await vi.waitFor(() => expect(next.fail).toHaveBeenCalledOnce());
    const [first, second] = respond.mock.calls.map(([call]) => call.body);
    expect(first).not.toHaveProperty("verify_only");
    expect(second).toEqual({ ...first, verify_only: true });
    expect(next.el.querySelector('[role="alert"]')?.textContent).toMatch(/check your account/i);
    expect(p.ids).toHaveBeenCalledTimes(1);
    expect(next.success).not.toHaveBeenCalled();
  });

  it.each([{ amountCents: 1800, currency: "usd" }, { amountCents: 2400, currency: "eur" }])(
    "stops before charging when the prepared add-on differs from the accepted price %o", async selected => {
      const respond = vi.fn<Respond>();
      const p = openPage({ ...selected, route: "special", respond });
      await vi.waitFor(() => expect(p.fail).toHaveBeenCalledTimes(1));
      expect(p.el.querySelector('[role="alert"]')?.textContent).toMatch(/24.*again/);
      expect(p.el.querySelectorAll("button").filter(button => !button.hidden)).toEqual([]);
      expect(respond).not.toHaveBeenCalled();
      expect(p.success).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])("delivers the add-on outcome to its detached caller (paid = %s)", async paid => {
    let settle!: (response: Response) => void;
    const respond = vi.fn(() => new Promise<Response>(resolve => { settle = resolve; }));
    const p = openPage({ route: "special", respond });
    await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1));
    p.el.remove();
    const before = p.el.innerHTML;
    settle(Response.json(paid ? { success: true, data: { subscriptionId: "sub_detached" } } :
      { success: false, message: "Your card was declined." }));
    if (paid) {
      await vi.waitFor(() => expect(p.success).toHaveBeenCalledTimes(1));
      expect(p.fail).not.toHaveBeenCalled();
    } else {
      await vi.waitFor(() => expect(p.fail).toHaveBeenCalledExactlyOnceWith("declined"));
      expect(p.success).not.toHaveBeenCalled();
    }
    expect(p.el.innerHTML).toBe(before);
  });

  it("mints a separate PayPro upsell directly from the Add tap", async () => {
    const respond = vi.fn<Respond>(call => Response.json({
      attemptId: call.body.attempt_id, delivery: "redirect", checkoutUrl: "https://store.payproglobal.com/checkout?x-kind=upsell&x-variant=sleep",
    }));
    const p = openPage({ route: "feature_unlock", paypro: true, respond });
    await vi.waitFor(() => expect(p.location.assign).toHaveBeenCalledTimes(1));
    expect(respond).toHaveBeenCalledTimes(1);
    const call = respond.mock.calls[0]![0];
    expect(call.url).toBe(p.location.origin + pay + "paypro/mint");
    expect(call.headers.get("Authorization")).toBe("Bearer visitor-token");
    expect(call.body).toMatchObject({ kind: "upsell", product_id: request.planId, attempt_id: p.ids.mock.results[0]!.value });
    expect(p.elements).not.toHaveBeenCalled();
    expect(p.el.querySelector("form,input,.lg-dyn-pay-card")).toBeNull();
    expect(p.success).not.toHaveBeenCalled();
  });
});
