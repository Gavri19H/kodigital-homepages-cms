import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, toPublicComponent } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import type { LgDynEngineApi, LgDynRuntime, PaymentHost } from "../src/public/leadgen/dynamic/client/hooks";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { buildCellRequests, type EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import type { Connector } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { __resetDynamicRegistryForTests, dynOptionGroups, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { ACTION_OPEN_POPUP, DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";

let built: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l4, l9]);
  built = await buildDynamicRuntime();
});
afterAll(__resetDynamicRegistryForTests);

const quote = "lgq_walk";
const offerId = "lgpo_01J00000000000000000000001";
const exitList = "exit_discount";
const checkout = { type: "Checkout", question_id: "plans", props: {
  source: { offer: offerId }, mode: "buy", plans_look: "list", picked_first: "four_week", price_shown: "total",
  show: { plans: true, summary: true, payment: true, guarantee: false },
} };
const decline = { type: "ContinueButton", question_id: "decline", props: { label: "No thanks",
  dyn: { button_action: { do: "popup_close" }, button_look: { look: "text_link" } },
} } satisfies LeadgenComponentNode;
const buttons: LeadgenComponentNode[] = [
  { type: "ContinueButton", question_id: "claim", props: { label: "Claim", dyn: { button_action: { do: "price_list", list: exitList } } } },
  decline,
];
const amplitude: Connector = { id: "amplitude", name: "Amplitude", kind: "web", preset: "amplitude",
  web: { ...PRESETS.amplitude.defaults, url: "https://stand-in.invalid/events" } };
const convertedCell = { ...PRESETS.amplitude.defaultCells.popup_converted!.find(cell => cell.event === "exit_intent_converted")!,
  key: "converted", connector_id: amplitude.id };
const connectors = projectConnectorsArea({ v: 1, connectors: [amplitude], plan: [{ moment: "popup_converted", cells: [convertedCell] }] });

type Provider = OfferAnswer["offer"]["provider"];
// Walk sale, exit and regular prices from dyn-l9-pay.test.ts. The offer supplies the plan type independently of its key.
function walkOffer(provider: Provider, hasExit: boolean): OfferAnswer {
  const four = { id: "lgpi_four_week", key: "four_week", name: "4-Week", kind: "subscription", addon: false,
    interval: { unit: "week", count: 4 }, regular_cents: 2999, plan_type: "4_week" } as const;
  const twelve = { ...four, id: "lgpi_twelve_week", key: "twelve_week", name: "12-Week", regular_cents: 7790,
    interval: { unit: "week", count: 12 }, plan_type: provider === "stripe" ? "12_week" : "walking_membership" } as const;
  const answer: OfferAnswer = {
    offer: { id: offerId, name: "Walk", provider, mode: "test", wallets: { apple_pay: false, google_pay: false } },
    currency: { code: "USD", display: "USD", decimals: 2, rate: 1 }, arm: "split", ticket: "fixture-ticket",
    products: [twelve, four], applied: { sale: "black_friday" },
    price_lists: [{ id: "lgpr_bf", key: "black_friday", name: "Black Friday", kind: "sale",
      items: [{ product: four.key, price_cents: 1169 }, { product: twelve.key, price_cents: 2999 }] }],
  };
  if (hasExit) answer.price_lists.push({ id: "lgpr_exit", key: exitList, name: "Exit discount", kind: "extra",
    items: [{ product: four.key, price_cents: 929 }, { product: twelve.key, price_cents: 2399 }] });
  return answer;
}

// The document and dialog use capture. Keep the click path through the target handler even if Claim moves the section.
class PageElement extends MiniNode {
  get dataset() {
    const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    return new Proxy<Record<string, string>>({}, {
      get: (_, key: string) => this.getAttribute(attr(key)) ?? undefined,
      set: (_, key: string, value: string) => { this.setAttribute(attr(key), value); return true; },
    });
  }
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
  override click(): MiniEvent {
    const path: MiniNode[] = [];
    for (let el: MiniNode | null = this; el; el = el.parentNode) path.push(el);
    let stopped = false;
    const event: MiniEvent = { type: "click", target: this, defaultPrevented: false,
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
}

type Facts = Record<string, unknown>;
async function visit(provider: Provider, { hasExit = true, receipt }: { hasExit?: boolean; receipt?: { planType?: string } } = {}) {
  const answer = walkOffer(provider, hasExit);
  const sections = [
    { section_public_id: "paywall", components: [toPublicComponent(checkout)] },
    { section_public_id: "exit", display_mode: "popup", components: projectSectionComponents(buttons) },
  ];
  const document = Object.assign(miniDocument('<html><head></head><body><main id="lg-funnel-root" data-funnel-design="default-funnel">' +
    '<section data-lg-section data-lg-index="0" data-lg-section-id="paywall">' + renderComponent(checkout, defaultFunnelDesign) + '</section>' +
    '<section data-lg-section data-lg-index="1" data-lg-section-id="exit" hidden>' + renderSectionComponents(buttons, defaultFunnelDesign) +
    '</section></main></body></html>'), { readyState: "loading", referrer: "", createComment: () => new MiniNode("#comment", 8) });
  for (const el of [document.root, ...document.root.all()]) Object.setPrototypeOf(el, PageElement.prototype);
  document.addEventListener = document.root.addEventListener.bind(document.root);
  document.createElement = tag => new PageElement(tag);
  const hosts = document.querySelectorAll("[data-lg-section]");
  const storage = new Map<string, string>();
  const sessionStorage = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k) };
  if (receipt) storage.set("lg_dyn_l9_purchase:" + quote, JSON.stringify({ transactionId: "previous", amount: 11.69,
    currency: "USD", provider, mode: "buy", sectionIndex: 0, planKey: "four_week", ...receipt }));
  const events = new EventTarget();
  const ready: Facts = {};
  const moments: { name: string; props: Facts; ready: Facts }[] = [];
  for (const name of ["paywall_seen", "popup_shown", "popup_converted", "popup_closed", "button_tapped", EVENT_DYN_VARS]) {
    events.addEventListener(name, event => {
      const props = (event as CustomEvent).detail;
      if (name === EVENT_DYN_VARS && !props.ids.some((id: string) => id.startsWith("ready:"))) return;
      moments.push({ name, props, ready: { ...ready } });
    });
  }
  const posts: EventContext[] = [];
  const fetch = async (path: string, init: RequestInit) => {
    if (path === "/lg/dyn/l8/offer") return Response.json(answer);
    if (path !== "/lg/dyn/events") throw new Error("Unexpected stand-in request " + path);
    posts.push(JSON.parse(String(init.body)));
    return Response.json({ ok: true });
  };
  const sandbox = createContext({ document, fetch, sessionStorage, [DYN_READY_GLOBAL]: ready, URLSearchParams,
    location: new URL("https://stand-in.invalid/lg/walk"), crypto, CustomEvent, setTimeout, clearTimeout,
    CSS: { escape: String }, Node: { TEXT_NODE: 3 }, Element: PageElement, HTMLElement: PageElement,
    matchMedia: () => ({ matches: true }), getComputedStyle: () => ({ getPropertyValue: () => "", minHeight: "44px" }),
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events), console: { warn: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
  });
  sandbox.window = sandbox;
  const runtime: LgDynRuntime = runInContext(built.engine.js + "\nwindow.__LG_DYN__", sandbox);
  for (const name of ["l1", "l4", "l7", "l11", "l9-guards", "l9-payment", "l9"]) runInContext(built.packs[name]!.js, sandbox);
  const mount = vi.fn<PaymentHost["mount"]>();
  runtime.payment = { mount };
  const config = { quote_id: quote, funnel_variant_id: "walk-a", variant_label: "A", dyn: { quote: { connectors } }, sections };
  runtime.c("boot", { config, current: () => 0, sectionEl: (i: number) => hosts[i], answers: () => ({}), goTo: vi.fn(), next: vi.fn() } as unknown as LgDynEngineApi);
  await new Promise<void>(resolve => setImmediate(resolve));
  return { document, ready, moments, posts, mount, storage,
    open: () => runtime.actions[ACTION_OPEN_POPUP]!({ section: "exit", via: "back_press" }),
    pick: (key: string) => hosts[0]!.querySelector(`[data-l9-plan="${key}"]`)!.click(),
    button: (id: string) => document.querySelector(`[data-lg-dyn-popup-open] [data-question-id="${id}"]`)!,
  };
}

// Walk 6620ff0 controller.ts:1835,1874 and analytics.ts:1682–1692.
it.each(["stripe", "paypro"] as const)("reports the tapped %s plan and its exit and regular prices on the actual Claim", async provider => {
  const page = await visit(provider);
  const planType = provider === "stripe" ? "12_week" : "walking_membership";
  expect(page.moments.filter(m => m.name === "paywall_seen")).toMatchObject([
    { props: { plan_type: "4_week", plan_id: "lgpi_four_week" }, ready: { "ready:plan_type": "4_week", "ready:price": 11.69 } },
  ]);
  for (const [key, type] of [["twelve_week", planType], ["four_week", "4_week"], ["twelve_week", planType]] as const) {
    page.pick(key);
    expect(page.ready).toMatchObject({ "ready:plan_type": type, "ready:plan_key": key, "ready:plan_id": "lgpi_" + key,
      "ready:has_purchased": false });
  }
  page.moments.length = 0;
  page.open();
  page.button("claim").querySelector(".lg-btn-label")!.click();
  expect(page.moments.map(m => m.name)).toEqual(["popup_shown", EVENT_DYN_VARS, "popup_converted", "button_tapped"]);
  expect(page.moments[0]!.ready["ready:price"]).toBe(29.99);
  expect(page.moments[2]!.ready).toMatchObject({ "ready:price": 23.99, "ready:regular_price": 77.90,
    "ready:plan_type": planType, "ready:plan_id": "lgpi_twelve_week", "ready:plan_key": "twelve_week", "ready:payment_provider": provider });
  expect(page.posts).toMatchObject([{ envelope: { moment: "popup_converted", props: { popup: "exit" } } }]);
  const [request] = await buildCellRequests(amplitude, convertedCell, page.posts[0]!, PRESETS.amplitude);
  expect(JSON.parse(request!.body!).events).toMatchObject([{ event_type: "exit_intent_converted",
    event_properties: { plan: planType, exitPrice: 23.99, originalPrice: 77.90 } }]);
  expect(page.mount.mock.lastCall?.[1]).toMatchObject({ planId: "lgpi_twelve_week", priceListId: "lgpr_exit", amountCents: 2399 });
});

it("validates and paints the exit decline as a text link, then closes without publishing a new selection", async () => {
  const group = dynOptionGroups().find(group => group.key === "button_look")!;
  expect(group.validate(decline.props.dyn.button_look, decline)).toEqual([]);
  expect(validateSectionContent({ components: buttons }).errors).toEqual([]);
  const page = await visit("stripe");
  page.pick("twelve_week");
  page.moments.length = 0;
  page.open();
  const button = page.button("decline");
  expect(button.getAttribute("data-l4-look")).toBe("text_link");
  const sheets = [funnelChromeCss(defaultFunnelDesign, '[data-funnel-design="default-funnel"]'),
    ...page.document.querySelectorAll("head style").map(el => el.textContent)];
  const css = sheets.map(sheet => sheet.split(/\s*@media\b/)[0]!.replace(/\s+/g, " ").replace(/}/g, "}\n")).join("\n");
  const { visible } = visiblePage(css, page.document.body!.innerHTML);
  const style = visible.find(part => part.el.attrs.get("data-question-id") === "decline")!.style;
  expect(style.get("background")?.value).toBe("transparent");
  expect(style.get("border")?.value).toMatch(/^(0|none)$/);
  expect(style.get("box-shadow")?.value ?? "none").toBe("none");
  const label = visible.find(part => part.classes.includes("lg-btn-label") && part.text === "No thanks")!;
  expect(label.style.get("text-decoration")?.value).toContain("underline");
  button.click();
  expect(page.moments.map(m => m.name)).toEqual(["popup_shown", "button_tapped", "popup_closed"]);
  expect(page.ready).toMatchObject({ "ready:price": 29.99, "ready:regular_price": 77.90, "ready:plan_type": "12_week" });
  expect(page.storage.get("lg_dyn_l9_list:" + quote)).toBeUndefined();
  expect(page.posts).toHaveLength(0);
});

it("keeps the selected price and the existing event order when the offer lacks the exit list", async () => {
  const page = await visit("paypro", { hasExit: false });
  page.pick("twelve_week");
  page.moments.length = 0;
  page.open();
  page.button("claim").click();
  expect(page.moments.map(m => m.name)).toEqual(["popup_shown", "popup_converted", "button_tapped"]);
  expect(page.posts).toMatchObject([{ values: { "ready:plan_type": "walking_membership", "ready:price": 29.99, "ready:regular_price": 77.90 } }]);
  expect(page.storage.get("lg_dyn_l9_list:" + quote)).toBeUndefined();
});

it.each(["original_membership", undefined])("preserves the plan type from a restored receipt (%s)", async planType => {
  const page = await visit("stripe", { receipt: { planType } });
  expect(page.ready).toMatchObject({ "ready:transaction_id": "previous", "ready:has_purchased": true });
  expect(page.ready["ready:plan_type"]).toBe(planType);
});
