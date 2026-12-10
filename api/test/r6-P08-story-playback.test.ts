import { buildSync } from "esbuild";
import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { EVENT_SLIDES_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
beforeAll(ensureDynamicRegistered);
afterEach(() => vi.useRealTimers());

// Separate browser-format bundles also exercise their independent deck lifecycle maps.
const bundles = new Map<string, string>();
function bundle(entry: string) {
  if (!bundles.has(entry)) bundles.set(entry, buildSync({
    entryPoints: ["src/public/leadgen/dynamic/" + entry + ".ts"], bundle: true, write: false,
    platform: "browser", format: "iife", target: "es2020",
  }).outputFiles[0]!.text);
  return bundles.get(entry)!;
}
function markup(loop: boolean, preview: boolean) {
  const slides = [{ text: "First", time: 0.4 }, { text: "Second", time: 0.6 }];
  // Same stored show_as group as Walk 33, with the shortest row times for the visitor journey.
  const props = { slides, story_bars: true, dyn: { show_as: { mode: "slides", autoplay_s: 3,
    transition: "fade", transition_s: 0.3, start_s: 0.2 }, story_settings: { last_slide: loop ? "loop" : "stop" } } };
  const nodes = parseSectionComponents(JSON.stringify({ components: [{ type: "Story", question_id: "journey", props }] }));
  const draw = () => renderSectionComponents(nodes, getFunnelDesign());
  return { html: preview ? withPlainMediaUrls(draw) : draw(), config: { sections: [{ components: projectSectionComponents(nodes) }] } };
}

function page(loop: boolean) {
  vi.useFakeTimers();
  const { html, config } = markup(loop, false);
  const document = miniDocument('<html><head></head><body><section data-lg-section>' + html + "</section></body></html>");
  const section = document.querySelector("section")!;
  const finished = vi.fn();
  section.addEventListener(EVENT_SLIDES_FINISHED, finished);
  function prepare(node: MiniNode) {
    const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, ch => "-" + ch.toLowerCase());
    Object.defineProperties(node, {
      id: { get: () => node.getAttribute("id"), set: value => node.setAttribute("id", value) },
      parentElement: { get: () => node.parentNode?.nodeType === 1 ? node.parentNode : null },
      dataset: { value: new Proxy({}, {
        get: (_, key: string) => node.getAttribute(attr(key)) ?? undefined,
        set: (_, key: string, value) => { node.setAttribute(attr(key), value); return true; },
      }) },
    });
    return Object.assign(node, {
      toggleAttribute(key: string, yes: boolean) { if (yes) node.setAttribute(key, ""); else node.removeAttribute(key); },
      dispatchEvent(event: CustomEvent) { return !node.fire(event.type, { detail: event.detail } as object).defaultPrevented; },
      insertBefore(child: MiniNode, next: MiniNode | null) {
        node.appendChild(child);
        if (next) { node.childNodes.pop(); node.childNodes.splice(node.childNodes.indexOf(next), 0, child); }
        return child;
      },
    });
  }
  document.root.all().forEach(prepare);
  document.createElement = tag => prepare(new MiniNode(tag));
  const window = {
    setTimeout, clearTimeout, addEventListener() {},
    getComputedStyle: () => ({ direction: "ltr", getPropertyValue: () => "" }), matchMedia: () => ({ matches: false }),
  } as unknown as { __LG_DYN__: { c(key: string, ...args: unknown[]): void } };
  const warn = vi.fn();
  const context = { window, document, setTimeout, clearTimeout, CustomEvent, console: { warn }, CSS: { escape: (s: string) => s },
    MutationObserver: class { observe() {} disconnect() {} } };
  const paths = ["client/registry", "l3/client/pack-containers", "story/client/pack"];
  if (loop) paths.push("r6-p08/client/pack-story");
  paths.forEach(path => runInNewContext(bundle(path), context));
  window.__LG_DYN__.c("boot", { config, current: () => 0, answers: () => ({}), sectionEl: () => section });
  return { active: () => section.querySelector("[data-lg-slide-active]")?.querySelector("[data-lg-story-text]")?.textContent, finished, warn,
    leave: () => window.__LG_DYN__.c("screenLeave", 0, config.sections[0]) };
}

it.each([false, true])("runs Stop/Loop (%s) through consecutive final slides, applying the first wait only on entry", loop => {
  const { active, finished, warn, leave } = page(loop);
  expect(warn.mock.calls).toEqual([]);
  vi.advanceTimersByTime(199);
  expect(active()).toBeUndefined();
  vi.advanceTimersByTime(1);
  expect(active()).toBe("First");
  vi.advanceTimersByTime(400);
  expect(active()).toBe("Second");
  vi.advanceTimersByTime(600);
  expect(active()).toBe(loop ? "First" : "Second");
  // On re-entry the shared deck schedules its zero-delay visibility check as a nested timer.
  // Fake timers advance that nested task to the next millisecond.
  if (loop) vi.advanceTimersByTime(1);
  vi.advanceTimersByTime(400);
  expect(active()).toBe("Second");
  vi.advanceTimersByTime(600);
  expect(active()).toBe(loop ? "First" : "Second");
  expect(finished).toHaveBeenCalledTimes(loop ? 0 : 1);
  leave();
  vi.advanceTimersByTime(5000);
  expect(finished).toHaveBeenCalledTimes(loop ? 0 : 1);
  expect(warn.mock.calls).toEqual([]);
});

it("draws the proper active progress indicators for each slide in the script-free canvas", () => {
  const source = markup(true, true).html;
  const slides = miniDocument(source).querySelectorAll("[data-lg-story-slide]");
  expect(slides).toHaveLength(2);
  for (const [index, slide] of slides.entries()) {
    expect(slide.querySelector("[data-lg-story-preview-dots]")?.children[index]?.getAttribute("aria-current")).toBe("step");
    expect(slide.querySelector("[data-lg-story-preview-bars]")?.children[index]?.getAttribute("aria-current")).toBe("step");
  }
  expect(source).toContain("0.2s infinite");
});
