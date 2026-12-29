import { CheckoutElement, CheckoutObserver } from "./helpers/checkout-page";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createContext, runInContext, runInNewContext } from "node:vm";
import { build } from "esbuild";
import { afterEach, beforeAll, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { KEYS_9A } from "../src/public/leadgen/dynamic/keys/9a";
import * as model from "../src/public/leadgen/dynamic/l9/model";
import { paymentText, type PaymentText } from "../src/public/leadgen/dynamic/l10/shared/texts";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

// The model as merged before K9a-13/22/23/24 (L9a-21): absent must stay byte-identical.
const BASE = "8d2575f3";
const api = fileURLToPath(new URL("../", import.meta.url));
let before: typeof model;
let built: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  const result = await build({
    stdin: { resolveDir: api + "src/public/leadgen/dynamic/l9", sourcefile: "model.ts", loader: "ts",
      contents: execFileSync("git", ["show", BASE + ":api/src/public/leadgen/dynamic/l9/model.ts"], { cwd: api, encoding: "utf8" }) },
    bundle: true, platform: "node", format: "cjs", write: false,
  });
  const module = { exports: {} as typeof model };
  runInNewContext(result.outputFiles[0]!.text, { module, exports: module.exports, URL, Intl });
  before = module.exports;
  built = await buildDynamicRuntime();
}, 120_000);
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const offerId = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const node = (props: Record<string, unknown>) => ({ type: "Checkout", props: { source: { offer: offerId }, ...props } });

it("stores the four motion settings at their registered keys and keeps old records byte-identical", () => {
  const keys = Object.fromEntries(["K9a-13", "K9a-22", "K9a-23", "K9a-24"].map(id => [id, KEYS_9A.find(key => key.id === id)!.path]));
  expect(keys).toEqual({
    "K9a-13": "props.pay_look.payment_method_picked", "K9a-22": "props.pay_look.while_paying",
    "K9a-23": "props.summary_look.total_changes", "K9a-24": "props.summary_look.new_price",
  });
  const choices: Record<string, string[]> = {
    "K9a-13": ["none", "wallet", "card", "paypal"], "K9a-22": ["spinner_button", "dim_form"],
    "K9a-23": ["jump", "count_new_price"], "K9a-24": ["at_once", "count_down_old_price"],
  };
  for (const [id, path] of Object.entries(keys)) {
    const [, group, field] = path.split(".") as [string, string, string];
    for (const value of choices[id]!) {
      const stored = node({ [group]: { [field]: value } });
      expect(model.validateCheckout(stored)).toEqual([]);
      expect(model.projectCheckout(stored)).toHaveProperty(path, value);
    }
    const bad = node({ [group]: { [field]: "fast" } });
    expect(model.validateCheckout(bad).map(issue => issue.path)).toEqual([path]);
    expect(model.projectCheckout(bad).props).not.toHaveProperty(group);
  }
  for (const props of [{}, { pay_look: { pay_button: "full_width_large" } }, { summary_look: { discount_save_colour: "accent" } },
    { mode: "one_tap", show: { plans: true, summary: false, payment: true, guarantee: false } }]) {
    const stored = node(props);
    expect(JSON.stringify(model.validateCheckout(stored))).toBe(JSON.stringify(before.validateCheckout(stored)));
    expect(JSON.stringify(model.projectCheckout(stored))).toBe(JSON.stringify(before.projectCheckout(stored)));
    expect(model.renderCheckoutSkeleton(stored)).toBe(before.renderCheckoutSkeleton(stored));
  }
});

// The real payment form and the real "As a choice" layout on the mini DOM.
type Look = NonNullable<ReturnType<typeof model.projectCheckout>["props"]["pay_look"]>;
type PayUI = { express: MiniNode; payment: MiniNode; pay: MiniNode; busy(on: boolean): void };
const { createPayUI } = await vi.importActual<{ createPayUI(el: MiniNode, text: PaymentText, look?: Look): PayUI }>(
  "../src/public/leadgen/dynamic/l10/client/ui");
const { methodChoice } = await vi.importActual<{ methodChoice(ui: PayUI, text: PaymentText): PayUI }>(
  "../src/public/leadgen/dynamic/l10/client/choice");
function payForm(look?: Look, reduced = false) {
  const document = Object.assign(miniDocument(""), { title: "Walk" });
  document.createElement = tag => Object.assign(new MiniNode(tag), { animate: vi.fn() });
  vi.stubGlobal("document", document);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduced && query === "(prefers-reduced-motion: reduce)" }));
  const slot = document.root.appendChild(new MiniNode("div"));
  return { slot, ui: createPayUI(slot, paymentText(), look) };
}
const drawn = (el: MiniNode): unknown => el.nodeType === 3 ? el.text
  : [el.tagName, [...el.attrs], { ...el.style }, el.disabled, el.childNodes.map(drawn)];
const project = (look: Record<string, unknown>) => model.projectCheckout(node({ pay_look: look })).props.pay_look;

it("keeps today's busy Pay button when no motion is stored", () => {
  const today = payForm();
  const stored = payForm(project({ card_fields: "boxed" }));
  for (const on of [true, false, true]) {
    today.ui.busy(on);
    stored.ui.busy(on);
    expect(drawn(stored.slot)).toEqual(drawn(today.slot));
  }
  expect(today.ui.pay.disabled).toBe(true);
  expect(today.ui.pay.getAttribute("aria-busy")).toBe("true");
});

it("shows a theme-coloured spinner inside Pay only while paying, Pay staying disabled", () => {
  const { ui } = payForm(project({ while_paying: "spinner_button" }));
  const label = ui.pay.textContent;
  ui.busy(true);
  ui.busy(true);
  const spinners = ui.pay.querySelectorAll(".lg-dyn-pay-spinner");
  expect(spinners).toHaveLength(1);
  expect(spinners[0]!.getAttribute("aria-hidden")).toBe("true");
  expect(spinners[0]!.style.cssText).toContain("border:2px solid currentColor");
  expect((spinners[0] as MiniNode & { animate: ReturnType<typeof vi.fn> }).animate).toHaveBeenCalledOnce();
  expect([ui.pay.disabled, ui.pay.getAttribute("aria-busy")]).toEqual([true, "true"]);
  ui.busy(false);
  expect(ui.pay.querySelector(".lg-dyn-pay-spinner")).toBeNull();
  expect([ui.pay.disabled, ui.pay.getAttribute("aria-busy"), ui.pay.textContent]).toEqual([false, "false", label]);
  const still = payForm(project({ while_paying: "spinner_button" }), true);
  still.ui.busy(true);
  expect((still.ui.pay.querySelector(".lg-dyn-pay-spinner") as MiniNode & { animate: ReturnType<typeof vi.fn> }).animate)
    .not.toHaveBeenCalled();
});

it("dims the form and ignores taps only while paying", () => {
  const { slot, ui } = payForm(project({ while_paying: "dim_form" }));
  const form = slot.querySelector(".lg-dyn-pay-form")!;
  ui.busy(true);
  expect([form.style.opacity, form.style.pointerEvents, ui.pay.disabled]).toEqual([".6", "none", true]);
  ui.busy(false);
  expect([form.style.opacity, form.style.pointerEvents, ui.pay.disabled]).toEqual(["", "", false]);
});

it.each([
  [undefined, "wallet"], ["none", "wallet"], ["wallet", "wallet"], ["paypal", "wallet"], ["card", "card"],
] as const)("starts the As a choice layout on %s -> %s", (picked, expected) => {
  const { ui } = payForm(picked ? project({ payment_method_picked: picked }) : undefined);
  const chosen = methodChoice(ui, paymentText());
  const radios = ui.express.parentNode!.querySelectorAll("input");
  expect(radios.map(radio => [radio.value, radio.checked])).toEqual([["wallet", expected === "wallet"], ["card", expected === "card"]]);
  expect([chosen.express.style.display, chosen.payment.style.display]).toEqual(expected === "card" ? ["none", ""] : ["", "none"]);
});

// The built Checkout and payment packs in one page, with a stand-in offer and Stripe (as fbc-9a-10 runs them).
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const clock = { id: "t1", start: "paywall", seconds: 2 };
function storage() {
  const entries = new Map<string, string>();
  return {
    get length() { return entries.size; }, key: (i: number) => [...entries.keys()][i] ?? null,
    getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  };
}
async function checkout(summary_look: Record<string, unknown> | undefined, timed: boolean, reduced = false) {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  const document = miniDocument('<html><head></head><body><section data-lg-section data-lg-index="0">' +
    '<div data-lg-dyn="Checkout" data-lg-dyn-id="checkout"></div></section></body></html>');
  document.readyState = "loading";
  class PageElement extends CheckoutElement {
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
  }
  for (const el of document.root.all()) Object.setPrototypeOf(el, PageElement.prototype);
  document.createElement = tag => new PageElement(tag);
  const part = { type: "Checkout", question_id: "checkout", dyn_id: "checkout", props: model.projectCheckout(node({
    plans_look: "cards", price_shown: "total", texts: { pay: "Pay {amount}" },
    show: { summary: true, payment: true, plans: false, guarantee: false },
    ...(timed && { timed_list: { timer: clock.id, list: "timer_discount" } }), ...(summary_look && { summary_look }),
  })).props };
  const engine = { config: { quote_id: "walk", variant_label: "A", funnel_variant_id: "variant",
    sections: [{ section_public_id: clock.start, components: [part] }], dyn: { quote: { variables: { timers: timed ? [clock] : [] } } } },
    sectionEl: () => document.querySelector("section"), current: () => 0, answers: () => ({}), next: vi.fn(),
  };
  const packUrl = (name: string) => "/lg/runtime/dyn/" + built.packs[name]!.file;
  const requests: { amountCents: number }[] = [];
  const unexpected: string[] = [];
  const cents = (body: { price_list_id?: string }) => body.price_list_id === "lgpr_timer" ? 1699 : body.price_list_id === "lgpr_exit" ? 1499 : 2499;
  const fetch = async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (url === "/lg/dyn/l8/offer") return Response.json({
      offer: { id: offerId, name: "Walking plans", provider: "stripe", mode: "test" }, arm: "fixed", applied: {}, ticket: "signed",
      currency: { code: "USD", display: "USD", decimals: 2, rate: 1 },
      products: [{ id: "lgpi_month", key: "month", name: "Four weeks", kind: "subscription", regular_cents: 2499, interval: { unit: "week", count: 4 } }],
      price_lists: [
        { id: "lgpr_timer", key: "timer_discount", name: "Timer discount", kind: "extra", items: [{ product: "month", price_cents: 1699 }] },
        { id: "lgpr_exit", key: "exit_offer", name: "Exit offer", kind: "extra", items: [{ product: "month", price_cents: 1499 }] },
      ],
    });
    if (url === "/lg/dyn/pay/prepare") return Response.json({ provider: "stripe", identity: "app_account", mode: "test",
      productKind: "subscription", appPlanId: "lgpi_month", planType: "4_week", productName: "Four weeks", publishableKey: "pk_test_mock",
      amountCents: cents(body), currency: "usd", wallets: { apple_pay: false, google_pay: false },
      stripePackUrl: packUrl("l10-stripe"), payproPackUrl: packUrl("l10-paypro"),
    }, { headers: { "X-Lg-Checkout-Pack": packUrl("l10-checkout"), "X-Lg-Form-Pack": packUrl("l10-form") } });
    unexpected.push(url);
    throw new Error("Unexpected fixture request " + url);
  };
  const Stripe = () => ({ elements: () => ({ create: () => ({ on() {}, mount() {}, destroy() {} }), update() {}, submit: async () => ({}) }) });
  const events = new EventTarget();
  const warn = vi.fn();
  const sandbox = createContext({
    document, fetch, Stripe, crypto, URL, URLSearchParams, Date, setTimeout, clearTimeout, setInterval, clearInterval,
    MutationObserver: CheckoutObserver, CustomEvent, AbortController, Headers, CSS: { escape: String },
    Node: { TEXT_NODE: 3 }, Element: PageElement, HTMLElement: PageElement, Intl,
    matchMedia: (query: string) => ({ matches: reduced && query === "(prefers-reduced-motion: reduce)" }),
    localStorage: storage(), sessionStorage: storage(), location: new URL("https://checkout.invalid/lg/walk"),
    getComputedStyle: () => ({ getPropertyValue: () => "" }), console: { warn },
    addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
  });
  sandbox.window = sandbox;
  const runtime = runInContext(built.engine.js + "\nwindow.__LG_DYN__", sandbox);
  for (const pack of ["l1", "l1-calc", "l9-guards", "l9-payment", "l9", "l10"]) runInContext(built.packs[pack]!.js, sandbox);
  runtime.loadPack = async (url: string) => {
    const pack = Object.values(built.packs).find(asset => url === "/lg/runtime/dyn/" + asset.file);
    if (!pack) throw new Error("Unknown local pack " + url);
    runInContext(pack.js, sandbox);
  };
  const mount = runtime.payment.mount;
  runtime.payment.mount = (el: MiniNode, req: { amountCents: number }, callbacks: unknown) => {
    requests.push(req);
    mount(el, req, callbacks);
  };
  runtime.c("boot", engine);
  await flush();
  onTestFinished(() => {
    expect(warn.mock.calls).toEqual([]);
    expect(unexpected).toEqual([]);
  });
  const amount = () => document.querySelector("[data-l9-total]")!.querySelector("[data-l9-amount]")!.textContent;
  const pay = () => document.querySelector(".lg-dyn-pay-submit")!.textContent;
  return {
    amount, pay, requests,
    expire: async () => { vi.advanceTimersByTime(clock.seconds * 1000); await flush(); },
    claim: async () => { runtime.actions.apply_price_list({ list: "exit_offer" }); await flush(); },
    later: async (ms: number) => { vi.advanceTimersByTime(ms); await flush(); },
  };
}
const dollars = (text: string) => Number(text.replace(/[^\d.]/g, ""));

it("counts the total to the new price when the timer ends and ends on the Pay amount", async () => {
  const page = await checkout({ total_changes: "count_new_price" }, true);
  expect([page.amount(), page.pay()]).toEqual(["$16.99", "Pay $16.99"]);
  await page.expire();
  expect(page.pay()).toBe("Pay $24.99");
  const shown = [page.amount()];
  for (let step = 0; step < 4; step++) {
    await page.later(100);
    shown.push(page.amount());
  }
  expect(shown[0]).not.toBe("$24.99");
  expect(shown.map(dollars).every((value, i, all) => value >= 16.99 && value <= 24.99 && (i === 0 || value >= all[i - 1]!))).toBe(true);
  expect(new Set(shown).size).toBeGreaterThan(2);
  await page.later(300);
  expect(page.amount()).toBe("$24.99");
  expect(page.pay()).toBe("Pay " + page.amount());
  expect(page.requests.at(-1)?.amountCents).toBe(2499);
});

it.each([[undefined], [{ total_changes: "jump" }]] as const)("jumps to the new total at once when the setting is %j", async look => {
  const page = await checkout(look, true);
  await page.expire();
  expect([page.amount(), page.pay()]).toEqual(["$24.99", "Pay $24.99"]);
});

it("jumps at once under reduced motion", async () => {
  const page = await checkout({ total_changes: "count_new_price", new_price: "count_down_old_price" }, true, true);
  await page.expire();
  expect([page.amount(), page.pay()]).toEqual(["$24.99", "Pay $24.99"]);
});

it("counts down from the old price after an exit list is claimed, ending on the Pay amount", async () => {
  const page = await checkout({ new_price: "count_down_old_price" }, false);
  expect([page.amount(), page.pay()]).toEqual(["$24.99", "Pay $24.99"]);
  await page.claim();
  expect(page.pay()).toBe("Pay $14.99");
  const first = page.amount();
  await page.later(200);
  const middle = page.amount();
  expect([dollars(first), dollars(middle)].every(value => value > 14.99 && value <= 24.99)).toBe(true);
  expect(dollars(middle)).toBeLessThan(dollars(first));
  await page.later(500);
  expect(page.amount()).toBe("$14.99");
  expect(page.pay()).toBe("Pay " + page.amount());
  expect(page.requests.at(-1)?.amountCents).toBe(1499);
});

it("shows the exit price at once when New price is Show at once, even if totals count", async () => {
  const page = await checkout({ new_price: "at_once", total_changes: "count_new_price" }, false);
  await page.claim();
  expect([page.amount(), page.pay()]).toEqual(["$14.99", "Pay $14.99"]);
});
