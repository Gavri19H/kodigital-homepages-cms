import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import type { PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { ACTION_CLOSE_POPUP, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { visibleSectionIndexes } from "../src/public/leadgen/runtime/dependencies";
import type { LgComponentConfig, LgConditional, LgSectionConfig } from "../src/public/leadgen/runtime/state";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";

// Load the browser renderer in the same Node DOM environment as the runtime suites.
const renderModule = "../src/public/leadgen/runtime/render";
let render: {
  sectionElementAt(root: MiniNode, index: number): MiniNode | null;
  showPageSections(root: MiniNode, indices: number[]): MiniNode[];
};
beforeAll(async () => { render = await import(/* @vite-ignore */ renderModule); });
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const question = { when: "membership", op: "eq", value: "member" } as const;
const ready = { when: "dyn:test:ready", op: "eq", value: true } as const;
const details = { match: "any", conditions: [ready, question] };
const allowed = { when: "offer", op: "eq", value: true } as const;
const gate = { when: "dyn:l7:gate", op: "eq", value: true };
const openHost = ".lg-dyn-popup-host[data-lg-dyn-popup-open]";
const popupMarkup = `
  <div data-lg-question="survey" hidden><button>Survey</button></div>
  <p data-lg-node="details" hidden>Thanks for sharing!</p>
  <a id="terms" href="#terms">Terms</a>
  <button id="apply"><span>Apply offer</span></button>
  <button data-lg-dyn-close>Dismiss</button>
  <button data-question-id="go" data-lg-continue hidden><span>Continue</span></button>`;

function sections(): LgSectionConfig[] {
  const parts: LgComponentConfig[] = [
    { type: "FreeTextQuestion", question_id: "survey", props: {}, conditional: question },
    { type: "TextBlock", question_id: "details", props: {}, conditional: details as unknown as LgConditional },
    { type: "ContinueButton", question_id: "go", props: {}, conditional: allowed },
  ];
  return ["start", "notice", "next", "empty", "end"].map((id, index) => ({
    section_public_id: id, section_index: index, headline: id, continue_mode: "button",
    address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "1",
    components: id === "notice" ? parts : [], ...(id === "notice" || id === "empty" ? { display_mode: "popup" } : {}),
  }));
}

// MiniNode supplies selectors, attributes and tree moves. Add comment replacement,
// focus and capture listeners locally. A click keeps its path even if L7 moves the section.
function popupDocument(config: LgSectionConfig[], fallback: boolean) {
  const markup = config.map((section, i) => `<section data-lg-section data-lg-index="${i}"
    data-lg-section-id="${section.section_public_id}"${i ? " hidden" : ""}>
    ${i === 0 ? '<button id="opener">Open</button>' : i === 1 ? popupMarkup : ""}
  </section>`).join("");
  const doc = Object.assign(miniDocument(`<html><head></head><body><main id="${fallback ? "frame" : "lg-funnel-root"}">
    <article>${markup}</article><footer></footer></main></body></html>`), {
    activeElement: null as MiniNode | null,
    focusOptions: undefined as { preventScroll?: boolean } | undefined,
    createComment: () => new MiniNode("#comment", 8),
  });
  function wire(el: MiniNode) {
    return Object.assign(el, {
      dataset: {}, tabIndex: ["A", "BUTTON", "INPUT"].includes(el.tagName) ? 0 : -1,
      focus: (options?: { preventScroll?: boolean }) => { doc.activeElement = el; doc.focusOptions = options; },
      remove: () => el.parentNode?.removeChild(el),
      replaceChild(child: MiniNode, old: MiniNode) {
        child.parentNode?.removeChild(child);
        const at = el.childNodes.indexOf(old);
        if (at < 0) throw new Error("Missing child");
        el.childNodes.splice(at, 1, child);
        old.parentNode = null;
        child.parentNode = el;
        return old;
      },
      addEventListener(type: string, listener: (event: MiniEvent) => void, capture = false) {
        MiniNode.prototype.addEventListener.call(el, capture ? "capture:" + type : type, listener);
      },
    });
  }
  doc.root.all().forEach(wire);
  doc.createElement = tag => wire(new MiniNode(tag));
  doc.readyState = "loading";
  return doc;
}

function click(target: MiniNode) {
  const path: MiniNode[] = [];
  for (let el: MiniNode | null = target; el; el = el.parentNode) path.push(el);
  let stopped = false;
  const event: MiniEvent = {
    type: "click", target, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped = true; },
  };
  for (const [phase, nodes] of [["capture:click", path.slice().reverse()], ["click", path]] as const) {
    for (const el of nodes) {
      for (const listener of el.listeners.get(phase) ?? []) listener(event);
      if (stopped) return;
    }
  }
}

interface Options {
  late?: boolean;
  fallback?: boolean;
  reduced?: boolean;
  // T5 G12: the viewport width the pop-up sees (default narrow).
  width?: number;
  theme?: Record<string, string>;
  rules?: PopupRule[];
  flow?: { screens: { section: string; background: string; background_role: string }[] };
}

function page({ late = false, fallback = false, reduced = false, width = 390, theme = {}, rules, flow }: Options = {}) {
  const config = sections();
  const document = popupDocument(config, fallback);
  const root = document.querySelector("main")!;
  const el = (index: number) => render.sectionElementAt(root, index)!;
  const answers = { membership: "guest", ready: true, offer: true, "dyn:l7:gate": true };
  const getComputedStyle = vi.fn((element: MiniNode) => ({
    getPropertyValue: (name: string) => theme[name.replace(/^--lg-dyn-popups-/, "")] ?? "",
    animationDuration: element.style.animationDuration ?? "0.2s",
  }));
  const window = {
    setTimeout, clearTimeout, setInterval, clearInterval,
    matchMedia: (query: string) => {
      const min = /^\(min-width: (\d+)px\)$/.exec(query);
      return { matches: min ? width >= Number(min[1]) : reduced && query === "(prefers-reduced-motion: reduce)" };
    },
  };
  const sandbox = createContext({ document, window, getComputedStyle, Element: MiniNode, HTMLElement: MiniNode, CSS: { escape: String } });
  const runtime: LgDynRuntime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("window", window);
  const emit = vi.fn<LgDynRuntime["emit"]>();
  runtime.emit = emit;
  const enter = vi.fn(), leave = vi.fn();
  runtime.register("probe", { screenEnter: enter, screenLeave: leave, ruleValue: field => field === ready.when ? answers.ready : undefined });
  let current = late ? 1 : 0;
  function show(index: number) {
    current = index;
    render.showPageSections(root, [index]);
  }
  const visible = () => visibleSectionIndexes(config, answers);
  const next = vi.fn(() => {
    if (runtime.c("beforeNext", current) === false) return;
    const to = visible().find(i => i > current);
    if (to !== undefined) show(to);
  });
  const api = {
    config: { sections: config, quote_id: "popup-test", dyn: (rules || flow) && { quote: { popups: rules && { rules }, flow } } },
    current: () => current, sectionEl: el, answers: () => answers, next, goTo: show,
  };
  const boot = () => runtime.c("boot", api as unknown as LgDynEngineApi);
  const open = (section = "notice", via?: string) => runtime.actions[ACTION_OPEN_POPUP]!({ section, via });
  const close = (arg?: unknown) => runtime.actions[ACTION_CLOSE_POPUP]!(arg);
  const find = (selector: string) => document.querySelector(selector)!;
  return { sandbox, config, document, root, el, runtime, getComputedStyle, emit, enter, leave, answers, next, show, visible, boot, open, close, find };
}

function visit(options: Options = {}) {
  const h = page(options);
  const register = vi.spyOn(h.runtime, "register");
  if (options.late) {
    h.show(1);
    h.boot();
  }
  runInContext(LG_DYN_PACKS.l7!.js, h.sandbox);
  if (options.rules) runInContext(LG_DYN_PACKS["l7-triggers"]!.js, h.sandbox);
  if (!options.late) h.boot();
  expect(register).toHaveBeenCalledWith("l7", expect.any(Object));
  h.enter.mockClear();
  h.leave.mockClear();
  return h;
}

describe("L7 pop-up pages", () => {
  it.each([false, true])("gates populated and empty pages in the engine config (late registration: %s)", late => {
    const h = visit({ late });
    expect(h.runtime.c("ruleValue", gate.when)).toBe(false);
    expect(h.runtime.c("ruleValue", "unowned")).toBeUndefined();
    expect(h.config[1]!.components.map(c => c.conditional)).toEqual([question, details, allowed].map(original => ({
      match: "all", conditions: [gate, original],
    })));
    expect(h.config[3]!.components).toEqual([{
      type: "lg-dyn-l7-gate", question_id: "lg-dyn-l7-gate", props: {}, conditional: { match: "all", conditions: [gate] },
    }]);
    expect(h.config[0]!.components).toEqual([]);
    expect(h.el(1).hidden).toBe(true);
    expect(h.visible()).toEqual([0, 2, 4]);
    expect(h.visible().find(i => i > 0)).toBe(2);
    h.boot();
    expect(h.config[3]!.components).toHaveLength(1);
    expect(h.emit).not.toHaveBeenCalled();
  });

  it("evaluates original question, node and Continue conditions with the current answers on each open", () => {
    const h = visit();
    h.open();
    expect(h.find("[data-lg-question]").hidden).toBe(true);
    expect(h.find("[data-lg-node]").hidden).toBe(false);
    expect(h.find("[data-lg-continue]").hidden).toBe(false);
    expect(h.visible()).toEqual([0, 2, 4]);
    h.close();
    vi.advanceTimersByTime(200);
    expect(h.find("[data-lg-node]").hidden).toBe(true);
    expect(h.find("[data-lg-continue]").hidden).toBe(true);
    h.answers.membership = "member";
    h.answers.ready = false;
    h.answers.offer = false;
    h.open();
    expect(h.find("[data-lg-question]").hidden).toBe(false);
    expect(h.find("[data-lg-node]").hidden).toBe(false);
    expect(h.find("[data-lg-continue]").hidden).toBe(true);
    h.close();
    vi.advanceTimersByTime(200);
    h.answers.membership = "guest";
    h.open();
    expect(h.find("[data-lg-node]").hidden).toBe(true);
  });

  // W2-C (2): walk P1 at 1280 opened scrolled 198 px down its own scroll box (focus jumped to a lower control).
  it("focuses the first control without scrolling a tall sheet past its headline", () => {
    const h = visit({ theme: { shape: "sheet" } });
    h.open("notice", "pointer");
    expect(h.document.activeElement).toBe(h.find("#terms"));
    expect(h.document.focusOptions).toEqual({ preventScroll: true });
  });

  it("moves the section into a themed sheet and restores its position, focus, scroll and inline styles after 200 ms", () => {
    const theme = { shape: "sheet", corner: "small", shadow: "strong", backdrop: "0" };
    const h = visit({ theme });
    const el = h.el(1), parent = el.parentNode!, position = parent.childNodes.indexOf(el);
    const originalNodes = parent.childNodes.slice();
    const opener = h.find("#opener");
    opener.focus();
    h.document.body!.style.overflow = "auto";
    el.style.borderRadius = "1px";
    el.style.boxShadow = "none";
    h.open("notice", "link");
    const host = h.find(openHost);
    expect(host).toBe(h.root.children.at(-1));
    expect(host.classList.contains("lg-dyn-popup--sheet")).toBe(true);
    expect(host.getAttribute("role")).toBe("dialog");
    expect(host.getAttribute("aria-modal")).toBe("true");
    expect(el.parentNode).toBe(host);
    expect(el.hidden).toBe(false);
    expect(parent.childNodes[position]!.nodeType).toBe(8);
    expect(el.style.borderRadius).toBe("var(--lg-radius-sm) var(--lg-radius-sm) 0 0");
    expect(el.style.boxShadow).toBe("var(--lg-shadow-xl)");
    expect(h.find(".lg-dyn-popup-backdrop").style.backgroundColor).toBe("color-mix(in srgb, var(--lg-dyn-ink-backdrop,var(--lg-dyn-role-text_primary, #000)) 0%, transparent)"); // theme ink backdrop (contract A1, L8a-04b)
    expect(h.find("[data-lg-dyn-popup-x]").getAttribute("aria-label")).toBe("Close");
    expect(h.document.activeElement).toBe(h.find("#terms"));
    expect(h.document.body!.style.overflow).toBe("hidden");
    expect(h.enter).toHaveBeenCalledExactlyOnceWith(1, h.config[1], el);
    expect(h.emit).toHaveBeenCalledExactlyOnceWith("popup_shown", { popup: "notice", rule: undefined, source: "link" });
    expect(h.getComputedStyle).toHaveBeenCalledExactlyOnceWith(h.document.documentElement);
    h.close();
    vi.advanceTimersByTime(199);
    expect(el.parentNode).toBe(host);
    vi.advanceTimersByTime(1);
    expect(parent.childNodes).toEqual(originalNodes);
    expect(el.hidden).toBe(true);
    expect(el.style).toMatchObject({ borderRadius: "1px", boxShadow: "none" });
    expect(host.children).toEqual([]);
    expect(h.document.activeElement).toBe(opener);
    expect(h.document.body!.style.overflow).toBe("auto");
    expect(h.leave).toHaveBeenCalledExactlyOnceWith(1, h.config[1]);
    theme.shape = "card";
    h.open();
    expect(h.find(openHost)).toBe(host);
    expect(host.classList.contains("lg-dyn-popup--card")).toBe(true);
    expect(h.document.querySelectorAll("#lg-dyn-l7")).toHaveLength(1);
    expect(h.getComputedStyle.mock.calls).toEqual([[h.document.documentElement], [host], [h.document.documentElement]]);
  });

  it("uses the theme motion duration for each animation and waits for the resolved close duration", () => {
    const h = visit({ theme: { backdrop: "37" } });
    h.open();
    const host = h.find(openHost);
    const css = h.find("#lg-dyn-l7").textContent;
    for (const [name, fallback] of [["card-in", 200], ["sheet-in", 350], ["out", 200]]) {
      expect(css).toContain(`animation:lg-dyn-l7-${name} var(--lg-dyn-motion-ms, ${fallback}ms)`);
    }
    expect(h.find(".lg-dyn-popup-backdrop").style.backgroundColor).toBe("color-mix(in srgb, var(--lg-dyn-ink-backdrop,var(--lg-dyn-role-text_primary, #000)) 37%, transparent)"); // theme ink backdrop (contract A1, L8a-04b)
    host.style.animationDuration = "0.6s";
    h.close();
    vi.advanceTimersByTime(599);
    expect(h.el(1).parentNode).toBe(host);
    expect(h.leave).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(h.el(1).hidden).toBe(true);
    expect(h.leave).toHaveBeenCalledExactlyOnceWith(1, h.config[1]);
  });

  it("reserves space beside card and sheet content for the full close target, including on an empty section", () => {
    const h = visit();
    h.open("empty");
    const css = h.find("#lg-dyn-l7").textContent;
    const panel = css.match(/\.lg-dyn-popup-host:not\(\.lg-dyn-popup--toast\) > \[data-lg-section\] \{([^}]+)\}/)![1];
    expect(panel).toContain("padding-inline-end:2.75rem");
    expect(panel).toContain("min-block-size:2.75rem");
    expect(panel).not.toMatch(/padding-(?:top|block-start)/);
    expect(css).toMatch(/\[data-lg-dyn-popup-x\]\s*\{[^}]*inset-inline-end:0;[^}]*width:2\.75rem; height:2\.75rem;/);
    click(h.find('[aria-label="Close"]'));
    vi.advanceTimersByTime(200);
    expect(h.el(3).hidden).toBe(true);
  });

  it.each(["x", "backdrop", "escape", "back"])("closes once on %s", reason => {
    const h = visit();
    h.open();
    if (reason === "back") expect(h.runtime.c("back")).toBe(true);
    if (reason === "escape") h.document.root.fire("keydown", { key: "Escape" });
    if (reason === "x") click(h.find("[data-lg-dyn-popup-x]"));
    if (reason === "backdrop") click(h.find(".lg-dyn-popup-backdrop"));
    h.close();
    vi.advanceTimersByTime(200);
    expect(h.find(openHost)).toBeNull();
    expect(h.el(1).hidden).toBe(true);
    expect(h.runtime.c("back")).toBeUndefined();
    expect(h.leave).toHaveBeenCalledTimes(1);
    expect(h.emit.mock.calls).toEqual([
      ["popup_shown", { popup: "notice", source: "button", rule: undefined }],
      ["popup_closed", { popup: "notice", source: "button", reason }], // contract B21, L7b-19
    ]);
    expect(h.next).not.toHaveBeenCalled();
  });

  it("holds auto-advance after the answer hook and resumes exactly once on dismissal", () => {
    const h = visit();
    h.runtime.register("on-answer", { answer: () => h.open("notice", "answer") });
    h.runtime.c("answer", "membership", "member");
    expect(h.runtime.c("beforeNext", 0)).toBe(false);
    expect(h.runtime.c("beforeNext", 0)).toBe(false);
    click(h.find("[data-lg-dyn-popup-x]"));
    h.close();
    vi.runAllTimers();
    expect(h.next).toHaveBeenCalledTimes(1);
    expect(h.el(2).hidden).toBe(false);
    expect(h.el(4).hidden).toBe(true);
    expect(h.runtime.c("beforeNext", 2)).toBeUndefined();
  });

  it("converts a sheet Continue during capture and lets the root advance the underlying screen", () => {
    const h = visit({ theme: { shape: "sheet" } });
    h.open();
    expect(h.runtime.c("beforeNext", 0)).toBe(false);
    const rootClick = vi.fn((event: MiniEvent) => {
      expect(event.defaultPrevented).toBe(false);
      expect(event.target.closest("[data-lg-continue]")).toBeTruthy();
      expect(h.find(openHost)).toBeNull();
      expect(h.runtime.c("beforeNext", 0)).toBeUndefined();
      // contract B21, L7b-19
      expect(h.emit).toHaveBeenCalledWith("popup_converted", { popup: "notice", source: "button" });
      h.show(2);
    });
    h.root.addEventListener("click", rootClick);
    click(h.find("[data-lg-continue] span"));
    vi.runAllTimers();
    // contract A20, L6a-11
    expect(rootClick).not.toHaveBeenCalled();
    expect(h.el(2).hidden).toBe(false);
    expect(h.next).toHaveBeenCalledTimes(1);
    expect(h.leave.mock.calls.filter(([i]) => i === 1)).toEqual([[1, h.config[1]]]);
    // X3 P6: a converted pop-up reports the conversion only (live: Claim sends converted, never dismissed).
    expect(h.emit.mock.calls.map(([name]) => name)).toEqual(["popup_shown", "popup_converted", "lg-dyn-popup-ended"]);
    // contract B21, L7b-19
    expect(h.emit).toHaveBeenLastCalledWith("lg-dyn-popup-ended", { popup: "notice", source: "button", reason: "continue" });
  });

  it("counts a button before its action stops propagation and deduplicates later taps and close conversions", () => {
    const h = visit();
    h.open();
    click(h.find("[data-lg-dyn-close]"));
    expect(h.emit).toHaveBeenCalledTimes(1);
    const action = vi.fn((event: MiniEvent) => {
      // contract B21, L7b-19
      expect(h.emit).toHaveBeenLastCalledWith("popup_converted", { popup: "notice", source: "button" });
      event.stopPropagation();
    });
    h.find("#apply").addEventListener("click", action);
    const rootClick = vi.fn();
    h.root.addEventListener("click", rootClick);
    click(h.find("#apply span"));
    expect(action).toHaveBeenCalledTimes(1);
    expect(rootClick).not.toHaveBeenCalled();
    click(h.find("#terms"));
    h.close({ section: "notice", converted: true });
    vi.runAllTimers();
    expect(h.emit.mock.calls.map(([moment]) => moment)).toEqual(["popup_shown", "popup_converted", "lg-dyn-popup-ended"]);
  });

  it("targets actions by public id and converts an explicit close once per open", () => {
    const h = visit();
    const warn = vi.fn();
    h.sandbox.console = { warn };
    h.close({ converted: true });
    h.open("unknown");
    h.open("next");
    h.runtime.actions[ACTION_OPEN_POPUP]!(undefined);
    h.runtime.actions[ACTION_OPEN_POPUP]!({ section: { other: "unrelated data" } });
    expect(h.emit).not.toHaveBeenCalled();
    h.runtime.actions[ACTION_OPEN_POPUP]!({ section: "notice", source: "rule" });
    h.open();
    h.open("start");
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("unknown"));
    h.close({ section: "empty", converted: true });
    expect(h.emit).toHaveBeenCalledExactlyOnceWith("popup_shown", { popup: "notice", source: "rule", rule: undefined });
    h.close({ section: "notice", converted: true });
    h.close({ converted: true });
    vi.runAllTimers();
    h.runtime.actions[ACTION_OPEN_POPUP]!({ section: "notice", via: "link", source: "button" });
    click(h.find("#terms"));
    // contract B21, L7b-19
    expect(h.emit.mock.calls).toEqual([
      ["popup_shown", { popup: "notice", source: "rule", rule: undefined }], ["popup_converted", { popup: "notice", source: "rule" }],
      ["lg-dyn-popup-ended", { popup: "notice", source: "rule", reason: "action" }],
      ["popup_shown", { popup: "notice", source: "link", rule: undefined }], ["popup_converted", { popup: "notice", source: "link" }],
    ]);
  });

  it("reports an undelivered target once across repeated polls and again for a direct action", async () => {
    const h = visit({ rules: [{ id: "guest-offer", popup: "offer-not-delivered", where: ["start"], once: false,
      trigger: { kind: "condition", condition: { when: "membership", op: "eq", value: "guest" } },
    }] });
    const warn = vi.fn();
    h.sandbox.console = { warn };
    await vi.advanceTimersByTimeAsync(3000);
    expect(warn).toHaveBeenCalledExactlyOnceWith('Pop-up section "offer-not-delivered" was not delivered.');
    warn.mockClear();
    h.open("offer-not-delivered");
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("offer-not-delivered"));
    expect(h.find(openHost)).toBeNull();
    expect(h.emit).not.toHaveBeenCalled();
  });

  it("exposes open, close and isOpen to a rule and includes its id in the shown moment", async () => {
    const h = page();
    const warn = vi.fn();
    vi.stubGlobal("console", { ...console, warn });
    for (const key of ["document", "getComputedStyle", "HTMLElement", "Element"]) vi.stubGlobal(key, h.sandbox[key]);
    const popupModule = "../src/public/leadgen/dynamic/l7/client/popup";
    const { open, close, isOpen, popupHooks } = await import(/* @vite-ignore */ popupModule);
    h.runtime.register("l7", popupHooks);
    const detached = h.el(3);
    detached.parentNode!.removeChild(detached);
    h.show(4);
    h.boot();
    expect(isOpen()).toBe(false);
    expect(h.el(4).hidden).toBe(false);
    expect(open("missing", "button")).toBe(false);
    expect(open("next", "button")).toBe(false);
    expect(open("empty", "button")).toBe(false);
    expect(warn.mock.calls).toEqual([[expect.stringContaining("missing")], [expect.stringContaining("empty")]]);
    expect(open("notice", "answer", "welcome-members")).toBe(true);
    expect(open("notice", "button")).toBe(false);
    expect(isOpen()).toBe(true);
    expect(h.emit).toHaveBeenCalledExactlyOnceWith("popup_shown", { popup: "notice", rule: "welcome-members", source: "answer" });
    close("back");
    expect(isOpen()).toBe(false);
    vi.advanceTimersByTime(200);
    // contract B21, L7b-19
    expect(h.emit).toHaveBeenLastCalledWith("popup_closed", { popup: "notice", rule: "welcome-members", source: "answer", reason: "back" });
  });

  it("carries the triggering rule through a conversion and replacement by a button-opened pop-up", () => {
    const h = visit({ rules: [{
      id: "welcome-members", popup: "notice", where: ["start"], once: true,
      trigger: { kind: "after_answer", question: "membership", value: "member" },
    }] });
    h.runtime.c("answer", "membership", "member");
    click(h.find("#apply span"));
    h.open("empty");
    h.close({ converted: true });
    vi.advanceTimersByTime(200);
    // contract B21, L7b-19
    expect(h.emit.mock.calls).toEqual([
      ["popup_shown", { popup: "notice", rule: "welcome-members", source: "rule:welcome-members" }],
      ["popup_converted", { popup: "notice", rule: "welcome-members", source: "rule:welcome-members" }],
      ["lg-dyn-popup-ended", { popup: "notice", rule: "welcome-members", source: "rule:welcome-members", reason: "replaced" }],
      ["popup_shown", { popup: "empty", rule: undefined, source: "button" }],
      ["popup_converted", { popup: "empty", source: "button" }],
      ["lg-dyn-popup-ended", { popup: "empty", source: "button", reason: "action" }],
    ]);
  });

  it("counts a once rule when a shown listener dismisses it synchronously through the back hook", () => {
    const h = visit({ reduced: true, rules: [{
      id: "welcome", popup: "notice", where: ["start"], once: true, trigger: { kind: "after_answer" },
    }] });
    const back = vi.fn(() => h.runtime.c("back"));
    h.emit.mockImplementation(moment => {
      if (moment === "popup_shown") back();
    });
    h.runtime.c("answer", "membership", "guest");
    h.runtime.c("answer", "membership", "member");
    expect(back).toHaveReturnedWith(true);
    expect(h.find(openHost)).toBeNull();
    expect(h.emit.mock.calls).toEqual([
      ["popup_shown", { popup: "notice", rule: "welcome", source: "rule:welcome" }],
      ["popup_closed", { popup: "notice", rule: "welcome", source: "rule:welcome", reason: "back" }], // contract B21, L7b-19
    ]);
  });

  it("keeps an initially true condition's pop-up visible through a second render of the same screen", async () => {
    const h = visit({ rules: [{
      id: "welcome-guests", popup: "notice", where: ["start"], once: true,
      trigger: { kind: "condition", condition: { when: "membership", op: "eq", value: "guest" } },
    }] });
    await vi.advanceTimersByTimeAsync(0);
    const dialog = h.find(openHost);
    expect(h.el(1).parentNode).toBe(dialog);
    h.enter.mockClear();
    h.show(0);
    await Promise.resolve();
    expect(h.el(1).hidden).toBe(false);
    expect(h.enter).not.toHaveBeenCalled();
    expect(h.leave).not.toHaveBeenCalled();
    expect(h.emit).toHaveBeenCalledExactlyOnceWith("popup_shown", {
      popup: "notice", rule: "welcome-guests", source: "rule:welcome-guests",
    });
    h.show(0);
    h.show(2);
    await Promise.resolve();
    expect(h.el(1).hidden).toBe(true);
    expect(h.find(openHost)).toBeNull();
    expect(h.leave.mock.calls.filter(([index]) => index === 1)).toEqual([[1, h.config[1]]]);
    expect(h.emit).toHaveBeenCalledTimes(2);
    // contract B21, L7b-19
    expect(h.emit).toHaveBeenLastCalledWith("popup_closed", { popup: "notice", rule: "welcome-guests", source: "rule:welcome-guests", reason: "screen" });
  });

  it("replaces an open pop-up and cancels a pending close when reopening", () => {
    const h = visit();
    h.open();
    const host = h.find(openHost);
    h.open("empty");
    expect(h.find(openHost)).toBe(host);
    expect(h.el(1).hidden).toBe(true);
    expect(h.el(3).parentNode).toBe(host);
    h.close();
    h.open("notice");
    vi.runAllTimers();
    expect(h.find(openHost)).toBe(host);
    expect(h.el(1).parentNode).toBe(host);
    expect(h.el(3).hidden).toBe(true);
    // contract B21, L7b-19
    expect(h.emit.mock.calls.filter(([name]) => name === "popup_closed")).toEqual([
      ["popup_closed", { popup: "notice", source: "button", reason: "replaced" }], ["popup_closed", { popup: "empty", source: "button", reason: "action" }],
    ]);
  });

  it("relays leave after restoring the section and allows a leave handler to open the next dialog", () => {
    const h = visit();
    const el = h.el(1), parent = el.parentNode;
    const observed = vi.fn();
    h.runtime.register("on-leave", { screenLeave(index) {
      if (index !== 1) return;
      observed(el.hidden, el.parentNode === parent, h.document.body!.style.overflow);
      h.open("empty");
    } });
    h.open();
    h.close();
    vi.runAllTimers();
    expect(observed).toHaveBeenCalledExactlyOnceWith(true, true, "hidden");
    expect(h.el(3).parentNode).toBe(h.find(openHost));
    expect(h.document.body!.style.overflow).toBe("hidden");
    expect(h.emit.mock.calls.map(([name, props]) => [name, props.popup])).toEqual([
      ["popup_shown", "notice"], ["popup_closed", "notice"], ["popup_shown", "empty"],
    ]);
  });

  it("closes on departure of the underlying screen and ignores the pop-up's own relays", () => {
    const h = visit();
    h.open();
    h.runtime.c("screenLeave", 1, h.config[1]!);
    h.runtime.c("screenLeave", 4, h.config[4]!);
    expect(h.runtime.c("beforeNext", 0)).toBe(false);
    h.leave.mockClear();
    h.show(2);
    vi.runAllTimers();
    expect(h.el(1).hidden).toBe(true);
    expect(h.leave.mock.calls.filter(([index]) => index === 1)).toEqual([[1, h.config[1]]]);
    // contract B21, L7b-19
    expect(h.emit).toHaveBeenLastCalledWith("popup_closed", { popup: "notice", source: "button", reason: "screen" });
    expect(h.next).not.toHaveBeenCalled();
  });

  it.each([undefined, "2.5"])("auto-closes a toast without a backdrop or close button (seconds: %s)", seconds => {
    const h = visit({ theme: { shape: "toast", ...(seconds && { "toast-seconds": seconds }) } });
    h.open();
    expect(h.find(openHost).classList.contains("lg-dyn-popup--toast")).toBe(true);
    expect(h.find(".lg-dyn-popup-backdrop")).toBeNull();
    expect(h.find("[data-lg-dyn-popup-x]")).toBeNull();
    vi.advanceTimersByTime(Number(seconds ?? 4) * 1000 - 1);
    expect(h.find(openHost)).toBeTruthy();
    vi.advanceTimersByTime(201);
    expect(h.el(1).hidden).toBe(true);
    // contract B21, L7b-19
    expect(h.emit).toHaveBeenLastCalledWith("popup_closed", { popup: "notice", source: "button", reason: "timeout" });
  });

  it("uses theme defaults, the section parent fallback and an animation-free reduced-motion close", () => {
    const h = visit({ fallback: true, reduced: true });
    const el = h.el(1), parent = el.parentNode!;
    h.open();
    expect(h.find(openHost)).toBe(parent.children.at(-1));
    expect(h.find(openHost).classList.contains("lg-dyn-popup--card")).toBe(true);
    expect(el.style.borderRadius).toBe("var(--lg-radius-xl)");
    expect(el.style.boxShadow).toBe("var(--lg-shadow-md)");
    expect(h.find(".lg-dyn-popup-backdrop").style.backgroundColor).toBe("color-mix(in srgb, var(--lg-dyn-ink-backdrop,var(--lg-dyn-role-text_primary, #000)) 60%, transparent)"); // theme ink backdrop (contract A1, L8a-04b)
    expect(h.find("#lg-dyn-l7").textContent).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.lg-dyn-popup-host,\s*\.lg-dyn-popup-host > \[data-lg-section\]\s*\{\s*animation:none/);
    h.close();
    expect(el.parentNode).toBe(parent);
    expect(el.hidden).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("G-E pop-up shape chosen on the rule", () => {
  it("opens a rule's chosen shape over the theme's, a button with its button-only rule's shape, else the theme's", () => {
    const h = visit({ reduced: true, theme: { shape: "card" }, rules: [
      { id: "answer-sheet", popup: "notice", where: ["start"], once: false, trigger: { kind: "after_answer" }, shape: "sheet" },
      { id: "button-toast", popup: "empty", where: [], once: false, trigger: { kind: "manual" }, shape: "toast" },
    ] as PopupRule[] });
    const shape = () => ["sheet", "card", "toast"].filter(name => h.find(openHost).classList.contains("lg-dyn-popup--" + name));
    h.runtime.c("answer", "membership", "member");
    expect(shape()).toEqual(["sheet"]);
    expect(h.el(1).style.borderRadius).toBe("var(--lg-radius-xl) var(--lg-radius-xl) 0 0");
    h.close();
    h.open("empty");
    expect(shape()).toEqual(["toast"]);
    expect(h.find(".lg-dyn-popup-backdrop")).toBeNull();
    h.close();
    h.open("notice");
    expect(shape()).toEqual(["card"]);
    expect(h.el(1).style.borderRadius).toBe("var(--lg-radius-xl)");
  });
});

// Walk-fit T5 G12 (after-email-2 catalogue 053: bottom sheet at 390, centred
// modal at 1280): "Sheet on phones, centre card on wider screens" switches at
// the theme's desktop breakpoint, on the rule or as the theme's shape.
describe("T5 G12 pop-up shape: sheet on phones, centre card on wider screens", () => {
  const rules = [
    { id: "pay", popup: "notice", where: [], once: false, trigger: { kind: "manual" }, shape: "sheet_card" },
  ] as PopupRule[];
  const shape = (h: ReturnType<typeof visit>) =>
    ["sheet", "card", "toast", "sheet_card"].filter(name => h.find(openHost).classList.contains("lg-dyn-popup--" + name));

  it.each([
    [390, "sheet", "var(--lg-radius-xl) var(--lg-radius-xl) 0 0"],
    [699, "sheet", "var(--lg-radius-xl) var(--lg-radius-xl) 0 0"],
    [700, "card", "var(--lg-radius-xl)"],
    [1280, "card", "var(--lg-radius-xl)"],
  ])("a rule's shape at %ipx opens as a %s", (width, expected, radius) => {
    const h = visit({ reduced: true, width, theme: { shape: "card", "--lg-bp-desktop-min": "700px" }, rules });
    h.open("notice");
    expect(shape(h)).toEqual([expected]);
    expect(h.el(1).style.borderRadius).toBe(radius);
  });

  it("the theme's shape switches at the default 640px breakpoint when the theme has none", () => {
    for (const [width, expected] of [[639, "sheet"], [640, "card"]] as const) {
      const h = visit({ reduced: true, width, theme: { shape: "sheet_card" } });
      h.open("notice");
      expect(shape(h)).toEqual([expected]);
      h.close();
    }
  });

  it("existing shapes ignore the width", () => {
    for (const fixed of ["sheet", "card", "toast"]) {
      const h = visit({ reduced: true, width: 1280, theme: { shape: fixed } });
      h.open("notice");
      expect(shape(h)).toEqual([fixed]);
      h.close();
    }
  });
});

// Walk-fit T5 (after-email-2 R002: the "Woo hoo" sheet opens over the scratched
// card, which stays dimmed behind it). A pop-up opened with stack keeps the open
// one under it; closing or leaving from the top one closes both.
describe("T5 stacked pop-up over the open one", () => {
  const openHosts = (h: ReturnType<typeof visit>) => h.document.querySelectorAll(openHost);
  const stackOpen = (h: ReturnType<typeof visit>) =>
    h.runtime.actions[ACTION_OPEN_POPUP]!({ section: "empty", via: "scratch", stack: true });

  it("keeps the first pop-up open and dimmed under the second", () => {
    const h = visit({ reduced: true });
    h.open("notice");
    stackOpen(h);
    const hosts = openHosts(h);
    expect(hosts).toHaveLength(2);
    expect(hosts[0]!.querySelector('[data-lg-section-id="notice"]')).not.toBeNull();
    expect(hosts[1]!.querySelector('[data-lg-section-id="empty"]')).not.toBeNull();
    // The top pop-up's own backdrop dims the one under it; it comes later in the page.
    expect(hosts[1]!.querySelector(".lg-dyn-popup-backdrop")).not.toBeNull();
    const root = hosts[0]!.parentNode!;
    expect(root.children.indexOf(hosts[1]!)).toBeGreaterThan(root.children.indexOf(hosts[0]!));
    expect(h.emit.mock.calls.filter(([name]) => name === "popup_closed")).toEqual([]);
  });

  it("closes both when the top one is closed", () => {
    const h = visit({ reduced: true });
    h.open("notice");
    stackOpen(h);
    click(openHosts(h)[1]!.querySelector("[data-lg-dyn-popup-x]")!);
    expect(openHosts(h)).toHaveLength(0);
    expect(h.el(1).hidden).toBe(true);
    expect(h.el(3).hidden).toBe(true);
    expect(h.emit.mock.calls.filter(([name]) => name === "popup_closed").map(([, props]) => props)).toEqual([
      // contract B21, L7b-19
      { popup: "empty", source: "scratch", reason: "x" }, { popup: "notice", source: "button", reason: "x" },
    ]);
  });

  it("closes both when the visitor leaves the screen from the top one (checkout)", () => {
    const h = visit({ reduced: true });
    h.open("notice");
    stackOpen(h);
    h.runtime.c("screenLeave", 0, h.config[0]!);
    expect(openHosts(h)).toHaveLength(0);
    expect(h.emit.mock.calls.filter(([name]) => name === "popup_closed").map(([, props]) => props)).toEqual([
      // contract B21, L7b-19
      { popup: "empty", source: "scratch", reason: "screen" }, { popup: "notice", source: "button", reason: "screen" },
    ]);
  });

  it("a pop-up opened without stack still replaces the open one", () => {
    const h = visit({ reduced: true });
    h.open("notice");
    h.open("empty");
    expect(openHosts(h)).toHaveLength(1);
    expect(h.el(1).hidden).toBe(true);
  });
});

// T12 GAP-W5 (walk-fit 053: a white checkout sheet over the dark paywall): a rule's
// Panel colour paints the panel with that theme colour and the text with the colour
// the theme pairs with it; a rule without one keeps the theme card colour untouched.
describe("T12 pop-up panel colour chosen on the rule", () => {
  const rules = [
    { id: "pay", popup: "notice", where: [], once: false, trigger: { kind: "manual" }, panel: "text_primary" },
    { id: "plain", popup: "empty", where: [], once: false, trigger: { kind: "manual" } },
  ] as PopupRule[];

  it("A43 uses the screen background when the pop-up has no rule colour and restores it on close", () => {
    const flow = { screens: ["notice", "empty"].map(section => ({ section, background: "role", background_role: "page_background" })) };
    const h = visit({ reduced: true, rules, flow });
    Object.assign(h.el(3).style, { backgroundColor: "white" });
    h.open("empty");
    expect(h.el(3).style.backgroundColor).toBe("var(--lg-dyn-role-page_background,var(--lg-card))");
    h.close();
    expect(h.el(3).style.backgroundColor).toBe("white");
    h.open("notice");
    expect(h.el(1).style.backgroundColor).toBe("var(--lg-dyn-role-text_primary,var(--lg-card))");
  });

  it("paints a picked panel colour with its paired text colour and restores the section on close", () => {
    const h = visit({ reduced: true, rules });
    // A browser reports an unset inline colour as "".
    Object.assign(h.el(1).style, { backgroundColor: "", color: "rebeccapurple" });
    h.open("notice");
    expect(h.el(1).getAttribute("data-lg-dyn-panel")).toBe("text_primary");
    expect(h.el(1).style.backgroundColor).toBe("var(--lg-dyn-role-text_primary,var(--lg-card))");
    expect(h.el(1).style.color).toBe("var(--lg-dyn-role-page_background)");
    expect(h.find("#lg-dyn-l7").textContent).toContain(
      ".lg-dyn-popup-host > [data-lg-dyn-panel] :is(.lg-headline,.lg-subheadline) { color:inherit; }");
    h.close();
    expect(h.el(1).hasAttribute("data-lg-dyn-panel")).toBe(false);
    expect(h.el(1).style.backgroundColor).toBe("");
    expect(h.el(1).style.color).toBe("rebeccapurple");
  });

  it.each([
    ["page_background", "text_primary"], ["button_primary_bg", "button_primary_text"], ["button_primary_text", "button_primary_bg"],
  ])("pairs the %s panel with %s text", (panel, text) => {
    const h = visit({ reduced: true, rules: [{ ...rules[0]!, panel } as PopupRule] });
    h.open("notice");
    expect(h.el(1).style.backgroundColor).toBe(`var(--lg-dyn-role-${panel},var(--lg-card))`);
    expect(h.el(1).style.color).toBe(`var(--lg-dyn-role-${text})`);
  });

  it("leaves a pop-up without a panel colour on the theme card colour", () => {
    const h = visit({ reduced: true, rules });
    h.open("empty");
    expect(h.el(3).hasAttribute("data-lg-dyn-panel")).toBe(false);
    expect(h.el(3).style.backgroundColor).toBeUndefined();
    expect(h.el(3).style.color).toBeUndefined();
  });
});
