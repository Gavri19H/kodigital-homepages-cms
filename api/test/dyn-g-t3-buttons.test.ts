// Walk-fit gap fixes G6 and G7 (walkfit-gap-plan.md section 3, task T3):
// G6 - the paywall header button "scrolls down to the plan cards" while the
//      pinned top bar stays (walkfit/after-email-2/catalogue.md card 052).
// G7 - "GET YOUR REWARD" applies the promo AND opens the checkout sheet
//      (after-email-2/catalogue.md returning visitor).
import { createContext, runInContext, Script } from "node:vm";
import { setImmediate as tick } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import * as l6 from "../src/public/leadgen/dynamic/l6";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import { group } from "../src/public/leadgen/dynamic/l4/button-action";
import type { ButtonAction } from "../src/public/leadgen/dynamic/l4/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { ACTION_APPLY_PRICE_LIST, ACTION_CLOSE_POPUP, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l4]);
});
afterEach(__resetDynamicRegistryForTests);

const paths = (value: unknown) => group.validate(value, {}).map(issue => issue.path);

describe("G6 and G7 settings", () => {
  it("accepts a picked part to scroll to and publishes it", () => {
    const action = { do: "scroll", part: "q_plans" };
    expect(group.validate(action, {})).toEqual([]);
    expect(group.project(action, {})).toEqual(action);
  });

  it("rejects a scroll without a part, a typed blank part and settings of other actions", () => {
    expect(paths({ do: "scroll" })).toEqual(["part"]);
    expect(paths({ do: "scroll", part: "" })).toEqual(["part"]);
    expect(paths({ do: "scroll", part: "q_plans", then_screen: "paywall" })).toEqual(["then_screen"]);
    expect(paths({ do: "go_to", screen: "a", part: "q_plans" })).toEqual(["part"]);
  });

  it("accepts a price list followed by a picked pop-up and publishes it", () => {
    const action = { do: "price_list", list: "promo", close_popup: true, then_popup: "checkout" };
    expect(group.validate(action, {})).toEqual([]);
    expect(group.project(action, {})).toEqual(action);
  });

  it("rejects a pop-up together with a screen, an invalid pop-up id and a pop-up on other actions", () => {
    expect(paths({ do: "price_list", list: "promo", then_popup: "checkout", then_screen: "paywall" })).toEqual(["then_popup"]);
    expect(paths({ do: "price_list", list: "promo", then_popup: "not an id" })).toEqual(["then_popup"]);
    expect(paths({ do: "popup_close", then_popup: "checkout" })).toEqual(["then_popup"]);
  });
});

// The real engine and the built L4 pack on server-rendered section markup.
async function openQuote(nodes: LeadgenComponentNode[][]) {
  const ids = nodes.map((_, i) => ["paywall", "after", "checkout"][i]!);
  const sections = ids.map((id, i) => ({
    section_public_id: id, section_index: i, continue_mode: "button",
    ...(id === "checkout" && { display_mode: "popup" }), components: projectSectionComponents(nodes[i]!),
  }));
  const tuple = { funnel_variant_id: "variant", content_version: 1, section_order_hash: "order" };
  const markup = sections.map((section, i) =>
    `<section data-lg-section data-lg-section-id="${section.section_public_id}" data-lg-index="${i}" ${i ? "hidden" : ""}>
      ${renderSectionComponents(nodes[i]!, defaultFunnelDesign)}<button data-lg-continue>Next</button></section>`).join("");
  const document = miniDocument(`<main id="lg-funnel-root">${markup}</main>
    <script id="lg-config" type="application/json">${JSON.stringify({ sections, ...tuple })}</script>`);
  document.readyState = "interactive";
  for (const el of document.root.all()) Object.assign(el, {
    ownerDocument: document, dataset: {}, type: el.getAttribute("type"), dispatchEvent: (event: Event) => el.fire(event.type),
  });
  const plan = ids.map((id, i) => ({ section_public_id: id, page_id: id, slot_id: i + 1, assignment_reason: "fixed" }));
  const storage = new Map<string, string>();
  const window = {
    __LG_ENGINE__: undefined as { getState(): { section_index: number } } | undefined,
    __LG_DYN__: undefined as { actions: Record<string, (arg: unknown) => void> } | undefined,
    __LG_ATTEMPT_P__: { vid: tuple.funnel_variant_id, p: Promise.resolve({ funnel_attempt_id: "visit", page_plan: plan, ctx: {} }) },
    sessionStorage: {
      get length() { return storage.size; },
      key: (index: number) => Array.from(storage.keys())[index] ?? null,
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
    open: vi.fn(),
  };
  const fetch = vi.fn(async () => Response.json({ unfilled: true }));
  const sandbox = createContext({
    window, document, fetch, Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode,
    CSS: { escape: String }, Event, CustomEvent, URLSearchParams, location: new URL("https://example.test/quote"),
    navigator: { userAgent: "test", platform: "test", maxTouchPoints: 0 },
    addEventListener: vi.fn(), dispatchEvent: vi.fn(), clearTimeout: vi.fn(), setTimeout: vi.fn(),
  });
  runInContext(LG_DYN_ENGINE_JS, sandbox);
  runInContext(LG_DYN_PACKS.l4!.js, sandbox);
  const calls: string[] = [];
  window.__LG_DYN__!.actions[ACTION_APPLY_PRICE_LIST] = arg => calls.push("list:" + (arg as { list: string }).list);
  window.__LG_DYN__!.actions[ACTION_CLOSE_POPUP] = () => calls.push("close");
  window.__LG_DYN__!.actions[ACTION_OPEN_POPUP] = arg => {
    const { section, via } = arg as { section: string; via: string };
    calls.push(`open:${section}:${via}`);
  };
  document.root.fire("DOMContentLoaded");
  await tick();
  return { document, calls, state: () => window.__LG_ENGINE__!.getState() };
}

function button(id: string, action: ButtonAction): LeadgenComponentNode {
  return { type: "ContinueButton", question_id: id, props: { label: "Get my plan", dyn: { button_action: action } } };
}
const text = (id: string, words: string): LeadgenComponentNode => ({ type: "TextBlock", question_id: id, props: { text: words } });

describe("G6 scroll to a part on this screen (built pack, real markup)", () => {
  it("scrolls the picked part to the top below the pinned top bar and stays on the screen", async () => {
    const quote = await openQuote([[
      button("header_cta", { do: "scroll", part: "plans" }), text("intro", "Your plan is ready"), text("plans", "Choose your plan"),
    ], []]);
    const screen = quote.document.querySelector('[data-lg-index="0"]')!;
    // The L3 "Stick to screen > Top" pack marks the pinned bar at run time.
    const bar = new MiniNode("div");
    bar.setAttribute("data-lg-stick-active", "top");
    Object.assign(bar, { getBoundingClientRect: () => ({ left: 0, right: 390, top: 0, bottom: 64, width: 390, height: 64 }) });
    screen.appendChild(bar);
    const target = screen.querySelector('[data-question-id="plans"]')!;
    const other = screen.querySelector('[data-question-id="intro"]')!;
    const scrolled = vi.fn();
    Object.assign(target, { scrollIntoView: scrolled });
    quote.document.querySelector('[data-question-id="header_cta"]')!.click();
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "start", behavior: "smooth" });
    expect(target.style.scrollMarginTop).toBe("64px");
    expect(other.scrolled).toBe(false);
    expect(quote.state().section_index).toBe(0);
  });

  it("does nothing when the picked part is not on the page", async () => {
    const quote = await openQuote([[button("header_cta", { do: "scroll", part: "gone" }), text("plans", "Plans")], []]);
    const target = quote.document.querySelector('[data-question-id="plans"]')!;
    quote.document.querySelector('[data-question-id="header_cta"]')!.click();
    expect(target.scrolled).toBe(false);
    expect(quote.state().section_index).toBe(0);
  });
});

// Review 4 M1: a dynamic part renders data-lg-dyn-id, never data-question-id
// (presets.ts renderComponentMarkup). The Studio saves the part's question id.
describe("G6 scroll to a dynamic part (Checkout, Visual) on real renderer markup", () => {
  beforeEach(() => {
    __resetDynamicRegistryForTests();
    registerDynamicLanes([l4, l6, l9]);
  });
  const checkout = (id: string): LeadgenComponentNode =>
    ({ type: "Checkout", question_id: id, props: { source: { offer: "offer_1" } } } as unknown as LeadgenComponentNode);
  const visual = (node: Record<string, unknown>): LeadgenComponentNode =>
    ({ type: "Visual", props: { kind: "ring" }, ...node } as unknown as LeadgenComponentNode);

  async function scrollTo(part: string, nodes: LeadgenComponentNode[], host: string) {
    const quote = await openQuote([[button("header_cta", { do: "scroll", part }), text("intro", "Your plan is ready"), ...nodes], []]);
    const screen = quote.document.querySelector('[data-lg-index="0"]')!;
    const target = screen.querySelector(`[data-lg-dyn-id="${host}"]`)!;
    expect(target.getAttribute("data-lg-dyn")).toBeTruthy();
    expect(screen.querySelector(`[data-question-id="${part}"]`)).toBeNull();
    const scrolled = vi.fn();
    Object.assign(target, { scrollIntoView: scrolled });
    quote.document.querySelector('[data-question-id="header_cta"]')!.click();
    return { scrolled, target, quote };
  }

  it("scrolls to a real Checkout part picked by its question id", async () => {
    const { scrolled, quote } = await scrollTo("plans", [checkout("plans")], "plans");
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "start", behavior: "smooth" });
    expect(quote.state().section_index).toBe(0);
  });

  it("scrolls to a real Visual part picked by its question id", async () => {
    const { scrolled } = await scrollTo("chart", [visual({ question_id: "chart" })], "chart");
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "start", behavior: "smooth" });
  });

  it("scrolls to a Visual whose stored part id differs from its question id", async () => {
    const { scrolled } = await scrollTo("q_visual", [visual({ id: "v_mount", question_id: "q_visual" })], "v_mount");
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "start", behavior: "smooth" });
  });

  it("skips a dynamic part hidden on the page", async () => {
    const quote = await openQuote([[button("header_cta", { do: "scroll", part: "plans" }), checkout("plans")], []]);
    const target = quote.document.querySelector('[data-lg-dyn-id="plans"]')!;
    target.setAttribute("hidden", "");
    const scrolled = vi.fn();
    Object.assign(target, { scrollIntoView: scrolled });
    quote.document.querySelector('[data-question-id="header_cta"]')!.click();
    expect(scrolled).not.toHaveBeenCalled();
  });
});

describe("G7 price list then open a pop-up (built pack, real markup)", () => {
  it("applies the promo, closes the reward pop-up and then opens the checkout", async () => {
    const quote = await openQuote([[
      button("reward", { do: "price_list", list: "promo", close_popup: true, then_popup: "checkout" }),
    ], [], []]);
    quote.document.querySelector('[data-question-id="reward"]')!.click();
    expect(quote.calls).toEqual(["list:promo", "close", "open:checkout:button"]);
    expect(quote.state().section_index).toBe(0);
  });

  it("keeps today's price list button unchanged when no pop-up is picked", async () => {
    const quote = await openQuote([[button("reward", { do: "price_list", list: "promo" })], [], []]);
    quote.document.querySelector('[data-question-id="reward"]')!.click();
    expect(quote.calls).toEqual(["list:promo", "close"]);
  });
});

// Studio: both new choices are picked from lists, never typed.
type Node = { type?: string; question_id?: string; children?: Node[]; props?: Record<string, unknown> & { dyn?: { button_action?: ButtonAction } } };
type Handler = (node: Node, root: MiniNode) => void;
function studio(components: Node[]) {
  const { html, script } = dynInspectorGroups().find(entry => entry.key === "button_action")!;
  const document = miniDocument(`<body><main><div data-dyn-group="button_action" data-lg-quote-id="17">${html()}</div></main></body>`);
  const root = document.querySelector("[data-dyn-group]")!;
  const field = (name: string) => root.querySelector(`[data-l4="${name}"]`)!;
  const register = vi.fn<(_key: string, handlers: { populate: Handler; collect: Handler }) => void>();
  const screens = [{ id: "paywall", name: "Paywall", headline: "", popup: false },
    { id: "checkout", name: "Checkout sheet", headline: "", popup: true }];
  const fetch = vi.fn(async (url: string) => Response.json(url.includes("checkout-sources")
    ? { auctions: [], offers: [{ price_lists: [{ key: "promo", name: "Promo 75%", kind: "extra" }] }] } : { screens }));
  function walkTree(list: Node[], depth: number, visit: (node: Node, depth: number) => void) {
    for (const node of list) {
      visit(node, depth);
      if (node.children) walkTree(node.children, depth + 1, visit);
    }
  }
  new Script(script).runInNewContext({ document, window: { __LG_STUDIO_DYN__: { group: register }, location: { search: "" } },
    state: { public_id: "paywall", content: { components } }, walkTree, typeLabel: (type: string) => type === "TextBlock" ? "Text" : type,
    fetch, URL, URLSearchParams, Event });
  const handlers = register.mock.calls[0]![1];
  const copy = field("copy-text");
  Object.assign(copy, { dispatchEvent: (event: Event) => copy.fire(event.type) });
  const options = (name: string) => field(name).querySelectorAll("option").map(o => [o.value, o.textContent]);
  return {
    root, field, options, then: root.querySelector("[data-l4-then]")!,
    populate: (node: Node) => handlers.populate(node, root),
    collect: (node: Node) => handlers.collect(node, root),
    choose(action: string) { field("action").value = action; field("action").fire("change"); },
  };
}

describe("studio pickers for G6 and G7", () => {
  it("lists this screen's other parts by name for Scroll to a part and saves the picked one", () => {
    const self: Node = { type: "ContinueButton", question_id: "header_cta", props: { label: "Get my plan" } };
    const plans: Node = { type: "TextBlock", question_id: "plans", props: { text: "<b>Choose</b> your plan" } };
    const ui = studio([self, { type: "Columns", question_id: "cols", children: [plans] }]);
    expect(ui.options("action")).toContainEqual(["scroll", "Scroll to a part on this screen"]);
    expect(ui.root.querySelector('label[for="l4-part"]')!.textContent).toBe("Part");
    ui.populate(self);
    ui.choose("scroll");
    expect(ui.root.querySelector('[data-l4-fields="scroll"]')!.hidden).toBe(false);
    expect(ui.then.hidden).toBe(true);
    expect(ui.options("part")).toEqual([["", "Choose a part"], ["cols", "Columns"], ["plans", "Text - Choose your plan"]]);
    ui.field("part").value = "plans";
    ui.collect(self);
    expect(self.props!.dyn!.button_action).toEqual({ do: "scroll", part: "plans" });
    ui.populate(self);
    expect(ui.field("part").value).toBe("plans");
  });

  it("offers Then open a pop-up for a price list, lists only pop-ups, and hides Then go to while one is picked", async () => {
    const reward: Node = { type: "ContinueButton", question_id: "reward", props: {} };
    const ui = studio([reward]);
    ui.populate(reward);
    ui.choose("price_list");
    expect(ui.root.querySelector('label[for="l4-then-popup"]')!.textContent).toBe("Then open a pop-up");
    await vi.waitFor(() => expect(ui.options("then-popup")).toEqual([["", "None"], ["checkout", "Checkout sheet"]]));
    await vi.waitFor(() => expect(ui.options("price-list")).toEqual([["", "Choose a price list"], ["promo", "Promo 75%"]]));
    expect(ui.then.hidden).toBe(false);
    ui.field("price-list").value = "promo";
    ui.field("then-popup").value = "checkout";
    ui.field("then-popup").fire("change");
    expect(ui.then.hidden).toBe(true);
    ui.collect(reward);
    expect(reward.props!.dyn!.button_action).toEqual({ do: "price_list", list: "promo", close_popup: true, then_popup: "checkout" });
    ui.populate(reward);
    expect(ui.field("then-popup").value).toBe("checkout");
    expect(ui.then.hidden).toBe(true);
    ui.choose("popup_close");
    ui.collect(reward);
    expect(reward.props!.dyn!.button_action).toEqual({ do: "popup_close" });
  });
});
