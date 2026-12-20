import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { L3_CONTAINER_TYPES, showAsOption } from "../src/public/leadgen/dynamic/l3/options";
import { renderPlanStages } from "../src/public/leadgen/dynamic/plan-stages/render";
import { lookEntryOf, M02_TYPE_MAP } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { renderReviews } from "../src/public/leadgen/dynamic/reviews/render";
import { renderStory } from "../src/public/leadgen/dynamic/story/render";
import { roleRegistry, splitSelectorList } from "../src/public/leadgen/look/roles";
import { role } from "../src/public/leadgen/look/roles/slide_control";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const registry = roleRegistry([role], [role.id]);
const modes = ["tabs", "dots", "dashes", "arrows"] as const;
const slides = ["One", "Two", "Three"].map(text => ({ text }));
const control = "[data-lg-slide-nav] > button";
const picked = `${control}[aria-selected="true"], ${control}[aria-current="true"]`;

// Load the browser hooks without bringing DOM types into the Worker typecheck.
const { slidesHooks } = await vi.importActual<{ slidesHooks: {
  decorateComponent(component: object, host: MiniNode): void;
  screenEnter(index: number, section: object, root: MiniNode): void;
  screenLeave(index: number): void;
} }>("../src/public/leadgen/dynamic/l3/client/slides");

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("getComputedStyle", () => ({ direction: "ltr" }));
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("__LG_DYN__", { emit: vi.fn() });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function deck(html: string) {
  const doc = miniDocument(`<html><head></head><body><section><div>${html}</div>
    <button data-lg-continue aria-current="true">Continue</button></section></body></html>`);
  // Reflect dataset writes and supply the element methods used by createDeck and paint.
  function element(el: MiniNode) {
    const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    Object.defineProperty(el, "id", { get: () => el.getAttribute("id"), set: id => el.setAttribute("id", id) });
    return Object.assign(el, {
      dataset: new Proxy({}, {
        get: (_, key: string) => el.getAttribute(attr(key)) ?? undefined,
        set: (_, key: string, value: string) => { el.setAttribute(attr(key), value); return true; },
      }),
      toggleAttribute(name: string, on: boolean) {
        if (on) el.setAttribute(name, "");
        else el.removeAttribute(name);
      },
      insertBefore(child: MiniNode, ref: MiniNode) {
        el.childNodes.splice(el.childNodes.indexOf(ref), 0, child);
        child.parentNode = el;
      },
    });
  }
  doc.root.all().forEach(element);
  const create = doc.createElement;
  doc.createElement = tag => element(create(tag));
  vi.stubGlobal("document", doc);
  return doc.querySelector("div")!;
}

// Mini DOM supports compound selectors. Check the direct-child combinator by parent identity.
function matches(root: MiniNode, selector: string) {
  return splitSelectorList(selector).flatMap(branch => {
    const [parent, child] = branch.split(" > ");
    return root.querySelectorAll(parent!).flatMap(bar =>
      bar.querySelectorAll(child!).filter(node => node.parentNode === bar));
  });
}

function checkDeck(part: string, host: MiniNode, nav: typeof modes[number], advance = true) {
  const declarations = registry.declareElements(part);
  const canvas = "[data-studio-layout-slide-nav] > button";
  expect(declarations).toEqual([
    { role: "slide_control", selector: control, states: { picked } },
    { role: "slide_control", selector: canvas, states: { picked: `${canvas}[aria-selected="true"], ${canvas}[aria-current="true"]` } },
  ]);
  const { selector, states } = declarations[0]!;
  const section = host.parentNode!;
  const bar = host.querySelector(`[data-lg-slide-nav="${nav}"]`)!;
  const buttons = bar.children;
  expect(buttons).toHaveLength(nav === "arrows" ? 2 : slides.length);
  const controls = matches(section, selector);
  expect(controls).toHaveLength(buttons.length);
  buttons.forEach((button, i) => {
    expect(controls[i]).toBe(button);
    expect(button.hasAttribute("data-lg-slide-dot")).toBe(nav === "dots" || nav === "dashes");
  });
  expect(controls).not.toContain(bar);
  expect(controls).not.toContain(section.querySelector("[data-lg-continue]"));

  function checkPicked(index: number) {
    const selected = matches(section, states!.picked!);
    expect(selected).toHaveLength(nav === "arrows" ? 0 : 1);
    if (nav !== "arrows") expect(selected[0]).toBe(buttons[index]);
    buttons.forEach((button, i) => {
      expect(button.getAttribute("aria-selected")).toBe(nav === "tabs" ? String(i === index) : null);
      expect(button.getAttribute("aria-current")).toBe(nav === "dots" || nav === "dashes" ? String(i === index) : null);
      expect(button.hasAttribute("data-lg-slide-filled")).toBe(nav === "dashes" && i <= index);
    });
  }
  checkPicked(0);
  if (!advance) return;
  slidesHooks.screenEnter(0, {}, section);
  try {
    buttons[1]!.click();
    expect(host.querySelector("[data-lg-slide-active]")).toBe(host.querySelectorAll("[data-lg-slide]")[1]);
    checkPicked(1);
  } finally {
    slidesHooks.screenLeave(0);
  }
}

it("declares each navigation button once and follows the current slide across all container writers", () => {
  expect(role).toMatchObject({ id: "slide_control", label: "Slide control", owner: "S5" });
  expect(role.elements).toHaveLength(6);
  for (const type of L3_CONTAINER_TYPES) for (const nav of modes) {
    const show_as = { mode: "slides", nav };
    const node = { type, props: { dyn: { show_as } } };
    expect(lookEntryOf(M02_TYPE_MAP, node)).toBe("part-slides");
    const host = deck("<p>One</p><p>Two</p><p>Three</p>");
    slidesHooks.decorateComponent({ type, dyn: { show_as: showAsOption.project(show_as, node) } }, host);
    checkDeck("part-slides", host, nav);
  }
});

it("uses the same controls on default and authored review carousels and embedded story decks", async () => {
  type Pack = { renderComponent(component: object, host: MiniNode): boolean };
  const packs = new Map<string, Pack>();
  vi.stubGlobal("__LG_DYN__", { emit: vi.fn(), register: (name: string, pack: Pack) => packs.set(name, pack) });
  vi.stubGlobal("addEventListener", vi.fn());
  vi.stubGlobal("document", miniDocument(""));
  await vi.importActual("../src/public/leadgen/dynamic/reviews/client/pack");
  await vi.importActual("../src/public/leadgen/dynamic/story/client/pack");

  const reviews = { layout: "carousel", reviews: slides } as const;
  const defaultHost = deck(renderReviews(reviews));
  const carousel = { type: "Reviews", props: reviews };
  packs.get("reviews")!.renderComponent(carousel, defaultHost);
  slidesHooks.decorateComponent(carousel, defaultHost);
  checkDeck("part-reviews", defaultHost, "dots", false);

  for (const nav of modes) {
    const show_as = { mode: "slides", nav } as const;
    const reviewHost = deck(renderReviews({ ...reviews, dyn: { show_as } }));
    const review = { ...carousel, dyn: { show_as } };
    packs.get("reviews")!.renderComponent(review, reviewHost);
    slidesHooks.decorateComponent(review, reviewHost);
    checkDeck("part-reviews", reviewHost, nav);

    const story = { type: "Story", props: { slides } };
    const storyHost = deck(renderStory(story.props, show_as));
    packs.get("story")!.renderComponent(story, storyHost);
    slidesHooks.decorateComponent(story, storyHost);
    checkDeck("part-story", storyHost, nav);
  }
});

it("excludes swipe-only decks, unrelated actions and native stage tabs even when selected", () => {
  const swipe = deck('<p><button aria-selected="true">Action</button></p><p>Two</p>');
  slidesHooks.decorateComponent({ dyn: { show_as: { mode: "slides", nav: "swipe" } } }, swipe);
  expect(swipe.querySelectorAll("[data-lg-slide]")).toHaveLength(2);
  const stages = slides.map(({ text }) => ({ tab: text, title: text, text }));
  const native = deck(renderPlanStages({ stages }));
  native.setAttribute("data-lg-show-as", "plan-stages");
  slidesHooks.decorateComponent({ type: "PlanStages", dyn: { show_as: { mode: "slides", nav: "tabs" } } }, native);
  expect(native.querySelectorAll('button[role="tab"][aria-selected="true"]')).toHaveLength(1);
  expect(registry.declareElements("part-plan-stages")).toEqual([]);
  for (const host of [swipe, native]) {
    expect(host.querySelector("[data-lg-slide-nav]")).toBeNull();
    for (const { selector, states } of registry.declareElements("part-slides")) {
      expect(matches(host, selector)).toEqual([]);
      expect(matches(host, states!.picked!)).toEqual([]);
    }
  }
});
