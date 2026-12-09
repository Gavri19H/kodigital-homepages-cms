import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents, type LeadgenSectionRenderCtx } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { L2_CHOICE_TYPES } from "../src/public/leadgen/dynamic/l2/shared/types";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

type Decorate = (component: PublicSectionComponent, host: MiniNode) => void;
const { hooks: order } = await vi.importActual<{ hooks: {
  boot(api: { config: { funnel_variant_id: string }; answers(): Record<string, unknown> }): void;
  decorateComponent: Decorate;
} }>("../src/public/leadgen/dynamic/l2/client/only-this");
const { hooks: look, css } = await vi.importActual<{ hooks: { decorateComponent: Decorate }; css: string }>(
  "../src/public/leadgen/dynamic/l2/client/choice-look");
const { limitHooks } = await vi.importActual<{ limitHooks: { decorateComponent: Decorate } }>(
  "../src/public/leadgen/dynamic/l3/client/limit");
const { openOtherPanel } = await vi.importActual<{ openOtherPanel(trigger: MiniNode): MiniNode | null }>(
  "../src/public/leadgen/runtime/render");
const { vehicleFill } = await vi.importActual<{ vehicleFill(host: MiniNode, options: [string, string][], saved: unknown): void }>(
  "../src/public/leadgen/runtime/vehicle");

beforeAll(() => registerDynamicLanes([l2, l3]));
afterAll(__resetDynamicRegistryForTests);
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const choices = [
  { value: false, label: "Skip", analytics_id: "skip" },
  { value: "coast", label: "Other", analytics_id: "coast" },
  { value: "pass", label: "Prefer to pass", analytics_id: "pass" },
  { value: "trail", label: "None of these", analytics_id: "trail" },
  { value: 0, label: "Town", analytics_id: "town" },
];
const other = { enabled: true, label: "More routes", choices: [{ value: "river", label: "River", analytics_id: "by_river" }] };
const reveal = { reveal: "one_by_one" };
const shuffle = { order: "shuffled" };
const indexVar = "--lg-l2-answer-index";
const gapVar = "--lg-l2-answer-gap";
const answerButtons = "button[data-lg-choice],button[data-lg-other-trigger],button[data-lg-vslot]";

function question(type: typeof L2_CHOICE_TYPES[number], dyn?: Record<string, unknown>): LeadgenComponentNode {
  return {
    type, question_id: "q_routes", internal_field: "routes", question_key: "routes",
    props: { columns: 2, label: "Routes", ...(type !== "MultiChoiceCardGroup" && { other }), ...(dyn && { dyn }) },
    choices: choices.map(choice => ({
      ...choice,
      ...(type === "IconCardAnswerGrid" && { icon: "shield" }),
      ...(type === "ImageCardAnswerGrid" && { imageMediaId: "2026/12/route.png", image_alt: choice.label }),
    })),
  };
}

function config(...sections: LeadgenComponentNode[][]): LeadgenPublicConfig {
  return { sections: sections.map(nodes => ({ components: projectSectionComponents(nodes) })) } as LeadgenPublicConfig;
}

function session(variant = "variant-a") {
  const items = new Map<string, string>();
  const storage = {
    getItem: vi.fn((key: string) => items.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { items.set(key, value); }),
  };
  vi.stubGlobal("window", { sessionStorage: storage });
  order.boot({ config: { funnel_variant_id: variant }, answers: () => ({ routes: ["coast"] }) });
  return storage;
}

function page(node: LeadgenComponentNode, ctx?: LeadgenSectionRenderCtx) {
  const component = projectSectionComponents([node])[0]!;
  const html = renderSectionComponents([node], defaultFunnelDesign, ctx);
  const doc = miniDocument(`<head><style id="lg-dyn-l2-choice">${css}</style></head><body>${html}</body>`);
  const host = doc.querySelector(`[data-question-id="${node.question_id}"]`)!;
  // Supply the two CSSOM methods and DOM move operation used by the real hooks.
  for (const el of [host, ...host.all()]) {
    for (const match of (el.getAttribute("style") ?? "").matchAll(/(--[\w-]+):\s*([^;]+)/g)) el.style[match[1]!] = match[2]!;
    Object.assign(el.style, {
      getPropertyValue: (key: string) => el.style[key] ?? "",
      setProperty(key: string, value: string) {
        if (value) el.style[key] = value;
        else delete el.style[key];
      },
    });
  }
  Object.assign(host, {
    contains: (child: MiniNode) => host === child || host.all().includes(child),
    prepend(...nodes: MiniNode[]) {
      for (const child of nodes) {
        child.parentNode?.removeChild(child);
        child.parentNode = host;
      }
      host.childNodes.unshift(...nodes);
    },
  });
  const buttons = () => host.querySelectorAll(answerButtons);
  return {
    component, doc, host, buttons,
    values: () => buttons().map(button => button.getAttribute("data-lg-choice")),
    decorate(...hooks: Array<{ decorateComponent: Decorate }>) {
      vi.stubGlobal("document", doc);
      for (const hook of hooks) hook.decorateComponent(component, host);
    },
  };
}

it.each(L2_CHOICE_TYPES)("validates, projects and loads shuffle and reveal independently on %s", type => {
  const group = dynOptionGroups().find(def => def.key === "answer_order")!;
  expect(group).toMatchObject({ forTypes: L2_CHOICE_TYPES, packs: ["l2"] });
  for (const [dyn, pack] of [
    [{ answer_order: { order: "shuffled", keep_special_last: false } }, "l2"],
    [{ limit: { ...reveal, gap_s: 0.1 } }, "l2-choice"],
  ] as const) {
    const node = question(type, dyn);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(projectSectionComponents([node])[0]!.dyn).toStrictEqual(dyn);
    expect(packsFor(config([node])).first).toContain(pack);
    expect(packsFor(config([node])).first).not.toContain(pack === "l2" ? "l2-choice" : "l2");
  }
  const invalid = question(type, { limit: { ...reveal, gap_s: 0.08, max: 2 } });
  expect(validateSectionContent({ components: [invalid] }).errors.map(issue => issue.path).sort())
    .toEqual(["components[0].props.dyn.limit.gap_s", "components[0].props.dyn.limit.max"]);
});

it("projects only authored order fields and rejects malformed settings at save", () => {
  for (const answer_order of [{ order: "as_listed" }, { keep_special_last: true }, { keep_special_last: false }]) {
    const node = question("ButtonAnswerGroup", { answer_order: { ...answer_order, unrelated: "private" } });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(projectSectionComponents([node])[0]!.dyn).toStrictEqual({ answer_order });
  }
  for (const [raw, path] of [[{}, ""], [null, ""], [{ order: undefined }, ""], [{ order: "random" }, ".order"], [{ keep_special_last: 1 }, ".keep_special_last"]] as const) {
    const node = question("ButtonAnswerGroup", { answer_order: raw });
    expect(validateSectionContent({ components: [node] }).errors).toMatchObject([{
      code: "invalid_answer_order", path: `components[0].props.dyn.answer_order${path}`,
    }]);
    expect(projectSectionComponents([node])[0]!.dyn).toBeUndefined();
  }
});

it("preserves the classic route and rendered markup with absent settings, and leaves As listed in place", () => {
  const storage = session();
  const plain = question("MultiChoiceCardGroup");
  expect(usesDynamic(config([plain]))).toBe(false);
  expect(packsFor(config([plain]))).toEqual({ first: [], later: [] });
  const original = page(plain);
  const markup = original.doc.root.innerHTML;
  for (const node of [plain, question("MultiChoiceCardGroup", {
    answer_order: { order: "as_listed", keep_special_last: true }, only_this: { values: ["false"] },
  })]) {
    const view = page(node);
    view.decorate(order, look);
    expect(view.doc.root.innerHTML).toBe(markup);
    expect(view.values()).toEqual(choices.map(choice => String(choice.value)));
    expect(view.host.hasAttribute("data-l2-motion")).toBe(false);
    expect(view.buttons().every(button => button.style[indexVar] === undefined)).toBe(true);
  }
  expect(storage.getItem).not.toHaveBeenCalled();
  expect(storage.setItem).not.toHaveBeenCalled();
});

it("keeps exclusive values last, keeps their click behavior and saves one shuffle per visit and question", () => {
  const storage = session();
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  const node = question("MultiChoiceCardGroup", { answer_order: shuffle, only_this: { values: ["pass", "false"] } });
  const view = page(node);
  const original = view.buttons();
  const grid = () => view.buttons().map(button => [button.style["--lg-gc-start"], button.style["--lg-gc-end"]]);
  const slots = grid();
  view.decorate(order, order);
  expect(view.values()).toEqual(["trail", "0", "coast", "false", "pass"]);
  expect(grid()).toEqual(slots);
  for (const [i, button] of original.entries()) {
    expect(view.buttons()).toContain(button);
    expect(button.getAttribute("data-analytics-id")).toBe(choices[i]!.analytics_id);
    expect(button.getAttribute("data-value")).toBe(String(choices[i]!.value));
  }
  expect(view.component.choices?.map(({ value, analytics_id }) => [value, analytics_id]))
    .toEqual(choices.map(({ value, analytics_id }) => [value, analytics_id]));
  vi.stubGlobal("Element", MiniNode);
  const received: string[] = [];
  view.doc.root.addEventListener("click", ({ target }) => received.push(target.closest("button")!.getAttribute("data-lg-choice")!));
  view.host.querySelector('button[data-lg-choice="false"]')!.click();
  expect(received).toEqual(["coast", "false"]);

  random.mockReturnValue(0.999);
  const reload = page(node);
  reload.decorate(order);
  expect(reload.values()).toEqual(view.values());
  expect(storage.setItem).toHaveBeenCalledTimes(1);
  const nextQuestion = page({ ...node, question_id: "q_other_routes" });
  nextQuestion.decorate(order);
  expect(nextQuestion.values()).not.toEqual(view.values());
  expect(storage.setItem).toHaveBeenCalledTimes(2);
  session();
  const nextVisit = page(node);
  nextVisit.decorate(order);
  expect(nextVisit.values()).toEqual(["coast", "trail", "0", "false", "pass"]);
});

it("recovers a bad saved permutation and retains the order if session storage is blocked", () => {
  const storage = session("private");
  storage.getItem.mockReturnValue("[0,0,0,0,0]");
  storage.setItem.mockImplementation(() => { throw new Error("Storage unavailable"); });
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  const node = question("MultiChoiceCardGroup", { answer_order: { ...shuffle, keep_special_last: false }, only_this: { values: ["pass"] } });
  const first = page(node);
  first.decorate(order);
  expect(first.values()).toEqual(["coast", "pass", "trail", "0", "false"]);
  storage.getItem.mockImplementation(() => { throw new Error("Storage unavailable"); });
  random.mockReturnValue(0.999);
  const second = page(node);
  second.decorate(order);
  expect(second.values()).toEqual(first.values());
});

it.each(["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid"] as const)(
  "keeps the authored Other trigger with its select on %s and honors the keep-last switch", type => {
    session();
    vi.spyOn(Math, "random").mockReturnValue(0);
    vi.stubGlobal("HTMLElement", MiniNode);
    vi.stubGlobal("__LG_DYN__", true);
    for (const keep_special_last of [true, false]) {
      const view = page(question(type, { answer_order: { ...shuffle, keep_special_last }, limit: reveal }));
      const trigger = view.host.querySelector("[data-lg-other-trigger]")!;
      const panel = view.host.querySelector("[data-lg-other-panel]")!;
      const options = panel.innerHTML;
      view.decorate(order, look);
      expect(view.buttons().at(-1) === trigger).toBe(keep_special_last);
      expect(view.host.children[view.host.children.indexOf(trigger) + 1]).toBe(panel);
      expect(panel.innerHTML).toBe(options);
      expect(openOtherPanel(trigger)).toBe(panel);
      expect(panel.hidden).toBe(false);
      expect(panel.querySelector("option[data-lg-choice]")!.getAttribute("data-analytics-id")).toBe("by_river");
      expect(view.buttons().map(button => button.style[indexVar])).toEqual(["0", "1", "2", "3", "4", "5"]);
      expect(panel.all().every(option => option.style[indexVar] === undefined)).toBe(true);
    }
  });

it.each(["order first", "look first"])("staggers the final shuffled positions with the real hooks (%s)", sequence => {
  session();
  vi.spyOn(Math, "random").mockReturnValue(0);
  for (const gap_s of [undefined, 0.1, 0.4, 1.25]) {
    const limit = gap_s === undefined ? reveal : { ...reveal, gap_s };
    const view = page(question("IconCardAnswerGrid", { answer_order: shuffle, limit }));
    view.decorate(limitHooks);
    expect(view.host.hasAttribute("data-l2-motion")).toBe(false);
    view.decorate(...(sequence === "order first" ? [order, look] : [look, order]));
    expect(view.values()).toEqual(["coast", "pass", "trail", "0", "false", null]);
    expect(view.host.getAttribute("data-l2-motion")).toBe("one_by_one");
    expect(view.host.style[gapVar]).toBe(`${gap_s ?? 0.4}s`);
    expect(view.buttons().map(button => button.style[indexVar])).toEqual(["0", "1", "2", "3", "4", "5"]);
    expect(view.host.querySelector("[data-lg-reveal]")).toBeNull();
  }
});

it("uses the theme entry animation with an indexed delay and shows every answer immediately for reduced motion", () => {
  const view = page(question("ButtonAnswerGroup", { limit: reveal }));
  const sheet = view.doc.getElementById("lg-dyn-l2-choice")!;
  expect(sheet.textContent).not.toContain("data-l2-motion");
  view.decorate(look);
  const motionCss = sheet.textContent;
  view.decorate(look);
  expect(sheet.textContent).toBe(motionCss);
  const selector = motionCss.match(/(\[data-l2-motion="one_by_one"\][^{]+)\{\s*animation:lg-dyn-enter/)?.[1];
  expect(selector).toContain("button[data-lg-other-trigger]");
  expect(selector).toContain(':not([data-lg-motion="pending"] *)');
  expect(motionCss).toContain(`animation-delay:calc(var(${indexVar}) * var(${gapVar},0.4s))`);
  expect(motionCss).toContain("lg-l2-answer-show 0s backwards");
  expect(motionCss).toContain("@keyframes lg-l2-answer-show{from{visibility:hidden}");
  expect(motionCss).toContain(`@media (prefers-reduced-motion: reduce){${selector}{animation:none}}`);
});

it("routes nested choice reveals to their first screen and leaves Contact's Stack with the container reveal", () => {
  const choice = question("ButtonAnswerGroup", { limit: reveal });
  const grid: LeadgenComponentNode = { type: "QuestionGrid", question_id: "grid", children: [choice] };
  const contact: LeadgenComponentNode = { type: "Stack", question_id: "contact", props: { dyn: { limit: reveal } } };
  const early = packsFor(config([grid], [choice]));
  expect(early.first.filter(pack => pack === "l2-choice")).toHaveLength(1);
  expect(early.later).not.toContain("l2-choice");
  const late = packsFor(config([contact], [grid]));
  expect(late.first).toContain("l3-layout");
  expect(late.first).not.toContain("l2-choice");
  expect(late.later).toContain("l2-choice");
  const view = page(contact);
  view.decorate(look);
  expect(view.host.hasAttribute("data-l2-motion")).toBe(false);
});

it("indexes the vehicle year slots and reapplies the visit order when the real lookup fills them", () => {
  const storage = session();
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  const observe = vi.fn();
  let onFill: () => void;
  vi.stubGlobal("MutationObserver", class {
    constructor(callback: () => void) { onFill = callback; }
    observe = observe;
  });
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("Option", class extends MiniNode {
    constructor(label: string, value: string) { super("option"); this.textContent = label; this.value = value; }
  });
  const node: LeadgenComponentNode = {
    type: "ButtonAnswerGroup", question_id: "year", internal_field: "year",
    props: {
      choice_source: "vehicle", vehicle_asks: "year", vehicle_make_field: "make", vehicle_year_cards: 3,
      dyn: { limit: reveal, answer_order: { ...shuffle, keep_special_last: false } },
    },
  };
  const view = page(node, {
    headline_text: "", subheadline_text: null,
    vehicle: { snapshot: "2026-11-23", sample: null, default_featured: [], logos: {}, makes: [] },
  });
  expect(view.host.querySelectorAll("button[data-lg-choice]")).toHaveLength(0);
  view.decorate(look, order, order);
  expect(view.host.querySelectorAll("[data-lg-vslot]").map(button => button.style[indexVar])).toEqual(["0", "1", "2"]);
  expect(view.host.querySelector("[data-lg-other-trigger]")!.style[indexVar]).toBe("3");
  expect(view.host.querySelector("[data-lg-vtext]")!.style[indexVar]).toBeUndefined();
  expect(observe.mock.calls).toEqual([[view.host, { subtree: true, attributes: true, attributeFilter: ["data-lg-choice"] }]]);
  const select = view.host.querySelector("select")!;
  Object.assign(select, { add: (option: MiniNode) => select.appendChild(option) });
  Object.defineProperty(select, "length", { set(n: number) { select.children.slice(n).forEach(option => select.removeChild(option)); } });
  const fill = (...years: string[]) => {
    vehicleFill(view.host, years.map(year => [year, year]), null);
    onFill();
    return view.buttons().filter(button => !button.hidden).map(button => [button.getAttribute("data-lg-choice"), button.style[indexVar]]);
  };
  const full = fill("2026", "2025", "2024", "2023");
  expect(full).toEqual([["2025", "0"], ["2024", "1"], [null, "2"], ["2026", "3"]]);
  expect(fill("2026", "2025")).toEqual([["2025", "0"], ["2026", "1"]]);
  random.mockReturnValue(0.999);
  expect(fill("2026", "2025", "2024", "2023")).toEqual(full);
  expect(fill("2026", "2025", "2024", "2023")).toEqual(full);
  expect(storage.setItem).toHaveBeenCalledTimes(2);
});
