import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { LimitOptions, ShowAsOptions } from "../src/public/leadgen/dynamic/l3/options";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { EVENT_PART_ENTER } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

function container(limit?: LimitOptions) {
  return {
    type: "Stack" as const, question_id: "tips",
    props: { gap: "m", dyn: { stick: { to: "top" }, ...(limit && { limit }) } },
  };
}

type Group = {
  populate(node: LeadgenComponentNode, root: MiniNode): void;
  collect(node: LeadgenComponentNode, root: MiniNode): void;
};

function inspector() {
  const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "limit");
  if (!group) throw new Error("The Limits and reveal group is missing");
  const document = miniDocument(`<section>${group.html()}</section>`);
  const root = document.querySelector("section")!;
  const groups: Record<string, Group> = {};
  runInNewContext(group.script, {
    document, window: { __LG_STUDIO_DYN__: { group(key: string, api: Group) { groups[key] = api; } } },
  });
  function labelled(name: string) {
    const label = root.querySelectorAll("label").find(el => el.textContent.trim() === name);
    const id = label?.getAttribute("for");
    const field = id && document.getElementById(id);
    if (!field) throw new Error(`Missing control labelled "${name}"`);
    return field;
  }
  const max = labelled("Show at most (items)");
  const reveal = labelled("Reveal items");
  const gap = labelled("Gap between items (seconds)");
  function option(label: string) {
    const choice = reveal.querySelectorAll("option").find(el => el.textContent === label);
    if (!choice) throw new Error(`Missing reveal choice "${label}"`);
    return choice.value;
  }
  return {
    group, labelled, max, reveal, gap, all: option("All at once"), one: option("One by one"),
    populate(node: LeadgenComponentNode) { groups.limit!.populate(node, root); },
    save(node: LeadgenComponentNode) {
      groups.limit!.collect(node, root);
      expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    },
  };
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Limits and reveal in the container inspector", () => {
  it("offers both settings on the four container types and omits untouched defaults", () => {
    const ui = inspector();
    expect(ui.group).toMatchObject({
      title: "Limits and reveal", tab: "content",
      target: { kind: "component", forTypes: ["Stack", "GridContainer", "Columns", "CardPanel"] },
    });
    expect(ui.group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
    const plain = { type: "Stack" as const, question_id: "plain" };
    ui.populate(plain);
    expect([ui.max.value, ui.reveal.value, ui.gap.value, ui.gap.disabled]).toEqual(["", ui.all, "0.4", true]);
    for (const [field, min, max] of [[ui.max, "1", "50"], [ui.gap, "0.1", "5"]] as const) {
      expect([field.getAttribute("type"), field.getAttribute("min"), field.getAttribute("max")]).toEqual(["number", min, max]);
    }
    expect(ui.reveal.tagName).toBe("SELECT");
    ui.save(plain);
    expect(plain).toEqual({ type: "Stack", question_id: "plain" });
  });

  it("round-trips a cap, a reveal with its implicit or explicit gap, and their combination", () => {
    const ui = inspector();
    const saved: LimitOptions[] = [
      { max: 1 }, { max: 50 }, { reveal: "one_by_one" }, { reveal: "one_by_one", gap_s: 0.4 },
      { max: 5, reveal: "one_by_one", gap_s: 0.125 },
    ];
    for (const limit of saved) {
      const node = container(limit);
      const before = structuredClone(node);
      ui.populate(node);
      expect(ui.max.value).toBe(String(limit.max ?? ""));
      expect(ui.reveal.value).toBe(limit.reveal ? ui.one : ui.all);
      expect(ui.gap.value).toBe(String(limit.gap_s ?? 0.4));
      expect(ui.gap.disabled).toBe(!limit.reveal);
      ui.save(node);
      expect(node).toEqual(before);
    }
  });

  it("saves edits through the section gate and removes only the cleared setting", () => {
    const node = container();
    const ui = inspector();
    ui.populate(node);
    ui.max.value = "5";
    ui.reveal.value = ui.one;
    ui.save(node);
    expect(ui.gap.disabled).toBe(false);
    ui.gap.value = "0.75";
    ui.save(node);
    expect(toPublicComponent(node).dyn?.limit).toEqual({ max: 5, reveal: "one_by_one", gap_s: 0.75 });
    ui.max.value = "";
    ui.save(node);
    expect(node.props.dyn.limit).toEqual({ reveal: "one_by_one", gap_s: 0.75 });
    ui.max.value = "8";
    ui.reveal.value = ui.all;
    ui.save(node);
    expect(ui.gap.disabled).toBe(true);
    expect(node.props.dyn.limit).toEqual({ max: 8 });
    ui.max.value = "";
    ui.save(node);
    expect(node).toEqual(container());
  });

  it("picks an optional minimum, rejects a minimum above the cap and removes a cleared minimum", () => {
    const ui = inspector();
    const node = container();
    ui.populate(node);
    const min = ui.labelled("Show at least (fill with the first hidden items)");
    expect(min.tagName).toBe("SELECT");
    min.value = "4";
    ui.max.value = "6";
    ui.save(node);
    expect(toPublicComponent(node).dyn?.limit).toEqual({ min: 4, max: 6 });
    ui.populate(node);
    expect(min.value).toBe("4");
    expect(validateSectionContent({ components: [container({ min: 4, max: 3 })] }).ok).toBe(false);
    min.value = "";
    ui.save(node);
    expect(toPublicComponent(node).dyn?.limit).toEqual({ max: 6 });
  });
});

type VisitorHooks = {
  decorateComponent(comp: object, el: MiniNode): void;
  screenEnter(index: number, section: object, root: MiniNode): void;
  screenLeave(index: number, section: object): void;
  answer(key: string, value: unknown): void;
};

// Import the browser implementation without pulling DOM types into the worker project.
const { limitHooks, overIndexes, revealTimes } = await vi.importActual<{
  limitHooks: VisitorHooks;
  overIndexes(passing: boolean[], max?: number): number[];
  revealTimes(count: number, gap_s?: number): number[];
}>("../src/public/leadgen/dynamic/l3/client/limit");
const { applyComponentVisibility } = await vi.importActual<{
  applyComponentVisibility(el: MiniNode, changes: { question_id: string; visible: boolean }[]): void;
}>("../src/public/leadgen/runtime/render");
const { slidesHooks } = await vi.importActual<{
  slidesHooks: Pick<VisitorHooks, "decorateComponent">;
}>("../src/public/leadgen/dynamic/l3/client/slides");
const { collapsibleHooks } = await vi.importActual<{
  collapsibleHooks: Pick<VisitorHooks, "decorateComponent">;
}>("../src/public/leadgen/dynamic/l3/client/collapsible");

it("keeps the first passing indexes for every six-item visibility pattern and either cap boundary", () => {
  const patterns = Array.from({ length: 64 }, (_, mask) =>
    Array.from({ length: 6 }, (_, i) => Boolean(mask & (1 << i))));
  patterns.push([], Array.from({ length: 97 }, (_, i) => i % 3 !== 1));
  for (const passing of patterns) {
    const indexes = passing.flatMap((shown, i) => shown ? [i] : []);
    for (const max of [undefined, 1, 2, 5, 50]) {
      expect(overIndexes(passing, max)).toEqual(indexes.slice(max ?? indexes.length));
    }
  }
});

it("spaces reveal offsets from zero in milliseconds using the authored or default gap", () => {
  for (const count of [0, 1, 3, 50]) {
    for (const gap of [undefined, 0.1, 0.125, 0.4, 5]) {
      const times = revealTimes(count, gap);
      expect(times).toHaveLength(count);
      times.forEach((time, i) => expect(time).toBeCloseTo(i * (gap ?? 0.4) * 1000, 8));
    }
  }
});

type Change = { type: "attributes"; target: MiniNode; attributeName: "hidden" };

function tip(i: number): LeadgenComponentNode {
  return {
    type: "TextBlock", question_id: `tip_${i}`, props: { text: `Tip ${i}` },
    conditional: { when: "route", op: "eq", value: "trail" },
  };
}

function routeChoice(): LeadgenComponentNode {
  return {
    type: "DropdownQuestion", question_id: "route_choice", internal_field: "route_choice",
    props: { label: "Which route?", helper: "Choose a route." },
    choices: [
      { label: "Trail", value: "trail", analytics_id: "trail" },
      { label: "Road", value: "road", analytics_id: "road" },
    ],
  };
}

// The slides decorator uses reflected DOM attributes when it builds its track and controls.
function slideElement(el: MiniNode) {
  Object.defineProperty(el, "id", {
    get: () => el.getAttribute("id") ?? "", set: (id: string) => el.setAttribute("id", id),
  });
  return Object.assign(el, {
    dataset: new Proxy({}, {
      set(_, key: string, value: string) {
        el.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
        return true;
      },
    }),
    toggleAttribute(key: string, present: boolean) {
      if (present) el.setAttribute(key, "");
      else el.removeAttribute(key);
    },
    insertBefore(child: MiniNode, reference: MiniNode) {
      if (child.parentNode) child.parentNode.removeChild(child);
      el.childNodes.splice(el.childNodes.indexOf(reference), 0, child);
      child.parentNode = el;
    },
  });
}

// Advance one browser frame and deliver visibility mutations independently so
// the answer hook and the observer each have to work without the other.
function visitor(limit: LimitOptions, childrenOrCount: LeadgenComponentNode[] | number, options: {
  prefersReduced?: boolean; themeReduce?: string; showAs?: ShowAsOptions; deferDecoration?: boolean;
} = {}) {
  vi.useFakeTimers({ now: 0 });
  const { prefersReduced = false, themeReduce = "", showAs } = options;
  const children = typeof childrenOrCount === "number"
    ? Array.from({ length: childrenOrCount }, (_, i) => tip(i)) : childrenOrCount;
  const node = { ...container(limit), children };
  if (showAs) Object.assign(node.props.dyn, { show_as: showAs });
  const markup = renderSectionComponents([node], getFunnelDesign());
  const doc = miniDocument(`<html><head></head><body><section>${markup}</section></body></html>`);
  const section = doc.querySelector("section")!;
  const list = section.querySelector('[data-question-id="tips"]')!;
  const items = children.map(child => list.querySelector(`[data-question-id="${child.question_id}"]`)!);
  if (showAs?.mode === "slides") {
    doc.root.all().forEach(slideElement);
    const createElement = doc.createElement;
    doc.createElement = tag => slideElement(createElement(tag));
  }
  Object.assign(section, { contains: (el: MiniNode) => el === section || section.all().includes(el) });
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" && prefersReduced }));
  vi.stubGlobal("getComputedStyle", (el: MiniNode) => ({
    display: el.hidden || el.hasAttribute("data-lg-dyn-over") || el.hasAttribute("data-lg-limit-empty")
      ? "none" : el.style.display ?? "block",
    getPropertyValue: (key: string) => key === "--lg-dyn-motion-reduce" ? themeReduce : "",
  }));
  const frames = new Map<number, (now: number) => void>();
  let nextFrame = 0;
  vi.stubGlobal("requestAnimationFrame", (draw: (now: number) => void) => { frames.set(++nextFrame, draw); return nextFrame; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  const observers = new Map<MiniNode, (changes: Change[]) => void>();
  vi.stubGlobal("MutationObserver", class {
    private root?: MiniNode;
    constructor(private callback: (changes: Change[]) => void) {}
    observe(target: MiniNode, options: object) {
      expect(options).toMatchObject({ attributes: true, subtree: true, attributeFilter: ["hidden"] });
      this.root = target;
      observers.set(target, this.callback);
    }
    disconnect() { if (this.root) observers.delete(this.root); }
  });
  const history = items.map(item => {
    const transitions: string[] = [];
    const set = item.setAttribute.bind(item);
    item.setAttribute = (key, value) => {
      if (key === "data-lg-reveal" && item.getAttribute(key) !== value) transitions.push(value);
      set(key, value);
    };
    return transitions;
  });
  const comp = toPublicComponent(node);
  const config = { section_index: 3, section_public_id: "journey", components: [comp] };
  function decorate() {
    if (showAs?.mode === "slides") slidesHooks.decorateComponent(comp, list);
    if (showAs?.mode === "collapsible") {
      Object.assign(doc, { createElementNS: (_ns: string, tag: string) => doc.createElement(tag) });
      collapsibleHooks.decorateComponent(comp, list);
    }
    limitHooks.decorateComponent(comp, list);
  }
  if (!options.deferDecoration) decorate();
  return {
    doc, list, items, history, decorate,
    enter: () => limitHooks.screenEnter(config.section_index, config, section),
    leave: (index = config.section_index) => limitHooks.screenLeave(index, config),
    answer: () => limitHooks.answer("route", "trail"),
    frame() {
      for (const [id, draw] of [...frames]) if (frames.delete(id)) draw(performance.now());
      vi.advanceTimersByTime(0);
    },
    visibility(passing: boolean[]) {
      applyComponentVisibility(section, passing.map((visible, i) => ({ question_id: children[i]!.question_id, visible })));
    },
    notify(...targets: MiniNode[]) {
      for (const [observed, dispatch] of observers) {
        const changed = targets.filter(el => observed === el || observed.all().includes(el));
        if (changed.length) dispatch(changed.map(target => ({ target, type: "attributes", attributeName: "hidden" })));
      }
    },
    reveals: () => items.map(item => item.getAttribute("data-lg-reveal")),
    over: () => items.flatMap((item, i) => item.hasAttribute("data-lg-dyn-over") ? [i] : []),
  };
}

describe("visitor limits and reveal", () => {
  it("X4 A17 keeps the reveal queue moving when the centred card collapses waiting items", () => {
    const ui = visitor({ reveal: "one_by_one", gap_s: 0.4 }, 3);
    ui.list.closest(".lg-question-card")!.setAttribute("data-lg-vertical", "center");
    vi.stubGlobal("getComputedStyle", (node: MiniNode) => ({
      display: node.hidden || node.getAttribute("data-lg-reveal") === "wait" ? "none" : "block",
      getPropertyValue: () => "",
    }));
    ui.enter();
    ui.frame();
    expect(ui.reveals()).toEqual(["shown", "wait", "wait"]);
    vi.advanceTimersByTime(400);
    expect(ui.reveals()).toEqual(["shown", "shown", "wait"]);
    vi.advanceTimersByTime(400);
    expect(ui.reveals()).toEqual(["shown", "shown", "shown"]);
    ui.leave();
  });

  it("keeps matches first, tops up in authored order, and removes the fillers as new matches appear", () => {
    const ui = visitor({ min: 4, max: 6 }, 8);
    const original = ui.items.map(item => item.getAttribute("data-question-id"));
    const visibleIds = () => ui.list.querySelectorAll("[data-question-id]").filter(el =>
      (!el.hidden || el.hasAttribute("data-lg-limit-fill")) && !el.hasAttribute("data-lg-dyn-over")
    ).map(el => el.getAttribute("data-question-id"));
    ui.visibility([false, false, true, false, false, false, true, false]);
    ui.enter();
    ui.frame();
    expect(visibleIds()).toEqual([original[2], original[6], original[0], original[1]]);
    ui.visibility([false, true, true, true, true, true, true, true]);
    ui.answer();
    ui.frame();
    expect(visibleIds()).toEqual(original.slice(1, 7));
    ui.visibility(Array(8).fill(false));
    ui.answer();
    ui.frame();
    expect(visibleIds()).toEqual(original.slice(0, 4));
    ui.leave();
  });
  it("numbers the shown items of a ranked list by shown position and colours them from the theme", () => {
    const ui = visitor({ ranked: true, colour_by_position: true, max: 5 }, 7);
    for (const el of ui.list.all()) {
      Object.assign(el.style, {
        setProperty(key: string, value: string) { (el.style as Record<string, unknown>)[key] = value; },
        removeProperty(key: string) { delete (el.style as Record<string, unknown>)[key]; },
      });
    }
    const ranks = () => ui.items.map(item => item.getAttribute("data-lg-rank"));
    const colours = () => ui.items.map(item => (item.style as Record<string, string>)["--lg-rank-colour"] ?? null);
    ui.visibility([false, true, false, true, true, true, true]);
    ui.enter();
    ui.frame();
    expect(ranks()).toEqual([null, "1", null, "2", "3", "4", "5"]);
    expect(ui.list.getAttribute("data-lg-rank-count")).toBe("5");
    expect(colours()).toEqual([null, "var(--lg-error)", null, "var(--lg-accent)", "var(--lg-accent)", "var(--lg-primary)", "var(--lg-success)"]);
    expect((ui.items[1]!.style as Record<string, string>)["--lg-dyn-visual-line"]).toBe("var(--lg-error)");
    ui.visibility([true, true, false, false, false, false, true]);
    ui.answer();
    ui.frame();
    expect(ranks()).toEqual(["1", "2", null, null, null, null, "3"]);
    expect(ui.list.getAttribute("data-lg-rank-count")).toBe("3");
    expect(colours()).toEqual(["var(--lg-error)", "var(--lg-accent)", null, null, null, null, "var(--lg-accent)"]);
    ui.leave();
  });

  it("ranks fillers after the matches and leaves an unranked list unnumbered", () => {
    const ranked = visitor({ ranked: true, min: 3 }, 4);
    ranked.visibility([false, false, true, false]);
    ranked.enter();
    ranked.frame();
    expect(ranked.items.map(item => item.getAttribute("data-lg-rank"))).toEqual(["2", "3", "1", null]);
    expect(ranked.items[0]!.getAttribute("data-lg-limit-fill")).toBe("block");
    expect(ranked.items[0]!.hidden).toBe(true);
    const rules = ranked.doc.getElementById("lg-l3-limit")!.textContent;
    expect(rules).toContain('[data-lg-limit-fill="flex"][hidden]{display:flex !important}');
    ranked.leave();
    const plain = visitor({ max: 2 }, 3);
    plain.enter();
    plain.frame();
    expect(plain.items.map(item => item.getAttribute("data-lg-rank"))).toEqual([null, null, null]);
    expect(plain.list.hasAttribute("data-lg-rank-count")).toBe(false);
    plain.leave();
  });

  it("counts authored components in placement rows and hides each slot with its component", () => {
    const row = { row: "pair" };
    const ui = visitor({ max: 2, reveal: "one_by_one" }, [
      { ...tip(0), layout: { nudge_x: 4 } },
      { type: "FreeTextQuestion", question_id: "note", internal_field: "note", layout: row, props: { label: "Your note" } },
      { type: "CardPanel", question_id: "card", layout: row, children: [tip(5), tip(6)] },
      { ...tip(3), layout: { nudge_y: 4 } },
    ]);
    const slots = ui.items.map(item => item.closest(".lg-el")!);
    expect(ui.list.querySelector(".lg-el-row")!.children).toEqual([slots[1], slots[2]]);
    expect(slots[1]!.querySelector(".lg-label")?.textContent).toBe("Your note");
    ui.visibility([false, true, true, true]);
    applyComponentVisibility(ui.list, [{ question_id: "tip_5", visible: false }]);
    ui.enter();
    ui.frame();

    expect(ui.list.querySelectorAll("[data-lg-dyn-over]")).toEqual([slots[3]]);
    expect(ui.list.querySelectorAll('[data-lg-reveal="shown"]')).toEqual([slots[1]]);
    expect(ui.list.querySelectorAll('[data-lg-reveal="wait"]')).toEqual([slots[2]]);
    expect(ui.items[0]!.hidden).toBe(true);
    expect(slots[0]!.hasAttribute("data-lg-limit-empty")).toBe(true);
    expect(slots.every(slot => !slot.hidden)).toBe(true);
    const css = ui.doc.getElementById("lg-l3-limit")!.textContent.replace(/\s+/g, "");
    expect(css).toMatch(/\[data-lg-limit-empty\][^{]*\{display:none!important\}/);
    vi.advanceTimersByTime(400);
    expect(slots[2]!.getAttribute("data-lg-reveal")).toBe("shown");

    ui.visibility([true, false, true, true]);
    ui.notify(ui.items[0]!, ui.items[1]!);
    expect(slots[0]!.hasAttribute("data-lg-limit-empty")).toBe(false);
    expect(slots[0]!.getAttribute("data-lg-reveal")).toBe("shown");
    expect(slots[1]!.hasAttribute("data-lg-limit-empty")).toBe(true);
    expect(ui.list.querySelectorAll("[data-lg-dyn-over]")).toEqual([slots[3]]);
    ui.leave();
    expect(ui.list.querySelectorAll("[data-lg-reveal]")).toHaveLength(0);
  });

  it.each(["tabs", "dots", "arrows"] as const)("counts and reveals only marked slides with %s navigation", nav => {
    const ui = visitor({ max: 2, reveal: "one_by_one" }, [
      { ...tip(0), layout: { nudge_x: 4 } },
      { ...tip(1), layout: { row: "pair" } }, { ...tip(2), layout: { row: "pair" } },
      { ...tip(3), layout: { nudge_y: 4 } }, routeChoice(),
    ], { showAs: { mode: "slides", nav } });
    const track = ui.list.querySelector("[data-lg-slide-track]")!;
    const slides = track.children;
    expect(slides).toHaveLength(6);
    expect(slides.every(slide => slide.hasAttribute("data-lg-slide"))).toBe(true);
    // The slides decorator puts the dropdown's separate label in the track as well.
    const label = track.querySelector(".lg-label")!;
    const helper = track.querySelector(".lg-field-help")!;
    const choice = ui.items[4]!.closest("[data-lg-slide]")!;
    expect(label.getAttribute("data-lg-slide")).toBe("");
    const controls = ui.list.querySelector(`[data-lg-slide-nav="${nav}"]`)!;
    const buttons = controls.querySelectorAll("button");
    expect(buttons).toHaveLength(nav === "arrows" ? 2 : slides.length);

    ui.visibility([false, false, true, true, true]);
    ui.enter();
    ui.frame();
    expect(ui.list.querySelectorAll("[data-lg-dyn-over]")).toEqual([choice]);
    expect(ui.list.querySelectorAll('[data-lg-reveal="shown"]')).toEqual([slides[1]]);
    expect(ui.list.querySelectorAll('[data-lg-reveal="wait"]')).toEqual([slides[2]]);
    vi.advanceTimersByTime(400);
    expect(slides[2]!.getAttribute("data-lg-reveal")).toBe("shown");

    ui.visibility([false, false, false, true, true]);
    ui.notify(ui.items[2]!);
    expect(ui.list.querySelectorAll("[data-lg-dyn-over]")).toHaveLength(0);
    expect(choice.getAttribute("data-lg-reveal")).toBe("shown");
    for (const chrome of [track, label, helper, controls, ...buttons]) {
      expect(chrome.hasAttribute("data-lg-dyn-over") || chrome.hasAttribute("data-lg-reveal")).toBe(false);
    }
    ui.leave();
    expect(ui.list.querySelectorAll("[data-lg-reveal]")).toHaveLength(0);
  });

  it("caps and reveals the complete field box around an unplaced authored input", () => {
    const ui = visitor({ max: 2, reveal: "one_by_one" }, [
      tip(0), tip(1),
      { type: "FreeTextQuestion", question_id: "note", internal_field: "note", props: { label: "Note", helper: "Optional" } },
    ]);
    const input = ui.items[2]!;
    const box = input.closest(".lg-field-boxed")!;
    expect(box.querySelector(".lg-label")?.textContent).toBe("Note");
    expect(box.querySelector(".lg-field-help")?.textContent).toBe("Optional");
    ui.enter();
    ui.frame();
    expect(ui.list.querySelectorAll("[data-lg-dyn-over]")).toEqual([box]);
    ui.visibility([false, true, true]);
    ui.notify(ui.items[0]!);
    expect(box.getAttribute("data-lg-reveal")).toBe("wait");
    expect(input.hasAttribute("data-lg-reveal")).toBe(false);
    vi.advanceTimersByTime(800);
    expect(box.getAttribute("data-lg-reveal")).toBe("shown");
    ui.visibility([false, true, false]);
    ui.notify(input);
    expect(box.hasAttribute("data-lg-limit-empty")).toBe(true);
    ui.leave();
  });

  it("keeps a dropdown's sibling label and helper with the field through a cap, show-when and reveal", () => {
    const ui = visitor({ max: 2, reveal: "one_by_one" }, [tip(0), tip(1), routeChoice()]);
    const select = ui.items[2]!;
    const field = select.closest(".lg-field-boxed") ?? select;
    const label = ui.list.querySelector(".lg-label")!;
    const helper = ui.list.querySelector(".lg-field-help")!;
    expect(ui.list.children.slice(2)).toEqual([label, field, helper]);
    ui.enter();
    ui.frame();
    expect(ui.list.querySelectorAll("[data-lg-dyn-over]")).toEqual([field]);
    expect(field.getAttribute("data-lg-limit-field")).toBe("");
    ui.visibility([true, true, false]);
    ui.notify(select);
    expect(field.getAttribute("data-lg-limit-field")).toBe("hidden");
    ui.visibility([false, true, true]);
    ui.notify(select, ui.items[0]!);
    expect(field.getAttribute("data-lg-limit-field")).toBe("");
    expect(field.getAttribute("data-lg-reveal")).toBe("wait");
    vi.advanceTimersByTime(800);
    expect(field.getAttribute("data-lg-reveal")).toBe("shown");
    for (const companion of [label, helper]) {
      expect(companion.hasAttribute("data-lg-dyn-over") || companion.hasAttribute("data-lg-reveal")).toBe(false);
    }
    const rules = ui.doc.getElementById("lg-l3-limit")!.textContent.replace(/\s+/g, "").split("}");
    for (const property of ["display:none!important", "visibility:hidden", "animation:lg-dyn-enter"]) {
      const rule = rules.find(rule => rule.includes(property) && rule.includes(".lg-label:has("));
      expect(rule).toContain("[data-lg-limit-field]");
      expect(rule).toContain("+.lg-field-help");
    }
    ui.leave();
  });

  it("counts a card once after a collapsible row moves its nested heading into the toggle", () => {
    const cards: LeadgenComponentNode[] = [0, 1].map(i => ({
      type: "CardPanel", question_id: `card_${i}`, layout: { row: "pair" },
      children: [tip(2 * i), tip(2 * i + 1)],
    }));
    const ui = visitor({ max: 1, reveal: "one_by_one" }, cards, { showAs: { mode: "collapsible", first_open: true } });
    expect(ui.list.querySelector('[data-lg-fold-toggle] [data-question-id="tip_0"]')).toBeTruthy();
    ui.enter();
    ui.frame();
    expect(ui.list.querySelectorAll('[data-lg-reveal="shown"]')).toEqual([ui.items[0]!.closest(".lg-el")]);
    expect(ui.list.querySelectorAll("[data-lg-dyn-over]")).toEqual([ui.items[1]!.closest(".lg-el")]);
    ui.leave();
  });

  it("registers the layout pack before folding and keeps a moved heading with its original card", async () => {
    const cards: LeadgenComponentNode[] = [0, 1].map(i => ({
      type: "CardPanel", question_id: `card_${i}`, layout: { row: "pair" },
      conditional: { when: "route", op: "eq", value: "trail" }, children: [tip(2 * i), tip(2 * i + 1)],
    }));
    const ui = visitor({ max: 2, reveal: "one_by_one" }, [tip(10), tip(11), ...cards], {
      showAs: { mode: "collapsible", first_open: true }, prefersReduced: true, deferDecoration: true,
    });
    const register = vi.fn();
    vi.stubGlobal("__LG_DYN__", { register });
    await vi.importActual("../src/public/leadgen/dynamic/l3/client/pack-layout");
    expect(register).toHaveBeenCalledWith("l3", limitHooks);
    ui.decorate();
    const owner = ui.items[2]!.closest(".lg-el")!;
    const title = ui.list.querySelector('[data-lg-fold-toggle] [data-question-id="tip_0"]')!;
    expect(title).toBeTruthy();
    ui.enter();
    ui.frame();
    expect(ui.list.querySelectorAll("[data-lg-limit-title-owner]")).toEqual([owner]);
    expect(owner.hasAttribute("data-lg-dyn-over")).toBe(true);
    ui.visibility([true, false, true, true]);
    ui.notify(ui.items[1]!);
    expect(owner.getAttribute("data-lg-reveal")).toBe("wait");
    vi.advanceTimersByTime(400);
    expect(owner.getAttribute("data-lg-reveal")).toBe("shown");
    expect(owner.hasAttribute("data-lg-limit-motion")).toBe(false);
    ui.visibility([true, false, false, true]);
    ui.notify(ui.items[2]!);
    expect(owner.getAttribute("data-lg-limit-title-owner")).toBe("hidden");
    expect(ui.items[3]!.closest(".lg-el")!.getAttribute("data-lg-reveal")).toBe("shown");
    expect(title.hasAttribute("data-lg-dyn-over") || title.hasAttribute("data-lg-reveal")).toBe(false);
    const rules = ui.doc.getElementById("lg-l3-limit")!.textContent.replace(/\s+/g, "").split("}");
    for (const property of ["display:none!important", "visibility:hidden", "animation:lg-dyn-enter"]) {
      const rule = rules.find(rule => rule.includes(property) && rule.includes("[data-lg-limit-title-owner]"));
      expect(rule).toContain(">[data-lg-fold-toggle]>[data-component-type]");
    }
    ui.leave();
  });

  it("keeps a row member's authored position when its text becomes the fold title", () => {
    const row = { row: "pair" };
    const ui = visitor({ max: 1, reveal: "one_by_one" }, [
      { type: "FreeTextQuestion", question_id: "note", internal_field: "note", layout: row },
      { ...tip(0), layout: row },
    ], { showAs: { mode: "collapsible", first_open: true } });
    const [field, title] = ui.items;
    expect(title!.closest("[data-lg-fold-toggle]")).toBeTruthy();
    ui.enter();
    ui.frame();
    expect(ui.list.querySelectorAll('[data-lg-reveal="shown"]')).toEqual([field!.closest(".lg-el")]);
    expect(title!.closest("[data-lg-dyn-over]")).toBeTruthy();
    ui.visibility([false, true]);
    ui.notify(field!);
    expect(title!.closest('[data-lg-reveal="shown"]')).toBeTruthy();
    ui.leave();
  });

  it("reveals only the first matches when an answer on this screen makes items eligible", () => {
    const gap = 0.4;
    const passing = [false, true, false, true, true];
    const ui = visitor({ max: 2, reveal: "one_by_one", gap_s: gap }, passing.length);
    ui.visibility(passing.map(() => false));
    ui.enter();
    ui.frame();
    expect(ui.reveals()).toEqual(passing.map(() => null));
    ui.answer();
    ui.visibility(passing);
    expect(ui.reveals()).toEqual(passing.map(() => null));
    ui.frame();
    expect(ui.over()).toEqual([4]);
    expect(ui.reveals()).toEqual([null, "shown", null, "wait", null]);
    vi.advanceTimersByTime(gap * 1000 - 1);
    expect(ui.reveals()[3]).toBe("wait");
    vi.advanceTimersByTime(1);
    expect(ui.history).toEqual([[], ["wait", "shown"], [], ["wait", "shown"], []]);
    expect(ui.items.map(el => !el.hidden)).toEqual(passing);
    ui.leave();
  });

  it("recounts a hidden change while distinguishing its cap from an external display rule", () => {
    const ui = visitor({ max: 2 }, 5);
    ui.enter();
    expect(ui.over()).toEqual([]);
    ui.frame();
    expect(ui.over()).toEqual([2, 3, 4]);
    ui.items[2]!.style.display = "none";
    ui.visibility([true, false, true, true, true]);
    ui.notify(ui.items[1]!);
    ui.frame();
    expect(ui.over()).toEqual([4]);
    expect(ui.items.map(el => el.hidden)).toEqual([false, true, false, false, false]);
    ui.items[2]!.style.display = "block";
    ui.answer();
    expect(ui.over()).toEqual([4]);
    ui.frame();
    expect(ui.over()).toEqual([3, 4]);
    expect(ui.reveals()).toEqual([null, null, null, null, null]);
    ui.leave();
  });

  it("uses a group look stagger for the one-by-one queue", () => {
    const ui = visitor({ reveal: "one_by_one", gap_s: 0.75 }, 2);
    const original = getComputedStyle;
    vi.stubGlobal("getComputedStyle", (el: Element) => ({
      ...original(el), getPropertyValue: (key: string) => key === "--lg-look-motion-in-stagger_ms" ? "120ms" : "",
    }));
    ui.enter();
    ui.frame();
    vi.advanceTimersByTime(119);
    expect(ui.reveals()).toEqual(["shown", "wait"]);
    vi.advanceTimersByTime(1);
    expect(ui.reveals()).toEqual(["shown", "shown"]);
    ui.leave();
  });

  it("appends newly eligible items to a running reveal and keeps previously shown items shown", () => {
    const gap = 250;
    const ui = visitor({ reveal: "one_by_one", gap_s: gap / 1000 }, 4);
    ui.visibility([true, true, false, false]);
    ui.enter();
    ui.frame();
    vi.advanceTimersByTime(50);
    ui.visibility([true, true, true, false]);
    ui.notify(ui.items[2]!);
    ui.frame();
    expect(ui.reveals()).toEqual(["shown", "wait", "wait", null]);
    vi.advanceTimersByTime(gap - 50);
    expect(ui.reveals()).toEqual(["shown", "shown", "wait", null]);
    vi.advanceTimersByTime(gap);
    expect(ui.reveals()).toEqual(["shown", "shown", "shown", null]);
    ui.visibility([false, true, true, false]);
    ui.notify(ui.items[0]!);
    ui.frame();
    ui.visibility([true, true, true, true]);
    ui.notify(ui.items[0]!, ui.items[3]!);
    ui.frame();
    expect(ui.history).toEqual(ui.items.map(() => ["wait", "shown"]));
    ui.leave();
  });

  it("reassigns a hidden item's pending slot and resumes that item without a second wait", () => {
    const gap = 300;
    const ui = visitor({ max: 3, reveal: "one_by_one", gap_s: gap / 1000 }, 4);
    ui.enter();
    ui.frame();
    expect(ui.reveals()).toEqual(["shown", "wait", "wait", null]);
    vi.advanceTimersByTime(50);
    ui.visibility([true, false, true, true]);
    ui.notify(ui.items[1]!);
    ui.frame();
    expect(ui.over()).toEqual([]);
    expect(ui.reveals().slice(2)).toEqual(["wait", "wait"]);
    vi.advanceTimersByTime(gap - 51);
    expect(ui.reveals()[2]).toBe("wait");
    vi.advanceTimersByTime(1);
    expect(ui.reveals().slice(2)).toEqual(["shown", "wait"]);
    vi.advanceTimersByTime(gap);
    expect(ui.reveals()[3]).toBe("shown");
    expect(ui.history[1]).toEqual(["wait"]);
    ui.visibility([true, true, true, true]);
    ui.notify(ui.items[1]!);
    ui.frame();
    expect(ui.over()).toEqual([3]);
    expect(ui.history[1]).toEqual(["wait", "shown"]);
    ui.leave();
  });

  it("waits for the container's own Motion event, cancels on leave and replays on revisit", () => {
    const ui = visitor({ reveal: "one_by_one" }, 3);
    const otherScreen = ui.doc.body!.appendChild(ui.doc.createElement("section"));
    const otherList = otherScreen.appendChild(ui.doc.createElement("div"));
    const otherItem = otherList.appendChild(ui.doc.createElement("p"));
    otherItem.setAttribute("data-component-type", "TextBlock");
    limitHooks.decorateComponent(toPublicComponent(container({ reveal: "one_by_one" })), otherList);
    ui.enter();
    ui.list.setAttribute("data-lg-motion", "pending");
    ui.frame();
    ui.items[0]!.fire(EVENT_PART_ENTER);
    vi.advanceTimersByTime(1000);
    expect(ui.reveals()).toEqual([null, null, null]);
    ui.list.removeAttribute("data-lg-motion");
    ui.list.fire(EVENT_PART_ENTER);
    ui.frame();
    expect(ui.reveals()).toEqual(["shown", "wait", "wait"]);
    expect(otherItem.hasAttribute("data-lg-reveal")).toBe(false);
    ui.leave(2);
    vi.advanceTimersByTime(400);
    expect(ui.reveals()).toEqual(["shown", "shown", "wait"]);
    ui.leave();
    expect(vi.getTimerCount()).toBe(0);
    ui.list.fire(EVENT_PART_ENTER);
    vi.advanceTimersByTime(1000);
    expect(ui.reveals()).toEqual([null, null, null]);
    ui.enter();
    ui.frame();
    expect(ui.reveals()).toEqual(["shown", "wait", "wait"]);
    expect(ui.doc.querySelectorAll("style#lg-l3-limit")).toHaveLength(1);
    ui.leave();
  });

  it.each([
    [false, "", true], [true, "1", false], [true, "", false], [true, "0", true],
  ] as const)("keeps gaps with reduced motion %s and theme value %j", (prefersReduced, theme, animate) => {
    const ui = visitor({ reveal: "one_by_one" }, 2, { prefersReduced, themeReduce: theme });
    ui.enter();
    ui.frame();
    const css = ui.doc.getElementById("lg-l3-limit")!.textContent.replace(/\s+/g, "");
    expect(css).toContain("[data-lg-dyn-over]{display:none!important}");
    expect(css).toMatch(/\[data-lg-reveal=["']?wait["']?\]\{visibility:hidden/);
    expect(css).toMatch(/\[data-lg-limit-motion\]\[data-lg-reveal=["']?shown["']?\]\{animation:lg-dyn-entervar\(--lg-dyn-motion-ms\)var\(--lg-dyn-motion-ease\)both/);
    expect(ui.items[0]!.hasAttribute("data-lg-limit-motion")).toBe(animate);
    expect(ui.reveals()).toEqual(["shown", "wait"]);
    vi.advanceTimersByTime(399);
    expect(ui.reveals()[1]).toBe("wait");
    vi.advanceTimersByTime(1);
    expect(ui.reveals()).toEqual(["shown", "shown"]);
    ui.leave();
    expect(ui.list.querySelectorAll("[data-lg-limit-motion]")).toHaveLength(0);
  });
});
