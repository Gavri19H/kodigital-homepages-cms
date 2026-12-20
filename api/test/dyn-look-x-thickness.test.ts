import { afterEach, describe, expect, it, vi } from "vitest";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { withDynProgressPreview } from "../src/public/leadgen/dynamic/l6/progress-preview";
import { lookCss, LOOK_SCOPE } from "../src/public/leadgen/look/css";
import { rowsFor } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { miniDocument, parseHtml } from "./helpers/mini-dom";

ensureDynamicRegistered();
afterEach(() => vi.unstubAllGlobals());

const effectiveTokens = resolveTokens(getFunnelDesign());
const { design } = effectiveTokens;
const chrome = funnelChromeCss(design, LOOK_SCOPE, { frameRegions: true });
const screens = ["a", "b"];
const progress = { sections: {
  segments: [{ label: "First", screens: ["a"] }, { label: "Second", screens: ["b"] }],
  hide_on: [], hide_unmapped: false,
} };
const rows = rowsFor("theme-progress");

it("maps the frame thickness preset and leaves Medium without a height override", () => {
  expect(rows.find(row => row.control === "theme-progress/look/thickness")).toMatchObject({
    binding: { owner: "frame", path: "progress.thickness" },
    kind: "look", look_kind: "preset", role: "progress_track", look: ["size.height"], owner: "S5",
    options: { s: { "size.height": "4px" }, m: {}, l: { "size.height": "12px" } },
  });
});

describe.each([
  { thickness: "s", height: "4px" },
  { thickness: "m", height: undefined },
  { thickness: "l", height: "12px" },
  { thickness: undefined, height: undefined },
] as const)("frame thickness $thickness", ({ thickness, height }) => {
  it.each(["bar", "dyn_sections", "dyn_counter"])("matches the client and preview for %s", async style => {
    const frame = effectiveFrame("centered", { progress: { style, ...(thickness && { thickness }) } }).frame;
    const page = renderQuoteFrame({
      frame, effectiveTokens, sectionCount: screens.length, sectionsHtml: "", bannersMountHtml: "",
      root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
    });
    const doc = miniDocument(page);
    vi.stubGlobal("window", Object.assign(new EventTarget(), { __LG_DYN__: {} }));
    vi.stubGlobal("document", doc);
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
    // Exercise the client source without loading a generated pack.
    const { progressHooks } = await vi.importActual<{ progressHooks(): { boot(engine: object): void } }>(
      "../src/public/leadgen/dynamic/l6/client/progress");
    const config = { sections: screens.map(section_public_id => ({ section_public_id })), dyn: { quote: { progress } } };
    progressHooks().boot({ config, current: () => 0 });
    const preview = parseHtml(withDynProgressPreview(page, progress, screens, "a"));

    const token = `lg-frame-progress--th-${thickness ?? "m"}`;
    const classic = style === "bar";
    const selector = classic ? ".lg-progress-track" : "[data-lg-progress-track]";
    for (const root of [doc.root, preview]) {
      const region = root.querySelector('[data-frame-region="progress"]')!;
      expect(region.classList.contains(token)).toBe(true);
      const tracks = region.querySelectorAll(selector);
      expect(tracks).toHaveLength(style === "dyn_sections" ? 2 : 1);
      for (const track of tracks) expect(track.hasAttribute("height")).toBe(false);
    }
    if (classic) {
      expect(chrome).toContain(`.${token} .lg-progress-track{height:${height ?? design.progress.height}}`);
      for (const root of [doc.root, preview]) {
        const track = root.querySelector(selector)!;
        expect(track.getAttribute("style")).toBeNull();
        expect(track.style.height).toBeUndefined();
      }
      return;
    }
    const client = doc.querySelectorAll(selector).map(track => {
      expect(track.style.height).toBe(height ?? (style === "dyn_sections" ? "5px" : "6px"));
      return Object.entries(track.style).map(([key, value]) =>
        key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()) + ":" + value).join(";");
    });
    expect(preview.querySelectorAll(selector).map(track => track.getAttribute("style"))).toEqual(client);
  });

  it("projects only explicit Thin and Thick heights onto both selectors and the classic marker", () => {
    const frame = { progress: { thickness } };
    const track = effectiveLook("progress_track", { rows, old: { funnel: { frame } } });
    expect(track).toStrictEqual(height ? { "size.height": height } : {});
    const css = lookCss(LOOK_SCOPE, { progress_track: track }, design.breakpoints);
    if (!height) return expect(css).toBe("");
    expect(css).toContain(`.lg-progress-track{height:${height}!important}`);
    expect(css).toContain(`[data-lg-progress-track]{height:${height}!important}`);
    expect(css).toContain(`.lg-frame-progress--icon_on_track{--lg-progress-marker:calc(${height} + var(--lg-progress-overhang) * 2)!important}`);
  });
});
