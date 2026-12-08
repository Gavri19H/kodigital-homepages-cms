// G9 with an exit pop-up: a quote whose pop-up opens when the visitor presses
// Back, and whose paywall is a "Stay on this screen" screen. Runs the shipped
// dynamic engine registry and the BUILT l7, l7-triggers, l12 and l12-nav packs
// on screens drawn by the visitor page's renderer, with a browser-like history:
// pushState drops forward entries, history.back() moves later (a queued task)
// and a move below the first entry leaves the funnel.
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { flowArea, type L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import type { PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import type { LgSectionConfig } from "../src/public/leadgen/runtime/state";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";

const ids = ["lgs_goal", "lgs_paywall", "lgs_exit"];
const exitRule: PopupRule = { id: "exit", popup: "lgs_exit", trigger: { kind: "back_press" }, where: [], once: "screen_visit" };
const parts = [
  { type: "HeaderBar", question_id: "hb", props: { back: true, backLabel: "Back" } },
  { type: "QuestionHeadline", question_id: "h", props: { text: "Your plan" } },
];

async function visit(flowSettings: L12Settings, current: number) {
  const sections: LgSectionConfig[] = ids.map((id, i) => ({
    section_public_id: id, section_index: i, headline: id, continue_mode: "button",
    section_mapping_version: 1, address_validation_enabled: false, answer_mapping_version: "1", components: parts as never,
    ...(i === 2 ? { display_mode: "popup" } : {}),
  }));
  const config = {
    quote_id: "lgq_walk", funnel_variant_id: "lgn_1", section_order_hash: "h", content_version: 1, sections,
    dyn: { quote: { popups: { rules: [exitRule] }, flow: flowArea.project(flowSettings) } },
  };
  const markup = ids.map((id, i) => `<section data-lg-section data-lg-section-id="${id}" data-lg-index="${i}"` +
    `${i === current ? "" : " hidden"}>${renderSectionComponents(parts as never, defaultFunnelDesign)}</section>`).join("");
  const document = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">${markup}</main>` +
    `<script id="lg-config"></script></body></html>`), {
    createComment: () => new MiniNode("#comment", 8), referrer: "", cookie: "", visibilityState: "visible",
  });
  document.getElementById("lg-config")!.textContent = JSON.stringify(config);
  document.readyState = "loading";
  document.createElement = tag => {
    const el = new MiniNode(tag);
    return Object.assign(el, { remove: () => el.parentNode?.removeChild(el) });
  };
  document.addEventListener = document.root.addEventListener.bind(document.root);
  Object.assign(document, { removeEventListener: document.root.removeEventListener.bind(document.root) });
  const root = document.getElementById("lg-funnel-root")!;
  Object.assign(root, { replaceChild(child: MiniNode, old: MiniNode) {
    child.parentNode?.removeChild(child);
    const at = root.childNodes.indexOf(old);
    root.childNodes.splice(at, 1, child);
    child.parentNode = root;
    old.parentNode = null;
  } });
  const elements = root.querySelectorAll("[data-lg-section]");
  // element.dataset, read by the dynamic registry when it looks for dynamic parts.
  for (const node of document.root.all()) {
    Object.defineProperty(node, "dataset", { get: () => Object.fromEntries([...node.attrs].filter(([name]) => name.startsWith("data-"))
      .map(([name, value]) => [name.slice(5).replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase()), value])) });
  }

  // The tab's session history.
  const start = "https://quote.example/lg/walk?utm_source=fb";
  const entries: Array<{ state: unknown; href: string }> = [{ state: null, href: start }];
  let at = 0;
  let left = false;
  const events = new MiniNode("window");
  const location = { get href() { return entries[at]!.href; }, get search() { return new URL(entries[at]!.href).search; },
    get origin() { return new URL(entries[at]!.href).origin; } };
  const popstate = async () => {
    for (const listener of (events.listeners.get("popstate") ?? []).slice()) {
      listener({ type: "popstate", state: entries[at]!.state, target: events } as unknown as MiniEvent);
      await Promise.resolve();
    }
  };
  const traverse = async (delta: number) => {
    if (left) return;
    if (at + delta < 0) {
      left = true;
      return;
    }
    at += delta;
    await popstate();
  };
  const history = {
    get state() { return entries[at]!.state; },
    pushState(state: unknown, _t: string, href?: string) {
      entries.splice(at + 1, entries.length, { state, href: new URL(href || location.href, location.href).href });
      at++;
    },
    replaceState(state: unknown, _t: string, href?: string) {
      entries[at] = { state, href: new URL(href || location.href, location.href).href };
    },
    back: vi.fn(() => { setTimeout(() => { void traverse(-1); }, 0); }),
  };
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); },
      removeItem: (k: string) => { m.delete(k); }, get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null };
  };
  const context = createContext({
    document, Element: MiniNode, HTMLElement: MiniNode, CSS: { escape: String }, Date, URL, URLSearchParams, Event,
    CustomEvent: class extends Event { detail: unknown; constructor(type: string, init?: { detail?: unknown }) { super(type); this.detail = init?.detail; } },
    history, location, localStorage: memory(), sessionStorage: memory(), crypto: { randomUUID: () => "test-visitor" },
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    matchMedia: (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" }),
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: (event: Event & { detail?: unknown }) => { events.fire(event.type, { detail: event.detail } as Partial<MiniEvent>); return true; },
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, console: { warn: vi.fn() },
  });
  context.window = context;
  const runtime: LgDynRuntime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context);
  runtime.emit = vi.fn();
  const loaded: string[] = [];
  // The l12-nav script arrives after the engine has booted.
  runtime.loadPack = url => new Promise(resolve => setTimeout(() => {
    loaded.push(url);
    if (url === "/lg/runtime/dyn/" + LG_DYN_PACKS["l12-nav"]!.file) runInContext(LG_DYN_PACKS["l12-nav"]!.js, context);
    resolve();
  }, 0));
  let screen = current;
  const engine = {
    config, current: () => screen, sectionEl: (index: number) => elements[index], answers: () => ({}), next: vi.fn(),
    goTo: vi.fn((index: number) => { screen = index; }),
  } as unknown as LgDynEngineApi;
  // Deferred packs in page order, then the engine's boot and its Back listener.
  for (const name of ["l7", "l7-triggers", "l12"]) runInContext(LG_DYN_PACKS[name]!.js, context);
  runtime.c("boot", engine);
  events.addEventListener("popstate", () => runtime.c("back"));
  await vi.advanceTimersByTimeAsync(0);

  const visiblePopup = () => {
    const popup = root.querySelector("[data-lg-dyn-popup-open]")?.querySelector("[data-lg-section]");
    return popup && !popup.closest("[hidden]") ? popup.getAttribute("data-lg-section-id") : null;
  };
  const opened: Array<string | null> = [];
  const browserBack = async () => {
    await traverse(-1);
    for (let i = 0; i < 4; i++) await vi.advanceTimersByTimeAsync(0);
    opened.push(visiblePopup());
  };
  const snapshot = () => ({ at, left, screen, entries: entries.map(entry => ({ ...entry })), opened: [...opened] });
  return { browserBack, visiblePopup, snapshot, loaded, engine, history, document };
}

const stayFlow: L12Settings = { v: 1, screens: [{ section: "lgs_paywall", stay: true, address: "payment" }] };

describe("Stay on this screen with an exit pop-up on Back (shipped packs)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("opens the exit pop-up once, never leaves the Stay screen and keeps the history from growing", async () => {
    const page = await visit(stayFlow, 1);
    expect(page.loaded).toHaveLength(1);
    expect(page.document.documentElement.hasAttribute("data-l12-stay")).toBe(true);
    const before = page.snapshot().entries.length;
    // 1: the exit pop-up opens. 2: Back closes it. 3-6: the pop-up has had its turn on this visit.
    for (let press = 0; press < 6; press++) {
      await page.browserBack();
      const now = page.snapshot();
      expect(now.left, `press ${press + 1}`).toBe(false);
      expect(now.screen, `press ${press + 1}`).toBe(1);
      expect(now.entries.length, `press ${press + 1}`).toBeLessThanOrEqual(before);
      expect(now.entries[now.at]!.href, `press ${press + 1}`).toBe("https://quote.example/lg/walk?utm_source=fb&screen=payment");
    }
    expect(page.snapshot().opened).toEqual(["lgs_exit", null, null, null, null, null]);
    expect(page.engine.goTo).not.toHaveBeenCalled();
  });

  it("leaves the exit pop-up's Back behaviour off the Stay screen exactly as without the setting", async () => {
    const run = async (flow: L12Settings) => {
      const page = await visit(flow, 0);
      for (let press = 0; press < 3; press++) await page.browserBack();
      return { ...page.snapshot(), backs: page.history.back.mock.calls.length };
    };
    const withStay = await run(stayFlow);
    const without = await run({ v: 1, screens: [{ section: "lgs_paywall", report_name: "paywall" }] });
    expect(withStay).toEqual(without);
    // The guard lets the visitor leave once the pop-up has had its turn.
    expect(without.opened[0]).toBe("lgs_exit");
    expect(without.left).toBe(true);
  });
});
