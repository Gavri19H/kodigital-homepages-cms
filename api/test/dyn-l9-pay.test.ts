// @vitest-environment node
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkoutInspector } from "../src/admin/leadgen/dynamic/l9/inspector";
import type { PaymentHost } from "../src/public/leadgen/dynamic/client/hooks";
import { projectCheckout, type CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import { productPrice, type OfferAnswer, type OfferPriceList, type OfferProduct } from "../src/public/leadgen/dynamic/l9/client/price";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { ACTION_APPLY_PRICE_LIST, DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

// The Walk fixture's amounts are in offer-currency cents, including the amounts
// a payment host receives when the visitor sees a different display currency.
const four: OfferProduct = {
  id: "lgpi_four_week", key: "four_week", name: "4-Week", kind: "subscription", addon: false,
  interval: { unit: "week", count: 4 }, regular_cents: 2999,
};
const twelve: OfferProduct = {
  ...four, id: "lgpi_twelve_week", key: "twelve_week", name: "12-Week",
  interval: { unit: "week", count: 12 }, regular_cents: 7790,
};
const sale: OfferPriceList = {
  id: "lgpr_bf", key: "black_friday", name: "Black Friday", kind: "sale",
  items: [{ product: four.key, price_cents: 1169 }, { product: twelve.key, price_cents: 2999 }],
};
const exit: OfferPriceList = {
  id: "lgpr_exit", key: "exit_discount", name: "Exit discount", kind: "extra",
  items: [{ product: four.key, price_cents: 929 }, { product: twelve.key, price_cents: 2399 }],
};
const walk: OfferAnswer = {
  offer: { id: "lgpo_walk", name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: true, google_pay: true } },
  currency: { code: "USD", display: "USD", rate: 1, decimals: 2 },
  products: [twelve, four], price_lists: [sale, exit], applied: { sale: sale.key },
  arm: "fixed", ticket: "fixture-ticket",
};
const config = { quote_id: "lgq_walk", variant_label: "four weeks first" };
type Receipt = Parameters<Parameters<PaymentHost["mount"]>[2]["success"]>[0];
const receipt: Receipt = { transactionId: "tx_1", amount: 11.69, currency: "usd", provider: "stripe" };
const extras = {
  planName: "Walk membership", planType: "four_weeks", firstPurchase: "returning", predictedValue: 0,
  cardFunding: "debit", paymentMethod: "digital_wallet", contentName: "4 Week Plan", addonId: "addon_01", addonName: "Reset",
} as const;

// These modules are type-checked in tsconfig.runtime.json. Import their actual
// implementation here without pulling the visitor DOM into the Worker project.
const client = "../src/public/leadgen/dynamic/l9/client/";
type Price = ReturnType<typeof productPrice>;
const { buildPaymentRequest, buildPurchaseProps } = await vi.importActual<{
  buildPaymentRequest(answer: OfferAnswer, plan: OfferProduct, price: Price, page: typeof config): Record<string, unknown>;
  buildPurchaseProps(result: Receipt, planKey: string): Record<string, unknown>;
}>(client + "pay");
const { buildSummaryLines } = await vi.importActual<{
  buildSummaryLines(answer: OfferAnswer, plan: OfferProduct, price: Price,
    settings: Pick<CheckoutProps, "items" | "texts" | "show_save_line">): Array<[
      { kind: "line" | "discount" | "total"; amount: string } | "save", string,
    ]>;
}>(client + "summary");

function money(cents: number): string {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(cents / 100);
}

describe("the Walk order summary and payment request", () => {
  it.each([
    { list: sale, extra: undefined }, { list: exit, extra: exit.key },
  ])("sends the winning $list.name list id and offer-currency cents to L10", ({ list, extra }) => {
    const answer = { ...walk, currency: { ...walk.currency, display: "JPY", decimals: 0, rate: 155 } };
    const price = productPrice(answer, four, extra);
    expect(buildPaymentRequest(answer, four, price, config)).toEqual({
      offerId: walk.offer.id, planId: four.id, mode: "buy", ticket: walk.ticket, priceListId: list.id,
      amountCents: list.items[0]!.price_cents, currency: walk.currency.code, productKey: four.key,
      // contract B3, L9a-41
      quote: config.quote_id, variantLabel: config.variant_label, emit_moments: true, checkoutSource: walk.offer.id,
    });
  });

  it.each([undefined, 0, 1399])("omits the list id outside a sale with first_cents=%s", first_cents => {
    const plan = { ...four, first_cents };
    const answer = { ...walk, products: [plan], applied: {} };
    const req = buildPaymentRequest(answer, plan, productPrice(answer, plan), config);
    expect(req).not.toHaveProperty("priceListId");
    // contract B3, L9a-41
    expect(req).toMatchObject({ amountCents: first_cents ?? plan.regular_cents, emit_moments: true });
  });

  it("builds the order summary from the summary name, regular price and Black Friday saving", () => {
    const summaryName = "4 Week Plan (Join)";
    const today = sale.items[0]!.price_cents;
    const saved = four.regular_cents - today;
    const pct = Math.floor(100 * saved / four.regular_cents);
    const rows = buildSummaryLines(walk, four, productPrice(walk, four), {
      items: { [four.key]: { name: "Display name", summary_name: summaryName } },
    });
    expect(rows).toEqual([
      [{ kind: "line", amount: money(four.regular_cents) }, summaryName],
      [{ kind: "discount", amount: "−" + money(saved) }, sale.name + " discount (" + pct + "%)"],
      [{ kind: "total", amount: money(today) }, "Total today:"],
    ]);
  });

  it("uses the name shown and the operator's discount, total and save lines under the exit list", () => {
    const today = exit.items[0]!.price_cents;
    const saved = four.regular_cents - today;
    const pct = Math.floor(100 * saved / four.regular_cents);
    expect(buildSummaryLines(walk, four, productPrice(walk, four, exit.key), {
      items: { [four.key]: { name: "Walking plan" } }, show_save_line: true,
      texts: { discount_line: "{list} ({%})", total: "Due now:", save_line: "Saved {amount} on {list}" },
    })).toEqual([
      [{ kind: "line", amount: money(four.regular_cents) }, "Walking plan"],
      [{ kind: "discount", amount: "−" + money(saved) }, exit.name + " (" + pct + "%)"],
      [{ kind: "total", amount: money(today) }, "Due now:"],
      ["save", "Saved " + money(saved) + " on " + exit.name],
    ]);
    const offSale = { ...walk, applied: {} };
    const regular = buildSummaryLines(offSale, four, productPrice(offSale, four), {});
    expect(regular).toEqual([
      [{ kind: "line", amount: money(four.regular_cents) }, four.name],
      [{ kind: "total", amount: money(four.regular_cents) }, "Total today:"],
    ]);
  });
});

describe("purchase moment properties", () => {
  const required = {
    transaction_id: receipt.transactionId, amount: receipt.amount, currency: "USD",
    provider: receipt.provider, plan_key: four.key, purchase_kind: "plan",
  };
  const additional = {
    plan_type: extras.planType, first_purchase: extras.firstPurchase, predicted_value: extras.predictedValue,
    card_funding: extras.cardFunding, payment_method: extras.paymentMethod, content_name: extras.contentName,
  };

  it("accepts the frozen host's basic receipt and omits unknown extra properties", () => {
    const props = buildPurchaseProps(receipt, four.key);
    expect(props).toMatchObject(required);
    for (const key of Object.keys(additional)) expect(props).not.toHaveProperty(key);
  });

  it("maps each optional payment fact supplied by the host, including a zero prediction", () => {
    const result = { ...receipt, ...extras };
    expect(buildPurchaseProps(result, four.key)).toMatchObject({ ...required, ...additional });
    const partial = { ...receipt, cardFunding: "credit" };
    const props = buildPurchaseProps(partial, four.key);
    expect(props.card_funding).toBe(partial.cardFunding);
    expect(props).not.toHaveProperty("first_purchase");
  });
});

// Add the visitor element APIs used by Checkout to the repository's node DOM.
class VisitorElement extends MiniNode {
  lgShow?: (visible: boolean) => void;
  onclick?: () => void;
  readonly dataset = new Proxy<Record<string, string>>({}, {
    get: (target, key) => typeof key === "string" ? this.getAttribute(this.dataName(key)) ?? undefined : Reflect.get(target, key),
    set: (target, key, value: string) => {
      if (typeof key !== "string") return Reflect.set(target, key, value);
      this.setAttribute(this.dataName(key), value);
      return true;
    },
  });
  private dataName(key: string): string {
    return "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
  }
  get isConnected(): boolean { return this.closest("body") !== null; }
  get parentElement(): MiniNode | null { return this.parentNode; }
  get firstElementChild(): MiniNode | null { return this.children[0] ?? null; }
  override contains(node: MiniNode): boolean { return this === node || this.all().includes(node); }
  override replaceChildren(...children: MiniNode[]): void {
    this.textContent = "";
    for (const child of children) this.appendChild(child);
  }
}

type PaymentCallbacks = Parameters<PaymentHost["mount"]>[2];
type TestRuntime = {
  c(hook: string, ...args: unknown[]): unknown;
  loadPack(url: string): Promise<void>;
  emit(name: string, props: Record<string, unknown>): void;
  actions: Record<string, (arg: unknown) => void>;
  register(name: string, hooks: { formatText?(text: string): string; ruleValue?(id: string): number | undefined; boot?(api: { l9Guards: { mount?: unknown } }): void }): void;
  payment?: { mount(el: VisitorElement, req: Record<string, unknown>, cb: PaymentCallbacks): void };
};

async function visit(settings: Partial<CheckoutProps>[], answer = walk, saved = new Map<string, string>(), handlerOnly = false) {
  vi.resetModules();
  const doc = miniDocument("<html><head></head><body></body></html>");
  doc.createElement = tag => new VisitorElement(tag);
  const page = Object.assign(new EventTarget(), {
    __LG_DYN__: undefined as TestRuntime | undefined, [DYN_READY_GLOBAL]: undefined as Record<string, unknown> | undefined,
  });
  const fetchOffer = vi.fn(async () => Response.json(answer));
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("location", new URL("https://example.invalid/walking"));
  vi.stubGlobal("CSS", { escape: (s: string) => s });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  });
  vi.stubGlobal("fetch", fetchOffer);
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  vi.stubGlobal("dispatchEvent", page.dispatchEvent.bind(page));

  // Boot on the intro. Both Checkout sections exist in the DOM before entry.
  const sections = [undefined, ...settings].map((props, i) => {
    const el = new VisitorElement("section");
    el.dataset.lgSection = "";
    el.dataset.lgIndex = String(i);
    el.hidden = i > 0;
    doc.body!.appendChild(el);
    const id = "checkout_" + i;
    const comp = { type: "Checkout", question_id: id, dyn_id: id, props: {
      mode: "buy", plans_look: "theme", price_shown: "total", source: { offer: answer.offer.id }, ...props,
    } };
    if (props) {
      const host = new VisitorElement("div");
      host.dataset.lgDyn = "Checkout";
      host.dataset.lgDynId = id;
      el.appendChild(host);
    }
    return { el, section_index: i, section_public_id: "section_" + i, components: props ? [comp] : [] };
  });
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual(client + "pack-guards");
  const runtime = page.__LG_DYN__!;
  if (handlerOnly) {
    // Exercise the callback delivered to pay.ts, retaining real receipt publication.
    runtime.register("pay-handler", { boot(api) { delete api.l9Guards.mount; } });
  }
  await vi.importActual(client + "pack-payment");
  await vi.importActual(client + "pack");
  const emit = vi.spyOn(runtime, "emit");
  const next = vi.fn();
  let current = 0;
  let goal = "";
  runtime.register("test-variables", { formatText: text => text.replace("{{v:goal}}", goal) });
  const timers = settings.flatMap(p => p.timed_list ? [{ id: p.timed_list.timer }] : []);
  runtime.c("boot", { config: { ...config, sections, dyn: { quote: { variables: { timers } } } }, sectionEl: (index: number) => sections[index]?.el,
    current: () => current, next, answers: () => ({}) });

  const offers = await vi.importActual<{
    loadOffer(source: { offer: string }): Promise<OfferAnswer>;
    applyExtraList(key: string): void;
  }>(client + "offer");
  await offers.loadOffer({ offer: answer.offer.id });
  const { paymentState } = await vi.importActual<{
    paymentState: { purchase?: Receipt & { planKey: string }; lastError?: string; subscribers: Set<() => void> };
  }>(client + "pay");
  const mount = vi.fn((el: VisitorElement, req: Record<string, unknown>, cb: PaymentCallbacks) => ({
    el, req, cb, pending: JSON.parse(saved.get("lg_dyn_l9_pending") ?? "null"),
  }));
  function provideHost(): void {
    runtime.payment = { mount };
    page.dispatchEvent(new Event("lg-dyn:payment"));
  }
  function enter(index: number): void {
    const previous = sections[current]!.el;
    const el = sections[index]!.el;
    current = index;
    previous.lgShow!(false);
    previous.hidden = true;
    // render.toggleHidden calls lgShow before it sets or removes hidden.
    el.lgShow!(true);
    el.hidden = false;
  }
  return {
    sections, runtime, next, emit, mount, saved, offers, paymentState, fetchOffer, enter, provideHost, page,
    setGoal: (answer: string) => { goal = answer; },
  };
}

const plansOnly = { plans: true, summary: false, payment: false, guarantee: false };
const paymentOnly = { plans: false, summary: true, payment: true, guarantee: true };
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("reuses a v4 offer visitor ID on browsers without crypto.randomUUID", async () => {
  vi.resetModules();
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null });
  const getRandomValues = vi.fn((bytes: Uint8Array) => {
    bytes.set([0, 1, 2, 3, 4, 5, 0xf6, 7, 0xc8, 9, 10, 11, 12, 13, 14, 15]);
    return bytes;
  });
  vi.stubGlobal("crypto", { getRandomValues });
  const { visitorKey } = await vi.importActual<{ visitorKey(): string }>(client + "offer");

  const id = visitorKey();
  expect(id).toBe("lgv_00010203-0405-4607-8809-0a0b0c0d0e0f");
  expect(visitorKey()).toBe(id);
  expect(getRandomValues).toHaveBeenCalledOnce();
});

describe("shared offer failures", () => {
  const source = { offer: walk.offer.id };
  async function failedOffer(fetchOffer: () => Promise<Response>) {
    vi.resetModules();
    vi.stubGlobal("window", {});
    vi.stubGlobal("location", new URL("https://example.invalid/"));
    vi.stubGlobal("fetch", fetchOffer);
    type State = {
      answer?: OfferAnswer | null; request: Promise<OfferAnswer>; error?: { status: number; code: string };
    };
    const api = await vi.importActual<{
      initOfferPage(quoteId: string): void;
      subscribe(input: typeof source, host: VisitorElement, render: () => void): State;
      loadOffer(input: typeof source, retry?: boolean): Promise<OfferAnswer>;
      canRetryOffer(state: State): boolean;
      offerUnavailable(state: State): boolean;
    }>(client + "offer");
    api.initOfferPage(config.quote_id);
    const state = api.subscribe(source, new VisitorElement("div"), () => {});
    await expect(state.request).rejects.toBeDefined();
    return { api, state };
  }

  it.each([
    { status: 404, code: "no_offer", unavailable: true },
    { status: 400, code: "bad_request", unavailable: false },
    { status: 404, code: "unknown_route", unavailable: false },
  ])("retains HTTP $status/$code without retrying it", async ({ status, code, unavailable }) => {
    const fetchOffer = vi.fn(async () => Response.json({ error: code }, { status }));
    const { api, state } = await failedOffer(fetchOffer);
    expect(state.error).toMatchObject({ status, code });
    expect(api.offerUnavailable(state)).toBe(unavailable);
    expect(api.canRetryOffer(state)).toBe(false);
    await expect(api.loadOffer(source, true)).rejects.toBeDefined();
    expect(fetchOffer).toHaveBeenCalledTimes(1);
  });

  it("shares manual retries across views and honors a successful retry before the next automatic request", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const fetchOffer = vi.fn(async () => Response.json({ error: "signing_key_missing" }, { status: 503 }));
    const { api, state } = await failedOffer(fetchOffer);
    expect(state.error).toMatchObject({ status: 503, code: "signing_key_missing" });
    expect(api.subscribe(source, new VisitorElement("div"), () => {})).toBe(state);
    for (let i = 0; i < 4; i++) {
      expect(api.canRetryOffer(state)).toBe(true);
      const retry = api.loadOffer(source, true);
      expect(api.loadOffer(source, true)).toBe(retry);
      await expect(retry).rejects.toBeDefined();
    }
    fetchOffer.mockResolvedValueOnce(Response.json(walk));
    await expect(api.loadOffer(source, true)).resolves.toEqual(walk);
    await vi.runAllTimersAsync();
    expect(fetchOffer).toHaveBeenCalledTimes(6);
    expect(state.answer).toEqual(walk);
  });

  it.each(["request", "response body"])("recovers from a network failure reading the %s", async point => {
    const fetchOffer = vi.fn(async () => Response.json(walk));
    const offline = new TypeError("offline");
    if (point === "request") fetchOffer.mockRejectedValueOnce(offline);
    else {
      const response = Response.json(walk);
      vi.spyOn(response, "json").mockRejectedValueOnce(offline);
      fetchOffer.mockResolvedValueOnce(response);
    }
    const { api, state } = await failedOffer(fetchOffer);
    expect(api.offerUnavailable(state)).toBe(false);
    expect(api.canRetryOffer(state)).toBe(true);
    await expect(api.loadOffer(source, true)).resolves.toEqual(walk);
    expect(state.answer).toEqual(walk);
    expect(state.error).toBeUndefined();
    expect(fetchOffer).toHaveBeenCalledTimes(2);
  });
});

describe("Checkout screen hooks", () => {
  it.each([
    { provider: "paypro", timed: "summary", list: sale },
    { provider: "stripe", timed: "summary", list: exit },
    { provider: "paypro", timed: "payment", list: exit },
  ] as const)("follows the only $provider form with the timer on the $timed", async ({ provider, timed, list }) => {
    const running = { list: exit.key, timer: "t1" };
    const v = await visit([
      { show: { ...plansOnly, summary: true }, show_save_line: true, timed_list: timed === "summary" ? running : undefined },
      { show: paymentOnly, timed_list: timed === "payment" ? running : undefined },
      // A timer on another page doesn't count: Stripe's untimed form takes over the one beside it.
      ...(provider === "stripe" ? [{ show: plansOnly, timed_list: { list: exit.key, timer: "t2" } }] : []),
    ], { ...walk, products: [four], offer: { ...walk.offer, provider } });
    v.runtime.register("timers", { ruleValue: id => id === "timer:t1" ? 60 : id === "timer:t2" ? 0 : undefined });
    v.provideHost();
    v.enter(1);
    const summary = v.sections[1]!.el;
    const payment = v.sections[2]!.el;
    payment.lgShow!(true);
    payment.hidden = false;
    await flush();
    expect(v.mount).toHaveBeenCalledTimes(1);
    const { req } = v.mount.mock.results[0]!.value;
    expect(req).toMatchObject({ priceListId: list.id, amountCents: list.items[0]!.price_cents });
    const cents = req.amountCents as number;
    for (const el of [summary, payment]) expect(el.querySelector("[data-l9-total]")?.textContent).toContain(money(cents));
    expect(summary.querySelector("[data-l9-save]")?.textContent).toContain(money(four.regular_cents - cents));
    expect(summary.querySelector("[data-l9-price]")?.textContent).toBe(money(cents));
  });

  it("shares Stripe's corrected price and visible renewal across a split timed checkout", async () => {
    const v = await visit([
      { show: { ...plansOnly, summary: true }, timed_list: { list: exit.key, timer: "t1" },
        plan_cards_look: { line_under_button: "Renews at {renews_at}" }, show_save_line: true },
      { show: paymentOnly },
    ], { ...walk, products: [{ ...four, renews_into: twelve.key }, twelve] });
    let seconds = 60;
    v.runtime.register("timers", { ruleValue: id => id === "timer:t1" ? seconds : undefined });
    const observers = new Map<MiniNode, () => void>();
    vi.stubGlobal("MutationObserver", class {
      constructor(private notify: () => void) {}
      observe(el: MiniNode) { observers.set(el, this.notify); }
    });
    v.provideHost();
    v.enter(1);
    const plans = v.sections[1]!.el;
    const payment = v.sections[2]!.el;
    payment.lgShow!(true);
    payment.hidden = false;
    const { el, req } = v.mount.mock.results[0]!.value;
    expect(req.priceListId).toBe(exit.id);
    const names = req.names as (pressed?: boolean) => string[];
    expect(names()).toEqual(["regular", "renewal"]);
    const pay = el.appendChild(new VisitorElement("button"));
    pay.className = "lg-dyn-pay-submit";
    pay.setAttribute("data-lg-pay-charge", "12");
    pay.setAttribute("data-lg-pay-currency", "USD");
    pay.setAttribute("data-lg-pay-regular", "32");
    pay.setAttribute("data-lg-pay-renewal", "70");
    const message = el.appendChild(new VisitorElement("div"));
    message.className = "lg-dyn-pay-total";
    message.textContent = "Your total is now " + money(1200) + ". Confirm this amount to pay.";
    observers.get(el)!();
    await flush();
    for (const part of [plans, payment]) expect(part.querySelector("[data-l9-total]")?.textContent).toContain(money(1200));
    expect(plans.querySelector("[data-l9-save]")?.textContent).toContain(money(2000));
    const card = plans.querySelector("[data-l9-plan]")!;
    expect(card.querySelector("[data-l9-price]")?.textContent).toBe(money(1200));
    const crossed = card.querySelector("[data-l9-crossed]")!;
    const renewal = plans.querySelector("[data-l9-renewal]")!;
    expect(crossed.textContent).toBe(money(3200));
    expect(renewal.textContent).toBe("Renews at " + money(7000));
    for (const node of [crossed, renewal]) Object.assign(node, { checkVisibility: () => !node.hidden });
    expect(names(true)).toEqual(["renewal", "crossed"]);
    renewal.hidden = true;
    expect(names(true)).toEqual(["crossed"]);
    renewal.hidden = false;
    el.fire("submit");
    message.textContent = "Processing";
    observers.get(el)!();
    seconds = 0;
    v.page.dispatchEvent(new Event("lg-dyn-timer-end"));
    expect(plans.querySelector("[data-l9-renewal]")?.textContent).toBe("Renews at " + money(7000));
    expect(plans.querySelector("[data-l9-plan]")).toBe(card);
    expect(plans.querySelector("[data-l9-total]")?.textContent).toContain(money(1200));
    expect(v.mount).toHaveBeenCalledTimes(1);
    expect(v.fetchOffer).toHaveBeenCalledTimes(1);
  });

  it("reads a card without a form and ignores a late renewal for a different pick", async () => {
    const v = await visit([{ show: plansOnly, plan_cards_look: { line_under_button: "Renews at {renews_at}" } }],
      { ...walk, products: [{ ...four, first_cents: 1200 }, twelve], applied: {} });
    let release!: (response: Response) => void;
    v.fetchOffer.mockImplementationOnce(() => new Promise<Response>(resolve => { release = resolve; }));
    v.enter(1);
    await flush();
    const plans = v.sections[1]!.el;
    expect(plans.querySelector("[data-l9-crossed],[data-l9-renewal]")).toBeNull();
    v.fetchOffer.mockResolvedValueOnce(Response.json({ [twelve.id]: { amount: 8000, currency: "usd" } }));
    (plans.querySelectorAll("[data-l9-plan]")[1] as VisitorElement).onclick!();
    await flush();
    expect(plans.querySelector("[data-l9-renewal]")?.textContent).toBe("Renews at " + money(8000));
    release(Response.json({ [four.id]: { amount: 3200, currency: "usd" } }));
    await flush();
    expect(plans.querySelector("[data-l9-crossed]")?.textContent).toBe(money(3200));
    expect(plans.querySelector("[data-l9-renewal]")?.textContent).toBe("Renews at " + money(8000));
    expect(v.fetchOffer).toHaveBeenCalledTimes(3);
  });

  it("matches by timer only while a second form is visible and restores the first form's corrected price", async () => {
    const timed_list = { list: exit.key, timer: "t1" };
    const v = await visit([
      { show: paymentOnly },
      { show: { ...plansOnly, summary: true }, timed_list, show_save_line: true },
      { show: paymentOnly, timed_list },
    ], { ...walk, products: [four], offer: { ...walk.offer, provider: "paypro" } });
    v.runtime.register("timers", { ruleValue: id => id === "timer:t1" ? 60 : undefined });
    const observers = new Map<MiniNode, () => void>();
    vi.stubGlobal("MutationObserver", class {
      constructor(private notify: () => void) {}
      observe(el: MiniNode) { observers.set(el, this.notify); }
    });
    v.provideHost();
    v.enter(1);
    const summary = v.sections[2]!.el;
    summary.lgShow!(true);
    summary.hidden = false;
    const { el } = v.mount.mock.results[0]!.value;
    const pay = el.appendChild(new VisitorElement("button"));
    pay.className = "lg-dyn-pay-submit";
    pay.setAttribute("data-lg-pay-charge", "12");
    pay.setAttribute("data-lg-pay-currency", "USD");
    const message = el.appendChild(new VisitorElement("div"));
    message.className = "lg-dyn-pay-total";
    message.textContent = "Your total is now " + money(1200) + ". Confirm this amount to pay.";
    observers.get(el)!();
    function check(cents: number) {
      expect(summary.querySelector("[data-l9-total]")?.textContent).toContain(money(cents));
      expect(summary.querySelector("[data-l9-price]")?.textContent).toBe(money(cents));
      expect(summary.querySelector("[data-l9-save]")?.textContent).toContain(money(four.regular_cents - cents));
    }
    check(1200);
    const second = v.sections[3]!.el;
    second.lgShow!(true);
    second.hidden = false;
    check(exit.items[0]!.price_cents);
    second.lgShow!(false);
    second.hidden = true;
    check(1200);
    el.fire("submit");
    message.textContent = "We're checking the payment status of this order.";
    observers.get(el)!();
    check(1200);
    expect(v.mount).toHaveBeenCalledTimes(2);
  });

  it("uses only open sections for agreement and identifies the part that owns an expired list", async () => {
    const timed = (timer: string) => ({ show: plansOnly, timed_list: { list: exit.key, timer } });
    const plan = { ...four, first_cents: 1999 };
    const v = await visit([{ show: paymentOnly }, timed("t1"), timed("t1"), timed("t2")],
      { ...walk, products: [plan], applied: {} });
    v.runtime.register("timers", { ruleValue: id => id === "timer:t1" ? 0 : id === "timer:t2" ? 60 : undefined });
    v.provideHost();
    v.enter(1);
    const request = () => v.mount.mock.results.at(-1)!.value.req;
    const show = (index: number, visible: boolean) => {
      const section = v.sections[index]!.el;
      section.lgShow!(visible);
      section.hidden = !visible;
    };
    expect(request().amountCents).toBe(plan.first_cents);
    show(2, true);
    expect(request()).toMatchObject({ amountCents: plan.regular_cents,
      expired: { list: exit.id, timer: "t1", section_public_id: "section_2", dyn_id: "checkout_2" } });
    const form = v.mount.mock.results.at(-1)!.value.el;
    const card = v.sections[2]!.el.querySelector("[data-l9-plan]");
    show(3, true);
    expect(v.mount.mock.results.at(-1)!.value.el).toBe(form);
    expect(v.sections[2]!.el.querySelector("[data-l9-plan]")).toBe(card);
    show(4, true);
    expect(request().amountCents).toBe(plan.first_cents);
    expect(request()).not.toHaveProperty("expired");
    show(4, false);
    expect(request().amountCents).toBe(plan.regular_cents);
  });

  it("keeps the untimed plan and payment at the first price when an expired timer and a running timer disagree", async () => {
    const plan = { ...four, first_cents: 1999 };
    const expired = { show: plansOnly, timed_list: { list: exit.key, timer: "t1" } };
    const running = { show: plansOnly, timed_list: { list: exit.key, timer: "t2" } };
    for (const timers of [[expired, running], [running, expired]]) {
      const v = await visit([...timers, { show: { ...paymentOnly, plans: true } }], {
        ...walk, products: [plan], applied: {},
      });
      v.runtime.register("timers", { ruleValue: id => id === "timer:t1" ? 0 : id === "timer:t2" ? 60 : undefined });
      v.provideHost();
      v.enter(3);
      await flush();
      expect(v.sections[3]!.el.querySelector("[data-l9-price]")?.textContent).toBe(money(plan.first_cents));
      const req = v.mount.mock.results[0]!.value.req;
      expect(req.amountCents).toBe(plan.first_cents);
      expect(req).not.toHaveProperty("priceListId");
      expect(req).not.toHaveProperty("expired");
    }
  });

  it("keeps PayPro's sale list on an untimed payment beside a running timed plan", async () => {
    const v = await visit([
      { show: plansOnly, timed_list: { list: exit.key, timer: "t1" } },
      { show: paymentOnly },
    ], { ...walk, products: [four], offer: { ...walk.offer, provider: "paypro" } });
    v.runtime.register("timers", { ruleValue: id => id === "timer:t1" ? 60 : undefined });
    v.provideHost();
    v.enter(1);
    expect(v.sections[1]!.el.querySelector("[data-l9-price]")?.textContent).toBe(money(exit.items[0]!.price_cents));
    v.enter(2);
    await flush();
    expect(v.mount.mock.results[0]!.value.req).toMatchObject({ priceListId: sale.id, amountCents: sale.items[0]!.price_cents });
  });

  it("renders the Studio-edited Spanish pay button in L10 and the English button for the unedited Checkout", async () => {
    const source = { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV" };
    const node = { type: "Checkout", props: { source, show: paymentOnly, picked_first: four.key, texts: { retry: "Recargar precios" } } };
    const unedited = projectCheckout(node).props;
    const document = miniDocument("<body>" + checkoutInspector.html() + "</body>");
    type Handler = (checkout: typeof node, root: MiniNode) => void;
    const group = vi.fn<(_name: string, handlers: { populate: Handler; collect: Handler }) => void>();
    runInNewContext(checkoutInspector.script, {
      document, window: { __LG_STUDIO_DYN__: { group } }, fetch: async () => Response.json({ offers: [], auctions: [] }),
    });
    const inspector = group.mock.calls[0]![1];
    inspector.populate(node, document.body!);
    document.getElementById("l9-payment-pay")!.value = "Pagar";
    inspector.collect(node, document.body!);
    const v = await visit([projectCheckout(node).props, unedited], {
      ...walk, offer: { ...walk.offer, id: source.offer, provider: "paypro" },
    });

    // Use the real L10 host, form and PayPro renderer. Only the prepare response and script transport are local fixtures.
    Object.assign(v.page, { location: new URL("https://example.invalid/walking") });
    const packUrl = (name: string) => "/lg/runtime/dyn/" + LG_DYN_PACKS["l10-" + name]!.file;
    const names = ["checkout", "form", "paypro"];
    v.runtime.loadPack = async url => {
      const name = names.find(name => packUrl(name) === url);
      if (!name) throw new Error("Unexpected payment pack " + url);
      await vi.importActual("../src/public/leadgen/dynamic/l10/client/pack-" + name);
    };
    const prepare = vi.fn(async (url: string) => {
      if (url !== "/lg/dyn/pay/prepare") throw new Error("Unexpected request " + url);
      return Response.json({
        provider: "paypro", identity: "app_account", amountCents: sale.items[0]!.price_cents, currency: "USD",
        payproPackUrl: packUrl("paypro"),
      }, { headers: { "X-Lg-Checkout-Pack": packUrl("checkout"), "X-Lg-Form-Pack": packUrl("form") } });
    });
    vi.stubGlobal("fetch", prepare);
    await vi.importActual("../src/public/leadgen/dynamic/l10/client/pack");
    for (const [section, expected] of [[1, "Pagar"], [2, "Pay $11.69"]] as const) {
      v.enter(section);
      const el = v.sections[section]!.el;
      await vi.waitFor(() => expect(el.querySelector('[data-lg-pay-confirm="true"]')?.textContent).toBe(expected));
      expect(el.querySelector(".lg-dyn-pay-retry")?.textContent).toBe("Try again");
    }
    expect(prepare).toHaveBeenCalledTimes(2);
  });

  // FULL-INT2 (P13 KR6-P13-11): the boot check reads the published config's data only. The engine's sections also hold
  // live elements (cyclic), which made the earlier JSON.stringify throw and stop the payment pack from booting.
  it.each([[false, 1], [undefined, 0]] as const)("pay_look.load_on_open %s preloads the payment script %i time(s) at boot", async (load, count) => {
    const source = { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV" };
    const props = projectCheckout({ type: "Checkout", props: {
      source, show: paymentOnly, picked_first: four.key, ...(load === false && { pay_look: { load_on_open: false } }),
    } }).props;
    const v = await visit([props], { ...walk, offer: { ...walk.offer, id: source.offer, provider: "paypro" } });
    Object.assign(v.page, { location: new URL("https://example.invalid/walking") });
    const errors = vi.spyOn(console, "error");
    await vi.importActual("../src/public/leadgen/dynamic/l10/client/pack");
    // preloadStripe sets the link's rel / as / href properties (the visitor DOM here keeps them as plain fields).
    const head = (globalThis as unknown as { document: MiniNode }).document.querySelector("head")!;
    const preloads = head.children
      .map((link: MiniNode) => link as unknown as { rel?: string; href?: string })
      .filter(link => link.rel === "preload" && link.href === "https://js.stripe.com/v3/");
    expect(preloads).toHaveLength(count);
    expect(errors.mock.calls.filter(call => String(call[0]).includes("l10 boot"))).toEqual([]);
  });

  it("uses the paywall pick on the payment screen and emits its section moments once", async () => {
    const v = await visit([
      { show: plansOnly, picked_first_by_variant: [{ label: config.variant_label, product: four.key }] },
      { show: paymentOnly, texts: { guarantee: "Guaranteed for {{v:goal}}" } },
    ], { ...walk, applied: { ...walk.applied, code: { code: "WALK", kind: "referral" } } });
    v.provideHost();
    expect(v.mount).not.toHaveBeenCalled();
    v.enter(1);
    expect(v.mount).not.toHaveBeenCalled();
    expect(v.runtime.c("beforeNext", 1)).toBeUndefined();
    v.setGoal("walking");
    v.enter(2);
    await flush();
    expect(v.sections[2]!.el.querySelector("[data-l9-guarantee]")?.textContent).toBe("Guaranteed for walking");
    expect(v.mount.mock.results[0]?.value).toMatchObject({ req: { planId: four.id }, pending: { quote: config.quote_id, sectionIndex: 2 } });
    expect(v.runtime.c("beforeNext", 2)).toBe(false);
    v.enter(1);
    expect(v.runtime.c("beforeNext", 1)).toBeUndefined();
    v.enter(2);
    for (const name of ["paywall_seen", "checkout_opened", "plan_picked", "code_applied"]) {
      expect(v.emit.mock.calls.filter(([moment]) => moment === name)).toHaveLength(name === "paywall_seen" ? 2 : 1); // each entry is a view (P09:R7-073)
    }
    expect(v.emit.mock.calls.find(([moment]) => moment === "plan_picked")?.[1]).toMatchObject({ plan_key: four.key });
    const last = v.mount.mock.results.at(-1)!.value;
    v.enter(0);
    last.cb.fail("late failure");
    expect(v.paymentState.lastError).toBeUndefined();
    expect(v.paymentState.purchase).toBeUndefined();
    expect(v.next).not.toHaveBeenCalled();
  });

  it("switches the summary and provider child together when a visitor picks another plan", async () => {
    const v = await visit([{ show: { ...paymentOnly, plans: true }, picked_first: four.key }]);
    v.provideHost();
    v.enter(1);
    await flush();
    const initial = v.mount.mock.results[0]!.value;
    const el = v.sections[1]!.el;
    const radio = el.querySelector('[data-l9-plan="' + twelve.key + '"]') as VisitorElement;
    radio.onclick!();
    await flush();
    expect(v.mount).toHaveBeenCalledTimes(2);
    expect(initial.el.isConnected).toBe(false);
    expect(v.mount.mock.results[1]!.value.req).toMatchObject({ planId: twelve.id, amountCents: sale.items[1]!.price_cents });
    expect(el.querySelector("[data-l9-total]")?.textContent).toContain(money(sale.items[1]!.price_cents));
    expect(v.runtime.c("beforeNext", 1)).toBe(false);
    expect(v.emit.mock.calls.map(([name]) => name)).toEqual(expect.arrayContaining(["paywall_seen", "checkout_opened"]));
    expect(v.emit.mock.calls.filter(([name]) => name === "plan_picked")).toEqual([
      ["plan_picked", expect.objectContaining({ plan_key: twelve.key, plan_id: twelve.id, price_cents: sale.items[1]!.price_cents })],
    ]);
  });

  it.each(["pay button", "form submit", "wallet"] as const)(
    "keeps the mounted form and its price during a charge started by %s", async method => {
      const v = await visit([{ show: { ...paymentOnly, plans: true }, picked_first: four.key }]);
      v.provideHost();
      v.enter(1);
      const original = v.mount.mock.results[0]!.value;
      if (method === "pay button") {
        const readyField = original.el.appendChild(new VisitorElement("div"));
        readyField.setAttribute("aria-busy", "false");
        original.el.appendChild(new VisitorElement("button")).click();
      } else if (method === "form submit") {
        original.el.appendChild(new VisitorElement("form")).fire("submit");
      } else {
        v.page.dispatchEvent(new CustomEvent("payment_info_added", {
          detail: { plan_id: four.id, provider: "stripe", payment_method: "digital_wallet", amount: receipt.amount },
        }));
      }
      await flush();
      const el = v.sections[1]!.el;
      (el.querySelector('[data-l9-plan="' + twelve.key + '"]') as VisitorElement).onclick!();
      v.runtime.actions[ACTION_APPLY_PRICE_LIST]!({ list: exit.key });
      expect(v.mount).toHaveBeenCalledTimes(1);
      expect(original.el.isConnected).toBe(true);
      expect(el.querySelector('[data-l9-plan="' + four.key + '"]')?.getAttribute("aria-checked")).toBe("true");
      expect(el.querySelector("[data-l9-total]")?.textContent).toContain(money(sale.items[0]!.price_cents));
      expect(v.saved.has("lg_dyn_l9_list:" + config.quote_id)).toBe(false);
      original.cb.success(receipt);
      original.cb.success(receipt);
      expect(v.paymentState.purchase).toMatchObject({ transactionId: receipt.transactionId, planKey: four.key });
      expect(v.emit.mock.calls.filter(([name]) => name === "purchase")).toHaveLength(1);
      expect(v.next).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps plan choices available while the provider retries loading its form", async () => {
    const v = await visit([{ show: { ...paymentOnly, plans: true }, picked_first: four.key }]);
    v.provideHost();
    v.enter(1);
    const original = v.mount.mock.results[0]!.value;
    original.cb.fail("technical");
    const retry = original.el.appendChild(new VisitorElement("button"));
    retry.className = "lg-dyn-pay-retry";
    retry.click();
    await flush();
    expect(v.emit.mock.calls.map(([name]) => name)).not.toContain("plan_picked");
    v.runtime.actions[ACTION_APPLY_PRICE_LIST]!({ list: exit.key });
    expect(v.mount.mock.results[1]!.value.req.priceListId).toBe(exit.id);
  });

  it.each([["Pay", "Pay $12"], ["Pagar", "Confirmar $12"]])("releases %s when the provider asks for consent to a revised total", async (label, revised) => {
    const v = await visit([{ show: { ...paymentOnly, plans: true }, picked_first: four.key }]);
    v.provideHost();
    v.enter(1);
    const original = v.mount.mock.results[0]!.value;
    const pay = original.el.appendChild(new VisitorElement("button"));
    pay.className = "lg-dyn-pay-submit";
    pay.setAttribute("data-lg-pay-confirm", "true");
    pay.textContent = label;
    pay.click();
    pay.setAttribute("aria-busy", "true");
    v.runtime.actions[ACTION_APPLY_PRICE_LIST]!({ list: exit.key });
    expect(v.mount).toHaveBeenCalledTimes(1);
    await flush();
    const total = original.el.appendChild(new VisitorElement("div"));
    total.className = "lg-dyn-pay-total";
    total.setAttribute("role", "status");
    total.textContent = "Your total is now $12. Confirm this amount to pay.";
    pay.textContent = revised;
    pay.setAttribute("aria-busy", "false");
    v.runtime.actions[ACTION_APPLY_PRICE_LIST]!({ list: exit.key });
    expect(v.mount).toHaveBeenCalledTimes(2);
    expect(v.mount.mock.results[1]!.value.req.priceListId).toBe(exit.id);
    expect(v.paymentState.purchase).toBeUndefined();
  });

  it("unlocks plan selection when PayPro reopens the same redirect button", async () => {
    const v = await visit([{ show: { ...paymentOnly, plans: true }, picked_first: four.key }], {
      ...walk, offer: { ...walk.offer, provider: "paypro" },
    });
    v.provideHost();
    v.enter(1);
    const pay = v.mount.mock.results[0]!.value.el.appendChild(new VisitorElement("button"));
    pay.className = "lg-dyn-pay-submit";
    pay.setAttribute("data-lg-pay-confirm", "true");
    pay.click();
    await flush();
    const other = v.sections[1]!.el.querySelector('[data-l9-plan="' + twelve.key + '"]') as VisitorElement;
    other.onclick!();
    expect(v.mount).toHaveBeenCalledTimes(1);
    pay.setAttribute("data-lg-pay-reopened", "true");
    other.onclick!();
    expect(v.mount.mock.results[1]!.value.req).toMatchObject({ planId: twelve.id, amountCents: sale.items[1]!.price_cents });
  });

  it.each(["Checkout not showing?", "Check again"])("keeps the accepted charge locked while PayPro offers %s", async recovery => {
    const v = await visit([{ show: { ...paymentOnly, plans: true }, picked_first: four.key }], {
      ...walk, offer: { ...walk.offer, provider: "paypro" },
    });
    v.provideHost();
    v.enter(1);
    const original = v.mount.mock.results[0]!.value;
    const pay = original.el.appendChild(new VisitorElement("button"));
    pay.className = "lg-dyn-pay-submit";
    const total = original.el.appendChild(new VisitorElement("div"));
    total.className = "lg-dyn-pay-total";
    total.setAttribute("role", "status");
    total.textContent = "Your total is now $12. Confirm this amount to pay.";
    pay.setAttribute("data-lg-pay-confirm", "true");
    pay.textContent = "Pay $12";
    pay.click();
    await flush();
    pay.textContent = recovery;
    pay.setAttribute("data-lg-pay-confirm", "false");
    pay.setAttribute("aria-busy", "false");
    if (recovery === "Check again") total.textContent = "We're checking the payment status of this order.";
    else original.el.appendChild(new VisitorElement("iframe"));
    v.runtime.actions[ACTION_APPLY_PRICE_LIST]!({ list: exit.key });
    expect(v.mount).toHaveBeenCalledTimes(1);
    expect(original.el.isConnected).toBe(true);
    original.cb.success(receipt);
    expect(v.emit.mock.calls.filter(([name]) => name === "purchase")).toHaveLength(1);
  });

  it("holds a wallet charge when the provider supplies only its busy control", async () => {
    const v = await visit([{ show: { ...paymentOnly, plans: true }, picked_first: four.key }]);
    v.provideHost();
    v.enter(1);
    const original = v.mount.mock.results[0]!.value;
    const pay = original.el.appendChild(new VisitorElement("button"));
    pay.className = "lg-dyn-pay-submit";
    pay.setAttribute("aria-busy", "true");
    v.runtime.actions[ACTION_APPLY_PRICE_LIST]!({ list: exit.key });
    expect(v.mount).toHaveBeenCalledTimes(1);
    original.cb.success(receipt);
    expect(v.emit.mock.calls.filter(([name]) => name === "purchase")).toHaveLength(1);
  });

  it.each([
    { departure: "Back", path: "pay.ts" }, { departure: "a form replacement", path: "pay.ts" },
    { departure: "Back", path: "registered guards" }, { departure: "a form replacement", path: "registered guards" },
  ])(
    "records the mounted payment handler's success after $departure, without advancing ($path)", async ({ departure, path }) => {
      const v = await visit([{ show: { ...paymentOnly, plans: true }, picked_first: four.key }], walk, undefined, path === "pay.ts");
      v.provideHost();
      v.enter(1);
      const original = v.mount.mock.results[0]!.value;
      original.el.fire("submit");
      if (departure === "Back") {
        v.enter(0);
      } else {
        original.cb.fail("declined");
        const other = v.sections[1]!.el.querySelector('[data-l9-plan="' + twelve.key + '"]') as VisitorElement;
        other.onclick!();
        expect(v.mount).toHaveBeenCalledTimes(2);
        v.mount.mock.results[1]!.value.el.fire("submit");
        expect(original.el.isConnected).toBe(false);
      }
      const observed: unknown[] = [];
      v.emit.mockImplementation(name => {
        if (name === "purchase") observed.push({ ...v.page[DYN_READY_GLOBAL] });
      });
      original.cb.success(receipt);
      original.cb.success(receipt);
      expect(JSON.parse(v.saved.get("lg_dyn_l9_purchase:" + config.quote_id)!)).toMatchObject({
        transactionId: receipt.transactionId, amount: receipt.amount, planKey: four.key,
      });
      expect(observed).toEqual([expect.objectContaining({
        "ready:has_purchased": true, "ready:transaction_id": receipt.transactionId, "ready:charged_amount": receipt.amount,
      })]);
      expect(v.emit).toHaveBeenCalledWith("purchase", expect.objectContaining({
        transaction_id: receipt.transactionId, plan_key: four.key, price_cents: sale.items[0]!.price_cents,
      }));
      expect(v.next).not.toHaveBeenCalled();
      if (departure === "a form replacement") {
        // The old form's settlement cannot release the new form's submission.
        v.runtime.actions[ACTION_APPLY_PRICE_LIST]!({ list: exit.key });
        expect(v.mount).toHaveBeenCalledTimes(2);
        v.mount.mock.results[1]!.value.cb.fail("declined");
        v.runtime.actions[ACTION_APPLY_PRICE_LIST]!({ list: exit.key });
        expect(v.mount.mock.results[2]!.value.req).toMatchObject({ planId: twelve.id, priceListId: exit.id });
      }
    },
  );

  it("waits for the host, remounts after a list change, and publishes the completed charge before advancing", async () => {
    const v = await visit([{ show: paymentOnly, picked_first: four.key }], {
      ...walk, applied: { ...walk.applied, code: { code: "WALK", kind: "referral" } },
    });
    v.enter(1);
    expect(v.mount).not.toHaveBeenCalled();
    v.provideHost();
    await flush();
    const saleMount = v.mount.mock.results[0]!.value;
    expect(saleMount.req).toMatchObject({ planId: four.id, priceListId: sale.id });
    expect(saleMount.el.closest("[data-l9-pay]")).not.toBeNull();
    v.offers.applyExtraList(exit.key);
    await flush();
    expect(v.mount).toHaveBeenCalledTimes(2);
    const current = v.mount.mock.results[1]!.value;
    expect(current.el).not.toBe(saleMount.el);
    expect(saleMount.el.isConnected).toBe(false);
    expect(current.req).toMatchObject({ planId: four.id, priceListId: exit.id, amountCents: exit.items[0]!.price_cents });
    expect(v.sections[1]!.el.querySelector("[data-l9-total]")?.textContent).toContain(money(exit.items[0]!.price_cents));

    const order: string[] = [];
    let purchaseAtNotify: unknown;
    v.paymentState.subscribers.add(() => {
      purchaseAtNotify = JSON.parse(v.saved.get("lg_dyn_l9_purchase:" + config.quote_id) ?? "null");
      order.push(v.paymentState.lastError ?? v.paymentState.purchase!.transactionId);
    });
    v.emit.mockImplementation((name) => { order.push(name); });
    v.next.mockImplementation(() => { order.push("next"); });
    saleMount.cb.fail("stale failure");
    expect(order).toEqual([]);
    current.cb.fail("declined");
    expect(order).toEqual(["declined"]);
    expect(current.el.isConnected).toBe(true);
    const result = { ...receipt, ...extras, amount: exit.items[0]!.price_cents / 100 };
    const providerResponse = { ...result, internalMetadata: "provider-only fixture" };
    current.cb.success(providerResponse);
    current.cb.success(providerResponse);
    expect(order).toEqual(["declined", receipt.transactionId, "purchase", "next"]);
    expect(purchaseAtNotify).toEqual({
      ...result, currency: "USD", planKey: four.key, mode: "buy",
      sectionIndex: 1, history: [], transactionIds: [result.transactionId],
      selection: {
        chosen_plan: four.name, plan_id: four.id, plan_key: four.key, plan_days: 28,
        price: result.amount, regular_price: four.regular_cents / 100,
        discount_pct: productPrice(walk, four, exit.key).savingPct, currency: walk.currency.display,
        payment_provider: walk.offer.provider, offer_arm: walk.arm, link_code: "WALK", link_code_kind: "referral",
        ["price_in_" + sale.key]: sale.items[0]!.price_cents / 100, ["price_in_" + exit.key]: result.amount,
      },
    });
    expect(v.paymentState.purchase).toEqual({ ...result, currency: "USD", planKey: four.key });
    expect(v.emit).toHaveBeenCalledWith("purchase", expect.objectContaining({
      transaction_id: result.transactionId, amount: result.amount, plan_key: four.key,
      price_cents: exit.items[0]!.price_cents, purchase_kind: "plan", predicted_value: extras.predictedValue,
    }));
    const purchaseProps = v.emit.mock.calls.find(([name]) => name === "purchase")![1];
    expect(purchaseProps).not.toHaveProperty("internalMetadata");
    expect(purchaseProps).not.toHaveProperty("internal_metadata");
    expect(v.emit.mock.calls.filter(([name]) => name === "code_applied")).toHaveLength(1);
  });

  it("restores a previously emitted purchase after reload and advances once for the redelivered transaction", async () => {
    const settings = [{ show: paymentOnly, picked_first: four.key }];
    const first = await visit(settings);
    first.enter(1);
    first.provideHost();
    await flush();
    const original = { ...receipt, ...extras };
    first.mount.mock.results[0]!.value.cb.success(original);
    expect(first.emit.mock.calls.filter(([name]) => name === "purchase")).toHaveLength(1);

    const returned = await visit(settings, walk, first.saved);
    returned.enter(1);
    returned.provideHost();
    await flush();
    const callbacks = returned.mount.mock.results[0]!.value.cb;
    callbacks.success(receipt);
    callbacks.success(receipt);
    expect(returned.paymentState.purchase).toEqual({ ...original, currency: "USD", planKey: four.key });
    expect(returned.emit.mock.calls.filter(([name]) => name === "purchase")).toHaveLength(0);
    expect(returned.next).toHaveBeenCalledTimes(1);
  });

  it("refreshes an answer older than 90 minutes before mounting, including a host that becomes ready late", async () => {
    const start = Date.UTC(2026, 0, 1);
    const now = vi.spyOn(Date, "now").mockReturnValue(start);
    const v = await visit([{ show: paymentOnly, picked_first: four.key }]);
    v.enter(1);
    let resolveRefresh!: (response: Response) => void;
    v.fetchOffer.mockImplementationOnce(() => new Promise(resolve => { resolveRefresh = resolve; }));
    now.mockReturnValue(start + 91 * 60 * 1000);
    v.provideHost();
    await flush();
    expect(v.fetchOffer).toHaveBeenCalledTimes(2);
    expect(v.mount).not.toHaveBeenCalled();
    const refreshed = { ...walk, ticket: "refreshed-fixture-ticket", applied: {} };
    resolveRefresh(Response.json(refreshed));
    await flush();
    expect(v.mount).toHaveBeenCalledTimes(1);
    const request = v.mount.mock.results[0]!.value.req;
    expect(request).toMatchObject({ ticket: refreshed.ticket, amountCents: four.regular_cents });
    expect(request).not.toHaveProperty("priceListId");
  });
});
