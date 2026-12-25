import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { buildSync } from "esbuild";
import { describe, expect, it, vi } from "vitest";
import { formattedAmount, majorAmount } from "../src/public/leadgen/dynamic/l10/client/money";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL, GLOBAL_ACCOUNT, GLOBAL_TEST_TOKEN } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const quote = "lgq_example";
const checkoutUrl = "https://quote.example/path?utm_source=keep&lg_test=url-only#checkout";
const statusUrl = "https://account.example/api/stripe/subscription/status";
const stripePackUrl = () => "/lg/runtime/dyn/" + LG_DYN_PACKS["l10-stripe"]!.file;
const formPackUrl = () => "/lg/runtime/dyn/" + LG_DYN_PACKS["l10-form"]!.file;
const checkoutPackUrl = () => "/lg/runtime/dyn/" + LG_DYN_PACKS["l10-checkout"]!.file;
const addonPackUrl = () => "/lg/runtime/dyn/" + LG_DYN_PACKS["l10-addons"]!.file;
const proof = "test-finalize-proof";
const bearer = "test-app-credential";
const quoteEmail = "walker@example.test";
const password = "never-send-this-answer";
const request = {
  quote, offerId: "lgpo_offer", planId: "lgpi_month", priceListId: "lgpr_sale", mode: "buy" as const,
  ticket: "signed-selection", amountCents: 1234, currency: "USD", productKey: "monthly", variantLabel: "B",
};
const prepared = {
  provider: "stripe", mode: "test", currency: "usd", amountCents: 1234, publishableKey: "pk_test_example",
  wallets: { apple_pay: true, google_pay: false }, appApiBase: "https://account.example/api",
  identity: "app_account", productKind: "subscription", appPlanId: "plan_month", productName: "Walking club",
  planType: "4_week", abVariantVar: "calc:cohort", predictedValueVar: "calc:ltv",
};
const finalized = {
  transactionId: "sub_walking", amountCents: 1175, currency: "usd", firstAcquisition: "returning",
  cardFunding: "credit", planId: "plan_month", planType: "4_week", scheduled: "none-needed",
};
const adIds = {
  first: { source: "search", utm: { utm_source: "original", utm_campaign: "walking" }, click_ids: { ttclid: "first-click" } },
  latest: { source: "direct", utm: { utm_source: "later" }, click_ids: { ttclid: "later-click" } },
  fbp: "first-party", fbc: "click-attribution",
};

type Fields = Record<string, unknown>;
type MountRequest = { offerId: string; planId: string; priceListId?: string; mode: "buy" | "one_tap" } & Partial<{
  quote: string; ticket: string; amountCents: number; currency: string; productKey: string; variantLabel: string;
  emit_moments: boolean; texts: Record<string, string>; checkoutSource: string; receiptOnly: boolean;
  use_fallback: true;
}>;
type Callbacks = { success(result: Fields): void; fail(reason: string): void };
type Fallback = { offerId: string; productId: string };
type Host = { mount(el: MiniNode, req: MountRequest, cb: Callbacks, fallback?: Fallback): void };

class TabStorage {
  readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

// Add just the browser element operations used by the checkout to the shared mini DOM.
class PayNode extends MiniNode {
  onload?: () => void;
  onerror?: () => void;
  get isConnected() {
    let ancestor: MiniNode | null = this;
    while (ancestor?.parentNode) ancestor = ancestor.parentNode;
    return ancestor?.nodeType === 9;
  }
  append(...children: MiniNode[]) { for (const child of children) this.appendChild(child); }
  replaceChildren(...children: MiniNode[]) { this.textContent = ""; this.append(...children); }
  remove() { this.parentNode?.removeChild(this); }
}

type Outcome = "paid" | "declined" | "bank" | "lost";
function stripeStub(trace: string[]) {
  // paypalOff: how a Stripe account with PayPal turned off refuses a wallet group that asks for PayPal.
  const state = { outcome: "paid" as Outcome, funding: "debit", paypalOff: undefined as "loaderror" | "throw" | "always" | undefined };
  const methodGroups: unknown[] = [];
  const retrievePaymentIntent = vi.fn(async (_secret: string) => ({ paymentIntent: { id: "pi_test", status: "requires_payment_method" } }));
  const groups: Fields[] = [];
  const options: Record<string, Fields> = {};
  const events = new Map<string, (data: Fields) => void>();
  const confirmations: Array<{ clientSecret: string; redirect: string; confirmParams: { return_url: string; payment_method?: string } }> = [];

  function confirm(method: "confirmPayment" | "confirmSetup", input: typeof confirmations[number]) {
    trace.push(method);
    confirmations.push(input);
    if (state.outcome === "bank") return new Promise<never>(() => {});
    if (state.outcome === "lost") throw new Error("Lost confirmation response");
    if (state.outcome === "declined") return { error: {
      type: "card_error", code: "card_declined", decline_code: "generic_decline", message: "Your bank declined this card.",
    } };
    const intent = { status: "succeeded" };
    return method === "confirmPayment" ? { paymentIntent: intent } : { setupIntent: intent };
  }
  const Stripe = vi.fn(() => ({
    elements(settings: Fields) {
      groups.push(settings);
      const asksPaypal = (settings.paymentMethodTypes as string[] | undefined)?.includes("paypal");
      if (state.paypalOff === "throw" && asksPaypal) throw new Error("IntegrationError: paypal is not activated");
      const elements = {
        kind: "", types: settings.paymentMethodTypes,
        create(kind: string, config: Fields) {
          elements.kind = kind;
          options[kind] = config;
          return {
            on(event: string, listener: (data: Fields) => void) { events.set(kind + ":" + event, listener); },
            mount() {
              queueMicrotask(() => {
                if (kind === "expressCheckout" && (state.paypalOff === "always" || state.paypalOff === "loaderror" && asksPaypal)) {
                  events.get(kind + ":loaderror")?.({});
                  return;
                }
                const methods = config.paymentMethods as Fields | undefined;
                events.get(kind + ":ready")?.({ availablePaymentMethods: {
                  applePay: methods?.applePay === "auto", googlePay: methods?.googlePay === "auto",
                  ...(methods?.paypal === "auto" && { paypal: true }),
                } });
                if (kind === "payment") events.get("payment:change")?.({ complete: true, value: { type: "card" } });
              });
            },
            destroy() {},
          };
        },
        submit: async () => { trace.push("submit " + elements.kind); return {}; },
        update: vi.fn(),
      };
      return elements;
    },
    async createPaymentMethod({ elements }: { elements: { kind: string; types?: unknown } }) {
      trace.push("create method " + elements.kind);
      methodGroups.push(elements.types);
      return { paymentMethod: { id: "pm_from_elements", card: { funding: state.funding } } };
    },
    retrievePaymentIntent,
    confirmPayment: (input: typeof confirmations[number]) => confirm("confirmPayment", input),
    confirmSetup: (input: typeof confirmations[number]) => confirm("confirmSetup", input),
  }));
  return { Stripe, groups, options, events, confirmations, state, retrievePaymentIntent, methodGroups };
}

interface PageOptions {
  href?: string;
  tab?: TabStorage;
  local?: TabStorage;
  proof?: string;
  refreshIssuer?: string;
  entryStatus?: Response | Promise<Response>;
  loaded?: boolean;
  packFailures?: number;
  setup?: boolean;
  identity?: "app_account" | "email";
  provider?: "stripe" | "paypro";
  addonFallbackOfferId?: string;
  wallets?: { apple_pay: boolean; google_pay: boolean; paypal?: boolean; layout?: "choice" };
  account?: boolean;
  adIdsInReady?: boolean;
  prediction?: unknown;
  testToken?: string | null;
  intentError?: string;
  prepareError?: string;
  prepareErrorLength?: number;
  currency?: string;
  serverMessage?: string;
  finalizeError?: string;
  distinctSubscriptions?: boolean;
  finalizeCookie?: string;
  paymentSecret?: string;
  intentCents?: number;
  finalizeFailures?: number;
  finalizeGate?: Promise<void>;
  statusGate?: Promise<void>;
  returned?: (receipt: Fields) => void;
  status?: "first" | "returning" | "unavailable" | "timeout";
  pack?: string;
}

function paymentPage(opts: PageOptions = {}) {
  const document = miniDocument("<html><head></head><body></body></html>");
  document.createElement = tag => new PayNode(tag);
  Object.assign(document.head!, { append: (node: MiniNode) => document.head!.appendChild(node) });
  const location = new URL(opts.href ?? checkoutUrl);
  const sessionStorage = opts.tab ?? new TabStorage();
  const localStorage = opts.local ?? new TabStorage();
  const trace: string[] = [];
  const sdk = stripeStub(trace);
  const calls: Array<{ url: URL; headers: Headers; method: string; body: Fields; signal?: AbortSignal | null }> = [];
  let finalizeFailures = opts.finalizeFailures ?? 0;
  const fetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input, location);
    const body: Fields = init?.body ? JSON.parse(String(init.body)) : {};
    calls.push({ url, signal: init?.signal, headers: new Headers(init?.headers), method: init?.method ?? "GET", body });
    const route = url.pathname;
    if (opts.refreshIssuer && url.href === opts.refreshIssuer + "/auth/refresh") {
      return Response.json({ success: true, data: { accessToken: "recovered-bearer" } });
    }
    if (url.origin === location.origin && route === "/lg/dyn/pay/prepare") {
      trace.push("prepare");
      const headers = { "X-Lg-Checkout-Pack": checkoutPackUrl(), "X-Lg-Form-Pack": LG_DYN_PACKS["l10-form"] ? formPackUrl() : "" };
      if (opts.prepareError) {
        const data = JSON.stringify({ error: { code: opts.prepareError, message: opts.serverMessage } });
        return new Response(data.padEnd(opts.prepareErrorLength ?? data.length), { status: 403, headers });
      }
      if (opts.addonFallbackOfferId && body.mode === "one_tap") return Response.json({
        ...prepared, productKind: "one_time", addonPackUrl: addonPackUrl(),
        currency: opts.currency ?? prepared.currency,
        provider: body.use_fallback ? "stripe" : "paypro",
        fallback: body.use_fallback ? undefined : { offerId: opts.addonFallbackOfferId, productId: "mapped-addon" },
      }, { headers });
      return Response.json({
        ...prepared, currency: opts.currency ?? "usd", provider: opts.provider ?? "stripe", identity: opts.identity ?? "app_account",
        wallets: opts.wallets ?? prepared.wallets,
        stripePackUrl: opts.provider === "paypro" ? undefined : stripePackUrl(),
      }, { headers });
    }
    if (url.origin === location.origin && route === "/lg/dyn/pay/stripe/one-tap") {
      return Response.json({ status: "succeeded", transactionId: "pi_addon", amountCents: prepared.amountCents, currency: "usd" });
    }
    if (url.origin === location.origin && route === "/lg/dyn/pay/stripe/intent") {
      trace.push("intent");
      if (opts.intentError) return Response.json({ error: {
        code: opts.intentError, message: opts.serverMessage ?? (opts.intentError === "PURCHASE_ALREADY_ACTIVE"
          ? "You already have an active membership." : "A checkout is already in progress. Please try again."),
      } }, { status: 409 });
      return Response.json({
        attemptId: body.attempt_id, subscriptionId: opts.distinctSubscriptions ? "sub_" + body.product_id : finalized.transactionId, finalize_token: opts.proof ?? proof,
        type: opts.setup ? "setup" : "payment", clientSecret: opts.setup ? "seti_test_secret" : opts.paymentSecret ?? "pi_test_secret",
        amountCents: opts.intentCents ?? prepared.amountCents, currency: opts.currency ?? "usd", firstPurchase: "unknown",
      });
    }
    if (url.origin === location.origin && route === "/lg/dyn/pay/stripe/finalize") {
      trace.push("finalize");
      if (opts.refreshIssuer && new Headers(init?.headers).get("Authorization") === "Bearer " + bearer) {
        return Response.json({ error: { code: "ACCOUNT_INVALID" } }, { status: 401,
          headers: { "X-Lg-Form-Pack": LG_DYN_PACKS["l10-form"] ? formPackUrl() : "" } });
      }
      if (opts.finalizeGate) await opts.finalizeGate;
      if ((body.finalize_token ?? opts.finalizeCookie) !== (opts.proof ?? proof)) {
        return Response.json({ error: { code: "FINALIZE_NOT_OWNER" } }, { status: 403 });
      }
      if (finalizeFailures-- > 0) return Response.json({
        error: { code: opts.finalizeError ?? "FINALIZE_NOT_ACTIVE", message: opts.serverMessage ?? "The subscription is not active yet. Please try again." },
      }, { status: 409 });
      return Response.json({ ...finalized, transactionId: opts.distinctSubscriptions ? body.subscription_id : finalized.transactionId, currency: opts.currency ?? finalized.currency });
    }
    if (url.origin + route === statusUrl) {
      if (!url.searchParams.has("orderId")) {
        trace.push("entry hold");
        return opts.entryStatus ?? Response.json({ success: true, data: {} });
      }
      trace.push("status");
      if (opts.statusGate) await opts.statusGate;
      if (opts.status === "unavailable") return new Response("", { status: 503 });
      if (opts.status === "timeout") return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("timed out")), { once: true });
      });
      return Response.json({ success: true, data: { firstAcquisition: opts.status ?? "first" } });
    }
    throw new Error("Unexpected request to " + url.origin + route);
  });
  const moments: Array<{ name: string; props: Fields }> = [];
  const engine = {
    config: { quote_id: quote, funnel_variant_id: "variant_42", variant_label: "B", sections: [
      { components: [{ type: "EmailInputQuestion", question_id: "lgq_7", question_key: "mail_question", internal_field: "contact_mail", props: {} }] },
    ], dyn: { quote: { connectors: { app: { base_url: opts.refreshIssuer } } } } },
    current: () => 3, goTo: vi.fn(), sectionEl: () => document.body, answers: () => ({ contact_mail: quoteEmail, password }),
  };
  let boot: ((api: typeof engine) => void) | undefined;
  let packFailures = opts.packFailures ?? 0;
  const predicted = opts.prediction === undefined ? 42.5 : opts.prediction;
  const runtime = {
    payment: undefined as Host | undefined,
    actions: opts.returned ? { purchase_returned: opts.returned } : {},
    register: vi.fn((_key: string, hooks: { boot?(api: typeof engine): void }) => { boot = hooks.boot; }),
    loadPack: vi.fn(async (url: string) => {
      if (url === "/lg/runtime/dyn/" + LG_DYN_PACKS["l10-checkout"]?.file) {
        runInContext(LG_DYN_PACKS["l10-checkout"]!.js, sandbox);
        return;
      }
      if (LG_DYN_PACKS["l10-form"] && url === formPackUrl()) {
        runInContext(LG_DYN_PACKS["l10-form"]!.js, sandbox);
        return;
      }
      if (url === addonPackUrl()) {
        runInContext(LG_DYN_PACKS["l10-addons"]!.js, sandbox);
        return;
      }
      expect(url).toBe(stripePackUrl());
      if (packFailures-- > 0) throw new Error("Simulated provider script load failure");
      runInContext(LG_DYN_PACKS["l10-stripe"]!.js, sandbox);
    }),
    vars: vi.fn((ref: string) => ({
      "calc:ltv": predicted, "calc:cohort": "twelve_default", "answer:mail_question": quoteEmail,
    } as Fields)[ref]),
    emit(name: string, props: Fields) { moments.push({ name, props }); trace.push(name); },
  };
  const announcements: Array<{ name: string; detail: { payment: Host }; installed: boolean }> = [];
  const bus = new EventTarget();
  const navigation = new EventTarget();
  for (const name of ["lg-dyn:payment", "lg-dyn-payment-ready"]) {
    bus.addEventListener(name, event => {
      const detail = (event as CustomEvent<{ payment: Host }>).detail;
      announcements.push({ name, detail, installed: !!runtime.payment && detail.payment === runtime.payment });
    });
  }
  const history = { state: { checkout: true }, replaceState: vi.fn((_state: unknown, _title: string, href: string) => {
    location.href = new URL(href, location).href;
  }) };
  const notices = { warn: vi.fn(), error: vi.fn(), log: vi.fn() };
  const readyWrites = vi.fn();
  const ready = new Proxy<Fields>({ "ready:ad_ids": opts.adIdsInReady ? adIds : undefined }, {
    set() { readyWrites(); return false; }, deleteProperty() { readyWrites(); return false; },
  });
  const window = {
    location, history, navigation, localStorage, sessionStorage, fetch, Date,
    navigator: { userAgent: "fixture-agent", connection: { effectiveType: "4g" } }, crypto: { randomUUID }, document,
    setTimeout, clearTimeout, AbortController, AbortSignal, URL, URLSearchParams, Headers, CustomEvent, Event,
    console: notices, HTMLElement: PayNode,
    addEventListener: bus.addEventListener.bind(bus), removeEventListener: bus.removeEventListener.bind(bus),
    dispatchEvent: bus.dispatchEvent.bind(bus), __LG_DYN__: runtime,
    [GLOBAL_ACCOUNT]: opts.account === false ? undefined :
      { accessToken: bearer, userId: opts.refreshIssuer ? "fixture-member" : undefined, email: "account@example.test", isReturning: false },
    [GLOBAL_TEST_TOKEN]: opts.testToken === null ? undefined : opts.testToken ?? "test-visit-header",
    [DYN_ADS_GLOBAL]: opts.adIdsInReady ? undefined : adIds, [DYN_READY_GLOBAL]: ready,
    Stripe: opts.loaded === false ? undefined : sdk.Stripe,
  };
  const sandbox: ReturnType<typeof createContext> = createContext(Object.assign(window, { window }));
  runInContext(opts.pack ?? LG_DYN_PACKS.l10!.js, sandbox);
  const urlAtEngineBoot = location.href;
  boot?.(engine);

  function mount(req: MountRequest = request, fallback?: Fallback) {
    const el = new PayNode("div");
    document.body!.appendChild(el);
    const success = vi.fn((_result: Fields) => { trace.push("success"); });
    const fail = vi.fn((_reason: string) => { trace.push("fail"); });
    runtime.payment!.mount(el, req, { success, fail }, fallback);
    return { el, success, fail };
  }
  return { announcements, sdk, calls, trace, moments, runtime, engine, mount, document, location, history,
    localStorage, sessionStorage, notices, ready, readyWrites, window, bus, urlAtEngineBoot };
}

function button(el: MiniNode, name: RegExp): MiniNode {
  const found = el.querySelectorAll("button").find(node => name.test(node.textContent.trim()) && !node.hidden);
  if (!found) throw new Error("Missing button " + name + " in " + el.innerHTML);
  return found;
}
const payName = /\b(pay|buy|subscribe|purchase|confirm|checkout|continue)\b/i;
const retryName = /try again|retry/i;

async function pay(page: ReturnType<typeof paymentPage>, el: MiniNode) {
  await vi.waitFor(() => expect(page.sdk.options.payment).toBeDefined());
  button(el, payName).click();
}
function callsTo(page: ReturnType<typeof paymentPage>, end: string) {
  return page.calls.filter(call => call.url.pathname.endsWith("/" + end));
}

describe("L10 card and wallet PaymentHost", () => {
  it("uses the theme's primary button colours for Pay and Try again", async () => {
    const p = paymentPage();
    const m = p.mount();
    await vi.waitFor(() => expect(p.sdk.options.payment).toBeDefined());
    const submit = button(m.el, /^Pay \$12\.34$/); // S0-0362 (2)
    const payStyle = submit.style.cssText;
    p.sdk.state.outcome = "declined";
    submit.click();
    await vi.waitFor(() => expect(m.fail).toHaveBeenCalledWith("declined"));
    for (const style of [payStyle, button(m.el, /^Try again$/).style.cssText]) {
      expect(style).toContain("background:var(--lg-role-button_primary_bg,var(--lg-dyn-role-button_primary_bg))");
      expect(style).toContain("color:var(--lg-role-button_primary_text,var(--lg-dyn-role-button_primary_text))");
      expect(style).not.toMatch(/ButtonFace|ButtonText|--lg-dyn-checkout-button-/i);
    }
  });

  it("leaves theme spacing below the order summary and between the wallet and card fields", async () => {
    const p = paymentPage();
    const m = p.mount();
    await vi.waitFor(() => expect(p.sdk.options.payment).toBeDefined());
    const form = m.el.querySelector(".lg-dyn-pay-form")!;
    expect(m.el.querySelector(".lg-dyn-pay-express")?.parentNode).toBe(form);
    expect(m.el.querySelector(".lg-dyn-pay-card")?.parentNode).toBe(form);
    expect(form.style.cssText).toContain("display:grid");
    expect(form.style.cssText).toContain("gap:var(--lg-space-md)");
    expect(form.style.cssText).toContain("padding-block-start:var(--lg-space-md)");
  });

  it.each([[65_536, "specific"], [65_537, "generic"]] as const)(
    "P3 #56 bounds the worker error response before parsing its code (%i)", async (length, message) => {
      const p = paymentPage({ prepareError: "PLAN_NOT_FOUND", prepareErrorLength: length });
      const m = p.mount({ ...request, texts: { plan_not_found: "specific", open_failed: "generic" } });
      await vi.waitFor(() => expect(m.fail).toHaveBeenCalledWith("technical"));
      expect(m.el.querySelector('[role="alert"]')?.textContent).toBe(message);
      expect(callsTo(p, "intent")).toHaveLength(0);
    });

  it("renders edited button, revised total, processing, wallet status, and decline and retry wording", async () => {
    const p = paymentPage({ intentCents: 2560 });
    const texts = { pay: "Pagar", pay_amount: "Cobrar {amount}", revised_total: "Total {total}; {total}",
      processing: "Procesando", wallet_unavailable: "Cartera no disponible", declined: "Tarjeta rechazada", retry: "Reintentar" };
    const m = p.mount({ ...request, texts });
    await vi.waitFor(() => expect(p.sdk.options.payment).toBeDefined());
    p.sdk.events.get("expressCheckout:ready")!({ availablePaymentMethods: {} });
    expect(m.el.textContent).toContain(texts.wallet_unavailable);
    button(m.el, /^Pagar$/).click();
    await vi.waitFor(() => expect(m.el.querySelector(".lg-dyn-pay-total")!.textContent).toBe("Total $25.60; $25.60"));
    p.sdk.state.outcome = "declined";
    const confirm = button(m.el, /^Cobrar \$25\.60$/);
    expect(confirm.getAttribute("data-lg-pay-confirm")).toBe("true");
    confirm.click();
    expect(m.el.textContent).toContain(texts.processing);
    await vi.waitFor(() => expect(m.fail).toHaveBeenCalledWith("declined"));
    expect(m.el.querySelector('[role="alert"]')!.textContent).toBe(texts.declined);
    expect(button(m.el, /^Reintentar$/)).toBeDefined();
    expect(p.moments.find(m => m.name === "payment_failed")?.props.error_message).toBe(texts.declined);
  });

  it.each([
    ["prepare", "PLAN_NOT_FOUND", "plan_not_found"],
    ["intent", "ACCOUNT_MISSING", "sign_in"],
    ["intent", "UNRECOGNIZED_CODE", "technical"],
  ])("maps %s error %s by code without displaying the server message", async (stage, code, key) => {
    const p = paymentPage({ [stage === "prepare" ? "prepareError" : "intentError"]: code, serverMessage: "Untrusted upstream detail" });
    const m = p.mount({ ...request, texts: { [key!]: "Intente de nuevo", retry: "Reintentar" } });
    if (stage === "intent") await pay(p, m.el);
    await vi.waitFor(() => expect(m.fail).toHaveBeenCalled());
    expect(m.el.querySelector('[role="alert"]')!.textContent).toBe("Intente de nuevo");
    expect(m.el.textContent).not.toContain("Untrusted upstream detail");
  });

  it.each([["JPY", 1175, 1234], ["KWD", 1.175, 1.234]] as const)(
    "publishes %s in major units for authorization and the verified receipt", async (currency, amount, info) => {
      const p = paymentPage({ currency, prediction: null });
      const m = p.mount({ ...request, currency });
      await pay(p, m.el);
      await vi.waitFor(() => expect(m.success).toHaveBeenCalledOnce());
      expect(m.success.mock.calls[0]![0]).toMatchObject({ currency, amount, predictedValue: amount });
      expect(p.moments.find(m => m.name === "payment_info_added")?.props.amount).toBe(info);
      expect(p.moments.find(m => m.name === "purchase")?.props.amount).toBe(amount);
    });

  it.each(["ISK", "HUF", "UGX"])("keeps the provider's two charge digits for %s when formatting a revised total", currency => {
    expect(majorAmount(1279, currency)).toBe(12.79);
    const expected = new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 2 });
    expect(formattedAmount(1279, currency)).toBe(expected.format(12.79));
  });

  it("announces the installed host with one shared detail and preloads once when the paywall opens", () => {
    const p = paymentPage();
    expect(p.runtime.register.mock.calls[0]?.[0]).toBe("l10");
    expect(p.announcements.map(n => [n.name, n.installed])).toEqual([["lg-dyn:payment", true], ["lg-dyn-payment-ready", true]]);
    expect(p.announcements[0]!.detail).toBe(p.announcements[1]!.detail);
    expect(p.calls).toHaveLength(0);
    expect(p.runtime.loadPack).not.toHaveBeenCalled();
    expect(p.sdk.Stripe).not.toHaveBeenCalled();
    expect(p.document.head!.children).toHaveLength(0);
    p.bus.dispatchEvent(new Event("paywall_seen"));
    p.bus.dispatchEvent(new Event("paywall_seen"));
    const links = p.document.head!.children;
    expect(links.map(node => node.tagName)).toEqual(["LINK"]);
    const link = links[0]! as MiniNode & { href?: string; rel?: string; as?: string };
    expect([link.rel ?? link.getAttribute("rel"), link.as ?? link.getAttribute("as"), link.href ?? link.getAttribute("href")])
      .toEqual(["preload", "script", "https://js.stripe.com/v3/"]);
    expect(p.calls).toHaveLength(0);
    expect(p.runtime.loadPack).not.toHaveBeenCalled();
  });

  it("confirms the created card method, finalizes with ownership proof, and emits the paid facts before success", async () => {
    const p = paymentPage();
    const m = p.mount();
    await pay(p, m.el);
    button(m.el, payName).click();
    await vi.waitFor(() => expect(m.success).toHaveBeenCalledTimes(1));
    expect(p.trace).toEqual(["prepare", "entry hold", "payment_info_added", "submit payment", "create method payment", "intent",
      "confirmPayment", "finalize", "status", "purchase", "success"]);
    expect(p.sdk.groups).toHaveLength(2);
    expect(p.runtime.loadPack.mock.calls).toEqual([[checkoutPackUrl()], [formPackUrl()], [stripePackUrl()]]);
    for (const group of p.sdk.groups) expect(group).toMatchObject({
      mode: "subscription", amount: 1234, currency: "usd", paymentMethodCreation: "manual",
    });
    expect(p.sdk.options.expressCheckout).toMatchObject({
      buttonType: { applePay: "buy", googlePay: "buy" }, paymentMethods: { applePay: "auto", googlePay: "never" },
    });
    expect(p.sdk.options.payment).toMatchObject({
      wallets: { applePay: "never", googlePay: "never" }, fields: { billingDetails: { address: "if_required" } },
    });
    const selection = { quote_id: quote, offer_id: request.offerId, product_id: request.planId,
      price_list_id: request.priceListId, ticket: request.ticket };
    const [prepare, entry, intent, finalize, status] = p.calls;
    expect(entry!.url.href).toBe(statusUrl);
    expect(entry!.method).toBe("GET");
    expect(entry!.headers.get("Authorization")).toBe("Bearer " + bearer);
    expect(prepare!.body).toMatchObject(selection);
    expect(intent!.body).toMatchObject({ ...selection, variant_id: "variant_42", attempt_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      labels: {
        card_funding: "debit", ab_variant: "twelve_default", funnel_source: "join", utm_source: "original", utm_campaign: "walking",
        fbp: adIds.fbp, fbc: adIds.fbc, ttclid: "first-click",
      },
    });
    expect(p.sdk.confirmations[0]).toMatchObject({
      clientSecret: "pi_test_secret", redirect: "if_required", confirmParams: { payment_method: "pm_from_elements" },
    });
    const returnUrl = new URL(p.sdk.confirmations[0]!.confirmParams.return_url);
    expect(returnUrl.searchParams.get("lg_pay_return")).toBe("1");
    expect(returnUrl.searchParams.get("utm_source")).toBe("keep");
    expect(finalize!.body).toEqual({
      quote_id: quote, attempt_id: intent!.body.attempt_id, subscription_id: finalized.transactionId, finalize_token: proof,
    });
    for (const call of [prepare!, intent!, finalize!]) {
      expect(call.method).toBe("POST");
      expect(call.headers.get("x-lg-test")).toBe("test-visit-header");
    }
    for (const call of [intent!, finalize!, status!]) expect(call.headers.get("Authorization")).toBe("Bearer " + bearer);
    expect(status!.url.href).toBe(statusUrl + "?orderId=" + finalized.transactionId);
    expect(status!.method).toBe("GET");
    expect(status!.headers.has("x-lg-test")).toBe(false);

    const r = m.success.mock.calls[0]![0];
    expect(r).toMatchObject({ transactionId: finalized.transactionId, amount: 11.75, provider: "stripe",
      planName: "Walking club", planType: "4_week", firstPurchase: "first", paymentMethod: "card",
      cardFunding: "credit", predictedValue: 42.5, contentName: "plan_4_week" });
    expect(String(r.currency).toUpperCase()).toBe("USD");
    expect(r.addonId).toBeUndefined();
    expect(r.addonName).toBeUndefined();
    expect(p.moments[0]).toMatchObject({ name: "payment_info_added", props: {
      plan_id: expect.any(String), plan_type: "4_week", amount: 12.34, payment_method: "card", provider: "stripe",
    } });
    expect(p.moments[1]).toEqual({ name: "purchase", props: expect.objectContaining({
      transaction_id: r.transactionId, kind: "plan", plan_id: expect.any(String), plan_name: r.planName, plan_type: r.planType,
      amount: r.amount, currency: r.currency, provider: r.provider, first_purchase: r.firstPurchase,
      predicted_value: r.predictedValue, card_funding: r.cardFunding, content_name: r.contentName,
    }) });
    expect(p.readyWrites).not.toHaveBeenCalled();
    expect(p.window[DYN_READY_GLOBAL]).toBe(p.ready);
    expect(p.runtime.vars).toHaveBeenCalledWith(prepared.predictedValueVar);
    const output = JSON.stringify([
      p.calls.filter(call => call !== finalize).map(call => call.body), p.moments, r, p.sdk.confirmations,
      [...p.sessionStorage.values], ...Object.values(p.notices).map(spy => spy.mock.calls),
    ]);
    for (const value of [proof, bearer, password, quoteEmail, "account@example.test"]) expect(output).not.toContain(value);
    expect(JSON.stringify(finalize!.body)).not.toContain("@");
  });

  it("handles a wallet setup confirmation and hands the facts to L9 with its own purchase moment suppressed", async () => {
    const p = paymentPage({ setup: true, status: "unavailable", adIdsInReady: true, prediction: Infinity, testToken: null });
    const m = p.mount({ ...request, emit_moments: false });
    await vi.waitFor(() => expect(p.sdk.events.has("expressCheckout:confirm")).toBe(true));
    p.sdk.events.get("expressCheckout:confirm")!({ expressPaymentType: "apple_pay" });
    await vi.waitFor(() => expect(m.success).toHaveBeenCalledTimes(1));
    expect(p.trace).toEqual(["prepare", "entry hold", "payment_info_added", "submit expressCheckout", "create method expressCheckout",
      "intent", "confirmSetup", "finalize", "status", "success"]);
    expect(p.moments[0]!.props.payment_method).toBe("digital_wallet");
    expect(m.success.mock.calls[0]![0]).toMatchObject({
      paymentMethod: "digital_wallet", firstPurchase: "returning", predictedValue: finalized.amountCents / 100,
    });
    expect(callsTo(p, "intent")[0]!.body.labels).toMatchObject({ utm_source: "original", ttclid: "first-click" });
    expect(p.calls.every(call => !call.headers.has("x-lg-test"))).toBe(true);
    expect(p.location.searchParams.get("lg_test")).toBe("url-only");
    expect(p.readyWrites).not.toHaveBeenCalled();
  });

  it("offers Google Pay through Express Checkout when the chosen offer enables only that wallet", async () => {
    const p = paymentPage({ wallets: { apple_pay: false, google_pay: true } });
    const m = p.mount();
    await vi.waitFor(() => expect(p.sdk.options.expressCheckout).toBeDefined());
    expect(p.sdk.options.expressCheckout).toMatchObject({ paymentMethods: { applePay: "never", googlePay: "auto" } });
    expect(p.sdk.options.payment).toMatchObject({ wallets: { applePay: "never", googlePay: "never" } });
    p.sdk.events.get("expressCheckout:confirm")!({ expressPaymentType: "google_pay" });
    await vi.waitFor(() => expect(m.success).toHaveBeenCalledTimes(1));
    expect(m.success.mock.calls[0]![0].paymentMethod).toBe("digital_wallet");
    expect(p.trace).toContain("submit expressCheckout");
  });

  it.each(["card", "wallet"])("asks the %s holder to approve the revised total before charging", async method => {
    const p = paymentPage({ intentCents: 2560 });
    const m = p.mount();
    await vi.waitFor(() => expect(p.sdk.events.has("expressCheckout:confirm")).toBe(true));
    const paymentFailed = vi.fn();
    const authorize = () => {
      if (method === "card") button(m.el, payName).click();
      else p.sdk.events.get("expressCheckout:confirm")!({ expressPaymentType: "apple_pay", paymentFailed });
    };
    authorize();
    await vi.waitFor(() => expect(m.el.textContent).toMatch(/25[.,]60/));
    expect(p.sdk.confirmations).toHaveLength(0);
    expect(m.success).not.toHaveBeenCalled();
    if (method === "wallet") {
      expect(paymentFailed).toHaveBeenCalledTimes(1);
      expect(p.sdk.groups.at(-1)).toMatchObject({ amount: 2560 });
    }
    authorize();
    await vi.waitFor(() => expect(m.success).toHaveBeenCalledTimes(1));
    expect(callsTo(p, "intent")).toHaveLength(1);
    expect(callsTo(p, "finalize")).toHaveLength(1);
    expect(p.sdk.confirmations).toHaveLength(1);
  });

  it("reports a first-purchase disagreement once per transaction and preserves a zero predicted value", async () => {
    const p = paymentPage({ prediction: 0 });
    for (let i = 0; i < 2; i++) {
      const m = p.mount();
      await vi.waitFor(() => expect(p.sdk.Stripe).toHaveBeenCalledTimes(i + 1));
      await pay(p, m.el);
      await vi.waitFor(() => expect(m.success).toHaveBeenCalledTimes(1));
      expect(m.success.mock.calls[0]![0]).toMatchObject({ firstPurchase: "first", predictedValue: 0 });
      m.el.remove();
    }
    expect(p.moments.filter(m => m.name === "purchase")).toHaveLength(1);
    expect(p.notices.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(p.notices.warn.mock.calls[0])).toContain(finalized.transactionId);
  });

  it("uses the server hint when the authenticated history read misses its six-second deadline", async () => {
    vi.useFakeTimers();
    try {
      const p = paymentPage({ status: "timeout" });
      const m = p.mount();
      await pay(p, m.el);
      await vi.waitFor(() => expect(callsTo(p, "status").filter(call => call.url.searchParams.has("orderId"))).toHaveLength(1));
      await vi.advanceTimersByTimeAsync(5_900);
      expect(m.success).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(100);
      expect(m.success).toHaveBeenCalledTimes(1);
      expect(m.success.mock.calls[0]![0].firstPurchase).toBe("returning");
    } finally { vi.useRealTimers(); }
  });

  it("shows the shopper's decline and accepts a new card with a fresh attempt", async () => {
    const p = paymentPage();
    const m = p.mount();
    p.sdk.state.outcome = "declined";
    await pay(p, m.el);
    await vi.waitFor(() => expect(m.fail).toHaveBeenCalledWith("declined"));
    expect(m.el.querySelector('[role="alert"]')?.textContent).toBe("Your payment was declined. Check your details or try another card.");
    expect(m.el.textContent).not.toMatch(/card_declined|generic_decline/);
    expect(m.success).not.toHaveBeenCalled();
    expect(callsTo(p, "finalize")).toHaveLength(0);
    expect(p.moments.map(({ name }) => name)).toEqual(["payment_info_added", "payment_failed"]);
    expect(p.moments[1]!.props).toMatchObject({
      error_message: "Your payment was declined. Check your details or try another card.", payment_method: "card", provider: "stripe",
    });
    p.sdk.state.outcome = "paid";
    p.sdk.state.funding = "prepaid";
    button(m.el, retryName).click();
    expect(p.moments[2]).toEqual({ name: "payment_retried", props: { provider: "stripe" } });
    await pay(p, m.el);
    await vi.waitFor(() => expect(m.success).toHaveBeenCalledTimes(1));
    const [first, second] = callsTo(p, "intent");
    expect(first!.body.attempt_id).not.toBe(second!.body.attempt_id);
    expect(second!.body.labels).toMatchObject({ card_funding: "prepaid" });
    expect(p.moments.map(({ name }) => name)).toEqual([
      "payment_info_added", "payment_failed", "payment_retried", "payment_info_added", "purchase",
    ]);
  });

  it.each([
    ["PURCHASE_ALREADY_ACTIVE", "already_purchased", /active membership/i],
    ["PURCHASE_IN_PROGRESS", "technical", /in progress/i],
  ] as const)("maps %s to a plain message and callback", async (code, failure, message) => {
    const p = paymentPage({ intentError: code });
    const m = p.mount();
    await pay(p, m.el);
    await vi.waitFor(() => expect(m.fail).toHaveBeenCalledWith(failure));
    expect(m.el.querySelector('[role="alert"]')?.textContent).toMatch(message);
    expect(m.el.textContent).not.toContain(code);
    expect(p.sdk.confirmations).toHaveLength(0);
    expect(m.success).not.toHaveBeenCalled();
  });

  it("retries a failed finalize with its original proof and never repeats confirmation", async () => {
    const p = paymentPage({ finalizeFailures: 1, finalizeError: "FINALIZE_INTERNAL" });
    const m = p.mount();
    await pay(p, m.el);
    await vi.waitFor(() => expect(button(m.el, retryName)).toBeDefined());
    expect(m.fail).not.toHaveBeenCalled();
    expect(m.success).not.toHaveBeenCalled();
    expect(p.sessionStorage.getItem("lg_dyn_ft_" + callsTo(p, "intent")[0]!.body.attempt_id)).toBe(proof);
    button(m.el, retryName).click();
    await vi.waitFor(() => expect(m.success).toHaveBeenCalledTimes(1));
    expect(p.sdk.confirmations).toHaveLength(1);
    expect(callsTo(p, "intent")).toHaveLength(1);
    const finalizes = callsTo(p, "finalize").map(call => call.body);
    expect(finalizes).toHaveLength(2);
    expect(finalizes[1]).toEqual(finalizes[0]);
    expect(finalizes[1]!.finalize_token).toBe(proof);
    expect(p.moments.filter(m => m.name === "purchase")).toHaveLength(1);
  });

  it.each(["success", "failure"] as const)("delivers a detached card checkout's finalize %s once to its caller", async result => {
    let release!: () => void;
    const finalizeGate = new Promise<void>(resolve => { release = resolve; });
    const p = paymentPage({ finalizeGate, finalizeFailures: result === "failure" ? 1 : 0, finalizeError: "FINALIZE_GONE" });
    const original = p.mount();
    await pay(p, original.el);
    await vi.waitFor(() => expect(callsTo(p, "finalize")).toHaveLength(1));
    original.el.remove();
    const oldMarkup = original.el.innerHTML;

    const replacement = p.mount({ ...request, priceListId: undefined });
    p.sdk.state.outcome = "bank";
    await vi.waitFor(() => expect(p.sdk.Stripe).toHaveBeenCalledTimes(2));
    await pay(p, replacement.el);
    await vi.waitFor(() => expect(p.sdk.confirmations).toHaveLength(2));
    const key = "lg-dyn-pay:" + quote;
    const newer = p.sessionStorage.getItem(key)!;
    expect(JSON.parse(newer).attemptId).toBe(callsTo(p, "intent")[1]!.body.attempt_id);

    release();
    if (result === "success") {
      await vi.waitFor(() => expect(original.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        transactionId: finalized.transactionId, amount: finalized.amountCents / 100,
      })));
      expect(original.fail).not.toHaveBeenCalled();
      expect(p.moments.filter(m => m.name === "purchase")).toHaveLength(1);
    } else {
      await vi.waitFor(() => expect(original.fail).toHaveBeenCalledExactlyOnceWith("technical"));
      expect(original.success).not.toHaveBeenCalled();
      expect(p.moments.filter(m => m.name === "payment_failed")).toHaveLength(1);
    }
    expect(replacement.success).not.toHaveBeenCalled();
    expect(replacement.fail).not.toHaveBeenCalled();
    expect(callsTo(p, "finalize")).toHaveLength(1);
    expect(original.el.innerHTML).toBe(oldMarkup);
    expect(p.sessionStorage.getItem(key)).toBe(newer);
  });

  it("takes the ISK button counted for PayPro on the card form, and sells the add-on after it", async () => {
    const fallback = { offerId: "lgpo_card", productId: "mapped-primary" };
    const p = paymentPage({ addonFallbackOfferId: fallback.offerId, currency: "isk" });
    const shown = { ...request, currency: "ISK", amountCents: prepared.amountCents / 100 };
    const primary = p.mount({ ...shown, use_fallback: true }, fallback);
    await pay(p, primary.el);
    await vi.waitFor(() => expect(primary.success).toHaveBeenCalledTimes(1));
    const addon = p.mount({ ...shown, mode: "one_tap" as const, planId: "lgpi_extra" });
    await vi.waitFor(() => expect(addon.success.mock.calls.length + addon.fail.mock.calls.length).toBe(1));
    expect(addon.success).toHaveBeenCalledTimes(1);
  });

  it("asks a new press on the add-on's real price and sends one charge for it (S0-0379)", async () => {
    const fallback = { offerId: "lgpo_card", productId: "mapped-primary" };
    const p = paymentPage({ addonFallbackOfferId: fallback.offerId });
    const primary = p.mount({ ...request, use_fallback: true }, fallback);
    await pay(p, primary.el);
    await vi.waitFor(() => expect(primary.success).toHaveBeenCalledTimes(1));
    const addon = p.mount({ ...request, mode: "one_tap" as const, planId: "lgpi_extra", amountCents: prepared.amountCents - 500 });
    await vi.waitFor(() => expect(addon.fail).toHaveBeenCalledTimes(1));
    expect(callsTo(p, "one-tap")).toHaveLength(0);
    const again = button(addon.el, /^Pay \$12\.34$/);
    again.click();
    again.click();
    await vi.waitFor(() => expect(addon.success).toHaveBeenCalledTimes(1));
    expect(callsTo(p, "one-tap").map(call => call.body.confirmed_cents)).toEqual([prepared.amountCents]);
  });

  it.each(["same", "changed", "missing receipt mapping"])("checks the Stripe offer that charged the primary before an add-on (%s)", async mapping => {
    const same = mapping === "same";
    const fallback = { offerId: "lgpo_card", productId: "mapped-primary" };
    const p = paymentPage({ addonFallbackOfferId: mapping === "changed" ? "lgpo_other_card" : fallback.offerId });
    const primary = p.mount({ ...request, use_fallback: true }, fallback);
    await pay(p, primary.el);
    await vi.waitFor(() => expect(primary.success).toHaveBeenCalledTimes(1));
    const saved = JSON.parse(p.sessionStorage.getItem("lg-dyn-pay:" + quote)!);
    expect(saved).toMatchObject({ offerId: request.offerId, useFallback: true, succeeded: true, fallback });
    if (mapping === "missing receipt mapping") {
      delete saved.useFallback;
      delete saved.fallback;
      p.sessionStorage.setItem("lg-dyn-pay:" + quote, JSON.stringify(saved));
    }

    const extra = { ...request, mode: "one_tap" as const, planId: "lgpi_extra" };
    const addon = p.mount(extra);
    if (same) {
      await vi.waitFor(() => expect(addon.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        transactionId: "pi_addon", provider: "stripe", addonId: extra.planId,
      })));
      expect(callsTo(p, "one-tap").map(call => call.body)).toEqual([expect.objectContaining({
        offer_id: request.offerId, product_id: extra.planId, ticket: request.ticket, price_list_id: request.priceListId,
        use_fallback: true, previous_attempt_id: saved.attemptId,
      })]);
    } else {
      await vi.waitFor(() => expect(addon.fail).toHaveBeenCalledExactlyOnceWith("technical"));
      expect(addon.success).not.toHaveBeenCalled();
      expect(callsTo(p, "one-tap")).toHaveLength(0);
    }
    const prepares = callsTo(p, "prepare").filter(call => call.body.product_id === extra.planId);
    expect(prepares.map(call => call.body.use_fallback)).toEqual(same ? [undefined, true] : [undefined]);
    expect(p.calls.some(call => call.url.pathname.endsWith("paypro/mint"))).toBe(false);
  });

  it("sends an email offer only the quote's email answer during prepare and intent", async () => {
    const p = paymentPage({ identity: "email", account: false });
    const m = p.mount();
    await pay(p, m.el);
    await vi.waitFor(() => expect(m.success).toHaveBeenCalledTimes(1));
    const withEmail = p.calls.filter(call => JSON.stringify(call.body).includes(quoteEmail));
    expect(withEmail.map(call => call.url.pathname)).toEqual(["/lg/dyn/pay/prepare", "/lg/dyn/pay/stripe/intent"]);
    for (const call of withEmail) expect(call.body.email).toBe(quoteEmail);
    expect(callsTo(p, "status")).toHaveLength(0);
    expect(p.calls.every(call => !call.headers.has("Authorization"))).toBe(true);
    expect(JSON.stringify(p.calls.map(call => call.body))).not.toContain(password);
    expect(JSON.stringify([p.moments, [...p.sessionStorage.values], m.success.mock.calls])).not.toContain(quoteEmail);
  });

  it("uses the engine quote and variant for a standalone mount with only foundation fields", async () => {
    const p = paymentPage();
    const m = p.mount({ offerId: request.offerId, planId: request.planId, mode: "buy" });
    await pay(p, m.el);
    await vi.waitFor(() => expect(m.success).toHaveBeenCalledTimes(1));
    const selection = { quote_id: quote, offer_id: request.offerId, product_id: request.planId };
    expect(callsTo(p, "prepare")[0]!.body).toEqual(selection);
    const intent = callsTo(p, "intent")[0]!.body;
    expect(intent).toMatchObject({ ...selection, variant_id: "variant_42" });
    expect(intent).not.toHaveProperty("ticket");
    expect(intent).not.toHaveProperty("price_list_id");
  });

  it("P3 #57 shares three Stripe.js load attempts, reports each failure, and permits a manual retry", async () => {
    vi.useFakeTimers();
    try {
      const p = paymentPage({ loaded: false });
      const scripts = () => p.document.head!.querySelectorAll("script") as PayNode[];
      expect(scripts()).toHaveLength(0);
      const first = p.mount();
      await vi.advanceTimersByTimeAsync(0);
      first.el.remove();
      const m = p.mount();
      await vi.advanceTimersByTimeAsync(0);
      for (const [index, delay] of [400, 1200, 0].entries()) {
        expect(scripts()).toHaveLength(1);
        const script = scripts()[0]!;
        expect(script.getAttribute("src")).toBe("https://js.stripe.com/v3/");
        script.fire(index === 1 ? "load" : "error");
        await vi.advanceTimersByTimeAsync(0);
        expect(p.moments).toHaveLength(index + 1);
        expect(p.moments[index]).toEqual({ name: "payment_form_failed", props: {
          provider: "stripe", reason: "load_failure", attempt_number: index + 1, total_attempts: 3,
          user_agent: "fixture-agent", connection_type: "4g",
          error_message: index === 1 ? "Stripe did not initialize." : "Payment system failed to load.",
        } });
        if (delay) {
          await vi.advanceTimersByTimeAsync(delay - 1);
          expect(scripts().some(node => node !== script)).toBe(false);
          expect(m.fail).not.toHaveBeenCalled();
          await vi.advanceTimersByTimeAsync(1);
          expect(scripts()[0]).not.toBe(script);
        }
      }
      expect(m.fail).toHaveBeenCalledExactlyOnceWith("technical");
      expect(first.fail).not.toHaveBeenCalled();
      expect(m.el.querySelector('[role="alert"]')?.textContent).toMatch(/load|payment|try again/i);
      button(m.el, retryName).click();
      await vi.advanceTimersByTimeAsync(0);
      p.window.Stripe = p.sdk.Stripe;
      scripts()[0]!.fire("load");
      await pay(p, m.el);
      await vi.advanceTimersByTimeAsync(0);
      expect(m.success).toHaveBeenCalledOnce();
      expect(p.moments.filter(e => e.name === "payment_retried")).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });

  it("P3 #59 keeps the Stripe form out of an open PayPro checkout in the same tab", async () => {
    const tab = new TabStorage();
    const attempt = { attemptId: "paypro-open", paymentMethod: "paypro", offerId: request.offerId, planId: request.planId, section: 3 };
    tab.setItem("lg-dyn-pay:" + quote, JSON.stringify(attempt));
    const p = paymentPage({ tab });
    const m = p.mount();
    await vi.waitFor(() => expect(m.el.textContent).toContain("awaiting payment confirmation"));
    expect(m.el.querySelector(".lg-dyn-pay-form")).toBeNull();
    expect(p.sdk.Stripe).not.toHaveBeenCalled();
    expect(callsTo(p, "status")).toHaveLength(0);
    tab.setItem("lg-dyn-pay:" + quote, JSON.stringify({ ...attempt, succeeded: true }));
    const next = p.mount();
    await pay(p, next.el);
    await vi.waitFor(() => expect(next.success).toHaveBeenCalledOnce());
  });

  it.each([2999, 3000])("P3 #59 reads the entry hold once and ignores responses at the 3 s deadline (%i)", async delay => {
    vi.useFakeTimers();
    try {
      let reply!: (response: Response) => void;
      const p = paymentPage({ entryStatus: new Promise(resolve => { reply = resolve; }) });
      const m = p.mount();
      await vi.advanceTimersByTimeAsync(0);
      expect(p.sdk.options.payment).toBeDefined();
      const [read] = callsTo(p, "status");
      expect(read?.url.href).toBe(statusUrl);
      expect(read?.method).toBe("GET");
      expect(read?.headers.get("authorization")).toBe("Bearer " + bearer);
      expect(read?.headers.has("x-lg-test")).toBe(false);
      await vi.advanceTimersByTimeAsync(delay);
      expect(read?.signal?.aborted).toBe(delay === 3000);
      reply(Response.json({ success: true, data: { pendingPayproOrder: { orderId: "pending-order" } } }));
      await vi.advanceTimersByTimeAsync(0);
      expect(m.el.querySelector(".lg-dyn-pay-form") === null).toBe(delay < 3000);
      if (delay < 3000) {
        expect(m.el.textContent).toContain("pending-order");
        p.sdk.events.get("expressCheckout:confirm")?.({});
        await vi.advanceTimersByTimeAsync(0);
      }
      expect(callsTo(p, "intent")).toHaveLength(0);
      expect(callsTo(p, "status")).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });

  it("lets the shopper retry a failed provider pack load before starting Stripe.js", async () => {
    const p = paymentPage({ packFailures: 1 });
    const m = p.mount();
    await vi.waitFor(() => expect(m.fail).toHaveBeenCalledWith("technical"));
    expect(p.sdk.Stripe).not.toHaveBeenCalled();
    expect(p.moments).toEqual([{ name: "payment_form_failed", props: { provider: "stripe", reason: "load_failure" } }]);
    button(m.el, retryName).click();
    await pay(p, m.el);
    await vi.waitFor(() => expect(m.success).toHaveBeenCalledTimes(1));
    expect(p.runtime.loadPack.mock.calls).toEqual([[checkoutPackUrl()], [formPackUrl()], [stripePackUrl()], [stripePackUrl()]]);
  });

  it.each([
    ["paypro", "buy"], ["stripe", "one_tap"],
  ] as const)("delegates %s/%s without executing the Stripe card form", async (provider, mode) => {
    const p = paymentPage({ provider, loaded: false });
    const m = p.mount({ ...request, mode });
    await vi.waitFor(() => expect(m.fail).toHaveBeenCalledWith("technical"));
    expect(p.calls.map(call => call.url.pathname)).toEqual(["/lg/dyn/pay/prepare"]);
    expect(p.document.querySelector("script")).toBeNull();
    expect(p.runtime.loadPack.mock.calls).toEqual([[checkoutPackUrl()], [formPackUrl()]]);
  });

  it("publishes the add-on facts once and honors the Checkout caller's moment ownership", async () => {
    // Install a one-tap provider through the public extension point. T12 supplies the charge.
    const pack = buildSync({
      stdin: {
        resolveDir: fileURLToPath(new URL("../src/public/leadgen/dynamic/l10/client/", import.meta.url)),
        contents: `import "./pack"; import { setOneTapMount } from "./common";
          setOneTapMount((_el, _req, cb) => cb.success({
            transactionId: "addon_tx", amount: 3, currency: "usd", provider: "stripe",
            addonId: "lgpi_coach", addonName: "Coaching", contentName: "coaching"
          }));`,
      },
      format: "iife", bundle: true, write: false, target: "es2019",
    }).outputFiles[0]!.text;
    for (const callerOwnsMoment of [true, false]) {
      const p = paymentPage({ pack });
      const m = p.mount({ ...request, mode: "one_tap", ...(callerOwnsMoment ? { emit_moments: false } : {}) });
      await vi.waitFor(() => expect(m.success).toHaveBeenCalledTimes(1));
      const result = m.success.mock.calls[0]![0];
      expect(result).toMatchObject({ transactionId: "addon_tx", addonId: "lgpi_coach", addonName: "Coaching", contentName: "coaching" });
      expect(p.trace).toEqual(callerOwnsMoment ? ["prepare", "success"] : ["prepare", "addon_accepted", "success"]);
      if (!callerOwnsMoment) expect(p.moments[0]!.props).toEqual(expect.objectContaining({
        transaction_id: result.transactionId, addon_id: result.addonId, addon_name: result.addonName,
        amount: result.amount, currency: result.currency, provider: result.provider, content_name: result.contentName,
      }));
      expect(p.readyWrites).not.toHaveBeenCalled();
    }
  });
});

async function pendingBankCheck() {
  const p = paymentPage();
  const m = p.mount();
  p.sdk.state.outcome = "bank";
  await pay(p, m.el);
  await vi.waitFor(() => expect(p.sdk.confirmations).toHaveLength(1));
  const attemptId = String(callsTo(p, "intent")[0]!.body.attempt_id);
  const tokenKey = "lg_dyn_ft_" + attemptId;
  expect(p.sessionStorage.getItem(tokenKey)).toBe(proof);
  const url = new URL(p.sdk.confirmations[0]!.confirmParams.return_url);
  url.searchParams.set("payment_intent", "pi_test");
  url.searchParams.set("payment_intent_client_secret", "pi_test_secret");
  url.searchParams.set("redirect_status", "succeeded");
  const saved = p.sessionStorage.getItem("lg-dyn-pay:" + quote)!;
  expect(saved).toContain(attemptId);
  expect(saved).not.toContain(proof);
  expect(saved).not.toContain("pi_test_secret");
  expect(m.success).not.toHaveBeenCalled();
  expect(callsTo(p, "finalize")).toHaveLength(0);
  return { p, el: m.el, attemptId, tokenKey, href: url.href };
}

function leave(p: ReturnType<typeof paymentPage>, url: string, navigationType: string, userInitiated: boolean) {
  p.window.navigation.dispatchEvent(Object.assign(new Event("navigate"), {
    destination: { url }, navigationType, userInitiated,
  }));
  p.bus.dispatchEvent(new Event("pagehide"));
}

async function leaveForBank() {
  const pending = await pendingBankCheck();
  leave(pending.p, pending.href, "replace", false);
  expect(pending.p.sessionStorage.getItem(pending.tokenKey)).toBe(proof);
  return pending;
}

describe("bank return across two pack loads", () => {
  it("keeps a receipt-only mount off the payment form when no finalize is pending", async () => {
    const page = paymentPage();
    page.mount({ ...request, receiptOnly: true });
    await new Promise(resolve => setImmediate(resolve));
    expect(page.calls).toHaveLength(0);
    expect(page.runtime.loadPack).not.toHaveBeenCalled();
    expect(page.sdk.Stripe).not.toHaveBeenCalled();
  });
  it("retries a legacy local finalize proof after losing the response before the cookie rollout", async () => {
    const local = new TabStorage();
    const token = String(Math.floor(Date.now() / 1000) + 3600) + "." + "A".repeat(43);
    const attempt = { attemptId: "legacy-attempt", section: 3, offerId: request.offerId, planId: request.planId,
      paymentMethod: "card", subscriptionId: finalized.transactionId, identity: "email" };
    const key = "lg-dyn-finalize:" + quote + ":" + attempt.attemptId;
    local.setItem(key, JSON.stringify({ attempt, token }));
    const first = paymentPage({ local, proof: token, identity: "email", finalizeFailures: 1, finalizeError: "FINALIZE_INTERNAL" });
    await vi.waitFor(() => expect(callsTo(first, "finalize")).toHaveLength(1));
    expect(first.moments.some(event => event.name === "purchase")).toBe(false);
    expect(local.getItem(key)).toBeTruthy();
    const reopened = paymentPage({ local, proof: token, identity: "email" });
    await vi.waitFor(() => expect(reopened.moments.some(event => event.name === "purchase")).toBe(true));
    expect(callsTo(reopened, "finalize")[0]!.body.finalize_token).toBe(token);
    expect(callsTo(reopened, "intent")).toHaveLength(0);
    expect(local.getItem(key)).toBeNull();
  });

  it("P3 #55 refreshes an interrupted finalize on boot before any checkout has prepared a form", async () => {
    const token = String(Math.floor(Date.now() / 1000) + 3600) + "." + "A".repeat(43);
    const local = new TabStorage();
    const tab = new TabStorage();
    const attempt = { attemptId: "interrupted", section: 3, offerId: request.offerId, planId: request.planId,
      paymentMethod: "card", subscriptionId: finalized.transactionId, identity: "app_account", emitMoments: false };
    local.setItem("lg-dyn-finalize:" + quote + ":" + attempt.attemptId, JSON.stringify({ attempt, token }));
    tab.setItem("lg-dyn-acct:" + quote, JSON.stringify({ userId: "fixture-member", accessToken: bearer, refreshToken: "fixture-refresh" }));
    const page = paymentPage({ local, tab, proof: token, refreshIssuer: "https://signin.example.test" });
    await vi.waitFor(() => expect(callsTo(page, "finalize")).toHaveLength(2));
    const [first, second] = callsTo(page, "finalize");
    expect(first!.headers.get("authorization")).toBe("Bearer " + bearer);
    expect(second!.headers.get("authorization")).toBe("Bearer recovered-bearer");
    expect(second!.body).toEqual(first!.body);
    expect(page.calls.filter(call => call.url.pathname === "/auth/refresh")).toHaveLength(1);
    expect(callsTo(page, "prepare")).toHaveLength(0);
    expect(page.runtime.loadPack.mock.calls).toEqual([[formPackUrl()]]);
  });

  it.each(["app_account", "email"] as const)("recovers a local %s purchase in a new tab without storing its finalize credential in localStorage", async identity => {
    const token = String(Math.floor(Date.now() / 1000) + 3600) + "." + "A".repeat(43);
    const original = paymentPage({ proof: token, identity });
    const m = original.mount();
    original.sdk.state.outcome = "bank";
    await pay(original, m.el);
    await vi.waitFor(() => expect(original.sdk.confirmations).toHaveLength(1));
    const id = String(callsTo(original, "intent")[0]!.body.attempt_id);
    const key = "lg-dyn-finalize:" + quote + ":" + id;
    const record = original.localStorage.getItem(key);
    expect(record).toContain(finalized.transactionId);
    expect(record).not.toContain(token);
    expect(record).not.toContain("pi_test_secret");
    const next = paymentPage({ local: original.localStorage, proof: token, finalizeCookie: token, identity });
    await vi.waitFor(() => expect(next.moments.filter(e => e.name === "purchase")).toHaveLength(1));
    expect(callsTo(next, "finalize").map(c => c.body)).toEqual([{
      quote_id: quote, attempt_id: id, subscription_id: finalized.transactionId,
    }]);
    expect(callsTo(next, "intent")).toHaveLength(0);
    expect(original.localStorage.getItem(key)).toBeNull();
    const again = paymentPage({ local: original.localStorage, proof: token });
    await new Promise(resolve => setImmediate(resolve));
    expect(callsTo(again, "finalize")).toHaveLength(0);
  });

  it("P3 #50 purges expired and malformed local proofs before any finalize", async () => {
    const local = new TabStorage();
    const prefix = "lg-dyn-finalize:" + quote + ":";
    const attempt = { attemptId: "old", section: 3, offerId: request.offerId, planId: request.planId,
      paymentMethod: "card", subscriptionId: "sub_original" };
    const expiry = Math.floor(Date.now() / 1000);
    const mac = "." + "A".repeat(43);
    const fresh = String(expiry + 3600) + mac;
    local.setItem(prefix + "old", JSON.stringify({ attempt, token: String(expiry) + mac }));
    local.setItem(prefix + "broken", "{");
    local.setItem(prefix + "wrong", JSON.stringify({ attempt, token: fresh }));
    local.setItem(prefix + "bad-shape", JSON.stringify({ attempt: { ...attempt, attemptId: "bad-shape", subscriptionId: 41 }, token: fresh }));
    local.setItem(prefix + "expired", JSON.stringify({ attempt: { ...attempt, attemptId: "expired" }, expiresAt: Date.now() - 1 }));
    local.setItem(prefix + "long-lived", JSON.stringify({ attempt: { ...attempt, attemptId: "long-lived" }, expiresAt: Date.now() + 2 * 86_400_000 }));
    const otherQuoteKey = "lg-dyn-finalize:another:old";
    local.setItem(otherQuoteKey, "another quote");
    const page = paymentPage({ local });
    await new Promise(resolve => setImmediate(resolve));
    expect([...local.values.keys()]).toEqual([otherQuoteKey]);
    expect(callsTo(page, "finalize")).toHaveLength(0);
  });

  it("recoverably stops before confirmation if tab storage cannot retain the proof", async () => {
    const tab = new TabStorage();
    const save = vi.spyOn(tab, "setItem").mockImplementation(() => { throw new Error("Storage full"); });
    const page = paymentPage({ tab });
    const m = page.mount({ ...request, texts: { session_unavailable: "Reintente guardar el pago" } });
    await pay(page, m.el);
    await vi.waitFor(() => expect(m.fail).toHaveBeenCalledWith("technical"));
    expect(m.el.querySelector('[role="alert"]')?.textContent).toBe("Reintente guardar el pago");
    expect(page.sdk.confirmations).toHaveLength(0);
    save.mockRestore();
    button(m.el, retryName).click();
    await vi.waitFor(() => expect(m.success).toHaveBeenCalledOnce());
    expect(callsTo(page, "intent")).toHaveLength(1);
  });

  it("reconciles a lost Stripe confirmation response before publishing any outcome", async () => {
    const p = paymentPage();
    const m = p.mount();
    p.sdk.state.outcome = "lost";
    await pay(p, m.el);
    await vi.waitFor(() => expect(m.success).toHaveBeenCalledOnce());
    expect(m.fail).not.toHaveBeenCalled();
    expect(p.sdk.confirmations).toHaveLength(1);
    expect(p.moments.map(m => m.name)).toEqual(["payment_info_added", "purchase"]);
  });

  it.each([true, false])("checks the bank's decline hint against the actual purchase (declined = %s)", async declined => {
    const secret = "pi_test_secret_fixture";
    const p = paymentPage({ paymentSecret: secret });
    const m = p.mount();
    p.sdk.state.outcome = "bank";
    await pay(p, m.el);
    await vi.waitFor(() => expect(p.sdk.confirmations).toHaveLength(1));
    const url = new URL(p.sdk.confirmations[0]!.confirmParams.return_url);
    url.searchParams.set("redirect_status", "failed");
    url.searchParams.set("payment_intent", "pi_test");
    url.searchParams.set("payment_intent_client_secret", secret);
    const restored = paymentPage({ tab: p.sessionStorage, href: url.href, finalizeFailures: declined ? 1 : 0 });
    const resume = restored.mount({ ...request, texts: { bank_declined: "El banco rechaz\u00f3 el pago" } });
    if (declined) {
      await vi.waitFor(() => expect(resume.fail).toHaveBeenCalledWith("declined"));
      expect(restored.sdk.retrievePaymentIntent).toHaveBeenCalledExactlyOnceWith(secret);
      expect(resume.el.querySelector('[role="alert"]')?.textContent).toBe("El banco rechaz\u00f3 el pago");
      expect(button(resume.el, retryName)).toBeDefined();
      expect(resume.success).not.toHaveBeenCalled();
    } else {
      await vi.waitFor(() => expect(resume.success).toHaveBeenCalledOnce());
      expect(resume.fail).not.toHaveBeenCalled();
      expect(restored.moments.map(m => m.name)).toEqual(["purchase"]);
      expect(restored.sdk.retrievePaymentIntent).not.toHaveBeenCalled();
    }
    expect(callsTo(restored, "intent")).toHaveLength(0);
    expect(JSON.stringify([...restored.sessionStorage.values])).not.toContain(secret);
  });

  it("recovers a bank return without Navigation API or pagehide", async () => {
    const original = paymentPage();
    Reflect.deleteProperty(original.window, "navigation");
    const m = original.mount();
    original.sdk.state.outcome = "bank";
    await pay(original, m.el);
    await vi.waitFor(() => expect(original.sdk.confirmations).toHaveLength(1));
    const returned = paymentPage({ href: original.sdk.confirmations[0]!.confirmParams.return_url, tab: original.sessionStorage });
    const resumed = returned.mount();
    await vi.waitFor(() => expect(resumed.success).toHaveBeenCalledOnce());
    expect(callsTo(returned, "intent")).toHaveLength(0);
    expect(callsTo(returned, "finalize")).toHaveLength(1);
  });

  it.each(["finalize", "status"])("recovers a plain reload during %s, finalizes on load, and delivers one purchase", async interrupted => {
    let finishOriginal!: () => void;
    const gate = new Promise<void>(resolve => { finishOriginal = resolve; });
    const original = paymentPage(interrupted === "finalize" ? { finalizeGate: gate } : { statusGate: gate });
    const originalMount = original.mount();
    await pay(original, originalMount.el);
    await vi.waitFor(() => expect(callsTo(original, interrupted).filter(call =>
      interrupted !== "status" || call.url.searchParams.has("orderId"))).toHaveLength(1));
    const attemptId = callsTo(original, "intent")[0]!.body.attempt_id;
    const key = "lg_dyn_ft_" + attemptId;
    const tab = original.sessionStorage;
    expect(tab.getItem(key)).toBe(proof);
    const returned = paymentPage({ tab });
    await vi.waitFor(() => expect(callsTo(returned, "finalize")).toHaveLength(1));
    const resumed = returned.mount();
    await vi.waitFor(() => expect(returned.moments.filter(m => m.name === "purchase")).toHaveLength(1));
    expect(callsTo(returned, "finalize").map(call => call.body)).toEqual([{
      quote_id: quote, attempt_id: attemptId, subscription_id: finalized.transactionId, finalize_token: proof,
    }]);
    expect(callsTo(returned, "intent")).toHaveLength(0);
    expect(resumed.fail).not.toHaveBeenCalled();
    expect(tab.getItem(key)).toBeNull();
    finishOriginal();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(original.moments.filter(m => m.name === "purchase")).toHaveLength(0);
    const next = paymentPage({ tab });
    next.mount();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(callsTo(next, "finalize")).toHaveLength(0);
    expect(next.moments).toHaveLength(0);
  });

  it("recovers both original attempts if a second checkout replaced the quote marker before a reload", async () => {
    const page = paymentPage({ distinctSubscriptions: true, finalizeGate: new Promise(() => {}) });
    for (const planId of ["first", "second"]) {
      const m = page.mount({ ...request, planId });
      await vi.waitFor(() => expect(button(m.el, payName)).toBeDefined());
      await pay(page, m.el);
      await vi.waitFor(() => expect(callsTo(page, "finalize").some(c => c.body.subscription_id === "sub_" + planId)).toBe(true));
      m.el.remove();
    }
    const reloaded = paymentPage({ distinctSubscriptions: true, tab: page.sessionStorage });
    await vi.waitFor(() => expect(reloaded.moments.filter(m => m.name === "purchase")
      .map(m => m.props.transaction_id).sort()).toEqual(["sub_first", "sub_second"]));
    expect(callsTo(reloaded, "finalize").map(c => c.body.subscription_id).sort()).toEqual(["sub_first", "sub_second"]);
    expect(callsTo(reloaded, "intent")).toHaveLength(0);
    const again = paymentPage({ tab: page.sessionStorage });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(callsTo(again, "finalize")).toHaveLength(0);
  });

  it("delivers a plain reload to L9 once without another mount or a competing purchase moment", async () => {
    const original = paymentPage({ finalizeGate: new Promise(() => {}) });
    const m = original.mount({ ...request, emit_moments: false, checkoutSource: "lga_walk" });
    await pay(original, m.el);
    await vi.waitFor(() => expect(callsTo(original, "finalize")).toHaveLength(1));
    const returned = vi.fn();
    const tab = original.sessionStorage;
    const page = paymentPage({ tab, returned });
    await vi.waitFor(() => expect(returned).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      transactionId: finalized.transactionId, mode: "buy", offerId: request.offerId, planId: request.planId, quote, sectionIndex: 3, checkoutSource: "lga_walk",
    })));
    expect(callsTo(page, "finalize")).toHaveLength(1);
    expect(callsTo(page, "intent")).toHaveLength(0);
    expect(page.moments.filter(m => m.name === "purchase")).toHaveLength(0);
    const replay = paymentPage({ tab, returned });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(callsTo(replay, "finalize")).toHaveLength(0);
    expect(returned).toHaveBeenCalledTimes(1);
  });

  it("only offers to check the original receipt after the bounded activation retries", async () => {
    vi.useFakeTimers();
    try {
      const p = paymentPage({ finalizeFailures: 3 });
      const m = p.mount({ ...request, texts: { finalize_pending: "En espera", retry: "Consultar" } });
      await pay(p, m.el);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(m.el.querySelector('[role="alert"]')!.textContent).toBe("En espera");
      expect(m.fail).not.toHaveBeenCalled();
      expect(callsTo(p, "finalize")).toHaveLength(3);
      button(m.el, /^Consultar$/).click();
      await vi.advanceTimersByTimeAsync(0);
      expect(m.success).toHaveBeenCalledOnce();
      expect(callsTo(p, "finalize")).toHaveLength(4);
      expect(new Set(callsTo(p, "finalize").map(c => JSON.stringify(c.body))).size).toBe(1);
      expect(p.sdk.confirmations).toHaveLength(1);
      expect(p.moments.map(m => m.name)).toEqual(["payment_info_added", "payment_retried", "purchase"]);
    } finally { vi.useRealTimers(); }
  });

  it("waits and retries an activating subscription with the same proof and no failure moment", async () => {
    vi.useFakeTimers();
    try {
      const p = paymentPage({ finalizeFailures: 1 });
      const m = p.mount();
      await pay(p, m.el);
      await vi.advanceTimersByTimeAsync(0);
      expect(callsTo(p, "finalize")).toHaveLength(1);
      expect(m.fail).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(m.success).toHaveBeenCalledOnce();
      expect(callsTo(p, "finalize")[1]!.body).toEqual(callsTo(p, "finalize")[0]!.body);
      expect(p.sdk.confirmations).toHaveLength(1);
      expect(p.moments.map(m => m.name)).toEqual(["payment_info_added", "purchase"]);
    } finally { vi.useRealTimers(); }
  });

  it("saves the submitting card's bank proof when Stripe navigates after detachment", async () => {
    const { p, el, tokenKey, href } = await pendingBankCheck();
    el.remove();
    leave(p, href, "replace", false);
    expect(p.sessionStorage.getItem(tokenKey)).toBe(proof);
  });

  it("preserves the attempt proof if the page closes during confirmation", async () => {
    const { p, tokenKey } = await pendingBankCheck();
    p.bus.dispatchEvent(new Event("pagehide"));
    expect(p.sessionStorage.getItem(tokenKey)).toBe(proof);
  });

  it.each([
    [checkoutUrl, "reload", false], ["https://quote.example/elsewhere", "push", true],
  ] as const)("retains the attempt proof on an ordinary %s navigation", async (href, type, userInitiated) => {
    const { p, tokenKey } = await pendingBankCheck();
    leave(p, href, type, userInitiated);
    expect(p.sessionStorage.getItem(tokenKey)).toBe(proof);
  });

  it("restores the saved section, waits for the matching offer and finalizes once across both documents", async () => {
    const { p: original, attemptId, tokenKey, href } = await leaveForBank();
    const returned = paymentPage({ href, tab: original.sessionStorage });
    expect(returned.urlAtEngineBoot).toBe(checkoutUrl);
    expect(returned.engine.goTo).toHaveBeenCalledExactlyOnceWith(3);
    expect(returned.calls).toHaveLength(0);
    const other = returned.mount({ ...request, planId: "lgpi_other" });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(callsTo(returned, "finalize")).toHaveLength(0);
    other.el.remove();
    const m = returned.mount({ ...request, ticket: "expired-while-at-bank" });
    await vi.waitFor(() => expect(m.success).toHaveBeenCalledTimes(1));
    expect(callsTo(original, "intent")).toHaveLength(1);
    expect(callsTo(returned, "intent")).toHaveLength(0);
    expect(callsTo(returned, "prepare").map(call => call.body)).toEqual([{
      quote_id: quote, offer_id: request.offerId, product_id: request.planId,
    }]);
    expect(returned.sdk.confirmations).toHaveLength(0);
    expect(callsTo(returned, "finalize").map(call => call.body)).toEqual([{
      quote_id: quote, attempt_id: attemptId, subscription_id: finalized.transactionId, finalize_token: proof,
    }]);
    expect(returned.trace.slice(-2)).toEqual(["purchase", "success"]);
    expect(returned.sessionStorage.getItem(tokenKey)).toBeNull();
    expect(returned.location.href).toBe(checkoutUrl);
    expect(returned.readyWrites).not.toHaveBeenCalled();
    m.el.remove();
    returned.mount();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(callsTo(returned, "finalize")).toHaveLength(1);
    expect(other.success).not.toHaveBeenCalled();
  });

  it("reports an in-flight bank finalize to its caller when another matching checkout mounts", async () => {
    const { p: original, tokenKey, href } = await pendingBankCheck();
    leave(original, "https://hooks.stripe.com/three_d_secure_2/hosted", "push", false);
    expect(original.sessionStorage.getItem(tokenKey)).toBe(proof);
    let finish!: () => void;
    const finalizeGate = new Promise<void>(resolve => { finish = resolve; });
    const p = paymentPage({ href, tab: original.sessionStorage, finalizeGate });
    const old = p.mount();
    await vi.waitFor(() => expect(callsTo(p, "finalize")).toHaveLength(1));
    old.el.remove();
    const latest = p.mount({ ...request, emit_moments: false });
    finish();
    await vi.waitFor(() => expect(old.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      transactionId: finalized.transactionId,
    })));
    expect(latest.success).not.toHaveBeenCalled();
    expect(callsTo(p, "finalize")).toHaveLength(1);
    expect(p.moments.map(m => m.name)).toEqual(["purchase"]);
    expect(p.sessionStorage.getItem(tokenKey)).toBeNull();
  });

  it.each([false, true])("delivers a bank finalize that settled between matching mounts (retry needed = %s)", async retry => {
    const { p: original, tokenKey, href } = await leaveForBank();
    let finish!: () => void;
    const finalizeGate = new Promise<void>(resolve => { finish = resolve; });
    const p = paymentPage({ href, tab: original.sessionStorage, finalizeGate, finalizeFailures: retry ? 1 : 0, finalizeError: "FINALIZE_INTERNAL" });
    const old = p.mount({ ...request, emit_moments: false });
    await vi.waitFor(() => expect(callsTo(p, "finalize")).toHaveLength(1));
    old.el.remove();
    finish();
    if (retry) {
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(old.fail).not.toHaveBeenCalled();
      expect(old.success).not.toHaveBeenCalled();
    } else {
      await vi.waitFor(() => expect(old.success).toHaveBeenCalledTimes(1));
      expect(old.fail).not.toHaveBeenCalled();
    }
    expect(p.sessionStorage.getItem(tokenKey)).toBe(retry ? proof : null);
    const fresh = p.mount({ ...request, emit_moments: false });
    if (retry) {
      await vi.waitFor(() => expect(button(fresh.el, retryName)).toBeDefined());
      button(fresh.el, retryName).click();
      await vi.waitFor(() => expect(fresh.success).toHaveBeenCalledTimes(1));
    } else {
      await vi.waitFor(() => expect(button(fresh.el, payName)).toBeDefined());
      expect(fresh.success).not.toHaveBeenCalled();
    }
    expect(callsTo(p, "finalize")).toHaveLength(retry ? 2 : 1);
    expect(callsTo(p, "intent")).toHaveLength(0);
    expect(p.moments.some(m => m.name === "purchase")).toBe(false);
  });

  it("refuses to finalize using only saved ids when the same-tab proof is missing", async () => {
    const { p: original, tokenKey, href } = await leaveForBank();
    original.sessionStorage.removeItem(tokenKey);
    const returned = paymentPage({ href, tab: original.sessionStorage });
    const m = returned.mount();
    await vi.waitFor(() => expect(m.fail).toHaveBeenCalledWith("technical"));
    expect(m.success).not.toHaveBeenCalled();
    expect(callsTo(returned, "finalize")).toHaveLength(0);
    expect(callsTo(returned, "intent")).toHaveLength(0);
    expect(returned.location.href).toBe(checkoutUrl);
    m.el.remove();
    const other = returned.mount({ ...request, planId: "lgpi_other" });
    await vi.waitFor(() => expect(returned.sdk.options.payment).toBeDefined());
    expect(button(other.el, payName).disabled).toBe(false);
  });

  it("retains the return proof after a failed finalize and retries from a replacement checkout", async () => {
    const { p: original, tokenKey, href } = await leaveForBank();
    const returned = paymentPage({ href, tab: original.sessionStorage, finalizeFailures: 1, finalizeError: "FINALIZE_INTERNAL" });
    const old = returned.mount();
    await vi.waitFor(() => expect(button(old.el, retryName)).toBeDefined());
    expect(old.fail).not.toHaveBeenCalled();
    expect(returned.sessionStorage.getItem(tokenKey)).toBe(proof);
    old.el.remove();
    const fresh = returned.mount();
    await vi.waitFor(() => expect(button(fresh.el, retryName)).toBeDefined());
    button(fresh.el, retryName).click();
    await vi.waitFor(() => expect(fresh.success).toHaveBeenCalledTimes(1));
    expect(old.success).not.toHaveBeenCalled();
    expect(callsTo(returned, "intent")).toHaveLength(0);
    expect(callsTo(returned, "finalize").map(call => call.body.finalize_token)).toEqual([proof, proof]);
  });
});

describe("G5 PayPal and the payment method choice (walk-fit)", () => {
  const visible = (node: MiniNode | null | undefined) => {
    for (let at = node; at; at = at.parentNode) if (at.hidden || at.style.display === "none") return false;
    return !!node;
  };
  const methodRows = (el: MiniNode) => el.querySelectorAll(".lg-dyn-pay-method");
  const pick = (el: MiniNode, label: string) => {
    const row = methodRows(el).find(node => node.textContent.trim() === label)!;
    const input = row.querySelector("input")!;
    for (const other of el.querySelectorAll("input")) other.checked = false;
    input.checked = true;
    input.fire("change");
  };

  it("leaves PayPal and the choice off by default: no PayPal option, no method rows", async () => {
    const p = paymentPage();
    const m = p.mount();
    await vi.waitFor(() => expect(p.sdk.options.payment).toBeDefined());
    expect(p.sdk.groups[1]).toMatchObject({ paymentMethodTypes: ["card", "link"] });
    expect(p.sdk.options.expressCheckout).toEqual({
      buttonType: { applePay: "buy", googlePay: "buy" },
      paymentMethods: { applePay: "auto", googlePay: "never", amazonPay: "never", klarna: "never", paypal: "never", link: "never" },
    });
    expect(methodRows(m.el)).toHaveLength(0);
  });

  it("offers PayPal Buy Now when the offer ticks PayPal and pays through the same intent after the PayPal return", async () => {
    const original = paymentPage({ wallets: { apple_pay: false, google_pay: false, paypal: true } });
    const m = original.mount();
    await vi.waitFor(() => expect(original.sdk.options.expressCheckout).toBeDefined());
    expect(original.sdk.groups[1]).toMatchObject({ paymentMethodTypes: ["card", "link", "paypal"] });
    expect(original.sdk.options.expressCheckout).toMatchObject({
      buttonType: { paypal: "buynow" }, paymentMethods: { applePay: "never", googlePay: "never", paypal: "auto" },
    });
    await vi.waitFor(() => expect(m.el.querySelector(".lg-dyn-pay-express")!.hidden).toBe(false));
    // PayPal approval leaves the page like a bank check and returns to the same address.
    original.sdk.state.outcome = "bank";
    original.sdk.events.get("expressCheckout:confirm")!({ expressPaymentType: "paypal" });
    await vi.waitFor(() => expect(original.sdk.confirmations).toHaveLength(1));
    expect(original.trace).toContain("submit expressCheckout");
    const returnUrl = new URL(original.sdk.confirmations[0]!.confirmParams.return_url);
    expect(returnUrl.searchParams.get("lg_pay_return")).toBe("1");
    const returned = paymentPage({ href: returnUrl.href, tab: original.sessionStorage, wallets: { apple_pay: false, google_pay: false, paypal: true } });
    const resumed = returned.mount();
    await vi.waitFor(() => expect(resumed.success).toHaveBeenCalledOnce());
    expect(callsTo(returned, "intent")).toHaveLength(0);
    expect(callsTo(returned, "finalize")).toHaveLength(1);
    expect(resumed.success.mock.calls[0]![0].paymentMethod).toBe("digital_wallet");
  });

  it("falls back to the card with the usual hint when the Stripe account cannot show PayPal", async () => {
    const p = paymentPage({ wallets: { apple_pay: false, google_pay: false, paypal: true } });
    const m = p.mount();
    await vi.waitFor(() => expect(p.sdk.events.has("expressCheckout:ready")).toBe(true));
    p.sdk.events.get("expressCheckout:ready")!({ availablePaymentMethods: { paypal: false } });
    expect(m.el.querySelector(".lg-dyn-pay-express")!.hidden).toBe(true);
    expect(m.el.textContent).toContain("Wallet unavailable. You can pay by card.");
  });

  // Review-4 M2, client side: a Stripe account with PayPal off must never hide the card form.
  it.each(["loaderror", "throw"] as const)(
    "rebuilds the wallet once without PayPal when Stripe refuses it (%s), keeps the card, and confirms with the rebuilt wallet",
    async refusal => {
      const p = paymentPage({ wallets: { apple_pay: true, google_pay: false, paypal: true } });
      p.sdk.state.paypalOff = refusal;
      const m = p.mount();
      await vi.waitFor(() => expect(visible(m.el.querySelector(".lg-dyn-pay-express"))).toBe(true));
      expect(p.sdk.groups.map(group => group.paymentMethodTypes)).toEqual([["card"], ["card", "link", "paypal"], ["card", "link"]]);
      expect(p.sdk.options.expressCheckout).toEqual({
        buttonType: { applePay: "buy", googlePay: "buy" },
        paymentMethods: { applePay: "auto", googlePay: "never", amazonPay: "never", klarna: "never", paypal: "never", link: "never" },
      });
      expect(visible(m.el.querySelector(".lg-dyn-pay-card"))).toBe(true);
      expect(visible(button(m.el, payName))).toBe(true);
      expect(m.el.textContent).not.toContain("Secure payment could not load.");
      expect(p.moments.map(moment => moment.name)).not.toContain("payment_form_failed");
      p.sdk.events.get("expressCheckout:confirm")!({ expressPaymentType: "apple_pay" });
      await vi.waitFor(() => expect(m.success).toHaveBeenCalledOnce());
      expect(p.sdk.methodGroups).toEqual([["card", "link"]]);
      expect(p.sdk.confirmations).toHaveLength(1);
      expect(m.success.mock.calls[0]![0].paymentMethod).toBe("digital_wallet");
    });

  it("shows today's load failure only when the wallet without PayPal also fails to load", async () => {
    const p = paymentPage({ wallets: { apple_pay: true, google_pay: false, paypal: true } });
    p.sdk.state.paypalOff = "always";
    const m = p.mount();
    await vi.waitFor(() => expect(m.el.textContent).toContain("Secure payment could not load."));
    expect(p.sdk.groups.map(group => group.paymentMethodTypes)).toEqual([["card"], ["card", "link", "paypal"], ["card", "link"]]);
    expect(visible(m.el.querySelector(".lg-dyn-pay-express"))).toBe(false);
  });

  it("shows the wallet and the card as a choice with the wallet pre-selected, and swaps them when the card is picked", async () => {
    const p = paymentPage({ wallets: { apple_pay: false, google_pay: false, paypal: true, layout: "choice" } });
    const m = p.mount();
    await vi.waitFor(() => expect(visible(m.el.querySelector(".lg-dyn-pay-express"))).toBe(true));
    const rows = methodRows(m.el);
    expect(rows.map(row => row.textContent.trim())).toEqual(["One-click payment", "Credit card"]);
    expect(rows.map(row => row.querySelector("input")!.checked)).toEqual([true, false]);
    for (const row of rows) {
      expect(row.style.cssText).toContain("var(--lg-role-border,var(--lg-dyn-role-border))");
      expect(row.style.cssText).not.toMatch(/#[0-9a-f]{3}|rgb\(/i);
    }
    const form = m.el.querySelector(".lg-dyn-pay-form")!;
    expect(form.childNodes.slice(0, 4).map(node => node.className)).toEqual([
      "lg-dyn-pay-method", "lg-dyn-pay-express", "lg-dyn-pay-method", "lg-dyn-pay-card"]);
    expect(visible(m.el.querySelector(".lg-dyn-pay-card"))).toBe(false);
    expect(visible(button(m.el, payName))).toBe(false);
    pick(m.el, "Credit card");
    expect(visible(m.el.querySelector(".lg-dyn-pay-express"))).toBe(false);
    expect(visible(m.el.querySelector(".lg-dyn-pay-card"))).toBe(true);
    button(m.el, payName).click();
    await vi.waitFor(() => expect(m.success).toHaveBeenCalledOnce());
    expect(m.success.mock.calls[0]![0].paymentMethod).toBe("card");
  });

  it("hides the choice and shows the card exactly as before when no wallet is available", async () => {
    const p = paymentPage({ wallets: { apple_pay: true, google_pay: false, layout: "choice" } });
    const m = p.mount();
    await vi.waitFor(() => expect(methodRows(m.el)).toHaveLength(2));
    await vi.waitFor(() => expect(visible(m.el.querySelector(".lg-dyn-pay-express"))).toBe(true));
    p.sdk.events.get("expressCheckout:ready")!({ availablePaymentMethods: {} });
    expect(methodRows(m.el).every(row => row.hidden)).toBe(true);
    expect(visible(m.el.querySelector(".lg-dyn-pay-card"))).toBe(true);
    expect(visible(button(m.el, payName))).toBe(true);
  });

  it("uses the operator's wording for the two choices", async () => {
    const p = paymentPage({ wallets: { apple_pay: true, google_pay: false, layout: "choice" } });
    const m = p.mount({ ...request, texts: { choice_wallet: "PayPal", choice_card: "Debit or credit card" } });
    await vi.waitFor(() => expect(methodRows(m.el)).toHaveLength(2));
    expect(methodRows(m.el).map(row => row.textContent.trim())).toEqual(["PayPal", "Debit or credit card"]);
  });
});
