import { beforeFrameAndColumnChanges } from "./helpers/recorded-page";
import { execFileSync } from "node:child_process";
import { relative } from "node:path";
import { setImmediate as tick } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createContext, runInContext, runInNewContext } from "node:vm";
import { build } from "esbuild";
import { beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime, buildRuntimeBundle } from "../scripts/build-leadgen-runtime";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { followTheme, resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const base = getFunnelDesign("default-funnel");
let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
type ThemeFunctions = { resolveTokens: typeof resolveTokens; funnelChromeCss: typeof funnelChromeCss };
let baseline: ThemeFunctions;

beforeAll(async () => {
  assets = await buildDynamicRuntime();
  // Compile the two base functions together. Their private Symbols carry theme choices from tokens into CSS.
  const dir = fileURLToPath(new URL("../src/public/leadgen/designs/", import.meta.url));
  const built = await build({
    stdin: { contents: 'export { resolveTokens } from "./theme"; export { funnelChromeCss } from "./default-funnel/styles";', resolveDir: dir },
    bundle: true, format: "cjs", platform: "node", write: false,
    plugins: [{ name: "theme-at-lane-base", setup(builder) {
      builder.onLoad({ filter: /\.ts$/ }, ({ path }) => ({
        contents: execFileSync("git", ["show", "dd7a32bd:api/src/public/leadgen/designs/" + relative(dir, path)], {
          cwd: dir, encoding: "utf8",
        }), loader: "ts",
      }));
    } }],
  });
  const module = { exports: {} as ThemeFunctions };
  runInNewContext(built.outputFiles[0]!.text, { module });
  baseline = module.exports;
});

it("rebuilds the exact classic visitor script", async () => {
  expect((await buildRuntimeBundle()).js === LEADGEN_RUNTIME_JS).toBe(true);
});

// The shell hands its page plan to the real engine at boot. Two sections deliberately share one screen.
async function openScreens(dynamic: boolean, reduced: boolean) {
  const pages = ["start", "fields", "fields", "result"];
  const sections = pages.map((_, i) => ({
    section_public_id: "section_" + i, section_index: i, continue_mode: "button",
    components: i === 0 ? [{ type: "FreeTextQuestion", question_id: "name", internal_field: "name", props: {} }] : [],
  }));
  const config = { sections, funnel_variant_id: "variant", ...(dynamic && { dyn: { quote: { variables: {} } } }) };
  const plan = sections.map((s, i) => ({ section_public_id: s.section_public_id, page_id: pages[i],
    slot_id: i + 1, assignment_reason: "fixed" }));
  const html = sections.map((s, i) => `<section data-lg-section data-lg-section-id="${s.section_public_id}" data-lg-index="${i}" ${i ? "hidden" : ""}>
    ${i === 0 ? '<input type="text" data-lg-input data-lg-field="name" data-lg-question="name">' : ""}
    <button data-lg-continue>Continue</button></section>`).join("");
  const document = miniDocument(`<main id="lg-funnel-root"><button data-lg-back>Back</button>${html}</main>
    <script id="lg-config" type="application/json">${JSON.stringify(config)}</script>`);
  document.readyState = "loading";
  for (const el of document.root.all()) Object.assign(el, {
    isConnected: true, ownerDocument: document, dataset: {}, type: el.getAttribute("type"),
  });
  const window = {
    __LG_ATTEMPT_P__: { vid: "variant", p: Promise.resolve({ funnel_attempt_id: "visit", page_plan: plan }) },
    __LG_ENGINE__: undefined as { getAnswers(): Record<string, unknown>; getState(): { section_index: number } } | undefined,
    scrollY: 420,
    scrollTo: vi.fn((position: { top: number; behavior?: string } | number, y?: number) => {
      if (reduced && typeof position === "object") expect(position.behavior).not.toBe("smooth");
      window.scrollY = typeof position === "number" ? y! : position.top;
    }),
    matchMedia: () => ({ matches: reduced }),
  };
  const sandbox = createContext({
    document, window, location: new URL("https://example.test/quote"), URLSearchParams,
    navigator: { language: "en" }, CSS: { escape: String }, Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode,
    Event, CustomEvent, addEventListener: vi.fn(), dispatchEvent: vi.fn(), setTimeout: vi.fn(), clearTimeout: vi.fn(),
    requestAnimationFrame: vi.fn(), matchMedia: window.matchMedia,
  });
  runInContext(dynamic ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  let goTo!: (index: number) => void;
  if (dynamic) {
    const runtime = runInContext("window.__LG_DYN__", sandbox);
    runtime.register("test-navigation", { boot(api: { goTo(index: number): void }) { goTo = api.goTo; } });
  }
  document.root.fire("DOMContentLoaded");
  await tick();
  const section = (i: number) => document.querySelector(`[data-lg-index="${i}"]`)!;
  expect(section(0).hidden).toBe(false);
  const answer = () => {
    const input = document.querySelector("input")!;
    input.value = "Ada";
    input.fire("input");
    expect(window.__LG_ENGINE__!.getAnswers().name).toBe("Ada");
  };
  return { window, section, goTo, answer, back: () => document.querySelector("[data-lg-back]")!.click() };
}

it.each([false, true])("resets scroll only when the dynamic engine changes screen (reduced motion %s)", async reduced => {
  const { window, section, goTo, answer, back } = await openScreens(true, reduced);
  answer();
  expect(window.scrollY).toBe(420);
  expect(window.scrollTo).not.toHaveBeenCalled();

  section(0).querySelector("[data-lg-continue]")!.click();
  expect(section(1).hidden || section(2).hidden).toBe(false);
  expect.soft(window.scrollY, "Continue").toBe(0);
  window.scrollY = 320;
  goTo(2);
  expect(window.__LG_ENGINE__!.getState().section_index).toBe(2);
  expect(window.scrollY, "another section on this screen").toBe(320);
  goTo(3);
  expect(section(3).hidden).toBe(false);
  expect.soft(window.scrollY, "goTo").toBe(0);
  window.scrollY = 510;
  back();
  expect(section(2).hidden).toBe(false);
  expect.soft(window.scrollY, "Back").toBe(0);
  expect(window.scrollTo).toHaveBeenCalledTimes(3);
});

it("preserves the visitor's scroll on the classic engine", async () => {
  const { window, section, back } = await openScreens(false, false);
  section(0).querySelector("[data-lg-continue]")!.click();
  expect(section(1).hidden).toBe(false);
  back();
  expect(section(0).hidden).toBe(false);
  expect(window.scrollTo).not.toHaveBeenCalled();
});

it.each([...liveThemes, { id: "null theme", theme_json: null }])("serves the base tokens and CSS for $id", ({ theme_json }) => {
  const theme = theme_json === null ? null : JSON.parse(theme_json);
  const old = baseline.resolveTokens(base, theme);
  const current = resolveTokens(base, theme);
  expect(followTheme(current)).toBe(false);
  expect(JSON.stringify(current) === JSON.stringify(old)).toBe(true);
  for (const frameRegions of [false, true]) {
    const css = funnelChromeCss(current.design, undefined, { frameRegions });
    expect(beforeFrameAndColumnChanges(css) === baseline.funnelChromeCss(old.design, undefined, { frameRegions })).toBe(true);
  }
});

function record(basePx: number): ThemeRecord {
  return { id: "thm_fields", name: "Fields", roles: {
    brand_primary: "#245489", accent: "#DC8734", page_bg: "#FFFFFF", card: "#FFFFFF",
    text: "#172739", success: "#218144", error: "#AF2841",
  }, typography: { headline_font: "Newsreader", body_font: "Inter", base_px: basePx },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" } };
}

it.each([
  ["s", undefined, true], ["m", 12, true], ["l", 12, true],
  ["m", 16, false], ["l", undefined, false], ["s", 20, false],
] as const)("applies the field floor after both scales (size %s, base px %s)", (size, basePx, below) => {
  const theme = { typography: { size }, palette: { page_background: "#101820" } };
  const preset = basePx === undefined ? undefined : record(basePx);
  const old = baseline.resolveTokens(base, theme, null, preset);
  const current = resolveTokens(base, theme, null, preset);
  expect(followTheme(current)).toBe(true);
  const expected = below ? "16px" : old.design.input.fontSize;
  expect(current.design.input.fontSize).toBe(expected);
  expect(current.design.subheadline.fontSize).toBe(old.design.subheadline.fontSize);
  const css = funnelChromeCss(current.design, undefined, { frameRegions: true });
  expect(css.match(/ \.lg-input\{([^}]+)\}/)?.[1]).toContain("font-size:" + expected);
  expect(css.match(/ \.lg-currency-prefix\{([^}]+)\}/)?.[1]).toContain("font-size:" + expected);
});

it("keeps a small legacy theme's exact font and CSS", () => {
  const theme = { typography: { size: "s" } } as const;
  const old = baseline.resolveTokens(base, theme);
  const current = resolveTokens(base, theme);
  expect(followTheme(current)).toBe(false);
  expect(current.design.input.fontSize).toBe(old.design.input.fontSize);
  expect(beforeFrameAndColumnChanges(funnelChromeCss(current.design)) === baseline.funnelChromeCss(old.design)).toBe(true);
});

it("gives the visible number field the full row in the units pack", () => {
  const head = { append: vi.fn<(style: { id: string; textContent: string }) => void>() };
  const document = { head, createElement: () => ({}) };
  runInNewContext(assets.packs["l2-units"]!.js, { document, window: { __LG_DYN__: { register() {} } } });
  const style = head.append.mock.calls[0]![0];
  expect(style.id).toBe("lg-dyn-l2-units");
  const css = style.textContent;
  expect(css).not.toMatch(/max-width:\s*8ch|\.l2-(?:number|digits)\{[^}]*justify-(?:items|content):center/);
  expect(css).toMatch(/\.l2-digits input:only-of-type\{[^}]*flex-basis:100%/);
});

type LineLabels = NonNullable<VisualProps["line"]>["labels"];
function drawLine(labels: LineLabels, show: VisualProps["fill"]["show"]) {
  const defaults = defaultVisualProps("line");
  const props = { ...defaults, start: { num: 92 }, end: { num: 78 },
    line: { ...defaults.line!, labels, start_word: "Start", end_word: "Goal" }, fill: { ...defaults.fill, show } };
  const doc = miniDocument('<section data-lg-section-id="plan"><div data-lg-dyn="Visual" data-lg-dyn-id="weight"></div></section>');
  const screen = doc.querySelector("section")!;
  const host = screen.querySelector("div")!;
  host.innerHTML = visualDef.renderServer!({ props });
  const style = { direction: "ltr", getPropertyValue: () => "" };
  Object.assign(host.querySelector(".lg-dyn-visual")!.style, style);
  interface Hooks {
    renderComponent(component: Record<string, unknown>, el: MiniNode): boolean;
    screenEnter(i: number, section: { section_public_id: string }, el: MiniNode): void;
  }
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const sandbox = createContext({
    document: { ...doc, createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
    window: { __LG_DYN__: { register, vars: () => undefined, emit() {} } },
    getComputedStyle: () => style, matchMedia: () => ({ matches: true }), performance: { now: () => 0 },
    setTimeout: vi.fn(), clearTimeout: vi.fn(),
  });
  for (const name of visualDef.packs) runInContext(assets.packs[name]!.js, sandbox);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "weight", ...visualDef.project({ props }) }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "plan" }, screen);
  return host;
}

it.each(["ends", "every"] as const)("draws the A1 endpoint once with %s point labels", labels => {
  const chart = drawLine(labels, "number");
  expect(chart.querySelectorAll("svg text").map(node => node.textContent).at(-1)).toBe("78");
  expect(chart.querySelectorAll("[data-lg-dyn-count]").filter(node => !node.hidden).map(node => node.textContent)).toEqual([]);
});

it.each(["none", "words"] as const)("keeps the authored end counter with %s point labels", labels => {
  const count = drawLine(labels, "number").querySelector("[data-lg-dyn-count]")!;
  expect(count.hidden).toBe(false);
  expect(count.textContent).toBe("78");
});

it("keeps an authored fill percentage beside numeric point labels", () => {
  const count = drawLine("ends", "percent").querySelector("[data-lg-dyn-count]")!;
  expect(count.hidden).toBe(false);
  expect(count.textContent).toBe("100%");
});
