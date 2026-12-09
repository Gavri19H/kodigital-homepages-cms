import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { showAsOption } from "../src/public/leadgen/dynamic/l3/options";
import { motionThemeCssVars } from "../src/public/leadgen/dynamic/l5/theme-motion";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const slides = [
  { text: "Setting out", time: 2 },
  { text: "At the coast", picture: "story/coast.png", time: 3 },
  { text: "Home again", time: 2 },
];
const captionAttr = "data-lg-story-text";
const theme = motionThemeCssVars({ speed: "quick" });

function publish(settings: Record<string, unknown>) {
  const components = [{ type: "Story", question_id: "journey", props: { slides, ...settings } }];
  const nodes = parseSectionComponents(JSON.stringify({ components }));
  return {
    errors: validateSectionContent({ components }).errors,
    part: projectSectionComponents(nodes)[0]!,
    html: renderSectionComponents(nodes, getFunnelDesign()),
  };
}

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
});

it("validates and projects each stored Text comes in choice and leaves an absent choice absent", () => {
  for (const settings of [{}, { text_comes: "slide" }, { text_comes: "fades_up_after" }]) {
    const { errors, part } = publish(settings);
    expect(errors).toEqual([]);
    expect(part.props).toEqual({ slides, ...settings });
  }
});

it("rejects invalid values with the two catalogue labels and drops them from the public props", () => {
  for (const value of [null, true, 1, [], {}, "fade", "Fades up after it"]) {
    const { errors, part } = publish({ text_comes: value });
    expect(errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.text_comes", message: expect.stringMatching(/With the slide.*Fades up after it/i),
    }));
    expect(part.props).toEqual({ slides });
  }
});

type DeckChange = { transition: "up" | "fade"; transition_s: number };

async function visit(settings: Record<string, unknown>, options: { change?: DeckChange; reduced?: boolean } = {}) {
  const { html, part } = publish(settings);
  if (options.change) {
    // Use the real, validated Slides interface until L6a-27 admits show_as on Story.
    const showAs = showAsOption.project({ mode: "slides", ...options.change }, { type: "Stack" });
    part.dyn = { show_as: { ...showAs, times: slides.map(slide => slide.time) } };
  }
  const doc = miniDocument(`<html><head></head><body><section data-lg-section>${html}</section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.querySelector('[data-lg-dyn="Story"]')!;
  vi.useFakeTimers();
  type Watch = { root: MiniNode; subtree?: boolean; attributeFilter: string[]; callback: () => void };
  const watches = new Set<Watch>();
  const changingSlides = new WeakSet<MiniNode>();
  vi.stubGlobal("MutationObserver", class {
    constructor(private callback: () => void) {}
    observe(root: MiniNode, opts: Pick<Watch, "subtree" | "attributeFilter">) {
      watches.add({ root, ...opts, callback: this.callback });
    }
    disconnect() { for (const watch of watches) if (watch.callback === this.callback) watches.delete(watch); }
  });
  function equip(node: MiniNode) {
    const dataAttr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    Object.defineProperties(node, {
      id: { get: () => node.getAttribute("id"), set: value => node.setAttribute("id", value) },
      parentElement: { get: () => node.parentNode?.nodeType === 1 ? node.parentNode : null },
      dataset: { value: new Proxy({}, {
        get: (_, key: string) => node.getAttribute(dataAttr(key)) ?? undefined,
        set: (_, key: string, value: string) => { node.setAttribute(dataAttr(key), value); return true; },
      }) },
    });
    return Object.assign(node, {
      toggleAttribute(name: string, on: boolean) {
        if (node.hasAttribute(name) === on) return on;
        if (on) node.setAttribute(name, "");
        else node.removeAttribute(name);
        if (name === "data-lg-slide-active") {
          if (on && !node.parentNode?.hasAttribute("data-lg-slide-still")) changingSlides.add(node);
          else changingSlides.delete(node);
        }
        for (const watch of watches) {
          if (watch.attributeFilter.includes(name) &&
              (watch.root === node || (watch.subtree && watch.root.all().includes(node)))) {
            void Promise.resolve().then(watch.callback);
          }
        }
        return on;
      },
      getAnimations() {
        // mini-dom has no compositor. Supply only the browser's animation completion promises
        // for the real deck's active element, track duration and delayed fade (slides.ts:53–56,85).
        if (options.reduced || !node.hasAttribute("data-lg-slide-active")) return [];
        const track = node.parentNode!;
        if (track.hasAttribute("data-lg-slide-change") && !changingSlides.has(node)) return [];
        const cssMs = track.getAttribute("style")?.match(/--lg-slide-change-ms:(\d+)ms/)?.[1];
        const duration = parseFloat(cssMs ?? theme["--lg-dyn-motion-ms"]!);
        const finishesIn = (ms: number) => ({ finished: new Promise<void>(resolve => setTimeout(resolve, ms)) });
        return track.getAttribute("data-lg-slide-change") === "fade"
          ? [finishesIn(duration), finishesIn(2 * duration)] : [finishesIn(duration)];
      },
      dispatchEvent(event: Event) { return !node.fire(event.type).defaultPrevented; },
    });
  }
  doc.root.all().forEach(equip);
  doc.createElement = tag => equip(new MiniNode(tag));
  const events = new EventTarget();
  const browser = {
    setTimeout, clearTimeout, addEventListener: events.addEventListener.bind(events),
    getComputedStyle: () => ({ direction: "ltr", getPropertyValue: (key: string) => theme[key] ?? "" }),
    matchMedia: (query: string) => ({ matches: !!options.reduced && query === "(prefers-reduced-motion: reduce)" }),
  };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("dispatchEvent", events.dispatchEvent.bind(events));
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  const runtime = (browser as typeof browser & { __LG_DYN__: {
    register(name: string, hooks: object): void; c(name: string, ...args: unknown[]): void;
  } }).__LG_DYN__;
  await vi.importActual("../src/public/leadgen/dynamic/story/client/pack");
  const { slidesHooks } = await vi.importActual<{ slidesHooks: object }>("../src/public/leadgen/dynamic/l3/client/slides");
  runtime.register("slides", slidesHooks);
  const section = { section_public_id: "walk", components: [part] };
  runtime.c("boot", { config: { sections: [section] }, current: () => 0, answers: () => ({}), sectionEl: () => screen });
  await vi.advanceTimersByTimeAsync(0);
  const active = () => host.querySelector("[data-lg-story-slide][data-lg-slide-active]")!;
  const caption = () => active().querySelector("[data-lg-story-text]")!;
  const screenHidden = (hidden: boolean) => (screen as ReturnType<typeof equip>).toggleAttribute("hidden", hidden);
  return { html, doc, host, active, caption, screenHidden, dots: host.querySelectorAll("[data-lg-slide-dot]") };
}

it.each([
  { name: "theme enter", change: undefined, ms: 250 },
  { name: "Leave upward", change: { transition: "up", transition_s: 0.7 }, ms: 700 },
  { name: "Fade out then in", change: { transition: "fade", transition_s: 0.3 }, ms: 600 },
] as const)("waits for the $name change on autoplay, then replays on a return visit", async ({ change, ms }) => {
  const { doc, active, caption, dots } = await visit({ text_comes: "fades_up_after" }, { change });
  const first = caption();
  // The deck places an explicitly transitioned first slide at once (slides.ts:145–150).
  expect(first.getAttribute(captionAttr)).toBe(change ? "in" : "waiting");
  await vi.advanceTimersByTimeAsync(ms);
  expect(first.getAttribute(captionAttr)).toBe("in");
  await vi.advanceTimersByTimeAsync(2000 - ms);
  const second = caption();
  expect(second.textContent).toBe(slides[1]!.text);
  expect(second.getAttribute(captionAttr)).toBe("waiting");
  const photo = active().querySelector("img")!;
  expect(photo.getAttribute("src")).toBe("/media/story/coast.png");
  expect(photo.hidden).toBe(false);
  expect(photo.hasAttribute(captionAttr)).toBe(false);
  await vi.advanceTimersByTimeAsync(ms - 1);
  expect(second.getAttribute(captionAttr)).toBe("waiting");
  await vi.advanceTimersByTimeAsync(1);
  expect(second.getAttribute(captionAttr)).toBe("in");
  dots[0]!.click();
  await vi.advanceTimersByTimeAsync(0);
  expect(caption()).toBe(first);
  expect(first.getAttribute(captionAttr)).toBe("waiting");
  await vi.advanceTimersByTimeAsync(ms);
  expect(first.getAttribute(captionAttr)).toBe("in");
  const css = doc.head!.textContent;
  expect(css).toMatch(/\[data-lg-story-text="waiting"\]\s*\{\s*opacity:\s*0/);
  expect(css).toMatch(/\[data-lg-story-text="in"\]\s*\{\s*animation:\s*lg-story-text-enter/);
  expect(css).toMatch(/@keyframes lg-story-text-enter\s*\{\s*from\s*\{\s*opacity:0;\s*transform:translateY\(16px\)/);
});

it("ignores a superseded visit and replays when the current slide's screen is shown again", async () => {
  const { caption, dots, screenHidden } = await visit({ text_comes: "fades_up_after" });
  await vi.advanceTimersByTimeAsync(100);
  dots[1]!.click();
  await vi.advanceTimersByTimeAsync(50);
  dots[0]!.click();
  await vi.advanceTimersByTimeAsync(100);
  expect(caption().textContent).toBe(slides[0]!.text);
  expect(caption().getAttribute(captionAttr)).toBe("waiting");
  await vi.advanceTimersByTimeAsync(150);
  expect(caption().getAttribute(captionAttr)).toBe("in");
  screenHidden(true);
  await vi.advanceTimersByTimeAsync(1000);
  screenHidden(false);
  await vi.advanceTimersByTimeAsync(0);
  expect(caption().getAttribute(captionAttr)).toBe("waiting");
  await vi.advanceTimersByTimeAsync(250);
  expect(caption().getAttribute(captionAttr)).toBe("in");
});

it("shows text immediately with reduced motion, including on autoplay", async () => {
  const { caption } = await visit({ text_comes: "fades_up_after" }, { reduced: true });
  expect(caption().getAttribute(captionAttr)).toBe("");
  await vi.advanceTimersByTimeAsync(2000);
  expect(caption().textContent).toBe(slides[1]!.text);
  expect(caption().getAttribute(captionAttr)).toBe("");
});

it("keeps the served markup, hydrated markup and styles identical for With the slide and absence", async () => {
  const base = await visit({});
  const withSlide = await visit({ text_comes: "slide" });
  expect(withSlide.html).toBe(base.html);
  expect(withSlide.host.innerHTML).toBe(base.host.innerHTML);
  expect(withSlide.doc.head!.innerHTML).toBe(base.doc.head!.innerHTML);
  expect(base.doc.head!.textContent).not.toContain("lg-story-text-enter");
  await vi.advanceTimersByTimeAsync(2000);
  expect(withSlide.caption().textContent).toBe(slides[1]!.text);
  expect(withSlide.caption().getAttribute(captionAttr)).toBe("");
});
