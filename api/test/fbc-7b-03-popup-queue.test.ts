import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { POPUP_ENDED_EVENT, projectPopups, validatePopups, type PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { ACTION_CLOSE_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

function timed(id: string, seconds: number, overlap?: PopupRule["if_another_open"]): PopupRule {
  return { id, popup: id + "-popup", trigger: { kind: "time_on_screen", seconds }, where: ["screen-one"], once: false,
    ...(overlap !== undefined && { if_another_open: overlap }) };
}
const first = timed("first", 1);
const second = timed("second", 3, "wait_then_open");
const allowed = { when: "member", op: "eq", value: true };

describe("If another pop-up is open", () => {
  it.each(["wait_then_open", "skip_time", "replace", "open_top"] as const)("accepts and projects %s", choice => {
    const stored = { rules: [first, timed("second", 3, choice)] };
    expect(validatePopups(stored)).toEqual([]);
    expect(projectPopups(stored)).toStrictEqual(stored);
  });

  const invalidChoices = ["queue", "", null, false, 1, { value: "replace" }, ["open_top"]];
  it.each(invalidChoices.map(choice => ({ choice })))("explains an invalid choice $choice", ({ choice }) => {
    const stored = { rules: [first, { ...second, if_another_open: choice }] };
    expect(validatePopups(stored)).toEqual([{
      path: "rules[1].if_another_open", code: "invalid_if_another_open",
      message: "Rule 2: Choose whether to wait for the open pop-up to close, skip this time, replace it, or open on top.",
    }]);
    expect(projectPopups(stored)).toEqual({ rules: [] });
  });

  it("preserves the published bytes of sparse and fully configured legacy rules", () => {
    const stored = { rules: [
      { id: "first", popup: "first-popup", trigger: first.trigger },
      { ...timed("second", 3), shape: "sheet", panel: "text_primary", show_when: allowed },
    ] };
    const original = JSON.stringify(stored);
    expect(validatePopups(stored)).toEqual([]);
    expect(JSON.stringify(projectPopups(stored))).toBe('{"rules":[' +
      '{"id":"first","popup":"first-popup","trigger":{"kind":"time_on_screen","seconds":1},"where":[],"once":true},' +
      '{"id":"second","popup":"second-popup","trigger":{"kind":"time_on_screen","seconds":3},"where":["screen-one"],' +
      '"once":false,"shape":"sheet","panel":"text_primary","show_when":{"when":"member","op":"eq","value":true}}]}');
    expect(JSON.stringify(stored)).toBe(original);
  });
});

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => { assets = await buildDynamicRuntime(); });
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

// Build the current source in memory. The real registry boots createTriggers with L7's open,
// isOpen and conditionMet, and L7 emits its actual end event after the 200 ms exit animation.
function visit(rules: PopupRule[], answers: Record<string, unknown> = {}) {
  const ids = ["screen-one", "screen-two", ...new Set(rules.map(rule => rule.popup))];
  const sections = ids.map((id, index) => ({
    section_public_id: id, components: [], ...(index >= 2 && { display_mode: "popup" }),
  }));
  const markup = ids.map((id, index) =>
    `<section data-lg-section data-lg-section-id="${id}"${index ? " hidden" : ""}></section>`).join("");
  const doc = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">${markup}</main></body></html>`), {
    createComment: () => new MiniNode("#comment", 8),
  });
  doc.readyState = "loading";
  doc.createElement = tag => {
    const el = new MiniNode(tag);
    return Object.assign(el, { remove: () => el.parentNode?.removeChild(el) });
  };
  const root = doc.getElementById("lg-funnel-root")!;
  Object.assign(root, { replaceChild(child: MiniNode, old: MiniNode) {
    child.parentNode?.removeChild(child);
    root.childNodes.splice(root.childNodes.indexOf(old), 1, child);
    child.parentNode = root;
    old.parentNode = null;
  } });
  const elements: (MiniNode & { lgShow?: (shown: boolean) => void })[] = root.querySelectorAll("[data-lg-section]");
  const storage = new Map<string, string>();
  const window = Object.assign(new EventTarget(), {
    setTimeout, clearTimeout, setInterval, clearInterval, matchMedia: () => ({ matches: false }),
    localStorage: { getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value) },
  });
  const context = createContext({
    window, document: doc, Date, CustomEvent, dispatchEvent: window.dispatchEvent.bind(window),
    CSS: { escape: String }, Element: MiniNode, HTMLElement: MiniNode,
    getComputedStyle: () => ({ getPropertyValue: () => "", animationDuration: "0.2s" }),
  });
  const runtime: LgDynRuntime = runInContext(assets.engine.js + "\nwindow.__LG_DYN__", context);
  for (const name of ["l7", "l7-triggers"]) runInContext(assets.packs[name]!.js, context);
  const emit = vi.spyOn(runtime, "emit");
  const timers: Record<string, number> = {};
  const vars = vi.fn((ref: string) => timers[ref]);
  runtime.vars = vars;
  let current = 0;
  function go(index: number) {
    const previous = current;
    current = index;
    elements[previous]!.hidden = true;
    elements[previous]!.lgShow!(false);
    elements[index]!.hidden = false;
    elements[index]!.lgShow!(true);
  }
  const engine = {
    config: { sections, quote_id: "queue", dyn: { quote: { popups: projectPopups({ rules }) } } },
    answers: () => answers, current: () => current, sectionEl: (index: number) => elements[index],
    next: () => go(1),
  } as unknown as LgDynEngineApi;
  runtime.c("boot", engine);
  const close = (converted = false) => runtime.actions[ACTION_CLOSE_POPUP]!({ converted });
  const shown = () => emit.mock.calls.filter(([name]) => name === "popup_shown").map(([, props]) => props.rule);
  const visible = () => root.querySelectorAll("[data-lg-dyn-popup-open]").map(host =>
    host.querySelector("[data-lg-section]")?.getAttribute("data-lg-section-id"));
  return { runtime, close, emit, shown, storage, timers, vars, visible, window };
}

describe("A26 overlapping pop-up rules", () => {
  it.each([false, true])("opens the second timed rule once, after the first ends (converted %s)", async converted => {
    const h = visit([first, second]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.visible()).toEqual(["first-popup"]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.shown()).toEqual(["first"]);
    expect(h.visible()).toEqual(["first-popup"]);

    h.close(converted);
    await vi.advanceTimersByTimeAsync(199);
    expect(h.shown()).toEqual(["first"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.visible()).toEqual(["second-popup"]);
    expect(h.emit.mock.calls.map(([name]) => name)).toEqual([
      "popup_shown", ...(converted ? ["popup_converted", POPUP_ENDED_EVENT] : ["popup_closed"]), "popup_shown",
    ]);
    h.close();
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.shown()).toEqual(["first", "second"]);
  });

  it.each([undefined, "skip_time"] as const)("skips an overlapping timed rule with choice %s", async choice => {
    const h = visit([first, timed("second", 3, choice)]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.visible()).toEqual(["first-popup"]);
    h.close();
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.visible()).toEqual([]);
    expect(h.shown()).toEqual(["first"]);
  });

  it.each(["replace", "open_top"] as const)("uses L7's %s operation while another rule waits", async choice => {
    const h = visit([first, second, timed("third", 4, choice)]);
    await vi.advanceTimersByTimeAsync(4000);
    expect(h.shown()).toEqual(["first", "third"]);
    if (choice === "replace") {
      expect(h.visible()).toEqual(["third-popup"]);
      // contract B21, L7b-19
      expect(h.emit).toHaveBeenCalledWith("popup_closed", { popup: "first-popup", rule: "first", source: "rule:first", reason: "replaced" });
    } else {
      expect(h.visible()).toEqual(["first-popup", "third-popup"]);
    }
    h.close();
    await vi.advanceTimersByTimeAsync(200);
    if (choice === "open_top") {
      expect(h.shown()).toEqual(["first", "third"]);
      await vi.advanceTimersByTimeAsync(200);
    }
    expect(h.visible()).toEqual(["second-popup"]);
    expect(h.shown()).toEqual(["first", "third", "second"]);
  });

  it("waits through an exit animation even if the second timeout expires during it", async () => {
    const h = visit([first, second]);
    await vi.advanceTimersByTimeAsync(2900);
    h.close();
    await vi.advanceTimersByTimeAsync(100);
    expect(h.shown()).toEqual(["first"]);
    await vi.advanceTimersByTimeAsync(100);
    expect(h.visible()).toEqual(["second-popup"]);
  });

  it("keeps trigger order and coalesces repeated answers while a rule waits", async () => {
    const answerRule: PopupRule = { ...timed("answer", 1, "wait_then_open"), trigger: { kind: "after_answer" } };
    const h = visit([first, second, answerRule]);
    await vi.advanceTimersByTimeAsync(1000);
    h.runtime.c("answer", "plan", "monthly");
    await vi.advanceTimersByTimeAsync(2000);
    h.runtime.c("answer", "plan", "annual");
    for (const id of ["answer", "second"]) {
      h.close();
      await vi.advanceTimersByTimeAsync(200);
      expect(h.visible()).toEqual([id + "-popup"]);
    }
    h.close();
    await vi.advanceTimersByTimeAsync(200);
    expect(h.shown()).toEqual(["first", "answer", "second"]);
  });

  it("keeps an answer trigger delivered synchronously as the first pop-up opens", async () => {
    const h = visit([first, { ...second, trigger: { kind: "after_answer", question: "plan" } }]);
    h.window.addEventListener("popup_shown", () => h.runtime.c("answer", "plan", "annual"), { once: true });
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.visible()).toEqual(["first-popup"]);
    h.close();
    await vi.advanceTimersByTimeAsync(200);
    expect(h.visible()).toEqual(["second-popup"]);
    expect(h.shown()).toEqual(["first", "second"]);
  });

  it("drops the queue when closing resumes navigation, even for a rule allowed on both screens", async () => {
    const h = visit([first, { ...second, where: [] }]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.runtime.c("beforeNext", 0)).toBe(false);
    h.close();
    await vi.advanceTimersByTimeAsync(200);
    expect(h.shown()).toEqual(["first"]);
    expect(h.visible()).toEqual([]);
    await vi.advanceTimersByTimeAsync(2999);
    expect(h.visible()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.visible()).toEqual(["second-popup"]);
  });

  it.each(["Only when", "once per visitor"])("rechecks %s before releasing the next eligible rule", async gate => {
    const answers = { member: true };
    const h = visit([first, { ...second, once: true, show_when: allowed }, timed("third", 4, "wait_then_open")], answers);
    await vi.advanceTimersByTimeAsync(4000);
    expect(h.storage.has("lg-dyn-l7:queue")).toBe(false);
    if (gate === "Only when") answers.member = false;
    else h.storage.set("lg-dyn-l7:queue", JSON.stringify({ second: Date.now() })); // Shown in another tab.
    h.close();
    await vi.advanceTimersByTimeAsync(200);
    expect(h.shown()).toEqual(["first", "third"]);
  });

  it("polls opted-in timer and condition rules during overlap and rechecks their values on close", async () => {
    const timer = (id: string, overlap?: PopupRule["if_another_open"]): PopupRule =>
      ({ ...timed(id, 1, overlap), trigger: { kind: "timer_end", timer: "timer:" + id } });
    const condition: PopupRule = { ...second, trigger: { kind: "condition", condition: allowed } };
    const answers = { member: false };
    const h = visit([first, timer("legacy"), timer("skip", "skip_time"), condition, timer("timer", "wait_then_open")], answers);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.visible()).toEqual(["first-popup"]);
    h.vars.mockClear();
    answers.member = true;
    h.timers["timer:timer"] = 0;
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.vars.mock.calls).toEqual([["timer:timer"]]);
    answers.member = false;
    h.close();
    await vi.advanceTimersByTimeAsync(200);
    expect(h.shown()).toEqual(["first", "timer"]);
    h.close();
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.shown()).toEqual(["first", "timer"]);
    answers.member = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.shown()).toEqual(["first", "timer", "second"]);
  });
});
