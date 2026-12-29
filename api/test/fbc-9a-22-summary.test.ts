import { CheckoutElement, CheckoutObserver } from "./helpers/checkout-page";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createContext, runInContext, runInNewContext } from "node:vm";
import { build } from "esbuild";
import { parse } from "postcss";
import { afterEach, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { KEYS_9A } from "../src/public/leadgen/dynamic/keys/9a";
import * as model from "../src/public/leadgen/dynamic/l9/model";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

// The model as merged before K9a-15/K9a-17 (L9a-22): absent must stay byte-identical.
const BASE = "e20b840a";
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
const SECURE = "Secure 256-bit SSL encryption";

it("stores the secure line and the summary look at the registered keys K9a-15 and K9a-17", () => {
  const secure = KEYS_9A.find(key => key.id === "K9a-15")!;
  const look = KEYS_9A.find(key => key.id === "K9a-17")!;
  expect(secure).toMatchObject({ record: "part-type:Checkout", path: "props.pay_look.secure_line" });
  expect(look).toMatchObject({ record: "part-type:Checkout", path: "props.summary_look.summary_look", drawnStart: "Boxed" });
  for (const [key, value] of [[secure, SECURE], [secure, ""], [look, "lines"], [look, "boxed"]] as const) {
    const [, group, field] = key.path.split(".") as [string, string, string];
    const stored = node({ [group]: { [field]: value } });
    expect(model.validateCheckout(stored)).toEqual([]);
    expect(model.projectCheckout(stored)).toHaveProperty(key.path, value);
  }
  expect(model.validateCheckout(node({ pay_look: { secure_line: "x".repeat(201) }, summary_look: { summary_look: "cards" } }))).toEqual([
    { path: "props.pay_look.secure_line", code: "invalid_checkout_setting", message: "Enter text up to 200 characters long." },
    { path: "props.summary_look.summary_look", code: "invalid_checkout_setting", message: "Choose Lines or Boxed for the order summary." },
  ]);
  for (const props of [{}, { pay_look: { while_paying: "dim_form" } }, { summary_look: { total_changes: "count_new_price" } },
    { mode: "one_tap", texts: { guarantee: "Safe" } }]) {
    const stored = node(props);
    expect(JSON.stringify(model.validateCheckout(stored))).toBe(JSON.stringify(before.validateCheckout(stored)));
    expect(JSON.stringify(model.projectCheckout(stored))).toBe(JSON.stringify(before.projectCheckout(stored)));
    expect(model.renderCheckoutSkeleton(stored)).toBe(before.renderCheckoutSkeleton(stored));
  }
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
async function checkout(extra: Record<string, unknown>, timed: boolean, listName = "Timer discount") {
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
    plans_look: "cards", price_shown: "total", texts: { pay: "Pay {amount}", guarantee: "30-day money-back guarantee" },
    show: { summary: true, payment: true, plans: false, guarantee: true },
    ...(timed && { timed_list: { timer: clock.id, list: "timer_discount" } }), ...extra,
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
        { id: "lgpr_timer", key: "timer_discount", name: listName, kind: "extra", items: [{ product: "month", price_cents: 1699 }] },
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
  const host = document.querySelector('[data-lg-dyn-id="checkout"]')!;
  return {
    amount, pay, requests, document, host,
    expire: async () => { vi.advanceTimersByTime(clock.seconds * 1000); await flush(); },
    claim: async () => { runtime.actions.apply_price_list({ list: "exit_offer" }); await flush(); },
    later: async (ms: number) => { vi.advanceTimersByTime(ms); await flush(); },
  };
}
const parts = (host: MiniNode) => host.children.map(child => [...child.attrs.keys()].find(name => name.startsWith("data-l9-")));
const styles = (document: ReturnType<typeof miniDocument>) => document.querySelectorAll("style").map(sheet => sheet.textContent);

it("draws today's checkout, with no secure line and no summary look sheet, when neither is stored", async () => {
  const today = await checkout({}, false);
  expect(parts(today.host)).toEqual(["data-l9-summary", "data-l9-pay", "data-l9-guarantee"]);
  expect(today.host.hasAttribute("data-l9-summary-look")).toBe(false);
  expect(today.document.getElementById("lg-l9-summary-look")).toBeNull();
  const other = await checkout({ summary_look: { total_changes: "jump" }, pay_look: { secure_line: "" } }, false);
  expect(parts(other.host)).toEqual(parts(today.host));
  expect(styles(other.document)).toEqual(styles(today.document));
});

it("shows the stored secure line, escaped, under the payment and beside the guarantee line", async () => {
  const page = await checkout({ pay_look: { secure_line: SECURE + " <b>&</b>" } }, false);
  expect(parts(page.host)).toEqual(["data-l9-summary", "data-l9-pay", "data-l9-secure", "data-l9-guarantee"]);
  const secure = page.host.querySelector("[data-l9-secure]")!;
  expect(secure.textContent).toBe(SECURE + " <b>&</b>");
  expect(secure.children).toHaveLength(0);
  const rules = parse(page.document.getElementById("lg-l9-summary-look")!.textContent).nodes as { selector?: string; toString(): string }[];
  expect(rules.find(rule => rule.selector === "[data-l9-secure]")?.toString())
    .toContain("color:var(--lg-dyn-ink-checkout-secondary,var(--lg-role-text_muted,var(--lg-dyn-role-text_muted)))");
  const hidden = await checkout({ pay_look: { secure_line: SECURE }, show: { summary: true, payment: false, plans: false, guarantee: true } }, false);
  expect(hidden.host.querySelector("[data-l9-secure]")).toBeNull();
});

it.each(["lines", "boxed"] as const)("draws the %s summary look in theme roles only", async look => {
  const page = await checkout({ summary_look: { summary_look: look } }, false);
  expect(page.host.getAttribute("data-l9-summary-look")).toBe(look);
  const css = page.document.getElementById("lg-l9-summary-look")!.textContent;
  const rule = parse(css).nodes.find(rule => "selector" in rule && rule.selector.startsWith("[data-l9-summary-look=" + look + "]"))!;
  expect(rule.toString()).toMatch(/var\(--lg-role-border,var\(--lg-dyn-role-border\)\)/);
  expect(css.match(/#[0-9a-f]{3,8}\b|\b(?:white|black|rgba?)\b|(?:width|height|size):\s*\d+px/gi)).toBeNull();
  // The installed layout sheet is the same text as on a checkout without the look.
  const today = await checkout({}, false);
  expect(styles(page.document).filter(text => text !== css)).toEqual(styles(today.document));
});

it.each([["Timer discount"], ["Black Friday discount"], ["Winter"]])(
  "keeps Total today equal to the Pay request before and after the timer ends, naming %s once", async listName => {
    const page = await checkout({ summary_look: { summary_look: "boxed" }, pay_look: { secure_line: SECURE } }, true, listName);
    const money = (cents: number) => "$" + (cents / 100).toFixed(2);
    expect([page.amount(), page.pay()]).toEqual([money(page.requests.at(-1)!.amountCents), "Pay " + money(page.requests.at(-1)!.amountCents)]);
    expect(page.requests.at(-1)!.amountCents).toBe(1699);
    const label = page.document.querySelector("[data-l9-discount]")!.querySelector("[data-l9-label]")!.textContent;
    expect(label).not.toMatch(/discount\s+discount/i);
    expect(label.match(new RegExp(listName, "g"))).toHaveLength(1);
    await page.expire();
    expect(page.requests.at(-1)!.amountCents).toBe(2499);
    expect([page.amount(), page.pay()]).toEqual([money(2499), "Pay " + money(2499)]);
    expect(page.document.querySelector("[data-l9-discount]")).toBeNull();
  });
