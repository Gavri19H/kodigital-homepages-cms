// Round 3 N-5 (per-slide display time, "Leave upward" and "Fade" slide change)
// and N-6 (Slides "Continuous scroll"). Studio, save gate and the visitor deck
// are driven on the real inspector markup and the real container config.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { EVENT_SLIDES_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { computedStyle, parseDom, rulesFor } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;

function container(show_as?: Fields, count = 3) {
  return {
    type: "Stack" as const, question_id: "story",
    children: Array.from({ length: count }, (_, i) => ({
      type: "TextBlock" as const, question_id: `line_${i + 1}`, props: { text: `Line ${i + 1}` },
    })),
    props: { dyn: { ...(show_as && { show_as: structuredClone(show_as) }) } as Fields },
  };
}
type Container = ReturnType<typeof container>;
type Handlers = { populate(node: Container, root: MiniNode): void; collect(node: Container, root: MiniNode): void };

function errorsFor(show_as: Fields) {
  return validateSectionContent({ components: [container(show_as)] }).errors;
}

function studio() {
  const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "show_as")!;
  expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
  expect(/^[\x00-\x7f]*$/.test(group.script + group.html())).toBe(true);
  const document = miniDocument(`<section>${group.html()}</section>`);
  const root = document.querySelector("section")!;
  let handlers: Handlers | undefined;
  runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group(_key: string, h: Handlers) { handlers = h; } } } });
  function labelOf(field: MiniNode): string {
    const wrap = field.closest("label");
    const label = wrap ?? root.querySelectorAll("label").find(el => field.id && el.getAttribute("for") === field.id);
    return label ? label.childNodes.filter(n => n.nodeType === 3).map(n => n.textContent).join("").trim() : "";
  }
  function field(name: string): MiniNode {
    const hit = root.querySelectorAll("input,select").find(el => !el.closest("[hidden]") && labelOf(el) === name);
    if (!hit) throw new Error(`Missing visible control "${name}"`);
    return hit;
  }
  const visible = (name: string) => root.querySelectorAll("input,select").some(el => !el.closest("[hidden]") && labelOf(el) === name);
  function save(node: Container) {
    handlers!.collect(node, root);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  }
  function mode(name: string, node: Container) {
    const radio = field(name);
    for (const other of root.querySelectorAll('input[type="radio"]')) other.checked = other === radio;
    save(node);
  }
  return { root, field, visible, save, mode, populate: (node: Container) => handlers!.populate(node, root) };
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(__resetDynamicRegistryForTests);

describe("N-5 per-slide time and slide change: save gate", () => {
  it("publishes picked slide times, Leave upward and its picked time", () => {
    const show_as = { mode: "slides", times: [1.6, 0, 1.8], transition: "up", transition_s: 0.7 };
    expect(errorsFor(show_as)).toEqual([]);
    expect(toPublicComponent(container(show_as)).dyn?.show_as).toStrictEqual(show_as);
    expect(toPublicComponent(container({ mode: "slides", transition: "fade", transition_s: 0.3 })).dyn?.show_as)
      .toStrictEqual({ mode: "slides", transition: "fade", transition_s: 0.3 });
  });

  it("rejects a time that is not on the picked list and a change time without a slide change", () => {
    expect(errorsFor({ mode: "slides", times: [1.7] })).toContainEqual(expect.objectContaining({ path: expect.stringMatching(/show_as\.times$/) }));
    expect(errorsFor({ mode: "slides", transition_s: 0.3 }))
      .toContainEqual(expect.objectContaining({ path: expect.stringMatching(/show_as\.transition_s$/) }));
    expect(errorsFor({ mode: "slides", transition: "spin" }))
      .toContainEqual(expect.objectContaining({ path: expect.stringMatching(/show_as\.transition$/) }));
    expect(errorsFor({ mode: "collapsible", times: [1] }))
      .toContainEqual(expect.objectContaining({ path: expect.stringMatching(/show_as\.times$/) }));
  });
});

describe("N-5 per-slide time and slide change: Studio", () => {
  it("offers one picked time per slide and the slide change, and saves only what was picked", () => {
    const node = container();
    const ui = studio();
    ui.populate(node);
    ui.mode("Slides", node);
    expect(node.props.dyn.show_as).toEqual({ mode: "slides" });
    const first = ui.field("Slide 1 time (seconds)");
    expect(first.tagName).toBe("SELECT");
    expect(first.querySelectorAll("option").map(o => o.textContent)).toContain("Auto-play time");
    expect(ui.visible("Slide 3 time (seconds)")).toBe(true);
    expect(ui.visible("Slide 4 time (seconds)")).toBe(false);
    first.value = "1.6";
    ui.field("Slide 3 time (seconds)").value = "1.8";
    const change = ui.field("Slide change");
    expect(change.querySelectorAll("option").map(o => o.textContent)).toEqual(["Theme motion", "Fade", "Leave upward"]);
    change.value = "up";
    ui.save(node);
    ui.field("Slide change time (seconds)").value = "0.7";
    ui.save(node);
    expect(toPublicComponent(node).dyn?.show_as).toStrictEqual({ mode: "slides", times: [1.6, 0, 1.8], transition: "up", transition_s: 0.7 });

    ui.populate(node);
    expect(ui.field("Slide 1 time (seconds)").value).toBe("1.6");
    expect(ui.field("Slide 2 time (seconds)").value).toBe("0");
    expect(ui.field("Slide change").value).toBe("up");
    expect(ui.field("Slide change time (seconds)").value).toBe("0.7");
    ui.field("Slide change").value = "";
    for (const i of [1, 3]) ui.field(`Slide ${i} time (seconds)`).value = "0";
    ui.save(node);
    expect(node.props.dyn.show_as).toEqual({ mode: "slides" });
    expect(ui.visible("Slide change time (seconds)")).toBe(false);
  });
});

describe("N-6 continuous scroll: save gate and Studio", () => {
  it("publishes the picked round time and rejects one-at-a-time settings next to it", () => {
    expect(errorsFor({ mode: "slides", scroll_s: 36 })).toEqual([]);
    expect(toPublicComponent(container({ mode: "slides", scroll_s: 36 })).dyn?.show_as).toStrictEqual({ mode: "slides", scroll_s: 36 });
    expect(errorsFor({ mode: "slides", scroll_s: 37 })).toContainEqual(expect.objectContaining({ path: expect.stringMatching(/scroll_s$/) }));
    expect(errorsFor({ mode: "slides", scroll_s: 36, nav: "tabs" })).toContainEqual(expect.objectContaining({ path: expect.stringMatching(/show_as\.nav$/) }));
  });

  it("switches Slides to Continuous scroll and back", () => {
    const node = container({ mode: "slides", nav: "arrows", autoplay_s: 3 });
    const ui = studio();
    ui.populate(node);
    const move = ui.field("Slides move");
    expect(move.querySelectorAll("option").map(o => o.textContent)).toEqual(["One at a time", "Continuous scroll"]);
    expect(ui.visible("Time for one full round (seconds)")).toBe(false);
    move.value = "scroll";
    ui.save(node);
    expect(ui.visible("Move between slides with")).toBe(false);
    ui.field("Time for one full round (seconds)").value = "36";
    ui.save(node);
    expect(node.props.dyn.show_as).toEqual({ mode: "slides", scroll_s: 36 });
    ui.populate(node);
    expect(ui.field("Slides move").value).toBe("scroll");
    expect(ui.field("Time for one full round (seconds)").value).toBe("36");
    ui.field("Slides move").value = "step";
    ui.save(node);
    expect(node.props.dyn.show_as).toEqual({ mode: "slides" });
  });
});

// --- visitor ------------------------------------------------------------------------

async function visitor(show_as: Fields) {
  const node = container(show_as);
  const document = miniDocument(`<html><head></head><body><section data-lg-section><div data-question-id="story">` +
    `${node.children.map(child => `<p id="${child.question_id}" data-component-type="TextBlock">${child.props.text}</p>`).join("")}` +
    `</div><button data-lg-continue><span class="lg-btn-label">Next</span></button></section></body></html>`);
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
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("__LG_DYN__", { emit: vi.fn() });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("getComputedStyle", () => ({ direction: "ltr", getPropertyValue: () => "" }));
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  const { slidesHooks } = await vi.importActual<{ slidesHooks: {
    decorateComponent(component: object, el: MiniNode): void;
    screenEnter(index: number, section: object, el: MiniNode): void;
  } }>("../src/public/leadgen/dynamic/l3/client/slides");
  const component = toPublicComponent(node);
  slidesHooks.decorateComponent(component, deck);
  const active = () => deck.querySelectorAll("[data-lg-slide]").findIndex(slide => slide.hasAttribute("data-lg-slide-active"));
  return { document, deck, finished, active, enter: () => slidesHooks.screenEnter(4, {}, section) };
}

describe("N-5 visitor deck", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows each slide for its own picked time and finishes after the last one (live 36: 1.6 s, 1.6 s, 1.8 s)", async () => {
    const story = await visitor({ mode: "slides", times: [1.6, 1.6, 1.8] });
    story.enter();
    vi.advanceTimersByTime(0);
    expect(story.active()).toBe(0);
    vi.advanceTimersByTime(1599);
    expect(story.active()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(story.active()).toBe(1);
    vi.advanceTimersByTime(1600);
    expect(story.active()).toBe(2);
    vi.advanceTimersByTime(1799);
    expect(story.finished).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(story.finished.mock.calls[0]?.[0]).toMatchObject({ type: EVENT_SLIDES_FINISHED });
  });

  it("falls back to the Auto-play time for a slide left on Auto-play time", async () => {
    const story = await visitor({ mode: "slides", autoplay_s: 3, times: [0, 1] });
    story.enter();
    vi.advanceTimersByTime(2999);
    expect(story.active()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(story.active()).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(story.active()).toBe(2);
  });

  it("paints Leave upward: the shown slide in place, the one before above, the next ones below", async () => {
    const story = await visitor({ mode: "slides", transition: "up", transition_s: 0.7 });
    story.enter();
    vi.advanceTimersByTime(0);
    story.deck.querySelectorAll("[data-lg-slide-dot]")[1]!.click();
    const track = story.deck.querySelector("[data-lg-slide-track]")!;
    expect(track.getAttribute("data-lg-slide-change")).toBe("up");
    expect(track.getAttribute("style")).toBe("--lg-slide-change-ms:700ms");
    const css = story.document.getElementById("lg-l3-slides")!.textContent;
    const els = parseDom(story.deck.innerHTML);
    const rules = rulesFor(css, "mobile");
    const slides = els.filter(el => el.attrs.has("data-lg-slide"));
    const transform = slides.map(slide => computedStyle(rules, slide, els).get("transform")?.value);
    expect(transform).toEqual(["translateY(-2rem) scale(.95)", "none", "translateY(2rem) scale(.95)"]);
    const animation = computedStyle(rules, slides[1]!, els).get("animation")?.value;
    expect(animation).toBeUndefined();
  });

  it("paints Fade: the shown slide fades in after the one before has faded out", async () => {
    const story = await visitor({ mode: "slides", transition: "fade", transition_s: 0.3 });
    story.enter();
    const css = story.document.getElementById("lg-l3-slides")!.textContent;
    const els = parseDom(story.deck.innerHTML);
    const rules = rulesFor(css, "mobile");
    const [shown, waiting] = els.filter(el => el.attrs.has("data-lg-slide"));
    expect(computedStyle(rules, shown!, els).get("transition-delay")?.value).toBe("var(--lg-slide-d),0s,0s");
    expect(computedStyle(rules, waiting!, els).get("transition")?.value).toContain("visibility 0s var(--lg-slide-d)");
    expect(computedStyle(rules, waiting!, els).get("opacity")?.value).toBe("0");
  });

  it("keeps the theme's slide motion when no slide change is picked", async () => {
    const story = await visitor({ mode: "slides" });
    story.enter();
    const track = story.deck.querySelector("[data-lg-slide-track]")!;
    expect(track.hasAttribute("data-lg-slide-change")).toBe(false);
    expect(track.hasAttribute("style")).toBe(false);
    const css = story.document.getElementById("lg-l3-slides")!.textContent;
    const els = parseDom(story.deck.innerHTML);
    const shown = els.find(el => el.attrs.has("data-lg-slide-active"))!;
    expect(computedStyle(rulesFor(css, "mobile"), shown, els).get("animation")?.value)
      .toBe("lg-dyn-enter var(--lg-dyn-motion-ms) var(--lg-dyn-motion-ease) both");
  });
});

describe("N-6 visitor continuous scroll", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  it("runs the items and an inert, unnamed copy in one looping track for the picked round time", async () => {
    const reviews = await visitor({ mode: "slides", scroll_s: 36 });
    expect(reviews.deck.getAttribute("data-lg-show-as")).toBe("marquee");
    const track = reviews.deck.querySelector("[data-lg-marquee]")!;
    expect(track.style.animationDuration).toBe("36s");
    expect(track.children.map(item => item.textContent)).toEqual(["Line 1", "Line 2", "Line 3", "Line 1", "Line 2", "Line 3"]);
    expect(track.children.map(item => item.getAttribute("aria-hidden"))).toEqual([null, null, null, "true", "true", "true"]);
    expect(track.children.slice(3).every(copy => copy.hasAttribute("inert") && copy.getAttribute("id") === null)).toBe(true);
    expect(track.children.slice(0, 3).map(item => item.getAttribute("id"))).toEqual(["line_1", "line_2", "line_3"]);
    expect(reviews.deck.querySelector("[data-lg-slide]")).toBeNull();
    const css = reviews.document.getElementById("lg-l3-marquee")!.textContent;
    expect(css).toContain("@keyframes lg-l3-marquee{to{transform:translateX(-50%)}}");
    expect(css).toContain("@media (prefers-reduced-motion:reduce){[data-lg-marquee]{animation:none}");
    expect(reviews.document.getElementById("lg-l3-slides")).toBeNull();
  });
});
