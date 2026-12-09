import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor } from "../src/public/leadgen/dynamic/registry";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const reviews = [
  { stars: 4.5, text: "The class & notes helped.", name: "Sam", photo: "reviews/sam.png", country: "Canada" },
  { stars: 5, text: "I would come back.", name: "Jo" },
  { stars: 4, text: "A clear first step.", name: "Ari" },
];
const fields = ["photo_letter", "name", "stars", "text", "country"];
const part = (settings: Record<string, unknown> = {}, id = "readers") =>
  ({ type: "Reviews", question_id: id, props: { reviews, ...settings } });

function publish(...components: object[]) {
  const content = { components };
  const nodes = parseSectionComponents(JSON.stringify(content));
  const projected = projectSectionComponents(nodes);
  const html = renderSectionComponents(nodes, getFunnelDesign());
  const config = { sections: [{ section_public_id: "test_screen", components: projected }] } as LeadgenPublicConfig;
  return { errors: validateSectionContent(content).errors, html, projected, config };
}

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps the original and field-selected cards byte-identical when neither setting is stored", () => {
  // Real renderSectionComponents output with L7a-20 merged, before L7a-21.
  for (const [settings, hash] of [
    [{}, "9c22355ce1871bc0f2138ac64d81df09a4dcaf289b8cc26637ee281ee93c5fd7"],
    [{ fields }, "8f64720ae0b790066d380d8bf2c684eed1712970506e0e5ed23319562a0aa322"],
  ] as const) {
    const node = part(settings);
    const { html, errors, projected } = publish(node);
    expect(errors).toEqual([]);
    expect(projected).toEqual([{ ...node, dyn_id: "readers" }]);
    expect(createHash("sha256").update(html).digest("hex")).toBe(hash);
    expect(publish(part({ ...settings, layout: "stack", name_place: "under_text" })).html).toBe(html);
  }
});

it("validates each layout and name position and projects only the stored choices", () => {
  for (const settings of [
    { layout: "stack" }, { layout: "carousel" }, { layout: "grid" },
    { name_place: "under_text" }, { name_place: "above_photo" }, { layout: "grid", name_place: "above_photo" },
  ]) {
    const node = part(settings);
    const { errors, projected } = publish(node);
    expect(errors).toEqual([]);
    expect(projected[0]?.props).toEqual(node.props);
  }
});

it.each([
  ["layout", /stack.*carousel.*grid/i],
  ["name_place", /under the text.*above.*photo/i],
] as const)("rejects malformed %s with the available choices and omits it on read", (key, message) => {
  for (const value of [null, 1, false, [], {}, "", "unknown"]) {
    const { errors, projected, html } = publish(part({ [key]: value }));
    expect(errors).toContainEqual(expect.objectContaining({ path: "components[0].props." + key, message: expect.stringMatching(message) }));
    expect(projected[0]?.props).not.toHaveProperty(key);
    expect(html).toBe(publish(part()).html);
  }
});

it("groups the selected name with its photo or initial before the stars and review text", () => {
  for (const selection of [undefined, fields]) {
    const { html, errors } = publish(part({ ...(selection && { fields: selection }), name_place: "above_photo" }));
    expect(errors).toEqual([]);
    const cards = miniDocument(html).querySelectorAll("[data-lg-review-card]");
    expect(cards).toHaveLength(3);
    for (const [i, card] of cards.entries()) {
      const caption = card.children[0]!;
      expect(caption.tagName).toBe("FIGCAPTION");
      expect(caption.querySelector("[data-lg-review-name]")?.textContent).toBe(reviews[i]!.name);
      expect(card.querySelectorAll("[data-lg-review-name]")).toHaveLength(1);
      const avatar = caption.querySelector("[data-lg-rating-avatar]")!;
      expect(avatar).toBeTruthy();
      if (i === 0) expect(avatar.querySelector("img")?.getAttribute("src")).toBe("/media/reviews/sam.png");
      else expect(avatar.textContent).toBe(reviews[i]!.name[0]);
      expect(card.children[2]?.textContent).toBe(reviews[i]!.text);
    }
    if (selection) expect(cards[0]!.children[3]?.textContent).toBe("Canada");
  }
});

it("respects the field picker when the name or avatar is hidden", () => {
  const card = (shown: string[]) => miniDocument(publish(part({ fields: shown, name_place: "above_photo" })).html)
    .querySelector("[data-lg-review-card]")!;
  const named = card(["text", "name"]);
  expect(named.children.map(el => el.textContent)).toEqual([reviews[0]!.name, reviews[0]!.text]);
  expect(named.querySelector("[data-lg-rating-avatar]")).toBeNull();
  const anonymous = card(["photo_letter", "text"]);
  expect(anonymous.querySelector("[data-lg-review-name]")).toBeNull();
  expect(anonymous.querySelector("img")).toBeTruthy();
  expect(card(["text"]).children).toHaveLength(1);
});

it("serves a responsive two-column grid with one mobile column and no stack margins", () => {
  const { html } = publish(part({ layout: "grid" }));
  const grid = miniDocument(html).querySelector(".lg-grid-container")!;
  expect(grid.children).toHaveLength(3);
  const design = getFunnelDesign();
  const css = funnelChromeCss(design);
  const page = `<main data-funnel-design="${design.id}">${html}</main>`;
  for (const [viewport, columns] of [["mobile", 1], ["desktop", 2]] as const) {
    const painted = visiblePage(css, page, viewport).visible.find(node => node.el.classes.has("lg-grid-container"))!;
    expect(painted.style.get("display")?.value).toBe("grid");
    expect(painted.style.get("grid-template-columns")?.value).toBe(`repeat(${columns}, minmax(0, 1fr))`);
  }
  for (const card of grid.children) {
    expect(card.hasAttribute("data-lg-review-card")).toBe(true);
    expect(card.getAttribute("style")).not.toContain("margin-block-start");
  }
});

// mini-dom parses the actual served HTML. Supply the browser primitives needed
// by the registry and the deck, including horizontal geometry for scroll snap.
function visitorDocument(html: string, scripts: string[]) {
  const tags = scripts.map(src => '<script src="' + src + '" defer></script>').join("");
  const doc = miniDocument('<html><head>' + tags + '</head><body><section data-lg-section>' + html + '</section></body></html>');
  const scroll = new WeakMap<MiniNode, number>();
  function equip(el: MiniNode) {
    const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    Object.defineProperties(el, {
      dataset: { value: new Proxy({}, {
        get: (_, key: string) => el.getAttribute(attr(key)) ?? undefined,
        set: (_, key: string, value: string) => { el.setAttribute(attr(key), value); return true; },
      }) },
      id: { get: () => el.getAttribute("id"), set: value => el.setAttribute("id", value) },
      parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null },
      scrollLeft: { get: () => scroll.get(el) ?? 0 },
    });
    return Object.assign(el, {
      toggleAttribute(name: string, on: boolean) { if (on) el.setAttribute(name, ""); else el.removeAttribute(name); },
      dispatchEvent(event: CustomEvent) {
        const detail = { type: event.type, detail: event.detail };
        return !el.fire(event.type, detail).defaultPrevented;
      },
      scrollTo({ left }: { left: number }) { scroll.set(el, left); },
      getBoundingClientRect() {
        const track = el.parentNode;
        const left = track?.hasAttribute("data-lg-slide-track") ? track.children.indexOf(el) * 87 - (scroll.get(track) ?? 0) : 0;
        return { left, right: left + 85, top: 0, bottom: 20, width: 85, height: 20 };
      },
    });
  }
  doc.root.all().forEach(equip);
  doc.createElement = tag => equip(new MiniNode(tag));
  return doc;
}

const shared = { motion: { enter: "fade" } };
const slides = {
  type: "Stack", question_id: "existing", props: { dyn: { show_as: { mode: "slides" } } },
  children: ["One", "Two"].map((text, i) => ({ type: "TextBlock", question_id: "text_" + i, props: { text } })),
};

async function hydrate(...parts: object[]) {
  const { config, html, errors } = publish(...parts);
  expect(errors).toEqual([]);
  const packNames = packsFor(config).first;
  const packUrl = (name: string) => "/lg/runtime/dyn/" + LG_DYN_PACKS[name]!.file;
  const doc = visitorDocument(html, packNames.map(packUrl));
  const screen = doc.querySelector("section")!;
  vi.useFakeTimers();
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", { setTimeout, clearTimeout, getComputedStyle: () => ({ direction: "ltr", getPropertyValue: () => "" }),
    matchMedia: () => ({ matches: true }) });
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  vi.stubGlobal("dispatchEvent", vi.fn());
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  const runtime = (globalThis as unknown as { window: { __LG_DYN__: {
    c(name: string, ...args: unknown[]): void; loadPack(url: string): Promise<void>;
  } } }).window.__LG_DYN__;
  const requests: string[] = [];
  // Replace only script transport. A requested pack registers its real hooks
  // after boot, just as a browser completes a deferred network request.
  runtime.loadPack = async url => { requests.push(url); };
  const loadSlides = () => vi.importActual("../src/public/leadgen/dynamic/l3/client/pack-containers");
  for (const pack of packNames) {
    if (pack === "l3-containers") await loadSlides();
    if (pack === "reviews") await vi.importActual("../src/public/leadgen/dynamic/reviews/client/pack");
  }
  runtime.c("boot", { config, sectionEl: () => screen, current: () => 0 });
  for (const url of requests) {
    expect(url).toBe(packUrl("l3-containers"));
    await loadSlides();
  }
  vi.advanceTimersByTime(0);
  return { screen, requests, config, runtime };
}

it.each(["carousel alone", "Slides first", "Reviews first"] as const)("mounts and enters the real deck with %s", async order => {
  const withOptions = part({ layout: "carousel", dyn: shared }, "with_options");
  const parts: object[] = [part({ layout: "carousel" }), withOptions];
  if (order === "Slides first") parts.unshift(slides);
  if (order === "Reviews first") parts.push(slides);
  const { screen, requests, config, runtime } = await hydrate(...parts);
  expect(requests).toHaveLength(order === "carousel alone" ? 1 : 0);
  for (const host of screen.querySelectorAll('[data-lg-dyn="Reviews"]')) {
    const track = host.querySelector('[data-lg-slide-track="peek"]')!;
    expect(track).toBeTruthy();
    expect(host.querySelectorAll("[data-lg-slide-track]")).toHaveLength(1);
    const cards = host.querySelectorAll("[data-lg-slide]");
    expect(cards).toEqual(track.children);
    expect(cards.map(card => card.querySelector("[data-lg-review-text]")?.textContent)).toEqual(reviews.map(r => r.text));
    expect(cards.every(card => !card.getAttribute("style")?.includes("margin-block-start"))).toBe(true);
    const dots = host.querySelectorAll("[data-lg-slide-dot]");
    expect(dots).toHaveLength(3);
    const start = { type: "pointerdown", button: 0, pointerId: 1, clientX: 95, clientY: 5 };
    const end = { ...start, type: "pointerup", clientX: 5 };
    cards[0]!.fire(start.type, start);
    cards[0]!.fire(end.type, end);
    expect(cards[1]!.hasAttribute("data-lg-slide-active")).toBe(true);
    expect(dots[1]!.getAttribute("aria-current")).toBe("true");
    dots[2]!.click();
    expect(cards[2]!.hasAttribute("data-lg-slide-active")).toBe(true);
  }
  expect(config.sections[0]!.components.find(c => c.question_id === "with_options")?.dyn?.motion).toEqual(shared.motion);
  runtime.c("screenLeave", 0, config.sections[0]);
  const host = screen.querySelector('[data-lg-dyn="Reviews"]')!;
  const activeName = () => host.querySelector("[data-lg-slide-active]")?.querySelector("[data-lg-review-name]")?.textContent;
  host.querySelector("[data-lg-slide-dot]")!.click();
  expect(activeName()).toBe("Ari");
  runtime.c("screenEnter", 0, config.sections[0], screen);
  expect(activeName()).toBe("Sam");
});

it("keeps plain, stack, grid and name-only Reviews independent of slide motion", async () => {
  const { screen, requests } = await hydrate(part(), part({ layout: "stack" }, "stack"),
    part({ layout: "grid" }, "grid"), part({ name_place: "above_photo" }, "name_only"));
  expect(requests).toEqual([]);
  expect(screen.querySelectorAll("[data-lg-slide]")).toHaveLength(0);
  expect(screen.querySelectorAll("[data-lg-review-card]")).toHaveLength(12);
});
