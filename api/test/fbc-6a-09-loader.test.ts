import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { renderCardPanel } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { contrastRatioAA, resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";

// Walk-fit's saved swatches (B/walkfit/GA/a12g.cjs, lines 5–8).
const walkFit: ThemeRecord = {
  id: "walk-fit", name: "Walk-fit",
  roles: { brand_primary: "#A00101", accent: "#389150", page_bg: "#1C1F2F", card: "#383A4B",
    text: "#FFFFFF", success: "#389150", error: "#BB2931" },
  extra_roles: { brand_secondary: "#383A4B", surface_wash: "#2E3644", border: "#2E3644",
    text_muted: "#8696A6", button_primary_bg: "#A00101", button_primary_text: "#FFFFFF" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const base = getFunnelDesign();
const { design, roles } = resolveTokens(base, { theme_id: walkFit.id }, null, walkFit);
let packs: Awaited<ReturnType<typeof buildDynamicRuntime>>["packs"];
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  packs = (await buildDynamicRuntime()).packs;
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

interface Hooks {
  renderComponent(part: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
}

const stages = ["Analyzing answers", "Assessing the plan", "Selecting exercises", "Building the plan"];
function visit(labels: string[], options: { shares?: boolean; mode?: "time" | "value"; fillColour?: string; theme?: ThemeRecord } = {}) {
  const props = {
    kind: "bars", fill: { mode: options.mode ?? "time", seconds: 5, show: "percent" },
    bars: { direction: "across", shares: options.shares ?? false, tick: true,
      items: labels.map((label, i) => ({ label, value: i % 2 ? { var: "answer:unanswered" } : { num: 0 } })) },
  };
  expect(visualDef.validate({ props })).toEqual([]);
  const doc = miniDocument('<html><body><section data-lg-section-id="loading"><div data-lg-dyn="Visual" data-lg-dyn-id="bars"></div></section></body></html>');
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  host.innerHTML = visualDef.renderServer!({ props });
  const visuals = options.fillColour ? { fill: options.fillColour } : {};
  const theme = options.theme ?? walkFit;
  const tokens = resolveTokens(base, { theme_id: theme.id }, null, theme);
  const css = funnelChromeCss(tokens.design) + dynThemeCss({ ...theme, dyn: { visuals } }, tokens.roles);
  const vars = Object.fromEntries(Array.from(css.matchAll(/(--lg-[\w-]+):([^;}]+)/g), m => [m[1]!, m[2]!.trim()]));
  function colour(value: string): string {
    const ref = /^var\((--[\w-]+)(?:,(.*))?\)$/.exec(value);
    return ref ? colour(vars[ref[1]!] ?? ref[2] ?? "") : value;
  }
  const computed = (el: MiniNode) => {
    const paint = colour(el.style.backgroundColor ?? "");
    const channels = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(paint);
    return {
      getPropertyValue: (key: string) => colour(el.style[key] ?? vars[key] ?? ""),
      backgroundColor: channels ? `rgb(${channels.slice(1).map(channel => parseInt(channel, 16)).join(", ")})` : paint,
    };
  };
  Object.assign(host.querySelector(".lg-dyn-visual")!.style, { getPropertyValue: () => "" });
  Object.assign(host, { dispatchEvent: () => true });
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  let frame: ((ms: number) => void) | undefined;
  const context = createContext({
    window: { __LG_DYN__: { register, vars: () => undefined, emit: vi.fn() } }, document: doc, CustomEvent,
    getComputedStyle: computed, matchMedia: () => ({ matches: false }), performance: { now: () => 0 },
    requestAnimationFrame(callback: (ms: number) => void) { frame = callback; return 1; },
  });
  for (const name of visualDef.packs) runInContext(packs[name]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "bars", ...visualDef.project({ props }) }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "loading" }, screen);
  const rows = host.querySelector("[data-lg-dyn-bars]")!.children.map(item => {
    const track = item.children[1]!;
    return { track, bar: track.children[0]!, tip: track.children[1]!, tick: item.querySelector("[data-lg-dyn-bar-tick]")! };
  });
  return { rows, colour, at(ms: number) {
    const next = frame!;
    frame = undefined;
    next(ms);
  } };
}

it.each([false, true])("fills four timer rows on their staggered frames and ticks only full rows (shares=%s)", shares => {
  const loader = visit(stages, { shares });
  const samples = [
    [0, 0, 0, 0], [50, 0, 0, 0], [100, 50, 0, 0],
    [100, 100, 50, 0], [100, 100, 100, 50], [100, 100, 100, 100],
  ];
  for (const [second, widths] of samples.entries()) {
    if (second >= 2) {
      loader.at(second * 1000 - 1);
      const almostFull = loader.rows[second - 2]!;
      expect(parseFloat(almostFull.bar.style.width!)).toBeGreaterThan(99);
      expect(parseFloat(almostFull.bar.style.width!)).toBeLessThan(100);
      expect(almostFull.tick.hidden).toBe(true);
    }
    if (second) loader.at(second * 1000);
    expect(loader.rows.map(row => parseFloat(row.bar.style.width!))).toEqual(widths);
    expect(loader.rows.map(row => row.tip.textContent)).toEqual(widths.map(width => width + "%"));
    expect(loader.rows.map(row => row.tick.hidden)).toEqual(widths.map(width => width < 100));
    expect(loader.rows.map(row => row.tip.hidden)).toEqual(widths.map(width => width === 100));
  }
});

it.each([undefined, "#363F4D"])("makes the single time bar visible on Walk-fit's track (fill %s)", fillColour => {
  const loader = visit([stages[0]!], { fillColour });
  const { bar, track, tick } = loader.rows[0]!;
  const trackColour = loader.colour(track.style.backgroundColor!);
  const fill = loader.colour(bar.style.backgroundColor!);
  expect(contrastRatioAA(fill, trackColour)?.ratio).toBeGreaterThanOrEqual(3);
  expect([fillColour ?? roles.surface_wash, roles.brand_primary]).toContain(fill);
  expect(Object.values(roles)).toContain(trackColour);
  loader.at(2500);
  expect([bar.style.width, tick.hidden]).toEqual(["50%", true]);
  loader.at(5000);
  expect([bar.style.width, tick.hidden]).toEqual(["100%", false]);
});

it("uses the theme primary when a light wash blends into the light track", () => {
  const light: ThemeRecord = {
    ...walkFit, roles: { ...walkFit.roles, page_bg: "#FFFFFF", card: "#FAFAFC", text: "#192836", brand_primary: "#285D97" },
    extra_roles: { surface_wash: "#E9EFF5", border: "#D2D9E5" },
  };
  const loader = visit(["Loading"], { theme: light });
  const { bar, track } = loader.rows[0]!;
  const ink = loader.colour(bar.style.backgroundColor!);
  const surface = loader.colour(track.style.backgroundColor!);
  expect([ink, surface]).toEqual([light.roles.brand_primary, light.extra_roles!.border]);
  expect(contrastRatioAA(ink, surface)?.ratio).toBeGreaterThanOrEqual(3);
});

it("keeps a readable chosen fill on a timer and the authored zero on a value bar", () => {
  const timer = visit(["Timer"], { fillColour: "#BCEDFA" });
  expect(timer.rows[0]!.bar.style.backgroundColor).toBe("#BCEDFA");
  const chart = visit(["Answer"], { mode: "value" });
  chart.at(5000);
  const { bar, track } = chart.rows[0]!;
  expect(bar.style.width).toBe("0%");
  expect(chart.colour(bar.style.backgroundColor!)).toBe(chart.colour(track.style.backgroundColor!));
});

it("renders the loader's body review on the saved theme's CardPanel slide", () => {
  const panel = parseHtml(renderCardPanel({
    type: "CardPanel", question_id: "reviews", props: { dyn: { show_as: { mode: "slides", nav: "swipe", autoplay_s: 4 } } },
    children: [{ type: "TextBlock", question_id: "review", props: { role: "body", text: "My energy is through the roof." } }],
  }, design as typeof base)).querySelector(".lg-card-panel")!;
  const body = panel.querySelector(".lg-text-body")!;
  expect(body.textContent).toBe("My energy is through the roof.");
  expect(body.getAttribute("style") ?? "").not.toContain("color:");
  const background = /\bbackground:([^;"]+)/.exec(panel.getAttribute("style")!)![1]!;
  expect(background).toBe(walkFit.roles.card);
  expect(design.page.textColor).toBe(walkFit.roles.text);
  expect(contrastRatioAA(design.page.textColor, background)?.ratio).toBeGreaterThanOrEqual(4.5);
});
