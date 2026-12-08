// Gap fix W2 item 2: a button can apply a price list (or another action that keeps the
// visitor on the page) AND then go to a picked screen (live exit pop-up "Claim" applies
// the exit price and returns to the paywall, scout controller.ts:1870-1883).
import { createContext, runInContext } from "node:vm";
import { setImmediate as tick } from "node:timers/promises";
import { Script } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import { group } from "../src/public/leadgen/dynamic/l4/button-action";
import type { ButtonAction } from "../src/public/leadgen/dynamic/l4/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { ACTION_APPLY_PRICE_LIST, ACTION_CLOSE_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l4]);
});
afterEach(__resetDynamicRegistryForTests);

it("accepts a picked Then go to after an action that keeps the visitor on the page and projects it", () => {
  for (const action of [
    { do: "price_list", list: "exit", close_popup: true, then_screen: "paywall" },
    { do: "popup_close", then_screen: "paywall" },
    { do: "copy", copy: { text: "WALK" }, then_screen: "paywall" },
    { do: "link", links: { other: "/app" }, new_tab: true, then_screen: "paywall" },
  ]) {
    expect(group.validate(action, {}), JSON.stringify(action)).toEqual([]);
    expect(group.project!(action, {})).toMatchObject({ then_screen: "paywall" });
  }
});

it("refuses Then go to on navigating actions, a link that replaces the page and a typed id", () => {
  const paths = (action: Record<string, unknown>) => group.validate(action, {}).map(issue => issue.path);
  expect(paths({ do: "go_to", screen: "a", then_screen: "b" })).toEqual(["then_screen"]);
  expect(paths({ do: "skip", then_screen: "b" })).toEqual(["then_screen"]);
  expect(paths({ do: "popup_open", popup: "p", then_screen: "b" })).toEqual(["then_screen"]);
  expect(paths({ do: "link", links: { other: "/app" }, then_screen: "b" })).toEqual(["then_screen"]);
  expect(paths({ do: "price_list", list: "exit", then_screen: "not an id" })).toEqual(["then_screen"]);
});

async function openQuote(action: ButtonAction) {
  const button: LeadgenComponentNode = {
    type: "ContinueButton", question_id: "claim", props: { label: "Claim", dyn: { button_action: action } },
  };
  const ids = ["paywall", "middle", "payment"];
  const nodes: LeadgenComponentNode[][] = [[], [], [button]];
  const sections = ids.map((id, i) => ({
    section_public_id: id, section_index: i, continue_mode: "button", components: projectSectionComponents(nodes[i]!),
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
    __LG_ENGINE__: undefined as { getState(): { section_index: number; back_stack: number[] } } | undefined,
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
  const timers: (() => void)[] = [];
  const fetch = vi.fn(async () => Response.json({ unfilled: true }));
  const sandbox = createContext({
    window, document, fetch, Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode,
    CSS: { escape: String }, Event, CustomEvent, URLSearchParams, location: new URL("https://example.test/quote"),
    navigator: { userAgent: "test", platform: "test", maxTouchPoints: 0 },
    addEventListener: vi.fn(), dispatchEvent: vi.fn(), clearTimeout: vi.fn(),
    setTimeout: (fn: (...args: unknown[]) => void, _ms?: number, ...args: unknown[]) => { timers.push(() => fn(...args)); return timers.length; },
  });
  runInContext(LG_DYN_ENGINE_JS, sandbox);
  runInContext(LG_DYN_PACKS.l4!.js, sandbox);
  const calls: string[] = [];
  window.__LG_DYN__!.actions[ACTION_APPLY_PRICE_LIST] = arg => calls.push("list:" + (arg as { list: string }).list);
  window.__LG_DYN__!.actions[ACTION_CLOSE_POPUP] = () => calls.push("close");
  document.root.fire("DOMContentLoaded");
  await new Promise<void>(resolve => setImmediate(resolve));
  const state = () => window.__LG_ENGINE__!.getState();
  // Reach the payment screen the way a visitor does.
  for (let i = 0; i < 2; i++) document.querySelector(`[data-lg-index="${i}"] [data-lg-continue]`)!.click();
  expect(state().section_index).toBe(2);
  const tap = () => document.querySelector('[data-question-id="claim"]')!.click();
  const flush = () => timers.splice(0).forEach(run => run());
  return { tap, state, calls, flush, window };
}

it("applies the price list, closes the pop-up and then goes to the picked screen", async () => {
  const quote = await openQuote({ do: "price_list", list: "exit", then_screen: "paywall" });
  quote.tap();
  expect(quote.calls).toEqual(["list:exit", "close"]);
  expect(quote.state()).toMatchObject({ section_index: 0 });
});

it("closes the pop-up and then goes to the picked screen", async () => {
  const quote = await openQuote({ do: "popup_close", then_screen: "middle" });
  quote.tap();
  expect(quote.calls).toEqual(["close"]);
  expect(quote.state()).toMatchObject({ section_index: 1 });
});

it("opens a link in a new tab and then goes to the picked screen", async () => {
  const quote = await openQuote({ do: "link", links: { other: "/app" }, new_tab: true, then_screen: "paywall" });
  quote.tap();
  quote.flush();
  expect(quote.window.open).toHaveBeenCalledWith("/app", "_blank", "noopener");
  expect(quote.state()).toMatchObject({ section_index: 0 });
});

it("stays put when the picked screen is the one the visitor is on, and a plain action still stays", async () => {
  const here = await openQuote({ do: "price_list", list: "exit", then_screen: "payment" });
  here.tap();
  expect(here.calls).toEqual(["list:exit", "close"]);
  expect(here.state().section_index).toBe(2);
  const plain = await openQuote({ do: "price_list", list: "exit" });
  plain.tap();
  expect(plain.state().section_index).toBe(2);
});

// Studio: the "Then go to" picker lists the quote's screens and saves the picked one.
type Button = { props?: { dyn?: { button_action?: ButtonAction } } };
type Handler = (node: Button, root: MiniNode) => void;
function studio() {
  const { html, script } = dynInspectorGroups().find(entry => entry.key === "button_action")!;
  const document = miniDocument(`<body><main><div data-dyn-group="button_action" data-lg-quote-id="17">${html()}</div></main></body>`);
  const root = document.querySelector("[data-dyn-group]")!;
  const field = (name: string) => root.querySelector(`[data-l4="${name}"]`)!;
  const register = vi.fn<(_key: string, handlers: { populate: Handler; collect: Handler }) => void>();
  const screens = [{ id: "paywall", name: "Paywall", headline: "", popup: false },
    { id: "exit", name: "Exit offer", headline: "", popup: true }];
  const fetch = vi.fn(async (url: string) => Response.json(url.includes("checkout-sources")
    ? { auctions: [], offers: [{ price_lists: [{ key: "exit", name: "Exit discount", kind: "extra" }] }] } : { screens }));
  new Script(script).runInNewContext({ document, window: { __LG_STUDIO_DYN__: { group: register }, location: { search: "" } },
    state: { public_id: "exit", content: { components: [] } }, walkTree: () => {}, fetch, URL, URLSearchParams, Event });
  const handlers = register.mock.calls[0]![1];
  const copy = field("copy-text");
  Object.assign(copy, { dispatchEvent: (event: Event) => copy.fire(event.type) });
  return {
    root, field, fetch, then: root.querySelector("[data-l4-then]")!,
    populate: (node: Button) => handlers.populate(node, root),
    collect: (node: Button) => handlers.collect(node, root),
    choose(action: string) { field("action").value = action; field("action").fire("change"); },
  };
}

it("offers a picked Then go to for a price list and saves it", async () => {
  const ui = studio();
  const label = ui.root.querySelector('label[for="l4-then-screen"]')!;
  expect(label.textContent).toBe("Then go to");
  const button: Button = {};
  ui.populate(button);
  expect(ui.then.hidden).toBe(true);
  ui.choose("price_list");
  expect(ui.then.hidden).toBe(false);
  await vi.waitFor(() => expect(ui.field("then-screen").querySelectorAll("option").map(o => [o.value, o.textContent]))
    .toEqual([["", "None"], ["paywall", "Paywall"]]));
  await vi.waitFor(() => expect(ui.field("price-list").querySelectorAll("option").length).toBe(2));
  ui.field("price-list").value = "exit";
  ui.field("then-screen").value = "paywall";
  ui.collect(button);
  expect(button.props!.dyn!.button_action).toEqual({ do: "price_list", list: "exit", close_popup: true, then_screen: "paywall" });

  ui.populate(button);
  expect(ui.field("then-screen").value).toBe("paywall");
  ui.choose("go_to");
  expect(ui.then.hidden).toBe(true);
  ui.collect(button);
  expect(button.props!.dyn!.button_action).not.toHaveProperty("then_screen");
});

it("offers Then go to after a link only when it opens in a new tab", async () => {
  const ui = studio();
  ui.populate({});
  ui.choose("link");
  expect(ui.then.hidden).toBe(true);
  ui.field("link-new-tab").checked = true;
  ui.field("link-new-tab").fire("change");
  expect(ui.then.hidden).toBe(false);
  await vi.waitFor(() => expect(ui.field("then-screen").querySelectorAll("option").length).toBe(2));
  await tick();
});
