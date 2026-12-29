import { withPriceReads, CheckoutElement, CheckoutObserver, publishCharge } from "./helpers/checkout-page";
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { resolveSource } from "../src/public/leadgen/dynamic/l11/server/build";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { ACTION_APPLY_PRICE_LIST, ACTION_OPEN_POPUP, DYN_READY_GLOBAL, EVENT_DYN_VARS, GLOBAL_ACCOUNT } from "../src/public/leadgen/dynamic/shared/actions";
import { MiniNode, miniDocument, type MiniEvent } from "./helpers/mini-dom";

let built: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => { built = await buildDynamicRuntime(); });
beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] }));
afterEach(() => vi.useRealTimers());
const quote = "lgq_exit";
const key = "exit_offer";
const coupon = "EXIT12";
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
type Provider = OfferAnswer["offer"]["provider"];
function offer(provider: Provider, hasList: boolean): OfferAnswer {
  return {
    offer: { id: provider, name: provider, provider, mode: "test", wallets: { apple_pay: false, google_pay: false } },
    currency: { code: "USD", display: "USD", decimals: 2, rate: 1 }, arm: "split", applied: {}, ticket: "ticket-" + provider,
    products: [
      { id: "lgpi_four", key: "four", name: "4 weeks", interval: { unit: "week", count: 4 }, kind: "subscription", addon: false, regular_cents: 2499, first_cents: 1699 },
      { id: "lgpi_twelve", key: "twelve", name: "12 weeks", interval: { unit: "week", count: 12 }, kind: "subscription", addon: false, regular_cents: 9999, first_cents: 5999 },
    ],
    price_lists: hasList ? [{ id: "lgpr_" + provider, key, name: "Exit offer", kind: "extra",
      items: [{ product: "four", price_cents: 1499 }, { product: "twelve", price_cents: 3599 }] }] : [],
  };
}

// mini-dom normally bubbles clicks. Keep the native capture/target/bubble path, even if Claim closes the dialog.
class PageElement extends CheckoutElement {
  get dataset() {
    const attr = (k: string) => "data-" + k.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    return new Proxy<Record<string, string>>({}, {
      get: (_, k: string) => this.getAttribute(attr(k)) ?? undefined,
      set: (_, k: string, value: string) => { this.setAttribute(attr(k), value); return true; },
    });
  }
  get isConnected() { return !!this.closest("body"); }
  replaceChild(child: MiniNode, old: MiniNode) {
    child.parentNode?.removeChild(child);
    this.childNodes.splice(this.childNodes.indexOf(old), 1, child);
    old.parentNode = null;
    child.parentNode = this;
  }
  override remove() { this.parentNode?.removeChild(this); }
  override addEventListener(type: string, listener: (event: MiniEvent) => void, capture = false) {
    super.addEventListener(capture ? "capture:" + type : type, listener);
  }
  onclick?: () => void;
  override click() { return tap(this); }
}
function tap(target: MiniNode) {
  const path: MiniNode[] = [];
  for (let el: MiniNode | null = target; el; el = el.parentNode) path.push(el);
  let stopped = false;
  const event: MiniEvent = { type: "click", target, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped = true; } };
  for (const [phase, nodes] of [["capture:click", [...path].reverse()], ["click", path]] as const) {
    for (const node of nodes) {
      for (const listener of node.listeners.get(phase) ?? []) listener(event);
      if (phase === "click") (node as PageElement).onclick?.();
      if (stopped) return event;
    }
  }
  return event;
}

function visit(provider: Provider, { hasList = true, pending = false, claimBeforeBoot = false, timed = false } = {}) {
  const active = offer(provider, hasList);
  if (timed) active.price_lists.push({ id: "lgpr_timer", key: "timer", kind: "extra", name: "Timed offer",
    items: [{ product: "twelve", price_cents: 4999 }] });
  const hidden = offer(provider === "paypro" ? "stripe" : "paypro", true);
  const arms = [hidden, active];
  const sections = arms.map(a => ({ section_public_id: a.offer.id, components: [{ type: "Checkout", dyn_id: "plans", question_id: "plans",
    props: { source: { offer: a.offer.id }, mode: "buy", plans_look: "list", price_shown: "total", picked_first: "four", texts: { pay: "Pay {amount}" },
      ...(timed && a === active && { timed_list: { list: "timer", timer: "t1" } }),
      show: { plans: true, summary: true, payment: true, guarantee: false } } }] }));
  const popup = { section_public_id: "exit", display_mode: "popup", components: [
    { type: "ContinueButton", question_id: "claim", props: { label: "Claim" }, dyn: { button_action: { do: "price_list", list: key } } },
    { type: "ContinueButton", question_id: "dismiss", props: { label: "No thanks" }, dyn: { button_action: { do: "popup_close" } } },
  ] };
  const document = Object.assign(miniDocument('<html><head></head><body><main id="lg-funnel-root">' + arms.map((a, i) =>
    `<section data-lg-section data-lg-index="${i}" data-lg-section-id="${a.offer.id}"${i ? "" : " hidden"}><div data-lg-dyn="Checkout" data-lg-dyn-id="plans"></div></section>`).join("") +
    '<section data-lg-section data-lg-index="2" data-lg-section-id="exit" hidden><button data-question-id="claim" data-lg-continue><span class="lg-btn-label">Claim</span></button>' +
    '<button data-question-id="dismiss" data-lg-continue>No thanks</button></section></main></body></html>'),
  { readyState: "loading", createComment: () => new MiniNode("#comment", 8) });
  for (const el of [document.root, ...document.root.all()]) Object.setPrototypeOf(el, PageElement.prototype);
  document.createElement = tag => new PageElement(tag);
  document.addEventListener = document.root.addEventListener.bind(document.root);
  const sectionEls = document.querySelectorAll("[data-lg-section]");
  const paywall = sectionEls[1]!;
  const storage = new Map<string, string>();
  const session = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) };
  const events = new EventTarget();
  const ready: Record<string, unknown> = {};
  const trace: string[] = [];
  const converted: Record<string, unknown>[] = [];
  const packUrl = (name: string) => "/lg/runtime/dyn/" + built.packs[name]!.file;
  let supply!: () => void;
  const delayed = new Promise<void>(resolve => { supply = resolve; });
  const mints: Record<string, unknown>[] = [];
  const fetch = async (path: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (path === "/lg/dyn/l8/offer") {
      if (pending && body.source.offer === provider || timed && body.source.offer === hidden.offer.id) await delayed;
      return Response.json(body.source.offer === provider ? active : hidden);
    }
    // Local prepare and mint use the selected offer's list id and item, as the worker does.
    expect(provider).toBe("paypro");
    expect(body).toMatchObject({ offer_id: provider, ticket: active.ticket });
    const product = active.products.find(p => p.id === body.product_id)!;
    const item = active.price_lists.find(l => l.id === body.price_list_id)?.items.find(i => i.product === product.key);
    if (body.price_list_id && !item) return Response.json({ error: { code: "PRICE_LIST_NOT_ALLOWED" } }, { status: 403 });
    if (path === "/lg/dyn/pay/prepare") return Response.json({ provider, mode: "test", identity: "app_account", productKind: product.kind,
      productName: product.name, appPlanId: product.id, amountCents: item?.price_cents ?? product.first_cents, currency: "usd",
      paypro: { delivery: "iframe" }, payproPackUrl: packUrl("l10-paypro"), wallets: active.offer.wallets,
    }, { headers: { "X-Lg-Checkout-Pack": packUrl("l10-checkout"), "X-Lg-Form-Pack": packUrl("l10-form") } });
    if (path === "/lg/dyn/pay/paypro/mint") {
      mints.push(body);
      const url = new URL("https://store.payproglobal.com/checkout");
      url.searchParams.set("x-attemptId", body.attempt_id);
      if (item) url.searchParams.set("coupon-code-to-add", coupon);
      return Response.json({ checkoutUrl: url.href, attemptId: body.attempt_id, delivery: "iframe", testMode: true });
    }
    throw new Error("Unexpected stand-in request " + path);
  };
  const sandbox = createContext({ MutationObserver: CheckoutObserver, document, location: new URL("https://fixture.invalid/lg/walk"), localStorage: session, sessionStorage: session,
    [DYN_READY_GLOBAL]: ready, [GLOBAL_ACCOUNT]: { accessToken: "local-fixture", userId: "visitor" },
    fetch: withPriceReads(fetch, active, hidden), URL, URLSearchParams, Headers, Event, CustomEvent, AbortController, AbortSignal, crypto, Date,
    setTimeout, clearTimeout, setInterval, clearInterval, CSS: { escape: String }, Element: PageElement, HTMLElement: PageElement,
    getComputedStyle: () => ({ getPropertyValue: () => "" }), matchMedia: () => ({ matches: true }),
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
    console: { warn: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
  });
  sandbox.window = sandbox;
  const runtime: LgDynRuntime = runInContext(built.engine.js + "\nwindow.__LG_DYN__", sandbox);
  if (timed) runtime.register("test timer", { ruleValue: id => id === "timer:t1" ? 60 : undefined });
  runtime.loadPack = async url => {
    const name = Object.keys(built.packs).find(name => packUrl(name) === url)!;
    runInContext(built.packs[name]!.js, sandbox);
  };
  for (const name of ["l4", "l7", "l9-guards", "l9-payment", "l9", ...(provider === "paypro" ? ["l10"] : [])]) runInContext(built.packs[name]!.js, sandbox);
  const mount = vi.fn((host: MiniNode, req: { amountCents: number; currency: string }) => {
    const pay = host.appendChild(document.createElement("button"));
    pay.className = "lg-dyn-pay-submit";
    publishCharge(pay, req);
  });
  if (provider === "stripe") Object.assign(runtime, { payment: { mount } });
  const config = { sections: [...sections, popup], quote_id: quote, variant_label: "A", funnel_variant_id: "variant" };
  const engine = { config, current: () => 1, sectionEl: (i: number) => sectionEls[i], answers: () => ({}), next: vi.fn(), goTo: vi.fn() };
  const cell = PRESETS.amplitude.defaultCells.popup_converted!.find(c => c.event === "exit_intent_converted")!;
  for (const moment of ["popup_shown", "popup_converted", "button_tapped", "popup_closed"] as const) {
    events.addEventListener(moment, event => {
      trace.push(moment + " " + ready["ready:price"]);
      if (moment !== "popup_converted") return;
      const envelope = { moment, quote_id: quote, variant_id: "variant", visitor_id: "visitor", ts: Date.now(), test: true,
        event_id: "conversion", props: (event as CustomEvent).detail };
      converted.push(Object.fromEntries(cell.fields.map(field => [field.name, resolveSource(field.source, { envelope, page: {}, values: ready })])));
    });
  }
  events.addEventListener(EVENT_DYN_VARS, event => {
    if ((event as CustomEvent).detail.ids.includes("ready:price")) trace.push("published " + ready["ready:price"]);
  });
  if (claimBeforeBoot) runtime.actions[ACTION_APPLY_PRICE_LIST]!({ list: key });
  runtime.c("boot", engine as unknown as LgDynEngineApi);
  const open = () => runtime.actions[ACTION_OPEN_POPUP]!({ section: "exit", via: "back_press" });
  const claim = () => tap(document.querySelector('[data-lg-dyn-popup-open] [data-question-id="claim"] span')!);
  const storedList = () => storage.get("lg_dyn_l9_list:" + quote);
  return { document, paywall, storedList, open, claim, trace, converted, mints, mount, ready,
    supply, pickTwelve: () => tap(paywall.querySelector('[data-l9-plan="twelve"]')!) };
}

it.each(["stripe", "paypro"] as const)("Claim reports the picked plan's exit price and opens %s at that price", async provider => {
  const page = visit(provider);
  await flush();
  page.pickTwelve();
  await flush();
  expect(page.ready["ready:price"]).toBe(59.99);
  page.trace.length = 0;
  page.open();
  page.claim();
  expect(page.converted, page.trace.join(" → ")).toEqual([expect.objectContaining({ exitPrice: 35.99, originalPrice: 99.99 })]);
  expect(page.trace[0]).toBe("popup_shown 59.99");
  const publication = page.trace.indexOf("published 35.99");
  const conversion = page.trace.indexOf("popup_converted 35.99");
  expect(publication).toBeGreaterThan(0);
  expect(conversion).toBeGreaterThan(publication);
  expect(page.trace.indexOf("button_tapped 35.99")).toBeGreaterThan(conversion);
  expect(page.storedList()).toBe(key);
  expect(page.paywall.querySelector('[aria-checked="true"]')?.getAttribute("data-l9-plan")).toBe("twelve");
  await flush();
  expect(page.paywall.querySelector('[aria-checked="true"]')?.querySelector("[data-l9-price]")?.textContent).toBe("$35.99");
  expect(page.document.querySelector("[data-lg-dyn-popup-open]")).toBeNull();
  if (provider === "stripe") {
    expect(page.mount.mock.lastCall?.[1]).toMatchObject({ offerId: "stripe", planId: "lgpi_twelve", priceListId: "lgpr_stripe", amountCents: 3599 });
  } else {
    await flush();
    const pay = page.paywall.querySelector(".lg-dyn-pay-submit")!;
    expect(pay.textContent).toContain("35.99");
    tap(pay);
    await flush();
    expect(page.mints).toEqual([expect.objectContaining({ product_id: "lgpi_twelve", price_list_id: "lgpr_paypro" })]);
    expect(new URL(page.paywall.querySelector("iframe")!.getAttribute("src")!).searchParams.get("coupon-code-to-add")).toBe(coupon);
  }
});

it("keeps the visible PayPro price when only the hidden Stripe checkout carries the list", async () => {
  const page = visit("paypro", { hasList: false });
  await flush();
  page.pickTwelve();
  await flush();
  page.open();
  page.claim();
  expect(page.storedList()).toBeUndefined();
  expect(page.converted).toEqual([expect.objectContaining({ exitPrice: 59.99, originalPrice: 99.99 })]);
  const pay = page.paywall.querySelector(".lg-dyn-pay-submit")!;
  expect(pay.textContent).toContain("59.99");
  expect(page.mints).toHaveLength(0);
  tap(pay);
  await flush();
  expect(page.mints).toHaveLength(1);
  expect(page.mints[0]).not.toHaveProperty("price_list_id");
  expect(new URL(page.paywall.querySelector("iframe")!.getAttribute("src")!).searchParams.has("coupon-code-to-add")).toBe(false);
});

it.each([true, false])("waits for the visible offer when Claim precedes checkout registration (has list: %s)", async hasList => {
  const page = visit("paypro", { hasList, pending: true, claimBeforeBoot: true });
  await flush(); // The hidden arm has already returned its matching list.
  expect(page.storedList()).toBeUndefined();
  page.supply();
  await flush();
  expect(page.storedList()).toBe(hasList ? key : undefined);
  expect(page.paywall.querySelector('[aria-checked="true"]')?.querySelector("[data-l9-price]")?.textContent).toBe(hasList ? "$14.99" : "$16.99");
});

it.each([true, false])("resolves an early Claim once against the arriving PayPro offer (has list: %s)", async hasList => {
  const page = visit("paypro", { hasList, pending: true });
  await flush();
  page.open();
  page.claim();
  page.claim();
  expect(page.storedList()).toBeUndefined();
  expect(page.converted).toEqual([]);
  page.supply();
  await flush();
  expect(page.converted).toEqual([expect.objectContaining({ exitPrice: hasList ? 14.99 : 16.99, originalPrice: 24.99 })]);
  expect(page.storedList()).toBe(hasList ? key : undefined);
  expect(page.document.querySelector("[data-lg-dyn-popup-open]")).toBeNull();
  expect(page.mints).toEqual([]);
});

it("discards a waiting Claim if the visitor dismisses the pop-up before the offer arrives", async () => {
  const page = visit("paypro", { pending: true });
  await flush();
  page.open();
  page.claim();
  tap(page.document.querySelector('[data-question-id="dismiss"]')!);
  page.supply();
  await flush();
  expect(page.storedList()).toBeUndefined();
  expect(page.converted).toEqual([]);
});

it("reports the visible timer price on a missing-list Claim after a hidden arm finishes loading", async () => {
  const page = visit("paypro", { hasList: false, timed: true });
  await flush();
  page.pickTwelve();
  page.supply();
  await flush();
  expect(page.paywall.querySelector('[data-l9-plan="twelve"]')?.querySelector("[data-l9-price]")?.textContent).toBe("$49.99");
  page.open();
  page.claim();
  expect(page.storedList()).toBeUndefined();
  expect(page.converted).toEqual([expect.objectContaining({ exitPrice: 49.99, originalPrice: 99.99 })]);
});

it("dismisses the offer without changing the selected plan, total or list", async () => {
  const page = visit("stripe");
  await flush();
  page.pickTwelve();
  const mounts = page.mount.mock.calls.length;
  page.trace.length = 0;
  page.open();
  tap(page.document.querySelector('[data-question-id="dismiss"]')!);
  expect(page.trace).toEqual(["popup_shown 59.99", "button_tapped 59.99", "popup_closed 59.99"]);
  expect(page.converted).toEqual([]);
  expect(page.storedList()).toBeUndefined();
  expect(page.mount).toHaveBeenCalledTimes(mounts);
});
