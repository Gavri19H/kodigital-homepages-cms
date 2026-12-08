// T13 GAP-W2 (walkfit-build-plan.md section 6): "A fresh 10-minute countdown that starts
// when the returning visitor claims the reward" (walkfit/after-email-2/catalogue.md, returning
// visitor: GET YOUR REWARD, then "Your promo code is applied!" with a "09 : 55" countdown).
// A timer whose start is "When a button applies a price list" starts, from its full length,
// on every tap of an "Apply a price list" button. Built packs, real button markup.
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import { variablesArea } from "../src/public/leadgen/dynamic/l1/area";
import { PRICE_LIST_START } from "../src/public/leadgen/dynamic/l1/timer-start";
import type { ButtonAction } from "../src/public/leadgen/dynamic/l4/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { ACTION_APPLY_PRICE_LIST } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const quoteId = "lgq_walkfit";
const ended = { when: "dyn:l1:timer_t1_ended", op: "eq", value: true };
const running = { ...ended, value: false };

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l4]);
  vi.useFakeTimers({ now: 1_000_000, toFake: ["Date", "setInterval", "clearInterval"] });
});
afterEach(() => {
  vi.useRealTimers();
  __resetDynamicRegistryForTests();
});

function memoryStorage() {
  const entries = new Map<string, string>();
  return {
    entries,
    get length() { return entries.size; },
    key: (index: number) => Array.from(entries.keys())[index] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  };
}

const button = (id: string, action: ButtonAction): LeadgenComponentNode =>
  ({ type: "ContinueButton", question_id: id, props: { label: "GET YOUR REWARD", dyn: { button_action: action } } });

async function openPaywall(store = memoryStorage(), timers = [{ id: "t1", start: PRICE_LIST_START, seconds: 600 }],
  action: ButtonAction = { do: "price_list", list: "exit_discount" }) {
  const nodes = [button("reward", action)];
  const reward = projectSectionComponents(nodes);
  const sections = [{
    section_public_id: "paywall",
    components: [
      { type: "TextBlock", question_id: "promo", props: {}, conditional: running },
      { type: "TextBlock", question_id: "expired", props: {}, conditional: ended },
      ...reward,
    ],
  }];
  const document = miniDocument(`<html><head></head><body><section>
    <p data-lg-node="promo" hidden>Your promo code is applied!</p><p data-lg-node="expired" hidden>Offer ended</p>
    ${renderSectionComponents(nodes, defaultFunnelDesign)}
  </section></body></html>`);
  for (const el of document.root.all()) Object.assign(el, { dataset: {} });
  const hosts = document.querySelectorAll("section");
  hosts[0]!.hidden = false;
  // In a browser the global object is the window: events emitted by the registry reach window listeners.
  const window = new EventTarget();
  Object.defineProperty(window, "localStorage", { get: () => store });
  const applied: string[] = [];
  const sandbox = createContext({
    window, document, Date, setInterval, clearInterval, CustomEvent, Element: MiniNode, HTMLElement: MiniNode,
    Node: { TEXT_NODE: 3 }, CSS: { escape: String }, console: { warn: vi.fn() },
    addEventListener: window.addEventListener.bind(window), dispatchEvent: window.dispatchEvent.bind(window),
    matchMedia: undefined,
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
  for (const name of variablesArea.packs) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  runInContext(LG_DYN_PACKS.l4!.js, sandbox);
  runtime.actions[ACTION_APPLY_PRICE_LIST] = (arg: { list: string }) => applied.push(arg.list);
  runtime.c("boot", { config: { sections, quote_id: quoteId, dyn: { quote: { variables: { timers } } } },
    current: () => 0, sectionEl: (i: number) => hosts[i] ?? null, answers: () => ({}), goTo: vi.fn(), next: vi.fn() });
  await Promise.resolve();
  return {
    store, applied,
    value: () => runtime.vars("timer:t1") as number,
    ended: () => runtime.c("ruleValue", "dyn:l1:timer_t1_ended") as boolean,
    tap: () => document.querySelector('[data-question-id="reward"]')!.click(),
    shown: (id: string) => !document.querySelector(`[data-lg-node="${id}"]`)!.hidden,
  };
}

describe("T13 W2: a timer that starts when a button applies a price list (built L1 + L4 packs)", () => {
  it("waits at its full length until the reward button is tapped, then counts down from 10:00", async () => {
    const page = await openPaywall();
    vi.advanceTimersByTime(30_000);
    expect(page.value()).toBe(600);
    expect(page.ended()).toBe(false);
    expect(page.store.length).toBe(0);
    page.tap();
    expect(page.applied).toEqual(["exit_discount"]);
    expect(JSON.parse(page.store.getItem(`lgd:t:${quoteId}:t1`)!).v).toBe(Date.now());
    vi.advanceTimersByTime(5_000);
    expect(page.value()).toBe(595);
  });

  it("starts again from its full length on every tap, even after it ended, and re-shows the parts its rule hides", async () => {
    const page = await openPaywall();
    page.tap();
    vi.advanceTimersByTime(600_000);
    expect(page.value()).toBe(0);
    expect(page.ended()).toBe(true);
    expect([page.shown("promo"), page.shown("expired")]).toEqual([false, true]);
    page.tap();
    expect(page.value()).toBe(600);
    expect(page.ended()).toBe(false);
    expect([page.shown("promo"), page.shown("expired")]).toEqual([true, false]);
    vi.advanceTimersByTime(1_000);
    expect(page.value()).toBe(599);
  });

  it("keeps the started countdown across a reload of the page", async () => {
    const store = memoryStorage();
    (await openPaywall(store)).tap();
    vi.advanceTimersByTime(120_000);
    const reloaded = await openPaywall(store);
    expect(reloaded.value()).toBe(480);
  });

  it("leaves screen-started timers and other button actions alone", async () => {
    const screenTimer = [{ id: "t1", start: "paywall_later", seconds: 600 }];
    const page = await openPaywall(memoryStorage(), screenTimer);
    page.tap();
    expect(page.store.length).toBe(0);
    expect(page.value()).toBe(600);
    const other = await openPaywall(memoryStorage(), undefined, { do: "popup_close" });
    other.tap();
    expect(other.store.length).toBe(0);
    expect(other.value()).toBe(600);
  });
});
