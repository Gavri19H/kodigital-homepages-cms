import { randomUUID } from "node:crypto";
import { createContext, runInContext } from "node:vm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { returnHandler } from "../src/public/leadgen/dynamic/l10/server/paypro";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { DYN_READY_GLOBAL, GLOBAL_ACCOUNT, GLOBAL_TEST_TOKEN } from "../src/public/leadgen/dynamic/shared/actions";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const quote = "lgq_checkout";
const quoteUrl = "https://quote.example/start?utm_source=keep&q=A%2BB&lg_pp_stale=remove#checkout";
const appBase = "https://account.example/app";
const issuer = "https://signin.example/api";
const accountStatus = appBase + "/stripe/subscription/status";
const providerUrl = "https://store.payproglobal.com/checkout";
const section = 4;
const req = {
  quote, mode: "buy" as const, offerId: "lgpo_paypro", planId: "lgpi_membership",
  priceListId: "lgpr_exit", ticket: "signed-original-offer-selection", amountCents: 1450, currency: "USD",
};
const addonReq = { ...req, mode: "one_tap" as const, planId: "lgpi_addon" };
const selection = {
  quote_id: quote, offer_id: req.offerId, product_id: req.planId, price_list_id: req.priceListId, ticket: req.ticket,
};
const fallback = { offerId: "lgpo_card", productId: "lgpi_card_membership" };
const appPlanId = "app-monthly";
const order = "91356";
const primary = { provider: "payproglobal", planId: appPlanId, providerOrderId: order, status: "active" };
const inactive = { success: true, data: { hasPrimarySubscription: false, primarySubscription: null } };
const paid = (row: Fields = primary) => ({ success: true, data: { hasPrimarySubscription: true, primarySubscription: row } });

type Fields = Record<string, unknown>;
type MountRequest = Omit<typeof req, "priceListId" | "mode"> & { mode: "buy" | "one_tap"; priceListId?: string; texts?: Record<string, string>; emit_moments?: boolean };
type Callbacks = { success(result: Fields): void; fail(reason: string): void };
type PaymentHost = { mount(el: MiniNode, request: MountRequest, callbacks: Callbacks): void };

class TabStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

class BrowserNode extends MiniNode {
  readonly contentWindow = { get location(): never { throw new Error("Cross-origin checkout"); } };
  onload?: () => void;
  onerror?: () => void;
  constructor(tag: string, private resources: string[]) { super(tag); }
  get isConnected() {
    let node: MiniNode | null = this;
    while (node?.parentNode) node = node.parentNode;
    return node?.nodeType === 9;
  }
  override setAttribute(name: string, value: string) {
    super.setAttribute(name, value);
    if (name === "src" || name === "href") this.resources.push(value);
  }
  get src() { return this.getAttribute("src") ?? ""; }
  set src(value: string) { this.setAttribute("src", value); }
  set href(value: string) { this.setAttribute("href", value); }
  set allow(value: string) { this.setAttribute("allow", value); }
  set title(value: string) { this.setAttribute("title", value); }
  append(...nodes: MiniNode[]) { for (const node of nodes) this.appendChild(node); }
  override replaceChildren(...nodes: MiniNode[]) { this.textContent = ""; this.append(...nodes); }
  override remove() { this.parentNode?.removeChild(this); }
  dispatchFrame(type: "load" | "error") {
    this.fire(type);
    this[type === "load" ? "onload" : "onerror"]?.();
  }
}

type Parent = { location: { origin: string }; postMessage(message: unknown, targetOrigin: string): void };
interface Options {
  href?: string;
  tab?: TabStorage;
  parent?: Parent;
  delivery?: "iframe" | "redirect";
  payproAmount?: number;
  currency?: string;
  mintError?: { status: number; code: string; reason?: string; orderId?: string };
  fallback?: boolean;
  card?: "paid" | "declined" | "bank";
  saleExpired?: boolean;
  cardConfirmGate?: Promise<void>;
  cardIntentGate?: Promise<Response>;
  addonRoute?: "special" | "feature_unlock";
  addonVariant?: string;
  addonEvidence?: { priorOrders: string[]; entitlementOnlyMs: number };
  mintGate?: Promise<void>;
  token?: string;
  refresh?: () => Response;
  mintReplies?: Array<() => Response>;
  completed?: (signal: AbortSignal) => Promise<Response>;
  onPurchaseReturned?: (result: Fields) => void;
}

// Run the shipped host and provider packs. Only the browser, account API and payment providers are simulated.
function openPage(opts: Options = {}) {
  const resources: string[] = [];
  const document = miniDocument("<html><head></head><body></body></html>");
  document.createElement = tag => new BrowserNode(tag, resources);
  const body = document.body!;
  Object.assign(body, { replaceChildren(...nodes: MiniNode[]) {
    body.textContent = "";
    for (const node of nodes) body.appendChild(node);
  } });
  const cookies: string[] = [];
  Object.defineProperty(document, "cookie", {
    get: () => "", set: (value: string) => { if (Buffer.byteLength(value) <= 4096) cookies.push(value); },
  });
  const location = Object.assign(new URL(opts.href ?? quoteUrl), { assign: vi.fn((_href: string) => {}) });
  const history = { state: { checkout: true }, replaceState: vi.fn((_state: unknown, _title: string, url: string) => {
    location.href = new URL(url, location).href;
  }) };
  const tab = opts.tab ?? new TabStorage();
  if (opts.token) tab.setItem("lg-dyn-acct:" + quote, JSON.stringify({
    accessToken: opts.token, refreshToken: "fixture-refresh", userId: "member", email: "member@example.test",
  }));
  const calls: Array<{ url: URL; method: string; body: Fields; raw: BodyInit | null | undefined; headers: Headers; signal?: AbortSignal | null }> = [];
  const trace: string[] = [];
  const moments: Array<{ name: string; props: Fields }> = [];
  const backend: { status: unknown; failNextPrepare?: boolean } = { status: inactive };
  const payPath = "/lg/dyn/pay/";
  const packUrl = (name: string) => LG_DYN_PACKS[name] && "/lg/runtime/dyn/" + LG_DYN_PACKS[name]!.file;
  const fetch = async (input: URL | string, init?: RequestInit) => {
    const url = new URL(input, location);
    const body: Fields = init?.body ? JSON.parse(String(init.body)) : {};
    calls.push({ url, body, raw: init?.body, signal: init?.signal, method: init?.method ?? "GET", headers: new Headers(init?.headers) });
    if (url.href === issuer + "/auth/refresh") return opts.refresh?.() ?? Response.json({
      success: true, data: { accessToken: "renewed", refreshToken: "rotated" },
    });
    if (url.origin + url.pathname === accountStatus) {
      trace.push("status");
      const result = await backend.status;
      return result instanceof Response ? result : Response.json(result);
    }
    if (url.origin !== location.origin) throw new Error("Unexpected fetch to " + url.origin);
    const route = url.pathname.slice(payPath.length);
    trace.push(route);
    switch (route) {
      case "prepare": {
        const headers = { "X-Lg-Checkout-Pack": packUrl("l10-checkout") ?? "", "X-Lg-Form-Pack": packUrl("l10-form") ?? "" };
        if (backend.failNextPrepare) {
          backend.failNextPrepare = false;
          return Response.json({ error: { code: "SETTINGS_UNAVAILABLE" } }, { status: 503, headers });
        }
        if (opts.saleExpired && (body.ticket === req.ticket || body.price_list_id === req.priceListId)) {
          return Response.json({ error: { code: "OFFER_TICKET_INVALID" } }, { status: 403, headers });
        }
        const card = body.use_fallback === true ||
          (body.offer_id === fallback.offerId && body.product_id === fallback.productId && !body.ticket);
        return Response.json({
          mode: "test", identity: "app_account", productKind: "subscription", appPlanId,
          productName: "Walking club", planType: "4_week", currency: opts.currency ?? "usd", appApiBase: appBase,
          amountCents: card ? 1900 : opts.payproAmount ?? 1450, wallets: { apple_pay: false, google_pay: false },
          predictedValueVar: "calc:ltv",
          ...(body.mode === "one_tap" && { addonPackUrl: packUrl(card ? "l10-addons" : "l10-paypro-addons") }),
          ...(body.product_id === addonReq.planId && { productKind: "addon", planType: "addon", appPlanId: "app-addon",
            addonRoute: opts.addonRoute ?? "special", productName: opts.addonRoute === "feature_unlock" ? "Reset program" : "Coaching" }),
          ...(card ? { provider: "stripe", stripePackUrl: packUrl("l10-stripe"), publishableKey: "pk_test_card" }
            : { provider: "paypro", paypro: { delivery: opts.delivery ?? "iframe" },
              payproPackUrl: packUrl("l10-paypro"), fallback: opts.fallback ? fallback : undefined }),
        }, { headers });
      }
      case "paypro/mint": {
        const next = opts.mintReplies?.shift();
        if (next) return next();
        if (opts.mintGate) await opts.mintGate;
        if (opts.mintError) return Response.json({ error: { ...opts.mintError, message: "Checkout remains unavailable." } },
          { status: opts.mintError.status });
        const checkout = new URL(providerUrl);
        checkout.searchParams.set("x-attemptId", String(body.attempt_id));
        if (body.kind === "upsell") {
          checkout.searchParams.set("x-kind", "upsell");
          if (opts.addonVariant) checkout.searchParams.set("x-variant", opts.addonVariant);
        }
        return Response.json({ checkoutUrl: checkout.href, testMode: true, addonEvidence: opts.addonEvidence,
          attemptId: body.attempt_id, delivery: opts.delivery ?? "iframe" });
      }
      case "paypro/completed": return opts.completed?.(init!.signal!) ?? new Response(null, { status: 204 });
      case "paypro/technical-failure": return Response.json({ accepted: true }, { status: 202 });
      case "stripe/intent": return opts.cardIntentGate ?? Response.json({ attemptId: body.attempt_id, subscriptionId: "sub_card_fallback",
        clientSecret: "pi_card_secret_fixture", type: "payment", finalize_token: "fixture-proof", amountCents: 1900, currency: "usd" });
      case "stripe/finalize": return Response.json({ transactionId: "sub_card_fallback", planId: appPlanId, planType: "4_week",
        amountCents: 1900, currency: "usd", firstAcquisition: "unknown" });
      default: throw new Error("Unexpected local route " + route);
    }
  };
  const paySection = body.appendChild(new BrowserNode("section", resources));
  paySection.setAttribute("data-lg-section", "");
  paySection.setAttribute("data-lg-index", String(section));
  const engine = {
    current: () => section, config: { quote_id: quote, funnel_variant_id: "variant_A", sections: [], dyn: { quote: { connectors: { app: { base_url: issuer } } } } }, answers: () => ({}),
    goTo: vi.fn((_index: number) => {}), sectionEl: (index: number) => index === section ? paySection : null,
  };
  const boots: Array<(engineApi: typeof engine) => void> = [];
  const runtime = {
    register: (_name: string, hooks: { boot?(api: typeof engine): void }) => { if (hooks.boot) boots.push(hooks.boot); },
    actions: opts.onPurchaseReturned ? { purchase_returned: opts.onPurchaseReturned } : {}, payment: undefined as PaymentHost | undefined,
    vars: (ref: string) => ref === "calc:ltv" ? 51 : undefined,
    emit(name: string, props: Fields) { moments.push({ name, props }); trace.push(name); },
    async loadPack(url: string) {
      const pack = Object.values(LG_DYN_PACKS).find(entry => "/lg/runtime/dyn/" + entry.file === url);
      if (!pack) throw new Error("Missing pack " + url);
      runInContext(pack.js, sandbox);
    },
  };
  const navigation = new EventTarget();
  const events = new EventTarget();
  const readyWrites = vi.fn();
  const confirmCard = vi.fn(async (_input: { confirmParams: { return_url: string } }) => {
    if (opts.cardConfirmGate) await opts.cardConfirmGate;
    if (opts.card === "bank") return new Promise<never>(() => {});
    if (opts.card === "declined") return { error: { type: "card_error", code: "card_declined", message: "Card declined." } };
    return { paymentIntent: { status: "succeeded" } };
  });
  const window = {
    location, history, document, navigation, sessionStorage: tab, fetch, crypto: { randomUUID }, console,
    Date, atob, URL, URLSearchParams, Headers, Event, CustomEvent, AbortController, AbortSignal, HTMLElement: BrowserNode,
    setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame: (callback: () => void) => queueMicrotask(callback),
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events), __LG_DYN__: runtime,
    [GLOBAL_ACCOUNT]: { accessToken: opts.token ?? "fixture-account-access", userId: "member" }, [GLOBAL_TEST_TOKEN]: "fixture-test-visit",
    [DYN_READY_GLOBAL]: new Proxy({}, { set() { readyWrites(); return true; } }),
    Stripe: () => ({
      elements: () => ({ create: () => ({ mount() {}, on() {} }), submit: async () => ({}) }),
      createPaymentMethod: async () => ({ paymentMethod: { id: "pm_card", card: { funding: "credit" } } }),
      confirmPayment: confirmCard,
    }),
  };
  const sandbox = createContext(Object.assign(window, { window, self: window, parent: opts.parent ?? window, top: opts.parent ?? window }));
  runInContext(LG_DYN_PACKS.l10!.js, sandbox);
  for (const boot of boots) boot(engine);
  function mount(request: MountRequest = req, sectionIndex?: number) {
    const el = new BrowserNode("div", resources);
    let parent = body;
    if (sectionIndex !== undefined) {
      parent = body.appendChild(new BrowserNode("section", resources));
      parent.setAttribute("data-lg-section", "");
      parent.setAttribute("data-lg-index", String(sectionIndex));
    }
    parent.appendChild(el);
    const success = vi.fn((_result: Fields) => { trace.push("success"); });
    const fail = vi.fn((_reason: string) => { trace.push("fail"); });
    runtime.payment!.mount(el, request, { success, fail });
    return { el, success, fail };
  }
  const at = (route: string) => calls.filter(call => call.url.pathname === payPath + route);
  function returned(frame: BrowserNode, outcome: string, origin = location.origin, source: object = frame.contentWindow) {
    events.dispatchEvent(Object.assign(new Event("message"), { data: { type: "returned", outcome }, origin, source }));
  }
  return { mount, at, calls, trace, moments, backend, cookies, resources, returned, engine, location, history,
    readyWrites, tab, navigation, events, confirmCard, paySection };
}

type Page = ReturnType<typeof openPage>;
type Mount = ReturnType<Page["mount"]>;
const advance = (millis = 0) => vi.advanceTimersByTimeAsync(millis);
const payButton = /\b(pay|checkout|buy|continue)\b/i;
function button(el: MiniNode, label: RegExp) {
  const match = el.querySelectorAll("button").find(node => !node.closest("[hidden]") && label.test(node.textContent));
  if (!match) throw new Error("No visible " + label + " button in " + el.innerHTML);
  return match;
}
async function tap(m: Mount) {
  await advance();
  button(m.el, payButton).click();
  await advance();
}
async function openFrame(m: Mount) {
  await tap(m);
  const frame = m.el.querySelector("iframe");
  expect(frame).toBeInstanceOf(BrowserNode);
  return frame as BrowserNode;
}
const reads = (p: Page) => p.calls.filter(call => call.url.origin + call.url.pathname === accountStatus);

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-07T12:00:00Z")); });
afterEach(() => { vi.useRealTimers(); });

describe("L10 PayPro checkout", () => {
  it.each(["cached Back", "stopped navigation"])("allows a new plan after %s", async reason => {
    const options: Options = { delivery: "redirect" };
    const p = openPage(options);
    const first = p.mount();
    await tap(first);
    const body = first.el.parentNode!;
    const pay = first.el.querySelector(".lg-dyn-pay-submit")!;
    expect(body.textContent).toContain("Taking you to secure checkout");
    if (reason === "cached Back") {
      p.events.dispatchEvent(new Event("pagehide"));
      await advance(15000);
      expect(pay.disabled).toBe(true);
      p.events.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    } else {
      await advance(14999);
      expect(body.textContent).toContain("Taking you to secure checkout");
      expect(pay.disabled).toBe(true);
      await advance(1);
    }
    expect(body.textContent).not.toContain("Taking you to secure checkout");
    expect(pay.disabled).toBe(false);
    expect(pay.getAttribute("data-lg-pay-reopened")).toBe("true");
    first.el.remove();
    options.payproAmount = 2999;
    const next = p.mount({ ...req, planId: "lgpi_year", amountCents: 2999 });
    await advance();
    const buy = button(next.el, /^Pay \$29\.99$/);
    buy.click();
    buy.click();
    await advance();
    const calls = p.at("paypro/mint");
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body).toMatchObject({ product_id: "lgpi_year", replaces_attempt_id: calls[0]!.body.attempt_id });
    expect(p.location.assign).toHaveBeenCalledTimes(2);
  });

  it("restores Pay on a cached Back and replaces only the redirected attempt on a double press", async () => {
    const p = openPage({ delivery: "redirect", payproAmount: 2499 });
    const m = p.mount({ ...req, amountCents: 2499 });
    await advance();
    const label = /^Pay \$24\.99$/;
    button(m.el, label).click();
    await advance();
    expect(p.location.assign).toHaveBeenCalledTimes(1);
    p.events.dispatchEvent(new Event("pagehide"));
    p.events.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    await advance();
    const pay = button(m.el, label);
    expect(pay.disabled).toBe(false);
    expect(p.at("paypro/mint")).toHaveLength(1);
    pay.click();
    pay.click();
    await advance();
    const calls = p.at("paypro/mint");
    expect(calls).toHaveLength(2);
    const first = calls[0]!.body.attempt_id;
    const second = calls[1]!.body;
    expect(second.replaces_attempt_id).toBe(first);
    expect(second.attempt_id).not.toBe(first);
    expect(p.location.assign).toHaveBeenCalledTimes(2);
    expect(p.location.assign).toHaveBeenLastCalledWith(providerUrl + "?x-attemptId=" + second.attempt_id);
  });

  it.each([req, addonReq])("uses the theme's primary button colours for the $mode PayPro controls", async request => {
    const p = openPage();
    const m = p.mount({ ...request, texts: { pay: "Pay with PayPro" } });
    await advance();
    const styles = [];
    if (request.mode === "buy") {
      const pay = button(m.el, /^Pay with PayPro$/);
      styles.push(pay.style.cssText);
      pay.click();
      await advance();
    }
    styles.push(button(m.el, /^Checkout not showing\?$/).style.cssText);
    for (const style of styles) {
      expect(style).toContain("background:var(--lg-role-button_primary_bg,var(--lg-dyn-role-button_primary_bg))");
      expect(style).toContain("color:var(--lg-role-button_primary_text,var(--lg-dyn-role-button_primary_text))");
      expect(style).not.toMatch(/ButtonFace|ButtonText|--lg-dyn-checkout-button-/i);
    }
  });

  it("P3 #29 accepts the store iframe's purchase_completed once, with a six-second deadline and independent receipt evidence", async () => {
    const p = openPage({ completed: signal => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true });
    }) });
    const m = p.mount();
    const frame = await openFrame(m);
    const store = new URL(providerUrl).origin;
    const send = (origin: string, source: object, data: unknown) =>
      p.events.dispatchEvent(Object.assign(new Event("message"), { origin, source, data }));
    send(p.location.origin, frame.contentWindow, "purchase_completed");
    send("https://other.example", frame.contentWindow, { event: "purchase_completed" });
    send(store, {}, { type: "purchase_completed" });
    send(store, frame.contentWindow, { type: "returned", outcome: "completed" });
    expect(p.at("paypro/completed")).toHaveLength(0);
    send(store, frame.contentWindow, { event: "PURCHASE_COMPLETED" });
    send(store, frame.contentWindow, "purchase_completed");
    await advance();
    const [signal] = p.at("paypro/completed");
    expect(p.at("paypro/completed")).toHaveLength(1);
    expect(signal!.method).toBe("POST");
    expect(signal!.body).toEqual({ quote_id: quote, attempt_id: p.at("paypro/mint")[0]!.body.attempt_id });
    expect(signal!.headers.get("authorization")).toBe("Bearer fixture-account-access");
    await advance(5999);
    expect(signal!.signal?.aborted).toBe(false);
    await advance(1);
    expect(signal!.signal?.aborted).toBe(true);
    expect(p.at("paypro/completed")).toHaveLength(1);
    expect(p.at("paypro/technical-failure")).toHaveLength(0);
    expect(m.success).not.toHaveBeenCalled();
    p.backend.status = paid();
    await advance(3000);
    expect(m.success).toHaveBeenCalledOnce();
  });

  it.each([true, false])("P3 #55 refreshes on a 401 and resends the identical mint body exactly once (accepted %s)", async accepted => {
    const unauthorized = () => Response.json({ error: { code: "ACCOUNT_INVALID" } }, { status: 401 });
    const p = openPage({ token: "initial", mintReplies: accepted ? [unauthorized] : [unauthorized, unauthorized] });
    const m = p.mount();
    await tap(m);
    const mint = p.at("paypro/mint");
    expect(mint).toHaveLength(2);
    expect(mint[1]!.raw).toBe(mint[0]!.raw);
    expect(mint[0]!.body.attempt_id).toEqual(expect.any(String));
    expect(mint.map(c => c.headers.get("authorization"))).toEqual(["Bearer initial", "Bearer renewed"]);
    const refresh = p.calls.filter(c => c.url.href === issuer + "/auth/refresh");
    expect(refresh.map(c => c.body)).toEqual([{ refreshToken: "fixture-refresh" }]);
    expect(refresh[0]!.headers.has("x-lg-test")).toBe(false);
    expect(JSON.parse(p.tab.getItem("lg-dyn-acct:" + quote)!)).toMatchObject({ accessToken: "renewed", refreshToken: "rotated", userId: "member" });
    expect(p.at("paypro/technical-failure")[0]?.body.reason).toBe(accepted ? undefined : "auth_failure");
    expect(!!m.el.querySelector("iframe")).toBe(accepted);
    expect(m.success).not.toHaveBeenCalled();
  });

  it.each(["transport", "503", "failed refresh"])("P3 #55 keeps the original mint on %s", async failure => {
    const p = openPage({ token: "initial", refresh: () => new Response(null, { status: 503 }), mintReplies: [() => {
      if (failure === "transport") throw new TypeError("Connection lost");
      return Response.json({ error: { code: "CHECKOUT_UNAVAILABLE" } }, { status: failure === "503" ? 503 : 401 });
    }] });
    const m = p.mount();
    await tap(m);
    expect(p.at("paypro/mint")).toHaveLength(1);
    expect(p.calls.filter(c => c.url.pathname.endsWith("/auth/refresh"))).toHaveLength(failure === "failed refresh" ? 1 : 0);
    expect(p.at("paypro/technical-failure")[0]?.body.reason).toBe(failure === "failed refresh" ? "auth_failure" : "checkout_unavailable");
  });

  it.each([[-1, true], [599, true], [600, false], [601, false]] as const)(
    "P3 #58 checks the PayPro token before mint at %i seconds to expiry", async (seconds, renew) => {
      const payload = Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + seconds })).toString("base64url");
      const token = "header." + payload + ".signature";
      const p = openPage({ token });
      const m = p.mount();
      await advance();
      expect(p.at("paypro/mint")).toHaveLength(0);
      expect(p.calls.filter(c => c.url.pathname.endsWith("/auth/refresh"))).toHaveLength(renew ? 1 : 0);
      await openFrame(m);
      const refresh = p.calls.filter(c => c.url.pathname.endsWith("/auth/refresh"));
      expect(refresh).toHaveLength(renew ? 1 : 0);
      const mint = p.at("paypro/mint")[0]!;
      expect(mint.headers.get("authorization")).toBe("Bearer " + (renew ? "renewed" : token));
      if (renew) expect(p.calls.indexOf(refresh[0]!)).toBeLessThan(p.calls.indexOf(mint));
    });

  it("P3 #58 renews a token that entered the ten-minute window while the PayPro page was open", async () => {
    const payload = Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + 601 })).toString("base64url");
    const p = openPage({ token: "header." + payload + ".signature" });
    const m = p.mount();
    await advance();
    expect(p.calls.filter(call => call.url.pathname.endsWith("/auth/refresh"))).toHaveLength(0);
    await advance(2000);
    await openFrame(m);
    expect(p.calls.filter(call => call.url.pathname.endsWith("/auth/refresh"))).toHaveLength(1);
    expect(p.at("paypro/mint")[0]!.headers.get("authorization")).toBe("Bearer renewed");
  });

  it("P3 #59 keeps the Stripe form hidden when an open PayPro iframe could not write tab storage", async () => {
    const p = openPage();
    vi.spyOn(p.tab, "setItem").mockImplementation(() => { throw new Error("Storage disabled"); });
    const frame = await openFrame(p.mount());
    frame.dispatchFrame("load");
    const card = p.mount({ ...req, offerId: fallback.offerId, planId: fallback.productId, ticket: "" });
    await advance();
    expect(card.el.textContent).toContain("awaiting payment confirmation");
    expect(card.el.querySelector(".lg-dyn-pay-form")).toBeNull();
    expect(p.at("stripe/intent")).toHaveLength(0);
    expect(reads(p)).toHaveLength(0);
  });

  it.each([[65_536, true], [65_537, false]] as const)(
    "P3 #56 checks the account response length before accepting its receipt (%i)", async (length, accepted) => {
      const p = openPage();
      const m = p.mount();
      const frame = await openFrame(m);
      p.backend.status = new Response(JSON.stringify(paid()).padEnd(length));
      p.returned(frame, "completed");
      await advance();
      expect(m.success).toHaveBeenCalledTimes(accepted ? 1 : 0);
      expect(p.moments.filter(e => e.name === "purchase")).toHaveLength(accepted ? 1 : 0);
    });

  it("uses the edited PayPro buttons, frame title, and JPY total and purchase amount", async () => {
    const p = openPage({ currency: "JPY", payproAmount: 1812 });
    const texts = { pay_amount: "Pagar {amount}", revised_total: "Ahora {total}", not_showing: "Abrir otra vez",
      secure_checkout: "Pago seguro" };
    const m = p.mount({ ...req, texts });
    await advance();
    const formatted = new Intl.NumberFormat(undefined, { style: "currency", currency: "JPY" }).format(1812);
    expect(m.el.querySelector(".lg-dyn-pay-total")?.textContent).toBe("Ahora " + formatted);
    const submit = button(m.el, /^Pagar /);
    expect(submit.textContent).toBe("Pagar " + formatted);
    expect(submit.getAttribute("data-lg-pay-confirm")).toBe("true");
    submit.click();
    await advance();
    expect(button(m.el, /^Abrir otra vez$/).getAttribute("data-lg-pay-confirm")).toBe("false");
    const frame = m.el.querySelector("iframe") as BrowserNode;
    expect(frame.getAttribute("title")).toBe("Pago seguro");
    p.backend.status = paid();
    p.returned(frame, "completed");
    await advance();
    expect(m.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ amount: 1812, currency: "JPY" }));
    expect(p.moments.find(m => m.name === "payment_info_added")?.props.amount).toBe(1812);
  });

  it("maps a pending error without displaying its server English", async () => {
    const p = openPage({ mintError: { status: 409, code: "PAYPRO_PENDING" } });
    const m = p.mount({ ...req, texts: { paypro_pending: "En espera", check_again: "Consultar" } });
    await tap(m);
    expect(m.el.querySelector('[role="alert"]')?.textContent).toBe("En espera");
    expect(button(m.el, /^Consultar$/)).toBeDefined();
    expect(m.el.textContent).not.toContain("Checkout remains unavailable.");
  });

  it("opens a separate coaching checkout on Add, keeps the primary receipt, and confirms only the matching special subscription", async () => {
    const p = openPage({ addonVariant: "bundle" });
    const buy = p.mount();
    const primaryFrame = await openFrame(buy);
    p.backend.status = paid();
    p.returned(primaryFrame, "completed");
    await advance();
    expect(buy.success).toHaveBeenCalledTimes(1);
    const primaryMarker = p.tab.getItem("lg-dyn-pay:" + quote);
    const addon = p.mount(addonReq);
    await advance();
    const [original, upsell] = p.at("paypro/mint");
    expect(p.at("paypro/mint")).toHaveLength(2);
    expect(upsell!.body).toMatchObject({ ...selection, product_id: addonReq.planId, kind: "upsell", attempt_id: expect.any(String) });
    expect(upsell!.body.attempt_id).not.toBe(original!.body.attempt_id);
    expect(upsell!.headers.get("authorization")).toBe("Bearer fixture-account-access");
    expect(p.tab.getItem("lg-dyn-pay:" + quote)).toBe(primaryMarker);
    const frame = addon.el.querySelector("iframe") as BrowserNode;
    expect(new URL(frame.src).searchParams.get("x-kind")).toBe("upsell");
    for (const selector of ["form", "input", ".lg-dyn-pay-form", ".lg-dyn-pay-card"]) expect(addon.el.querySelector(selector)).toBeNull();
    frame.dispatchFrame("load");
    const coaching = { ...primary, providerOrderId: "coaching-order", planId: "app-addon" };
    for (const row of [undefined, { ...coaching, provider: "stripe" }, { ...coaching, planId: "other" }, { ...coaching, status: "canceled" }]) {
      p.backend.status = { success: true, data: { ...paid().data, specialSubscription: row, purchasedFeatureUnlocks: ["sleep_reset", "belly_reset"] } };
      await advance(3_000);
      expect(addon.success).not.toHaveBeenCalled();
    }
    addon.el.remove();
    p.backend.status = { success: true, data: { ...paid().data, specialSubscription: coaching } };
    p.returned(frame, "completed");
    await advance();
    expect(addon.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      transactionId: "paypro_coaching-order", provider: "paypro", amount: 14.5, currency: "USD",
      addonId: addonReq.planId, addonName: "Coaching", contentName: "coaching",
    }));
    expect(p.moments.filter(event => event.name === "addon_accepted")).toEqual([{
      name: "addon_accepted", props: expect.objectContaining({ transaction_id: "paypro_coaching-order", content_name: "coaching" }),
    }]);
    expect(p.trace.indexOf("addon_accepted")).toBeLessThan(p.trace.lastIndexOf("success"));
    expect(p.tab.getItem("lg-dyn-pay:" + quote)).toBe(primaryMarker);
    expect(p.readyWrites).not.toHaveBeenCalled();
  });

  it.each([
    ["bundle", ["sleep_reset"], ["sleep_reset", "belly_reset"]],
    ["sleep", ["belly_reset"], ["sleep_reset"]],
    ["belly", ["sleep_reset"], ["sleep_reset", "belly_reset"]],
  ] as const)("confirms the minted %s unlock only from the matching acquired features", async (variant, missing, unlocked) => {
    const p = openPage({ addonRoute: "feature_unlock", addonVariant: variant });
    const m = p.mount({ ...addonReq, emit_moments: false });
    await advance();
    const attemptId = p.at("paypro/mint")[0]!.body.attempt_id;
    const frame = m.el.querySelector("iframe") as BrowserNode;
    expect(new URL(frame.src).searchParams.get("x-variant")).toBe(variant);
    frame.dispatchFrame("load");
    p.backend.status = { success: true, data: { ...paid().data, specialSubscription: primary, purchasedFeatureUnlocks: missing } };
    await advance(3_000);
    expect(m.success).not.toHaveBeenCalled();
    p.backend.status = { success: true, data: { purchasedFeatureUnlocks: unlocked } };
    p.returned(frame, "completed");
    await advance();
    expect(m.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      transactionId: attemptId, addonId: addonReq.planId, addonName: "Reset program", contentName: "Reset program",
    }));
    expect(p.moments.filter(event => event.name === "purchase" || event.name === "addon_accepted")).toEqual([]);
  });

  it("credits an unlocked feature to just the tab whose attempt has the applied receipt", async () => {
    const opts = { addonRoute: "feature_unlock" as const, addonVariant: "sleep", addonEvidence: { priorOrders: [], entitlementOnlyMs: 300_000 } };
    const buyerTab = openPage(opts), competingTab = openPage(opts);
    const buyerMount = buyerTab.mount(addonReq), competingMount = competingTab.mount(addonReq);
    await advance();
    (buyerMount.el.querySelector("iframe") as BrowserNode).dispatchFrame("load");
    (competingMount.el.querySelector("iframe") as BrowserNode).dispatchFrame("load");
    const buyerId = buyerTab.at("paypro/mint")[0]!.body.attempt_id, otherId = competingTab.at("paypro/mint")[0]!.body.attempt_id;
    const receipt = { orderId: "paid-addon", attemptId: buyerId, applied: true };
    const reply = (receipts: Fields[]) => ({ success: true, data: { ...paid().data,
      purchasedFeatureUnlocks: ["sleep_reset"], payproMonetaryReceipts: receipts } });
    buyerTab.backend.status = competingTab.backend.status = reply([receipt]);
    await advance(3_000);
    expect(buyerMount.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ transactionId: buyerId }));
    expect(competingMount.success).not.toHaveBeenCalled();
    // Even a conflicting echo of this tab's ID cannot take another attempt's paid order.
    competingTab.backend.status = reply([receipt, { ...receipt, attemptId: otherId }]);
    await advance(3_000);
    expect(competingMount.success).not.toHaveBeenCalled();
    expect(competingTab.moments.filter(event => event.name === "addon_accepted")).toEqual([]);
  });

  it.each([300_000, 0])("uses entitlement-only evidence during an uncontested lease of %i ms", async entitlementOnlyMs => {
    const p = openPage({ addonRoute: "feature_unlock", addonVariant: "belly", addonEvidence: { priorOrders: ["historical"], entitlementOnlyMs } });
    const m = p.mount(addonReq);
    await advance();
    (m.el.querySelector("iframe") as BrowserNode).dispatchFrame("load");
    const attemptId = p.at("paypro/mint")[0]!.body.attempt_id;
    const prior = { orderId: "historical", attemptId: "already-paid-before-mint", applied: true };
    const data = { purchasedFeatureUnlocks: ["belly_reset"], payproMonetaryReceipts: [prior] };
    p.backend.status = { success: true, data };
    await advance(3_000);
    if (entitlementOnlyMs === 0) {
      expect(m.success).not.toHaveBeenCalled();
      p.backend.status = { success: true, data: { ...data, payproMonetaryReceipts: [prior, { orderId: "this-order", attemptId, applied: true }] } };
      await advance(3_000);
    }
    expect(m.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ transactionId: attemptId }));
  });

  it("rechecks the add-on attempt after a redirect only for its one_tap mount, retaining minted variant and amount", async () => {
    const p = openPage({ delivery: "redirect", addonRoute: "feature_unlock", addonVariant: "sleep" });
    p.mount(addonReq, section);
    await advance();
    expect(p.location.assign).toHaveBeenCalledTimes(1);
    const attemptId = p.at("paypro/mint")[0]!.body.attempt_id;
    const restored = openPage({ href: p.location.origin + "/start?lg_pp_return=1&outcome=completed", tab: p.tab, payproAmount: 7000 });
    expect(restored.engine.goTo).toHaveBeenCalledExactlyOnceWith(section);
    const wrongMode = restored.mount({ ...addonReq, mode: "buy" });
    await advance();
    expect(reads(restored)).toHaveLength(0);
    expect(wrongMode.success).not.toHaveBeenCalled();
    restored.backend.status = { success: true, data: { ...paid().data, purchasedFeatureUnlocks: ["sleep_reset"] } };
    const addon = restored.mount(addonReq, section);
    await advance();
    expect(addon.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      transactionId: attemptId, amount: 14.5, addonId: addonReq.planId, addonName: "Reset program", contentName: "Reset program",
    }));
    expect(restored.at("paypro/mint")).toHaveLength(0);
  });

  it("returns a verified PayPro add-on to L9 on reload without another Add, and consumes that return once", async () => {
    const p = openPage({ delivery: "redirect", addonVariant: "sleep", addonRoute: "feature_unlock" });
    p.mount({ ...addonReq, emit_moments: false }, section);
    await advance();
    const attemptId = p.at("paypro/mint")[0]!.body.attempt_id;
    const onPurchaseReturned = vi.fn();
    const opts = { href: p.location.origin + "/start?lg_pp_return=1&outcome=completed", tab: p.tab, onPurchaseReturned };
    const restored = openPage(opts);
    restored.backend.status = paid();
    await advance();
    expect(reads(restored).length).toBeGreaterThan(0);
    expect(onPurchaseReturned).not.toHaveBeenCalled();
    restored.backend.status = { success: true, data: { purchasedFeatureUnlocks: ["sleep_reset"] } };
    await advance(3_000);
    expect(onPurchaseReturned).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      transactionId: attemptId, provider: "paypro", amount: 14.5, currency: "USD",
      offerId: req.offerId, planId: addonReq.planId, mode: "one_tap", addonId: addonReq.planId,
    }));
    expect(restored.at("paypro/mint")).toHaveLength(0);
    expect(restored.moments.filter(event => event.name === "purchase" || event.name === "addon_accepted")).toHaveLength(0);
    const repeated = openPage(opts);
    await advance();
    expect(reads(repeated)).toHaveLength(0);
    expect(onPurchaseReturned).toHaveBeenCalledTimes(1);
  });

  it("lets L9 supply the next signed selection when an automatic add-on return is declined", async () => {
    const p = openPage({ delivery: "redirect" });
    p.mount({ ...addonReq, emit_moments: false }, section);
    await advance();
    const onPurchaseReturned = vi.fn();
    const restored = openPage({ href: p.location.origin + "/start?lg_pp_return=1&outcome=declined", tab: p.tab, onPurchaseReturned });
    await advance();
    expect(restored.paySection.textContent).toContain("Your payment was declined");
    expect(restored.paySection.querySelectorAll("button").filter(b => !b.hidden)).toHaveLength(0);
    expect(onPurchaseReturned).not.toHaveBeenCalled();
    expect(restored.at("paypro/mint")).toHaveLength(0);
    const next = restored.mount({ ...addonReq, emit_moments: false }, section);
    await advance();
    expect(next.el.querySelector("iframe")).toBeInstanceOf(BrowserNode);
    expect(restored.at("paypro/mint").map(call => call.body.ticket)).toEqual([req.ticket]);
    expect(restored.at("paypro/mint")[0]!.body.replaces_attempt_id).toBe(p.at("paypro/mint")[0]!.body.attempt_id);
  });

  it("resumes an open add-on from its tab record and gives a declined L9 checkout a new attempt on retry", async () => {
    const p = openPage();
    const m = p.mount({ ...addonReq, emit_moments: false });
    await advance();
    const frame = m.el.querySelector("iframe") as BrowserNode;
    frame.dispatchFrame("load");
    const restored = openPage({ tab: p.tab });
    restored.mount(addonReq);
    await advance();
    expect(restored.at("paypro/mint")).toHaveLength(0);
    expect(reads(restored)).toHaveLength(1);
    p.returned(frame, "declined");
    await advance();
    expect(m.fail).toHaveBeenCalledExactlyOnceWith("declined");
    expect(m.el.textContent).toContain("Your payment was declined");
    button(m.el, /try again/i).click();
    await advance();
    const [first, second] = p.at("paypro/mint");
    expect(p.at("paypro/mint")).toHaveLength(2);
    expect(second!.body.kind).toBe("upsell");
    expect(second!.body.attempt_id).not.toBe(first!.body.attempt_id);
    expect(second!.body.replaces_attempt_id).toBe(first!.body.attempt_id);
    expect(p.moments.filter(e => ["payment_failed", "payment_retried"].includes(e.name)).map(e => e.name)).toEqual(["payment_failed", "payment_retried"]);
  });

  it("allows a newly mounted add-on checkout after detachment during mint, before provider handoff", async () => {
    let release!: () => void;
    const p = openPage({ mintGate: new Promise<void>(resolve => { release = resolve; }) });
    const original = p.mount(addonReq);
    await advance();
    expect(p.at("paypro/mint")).toHaveLength(1);
    original.el.remove();
    release();
    await advance();
    const replacement = p.mount(addonReq);
    await advance();
    expect(p.at("paypro/mint")).toHaveLength(2);
    const [first, second] = p.at("paypro/mint");
    expect(second!.body.replaces_attempt_id).toBe(first!.body.attempt_id);
    expect(original.el.querySelector("iframe")).toBeNull();
    expect(replacement.el.querySelector("iframe")).toBeInstanceOf(BrowserNode);
    expect(original.success).not.toHaveBeenCalled();
    expect(original.fail).not.toHaveBeenCalled();
  });

  it("asks for a fresh add-on selection when the current price differs from the Add control", async () => {
    const p = openPage({ payproAmount: 2500 });
    const m = p.mount(addonReq);
    await advance();
    expect(m.el.textContent).toContain("25.00");
    expect(m.el.textContent).toContain("select the add-on again");
    expect(m.el.querySelectorAll("button").filter(node => !node.hidden)).toHaveLength(0);
    expect(p.at("paypro/mint")).toHaveLength(0);
    expect(m.fail).toHaveBeenCalledExactlyOnceWith("technical");
    expect(m.success).not.toHaveBeenCalled();
  });

  it.each(["unavailable storage", "missing feature variant"])("keeps the add-on checkout closed with %s", async problem => {
    const tab = new TabStorage();
    if (problem === "unavailable storage") vi.spyOn(tab, "setItem").mockImplementation(() => { throw new Error(); });
    const p = openPage({ tab, addonRoute: "feature_unlock", addonVariant: problem === "unavailable storage" ? "sleep" : undefined, fallback: true });
    const m = p.mount(addonReq);
    await advance();
    expect(m.el.querySelector("iframe")).toBeNull();
    expect(m.el.querySelector(".lg-dyn-pay-card")).toBeNull();
    expect(p.at("prepare")).toHaveLength(1);
    expect(p.at("paypro/technical-failure")).toHaveLength(1);
    expect(m.fail).toHaveBeenCalledExactlyOnceWith("technical");
    expect(m.success).not.toHaveBeenCalled();
  });

  it("opens the iframe only after Pay, persists the scoped return cookie, and confirms by account polling alone", async () => {
    const p = openPage();
    const m = p.mount();
    await advance(20_000);
    expect(p.resources.filter(url => url.includes("store.payproglobal.com"))).toEqual([]);
    expect(p.calls.some(call => call.url.hostname === "store.payproglobal.com")).toBe(false);
    expect(p.at("paypro/mint")).toHaveLength(0);
    expect(p.location.assign).not.toHaveBeenCalled();
    expect(m.el.querySelector("iframe")).toBeNull();
    const frame = await openFrame(m);
    expect(frame.getAttribute("title")).toBe("Secure checkout");
    expect(frame.getAttribute("allow")).toBe("payment");
    const mint = p.at("paypro/mint");
    expect(mint).toHaveLength(1);
    expect(mint[0]!.method).toBe("POST");
    expect(mint[0]!.body).toMatchObject({ ...selection, kind: "primary", attempt_id: expect.any(String) });
    expect(mint[0]!.headers.get("authorization")).toBe("Bearer fixture-account-access");
    expect(new URL(frame.src).searchParams.get("x-attemptId")).toBe(mint[0]!.body.attempt_id);
    const cookie = p.cookies.find(value => value.startsWith("lg_pp_ret="));
    const [destination, ...flags] = cookie!.split(/;\s*/);
    expect(destination).toBe("lg_pp_ret=/start?utm_source=keep&q=A%2BB");
    expect(flags.map(flag => flag.toLowerCase())).toEqual(expect.arrayContaining([
      "path=/lg/dyn/pay/paypro", "max-age=3600", "samesite=none", "secure",
    ]));
    expect(p.moments).toEqual([{ name: "payment_info_added", props: expect.objectContaining({
      provider: "paypro", payment_method: "paypro", plan_id: appPlanId, plan_type: "4_week", amount: 14.5,
    }) }]);
    expect(p.trace.indexOf("payment_info_added")).toBeLessThan(p.trace.indexOf("paypro/mint"));
    frame.dispatchFrame("load");
    const previousReads = reads(p).length;
    p.backend.status = paid();
    await advance(2_999);
    expect(reads(p)).toHaveLength(previousReads);
    expect(m.success).not.toHaveBeenCalled();
    await advance(1);
    expect(m.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      transactionId: "paypro_" + order, amount: 14.5, currency: "USD", provider: "paypro", paymentMethod: "paypro",
      planName: "Walking club", planType: "4_week", predictedValue: 51, firstPurchase: "unknown", contentName: "plan_4_week",
    }));
    expect(reads(p).every(call => call.method === "GET" && call.headers.get("authorization") === "Bearer fixture-account-access")).toBe(true);
    expect(reads(p).every(call => !call.headers.has("x-lg-test"))).toBe(true);
    expect(p.moments.filter(event => event.name === "purchase")).toEqual([{ name: "purchase", props: expect.objectContaining({
      transaction_id: "paypro_" + order, kind: "plan", provider: "paypro", amount: 14.5, plan_id: appPlanId,
    }) }]);
    expect(p.trace.indexOf("purchase")).toBeLessThan(p.trace.indexOf("success"));
    p.returned(frame, "completed");
    frame.dispatchFrame("error");
    const finalReads = reads(p).length;
    await advance(125_000);
    expect(reads(p)).toHaveLength(finalReads);
    expect(m.success).toHaveBeenCalledTimes(1);
    expect(m.fail).not.toHaveBeenCalled();
    expect(p.readyWrites).not.toHaveBeenCalled();
  });

  it("returns purchase facts to an L9 checkout with emit_moments false", async () => {
    const p = openPage();
    const m = p.mount({ ...req, emit_moments: false });
    const frame = await openFrame(m);
    frame.dispatchFrame("load");
    p.backend.status = paid({ ...primary, status: "trialing" });
    p.returned(frame, "completed");
    await advance(3_000);
    expect(m.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      transactionId: "paypro_" + order, planName: "Walking club", provider: "paypro", paymentMethod: "paypro",
    }));
    expect(p.moments).toEqual([]);
    expect(p.readyWrites).not.toHaveBeenCalled();
  });

  it("ignores return messages from a different origin or a different frame and replaces a declined attempt on retry", async () => {
    const p = openPage();
    const m = p.mount();
    const frame = await openFrame(m);
    frame.dispatchFrame("load");
    p.returned(frame, "declined", "https://unrelated.example");
    p.returned(frame, "declined", p.location.origin, {});
    await advance();
    expect(m.el.querySelector("iframe")).toBe(frame);
    expect(m.fail).not.toHaveBeenCalled();
    expect(p.moments.map(event => event.name)).toEqual(["payment_info_added"]);
    p.returned(frame, "declined");
    p.returned(frame, "declined");
    await advance();
    expect(m.el.textContent).toContain("Your payment was declined. You can try again.");
    expect(m.fail).toHaveBeenCalledExactlyOnceWith("declined");
    expect(p.moments.filter(event => event.name === "payment_failed")).toEqual([
      { name: "payment_failed", props: expect.objectContaining({ reason: "declined", provider: "paypro", payment_method: "paypro" }) },
    ]);
    button(m.el, /try again|retry/i).click();
    await advance();
    if (p.at("paypro/mint").length === 1) await tap(m);
    const [first, retry] = p.at("paypro/mint");
    expect(p.at("paypro/mint")).toHaveLength(2);
    expect(retry!.body).toMatchObject({ ...selection, replaces_attempt_id: first!.body.attempt_id, attempt_id: expect.any(String) });
    expect(retry!.body.attempt_id).not.toBe(first!.body.attempt_id);
    expect(p.moments.filter(event => event.name === "payment_retried")).toEqual([
      { name: "payment_retried", props: expect.objectContaining({ provider: "paypro" }) },
    ]);
    expect(p.at("paypro/technical-failure")).toHaveLength(0);
    const retryFrame = m.el.querySelector("iframe") as BrowserNode;
    retryFrame.dispatchFrame("load");
    p.returned(frame, "declined");
    p.backend.status = paid();
    await advance(3_000);
    expect(m.success).toHaveBeenCalledTimes(1);
    expect(m.fail).toHaveBeenCalledTimes(1);
  });

  it("requires the verified primary row and pins its known order id on each subsequent status read", async () => {
    const p = openPage();
    const m = p.mount();
    const frame = await openFrame(m);
    frame.dispatchFrame("load");
    const knownOrder = "order/123 & 5";
    const receipt = { ...primary, providerOrderId: knownOrder, status: "past_due", currentPeriodEnd: "2027-01-05T00:00:00Z" };
    p.backend.status = { ...inactive, data: { ...inactive.data,
      pendingPayproOrder: { orderId: knownOrder, attemptId: p.at("paypro/mint")[0]!.body.attempt_id } } };
    await advance(3_000);
    const invalid = [
      paid(), paid({ ...receipt, provider: "stripe" }), paid({ ...receipt, planId: req.planId }),
      paid({ ...receipt, status: "canceled" }), paid({ ...receipt, currentPeriodEnd: "2020-01-01T00:00:00Z" }),
      { success: false, data: paid(receipt).data }, { success: true, data: { ...paid(receipt).data, hasPrimarySubscription: false } },
      { success: true, data: { isPremium: true, hasPrimarySubscription: true, specialSubscription: receipt } },
      Response.json(paid(receipt), { status: 503 }),
    ];
    for (const reply of invalid) {
      p.backend.status = reply;
      await advance(3_000);
      expect(m.success).not.toHaveBeenCalled();
      expect(reads(p).at(-1)!.url.searchParams.get("orderId")).toBe(knownOrder);
    }
    p.backend.status = { success: true, data: { ...paid(receipt).data,
      payproOrderOutcomes: [{ orderId: "another-order", attemptId: "another-attempt", outcome: "refunded" }] } };
    await advance(3_000);
    expect(m.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ transactionId: "paypro_" + knownOrder }));
    expect(m.fail).not.toHaveBeenCalled();
  });

  it("waits for the provider order id before emitting a purchase for a matching primary", async () => {
    const p = openPage();
    const m = p.mount();
    const frame = await openFrame(m);
    frame.dispatchFrame("load");
    p.backend.status = paid({ provider: "payproglobal", planId: appPlanId, status: "active",
      providerSubscriptionId: "subscription-only", _id: "internal-row" });
    await advance(3_000);
    expect(m.success).not.toHaveBeenCalled();
    expect(p.moments.map(event => event.name)).not.toContain("purchase");
    p.backend.status = paid();
    await advance(3_000);
    expect(m.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ transactionId: "paypro_" + order }));
    expect(p.moments.filter(event => event.name === "purchase")).toHaveLength(1);
  });

  it.each(["refunded", "charged_back"])("keeps a %s order unconfirmed across a recheck and a full-page return", async outcome => {
    const p = openPage();
    const m = p.mount();
    const frame = await openFrame(m);
    frame.dispatchFrame("load");
    p.backend.status = { success: true, data: { ...paid().data, payproOrderOutcomes: [{ orderId: order, attemptId: null, outcome }] } };
    await advance(3_000);
    // The next account response can omit an older outcome while its primary row still says active.
    p.backend.status = paid();
    await advance(120_000);
    button(m.el, /check again/i).click();
    await advance();
    expect(reads(p).at(-1)!.url.searchParams.get("orderId")).toBe(order);
    expect(m.success).not.toHaveBeenCalled();
    expect(p.moments.map(event => event.name)).not.toContain("purchase");
    const restored = openPage({ tab: p.tab, href: p.location.origin + "/start?lg_pp_return=1&outcome=completed" });
    restored.backend.status = paid();
    const resumed = restored.mount();
    await advance();
    expect(reads(restored).at(-1)!.url.searchParams.get("orderId")).toBe(order);
    expect(resumed.success).not.toHaveBeenCalled();
    expect(restored.at("paypro/mint")).toHaveLength(0);
    expect(restored.moments.map(event => event.name)).not.toContain("purchase");
  });

  it("delivers a detached frame's confirmed charge to its caller and preserves the newer attempt's return marker", async () => {
    const p = openPage();
    const original = p.mount();
    const frame = await openFrame(original);
    frame.dispatchFrame("load");
    original.el.remove();
    const replacement = p.mount({ ...req, priceListId: undefined });
    const newFrame = await openFrame(replacement);
    newFrame.dispatchFrame("load");
    const [first, next] = p.at("paypro/mint");
    const firstReceipt = { attemptId: first!.body.attempt_id, orderId: order };
    p.backend.status = { ...inactive, data: { ...inactive.data, payproMonetaryReceipts: [firstReceipt] } };
    await advance(3_000);
    const saved = () => JSON.parse(p.tab.getItem("lg-dyn-pay:" + quote)!);
    expect(saved()).toMatchObject({ attemptId: next!.body.attempt_id });
    expect(saved().orderId).toBeUndefined();
    p.backend.status = { success: true, data: { ...paid().data, payproMonetaryReceipts: [firstReceipt] } };
    await advance(3_000);
    expect(original.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ transactionId: "paypro_" + order }));
    expect(original.fail).not.toHaveBeenCalled();
    expect(replacement.success).not.toHaveBeenCalled();
    expect(replacement.fail).not.toHaveBeenCalled();
    expect(saved()).toMatchObject({ attemptId: next!.body.attempt_id });
    expect(saved().succeeded).toBeUndefined();
    expect(p.moments.filter(event => event.name === "purchase")).toHaveLength(1);
  });

  it.each(["declined", "timeout"])("delivers a detached frame's %s failure to the original checkout", async result => {
    const p = openPage({ fallback: true });
    const original = p.mount();
    const frame = await openFrame(original);
    original.el.remove();
    const replacement = p.mount({ ...req, priceListId: undefined });
    if (result === "declined") p.returned(frame, "declined");
    await advance(15_000);
    expect(original.fail).toHaveBeenCalledExactlyOnceWith(result === "declined" ? "declined" : "technical");
    expect(original.success).not.toHaveBeenCalled();
    expect(replacement.fail).not.toHaveBeenCalled();
    expect(replacement.success).not.toHaveBeenCalled();
    // The two openings and the price reading at the press. None of them is for the card fallback.
    expect(p.at("prepare").map(call => call.body.use_fallback)).toEqual([undefined, undefined, undefined]);
    expect(p.at("paypro/technical-failure")).toHaveLength(result === "timeout" ? 1 : 0);
  });

  it("waits for the order identified by a 409 hold without opening a second payment", async () => {
    const heldOrder = "existing/19";
    const p = openPage({ fallback: true, mintError: { status: 409, code: "PAYPRO_PENDING", reason: "hold_open", orderId: heldOrder } });
    const m = p.mount();
    await tap(m);
    expect(m.el.querySelector("iframe")).toBeNull();
    p.backend.status = paid();
    await advance(6_000);
    expect(m.success).not.toHaveBeenCalled();
    expect(reads(p).length).toBeGreaterThan(0);
    expect(reads(p).every(call => call.url.searchParams.get("orderId") === heldOrder)).toBe(true);
    p.backend.status = paid({ ...primary, providerOrderId: heldOrder });
    await advance(3_000);
    expect(m.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ transactionId: "paypro_" + heldOrder }));
    // The opening and the price reading at the press. Neither is for the card fallback.
    expect(p.at("prepare").map(call => call.body.use_fallback)).toEqual([undefined, undefined]);
    expect(p.at("stripe/intent")).toHaveLength(0);
    expect(p.at("paypro/mint")).toHaveLength(1);
    expect(p.at("paypro/technical-failure")).toHaveLength(0);
    expect(p.moments.map(event => event.name)).not.toContain("payment_form_failed");
  });

  it.each(["completed", "review", "waiting", "unknown"])("checks a %s return for at most two minutes, then lets the buyer check again", async outcome => {
    const p = openPage();
    const m = p.mount();
    const frame = await openFrame(m);
    frame.dispatchFrame("load");
    p.returned(frame, outcome);
    await advance(120_000);
    const count = reads(p).length;
    expect(count).toBeGreaterThan(1);
    expect(count).toBeLessThanOrEqual(42);
    expect(m.success).not.toHaveBeenCalled();
    expect(p.at("paypro/technical-failure")).toHaveLength(0);
    await advance(30_000);
    expect(reads(p)).toHaveLength(count);
    p.backend.status = paid();
    button(m.el, /check again/i).click();
    await advance(3_000);
    expect(m.success).toHaveBeenCalledTimes(1);
    expect(p.at("paypro/mint")).toHaveLength(1);
  });

  it("also bounds automatic status polling when the hosted frame never returns", async () => {
    const p = openPage();
    const m = p.mount();
    const frame = await openFrame(m);
    frame.dispatchFrame("load");
    await advance(120_000);
    const count = reads(p).length;
    expect(count).toBeGreaterThan(1);
    expect(count).toBeLessThanOrEqual(41);
    await advance(30_000);
    expect(reads(p)).toHaveLength(count);
    expect(p.at("paypro/technical-failure")).toHaveLength(0);
    expect(m.success).not.toHaveBeenCalled();
  });

  it("signals the same-origin parent from the returned quote inside a frame", async () => {
    const p = openPage();
    const m = p.mount();
    await openFrame(m);
    const parent = { location: { origin: p.location.origin }, postMessage: vi.fn() };
    const child = openPage({ href: p.location.origin + "/start?lg_pp_return=1&outcome=review", tab: p.tab, parent });
    await advance();
    expect(parent.postMessage).toHaveBeenCalledExactlyOnceWith({ type: "returned", outcome: "review" }, p.location.origin);
    expect(child.engine.goTo).not.toHaveBeenCalled();
    expect(reads(child)).toHaveLength(0);
  });

  it("reports the minted attempt when tab storage cannot save a full-page return", async () => {
    const tab = new TabStorage();
    vi.spyOn(tab, "setItem").mockImplementation(() => { throw new Error("Storage unavailable"); });
    const p = openPage({ tab, delivery: "redirect" });
    const m = p.mount();
    await tap(m);
    expect(p.location.assign).not.toHaveBeenCalled();
    expect(p.at("paypro/mint")).toHaveLength(1);
    const [report] = p.at("paypro/technical-failure");
    expect(p.at("paypro/technical-failure")).toHaveLength(1);
    expect(report!.body).toMatchObject({
      quote_id: quote, attempt_id: p.at("paypro/mint")[0]!.body.attempt_id, reason: "session_unavailable",
    });
    expect(m.fail).toHaveBeenCalledExactlyOnceWith("technical");
    expect(m.success).not.toHaveBeenCalled();
  });

  it("can still confirm an iframe purchase when tab storage cannot save the attempt", async () => {
    const tab = new TabStorage();
    vi.spyOn(tab, "setItem").mockImplementation(() => { throw new Error("Storage unavailable"); });
    const p = openPage({ tab });
    const m = p.mount();
    const frame = await openFrame(m);
    frame.dispatchFrame("load");
    p.backend.status = paid();
    await advance(3_000);
    expect(m.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ transactionId: "paypro_" + order }));
    expect(m.fail).not.toHaveBeenCalled();
    expect(p.at("paypro/technical-failure")).toHaveLength(0);
  });

  it("resumes a full-page return once after a matching checkout mounts and removes only its return parameters", async () => {
    const p = openPage({ delivery: "redirect" });
    vi.spyOn(p.engine, "current").mockReturnValue(section - 1);
    const m = p.mount(req, section);
    await tap(m);
    expect(m.el.querySelector("iframe")).toBeNull();
    const mintId = p.at("paypro/mint")[0]!.body.attempt_id;
    expect(p.location.assign).toHaveBeenCalledExactlyOnceWith(providerUrl + "?x-attemptId=" + mintId);
    const href = "https://quote.example/start?utm_source=keep&outcome=quiz&lg_pp_return=1&outcome=waiting&lg_pp_extra=old#checkout";
    const restored = openPage({ href, tab: p.tab, payproAmount: 5200 });
    expect(restored.history.replaceState).toHaveBeenCalledTimes(1);
    expect(restored.location.href).toBe("https://quote.example/start?utm_source=keep&outcome=quiz#checkout");
    expect(restored.engine.goTo).toHaveBeenCalledExactlyOnceWith(section);
    restored.backend.status = paid();
    const other = restored.mount({ ...req, planId: "another-product" });
    await advance(6_000);
    expect(reads(restored)).toHaveLength(0);
    expect(other.success).not.toHaveBeenCalled();
    const otherList = restored.mount({ ...req, priceListId: undefined });
    await advance();
    expect(reads(restored)).toHaveLength(0);
    expect(otherList.success).not.toHaveBeenCalled();
    const otherSection = restored.mount(req, section + 1);
    await advance();
    expect(restored.engine.current()).toBe(section);
    expect(reads(restored)).toHaveLength(0);
    expect(otherSection.success).not.toHaveBeenCalled();
    const resumed = restored.mount(req, section);
    await advance(3_000);
    expect(resumed.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ transactionId: "paypro_" + order, amount: 14.5 }));
    expect(restored.moments.find(event => event.name === "purchase")?.props.amount).toBe(14.5);
    expect(restored.at("paypro/mint")).toHaveLength(0);
    const repeated = openPage({ href, tab: p.tab });
    const duplicate = repeated.mount();
    repeated.backend.status = paid();
    await advance(6_000);
    expect(repeated.engine.goTo).not.toHaveBeenCalled();
    expect(reads(repeated)).toHaveLength(0);
    expect(duplicate.success).not.toHaveBeenCalled();
  });

  it("returns from a cross-site POST with an oversized attribution query and confirms the purchase", async () => {
    const destination = new URL(quoteUrl);
    destination.searchParams.set("utm_campaign", "a".repeat(5000));
    destination.searchParams.set("outcome", "quiz");
    destination.hash = "";
    const p = openPage({ delivery: "redirect", href: destination.href });
    p.cookies.push("lg_pp_ret=/an-older-quote");
    await tap(p.mount());
    const cookie = p.cookies.at(-1)!.split(";")[0]!;
    expect(cookie).toBe("lg_pp_ret=/start");
    expect(p.location.assign).toHaveBeenCalledTimes(1);
    const path = "/lg/dyn/pay/paypro/return";
    const app = new Hono<{ Bindings: Env }>().post(path, returnHandler);
    const result = await app.request(new URL(path, destination), {
      method: "POST", headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" }, body: "ORDER_STATUS=Processed",
    });
    expect(result.status).toBe(303);
    expect(result.headers.get("Location")).toBe("/start?lg_pp_return=1&outcome=completed");
    const restored = openPage({ tab: p.tab, href: new URL(result.headers.get("Location")!, destination).href });
    destination.searchParams.delete("lg_pp_stale");
    expect(restored.location.href).toBe(destination.href);
    restored.backend.status = paid();
    const resumed = restored.mount();
    await advance();
    expect(resumed.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ transactionId: "paypro_" + order }));
    expect(resumed.fail).not.toHaveBeenCalled();
    expect(restored.at("paypro/mint")).toHaveLength(0);
  });

  it("reports an unavailable redirect session when a long return query cannot be saved", async () => {
    const tab = new TabStorage();
    const setItem = tab.setItem.bind(tab);
    vi.spyOn(tab, "setItem").mockImplementation((key, value) => {
      if (value.length > 4096) throw new Error("Tab storage full");
      setItem(key, value);
    });
    const p = openPage({ tab, delivery: "redirect", href: "https://quote.example/start?utm_campaign=" + "a".repeat(5000) });
    const m = p.mount();
    await tap(m);
    expect(p.location.assign).not.toHaveBeenCalled();
    expect(p.at("paypro/technical-failure").map(call => call.body.reason)).toEqual(["session_unavailable"]);
    expect(m.fail).toHaveBeenCalledExactlyOnceWith("technical");
  });

  it.each(["load_failure", "timeout", "catalog_unconfigured"])("reports %s once for the same attempt and calls the original failure callback", async reason => {
    const p = openPage(reason === "catalog_unconfigured"
      ? { mintError: { status: 503, code: "CATALOG_UNCONFIGURED" } } : {});
    const m = p.mount();
    if (reason === "catalog_unconfigured") await tap(m);
    else {
      const frame = await openFrame(m);
      if (reason === "timeout") {
        await advance(14_999);
        expect(p.at("paypro/technical-failure")).toHaveLength(0);
        await advance(1);
      } else {
        frame.dispatchFrame("error");
        frame.dispatchFrame("error");
      }
      await advance();
      p.returned(frame, "completed");
      frame.dispatchFrame("error");
    }
    p.backend.status = paid();
    await advance(125_000);
    const reports = p.at("paypro/technical-failure");
    expect(reports).toHaveLength(1);
    expect(reports[0]!.body).toMatchObject({ quote_id: quote, attempt_id: p.at("paypro/mint")[0]!.body.attempt_id, reason });
    expect(reports[0]!.method).toBe("POST");
    expect(reports[0]!.headers.get("authorization")).toBe("Bearer fixture-account-access");
    expect(p.moments.filter(event => event.name === "payment_form_failed")).toEqual([
      { name: "payment_form_failed", props: expect.objectContaining({ provider: "paypro", reason }) },
    ]);
    expect(m.fail).toHaveBeenCalledExactlyOnceWith("technical");
    expect(m.success).not.toHaveBeenCalled();
  });

  it("lets the buyer report a refused checkout frame without charging or reporting twice", async () => {
    const p = openPage();
    const m = p.mount();
    const frame = await openFrame(m);
    frame.dispatchFrame("load");
    const escape = button(m.el, /checkout not showing/i);
    escape.click();
    frame.dispatchFrame("error");
    await advance(16_000);
    const reports = p.at("paypro/technical-failure");
    expect(reports).toHaveLength(1);
    expect(reports[0]!.body.attempt_id).toBe(p.at("paypro/mint")[0]!.body.attempt_id);
    expect(["load_failure", "checkout_unavailable"]).toContain(reports[0]!.body.reason);
    expect(p.moments.filter(event => event.name === "payment_form_failed")).toEqual([
      { name: "payment_form_failed", props: expect.objectContaining({ provider: "paypro", reason: reports[0]!.body.reason }) },
    ]);
    expect(m.fail).toHaveBeenCalledExactlyOnceWith("technical");
    expect(m.success).not.toHaveBeenCalled();
    expect(p.at("paypro/mint")).toHaveLength(1);
  });

  it.each([
    ["paid", true], ["declined", true], ["paid", false], ["declined", false],
  ] as const)("hands the original callbacks and signed offer to a %s card fallback (emit moments %s)", async (card, emit) => {
    const config: Options = { fallback: true, card };
    const p = openPage(config);
    const m = p.mount(emit ? req : { ...req, emit_moments: false });
    const frame = await openFrame(m);
    frame.dispatchFrame("error");
    frame.dispatchFrame("error");
    await advance();
    const prepares = p.at("prepare");
    // The opening, the price reading at the press, then the card fallback.
    expect(prepares.map(call => call.body.use_fallback)).toEqual([undefined, undefined, true]);
    expect(prepares[2]!.body).toMatchObject({ ...selection, use_fallback: true });
    expect(m.el.textContent).toContain("19.00");
    expect(m.fail).not.toHaveBeenCalled();
    expect(p.at("stripe/intent")).toHaveLength(0);
    await tap(m);
    expect(p.at("stripe/intent")).toHaveLength(1);
    expect(p.at("stripe/intent")[0]!.body).toMatchObject({ ...selection, use_fallback: true });
    if (card === "paid") {
      expect(m.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        transactionId: "sub_card_fallback", amount: 19, provider: "stripe", paymentMethod: "card",
      }));
      expect(m.fail).not.toHaveBeenCalled();
    } else {
      expect(m.fail).toHaveBeenCalledExactlyOnceWith("declined");
      expect(m.success).not.toHaveBeenCalled();
      if (!emit) {
        config.card = "paid";
        button(m.el, /try again/i).click();
        await tap(m);
        expect(m.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
          transactionId: "sub_card_fallback", provider: "stripe", paymentMethod: "card",
        }));
        expect(m.fail).toHaveBeenCalledTimes(1);
      }
    }
    if (!emit) expect(p.moments).toEqual([]);
    expect(p.at("paypro/technical-failure")).toHaveLength(1);
    expect(p.at("paypro/mint")).toHaveLength(1);
  });

  it.each(["paid", "declined"] as const)("delivers a submitted fallback card's %s result after L9 replaces the checkout", async card => {
    let release!: () => void;
    const cardConfirmGate = new Promise<void>(resolve => { release = resolve; });
    const p = openPage({ fallback: true, card, cardConfirmGate });
    const original = p.mount();
    const frame = await openFrame(original);
    frame.dispatchFrame("error");
    await tap(original);
    expect(p.confirmCard).toHaveBeenCalledTimes(1);
    original.el.remove();
    const replacement = p.mount({ ...req, priceListId: undefined });
    await advance();
    release();
    await advance();
    if (card === "paid") {
      expect(original.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ transactionId: "sub_card_fallback" }));
      expect(original.fail).not.toHaveBeenCalled();
    } else {
      expect(original.fail).toHaveBeenCalledExactlyOnceWith("declined");
      expect(original.success).not.toHaveBeenCalled();
    }
    expect(replacement.success).not.toHaveBeenCalled();
    expect(replacement.fail).not.toHaveBeenCalled();
    expect(p.at("stripe/intent")).toHaveLength(1);
    expect(p.at("paypro/technical-failure")).toHaveLength(1);
  });

  it("leaves both checkout callbacks idle when the replaced fallback fails before card confirmation", async () => {
    let resolveIntent!: (reply: Response) => void;
    const cardIntentGate = new Promise<Response>(resolve => { resolveIntent = resolve; });
    const p = openPage({ fallback: true, cardIntentGate });
    const original = p.mount();
    const frame = await openFrame(original);
    frame.dispatchFrame("error");
    await tap(original);
    expect(p.at("stripe/intent")).toHaveLength(1);
    original.el.remove();
    const replacement = p.mount({ ...req, priceListId: undefined });
    resolveIntent(Response.json({ error: { code: "INTENT_UNAVAILABLE" } }, { status: 503 }));
    await advance();
    expect(p.confirmCard).not.toHaveBeenCalled();
    expect(original.success).not.toHaveBeenCalled();
    expect(original.fail).not.toHaveBeenCalled();
    expect(replacement.success).not.toHaveBeenCalled();
    expect(replacement.fail).not.toHaveBeenCalled();
  });

  it.each([false, true])("finalizes the fallback card's bank proof after the original sale expires (settings retry %s)", async retry => {
    const p = openPage({ card: "bank", fallback: true, mintError: { status: 503, code: "ELIGIBILITY_UNAVAILABLE" } });
    const m = p.mount();
    await tap(m);
    await tap(m);
    const confirm = p.confirmCard.mock.calls[0]![0];
    const returnUrl = new URL(confirm.confirmParams.return_url);
    returnUrl.searchParams.set("redirect_status", "succeeded");
    p.navigation.dispatchEvent(Object.assign(new Event("navigate"), { navigationType: "push", userInitiated: false,
      destination: { url: "https://hooks.stripe.com/redirect/authenticate" } }));
    p.events.dispatchEvent(new Event("pagehide"));
    const restored = openPage({ href: returnUrl.href, fallback: true, tab: p.tab, saleExpired: true });
    restored.backend.failNextPrepare = retry;
    expect(restored.engine.goTo).toHaveBeenCalledExactlyOnceWith(section);
    const resumed = restored.mount({ ...req, priceListId: undefined, ticket: "new-ticket-without-sale", amountCents: 5200 });
    await advance();
    if (retry) {
      expect(resumed.fail).toHaveBeenCalledExactlyOnceWith("technical");
      expect(restored.at("stripe/finalize")).toHaveLength(0);
      button(resumed.el, /try again/i).click();
      await advance();
    }
    expect(restored.at("prepare")).toHaveLength(retry ? 2 : 1);
    for (const call of restored.at("prepare")) {
      expect(call.body).toEqual({ quote_id: quote, offer_id: fallback.offerId, product_id: fallback.productId, returning: true });
    }
    expect(restored.at("paypro/mint")).toHaveLength(0);
    expect(restored.at("stripe/intent")).toHaveLength(0);
    expect(restored.at("stripe/finalize").map(call => call.body)).toEqual([{
      quote_id: quote, attempt_id: p.at("stripe/intent")[0]!.body.attempt_id,
      subscription_id: "sub_card_fallback", finalize_token: "fixture-proof",
    }]);
    expect(resumed.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ provider: "stripe", transactionId: "sub_card_fallback" }));
    expect(resumed.fail).toHaveBeenCalledTimes(retry ? 1 : 0);
  });
});
