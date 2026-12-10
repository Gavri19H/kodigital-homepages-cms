// W2-D: on a dyn funnel the phone/browser Back gesture left the funnel, because no
// history entry was added per screen. The source funnel goes back one screen.
// The BUILT l12 Flow pack and the always-served f-history pack run against a browser-like
// session history, with the real walk Flow screens (production /lg/walk) and its
// "Opened with Back" rule, so the l12 Back rule answers every Back as it does live.
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import * as foundation from "../src/public/leadgen/dynamic/f";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

// Real stored shape: the first five walk screens and their Flow > Screens rows.
const walkIds = ["lgs_01M99E1RJ2A2A406MGG7TPTZ4Z", "lgs_01M99G5BJQ85MD96Q6WPT1GMA8", "lgs_01M99F9JZPB2GCSWBMBN2JVPCD",
  "lgs_01M99E5Y84CB1G8T114X6MBKRE", "lgs_01M99DNSEEDA13P9X3YTBNG9EN"];
const walkScreens = [
  { section: walkIds[0], report_name: "motivation", header: "hide" },
  { section: walkIds[1], report_name: "motivation_intro", header: "hide" },
  { section: walkIds[2], report_name: "goals_intro", header: "hide" },
  { section: walkIds[3], report_name: "age" },
  { section: walkIds[4], report_name: "activity" },
];
const walkConfig = {
  quote_id: "lgq_walk", funnel_variant_id: "lgn_1", section_order_hash: "h", content_version: 1,
  sections: walkIds.map((id, i) => ({
    section_public_id: id,
    // The live walk config carries this rule (a headline shown when the screen was opened with Back).
    components: i === 3 ? [{ type: "QuestionHeadline", question_id: "q_bound_headline", props: {},
      conditional: { match: "any", conditions: [{ when: "dyn:l12:opened_with_back", op: "eq", value: "yes" }] } }] : [],
  })),
  dyn: { quote: { flow: { v: 1, screens: walkScreens } } },
};

type Hook = (...args: unknown[]) => unknown;
type Hooks = Partial<Record<"boot" | "back" | "screenEnter" | "screenLeave" | "beforeNext" | "ruleValue", Hook>>;

// Window listeners in DOM order: capture listeners at the target run first.
class WindowEvents {
  private list: Array<{ type: string; fn: (event: Event) => void; capture: boolean }> = [];
  addEventListener(type: string, fn: (event: Event) => void, options?: boolean | { capture?: boolean }) {
    this.list.push({ type, fn, capture: options === true || (typeof options === "object" && options?.capture === true) });
  }
  dispatchEvent(event: Event): boolean {
    let stopped = false;
    const stop = event.stopImmediatePropagation.bind(event);
    Object.defineProperty(event, "stopImmediatePropagation", { value: () => { stopped = true; stop(); } });
    const matching = this.list.filter(entry => entry.type === event.type);
    for (const entry of [...matching.filter(e => e.capture), ...matching.filter(e => !e.capture)]) {
      if (stopped) break;
      entry.fn(event);
    }
    return true;
  }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 5));

function visit(config: unknown, { preview = false } = {}) {
  const document = miniDocument(`<html><head></head><body><div data-lg-root${preview ? ' data-lg-preview="1"' : ""}>` +
    `<div data-lg-popup></div></div><script id="lg-config"></script></body></html>`);
  document.getElementById("lg-config")!.textContent = JSON.stringify(config);
  // The tab's session history: the page before the funnel, then the funnel page.
  const entries: Array<{ state: unknown }> = [{ state: "before" }, { state: null }];
  let at = 1;
  const events = new WindowEvents();
  const pending: Array<() => void> = [];
  const browserBack = () => {
    at--;
    events.dispatchEvent(new Event("popstate"));
  };
  const history = {
    get state() { return entries[at]!.state; },
    pushState(state: unknown) { entries.splice(at + 1, entries.length, { state }); at++; },
    replaceState(state: unknown) { entries[at] = { state }; },
    // A browser's history.back() fires its popstate in a later task.
    back() { pending.push(browserBack); },
  };
  const lanes: Array<[string, Hooks]> = [];
  const c = (name: keyof Hooks, ...args: unknown[]) => {
    let first: unknown;
    for (const [, hooks] of lanes) {
      const value = hooks[name]?.(...args);
      if (value !== undefined && first === undefined) first = value;
    }
    return first;
  };
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); },
      removeItem: (k: string) => { m.delete(k); }, get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null };
  };
  const location = { href: "https://thecontentandcareer.com/lg/walk", search: "", origin: "https://thecontentandcareer.com" };
  const window = {
    localStorage: memory(), sessionStorage: memory(), location, history,
    __LG_DYN__: { register: (lane: string, hooks: Hooks) => { lanes.push([lane, hooks]); }, loadPack: async () => undefined, c },
    addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
    crypto: { randomUUID: () => "test-visitor" },
  };
  // The served order: the Flow pack, then the always-served history pack.
  for (const pack of ["l12", "f-history"]) runInNewContext(LG_DYN_PACKS[pack]!.js, {
    ...window, window, document, Date, URL, URLSearchParams, CustomEvent, Event, console,
    setTimeout, queueMicrotask, CSS: { escape: (v: string) => v },
  });

  // The engine as the visitor page runs it: its back stack, the in-page Back
  // (hooks first, then the previous screen), goTo and Continue.
  const stack: number[] = [];
  let current = 0;
  let popup = false;
  const show = (i: number) => { const left = current; current = i; c("screenLeave", left, {}); c("screenEnter", i, {}, {}); };
  const engine = {
    config, answers: () => ({}), sectionEl: () => null, current: () => current,
    goTo(i: number) { if (i === current) return; stack.push(current); show(i); },
    next() { stack.push(current); show(current + 1); },
    back() {
      if (c("back")) return;
      const previous = stack.pop();
      if (previous !== undefined) show(previous);
    },
  };
  // An open pop-up closes on Back instead of a move (l7 popup.ts back()).
  lanes.push(["popup", { back: () => {
    if (!popup) return;
    popup = false;
    document.querySelector("[data-lg-popup]")!.removeAttribute("data-lg-dyn-popup-open");
    return true;
  } }]);
  const openPopup = () => { popup = true; document.querySelector("[data-lg-popup]")!.setAttribute("data-lg-dyn-popup-open", ""); };
  c("boot", engine);
  // The engine's own listener (engine.ts): browser Back runs the Back hooks.
  events.addEventListener("popstate", () => { c("back"); });
  const flush = () => { while (pending.length) pending.shift()!(); };
  return { engine, entries, browserBack, flush, openPopup, position: () => at, popupOpen: () => popup,
    lanes: () => lanes.map(([lane]) => lane) };
}

describe("W2-D browser Back on a dyn funnel goes back one screen", () => {
  it("serves the history pack to every dyn funnel", () => {
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation]);
    expect(packsFor(walkConfig as never).first).toContain("f-history");
    __resetDynamicRegistryForTests();
  });

  it("adds one history entry per screen move and browser Back returns one screen at a time", async () => {
    const page = visit(walkConfig);
    await settle();
    page.engine.next();
    page.engine.next();
    expect(page.engine.current()).toBe(2);
    // Two moves, two entries above the funnel page.
    expect(page.entries.length).toBe(4);
    expect(page.position()).toBe(3);

    page.browserBack();
    await settle();
    page.flush();
    expect(page.engine.current()).toBe(1);
    expect(page.position()).toBe(2);
    expect(page.entries.length).toBe(4);

    page.browserBack();
    await settle();
    page.flush();
    expect(page.engine.current()).toBe(0);
    // On the first screen the entry on view is the funnel page itself: the next Back leaves.
    expect(page.position()).toBe(1);

    // Forward again after Back: the forward entries are replaced, never stacked.
    page.engine.next();
    expect(page.entries.length).toBe(3);
    expect(page.position()).toBe(2);
  });

  it("closes an open pop-up first and keeps the screen's entry", async () => {
    const page = visit(walkConfig);
    await settle();
    page.engine.next();
    page.engine.next();
    page.openPopup();
    page.browserBack();
    await settle();
    page.flush();
    expect(page.popupOpen()).toBe(false);
    expect(page.engine.current()).toBe(2);
    // The entry is back, so the next Back still goes to the previous screen.
    expect(page.position()).toBe(3);
    page.browserBack();
    await settle();
    page.flush();
    expect(page.engine.current()).toBe(1);
    expect(page.position()).toBe(2);
  });

  it("takes the entry off when the in-page Back button moves, so browser Back stays in step", async () => {
    const page = visit(walkConfig);
    await settle();
    page.engine.next();
    page.engine.next();
    page.engine.back();
    await settle();
    page.flush();
    expect(page.engine.current()).toBe(1);
    expect(page.position()).toBe(2);
    page.browserBack();
    await settle();
    page.flush();
    expect(page.engine.current()).toBe(0);
    expect(page.position()).toBe(1);
  });

  it("adds no entries in the Studio preview", async () => {
    const page = visit(walkConfig, { preview: true });
    await settle();
    page.engine.next();
    page.engine.next();
    expect(page.entries.length).toBe(2);
  });
});
