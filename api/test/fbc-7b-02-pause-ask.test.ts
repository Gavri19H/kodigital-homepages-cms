import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { POPUP_ENDED_EVENT } from "../src/public/leadgen/dynamic/l7/popups-model";
import { ACTION_OPEN_POPUP, EVENT_VISUAL_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import type { LgComponentConfig } from "../src/public/leadgen/runtime/state";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => { assets = await buildDynamicRuntime(); });
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const choice: LgComponentConfig = {
  type: "ButtonAnswerGroup", question_id: "habit", question_key: "routine", internal_field: "daily_routine",
  required: true, props: {}, choices: [{ label: "No", value: false, analytics_id: "no" }],
};
const choiceMarkup = '<div data-lg-question="habit" data-lg-field="daily_routine"><button data-lg-choice="false"><span>No</span></button></div>';
const proceed = "<button data-lg-continue>Continue</button>";

// Like a browser, keep the event path across DOM moves and run the host's
// capture listener before the target, root delegate and document bubble.
function dispatch(target: MiniNode, type: "click" | "change") {
  const path: MiniNode[] = [];
  for (let node: MiniNode | null = target; node; node = node.parentNode) path.push(node);
  let stopped = false;
  const event: MiniEvent = {
    target, type, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { stopped = true; },
  };
  for (const [phase, nodes] of [["capture:" + type, [...path].reverse()], [type, path]] as const) {
    for (const el of nodes) {
      for (const listener of el.listeners.get(phase) ?? []) listener.call(el, event);
      if (stopped) return;
    }
  }
}
const click = (target: MiniNode) => dispatch(target, "click");

function visit(parts: LgComponentConfig[], body: string, withLoaders = false) {
  const visuals = (withLoaders ? ["paused", "running"] : []).map(id => {
    const props = {
      kind: "bars", fill: { mode: "time", seconds: 2, show: "percent", ...(id === "paused" && { pause_for_popup: true }) },
      bars: { direction: "across", shares: false, items: [{ label: "Building your plan", value: { num: 100 } }] },
    };
    return { type: "Visual", question_id: id, dyn_id: id, props };
  });
  const markup = visuals.map(v => `<div data-lg-dyn="Visual" data-lg-dyn-id="${v.dyn_id}">${visualDef.renderServer!(v)}</div>`).join("");
  const doc = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">
    <section data-lg-section data-lg-section-id="loader">${markup}</section>
    <section data-lg-section data-lg-section-id="ask" hidden>${body}</section>
    </main></body></html>`), { createComment: () => new MiniNode("#comment", 8) });
  doc.readyState = "loading";
  const finished: string[] = [];
  function wire(el: MiniNode) {
    Object.assign(el.style, { getPropertyValue: (key: string) => el.style[key] ?? "" });
    return Object.assign(el, {
      dataset: { lgDyn: el.getAttribute("data-lg-dyn") },
      localName: el.tagName.toLowerCase(),
      replaceChild(child: MiniNode, old: MiniNode) {
        child.parentNode?.removeChild(child);
        el.childNodes.splice(el.childNodes.indexOf(old), 1, child);
        child.parentNode = el;
        old.parentNode = null;
      },
      remove: () => el.parentNode?.removeChild(el),
      addEventListener(type: string, listener: (event: MiniEvent) => void, capture = false) {
        MiniNode.prototype.addEventListener.call(el, capture ? "capture:" + type : type, listener);
      },
      dispatchEvent(event: CustomEvent) {
        if (event.type === EVENT_VISUAL_FINISHED) finished.push(event.detail.part);
        return true;
      },
    });
  }
  doc.root.all().forEach(wire);
  doc.createElement = tag => wire(new MiniNode(tag));
  const matchMedia = () => ({ matches: false });
  const window = Object.assign(new EventTarget(), { matchMedia, setTimeout, clearTimeout });
  const context = createContext({
    document: doc, window, Element: MiniNode, HTMLElement: MiniNode, CSS: { escape: String }, CustomEvent,
    dispatchEvent: window.dispatchEvent.bind(window), matchMedia, setTimeout, clearTimeout, performance,
    requestAnimationFrame: (cb: (time: number) => void) => setTimeout(() => cb(performance.now()), 10),
    cancelAnimationFrame: clearTimeout, getComputedStyle: () => ({ getPropertyValue: () => "", animationDuration: "0.2s" }),
  });
  const runtime: LgDynRuntime = runInContext(assets.engine.js + "\nwindow.__LG_DYN__", context);
  for (const name of [...(withLoaders ? ["l6-text", "l6-bars", "l6"] : []), "l7"]) runInContext(assets.packs[name]!.js, context);
  const stored: Record<string, unknown> = {};
  const engine = {
    config: { sections: [
      { section_public_id: "loader", components: visuals },
      { section_public_id: "ask", display_mode: "popup", components: structuredClone(parts) },
    ] },
    sectionEl: (index: number) => doc.querySelectorAll("[data-lg-section]")[index],
    answers: () => ({ ...stored }), current: () => 0, next: vi.fn(),
  };
  runtime.c("boot", engine as unknown as LgDynEngineApi);
  const events: { name: string; answers: Record<string, unknown> }[] = [];
  for (const name of ["popup_shown", "popup_converted", "popup_closed", POPUP_ENDED_EVENT]) {
    window.addEventListener(name, () => events.push({ name, answers: engine.answers() }));
  }
  const save = vi.fn((question: LgComponentConfig, value: unknown) => {
    stored[question.internal_field!] = value;
    runtime.c("answer", question.question_key || question.internal_field!, value);
  });
  const root = doc.getElementById("lg-funnel-root")!;
  root.addEventListener("click", e => {
    if (e.target.closest("[data-lg-continue],[data-lg-vgo]")) engine.next();
  });
  const find = (selector: string) => doc.querySelector(selector)!;
  const width = (id: string) => find(`[data-lg-dyn-id="${id}"] [data-lg-dyn-bars]`).children[0]!.children[1]!.children[0]!.style.width;
  return {
    root, find, save, engine, width, finished, events, names: () => events.map(e => e.name),
    open: () => runtime.actions[ACTION_OPEN_POPUP]!({ section: "ask" }),
    isOpen: () => !!doc.querySelector("[data-lg-dyn-popup-open]"),
    beforeNext: () => runtime.c("beforeNext", 0),
  };
}

it("stores a single-choice tap before conversion and resumes the held loader at its saved fraction", () => {
  const p = visit([choice], choiceMarkup, true);
  p.root.addEventListener("click", event => {
    const button = event.target.closest("[data-lg-choice]");
    if (button) {
      p.save(choice, false);
      button.textContent = "No"; // The answer hook can replace the tapped label.
    }
  });
  vi.advanceTimersByTime(500);
  expect(p.width("paused")).toBe("25%");
  p.open();
  expect(p.beforeNext()).toBe(false);
  vi.advanceTimersByTime(500);
  expect([p.width("paused"), p.width("running")]).toEqual(["25%", "50%"]);
  click(p.find("[data-lg-choice] span"));
  expect(p.save).toHaveBeenCalledTimes(1);
  expect(p.isOpen()).toBe(false);
  expect(p.events).toEqual([
    { name: "popup_shown", answers: {} }, { name: "popup_converted", answers: { daily_routine: false } },
  ]);
  // The ordinary visual still paints its final value immediately on an answer.
  expect([p.width("paused"), p.width("running")]).toEqual(["25%", "100%"]);
  vi.advanceTimersByTime(200);
  expect(p.names()).toEqual(["popup_shown", "popup_converted", POPUP_ENDED_EVENT]);
  expect(p.width("paused")).toBe("25%");
  vi.advanceTimersByTime(500);
  expect(p.width("paused")).toBe("50%");
  expect(p.finished).toEqual([]);
  vi.advanceTimersByTime(1000);
  expect(p.width("paused")).toBe("100%");
  expect(p.finished).toEqual(["running", "paused"]);
  expect(p.engine.next).not.toHaveBeenCalled();
});

it("keeps an unanswered tap and a stopped tap on a previously saved choice open", () => {
  const p = visit([choice], choiceMarkup);
  p.open();
  const button = p.find("button[data-lg-choice]");
  click(button);
  p.save(choice, false);
  button.addEventListener("click", event => event.stopPropagation());
  click(button);
  expect(p.names()).toEqual(["popup_shown"]);
  expect(p.isOpen()).toBe(true);
});

it.each(["data-lg-continue", "data-lg-vgo"])("validates the pop-up's own typed answer on %s", attribute => {
  const email = { ...choice, type: "EmailInputQuestion", choices: undefined, question_id: "email", internal_field: "contact_email" };
  const p = visit([email], `<div data-lg-question="email" data-lg-field="contact_email">
    <input data-lg-input><p data-lg-error-for="contact_email" hidden></p><button ${attribute}>Continue</button></div>`);
  const input = p.find("input");
  p.root.addEventListener("input", () => p.save(email, input.value));
  p.open();
  for (const value of ["", "unfinished@"]) {
    input.value = value;
    input.fire("input");
    click(p.find(`[${attribute}]`));
    expect(p.find("[data-lg-error-for]").hidden).toBe(false);
    expect(p.isOpen()).toBe(true);
    expect(p.names()).toEqual(["popup_shown"]);
  }
  input.value = "visitor@example.test";
  input.fire("input");
  expect(p.isOpen()).toBe(true);
  click(p.find(`[${attribute}]`));
  vi.advanceTimersByTime(200);
  expect(p.events.at(-1)).toEqual({ name: POPUP_ENDED_EVENT, answers: { contact_email: input.value } });
  expect(p.names()).toEqual(["popup_shown", "popup_converted", POPUP_ENDED_EVENT]);
  expect(p.engine.next).not.toHaveBeenCalled();
});

it("waits for a valid multi-choice selection and its Continue", () => {
  const multi = { ...choice, type: "MultiChoiceCardGroup", answer_type: "array", client_validation: { min: 2 } };
  const p = visit([multi], choiceMarkup.replace("</div>", '<button data-lg-choice="true">Yes</button></div>') + proceed);
  const picks: boolean[] = [];
  p.root.addEventListener("click", event => {
    const button = event.target.closest("[data-lg-choice]");
    if (button) {
      picks.push(button.getAttribute("data-lg-choice") === "true");
      p.save(multi, [...picks]);
    }
  });
  p.open();
  click(p.find('[data-lg-choice="false"]'));
  click(p.find("[data-lg-continue]"));
  click(p.find('[data-lg-choice="true"]'));
  expect(p.isOpen()).toBe(true);
  expect(p.names()).toEqual(["popup_shown"]);
  click(p.find("[data-lg-continue]"));
  vi.advanceTimersByTime(200);
  expect(p.events.at(-1)).toEqual({ name: POPUP_ENDED_EVENT, answers: { daily_routine: [false, true] } });
  expect(p.engine.next).not.toHaveBeenCalled();
});

it("closes on a stored Other selection and lets a regular dropdown wait for Continue", () => {
  for (const other of [true, false]) {
    const part = { ...choice, type: other ? "ButtonAnswerGroup" : "DropdownQuestion" };
    const p = visit([part], `<div data-lg-question="habit" data-lg-field="daily_routine">
      <select data-lg-input ${other ? "data-lg-other-panel" : ""}>
        <option value="walk" data-lg-choice="walk">Walk</option>
      </select></div>${other ? "" : proceed}`);
    const select = p.find("select");
    p.root.addEventListener("capture:change", () => p.save(part, select.value));
    p.open();
    click(p.find("option"));
    expect(p.names()).toEqual(["popup_shown"]);
    select.value = "walk";
    dispatch(select, "change");
    if (!other) {
      expect(p.names()).toEqual(["popup_shown"]);
      click(p.find("[data-lg-continue]"));
    }
    vi.advanceTimersByTime(200);
    expect(p.names()).toEqual(["popup_shown", "popup_converted", POPUP_ENDED_EVENT]);
    expect(p.events[1]!.answers).toEqual({ daily_routine: "walk" });
    expect(p.save).toHaveBeenCalledTimes(1);
  }
});

it("waits for Continue when the pop-up has a second visible question", () => {
  const note = { type: "FreeTextQuestion", question_id: "note", internal_field: "comment", required: true, props: {} };
  const p = visit([choice, note], choiceMarkup + '<input data-lg-question="note" data-lg-field="comment" data-lg-input>' + proceed);
  p.root.addEventListener("click", event => { if (event.target.closest("[data-lg-choice]")) p.save(choice, false); });
  p.open();
  click(p.find("[data-lg-choice]"));
  click(p.find("[data-lg-continue]"));
  expect(p.names()).toEqual(["popup_shown"]);
  p.save(note, "After breakfast");
  click(p.find("[data-lg-continue]"));
  vi.advanceTimersByTime(200);
  expect(p.events.at(-1)).toEqual({ name: POPUP_ENDED_EVENT, answers: { daily_routine: false, comment: "After breakfast" } });
});

it("dismisses an optional unanswered question and counts a restored answer on Continue", () => {
  const optional = { ...choice, required: false };
  const p = visit([optional], choiceMarkup + proceed);
  p.open();
  click(p.find("[data-lg-continue]"));
  vi.advanceTimersByTime(200);
  expect(p.names()).toEqual(["popup_shown", "popup_closed"]);
  p.save(optional, false);
  p.open();
  click(p.find("[data-lg-continue]"));
  vi.advanceTimersByTime(200);
  expect(p.names().slice(2)).toEqual(["popup_shown", "popup_converted", POPUP_ENDED_EVENT]);
  expect(p.events.at(-1)!.answers).toEqual({ daily_routine: false });
});

it("keeps a plain button's existing conversion, and a plain dismissal's existing end event", () => {
  const p = visit([], "<button id='details'>Details</button>" + proceed);
  p.open();
  click(p.find("#details"));
  expect(p.isOpen()).toBe(true);
  expect(p.names()).toEqual(["popup_shown", "popup_converted"]);
  click(p.find("[data-lg-continue]"));
  vi.advanceTimersByTime(200);
  expect(p.names()).toEqual(["popup_shown", "popup_converted", POPUP_ENDED_EVENT]);
  p.open();
  click(p.find("[data-lg-dyn-popup-x]"));
  vi.advanceTimersByTime(200);
  expect(p.names().slice(3)).toEqual(["popup_shown", "popup_closed"]);
  expect(p.engine.next).not.toHaveBeenCalled();
});
