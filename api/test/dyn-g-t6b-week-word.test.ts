// T6b: the "Weeks (Week 1 to N)" axis takes an optional word typed like the other
// axis labels. Empty keeps the English "Week" output exactly. Server markup, the
// built Visual packs, and the real Studio script.
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, projectVisualProps, validateVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";

interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
}

ensureDynamicRegistered();
// The Studio script builds its objects in its own realm.
const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;

function chart(props: VisualProps, values: Record<string, unknown> = {}) {
  const doc = miniDocument('<html><body><section data-lg-section-id="plan"></section></body></html>');
  const screen = doc.querySelector("section")!;
  const computed = (el: MiniNode) => ({ direction: "ltr", getPropertyValue: (key: string) => el.style[key] ?? "" });
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const frames: ((ms: number) => void)[] = [];
  const window = Object.assign(new EventTarget(), {
    __LG_DYN__: { register, vars: (ref: string) => values[ref], emit: vi.fn() },
  });
  const context = createContext({
    window, CustomEvent, getComputedStyle: computed, matchMedia: () => ({ matches: false }),
    document: { ...doc, createElementNS: (_ns: string, tag: string) => {
      const el = doc.createElement(tag);
      if (tag === "svg") Object.assign(el, { getBoundingClientRect: () => ({ width: 340 }) });
      if (tag === "text") Object.assign(el, { getComputedTextLength: () => el.textContent.length * 6 });
      return el;
    } },
    performance: { now: () => 0 },
    requestAnimationFrame(callback: (ms: number) => void) { frames.push(callback); return frames.length; },
    cancelAnimationFrame() {}, setTimeout, clearTimeout,
  });
  for (const name of visualDef.packs) runInContext(LG_DYN_PACKS[name]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  const host = screen.appendChild(doc.createElement("div"));
  host.setAttribute("data-lg-dyn", "Visual");
  host.setAttribute("data-lg-dyn-id", "chart");
  const projected = visualDef.project({ props }).props as VisualProps;
  for (const child of [...parseHtml(visualDef.renderServer!({ props })).childNodes]) host.appendChild(child);
  Object.assign(host.querySelector(".lg-dyn-visual")!.style, computed(host));
  Object.assign(host, { dispatchEvent: () => true });
  const spans = { s1: { var: "answer:plan_name" } };
  hooks.renderComponent({ type: "Visual", dyn_id: "chart", props: projected, dyn: { vars: { spans } } }, host);
  hooks.screenEnter(0, { section_public_id: "plan" }, screen);
  [...frames].forEach(callback => callback(5000));
  return host.querySelectorAll("text").map(el => el.textContent);
}

function weeks(axis: NonNullable<VisualProps["axis_ticks"]>): VisualProps {
  const props = defaultVisualProps("line");
  return { ...props, start: { num: 90 }, end: { num: 82 }, line: { ...props.line!, labels: "none" }, axis_ticks: axis };
}

describe("Week word on the Weeks axis", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 11, 8, 12), toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  it("writes the operator's word before each week number", () => {
    expect(chart(weeks({ weeks: true, week_word: "Semaine" }))).toEqual(["Semaine 1", "Semaine 2", "Semaine 3", "Semaine 4"]);
  });

  it("fills a picked value inside the word like the other axis labels", () => {
    expect(chart(weeks({ weeks: true, week_word: "{{v:s1}} week" }), { "answer:plan_name": "Walking" }))
      .toEqual(["Walking week 1", "Walking week 2", "Walking week 3", "Walking week 4"]);
  });

  it("keeps Week when the word is not set, and the start and goal labels still name the ends", () => {
    expect(chart(weeks({ weeks: true }))).toEqual(["Week 1", "Week 2", "Week 3", "Week 4"]);
    expect(chart(weeks({ weeks: true, start_label: "Today", goal_label: "Goal", week_word: "Sem." })))
      .toEqual(["Today", "Sem. 2", "Sem. 3", "Goal"]);
  });

  it("is an optional text of up to 40 characters, published only when set", () => {
    const props = weeks({ weeks: true, week_word: "Semaine" });
    expect(validateVisualProps(props)).toEqual([]);
    expect(projectVisualProps(props).axis_ticks).toEqual({ weeks: true, week_word: "Semaine" });
    expect(projectVisualProps(weeks({ weeks: true })).axis_ticks).toStrictEqual({ weeks: true });
    expect(validateVisualProps(weeks({ weeks: true, week_word: "x".repeat(41) })))
      .toMatchObject([{ path: "props.axis_ticks.week_word" }]);
  });
});

describe("Week word in the Studio", () => {
  it("is a text field in the Axis block, saved only when it has text", () => {
    const registered = dynInspectorGroups().find(group => group.key === "l6_visual")!;
    expect(registered.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`|[^\x00-\x7f]/);
    const document = miniDocument(`<body><main data-lg-quote-id="17"><div id="lg-studio-inspector">
      <div data-studio-panel="content">${studioDynInspectorPanels().content}</div></div></main></body>`);
    const root = document.querySelector('[data-dyn-group="l6_visual"]')!;
    type Group = { populate(node: unknown, root: MiniNode): void; collect(node: unknown, root: MiniNode): void };
    const handlers = new Map<string, Group>();
    runInNewContext(registered.script, {
      document, window: { __LG_STUDIO_DYN__: { group: (name: string, impl: Group) => handlers.set(name, impl) } },
      Event, fetch: vi.fn(async () => Response.json({ groups: [] })), URLSearchParams,
    });
    const group = handlers.get("l6_visual")!;
    const word = root.querySelector("#lg-l6-axis-week-word")!;
    expect(word.closest("[data-l6-axis-ticks]")).not.toBeNull();
    expect(word.getAttribute("type")).toBe("text");
    expect(word.getAttribute("maxlength")).toBe("40");
    expect(word.getAttribute("placeholder")).toBe("Week");
    expect(root.querySelector('label[for="lg-l6-axis-week-word"]')!.textContent).toBe("Week word");

    const node = { type: "Visual", props: structuredClone(defaultVisualProps("line")) as Record<string, unknown> };
    group.populate(node, root);
    expect(word.value).toBe("");
    root.querySelector("#lg-l6-axis-kind")!.value = "weeks";
    group.collect(node, root);
    expect(plain(node.props.axis_ticks)).toStrictEqual({ weeks: true });
    word.value = "Semaine";
    group.collect(node, root);
    expect(plain(node.props.axis_ticks)).toStrictEqual({ weeks: true, week_word: "Semaine" });
    expect(validateVisualProps(node.props)).toEqual([]);
    group.populate({ type: "Visual", props: structuredClone(defaultVisualProps("line")) }, root);
    expect(word.value).toBe("");
    group.populate(node, root);
    expect(word.value).toBe("Semaine");
    word.value = "";
    group.collect(node, root);
    expect(plain(node.props.axis_ticks)).toStrictEqual({ weeks: true });
  });
});
