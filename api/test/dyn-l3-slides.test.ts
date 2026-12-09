import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode as Container } from "../src/public/leadgen/components/content-schema";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { ShowAsOptions } from "../src/public/leadgen/dynamic/l3/options";
import { finishDelayMs, nextIndex, swipeDirection } from "../src/public/leadgen/dynamic/l3/client/slides-core";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { EVENT_SLIDES_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniEvent, type MiniNode } from "./helpers/mini-dom";

function container(show_as?: ShowAsOptions, count = 3) {
  return {
    type: "Stack" as const, question_id: "stages",
    children: Array.from({ length: count }, (_, i) => ({
      type: "TextBlock" as const, question_id: `stage_${i + 1}`, props: { text: `Stage ${i + 1}` },
    })),
    props: { dyn: { limit: { max: 3 }, ...(show_as && { show_as: structuredClone(show_as) }) } },
  };
}

type Group = {
  populate(node: Container, root: MiniNode): void;
  collect(node: Container, root: MiniNode): void;
};

function showAsGroup() {
  const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "show_as");
  if (!group) throw new Error("Show as is missing from the inspector registry");
  return group;
}

function studio() {
  const group = showAsGroup();
  const document = miniDocument(`<section data-dyn-group="show_as">${group.html()}</section>`);
  const root = document.querySelector("section")!;
  const groups: Record<string, Group> = {};
  runInNewContext(group.script, {
    document, window: { __LG_STUDIO_DYN__: { group(key: string, handlers: Group) { groups[key] = handlers; } } },
  });
  const handlers = groups.show_as;
  if (!handlers) throw new Error("Show as did not register its studio handlers");

  // A label may wrap a select. Its options are the choices, separate from the name.
  function labelText(node: MiniNode): string {
    if (node.nodeType === 3) return node.textContent;
    if (node.tagName === "INPUT" || node.tagName === "SELECT") return "";
    return node.childNodes.map(labelText).join("");
  }
  function visible(name: string) {
    return root.querySelectorAll("input,select").find(field => {
      if (field.closest("[hidden]")) return false;
      if (field.getAttribute("aria-label") === name) return true;
      const label = field.closest("label") ?? root.querySelectorAll("label")
        .find(el => field.id && el.getAttribute("for") === field.id);
      return label && labelText(label).trim() === name;
    });
  }
  function field(name: string) {
    const control = visible(name);
    if (!control) throw new Error(`Missing visible control "${name}"`);
    return control;
  }
  function save(node: Container) {
    handlers!.collect(node, root);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  }
  return {
    root, visible, field, save, populate: (node: Container) => handlers.populate(node, root),
    selectMode(name: string, node: Container) {
      const selected = field(name);
      // mini-dom exposes checked as a property. The browser also unchecks the radio's peers.
      for (const radio of root.querySelectorAll('input[type="radio"]')) radio.checked = radio === selected;
      selected.fire("change");
      save(node);
    },
  };
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(__resetDynamicRegistryForTests);

describe("Show as in the container inspector", () => {
  it("registers an ES5 content group on the four layout containers", () => {
    const group = showAsGroup();
    expect(group).toMatchObject({
      tab: "content", title: "Show as",
      target: { kind: "component", forTypes: ["Stack", "GridContainer", "Columns", "CardPanel"] },
    });
    expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
  });

  const choices = { tabs: "Tabs", dots: "Dots", arrows: "Arrows", swipe: "Swipe only" } as const;
  it("authors a picture background and a theme spacing step independently", () => {
    const node = container();
    const ui = studio();
    ui.populate(node);
    ui.selectMode("Over picture", node);
    expect(toPublicComponent(node).dyn?.over_picture).toEqual({ picture: "first" });
    expect(toPublicComponent(node).dyn?.show_as).toBeUndefined();
    const pull = ui.field("Pull up over the part above");
    expect(pull.tagName).toBe("SELECT");
    pull.value = "lg";
    ui.save(node);
    ui.selectMode("List", node);
    expect(toPublicComponent(node).dyn?.over_picture).toBeUndefined();
    expect(toPublicComponent(node).dyn?.pull_up).toEqual({ step: "lg" });
    ui.populate(node);
    expect(ui.field("Pull up over the part above").value).toBe("lg");
    pull.value = "";
    ui.save(node);
    expect(node.props.dyn).toEqual({ limit: { max: 3 } });
  });

  it("authors a ranked list and its colour switch independently of the existing cap", () => {
    const node = container();
    const ui = studio();
    ui.populate(node);
    ui.selectMode("Ranked list", node);
    ui.field("Colour by position").checked = true;
    ui.save(node);
    expect(toPublicComponent(node).dyn?.limit).toMatchObject({ max: 3, ranked: true, colour_by_position: true });
    ui.populate(node);
    expect(ui.field("Ranked list").checked).toBe(true);
    expect(ui.field("Colour by position").checked).toBe(true);
    ui.selectMode("List", node);
    expect(node.props.dyn).toEqual({ limit: { max: 3 } });
  });

  const labels = ["Find your pace", "", 'Finish <strong> & "well"'];
  for (const nav of Object.keys(choices) as (keyof typeof choices)[]) {
    it(`round-trips ${choices[nav]} navigation and slide settings through the save gate`, () => {
      const settings = {
        mode: "slides" as const, peek: true, autoplay_s: 1.25, continue_through: true,
        ...(nav === "tabs" && { labels }),
      };
      const node = container({ ...settings, nav });
      const ui = studio();
      ui.populate(node);
      expect(ui.field("Slides").checked).toBe(true);
      const select = ui.field("Move between slides with");
      expect(select.querySelectorAll("option").map(option => option.textContent)).toEqual(Object.values(choices));
      expect(select.value).toBe(nav);
      expect(ui.field("Next slide peeks in").checked).toBe(true);
      expect(ui.field("Continue goes through the slides first").checked).toBe(true);
      expect(ui.field("Auto-play (seconds, 0 = off)").value).toBe(String(settings.autoplay_s));
      expect(ui.visible("First item starts open")).toBeUndefined();
      if (nav === "tabs") {
        expect(labels.map((_, i) => ui.field(`Tab ${i + 1} label`).value)).toEqual(labels);
        expect(ui.visible("Tab 4 label")).toBeUndefined();
      } else {
        expect(ui.visible("Tab 1 label")).toBeUndefined();
      }
      ui.save(node);
      expect(node.props.dyn.show_as).toEqual({ ...settings, nav });
      expect(node.props.dyn.limit).toEqual({ max: 3 });
      expect(toPublicComponent(node).dyn?.show_as).toEqual({ ...settings, ...(nav !== "dots" && { nav }) });
    });
  }

  it("authors tabs from List and rebuilds their labels for the selected container's children", () => {
    const node = container();
    const ui = studio();
    ui.populate(node);
    expect(ui.field("List").checked).toBe(true);
    expect(ui.visible("Move between slides with")).toBeUndefined();
    ui.save(node);
    expect(node.props.dyn).not.toHaveProperty("show_as");
    ui.selectMode("Slides", node);
    const nav = ui.field("Move between slides with");
    expect(nav.value).toBe("dots");
    expect(ui.field("Auto-play (seconds, 0 = off)").value).toBe("0");
    nav.value = "tabs";
    nav.fire("change");
    ui.save(node);
    labels.forEach((label, i) => { ui.field(`Tab ${i + 1} label`).value = label; });
    ui.field("Auto-play (seconds, 0 = off)").value = "7";
    ui.field("Next slide peeks in").checked = true;
    ui.field("Continue goes through the slides first").checked = true;
    ui.save(node);
    expect(toPublicComponent(node).dyn?.show_as).toEqual({
      mode: "slides", nav: "tabs", labels, autoplay_s: 7, peek: true, continue_through: true,
    });

    const shorter = container({ mode: "slides", nav: "tabs", labels: ["Opening"] }, 1);
    ui.populate(shorter);
    expect(ui.field("Tab 1 label").value).toBe("Opening");
    expect(ui.visible("Tab 2 label")).toBeUndefined();
    ui.save(shorter);
    expect(toPublicComponent(shorter).dyn?.show_as).toEqual({ mode: "slides", nav: "tabs", labels: ["Opening"] });
  });

  it("saves the last-slide Continue label and clears it when the operator returns to the button label", () => {
    const ui = studio();
    const node = container({ mode: "slides", continue_through: true });
    ui.populate(node);
    const label = ui.field("Continue label on the last slide");
    label.value = "Get Started";
    ui.save(node);
    expect(toPublicComponent(node).dyn?.show_as).toMatchObject({ last_label: "Get Started" });
    ui.populate(node);
    expect(label.value).toBe("Get Started");
    label.value = "";
    ui.save(node);
    expect(toPublicComponent(node).dyn?.show_as).toEqual({ mode: "slides", continue_through: true });
  });

  it("keeps the twelve authored labels and shows automatic numbers for later tabs", () => {
    const labels = Array.from({ length: 12 }, (_, i) => `Stage ${i + 1}`);
    const node = container({ mode: "slides", nav: "tabs", labels }, 14);
    const ui = studio();
    ui.populate(node);
    const inputs = node.children.map((_, i) => ui.field(`Tab ${i + 1} label`));
    expect(inputs.map(input => input.value)).toEqual([...labels, "13", "14"]);
    expect(inputs.slice(12).every(input => input.hasAttribute("readonly"))).toBe(true);
    ui.save(node);
    expect(node.props.dyn.show_as).toEqual({ mode: "slides", nav: "tabs", labels });
  });

  it("saves only fold settings after switching to Collapsible and removes Show as for List", () => {
    const slides = container({ mode: "slides", nav: "tabs", labels, peek: true, autoplay_s: 30, continue_through: true });
    // contract C16, L3-02: the item needs a title and body for the visitor to fold it.
    const node = { ...slides, children: [{ type: "Stack" as const, question_id: "stage_details", children: slides.children }] };
    const ui = studio();
    ui.populate(node);
    ui.selectMode("Collapsible", node);
    ui.field("First item starts open").checked = true;
    ui.field("Only one open at a time").checked = true;
    ui.save(node);
    expect(node.props.dyn.show_as).toEqual({ mode: "collapsible", first_open: true, single_open: true });
    expect(ui.visible("Move between slides with")).toBeUndefined();
    expect(ui.visible("Tab 1 label")).toBeUndefined();
    ui.populate(node);
    expect(ui.field("First item starts open").checked).toBe(true);
    expect(ui.field("Only one open at a time").checked).toBe(true);
    ui.selectMode("List", node);
    expect(node.props.dyn).toEqual({ limit: { max: 3 } });
    expect(ui.visible("Only one open at a time")).toBeUndefined();
    expect(ui.visible("Auto-play (seconds, 0 = off)")).toBeUndefined();
  });
});

describe("slide navigation and timing", () => {
  it("keeps moves at either end of the actual slide list", () => {
    for (const count of [0, 1, 3, 8]) {
      const positions = Array.from({ length: count }, (_, i) => i);
      for (const current of positions.length ? positions : [0]) {
        for (const step of [-count - 1, -1, 0, 1, count + 1]) {
          const edge = step < 0 ? positions[0] : positions.at(-1);
          expect(nextIndex(current, step, count)).toBe(positions[current + step] ?? edge ?? 0);
        }
      }
    }
  });

  it("moves in reading order only on a predominately horizontal swipe past 40 px", () => {
    for (const direction of [-1, 1]) {
      const dx = direction * 45;
      expect(swipeDirection(dx, 44)).toBe(-direction);
      expect(swipeDirection(dx, -45)).toBe(0);
      expect(swipeDirection(dx, 46)).toBe(0);
      expect(swipeDirection(direction * 40, 0)).toBe(0);
      expect(swipeDirection(direction * 41, 0)).toBe(-direction);
    }
  });

  it("uses one authored interval before finishing and zero delay when auto-play is off", () => {
    expect(finishDelayMs()).toBe(0);
    for (const milliseconds of [0, 1000, 1250, 8500, 30000]) {
      expect(finishDelayMs(milliseconds / 1000)).toBe(milliseconds);
    }
  });
});

// mini-dom models form fields; visitor tests also need reflected data attributes
// and boolean attributes. The browser spec verifies actual geometry and CSS paint.
async function visitor(options: ShowAsOptions, dynId?: string) {
  const node = container(options);
  const document = miniDocument(`<html><head></head><body><section data-lg-section data-lg-index="4"><div data-lg-node="advice">
    <div data-question-id="stages">${node.children.map(child => `<p>${child.props.text}</p>`).join("")}</div>
  </div><button data-lg-continue><span class="lg-btn-spinner"></span><span class="lg-btn-label">Next</span></button></section></body></html>`);
  function element(el: MiniNode) {
    const dataAttr = (name: string) => "data-" + name.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    Object.defineProperties(el, {
      id: { get: () => el.getAttribute("id") ?? "", set: (id: string) => el.setAttribute("id", id) },
      parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null },
    });
    return Object.assign(el, {
      insertBefore(child: MiniNode, reference: MiniNode) {
        child.parentNode?.removeChild(child);
        el.childNodes.splice(el.childNodes.indexOf(reference), 0, child);
        child.parentNode = el;
        return child;
      },
      dataset: new Proxy({}, {
        get: (_, name: string) => el.getAttribute(dataAttr(name)) ?? undefined,
        set: (_, name: string, value: string) => { el.setAttribute(dataAttr(name), value); return true; },
        deleteProperty: (_, name: string) => { el.removeAttribute(dataAttr(name)); return true; },
      }),
      toggleAttribute(name: string, force = !el.hasAttribute(name)) {
        if (force) el.setAttribute(name, "");
        else el.removeAttribute(name);
        return force;
      },
    });
  }
  document.root.all().forEach(element);
  const create = document.createElement;
  document.createElement = tag => element(create(tag));
  const section = document.querySelector("section")!;
  const deck = section.querySelector("[data-question-id]")!;
  const finished = vi.fn<(event: CustomEvent) => boolean>(() => true);
  Object.assign(deck, { dispatchEvent: finished });
  const emit = vi.fn();
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("__LG_DYN__", { emit });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("getComputedStyle", () => ({ direction: "ltr", getPropertyValue: () => "" }));
  type AttributeChange = { type: "attributes"; target: MiniNode; attributeName: string };
  vi.stubGlobal("MutationObserver", class {
    private detach: (() => void)[] = [];
    constructor(private callback: (records: AttributeChange[]) => void) {}
    observe(target: MiniNode, options: { attributeFilter?: string[]; subtree?: boolean }) {
      const listener = (event: MiniEvent) => {
        const name = (event as MiniEvent & { attributeName: string }).attributeName;
        if ((options.subtree || event.target === target) && (!options.attributeFilter || options.attributeFilter.includes(name))) {
          this.callback([{ type: "attributes", target: event.target, attributeName: name }]);
        }
      };
      target.addEventListener("attribute-change", listener);
      this.detach.push(() => target.removeEventListener("attribute-change", listener));
    }
    disconnect() { this.detach.splice(0).forEach(remove => remove()); }
  });
  // Import the browser module through Vitest, keeping the worker typecheck DOM-free.
  const { slidesHooks } = await vi.importActual<{ slidesHooks: {
    decorateComponent(component: object, el: MiniNode): void;
    screenEnter(index: number, section: object, el: MiniNode): void;
    screenLeave(index: number, section: object): void;
    beforeNext(index: number): boolean | void;
  } }>("../src/public/leadgen/dynamic/l3/client/slides");
  const component = { ...toPublicComponent(node), ...(dynId && { dyn_id: dynId }) };
  const config = { section_index: 4, section_public_id: "tour", components: [component] };
  slidesHooks.decorateComponent(component, deck);
  return {
    document, deck, emit, finished,
    setAttribute(target: MiniNode, attributeName: string, present: boolean) {
      if (present) target.setAttribute(attributeName, "");
      else target.removeAttribute(attributeName);
      const change = { target, attributeName };
      target.fire("attribute-change", change);
    },
    enter: (index = config.section_index) => slidesHooks.screenEnter(index, { ...config, section_index: index },
      index === config.section_index ? section : document.createElement("section")),
    leave: (index = config.section_index) => slidesHooks.screenLeave(index, { ...config, section_index: index }),
    next: (index = config.section_index) => slidesHooks.beforeNext(index),
    expectSlide(index: number) {
      expect(deck.getAttribute("data-lg-show-as")).toBe("slides");
      const slides = deck.querySelectorAll("[data-lg-slide]");
      expect(slides.map(slide => slide.textContent)).toEqual(node.children.map(child => child.props.text));
      expect(slides.map(slide => slide.hasAttribute("data-lg-slide-active"))).toEqual(slides.map((_, i) => i === index));
      expect(slides.map(slide => slide.getAttribute("aria-hidden"))).toEqual(slides.map((_, i) => String(i !== index)));
    },
  };
}

describe("visitor slide lifecycle", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("paints the tab track with the card palette and applies the theme's corners to tabs and dots", async () => {
    const tabs = await visitor({ mode: "slides", nav: "tabs" });
    const dots = await visitor({ mode: "slides", nav: "dots" });
    const wash = "#e9eef2", card = "#fafafa", border = "#657887";
    const theme = `--lg-dyn-role-surface_wash:${wash};--lg-dyn-role-card_background:${card};--lg-dyn-role-border:${border};--lg-radius-full:4px`;
    const { visible } = visiblePage(tabs.document.head!.textContent,
      `<div style="${theme};background:${wash}">${tabs.deck.innerHTML}${dots.deck.innerHTML}</div>`);
    const track = visible.find(el => el.el.attrs.get("role") === "tablist")!.style;
    expect(track.get("background")?.value).toBe(card);
    expect(track.get("border")?.value).toBe(`1px solid ${border}`);
    expect(track.get("border-radius")?.value).toBe("4px");
    const markers = visible.filter(el => el.el.attrs.has("data-lg-slide-dot"));
    expect(markers).toHaveLength(3);
    for (const marker of markers) expect(marker.pseudos.get("::after")?.get("border-radius")?.value).toBe("4px");
  });

  it("walks Continue through the deck, emits visitor moments and finishes once on each visit", async () => {
    const part = "tour_deck";
    const tour = await visitor({ mode: "slides", continue_through: true }, part);
    const pageStart = 3;
    tour.enter(pageStart);
    tour.enter();
    tour.expectSlide(0);
    expect(tour.next(1)).not.toBe(false);
    // The engine supplies the page's first index when both sections share a screen.
    expect(tour.next(pageStart)).toBe(false);
    tour.expectSlide(1);
    expect(tour.finished).not.toHaveBeenCalled();
    expect(tour.next()).toBe(false);
    tour.expectSlide(2);
    expect(tour.next()).not.toBe(false);
    expect(tour.finished.mock.calls[0]?.[0]).toMatchObject({ type: EVENT_SLIDES_FINISHED, bubbles: true, detail: { part } });
    const dots = tour.deck.querySelectorAll("[data-lg-slide-dot]");
    dots[0]!.click();
    dots[2]!.click();
    expect(tour.finished).toHaveBeenCalledTimes(1);
    expect(tour.emit.mock.calls).toEqual([1, 2, 0, 2].map(index => ["slide_changed", { part, index }]));
    tour.leave();
    tour.leave(pageStart);
    tour.enter();
    tour.expectSlide(0);
    dots[2]!.click();
    expect(tour.finished).toHaveBeenCalledTimes(2);
    tour.leave();
  });

  it("changes Continue on the last slide and restores the original label on a tab change, hide and leave", async () => {
    const tour = await visitor({ mode: "slides", nav: "tabs", continue_through: true, last_label: "Get Started" });
    const button = tour.document.querySelector("[data-lg-continue]")!;
    const label = () => button.children.filter(child => !child.hidden).map(child => child.textContent).join("");
    const tabs = tour.deck.querySelectorAll('[role="tab"]');
    tour.enter();
    vi.advanceTimersByTime(0);
    expect(label()).toBe("Next");
    tabs[2]!.click();
    expect(label()).toBe("Get Started");
    expect(button.querySelector(".lg-btn-spinner")).toBeTruthy();
    tabs[0]!.click();
    expect(label()).toBe("Next");
    tour.next();
    tour.next();
    expect(label()).toBe("Get Started");
    tour.setAttribute(tour.deck.parentNode!, "hidden", true);
    expect(label()).toBe("Next");
    tour.setAttribute(tour.deck.parentNode!, "hidden", false);
    expect(label()).toBe("Get Started");
    tour.leave();
    expect(label()).toBe("Next");
    tour.enter();
    expect(label()).toBe("Next");
    tour.leave();
  });

  it("restarts auto-play on a visitor move, gives the last slide a full interval and cancels on leave", async () => {
    const seconds = 1.25;
    const interval = seconds * 1000;
    const deck = await visitor({ mode: "slides", nav: "swipe", autoplay_s: seconds, continue_through: true });
    deck.enter();
    vi.advanceTimersByTime(interval - 1);
    deck.expectSlide(0);
    expect(deck.next()).toBe(false);
    vi.advanceTimersByTime(interval - 1);
    deck.expectSlide(1);
    vi.advanceTimersByTime(1);
    deck.expectSlide(2);
    vi.advanceTimersByTime(interval - 1);
    expect(deck.finished).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(deck.finished.mock.calls[0]?.[0]).toMatchObject({ type: EVENT_SLIDES_FINISHED, detail: { part: "stages" } });
    vi.advanceTimersByTime(3 * interval);
    expect(deck.finished).toHaveBeenCalledTimes(1);
    expect(deck.emit.mock.calls).toEqual([["slide_changed", { part: "stages", index: 1 }]]);
    deck.leave();
    deck.enter();
    deck.expectSlide(0);
    vi.advanceTimersByTime(interval);
    deck.expectSlide(1);
    deck.leave();
    vi.advanceTimersByTime(3 * interval);
    deck.expectSlide(1);
    expect(deck.finished).toHaveBeenCalledTimes(1);
  });

  it("pauses a hidden deck and finishes only after its last card spends an interval in view", async () => {
    const interval = 1000;
    const tour = await visitor({ mode: "slides", nav: "swipe", autoplay_s: interval / 1000 });
    const parent = tour.deck.parentNode!;
    tour.setAttribute(parent, "hidden", true);
    tour.enter();
    vi.advanceTimersByTime(4 * interval);
    tour.expectSlide(0);
    expect(tour.finished).not.toHaveBeenCalled();

    tour.setAttribute(parent, "hidden", false);
    vi.advanceTimersByTime(interval / 2);
    // An inactive card elsewhere in this deck cannot restart the visible card's clock.
    tour.setAttribute(tour.deck.querySelectorAll("[data-lg-slide]")[2]!, "inert", true);
    vi.advanceTimersByTime(interval / 2);
    tour.expectSlide(1);
    vi.advanceTimersByTime(interval);
    tour.expectSlide(2);
    vi.advanceTimersByTime(interval - 1);
    tour.setAttribute(parent, "inert", true);
    vi.advanceTimersByTime(3 * interval);
    expect(tour.finished).not.toHaveBeenCalled();

    tour.setAttribute(parent, "inert", false);
    vi.advanceTimersByTime(interval - 1);
    expect(tour.finished).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(tour.finished).toHaveBeenCalledTimes(1);
    expect(tour.emit).not.toHaveBeenCalled();
    tour.leave();
  });

  it("uses the snapped card for peek, respects reduced motion and returns to the start on re-entry", async () => {
    const deck = await visitor({ mode: "slides", peek: true });
    const cards = deck.deck.querySelectorAll("[data-lg-slide]");
    const dots = deck.deck.querySelectorAll("[data-lg-slide-dot]");
    const track = Object.assign(cards[0]!.parentNode!, { scrollLeft: 0 });
    const scrollTo = vi.fn((request: { left: number; behavior: string }) => {
      if (request.behavior !== "smooth") track.scrollLeft = request.left;
    });
    Object.assign(track, { scrollTo });
    const stride = 87;
    const box = track.getBoundingClientRect();
    cards.forEach((card, i) => {
      card.getBoundingClientRect = () => {
        const left = i * stride - track.scrollLeft;
        return { ...box, left, right: left + 85, width: 85 };
      };
    });
    function snap(i: number) {
      track.scrollLeft = i * stride;
      track.fire("scroll");
      track.fire("scrollend");
    }
    deck.enter();
    vi.advanceTimersByTime(0);
    dots[2]!.click();
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ left: 2 * stride, behavior: "smooth" }));
    snap(2);
    deck.expectSlide(2);
    const wheel = { type: "wheel", deltaX: -stride };
    track.fire("wheel", wheel);
    snap(1);
    deck.expectSlide(1);
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" }));
    dots[0]!.click();
    expect(scrollTo.mock.lastCall?.[0].behavior).toMatch(/^(auto|instant)$/);
    snap(0);
    vi.stubGlobal("getComputedStyle", () => ({
      direction: "ltr", getPropertyValue: (name: string) => name === "--lg-dyn-motion-reduce" ? "0" : "",
    }));
    dots[2]!.click();
    expect(scrollTo.mock.lastCall?.[0].behavior).toBe("smooth");
    snap(2);
    expect(deck.finished).toHaveBeenCalledTimes(1);
    expect(deck.emit.mock.calls).toEqual([2, 1, 0, 2].map(index => ["slide_changed", { part: "stages", index }]));
    deck.leave();
    deck.enter();
    vi.advanceTimersByTime(0);
    deck.expectSlide(0);
    expect(track.scrollLeft).toBe(0);
    expect(deck.emit).toHaveBeenCalledTimes(4);
    deck.leave();
  });
});
