import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LeadgenPublicConfig, PublicSectionConfig } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { scheduleParts, type SchedulePart } from "../src/public/leadgen/dynamic/l5/client/schedule";
import { motionThemeCssVars } from "../src/public/leadgen/dynamic/l5/theme-motion";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { EVENT_PART_ENTER } from "../src/public/leadgen/dynamic/shared/actions";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

type PartOptions = {
  motion?: {
    enter?: SchedulePart["enter"];
    start?: SchedulePart["start"];
    delay_s?: number;
    loop?: "pulse" | "shine" | "float";
  };
  count_up?: { seconds?: number };
  limit?: { reveal: "one_by_one"; max?: number; gap_s?: number };
};

function part(question_id: string, dyn?: PartOptions, type = "TextBlock") {
  return { question_id, type, props: {}, dyn };
}

type Part = ReturnType<typeof part> & { children?: Part[] };
type Screen = { components: Part[]; lgGrids?: Part[]; html?: string };

function markup(config: Part, contents = ""): string {
  return `<div data-component-type="${config.type}" data-question-id="${config.question_id}">${contents}</div>`;
}

type Entry = { target: MiniNode; isIntersecting: boolean; intersectionRatio: number };
class Observer {
  static instances: Observer[] = [];
  readonly targets = new Set<MiniNode>();

  constructor(readonly callback: (entries: Entry[], observer: Observer) => void, readonly options: { threshold?: number | number[] } = {}) {
    Observer.instances.push(this);
  }
  observe(target: MiniNode) { this.targets.add(target); }
  unobserve(target: MiniNode) { this.targets.delete(target); }
  disconnect() { this.targets.clear(); }
}

// Capture the browser's queued notification now so a test can deliver it after navigation.
function queueIntersection(target: MiniNode, ratio: number) {
  const observers = Observer.instances.filter(observer => observer.targets.has(target));
  return () => observers.forEach(observer => {
    observer.callback([{ target, isIntersecting: ratio > 0, intersectionRatio: ratio }], observer);
  });
}

function computedStyle(el: MiniNode) {
  return {
    ...el.style,
    display: el.style.display ?? (el.hidden ? "none" : "block"),
    getPropertyValue(key: string): string {
      if (!key.startsWith("--")) return el.style[key] ?? "";
      for (let owner: MiniNode | null = el; owner; owner = owner.parentNode) {
        const value = owner.style[key];
        if (value) return value;
      }
      return "";
    },
  };
}

function equip(el: MiniNode) {
  const events = new EventTarget();
  const entries: { time: number; state: string | null; bubbles: boolean; custom: boolean }[] = [];
  events.addEventListener(EVENT_PART_ENTER, event => entries.push({
    time: Date.now(), state: el.getAttribute("data-lg-motion"), bubbles: event.bubbles, custom: event instanceof CustomEvent,
  }));
  const attr = (key: PropertyKey) => "data-" + String(key).replace(/[A-Z]/g, char => "-" + char.toLowerCase());
  Object.defineProperty(el, "parentElement", { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null });
  Object.assign(el.style, {
    getPropertyValue: (key: string) => el.style[key] ?? "",
    setProperty: (key: string, value: string) => { el.style[key] = value; },
    removeProperty: (key: string) => { delete el.style[key]; },
  });
  return Object.assign(el, {
    entries,
    dataset: new Proxy({}, {
      get: (_, key) => el.getAttribute(attr(key)) ?? undefined,
      set: (_, key, value: string) => { el.setAttribute(attr(key), value); return true; },
      deleteProperty: (_, key) => { el.removeAttribute(attr(key)); return true; },
    }),
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent(event: Event) {
      Object.defineProperty(event, "target", { value: el, configurable: true });
      return events.dispatchEvent(event);
    },
  });
}

type Host = ReturnType<typeof equip>;

interface PageOptions {
  themeMotion?: Record<string, unknown>;
  tokens?: Record<string, string>;
  initial?: { bootAnchor: number; shown: number };
}

async function openPage(screens: Screen[], { themeMotion, tokens, initial }: PageOptions = {}) {
  const sections = screens.map((screen, i) => ({
    section_public_id: `screen-${i}`, section_index: i, components: screen.components, lgGrids: screen.lgGrids,
  }));
  const document = miniDocument("<html><body>" + screens.map((screen, i) => {
    const contents = screen.html ?? [...screen.components, ...(screen.lgGrids ?? [])].map(p => markup(p)).join("");
    return `<section data-lg-section data-lg-section-id="screen-${i}" data-lg-index="${i}"${i ? " hidden" : ""}>${contents}</section>`;
  }).join("") + "</body></html>");
  document.root.all().forEach(equip);
  Object.assign(document.documentElement.style, motionThemeCssVars(themeMotion ?? {}), tokens);
  const sectionEls = document.querySelectorAll("section") as Host[];
  let current = initial?.bootAnchor ?? 0;
  const browser = Object.create(globalThis) as {
    __LG_DYN__: { c(name: "boot", engine: object): void; register(lane: string, hooks: object): void };
  };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", document);
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("getComputedStyle", computedStyle);
  vi.stubGlobal("IntersectionObserver", Observer);
  // Load the browser sources without importing the DOM lib into the worker test project.
  const { showPageSections } = await vi.importActual<{
    showPageSections(root: MiniNode, indices: number[]): void;
  }>("../src/public/leadgen/runtime/render");
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  const registration = vi.spyOn(browser.__LG_DYN__, "register");
  // Pack selection runs on the public component tree before the engine sets grids aside.
  ensureDynamicRegistered();
  const publicSections: Pick<PublicSectionConfig, "components">[] = screens.map(screen => ({
    components: [...screen.components, ...(screen.lgGrids ?? [])],
  }));
  const delivery = packsFor({ sections: publicSections } as LeadgenPublicConfig, themeMotion && { motion: themeMotion });
  if ([...delivery.first, ...delivery.later].includes("l5")) await vi.importActual("../src/public/leadgen/dynamic/l5/client/pack");
  function visit(i: number, visible = [i]) {
    current = i;
    showPageSections(document.root, visible);
    // The engine applies child visibility synchronously before queued screen work runs.
    return Promise.resolve();
  }
  browser.__LG_DYN__.c("boot", { config: { sections }, current: () => current, sectionEl: (i: number) => sectionEls[i] });
  if (initial) await visit(initial.shown); // showPageSections runs in the same hydration stack as boot.
  return {
    registration, sectionEls, visit,
    host: (id: string) => document.querySelector(`[data-question-id="${id}"]`)! as Host,
  };
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ now: 0 });
  Observer.instances = [];
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function at(time: number) {
  vi.advanceTimersByTime(time - Date.now());
}
const state = (el: MiniNode) => el.getAttribute("data-lg-motion");
const loop = (el: MiniNode) => el.getAttribute("data-lg-loop");
const times = (el: Host) => el.entries.map(entry => entry.time);

it("plays and replays the four-part schedule, dispatching one non-bubbling event at each entry and looping after completion", async () => {
  const specs: SchedulePart[] = [
    { id: "intro", enter: "theme", start: "show", delay: 0 },
    { id: "cta", enter: "pop", start: "delay", delay: 1 },
    { id: "guide", enter: "slide", start: "after_prev", delay: 0.15 },
    { id: "result", enter: "fade", start: "scroll", delay: 0.2 },
  ];
  const loops = ["shine", "pulse", undefined, "float"] as const;
  const components = specs.map((spec, i) => part(spec.id, { motion: {
    enter: spec.enter, start: spec.start, delay_s: spec.start === "show" ? undefined : spec.delay, loop: loops[i],
  } }));
  const enterMs = 600;
  const page = await openPage([{ components }, { components: [] }], { themeMotion: { speed: "calm", enter: "pop" } });
  expect(page.registration).toHaveBeenCalledExactlyOnceWith("l5", expect.any(Object));
  const hosts = specs.map(spec => page.host(spec.id));
  const rows = scheduleParts(specs, enterMs);
  for (const [i, host] of hosts.entries()) {
    expect(host.hasAttribute("data-lg-motion-armed")).toBe(true);
    // The centred layout may collapse scheduled parts. A scroll target still needs its box.
    expect(host.getAttribute("data-lg-motion-armed")).toBe(specs[i]!.start === "scroll" ? "scroll" : "");
    const enter = specs[i]!.enter;
    const from = {
      theme: "", fade: "none", slide: "translateX(24px)", pop: "scale(.92)", grow: "scale(.5)", none: "none",
      fade_down: "translateY(-16px)",
      fade_up: "translateY(16px)", // contract ENGINE-EXT L1-G4-5, L7b-20
    };
    expect(host.style["--lg-dyn-motion-from"] ?? "").toBe(from[enter]);
    expect(host.style["--lg-dyn-motion-from-opacity"] ?? "").toBe(enter === "theme" ? "" : "0");
  }
  expect(page.sectionEls[0]!.hasAttribute("data-lg-screen-in")).toBe(false);

  function play() {
    const shown = Date.now();
    function checkEntry(i: number, start: number, end: number) {
      const host = hosts[i]!;
      if (start > Date.now()) at(start - 1);
      expect(state(host)).toBe("pending");
      at(start);
      expect(state(host)).toBe("in");
      expect(host.entries.at(-1)).toEqual({ time: start, state: "in", bubbles: false, custom: true });
      at(end - 1);
      expect([state(host), loop(host)]).toEqual(["in", null]);
      at(end);
      expect([state(host), loop(host)]).toEqual(["done", loops[i] ?? null]);
    }
    for (const [i, row] of rows.entries()) {
      if (row.start === null || row.end === null) continue;
      checkEntry(i, shown + Math.round(row.start * 1000), shown + Math.round(row.end * 1000));
    }
    const scroll = hosts[3]!;
    const thresholds = Observer.instances.filter(observer => observer.targets.has(scroll)).flatMap(observer => observer.options.threshold ?? 0);
    expect(thresholds).toContain(0.3);
    queueIntersection(scroll, 0.29)();
    at(Date.now() + 1000);
    expect(state(scroll)).toBe("pending");
    const start = Date.now() + specs[3]!.delay * 1000;
    const intersect = queueIntersection(scroll, 0.3);
    intersect();
    intersect();
    checkEntry(3, start, start + enterMs);
    queueIntersection(scroll, 1)();
    at(Date.now() + 1000);
  }

  play();
  expect(hosts.map(host => host.entries.length)).toEqual([1, 1, 1, 1]);
  await page.visit(1);
  expect(hosts.map(host => [state(host), loop(host)])).toEqual(hosts.map(() => ["pending", null]));
  await page.visit(0);
  expect(page.sectionEls[1]!.hasAttribute("data-lg-screen-in")).toBe(false);
  expect(page.sectionEls[0]!.hasAttribute("data-lg-screen-in")).toBe(true);
  play();
  expect(hosts.map(host => host.entries.length)).toEqual([2, 2, 2, 2]);
});

it("uses the root theme for a nested Follow theme part when its parent has a different entry", async () => {
  const panel = part("panel", { motion: { enter: "none" } }, "CardPanel");
  const label = part("label", { motion: { start: "delay", delay_s: 0.1 } });
  const theme = motionThemeCssVars({ enter: "slide" });
  const page = await openPage([{ components: [panel, label], html: markup(panel, markup(label)) }], { themeMotion: { enter: "slide" } });
  const keys = ["--lg-dyn-motion-from", "--lg-dyn-motion-from-opacity"];
  const child = page.host("label");
  const samples: string[][] = [];
  child.addEventListener(EVENT_PART_ENTER, () => samples.push(keys.map(key => computedStyle(child).getPropertyValue(key))));
  expect(keys.map(key => computedStyle(page.host("panel")).getPropertyValue(key))).toEqual(["none", "1"]);
  at(100);
  expect(samples).toEqual([keys.map(key => theme[key])]);
});

it("finishes a late entry's full CSS duration before dispatching its zero-gap follower's event", async () => {
  const page = await openPage([{ components: [] }, { components: [
    part("delayed", { motion: { start: "delay", delay_s: 0.1, loop: "pulse" } }),
    part("follower", { motion: { start: "after_prev" } }),
  ] }]);
  const delayed = page.host("delayed"), follower = page.host("follower");
  const predecessorAtEntry: (string | null)[] = [];
  follower.addEventListener(EVENT_PART_ENTER, () => predecessorAtEntry.push(state(delayed)));

  // Simulate a busy main thread. All timers due before 300 ms run at 300 ms.
  const setTimer = globalThis.setTimeout;
  vi.stubGlobal("setTimeout", (callback: () => void, delay = 0) =>
    setTimer(callback, Math.max(delay, 300 - Date.now())));
  await page.visit(1);
  at(299);
  expect(state(delayed)).toBe("pending");
  at(300);
  expect(times(delayed)).toEqual([300]);
  at(699);
  expect([state(delayed), loop(delayed), state(follower)]).toEqual(["in", null, "pending"]);
  at(700);
  expect([state(delayed), loop(delayed), times(follower)]).toEqual(["done", "pulse", [700]]);
  expect(predecessorAtEntry).toEqual(["done"]);
});

it("chains a scrolling count-up to a capped one-by-one reveal and then to its first child", async () => {
  const count = part("count", { motion: { start: "scroll", delay_s: 0.25 }, count_up: { seconds: 2 } });
  const list = part("list", { motion: { start: "after_prev", delay_s: 0.1 }, limit: { reveal: "one_by_one", max: 2, gap_s: 0.6 } }, "CardPanel");
  const children = [part("first", { motion: { start: "after_prev", delay_s: 0.15 } }), part("second"), part("third")];
  const page = await openPage([
    { components: [count, list, ...children], html: markup(count) + markup(list, children.map(p => markup(p)).join("")) },
    { components: [] },
  ]);
  const counter = page.host("count"), panel = page.host("list"), child = page.host("first");
  at(5000);
  expect([counter, panel, child].map(state)).toEqual(["pending", "pending", "pending"]);
  queueIntersection(counter, 1)();
  at(5250);
  expect(state(counter)).toBe("in");
  at(5650);
  expect(state(counter)).toBe("done");
  at(7349);
  expect(state(panel)).toBe("pending");
  at(7350);
  expect(state(panel)).toBe("in");
  at(7750);
  expect(state(panel)).toBe("done");
  // Two visible items finish 0.6 s apart, including the last item's 0.4 s entry.
  at(8499);
  expect(state(child)).toBe("pending");
  at(8500);
  expect([counter, panel, child].map(times)).toEqual([[5250], [7350], [8500]]);

  await page.visit(1);
  const entered = page.visit(0);
  page.host("second").hidden = true;
  page.host("third").style.display = "none";
  await entered;
  queueIntersection(counter, 1)();
  // Only the first item is visible this visit, so the reveal only takes its own entry time.
  at(11399);
  expect(state(child)).toBe("pending");
  at(11400);
  expect([counter, panel, child].map(times)).toEqual([[5250, 8750], [7350, 10850], [8500, 11400]]);
});

it("uses a plain predecessor at time zero and schedules grid containers after the flattened components", async () => {
  const delayed = part("later", { motion: { start: "delay", delay_s: 4 } });
  const plain = part("plain", undefined, "FreeTextQuestion");
  const follower = part("follower", { motion: { start: "after_prev", delay_s: 0.2 } });
  const counter = part("count", { count_up: {} });
  const grid = { ...part("grid", { motion: { start: "after_prev" } }, "QuestionGrid"), children: [plain] };
  const page = await openPage([{
    components: [delayed, plain, follower, counter], lgGrids: [grid],
    html: markup(delayed) + markup(grid, markup(plain)) + markup(follower) + markup(counter),
  }]);
  at(4000);
  expect([delayed, plain, follower, counter, grid].map(p => times(page.host(p.question_id)))).toEqual([[4000], [], [200], [], [1500]]);
  expect(state(page.host("plain"))).toBeNull();
  expect(state(page.host("count"))).toBeNull();
});

it("cancels pending work on leave even when an old intersection is delivered during the next visit", async () => {
  const components = [
    part("timed", { motion: { start: "delay", delay_s: 0.2 } }),
    part("scroll", { motion: { start: "scroll", delay_s: 0.05 } }),
    part("follower", { motion: { start: "after_prev", delay_s: 0.1 } }),
  ];
  const page = await openPage([{ components }, { components: [] }]);
  const timed = page.host("timed"), scroll = page.host("scroll"), follower = page.host("follower");
  const stale = queueIntersection(scroll, 1);
  at(20);
  await page.visit(1);
  expect(Observer.instances.some(observer => observer.targets.has(scroll))).toBe(false);
  at(100);
  await page.visit(0);
  stale();
  at(220);
  expect([timed, scroll, follower].map(state)).toEqual(["pending", "pending", "pending"]);
  queueIntersection(scroll, 1)();
  at(1200);
  expect([timed, scroll, follower].map(times)).toEqual([[300], [270], [770]]);
});

it("without Promise.allSettled, waits for the other exit after one is cancelled", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const page = await openPage([
    { components: [part("first", { motion: { enter: "fade" } }), part("second")] },
    { components: [] },
  ], { tokens: { "--lg-look-play-out-type": "fade" } });
  const section = Object.assign(page.sectionEls[0]!, { inert: false });
  section.style.cssText = "color:red";
  let cancel!: () => void, complete!: () => void;
  const cancelled = new Promise<void>((_, reject) => { cancel = () => reject(new Error("cancelled")); });
  const finished = new Promise<void>(resolve => { complete = resolve; });
  Object.assign(page.host("first"), { animate: () => ({ finished: cancelled, cancel }) });
  Object.assign(page.host("second"), { animate: () => ({ finished, cancel() {} }) });

  const allSettledDescriptor = Object.getOwnPropertyDescriptor(Promise, "allSettled");
  try {
    Reflect.deleteProperty(Promise, "allSettled");
    await page.visit(1);
  } finally {
    if (allSettledDescriptor) {
      Object.defineProperty(Promise, "allSettled", allSettledDescriptor);
    } else {
      Reflect.deleteProperty(Promise, "allSettled");
    }
  }
  cancel();
  await vi.advanceTimersByTimeAsync(0);
  expect(section.inert).toBe(true);
  expect(section.style.cssText).toContain("position:fixed");
  complete();
  await vi.advanceTimersByTimeAsync(0);
  expect(section.inert).toBe(false);
  expect(section.style.cssText).toBe("color:red");
  expect(Object.getOwnPropertyDescriptor(Promise, "allSettled")).toStrictEqual(allSettledDescriptor);
});

it("releases the outgoing section when animate returns an animation without finished", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const page = await openPage([
    { components: [part("first", { motion: { enter: "fade" } })] },
    { components: [] },
  ], { tokens: { "--lg-look-play-out-type": "fade" } });
  const section = Object.assign(page.sectionEls[0]!, { inert: false });
  section.style.cssText = "color:red";
  const cancel = vi.fn();
  Object.assign(page.host("first"), { animate: () => ({ cancel }) });

  await page.visit(1);
  await vi.advanceTimersByTimeAsync(0);
  expect(cancel).toHaveBeenCalledOnce();
  expect(section.inert).toBe(false);
  expect(section.style.cssText).toBe("color:red");
});

it.each([0, 250])("skips the first screen effect and honors the later screen's %i ms theme duration", async screenMs => {
  const page = await openPage([
    { components: [part("plain")] }, { components: [part("also-on-first-page")] },
    { components: [part("pop", { motion: { enter: "pop" } })] },
  ], { tokens: { "--lg-dyn-motion-screen-ms": `${screenMs}ms` } });
  const [first, grouped, later] = page.sectionEls;
  expect(first!.hasAttribute("data-lg-screen-in")).toBe(false);
  await page.visit(0, [0, 1]);
  expect([first!, grouped!].map(el => [el.hidden, el.hasAttribute("data-lg-screen-in")])).toEqual([[false, false], [false, false]]);
  expect(state(page.host("pop"))).toBe("pending");
  await page.visit(2);
  expect(later!.hasAttribute("data-lg-screen-in")).toBe(true);
  at(screenMs + 49);
  expect(later!.hasAttribute("data-lg-screen-in")).toBe(true);
  at(screenMs + 50);
  expect(later!.hasAttribute("data-lg-screen-in")).toBe(false);
  await page.visit(0, [0, 1]);
  expect(first!.hasAttribute("data-lg-screen-in")).toBe(true);
  await page.visit(2);
  expect(first!.hasAttribute("data-lg-screen-in")).toBe(false);
});

it.each([2, 0])("skips the screen transition on initial hydration to section 2 from boot anchor %i and animates its revisit", async bootAnchor => {
  const page = await openPage([
    { components: [part("ssr", { motion: { enter: "fade" } })] }, { components: [] },
    { components: [part("restored", { motion: { enter: "pop" } })] },
  ], { initial: { bootAnchor, shown: 2 } });
  const visible = page.sectionEls[2]!;
  expect(page.sectionEls[0]!.hidden).toBe(true);
  expect([visible.hidden, visible.hasAttribute("data-lg-screen-in")]).toEqual([false, false]);
  at(0);
  expect(times(page.host("restored"))).toEqual([0]);
  at(500);
  await page.visit(1);
  await page.visit(2);
  expect(visible.hasAttribute("data-lg-screen-in")).toBe(true);
});

it("uses the reduced-motion theme duration and preserves authored delays and zero-length parts", async () => {
  const page = await openPage([{ components: [
    part("count", { count_up: { seconds: 0 } }),
    part("still", { motion: { enter: "none", start: "after_prev", delay_s: 0.25, loop: "pulse" } }),
    part("quick", { motion: { start: "after_prev", delay_s: 0.1 } }),
  ] }], { tokens: { "--lg-dyn-motion-ms": "1ms", "--lg-dyn-motion-screen-ms": "1ms" } });
  const still = page.host("still"), quick = page.host("quick");
  expect([still.style["--lg-dyn-motion-from"], still.style["--lg-dyn-motion-from-opacity"]]).toEqual(["none", "1"]);
  at(249);
  expect(state(still)).toBe("pending");
  at(251);
  expect([times(still), state(still), loop(still)]).toEqual([[250], "done", "pulse"]);
  at(349);
  expect(state(quick)).toBe("pending");
  at(350);
  expect(state(quick)).toBe("in");
  at(351);
  expect(state(quick)).toBe("done");
});

it("applies theme-only motion on navigation and back without arming or scheduling parts", async () => {
  const page = await openPage([{ components: [part("first")] }, { components: [part("second")] }],
    { themeMotion: { screen: "slide", speed: "quick" } });
  expect(page.sectionEls[0]!.hasAttribute("data-lg-screen-in")).toBe(false);
  for (const next of [1, 0]) {
    await page.visit(next);
    expect(page.sectionEls[next]!.hasAttribute("data-lg-screen-in")).toBe(true);
    vi.advanceTimersByTime(300);
    expect(page.sectionEls[next]!.hasAttribute("data-lg-screen-in")).toBe(false);
  }
  for (const id of ["first", "second"]) {
    expect(state(page.host(id))).toBeNull();
    expect(times(page.host(id))).toEqual([]);
  }
  expect(Observer.instances).toHaveLength(0);
  expect(vi.getTimerCount()).toBe(0);
});

it("leaves a page without theme or part motion idle on load and subsequent screen changes", async () => {
  const page = await openPage([{ components: [part("plain")] }, { components: [part("count", { count_up: {} })] }]);
  expect(page.registration).not.toHaveBeenCalled();
  for (const next of [1, 0]) {
    expect(vi.getTimerCount()).toBe(0);
    await page.visit(next);
    expect(page.sectionEls[next]!.hasAttribute("data-lg-screen-in")).toBe(false);
  }
  expect(vi.getTimerCount()).toBe(0);
  expect(Observer.instances).toHaveLength(0);
  expect(page.host("count").hasAttribute("data-lg-motion-armed")).toBe(false);
});
