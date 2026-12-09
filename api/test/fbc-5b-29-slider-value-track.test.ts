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
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const fixture = new URL("./fixtures/leadgen-legacy-pin/legacy-variant-preview.json", import.meta.url);
const { config: legacy } = JSON.parse(readFileSync(fixture, "utf8")) as { config: LeadgenPublicConfig };
let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l1]);
  assets = await buildDynamicRuntime();
});
afterAll(__resetDynamicRegistryForTests);

function slider(type: LeadgenSliderType, look?: Record<string, unknown>, field = "amount"): LeadgenComponentNode {
  return {
    type: "NumberRangeQuestion", internal_field: field, question_id: "q_" + field,
    props: { slider_type: type, min: 0, max: 10000, step: 250, currency_affix: true, currency: "£",
      ...(type !== "from_to" && type !== "dual_range" && { default: 1250 }),
      ...(look && { dyn: { slider_look: look } }) },
  };
}

const render = (parts: LeadgenComponentNode[]) => renderSectionComponents(parts, defaultFunnelDesign);
function configFor(parts: LeadgenComponentNode[]): LeadgenPublicConfig {
  return { ...legacy, sections: [{ ...legacy.sections[0]!, components: projectSectionComponents(parts) }] };
}

// Boot the selected engine and packs against the renderer's actual nodes.
// The mini DOM supplies no layout. Give it a non-default computed track height
// and expose the inline fill width that a browser reads from the server paint.
async function visit(...parts: LeadgenComponentNode[]) {
  const config = configFor(parts);
  const document = miniDocument('<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' +
    '<section data-lg-section data-lg-index="0">' + render(parts) + '</section></main>' +
    '<script type="application/json" id="lg-config">' + JSON.stringify(config) + '</script></body></html>');
  document.readyState = "loading";
  Object.assign(document.documentElement, { lang: "en-US" });
  const root = document.getElementById("lg-funnel-root")!;
  Object.assign(root, { contains: (el: MiniNode) => root === el || root.all().includes(el) });
  for (const el of document.root.all()) {
    Object.assign(el, {
      ownerDocument: document, type: el.getAttribute("type"), dataset: { lgDyn: el.getAttribute("data-lg-dyn") },
      matches: (selector: string) => el.closest(selector) === el,
      before(node: MiniNode) {
        const parent = el.parentNode!;
        node.parentNode?.removeChild(node);
        node.parentNode = parent;
        parent.childNodes.splice(parent.childNodes.indexOf(el), 0, node);
      },
    });
    Object.defineProperty(el, "parentElement", { get: () => el.parentNode });
    for (const entry of (el.getAttribute("style") ?? "").split(";")) {
      const [name, value] = entry.split(":");
      if (name && value) el.style[name.trim()] = value.trim();
    }
    Object.assign(el.style, { setProperty(key: string, value: string) { el.style[key] = value; } });
  }
  let time = 0, frameId = 0;
  const frames = new Map<number, (now: number) => void>();
  const browser = {
    requestAnimationFrame(draw: (now: number) => void) { frames.set(++frameId, draw); return frameId; },
    cancelAnimationFrame(id: number) { frames.delete(id); },
    getComputedStyle: (el: MiniNode) => ({
      height: el.classList.contains("lg-range-track") ? "14px" : defaultFunnelDesign.rangeQuestion.thumbSize,
      getPropertyValue: () => "160ms",
    }),
    addEventListener: document.root.addEventListener.bind(document.root),
    removeEventListener: document.root.removeEventListener.bind(document.root),
  };
  Object.assign(document, { removeEventListener: browser.removeEventListener });
  const warn = vi.fn();
  const window = { ...browser, __LG_ENGINE__: undefined as { getAnswers(): Record<string, unknown> } | undefined };
  const sandbox = createContext({
    ...browser, window, document, location: new URL("https://preview.invalid/"), navigator: { userAgent: "", language: "en-US" },
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, CSS: { escape: String },
    Event, CustomEvent, URLSearchParams, queueMicrotask, dispatchEvent: vi.fn(),
    setTimeout: vi.fn(), clearTimeout: vi.fn(), console: { ...console, warn },
  });
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  for (const pack of packsFor(config).first) runInContext(assets.packs[pack]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await nextTurn();
  expect(root.getAttribute("data-lg-ready")).toBe("1");
  expect(warn.mock.calls).toEqual([]);
  return {
    document, host: (field = "amount") => root.querySelector('[data-question-id="q_' + field + '"]')!,
    answers: () => window.__LG_ENGINE__!.getAnswers(),
    async paint() {
      await Promise.resolve();
      time += 16;
      for (const [id, draw] of [...frames]) if (frames.delete(id)) draw(time);
      expect(warn.mock.calls).toEqual([]);
    },
  };
}

function move(input: MiniNode, value: number) {
  input.value = String(value);
  input.fire("input");
}

it("validates and projects each style independently and omits the two drawn defaults", () => {
  for (const value_shown of ["big_above", "bubble_over_handle", "hidden"]) {
    for (const track_thickness of ["thin", "medium", "thick"]) {
      const part = slider("single", { value_shown, track_thickness, look: "ruler" });
      expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
      expect(projectSectionComponents([part])[0]!.dyn).toEqual({ slider_look: {
        look: "ruler", ...(value_shown !== "big_above" && { value_shown }), ...(track_thickness !== "medium" && { track_thickness }),
      } });
    }
  }
  for (const bad of [{ value_shown: "bubble" }, { track_thickness: 2 }]) {
    const part = slider("single", bad);
    expect(validateSectionContent({ components: [part] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.slider_look." + Object.keys(bad)[0],
    }));
    expect(projectSectionComponents([part])[0]!.dyn).toBeUndefined();
  }
  const other: LeadgenComponentNode = { type: "NumberInputQuestion", question_id: "q_other",
    props: { dyn: { slider_look: { value_shown: "hidden", track_thickness: "thick" } } } };
  expect(validateSectionContent({ components: [other] }).errors).toContainEqual(expect.objectContaining({
    path: "components[0].props.dyn.slider_look",
  }));
  expect(projectSectionComponents([other])[0]!.dyn).toBeUndefined();
});

it.each(["single", "stepper"] as const)("moves the %s engine readout into one themed pill and tracks both ends", async type => {
  const format = type === "stepper" ? { number_format: "money" } : undefined;
  const page = await visit(slider(type, { ...format, value_shown: "bubble_over_handle" }), slider(type, format, "reference"));
  const host = page.host(), reference = page.host("reference");
  const rail = host.querySelector(".lg-range-input")!, referenceRail = reference.querySelector(".lg-range-input")!;
  const pill = host.querySelector(".lg-range-handle-value");
  expect(pill).not.toBeNull();
  expect(host.querySelectorAll(".lg-range-value,.lg-range-handle-value").filter(el => !el.hidden)).toEqual([pill]);
  const row = pill!.closest(".l1-slider-bubble-row");
  expect(row?.parentNode).toBe(host);
  expect(host.children[host.children.indexOf(row!) + 1]).toBe(host.querySelector(".lg-range-track"));
  async function check(value: number) {
    await page.paint();
    expect(pill!.textContent).toBe(reference.querySelector(".lg-range-value")!.textContent);
    expect([rail.getAttribute("aria-valuenow"), rail.getAttribute("aria-valuetext")]).toEqual([String(value), pill!.textContent]);
    const width = host.querySelector(".lg-range-fill")!.style.width;
    expect(width).toBe(Math.round(value / 100) + "%");
    expect(host.style["--l1-slider-position"] + "%").toBe(width);
  }
  await check(1250);
  rail.fire("pointerdown", { pointerId: 1, button: 0, buttons: 1 } as Partial<ReturnType<MiniNode["fire"]>>);
  for (const value of [0, 5000, 10000]) {
    move(rail, value);
    move(referenceRail, value);
    await check(value);
    expect(page.answers().amount).toBe(String(value));
  }
  rail.fire("pointerup", { pointerId: 1 } as Partial<ReturnType<MiniNode["fire"]>>);
  if (type === "stepper") {
    for (const el of [host, reference]) el.querySelector('[data-lg-step="dec"]')!.click();
    await check(9750);
  }
  const css = page.document.head!.textContent;
  expect(css).toContain(".l1-slider-bubble-row::before{flex-grow:var(--l1-slider-position)}");
  expect(css).toContain(".l1-slider-bubble-row::after{flex-grow:calc(100 - var(--l1-slider-position))}");
  const pillRule = css.match(/\.l1-slider-bubble-row>\.lg-range-value\.lg-range-handle-value\{([^}]*)\}/)![1]!;
  expect(pillRule).toContain("max-width:100%");
  expect(pillRule).toContain("overflow-wrap:anywhere");
  expect(pillRule).toContain("var(--lg-dyn-role-button_primary_bg");
  expect(pillRule).toContain("var(--lg-dyn-role-button_primary_text");
});

it.each(["dual_range", "from_to"] as const)("keeps the two native %s pills and their clamped values", async type => {
  const page = await visit(slider(type, { value_shown: "bubble_over_handle", number_format: "compact" }));
  const host = page.host(), rails = host.querySelectorAll(".lg-range-input");
  const pills = host.querySelectorAll(".lg-range-handle .lg-range-handle-value");
  expect(pills).toHaveLength(2);
  expect(host.querySelectorAll(".lg-range-value,.lg-range-handle-value")).toEqual(pills);
  expect(host.classList.contains("l1-slider-bubbles")).toBe(true);
  expect(page.document.head!.textContent).toContain(".lg-range-handle .lg-range-handle-value{top:auto;bottom:");
  move(rails[0]!, 5000);
  move(rails[1]!, 750);
  await page.paint();
  expect(rails.map(rail => rail.getAttribute("aria-valuenow"))).toEqual(["5000", "5250"]);
  expect(rails.map(rail => rail.getAttribute("aria-valuetext"))).toEqual(pills.map(pill => pill.textContent));
  expect(pills.every(pill => !pill.hidden)).toBe(true);
  expect(page.answers()).toEqual({ amount_min: "5000", amount_max: "5250" });
});

it.each(["single", "stepper", "dual_range", "from_to"] as const)("hides the %s readouts and keeps the accessible value live", async type => {
  const page = await visit(slider(type, { value_shown: "hidden", number_format: "money" }));
  const host = page.host(), rails = host.querySelectorAll(".lg-range-input");
  const labels = host.querySelectorAll(".lg-range-value,.lg-range-handle-value");
  expect(labels).toHaveLength(rails.length);
  expect(labels.every(label => label.hidden)).toBe(true);
  const control = type === "from_to" ? host.querySelector(".lg-range-from")! : rails[0]!;
  const value = type === "from_to" ? 3333 : 5000;
  move(control, value);
  await page.paint();
  expect(control.hidden).toBe(false);
  expect(rails[0]!.getAttribute("aria-valuenow")).toBe(String(value));
  expect(rails[0]!.getAttribute("aria-valuetext")).toBe(type === "from_to" ? "$3,333.00" : "$5,000.00");
  expect(rails.map(rail => rail.getAttribute("aria-valuetext"))).toEqual(labels.map(label => label.textContent));
  expect(host.querySelector(".lg-range-minmax")!.hidden).toBe(false);
});

it.each([["single", "thin", 0.5], ["stepper", "thick", 2], ["dual_range", "thin", 0.5], ["from_to", "thick", 2]] as const)(
  "scales only the %s track to %s relative to its theme", async (type, thickness, factor) => {
    const page = await visit(slider(type, { track_thickness: thickness }), slider(type, undefined, "reference"));
    const host = page.host(), reference = page.host("reference");
    const track = host.querySelector(".lg-range-track")!;
    expect(track.style["--l1-track-height"]).toBe("14px");
    expect(track.style.height).toBe("calc(var(--l1-track-height) * " + factor + ")");
    for (const selector of [".lg-range-handle", ".lg-range-fill", ".lg-range-input"]) {
      expect(JSON.stringify(host.querySelector(selector)!.style)).toBe(JSON.stringify(reference.querySelector(selector)!.style));
    }
    move(host.querySelector(".lg-range-input")!, 5000);
    await page.paint();
    expect(host.querySelector(".lg-range-input")!.getAttribute("aria-valuenow")).toBe("5000");
  },
);

it.each(["bubble_over_handle", "hidden"])("ignores %s and thickness on the radial dial", async value_shown => {
  const page = await visit(slider("radial", { value_shown, track_thickness: "thick" }), slider("radial", undefined, "reference"));
  const host = page.host(), reference = page.host("reference");
  expect(host.querySelector(".lg-range-track")).toBeNull();
  for (const el of [host, reference]) move(el.querySelector(".lg-range-input")!, 5000);
  await page.paint();
  expect(host.querySelector(".lg-range-value")!.textContent).toBe("£5,000");
  expect(host.querySelector(".lg-range-radial-outer")!.innerHTML).toBe(reference.querySelector(".lg-range-radial-outer")!.innerHTML);
  expect(host.querySelector(".lg-range-radial-outer")!.style["--lg-deg"]).toBe("180deg");
  expect(host.querySelector(".lg-range-input")!.getAttribute("aria-valuetext")).toBeNull();
  expect(page.document.head!.textContent).not.toContain(".l1-slider-bubble-row");
});

it("serves identical defaults and leaves every unstyled slider alone beside a styled one", async () => {
  const types = ["single", "stepper", "dual_range", "from_to", "radial"] as const;
  const plain = types.map(type => slider(type, undefined, type));
  for (const look of [{ value_shown: "big_above" }, { track_thickness: "medium" }, { value_shown: "big_above", track_thickness: "medium" }]) {
    const defaults = types.map(type => slider(type, look, type));
    expect(render(defaults)).toBe(render(plain));
    expect(configFor(defaults)).toEqual(configFor(plain));
    expect(packsFor(configFor(defaults))).toEqual({ first: [], later: [] });
  }
  const classic = await visit(...plain);
  const mixed = await visit(...plain, slider("single", { value_shown: "bubble_over_handle", track_thickness: "thick" }, "other"));
  const state = (host: MiniNode) => [host.innerHTML, ...[host, ...host.all()].map(el => JSON.stringify(el.style))];
  for (const type of types) {
    expect(state(mixed.host(type))).toEqual(state(classic.host(type)));
    for (const page of [classic, mixed]) {
      move(page.host(type).querySelector(".lg-range-input")!, 750);
      await page.paint();
      const field = type === "dual_range" || type === "from_to" ? type + "_min" : type;
      expect(page.answers()[field]).toBe("750");
    }
    expect(state(mixed.host(type))).toEqual(state(classic.host(type)));
  }
});
