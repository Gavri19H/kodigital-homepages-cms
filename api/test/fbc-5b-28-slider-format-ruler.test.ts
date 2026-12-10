import { readFileSync } from "node:fs";
import { setImmediate as nextTurn } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSliderType } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { FORMAT_DEFS, formatValue, SLIDER_FORMAT_IDS } from "../src/public/leadgen/dynamic/l1/formats";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const fixture = new URL("./fixtures/leadgen-legacy-pin/legacy-variant-preview.json", import.meta.url);
const { config: legacy } = JSON.parse(readFileSync(fixture, "utf8")) as { config: LeadgenPublicConfig };
const context = { locale: "de-DE", currency: "EUR" };
const formats = ["thousands", "compact", "money", "money_whole"];
const captions = ["No minimum", "Over the limit"];
const render = (parts: LeadgenComponentNode[]) => renderSectionComponents(parts, defaultFunnelDesign);
let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
let classicMarkup: string;

function slider(type: LeadgenSliderType, look?: Record<string, unknown>, props: Record<string, unknown> = {}): LeadgenComponentNode {
  return {
    type: "NumberRangeQuestion", internal_field: "budget", question_id: "q_budget", question_key: "chosen_budget",
    props: { slider_type: type, min: 0, max: 500000, step: 5000, minLabel: captions[0], maxLabel: captions[1],
      ...props, ...(look && { dyn: { slider_look: look } }) },
  };
}

beforeAll(async () => {
  __resetDynamicRegistryForTests();
  classicMarkup = render([slider("single", undefined, { currency_affix: true, currency: "£" })]);
  registerDynamicLanes([l1]);
  assets = await buildDynamicRuntime();
});
afterAll(__resetDynamicRegistryForTests);

function configFor(parts: LeadgenComponentNode[], values = false): LeadgenPublicConfig {
  return { ...legacy, sections: [{ ...legacy.sections[0]!, components: projectSectionComponents(parts),
    ...(values && { dyn: { vars_section: { spans: { currency: { var: "ready:currency" } } } } }),
  }] };
}

// Use the packs selected from the projected content, including a funnel that
// has just the slider. Only the DOM, the ready currency, and the frame clock
// are supplied here. Boot, answer recording and all five slider paints are real.
async function visit(parts: LeadgenComponentNode[], values = false, locale = context.locale) {
  const config = configFor(parts, values);
  const document = miniDocument('<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' +
    '<section data-lg-section data-lg-index="0">' + render(parts) + '</section></main>' +
    '<script type="application/json" id="lg-config">' + JSON.stringify(config) + '</script></body></html>');
  document.readyState = "loading";
  Object.assign(document.documentElement, { lang: locale });
  const root = document.getElementById("lg-funnel-root")!;
  Object.assign(root, { ownerDocument: document, contains: (node: MiniNode) => node === root || root.all().includes(node) });
  for (const el of root.all()) {
    Object.assign(el, {
      dataset: { lgDyn: el.getAttribute("data-lg-dyn") }, type: el.getAttribute("type"), parentElement: el.parentNode,
      matches: (selector: string) => el.closest(selector) === el,
    });
    Object.assign(el.style, { setProperty(key: string, value: string) { el.style[key] = value; } });
  }
  let time = 0, nextId = 0;
  const frames = new Map<number, (now: number) => void>();
  const clock = {
    performance: { now: () => time },
    requestAnimationFrame(draw: (now: number) => void) { frames.set(++nextId, draw); return nextId; },
    cancelAnimationFrame(id: number) { frames.delete(id); },
  };
  const window = {
    ...clock, __LG_DYN_READY__: { "ready:currency": context.currency },
    __LG_ENGINE__: undefined as { getAnswers(): Record<string, unknown> } | undefined,
    addEventListener: document.root.addEventListener.bind(document.root),
    removeEventListener: document.root.removeEventListener.bind(document.root),
  };
  Object.assign(document, { removeEventListener: window.removeEventListener });
  const warn = vi.fn();
  const sandbox = createContext({
    ...clock, window, document, addEventListener: window.addEventListener,
    location: new URL("https://preview.invalid/"), navigator: { language: locale, userAgent: "" },
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, CSS: { escape: String },
    getComputedStyle: () => ({ getPropertyValue: () => "160ms" }), Event, CustomEvent, URLSearchParams,
    setTimeout: vi.fn(), clearTimeout: vi.fn(), dispatchEvent: vi.fn(), console: { ...console, warn },
  });
  const packs = packsFor(config).first;
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  for (const pack of packs) runInContext(assets.packs[pack]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await nextTurn();
  expect(root.getAttribute("data-lg-ready")).toBe("1");
  expect(warn.mock.calls).toEqual([]);
  return {
    root, document, packs, answers: () => window.__LG_ENGINE__!.getAnswers(),
    setCurrency(currency: string) {
      window.__LG_DYN_READY__["ready:currency"] = currency;
      document.root.fire(EVENT_DYN_VARS, { detail: { ids: ["ready:currency"] } } as Partial<ReturnType<MiniNode["fire"]>>);
    },
    frame() {
      time += 16;
      for (const [id, draw] of [...frames]) if (frames.delete(id)) draw(time);
      expect(warn.mock.calls).toEqual([]);
    },
  };
}

function move(control: MiniNode, value: number) {
  control.value = String(value);
  control.fire("input");
}
const readouts = (host: MiniNode) => host.querySelectorAll(".lg-range-value,.lg-range-handle-value").map(el => el.textContent);
const ends = (host: MiniNode) => host.querySelector(".lg-range-minmax")!.children.map(el => el.textContent);

it("exports the four catalogue choices and accepts every Values format for numbers on Sliders", () => {
  expect(SLIDER_FORMAT_IDS).toEqual(formats);
  const numeric = FORMAT_DEFS.filter(def => def.for.includes("number"));
  expect(numeric.filter(def => formats.includes(def.id)).map(def => def.label)).toEqual(["12,345", "Short (500K)", "$12.34", "$12"]);
  for (const { id } of numeric) {
    const look = { number_format: id, look: "ruler", while_dragging: "handle_grows" };
    const node = slider("single", look);
    expect(validateSectionContent({ components: [node] }).errors, id).toEqual([]);
    expect(projectSectionComponents([node])[0]!.dyn).toEqual({ slider_look: look });
  }
});

it("rejects unavailable formats, looks and part types without publishing a default", () => {
  for (const look of [{ number_format: "date_long" }, { number_format: "constructor" }, { number_format: 0 }, { look: "single" }]) {
    const node = slider("single", look);
    expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.slider_look." + Object.keys(look)[0],
    }));
    expect(projectSectionComponents([node])[0]!.dyn).toBeUndefined();
  }
  const other: LeadgenComponentNode = {
    type: "NumberInputQuestion", question_id: "q_other", props: { dyn: { slider_look: { number_format: "money" } } },
  };
  expect(validateSectionContent({ components: [other] }).errors).toContainEqual(expect.objectContaining({ path: "components[0].props.dyn.slider_look" }));
  expect(projectSectionComponents([other])[0]!.dyn).toBeUndefined();
  expect(projectSectionComponents([slider("single", {})])[0]!.dyn).toBeUndefined();
});

it.each(formats)("paints %s from Values at boot, zero and max, preserving the native answer and authored captions", async id => {
  const page = await visit([slider("single", { number_format: id }, {
    default: 12500, step: 1, currency_affix: id === "money_whole", currency: "£",
  })], true);
  expect(readouts(page.root)).toEqual([formatValue(12500, id, context)]);
  // contract L5b-INT4-1 (pack split), L5b-INT4-1: slider looks draw in l1-slider.
  expect(page.packs).toEqual(expect.arrayContaining(["l1", "l1-slider"]));
  expect(page.answers()).toEqual({ budget: 12500 }); // The engine records the authored default on entry.
  const rail = page.root.querySelector(".lg-range-input")!;
  for (const value of [0, 500000]) {
    move(rail, value);
    page.frame();
    expect(readouts(page.root)).toEqual([formatValue(value, id, context)]);
    expect([rail.value, rail.getAttribute("aria-valuenow"), page.answers()]).toEqual([String(value), String(value), { budget: String(value) }]);
    expect(ends(page.root)).toEqual(captions);
  }
});

it("uses the funnel currency on a standalone stepper, including its plus and minus buttons", async () => {
  const page = await visit([slider("stepper", { number_format: "money" }, { step: 0.25 })]);
  for (const [button, value] of [["inc", 0.25], ["inc", 0.5], ["dec", 0.25]] as const) {
    page.root.querySelector('[data-lg-step="' + button + '"]')!.click();
    page.frame();
    expect(readouts(page.root)).toEqual([formatValue(value, "money", context)]);
    expect(page.answers()).toEqual({ budget: String(value) });
  }
});

it("keeps the currency toggle on a compact readout and takes its sign from Values", async () => {
  const page = await visit([slider("single", { number_format: "compact" }, { currency_affix: true, currency: "£" })], true, "en-US");
  move(page.root.querySelector(".lg-range-input")!, 500000);
  page.frame();
  expect(readouts(page.root)).toEqual(["€" + formatValue(500000, "compact", { ...context, locale: "en-US" })]);
});

it("formats generated end captions and the From/To currency captions while keeping a typed end label", async () => {
  const page = await visit([slider("from_to", { number_format: "money" }, { minLabel: undefined, currency_affix: true, currency: "£" })]);
  expect(ends(page.root)).toEqual([formatValue(0, "money", context), captions[1]]);
  const labels = page.root.querySelectorAll(".lg-range-ft-label").map(el => el.textContent);
  expect(labels).toEqual(["From (€)", "To (€)"]);
  expect(page.root.querySelectorAll(".lg-range-from,.lg-range-to").map(el => el.getAttribute("aria-label"))).toEqual(labels);
  page.setCurrency("GBP");
  page.frame();
  expect(readouts(page.root)).toEqual([0, 500000].map(n => formatValue(n, "money", { ...context, currency: "GBP" })));
  expect(ends(page.root)).toEqual([formatValue(0, "money", { ...context, currency: "GBP" }), captions[1]]);
  expect(page.answers()).toEqual({});
});

it.each(["dual_range", "from_to"] as const)("formats both %s pills on either field's answer, including a crossing or a typed value", async type => {
  const node = slider(type, { number_format: "money_whole" }, { currency_affix: true });
  delete node.question_key;
  const page = await visit([node], true);
  const [lo, hi] = page.root.querySelectorAll(".lg-range-input");
  const pair = (a: number, b: number) => [a, b].map(n => formatValue(n, "money_whole", context));
  expect(readouts(page.root)).toEqual(pair(0, 500000));
  move(lo!, 30000);
  page.frame();
  expect(readouts(page.root)).toEqual(pair(30000, 500000));
  move(hi!, 10000);
  page.frame();
  expect(readouts(page.root)).toEqual(pair(30000, 35000));
  expect(page.answers()).toEqual({ budget_min: "30000", budget_max: "35000" });
  if (type === "from_to") {
    // Native range inputs snap a programmatic write to their step grid. The
    // engine keeps the unsnapped, recorded number on the rail's aria-valuenow.
    let snapped = hi!.value;
    Object.defineProperty(hi!, "value", {
      get: () => snapped,
      set: (v: string) => { snapped = String(Math.round(Number(v) / 5000) * 5000); },
    });
    move(page.root.querySelector(".lg-range-to")!, 42001);
    page.frame();
    expect(readouts(page.root)).toEqual(pair(30000, 42001));
    expect(page.answers().budget_max).toBe("42001");
    expect(page.root.querySelector(".lg-range-to")!.value).toBe("42001");
  }
  expect(ends(page.root)).toEqual(captions);
});

it("counts a dial's raw values while formatting every animation frame with the selected money format", async () => {
  const page = await visit([slider("radial", { number_format: "money", while_dragging: "number_counts" })], true);
  const dial = page.root.querySelector(".lg-range-radial-outer")!;
  dial.fire("pointerdown", { pointerId: 1, button: 0, buttons: 1, clientX: 50, clientY: 0 } as Partial<ReturnType<MiniNode["fire"]>>);
  page.document.root.fire("pointermove", { pointerId: 1, buttons: 1, clientX: 100, clientY: 10 } as Partial<ReturnType<MiniNode["fire"]>>);
  const final = formatValue(125000, "money", context);
  const shown = Array.from({ length: 10 }, () => { page.frame(); return readouts(page.root)[0]!; });
  expect(shown.every(s => s.endsWith("€"))).toBe(true);
  expect(shown.some(s => s !== final && s !== formatValue(0, "money", context))).toBe(true);
  expect(shown.at(-1)).toBe(final);
  expect(page.answers()).toEqual({ budget: "125000" });
  expect(dial.style["--lg-deg"]).toBe("90deg");
});

it.each([[0, 1000000, 5000], [-1, 1, 0.25], [0, 12, 5]])("places theme-coloured ruler ticks on native steps from %s to %s by %s", async (min, max, step) => {
  const page = await visit([slider("single", { look: "ruler" }, { min, max, step })]);
  const track = page.root.querySelector(".lg-range-track")!, rail = track.querySelector(".lg-range-input")!;
  const ruler = track.querySelector(".l1-slider-ruler");
  expect(ruler?.getAttribute("aria-hidden")).toBe("true");
  const places = ruler!.children.map(mark => parseFloat(mark.style.left!) / 100 * (max - min) / step);
  const last = Math.floor((max - min) / step);
  const steps = places.map(Math.round);
  expect(steps.length).toBeLessThanOrEqual(21);
  expect(steps.length).toBeGreaterThanOrEqual(Math.min(10, last + 1));
  expect(steps).toEqual([...new Set(steps)].sort((a, b) => a - b));
  places.forEach((place, i) => expect(place).toBeCloseTo(steps[i]!, 8));
  if (last < 20) expect(steps).toEqual(Array.from({ length: last + 1 }, (_, i) => i));
  expect([steps[0], steps.at(-1)]).toEqual([0, last]);
  const css = page.document.head!.textContent;
  expect(css).toMatch(/\.l1-slider-ruler[^}]*pointer-events:\s*none/);
  expect(css).toMatch(/\.l1-slider-ruler[^}]*var\(--lg-dyn-role-text_muted/);
  expect([rail.getAttribute("min"), rail.getAttribute("max"), rail.getAttribute("step")]).toEqual([min, max, step].map(String));
  const value = min + last * step;
  move(rail, value);
  page.frame();
  expect(page.answers()).toEqual({ budget: String(value) });
  expect(track.querySelector(".lg-range-fill")!.style.width).toBe(Math.round((value - min) / (max - min) * 100) + "%");
  expect(ends(page.root)).toEqual(captions);
});

it("preserves the classic markup, pack selection and repaint for a slider without either key", async () => {
  const plain = slider("single", undefined, { currency_affix: true, currency: "£" });
  expect(render([plain])).toBe(classicMarkup);
  expect(packsFor(configFor([plain]))).toEqual({ first: [], later: [] });
  const other = { ...slider("single", { number_format: "money", look: "ruler" }), question_id: "q_other", internal_field: "other", question_key: "other" };
  const classic = await visit([plain]), mixed = await visit([plain, other]);
  const host = (page: typeof classic) => page.root.querySelector('[data-question-id="q_budget"]')!;
  expect(host(mixed).innerHTML).toBe(host(classic).innerHTML);
  for (const page of [classic, mixed]) {
    move(host(page).querySelector(".lg-range-input")!, 5000);
    page.frame();
    expect(readouts(host(page))).toEqual(["£5,000"]);
    expect(page.answers()).toEqual({ budget: "5000" });
  }
  expect(host(mixed).innerHTML).toBe(host(classic).innerHTML);
});
