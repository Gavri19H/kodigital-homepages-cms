import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { planAfterAnswer, stripVarTokens } from "../src/public/leadgen/dynamic/l2/shared/after-answer-plan";
import { L2_KEYS, type AfterAnswer } from "../src/public/leadgen/dynamic/l2/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { dynOptionGroups, dynThemeGroups, packsFor } from "../src/public/leadgen/dynamic/registry";
import { ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

ensureDynamicRegistered();
const group = dynOptionGroups().find(def => def.key === L2_KEYS.afterAnswer)!;
const question = {
  type: "ButtonAnswerGroup", question_id: "q_walk", question_key: "walk", internal_field: "field_walk",
  answer_type: "enum", props: { label: "Where would you walk?" },
  choices: [
    { value: "A", label: "Lake", analytics_id: "lake" },
    { value: "B", label: "Park", analytics_id: "park" },
  ],
} satisfies LeadgenComponentNode;
const multi = { ...question, type: "MultiChoiceCardGroup", answer_type: "array" } satisfies LeadgenComponentNode;
const spans = { companion: { var: "answer:companion" } };
const message = { text: "Go walking with {{v:companion}}.", spans };

function authored(config: unknown, node: LeadgenComponentNode = question): LeadgenComponentNode {
  return { ...node, props: { ...node.props, dyn: { [L2_KEYS.afterAnswer]: config } } };
}

describe("after-answer save validation and public config", () => {
  it.each([
    { then: "move_after", delay_ms: 100 },
    { then: "message_move", delay_ms: 10000, messages: { A: message } },
    { then: "message_stay", messages: { B: { text: "Take your time." } } },
    { then: "popup", popup: "details_1-en", popup_for: ["B"] },
  ] satisfies AfterAnswer[])("saves and projects $then", config => {
    const node = authored(config);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(projectSectionComponents([node])[0]!.dyn).toEqual({ [L2_KEYS.afterAnswer]: config });
  });

  it.each([
    ["at once", { then: "at_once" }, "then"],
    ["a missing delay", { then: "message_move", messages: { A: message } }, "delay_ms"],
    ["a short delay", { then: "move_after", delay_ms: 99 }, "delay_ms"],
    ["a long delay", { then: "move_after", delay_ms: 10001 }, "delay_ms"],
    ["a fractional delay", { then: "move_after", delay_ms: 100.5 }, "delay_ms"],
    ["a string delay", { then: "message_stay", delay_ms: "700" }, "delay_ms"],
    ["missing messages", { then: "message_stay" }, "messages"],
    ["empty messages", { then: "message_move", delay_ms: 100, messages: {} }, "messages"],
    ["an unknown answer", { then: "message_stay", messages: { Lake: message } }, "messages.Lake"],
    ["blank text", { then: "message_stay", messages: { A: { text: " " } } }, "messages.A.text"],
    ["long text", { then: "message_stay", messages: { A: { text: "a".repeat(301) } } }, "messages.A.text"],
    ["a missing span", { then: "message_stay", messages: { A: { text: "{{v:a}}{{v:b}}", spans: { a: spans.companion } } } }, "messages.A.spans.b"],
    ["a bad variable", { then: "message_stay", messages: { A: { text: "{{v:a}}", spans: { a: { var: "first name" } } } } }, "messages.A.spans.a.var"],
    ["a malformed token", { then: "message_stay", messages: { A: { text: "{{v:A!}}" } } }, "messages.A.text"],
    ["a missing pop-up", { then: "popup" }, "popup"],
    ["a blank pop-up", { then: "popup", popup: "" }, "popup"],
    ["a pop-up path", { then: "popup", popup: "/details" }, "popup"],
    ["a long pop-up ID", { then: "popup", popup: "a".repeat(65) }, "popup"],
    ["a non-list filter", { then: "popup", popup: "details", popup_for: "A" }, "popup_for"],
    ["an unknown filter value", { then: "popup", popup: "details", popup_for: ["A", "C"] }, "popup_for[1]"],
  ] as const)("rejects %s and omits the invalid option from public config", (_name, cfg, path) => {
    expect(group.validate(cfg, question)).toMatchObject([{ path }]);
    expect(group.project(cfg, question)).toBeUndefined();
  });

  it.each(["move_after", "message_move"])("explains why multi-choice cannot use %s", then => {
    const cfg = { then, delay_ms: 700, messages: { A: message } };
    expect(group.validate(cfg, multi)).toMatchObject([{ path: "then", message: "A multi-choice question waits for Continue; choose a message or a pop-up." }]);
    expect(group.project(cfg, multi)).toBeUndefined();
  });

  it("accepts multi-choice stay and pop-up, Yes/No without choices, and string keys for numeric choices", () => {
    const yesNo = { type: "TwoButtonYesNo" };
    expect(group.validate({ then: "message_stay", messages: { A: message } }, multi)).toEqual([]);
    expect(group.validate({ then: "popup", popup: "details", popup_for: ["B"] }, multi)).toEqual([]);
    expect(group.validate({ then: "message_stay", messages: { true: message, false: message } }, yesNo)).toEqual([]);
    expect(group.validate({ then: "popup", popup: "details", popup_for: ["Yes"] }, yesNo)).toMatchObject([{ path: "popup_for[0]" }]);
    expect(group.validate({ then: "message_stay", messages: { "0": message } }, { choices: [{ value: 0 }] })).toEqual([]);
  });

  it("drops empty fields and keeps only the public message and variable fields", () => {
    const cfg = authored({ then: "message_stay", private: true, popup_for: [], messages: {
      A: { text: "a".repeat(300), spans: {}, draft: "private" },
      B: { text: "{{v:x}}", spans: { x: { var: "calc:duration", format: "days", label: "private" } } },
    } });
    expect(projectSectionComponents([cfg])[0]!.dyn).toEqual({ after_answer: {
      then: "message_stay", messages: {
        A: { text: "a".repeat(300) }, B: { text: "{{v:x}}", spans: { x: { var: "calc:duration", format: "days" } } },
      },
    } });
    expect(group.project({ then: "move_after", delay_ms: 100, messages: {}, popup: "", popup_for: [] }, question))
      .toEqual({ then: "move_after", delay_ms: 100 });
    expect(projectSectionComponents([question])[0]).not.toHaveProperty("dyn");
  });
});

describe("planning an answer", () => {
  it("moves after the configured delay even for an answer without a message", () => {
    const cfg: AfterAnswer = { then: "message_move", messages: { A: message }, delay_ms: 1700 };
    expect(planAfterAnswer(cfg, undefined, "A")).toEqual({ message, moveAfterMs: 1700 });
    expect(planAfterAnswer(cfg, "A", "B")).toEqual({ moveAfterMs: 1700 });
    expect(planAfterAnswer({ then: "move_after", delay_ms: 700 }, undefined, 0)).toEqual({ moveAfterMs: 700 });
  });

  it("treats typed and string Yes/No answers alike", () => {
    const cfg: AfterAnswer = { then: "message_stay", messages: { false: message } };
    expect(planAfterAnswer(cfg, true, false)).toEqual({ message });
    expect(planAfterAnswer(cfg, "true", "false")).toEqual({ message });
    expect(planAfterAnswer(cfg, false, true)).toEqual({});
  });

  it("matches the added value, and stays silent on removal, reorder or no selection", () => {
    const cfg: AfterAnswer = { then: "message_stay", messages: { A: { text: "Lake." }, B: message } };
    expect(planAfterAnswer(cfg, undefined, ["B"])).toEqual({ message });
    expect(planAfterAnswer(cfg, ["A"], ["B", "A"])).toEqual({ message });
    expect(planAfterAnswer(cfg, ["A", "B"], ["B"])).toEqual({});
    expect(planAfterAnswer(cfg, ["A", "B"], ["B", "A"])).toEqual({});
    expect(planAfterAnswer(cfg, ["B"], [])).toEqual({});
  });

  it("opens pop-ups for all or just the selected answers, including a multi-choice addition", () => {
    const cfg: AfterAnswer = { then: "popup", popup: "terms" };
    expect(planAfterAnswer(cfg, undefined, false)).toEqual({ popup: "terms" });
    const chosen = { ...cfg, popup_for: ["B"] };
    expect(planAfterAnswer(chosen, undefined, "A")).toEqual({});
    expect(planAfterAnswer(chosen, ["A"], ["A", "B"])).toEqual({ popup: "terms" });
    expect(planAfterAnswer(chosen, ["A", "B"], ["B"])).toEqual({});
  });

  it("looks up only own answer and span keys, including saved object property names", () => {
    const cfg = { then: "message_stay", messages: { ["__proto__"]: { text: "{{v:constructor}}", spans: { constructor: spans.companion } } } } as const;
    expect(group.project(cfg, { choices: [{ value: "__proto__" }] })).toEqual(cfg);
    expect(planAfterAnswer(cfg, undefined, "__proto__")).toEqual({ message: cfg.messages.__proto__ });
    expect(planAfterAnswer(cfg, undefined, "constructor")).toEqual({});
    expect(group.validate({ then: "message_stay", messages: { A: { text: "{{v:constructor}}" } } }, question))
      .toMatchObject([{ path: "messages.A.spans.constructor" }]);
  });

  it("strips every shared variable token while preserving surrounding text", () => {
    expect(stripVarTokens("{{v:x}}Go {{v:slot_2}}walking.{{v:x}}")).toBe("Go walking.");
  });
});

interface PackHooks {
  boot(api: { config: object; current(): number; next(): void; answers(): Record<string, unknown> }): void;
  decorateComponent(comp: PublicSectionComponent, el: MiniNode): void;
  answer(key: string, value: unknown): void;
  beforeNext(index: number): false | undefined;
  screenLeave(index: number): void;
}

function renderQuestion(config: AfterAnswer, node: LeadgenComponentNode) {
  const saved = authored(config, node);
  const comp = projectSectionComponents([saved])[0]!;
  const html = renderComponent(saved, getFunnelDesign("default"));
  const document = miniDocument(`<html><head></head><body><div id="lg-funnel-root" data-funnel-design="default-funnel"><main class="lg-content">${html}</main></div></body></html>`);
  document.createElement = tag => {
    const element = new MiniNode(tag);
    Object.defineProperty(element, "id", {
      get: () => element.getAttribute("id") ?? "",
      set: (value: string) => element.setAttribute("id", value),
    });
    return element;
  };
  Object.assign(document.head!, { append: (el: MiniNode) => document.head!.appendChild(el) });
  const el = document.querySelector("[data-question-id]")!;
  // This fixture has one group in the column. Its following sibling is the inline toast.
  Object.assign(el, { after: (sibling: MiniNode) => el.parentNode!.appendChild(sibling) });
  return { document, el, comp };
}

function mount(config: AfterAnswer, node: LeadgenComponentNode = question, answers: Record<string, unknown> = {}) {
  const { document, el, comp } = renderQuestion(config, node);
  const listen = vi.spyOn(el, "addEventListener");
  const register = vi.fn<(lane: string, hooks: PackHooks) => void>();
  const format = vi.fn<(...args: unknown[]) => unknown>();
  const vars = vi.fn<(ref: string) => unknown>();
  const actions: Record<string, (arg: unknown) => void> = {};
  const theme = { place: "", seconds: "" };
  const getComputedStyle = vi.fn(() => ({
    getPropertyValue: (key: string) => key === "--lg-dyn-toast-place" ? theme.place :
      key === "--lg-dyn-answer-message-seconds" ? theme.seconds : "",
  }));
  runInNewContext(LG_DYN_PACKS.l2!.js, {
    window: { __LG_DYN__: { register, c: format, vars, actions } },
    document, Element: MiniNode, setTimeout, clearTimeout, getComputedStyle,
  });
  const hooks = register.mock.calls[0]![1];
  const next = vi.fn();
  const current = vi.fn(() => 0);
  hooks.boot({ config: { sections: [{ components: [comp] }] }, current, next, answers: () => answers });
  hooks.decorateComponent(comp, el);
  return { hooks, next, current, document, el, comp, format, vars, actions, theme, getComputedStyle, listen,
    toast: () => document.querySelector("[data-l2-toast]") };
}

describe("after-answer behavior in the built L2 pack", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each([
    { then: "move_after", delay_ms: 700 },
    { then: "message_move", delay_ms: 1200, messages: { A: message } },
    { then: "message_move", delay_ms: 1700, messages: { A: message } },
  ] satisfies AfterAnswer[])("holds $then for $delay_ms ms, releases before next and advances exactly once", cfg => {
    const { hooks, next, toast, vars } = mount(cfg);
    vars.mockReturnValue("Rowan");
    const expectedText = cfg.then === "message_move" ? "Go walking with Rowan." : undefined;
    next.mockImplementation(() => { expect(hooks.beforeNext(0)).toBeUndefined(); });
    hooks.answer("walk", "A");
    expect(hooks.beforeNext(0)).toBe(false);
    expect(next).not.toHaveBeenCalled();
    expect(toast()?.textContent).toBe(expectedText);
    vi.advanceTimersByTime(cfg.delay_ms - 1);
    expect(next).not.toHaveBeenCalled();
    expect(toast()?.textContent).toBe(expectedText);
    vi.advanceTimersByTime(1);
    expect(hooks.beforeNext(0)).toBeUndefined();
    expect(toast()).toBeNull();
    vi.advanceTimersByTime(cfg.delay_ms);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("locks the decorated group's choice taps in capture until the first delay expires", () => {
    const { hooks, next, el, listen, document } = mount({ then: "move_after", delay_ms: 700 });
    expect(listen).toHaveBeenCalledWith("click", expect.any(Function), true);
    const record = vi.fn((value: string) => hooks.answer("walk", value));
    document.root.addEventListener("click", ({ target }) => record(target.closest("[data-lg-choice]")!.getAttribute("data-lg-choice")!));
    el.querySelector('[data-lg-choice="A"]')!.click();
    vi.advanceTimersByTime(500);
    const second = el.querySelector('[data-lg-choice="B"]')!;
    expect(second.click().defaultPrevented).toBe(true);
    expect(record.mock.calls).toEqual([["A"]]);
    vi.advanceTimersByTime(200);
    expect(next).toHaveBeenCalledTimes(1);
    expect(second.click().defaultPrevented).toBe(false);
    expect(record.mock.calls).toEqual([["A"], ["B"]]);
  });

  it("uses the answer scope without L1, and leaving cancels the toast and delayed move", () => {
    const { hooks, next, toast, vars, format, comp } = mount({ then: "message_move", delay_ms: 1700, messages: { A: message } });
    vars.mockImplementation(ref => ref === spans.companion.var ? "Rowan" : undefined);
    hooks.answer("walk", "A");
    expect(format).toHaveBeenCalledWith("formatText", message.text, { ...comp, dyn: { vars: { spans } } });
    expect(toast()!.textContent).toBe("Go walking with Rowan.");
    expect(hooks.beforeNext(0)).toBe(false);
    vi.advanceTimersByTime(1699);
    expect(toast()!.textContent).toBe("Go walking with Rowan.");
    hooks.screenLeave(0);
    expect(toast()).toBeNull();
    expect(hooks.beforeNext(0)).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10000);
    expect(next).not.toHaveBeenCalled();
  });

  it.each([false, true])("formats a message using the quote's selected packs (separate text variable: %s)", withText => {
    const { document, el, comp } = renderQuestion({ then: "message_stay", messages: { B: {
      text: "{{v:name}} / {{v:value}} / {{v:number}}",
      spans: { name: { var: "answer:walk" }, value: { var: "answer:walk", format: "as_is" },
        number: { var: "answer:distance", format: "dec1" } },
    } } }, question);
    const components: PublicSectionComponent[] = [comp, {
      type: "NumberInputQuestion", question_id: "q_distance", question_key: "distance", internal_field: "distance", props: {},
    }];
    if (withText) components.push({ type: "TextBlock", question_id: "copy", props: { text: "{{v:s1}}" },
      dyn: { vars: { spans: { s1: { var: "answer:walk" } } } } });
    const config = { sections: [{ components }] };
    const packs = packsFor(config as Parameters<typeof packsFor>[0]).first;
    const scripts = packs.filter(name => name === "l1" || name === "l2").map(name => LG_DYN_PACKS[name]!.js);
    document.readyState = "loading";
    Object.assign(el, { dataset: {} });
    const runtime = runInNewContext([LG_DYN_ENGINE_JS, ...scripts, "window.__LG_DYN__"].join("\n"), {
      window: {}, document, HTMLElement: MiniNode, Element: MiniNode, CSS: { escape: String },
      getComputedStyle: () => ({ getPropertyValue: () => "" }), setTimeout, clearTimeout,
    });
    runtime.c("boot", { config, answers: () => ({ field_walk: "B", distance: 7 }), sectionEl: () => el.parentNode, current: () => 0 });
    runtime.c("answer", "walk", "B");
    expect(document.querySelector("[data-l2-toast]")?.textContent).toBe("Park / B / 7.0");
  });

  it("keeps a formatted answer literal when it contains a token from the message", () => {
    const { hooks, toast, format, vars } = mount({ then: "message_stay", messages: { A: message } });
    format.mockReturnValue("Go walking with Label {{v:companion}}.");
    vars.mockReturnValue("unformatted");
    hooks.answer("walk", "A");
    expect(toast()?.textContent).toBe("Go walking with Label {{v:companion}}.");
    expect(vars).not.toHaveBeenCalled();
  });

  it("discards an expired move if the engine index has changed", () => {
    const { hooks, next, current } = mount({ then: "move_after", delay_ms: 700 });
    hooks.answer("walk", "A");
    current.mockReturnValue(1);
    vi.advanceTimersByTime(700);
    expect(next).not.toHaveBeenCalled();
    expect(hooks.beforeNext(1)).toBeUndefined();
  });

  it("reuses one polite status, follows the theme placement, and expires the latest stay message after 3 s", () => {
    const { hooks, next, el, document, getComputedStyle, theme, toast, format, vars } =
      mount({ then: "message_stay", messages: { A: message, B: { text: "Take your time." } } });
    format.mockReturnValueOnce("Formatted <b>Rowan</b>.");
    hooks.answer("walk", "A");
    const status = toast()!;
    expect(status.textContent).toBe("Formatted <b>Rowan</b>.");
    expect(status.querySelector("b")).toBeNull();
    expect(vars).not.toHaveBeenCalled();
    const root = document.getElementById("lg-funnel-root")!;
    expect(getComputedStyle).toHaveBeenCalledWith(root);
    expect([status.getAttribute("role"), status.getAttribute("aria-live")]).toEqual(["status", "polite"]);
    expect(status.getAttribute("data-l2-toast")).toBe("bottom");
    expect(status.parentNode).toBe(root);
    expect(hooks.beforeNext(0)).toBeUndefined();
    theme.place = " top ";
    hooks.answer("walk", "B");
    expect(toast()).toBe(status);
    expect(status.getAttribute("data-l2-toast")).toBe("top");
    expect(status.parentNode).toBe(root);
    vi.advanceTimersByTime(1000);
    theme.place = "inline";
    hooks.answer("walk", "B");
    expect(el.parentNode!.children.slice(-2)).toEqual([el, status]);
    expect(status.getAttribute("data-l2-toast")).toBe("inline");
    expect(status.closest("#lg-funnel-root")).toBe(root);
    expect(document.querySelectorAll("[data-l2-toast]")).toHaveLength(1);
    vi.advanceTimersByTime(2999);
    expect(status.textContent).toBe("Take your time.");
    vi.advanceTimersByTime(1);
    expect(toast()).toBeNull();
    expect(next).not.toHaveBeenCalled();
  });

  it("hides an auto-hiding answer message after the theme's Stays for seconds (P15 KR6-P15-07), never a moving one early", () => {
    const quiet = mount({ then: "message_stay", messages: { A: message } });
    quiet.theme.seconds = " 7";
    quiet.hooks.answer("walk", "A");
    vi.advanceTimersByTime(6999);
    expect(quiet.toast()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(quiet.toast()).toBeNull();
    const fallback = mount({ then: "message_stay", messages: { A: message } });
    fallback.theme.seconds = "11";
    fallback.hooks.answer("walk", "A");
    vi.advanceTimersByTime(2999);
    expect(fallback.toast()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(fallback.toast()).toBeNull();
    const moving = mount({ then: "message_move", delay_ms: 4000, messages: { A: message } });
    moving.theme.seconds = "2";
    moving.hooks.answer("walk", "A");
    vi.advanceTimersByTime(3999);
    expect(moving.toast()).not.toBeNull();
    expect(moving.next).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(moving.toast()).toBeNull();
  });

  it("paints an opaque backing under translucent theme surfaces on fixed outline toasts", () => {
    const { document } = mount({ then: "message_stay", messages: { A: message } });
    const css = document.getElementById("lg-dyn-l2")!.textContent;
    const base = css.match(/\[data-l2-toast\]\s*\{([^}]+)\}/)?.[1];
    const fixed = css.match(/\[data-l2-toast=top\],\[data-l2-toast=bottom\]\s*\{([^}]+)\}/)?.[1];
    const theme = dynThemeGroups().find(group => group.key === "toast")!;
    const outline = theme.cssVars({ style: "outline", place: "top" });
    expect(outline["--lg-dyn-toast-bg"]).toBe("transparent");
    expect(outline["--lg-dyn-toast-border"]).toContain("solid");
    expect(theme.cssVars({ style: "solid" })["--lg-dyn-toast-bg"]).toContain("--lg-dyn-role-brand_primary");
    expect(base).toContain("--lg-l2-toast-fill:var(--lg-dyn-toast-bg,var(--lg-dyn-role-surface_wash,var(--lg-primary-wash)))");
    expect(base).toContain("background:var(--lg-l2-toast-fill)");
    expect(base).toContain("border:var(--lg-dyn-toast-border,");
    const { roles } = resolveTokens(getFunnelDesign(), null, { palette: { card_background: "#ffffff80", page_background: "#1234" } });
    const layers = fixed?.match(/background-image:([^;}]+)/)?.[1]?.replace(/\s/g, "")
      .replaceAll("var(--lg-l2-toast-fill)", outline["--lg-dyn-toast-bg"]!)
      .replaceAll("var(--lg-dyn-role-card_background,var(--lg-card,Canvas))", roles.card_background)
      .replaceAll("var(--lg-dyn-role-page_background,Canvas)", roles.page_background);
    expect(layers).toBe("linear-gradient(transparent,transparent),linear-gradient(#ffffff80,#ffffff80),linear-gradient(#1234,#1234)");
    expect(fixed).toContain("background-color:Canvas");
  });

  it.each([
    { place: "bottom", sheetFirst: false }, { place: "inline", sheetFirst: false }, { place: "inline", sheetFirst: true },
  ])("keeps the short message above the bottom-sheet overlay ($place, sheet first: $sheetFirst)", ({ place, sheetFirst }) => {
    const { document, el, comp } = renderQuestion({ then: "message_stay", messages: { A: { text: "Great pick." } } }, question);
    const root = document.getElementById("lg-funnel-root")!;
    const column = el.parentNode!;
    const section = column.appendChild(document.createElement("section"));
    section.setAttribute("data-lg-section", "");
    section.setAttribute("data-lg-section-id", "offer");
    section.textContent = "A gift for you";
    // L7 moves the section into its overlay, leaving a comment in its place.
    Object.assign(document, { createComment: () => new MiniNode("#comment", 8) });
    Object.assign(column, { replaceChild(next: MiniNode, old: MiniNode) { column.removeChild(old); column.appendChild(next); } });
    Object.assign(el, { dataset: {} });
    document.readyState = "loading";
    const config = { sections: [{ section_public_id: "goal", components: [comp] },
      { section_public_id: "offer", display_mode: "popup", components: [] }],
      dyn: { quote: { popups: { rules: [{ id: "offer-rule", popup: "offer", where: ["goal"],
        trigger: { kind: "after_answer", question: "walk", value: "A" } }] } } } };
    const packs = sheetFirst ? ["l7", "l7-triggers", "l1", "l2"] : ["l1", "l2", "l7", "l7-triggers"];
    const scripts = packs.map(name => LG_DYN_PACKS[name]!.js);
    const theme: Record<string, string> = { "--lg-dyn-popups-shape": "sheet", "--lg-dyn-toast-place": place };
    const runtime = runInNewContext([LG_DYN_ENGINE_JS, ...scripts, "window.__LG_DYN__"].join("\n"), {
      window: { clearInterval }, document, Element: MiniNode, HTMLElement: MiniNode, CSS: { escape: String },
      getComputedStyle: () => ({ getPropertyValue: (key: string) => theme[key] ?? "" }),
      setTimeout, clearTimeout,
    });
    runtime.emit = vi.fn();
    runtime.c("boot", { config, answers: () => ({ field_walk: "A" }), current: () => 0,
      sectionEl: (index: number) => index === 0 ? column : section });
    runtime.c("answer", "walk", "A");
    const toast = document.querySelector("[data-l2-toast]");
    const sheet = document.querySelector(".lg-dyn-popup--sheet[data-lg-dyn-popup-open]");
    expect(toast?.textContent).toBe("Great pick.");
    expect(toast?.parentNode).toBe(root);
    expect(toast?.getAttribute("data-l2-toast")).toBe(place === "inline" ? "top" : "bottom");
    expect(sheet?.parentNode).toBe(root);
    expect(section.parentNode).toBe(sheet);
    expect(section.hidden).toBe(false);
    const css = document.getElementById("lg-dyn-l2")!.textContent;
    const toastLayer = css.match(/\[data-l2-toast=top\],\[data-l2-toast=bottom\]\s*\{[^}]*z-index:\s*(\d+)/);
    const popupLayer = document.getElementById("lg-dyn-l7")!.textContent.match(/\.lg-dyn-popup-host\s*\{[^}]*z-index:\s*(\d+)/);
    expect(toastLayer).toBeTruthy();
    expect(popupLayer).toBeTruthy();
    expect(Number(toastLayer![1])).toBeGreaterThan(Number(popupLayer![1]));
    expect(css).toMatch(/:has\(> \.lg-dyn-popup--sheet\[data-lg-dyn-popup-open\]\) > \[data-l2-toast=bottom\]\s*\{\s*top:[^}]+bottom:auto/);
  });

  it("uses the internal field as a fallback key and clears a stay message on any subsequent answer", () => {
    const { hooks, toast } = mount({ then: "message_stay", messages: { A: message } }, { ...question, question_key: undefined });
    hooks.answer("field_walk", "A");
    expect(toast()!.textContent).toBe("Go walking with .");
    hooks.answer("another_question", 0);
    expect(toast()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("opens a registered pop-up only for a newly selected answer, including after a restore", () => {
    const { hooks, actions, next } = mount({ then: "popup", popup: "details", popup_for: ["B"] }, multi, { field_walk: ["A", "B"] });
    const open = vi.fn();
    actions[ACTION_OPEN_POPUP] = open;
    hooks.answer("walk", ["B"]);
    expect(open).not.toHaveBeenCalled();
    hooks.answer("walk", []);
    delete actions[ACTION_OPEN_POPUP];
    expect(() => hooks.answer("walk", ["B"])).not.toThrow();
    actions[ACTION_OPEN_POPUP] = open;
    hooks.answer("walk", ["A", "B"]);
    hooks.answer("walk", ["B"]);
    hooks.answer("walk", []);
    expect(open).not.toHaveBeenCalled();
    hooks.answer("walk", ["B"]);
    expect(open.mock.calls).toEqual([[{ section: "details", via: "answer" }]]);
    expect(hooks.beforeNext(0)).toBeUndefined();
    expect(next).not.toHaveBeenCalled();
  });
});
