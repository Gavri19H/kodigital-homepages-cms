import { setImmediate as settle } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { variablesArea } from "../src/public/leadgen/dynamic/l1/area";
import { PRICE_LIST_START } from "../src/public/leadgen/dynamic/l1/timer-start";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import * as l7 from "../src/public/leadgen/dynamic/l7";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const fixed = { id: "t1", label: "Offer clock", start: "offer", seconds: 60 };
const picked = "answer:picked";
const date = { counts_to: { kind: "date", value: picked } };
const duration = { counts_to: { kind: "value", value: "calc:c1" } };
const go = { at_zero: "go_screen", at_zero_screen: "done" };
const quoteId = "lgq_01JF100000000000000000000Q";
const timerKey = "lgd:t:" + quoteId + ":t1";
const area = (timers: object[]) => ({
  v: 1, calcs: [{ id: "c1", label: "Picked seconds", tree: { var: picked } }], timers, samples: {},
});

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l1, l4, l7]);
  assets = await buildDynamicRuntime(); // Run createTimers through the current L1 packs, built in memory.
});
afterAll(__resetDynamicRegistryForTests);
beforeEach(() => {
  vi.stubEnv("TZ", "America/New_York");
  vi.useFakeTimers({ now: new Date("2026-03-08T12:00:00-04:00"), toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

function storage() {
  const rows = new Map<string, string>();
  return {
    get length() { return rows.size; },
    key: (index: number) => [...rows.keys()][index] ?? null,
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => { rows.set(key, value); },
    removeItem: (key: string) => { rows.delete(key); },
  };
}

function closePage() {
  const closedAt = Date.now();
  vi.clearAllTimers();
  vi.setSystemTime(closedAt); // Clearing the fake clock also resets its time.
}

function clockText(id: string): LeadgenComponentNode {
  return { type: "TextBlock", question_id: id, props: {
    text: "Time {{v:a}} / {{v:b}}", role: "body", dyn: { vars: { spans: {
      a: { var: "timer:t1", format: "mmss" }, b: { var: "timer:t2", format: "mmss" },
    } } },
  } };
}

async function visit(timer: object, {
  store = storage(), popup = false, legacyEngine = false,
}: { store?: ReturnType<typeof storage>; popup?: boolean; legacyEngine?: boolean } = {}) {
  const draft = area([timer, { ...fixed, id: "t2", seconds: 604800 }]);
  expect(variablesArea.validate(draft)).toEqual([]);
  const ids = ["intro", "offer", "done", "ineligible", "details"];
  const resolved = makeResolved(ids.map(public_id => ({ public_id, content_version: 1 })));
  resolved.quote.public_id = quoteId;
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  resolved.dyn = { quote: {
    variables: variablesArea.project(draft),
    ...(popup && { popups: { rules: [{
      id: "expired", popup: "details", where: ["offer"], once: true, trigger: { kind: "timer_end", timer: "timer:t1" },
    }] } }),
  } };
  const parts: LeadgenComponentNode[][] = [
    [{ type: "FreeTextQuestion", question_id: "source", question_key: "picked", internal_field: "picked_value", props: { label: "Value" } }],
    [clockText("offer_clock"), { type: "ContinueButton", question_id: "apply", props: {
      label: "Apply offer", dyn: { button_action: { do: "price_list", list: "offer" } },
    } }],
    [clockText("done_clock"), { type: "BackButton", question_id: "back", props: { label: "Back" } }],
    [{ ...clockText("ineligible_clock"), conditional: { when: "picked_value", op: "eq", value: "eligible" } }],
    [clockText("popup_clock")],
  ];
  resolved.sections.forEach(({ section }, i) => Object.assign(section, {
    content_json: JSON.stringify({ components: parts[i] }), continue_mode: "button",
    ...(ids[i] === "details" && { display_mode: "popup" }),
  }));
  const design = getFunnelDesign();
  const config = buildPublicConfig(resolved, design);
  const html = renderVariantSectionsHtml(resolved.sections, design, null);
  const document = Object.assign(miniDocument('<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' +
    html + '</main><script id="lg-config" type="application/json">' + JSON.stringify(config) + "</script></body></html>"), {
    createComment: () => new MiniNode("#comment", 8),
  });
  document.readyState = "loading";
  for (const el of document.root.all()) Object.assign(el, {
    dataset: {}, ownerDocument: document, type: el.getAttribute("type"),
    replaceChild(node: MiniNode, old: MiniNode) {
      el.childNodes.splice(el.childNodes.indexOf(old), 1, node);
      old.parentNode = null;
      node.parentNode = el;
    },
  });
  const create = document.createElement;
  document.createElement = tag => {
    const node = create(tag);
    return Object.assign(node, { remove() { node.parentNode?.removeChild(node); } });
  };
  const window = Object.assign(new EventTarget(), { localStorage: store, setInterval, clearInterval, setTimeout, clearTimeout });
  const ends: string[] = [];
  window.addEventListener("lg-dyn-timer-end", event => ends.push((event as CustomEvent).detail.id));
  const warn = vi.fn();
  const sandbox = createContext({
    document, window, Date, setInterval, clearInterval, setTimeout, clearTimeout,
    location: new URL("https://preview.test/"), navigator: { userAgent: "", language: "en" }, crypto, URLSearchParams,
    CustomEvent, Event, Node: { TEXT_NODE: 3 }, Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode,
    CSS: { escape: String }, getComputedStyle: () => ({ getPropertyValue: () => "" }), console: { ...console, warn },
    addEventListener: window.addEventListener.bind(window), dispatchEvent: window.dispatchEvent.bind(window),
  });
  const runtime: LgDynRuntime = runInContext(assets.engine.js + "\nwindow.__LG_DYN__", sandbox);
  let engine!: LgDynEngineApi;
  runtime.register("observe", { boot(api) {
    engine = api;
    if (legacyEngine) Reflect.deleteProperty(api, "onRecheck");
  } });
  const { first, later } = packsFor(config);
  for (const name of [...first, ...later]) runInContext(assets.packs[name]!.js, sandbox);
  const apply = vi.fn();
  runtime.actions.apply_price_list = apply;
  document.root.fire("DOMContentLoaded");
  await settle();
  expect(document.getElementById("lg-funnel-root")?.getAttribute("data-lg-ready")).toBe("1");
  onTestFinished(() => expect(warn.mock.calls).toEqual([]));
  const find = (selector: string) => document.querySelector(selector)!;
  return {
    engine, ends, find, apply, store,
    value: () => runtime.vars("timer:t1"),
    ended: () => runtime.c("ruleValue", "dyn:l1:timer_t1_ended"),
    answer(value: string) {
      const input = find('[data-lg-input][data-lg-field="picked_value"]');
      input.value = value;
      input.fire("input");
    },
    tap: () => find('[data-question-id="apply"]').click(),
    visibleRefs(part: string) {
      const css = '[hidden]{display:none}\n' + document.querySelectorAll("style").map(style => style.textContent).join("\n");
      const { visible, els } = visiblePage(css, document.body!.innerHTML);
      return visible.filter(({ el }) => el.ancestors.some(i => els[i]!.attrs.get("data-question-id") === part))
        .map(({ el }) => el.attrs.get("data-lg-var")).filter(Boolean);
    },
  };
}

it("projects just the picked reference and authored outcome on each timer", () => {
  const draft = area([
    { ...fixed, counts_to: { ...date.counts_to, editorLabel: "Private" }, at_zero: "hide_parts" },
    { ...fixed, id: "t2", ...duration, ...go },
    { ...fixed, id: "t3", counts_to: { kind: "date", value: "ready:today" } },
  ]);
  expect(variablesArea.validate(draft)).toEqual([]);
  expect(variablesArea.project(draft)).toMatchObject({ timers: [
    { id: "t1", start: "offer", seconds: 60, ...date, at_zero: "hide_parts" },
    { id: "t2", start: "offer", seconds: 60, ...duration, ...go },
    { id: "t3", start: "offer", seconds: 60, counts_to: { kind: "date", value: "ready:today" } },
  ] });
  expect(JSON.stringify(variablesArea.project(draft))).not.toContain("Private");
});

it.each([
  [{ counts_to: null }, "counts_to"],
  [{ counts_to: { kind: "unknown", value: picked } }, "counts_to"],
  [{ counts_to: { kind: "date", value: "2026-03-08" } }, "counts_to"],
  [{ counts_to: { kind: "value", value: "duration" } }, "counts_to"],
  [{ counts_to: { kind: "value", value: 42 } }, "counts_to"],
  [{ counts_to: { kind: "value", value: "timer:t2" } }, "counts_to"],
  [{ at_zero: "nothing" }, "at_zero"],
  [{ at_zero: "go_screen" }, "at_zero_screen"],
  [{ at_zero: "go_screen", at_zero_screen: "   " }, "at_zero_screen"],
  [{ at_zero_screen: "done" }, "at_zero_screen"],
  [{ at_zero: "hide_parts", at_zero_screen: "done" }, "at_zero_screen"],
] as const)("refuses %j at the timer field", (fields, field) => {
  const draft = area([{ ...fixed, ...fields }]);
  const paths = variablesArea.validate(draft).map(issue => issue.path.split(".").slice(0, 2).join("."));
  expect(paths).toContain("timers[0]." + field);
  expect(variablesArea.project(draft)).toBeUndefined();
});

it("counts to the next local midnight across a 23-hour DST day", async () => {
  vi.setSystemTime(new Date("2026-03-08T00:00:00-05:00"));
  const page = await visit({ ...fixed, ...date });
  page.answer("2026-03-09");
  page.engine.goTo(1);
  expect(page.value()).toBe(23 * 3600);
  vi.setSystemTime(new Date("2026-03-08T23:59:59-04:00"));
  expect(page.value()).toBe(1);
  vi.advanceTimersByTime(1000);
  expect(page.value()).toBe(0);
  expect(page.ended()).toBe(true);
  expect(page.ends).toEqual(["timer:t1"]);
});

it("restores the picked midnight and fires at zero between whole-second ticks", async () => {
  vi.setSystemTime(new Date("2026-03-08T23:59:57.750-04:00"));
  const timer = { ...fixed, ...date, ...go };
  const page = await visit(timer);
  page.answer("2026-03-09");
  page.engine.goTo(1);
  vi.advanceTimersByTime(1000);
  expect(page.value()).toBe(2);
  closePage();
  const resumed = await visit(timer, { store: page.store });
  resumed.answer("2026-03-10");
  await vi.advanceTimersByTimeAsync(1249);
  expect(resumed.value()).toBe(1);
  expect(resumed.ends).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect(resumed.ends).toEqual(["timer:t1"]);
  expect(resumed.engine.current()).toBe(2);
});

it("reads a ready value through Values on the screen that starts the timer", async () => {
  const page = await visit({ ...fixed, counts_to: { kind: "value", value: "ready:screen_number" } });
  expect(page.ended()).toBe(false);
  page.engine.goTo(1);
  expect(page.value()).toBe(2);
  expect(page.find('[data-question-id="offer_clock"] [data-lg-var="timer:t1"]').textContent).toBe("00:02");
  page.engine.goTo(2);
  vi.advanceTimersByTime(1000);
  expect(page.value()).toBe(1);
});

it.each([
  ["date", "2026-03-07"], ["date", "2026-03-08"], ["date", ""], ["date", "2026-02-30"],
  ["value", "0"], ["value", "-1"], ["value", "seconds"], ["value", ""],
])("ends immediately on entry for %s with answer %j", async (kind, value) => {
  const page = await visit({ ...fixed, counts_to: { kind, value: picked } });
  if (value) page.answer(value);
  expect(page.ended()).toBe(false);
  expect(page.ends).toEqual([]);
  page.engine.goTo(1);
  expect(page.value()).toBe(0);
  expect(page.ended()).toBe(true);
  expect(page.ends).toEqual(["timer:t1"]);
});

it("resumes the value sampled at start and repicks it on each price-list tap", async () => {
  const timer = { ...fixed, start: PRICE_LIST_START, ...duration, at_zero: "hide_parts" };
  const page = await visit(timer);
  page.answer("5");
  page.engine.goTo(1);
  expect(page.store.getItem(timerKey)).toBeNull();
  page.tap();
  expect(page.apply).toHaveBeenCalledExactlyOnceWith({ list: "offer" });
  vi.advanceTimersByTime(2000);
  expect(page.value()).toBe(3);
  closePage();
  const resumed = await visit(timer, { store: page.store });
  resumed.answer("8");
  resumed.engine.goTo(1);
  expect(resumed.value()).toBe(3);
  vi.advanceTimersByTime(3000);
  expect(resumed.ends).toEqual(["timer:t1"]);
  expect(resumed.visibleRefs("offer_clock")).toEqual(["timer:t2"]);
  resumed.tap();
  expect(resumed.value()).toBe(8);
  expect(resumed.ended()).toBe(false);
  expect(resumed.visibleRefs("offer_clock")).toEqual(["timer:t1", "timer:t2"]);
});

it("hides only this timer on later screen entries and in the pop-up opened by its timer rule", async () => {
  const page = await visit({ ...fixed, seconds: 2, at_zero: "hide_parts" }, { popup: true });
  page.engine.goTo(1);
  expect(page.visibleRefs("offer_clock")).toEqual(["timer:t1", "timer:t2"]);
  await vi.advanceTimersByTimeAsync(2000);
  expect(page.ends).toEqual(["timer:t1"]);
  expect(page.find('[data-question-id="popup_clock"]').closest('[role="dialog"]')).toBeTruthy();
  expect(page.visibleRefs("popup_clock")).toEqual(["timer:t2"]);
  expect(page.visibleRefs("offer_clock")).toEqual(["timer:t2"]);
  vi.advanceTimersByTime(1000); // The other timer refills both texts.
  expect(page.visibleRefs("popup_clock")).toEqual(["timer:t2"]);
  page.engine.goTo(2);
  expect(page.visibleRefs("done_clock")).toEqual(["timer:t2"]);
});

it("goes to the picked screen once per run and still announces the end after a reload", async () => {
  const timer = { ...fixed, ...duration, ...go };
  const page = await visit(timer);
  page.answer("2");
  page.engine.goTo(1);
  await vi.advanceTimersByTimeAsync(2000);
  expect(page.engine.current()).toBe(2);
  expect(page.ended()).toBe(true);
  expect(page.ends).toEqual(["timer:t1"]);
  page.find('[data-lg-back]').click();
  await settle();
  expect(page.engine.current()).toBe(1);
  closePage();
  const resumed = await visit(timer, { store: page.store });
  expect(resumed.ends).toEqual(["timer:t1"]);
  expect(resumed.ended()).toBe(true);
  expect(resumed.engine.current()).toBe(0);
});

it.each([false, true])("delivers the first unattended expiry after reload (legacy engine API %s)", async legacyEngine => {
  const timer = { ...fixed, seconds: 1, ...go };
  const page = await visit(timer);
  page.engine.goTo(1);
  closePage();
  vi.setSystemTime(Date.now() + 2000);
  const resumed = await visit(timer, { store: page.store, legacyEngine });
  await vi.advanceTimersByTimeAsync(1000);
  expect(resumed.ends).toEqual(["timer:t1"]);
  expect(resumed.engine.current()).toBe(2);
});

it.each(["deleted", "ineligible"])("keeps the end event and rule without navigating to %s", async destination => {
  const page = await visit({ ...fixed, seconds: 1, ...go, at_zero_screen: destination });
  page.engine.goTo(1);
  const navigate = vi.spyOn(page.engine, "goTo");
  await vi.advanceTimersByTimeAsync(1000);
  expect(page.engine.current()).toBe(1);
  if (destination === "deleted") expect(navigate).not.toHaveBeenCalled();
  expect(page.ended()).toBe(true);
  expect(page.ends).toEqual(["timer:t1"]);
});

it("keeps the fixed timer projection, storage envelope and zero display", async () => {
  expect(variablesArea.project({ ...area([fixed]), calcs: [] })).toStrictEqual({ timers: [{ id: "t1", start: "offer", seconds: 60 }] });
  const page = await visit(fixed);
  page.engine.goTo(1);
  const start = Date.now();
  expect(page.store.getItem(timerKey)).toBe(JSON.stringify({ exp: start + 60_000 + 86_400_000, v: start }));
  vi.advanceTimersByTime(60_000);
  expect(page.value()).toBe(0);
  expect(page.ended()).toBe(true);
  expect(page.visibleRefs("offer_clock")).toEqual(["timer:t1", "timer:t2"]);
  expect(page.engine.current()).toBe(1);
  expect(page.ends).toEqual(["timer:t1"]);
});
