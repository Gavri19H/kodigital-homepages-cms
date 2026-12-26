// A whole checkout for the tests of batch T07: the real worker on a local port, a real browser, and stand-ins for the
// app account, the card company and the PayPro shop. Nothing leaves this machine: every other address is refused.
import { createServer, type Server, type ServerResponse } from "node:http";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright";
import { vi } from "vitest";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { mintTestToken, testVisitSecret } from "../../src/public/leadgen/dynamic/shared/test-visit-server";
import { addSite, call, createDb, env as sqliteEnv, type SqliteDb } from "./x06-a2-sqlite";

export const hasBrowser = existsSync(chromium.executablePath());

// Every shop gets an app account address of its own: the worker may remember an account's plans for a while.
let shops = 0;
// The worker's own address for the card company. Every fetch is answered in this file, so nothing reaches it.
const CARDS = "https://api.stripe.com";
const SALE = "FIXTURE_SALE";
const PROMO = "CODE";
const TOKEN = "fixture-buyer";
const BUYER = { id: "000000000000000000000001", email: "buyer@example.com" };

/** What a plan costs: the price of a normal period and, where there is one, a lower price for the first. In cents. */
export interface Price { regular: number; first?: number }
/** "ok" answers, "fails" answers with an error, "blank" answers without a price, "silent" never answers. */
export type Mood = "ok" | "fails" | "blank" | "silent";
export interface Charge { way: "card" | "wallet" | "saved card"; cents: number; currency: string }
interface SaleCoupon {
  valid: boolean; redeem_by?: number; max_redemptions?: number; times_redeemed?: number;
  duration: string; duration_in_months: number | null; products?: string[];
  percent_off: number | null; amount_off: number | null; currency: string | null;
}
interface Balance { cents: number; createReply: "normal" | "slow" | "lost" }

interface Plan { appId: string; ref: string; introRef: string; name: string; weeks: number; price: Price; atCard?: number }
type Fields = Record<string, unknown>;
interface Intent {
  id: string; object: string; client_secret: string; amount: number; amount_received: number; currency: string;
  status: string; customer: string; payment_method: string; metadata: Record<string, string>;
}

const list = (data: unknown[]) => ({ object: "list", has_more: false, data });
const paymentMethod = { id: "pm_fixture", object: "payment_method", type: "card", card: { funding: "credit" } };

/** The price side: the app's plan list and the card company hold the same price, and the card company charges by it. */
export class PriceSide {
  readonly charges: Charge[] = [];
  confirmations = 0;
  readonly creationReplies: Array<Balance["createReply"] | "replayed"> = [];
  private lostKey?: string;
  readonly calls: string[] = [];
  /** The amount the card company was told to show in its own wallet sheet, at the press. */
  readonly walletSheets: number[] = [];
  prices: Mood = "ok";
  account: Mood = "ok";
  /** T76 keeps the app status unchanged while the card company processes the purchase. */
  reportPaidSubscription = true;
  /** How long the card company thinks before it tells a price, in milliseconds. */
  slow = 0;
  /** The next answer that follows a charge never reaches the page, and the line stays dead until `offline` is put back. */
  dropAfterCharge = false;
  /** T47: lose just the first finalize reply after a card charge, after the worker handled it. */
  loseFinalize = false;
  readonly lostFinalizeStatuses: number[] = [];
  offline = false;
  /** How often the PayPro shop was opened. */
  payproOpened = 0;
  /** T21: one price of the card company alone fails or stays silent; and when each price was first asked for. */
  readonly single = new Map<string, Mood>();
  readonly asked = new Map<string, number>();
  /** T21: the phases a subscription was told to go through, by subscription: the price of each. */
  readonly phases = new Map<string, string[]>();
  /** What nobody here could answer: an address this fixture doesn't know. */
  readonly unknown: string[] = [];
  /** How long the app thinks before it answers, in milliseconds. */
  delay = 0;
  private sleepers: Array<() => void> = [];
  /** The silent app comes back: whatever still waits for it gets its answer now. */
  wake() { this.prices = this.account = "ok"; for (const go of this.sleepers.splice(0)) go(); }
  private customer?: Fields & { metadata: Fields };
  private intents = new Map<string, Intent>();
  private subs = new Map<string, Fields & { intent: Intent; price: string }>();
  private coupons = new Map<string, Fields>();
  private limitedTo = new Map<string, string[]>();
  private linkCoupon?: string;
  couponFails = false;
  failedCouponReads = 0;
  holdCoupon = false;
  readonly couponAborts: string[] = [];
  /** Requests without an answer. Node forgets a request that nobody holds, and its "abort" is then never heard. */
  private readonly open: Request[] = [];
  private replies = new Map<string, [number, unknown]>();
  private serial = 0;
  readonly home = `https://account${++shops}.example.com`;
  constructor(readonly plans: Plan[], private readonly balance?: Balance, private readonly profile = { ...BUYER, token: TOKEN }) {
    if (balance) this.customer = { id: this.id("cus"), object: "customer", email: BUYER.email,
      metadata: { userId: BUYER.id }, invoice_settings: {} };
  }

  get intentIds() { return [...this.intents.keys()]; }
  get paidSubscriptions() {
    return [...this.subs].filter(([, sub]) => sub.intent.amount_received > 0)
      .map(([id, sub]) => ({ id, price: sub.price }));
  }

  coupon(id: string, off: number) {
    this.coupons.set(id, { id, object: "coupon", valid: true, duration: "once", currency: "usd", amount_off: off, percent_off: null });
  }

  saleCoupon(id: string, { products, ...terms }: SaleCoupon) {
    this.coupons.set(id, { id, object: "coupon", ...terms });
    if (products) this.limitedTo.set(id, products);
  }

  halfOff(id: string, products: string[] | undefined, link: boolean) {
    this.coupons.set(id, { id, object: "coupon", valid: true, duration: "once", currency: null, amount_off: null, percent_off: 50 });
    if (products) this.limitedTo.set(id, products);
    if (link) this.linkCoupon = id;
  }

  private id(prefix: string) { return prefix + "_fixture" + ++this.serial; }

  private priceObject(ref: string) {
    const plan = this.plans.find(row => row.ref === ref || row.introRef === ref);
    if (!plan) return undefined;
    const cents = ref === plan.introRef ? plan.price.first : plan.atCard ?? plan.price.regular;
    if (cents === undefined) return undefined;
    return { id: ref, object: "price", active: true, currency: "usd", unit_amount: cents, unit_amount_decimal: String(cents),
      type: "recurring", recurring: { interval: "week", interval_count: plan.weeks }, product: "prod_" + plan.appId, metadata: {} };
  }

  private planRow(plan: Plan): Fields {
    return { _id: plan.appId, name: plan.name, displayName: plan.name, category: "join", type: "weekly", interval: "week",
      intervalCount: plan.weeks, currency: "usd", status: "active", price: this.prices === "blank" ? null : plan.price.regular, stripePriceId: plan.ref,
      ...(plan.price.first !== undefined && this.prices !== "blank" && { firstChargePrice: plan.price.first, introStripePriceId: plan.introRef }),
      ...(plan.weeks !== 4 && { transitionsTo: this.plans[0]!.appId }),
      metadata: { ...(plan.weeks !== 1 && { plan_type: plan.weeks + "_week" }), funnel: "join" } };
  }

  async answer(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    this.calls.push(request.method + " " + url.host.split(".")[0] + path);
    const readsPrice = path.includes("/stripe/plans") || (request.method === "GET" && /^\/v1\/(prices|plans|products|coupons)/.test(path)) || /^\/v1\/invoices\/create_preview/.test(path);
    const alone = [...this.single].find(([ref]) => request.method === "GET" && url.origin === CARDS && path === "/v1/prices/" + ref)?.[1];
    const mood = alone ?? (readsPrice && this.prices !== "ok" ? this.prices : url.origin === this.home ? this.account : "ok");
    const one = request.method === "GET" && url.origin === CARDS ? /^\/v1\/prices\/([^/]+)$/.exec(path)?.[1] : undefined;
    if (one && !this.asked.has(one)) this.asked.set(one, Date.now());
    if (mood === "silent") {
      this.open.push(request);
      return new Promise((resolve, reject) => {
        this.sleepers.push(() => resolve(this.answer(request)));
        const stop = () => reject(request.signal.reason ?? new DOMException("Aborted", "AbortError"));
        if (request.signal.aborted) stop(); else request.signal.addEventListener("abort", stop);
      });
    }
    if (mood === "fails") return Response.json({ success: false, error: { message: "Unavailable" } }, { status: 500 });
    if (url.origin === this.home) {
      if (this.delay) await new Promise(done => setTimeout(done, this.delay));
      return this.app(request, url);
    }
    if (url.origin === CARDS) {
      if (this.holdCoupon && request.method === "GET" && path === "/v1/coupons/" + SALE) {
        this.open.push(request);
        return new Promise<Response>((_, reject) => {
          const stop = () => {
            this.couponAborts.push(SALE);
            reject(request.signal.reason ?? new DOMException("Aborted", "AbortError"));
          };
          if (request.signal.aborted) stop(); else request.signal.addEventListener("abort", stop, { once: true });
        });
      }
      if (this.couponFails && request.method === "GET" && path.startsWith("/v1/coupons/")) {
        this.failedCouponReads++;
        return Response.json({ error: { type: "api_error", message: "Unavailable" } }, { status: 500 });
      }
      if (readsPrice && this.slow) await new Promise(done => setTimeout(done, this.slow));
      const body = Object.fromEntries(new URLSearchParams(await request.text()));
      const key = request.headers.get("Idempotency-Key");
      const seen = key ? this.replies.get(path + key) : undefined;
      const [status, reply] = seen ?? this.cards(request.method, path.split("/").slice(2), url.searchParams, body);
      if (key && status === 200) this.replies.set(path + key, [status, structuredClone(reply)]);
      if (this.balance && request.method === "POST" && path === "/v1/subscriptions" && status === 200) {
        // The subscription and the idempotent answer already exist when the connection breaks.
        if (this.balance.createReply === "lost" && !this.creationReplies.length) {
          this.lostKey = key ?? undefined;
          this.creationReplies.push("lost");
          throw new TypeError("fetch failed");
        }
        if (this.balance.createReply === "slow") {
          await new Promise(done => setTimeout(done, 3000));
          this.creationReplies.push("slow");
        } else this.creationReplies.push(seen && key === this.lostKey ? "replayed" : "normal");
      }
      if (status >= 300) this.unknown.push(`${status} ${request.method} ${path}`);
      return Response.json(reply, { status });
    }
    return Response.json({ error: "Not part of this fixture" }, { status: 404 });
  }


  private app(request: Request, url: URL): Response {
    if (url.pathname.startsWith("/stripe/plans")) {
      if (url.searchParams.get("resolveCountry") === "1") return Response.json({ countryCode: "US" });
      const id = url.pathname.split("/")[3];
      const rows = this.plans.map(plan => this.planRow(plan));
      return id ? Response.json({ success: true, data: rows.find(row => row._id === id) }) : Response.json({ success: true, data: rows });
    }
    const { token, ...user } = this.profile;
    if (request.headers.get("Authorization") !== "Bearer " + token) return Response.json({ success: false }, { status: 401 });
    if (url.pathname === "/users/profile") return Response.json({ success: true, data: { user } });
    if (url.pathname === "/stripe/subscription/status") {
      const paid = this.reportPaidSubscription && [...this.subs.values()].find(sub => sub.intent.status === "succeeded");
      const primary = paid ? { planId: this.plans.find(plan => plan.ref === paid.price || plan.introRef === paid.price)?.appId,
        provider: "stripe", providerSubscriptionId: paid.id, status: "active" } : null;
      return Response.json({ success: true, data: { hasPrimarySubscription: !!primary, isPremium: !!primary,
        primarySubscription: primary, specialSubscription: null, pendingPayproOrder: null, payproOrderOutcomes: [], payproMonetaryReceipts: [] } });
    }
    return Response.json({ success: false }, { status: 404 });
  }

  private meta(body: Fields) {
    return Object.fromEntries(Object.entries(body).flatMap(([key, value]) => {
      const name = /^metadata\[([^\]]+)\]$/.exec(key)?.[1];
      return name ? [[name, String(value)]] : [];
    }));
  }

  private intent(amount: number, currency: string, metadata: Record<string, string>): Intent {
    const setup = amount === 0;
    const id = this.id(setup ? "seti" : "pi");
    const intent = { id, object: setup ? "setup_intent" : "payment_intent", client_secret: id + "_secret_fixture", amount,
      amount_received: 0, currency, status: "requires_confirmation", customer: String(this.customer?.id),
      payment_method: paymentMethod.id, metadata };
    this.intents.set(id, intent);
    return intent;
  }

  private pay(intent: Intent, way: Charge["way"]) {
    if (intent.status !== "requires_confirmation") return false;
    intent.status = "succeeded";
    intent.amount_received = intent.amount;
    if (intent.amount > 0) this.charges.push({ way, cents: intent.amount, currency: intent.currency });
    return true;
  }

  private subscription(sub: Fields & { intent: Intent; price: string }, expanded = true) {
    const { intent, price, invoiceTotal, ...rest } = sub;
    const paid = intent.status === "succeeded";
    const setup = intent.object === "setup_intent";
    return { ...rest, object: "subscription", currency: "usd", status: rest.canceled ? "canceled" : paid || setup ? "active" : "incomplete",
      default_payment_method: paid && expanded ? paymentMethod : paid ? paymentMethod.id : null,
      items: list([{ id: "si_" + rest.id, price: this.priceObject(price) }]), pending_setup_intent: setup ? intent : null,
      latest_invoice: { id: "in_" + rest.id, object: "invoice", subscription: rest.id, currency: "usd", created: rest.created,
        status: paid ? "paid" : "open", paid, total: invoiceTotal ?? intent.amount, amount_due: intent.amount, amount_paid: intent.amount_received,
        payment_intent: setup ? null : intent,
        confirmation_secret: setup ? null : { type: "payment_intent", client_secret: intent.client_secret },
        payments: list(setup ? [] : [{ payment: { type: "payment_intent", payment_intent: intent.id } }]) } };
  }

  private cards(method: string, [kind, id, act]: string[], query: URLSearchParams, body: Fields): [number, unknown] {
    const missing: [number, unknown] = [404, { error: { code: "resource_missing", type: "invalid_request_error" } }];
    const post = method === "POST";
    switch (kind) {
      case "prices": {
        const price = id && this.priceObject(id);
        // A price sold in tiers has no amount of its own.
        if (id) return price ? [200, this.prices === "blank" ? { ...price, unit_amount: null, unit_amount_decimal: null } : price] : missing;
        return [200, list(this.plans.flatMap(plan => [this.priceObject(plan.ref), this.priceObject(plan.introRef)]).filter(Boolean))];
      }
      case "customers": {
        if (id === "search" || (!id && !post)) return [200, list(this.customer ? [this.customer] : [])];
        if (!id) this.customer = { id: this.id("cus"), object: "customer", email: body.email, metadata: this.meta(body), invoice_settings: {} };
        else if (id !== this.customer?.id) return missing;
        else if (post) Object.assign(this.customer!.metadata, this.meta(body));
        return [200, this.customer];
      }
      case "coupons": case "promotion_codes": {
        if (post && !id) {
          const coupon = { object: "coupon", valid: true, duration: "once", currency: "usd", ...body, id: String(body.id ?? this.id("coupon")),
            amount_off: body.amount_off === undefined ? null : Number(body.amount_off) };
          this.coupons.set(coupon.id, coupon);
          return [200, coupon];
        }
        // A coupon's restriction is independent of whether the caller expanded it.
        const expands = (field: string) => [...query].some(([key, value]) => /^expand\[\d*\]$/.test(key) && value === field);
        const read = (ref: string, prefix = "") => {
          const coupon = this.coupons.get(ref);
          const products = this.limitedTo.get(ref);
          return coupon && products && expands(prefix + "applies_to") ? { ...coupon, applies_to: { products } } : coupon;
        };
        if (kind === "promotion_codes" && !id && this.linkCoupon) {
          const nested = "data.promotion.coupon";
          const coupon = expands(nested) || expands(nested + ".applies_to") ? read(this.linkCoupon, nested + ".") : this.linkCoupon;
          return [200, list(query.get("code") === PROMO ? [{ id: "promo_fixture", object: "promotion_code", code: PROMO,
            active: true, promotion: { type: "coupon", coupon } }] : [])];
        }
        const coupon = read(id ?? "");
        return coupon ? [200, coupon] : missing;
      }
      case "subscriptions": {
        if (post && !id) {
          const ref = String(body["items[0][price]"]);
          const price = this.priceObject(ref);
          if (!price) return missing;
          const coupon = body["discounts[0][coupon]"] ?? body.coupon;
          const off = coupon ? this.coupons.get(String(coupon)) : undefined;
          if (coupon && !off) return missing;
          if (off?.valid === false) return [400, { error: { type: "invalid_request_error", code: "coupon_expired",
            message: "This coupon is no longer valid." } }];
          const extra = Number(body["add_invoice_items[0][price_data][unit_amount]"] ?? 0);
          const trial = Number(body.trial_period_days ?? 0) > 0 || Number(body.trial_end ?? 0) > 0;
          const products = this.limitedTo.get(String(coupon));
          // An ineligible subscription still succeeds. Round the saving, not the remaining price.
          const discount = products && !products.includes(price.product) ? 0 :
            typeof off?.percent_off === "number" ? Math.round(price.unit_amount * off.percent_off / 100) : Number(off?.amount_off ?? 0);
          const amount = Math.max(0, (trial ? 0 : price.unit_amount) + extra - discount);
          const due = amount + (this.balance && body.customer === this.customer?.id ? this.balance.cents : 0);
          const metadata = this.meta(body);
          const sub = { id: this.id("sub"), customer: body.customer, created: Math.floor(Date.now() / 1000), metadata, schedule: null as string | null,
            canceled: false, price: ref, ...(this.balance && { invoiceTotal: amount }), intent: this.intent(due, "usd", metadata) };
          this.subs.set(sub.id, sub);
          // Without "wait for the browser" the card company charges a card it is handed straight away.
          if (body.default_payment_method && body.payment_behavior !== "default_incomplete") this.pay(sub.intent, "saved card");
          return [200, this.subscription(sub)];
        }
        if (!id) {
          const wanted = query.get("status");
          const rows = [...this.subs.values()].map(sub => this.subscription(sub, false));
          return [200, list(rows.filter(row => !wanted || wanted === "all" || row.status === wanted))];
        }
        const sub = this.subs.get(id);
        if (!sub) return missing;
        if (method === "DELETE") { sub.canceled = true; if (sub.intent.status !== "succeeded") sub.intent.status = "canceled"; }
        if (post) Object.assign(sub.metadata as Fields, this.meta(body));
        return [200, this.subscription(sub)];
      }
      case "subscription_schedules": {
        if (!post) return [200, list([])];
        if (id) {
          const owner = [...this.subs.values()].find(sub => sub.schedule === id);
          const told = Object.keys(body).filter(key => /^phases\[\d+\]\[items\]\[0\]\[price\]$/.test(key)).sort((a, b) => parseInt(a.slice(7)) - parseInt(b.slice(7)));
          if (owner && told.length) this.phases.set(String(owner.id), told.map(key => String(body[key])));
        }
        if (id) return [200, { id, object: "subscription_schedule", phases: [{ start_date: 0 }], metadata: {} }];
        const sub = this.subs.get(String(body.from_subscription));
        const schedule = { id: this.id("sched"), object: "subscription_schedule", subscription: sub?.id, phases: [{ start_date: sub?.created }] };
        if (sub) sub.schedule = schedule.id;
        return [200, schedule];
      }
      case "payment_intents": case "setup_intents": {
        if (post && !id) {
          const intent = this.intent(Number(body.amount ?? 0), String(body.currency ?? "usd"), this.meta(body));
          if (String(body.confirm) === "true") this.pay(intent, "saved card");
          return [200, intent];
        }
        const intent = this.intents.get(id ?? "");
        if (!intent) return missing;
        if (post && act === "confirm") this.pay(intent, "saved card");
        else if (post && act === "cancel") intent.status = "canceled";
        else if (post) {
          if (body.amount !== undefined) intent.amount = Number(body.amount);
          Object.assign(intent.metadata, this.meta(body));
        }
        return [200, intent];
      }
      case "invoices": {
        const sub = [...this.subs.values()].find(row => "in_" + row.id === id);
        if (!sub) return missing;
        if (act === "void" && sub.intent.status !== "succeeded") sub.intent.status = "canceled";
        if (act === "pay") this.pay(sub.intent, "saved card");
        return [200, this.subscription(sub).latest_invoice];
      }
      case "payment_methods": return [200, paymentMethod];
      default: return missing;
    }
  }

  /** T21: what the paid subscription stands on at the card company once its last phase has begun. */
  later() {
    const paid = [...this.subs.values()].filter(sub => sub.intent.status === "succeeded" && !sub.canceled);
    if (paid.length !== 1) return { subscriptions: paid.length };
    const price = this.priceObject(this.phases.get(String(paid[0]!.id))?.at(-1) ?? paid[0]!.price)!;
    return { cents: price.unit_amount, currency: price.currency, weeks: price.recurring.interval_count };
  }

  /** The browser's half of the card company. */
  browser(operation: "read" | "pay", secret: string, wallet: boolean) {
    const intent = [...this.intents.values()].find(row => row.client_secret === secret);
    if (!intent) return { error: { type: "invalid_request_error", code: "resource_missing", message: "Unknown payment." } };
    if (operation === "pay") this.confirmations++;
    if (operation === "pay" && !this.pay(intent, wallet ? "wallet" : "card")) {
      return { error: { type: "invalid_request_error", code: "payment_intent_unexpected_state", message: "This payment is closed.",
        payment_intent: intent } };
    }
    return intent.object === "setup_intent" ? { setupIntent: intent } : { paymentIntent: intent };
  }
}

// The card company's script in the page: the calls a checkout uses, nothing drawn but a card line and a wallet button.
export const cardScript = `
window.Stripe = function () {
  const secrets = new WeakMap(), settings = new WeakMap(), last = { wallet: false };
  const makeElements = first => {
    const made = {};
    const elements = {
      create(kind, options) {
        const heard = new Map();
        const fire = (name, detail) => (heard.get(name) || []).forEach(fn => fn(detail));
        const google = window.__standInGoogle === true;
        const wallet = kind === "expressCheckout" && (google
          ? options?.paymentMethods?.googlePay !== "never" : options?.paymentMethods?.applePay !== "never");
        const expressPaymentType = google ? "google_pay" : "apple_pay";
        let root;
        const element = {
          on(name, fn) { heard.set(name, [...(heard.get(name) || []), fn]); return element; }, once(name, fn) { return element.on(name, fn); },
          off() { return element; }, update() {}, focus() {}, blur() {}, clear() {}, collapse() {},
          unmount() { root?.remove(); }, destroy() { root?.remove(); },
          mount(target) {
            root = document.createElement("div");
            if (wallet) {
              const button = document.createElement("button");
              button.type = "button"; button.textContent = google ? "Google Pay" : "Wallet"; button.dataset.standInWallet = "";
              // T71 can deliver the sheet's confirmation independently of a page click.
              button.confirmApplePay = () => {
                last.wallet = true;
                fire("confirm", { expressPaymentType, paymentFailed() {} });
              };
              button.onclick = async () => {
                let go = true;
                fire("click", { expressPaymentType, resolve() {}, reject() { go = false; } });
                if (!go) return;
                await window.__standInSheet(settings.get(elements).amount ?? null);
                button.confirmApplePay();
              };
              root.append(button);
            } else if (kind === "payment") {
              if (window.__standInBoxed) {
                const colours = settings.get(elements).appearance?.variables;
                for (const label of ["Card number", "Expiration", "CVC"]) {
                  const field = document.createElement("div");
                  field.dataset.standInField = "";
                  field.style.cssText = "padding:10px;border:1px solid #aaa;border-radius:5px";
                  field.style.backgroundColor = colours?.colorBackground || "#ffffff";
                  field.style.color = colours?.colorText || "#30313d";
                  field.textContent = label;
                  root.append(field);
                }
              } else if (window.__standInCardInput) {
                const field = document.createElement("input");
                field.setAttribute("aria-label", "Test card");
                field.placeholder = "Test card";
                field.addEventListener("pointerdown", e => {
                  if (e.isTrusted && e.pointerType === "touch") field.dataset.tapped = "yes";
                });
                root.append(field);
              } else root.textContent = "Test card";
            }
            (typeof target === "string" ? document.querySelector(target) : target).append(root);
            setTimeout(() => {
              const available = { applePay: wallet && !google, googlePay: wallet && google, paypal: false };
              fire("ready", kind === "expressCheckout" ? { availablePaymentMethods: wallet ? available : undefined } : {});
              if (kind === "expressCheckout") fire("availablepaymentmethodschange", { paymentMethods:
                Object.fromEntries(Object.entries(available).map(([name, on]) => [name, { available: on }])) });
              if (kind === "payment") fire("change", { complete: true, empty: false, value: { type: "card" } });
            }, 0);
          },
        };
        return made[kind] = element;
      },
      getElement: kind => made[kind] ?? null,
      update(next) { settings.set(elements, { ...settings.get(elements), ...next }); },
      fetchUpdates: async () => ({}),
      submit: async () => ({}),
    };
    settings.set(elements, { ...first }); secrets.set(elements, first?.clientSecret);
    return elements;
  };
  const confirm = async options => {
    const wallet = last.wallet; last.wallet = false;
    return window.__standInCards("pay", options.clientSecret ?? secrets.get(options.elements), wallet);
  };
  return {
    elements: makeElements,
    createPaymentMethod: async () => ({ paymentMethod: { id: "pm_fixture", type: "card", card: { funding: "credit" } } }),
    createConfirmationToken: async () => ({ confirmationToken: { id: "ctoken_fixture" } }),
    confirmPayment: confirm, confirmSetup: confirm,
    confirmCardPayment: secret => confirm({ clientSecret: secret }),
    handleNextAction: async ({ clientSecret }) => window.__standInCards("read", clientSecret, false),
    retrievePaymentIntent: secret => window.__standInCards("read", secret, false),
    retrieveSetupIntent: secret => window.__standInCards("read", secret, false),
  };
};`;

/** A working store in memory, with expiry. */
export function memoryKv() {
  const rows = new Map<string, { value: string; metadata: unknown; until: number }>();
  const read = (key: string) => { const row = rows.get(key); return row && row.until > Date.now() ? row : undefined; };
  const shape = (value: string | undefined, options?: unknown) => {
    const type = typeof options === "string" ? options : (options as { type?: string } | undefined)?.type;
    return value === undefined ? null : type === "json" ? JSON.parse(value) : type === "arrayBuffer" ? new TextEncoder().encode(value).buffer : value;
  };
  return {
    get: async (key: string, options?: unknown) => shape(read(key)?.value, options),
    getWithMetadata: async (key: string, options?: unknown) => ({ value: shape(read(key)?.value, options), metadata: read(key)?.metadata ?? null, cacheStatus: null }),
    put: async (key: string, value: string, options?: { metadata?: unknown; expirationTtl?: number }) => {
      rows.set(key, { value: String(value), metadata: options?.metadata, until: options?.expirationTtl ? Date.now() + options.expirationTtl * 1000 : Infinity });
    },
    delete: async (key: string) => { rows.delete(key); },
    list: async (options?: { prefix?: string }) => ({ keys: [...rows.keys()].filter(key => key.startsWith(options?.prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null }),
  };
}

export interface Setup {
  /** T47: one plan, start at Welcome, finish on the checkout page (one or two sections). */
  terminalCheckout?: "single" | "split";
  /** T34: one four-week plan, email first, existing customer. Positive cents are owed, negative are credit. */
  balance?: Balance;
  /** What the editor's price boxes hold. */
  typed: Price;
  /** What the payment side holds, and charges. */
  charged: Price;
  /** The page's own offer is a PayPro one with these prices; the card way behind it is `typed`. */
  payproTyped?: Price;
  /** Prices are shown in the visitor's own currency. */
  country?: { code: string; currency: string; rate: number; decimals: number };
  /** Where the offer takes its plans from. */
  source?: "app_account" | "offer";
  wallet?: boolean;
  /** The card company's own regular price, where it isn't the app's. */
  atCard?: number;
  /** A monthly add-on on the screen after the payment, bought with one tap on the card just used. In cents. */
  addon?: { typed: number; charged: number };
  /** The PayPro shop has its keys and opens. */
  payproOpens?: boolean;
  /** A running sale: the price typed in its list, and what its coupon takes off at the card company. In cents. */
  sale?: { typed: number; label?: string; endsAt?: string } & ({ off: number } | { coupon: SaleCoupon });
  /** T25: a half-price sale on A and E, or a promotion from the link. Omit products for an unrestricted coupon. */
  halfOff?: { products?: ("A" | "B" | "E")[]; link?: boolean; fails?: boolean };
  /** What the payment side holds for the twelve weeks; T25 puts the same amount in the editor. */
  otherCharged?: Price;
  /** The card company tells its prices only after this many milliseconds. */
  slow?: number;
  /** The payment side's state while the page opens. */
  prices?: Mood;
  width?: number;
  /** T21, each optional: the line under the plans; a one-week plan at this price, in place of the twelve weeks, that renews
   *  into the four weeks and has no plan type label; the price typed for it, where it isn't that one; it is picked first; it is the only plan on the page; plans in one
   *  Checkout and Pay in another, in the same section, in another section of the page or on the next screen; the state of the four weeks' regular price alone; a hand on the page before it opens. */
  line?: string;
  week?: number;
  weekTyped?: number;
  weekFirst?: boolean;
  weekAlone?: boolean;
  apart?: boolean | "section" | "screen";
  renewal?: Mood;
  before?: (page: Page) => Promise<void>;
  /** T43 uses the same partners and worker with its own section contents,
   * a touch browser stopped at Welcome and control over individual replies. */
  checkout?: {
    single: boolean;
    paypro: boolean;
    /** T50: a visitor identified only by the email question, with the offer's own plan. */
    emailOffer?: {
      name: string; product: string; ref: string; promo?: string;
      /** T63 supplies the complete product list and its matching stand-ins. */
      catalogue?: { products: Fields[]; side: PriceSide; app: boolean };
    };
    separatePages?: boolean;
    /** Before the worker runs. A handled request may deliberately have no response or no final byte. */
    intercept?(request: Request, response: ServerResponse): Promise<"handled" | void>;
    sections(offer: string, first: string, second?: string, third?: string): {
      welcome: unknown[]; checkout: { name: string; components: unknown[] }[]; thanks: unknown[] | false;
    };
    reply(path: string, status: number, body: Buffer, request: Request): Promise<"drop" | void>;
    partner(request: Request, response: Response, from: "browser" | "server"): Promise<void>;
    confirm(side: PriceSide, secret: string, wallet: boolean): unknown;
    opened(url: string): Promise<"stay" | void> | void;
    /** T49 starts signed out. Only a browser request can register this buyer. */
    registration?: {
      buyer: Kit["buyer"];
      delivery?: "redirect" | "iframe";
      register(request: Request): Promise<Response>;
    };
  };
  /** Batch T26: changes the finished shop (screens, partners, a second funnel) before the visitor opens it. */
  arrange?(kit: Kit): Promise<void>;
}

/** What `arrange` gets to work with. `card` is the card offer, `shown` the one the page sells (the same without PayPro). */
export interface Kit {
  env: Env;
  sqlite: SqliteDb; side: PriceSide; page: Page; card: string; shown: string; site: string; quote: Fields; buyer: { id: string; email: string; token: string };
  ok(method: string, path: string, body?: unknown): Promise<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
  addressOf(quoteId: number, slug: string): Promise<string>;
}

export interface Shop {
  /** Attach the same local stand-ins to another tab or private window before navigating. */
  connect(page: Page, buyer: Kit["buyer"]): Promise<void>;
  page: Page; side: PriceSide; plan: Plan; close(): Promise<void>;
  /** For use by hand: the visitor's address, and the port and names that lead to the editor. */
  address: string; port: number; reprice(cents: number): Promise<void>; offer: string; quote: string;
}

let browser: Browser | undefined;
export async function closeBrowser() {
  await browser?.close(); browser = undefined;
}

async function ok(sqlite: SqliteDb, method: string, path: string, body?: unknown) {
  const { status, json } = await call(sqlite, method, "/api/admin/leadgen" + path, body);
  if (status >= 300) throw new Error(`${method} ${path}: ${status} ${JSON.stringify(json).slice(0, 600)}`);
  return json as Record<string, any>;
}

export const PLAN = "Four weeks";
export const OTHER = "Twelve weeks";
export const EXTRA = "Coaching";
export const WEEK = "One week";
export const OTHER_TYPED = 7777;
/** The screen after a payment that went through. */
export const THANKS = "Your plan is on its way.";

/** T47: the last step refuses a browser that calls itself headless (runtime-guard.ts). */
export const READER = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36";

export async function openShop(setup: Setup): Promise<Shop> {
  for (const name of ["log", "info", "warn"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  const sqlite = createDb();
  const host = "shop.t07.test";
  const emailOffer = setup.checkout?.emailOffer;
  const catalogue = emailOffer?.catalogue;
  const signedOut = !!(emailOffer || setup.checkout?.registration);
  const saleCheckout = !!(setup.checkout && setup.sale);
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t07-fixture", CACHE: memoryKv(),
    ...((signedOut || saleCheckout) && { CLOUDFLARE_CF_FETCH_ENABLED: "false" }) } as unknown as Env;
  const plan: Plan = { appId: "100000000000000000000001", ref: "price_fixture4", introRef: "price_fixture4first", name: PLAN, weeks: 4, price: { ...setup.charged } };
  if (setup.balance) { plan.appId = "four"; plan.ref = "price_four"; }
  const other: Plan = setup.week ? { appId: "100000000000000000000004", ref: "price_fixture1", introRef: "price_fixture1first", name: WEEK, weeks: 1, price: { regular: setup.week } } : { appId: "100000000000000000000002", ref: "price_fixture12", introRef: "price_fixture12first", name: OTHER, weeks: 12, price: setup.otherCharged ?? { regular: OTHER_TYPED } };
  if (setup.atCard) plan.atCard = setup.atCard;
  const extra: Plan = { appId: "100000000000000000000003", ref: "price_fixtureextra", introRef: "price_fixtureextrafirst", name: EXTRA, weeks: 4, price: { regular: setup.addon?.charged ?? 0 } };
  const custom = setup.checkout;
  const registration = custom?.registration;
  const buyer = registration?.buyer ?? { ...BUYER, token: TOKEN };
  if (registration) plan.ref = "price_fixture1";
  if (custom) { plan.name = emailOffer?.product ?? "A"; other.name = "B"; }
  if (emailOffer) plan.ref = emailOffer.ref;
  const singlePlan = setup.balance || setup.terminalCheckout || custom?.single;
  const side = catalogue?.side ?? new PriceSide(singlePlan ? [plan] : setup.addon ? [plan, other, extra] : [plan, other], setup.balance, buyer);
  const answer = custom ? async (request: Request, from: "browser" | "server" = "server") => {
    const copy = request.clone();
    const response = await side.answer(request);
    await custom.partner(copy, response.clone(), from);
    return response;
  } : (request: Request) => side.answer(request);
  if (setup.sale) {
    if ("coupon" in setup.sale) side.saleCoupon(SALE, setup.sale.coupon);
    else side.coupon(SALE, setup.sale.off);
  }
  const half = setup.halfOff;
  if (half) {
    const byName = { A: plan, B: other, E: extra };
    side.halfOff(SALE, half.products?.map(name => "prod_" + byName[name].appId), !!half.link);
    side.couponFails = !!half.fails;
  }
  side.slow = setup.slow ?? 0;
  side.prices = setup.prices ?? "ok";
  if (setup.renewal && setup.renewal !== "ok") side.single.set(plan.ref, setup.renewal);
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => answer(new Request(input, init)));

  addSite(sqlite, "t07", "Shop", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t07', ?, 'active')").run(host);
  const money = setup.country
    ? { code: "USD", show: "visitor", rates: [{ country: setup.country.code, currency: setup.country.currency, rate: setup.country.rate, decimals: setup.country.decimals }] }
    : { code: "USD", show: "offer", rates: [] };
  async function offer(provider: "stripe" | "paypro", typed: Price, fallback?: string): Promise<string> {
    const product = (row: Plan, price: Price, key: string) => ({ key, name: row.name, kind: "subscription", addon: false, regular_cents: price.regular,
      ...(price.first !== undefined && { first_cents: price.first, ...(provider === "stripe" && { intro_provider_ref: row.introRef }) }),
      interval: { unit: "week", count: row.weeks }, period: { unit: "week", count: row.weeks }, app_plan_id: emailOffer ? undefined : row.appId,
      provider_ref: provider === "stripe" ? row.ref : registration ? "9900001" : row === extra ? "99000009" : "9900000" + row.weeks, ...(!custom && row.weeks !== 1 && { plan_type_label: row.weeks + "_week" }), labels: [], ...(row === other && { renews_into: "new_1" }) });
    const saved = await ok(sqlite, "POST", "/dyn/l8/offers", {
      name: emailOffer?.name ?? (registration ? (provider === "stripe" ? "Four" : "Shop") : setup.balance || saleCheckout ? "Shop" : provider + " shop"), provider, mode: "test", status: "active",
      products: catalogue?.products ?? [product(plan, typed, "new_1"), ...(singlePlan ? [] : [product(other, half ? other.price : { regular: setup.weekTyped ?? setup.week ?? OTHER_TYPED }, "new_2")]),
        ...(setup.addon ? [{ ...product(extra, { regular: setup.addon.typed }, "new_3"), addon: true, plan_type_label: undefined }] : [])],
      price_lists: half && !half.link ? [{ key: "new_9", name: "Sale", kind: "sale", label: "SAVE {%}", items: [
        { product: "new_1", price_cents: 1249, provider_ref: SALE }, { product: "new_3", price_cents: 499, provider_ref: SALE },
      ] }] : setup.sale ? [{ key: "new_9", name: "Sale", kind: "sale", label: setup.sale.label, ends_at: setup.sale.endsAt,
        items: [{ product: "new_1", price_cents: setup.sale.typed, provider_ref: SALE }] }] : [],
      codes: { from_link: !!half?.link, items: [] },
      settings: { ...(half?.link && { promo_from_link: true }), wallets: { apple_pay: setup.wallet === true, google_pay: false }, currency: money, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
      label_settings: { static: { origin: "fixture" } },
      payment_settings: catalogue?.app ? { identity: "email", plan_source: "app_account", app_api_base: side.home }
        : emailOffer ? { identity: "email", plan_source: "offer" } : { identity: "app_account", plan_source: setup.source ?? "app_account", app_api_base: side.home, ltv: { enabled: false },
        ...(provider === "paypro" && { paypro: { delivery: registration?.delivery ?? "iframe" }, ...(setup.payproOpens && { test_user_ids: [buyer.id] }) }), ...(fallback && { fallback_offer_id: fallback }) },
    });
    const keys = provider === "stripe"
      ? { stripe_secret_key: "sk_test_fixture", stripe_publishable_key: "pk_test_fixture" }
      // Only the fixtures opening the shop supply PayPro's keys.
      : { app_internal_key: "fixture-internal", ...(setup.payproOpens && { paypro_signing_key: "fixture-signing", paypro_secret_key: "fixture-secret" }) };
    for (const [slot, value] of Object.entries(keys)) await vaultPut(env.DB, env, { kind: "product_offer", id: saved.id }, slot, value);
    return saved.id as string;
  }
  const card = await offer(custom?.paypro ? "paypro" : "stripe", setup.typed);
  const shown = setup.payproTyped ? await offer("paypro", setup.payproTyped, card) : card;

  const screen = async (name: string, components: unknown[]) => (await ok(sqlite, "POST", "/sections", { section_name: name, activity: "quote_funnel",
    vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components } })).id as number;
  const words = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
  const terminal = setup.terminalCheckout, split = terminal === "split";
  const proceed = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
  const keyOf = async (name: string) => (await ok(sqlite, "GET", "/dyn/l8/offers/" + shown)).products?.find((row: Fields) => row.name === name)?.key;
  const sections = custom?.sections(shown, await keyOf(plan.name), await keyOf("B"), catalogue && await keyOf("C"));
  const welcome = await screen(signedOut ? "Email" : "Welcome", sections?.welcome ?? (terminal ? [words("shop_welcome", "Welcome to the shop."), proceed("shop_go")] : [setup.balance
    ? { type: "EmailInputQuestion", question_id: "shop_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } }
    : words("shop_welcome", "Four or twelve weeks."), { type: "ContinueButton", question_id: "shop_go", props: { label: "See the plans" } }]));
  const buy = { type: "Checkout", question_id: "shop_checkout",
    props: { source: { offer: shown }, mode: "buy", show: { plans: true, summary: !split, payment: !split && !setup.apart, guarantee: false }, plans_look: "theme", price_shown: "total",
      picked_first: custom ? undefined : await keyOf(setup.weekFirst ? WEEK : PLAN),
      ...(setup.line && { plan_cards_look: { line_under_button: setup.line } }), ...(setup.weekAlone && { products: [await keyOf(WEEK)] }) } };
  const pay = { type: "Checkout", question_id: "shop_pay",
    props: { source: { offer: shown }, mode: "buy", show: { plans: false, summary: split, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total",
      ...(setup.apart !== true && { picked_first: buy.props.picked_first }) } };
  const checkout = terminal
    ? await screen("Paywall", [words("shop_line", "Your membership"), buy, ...(split ? [] : [proceed("shop_on")])])
    : await screen("Choose your plan", [buy, ...(setup.apart === true ? [pay] : []),
    ...(setup.apart === "screen" ? [{ type: "ContinueButton", question_id: "shop_on", props: { label: "On to the payment" } }] : [])]);
  const payPart = split ? await screen("Payment", [pay, proceed("shop_on")]) : typeof setup.apart === "string" && await screen("Pay for your plan", [pay]);
  const upsell = setup.addon && await screen("One more thing", [{ type: "Checkout", question_id: "shop_extra", props: { source: { offer: shown }, mode: "one_tap",
    ...(half && { texts: { button: "Add for {{v:amount}}" }, dyn: { vars: { spans: { amount: { var: "ready:addon_amount", format: "money" } } } } }),
    show: { plans: true, summary: false, payment: false, guarantee: false }, plans_look: "theme", price_shown: "total",
    products: [(await ok(sqlite, "GET", "/dyn/l8/offers/" + shown)).products?.find((row: Fields) => row.name === EXTRA)?.key] } }]);
  const thanks = !terminal && sections?.thanks !== false && await screen(signedOut ? "Thanks" : "Thank you", sections?.thanks ?? [words("shop_thanks", THANKS)]);
  const own: number[] = [];
  for (const part of sections?.checkout ?? []) own.push(await screen(part.name, part.components));
  const quote = await ok(sqlite, "POST", "/quotes", { quote_name: "Shop", activity: "quote_funnel", verticals: ["life"] });
  await ok(sqlite, "PUT", "/variants/" + quote.funnels[0].variants[0].public_id, own.length ? {
    pages: [...(custom?.separatePages ? own.map(id => [id]) : [own]), ...(thanks ? [[thanks]] : [])].map(page => ({ slots: page.map(section_id => ({ kind: "fixed", section_id })) })),
  } : terminal ? {
    pages: [{ slots: [checkout, ...(payPart ? [payPart] : [])].map(section_id => ({ kind: "fixed", section_id })) }],
  } : payPart ? {
    pages: (setup.apart === "section" ? [[checkout, payPart], [thanks]] : [[checkout], [payPart], [thanks]]).map(page => ({ slots: page.map(section_id => ({ kind: "fixed", section_id })) })),
  } : { sections: [checkout, ...(upsell ? [upsell] : []), thanks].map((section_id, position) => ({ section_id, position })) });
  await ok(sqlite, "PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: welcome, position: 0 }] });
  // Put on the site directly: the checks before publishing aren't part of this batch.
  const row = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.public_id) as { id: number };
  sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t07', ?, 1, 'plans')").run(row.id);

  const server: Server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(name, String(value));
    headers.set("CF-Connecting-IP", "192.0.2.7");
    const request = new Request(`http://${incoming.headers.host}${incoming.url}`, { method: incoming.method, headers,
      ...(chunks.length && { body: Buffer.concat(chunks) }) });
    Object.defineProperty(request, "cf", { value: { country: setup.country?.code ?? "US", regionCode: "NY", region: "New York" } });
    try {
      if (side.offline) { incoming.socket.destroy(); return; }
      if (custom?.intercept && await custom.intercept(request, outgoing) === "handled") return;
      const before = side.charges.length;
      const reply = await worker.fetch(request as never, env as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
      side.calls.push(`page ${incoming.method} ${incoming.url!.split("?")[0]} ${reply.status}`);
      if (side.loseFinalize && before > 0 && incoming.method === "POST" && incoming.url!.split("?")[0] === "/lg/dyn/pay/stripe/finalize") {
        side.loseFinalize = false;
        side.lostFinalizeStatuses.push(reply.status);
        // Break off in the middle: before the first byte the browser would send the request again by itself.
        outgoing.writeHead(reply.status, { "content-type": "application/json", "content-length": "4096" });
        outgoing.write("{", () => incoming.socket.destroy());
        return;
      }
      // The charge went through and the line drops before the page hears of it.
      if (side.dropAfterCharge && side.charges.length > before) { side.dropAfterCharge = false; side.offline = true; incoming.socket.destroy(); return; }
      const bytes = Buffer.from(await reply.arrayBuffer());
      if (custom && await custom.reply(new URL(request.url).pathname, reply.status, bytes, request) === "drop") {
        // The line drops in the middle of the reply. Chromium sends a request again by itself when nothing at all came back.
        outgoing.writeHead(200, { "content-type": "application/json", "content-length": String(bytes.length) });
        outgoing.write(bytes.subarray(0, 1), () => setTimeout(() => incoming.socket.destroy(), 50));
        return;
      }
      outgoing.writeHead(reply.status, [...reply.headers].filter(([name]) => name !== "strict-transport-security" && name !== "content-security-policy"));
      outgoing.end(bytes);
    } catch (error) {
      side.calls.push("page crashed " + incoming.url + " " + String(error));
      outgoing.writeHead(500).end();
    }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as AddressInfo).port;

  const addressOf = async (id: number, slug: string) => {
    const visit = await mintTestToken((await testVisitSecret(env))!, id, { test: true }, Math.floor(Date.now() / 1000));
    return `http://${host}:${port}/lg/${slug}?lg_test=${encodeURIComponent(visit)}`;
  };
  const reprice = async (cents: number) => {
    const doc = await ok(sqlite, "GET", "/dyn/l8/offers/" + shown);
    for (const row of doc.products) if (row.name === PLAN) row.regular_cents = cents;
    await ok(sqlite, "PUT", "/dyn/l8/offers/" + shown, doc);
  };

  const args = ["--host-resolver-rules=MAP *.t07.test 127.0.0.1",
    // The local page needs the same browser abilities as a secure one.
    "--unsafely-treat-insecure-origin-as-secure=*.t07.test"];
  const engine = browser ??= await chromium.launch({ args });
  const context = await engine.newContext({ viewport: { width: setup.width ?? 390, height: 900 }, locale: "en-US", hasTouch: !!setup.balance || !!custom,
    ...((signedOut || saleCheckout) && { timezoneId: "America/New_York" }), ...((terminal || signedOut || half || saleCheckout) && { userAgent: READER }) });
  const page = await context.newPage();
  const connect = (tab: Page, buyer: Kit["buyer"]) => connectBuyer(tab, buyer, side, host, answer, custom);
  async function close() {
    await context.close();
    server.closeAllConnections();
    await new Promise(done => server.close(done));
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    sqlite.close();
  }
  try {
    await connect(page, buyer);
    await setup.before?.(page);
    const promo = emailOffer?.promo ?? (half?.link ? PROMO : undefined);
    const address = await addressOf(row.id, "plans") + (promo ? "&promo=" + encodeURIComponent(promo) : "");
    await setup.arrange?.({ env, sqlite, side, page, card, shown, site: "t07", quote, buyer, ok: (...asked) => ok(sqlite, ...asked), addressOf });
    await page.goto(address, { waitUntil: custom ? "domcontentloaded" : "load" });
    if (setup.balance) await page.locator("input:visible").first().fill(BUYER.email);
    if (!terminal && !custom) await page.getByText("See the plans").click();
    return { page, side, plan, connect, reprice, address, port, offer: card, quote: quote.public_id as string, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function connectBuyer(page: Page, buyer: Kit["buyer"], side: PriceSide, host: string,
  answer: (request: Request, from: "browser") => Promise<Response>, custom: Setup["checkout"]) {
  page.setDefaultTimeout(10_000);
  // Context routing also catches an accidental new window's first navigation.
  const target = custom?.registration ? page.context() : page;
  await target.route(/^https?:\/\//, async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === host) return route.continue();
    if (url.hostname === "js.stripe.com") return route.fulfill({ contentType: "application/javascript", body: cardScript });
    if (url.hostname === "store.payproglobal.com") {
      side.payproOpened++;
      // No content: the browser stays on our page, as while a slow shop loads.
      if (await custom?.opened(url.href) === "stay") return route.fulfill({ status: 204 });
      return route.fulfill({ contentType: "text/html", body: "<!doctype html><p>The PayPro shop</p>" });
    }
    if (url.origin !== side.home) return route.abort();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key", "access-control-allow-methods": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const incoming = new Request(url, { method: request.method(), headers: request.headers(), body: request.postData() });
    const reply = custom?.registration && url.pathname === "/auth/register" && request.method() === "POST"
      ? await custom.registration.register(incoming)
      : await answer(incoming, "browser");
    return route.fulfill({ status: reply.status, headers: { ...cors, "content-type": "application/json" }, body: await reply.text() }).catch(() => {});
  });
  await page.exposeFunction("__standInCards", (operation: "read" | "pay", secret: string, wallet: boolean) =>
    operation === "pay" && custom ? custom.confirm(side, secret, wallet) : side.browser(operation, secret, wallet));
  await page.exposeFunction("__standInSheet", (cents: number) => { side.walletSheets.push(cents); });
  page.on("pageerror", error => side.calls.push("page error " + error.message));
  if (!custom?.registration && !custom?.emailOffer) await page.addInitScript(account => { (globalThis as unknown as Fields).__LG_DYN_ACCOUNT__ = account; }, { accessToken: buyer.token, userId: buyer.id, email: buyer.email });
}
