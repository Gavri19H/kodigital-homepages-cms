// Opening harness from dyn-l10-client-addons.test.ts
import { randomUUID } from "node:crypto";
import { createContext, runInContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { LG_DYN_PACKS } from "../../src/public/leadgen/dynamic/packs.generated";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL, GLOBAL_ACCOUNT } from "../../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./mini-dom";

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
  returned?: (result: Fields) => void; autoMount?: boolean;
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
  return { ...mount(options.autoMount), mount, calls, ids, document, location, engineUrl, storage, moments, trace, readyWrites, Stripe,
    elements, nextAction, confirmPayment, retrievePaymentIntent, loadSdk };
}

export { openPage, apiPaths, app };
