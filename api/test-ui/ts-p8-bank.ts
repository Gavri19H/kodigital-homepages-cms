import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { Page } from "@playwright/test";
import { L10_MOCK_BASE } from "./dyn-l10-mock";

// Stand-in card company for ts-p8-price.spec.ts. It listens on this machine only and never knows what the page says:
// it takes its prices from its own catalogue, as Stripe, PayPro and the app do, and writes down every payment it receives.
export type Price = { cents: number; first?: number; currency: string; weeks?: number };
export type Charge = { by: "stripe" | "paypro" | "app"; ref: string; coupon?: string; cents: number; currency: string; told?: string };
type Fields = Record<string, string>;
type Sub = {
  id: string; status: string; customer: string; ref: string; cents: number; currency: string; created: number;
  metadata: Fields; intent: string; schedule: string | null; method: string | null;
};

const hex = () => randomBytes(12).toString("hex");
const list = (data: unknown[]) => ({ object: "list", has_more: false, data });
const card = { id: "pm_test", object: "payment_method", type: "card", card: { funding: "credit" } };
export const BANK_TOKEN = "stand-in-account";

export async function startBank() {
  const prices = new Map<string, Price>();
  const coupons = new Map<string, number>();
  let charges: Charge[] = [];
  let buyer = { id: hex(), email: "buyer@example.com" };
  let customer: { id: string; email: string; metadata: Fields } | undefined;
  let subs: Sub[] = [];
  let intents = new Map<string, { id: string; client_secret: string; status: string; amount: number; amount_received: number; currency: string; metadata: Fields; ref: string; coupon?: string; payment_method: string }>();
  let phases: string[] = [];
  let orders: { orderId: string; planId: string; kind: string; attemptId: string; at: string }[] = [];
  let n = 0;

  const meta = (body: Fields) => Object.fromEntries(Object.entries(body).flatMap(([key, value]) => {
    const name = /^metadata\[(.+)\]$/.exec(key)?.[1];
    return name ? [[name, value]] : [];
  }));
  function intent(amount: number, currency: string, ref: string, coupon?: string, setup = false) {
    const id = (setup ? "seti_" : "pi_") + ++n;
    const row = { id, client_secret: id + "_secret_standin", status: "requires_confirmation", amount, amount_received: 0, currency, metadata: {}, ref, coupon, payment_method: card.id };
    intents.set(id, row);
    return row;
  }
  function settle(row: ReturnType<typeof intent>) {
    row.status = "succeeded";
    row.amount_received = row.amount;
    charges.push({ by: "stripe", ref: row.ref, coupon: row.coupon, cents: row.amount, currency: row.currency });
    for (const sub of subs) if (sub.intent === row.id) { sub.status = "active"; sub.method = card.id; }
    return row;
  }
  function view(sub: Sub) {
    const pay = intents.get(sub.intent);
    const setup = sub.intent.startsWith("seti_");
    const paid = sub.status === "canceled" || pay?.status === "succeeded";
    return {
      id: sub.id, object: "subscription", customer: sub.customer, created: sub.created, currency: sub.currency, metadata: sub.metadata, schedule: sub.schedule,
      status: setup && sub.status === "incomplete" ? "trialing" : sub.status, default_payment_method: sub.method ? card : null,
      items: list([{ id: "si_" + sub.id, price: { id: sub.ref } }]), pending_setup_intent: setup ? pay : null,
      latest_invoice: {
        id: "in_" + sub.id, currency: sub.currency, status: paid || setup ? "paid" : "open", total: sub.cents, amount_paid: paid ? sub.cents : 0,
        billing_reason: "subscription_create", confirmation_secret: setup || !pay ? null : { client_secret: pay.client_secret },
        payments: list(setup || !pay ? [] : [{ payment: { type: "payment_intent", payment_intent: pay.id } }]),
      },
    };
  }

  function stripe(method: string, path: string, query: URLSearchParams, body: Fields): unknown {
    const [kind, id] = path.split("/");
    const post = method === "POST";
    if (kind === "customers") {
      if (id === "search") return list(customer ? [customer] : []);
      if (post && !id) customer = { id: "cus_1", email: body.email ?? "", metadata: meta(body) };
      return customer;
    }
    if (kind === "coupons" && post) {
      const name = "coupon_" + ++n;
      coupons.set(name, Number(body.amount_off));
      return { id: name, amount_off: Number(body.amount_off), currency: body.currency, duration: body.duration };
    }
    if (kind === "subscriptions" && post && !id) {
      const ref = body["items[0][price]"] ?? "";
      const price = prices.get(ref);
      const coupon = body["discounts[0][coupon]"];
      if (!price || coupon && !coupons.has(coupon)) return;
      const free = Number(body.trial_period_days ?? 0) > 0;
      const cents = free ? 0 : price.cents - (coupon ? coupons.get(coupon)! : 0);
      const pay = intent(cents, price.currency, ref, coupon, cents === 0);
      const sub: Sub = {
        id: "sub_" + ++n, status: "incomplete", customer: body.customer ?? "", ref, cents, currency: price.currency,
        created: Math.floor(Date.now() / 1000), metadata: meta(body), intent: pay.id, schedule: null, method: null,
      };
      subs.push(sub);
      if (body.off_session === "true") settle(pay);
      return view(sub);
    }
    if (kind === "subscriptions") {
      if (!id) return list(subs.map(view));
      const sub = subs.find(row => row.id === id);
      if (!sub) return;
      if (method === "DELETE") sub.status = "canceled";
      if (post) Object.assign(sub.metadata, meta(body));
      return view(sub);
    }
    if (kind === "subscription_schedules") {
      if (!post) return list([]);
      if (id) phases = [0, 1].map(i => body[`phases[${i}][items][0][price]`] ?? "");
      return { id: "sub_sched_1", subscription: body.from_subscription, phases: [{ start_date: Math.floor(Date.now() / 1000) }] };
    }
    if (kind === "payment_intents") {
      if (post && !id) {
        const row = intent(Number(body.amount), body.currency ?? "", "amount from the CMS");
        return body.confirm === "true" ? settle(row) : row;
      }
      const row = intents.get(id ?? "");
      if (row && post) Object.assign(row.metadata, meta(body));
      return row;
    }
    if (kind === "payment_methods") return card;
  }

  function app(method: string, path: string, body: Fields): unknown {
    const ok = (data: unknown) => ({ success: true, data });
    if (path === "users/profile") return ok({ user: buyer });
    if (path === "stripe/plans") return ok([]);
    if (path === "stripe/subscription/status") {
      const row = (kind: string) => {
        const order = orders.filter(entry => entry.kind === kind).at(-1);
        return order ? { planId: order.planId, provider: "payproglobal", providerOrderId: order.orderId, status: "active", createdAt: order.at } : null;
      };
      const paid = subs.find(sub => sub.status === "active" && sub.metadata.category === "primary");
      const primarySubscription = row("primary") ?? (paid ? { planId: paid.metadata.planId, provider: "stripe", providerSubscriptionId: paid.id, status: "active" } : null);
      return ok({
        hasPrimarySubscription: !!primarySubscription, isPremium: !!primarySubscription, pendingPayproOrder: null, primarySubscription,
        specialSubscription: row("upsell"), payproOrderOutcomes: [],
        payproMonetaryReceipts: orders.map(({ orderId, attemptId, at }) => ({ orderId, attemptId, at, applied: true })),
      });
    }
    if (method === "POST" && (path === "stripe/subscription/special" || path === "stripe/payment/feature-unlock")) {
      const price = prices.get(body.planId ?? "");
      if (!price) return;
      charges.push({ by: "app", ref: body.planId!, cents: price.cents, currency: price.currency });
      return ok(path.endsWith("special") ? { subscriptionId: "sub_app", firstChargeAmount: price.cents / 100, currency: price.currency }
        : { paymentIntentId: "pi_app", status: "succeeded" });
    }
    if (path.startsWith("billing/")) return ok({});
  }

  function payPro(raw: string) {
    const ask = new URL(raw).searchParams;
    const ref = ask.get("products[1][id]") ?? "";
    const coupon = ask.get("coupon-code-to-add") ?? undefined;
    const price = prices.get(ref);
    const cents = !price ? -1 : coupon ? price.cents - (coupons.get(coupon) ?? 0) : price.first ?? price.cents;
    charges.push({ by: "paypro", ref, coupon, cents, currency: (ask.get("currency") ?? "").toLowerCase(), told: ask.has("mt-total") ? `${ask.get("mt-total")} ${ask.get("mt-cur")}` : undefined });
    const orderId = String(10000 + ++n);
    orders.push({ orderId, planId: ask.get("x-planId") ?? "", kind: ask.get("x-kind") ?? "primary", attemptId: ask.get("x-attemptId") ?? "", at: new Date().toISOString() });
    return orderId;
  }

  async function read(req: IncomingMessage): Promise<Fields> {
    let raw = "";
    for await (const part of req) raw += part;
    return !raw ? {} : req.headers["content-type"]?.includes("json") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
  }
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", L10_MOCK_BASE);
    const method = req.method ?? "GET";
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "authorization, content-type, x-idempotency-key");
    res.setHeader("access-control-allow-private-network", "true");
    if (method === "OPTIONS") { res.writeHead(204).end(); return; }
    const body = await read(req);
    const answer = url.pathname.startsWith("/stripe/v1/") ? stripe(method, url.pathname.slice(11), url.searchParams, body)
      : url.pathname.startsWith("/app/") ? app(method, url.pathname.slice(5), body) : undefined;
    res.writeHead(answer ? 200 : 404, { "content-type": "application/json" });
    res.end(JSON.stringify(answer ?? { error: { code: "resource_missing" } }));
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(Number(new URL(L10_MOCK_BASE).port), "127.0.0.1", resolve); });

  return {
    prices, coupons, close: () => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }),
    charges: () => charges, buyer: () => buyer,
    // What the next period costs: the second phase if the CMS planned one, else the subscription's own price without its coupon.
    renewal: () => prices.get(phases[1] ?? subs.at(-1)?.ref ?? ""),
    newBuyer(paidBefore?: { planId: string; ref: string }) {
      charges = []; subs = []; intents = new Map(); phases = []; orders = [];
      buyer = { id: hex(), email: "buyer@example.com" };
      customer = paidBefore && { id: "cus_1", email: buyer.email, metadata: { userId: buyer.id } };
      if (paidBefore) {
        subs.push({ id: "sub_old", status: "canceled", customer: "cus_1", ref: paidBefore.ref, cents: 1, currency: "usd", created: 1_700_000_000,
          metadata: { userId: buyer.id, category: "primary", planId: paidBefore.planId }, intent: "", schedule: null, method: null });
      }
    },
    async serve(page: Page) {
      await page.route(/^https?:\/\//, route => {
        const { hostname } = new URL(route.request().url());
        return hostname === "127.0.0.1" || hostname.endsWith(".e2e.test") ? route.continue() : route.abort();
      });
      await page.exposeFunction("__BANK__", (secret: string, pay: boolean) => {
        const row = [...intents.values()].find(entry => entry.client_secret === secret)!;
        if (pay && row.status !== "succeeded") settle(row);
        return secret.startsWith("seti_") ? { setupIntent: row } : { paymentIntent: row };
      });
      await page.exposeBinding("__PAYPRO__", ({ frame }) => payPro(frame.url()));
      await page.route("https://js.stripe.com/v3/**", route => route.fulfill({ contentType: "application/javascript", body: stripeJs }));
      await page.route("https://store.payproglobal.com/**", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><button>Pay with PayPro</button>
        <script>document.querySelector("button").onclick = async () => { const orderId = await window.__PAYPRO__();
          parent.postMessage({ type: "purchase_completed", orderId }, document.referrer ? new URL(document.referrer).origin : "*"); };</script>` }));
    },
  };
}
export type Bank = Awaited<ReturnType<typeof startBank>>;

// Stripe's own script, as far as the checkout uses it: one button per wallet that is on, named by Stripe's key.
// It shows the amount the payment sheet was opened with, which is what a wallet buyer approves.
const stripeJs = `window.Stripe = () => ({
  elements(options) {
    const sheet = { ...options }, on = {};
    const fire = (name, detail) => (on[name] ?? []).forEach(run => run(detail));
    return {
      update: next => Object.assign(sheet, next), submit: async () => ({}),
      create(kind, setup) {
        const wallets = kind === "payment" ? [] : Object.keys(setup.paymentMethods).filter(name => setup.paymentMethods[name] !== "never");
        const box = document.createElement("div");
        box.dataset.bank = kind;
        const sum = () => { box.dataset.sheet = sheet.amount + " " + sheet.currency; };
        return {
          on: (name, run) => (on[name] ??= []).push(run), destroy: () => box.remove(),
          mount(host) {
            sum();
            box.textContent = kind === "payment" ? "Test card" : "";
            for (const name of wallets) {
              const button = box.appendChild(document.createElement("button"));
              button.type = "button"; button.dataset.wallet = button.textContent = name;
              button.onclick = () => { sum(); fire("confirm", { expressPaymentType: name, paymentFailed() {} }); };
            }
            host.append(box);
            setTimeout(() => {
              const found = Object.fromEntries(wallets.map(name => [name, true]));
              fire("ready", { availablePaymentMethods: kind === "payment" ? undefined : found });
              if (kind === "payment") fire("change", { complete: true });
            });
          },
        };
      },
    };
  },
  createPaymentMethod: async () => ({ paymentMethod: { id: "pm_test", card: { funding: "credit" } } }),
  confirmPayment: options => window.__BANK__(options.clientSecret, true),
  confirmSetup: options => window.__BANK__(options.clientSecret, true),
  handleNextAction: options => window.__BANK__(options.clientSecret, true),
  retrievePaymentIntent: secret => window.__BANK__(secret, false),
  retrieveSetupIntent: secret => window.__BANK__(secret, false),
});`;
