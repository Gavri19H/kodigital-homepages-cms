import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const reviews = [
  { name: "Ada", stars: 4.5, text: "A clear introduction." },
  { name: "Bea", stars: 3, text: "I liked the examples." },
  { name: "Cy", stars: 5, text: "Easy to follow." },
  { name: "Dee", stars: 4, text: "The notes helped." },
];
const asListed = reviews.map(row => row.name);
const part = (settings: Record<string, unknown> = {}) =>
  ({ type: "Reviews", question_id: "readers", props: { reviews, ...settings } });
const slides = {
  type: "Stack", question_id: "slides", props: { dyn: { show_as: { mode: "slides" } } },
  children: ["One", "Two"].map((text, i) => ({ type: "TextBlock", question_id: "slide_" + i, props: { text } })),
};

function publish(...parts: object[]) {
  const content = { components: parts };
  const nodes = parseSectionComponents(JSON.stringify(content));
  const components = projectSectionComponents(nodes);
  const config = { sections: [{ section_public_id: "screen", components }] } as LeadgenPublicConfig;
  return {
    errors: validateSectionContent(content).errors, config,
    reviewPart: components.find(component => component.question_id === "readers")!,
    html: renderSectionComponents(nodes, getFunnelDesign()),
  };
}

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("validates and projects exactly the stored choices, including explicit defaults", () => {
  for (const settings of [{}, { order: "as_listed" }, { order: "shuffled" }, { stars_shown: true },
    { stars_shown: false }, { order: "shuffled", stars_shown: false }]) {
    const { errors, reviewPart } = publish(part(settings));
    expect(errors).toEqual([]);
    expect(reviewPart.props).toEqual({ reviews, ...settings });
  }
});

it.each([
  ["order", /as listed.*shuffled for each visitor/i, [null, false, 1, [], {}, "random", "Shuffled"]],
  ["stars_shown", /shown.*hidden/i, [null, 0, 1, [], {}, "true", "false"]],
] as const)("rejects an invalid %s with its choices and drops only that setting on read", (key, message, values) => {
  const other = key === "order" ? { stars_shown: false } : { order: "shuffled" };
  for (const value of values) {
    const { errors, reviewPart } = publish(part({ ...other, [key]: value }));
    expect(errors).toEqual([expect.objectContaining({
      path: "components[0].props." + key, message: expect.stringMatching(message),
    })]);
    expect(reviewPart.props).toEqual({ reviews, ...other });
  }
});

it("shows a rating row and its accessible count only when both Stars and Fields allow it", () => {
  for (const fields of [undefined, ["stars", "name"], ["name"], ["stars"]]) {
    for (const starsShown of [undefined, true, false]) {
      const settings = { ...(fields && { fields }), ...(starsShown !== undefined && { stars_shown: starsShown }) };
      const { html } = publish(part(settings));
      const cards = miniDocument(html).querySelectorAll("[data-lg-review-card]");
      expect(cards).toHaveLength(reviews.length);
      const shown = starsShown !== false && (!fields || fields.includes("stars"));
      for (const [i, card] of cards.entries()) {
        expect(card.querySelectorAll("[data-lg-rating-stars]")).toHaveLength(shown ? 1 : 0);
        const labels = [card, ...card.querySelectorAll("[aria-label]")].map(el => el.getAttribute("aria-label"));
        expect(labels.filter(label => label && /star/i.test(label))).toEqual(shown ? [reviews[i]!.stars + " out of 5 stars"] : []);
        if (!shown && fields?.length === 1 && fields[0] === "stars") expect(card.textContent).toBe(reviews[i]!.text);
      }
    }
  }
});

function names(host: MiniNode) {
  return host.querySelectorAll("[data-lg-review-name]").map(node => node.textContent);
}

// Supply the DOM primitives used by the real registry and Slides deck.
function visitor(page: ReturnType<typeof publish>) {
  const packNames = packsFor(page.config).first;
  const url = (name: string) => "/lg/runtime/dyn/" + LG_DYN_PACKS[name]!.file;
  const scripts = packNames.map(name => '<script src="' + url(name) + '"></script>').join("");
  const doc = miniDocument("<html><head>" + scripts + "</head><body><section>" + page.html + "</section></body></html>");
  const scroll = new WeakMap<MiniNode, number>();
  function equip(el: MiniNode) {
    const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    Object.defineProperties(el, {
      dataset: { value: new Proxy({}, {
        get: (_, key) => typeof key === "string" ? el.getAttribute(attr(key)) ?? undefined : undefined,
        set: (_, key: string, value: string) => { el.setAttribute(attr(key), value); return true; },
      }) },
      id: { get: () => el.getAttribute("id"), set: value => el.setAttribute("id", value) },
      parentElement: { get: () => el.parentNode },
      scrollLeft: { get: () => scroll.get(el) ?? 0 },
    });
    el.style.marginBlockStart = /;margin-block-start:([^;]+)/.exec(el.getAttribute("style") ?? "")?.[1] ?? "";
    return Object.assign(el, {
      toggleAttribute(name: string, on: boolean) { if (on) el.setAttribute(name, ""); else el.removeAttribute(name); },
      scrollTo({ left }: { left: number }) { scroll.set(el, left); },
      getBoundingClientRect() {
        const track = el.parentNode;
        const left = track?.hasAttribute("data-lg-slide-track") ? track.children.indexOf(el) * 100 - (scroll.get(track) ?? 0) : 0;
        return { left, right: left + 100, top: 0, bottom: 20, width: 100, height: 20 };
      },
    });
  }
  doc.root.all().forEach(equip);
  doc.createElement = tag => equip(new MiniNode(tag));
  const host = doc.querySelector('[data-lg-dyn="Reviews"]')!;
  const screen = doc.querySelector("section")!;

  async function mount(seed = 42) {
    vi.useFakeTimers();
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", { setTimeout, clearTimeout, matchMedia: () => ({ matches: true }),
      getComputedStyle: () => ({ direction: "ltr", opacity: "1", getPropertyValue: () => "" }) });
    vi.stubGlobal("CSS", { escape: (id: string) => id });
    vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("dispatchEvent", vi.fn());
    vi.resetModules();
    await vi.importActual("../src/public/leadgen/dynamic/client/registry");
    const runtime = (globalThis as unknown as { window: { __LG_DYN__: {
      c(name: string, ...args: unknown[]): void; loadPack(path: string): Promise<void>;
    } } }).window.__LG_DYN__;
    const load = vi.spyOn(runtime, "loadPack").mockResolvedValue(undefined);
    const loadSlides = () => vi.importActual("../src/public/leadgen/dynamic/l3/client/pack-containers");
    const random = vi.spyOn(Math, "random").mockImplementation(() => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    });
    for (const name of packNames) {
      if (name === "reviews") await vi.importActual("../src/public/leadgen/dynamic/reviews/client/pack");
      if (name === "l3-containers") await loadSlides();
    }
    runtime.c("boot", { config: page.config, sectionEl: () => screen, current: () => 0 });
    for (const [path] of load.mock.calls) {
      expect(path).toBe(url("l3-containers"));
      await loadSlides();
    }
    return { runtime, random };
  }
  return { host, screen, mount };
}

it("keeps authored order, markup and stars without a choice or with both drawn defaults", async () => {
  const baseline = publish(part()).html;
  for (const settings of [{}, { order: "as_listed", stars_shown: true }]) {
    const page = publish(part(settings));
    expect(page.html).toBe(baseline);
    const { host, mount } = visitor(page);
    const served = host.innerHTML;
    const { random } = await mount();
    expect(random).not.toHaveBeenCalled();
    expect(host.innerHTML).toBe(served);
    expect(names(host)).toEqual(asListed);
  }
});

it("draws a fresh order for each load of the same served page", async () => {
  const page = publish(part({ order: "shuffled" }));
  for (const [seed, lastName] of [[42, "Ada"], [90000, "Cy"]] as const) {
    const { host, mount } = visitor(page);
    expect(names(host)).toEqual(asListed);
    const { random } = await mount(seed);
    expect(names(host).at(-1)).toBe(lastName);
    expect([...names(host)].sort()).toEqual(asListed);
    random.mockRestore();
  }
});

it.each(["stack", "grid"])("shuffles the existing %s cards once and preserves hidden and removed reviews", async layout => {
  const page = publish(part({ layout, order: "shuffled" }));
  const { host, mount } = visitor(page);
  expect(names(host)).toEqual(asListed);
  const [ada, bea, cy, dee] = host.querySelectorAll("[data-lg-review-card]");
  bea!.hidden = true;
  dee!.parentNode!.removeChild(dee!);
  const { runtime, random } = await mount();
  runtime.c("renderComponent", page.reviewPart, host);
  const cards = host.querySelectorAll("[data-lg-review-card]");
  expect(names(host)).toEqual(["Cy", "Bea", "Ada"]);
  expect(cards.every((card, i) => card === [cy, bea, ada][i])).toBe(true);
  expect(bea!.hidden).toBe(true);
  expect(dee!.parentNode).toBeNull();
  expect(random).toHaveBeenCalledTimes(2);
  expect(page.reviewPart.props.reviews).toEqual(reviews);
  if (layout === "stack") expect(cards.map(card => card.style.marginBlockStart)).toEqual(["", "var(--lg-space-sm)", "var(--lg-space-sm)"]);
});

it("keeps a card inside its hidden ancestor while shuffling its siblings", async () => {
  const { host, mount } = visitor(publish(part({ layout: "grid", order: "shuffled" })));
  const grid = host.querySelector(".lg-grid-container")!;
  const card = grid.children[3]!;
  const wrapper = new MiniNode("div");
  wrapper.hidden = true;
  grid.appendChild(wrapper);
  wrapper.appendChild(card);
  await mount();
  expect(card.closest("[hidden]") === wrapper).toBe(true);
  const siblings = grid.children.filter(child => child.hasAttribute("data-lg-review-card"));
  expect(siblings.map(child => names(child)[0])).toEqual(["Cy", "Bea", "Ada"]);
});

it.each(["carousel alone", "Slides first", "Reviews first"])("builds the real deck from the shuffled cards with %s", async sequence => {
  const carousel = part({ layout: "carousel", order: "shuffled" });
  const parts = sequence === "Slides first" ? [slides, carousel] : sequence === "Reviews first" ? [carousel, slides] : [carousel];
  const page = publish(...parts);
  const { host, screen, mount } = visitor(page);
  expect(names(host)).toEqual(asListed);
  const { runtime, random } = await mount();
  const track = host.querySelector('[data-lg-slide-track="peek"]')!;
  expect(names(track)).toEqual(["Dee", "Cy", "Bea", "Ada"]);
  const active = () => names(host.querySelector("[data-lg-slide-active]")!);
  expect(active()).toEqual(["Dee"]);
  host.querySelectorAll("[data-lg-slide-dot]")[1]!.click();
  expect(active()).toEqual(["Cy"]);
  runtime.c("screenLeave", 0, page.config.sections[0]);
  runtime.c("screenEnter", 0, page.config.sections[0], screen);
  runtime.c("renderComponent", page.reviewPart, host);
  expect(active()).toEqual(["Dee"]);
  expect(random).toHaveBeenCalledTimes(3);
  expect(page.reviewPart.props.reviews).toEqual(reviews);
});
