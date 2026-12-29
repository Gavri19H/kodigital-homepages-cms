import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createContext, runInContext, runInNewContext } from "node:vm";
import { build } from "esbuild";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { KEYS_9A } from "../src/public/leadgen/dynamic/keys/9a";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import * as popups from "../src/public/leadgen/dynamic/l7/popups-model";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import * as model from "../src/public/leadgen/dynamic/l9/model";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { ACTION_OPEN_POPUP, DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { MiniNode, miniDocument, type MiniEvent } from "./helpers/mini-dom";

// Both models as merged before K9a-26/K9a-28 (L9a-27): records without them must stay byte-identical.
const BASE = "5ab98b2e";
const api = fileURLToPath(new URL("../", import.meta.url));
async function previous<T>(dir: string, file: string): Promise<T> {
  const result = await build({
    stdin: { resolveDir: api + dir, sourcefile: file, loader: "ts",
      contents: execFileSync("git", ["show", BASE + ":api/" + dir + "/" + file], { cwd: api, encoding: "utf8" }) },
    bundle: true, platform: "node", format: "cjs", write: false,
  });
  const module = { exports: {} as T };
  runInNewContext(result.outputFiles[0]!.text, { module, exports: module.exports, URL, Intl });
  return module.exports;
}
let beforeModel: typeof model;
let beforePopups: typeof popups;
let built: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  registerDynamicLanes([l4]);
  beforeModel = await previous("src/public/leadgen/dynamic/l9", "model.ts");
  beforePopups = await previous("src/public/leadgen/dynamic/l7", "popups-model.ts");
  built = await buildDynamicRuntime();
}, 120_000);
afterAll(() => __resetDynamicRegistryForTests());

const offerNode = (props: Record<string, unknown>) => ({ type: "Checkout", props: { source: { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV" }, ...props } });

it("stores Show the old and new price at K9a-26 on the Checkout and keeps old records byte-identical", () => {
  const key = KEYS_9A.find(entry => entry.id === "K9a-26")!;
  expect(key).toMatchObject({ record: "part-type:Checkout", path: "props.summary_look.show_old_new", drawnStart: true });
  for (const value of [true, false]) {
    const stored = offerNode({ summary_look: { show_old_new: value } });
    expect(model.validateCheckout(stored)).toEqual([]);
    expect(model.projectCheckout(stored)).toHaveProperty(key.path, value);
  }
  expect(model.validateCheckout(offerNode({ summary_look: { show_old_new: "yes" } }))).toEqual([{ path: "props.summary_look.show_old_new",
    code: "invalid_checkout_setting", message: "Turn Show the old and new price of the picked plan on or off." }]);
  for (const props of [{}, { summary_look: { new_price: "count_down_old_price" } }, { pay_look: { wallet_buttons: "below_card" } }]) {
    const stored = offerNode(props);
    expect(JSON.stringify(model.validateCheckout(stored))).toBe(JSON.stringify(beforeModel.validateCheckout(stored)));
    expect(JSON.stringify(model.projectCheckout(stored))).toBe(JSON.stringify(beforeModel.projectCheckout(stored)));
    expect(model.renderCheckoutSkeleton(stored)).toBe(beforeModel.renderCheckoutSkeleton(stored));
  }
});

const exitRule: popups.PopupRule = { id: "checkout-exit", popup: "checkout-offer", where: ["checkout"], once: false, trigger: { kind: "back_press" } };

it("stores Never right after another pop-up at K9a-28 on the pop-up rule and keeps rules without it byte-identical", () => {
  for (const value of [true, false]) {
    const settings = { rules: [{ ...exitRule, exit: { never_right_after: value } }] };
    expect(popups.validatePopups(settings)).toEqual([]);
    expect(popups.projectPopups(settings).rules[0]).toEqual({ ...exitRule, exit: { never_right_after: value } });
  }
  for (const [exit, path] of [
    [true, "rules[0].exit"], [{ never_right_after: "yes" }, "rules[0].exit.never_right_after"], [{ never: true }, "rules[0].exit.never"],
  ] as const) {
    const settings = { rules: [{ ...exitRule, exit }] };
    expect(popups.validatePopups(settings).map(issue => issue.path)).toEqual([path]);
    expect(popups.projectPopups(settings)).toEqual({ rules: [] });
  }
  for (const rules of [[exitRule], [{ ...exitRule, shape: "card", if_another_open: "replace" }], [{ ...exitRule, once: "screen_visit", where: [] }]]) {
    expect(JSON.stringify(popups.validatePopups({ rules }))).toBe(JSON.stringify(beforePopups.validatePopups({ rules })));
    expect(JSON.stringify(popups.projectPopups({ rules }))).toBe(JSON.stringify(beforePopups.projectPopups({ rules })));
  }
});

// The real L4 buttons, L7 pop-up and L9 Checkout packs on one page (as fbc-9a-08a drives them).
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const key = "exit_offer";
const answer: OfferAnswer = {
  offer: { id: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV", name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", decimals: 2, rate: 1 }, arm: "fixed", applied: {}, ticket: "ticket",
  products: [
    { id: "lgpi_four", key: "four", name: "4 weeks", interval: { unit: "week", count: 4 }, kind: "subscription", addon: false, regular_cents: 2499, first_cents: 1699 },
    { id: "lgpi_twelve", key: "twelve", name: "12 weeks", interval: { unit: "week", count: 12 }, kind: "subscription", addon: false, regular_cents: 9999, first_cents: 5999 },
  ],
  price_lists: [{ id: "lgpr_exit", key, name: "Exit offer", kind: "extra", items: [{ product: "four", price_cents: 1499 }, { product: "twelve", price_cents: 3599 }] }],
};
class PageElement extends MiniNode {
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
  override insertBefore(child: MiniNode, ref: MiniNode) {
    child.parentNode?.removeChild(child);
    this.childNodes.splice(this.childNodes.indexOf(ref), 0, child);
    child.parentNode = this;
    return child;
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

function visit(summary_look?: Record<string, unknown>, priced = answer) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  const checkout = model.projectCheckout(offerNode({ mode: "buy", plans_look: "list", price_shown: "total", picked_first: "four",
    texts: { pay: "Pay {amount}" }, show: { plans: true, summary: true, payment: true, guarantee: false },
    items: { twelve: { name: "Quarter plan" } }, ...(summary_look && { summary_look }) }));
  const sections = [{ section_public_id: "checkout", components: [{ type: "Checkout", dyn_id: "plans", question_id: "plans", ...checkout }] },
    { section_public_id: "exit", display_mode: "popup", components: [
      { type: "ContinueButton", question_id: "claim", props: { label: "Claim" }, dyn: { button_action: { do: "price_list", list: key } } },
      { type: "ContinueButton", question_id: "dismiss", props: { label: "No thanks" }, dyn: { button_action: { do: "popup_close" } } },
    ] }];
  const document = Object.assign(miniDocument('<html><head></head><body><main id="lg-funnel-root">' +
    '<section data-lg-section data-lg-index="0" data-lg-section-id="checkout"><div data-lg-dyn="Checkout" data-lg-dyn-id="plans"></div></section>' +
    '<section data-lg-section data-lg-index="1" data-lg-section-id="exit" hidden><h2>Wait!</h2><button data-question-id="claim" data-lg-continue>' +
    '<span class="lg-btn-label">Claim</span></button><button data-question-id="dismiss" data-lg-continue>No thanks</button></section></main></body></html>'),
  { readyState: "loading", createComment: () => new MiniNode("#comment", 8) });
  for (const el of [document.root, ...document.root.all()]) Object.setPrototypeOf(el, PageElement.prototype);
  document.createElement = tag => new PageElement(tag);
  document.addEventListener = document.root.addEventListener.bind(document.root);
  const sectionEls = document.querySelectorAll("[data-lg-section]");
  const storage = new Map<string, string>();
  const session = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) };
  const events = new EventTarget();
  const offers: OfferAnswer[] = [priced];
  const fetch = async (path: string) => {
    if (path === "/lg/dyn/l8/offer") return Response.json(offers.at(-1));
    throw new Error("Unexpected stand-in request " + path);
  };
  const sandbox = createContext({ document, location: new URL("https://fixture.invalid/lg/walk"), localStorage: session, sessionStorage: session,
    [DYN_READY_GLOBAL]: {}, fetch, URL, URLSearchParams, Headers, Event, CustomEvent, AbortController, AbortSignal, crypto, Date,
    setTimeout, clearTimeout, setInterval, clearInterval, CSS: { escape: String }, Element: PageElement, HTMLElement: PageElement,
    getComputedStyle: () => ({ getPropertyValue: () => "" }), matchMedia: () => ({ matches: true }),
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
    console: { warn: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
  });
  sandbox.window = sandbox;
  const runtime: LgDynRuntime = runInContext(built.engine.js + "\nwindow.__LG_DYN__", sandbox);
  for (const name of ["l4", "l7", "l9-guards", "l9-payment", "l9"]) runInContext(built.packs[name]!.js, sandbox);
  const mount = vi.fn();
  runtime.payment = { mount };
  const engine = { config: { sections, quote_id: "lgq_exit", variant_label: "A", funnel_variant_id: "variant" },
    current: () => 0, sectionEl: (i: number) => sectionEls[i], answers: () => ({}), next: vi.fn(), goTo: vi.fn() };
  runtime.c("boot", engine as unknown as LgDynEngineApi);
  const popupEl = sectionEls[1]!;
  return {
    document, popupEl, mount, storage,
    open: () => runtime.actions[ACTION_OPEN_POPUP]!({ section: "exit", via: "back_press" }),
    claim: () => tap(document.querySelector('[data-lg-dyn-popup-open] [data-question-id="claim"] span')!),
    decline: () => tap(document.querySelector('[data-lg-dyn-popup-open] [data-question-id="dismiss"]')!),
    pick: (plan: string) => tap(sectionEls[0]!.querySelector(`[data-l9-plan="${plan}"]`)!),
    line: () => popupEl.querySelector("[data-l9-exit-price]"),
  };
}
afterEach(() => vi.useRealTimers());
// Markup and inline styles, which the mini DOM's innerHTML does not carry.
const drawn = (el: MiniNode): unknown => el.nodeType === 3 ? el.text : [el.tagName, [...el.attrs], { ...el.style }, el.childNodes.map(drawn)];

it.each([[undefined], [{ show_old_new: false }], [{ new_price: "count_down_old_price" }]] as const)(
  "draws today's exit pop-up when the Checkout stores %j", async look => {
    const page = visit(look);
    await flush();
    const closed = drawn(page.popupEl);
    page.open();
    expect(page.document.querySelector("[data-lg-dyn-popup-open]")).not.toBeNull();
    expect(page.line()).toBeNull();
    page.decline();
    expect(drawn(page.popupEl)).toEqual(closed);
  });

it.each([
  ["four", "4 weeks", "$16.99", "$14.99"],
  ["twelve", "Quarter plan", "$59.99", "$35.99"],
] as const)("shows the picked plan's old and new price in the exit pop-up (%s)", async (plan, name, old, next) => {
  const page = visit({ show_old_new: true });
  await flush();
  page.pick(plan);
  await flush();
  page.open();
  const line = page.line()!;
  expect(line).not.toBeNull();
  // Walk controller.ts:1836: plan label, exit price, then the old price struck through.
  expect(line.children.map(child => [child.tagName, child.textContent])).toEqual([["SPAN", name], ["B", next], ["S", old]]);
  expect(line.parentNode!.childNodes[line.parentNode!.childNodes.indexOf(line) + 1]).toBe(
    page.popupEl.querySelector('[data-question-id="claim"]'));
  const css = JSON.stringify(line.children.map(child => child.style)) + JSON.stringify(line.style);
  expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|\bwhite\b|\bblack\b/i);
  expect(line.children[2]!.style.color).toBe("var(--lg-role-text_muted,var(--lg-dyn-role-text_muted))");
  // Claim still applies the list through the Checkout's guarded path, and the line leaves with the pop-up.
  page.claim();
  await flush();
  expect(page.storage.get("lg_dyn_l9_list:lgq_exit")).toBe(key);
  expect(page.mount.mock.lastCall?.[1]).toMatchObject({ priceListId: "lgpr_exit", amountCents: plan === "four" ? 1499 : 3599 });
  expect(page.document.querySelector("[data-lg-dyn-popup-open]")).toBeNull();
  expect(page.line()).toBeNull();
});

it("leaves the line out when the Claim's list does not price the picked plan", async () => {
  const page = visit({ show_old_new: true }, { ...answer, price_lists: [{ ...answer.price_lists[0]!, items: [{ product: "twelve", price_cents: 3599 }] }] });
  await flush();
  page.open();
  expect(page.line()).toBeNull();
});

// Never right after: the real L7 triggers with a rules list that went through validatePopups/projectPopups (as fbc-9a-05 drives them).
function button(id: string, label: string, action: Record<string, string>): LeadgenComponentNode {
  return { type: "ContinueButton", question_id: id, props: { label, dyn: { button_action: action } } };
}
async function rulesPage(rules: unknown[]) {
  vi.useFakeTimers();
  expect(popups.validatePopups({ rules })).toEqual([]);
  const parts = [button("claim", "Claim", { do: "price_list", list: "discount" }), button("decline", "No thanks", { do: "popup_close" })];
  const ids = ["checkout", "checkout-offer", "second-offer"];
  const sections = ids.map((id, i) => ({ section_public_id: id, section_index: i,
    components: projectSectionComponents(i ? parts : []), ...(i && { display_mode: "popup" }) }));
  const markup = ids.map((id, i) => `<section data-lg-section data-lg-section-id="${id}" data-lg-index="${i}"${i ? " hidden" : ""}>` +
    (i ? renderSectionComponents(parts, defaultFunnelDesign) : "") + "</section>").join("");
  const doc = Object.assign(miniDocument('<html><head></head><body><main id="lg-funnel-root">' + markup + "</main></body></html>"), {
    createComment: () => new MiniNode("#comment", 8) });
  doc.readyState = "loading";
  Object.assign(doc, { removeEventListener: doc.root.removeEventListener.bind(doc.root) });
  for (const node of doc.root.all()) Object.assign(node, { dataset: {} });
  doc.createElement = tag => {
    const node = new MiniNode(tag);
    return Object.assign(node, { remove: () => node.parentNode?.removeChild(node),
      addEventListener(type: string, listener: (event: MiniEvent) => void, capture = false) {
        MiniNode.prototype.addEventListener.call(node, capture ? "capture:" + type : type, listener);
      } });
  };
  const root = doc.getElementById("lg-funnel-root")!;
  Object.assign(root, { replaceChild(child: MiniNode, old: MiniNode) {
    child.parentNode?.removeChild(child);
    root.childNodes.splice(root.childNodes.indexOf(old), 1, child);
    child.parentNode = root;
    old.parentNode = null;
  } });
  const elements = root.querySelectorAll("[data-lg-section]");
  const values = new Map<string, string>();
  const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) };
  const window = Object.assign(new EventTarget(), {
    history: { state: null as unknown, pushState(state: unknown) { this.state = state; }, back: vi.fn() },
    localStorage: storage, sessionStorage: storage, setTimeout, clearTimeout, setInterval, clearInterval,
    matchMedia: (query: string) => ({ matches: query.includes("pointer: fine") }),
  });
  const context = createContext({ window, document: doc, Date, CustomEvent, dispatchEvent: window.dispatchEvent.bind(window),
    localStorage: storage, sessionStorage: storage, console: { warn: vi.fn() }, CSS: { escape: String }, Element: MiniNode, HTMLElement: MiniNode,
    getComputedStyle: () => ({ getPropertyValue: () => "", animationDuration: "0.2s" }) });
  const runtime: LgDynRuntime = runInContext(built.engine.js + "\nwindow.__LG_DYN__", context);
  for (const name of ["l4", "l7", "l7-triggers", "l9-memory"]) runInContext(built.packs[name]!.js, context);
  const emit = vi.spyOn(runtime, "emit");
  const engine = { config: { sections, quote_id: "walk", dyn: { quote: { popups: popups.projectPopups({ rules }) } } },
    current: () => 0, sectionEl: (index: number) => elements[index], answers: () => ({}), goTo: vi.fn(), next: vi.fn() };
  runtime.c("boot", engine as unknown as LgDynEngineApi);
  window.addEventListener("popstate", () => runtime.c("back"));
  await Promise.resolve();
  function click(selector: string) {
    const host = root.querySelector("[data-lg-dyn-popup-open]")!;
    const target = host.querySelector(selector)!;
    host.fire("capture:click", { target });
    target.click();
  }
  return {
    back: () => window.dispatchEvent(new Event("popstate")), click,
    shown: () => emit.mock.calls.filter(([moment]) => moment === "popup_shown").map(([, detail]) => detail.rule),
  };
}

it.each([
  { id: "second", popup: "second-offer", where: ["checkout"], once: false, trigger: { kind: "time_on_screen", seconds: 2 }, if_another_open: "wait_then_open" },
  { id: "second", popup: "second-offer", where: ["checkout"], once: false, trigger: { kind: "time_on_screen", seconds: 3 } },
])("never opens a second pop-up right after the exit pop-up is declined ($trigger.kind)", async second => {
  const page = await rulesPage([{ ...exitRule, where: ["checkout"], exit: { never_right_after: true } }, second]);
  page.back();
  expect(page.shown()).toEqual(["checkout-exit"]);
  await vi.advanceTimersByTimeAsync(1000);
  page.click('[data-question-id="decline"]');
  await vi.advanceTimersByTimeAsync(5000);
  expect(page.shown()).toEqual(["checkout-exit"]);
});
