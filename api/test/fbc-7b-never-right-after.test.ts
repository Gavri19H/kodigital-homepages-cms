import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { projectPopups, type PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { ACTION_APPLY_PRICE_LIST, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => { assets = await buildDynamicRuntime(); });
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const back: PopupRule["trigger"] = { kind: "back_press" };
const start: PopupRule["trigger"] = { kind: "after_answer", question: "start" };
const timed: PopupRule["trigger"] = { kind: "time_on_screen", seconds: 2 };
const timerEnd: PopupRule["trigger"] = { kind: "timer_end", timer: "timer:offer" };
const condition: PopupRule["trigger"] = { kind: "condition", condition: { when: "ready", op: "eq", value: true } };

function rule(id: string, trigger: PopupRule["trigger"], neverRightAfter?: boolean): PopupRule {
  return { id, popup: id + "-offer", where: ["checkout"], once: "screen_visit", trigger,
    ...(neverRightAfter !== undefined && { exit: { never_right_after: neverRightAfter } }) };
}

// Exercise the current L4 button and L7 dialog/trigger packs together, including the real close animation timer.
function visit(rules: PopupRule[], thenScreen?: string) {
  const popups = projectPopups({ rules });
  expect(popups.rules).toEqual(rules);
  const buttons = [
    { id: "decline", label: "No thanks", action: { do: "popup_close", then_screen: thenScreen } },
    { id: "claim", label: "Claim", action: { do: "price_list", list: "discount", then_popup: "claimed-offer" } },
  ];
  const ids = ["checkout", "summary", ...new Set([...rules.map(item => item.popup), "claimed-offer"])];
  const sections = ids.map((id, i) => ({
    section_public_id: id, section_index: i, ...(i >= 2 && { display_mode: "popup" }),
    components: i < 2 ? [] : buttons.map(({ id, label, action }) =>
      ({ type: "ContinueButton", question_id: id, props: { label }, dyn: { button_action: action } })),
  }));
  const markup = sections.map((section, i) =>
    `<section data-lg-section data-lg-section-id="${section.section_public_id}"${i ? " hidden" : ""}>` +
    section.components.map(part => `<button data-question-id="${part.question_id}">${part.props.label}</button>`).join("") + "</section>"
  ).join("");
  const doc = Object.assign(miniDocument('<html><head></head><body><main id="lg-funnel-root">' + markup + "</main></body></html>"), {
    readyState: "loading", createComment: () => new MiniNode("#comment", 8),
  });
  for (const button of doc.querySelectorAll("button")) Object.assign(button, { dataset: {} });
  doc.createElement = tag => {
    const el = new MiniNode(tag);
    return Object.assign(el, { remove: () => el.parentNode?.removeChild(el),
      addEventListener(type: string, listener: (event: MiniEvent) => void, capture = false) {
        MiniNode.prototype.addEventListener.call(el, capture ? "capture:" + type : type, listener);
      } });
  };
  const root = doc.getElementById("lg-funnel-root")!;
  Object.assign(root, { replaceChild(child: MiniNode, old: MiniNode) {
    child.parentNode?.removeChild(child);
    root.childNodes.splice(root.childNodes.indexOf(old), 1, child);
    child.parentNode = root;
    old.parentNode = null;
  } });
  const elements: (MiniNode & { lgShow?: (shown: boolean) => void })[] = root.querySelectorAll("[data-lg-section]");
  const history = { state: null as unknown, pushState(state: unknown) { this.state = state; }, back: vi.fn() };
  const window = Object.assign(new EventTarget(), { history, setTimeout, clearTimeout, setInterval, clearInterval,
    matchMedia: (query: string) => ({ matches: query.includes("pointer: fine") }) });
  const warn = vi.fn();
  const context = createContext({ window, document: doc, Date, CustomEvent, dispatchEvent: window.dispatchEvent.bind(window),
    Element: MiniNode, HTMLElement: MiniNode, CSS: { escape: String }, console: { warn },
    getComputedStyle: () => ({ getPropertyValue: () => "", animationDuration: "0.2s" }) });
  const runtime: LgDynRuntime = runInContext(assets.engine.js + "\nwindow.__LG_DYN__", context);
  for (const pack of ["l4", "l7", "l7-triggers"]) runInContext(assets.packs[pack]!.js, context);
  const applyList = vi.fn();
  runtime.actions[ACTION_APPLY_PRICE_LIST] = applyList;
  const emit = vi.spyOn(runtime, "emit");
  const answers = { ready: false };
  runtime.vars = ref => ref === "timer:offer" ? (answers.ready ? 0 : 10) : undefined;
  let current = 0;
  runtime.c("boot", { config: { sections, quote_id: "visit", dyn: { quote: { popups } } },
    current: () => current, answers: () => answers, sectionEl: (i: number) => elements[i],
    goTo: go, next: () => runtime.c("beforeNext", current) } as unknown as LgDynEngineApi);
  window.addEventListener("popstate", () => runtime.c("back"));

  function go(index: number) {
    const previous = current;
    current = index;
    elements[previous]!.lgShow!(false);
    elements[previous]!.hidden = true;
    elements[index]!.lgShow!(true);
    elements[index]!.hidden = false;
  }
  function click(id: "claim" | "decline") {
    const host = root.querySelector("[data-lg-dyn-popup-open]")!;
    const target = host.querySelector(`[data-question-id="${id}"]`)!;
    // L7 sees the capture phase before L4 handles the authored action on the button.
    host.fire("capture:click", { target });
    target.click();
  }
  function shown() {
    expect(warn.mock.calls).toEqual([]);
    return emit.mock.calls.filter(([name]) => name === "popup_shown").map(([, props]) => props.popup);
  }
  return { answers, runtime, click, go, shown, emit, applyList, history,
    answer: (key: string) => runtime.c("answer", key, "yes"),
    back: () => window.dispatchEvent(new Event("popstate")),
    leave: () => doc.root.fire("mouseleave", { clientY: 0 } as Partial<MiniEvent>),
  };
}

it.each([timed, timerEnd, condition])("false allows a later $kind rule after declining an exit offer", async trigger => {
  const page = visit([rule("first", back, false), rule("later", trigger)]);
  page.back();
  expect(page.shown()).toEqual(["first-offer"]);
  page.click("decline");
  await vi.advanceTimersByTimeAsync(200);
  page.answers.ready = true;
  await vi.advanceTimersByTimeAsync(3000);
  expect(page.shown()).toEqual(["first-offer", "later-offer"]);
});

it.each([timed, timerEnd, condition])("true suppresses $kind after an ordinary decline until the next screen visit", async trigger => {
  const page = visit([rule("first", start, true), rule("later", trigger)]);
  page.answer("start");
  page.click("decline");
  await vi.advanceTimersByTimeAsync(200);
  page.answers.ready = true;
  await vi.advanceTimersByTimeAsync(3000);
  expect(page.shown()).toEqual(["first-offer"]);
  page.go(1);
  page.go(0);
  await vi.advanceTimersByTimeAsync(2000);
  expect(page.shown()).toEqual(["first-offer", "later-offer"]);
});

it.each(["back", "leave"] as const)("true blocks a fresh %s on the declined visit and releases it on return", async gesture => {
  const next = rule("later", { kind: gesture === "back" ? "back_press" : "leave_pointer" });
  const page = visit([rule("first", start, true), next]);
  page.answer("start");
  page.back(); // The first Back closes the open dialog.
  await vi.advanceTimersByTimeAsync(1200);
  page[gesture]();
  expect(page.shown()).toEqual(["first-offer"]);
  if (gesture === "back") expect(page.history.back).toHaveBeenCalledOnce();
  page.go(1);
  page.go(0);
  page[gesture]();
  expect(page.shown()).toEqual(["first-offer", "later-offer"]);
});

it.each([false, true])("rechecks a waiting exit on decline with Never right after set to %s", async setting => {
  const waiting = { ...rule("waiting", { kind: "leave_pointer" }), if_another_open: "wait_then_open" as const };
  const page = visit([rule("first", setting ? start : back, setting), waiting]);
  if (setting) page.answer("start");
  else page.back();
  page.leave();
  expect(page.shown()).toEqual(["first-offer"]);
  page.click("decline");
  await vi.advanceTimersByTimeAsync(500);
  expect(page.shown()).toEqual(setting ? ["first-offer"] : ["first-offer", "waiting-offer"]);
});

it("protects a true decline while its close animation is still running", async () => {
  const later = { ...rule("later", { kind: "after_answer", question: "next" }), if_another_open: "replace" as const };
  const page = visit([rule("first", start, true), later]);
  page.answer("start");
  page.click("decline");
  await vi.advanceTimersByTimeAsync(199);
  page.answer("next");
  await vi.advanceTimersByTimeAsync(1);
  expect(page.shown()).toEqual(["first-offer"]);
  expect(page.emit).toHaveBeenCalledWith("popup_closed", expect.objectContaining({ popup: "first-offer", reason: "action" }));
});

it("opens the Claim's authored then_popup when a later offer is claimed after an opted-out decline", async () => {
  const page = visit([rule("first", back, false), rule("later", timed, true)]);
  page.back();
  page.click("decline");
  await vi.advanceTimersByTimeAsync(2000);
  expect(page.shown()).toEqual(["first-offer", "later-offer"]);
  page.click("claim");
  expect(page.applyList).toHaveBeenCalledExactlyOnceWith({ list: "discount" });
  expect(page.emit).toHaveBeenCalledWith("popup_converted", expect.objectContaining({ rule: "later" }));
  expect(page.emit).toHaveBeenCalledWith("popup_shown", { popup: "claimed-offer", source: "button" });
  expect(page.shown()).toEqual(["first-offer", "later-offer", "claimed-offer"]);
});

it("applies an explicitly configured button-only rule to the pop-up it opens", async () => {
  const page = visit([rule("first", { kind: "manual" }, true), rule("later", timed)]);
  page.runtime.actions[ACTION_OPEN_POPUP]!({ section: "first-offer" });
  page.click("decline");
  await vi.advanceTimersByTimeAsync(2500);
  expect(page.shown()).toEqual(["first-offer"]);
});

it.each([false, true])("honours %s when the decline button itself navigates to an eligible offer", async setting => {
  const landing = { ...rule("landing", condition), where: ["summary"] };
  const page = visit([rule("first", back, setting), landing], "summary");
  page.answers.ready = true;
  page.back();
  page.click("decline");
  await vi.advanceTimersByTimeAsync(1000);
  expect(page.shown()).toEqual(setting ? ["first-offer"] : ["first-offer", "landing-offer"]);
  if (setting) {
    page.go(0);
    page.go(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(page.shown()).toEqual(["first-offer", "landing-offer"]);
  }
});

it("allows the next screen's rules when navigation closes an offer without a decline", async () => {
  const landing = { ...rule("landing", condition), where: ["summary"] };
  const page = visit([rule("first", start, true), landing]);
  page.answer("start");
  page.answers.ready = true;
  page.go(1);
  await vi.advanceTimersByTimeAsync(0);
  expect(page.shown()).toEqual(["first-offer", "landing-offer"]);
});

it("preserves an absent setting's exit dismissal guard and allows a fresh pointer exit", async () => {
  const page = visit([rule("first", back), rule("later", timed), rule("exit", { kind: "leave_pointer" })]);
  page.back();
  page.click("decline");
  await vi.advanceTimersByTimeAsync(2500);
  expect(page.shown()).toEqual(["first-offer"]);
  page.leave();
  expect(page.shown()).toEqual(["first-offer", "exit-offer"]);
});
