import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { EVENT_SLIDES_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const slides = [
  { text: "First", time: 0.6 }, { text: "Second", picture: "story/day.png", time: 2.5 },
  { text: "Third", time: 1 }, { text: "Fourth", picture: "story/night.png", time: 0.4 },
];
const design = getFunnelDesign();
const story = (settings: Record<string, unknown>) => ({ type: "Story", question_id: "journey", props: { slides, ...settings } });
function publish(settings: Record<string, unknown>) {
  const components = [story(settings)];
  const nodes = parseSectionComponents(JSON.stringify({ components }));
  return {
    errors: validateSectionContent({ components }).errors,
    part: projectSectionComponents(nodes)[0]!,
    html: renderSectionComponents(nodes, design),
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

it("projects precisely the stored Story choices, including explicit false and hidden", () => {
  for (const settings of [{}, { story_bars: false }, { logo_photo_slides: "hidden" },
    { story_bars: true }, { logo_photo_slides: "shown" }, { story_bars: true, logo_photo_slides: "shown" }]) {
    const { part, errors } = publish(settings);
    expect(errors).toEqual([]);
    expect(part.props).toEqual({ slides, ...settings });
    expect(part.dyn).toEqual({ show_as: { mode: "slides", times: slides.map(slide => slide.time) } });
  }
});

it("names the invalid choice in plain language and omits it from the public props", () => {
  for (const [key, values, message] of [
    ["story_bars", [null, 1, "true", []], /story bars/i],
    ["logo_photo_slides", [null, true, "yes", {}], /shown.*hidden/i],
  ] as const) {
    for (const value of values) {
      const { errors, part } = publish({ [key]: value });
      expect(errors).toContainEqual(expect.objectContaining({ path: `components[0].props.${key}`, message: expect.stringMatching(message) }));
      expect(part.props).toEqual({ slides });
    }
  }
});

it("serves the original slide HTML byte for byte with both choices absent or off", () => {
  const one = [{ text: "Before & after", time: 3 }];
  const expected = '<div data-lg-story-slide style="display:grid;align-content:center;justify-items:center;min-width:0;gap:var(--lg-space-sm,.75rem)">' +
    '<p data-lg-story-text style="margin:0;max-width:100%;color:var(--lg-dyn-role-text_primary,var(--lg-text,inherit));' +
    'font-size:clamp(1.75rem,5vw,3rem);font-weight:600;line-height:1.2;text-align:center;white-space:pre-line;overflow-wrap:anywhere">Before &amp; after</p></div>';
  const base = publish({ slides: one });
  expect(base.html).toContain(`data-lg-dyn-id="journey">${expected}</div>`);
  expect(publish({ slides: one, logo_photo_slides: "hidden", story_bars: false }).html).toBe(base.html);
});

// Supply the browser primitives used by the real deck. Attribute observations are
// delivered after paint() has finished toggling all the slides, as in a browser.
function visitorDocument(html: string) {
  const doc = miniDocument(`<html><head></head><body>${html}</body></html>`);
  type Watch = { node: MiniNode; subtree?: boolean; attributeFilter?: string[]; notify: () => void };
  const watches = new Set<Watch>();
  vi.stubGlobal("MutationObserver", class {
    constructor(private notify: () => void) {}
    observe(node: MiniNode, options: Omit<Watch, "node" | "notify">) {
      watches.add({ node, ...options, notify: this.notify });
    }
    disconnect() { for (const watch of watches) if (watch.notify === this.notify) watches.delete(watch); }
  });
  function equip(node: MiniNode) {
    const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    Object.defineProperties(node, {
      id: { get: () => node.getAttribute("id"), set: value => node.setAttribute("id", value) },
      parentElement: { get: () => node.parentNode?.nodeType === 1 ? node.parentNode : null },
      dataset: { value: new Proxy({}, {
        get: (_, key: string) => node.getAttribute(attr(key)) ?? undefined,
        set: (_, key: string, value: string) => { node.setAttribute(attr(key), value); return true; },
      }) },
    });
    return Object.assign(node, {
      toggleAttribute(name: string, on: boolean) {
        if (node.hasAttribute(name) === on) return on;
        if (on) node.setAttribute(name, "");
        else node.removeAttribute(name);
        for (const watch of watches) {
          if (watch.attributeFilter && !watch.attributeFilter.includes(name)) continue;
          if (watch.node === node || (watch.subtree && watch.node.all().includes(node))) void Promise.resolve().then(watch.notify);
        }
        return on;
      },
      insertBefore(child: MiniNode, ref: MiniNode | null) {
        node.appendChild(child);
        if (ref) {
          node.childNodes.pop();
          node.childNodes.splice(node.childNodes.indexOf(ref), 0, child);
        }
        return child;
      },
      dispatchEvent: (event: CustomEvent) => !node.fire(event.type, { ...event, type: event.type }).defaultPrevented,
    });
  }
  doc.root.all().forEach(equip);
  doc.createElement = tag => equip(new MiniNode(tag));
  return doc;
}

async function visit(settings: Record<string, unknown>, options: {
  template?: "centered" | "header-footer"; noLogo?: boolean; mobileLogo?: boolean; deckFirst?: boolean; reduced?: boolean;
} = {}) {
  const { part, html } = publish(settings);
  const frame = renderQuoteFrame({
    effectiveTokens: resolveTokens(design), sectionCount: 1, bannersMountHtml: "",
    frame: effectiveFrame(options.template ?? "centered", {
      header: { enabled: true }, ...(options.mobileLogo && { mobile: { logo_size: "s" as const } }),
    }).frame,
    siteBranding: { site_name: "Journey", logo_url: options.noLogo ? null : "/media/brand/mark.png",
      tagline: null, legal_links: [], trust_logos: null },
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
    sectionsHtml: `<section data-lg-section>${html}</section>`,
  });
  const doc = visitorDocument(frame);
  const screen = doc.querySelector("[data-lg-section]")!;
  const host = screen.querySelector('[data-lg-dyn="Story"]')!;
  const section = { section_public_id: "screen", components: [part] };
  const events = new EventTarget();
  const visitorMove = vi.fn();
  events.addEventListener("slide_changed", visitorMove);
  vi.useFakeTimers();
  const browser = {
    setTimeout, clearTimeout, addEventListener: events.addEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events), getComputedStyle: () => ({ direction: "ltr", getPropertyValue: () => "" }),
    matchMedia: (query: string) => ({ matches: !!options.reduced && query === "(prefers-reduced-motion: reduce)" }),
  };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: (s: string) => s });
  vi.stubGlobal("dispatchEvent", browser.dispatchEvent);
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  const runtime = (browser as typeof browser & { __LG_DYN__: {
    register(name: string, hooks: object): void; c(name: string, ...args: unknown[]): void;
  } }).__LG_DYN__;
  const { slidesHooks } = await vi.importActual<{ slidesHooks: object }>("../src/public/leadgen/dynamic/l3/client/slides");
  if (options.deckFirst) runtime.register("l3", slidesHooks);
  await vi.importActual("../src/public/leadgen/dynamic/story/client/pack");
  if (!options.deckFirst) runtime.register("l3", slidesHooks);
  runtime.c("boot", { config: { sections: [section] }, current: () => 0, sectionEl: () => screen, answers: () => ({}) });
  await vi.advanceTimersByTimeAsync(0);
  return { doc, host, screen, runtime, section, visitorMove };
}

it.each([false, true])("follows the real deck through autoplay, a dot tap, a swipe and a revisit (deck first: %s)", async deckFirst => {
  const { host, visitorMove, runtime, section, screen } = await visit({ story_bars: true, dyn: {} }, { deckFirst });
  const row = host.querySelector("[data-lg-story-bars]");
  expect(row).toBeTruthy();
  expect(host.children[0]).toBe(row);
  const bars = row!.querySelectorAll("[data-lg-story-bar]");
  expect(bars).toHaveLength(slides.length);
  const deck = host.querySelectorAll("[data-lg-slide]");
  expect(deck).toHaveLength(slides.length);
  const dots = host.querySelectorAll("[data-lg-slide-dot]");
  expect(dots).toHaveLength(slides.length);
  function check(index: number) {
    expect(host.querySelector("[data-lg-slide-active]")).toBe(deck[index]);
    expect(bars.map(bar => bar.getAttribute("data-lg-story-bar"))).toEqual(
      slides.map((_, i) => i === index ? "current" : i < index ? "full" : "empty"));
    expect(bars[index]!.getAttribute("style")).toContain(`--lg-story-time:${slides[index]!.time}s`);
  }
  await vi.advanceTimersByTimeAsync(599);
  check(0);
  await vi.advanceTimersByTimeAsync(1);
  check(1);
  expect(visitorMove).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2499);
  check(1);
  dots[3]!.click();
  await Promise.resolve();
  check(3);
  const swipe = { button: 0, pointerId: 1, clientX: 30, clientY: 10 };
  deck[3]!.fire("pointerdown", { type: "pointerdown", ...swipe });
  deck[3]!.fire("pointerup", { type: "pointerup", ...{ ...swipe, clientX: 130 } });
  await Promise.resolve();
  check(2);
  expect(visitorMove).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(999);
  check(2);
  await vi.advanceTimersByTimeAsync(1);
  check(3);
  const finish = vi.fn();
  host.addEventListener(EVENT_SLIDES_FINISHED, finish);
  await vi.advanceTimersByTimeAsync(400);
  expect(finish).toHaveBeenCalledOnce();
  runtime.c("screenLeave", 0, section);
  runtime.c("screenEnter", 0, section, screen);
  await vi.advanceTimersByTimeAsync(0);
  check(0);
});

it("uses a linear per-slide fill in the theme's text and track colours, with an instant full bar for reduced motion", async () => {
  const { doc, host } = await visit({ story_bars: true }, { reduced: true });
  const css = doc.querySelectorAll("style").map(style => style.textContent).join("");
  expect(css).toContain("var(--lg-dyn-role-text_primary");
  expect(css).toContain("var(--lg-dyn-role-border");
  expect(css).toMatch(/animation:[^;}]*var\(--lg-story-time\)[^;}]*linear/);
  expect(css).toMatch(/\[data-lg-story-bar=current\][^{}]*\{[^}]*width:100%/);
  expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\[data-lg-story-bar=current\][^{}]*\{\s*animation:none/);
  await vi.advanceTimersByTimeAsync(600);
  expect(host.querySelectorAll("[data-lg-story-bar=current]")).toHaveLength(1);
  expect(host.querySelector("[data-lg-slide-active]")?.textContent).toBe("Second");
});

it.each(["centered", "header-footer"] as const)("copies the %s frame's logo, including mobile sources, only onto photo slides", async template => {
  for (const mobileLogo of [false, true]) {
    const { doc, host } = await visit({ ...(mobileLogo && { story_bars: true }), logo_photo_slides: "shown" }, { template, mobileLogo });
    const image = doc.querySelector(".lg-frame-header img.lg-logo-img")!;
    const picture = image.closest("picture");
    expect(!!picture).toBe(mobileLogo);
    const deck = host.querySelectorAll("[data-lg-slide]");
    expect(deck.map(slide => !!slide.querySelector("[data-lg-story-logo]"))).toEqual([false, true, false, true]);
    for (const i of [1, 3]) {
      const copy = deck[i]!.children[0]!;
      expect(copy.hasAttribute("data-lg-story-logo")).toBe(true);
      expect(copy.tagName).toBe(mobileLogo ? "PICTURE" : "IMG");
      if (picture) expect(copy.querySelector("source")!.getAttribute("srcset")).toBe(picture.querySelector("source")!.getAttribute("srcset"));
      const copiedImage = deck[i]!.querySelector("img.lg-logo-img")!;
      expect(copiedImage).not.toBe(image);
      expect(copiedImage.getAttribute("src")).toBe(image.getAttribute("src"));
      expect(copiedImage.getAttribute("srcset")).toBe(image.getAttribute("srcset"));
      expect(copiedImage.getAttribute("alt")).toBe("Journey");
    }
    expect(host.children[0]?.hasAttribute("data-lg-story-bars")).toBe(mobileLogo);
  }
});

it("draws nothing for a missing frame logo, including on a photo slide with the option shown", async () => {
  const { host } = await visit({ logo_photo_slides: "shown" }, { noLogo: true });
  expect(host.querySelector("[data-lg-story-logo]")).toBeNull();
  expect(host.querySelectorAll("img")).toHaveLength(2);
  expect(host.querySelector("[data-lg-story-bars]")).toBeNull();
});

it("keeps the original deck, dots and timing with both options absent or disabled", async () => {
  for (const settings of [{}, { logo_photo_slides: "hidden", story_bars: false }]) {
    const { doc, host } = await visit(settings);
    expect(host.querySelectorAll("[data-lg-slide-dot]")).toHaveLength(4);
    expect(host.querySelectorAll("img")).toHaveLength(2);
    expect(host.querySelector("[data-lg-story-bars], [data-lg-story-logo]")).toBeNull();
    expect(doc.head!.textContent).not.toContain("--lg-story-time");
    await vi.advanceTimersByTimeAsync(600);
    expect(host.querySelector("[data-lg-slide-active]")?.textContent).toBe("Second");
  }
});
