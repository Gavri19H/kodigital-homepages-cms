import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, dynOptionGroups, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { LgStateStore } from "../src/public/leadgen/runtime/state";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

registerDynamicLanes([l2]);
afterAll(__resetDynamicRegistryForTests);
const group = dynOptionGroups().find(option => option.key === "after_answer")!;
const choice: LeadgenComponentNode = {
  type: "ButtonAnswerGroup", question_id: "q_route", question_key: "route", internal_field: "route_code",
  answer_type: "enum", choices: [
    { value: "A", label: "Apple", analytics_id: "apple" }, { value: "B", label: "Berry", analytics_id: "berry" },
  ],
};
const yesNo: LeadgenComponentNode = {
  type: "TwoButtonYesNo", question_id: "q_yes_no", internal_field: "decision", answer_type: "boolean",
};
const dropdown: LeadgenComponentNode = { ...choice, type: "DropdownQuestion" };
const multi: LeadgenComponentNode = { ...choice, type: "MultiChoiceCardGroup", answer_type: "array" };
const email: LeadgenComponentNode = {
  type: "EmailInputQuestion", question_id: "q_email", internal_field: "email", required: true,
};
const grid: LeadgenComponentNode = { type: "QuestionGrid", question_id: "q_grid", children: [email] };
const car: LeadgenComponentNode = {
  ...dropdown, props: { choice_source: "vehicle", vehicle_asks: "make" },
  choices: [{ value: 460, label: "Ford", analytics_id: "ford" }],
};
const route = (go_to: Record<string, string>) => ({ then: "go_to", go_to });
const any = route({ "*": "picked" });
function withSetting(node: LeadgenComponentNode, after_answer: unknown): LeadgenComponentNode {
  return { ...node, props: { ...node.props, dyn: { after_answer } } };
}

function studioEditor() {
  const definition = dynInspectorGroups().find(item => item.key === "after_answer")!;
  const document = miniDocument('<body><div id="editor">' + definition.html() + '</div></body>');
  const root = document.getElementById("editor")!;
  type Inspector = Record<"populate" | "collect", (node: LeadgenComponentNode, root: MiniNode) => void>;
  const register = vi.fn<(key: string, impl: Inspector) => void>();
  const state = { continue_mode: "button" };
  const setContinueMode = vi.fn((mode: string) => { state.continue_mode = mode; });
  runInNewContext(definition.script, {
    window: { __LG_STUDIO_DYN__: { group: register }, location: { search: "" } },
    document, state, setContinueMode, URLSearchParams,
  });
  const editor = register.mock.calls[0]![1];
  return {
    root, state, setContinueMode,
    populate: (node: LeadgenComponentNode) => editor.populate(node, root),
    collect: (node: LeadgenComponentNode) => editor.collect(node, root),
  };
}

describe("Studio after-answer collector", () => {
  it.each([
    { name: "per-answer destinations", setting: { go_to: { B: "berry", "*": "other", A: "apple" }, then: "go_to" } },
    { name: "a delayed move with an icon", setting: { icon: "tick", delay_ms: 1350, then: "move_after" } },
    { name: "pop-up answers in saved order", setting: { popup_for: ["B", "A"], popup: "details", then: "popup" } },
  ])("preserves $name byte for byte through populate and collect", ({ setting }) => {
    const editor = studioEditor();
    const node = withSetting(choice, setting);
    const original = JSON.stringify(node);
    editor.populate(node);
    expect(JSON.stringify(node)).toBe(original);
    editor.collect(node);
    expect(JSON.stringify(node)).toBe(original);
    expect((node.props!.dyn as { after_answer: unknown }).after_answer).toBe(setting);
    expect(editor.setContinueMode).not.toHaveBeenCalled();
  });

  it("keeps a saved action visible and removes its destinations only on an explicit mode change", () => {
    const editor = studioEditor();
    const node = withSetting(choice, { then: "go_to", go_to: { A: "picked" }, icon: "none" });
    editor.populate(node);
    const mode = editor.root.querySelector('[data-l2="after-then"]')!;
    expect(mode.value).toBe("go_to");
    expect(mode.querySelector('option[value="go_to"]')!.textContent).toBe("Go to a screen");
    mode.value = "move_after";
    editor.collect(node);
    expect(node.props!.dyn).toEqual({ after_answer: { then: "move_after", delay_ms: 700, icon: "none" } });

    editor.root.setAttribute("data-insp-widget-slot", "after_answer");
    const typed = withSetting(email, { go_to: { "*": "picked" }, then: "go_to", icon: "tick" });
    editor.populate(typed);
    expect(mode.querySelectorAll("option").filter(option => !option.hidden).map(option => option.textContent))
      .toEqual(["Wait for Continue", "Go to a screen"]);
    mode.value = "";
    editor.collect(typed);
    expect(typed.props!.dyn).toEqual({ after_answer: { icon: "tick" } });
  });

  it("edits only the chosen delay and message, preserving untouched fields and message rows", () => {
    const editor = studioEditor();
    const setting = {
      icon: "tick", then: "message_move", delay_ms: 1000, popup_for: ["B", "A"],
      messages: { B: { text: "Berry", spans: {} }, A: { text: "Apple" } },
    };
    const node = withSetting(choice, setting);
    editor.populate(node);
    editor.root.querySelector('[data-l2="after-delay"]')!.value = "2500";
    editor.collect(node);
    const retry = withSetting(choice, structuredClone(setting));
    editor.collect(retry);
    expect(JSON.stringify(retry)).toBe(JSON.stringify(node));
    editor.root.querySelector('[data-l2="after-message"][data-value="A"]')!.value = "Picked";
    editor.collect(node);
    expect(node.props!.dyn).toEqual({ after_answer: {
      icon: "tick", then: "message_move", delay_ms: 2500, popup_for: ["B", "A"],
      messages: { B: { text: "Berry", spans: {} }, A: { text: "Picked" } },
    } });
  });

  it("displays an unrecognised stored mode as Custom (kept) without changing it", () => {
    const editor = studioEditor();
    const node = withSetting(choice, { then: "previous_setting", icon: "none" });
    const bytes = JSON.stringify(node);
    editor.populate(node);
    const mode = editor.root.querySelector('[data-l2="after-then"]')!;
    expect(mode.querySelector('option[value="previous_setting"]')?.textContent).toBe("Custom (kept)");
    editor.collect(node);
    expect(JSON.stringify(node)).toBe(bytes);
    editor.populate(choice);
    expect(mode.querySelector('option[value="previous_setting"]')).toBeNull();
  });

  const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
  it.skipIf(!existsSync(liveCopy))("preserves all 64 live-copy sections byte for byte and finds no reserved answer values", () => {
    const sections: { public_id: string; continue_mode: string; content_json: string }[] = JSON.parse(readFileSync(liveCopy, "utf8"));
    expect(sections).toHaveLength(64);
    const editor = studioEditor();
    const stars = new Set<string>();
    function roundTrip(nodes: LeadgenComponentNode[], section: string) {
      for (const node of nodes) {
        if (node.choices?.some(answer => answer.value === "*")) stars.add(section);
        editor.populate(node);
        editor.collect(node);
        if (node.children) roundTrip(node.children, section);
      }
    }
    for (const section of sections) {
      const content = JSON.parse(section.content_json);
      editor.state.continue_mode = section.continue_mode;
      roundTrip(content.components, section.public_id);
      expect(JSON.stringify(content), section.public_id).toBe(section.content_json);
    }
    expect([...stars]).toEqual([]);
    expect(editor.setContinueMode).not.toHaveBeenCalled();
  });
});

describe("After an answer save and projection", () => {
  it.each(([
    [choice, route({ A: "picked", "*": "other" })],
    [yesNo, route({ true: "picked", false: "other" })],
    [dropdown, route({ B: "picked" })],
    [{ ...dropdown, type: "SearchableDropdownQuestion" }, any],
    [car, route({ "460": "picked" })],
    [multi, any], [email, any], [grid, any],
  ] as const).map(([node, setting]) => ({ node, setting })))("round-trips the saved screen map for $node.type", ({ node, setting }) => {
    const saved = withSetting(node, setting);
    expect(validateSectionContent({ components: [saved] }).errors).toEqual([]);
    expect(group.validate(setting, saved)).toEqual([]);
    expect(group.project(setting, saved)).toEqual(setting);
    expect(projectSectionComponents([saved])[0]!.dyn).toEqual({ after_answer: setting });
  });

  it("keeps Wait for Continue implicit and keeps then required for choice parts", () => {
    expect(validateSectionContent({ components: [withSetting(email, {})] }).errors).toEqual([]);
    expect(group.validate({}, email)).toEqual([]);
    expect(projectSectionComponents([withSetting(email, {})])).toEqual(projectSectionComponents([email]));
    for (const node of [choice, yesNo, dropdown, multi]) {
      expect(group.validate({}, node)).toMatchObject([{ path: "then", message: "Choose a delay, a message or a pop-up." }]);
    }
  });

  it.each(["message", "tick", "none"])("round-trips the %s icon without adding any other field", icon => {
    for (const [node, setting] of [[choice, { then: "move_after", delay_ms: 100, icon }], [email, { icon }]] as const) {
      const saved = withSetting(node, setting);
      expect(validateSectionContent({ components: [saved] }).errors).toEqual([]);
      expect(group.validate(setting, saved)).toEqual([]);
      expect(group.project(setting, saved)).toEqual(setting);
    }
  });

  it.each(([
    [choice, { then: "go_to", go_to: [] }, "go_to"],
    [choice, route({ Apple: "picked" }), "go_to.Apple"],
    [yesNo, route({ Yes: "picked" }), "go_to.Yes"],
    [choice, route({ A: "/picked" }), "go_to.A"],
    [choice, route({ A: "x".repeat(65) }), "go_to.A"],
    [dropdown, { then: "go_to", go_to: { A: 1 } }, "go_to.A"],
    [email, route({ input: "picked" }), "go_to.input"],
    [multi, route({ A: "picked" }), "go_to.A"],
    [email, { then: "move_after", delay_ms: 100 }, "then"],
    [email, { icon: "star" }, "icon"],
  ] as const).map(([node, setting, path]) => ({ node, setting, path })))("rejects an invalid $node.type setting at $path", ({ node, setting, path }) => {
    const saved = withSetting(node, setting);
    expect(group.validate(setting, saved)).toMatchObject([{ path }]);
    expect(group.project(setting, saved)).toBeUndefined();
    expect(validateSectionContent({ components: [saved] }).errors).toMatchObject([
      { path: "components[0].props.dyn.after_answer." + path },
    ]);
  });

  it("requires Go to a screen to use the map, including on a typed part", () => {
    for (const [node, setting] of [
      [choice, { then: "popup", popup: "details", go_to: {} }], [email, { go_to: { "*": "picked" } }],
    ] as const) {
      expect(group.validate(setting, node)).toMatchObject([
        { path: "go_to", message: 'Pick "Go to a screen" to use Next screen per answer.' },
      ]);
      expect(group.project(setting, node)).toBeUndefined();
    }
  });

  it("reserves the literal star only when a question uses Go to a screen", () => {
    const star = { ...choice, choices: [...choice.choices!, { value: "*", label: "Star", analytics_id: "star" }] };
    for (const setting of [any, route({ A: "picked" }), { then: "go_to" }]) {
      expect(group.validate(setting, star)).toMatchObject([{ path: "go_to", code: "invalid_after_answer" }]);
      expect(group.project(setting, star)).toBeUndefined();
    }
    const legacy = { then: "popup", popup: "details", popup_for: ["*"] };
    expect(group.validate(legacy, star)).toEqual([]);
    expect(group.project(legacy, star)).toEqual(legacy);
  });
});

interface PackHooks {
  boot(api: object): void;
  decorateComponent(comp: PublicSectionComponent, el: MiniNode): void;
  answer(key: string, value: unknown): void;
  beforeNext(index: number): false | undefined;
  screenLeave(index: number): void;
  back?(): void;
}

function visit(node: LeadgenComponentNode, setting: unknown, unavailable?: string) {
  const saved = withSetting(node, setting);
  const [comp] = projectSectionComponents([saved]);
  const markup = renderComponent(saved, getFunnelDesign("default"));
  const sections = ["question", "ordinary", "picked", "other", "sheet"].map((id, index) => ({
    section_public_id: id, components: index === 0 ? [comp!] : [], display_mode: id === "sheet" ? "popup" : "page",
  }));
  const document = miniDocument('<html><head></head><body>' + sections.map((_, i) =>
    '<section data-lg-section data-lg-index="' + i + '"' + (i ? " hidden" : "") + '>' + (i ? "" : markup) + '</section>',
  ).join("") + '</body></html>');
  const screens = document.querySelectorAll("section");
  for (const el of screens) Object.assign(el, { ownerDocument: document });
  document.createElement = tag => {
    const el = new MiniNode(tag);
    Object.defineProperty(el, "id", { get: () => el.getAttribute("id"), set: value => el.setAttribute("id", value) });
    return el;
  };
  Object.assign(document.head!, { append: (el: MiniNode) => document.head!.appendChild(el) });
  const register = vi.fn<(lane: string, hooks: PackHooks) => void>();
  runInNewContext(LG_DYN_PACKS.l2!.js, { window: { __LG_DYN__: { register } }, document, Element: MiniNode, setTimeout, clearTimeout });
  const hooks = register.mock.calls[0]![1];
  const store = new LgStateStore({ now: Date.now, storage: { get: () => null, set() {}, remove() {}, keys: () => [] } });
  const current = () => store.state.section_index;
  const show = (to: number) => {
    hooks.screenLeave(current());
    screens[current()]!.hidden = true;
    store.setSectionIndex(to);
    screens[to]!.hidden = false;
  };
  const goTo = vi.fn((to: number) => {
    if (sections[to]!.section_public_id === unavailable) return;
    store.pushBack(current());
    show(to);
  });
  // autoGo and a validated Continue share the real pack's beforeNext hook.
  const advance = () => {
    if (hooks.beforeNext(current()) === false) return;
    store.pushBack(current());
    show(current() + 1);
  };
  const next = vi.fn(advance);
  hooks.boot({ config: { sections }, answers: () => store.answerValues(), current, sectionEl: (i: number) => screens[i], goTo, next });
  const host = screens[0]!.querySelector('[data-question-id="' + node.question_id + '"]')!;
  if (comp!.dyn) hooks.decorateComponent(comp!, host);
  const answer = (value: unknown, key = node.question_key ?? node.internal_field!) => {
    store.recordUserAnswer(node.internal_field ?? key, value, { question_id: node.question_id, section_public_id: "question" });
    hooks.answer(key, value);
  };
  return { answer, next, goTo, current, advance, hooks, host, screens, store, back: () => show(store.popBack()!) };
}

describe("navigation in the built L2 pack", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("prefers the saved answer, pushes the question once and uses Any answer after Back", () => {
    const page = visit(choice, route({ A: "picked", "*": "other" }));
    page.answer("A");
    vi.runAllTimers();
    expect(page.goTo).toHaveBeenCalledExactlyOnceWith(2);
    expect(page.store.answerValues()).toEqual({ route_code: "A" });
    expect(page.store.state.back_stack).toEqual([0]);
    page.back();
    expect(page.current()).toBe(0);
    page.answer("B");
    vi.runAllTimers();
    expect(page.current()).toBe(3);
    expect(page.store.state.back_stack).toEqual([0]);
  });

  it("uses ordinary Continue at once for an unmapped answer", () => {
    const page = visit(dropdown, route({ A: "picked" }));
    page.answer("B");
    vi.runAllTimers();
    expect(page.next).toHaveBeenCalledOnce();
    expect(page.goTo).not.toHaveBeenCalled();
    expect(page.current()).toBe(1);
  });

  it("uses a saved property-name answer and ignores inherited map entries", () => {
    const names = { ...choice, choices: ["constructor", "toString"].map(value => ({ label: value, value, analytics_id: value })) };
    const page = visit(names, route({ constructor: "picked", "*": "other" }));
    page.answer("constructor");
    vi.runAllTimers();
    expect(page.current()).toBe(2);
    page.back();
    page.answer("toString");
    vi.runAllTimers();
    expect(page.current()).toBe(3);
  });

  it("keeps a single jump when the engine also auto-advances the Yes/No tap", () => {
    const page = visit(yesNo, route({ false: "picked" }));
    page.answer("false");
    page.advance();
    vi.runAllTimers();
    expect(page.current()).toBe(2);
    expect(page.store.state.back_stack).toEqual([0]);
  });

  it.each([{ node: email, value: "reader@example.test" }, { node: multi, value: ["A", "B"] }])(
    "waits for Continue on $node.type, including a return to an answered screen", ({ node, value }) => {
      const page = visit(node, any);
      page.answer(value);
      vi.runAllTimers();
      expect(page.current()).toBe(0);
      expect(page.next).not.toHaveBeenCalled();
      page.next();
      expect(page.goTo).toHaveBeenCalledExactlyOnceWith(2);
      page.back();
      page.next();
      expect(page.current()).toBe(2);
    },
  );

  it("uses a visible question group's Continue when its child records the answer", () => {
    const page = visit(grid, any);
    page.answer("reader@example.test", "email");
    vi.runAllTimers();
    expect(page.current()).toBe(0);
    page.next();
    expect(page.current()).toBe(2);
    page.back();
    page.host.hidden = true;
    page.next();
    expect(page.current()).toBe(1);
  });

  it.each(["picked", "sheet", "question", "removed"])("stays with the navigation notice for unavailable screen %s", target => {
    const page = visit(choice, route({ A: target }), "picked");
    page.answer("A");
    vi.runAllTimers();
    expect(page.screens[0]!.querySelector('[role="alert"]')?.textContent).toBe("That screen is unavailable.");
    expect(page.current()).toBe(0);
    expect(page.store.state.back_stack).toEqual([]);
  });

  it.each(["new answer", "leave"])("cancels a jump awaiting validation on %s", cancel => {
    const page = visit(choice, route({ A: "picked" }));
    page.next.mockImplementationOnce(() => {}); // The engine is still waiting for the page plan.
    page.answer("A");
    vi.runAllTimers();
    expect(page.next).toHaveBeenCalledOnce();
    expect(page.goTo).not.toHaveBeenCalled();
    if (cancel === "leave") page.hooks.screenLeave(0);
    else page.hooks.answer("another_field", "changed");
    page.next();
    expect(page.current()).toBe(1);
    expect(page.goTo).not.toHaveBeenCalled();
  });

  it("replays only the latest recorded choice when the page plan arrives", () => {
    const page = visit(choice, route({ A: "picked", B: "other" }));
    page.next.mockImplementationOnce(() => {});
    page.answer("A");
    page.answer("B");
    vi.runAllTimers();
    expect(page.current()).toBe(0);
    // Re-evaluating a same-page sibling can hide it while the question stays visible.
    page.hooks.screenLeave(1);
    page.next();
    expect(page.goTo).toHaveBeenCalledExactlyOnceWith(3);
    expect(page.store.state.back_stack).toEqual([0]);
    page.back();
    page.answer("A");
    page.hooks.back?.();
    vi.runAllTimers();
    expect(page.current()).toBe(0);
  });

  it("discards a failed choice jump when validation paints a field error", () => {
    const page = visit(choice, any);
    page.next.mockImplementationOnce(() => page.host.setAttribute("aria-invalid", "true"));
    page.answer("A");
    vi.runAllTimers();
    expect(page.next).toHaveBeenCalledOnce();
    page.host.removeAttribute("aria-invalid");
    page.next();
    expect(page.current()).toBe(1);
    expect(page.goTo).not.toHaveBeenCalled();
  });

  it("an icon alone leaves ordinary Continue in charge", () => {
    const page = visit(email, { icon: "tick" });
    page.answer("reader@example.test");
    vi.runAllTimers();
    expect(page.next).not.toHaveBeenCalled();
    page.next();
    expect(page.current()).toBe(1);
    expect(page.screens[0]!.querySelector("[data-l2-toast]")).toBeNull();
  });
});
