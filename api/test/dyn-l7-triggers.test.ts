import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import type { PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { ACTION_CLOSE_POPUP, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import type { LgSectionConfig } from "../src/public/leadgen/runtime/state";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";

const paywall = "offer-screen";
const discount = "discount-popup";
const question = "plan-choice";
const storageKey = "lg-dyn-l7:test-quote";
const finePointer = "(hover: hover) and (pointer: fine)";
const now = Date.UTC(2026, 0, 1);
const ninetyDays = 90 * 24 * 60 * 60 * 1000;
const warn = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  warn.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  expect(warn.mock.calls).toEqual([]); // The real registry catches hook exceptions.
});

function rule(trigger: PopupRule["trigger"], fields: Partial<Omit<PopupRule, "trigger">> = {}): PopupRule {
  return { id: "offer", popup: discount, where: [paywall], once: true, ...fields, trigger };
}

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

interface VisitOptions {
  storage?: ReturnType<typeof memoryStorage>;
  denyStorage?: boolean;
  fine?: boolean;
  start?: number;
  quote?: string;
  answers?: Record<string, unknown>;
  timers?: Record<string, unknown>;
}

// Each visit loads the shipped registry and both L7 packs into a fresh page, with independent
// hooks and browser history. Only the supplied localStorage survives a reload.
async function visit(rules: PopupRule[], options: VisitOptions = {}) {
  const ids = ["welcome", paywall, discount, "terms-popup"];
  let current = options.start ?? 0;
  const sections: LgSectionConfig[] = ids.map((id, i) => ({
    section_public_id: id, section_index: i, headline: id, continue_mode: i === 1 ? "auto_advance" : "button",
    section_mapping_version: 1, address_validation_enabled: false, answer_mapping_version: "1",
    components: i === 1 ? [{ type: "TwoButtonYesNo", question_id: "choice", question_key: question, internal_field: "plan_tier", props: {} }] : [],
    ...(i >= 2 ? { display_mode: "popup" } : {}),
  }));
  const markup = ids.map((id, i) =>
    `<section data-lg-section data-lg-section-id="${id}" data-lg-index="${i}"${i === current ? "" : " hidden"}></section>`,
  ).join("");
  const document = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">${markup}</main></body></html>`), {
    createComment: () => new MiniNode("#comment", 8),
  });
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
    if (at < 0) throw new Error("Not a child");
    root.childNodes.splice(at, 1, child);
    child.parentNode = root;
    old.parentNode = null;
  } });
  const elements = root.querySelectorAll("[data-lg-section]");
  const events = new MiniNode("window");
  const history = {
    state: null as unknown,
    pushState: vi.fn((state: unknown, _title: string) => { history.state = state; }),
    back: vi.fn(),
  };
  const storage = options.storage ?? memoryStorage();
  const context = createContext({
    document, Element: MiniNode, HTMLElement: MiniNode, CSS: { escape: String }, Date, history,
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    matchMedia: (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" || (options.fine === true && query === finePointer) }),
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, console: { warn },
  });
  context.window = context;
  Object.defineProperty(context, "localStorage", { get() {
    if (options.denyStorage) throw new Error("Storage access denied");
    return storage;
  } });
  const runtime: LgDynRuntime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context);
  const emit = vi.fn<LgDynRuntime["emit"]>();
  const timers = options.timers ?? {};
  const vars = vi.fn((ref: string) => timers[ref]);
  runtime.vars = vars;
  runtime.emit = emit;
  const answers = options.answers ?? {};
  const next = vi.fn();
  const engine = {
    config: { sections, quote_id: options.quote ?? "test-quote", dyn: { quote: { popups: { rules } } } },
    current: () => current, sectionEl: (index: number) => elements[index], answers: () => answers, next,
  } as unknown as LgDynEngineApi;
  const register = vi.spyOn(runtime, "register");
  runInContext(LG_DYN_PACKS.l7!.js, context);
  runInContext(LG_DYN_PACKS["l7-triggers"]!.js, context);
  expect(register).toHaveBeenCalledExactlyOnceWith("l7", expect.any(Object));
  const boot = () => runtime.c("boot", engine);
  boot();
  // engine.ts installs this listener synchronously just AFTER dispatching boot.
  events.addEventListener("popstate", () => runtime.c("back"));
  async function show(index: number, beforeRender?: () => void) {
    current = index;
    beforeRender?.(); // Section defaults are recorded before showPageSections.
    for (const el of root.querySelectorAll("[data-lg-section]")) {
      const visible = Number(el.getAttribute("data-lg-index")) === index;
      if (el.hidden === visible) (el as MiniNode & { lgShow?: (visible: boolean) => void }).lgShow?.(visible);
      el.hidden = !visible;
    }
    await vi.advanceTimersByTimeAsync(0);
  }
  await show(current);

  const browserBack = async () => {
    history.state = null;
    const event = { type: "popstate", state: null, target: events };
    for (const listener of (events.listeners.get("popstate") ?? []).slice()) {
      listener(event as unknown as MiniEvent);
      await Promise.resolve(); // Native events can run microtasks between listeners.
    }
    await vi.advanceTimersByTimeAsync(0);
  };
  const visiblePopup = () => {
    const host = root.querySelector("[data-lg-dyn-popup-open]");
    const popup = host?.querySelector("[data-lg-section]");
    return popup && !popup.closest("[hidden]") ? popup.getAttribute("data-lg-section-id") : null;
  };
  const shown = () => emit.mock.calls.filter(([moment]) => moment === "popup_shown").map(([, props]) => props);
  const close = () => runtime.actions[ACTION_CLOSE_POPUP]!({});
  const leaveTop = (clientY: number) => {
    const event = { type: "mouseleave", clientY };
    document.root.fire(event.type, event);
  };
  return { runtime, boot, show, close, visiblePopup, shown, history, browserBack, leaveTop, document, elements, vars, timers, answers, next };
}

describe("L7 visitor pop-up rules", () => {
  it.each([
    { label: "scalar", filter: 0, answer: "0" },
    { label: "array membership", filter: false, answer: ["other", "false"] },
  ])("matches an after-answer $label on its screen and holds auto-advance in the same turn", async ({ filter, answer }) => {
    const h = await visit([rule({ kind: "after_answer", question, value: filter })]);
    h.runtime.c("answer", question, answer);
    expect(h.shown()).toEqual([]);
    await h.show(1);
    h.runtime.c("answer", "another-key", answer);
    h.runtime.c("answer", question, ["unrelated", "values"]);
    expect(h.visiblePopup()).toBeNull();
    h.runtime.c("answer", question, answer);
    expect(h.visiblePopup()).toBe(discount);
    expect(h.shown()).toEqual([{ popup: discount, source: "rule:offer", rule: "offer" }]);
    expect(h.runtime.c("beforeNext", 1)).toBe(false);
    h.close();
    expect(h.next).toHaveBeenCalledTimes(1);
  });

  it("matches unspecified screens, questions and values and never replaces an open pop-up", async () => {
    const h = await visit([
      rule({ kind: "after_answer", value: "open" }, { where: [], once: false }),
      rule({ kind: "after_answer", question: "terms" }, { id: "terms", popup: "terms-popup", where: [] }),
    ]);
    h.runtime.c("answer", "unrelated-field", "open");
    h.runtime.c("answer", "terms", 0);
    expect(h.shown().map(props => props.rule)).toEqual(["offer"]);
    expect(h.visiblePopup()).toBe(discount);
    h.close();
    h.runtime.c("answer", "terms", false);
    expect(h.visiblePopup()).toBe("terms-popup");
    h.close();
    h.runtime.c("answer", "any-key", "open");
    expect(h.shown().map(props => props.rule)).toEqual(["offer", "terms", "offer"]);
  });

  it("keeps an allowed default answer visible after the destination screen finishes rendering", async () => {
    const h = await visit([rule({ kind: "after_answer", question })]);
    await h.show(1, () => h.runtime.c("answer", question, "default"));
    expect(h.visiblePopup()).toBe(discount);
    expect(h.shown()).toHaveLength(1);
  });

  it("handles frame back only when it opens or closes a pop-up", async () => {
    const h = await visit([rule({ kind: "leave" })]);
    expect(h.runtime.c("back")).not.toBe(true);
    await h.show(1);
    expect(h.runtime.c("back")).toBe(true);
    expect(h.visiblePopup()).toBe(discount);
    expect(h.runtime.c("back")).toBe(true);
    expect(h.visiblePopup()).toBeNull();
    expect(h.runtime.c("back")).not.toBe(true);
  });

  it("re-arms the browser back guard after opening and closing, then lets the visitor leave", async () => {
    const h = await visit([rule({ kind: "leave" })], { start: 1 });
    const guard = [{ lgDynL7: 1 }, ""];
    expect(h.history.pushState.mock.calls).toEqual([guard]);
    await h.browserBack();
    expect(h.visiblePopup()).toBe(discount);
    expect(h.history.pushState.mock.calls).toEqual([guard, guard]);
    expect(h.history.back).not.toHaveBeenCalled();
    await h.browserBack();
    expect(h.visiblePopup()).toBeNull();
    expect(h.history.pushState.mock.calls).toEqual([guard, guard, guard]);
    expect(h.history.back).not.toHaveBeenCalled();
    await h.browserBack();
    expect(h.history.pushState).toHaveBeenCalledTimes(3);
    expect(h.history.back).toHaveBeenCalledTimes(1);
  });

  it("does not count a previous frame-back interaction as a handled browser back", async () => {
    const h = await visit([rule({ kind: "leave" })], { start: 1 });
    expect(h.runtime.c("back")).toBe(true);
    h.close();
    await vi.advanceTimersByTimeAsync(1);
    await h.browserBack();
    expect(h.history.pushState).toHaveBeenCalledTimes(1);
    expect(h.history.back).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])("opens only for a top-edge desktop exit on its screen (fine pointer %s)", async fine => {
    const h = await visit([rule({ kind: "leave" })], { fine });
    if (!fine) expect(h.document.root.listeners.get("mouseleave") ?? []).toHaveLength(0);
    h.leaveTop(-1);
    expect(h.visiblePopup()).toBeNull();
    await h.show(1);
    h.leaveTop(1);
    expect(h.visiblePopup()).toBeNull();
    h.leaveTop(0);
    expect(h.visiblePopup()).toBe(fine ? discount : null);
  });

  it("starts the screen timeout on entry and discards elapsed time on departure", async () => {
    const h = await visit([rule({ kind: "time_on_screen", seconds: 2 }, { once: false })]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.shown()).toEqual([]);
    await h.show(1);
    await vi.advanceTimersByTimeAsync(1500);
    await h.show(0);
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.shown()).toEqual([]);
    await h.show(1);
    await vi.advanceTimersByTimeAsync(1999);
    expect(h.visiblePopup()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(h.visiblePopup()).toBe(discount);
    h.close();
    await vi.advanceTimersByTimeAsync(2500);
    expect(h.shown()).toHaveLength(1); // The overlay's own enter/leave is not a screen visit.
  });

  it("polls the selected timer reference in seconds and requires a finite number at or below zero", async () => {
    const ref = "timer:offer";
    const h = await visit([rule({ kind: "timer_end", timer: ref })], { timers: { [ref]: 0 } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.vars).not.toHaveBeenCalled();
    h.timers[ref] = 0.2;
    await h.show(1);
    expect(h.vars).toHaveBeenCalledWith(ref);
    for (const value of [null, undefined, "0", false, NaN, -Infinity, Infinity, 0.001]) {
      h.timers[ref] = value;
      await vi.advanceTimersByTimeAsync(1000);
      expect(h.shown()).toEqual([]);
    }
    h.timers[ref] = 0;
    await vi.advanceTimersByTimeAsync(999);
    expect(h.visiblePopup()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(h.visiblePopup()).toBe(discount);
    h.close();
    h.vars.mockClear();
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.vars).not.toHaveBeenCalled();
  });

  it("checks a timer immediately on screen entry and on an answer between interval ticks", async () => {
    const ref = "timer:flash";
    const rules = [rule({ kind: "timer_end", timer: ref })];
    const expired = await visit(rules, { timers: { [ref]: -0.1 } });
    await expired.show(1);
    expect(expired.visiblePopup()).toBe(discount);
    const pending = await visit(rules, { start: 1, timers: { [ref]: 1 } });
    pending.timers[ref] = 0;
    pending.runtime.c("answer", question, "basic");
    expect(pending.visiblePopup()).toBe(discount);
  });

  it("reopens a repeatable timer rule when a renewed timer ends", async () => {
    const ref = "timer:renewal";
    const h = await visit([rule({ kind: "timer_end", timer: ref }, { once: false })], { start: 1, timers: { [ref]: 2 } });
    h.timers[ref] = 0;
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.visiblePopup()).toBe(discount);
    h.close();
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.shown()).toHaveLength(1);
    h.timers[ref] = 2;
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.visiblePopup()).toBeNull();
    h.timers[ref] = -1;
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.visiblePopup()).toBe(discount);
    expect(h.shown()).toHaveLength(2);
  });

  const customer = { kind: "condition", condition: { when: "is_customer", op: "eq", value: true } } as const;
  it("polls conditions and timers on one interval and stops when both once rules have fired", async () => {
    const h = await visit([
      rule({ kind: "timer_end", timer: "timer:sale" }, { id: "sale" }),
      rule(customer),
    ], { timers: { "timer:sale": 10 }, answers: { is_customer: true } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.visiblePopup()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    h.answers.is_customer = false;
    await h.show(1);
    expect(vi.getTimerCount()).toBe(1);
    h.answers.is_customer = true;
    await vi.advanceTimersByTimeAsync(999);
    expect(h.visiblePopup()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(h.visiblePopup()).toBe(discount);
    h.close();
    h.timers["timer:sale"] = 0;
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.shown().map(p => p.rule)).toEqual(["offer", "sale"]);
    h.close();
    await vi.advanceTimersByTimeAsync(1000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("evaluates grouped conditions against internal fields on answers and fires only on a new true edge", async () => {
    const condition = { match: "all", conditions: [customer.condition, { when: "plan_tier", op: "eq", value: "plus" }] };
    const h = await visit([rule({ kind: "condition", condition }, { once: false })],
      { start: 1, answers: { is_customer: "true", [question]: "plus" } });
    expect(h.visiblePopup()).toBeNull();
    h.answers.plan_tier = "plus";
    h.runtime.c("answer", question, "plus");
    expect(h.visiblePopup()).toBe(discount);
    h.close();
    await vi.advanceTimersByTimeAsync(2500);
    h.runtime.c("answer", question, "plus");
    await h.show(0);
    await h.show(1);
    expect(h.shown()).toHaveLength(1);
    h.answers.plan_tier = "basic";
    h.runtime.c("answer", question, "basic");
    h.answers.plan_tier = "plus";
    h.runtime.c("answer", question, "plus");
    expect(h.shown()).toHaveLength(2);
  });

  it("opens a true condition on first arrival and waits for a fresh edge after reload", async () => {
    const storage = memoryStorage();
    const rules = [rule(customer, { once: false })];
    const first = await visit(rules, { start: 1, storage, answers: { is_customer: true } });
    expect(first.visiblePopup()).toBe(discount);
    first.close();
    const again = await visit(rules, { start: 1, storage, answers: { is_customer: true } });
    expect(again.shown()).toEqual([]);
    again.answers.is_customer = false;
    again.runtime.c("answer", "customer-key", false);
    again.answers.is_customer = true;
    again.runtime.c("answer", "customer-key", true);
    expect(again.visiblePopup()).toBe(discount);
  });

  it("keeps a manual rule idle and opens the referenced section from the button action", async () => {
    const h = await visit([rule({ kind: "manual" })], { fine: true });
    for (const index of [0, 1]) {
      await h.show(index);
      h.runtime.c("answer", question, "chosen");
      expect(h.runtime.c("back")).not.toBe(true);
      h.leaveTop(-1);
      await vi.advanceTimersByTimeAsync(2000);
      expect(h.shown()).toEqual([]);
    }
    expect(h.history.pushState).not.toHaveBeenCalled();
    h.runtime.actions[ACTION_OPEN_POPUP]!({ section: discount });
    expect(h.visiblePopup()).toBe(discount);
    expect(h.shown()).toEqual([{ popup: discount, source: "button", rule: undefined }]);
  });

  it("retains shown rule ids per quote across visits, expiring and dropping only entries older than 90 days", async () => {
    const rules = [rule({ kind: "after_answer" }, { where: [] })];
    const storage = memoryStorage();
    const first = await visit(rules, { storage });
    first.runtime.c("answer", question, true);
    first.close();
    first.runtime.c("answer", question, false);
    expect(first.shown()).toHaveLength(1);
    expect(JSON.parse(storage.getItem(storageKey)!)).toEqual({ offer: now });

    vi.setSystemTime(now + ninetyDays);
    const repeat = await visit(rules, { storage });
    repeat.runtime.c("answer", question, true);
    expect(repeat.shown()).toEqual([]);
    const other = await visit(rules, { storage, quote: "other-quote" });
    other.runtime.c("answer", question, true);
    expect(other.visiblePopup()).toBe(discount);

    storage.setItem(storageKey, JSON.stringify({ offer: now, recent: Date.now() }));
    vi.setSystemTime(now + ninetyDays + 1);
    const expired = await visit(rules, { storage });
    expect(JSON.parse(storage.getItem(storageKey)!)).toEqual({ recent: now + ninetyDays });
    expired.runtime.c("answer", question, true);
    expect(expired.visiblePopup()).toBe(discount);
    expect(JSON.parse(storage.getItem(storageKey)!)).toEqual({ offer: Date.now(), recent: now + ninetyDays });
  });

  it.each(["access denied", "write quota"])("remembers once rules in memory when storage fails (%s)", async failure => {
    const storage = memoryStorage();
    storage.setItem = () => { throw new Error("Quota exceeded"); };
    const h = await visit([rule({ kind: "after_answer" }, { where: [] })],
      { storage, denyStorage: failure === "access denied" });
    h.runtime.c("answer", question, "first");
    expect(h.visiblePopup()).toBe(discount);
    h.close();
    h.boot();
    h.runtime.c("answer", question, "second");
    expect(h.visiblePopup()).toBeNull();
    expect(h.shown()).toHaveLength(1);
  });

  it("respects another open tab's once rule and retains both tabs' shown ids", async () => {
    const rules = [
      rule({ kind: "after_answer", question: "offer" }),
      rule({ kind: "after_answer", question: "terms" }, { id: "terms", popup: "terms-popup" }),
    ];
    const storage = memoryStorage();
    const first = await visit(rules, { storage, start: 1 });
    const second = await visit(rules, { storage, start: 1 });
    first.runtime.c("answer", "offer", true);
    expect(first.visiblePopup()).toBe(discount);
    first.close();
    second.runtime.c("answer", "offer", true);
    expect(second.shown()).toEqual([]);
    second.runtime.c("answer", "terms", true);
    expect(second.visiblePopup()).toBe("terms-popup");
    expect(JSON.parse(storage.getItem(storageKey)!)).toEqual({ offer: now, terms: now });
    first.runtime.c("answer", "terms", true);
    expect(first.shown().map(p => p.rule)).toEqual(["offer"]);
  });

  it("does not consume the back press or the once rule when its target cannot be opened", async () => {
    const storage = memoryStorage();
    const h = await visit([rule({ kind: "leave" })], { start: 1, storage });
    const target = h.elements[2]!;
    const parent = target.parentNode!;
    parent.removeChild(target);
    expect(h.runtime.c("back")).not.toBe(true);
    expect(h.shown()).toEqual([]);
    expect(JSON.parse(storage.getItem(storageKey) ?? "{}")).not.toHaveProperty("offer");
    expect(warn).toHaveBeenCalledExactlyOnceWith(`Pop-up section "${discount}" was not delivered.`);
    warn.mockClear();
    parent.appendChild(target);
    expect(h.runtime.c("back")).toBe(true);
    expect(h.visiblePopup()).toBe(discount);
  });
});

describe("G-E split leave triggers and once per screen visit", () => {
  it("opens a desktop-pointer rule on a top-edge exit only, never on back, and leaves browser history alone", async () => {
    const h = await visit([rule({ kind: "leave_pointer" })], { fine: true, start: 1 });
    expect(h.history.pushState).not.toHaveBeenCalled();
    expect(h.runtime.c("back")).not.toBe(true);
    await h.browserBack();
    expect(h.visiblePopup()).toBeNull();
    h.leaveTop(0);
    expect(h.visiblePopup()).toBe(discount);
  });

  it("never opens a desktop-pointer rule on a touch screen", async () => {
    const h = await visit([rule({ kind: "leave_pointer" })], { fine: false, start: 1 });
    expect(h.document.root.listeners.get("mouseleave") ?? []).toHaveLength(0);
    h.leaveTop(0);
    expect(h.visiblePopup()).toBeNull();
  });

  it("opens a presses-back rule on frame and browser back, never on a desktop top-edge exit", async () => {
    const h = await visit([rule({ kind: "back_press" }, { once: false })], { fine: true, start: 1 });
    expect(h.document.root.listeners.get("mouseleave") ?? []).toHaveLength(0);
    h.leaveTop(0);
    expect(h.visiblePopup()).toBeNull();
    expect(h.history.pushState.mock.calls).toEqual([[{ lgDynL7: 1 }, ""]]);
    expect(h.runtime.c("back")).toBe(true);
    expect(h.visiblePopup()).toBe(discount);
    h.close();
    await h.browserBack();
    expect(h.visiblePopup()).toBe(discount);
    expect(h.history.back).not.toHaveBeenCalled();
  });

  it("keeps each split rule to its own event when both are on one quote", async () => {
    const h = await visit([
      rule({ kind: "leave_pointer" }, { once: false }),
      rule({ kind: "back_press" }, { id: "back", popup: "terms-popup", once: false }),
    ], { fine: true, start: 1 });
    h.leaveTop(0);
    expect(h.visiblePopup()).toBe(discount);
    h.close();
    expect(h.runtime.c("back")).toBe(true);
    expect(h.visiblePopup()).toBe("terms-popup");
    expect(h.shown().map(props => props.rule)).toEqual(["offer", "back"]);
  });

  it("opens a once-per-screen-visit rule again only after the visitor leaves and returns to the screen", async () => {
    const storage = memoryStorage();
    const rules = [rule({ kind: "after_answer" }, { once: "screen_visit" })];
    const h = await visit(rules, { storage, start: 1 });
    h.runtime.c("answer", question, "first");
    expect(h.visiblePopup()).toBe(discount);
    h.close();
    h.runtime.c("answer", question, "second");
    expect(h.visiblePopup()).toBeNull();
    await h.show(0);
    h.runtime.c("answer", question, "elsewhere");
    expect(h.visiblePopup()).toBeNull();
    await h.show(1);
    h.runtime.c("answer", question, "third");
    expect(h.visiblePopup()).toBe(discount);
    expect(h.shown()).toHaveLength(2);
    expect(storage.getItem(storageKey)).toBeNull();
    const reload = await visit(rules, { storage, start: 1 });
    reload.runtime.c("answer", question, "again");
    expect(reload.visiblePopup()).toBe(discount);
  });

  it("counts a once-per-screen-visit desktop exit once per visit to the screen", async () => {
    const h = await visit([rule({ kind: "leave_pointer" }, { once: "screen_visit" })], { fine: true, start: 1 });
    h.leaveTop(0);
    h.close();
    h.leaveTop(0);
    expect(h.shown()).toHaveLength(1);
    await h.show(0);
    await h.show(1);
    h.leaveTop(0);
    expect(h.shown()).toHaveLength(2);
  });
});

import { newPopupScript } from "../src/admin/leadgen/studio/new-popup";
import { runInNewContext } from "node:vm";
it("lets Back leave after one dismissal of a menu-created rule per visit", async () => {
  const store = runInNewContext(newPopupScript.slice(newPopupScript.indexOf("function storeRule("),newPopupScript.indexOf("function giveRule("))+"storeRule", {
    hasRule:async()=>({rules:[]}), kinds:{scratch:{}}, settings:()=>"", request:async (_url:string,_method:string,body:any)=>body.rules[0],
  });
  const created = await store("scratch",{id:discount},1);
  const h = await visit([{...created, trigger:{kind:"back_press"}}], {start:1});
  for (let i=0; i<2; i++) {
    expect(h.runtime.c("back")).toBe(true);
    expect(h.visiblePopup()).toBe(discount);
    h.close();
    expect(h.runtime.c("back")).toBeFalsy();
    expect(h.visiblePopup()).toBeNull();
    await h.show(0);
    await h.show(1);
  }
  expect(created.if_another_open).toBe("wait_then_open");
});
