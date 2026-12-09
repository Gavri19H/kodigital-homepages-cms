import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { buildPublicConfig, toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { EVENT_VISUAL_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const design = getFunnelDesign();
const steps = ["Review", "Prepare", "Finish"];
const loader = (settings: Record<string, unknown> = {}) => ({
  type: "LoadingSteps", question_id: "progress", props: { steps, ...settings },
});
const picture = (id: string, motion?: Record<string, unknown>) => ({
  type: "ImageBlock", question_id: id,
  props: { source: "media", logoMediaId: "pictures/walk.png", alt: "Walking trail", ...(motion && { dyn: { motion } }) },
});
type Part = { type: string; question_id: string; props: Record<string, unknown> };
const errors = (node: Part) => validateSectionContent({ components: [node] }).errors;
function publicConfig(nodes: Part[]) {
  const resolved = makeResolved(["main", "next"].map(public_id => ({ public_id, content_version: 1 })));
  resolved.quote.public_id = mintPublicId("quote");
  resolved.funnel.public_id = mintPublicId("funnel");
  resolved.variant.public_id = mintPublicId("funnel_variant");
  resolved.sections[0]!.section.content_json = JSON.stringify({ components: nodes });
  return buildPublicConfig(resolved, design);
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("projects each authored time in order, including fractional seconds and both limits", () => {
  const node = loader({ step_seconds: [60, 0.2, 1.375] });
  expect(errors(node)).toEqual([]);
  expect(toPublicComponent(node).props).toStrictEqual(node.props);
  expect(toPublicComponent(loader()).props).toStrictEqual({ steps });
  expect(renderComponent(node, design)).toBe(renderComponent(loader(), design));
});

it("reports a missing or extra time in plain language and keeps the other settings usable", () => {
  for (const step_seconds of [null, "1,2,3", [], [1, 2], [1, 2, 3, 4]]) {
    const node = loader({ step_seconds, look: "ring" });
    expect(errors(node)).toMatchObject([{
      path: "components[0].props.step_seconds", message: expect.stringMatching(/each step|per step/i),
    }]);
    expect(toPublicComponent(node).props).toStrictEqual({ steps, look: "ring" });
    expect(renderComponent(node, design)).toBe(renderComponent(loader({ look: "ring" }), design));
  }
});

it("rejects each non-numeric or out-of-range time without publishing a partial schedule", () => {
  for (const time of [null, "2", false, NaN, Infinity, -Infinity, 0, 0.199, 60.001]) {
    const node = loader({ step_seconds: [1, time, 3] });
    expect(errors(node)).toMatchObject([{
      path: "components[0].props.step_seconds[1]", message: expect.stringMatching(/0\.2.*60/),
    }]);
    expect(toPublicComponent(node).props).toStrictEqual({ steps });
  }
});

it("projects Slow zoom only for a Picture and keeps None equivalent to an absent setting", () => {
  const plain = picture("photo");
  const off = picture("photo", { picture_motion: "none" });
  const zoom = picture("photo", { picture_motion: "slow_zoom" });
  const other = { type: "TextBlock", question_id: "label", props: { text: "Ready", dyn: { motion: { picture_motion: "slow_zoom" } } } };
  for (const node of [plain, off, zoom, other]) expect(errors(node)).toEqual([]);
  expect(toPublicComponent(off)).toStrictEqual(toPublicComponent(plain));
  expect(renderComponent(off, design)).toBe(renderComponent(plain, design));
  expect(toPublicComponent(zoom).dyn?.motion).toEqual({ picture_motion: "slow_zoom" });
  expect(renderComponent(other, design)).toBe(renderComponent({ ...other, props: { text: "Ready" } }, design));
  const floatingLabel = { ...other, props: { text: "Ready", dyn: { motion: { picture_motion: "slow_zoom", loop: "float" } } } };
  expect(toPublicComponent(floatingLabel).dyn?.motion).toStrictEqual({ loop: "float" });
  for (const node of [plain, off, other, zoom]) {
    const config = publicConfig([node]);
    expect(usesDynamic(config)).toBe(node === zoom);
    expect(packsFor(config).first.includes("l5")).toBe(node === zoom);
  }
  for (const invalid of ["float", "gentle_float", true, null]) {
    const node = picture("photo", { picture_motion: invalid });
    expect(errors(node)).toMatchObject([{
      path: "components[0].props.dyn.motion.picture_motion", message: expect.stringMatching(/none.*slow zoom/i),
    }]);
    expect(toPublicComponent(node).dyn).toBeUndefined();
  }
  expect(toPublicComponent(picture("photo", { loop: "float", picture_motion: "none" })).dyn?.motion)
    .toStrictEqual({ loop: "float" });
});

// Run the delivered packs through the real boot, decoration and screen visibility hooks.
async function openPage(nodes: Part[]) {
  const config = publicConfig(nodes);
  const html = nodes.map(node => renderComponent(node, design)).join("");
  const doc = miniDocument(`<html><head></head><body><section data-lg-section data-lg-index="0">${html}</section>
    <section data-lg-section data-lg-index="1" hidden></section></body></html>`);
  const screens = doc.querySelectorAll("section");
  const animations: { target: MiniNode; frames: unknown }[] = [];
  for (const el of screens[0]!.all()) {
    Object.assign(el, {
      dataset: { lgDyn: el.getAttribute("data-lg-dyn") },
      dispatchEvent: (event: Event) => !el.fire(event.type).defaultPrevented,
      animate(frames: unknown) {
        animations.push({ target: el, frames });
        return { cancel() {} };
      },
    });
    Object.assign(el.style, { setProperty(name: string, value: string) { el.style[name] = value; } });
  }
  let current = 0;
  const browser = new EventTarget() as EventTarget & { __LG_DYN__: { c(name: "boot", engine: object): void } };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (key: string) => key === "--lg-dyn-motion-ms" ? "400ms" : "" }));
  vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: false }));
  vi.stubGlobal("requestAnimationFrame", (fn: (now: number) => void) => setTimeout(() => fn(performance.now()), 10));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.spyOn(console, "warn").mockImplementation((...args) => { throw new Error(args.join(" ")); });
  const { showPageSections } = await vi.importActual<{ showPageSections(el: MiniNode, indices: number[]): void }>(
    "../src/public/leadgen/runtime/render",
  );
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  const packs = packsFor(config).first;
  if (packs.includes("loading-steps")) await vi.importActual("../src/public/leadgen/dynamic/loading-steps/client/pack");
  if (packs.includes("l5")) await vi.importActual("../src/public/leadgen/dynamic/l5/client/pack");
  const finishes: number[] = [];
  screens[0]!.addEventListener(EVENT_VISUAL_FINISHED, () => finishes.push(performance.now()));
  browser.__LG_DYN__.c("boot", { config, current: () => current, sectionEl: (i: number) => screens[i] });
  await Promise.resolve();
  return {
    doc, animations, finishes,
    host: (id: string) => doc.querySelector(`[data-question-id="${id}"]`)!,
    values: () => doc.querySelectorAll('[role="progressbar"]').map(row => Number(row.getAttribute("aria-valuenow"))),
    popup: (event: string) => browser.dispatchEvent(new CustomEvent(event, { detail: { popup: "ask" } })),
    visit(index: number) { current = index; showPageSections(doc.root, [index]); },
  };
}

it("fills the 1, 2 and 3 second rows in sequence and finishes exactly once at six seconds", async () => {
  const page = await openPage([loader({ step_seconds: [1, 2, 3], steps_not_started: "hidden_until_their_turn", tick_appears: "fades" })]);
  const waiting = () => page.doc.querySelectorAll("li").map(item => item.hidden);
  const ticks = page.doc.querySelectorAll("[data-lg-step-status]");
  expect(waiting()).toEqual([false, true, true]);
  vi.advanceTimersByTime(500);
  expect(page.values()).toEqual([50, 0, 0]);
  vi.advanceTimersByTime(500);
  expect(page.values()).toEqual([100, 0, 0]);
  expect(waiting()).toEqual([false, false, true]);
  vi.advanceTimersByTime(1000);
  expect(page.values()).toEqual([100, 50, 0]);
  vi.advanceTimersByTime(1000);
  expect(page.values()).toEqual([100, 100, 0]);
  expect(waiting()).toEqual([false, false, false]);
  vi.advanceTimersByTime(1500);
  expect(page.values()).toEqual([100, 100, 50]);
  vi.advanceTimersByTime(1499);
  expect(page.finishes).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(page.values()).toEqual([100, 100, 100]);
  expect(ticks.map(el => el.textContent)).toEqual(["✓", "✓", "✓"]);
  expect(page.animations.filter(effect => ticks.includes(effect.target))).toEqual(ticks.map(target => ({
    target, frames: [{ opacity: 0 }, { opacity: 1 }],
  })));
  vi.advanceTimersByTime(6000);
  expect(page.finishes).toEqual([6000]);
});

it("pauses partway through the second time and resumes with the same time remaining", async () => {
  const page = await openPage([loader({ step_seconds: [1, 2, 3], pause_for_popup: true })]);
  vi.advanceTimersByTime(2000);
  page.popup("popup_shown");
  vi.advanceTimersByTime(5000);
  expect(page.values()).toEqual([100, 50, 0]);
  expect(page.finishes).toEqual([]);
  page.popup("popup_closed");
  vi.advanceTimersByTime(1000);
  expect(page.values()).toEqual([100, 100, 0]);
  vi.advanceTimersByTime(2999);
  expect(page.finishes).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(page.finishes).toEqual([11000]);
});

it("ticks the final fractional step on the frame that emits completion", async () => {
  const page = await openPage([loader({ steps: ["Prepare", "Finish"], step_seconds: [0.20007, 0.79993] })]);
  vi.advanceTimersByTime(1000);
  expect(page.finishes).toEqual([1000]);
  expect(page.values()).toEqual([100, 100]);
});

it.each([{}, { step_seconds: [1, 2] }])("uses the four-second fallback and cancels on leave for %j", async settings => {
  const page = await openPage([loader(settings)]);
  vi.advanceTimersByTime(6000);
  expect(page.values()).toEqual([100, 50, 0]);
  expect(page.finishes).toEqual([]);
  page.visit(1);
  vi.advanceTimersByTime(6000);
  expect(page.finishes).toEqual([]);
});

const zoomingImage = '[data-lg-picture-zoom][data-lg-motion="done"] img';

it("leaves inactive Picture motion alone even when supplied directly to the motion pack", async () => {
  const { motionHooks } = await vi.importActual<{
    motionHooks: { decorateComponent(part: object, host: MiniNode): void };
  }>("../src/public/leadgen/dynamic/l5/client/motion");
  const text = { type: "TextBlock", question_id: "title", props: { text: "Ready" } };
  for (const [node, choice] of [[picture("photo"), "none"], [text, "slow_zoom"]] as const) {
    const doc = miniDocument(renderComponent(node, design));
    const before = doc.root.innerHTML;
    motionHooks.decorateComponent({ ...toPublicComponent(node), dyn: { motion: { picture_motion: choice } } },
      doc.querySelector("[data-component-type]")!);
    expect(doc.root.innerHTML).toBe(before);
  }
});

it("starts Slow zoom after the delayed entrance, resets on leave and replays alongside Float", async () => {
  const page = await openPage([
    picture("photo", { picture_motion: "slow_zoom", enter: "fade", start: "delay", delay_s: 0.5, loop: "float" }),
    picture("plain"), picture("off", { picture_motion: "none" }),
  ]);
  const photo = page.host("photo");
  const img = photo.querySelector("img")!;
  for (let visit = 0; visit < 2; visit++) {
    expect(page.doc.querySelector(zoomingImage)).toBeNull();
    vi.advanceTimersByTime(500);
    expect(photo.getAttribute("data-lg-motion")).toBe("in");
    vi.advanceTimersByTime(399);
    expect(page.doc.querySelector(zoomingImage)).toBeNull();
    vi.advanceTimersByTime(1);
    expect(page.doc.querySelectorAll(zoomingImage)).toEqual([img]);
    expect(photo.getAttribute("data-lg-loop")).toBe("float");
    vi.advanceTimersByTime(12000);
    expect(page.doc.querySelector(zoomingImage)).toBe(img);
    page.visit(1);
    expect(page.doc.querySelector(zoomingImage)).toBeNull();
    page.visit(0);
  }
  for (const id of ["plain", "off"]) {
    const original = miniDocument(renderComponent(picture(id), design)).querySelector(".lg-image-block")!;
    expect(page.host(id).attrs).toEqual(original.attrs);
    expect(page.host(id).innerHTML).toBe(original.innerHTML);
  }
});

it("installs clipping and the twelve-second scale only under the visitor's no-preference media query", async () => {
  const page = await openPage([picture("first", { picture_motion: "slow_zoom" }), picture("second", { picture_motion: "slow_zoom" })]);
  const sheets = page.doc.head!.querySelectorAll("style");
  expect(sheets).toHaveLength(1);
  const css = sheets[0]!.textContent.replace(/\s+/g, " ");
  const active = '[data-lg-picture-zoom][data-lg-motion="done"]';
  expect(css).toContain("from{transform:scale(1)}to{transform:scale(1.08)}");
  expect(css).toContain(`@media (prefers-reduced-motion: no-preference){ ${active}{overflow:clip} ` +
    `${active} :is(img,video){animation:lg-dyn-picture-zoom 12s linear forwards} }`);
});
