import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { variablesArea } from "../src/public/leadgen/dynamic/l1/area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const quoteId = "lgq_fixture";
const timerKey = `lgd:t:${quoteId}:t1`;
const offerTimer = { id: "t1", start: "offer", seconds: 4 };
const endedField = "dyn:l1:timer_t1_ended";
const ended = { when: endedField, op: "eq", value: true };
const privateAnswer = "visitor-only fixture";
const day = 86_400_000;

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

async function openPage(getStorage: () => unknown, {
  initial = 0, timers = [offerTimer], flattened = true,
} = {}) {
  const text = (id: string, conditional: unknown) => ({ type: "TextBlock", question_id: id, props: {}, conditional });
  const grid = {
    type: "QuestionGrid", question_id: "grid", props: {}, conditional: ended,
    children: [{
      type: "TextInput", question_id: "member", props: {}, conditional: { match: "all", conditions: [
        ended, { when: "membership", op: "eq", value: "plus" }, { when: "dyn:l9:eligible", op: "eq", value: true },
      ] },
    }],
  };
  const clock = { type: "TextBlock", question_id: "clock", props: { text: "Offer ends in {{v:t}}" },
    dyn: { vars: { spans: { t: { var: "timer:t1", format: "mmss" } } } } };
  const sections = [
    { section_public_id: "intro", components: [{ type: "TextInput", question_id: "quantity",
      question_key: "quantity", internal_field: "item_count", props: {} }] },
    { section_public_id: "offer", components: [
      clock, text("sale", ended), text("open", { ...ended, value: false }),
      text("context", { match: "any", conditions: [ended, { match: "all", conditions: [
        { when: "__device", op: "eq", value: "mobile" },
      ] }] }),
      text("unrelated", { when: "membership", op: "eq", value: "plus" }),
      ...(flattened ? grid.children : [grid]),
    ], ...(flattened && { lgGrids: [grid] }) },
    { section_public_id: "later", components: [text("later_sale", ended)] },
  ];
  const document = miniDocument(`<html><body>
    <section></section>
    <section>
      <p data-question-id="clock">Offer ends in {{v:t}}</p>
      <p data-lg-node="sale" hidden>Sale over</p><p data-lg-node="open">Offer open</p>
      <div data-lg-node="grid" hidden><label data-lg-question="member" hidden>Member</label></div>
      <p data-lg-node="context" hidden></p><p data-lg-node="unrelated" hidden></p>
    </section>
    <section><p data-lg-node="later_sale" hidden>Sale over</p></section>
  </body></html>`);
  const hosts = document.querySelectorAll("section");
  for (const el of document.root.all()) Object.assign(el, { dataset: {} });
  hosts.forEach((el, i) => { el.hidden = i !== initial; });
  const window = new EventTarget();
  Object.defineProperty(window, "localStorage", { get: getStorage });
  const changes: string[][] = [];
  const ends: string[] = [];
  window.addEventListener(EVENT_DYN_VARS, e => changes.push((e as CustomEvent).detail.ids));
  window.addEventListener("lg-dyn-timer-end", e => ends.push((e as CustomEvent).detail.id));
  const warn = vi.fn();
  onTestFinished(() => { expect(warn).not.toHaveBeenCalled(); });
  const schedule = vi.fn(setInterval);
  const sandbox = createContext({
    window, document, Date, setInterval: schedule, clearInterval, CustomEvent, Element: MiniNode, HTMLElement: MiniNode,
    Node: { TEXT_NODE: 3 }, CSS: { escape: String }, console: { warn },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
  for (const name of variablesArea.packs) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  runtime.register("other", { ruleValue: (field: string) => field === "dyn:l9:eligible" ? true : undefined });
  const answers = { membership: "plus", note: privateAnswer, item_count: 7 };
  const calcs = [{ id: "c1", tree: { op: "add", args: [{ var: "answer:quantity" }, { var: "timer:t1" }] } }];
  let current = initial;
  runtime.c("boot", { config: { sections, quote_id: quoteId, dyn: { quote: { variables: { timers, calcs } } } },
    current: () => current, sectionEl: (i: number) => hosts[i], answers: () => answers });
  await Promise.resolve();
  return {
    runtime, answers, ends, changes, schedule,
    element: (selector: string) => document.querySelector(selector)!,
    value: (id = "t1") => runtime.vars("timer:" + id),
    rule: (field = endedField) => runtime.c("ruleValue", field),
    close() {
      for (const call of schedule.mock.results) if (call.type === "return") clearInterval(call.value);
    },
    enter(i: number) {
      current = i;
      hosts.forEach((el, index) => {
        if (el.hidden === (index === i)) {
          (el as MiniNode & { lgShow: (shown: boolean) => void }).lgShow(index === i);
          el.hidden = index !== i;
        }
      });
    },
  };
}

beforeEach(() => { vi.useFakeTimers({ now: 0, toFake: ["Date", "setInterval", "clearInterval"] }); });
afterEach(() => { vi.useRealTimers(); });

describe("visitor timer variables in the built L1 packs", () => {
  it("starts on the chosen screen, refills countdown text and resumes the same start across a reload", async () => {
    const store = memoryStorage();
    const first = await openPage(() => store);
    first.runtime.c("answer", "note", privateAnswer);
    vi.advanceTimersByTime(15_500);
    expect(first.value()).toBe(4);
    expect(first.rule()).toBe(false);
    expect(first.rule("dyn:l1:calc_c1")).toBe(11);
    expect(first.rule("dyn:l9:x")).toBeUndefined();
    expect(store.length).toBe(0);
    expect(first.schedule).not.toHaveBeenCalled();

    first.enter(1);
    const start = Date.now();
    const envelope = { exp: start + 4000 + day, v: start };
    expect(Array.from(store.entries.keys())).toEqual([timerKey]);
    expect(JSON.parse(store.getItem(timerKey)!)).toEqual(envelope);
    expect(first.schedule).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 1000);
    expect(first.element('[data-question-id="clock"]').textContent).toBe("Offer ends in 00:04");
    vi.advanceTimersByTime(999);
    expect(first.value()).toBe(4);
    vi.advanceTimersByTime(1501);
    expect(first.value()).toBe(2);
    expect(first.element('[data-question-id="clock"]').textContent).toBe("Offer ends in 00:02");
    expect(first.rule("dyn:l1:calc_c1")).toBe(9);
    first.enter(0);
    first.enter(1);
    expect(first.value()).toBe(2);
    expect(first.ends).toEqual([]);

    first.close();
    const resumed = await openPage(() => store, { initial: 1 });
    expect(resumed.value()).toBe(2);
    expect(resumed.element('[data-lg-node="sale"]').hidden).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(resumed.value()).toBe(0);
    expect(resumed.element('[data-question-id="clock"]').textContent).toBe("Offer ends in 00:00");
    expect(resumed.element('[data-lg-node="sale"]').hidden).toBe(false);
    expect(resumed.element('[data-lg-node="open"]').getAttribute("hidden")).toBe("");
    expect(resumed.rule()).toBe(true);
    expect(resumed.ends).toEqual(["timer:t1"]);
    expect(vi.getTimerCount()).toBe(0);
    expect(resumed.element('[data-lg-node="later_sale"]').hidden).toBe(true);
    resumed.enter(2);
    expect(resumed.element('[data-lg-node="later_sale"]').hidden).toBe(false);
    resumed.enter(1);
    vi.advanceTimersByTime(60_000);
    expect(resumed.ends).toEqual(["timer:t1"]);
    expect(Array.from(store.entries, ([key, raw]) => [key, JSON.parse(raw)])).toEqual([[timerKey, envelope]]);
    expect(JSON.stringify([...store.entries])).not.toContain(privateAnswer);
    const freshStore = memoryStorage();
    const fresh = await openPage(() => freshStore, { initial: 1 });
    expect(fresh.value()).toBe(4);
    expect(fresh.rule()).toBe(false);
  });

  it("reveals the screen the visitor is on when a timer started on a previous screen ends", async () => {
    const store = memoryStorage();
    const page = await openPage(() => store, { initial: 1 });
    vi.advanceTimersByTime(1000);
    page.enter(2);
    expect(page.element('[data-lg-node="later_sale"]').hidden).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(page.element('[data-lg-node="later_sale"]').hidden).toBe(false);
    expect(page.element('[data-lg-node="sale"]').hidden).toBe(true);
    page.enter(1);
    expect(page.element('[data-lg-node="sale"]').hidden).toBe(false);
    expect(page.ends).toEqual(["timer:t1"]);
  });

  it.each([true, false])("reapplies eligible grid and child rules, retaining context and unrelated verdicts (flattened=%s)", async flattened => {
    const store = memoryStorage();
    const page = await openPage(() => store, { initial: 1, flattened });
    page.answers.membership = "basic";
    vi.advanceTimersByTime(4000);
    expect(page.element('[data-lg-node="grid"]').hidden).toBe(false);
    expect(page.element('[data-lg-question="member"]').hidden).toBe(true);
    page.answers.membership = "plus";
    page.enter(0);
    page.enter(1);
    expect(page.element('[data-lg-question="member"]').hidden).toBe(false);
    expect(page.element('[data-lg-node="context"]').hidden).toBe(true);
    expect(page.element('[data-lg-node="unrelated"]').hidden).toBe(true);
  });

  it("uses one interval for overlapping timers and announces each final zero on its tick", async () => {
    const store = memoryStorage();
    const page = await openPage(() => store, { initial: 1, timers: [
      offerTimer, { id: "t2", start: "offer", seconds: 2 }, { id: "t3", start: "later", seconds: 1 },
    ] });
    expect(page.schedule).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    expect(page.changes).toEqual([[], ["timer:t1", "timer:t2"], ["timer:t1", "timer:t2"]]);
    expect(page.ends).toEqual(["timer:t2"]);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(2000);
    expect(page.changes.slice(3)).toEqual([["timer:t1"], ["timer:t1"]]);
    expect(page.ends).toEqual(["timer:t2", "timer:t1"]);
    expect(vi.getTimerCount()).toBe(0);
    page.enter(2);
    vi.advanceTimersByTime(1000);
    expect(page.ends).toEqual(["timer:t2", "timer:t1", "timer:t3"]);
    expect(page.changes.at(-1)).toEqual(["timer:t3"]);
    expect(page.schedule).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("announces a timer already at zero on boot once, even on a different screen", async () => {
    const store = memoryStorage();
    store.setItem(timerKey, JSON.stringify({ exp: 4000 + day, v: 0 }));
    vi.setSystemTime(4001);
    const page = await openPage(() => store, { initial: 2 });
    expect(page.value()).toBe(0);
    expect(page.rule()).toBe(true);
    expect(page.ends).toEqual(["timer:t1"]);
    expect(page.element('[data-lg-node="later_sale"]').hidden).toBe(false);
    page.enter(1);
    expect(page.element('[data-lg-node="sale"]').hidden).toBe(false);
    expect(page.ends).toEqual(["timer:t1"]);
    expect(page.schedule).not.toHaveBeenCalled();
  });

  it("purges expired and unreadable timer envelopes across quotes and preserves other storage", async () => {
    const store = memoryStorage();
    vi.setSystemTime(day);
    const future = JSON.stringify({ exp: day + 1000, v: 0 });
    store.setItem(timerKey, JSON.stringify({ exp: day, v: 0 }));
    store.setItem("lgd:t:old:t2", "{");
    store.setItem("lgd:t:old:t3", JSON.stringify({ exp: day + 1000, v: "0" }));
    store.setItem("lgd:t:other:t1", future);
    store.setItem("lgd:unrelated", "untouched");
    const page = await openPage(() => store);
    expect([...store.entries]).toEqual([["lgd:t:other:t1", future], ["lgd:unrelated", "untouched"]]);
    expect(page.rule()).toBe(false);
    expect(page.ends).toEqual([]);
    page.enter(1);
    expect(JSON.parse(store.getItem(timerKey)!)).toEqual({ exp: 2 * day + 4000, v: day });
  });

  it.each(["getter", "operations"])("keeps the countdown and end rules when storage throws at the %s", async failure => {
    const denied = () => { throw new Error("Storage unavailable"); };
    const page = await openPage(failure === "getter" ? denied : () => ({
      get length() { return denied(); }, key: denied, getItem: denied, setItem: denied, removeItem: denied,
    }));
    page.enter(1);
    vi.advanceTimersByTime(2000);
    page.enter(0);
    page.enter(1);
    expect(page.value()).toBe(2);
    vi.advanceTimersByTime(2000);
    expect(page.value()).toBe(0);
    expect(page.element('[data-lg-node="sale"]').hidden).toBe(false);
    expect(page.ends).toEqual(["timer:t1"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("adopts a start written by another page between boot and the first visit to the offer", async () => {
    const store = memoryStorage();
    const page = await openPage(() => store);
    const other = await openPage(() => store);
    other.enter(1);
    vi.advanceTimersByTime(2000);
    page.enter(1);
    expect(page.value()).toBe(2);
    expect(JSON.parse(store.getItem(timerKey)!)).toEqual({ v: 0, exp: 4000 + day });
  });
});
