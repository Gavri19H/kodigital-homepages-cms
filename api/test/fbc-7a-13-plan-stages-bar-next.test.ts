import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode, parseHtml } from "./helpers/mini-dom";

beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

const stages = ["Begin", "Practice", "Review", "Finish"].map(tab => ({ tab, title: tab, text: "" }));
const plan = (options: Record<string, unknown> = {}, id = "plan") =>
  ({ type: "PlanStages", question_id: id, props: { stages, ...options } });
const button = (id: string, label: string, type = "ContinueButton") => ({ type, question_id: id, props: { label } });
const proceed = button("proceed", "See my plan");
const manual = button("manual", "Go ahead", "AutoAdvanceButton");
function saved(nodes: unknown[]) {
  const content = { components: nodes };
  expect(validateSectionContent(content).errors).toEqual([]);
  return parseSectionComponents(JSON.stringify(content));
}
const markup = (nodes: unknown[]) => renderSectionComponents(saved(nodes), getFunnelDesign());

it("publishes the selected settings, accepts the slide label limit and leaves absent settings absent", () => {
  const options = { small_bar_fills: true, next_label: "🌱".repeat(40) };
  expect(projectSectionComponents(saved([plan(options)]))[0]!.props).toEqual({ stages, ...options });
  expect(projectSectionComponents(saved([plan()]))[0]!.props).toEqual({ stages });
});

it.each([
  { field: "small_bar_fills", value: "true", message: /on or off/i },
  { field: "small_bar_fills", value: null, message: /on or off/i },
  { field: "next_label", value: false, message: /80 characters/i },
  { field: "next_label", value: null, message: /80 characters/i },
  { field: "next_label", value: "x".repeat(81), message: /80 characters/i },
  { field: "next_label", value: "🌱".repeat(41), message: /80 characters/i },
])("rejects $field = $value at its saved path with an actionable message", ({ field, value, message }) => {
  const { errors } = validateSectionContent({ components: [plan({ [field]: value })] });
  expect(errors).toEqual([expect.objectContaining({ path: "components[0].props." + field, message: expect.stringMatching(message) })]);
});

it("renders the first fill directly beneath the tabs at every table size, with themed colours and reduced motion", () => {
  for (let count = 2; count <= 8; count++) {
    const rows = Array.from({ length: count }, (_, i) => ({ ...stages[0]!, tab: String(i + 1) }));
    const host = parseHtml(markup([plan({ stages: rows, small_bar_fills: true })])).querySelector('[data-lg-dyn="PlanStages"]')!;
    const tabs = host.querySelector('[role="tablist"]')!;
    const track = host.children[host.children.indexOf(tabs) + 1]!;
    const fill = track.querySelector('[role="progressbar"]')!;
    expect(fill.getAttribute("style")).toContain("width:" + 100 / count + "%");
    expect(fill.getAttribute("aria-valuenow")).toBe("1");
    expect(fill.getAttribute("aria-valuemax")).toBe(String(count));
    const css = host.querySelectorAll("style").map(style => style.textContent).join("");
    expect(css).toMatch(/\.lg-plan-bar\s*\{[^}]*height:[^}]*background:var\(--lg-dyn-role-/);
    expect(css).toMatch(/\.lg-plan-bar [^{]+\{[^}]*background:var\(--lg-dyn-role-[^}]*transition:width/);
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*transition:none/);
  }
});

function visitor(nodes: unknown[], answers: Record<string, string> = {}) {
  const pages = [saved(nodes), saved([button("outside", "Other section")])];
  const sections = pages.map((page, section_index) => ({ section_index, components: projectSectionComponents(page) }));
  const document = miniDocument("<html><body>" + pages.map(page =>
    "<section data-lg-section>" + renderSectionComponents(page, getFunnelDesign()) + "</section>").join("") + "</body></html>");
  for (const el of document.root.all()) {
    Object.assign(el, { dataset: { lgDyn: el.getAttribute("data-lg-dyn") } });
    Object.defineProperty(el, "parentElement", { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null });
  }
  // Deliver observed attribute, child-list and subtree-text changes on the next flush.
  const checks = new Set<() => void>();
  class Observer {
    private subscriptions: (() => void)[] = [];
    constructor(private notify: () => void) {}
    observe(node: MiniNode, options: { attributeFilter?: string[]; childList?: boolean; subtree?: boolean }) {
      const read = (): (MiniNode | string | null)[] => {
        if (options.attributeFilter) return options.attributeFilter.map(name => node.getAttribute(name));
        if (options.subtree) return [node.textContent];
        return options.childList ? [...node.childNodes] : [];
      };
      let previous = read();
      const check = () => {
        const next = read();
        if (next.length !== previous.length || next.some((value, i) => value !== previous[i])) {
          previous = next;
          this.notify();
        }
      };
      this.subscriptions.push(check);
      checks.add(check);
    }
    disconnect() { this.subscriptions.forEach(check => checks.delete(check)); }
  }
  const window = Object.assign(new EventTarget(), { getComputedStyle: () => ({ direction: "ltr" }) });
  const warn = vi.fn();
  const context = createContext({ window, document, MutationObserver: Observer, CustomEvent, CSS: { escape: String },
    Node: { TEXT_NODE: 3 }, Element: MiniNode, HTMLElement: MiniNode, console: { warn } });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context);
  for (const name of ["l1", "plan-stages"]) runInContext(LG_DYN_PACKS[name]!.js, context);
  const [section, outside] = document.querySelectorAll("section") as [MiniNode, MiniNode];
  const boot = () => runtime.c("boot", { config: { sections }, answers: () => answers, current: () => 0,
    sectionEl: (i: number) => [section, outside][i] });
  return { runtime, section, outside, boot, warn, flush: () => checks.forEach(check => check()),
    enter: () => runtime.c("screenEnter", 0, sections[0], section), leave: () => runtime.c("screenLeave", 0, sections[0]) };
}

const visibleLabel = (button: MiniNode) => button.childNodes.filter(node => !node.hidden).map(node => node.textContent).join("");

it("updates the bar and both kinds of Continue button by tab and Continue, and restores the original nodes on leave", () => {
  const visit = visitor([plan({ small_bar_fills: true, next_label: "Next" }), proceed, manual]);
  const buttons = visit.section.querySelectorAll("[data-lg-continue]");
  expect(buttons).toHaveLength(2);
  const originals = buttons.map(button => [...button.childNodes]);
  const fill = visit.section.querySelector('[role="progressbar"]')!;
  const tabs = visit.section.querySelectorAll('[role="tab"]');
  expect(fill.getAttribute("style")).toContain("width:25%");
  visit.boot();
  function checkStage(index: number) {
    expect(tabs[index]!.getAttribute("aria-selected")).toBe("true");
    expect(fill.style.width || fill.getAttribute("style")!.slice("width:".length)).toBe((index + 1) * 25 + "%");
    expect(fill.getAttribute("aria-valuenow")).toBe(String(index + 1));
    expect(buttons.map(visibleLabel)).toEqual(index === 3 ? ["See my plan", "Go ahead"] : ["Next", "Next"]);
    expect(visibleLabel(visit.outside.querySelector("[data-lg-continue]")!)).toBe("Other section");
  }
  function checkOriginals() {
    buttons.forEach((button, index) => {
      expect(button.childNodes).toHaveLength(originals[index]!.length);
      originals[index]!.forEach((node, i) => expect(button.childNodes[i]).toBe(node));
    });
  }
  checkStage(0);
  expect(visit.runtime.c("beforeNext", 0)).toBe(false);
  checkStage(1);
  tabs[2]!.click();
  checkStage(2);
  expect(visit.runtime.c("beforeNext", 0)).toBe(false);
  checkStage(3);
  checkOriginals();
  expect(visit.runtime.c("beforeNext", 0)).not.toBe(false);
  tabs[1]!.click();
  checkStage(1);
  visit.leave();
  checkOriginals();
  expect(buttons.map(visibleLabel)).toEqual(["See my plan", "Go ahead"]);
  visit.enter();
  checkStage(0);
  expect(visit.warn.mock.calls).toEqual([]);
});

it("fills picked values with the part's span map while each original button keeps its own copy", async () => {
  const question = { type: "FreeTextQuestion", question_id: "name", question_key: "name", internal_field: "name", props: {} };
  const dyn = { vars: { spans: { who: { var: "answer:name" } } } };
  const answers = { name: "Maya" };
  const original = { ...proceed, props: { label: "Plan for {{v:who}}", dyn } };
  const manualWithValue = { ...manual, props: { label: "Go, {{v:who}}", dyn } };
  const visit = visitor([question, plan({ next_label: "Next <{{v:who}}>", dyn }), original, manualWithValue], answers);
  visit.boot();
  await Promise.resolve(); // L1 refills its text nodes after boot, including the bare manual label.
  visit.flush();
  const buttons = visit.section.querySelectorAll("[data-lg-continue]");
  expect(buttons.map(visibleLabel)).toEqual(["Next <Maya>", "Next <Maya>"]);
  expect(visit.section.querySelector('[role="progressbar"]')).toBeNull();
  answers.name = "Sam & Jo";
  visit.runtime.c("answer", "name", answers.name);
  visit.flush();
  expect(buttons.map(visibleLabel)).toEqual(["Next <Sam & Jo>", "Next <Sam & Jo>"]);
  visit.leave();
  expect(buttons.map(visibleLabel)).toEqual(["Plan for Sam & Jo", "Go, Sam & Jo"]);
  expect(visit.warn.mock.calls).toEqual([]);
});

it("uses the label of the next visible part when several stage tables share a section", () => {
  const visit = visitor([plan({ next_label: "Next step" }), plan({ next_label: "Next month" }, "months"), proceed]);
  visit.boot();
  const button = visit.section.querySelector("[data-lg-continue]")!;
  const hosts = visit.section.querySelectorAll('[data-lg-dyn="PlanStages"]');
  expect(visibleLabel(button)).toBe("Next step");
  hosts[0]!.setAttribute("inert", "");
  visit.flush();
  expect(visibleLabel(button)).toBe("Next month");
  hosts[0]!.removeAttribute("inert");
  visit.flush();
  expect(visibleLabel(button)).toBe("Next step");
  for (const host of hosts) host.querySelectorAll('[role="tab"]')[3]!.click();
  expect(visibleLabel(button)).toBe("See my plan");
  expect(visit.warn.mock.calls).toEqual([]);
});

it("keeps the base HTML and Continue behaviour when both settings are absent or switched off", () => {
  const base = markup([plan(), proceed]);
  const off = { small_bar_fills: false, next_label: "" };
  expect(markup([plan(off), proceed])).toBe(base);
  expect(base).not.toMatch(/lg-plan-bar|role="progressbar"|data-lg-plan-next/);
  for (const props of [{}, off, { small_bar_fills: true }]) {
    const visit = visitor([plan(props), proceed]);
    const button = visit.section.querySelector("[data-lg-continue]")!;
    const before = button.innerHTML;
    visit.boot();
    for (let index = 0; index < stages.length; index++) {
      expect(button.innerHTML).toBe(before);
      expect(visit.runtime.c("beforeNext", 0)).toBe(index === stages.length - 1 ? undefined : false);
    }
    visit.leave();
    expect(button.innerHTML).toBe(before);
    expect(visit.warn.mock.calls).toEqual([]);
  }
});
