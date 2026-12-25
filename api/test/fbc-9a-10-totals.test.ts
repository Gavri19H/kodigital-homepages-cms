import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const offerId = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const planId = "lgpi_month";
const listId = "lgpr_timer";
const clock = { id: "t1", start: "paywall", seconds: 2 };
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
let built: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => { built = await buildDynamicRuntime(); });
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] }); });
afterEach(() => { vi.useRealTimers(); });

function storage() {
  const entries = new Map<string, string>();
  return {
    get length() { return entries.size; },
    key: (i: number) => [...entries.keys()][i] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  };
}

type Options = {
  timed?: boolean; listName?: string; texts?: Record<string, string>; preparedCents?: number; intentCents?: number;
  timedPrepare?: Promise<void>; intentReady?: Promise<void>; provider?: "stripe" | "paypro"; currency?: string;
  splitSummary?: boolean; plans?: boolean; firstCents?: number; trialDays?: number; regular?: number; charged?: { regularCents?: number; renewalCents?: number }; renews?: number; convertDisplay?: boolean;
};

async function checkout(options: Options = {}) {
  const timed = options.timed !== false;
  const provider = options.provider ?? "stripe";
  const document = miniDocument('<html><head></head><body><section data-lg-section data-lg-index="0">' +
    '<div data-lg-dyn="Checkout" data-lg-dyn-id="checkout"></div>' +
    (options.splitSummary ? '<div data-lg-dyn="Checkout" data-lg-dyn-id="summary"></div>' : "") + '</section></body></html>');
  document.readyState = "loading";
  const observed = new Map<MiniNode, () => void>();
  class MutationObserver {
    private target?: MiniNode;
    constructor(private readonly changed: () => void) {}
    observe(target: MiniNode) {
      this.target = target;
      let queued = false;
      observed.set(target, () => {
        if (queued) return;
        queued = true;
        queueMicrotask(() => { queued = false; if (this.target) this.changed(); });
      });
    }
    disconnect() { if (this.target) observed.delete(this.target); this.target = undefined; }
  }
  function mutation(node: MiniNode) {
    for (let el: MiniNode | null = node; el; el = el.parentNode) observed.get(el)?.();
  }
  class PageElement extends MiniNode {
    get dataset() {
      const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
      return new Proxy<Record<string, string>>({}, {
        get: (_, key: string) => this.getAttribute(attr(key)) ?? undefined,
        set: (_, key: string, value: string) => { this.setAttribute(attr(key), value); return true; },
      });
    }
    get isConnected() {
      let root: MiniNode = this;
      while (root.parentNode) root = root.parentNode;
      return root === document.root;
    }
    override appendChild(child: MiniNode) {
      const added = super.appendChild(child);
      mutation(this);
      return added;
    }
    insertBefore(child: MiniNode, before: MiniNode) {
      this.appendChild(child);
      this.childNodes.splice(this.childNodes.indexOf(before), 0, this.childNodes.pop()!);
      return child;
    }
    override setAttribute(key: string, value: string) { super.setAttribute(key, value); if (key === "hidden") mutation(this); }
    override removeAttribute(key: string) { super.removeAttribute(key); if (key === "hidden") mutation(this); }
  }
  for (const el of document.root.all()) Object.setPrototypeOf(el, PageElement.prototype);
  document.createElement = tag => new PageElement(tag);
  const part = { type: "Checkout", question_id: "checkout", dyn_id: "checkout", props: {
    mode: "buy", source: { offer: offerId }, plans_look: "cards", price_shown: "total",
    show: { summary: !options.splitSummary, payment: true, plans: !!options.plans, guarantee: false },
    ...(options.charged && { products: ["month"], plan_cards_look: { line_under_button: "Then {renews_at}" } }),
    ...(timed && { timed_list: { timer: clock.id, list: "timer_discount" } }),
    ...(options.texts && { texts: options.texts }),
  } };
  const section = { section_public_id: clock.start, components: [part] };
  if (options.splitSummary) section.components.push({ ...part, question_id: "summary", dyn_id: "summary",
    props: { ...part.props, show: { ...part.props.show, payment: false, summary: true } } });
  const engine = { config: { quote_id: "walk", variant_label: "A", funnel_variant_id: "variant",
    sections: [section], dyn: { quote: { variables: { timers: timed ? [clock] : [] } } } },
    sectionEl: () => document.querySelector("section"), current: () => 0, answers: () => ({}), next: vi.fn(),
  };
  const packUrl = (name: string) => "/lg/runtime/dyn/" + built.packs[name]!.file;
  const requests: Array<{ amountCents: number; priceListId?: string }> = [];
  const prepares: Array<string | undefined> = [];
  const intents = new Map<string, number>();
  const charges: number[] = [];
  const cardAmounts: number[] = [];
  const unexpected: string[] = [];

  // Stand-ins end at the same prepare, intent, Stripe confirmation and invoice boundaries as dyn-l10-mock.
  // The mock invoice credits the confirmed intent, independently of either label drawn by the packs.
  const fetch = async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    switch (url) {
      case "/lg/dyn/l8/offer": return Response.json({
        offer: { id: offerId, name: "Walking plans", provider, mode: "test" }, arm: "fixed", applied: {}, ticket: "signed",
        currency: options.convertDisplay ? { code: "USD", display: "EUR", decimals: 2, rate: 0.9 }
          : { code: "USD", display: "USD", decimals: 2, rate: 1 },
        products: [{ id: planId, key: "month", name: "Four weeks", kind: "subscription", regular_cents: options.regular ?? 2499, first_cents: options.firstCents, renews_into: options.renews && "next", trial_days: options.trialDays,
          interval: { unit: "week", count: 4 } }, ...(options.renews ? [{ id: "next", key: "next", name: "Next", kind: "subscription", regular_cents: options.renews,
          interval: { unit: "week", count: 4 } }] : [])],
        price_lists: [{ id: listId, key: "timer_discount", name: options.listName ?? "Timer discount", kind: "extra",
          items: [{ product: "month", price_cents: 1699 }] }],
      });
      case "/lg/dyn/pay/prepare": {
        prepares.push(body.price_list_id);
        if (body.price_list_id === listId) await options.timedPrepare;
        return Response.json({ provider, identity: "app_account", mode: "test", productKind: "subscription",
          appPlanId: planId, planType: "4_week", productName: "Four weeks", publishableKey: "pk_test_mock",
          amountCents: body.price_list_id === listId ? 1699 : options.preparedCents ?? 2499, currency: options.currency ?? "usd", ...options.charged,
          wallets: { apple_pay: false, google_pay: false }, stripePackUrl: packUrl("l10-stripe"), payproPackUrl: packUrl("l10-paypro"),
        }, { headers: { "X-Lg-Checkout-Pack": packUrl("l10-checkout"), "X-Lg-Form-Pack": packUrl("l10-form") } });
      }
      case "/lg/dyn/pay/stripe/intent": {
        await options.intentReady;
        const amount = options.intentCents ?? (body.price_list_id === listId ? 1699 : options.preparedCents ?? 2499);
        const clientSecret = "pi_test_secret_" + body.attempt_id;
        intents.set(clientSecret, amount);
        return Response.json({ type: "payment", attemptId: body.attempt_id, subscriptionId: "sub_test", clientSecret,
          finalize_token: "test-proof", currency: options.currency ?? "usd", amountCents: amount });
      }
      case "/lg/dyn/pay/stripe/finalize":
        expect(charges).toHaveLength(1);
        expect(body.subscription_id).toBe("sub_test");
        return Response.json({ transactionId: "sub_test", amountCents: charges[0], currency: options.currency ?? "usd", planId,
          planType: "4_week", firstAcquisition: "first", cardFunding: "credit" });
      default: unexpected.push(url); throw new Error("Unexpected fixture request " + url);
    }
  };
  const Stripe = () => ({
    elements({ amount }: { amount: number }) {
      return {
        create: () => ({ on() {}, mount() {}, destroy() {} }),
        update: (next: { amount: number }) => { amount = next.amount; },
        submit: async () => { cardAmounts.push(amount); return {}; },
      };
    },
    createPaymentMethod: async () => ({ paymentMethod: { id: "pm_test", card: { funding: "credit" } } }),
    confirmPayment: async ({ clientSecret }: { clientSecret: string }) => {
      const amount = intents.get(clientSecret);
      if (amount === undefined) throw new Error("Unknown mock intent");
      charges.push(amount);
      return { paymentIntent: { status: "succeeded", amount_received: amount } };
    },
  });
  const events = new EventTarget();
  const warn = vi.fn();
  const sandbox = createContext({
    document, fetch, Stripe, crypto, URL, URLSearchParams, Date, setTimeout, clearTimeout, setInterval, clearInterval, MutationObserver,
    CustomEvent, AbortController, Headers, CSS: { escape: String }, Node: { TEXT_NODE: 3 }, Element: PageElement, HTMLElement: PageElement,
    localStorage: storage(), sessionStorage: storage(), location: new URL("https://checkout.invalid/lg/walk"),
    getComputedStyle: () => ({ getPropertyValue: () => "" }), console: { warn },
    addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
  });
  sandbox.window = sandbox;
  const runtime = runInContext(built.engine.js + "\nwindow.__LG_DYN__", sandbox);
  for (const pack of ["l1", "l1-calc", "l9-payment", "l9", "l10"]) runInContext(built.packs[pack]!.js, sandbox);
  runtime.loadPack = async (url: string) => {
    const pack = Object.values(built.packs).find(asset => url === "/lg/runtime/dyn/" + asset.file);
    if (!pack) throw new Error("Unknown local pack " + url);
    runInContext(pack.js, sandbox);
  };
  const mount = runtime.payment.mount;
  runtime.payment.mount = (el: MiniNode, req: (typeof requests)[number], callbacks: unknown) => {
    requests.push(req);
    mount(el, req, callbacks);
  };
  runtime.c("boot", engine);
  await flush();
  onTestFinished(() => {
    expect(warn.mock.calls).toEqual([]);
    expect(unexpected).toEqual([]);
  });
  const find = (selector: string) => document.querySelector(selector);
  const pay = () => find(".lg-dyn-pay-submit")!;
  return {
    text: (selector: string) => find(selector)?.textContent,
    find, pay, requests, prepares, cardAmounts, charges, next: engine.next,
    summary: () => find("[data-l9-total]")!.textContent,
    expire: async () => { vi.advanceTimersByTime(clock.seconds * 1000); await flush(); },
    purchase: async () => { pay().click(); await flush(); },
  };
}

it("remounts the regular request at zero and uses the prepared amount for summary, Pay and invoice", async () => {
  const page = await checkout({ texts: { pay: "Pay {amount}" }, preparedCents: 1299 });
  const first = page.pay();
  expect([page.summary(), first.textContent, page.requests[0]?.amountCents]).toEqual(["Total today:$16.99", "Pay $16.99", 1699]);
  await page.expire();
  expect(page.pay()).not.toBe(first);
  expect(page.prepares).toEqual([listId, undefined]);
  expect(page.requests.map(req => req.amountCents)).toEqual([1699, 2499]);
  const shown = [page.summary(), page.pay().textContent];
  await page.purchase();
  expect({ shown, card: page.cardAmounts, paid: page.charges }).toEqual({
    shown: ["Total today:$12.99", "Pay $12.99"], card: [1299], paid: [1299],
  });
  expect(page.next).toHaveBeenCalledOnce();
});

// S0-0362 (1), (2)
it.each([[false], [true]])("says the charged 8.00 on the card, the discount, the total and the button when the offer said 5.00 (summary apart %s)", async splitSummary => {
  const page = await checkout({ timed: false, plans: true, splitSummary, firstCents: 500, preparedCents: 800 });
  await flush();
  const form = page.pay();
  expect({ card: page.text("[data-l9-plan] [data-l9-price]"), discount: page.text("[data-l9-discount]"), total: page.summary(), button: form.textContent })
    .toEqual({ card: "$8.00", discount: "Introductory discount (67%)\u2212$16.99", total: "Total today:$8.00", button: "Pay $8.00" });
  await page.purchase();
  expect([page.pay() === form, page.prepares.length, page.charges]).toEqual([true, 1, [800]]);
});

// S0-0383 (i): the form names the regular prices the app charges.
it.each([
  ["i-1", { preparedCents: 2999, charged: { regularCents: 2999 } }, ["$29.99", "$29.99", undefined, "$29.99", "Then $29.99"]],
  ["i-2", { firstCents: 999, preparedCents: 999, charged: { regularCents: 2999 } }, ["$9.99", "$29.99", "\u2212$20.00", "$9.99", "Then $29.99"]],
  ["i-3", { renews: 4000, charged: { renewalCents: 4500 } }, ["$24.99", "$24.99", undefined, "$24.99", "Then $45.00"]],
  ["i-4", { charged: {} }, ["$24.99", "$24.99", undefined, "$24.99", "Then $24.99"]],
] as const)("%s: every line says what is charged", async (id, options, [card, line, discount, total, renewal]) => {
  const page = await checkout({ timed: false, plans: true, ...options });
  await flush();
  expect([page.text("[data-l9-plan] [data-l9-price]"), page.text("[data-l9-line] [data-l9-amount]"), page.text("[data-l9-discount] [data-l9-amount]"),
    page.text("[data-l9-total] [data-l9-amount]"), page.text("[data-l9-renewal]")]).toEqual([card, line, discount, total, renewal]);
  expect(page.pay().textContent).toBe("Pay " + total);
  expect(page.text(".lg-dyn-pay-total")).toBe(id === "i-4" ? "" : `Your total is now ${total}. Confirm this amount to pay.`);
});

// S0-0379 D
it.each([[false], [true]])("keeps the price of a free trial on the card, asks 0.00 today and says what comes after (summary apart %s)", async splitSummary => {
  const page = await checkout({ timed: false, plans: true, splitSummary, trialDays: 3, preparedCents: 0 });
  await flush();
  expect({ card: page.text("[data-l9-plan] [data-l9-price]"), total: page.summary(), button: page.pay().textContent, line: page.text("[data-l9-trial]"),
    asked: page.requests.map(req => req.amountCents), notice: page.text(".lg-dyn-pay-total") })
    .toEqual({ card: "$24.99", total: "Total today:$0.00", button: "Pay $0.00", line: "Free for 3 days, then $24.99 every 4 weeks.", asked: [0], notice: "" });
});

it.each([[undefined, "Pay $24.99"], [{ pay: "Join now" }, "Join now"]])("names the amount on Pay unless the operator set the words (%j)", async (texts, label) => {
  expect((await checkout({ timed: false, texts })).pay().textContent).toBe(label);
});

it.each([
  ["Timer discount", undefined, "Timer discount (32%)"],
  ["Timer DISCOUNT", undefined, "Timer DISCOUNT (32%)"],
  ["FlashDiscount", undefined, "FlashDiscount (32%)"],
  ["Winter", undefined, "Winter discount (32%)"],
  // contract B12, L9a-42
  ["Timer discount", "{list} discount ({%})", "Timer discount (32%)"],
  ["FlashDISCOUNT", "Saved with {list} DISCOUNT: {%} −{amount}", "Saved with FlashDISCOUNT: 32%"],
  ["Winter", "Saved with {list} DISCOUNT: {%} −{amount}", "Saved with Winter DISCOUNT: 32%"],
  ["Winter discount", "{list} discounted rate ({%})", "Winter discount discounted rate (32%)"],
] as const)("uses the list name %s and respects authored wording %s", async (listName, discount_line, expected) => {
  const page = await checkout({ listName, texts: { ...(discount_line && { discount_line }) } });
  expect(page.find("[data-l9-discount] [data-l9-label]")?.textContent).toBe(expected);
  await page.purchase();
  expect(page.charges).toEqual([1699]);
});

it("keeps the regular total and charge when the timer ends without server repricing", async () => {
  const page = await checkout();
  expect(page.pay().textContent).toBe("Pay $16.99");
  await page.expire();
  expect(page.find("[data-l9-discount]")).toBeNull();
  expect([page.summary(), page.pay().textContent, page.requests.at(-1)?.amountCents]).toEqual(["Total today:$24.99", "Pay $24.99", 2499]);
  await page.purchase();
  expect(page.charges).toEqual([2499]);
});

it.each(["Reconfirm 24.99: {total} or {total}.", "Reconfirm before 12:00"])(
  "updates inline amounts on intent repricing and waits for a second confirmation with %s", async revised_total => {
    const page = await checkout({ timed: false, intentCents: 1099, texts: {
      total: "Was $24.99. Pay {amount} today ({amount}).", pay: "Buy {amount}", pay_amount: "Confirm {amount}", revised_total,
    } });
    expect(page.pay().textContent).toBe("Buy $24.99");
    await page.purchase();
    expect(page.charges).toEqual([]);
    expect(page.pay().textContent).toBe("Confirm $10.99");
    expect(page.summary()).toBe("Was $24.99. Pay $10.99 today ($10.99).");
    await page.purchase();
    expect(page.charges).toEqual([1099]);
    expect(page.next).toHaveBeenCalledOnce();
  },
);

it("uses the PayPro confirm amount including the provider's currency digits", async () => {
  const page = await checkout({ provider: "paypro", timed: false, preparedCents: 1299, currency: "jpy" });
  const yen = new Intl.NumberFormat(undefined, { style: "currency", currency: "JPY" }).format(1299);
  expect(page.summary()).toBe("Total today:" + yen);
  expect(page.pay().textContent).toBe("Pay " + yen);
});

it("repeats the card's converted price in a separate summary and on Pay", async () => {
  const page = await checkout({ splitSummary: true, convertDisplay: true, preparedCents: 1299 });
  expect(page.find("[data-l9-line] [data-l9-amount]")!.textContent).toContain("22.49");
  // X108 (3): the pay button shows the same price as the card above it; the amount and currency charged stand beside the button.
  expect([page.summary(), page.pay().textContent]).toEqual(["Total today:€15.29", "Pay €15.29"]);
  expect(page.find(".lg-dyn-pay-charge")!.textContent).toBe("$16.99 USD");
  await page.expire();
  expect([page.summary(), page.pay().textContent]).toEqual(["Total today:$12.99", "Pay $12.99"]);
  await page.purchase();
  expect(page.charges).toEqual([1299]);
});

it.each(["stripe", "paypro"] as const)("repeats the card's converted price on Pay and names the %s charge directly above it", async provider => {
  const page = await checkout({ provider, timed: false, convertDisplay: true });
  expect([page.summary(), page.pay().textContent]).toEqual(["Total today:€22.49", "Pay €22.49"]);
  const charge = page.find(".lg-dyn-pay-charge")!;
  expect(charge.textContent).toBe("$24.99 USD");
  const beside = charge.parentNode!.childNodes;
  expect(beside[beside.indexOf(charge) + 1]).toBe(page.pay());
  if (provider === "stripe") {
    await page.purchase();
    expect(page.charges).toEqual([2499]);
  }
});

it("shows no charge line without a converted price, and none beside a revised total", async () => {
  expect((await checkout({ timed: false })).find(".lg-dyn-pay-charge")).toBeNull();
  const page = await checkout({ timed: false, convertDisplay: true, preparedCents: 1299 });
  expect(page.pay().textContent).toBe("Pay $12.99");
  expect(page.find(".lg-dyn-pay-charge")?.textContent || "").toBe("");
});

it("keeps the operator's confirmation wording and displays the revised amount when no placeholder was supplied", async () => {
  const page = await checkout({ timed: false, preparedCents: 1299, texts: { pay_amount: "Confirm today" } });
  expect([page.summary(), page.pay().textContent]).toEqual(["Total today:$12.99", "Confirm today $12.99"]);
  await page.purchase();
  expect(page.charges).toEqual([1299]);
});

it("ignores a late timed prepare after the regular form has mounted", async () => {
  let finish!: () => void;
  const timedPrepare = new Promise<void>(resolve => { finish = resolve; });
  const page = await checkout({ timedPrepare, preparedCents: 1299 });
  await page.expire();
  const regular = page.pay();
  finish();
  await flush();
  expect(page.pay()).toBe(regular);
  expect([page.summary(), regular.textContent]).toEqual(["Total today:$12.99", "Pay $12.99"]);
  await page.purchase();
  expect(page.charges).toEqual([1299]);
});

it("holds the submitted amount in a separate summary if the timer expires during card authorization", async () => {
  let release!: () => void;
  const intentReady = new Promise<void>(resolve => { release = resolve; });
  const page = await checkout({ splitSummary: true, intentReady });
  const submitted = page.pay();
  await page.purchase();
  await page.expire();
  expect(page.pay()).toBe(submitted);
  expect([page.summary(), submitted.textContent]).toEqual(["Total today:$16.99", "Pay $16.99"]);
  expect(page.prepares).toEqual([listId]);
  expect(page.charges).toEqual([]);
  release();
  await flush();
  expect(page.charges).toEqual([1699]);
  expect(page.next).toHaveBeenCalledOnce();
});

it("keeps a regular checkout's summary markup and request bytes", async () => {
  const page = await checkout({ timed: false });
  expect(page.find("[data-l9-summary]")!.innerHTML).toBe('<div data-l9-line=""><span data-l9-label="">Four weeks</span>' +
    '<span data-l9-amount="">$24.99</span></div><div data-l9-total=""><span data-l9-label="">Total today:</span>' +
    '<span data-l9-amount="">$24.99</span></div>');
  // contract B3, L9a-41
  expect(JSON.stringify(page.requests)).toBe(JSON.stringify([{ offerId, planId, mode: "buy",
    ticket: "signed", amountCents: 2499, currency: "USD", productKey: "month", variantLabel: "A", quote: "walk", emit_moments: true, checkoutSource: offerId }]));
  expect(page.pay().textContent).toBe("Pay $24.99"); // S0-0362 (2)
  await page.purchase();
  expect(page.charges).toEqual([2499]);
});
