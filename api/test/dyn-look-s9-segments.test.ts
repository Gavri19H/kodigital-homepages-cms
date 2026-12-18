// S9 F10 "segments" look: Bars (look "segments": N segments, M filled, gap, corners), Scale (track "blocks"
// with a block count, gap, corners) and the progress row (sections.look "segments", gap, corners, one centred
// label). Absent = today's continuous drawing, byte-identical.
// Interfaces: l6 visual-model (Bars.look/segments, Scale.blocks), l6 progress-area (sections.look/gap_px/
// corner_px/label), CR-S9-9 (four places helper). Drawn markers: bar segment [data-lg-dyn-bar-seg] (+
// [data-lg-dyn-filled] when filled), scale block [data-lg-dyn-scale-block] (today's name).
import { existsSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { chromium } from "playwright";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, projectVisualProps, validateVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { maskCode } from "../scripts/dyn-look/corpus-hashes";
import { drawAtBase, drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";
import { miniDocument, MiniNode, parseHtml } from "./helpers/mini-dom";

const hasBrowser = existsSync(chromium.executablePath());
const PLACES = ["page", "canvas", "play", "preview"] as const;
const WIDTHS = [390, 1280] as const;
type Fixture = ReturnType<typeof lookFixture>;
type Draw = typeof drawFourPlaces;
type Hooks = {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
};

// I1 normalisation on today's side; drawAtBase already returns it normalised.
// ponytail: strips the progress-row markers S2 added after BASE under ruling X34 (data only, no visual change);
// CR-S9-12 asks S2's helper to own this "approved since BASE" list for every session.
const X34 = (s: string) => s.replace(/ data-lg-(?:progress-(?:label|track|fill)|step-on)(?:="")?(?=[\s>])/g, "");
const normal = (html: string) => X34(maskCode(html).text);
async function byteDrift(fixture: Fixture, draw: Draw = drawFourPlaces): Promise<string[]> {
  const drift: string[] = [];
  for (const width of WIDTHS) {
    const now = await draw(fixture, width);
    for (const place of PLACES) {
      if (normal(now[place]) !== X34(await drawAtBase(fixture, place, width))) drift.push(`${place}@${width}`);
    }
  }
  return drift;
}

// 62 / 37 / 5 of 100 in 10 segments: round → 6, 4, 1 (floor would give 6, 3, 0; ceil 7, 4, 1).
const items = [62, 37, 5].map((value, i) => ({ label: ["One", "Two", "Three"][i]!, value: { num: value } }));
const SEGMENTS = { count: 10, gap_px: 3, corner_px: 2 };
const FILLED = [6, 4, 1];
const zones = [
  { upto: 40, label: "Low", tone: "good" }, { upto: 70, label: "Mid", tone: "mid" }, { upto: 100, label: "High", tone: "bad" },
] satisfies NonNullable<VisualProps["scale"]>["zones"];
const BLOCKS = { count: 8, gap_px: 3, corner_px: 6 };
const palette = { track: "#dce3eb", fill: "#4279c2", good: "#2d814b", mid: "#bd851e", bad: "#aa3423", line: "#2860ad", highlight: "#7047b4", labels: "#15223a" };

function barsProps(extra: Record<string, unknown> = {}): VisualProps {
  const defaults = defaultVisualProps("bars");
  return { ...defaults, max: { num: 100 }, bars: { ...defaults.bars!, items, direction: "across", shares: false, ...extra } } as VisualProps;
}
function scaleProps(extra: Record<string, unknown> = {}): VisualProps {
  return { ...defaultVisualProps("scale"), start: { num: 30 }, min: { num: 0 }, max: { num: 100 },
    scale: { zones, you_label: "You", ...extra } } as VisualProps;
}
const visual = (id: string, props: VisualProps) => ({ type: "Visual", question_id: id, props });

// Runs the served l6 packs on one Visual in a mini page, to the end of its fill.
function drawVisual(props: VisualProps, id: string): MiniNode {
  const doc = miniDocument(`<html><body><section data-lg-section-id="s"><div data-lg-dyn="Visual" data-lg-dyn-id="${id}"></div></section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.querySelector("div")!;
  host.innerHTML = visualDef.renderServer!({ props });
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.assign(host.querySelector(".lg-dyn-visual")!.style, computed(host));
  Object.assign(host, { dispatchEvent: () => true });
  for (const [token, value] of Object.entries(palette)) doc.documentElement.style[`--lg-dyn-visuals-${token}`] = value;
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  let tick: ((ms: number) => void) | undefined;
  const context = createContext({
    window: { __LG_DYN__: { register, vars: vi.fn(), emit: vi.fn() } }, document: doc, CustomEvent,
    getComputedStyle: computed, matchMedia: () => ({ matches: false }), performance: { now: () => 0 },
    requestAnimationFrame(callback: (ms: number) => void) { tick = callback; return 1; }, cancelAnimationFrame() {},
    setTimeout: () => 1, clearTimeout() {},
  });
  for (const name of visualDef.packs) runInContext(LG_DYN_PACKS[name]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: id, props, dyn: { vars: { spans: undefined } } }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "s" }, screen);
  for (let ms = 1000; tick && ms <= 5000; ms += 1000) { const callback = tick; tick = undefined; callback(ms); }
  return host;
}

// The progress row as the visitor gets it: frame + engine + progress packs (as dyn-l6-progress-client).
function drawProgress(sections: ProgressSettings["sections"], current: string) {
  ensureDynamicRegistered();
  const screens = ["a", "b", "c"].map(id => ({ section_public_id: id, components: [] }));
  const frame = renderQuoteFrame({
    frame: effectiveFrame("centered", { progress: { style: "dyn_sections", position: "under_header", width: "content" } } as never).frame,
    effectiveTokens: resolveTokens(getFunnelDesign()), sectionCount: screens.length,
    sectionsHtml: "", bannersMountHtml: "", root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  const doc = miniDocument(`<html><body>${frame}</body></html>`);
  const mount = doc.querySelector('[data-lg-dyn-progress="dyn_sections"]')!;
  for (const [token, value] of Object.entries({ line: "#285d97", track: "primary-wash", labels: "#465574" })) {
    doc.documentElement.style[`--lg-dyn-visuals-${token}`] = value;
  }
  doc.readyState = "loading";
  const context = createContext({
    window: new EventTarget(), document: doc, HTMLElement: MiniNode, CustomEvent,
    getComputedStyle: (node: MiniNode) => ({ getPropertyValue: (key: string) => node.style[key] ?? "" }),
    matchMedia: () => ({ matches: false }), console: { warn(_lane: string, _hook: string, error: unknown) { throw error; } },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context) as { c(hook: string, ...args: unknown[]): void };
  let at = current;
  const index = (id: string) => screens.findIndex(screen => screen.section_public_id === id);
  const engine = { config: { sections: screens, dyn: { quote: { progress: { sections } } } }, answers: () => ({}), current: () => index(at), sectionEl: () => null };
  for (const pack of progressArea.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  runtime.c("boot", engine);
  const labels = () => mount.all().filter(node => node.children.length === 0 && ["Start", "Middle", "End"].includes(node.textContent));
  return {
    mount, labels,
    enter(id: string) { at = id; runtime.c("screenEnter", index(id), screens[index(id)], doc.createElement("section")); },
  };
}
const progressBase = { segments: [{ label: "Start", screens: ["a"] }, { label: "Middle", screens: ["b"] }, { label: "End", screens: ["c"] }],
  hide_on: [] as string[], hide_unmapped: false };

const unset = lookFixture({ engine: "dyn", parts: [visual("bars", barsProps()), visual("scale", scaleProps({ track: "blocks" }))] });
const set = lookFixture({ engine: "dyn", parts: [
  visual("bars", barsProps({ look: "segments", segments: SEGMENTS })), visual("scale", scaleProps({ track: "blocks", blocks: BLOCKS })),
] });

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-01-01T00:00:00Z")); });
afterEach(() => vi.useRealTimers());

describe("S9 F10 segments look for bars, scale and the progress row", () => {
  it.skipIf(!hasBrowser)("unset → page bytes identical to base apart from hashed pack names (four places, 390 and 1280)", async () => {
    expect(await byteDrift(unset)).toEqual([]);
  }, 180_000);

  it.skipIf(!hasBrowser)("set → bar segments and scale blocks are drawn in all four places", async () => {
    for (const width of WIDTHS) {
      const drawn = await drawFourPlaces(set, width);
      for (const place of PLACES) {
        const doc = parseHtml(drawn[place]);
        expect(doc.querySelectorAll("[data-lg-dyn-bar-seg]"), `${place}@${width}`).toHaveLength(items.length * SEGMENTS.count);
        expect(doc.querySelectorAll("[data-lg-dyn-bar-seg][data-lg-dyn-filled]"), `${place}@${width}`).toHaveLength(FILLED.reduce((a, b) => a + b, 0));
        expect(doc.querySelectorAll("[data-lg-dyn-scale-block]"), `${place}@${width}`).toHaveLength(BLOCKS.count);
      }
    }
  }, 180_000);

  it("bars: segments are validated (count 2–20, gap and corners 0–24) and M filled = round(share × N)", () => {
    for (const segments of [SEGMENTS, { count: 2, gap_px: 0, corner_px: 0 }, { count: 20, gap_px: 24, corner_px: 24 }]) {
      expect(validateVisualProps(barsProps({ look: "segments", segments })), JSON.stringify(segments)).toEqual([]);
    }
    expect(validateVisualProps(barsProps({ look: "continuous" }))).toEqual([]);
    for (const extra of [
      { look: "dots" }, { look: "segments", segments: { ...SEGMENTS, count: 1 } }, { look: "segments", segments: { ...SEGMENTS, count: 21 } },
      { look: "segments", segments: { ...SEGMENTS, count: 2.5 } }, { look: "segments", segments: { ...SEGMENTS, count: "10" } },
      { look: "segments", segments: { ...SEGMENTS, gap_px: -1 } }, { look: "segments", segments: { ...SEGMENTS, gap_px: 25 } },
      { look: "segments", segments: { ...SEGMENTS, corner_px: -1 } }, { look: "segments", segments: { ...SEGMENTS, corner_px: 25 } },
    ]) expect(validateVisualProps(barsProps(extra)).length, JSON.stringify(extra)).toBeGreaterThan(0);
    expect(projectVisualProps(barsProps({ look: "segments", segments: SEGMENTS })).bars).toMatchObject({ look: "segments", segments: SEGMENTS });

    const rows = drawVisual(barsProps({ look: "segments", segments: SEGMENTS }), "bars").querySelector("[data-lg-dyn-bars]")!.children;
    expect(rows).toHaveLength(items.length);
    rows.forEach((row, i) => {
      const segments = row.querySelectorAll("[data-lg-dyn-bar-seg]");
      expect(segments).toHaveLength(SEGMENTS.count);
      expect(row.querySelectorAll("[data-lg-dyn-bar-seg][data-lg-dyn-filled]"), items[i]!.label).toHaveLength(FILLED[i]!);
      expect(segments[0]!.parentNode!.style.gap).toBe(`${SEGMENTS.gap_px}px`);
      for (const segment of segments) expect(segment.style.borderRadius).toBe(`${SEGMENTS.corner_px}px`);
    });
    // Absent and "continuous" keep today's single bar.
    for (const extra of [{}, { look: "continuous" }]) {
      expect(drawVisual(barsProps(extra), "bars").querySelectorAll("[data-lg-dyn-bar-seg]")).toHaveLength(0);
    }
  });

  it("scale: blocks set the block count, gap and corners", () => {
    expect(validateVisualProps(scaleProps({ track: "blocks", blocks: BLOCKS }))).toEqual([]);
    for (const blocks of [{ ...BLOCKS, count: 1 }, { ...BLOCKS, count: 21 }, { ...BLOCKS, gap_px: 25 }, { ...BLOCKS, corner_px: -1 }]) {
      expect(validateVisualProps(scaleProps({ track: "blocks", blocks })).length, JSON.stringify(blocks)).toBeGreaterThan(0);
    }
    const host = drawVisual(scaleProps({ track: "blocks", blocks: BLOCKS }), "scale");
    const blocks = host.querySelectorAll("[data-lg-dyn-scale-block]");
    expect(blocks).toHaveLength(BLOCKS.count);
    expect(host.querySelector("[data-lg-dyn-scale-bar]")!.style.gap).toBe(`${BLOCKS.gap_px}px`);
    for (const block of blocks) expect(block.style.borderRadius).toBe(`${BLOCKS.corner_px}px`);
    // Without blocks settings: today's one block per zone.
    expect(drawVisual(scaleProps({ track: "blocks" }), "scale").querySelectorAll("[data-lg-dyn-scale-block]")).toHaveLength(zones.length);
  });

  it("progress row: segments look with gap and corners, one centred label vs a label on each", () => {
    const look = { ...progressBase, look: "segments", gap_px: 6, corner_px: 4 };
    expect(progressArea.validate({ sections: { ...look, label: "centred" } })).toEqual([]);
    expect(progressArea.validate({ sections: { ...look, label: "each" } })).toEqual([]);
    for (const bad of [{ look: "dots" }, { gap_px: 25 }, { corner_px: -1 }, { label: "middle" }]) {
      expect(progressArea.validate({ sections: { ...look, ...bad } }).length, JSON.stringify(bad)).toBeGreaterThan(0);
    }

    const centred = drawProgress({ ...look, label: "centred" } as ProgressSettings["sections"], "b");
    const cells = centred.mount.querySelectorAll("[data-lg-dyn-seg]");
    expect(cells).toHaveLength(3);
    expect(cells[0]!.parentNode!.style.gap).toBe("6px");
    const tracks = centred.mount.all().filter(node => node.style.backgroundColor === "var(--lg-primary-wash)");
    expect(tracks).toHaveLength(3);
    for (const track of tracks) expect(track.style.borderRadius).toBe("4px");
    expect(centred.labels().map(label => label.textContent)).toEqual(["Middle"]);
    expect(centred.labels()[0]!.style.textAlign).toBe("center");
    centred.enter("c");
    expect(centred.labels().map(label => label.textContent)).toEqual(["End"]);

    for (const label of ["each", undefined]) {
      const each = drawProgress({ ...look, ...(label && { label }) } as ProgressSettings["sections"], "b");
      expect(each.labels().map(node => node.textContent), String(label)).toEqual(["Start", "Middle", "End"]);
    }
  });

  it.skipIf(!hasBrowser)("planted: an unset bars config whose drawing changed is caught by the byte checker", async () => {
    const changed: Draw = async (fixture, width) => {
      const drawn = await drawFourPlaces(fixture, width);
      const page = drawn.page.replace('data-lg-dyn="Visual"', 'data-lg-dyn="Visual" data-lg-dyn-bar-seg=""');
      expect(page).not.toBe(drawn.page);
      return { ...drawn, page };
    };
    expect(await byteDrift(unset, changed)).toEqual(["page@390", "page@1280"]);
  }, 180_000);
});
