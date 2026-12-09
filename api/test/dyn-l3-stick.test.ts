import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type StudioHandlers = {
  populate(node: LeadgenComponentNode, root: MiniNode): void;
  collect(node: LeadgenComponentNode, root: MiniNode): void;
};

function inspector() {
  const group = dynInspectorGroups().find(group => group.lane === "l3" && group.key === "stick");
  if (!group) throw new Error("Missing Stick to screen inspector group");
  const document = miniDocument(studioDynInspectorPanels().content);
  const root = document.querySelector('[data-dyn-group="stick"]')!;
  const handlers: Record<string, StudioHandlers> = {};
  runInNewContext(group.script, {
    document, window: { __LG_STUDIO_DYN__: { group(key: string, api: StudioHandlers) { handlers[key] = api; } } },
  });
  const radios = root.querySelectorAll('input[type="radio"]');
  const label = (radio: MiniNode) => radio.closest("label")!.textContent.trim();
  return {
    group, radios, label,
    selection: () => radios.filter(radio => radio.checked).map(label),
    populate: (node: LeadgenComponentNode) => handlers.stick!.populate(node, root),
    collect: (node: LeadgenComponentNode) => handlers.stick!.collect(node, root),
    select(name: string) {
      const selection = radios.find(radio => label(radio) === name);
      if (!selection) throw new Error("Missing radio labelled " + name);
      for (const radio of radios) radio.checked = radio === selection;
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

describe("Stick to screen in the component inspector", () => {
  it("offers the scroll-triggered bottom placement on containers and Continue buttons", () => {
    const ui = inspector();
    expect(ui.group).toMatchObject({
      tab: "content", title: "Stick to screen",
      // contract part-timer Position, L4-27
      target: { kind: "component", forTypes: ["Stack", "GridContainer", "Columns", "CardPanel", "ContinueButton", "Timer"] },
    });
    expect(ui.group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|\x60/);
    expect(ui.radios.map(ui.label)).toEqual(["No", "Top", "Bottom", "Bottom, after the first part scrolls away"]);
    for (const radio of ui.radios) {
      expect(radio.getAttribute("name")).toBe("lg-l3-stick");
      expect(radio.closest('[role="radiogroup"]')?.getAttribute("aria-label")).toBe("Stick to screen");
    }
    expect(ui.selection()).toEqual(["No"]);
  });

  it.each([
    ["CardPanel", "top", "Top"], ["ContinueButton", "bottom", "Bottom"],
    ["ContinueButton", "bottom_after_first", "Bottom, after the first part scrolls away"],
  ] as const)("round-trips %s through the inspector, save gate and public projection", (type, to, choice) => {
    const node: LeadgenComponentNode = {
      type, question_id: "pinned",
      props: type === "CardPanel"
        ? { dyn: { limit: { max: 2 }, stick: { to } } }
        : { label: "Get my plan", dyn: { stick: { to } } },
    };
    const original = JSON.stringify(node);
    const ui = inspector();
    ui.populate(node);
    expect(ui.selection()).toEqual([choice]);
    ui.collect(node);
    expect(JSON.stringify(node)).toBe(original);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(toPublicComponent(node).dyn?.stick).toEqual({ to });
  });

  it("authors both edges and clears only stick when No is selected", () => {
    const node = { type: "CardPanel" as const, question_id: "card", props: { dyn: { limit: { max: 2 } } } };
    const original = structuredClone(node);
    const ui = inspector();
    ui.populate(node);
    for (const [choice, to] of [["Bottom", "bottom"], ["Top", "top"]] as const) {
      ui.select(choice);
      ui.collect(node);
      expect(node.props.dyn).toEqual({ limit: { max: 2 }, stick: { to } });
    }
    ui.select("No");
    ui.collect(node);
    expect(node).toEqual(original);
    expect(toPublicComponent(node).dyn).toEqual({ limit: { max: 2 } });
  });

  it("leaves a plain button byte-identical when the inspector opens and saves", () => {
    const node = { type: "ContinueButton" as const, question_id: "next" };
    const original = JSON.stringify(node);
    const ui = inspector();
    ui.populate(node);
    expect(ui.selection()).toEqual(["No"]);
    ui.collect(node);
    expect(JSON.stringify(node)).toBe(original);
    ui.select("Bottom");
    ui.collect(node);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(toPublicComponent(node).dyn?.stick).toEqual({ to: "bottom" });
  });

  it("rejects stick specifically on an ImageBlock at the section save gate", () => {
    const image = { type: "ImageBlock" as const, question_id: "image" };
    expect(validateSectionContent({ components: [image] }).errors).toEqual([]);
    const pinned = { ...image, props: { dyn: { stick: { to: "bottom" } } } };
    const result = validateSectionContent({ components: [pinned] });
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(expect.objectContaining({ path: "components[0].props.dyn.stick" }));
    expect(toPublicComponent(pinned).dyn).toBeUndefined();
  });
});

const { needsFixedFallback, stickHooks } = await vi.importActual<{
  needsFixedFallback(overflowValues: string[]): boolean;
  stickHooks: {
    decorateComponent(component: object, el: MiniNode): void;
    screenEnter(index: number, section: object, el: MiniNode): void;
    screenLeave(index: number, section: object): void;
  };
}>("../src/public/leadgen/dynamic/l3/client/stick");

it("uses sticky for an empty or fully visible ancestor chain", () => {
  expect(needsFixedFallback([])).toBe(false);
  expect(needsFixedFallback(Array(6).fill("visible"))).toBe(false);
});

it.each(["hidden", "auto", "scroll", "clip"])(
  "uses fixed if an ancestor's computed overflow includes %s", value => {
    const visible = ["visible", "visible", "visible"];
    for (const axis of [0, 1, 2]) {
      const ancestor = [...visible];
      ancestor[axis] = value;
      expect(needsFixedFallback([...visible, ...ancestor, ...visible])).toBe(true);
    }
  },
);

it("uses fixed for a computed two-axis overflow shorthand", () => {
  expect(needsFixedFallback(["visible", "visible", "visible", "hidden auto", "hidden", "auto"])).toBe(true);
});

// Supply representative rectangles and computed styles to the real hooks. The frozen OP-12 journey
// checks the resulting viewport positions and clearance with a layout engine.
function visitor(extra: LeadgenComponentNode[] = [], bottom = "bottom") {
  const nodes: LeadgenComponentNode[] = [
    { type: "Stack", question_id: "header", props: { dyn: { stick: { to: "top" } } } },
    ...extra,
    { type: "ContinueButton", question_id: "next", props: { label: "Get my plan", dyn: { stick: { to: bottom } } } },
  ];
  const config = { section_index: 0, components: projectSectionComponents(nodes) };
  const markup = renderSectionComponents(nodes, getFunnelDesign());
  const doc = miniDocument(`<html><head></head><body><section data-lg-section hidden>${markup}</section></body></html>`);
  const section = doc.querySelector("[data-lg-section]")!;
  const header = section.querySelector('[data-question-id="header"]')!;
  const button = section.querySelector('[data-question-id="next"]')!;
  const screen = Object.assign(new EventTarget(), { innerWidth: 375, innerHeight: 812, scrollY: 0 });
  const measurements = { left: 16, width: 343, buttonHeight: 52 };
  const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
  const styleKey = (key: string) => key.startsWith("--") ? key : key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  function element(el: MiniNode) {
    Object.defineProperties(el, {
      parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null },
      id: { get: () => el.getAttribute("id") ?? "", set: (id: string) => el.setAttribute("id", id) },
    });
    Object.assign(el, {
      dataset: new Proxy({}, {
        get: (_, key: string) => el.getAttribute(attr(key)) ?? undefined,
        set: (_, key: string, value: string) => { el.setAttribute(attr(key), value); return true; },
      }),
      toggleAttribute(key: string, force: boolean) {
        if (force) el.setAttribute(key, "");
        else el.removeAttribute(key);
        return force;
      },
    });
    Object.assign(el.style, {
      getPropertyPriority: () => "",
      setProperty(key: string, value: string) { el.style[styleKey(key)] = value; },
      removeProperty(key: string) { delete el.style[styleKey(key)]; },
    });
    el.getBoundingClientRect = () => {
      const left = section.hidden ? 0 : measurements.left;
      const width = section.hidden ? 0 : measurements.width;
      const visibleHeight = el === section ? 1600 : el === button ? measurements.buttonHeight : 32;
      const height = section.hidden ? 0 : visibleHeight;
      return { top: 0, left, right: left + width, bottom: height, width, height };
    };
    return el;
  }
  doc.root.all().forEach(element);
  const create = doc.createElement;
  doc.createElement = tag => element(create(tag));
  section.style.paddingTop = "4px";
  section.style.paddingBottom = "8px";
  vi.stubGlobal("window", screen);
  vi.stubGlobal("document", doc);
  const computedStyle = (el: MiniNode) => ({
    overflow: "visible", overflowX: "visible", overflowY: "visible",
    backgroundColor: el === button ? "rgb(27, 58, 92)" : "rgba(0, 0, 0, 0)", backgroundImage: "none",
    paddingTop: "0px", paddingBottom: el === button ? "14px" : "0px", ...el.style,
  });
  vi.stubGlobal("getComputedStyle", computedStyle);
  Object.assign(screen, { getComputedStyle: computedStyle, matchMedia: () => ({ matches: false }) });
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (draw: () => void) => setTimeout(draw, 0));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  const resizes = new Map<MiniNode, () => void>();
  vi.stubGlobal("ResizeObserver", class {
    constructor(private callback: () => void) {}
    observe(el: MiniNode) { resizes.set(el, this.callback); }
    disconnect() {
      for (const [el, callback] of resizes) if (callback === this.callback) resizes.delete(el);
    }
  });
  type Change = { type: "attributes"; target: MiniNode; attributeName: string };
  type Watch = { target: MiniNode; subtree?: boolean; attributeFilter?: string[]; callback(records: Change[]): void };
  const mutations = new Set<Watch>();
  vi.stubGlobal("MutationObserver", class {
    constructor(private callback: Watch["callback"]) {}
    observe(target: MiniNode, options: Pick<Watch, "subtree" | "attributeFilter">) {
      mutations.add({ target, ...options, callback: this.callback });
    }
    disconnect() {
      for (const watch of mutations) if (watch.callback === this.callback) mutations.delete(watch);
    }
  });
  for (const component of config.components) {
    const host = section.querySelector(`[data-question-id="${component.question_id}"]`)!;
    stickHooks.decorateComponent(component, host);
  }
  return {
    doc, section, header, button, measurements, screen, resizes, mutations, config,
    change(target: MiniNode, name: string, value: string | null) {
      if (value === null) target.removeAttribute(name);
      else target.setAttribute(name, value);
      for (const watch of [...mutations]) {
        if (watch.target !== target && !(watch.subtree && watch.target.all().includes(target))) continue;
        if (!watch.attributeFilter || watch.attributeFilter.includes(name)) {
          watch.callback([{ type: "attributes", target, attributeName: name }]);
        }
      }
      vi.runAllTimers();
    },
    enter() {
      stickHooks.screenEnter(0, config, section);
      section.hidden = false;
      vi.runAllTimers();
    },
    leave() {
      stickHooks.screenLeave(0, config);
      section.hidden = true;
    },
  };
}

it("aligns fixed parts to the section, reserves their measured height, and restores space between visits", () => {
  const { doc, section, header, button, measurements, screen, resizes, enter, leave } = visitor();
  expect([header, button].map(el => el.getAttribute("data-lg-stick"))).toEqual(["top", "bottom"]);
  expect(button.closest("[hidden]")).toBe(section);
  try {
    enter();
    expect(header.hasAttribute("data-lg-stick-fixed")).toBe(false);
    expect(header.hasAttribute("data-lg-stick-surface")).toBe(true);
    expect(button.getAttribute("data-lg-stick-fixed")).toBe("bottom");
    expect(button.hasAttribute("data-lg-stick-surface")).toBe(false);
    expect(button.style["--lg-stick-pad"]).toBe("14px");
    expect(section.style).toMatchObject({
      "--lg-stick-left": "16px", "--lg-stick-width": "343px", paddingTop: "4px", paddingBottom: "60px",
    });
    measurements.buttonHeight = 76;
    resizes.get(button)!();
    expect(section.style.paddingBottom).toBe("84px");
    Object.assign(measurements, { left: 364, width: 552 });
    screen.innerWidth = 1280;
    screen.dispatchEvent(new Event("resize"));
    expect(section.style).toMatchObject({ "--lg-stick-left": "364px", "--lg-stick-width": "552px", paddingBottom: "84px" });

    leave();
    expect(section.style).toMatchObject({ paddingTop: "4px", paddingBottom: "8px" });
    expect(resizes.has(button)).toBe(false);
    expect(button.closest("[hidden]")).toBe(section);
    header.parentNode!.style.overflowX = "clip";
    header.style.backgroundImage = "linear-gradient(red, blue)";
    Object.assign(measurements, { left: 310, width: 660, buttonHeight: 64 });
    enter();
    expect(header.getAttribute("data-lg-stick-fixed")).toBe("top");
    expect(header.hasAttribute("data-lg-stick-surface")).toBe(false);
    expect(section.style).toMatchObject({
      "--lg-stick-left": "310px", "--lg-stick-width": "660px", paddingTop: "36px", paddingBottom: "72px",
    });
    const sheets = doc.querySelectorAll("style#lg-l3-stick");
    expect(sheets).toHaveLength(1);
    expect(sheets[0]!.textContent).toContain("position:sticky");
    expect(sheets[0]!.textContent).toContain("env(safe-area-inset-bottom");
    expect(sheets[0]!.textContent).toContain("--lg-dyn-role-page_background");
  } finally {
    leave();
  }
  expect(section.style).toMatchObject({ paddingTop: "4px", paddingBottom: "8px" });
});

it("shows and reserves the bottom button only while the first authored part is above the viewport", () => {
  const ui = visitor([], "bottom_after_first");
  const rect = ui.header.getBoundingClientRect();
  ui.header.getBoundingClientRect = () => ({ ...rect, top: 100 - ui.screen.scrollY,
    bottom: 150 - ui.screen.scrollY, height: 50 });
  function scroll(y: number) {
    ui.screen.scrollY = y;
    ui.screen.dispatchEvent(new Event("scroll"));
    vi.runAllTimers();
  }
  ui.enter();
  expect(ui.button.hasAttribute("data-lg-stick-wait")).toBe(true);
  expect(ui.section.style.paddingBottom).toBe("8px");
  scroll(149);
  expect(ui.button.hasAttribute("data-lg-stick-fixed")).toBe(false);
  scroll(151);
  expect(ui.button.getAttribute("data-lg-stick-fixed")).toBe("bottom");
  expect(ui.section.style.paddingBottom).toBe("60px");
  scroll(10);
  expect(ui.button.hasAttribute("data-lg-stick-wait")).toBe(true);
  expect(ui.section.style.paddingBottom).toBe("8px");
  ui.leave();
  scroll(500);
  expect(ui.button.hasAttribute("data-lg-stick-fixed")).toBe(false);
  ui.enter();
  expect(ui.button.getAttribute("data-lg-stick-fixed")).toBe("bottom");
  ui.leave();
});

it.each(["peek", "stack"])("keeps inactive %s slide descendants in flow and reserves only visible pins", async mode => {
  const slides: LeadgenComponentNode = {
    type: "Stack", question_id: "slides", props: { dyn: { show_as: { mode: "slides", nav: "swipe", peek: mode === "peek" } } },
    children: ["first", "second"].map(id => ({
      type: "CardPanel", question_id: id, children: [
        { type: "Stack", question_id: id + "_pin", props: { dyn: { stick: { to: "bottom" } } } },
      ],
    })),
  };
  const { doc, section, button, config, enter, leave, change, mutations } = visitor([slides]);
  const deck = section.querySelector('[data-question-id="slides"]')!;
  const { slidesHooks } = await vi.importActual<{ slidesHooks: { decorateComponent(component: object, el: MiniNode): void } }>(
    "../src/public/leadgen/dynamic/l3/client/slides",
  );
  slidesHooks.decorateComponent(config.components.find(part => part.question_id === "slides")!, deck);
  const [first, second] = deck.querySelectorAll("[data-lg-slide]");
  expect(second!.hasAttribute("inert")).toBe(true);
  const firstPin = first!.querySelector("[data-lg-stick]")!;
  const secondPin = second!.querySelector("[data-lg-stick]")!;
  try {
    enter();
    expect(firstPin.getAttribute("data-lg-stick-fixed")).toBe("bottom");
    expect(secondPin.hasAttribute("data-lg-stick-active")).toBe(false);
    expect(secondPin.hasAttribute("data-lg-stick-fixed")).toBe(false);
    expect(firstPin.style["--lg-stick-offset"]).toBe("52px");
    expect(button.style["--lg-stick-offset"]).toBe("0px");
    expect(section.style.paddingBottom).toBe("92px");
    // These attributes change independently of part dimensions.
    for (const [name, value] of [["hidden", ""], ["inert", ""], ["data-lg-reveal", "wait"]] as const) {
      change(first!, name, value);
      expect(firstPin.hasAttribute("data-lg-stick-fixed")).toBe(false);
      expect(section.style.paddingBottom).toBe("60px");
      change(first!, name, null);
      expect(firstPin.getAttribute("data-lg-stick-fixed")).toBe("bottom");
      expect(section.style.paddingBottom).toBe("92px");
    }
    const css = doc.getElementById("lg-l3-stick")!.textContent;
    expect(css).not.toMatch(/\[data-lg-stick=bottom\]\s*\{[^}]*position:fixed/);
  } finally {
    leave();
  }
  expect(mutations.size).toBe(0);
  expect(section.style.paddingBottom).toBe("8px");
});

it("keeps a header at the viewport edge after its short parent scrolls away, then returns it to native sticky", () => {
  const { section, screen, enter, leave } = visitor([{
    type: "Stack", question_id: "short", children: [
      { type: "CardPanel", question_id: "nested_header", props: { dyn: { stick: { to: "top" } } } },
    ],
  }]);
  const card = section.querySelector('[data-question-id="nested_header"]')!;
  const parent = card.parentNode!;
  const readCard = card.getBoundingClientRect.bind(card);
  const readSection = section.getBoundingClientRect.bind(section);
  const readParent = parent.getBoundingClientRect.bind(parent);
  let nativeTop = 180;
  card.getBoundingClientRect = () => {
    const rect = readCard();
    const top = card.hasAttribute("data-lg-stick-fixed") ? 0 : nativeTop;
    return { ...rect, top, bottom: top + rect.height };
  };
  section.getBoundingClientRect = () => ({ ...readSection(), top: 120 - screen.scrollY, bottom: 1720 - screen.scrollY });
  parent.getBoundingClientRect = () => ({ ...readParent(), top: 160 - screen.scrollY, bottom: 260 - screen.scrollY, height: 100 });
  function scroll(y: number, measuredNativeTop: number) {
    screen.scrollY = y;
    nativeTop = measuredNativeTop;
    screen.dispatchEvent(new Event("scroll"));
    vi.runAllTimers();
  }
  try {
    enter();
    expect(card.getAttribute("data-lg-stick-active")).toBe("top");
    expect(card.hasAttribute("data-lg-stick-fixed")).toBe(false);
    scroll(200, 0);
    expect(card.hasAttribute("data-lg-stick-fixed")).toBe(false);
    scroll(340, -112);
    expect(card.getAttribute("data-lg-stick-fixed")).toBe("top");
    expect(section.style.paddingTop).toBe("36px");
    scroll(200, 0);
    expect(card.hasAttribute("data-lg-stick-fixed")).toBe(false);
    expect(section.style.paddingTop).toBe("4px");
  } finally {
    leave();
  }
});

it("rechecks clipping added by a later decorator on the first visible frame", () => {
  const { section, header, config, leave } = visitor();
  section.hidden = false;
  try {
    stickHooks.screenEnter(0, config, section);
    expect(header.hasAttribute("data-lg-stick-fixed")).toBe(false);
    header.parentNode!.style.overflowY = "auto";
    vi.runAllTimers();
    expect(header.getAttribute("data-lg-stick-fixed")).toBe("top");
    expect(section.style.paddingTop).toBe("36px");
  } finally {
    leave();
  }
});

it("registers the stick hooks from the stick pack only", async () => {
  const register = vi.fn();
  vi.stubGlobal("window", { __LG_DYN__: { register } });
  try {
    await vi.importActual("../src/public/leadgen/dynamic/l3/client/pack");
    await vi.importActual("../src/public/leadgen/dynamic/l3/client/pack-containers");
    await vi.importActual("../src/public/leadgen/dynamic/l3/client/pack-layout");
    await vi.importActual("../src/public/leadgen/dynamic/l3/client/pack-picture");
    expect(register).not.toHaveBeenCalledWith("l3", stickHooks);
    register.mockClear();
    await vi.importActual("../src/public/leadgen/dynamic/l3/client/pack-stick");
    expect(register).toHaveBeenCalledWith("l3", stickHooks);
  } finally {
    vi.unstubAllGlobals();
  }
});
