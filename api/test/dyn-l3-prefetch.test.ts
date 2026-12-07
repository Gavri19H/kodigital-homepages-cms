import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderImageBlock } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

// The pack is typechecked with lib.dom in tsconfig.runtime. Supply the visitor
// surface here so the Worker test project can drive it with the mini DOM.
const { nextIndexes, cssUrls, prefetchHooks } = await vi.importActual<{
  nextIndexes(all: number[], current: number, count?: number): number[];
  cssUrls(styleText: string): string[];
  prefetchHooks: { screenEnter(index: number, section: object, el: MiniNode): void };
}>("../src/public/leadgen/dynamic/l3/client/prefetch");

afterEach(() => vi.unstubAllGlobals());

describe("next-screen media", () => {
  it("takes the next indexes in numeric order for each position in a shuffled list", () => {
    const ordered = [0, 2, 9, 11, 31, 42];
    const shuffles = [[...ordered].reverse(), [...ordered.slice(3), ...ordered.slice(0, 3)]];
    for (const shuffled of shuffles) {
      const original = [...shuffled];
      for (const [i, current] of ordered.entries()) {
        expect(nextIndexes(shuffled, current)).toEqual(ordered.slice(i + 1, i + 3));
        for (const count of [0, 1, 3]) {
          expect(nextIndexes(shuffled, current, count)).toEqual(ordered.slice(i + 1, i + 1 + count));
        }
      }
      expect(nextIndexes(shuffled, 10)).toEqual(ordered.slice(3, 5));
      expect(nextIndexes(shuffled, 0, -1)).toEqual([]);
      expect(shuffled).toEqual(original);
    }
  });

  it("extracts quoted and unquoted background layers and ignores URLs in other properties", () => {
    const urls = ["ridge (east);wide.webp", "lake view.png", "forest.avif?width=600"].map(name => "/media/" + name);
    const layers = [`url("${urls[0]}")`, `url( '${urls[1]}' )`, `URL( ${urls[2]} )`];
    const style = `cursor:url(/pointer.cur), auto; background-image:linear-gradient(red, blue), ${layers.join(", ")};`;
    expect(cssUrls(style + "mask-image:url(/mask.svg)")).toEqual(urls);
    expect(cssUrls("color:red; background-image:none")).toEqual([]);
  });

  it("reads commented background declarations and decodes CSS escapes before fetching", () => {
    const urls = ["lake view.webp", "ridge(1).webp"].map(name => "/media/" + name);
    const lake = urls[0]!.replace(" ", "\\ ");
    const ridge = urls[1]!.replace("(", "\\28 ").replace(")", "\\29 ");
    const style = `color:red; /* wide card */ background-image /* image */:url(${lake}), url("${ridge}");`;
    expect(cssUrls(style + 'content:"url(fake)"; /* background-image:url(fake) */')).toEqual(urls);
  });
});

function visitor(album: string, saveData?: boolean) {
  const photo = (index: number, name: string) => `/media/${album}-${index}-${name}.webp`;
  const texture = `/media/${album}-texture.webp`;
  const indexes = [0, 1, 2, 3];
  function section(index: number) {
    const block = renderImageBlock({
      type: "ImageBlock", question_id: "view", props: { source: "media", logoMediaId: "2026/12/07/ridge.webp" },
    }, defaultFunnelDesign);
    return `<section data-lg-section data-lg-index="${index}" ${index ? "hidden" : ""}
      style="background-image:url('${photo(index, "backdrop")}')">
      ${block}<img loading="lazy" src="${photo(index, "detail")}"><img src="${photo(index, "logo")}">
      <video preload="none" src="/clip-${index}.webm" poster="${photo(index, "poster")}"></video>
      <div style="background-image:url(${texture}), url('${photo(index, "poster")}')"></div>
    </section>`;
  }
  const document = miniDocument(`<html><head></head><body>${[2, 0, 3, 1].map(section).join("")}</body></html>`);
  const screens = indexes.map(index => document.querySelector(`[data-lg-index="${index}"]`)!);
  const requests: { url: string; decoding: string; priority: string }[] = [];
  class Image {
    decoding = "auto";
    fetchPriority = "auto";
    set src(url: string) {
      requests.push({ url, decoding: this.decoding, priority: this.fetchPriority });
    }
  }
  const connection = { saveData: saveData ?? false };
  const navigator = saveData === undefined ? {} : { connection };
  const browser: { __LG_DYN__?: { c(name: "boot", engine: object): void } } = {};
  vi.stubGlobal("navigator", navigator);
  vi.stubGlobal("Image", Image);
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", Object.assign(browser, { navigator, Image, document }));
  return {
    screens, requests, browser, document, connection,
    enter: async (index: number) => prefetchHooks.screenEnter(index, {}, screens[index]!),
    markup: () => screens.map(screen => screen.innerHTML),
    expectedUrls: (...selected: number[]) => [texture, ...selected.flatMap(i => [photo(i, "poster"), photo(i, "backdrop")])].sort(),
  };
}

describe("prefetch on screen entry", () => {
  it("warms only the next two sections and reuses images as the visitor advances and goes back", async () => {
    const { screens, requests, markup, expectedUrls, enter } = visitor("walk");
    const original = markup();
    for (const screen of screens) {
      expect(screen.querySelectorAll('img[loading="lazy"]')).toHaveLength(2);
      expect(screen.querySelector("img[srcset][sizes]")).toBeTruthy();
    }

    await enter(0);
    // Exact markup checks cover both lazy images, responsive candidates, sizes,
    // the logo with no loading attribute, and the video's preload and source.
    const eager = (html: string) => html.replaceAll('loading="lazy"', 'loading="eager"');
    expect(markup()).toEqual(original.map((html, i) => i === 1 || i === 2 ? eager(html) : html));
    expect(screens.map(screen => screen.hidden)).toEqual([false, true, true, true]);
    expect(requests.map(request => request.url).sort()).toEqual(expectedUrls(1, 2));

    await enter(1);
    await enter(0);
    expect(markup()).toEqual(original.map((html, i) => i === 0 ? html : eager(html)));
    expect(requests.map(request => request.url).sort()).toEqual(expectedUrls(1, 2, 3));
    for (const request of requests) expect(request).toMatchObject({ decoding: "async", priority: "low" });
  });

  it.each(["before boot", "after boot"])("prefetches the media hook's poster when packs register %s", async timing => {
    vi.resetModules();
    const { screens, browser, document, requests, expectedUrls } = visitor("posters");
    const index = 2;
    const host = screens[index]!.querySelector('[data-question-id="view"]')!;
    const poster = host.querySelector("img")!.getAttribute("src")!;
    const clip = toPublicComponent({
      type: "ImageBlock", question_id: "view", props: {
        source: "media", logoMediaId: "2026/12/07/ridge.webp", dyn: { media: { kind: "video", video: "2026/12/07/walk.webm" } },
      },
    });
    expect(host.querySelector("video")).toBeNull();
    // The mini DOM needs these browser APIs for the real registry and media hook.
    Object.assign(host, { dataset: {} });
    vi.stubGlobal("CSS", { escape: String });
    const createElement = document.createElement;
    document.createElement = tag => Object.assign(createElement(tag), { pause() {} });

    await vi.importActual("../src/public/leadgen/dynamic/client/registry");
    const boot = () => browser.__LG_DYN__!.c("boot", {
      config: { sections: screens.map((_, i) => ({ components: i === index ? [clip] : [] })) },
      sectionEl: (i: number) => screens[i],
    });
    if (timing === "before boot") {
      // The shell emits the always-pack first when only a later screen uses media.
      await vi.importActual("../src/public/leadgen/dynamic/l3/client/pack-prefetch");
      await vi.importActual("../src/public/leadgen/dynamic/l3/client/pack");
      boot();
    } else {
      boot();
      await vi.importActual("../src/public/leadgen/dynamic/l3/client/pack");
      expect(requests).toEqual([]);
      await vi.importActual("../src/public/leadgen/dynamic/l3/client/pack-prefetch");
    }
    await Promise.resolve();
    expect(host.querySelector('video[data-lg-media="video"]')!.getAttribute("poster")).toBe(poster);
    expect(requests.map(request => request.url).sort()).toEqual([...expectedUrls(1, 2), poster].sort());
  });

  it("skips all media while Save-Data is enabled", async () => {
    const { enter, requests, markup, connection, expectedUrls } = visitor("save", true);
    const before = markup();
    await enter(0);
    await enter(1);
    expect(markup()).toEqual(before);
    expect(requests).toEqual([]);
    connection.saveData = false;
    await enter(1);
    expect(requests.map(request => request.url).sort()).toEqual(expectedUrls(2, 3));
  });

  it("keeps screen entry working when image prefetch is unavailable", async () => {
    const { enter } = visitor("unavailable");
    const fail = vi.fn(() => { throw new Error("Image unavailable"); });
    vi.stubGlobal("Image", class { constructor() { fail(); } });
    await expect(enter(0)).resolves.toBeUndefined();
    expect(fail).toHaveBeenCalled();
  });
});

it("selects only L3 prefetch for a dynamic quote without L3 options and no packs for a plain quote", () => {
  ensureDynamicRegistered();
  const fixture = new URL("./fixtures/leadgen-legacy-pin/legacy-variant-preview.json", import.meta.url);
  const { config }: { config: LeadgenPublicConfig } = JSON.parse(readFileSync(fixture, "utf8"));
  expect(packsFor(config)).toEqual({ first: [], later: [] });
  const sections = config.sections.map((section, i) => i === 1 ? { ...section, display_mode: "popup" as const } : section);
  const { first, later } = packsFor({ ...config, sections });
  const l3Pack = (name: string) => name === "l3" || name.startsWith("l3-");
  expect(first.filter(l3Pack)).toEqual(["l3-prefetch"]);
  expect(later.filter(l3Pack)).toEqual([]);
});
