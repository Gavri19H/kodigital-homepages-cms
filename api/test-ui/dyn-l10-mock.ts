import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { Page } from "@playwright/test";

const port = Number(process.env.PW_L10_MOCK_PORT ?? 8790);
export const L10_MOCK_BASE = `http://127.0.0.1:${port}`;
export const L10_LTV_URL = L10_MOCK_BASE + "/ltv/segments.json";
export const L10_LTV_VERSION = "l10-fixture-v1";
function newProfile() {
  const id = randomBytes(12).toString("hex");
  return { id, email: `buyer-${id}@l10.e2e.test` };
}
export const L10_PROFILE = newProfile();
export const L10_ACCOUNT_TOKEN = "test-l10-account-token";
export const FIRST_CHARGE_CENTS = 599;

const weekly = { type: "weekly", interval: "week", currency: "usd", status: "active" };
const renewal = {
  ...weekly, _id: "100000000000000000000002", name: "Join four weeks", category: "join",
  price: 2499, firstChargePrice: 1299, stripePriceId: "price_l10_renewal", intervalCount: 4,
  metadata: { plan_type: "4_week", funnel: "join" },
};
export const L10_PLANS = {
  primary: {
    ...weekly, _id: "100000000000000000000001", name: "Join one week", category: "join",
    price: 799, stripePriceId: "price_l10_week", intervalCount: 1, transitionsTo: renewal._id,
    metadata: { plan_type: "trial_1_week", funnel: "join" },
  },
  renewal,
  special: {
    ...weekly, _id: "100000000000000000000003", name: "Weekly coaching", category: "special",
    price: 999, stripePriceId: "price_l10_coaching", intervalCount: 1,
  },
  feature_unlock: {
    _id: "100000000000000000000004", name: "Sleep reset", category: "feature_unlock",
    type: "one_time", interval: "once", intervalCount: 1, currency: "usd", status: "active",
    price: 499, stripePriceId: "price_l10_unlock",
  },
};

type Fields = Record<string, unknown>;
type Reply = [status: number, payload: unknown];
export interface MockRequest {
  method: string;
  path: string;
  query: Fields;
  body: Fields;
  headers: Record<string, string>;
  stripeAuthorizationMatches: boolean;
}

function formFields(params: URLSearchParams): Fields {
  const fields: Fields = Object.create(null);
  for (const [key, value] of params) {
    const prior = fields[key];
    fields[key] = prior === undefined ? value : ([] as unknown[]).concat(prior, value);
  }
  return fields;
}

async function requestBody(request: IncomingMessage): Promise<Fields> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  return request.headers["content-type"]?.includes("application/json")
    ? JSON.parse(raw)
    : formFields(new URLSearchParams(raw));
}

const sensitive = /authorization|cookie|secret|token|signature|[-_]sig$|(?:signing|api)[-_]?key/i;
function publicValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(publicValue);
  if (value && typeof value === "object") return redact(value as Fields);
  if (typeof value === "string" && /^https?:\/\//i.test(value)) {
    // Redirects can put client secrets or signed checkout parameters in the Referer.
    const url = new URL(value);
    return url.origin + url.pathname;
  }
  return value;
}
function redact(fields: Fields): Fields {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) =>
    [key, sensitive.test(key) ? "[redacted]" : publicValue(value)]));
}

function metadata(body: Fields): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [field, value] of Object.entries(body)) {
    const match = /^metadata\[([^\]]+)\]$/.exec(field);
    if (match && typeof value === "string") result[match[1]!] = value;
  }
  return result;
}

function publication() {
  // Span UTC midnight so a checkout begun before midnight can finalize afterwards.
  const now = Date.now();
  const dates = [-1, 0, 1].map(offset => new Date(now + offset * 86_400_000).toISOString().slice(0, 10));
  const day = { future_cash: [12.25, 5.5], first_payment_deduction_rate: 0.04, renewal_deduction_rate: 0.05 };
  const days = Object.fromEntries(dates.map(date => [date, day]));
  return {
    status: "ok", version: L10_LTV_VERSION, model: "model1", data_version: "l10-data-v1",
    generated_at: new Date(now).toISOString(), model_key_version: "mk-v1", provider_map_version: "pm-v1",
    regime_start: "2020-01-01", calendar_year_days: 365, money_basis: "pre_fee", money_definition_version: "v1",
    purchase_day_timezone: "UTC", horizon_months: 13, valid_from: dates[0], valid_to: dates[2],
    fx_rates_to_usd: { USD: 1 }, paypro_payout_ratio: 0.65,
    keys: Object.fromEntries(["B", "C", "D"].map(model_key => [
      model_key + "|stripe", { model_key, store: "stripe", attach_probability: 0.12, days },
    ])),
  };
}

const list = (data: unknown[]) => ({ object: "list", has_more: false, data });
const missing: Reply = [404, { error: { code: "resource_missing" } }];
const paymentMethod = { id: "pm_test", object: "payment_method", type: "card", card: { funding: "credit" } };
const seconds = () => Math.floor(Date.now() / 1000);
const testId = (prefix: string, size: number) => size === 0 ? prefix + "_test" : prefix + "_test_" + (size + 1);

function newIntent(id: string, amount: number, customer: string) {
  const isSetup = id.startsWith("seti_");
  return {
    id, object: isSetup ? "setup_intent" : "payment_intent", client_secret: id + "_secret_l10",
    amount, amount_received: 0, currency: "usd", customer, status: "requires_confirmation",
    payment_method: paymentMethod.id, metadata: {} as Record<string, string>,
  };
}
type Intent = ReturnType<typeof newIntent>;
interface Subscription {
  id: string;
  customer: string;
  price: string;
  intent: Intent;
  created: number;
  metadata: Record<string, string>;
  schedule: string | null;
  defaultPaymentMethod: string | null;
  savePaymentMethod: boolean;
  canceled: boolean;
}

function subscriptionObject(sub: Subscription, expandPaymentMethod = false) {
  const { id, customer, intent, created, schedule } = sub;
  const paid = intent.status === "succeeded";
  const setup = intent.object === "setup_intent";
  const payment = { type: "payment_intent", payment_intent: intent.id };
  const savedMethod = sub.defaultPaymentMethod ?? (paid && sub.savePaymentMethod ? intent.payment_method : null);
  return {
    id, object: "subscription", customer, created, currency: "usd", metadata: sub.metadata, schedule,
    status: sub.canceled ? "canceled" : paid || setup ? "active" : "incomplete",
    default_payment_method: savedMethod === paymentMethod.id && expandPaymentMethod ? paymentMethod : savedMethod,
    items: list([{ id: "si_" + id, price: { id: sub.price, unit_amount: intent.amount, currency: "usd" } }]),
    pending_setup_intent: setup ? intent : null,
    // Clover places the initial PaymentIntent under invoice.payments.data[].payment.
    latest_invoice: {
      id: "in_" + id, object: "invoice", subscription: id, currency: "usd", created,
      status: paid ? "paid" : "open", paid, total: intent.amount, amount_due: intent.amount,
      amount_paid: intent.amount_received,
      confirmation_secret: setup ? null : { type: "payment_intent", client_secret: intent.client_secret },
      payments: list(setup ? [] : [{ payment }]),
    },
  };
}

type IntentOperation = "read" | "succeed" | "decline";

class StripeAccount {
  private customer?: { id: string; object: string; email: string; metadata: Record<string, string>; invoice_settings: Fields };
  private subscriptions = new Map<string, Subscription>();
  private intents = new Map<string, Intent>();
  private coupons = new Map([["coupon_l10_weekly", L10_PLANS.primary.price - FIRST_CHARGE_CENTS]]);
  private schedules = new Map<string, { id: string; subscription: string; phases: Fields[] }>();
  private replies = new Map<string, Reply>();

  paidInvoiceCents() {
    const last = [...this.subscriptions.values()].at(-1);
    return last && subscriptionObject(last).latest_invoice.amount_paid;
  }

  paidPrimary() {
    return [...this.subscriptions.values()].find(sub =>
      !sub.canceled && sub.intent.status === "succeeded" && sub.customer === this.customer?.id);
  }

  hasSavedCard() {
    const sub = this.paidPrimary();
    return !!sub && (subscriptionObject(sub).default_payment_method === paymentMethod.id ||
      this.customer?.invoice_settings.default_payment_method === paymentMethod.id);
  }

  browserIntent(operation: IntentOperation, secret: string) {
    const intent = [...this.intents.values()].find(entry => entry.client_secret === secret);
    if (!intent) return { error: { code: "resource_missing", message: "Unknown test intent." } };
    if (operation === "decline") {
      intent.status = "requires_payment_method";
      return { error: { type: "card_error", code: "card_declined", decline_code: "generic_decline", message: "Your card was declined." } };
    }
    if (operation === "succeed") {
      intent.status = "succeeded";
      intent.amount_received = intent.amount;
    }
    return intent.object === "setup_intent" ? { setupIntent: intent } : { paymentIntent: intent };
  }

  private createSubscription(body: Fields): Reply {
    const price = String(body["items[0][price]"] ?? "");
    const plan = Object.values(L10_PLANS).find(item => item.stripePriceId === price);
    if (!plan) return missing;
    const coupon = body["discounts[0][coupon]"] ?? body.coupon;
    const discount = coupon ? this.coupons.get(String(coupon)) : 0;
    if (discount === undefined) return missing;
    const amount = Math.max(0, plan.price - discount);
    const customer = String(body.customer);
    if (customer !== this.customer?.id) return missing;
    const intent = newIntent(testId(amount === 0 ? "seti" : "pi", this.intents.size), amount, customer);
    this.intents.set(intent.id, intent);
    const id = testId("sub", this.subscriptions.size);
    const sub = {
      id, customer, price, intent, created: seconds(), metadata: metadata(body), schedule: null, canceled: false,
      defaultPaymentMethod: typeof body.default_payment_method === "string" ? body.default_payment_method : null,
      savePaymentMethod: body["payment_settings[save_default_payment_method]"] === "on_subscription",
    };
    this.subscriptions.set(id, sub);
    return [200, subscriptionObject(sub)];
  }

  handle(method: string, url: URL, body: Fields, idempotencyKey?: string): Reply {
    const path = url.pathname.slice("/stripe/v1/".length);
    const key = method === "POST" && idempotencyKey ? path + "/" + idempotencyKey : undefined;
    if (key && this.replies.has(key)) return this.replies.get(key)!;
    const reply = this.route(method, path, url.searchParams, body);
    if (key && reply[0] === 200) this.replies.set(key, reply);
    return reply;
  }

  private route(method: string, path: string, query: URLSearchParams, body: Fields): Reply {
    const [resource, id] = path.split("/");
    switch (resource) {
      case "customers": {
        if (method === "GET" && id === "search") {
          return [200, { ...list(this.customer ? [this.customer] : []), object: "search_result" }];
        }
        if (method === "POST" && !id) {
          this.customer = { id: "cus_test", object: "customer", email: String(body.email), metadata: metadata(body), invoice_settings: {} };
        } else if (!this.customer || id !== this.customer.id) return missing;
        if (method === "POST") {
          Object.assign(this.customer.metadata, metadata(body));
          const pm = body["invoice_settings[default_payment_method]"];
          if (pm) this.customer.invoice_settings.default_payment_method = pm;
        }
        return [200, this.customer];
      }
      case "subscriptions": {
        if (method === "POST" && !id) return this.createSubscription(body);
        if (method === "GET" && !id) {
          const rows = [...this.subscriptions.values()].map(sub => subscriptionObject(sub));
          return [200, list(rows.filter(row =>
            (!query.has("customer") || row.customer === query.get("customer")) &&
            (!query.has("status") || query.get("status") === "all" || query.get("status") === row.status)))];
        }
        const sub = this.subscriptions.get(id ?? "");
        if (!sub) return missing;
        if (method === "DELETE") sub.canceled = true;
        if (method === "POST") {
          Object.assign(sub.metadata, metadata(body));
          if (typeof body.default_payment_method === "string") sub.defaultPaymentMethod = body.default_payment_method;
        }
        const expandPaymentMethod = [...query].some(([key, value]) => key.startsWith("expand") && value === "default_payment_method");
        return [200, subscriptionObject(sub, expandPaymentMethod)];
      }
      case "coupons": {
        const couponId = String(id ?? body.id ?? testId("coupon", this.coupons.size));
        if (method === "POST") this.coupons.set(couponId, Number(body.amount_off));
        if (!this.coupons.has(couponId)) return missing;
        return [200, { object: "coupon", id: couponId, valid: true, duration: "once", currency: "usd", amount_off: this.coupons.get(couponId) }];
      }
      case "subscription_schedules": {
        if (method === "GET" && !id) return [200, list([...this.schedules.values()])];
        if (method === "POST" && !id) {
          const sub = this.subscriptions.get(String(body.from_subscription));
          if (!sub) return missing;
          const schedule = { id: testId("sub_sched", this.schedules.size), subscription: sub.id, phases: [{ start_date: sub.created }] };
          this.schedules.set(schedule.id, schedule);
          sub.schedule = schedule.id;
          return [200, schedule];
        }
        const schedule = this.schedules.get(id ?? "");
        if (!schedule) return missing;
        if (method === "POST") schedule.phases = [0, 1].map(i => ({
          items: [{ price: body[`phases[${i}][items][0][price]`] }],
          metadata: { phase_type: body[`phases[${i}][metadata][phase_type]`] },
        }));
        return [200, schedule];
      }
      case "payment_intents": {
        if (method === "POST" && !id) {
          const intent = newIntent(testId("pi", this.intents.size), Number(body.amount), String(body.customer));
          intent.metadata = metadata(body);
          this.intents.set(intent.id, intent);
          return [200, intent];
        }
        const intent = this.intents.get(id ?? "");
        if (!intent) return missing;
        if (method === "POST") Object.assign(intent.metadata, metadata(body));
        return [200, intent];
      }
      case "payment_methods":
        return method === "GET" && id === paymentMethod.id ? [200, paymentMethod] : missing;
      default: return missing;
    }
  }
}

interface PayProOrder {
  orderId: string;
  attemptId: string | null;
  planId: string;
  kind: "primary" | "upsell";
  at: string;
}

class AppAccount {
  private orders: PayProOrder[] = [];

  payProPurchase(params: URLSearchParams) {
    const planId = params.get("x-planId");
    if (!planId) throw new Error("Missing PayPro checkout plan.");
    const orderId = String(10001 + this.orders.length);
    this.orders.push({
      orderId, planId, attemptId: params.get("x-attemptId"), at: new Date().toISOString(),
      kind: params.get("x-kind") === "upsell" ? "upsell" : "primary",
    });
    return orderId;
  }

  handle(method: string, url: URL, headers: IncomingMessage["headers"], body: Fields, stripe: StripeAccount): Reply {
    if (method === "GET" && url.pathname === "/app/stripe/plans") {
      if (url.searchParams.get("resolveCountry") === "1") return [200, { countryCode: "US" }];
      const plans = Object.values(L10_PLANS).filter(plan =>
        (!url.searchParams.has("category") || plan.category === url.searchParams.get("category")) &&
        (!url.searchParams.has("type") || plan.type === url.searchParams.get("type")));
      return [200, { success: true, data: plans.map(plan => ({ ...plan, displayName: plan.name })) }];
    }
    if (method === "POST" && url.pathname === "/app/billing/paypro/technical-failure") {
      return headers["x-internal-api-key"] ? [200, { success: true }] : [401, { success: false }];
    }
    if (headers.authorization !== "Bearer " + L10_ACCOUNT_TOKEN) return [401, { success: false }];
    switch (method + " " + url.pathname) {
      case "GET /app/users/profile":
        return [200, { success: true, data: { user: L10_PROFILE } }];
      case "GET /app/stripe/subscription/status": {
        const primary = this.orders.find(order => order.kind === "primary");
        const special = this.orders.find(order => order.kind === "upsell");
        const toSubscription = (order?: PayProOrder) => order ? {
          planId: order.planId, provider: "payproglobal", providerOrderId: order.orderId, status: "active", createdAt: order.at,
        } : null;
        const stripePrimary = stripe.paidPrimary();
        const primarySubscription = toSubscription(primary) ?? (stripePrimary ? {
          planId: stripePrimary.metadata.planId, provider: "stripe", providerSubscriptionId: stripePrimary.id, status: "active",
        } : null);
        return [200, { success: true, data: {
          hasPrimarySubscription: !!primarySubscription, isPremium: !!primarySubscription, pendingPayproOrder: null,
          primarySubscription, specialSubscription: toSubscription(special),
          payproOrderOutcomes: [], payproMonetaryReceipts: this.orders.map(({ orderId, attemptId, at }) => ({ orderId, attemptId, at, applied: true })),
        } }];
      }
      case "POST /app/stripe/subscription/special":
        if (body.planId !== L10_PLANS.special._id) return missing;
        if (!stripe.hasSavedCard()) return [402, { success: false, message: "No saved card." }];
        return [200, { success: true, data: { subscriptionId: "sub_coaching", appliedDiscount: 0, firstChargeAmount: ((L10_PLANS.special as { firstChargePrice?: number }).firstChargePrice ?? L10_PLANS.special.price) / 100 } }];
      case "POST /app/stripe/payment/feature-unlock":
        if (body.planId !== L10_PLANS.feature_unlock._id) return missing;
        if (!stripe.hasSavedCard()) return [402, { success: false, message: "No saved card." }];
        return [200, { success: true, data: { paymentIntentId: "pi_unlock", status: "succeeded" } }];
      default: return missing;
    }
  }
}

export async function startL10Mock() {
  let stripe = new StripeAccount();
  let app = new AppAccount();
  let expectedAuthorization: string | undefined;
  const requests: MockRequest[] = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", L10_MOCK_BASE);
    const path = url.pathname;
    const method = req.method ?? "GET";
    const send = ([code, data]: Reply) => {
      res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(code === 204 ? undefined : JSON.stringify(data));
    };
    try {
      if (method === "GET" && path === "/__requests") return send([200, requests]);
      if (method === "POST" && path === "/__reset") {
        requests.length = 0;
        Object.assign(L10_PROFILE, newProfile());
        stripe = new StripeAccount();
        app = new AppAccount();
        expectedAuthorization = undefined;
        return send([204, null]);
      }
      const body = await requestBody(req);
      requests.push({
        method, path, query: redact(formFields(url.searchParams)), body: redact(body),
        headers: redact(Object.fromEntries(Object.entries(req.headers).map(([name, value]) =>
          [name, Array.isArray(value) ? value.join(", ") : value]))) as Record<string, string>,
        stripeAuthorizationMatches: path.startsWith("/stripe/v1/") && expectedAuthorization !== undefined &&
          req.headers.authorization === expectedAuthorization,
      });
      if (path.startsWith("/app/") || path === "/ltv/segments.json") {
        res.setHeader("access-control-allow-origin", "*");
        res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
        res.setHeader("access-control-allow-headers", "authorization, content-type, x-idempotency-key");
        res.setHeader("access-control-allow-private-network", "true");
        if (method === "OPTIONS") return send([204, null]);
      }
      if (path.startsWith("/app/")) return send(app.handle(method, url, req.headers, body, stripe));
      if (method === "GET" && path === "/ltv/segments.json") return send([200, publication()]);
      if (path.startsWith("/stripe/v1/")) {
        if (!expectedAuthorization || req.headers.authorization !== expectedAuthorization) {
          return send([401, { error: { code: "invalid_api_key" } }]);
        }
        const key = req.headers["idempotency-key"];
        return send(stripe.handle(method, url, body, typeof key === "string" ? key : undefined));
      }
      send(missing);
    } catch {
      send([400, { error: "Invalid mock request." }]);
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    close: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
    expectStripeKey(key: string) { expectedAuthorization = "Bearer " + key; },
    paidInvoiceCents: () => stripe.paidInvoiceCents(),
    browserIntent: (operation: IntentOperation, secret: string) => stripe.browserIntent(operation, secret),
    payProPurchase: (url: URL) => app.payProPurchase(url.searchParams),
  };
}

// Serve a script, so early injection of Stripe.js remains observable on the browser network.
export const stripeJs = `
window.__L10_ELEMENT_MOUNTS__ ??= [];
window.Stripe = function Stripe(pk) {
  const secrets = new WeakMap();
  function createElement(kind, options) {
    if (kind !== "payment" && kind !== "expressCheckout") throw new Error("Unexpected Stripe Element");
    const applePayAvailable = kind === "expressCheckout" && options?.paymentMethods?.applePay !== "never";
    const listeners = new Map();
    const fire = (name, detail) => (listeners.get(name) ?? []).forEach(listener => listener(detail));
    return {
      on(name, listener) {
        // Stripe.js Element events the checkout listens to; availablepaymentmethodschange is the Express Checkout
        // Element's availability event and also fires on its first render.
        if (!["ready", "loaderror", "confirm", "change", "availablepaymentmethodschange"].includes(name)) {
          throw new Error("Unexpected Stripe Element event");
        }
        if (!listeners.has(name)) listeners.set(name, []);
        listeners.get(name).push(listener);
      },
      mount(target) {
        const host = typeof target === "string" ? document.querySelector(target) : target;
        const root = document.createElement("div");
        root.className = "__PrivateStripeElement";
        root.dataset.l10Element = kind;
        window.__L10_ELEMENT_MOUNTS__.push(kind);
        if (applePayAvailable) {
          const applePay = document.createElement("button");
          applePay.type = "button";
          applePay.textContent = "Apple Pay";
          applePay.addEventListener("click", () => fire("confirm", { expressPaymentType: "apple_pay" }));
          root.append(applePay);
        } else if (kind === "payment") {
          root.textContent = "Test card ending in 4242";
        }
        host.append(root);
        setTimeout(() => {
          fire("ready", kind === "expressCheckout" ? { availablePaymentMethods: { applePay: applePayAvailable } } : {});
          if (kind === "expressCheckout") fire("availablepaymentmethodschange", { paymentMethods: {
            applePay: { available: applePayAvailable }, googlePay: { available: false }, paypal: { available: false },
          } });
          if (kind === "payment") fire("change", { complete: true, value: { type: "card" } });
        }, 0);
      },
    };
  }
  async function confirm(opts, prefix) {
    const outcome = window.__L10_FAKE_OUTCOME__ ?? "succeeded";
    const secret = opts.clientSecret ?? secrets.get(opts.elements);
    if (typeof secret !== "string" || !secret.startsWith(prefix)) throw new Error("Wrong intent for this confirmation method.");
    if (outcome === "card_declined") return window.__L10_STRIPE_INTENT__("decline", secret);
    if (outcome !== "succeeded" && outcome !== "requires_action") throw new Error("Unknown test outcome");
    const returnUrl = outcome === "requires_action" ? new URL(opts.confirmParams.return_url, location.href) : null;
    const result = await window.__L10_STRIPE_INTENT__("succeed", secret);
    if (result.error || !returnUrl) return result;
    returnUrl.searchParams.set("payment_intent", "pi_test");
    returnUrl.searchParams.set("payment_intent_client_secret", secret);
    returnUrl.searchParams.set("redirect_status", "succeeded");
    location.assign(returnUrl.href);
    // Redirecting Stripe.js never resumes the pre-navigation confirmation handler.
    return new Promise(() => {});
  }
  return {
    elements(opts) {
      const elements = { create: createElement, submit: async () => ({}) };
      secrets.set(elements, opts?.clientSecret);
      return elements;
    },
    async createPaymentMethod({ elements }) {
      if (!secrets.has(elements)) throw new Error("Expected the mounted Elements instance.");
      return { paymentMethod: { id: "pm_test", card: { funding: "credit" } } };
    },
    confirmPayment: opts => confirm(opts, "pi_"),
    confirmSetup: opts => confirm(opts, "seti_"),
    retrievePaymentIntent: async secret => {
      if (!secret.startsWith("pi_")) throw new Error("Expected a PaymentIntent client secret.");
      return window.__L10_STRIPE_INTENT__("read", secret);
    },
  };
};
`;

export async function installStripeStub(page: Page, mock: Awaited<ReturnType<typeof startL10Mock>>): Promise<void> {
  // Synthetic account traffic stays on loopback. The two hosted origins are fulfilled below.
  await page.route(/^https?:\/\//, route => {
    const { hostname } = new URL(route.request().url());
    return hostname === "127.0.0.1" || hostname.endsWith(".e2e.test") ? route.continue() : route.abort();
  });
  await page.exposeFunction("__L10_STRIPE_INTENT__", mock.browserIntent);
  await page.route("https://js.stripe.com/v3/**", route => route.fulfill({
    contentType: "application/javascript", body: stripeJs,
  }));
  await page.exposeBinding("__L10_PAYPRO_PURCHASE__", ({ frame }) => {
    const url = new URL(frame.url());
    if (url.origin !== "https://store.payproglobal.com") throw new Error("Expected a PayPro checkout.");
    return mock.payProPurchase(url);
  });
  await page.route("https://store.payproglobal.com/**", route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><meta charset="utf-8"><button type="button">Pay with PayPro</button>
      <script>
        document.querySelector('button').onclick = async function () {
          this.disabled = true;
          const orderId = await window.__L10_PAYPRO_PURCHASE__();
          parent.postMessage({ type: 'purchase_completed', orderId }, document.referrer ? new URL(document.referrer).origin : '*');
        };
      </script>`,
  }));
}
