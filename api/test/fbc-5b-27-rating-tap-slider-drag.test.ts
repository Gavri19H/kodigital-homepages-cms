import { readFileSync } from "node:fs";
import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type DynamicComponentNode, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import { BUTTON_DOS, type ButtonAction } from "../src/public/leadgen/dynamic/l4/shared/types";
import * as l6 from "../src/public/leadgen/dynamic/l6";
import { ratingDef } from "../src/public/leadgen/dynamic/l6/rating";
import * as l7 from "../src/public/leadgen/dynamic/l7";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const fixture = new URL("./fixtures/leadgen-legacy-pin/legacy-variant-preview.json", import.meta.url);
const { config: legacy } = JSON.parse(readFileSync(fixture, "utf8")) as { config: LeadgenPublicConfig };
let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l1, l4, l6, l7]);
  assets = await buildDynamicRuntime(); // In memory, including this checkout's pack sources.
});
afterAll(__resetDynamicRegistryForTests);

const link = { do: "link", links: { ios: "/reviews-ios", other: "/reviews" }, new_tab: true } satisfies ButtonAction;
const popup = { do: "popup_open", popup: "details" } satisfies ButtonAction;
function rating(action?: object): LeadgenComponentNode {
  const node: DynamicComponentNode = {
    type: "Rating", question_id: "review",
    props: { stars: 4.5, colour: "accent", show: "stars", ...(action && { dyn: { button_action: action } }) },
  };
  return node as LeadgenComponentNode;
}

type SliderType = "single" | "stepper" | "from_to" | "dual_range" | "radial";
function slider(sliderType: SliderType, motion?: string): LeadgenComponentNode {
  return {
    type: "NumberRangeQuestion", question_id: "amount", question_key: "chosen_budget", internal_field: "budget",
    props: { slider_type: sliderType, min: 1000, max: 11000, step: 1, currency_affix: true, currency: "£",
      ...(motion !== undefined && { dyn: { slider_look: { while_dragging: motion } } }) },
  };
}
const render = (parts: LeadgenComponentNode[]) => renderSectionComponents(parts, defaultFunnelDesign);
function configFor(parts: LeadgenComponentNode[], withPopup = false): LeadgenPublicConfig {
  return { ...legacy, sections: (withPopup ? ["start", "details"] : ["start"]).map((id, index) => ({
    ...legacy.sections[0]!, section_index: index, section_public_id: id,
    components: index === 0 ? projectSectionComponents(parts) : [],
    ...(id === "details" && { display_mode: "popup" }),
  })) };
}

// The preview engine handles input, recording, rendering and pack dispatch. Only
// browser primitives are supplied here, including a clock that paints one frame at a time.
async function visit(parts: LeadgenComponentNode[], options: { popup?: boolean; reduced?: boolean } = {}) {
  const config = configFor(parts, options.popup);
  const sections = config.sections.map((s, i) => `<section data-lg-section data-lg-index="${i}" data-lg-section-id="${s.section_public_id}"${i ? " hidden" : ""}>${i ? "" : render(parts)}</section>`).join("");
  const document = miniDocument(`<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">${sections}</main><script id="lg-config" type="application/json">${JSON.stringify(config)}</script></body></html>`);
  document.readyState = "loading";
  Object.assign(document, {
    createComment: () => new MiniNode("#comment", 8),
    removeEventListener: document.root.removeEventListener.bind(document.root),
  });
  const root = document.getElementById("lg-funnel-root")!;
  Object.assign(root, {
    contains: (el: MiniNode) => el === root || root.all().includes(el),
    replaceChild(child: MiniNode, old: MiniNode) {
      const i = root.childNodes.indexOf(old);
      root.removeChild(old);
      root.childNodes.splice(i, 0, child);
      child.parentNode = root;
      return old;
    },
  });
  for (const el of document.root.all()) {
    Object.assign(el, {
      parentElement: el.parentNode, ownerDocument: document, type: el.getAttribute("type"),
      dataset: { lgDyn: el.getAttribute("data-lg-dyn") }, matches: (s: string) => el.closest(s) === el,
    });
    Object.assign(el.style, { setProperty(key: string, value: string) { el.style[key] = value; } });
  }
  let time = 0, nextFrame = 0;
  const frames = new Map<number, (time: number) => void>();
  const browser = {
    performance: { now: () => time },
    requestAnimationFrame(callback: (time: number) => void) { frames.set(++nextFrame, callback); return nextFrame; },
    cancelAnimationFrame(id: number) { frames.delete(id); },
    matchMedia: (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)" && !!options.reduced,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }),
    getComputedStyle: () => ({ getPropertyValue: (name: string) => name === "--lg-dyn-motion-ms" ? "160ms" : "" }),
    addEventListener: document.root.addEventListener.bind(document.root),
    removeEventListener: document.root.removeEventListener.bind(document.root),
  };
  const open = vi.fn(), dispatchEvent = vi.fn<(event: CustomEvent) => void>(), warn = vi.fn();
  const window = { ...browser, open, __LG_ENGINE__: undefined as { getAnswers(): Record<string, unknown> } | undefined };
  const sandbox = createContext({
    ...browser, window, document, location: new URL("https://preview.invalid/"), navigator: { userAgent: "iPhone", platform: "", maxTouchPoints: 1 },
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, CSS: { escape: String },
    Event, CustomEvent, URLSearchParams, dispatchEvent, setTimeout: vi.fn(), clearTimeout: vi.fn(), console: { ...console, warn },
  });
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  const packs = packsFor(config);
  for (const pack of [...packs.first, ...packs.later]) runInContext(assets.packs[pack]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(root.getAttribute("data-lg-ready")).toBe("1");
  expect(warn.mock.calls).toEqual([]);
  return {
    document, open, moments: () => dispatchEvent.mock.calls.map(([event]) => [event.type, event.detail]),
    answers: () => window.__LG_ENGINE__!.getAnswers(),
    frame() {
      time += 8;
      for (const [id, draw] of [...frames]) if (frames.delete(id)) draw(time);
      expect(warn.mock.calls).toEqual([]);
    },
  };
}

it("publishes only the Rating's link and pop-up choices through the Button settings and validator", () => {
  for (const action of [link, popup]) {
    const node = rating(action), config = configFor([node]);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(config.sections[0]!.components[0]!.dyn).toEqual({ button_action: action });
    expect(packsFor(config).first).toContain("l4");
  }
  for (const action of [...BUTTON_DOS.filter(op => op !== "link" && op !== "popup_open"), "nothing", "unknown"]) {
    const node = rating({ do: action });
    expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.button_action.do", code: "invalid_button_action",
    }));
    expect(projectSectionComponents([node])[0]!.dyn).toBeUndefined();
  }
  for (const [action, field] of [[{ do: "link", links: {} }, "links.other"], [{ do: "popup_open" }, "popup"]] as const) {
    const node = rating(action);
    expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.button_action." + field,
    }));
    expect(projectSectionComponents([node])[0]!.dyn).toBeUndefined();
  }
});

it("taps a rendered Rating star to open the Button's platform link and emit button_tapped once", async () => {
  const page = await visit([rating(link)]);
  const host = page.document.querySelector('[data-lg-dyn-id="review"]')!;
  expect(host.getAttribute("role")).toBe("button");
  expect(host.getAttribute("tabindex")).toBe("0");
  const label = host.querySelector(".lg-dyn-rating")!.getAttribute("aria-label");
  expect(label).toBe("4.5 out of 5 stars");
  host.querySelector('[data-lg-rating-star="half"]')!.click();
  expect(page.open.mock.calls).toEqual([["/reviews-ios", "_blank", "noopener"]]);
  expect(page.moments()).toEqual([
    ["app_link_opened", { platform: "ios", url: "/reviews-ios" }],
    ["button_tapped", expect.objectContaining({ section: "start", part: "review", action: "link", label })],
  ]);
});

it.each([[link, "Open a link"], [popup, "Open a pop-up"]] as const)("names an avatar-only Rating from its %j action", async (action, name) => {
  const node = rating(action);
  node.props = { ...node.props, show: "avatar", avatar: { letter: "R" } };
  const page = await visit([node], { popup: action.do === "popup_open" });
  const host = page.document.querySelector('[data-lg-dyn-id="review"]')!;
  const graphic = host.querySelector(".lg-dyn-rating")!;
  expect(graphic.getAttribute("aria-label")).toBeNull();
  expect(graphic.querySelector("[data-lg-rating-avatar]")!.getAttribute("aria-hidden")).toBe("true");
  expect(host.getAttribute("role")).toBe("button");
  expect(host.getAttribute("aria-label")).toBe(name);
});

it.each(["Enter", " "])("opens the chosen pop-up once from the Rating with key %j", async key => {
  const page = await visit([rating(popup)], { popup: true });
  const host = page.document.querySelector('[data-lg-dyn-id="review"]')!;
  const details = page.document.querySelector('[data-lg-section-id="details"]')!;
  expect(details.hidden).toBe(true);
  expect(host.fire("keydown", { key: "ArrowDown" }).defaultPrevented).toBe(false);
  expect(host.fire("keydown", { key }).defaultPrevented).toBe(true);
  host.fire("keyup", { key });
  expect(details.hidden).toBe(false);
  expect(details.parentNode).toBe(page.document.querySelector('[role="dialog"][data-lg-dyn-popup-open]'));
  expect(page.moments()).toEqual([
    ["button_tapped", expect.objectContaining({ section: "start", part: "review", action: "popup_open" })],
    ["popup_shown", expect.objectContaining({ popup: "details", source: "button" })],
  ]);
});

it("leaves a Rating with Nothing as rendered, even beside a tappable Rating", async () => {
  const plain = rating();
  expect(packsFor(configFor([plain])).first).not.toContain("l4");
  const original = miniDocument(render([plain])).querySelector('[data-lg-dyn-id="review"]')!;
  expect(original.innerHTML).toBe(miniDocument(ratingDef.renderServer!(plain)).root.innerHTML);
  const page = await visit([plain, { ...rating(link), question_id: "other" }]);
  const host = page.document.querySelector('[data-lg-dyn-id="review"]')!;
  expect(host.attrs).toEqual(original.attrs);
  expect(host.innerHTML).toBe(original.innerHTML);
  host.querySelector(".lg-dyn-rating")!.click();
  host.fire("keydown", { key: "Enter" });
  expect(page.moments()).toEqual([]);
  expect(page.open).not.toHaveBeenCalled();
});

it("saves the two drag motions on Sliders and rejects an unknown motion or a different part", () => {
  for (const motion of ["number_counts", "handle_grows"]) {
    const node = slider("single", motion), config = configFor([node]);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(config.sections[0]!.components[0]!.dyn).toEqual({ slider_look: { while_dragging: motion } });
    // contract L5b-INT4-1 (pack split), L5b-INT4-1: slider looks draw in l1-slider.
    expect(packsFor(config).first).toContain("l1-slider");
  }
  const wrong = slider("single", "bounce");
  expect(validateSectionContent({ components: [wrong] }).errors).toContainEqual(expect.objectContaining({
    path: "components[0].props.dyn.slider_look.while_dragging",
  }));
  expect(projectSectionComponents([wrong])[0]!.dyn).toBeUndefined();
  const wrongPart = { ...rating(), props: { dyn: { slider_look: { while_dragging: "number_counts" } } } };
  expect(validateSectionContent({ components: [wrongPart] }).errors).toContainEqual(expect.objectContaining({
    path: "components[0].props.dyn.slider_look",
  }));
  expect(projectSectionComponents([wrongPart])[0]!.dyn).toBeUndefined();
});

// Use real native input events on the rails. The radial dial instead drives
// the engine's pointer listener and changes its hidden range directly.
const pointer = (el: MiniNode, type: string, x = 50, y = 0, buttons = type === "pointerup" || type === "pointercancel" ? 0 : 1) => el.fire(type, {
  type, pointerId: 1, button: 0, buttons, clientX: x, clientY: y,
} as Parameters<MiniNode["fire"]>[1]);
const move = (input: MiniNode, value: number) => { input.value = String(value); input.fire("input"); };
type Page = Awaited<ReturnType<typeof visit>>;
function paint(page: Page, label: MiniNode, answers: Record<string, string>, frames = 60, format = /^£(\d{1,3}(?:,\d{3})*)$/): number[] {
  return Array.from({ length: frames }, () => {
    page.frame();
    expect(page.answers()).toEqual(answers);
    const match = format.exec(label.textContent);
    expect(match, label.textContent).not.toBeNull();
    return Number(match![1]!.replaceAll(",", ""));
  });
}
function expectCount(values: number[], from: number, to: number): void {
  expect(values.some(v => v > Math.min(from, to) && v < Math.max(from, to))).toBe(true);
  expect(values.at(-1)).toBe(to);
  expect(values).toEqual([...values].sort((a, b) => from < to ? a - b : b - a));
}

it.each(["single", "stepper"] as const)("counts the %s readout after engine paint and retargets from the visible number on reversal", async type => {
  const page = await visit([slider(type, "number_counts")]);
  const input = page.document.querySelector(".lg-range-input")!, label = page.document.querySelector(".lg-range-value")!;
  pointer(input, "pointerdown");
  move(input, 9000);
  expect([label.textContent, input.getAttribute("aria-valuenow"), page.answers()]).toEqual(["£9,000", "9000", { budget: "9000" }]);
  // Reverse before the first animation arrives. The lower target must take
  // over from the last painted readout, never from the previous destination.
  let shown = 1000;
  for (let i = 0; i < 30 && shown <= 1500; i++) shown = paint(page, label, { budget: "9000" }, 1)[0]!;
  expect(shown).toBeGreaterThan(1500);
  expect(shown).toBeLessThan(9000);
  move(input, 1000);
  expect([label.textContent, input.getAttribute("aria-valuenow"), page.answers()]).toEqual(["£1,000", "1000", { budget: "1000" }]);
  const down = paint(page, label, { budget: "1000" });
  expect(Math.max(...down)).toBeLessThanOrEqual(shown);
  expectCount(down, shown, 1000);
  pointer(input, "pointerup");
  // A key changes the native range through input, without a pointer gesture.
  move(input, 5000);
  expect(new Set(paint(page, label, { budget: "5000" }))).toEqual(new Set([5000]));
  if (type === "stepper") {
    page.document.querySelector('[data-lg-step="inc"]')!.click();
    expect(new Set(paint(page, label, { budget: "5001" }))).toEqual(new Set([5001]));
  }
});

it.each(["dual_range", "from_to"] as const)("counts each %s pill to its recorded, clamped value", async type => {
  const page = await visit([slider(type, "number_counts")]);
  const rails = page.document.querySelectorAll(".lg-range-input"), pills = page.document.querySelectorAll(".lg-range-handle-value");
  pointer(rails[0]!, "pointerdown");
  move(rails[0]!, 7000);
  expect([pills[0]!.textContent, page.answers()]).toEqual(["£7,000", { budget_min: "7000" }]);
  expectCount(paint(page, pills[0]!, { budget_min: "7000" }), 1000, 7000);
  expect(pills[1]!.textContent).toBe("£11,000");
  pointer(rails[0]!, "pointerup");
  pointer(rails[1]!, "pointerdown");
  move(rails[1]!, 2000); // The engine clamps the crossing upper thumb one step above the lower.
  const answers = { budget_min: "7000", budget_max: "7001" };
  expect([pills[1]!.textContent, rails[1]!.value, page.answers()]).toEqual(["£7,001", "7001", answers]);
  expectCount(paint(page, pills[1]!, answers), 11000, 7001);
  expect(pills[0]!.textContent).toBe("£7,000");
  if (type === "from_to") expect(page.document.querySelector(".lg-range-to")!.value).toBe("7001");
});

it("keeps counting while the pointer supplies a new target on every frame", async () => {
  const page = await visit([slider("single", "number_counts")]);
  const input = page.document.querySelector(".lg-range-input")!, label = page.document.querySelector(".lg-range-value")!;
  pointer(input, "pointerdown");
  const visible: number[] = [];
  for (let target = 2000; target <= 10000; target += 1000) {
    move(input, target);
    expect(input.getAttribute("aria-valuenow")).toBe(String(target));
    const painted = paint(page, label, { budget: String(target) }, 1)[0]!;
    expect(painted).toBeLessThan(target);
    visible.push(painted);
  }
  expect(visible.at(-1)).toBeGreaterThan(1000);
  expect(visible).toEqual([...visible].sort((a, b) => a - b));
  pointer(input, "pointerup");
  expect(paint(page, label, { budget: "10000" }).at(-1)).toBe(10000);
  expect(input.getAttribute("aria-valuenow")).toBe("10000");
});

it("counts fractional steps through zero with a letter prefix and only the slider's internal field", async () => {
  const node = slider("single", "number_counts");
  delete node.question_key;
  node.props = { ...node.props, min: -0.125, max: 1, step: 0.125, currency: "USD" };
  const page = await visit([node]);
  const input = page.document.querySelector(".lg-range-input")!, label = page.document.querySelector(".lg-range-value")!;
  expect(label.textContent).toBe("USD-0.125");
  pointer(input, "pointerdown");
  for (const [from, to] of [[-0.125, 0], [0, 0.125]] as const) {
    const recorded = String(to);
    move(input, to);
    expect([label.textContent, input.getAttribute("aria-valuenow"), page.answers()]).toEqual(["USD" + recorded, recorded, { budget: recorded }]);
    expectCount(paint(page, label, { budget: recorded }, 60, /^USD(-?\d+(?:\.\d+)?)$/), from, to);
    expect([label.textContent, input.value, input.getAttribute("aria-valuenow")]).toEqual(["USD" + recorded, recorded, recorded]);
  }
});

it("keeps the latest keyboard value when another press arrives before the previous count's next frame", async () => {
  const page = await visit([slider("single", "number_counts")]);
  const input = page.document.querySelector(".lg-range-input")!, label = page.document.querySelector(".lg-range-value")!;
  pointer(input, "pointerdown");
  move(input, 9000);
  const shown = paint(page, label, { budget: "9000" }, 2).at(-1)!;
  expect(shown).toBeGreaterThan(1000);
  expect(shown).toBeLessThan(9000);
  pointer(input, "pointerup");
  move(input, 3333);
  expect(label.textContent).toBe("£3,333");
  pointer(input, "pointerdown"); // No change to the rail in this gesture.
  expect(new Set(paint(page, label, { budget: "3333" }))).toEqual(new Set([3333]));
  expect(input.getAttribute("aria-valuenow")).toBe("3333");
});

it("counts the radial centre on a real ring drag while the arc and stored answer update immediately", async () => {
  const page = await visit([slider("radial", "number_counts")]);
  const dial = page.document.querySelector(".lg-range-radial-outer")!, label = dial.querySelector(".lg-range-value")!;
  pointer(dial, "pointerdown");
  pointer(page.document.root, "pointermove", 100, 10);
  expect([dial.style["--lg-deg"], label.textContent, page.answers()]).toEqual(["90deg", "£3,500", { budget: "3500" }]);
  expectCount(paint(page, label, { budget: "3500" }), 1000, 3500);
});

it.each(["handle_grows", "number_counts"])("releases radial %s when the pointer returns with its button already up", async motion => {
  const page = await visit([slider("radial", motion)]);
  const dial = page.document.querySelector(".lg-range-radial-outer")!, handle = dial.querySelector(".lg-range-radial-handle")!;
  const input = page.document.querySelector(".lg-range-input")!, label = dial.querySelector(".lg-range-value")!;
  const original = handle.className;
  pointer(dial, "pointerdown");
  pointer(page.document.root, "pointermove", 100, 10);
  expect(page.answers()).toEqual({ budget: "3500" });
  if (motion === "handle_grows") expect(handle.className).not.toBe(original);
  else expect(paint(page, label, { budget: "3500" }, 2).at(-1)).toBeLessThan(3500);
  pointer(page.document.root, "pointermove", 50, 20, 0);
  expect(handle.className).toBe(original);
  // The engine now treats the native keyboard edit as a fresh, immediate value.
  move(input, 7500);
  expect(input.getAttribute("aria-valuenow")).toBe("7500");
  expect(new Set(paint(page, label, { budget: "7500" }))).toEqual(new Set([7500]));
});

it.each(["single", "stepper", "dual_range", "from_to", "radial"] as const)("grows just the pressed %s handle until release or cancel outside the slider", async type => {
  const page = await visit([slider(type, "handle_grows")]);
  const handles = page.document.querySelectorAll(".lg-range-handle,.lg-range-radial-handle");
  const targets = page.document.querySelectorAll(type === "radial" ? ".lg-range-radial-outer" : ".lg-range-input");
  const original = handles.map(h => h.className);
  expect(handles).toHaveLength(type === "dual_range" || type === "from_to" ? 2 : 1);
  for (const [i, target] of targets.entries()) {
    for (const end of ["pointerup", "pointercancel"]) {
      pointer(target, "pointerdown");
      const added = handles[i]!.className.split(" ").find(name => !original[i]!.split(" ").includes(name));
      expect(added).toBeDefined();
      const styles = page.document.querySelectorAll("style").map(el => el.textContent).join("\n");
      expect(styles).toContain("." + added);
      expect(styles).toMatch(/scale\s*[:(]\s*(?:1\.\d*[1-9]|[2-9])/);
      if (handles.length === 2) expect(handles[1 - i]!.className).toBe(original[1 - i]);
      pointer(page.document.body!, end);
      expect(handles.map(h => h.className)).toEqual(original);
    }
  }
  expect(page.answers()).toEqual({});
});

it.each(["number_counts", "handle_grows"])("honours reduced motion for %s during the whole drag", async motion => {
  const page = await visit([slider("single", motion)], { reduced: true });
  const input = page.document.querySelector(".lg-range-input")!, label = page.document.querySelector(".lg-range-value")!;
  const handle = page.document.querySelector(".lg-range-handle")!, original = handle.className;
  pointer(input, "pointerdown");
  move(input, 7777);
  expect(handle.className).toBe(original);
  expect([label.textContent, page.answers()]).toEqual(["£7,777", { budget: "7777" }]);
  expect(new Set(paint(page, label, { budget: "7777" }))).toEqual(new Set([7777]));
  pointer(input, "pointerup");
  expect(handle.className).toBe(original);
});

it.each([undefined, "none"])("keeps classic slider markup, pack selection and display for %s", async motion => {
  const node = slider("single", motion), config = configFor([node]);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(render([node])).toBe(render([slider("single")]));
  expect(usesDynamic(config)).toBe(false);
  expect(packsFor(config)).toEqual({ first: [], later: [] });
  const page = await visit([node]);
  const input = page.document.querySelector(".lg-range-input")!, label = page.document.querySelector(".lg-range-value")!;
  const handle = page.document.querySelector(".lg-range-handle")!, original = handle.className;
  pointer(input, "pointerdown");
  move(input, 3333);
  expect(handle.className).toBe(original);
  expect(new Set(paint(page, label, { budget: "3333" }))).toEqual(new Set([3333]));
});
