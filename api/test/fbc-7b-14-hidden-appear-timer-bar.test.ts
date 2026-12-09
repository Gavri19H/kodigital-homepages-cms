import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent, type DynamicComponentNode, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { buildPublicConfig, toPublicComponent, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const design = getFunnelDesign();
const question = (id: string): LeadgenComponentNode => ({
  type: "TwoButtonYesNo", question_id: id, question_key: id, internal_field: id,
  answer_type: "boolean", props: { label: id },
});
function group(id: string, motion?: Record<string, unknown>): LeadgenComponentNode {
  return { type: "QuestionGrid", question_id: id, props: motion ? { dyn: { motion } } : {}, children: [
    question(id + "_first"),
    { ...question(id + "_next"), conditional: { when: id + "_first", op: "eq", value: true } },
  ] };
}
const timer = (id: string, mode?: unknown, look = "bar_empties") => ({
  type: "Timer", question_id: id, props: {
    timer_id: "t1", digits_look: look, ...(mode !== undefined && { bar_that_empties: mode }),
  },
});
const errors = (node: DynamicComponentNode) => validateSectionContent({ components: [node] }).errors;
const packs = (components: object[]) => packsFor({ sections: [{ components }] } as LeadgenPublicConfig).first;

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

it("accepts the three group choices and only publishes a reveal for a group that asks for one", () => {
  const plain = group("grid");
  for (const choice of ["none", "slide_down", "fade"]) {
    const node = group("grid", { hidden_question_appears: choice });
    expect(errors(node)).toEqual([]);
    const part = toPublicComponent(node);
    expect(packs([part]).includes("l5")).toBe(choice !== "none");
    if (choice === "none") expect(part).toEqual(toPublicComponent(plain));
    else expect(part.dyn?.motion).toEqual({ hidden_question_appears: choice });
    // A child's reveal does not put the whole grid into its pending entry state.
    expect(renderComponent(node, design)).toBe(renderComponent(plain, design));
  }
  const mixed = { enter: "fade_up", hidden_question_appears: "slide_down" };
  expect(toPublicComponent(group("grid", mixed)).dyn?.motion).toEqual(mixed);
  expect(renderComponent(group("grid", mixed), design)).toContain('data-lg-motion="pending"');
  const other = { ...question("outside"), props: { dyn: { motion: mixed } } };
  expect(toPublicComponent(other).dyn?.motion).toEqual({ enter: "fade_up" });
  for (const choice of ["slide", "", true, null]) {
    expect(errors(group("grid", { hidden_question_appears: choice }))).toMatchObject([{
      path: "components[0].props.dyn.motion.hidden_question_appears", message: expect.stringMatching(/none.*slide down.*fade/i),
    }]);
  }
});

it("validates the Timer bar choices on section save and preserves them in the visitor config", () => {
  for (const mode of [undefined, "smoothly", "second"]) {
    const node = timer("clock", mode);
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).props).toEqual(node.props);
  }
  for (const mode of ["seconds", "linear", false, null]) {
    const node = timer("clock", mode);
    expect(errors(node)).toMatchObject([{
      path: "components[0].props.bar_that_empties", message: expect.stringMatching(/smoothly.*each second/i),
    }]);
    expect(toPublicComponent(node).props).toEqual(timer("clock").props);
  }
});

type Host = MiniNode & { lgShow?: (shown: boolean) => void };
type Frame = { width?: string; height?: string; opacity?: number; overflow?: string };
function recordAnimation() {
  return vi.fn((_frames: Frame[], _options: { duration: number; easing: string }) => ({ cancel: vi.fn() }));
}
type Runtime = { c(hook: string, ...args: unknown[]): void; vars(ref: string): unknown };

async function prepare(nodes: DynamicComponentNode[], start = "screen") {
  const resolved = makeResolved([{ public_id: "screen", content_version: 1 }]);
  resolved.quote.public_id = mintPublicId("quote");
  resolved.funnel.public_id = mintPublicId("funnel");
  resolved.variant.public_id = mintPublicId("funnel_variant");
  resolved.sections[0]!.section.content_json = JSON.stringify({ components: nodes });
  const config = buildPublicConfig(resolved, design);
  const delivery = packsFor(config).first;
  const parts = config.sections[0]!.components;
  const { flattenGridChildren } = await vi.importActual<{
    flattenGridChildren(parts: PublicSectionComponent[]): PublicSectionComponent[];
  }>("../src/public/leadgen/runtime/state");
  const section = {
    ...config.sections[0]!,
    components: flattenGridChildren(parts),
    lgGrids: parts.filter(part => part.children),
  };
  config.sections = [section];
  config.dyn = { quote: { variables: { timers: [{ id: "t1", start, seconds: 4 }] } } };
  const doc = miniDocument("<html><head></head><body><section>" +
    nodes.map(node => renderComponent(node, design)).join("") + "</section></body></html>");
  const screen = doc.querySelector("section")!;
  const animations = new Map<MiniNode, ReturnType<typeof recordAnimation>>();
  for (const el of screen.all()) {
    const animate = recordAnimation();
    Object.assign(el, { animate, dataset: { lgDyn: el.getAttribute("data-lg-dyn") } });
    // Like the browser, a dependency-hidden block has no measurable height.
    Object.defineProperty(el, "scrollHeight", { get: () => el.hidden ? 0 : 72 });
    animations.set(el, animate);
  }
  const browser = new EventTarget() as EventTarget & { __LG_DYN__: Runtime };
  const reduced = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("matchMedia", () => reduced);
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (key: string) => key === "--lg-dyn-motion-ms" ? "250ms" : "" }));
  vi.spyOn(console, "warn").mockImplementation((...args) => { throw new Error(args.join(" ")); });
  const { applyComponentVisibility } = await vi.importActual<{
    applyComponentVisibility(el: MiniNode, changes: { question_id: string; visible: boolean }[]): void;
  }>("../src/public/leadgen/runtime/render");
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  if (delivery.includes("l5")) await vi.importActual("../src/public/leadgen/dynamic/l5/client/pack");
  if (delivery.includes("timer")) await vi.importActual("../src/public/leadgen/dynamic/timer/client/pack");
  const runtime = browser.__LG_DYN__;
  const values: Record<string, unknown> = { "timer:t1": 4 };
  const read = vi.fn((ref: string) => values[ref]);
  runtime.vars = read;
  return {
    animations, reduced, values, read, screen, browser,
    boot: () => runtime.c("boot", { config, current: () => 0, sectionEl: () => screen }),
    enter: () => runtime.c("screenEnter", 0, section, screen),
    leave: () => runtime.c("screenLeave", 0, section),
    host: (id: string) => screen.querySelector(`[data-lg-node="${id}"],[data-lg-question="${id}"]`)! as Host,
    show: (question_id: string, visible: boolean) => applyComponentVisibility(screen, [{ question_id, visible }]),
    fill: (id: string) => screen.querySelector(`[data-lg-dyn-id="${id}"]`)!.querySelector("[data-lg-timer-fill]")!,
    notify: () => browser.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: ["timer:t1"] } })),
  };
}

it.each(["slide_down", "fade"])("%s animates the whole child once per later reveal and chains its visibility hook", async mode => {
  const page = await prepare([group("grid", { hidden_question_appears: mode }), group("plain"), question("outside")]);
  const host = page.host("grid_next");
  expect(host.querySelector(".lg-label")).toBeTruthy();
  const animate = page.animations.get(host)!;
  const previous = vi.fn();
  host.lgShow = previous;
  host.hidden = true;
  page.boot();
  // The engine calls lgShow(true) before it removes hidden, including during screen entry.
  page.show("grid_next", true);
  expect(animate).not.toHaveBeenCalled();
  expect(previous).toHaveBeenCalledWith(true);
  page.show("grid_next", false);
  await Promise.resolve();
  expect(host.lgShow).not.toBe(previous);
  page.show("grid_next", true);
  page.show("grid_next", true);
  expect(animate).toHaveBeenCalledTimes(1);
  const [frames, timing] = animate.mock.lastCall!;
  expect(frames).toMatchObject([{ opacity: 0 }, { opacity: 1 }]);
  if (mode === "slide_down") {
    expect(frames.map(frame => frame.height)).toEqual(["0px", "72px"]);
  } else {
    expect(frames.every(frame => frame.height === undefined)).toBe(true);
  }
  expect(timing.duration).toBe(250);
  expect(page.screen.querySelector("[data-lg-motion]")).toBeNull();
  expect(page.host("plain_next").lgShow).toBeUndefined();
  expect(page.host("outside").lgShow).toBeUndefined();
  page.show("grid_next", false);
  expect(host.hidden).toBe(true);
  expect(animate.mock.results[0]!.value.cancel).toHaveBeenCalledOnce();
  expect(previous.mock.calls).toEqual([[true], [false], [true], [false]]);
  page.show("grid_next", true);
  expect(animate).toHaveBeenCalledTimes(2);
  page.leave();
  expect(host.lgShow).toBe(previous);
  expect(animate.mock.results[1]!.value.cancel).toHaveBeenCalledOnce();
  host.hidden = true;
  page.enter();
  page.show("grid_next", true);
  await Promise.resolve();
  expect(animate).toHaveBeenCalledTimes(2);
});

it("honours reduced motion on a reveal and when the preference changes mid-slide", async () => {
  const page = await prepare([group("grid", { hidden_question_appears: "slide_down" })]);
  page.boot();
  page.show("grid_next", false);
  await Promise.resolve();
  const host = page.host("grid_next");
  const animate = page.animations.get(host)!;
  page.reduced.matches = true;
  page.show("grid_next", true);
  expect(host.hidden).toBe(false);
  expect(animate).not.toHaveBeenCalled();
  page.show("grid_next", false);
  page.reduced.matches = false;
  page.show("grid_next", true);
  expect(animate).toHaveBeenCalledOnce();
  page.reduced.matches = true;
  page.reduced.dispatchEvent(new Event("change"));
  expect(animate.mock.results[0]!.value.cancel).toHaveBeenCalledOnce();
  expect(host.hidden).toBe(false);
});

it("reveals a question with an inherited layout rule and preserves the engine's caption visibility", async () => {
  const page = await prepare([question("enabled"), {
    type: "Stack", question_id: "holder", props: {}, conditional: { when: "enabled", op: "eq", value: true },
    children: [group("grid", { hidden_question_appears: "fade" })],
  }]);
  const control = page.host("grid_first");
  const block = control.closest(".lg-qgrid-q")!;
  expect(block.hasAttribute("data-lg-node")).toBe(false);
  const label = block.querySelector(".lg-label")!;
  Object.defineProperty(control, "previousElementSibling", { get: () => label });
  // Mini DOM leaves hidden-attribute mutation delivery to the test.
  const deliveries = new Map<MiniNode, () => void>();
  vi.stubGlobal("MutationObserver", class {
    target?: MiniNode;
    constructor(private deliver: () => void) {}
    observe(target: MiniNode) { this.target = target; deliveries.set(target, this.deliver); }
    disconnect() { if (this.target) deliveries.delete(this.target); }
  });
  page.boot();
  page.show("holder", false);
  page.show("grid_first", false);
  await Promise.resolve();
  expect(control.hidden && label.hidden).toBe(true);
  page.show("holder", true);
  page.show("grid_first", true);
  deliveries.get(control)?.();
  expect([control.hidden, label.hidden]).toEqual([false, false]);
  const animate = page.animations.get(block)!;
  expect(animate).toHaveBeenCalledOnce();
  page.show("grid_first", false);
  deliveries.get(control)?.();
  expect(control.hidden && label.hidden).toBe(true);
  expect(animate.mock.results[0]!.value.cancel).toHaveBeenCalledOnce();
  page.leave();
  expect(deliveries.size).toBe(0);
});

it.each([undefined, "smoothly"])("interpolates the %s bar between Values ticks while Each second holds its width", async mode => {
  const page = await prepare([timer("flow", mode), timer("steps", "second"), timer("digits", "smoothly", "boxes")]);
  page.boot();
  const flow = page.fill("flow");
  const steps = page.fill("steps");
  const smooth = page.animations.get(flow)!;
  expect(page.fill("digits")).toBeNull();
  for (let left = 4; left > 0; left--) {
    expect([flow.style.width, steps.style.width]).toEqual([`${left * 25}%`, `${left * 25}%`]);
    expect(smooth).toHaveBeenCalledTimes(5 - left);
    const [frames, timing] = smooth.mock.lastCall!;
    expect(frames).toMatchObject([{ width: `${left * 25}%` }, { width: `${(left - 1) * 25}%` }]);
    expect(timing).toMatchObject({ duration: 1000, easing: "linear" });
    vi.advanceTimersByTime(500);
    expect(steps.style.width).toBe(`${left * 25}%`);
    page.values["timer:t1"] = left - 1;
    vi.advanceTimersByTime(500);
    page.notify(); // A Values event and poll for the same tick must not restart the animation.
  }
  expect(page.animations.get(steps)).not.toHaveBeenCalled();
  expect(smooth).toHaveBeenCalledTimes(4);
  expect(smooth.mock.results[3]!.value.cancel).toHaveBeenCalledOnce();
  expect([flow.style.width, steps.style.width]).toEqual(["0%", "0%"]);
  expect(vi.getTimerCount()).toBe(0);
  page.read.mockClear();
  vi.advanceTimersByTime(3000);
  expect(page.read).not.toHaveBeenCalled();
});

it("holds a future timer full, catches up to its Values source, and discards a stale animation on boot", async () => {
  const page = await prepare([timer("clock")], "later");
  page.boot();
  const fill = page.fill("clock");
  const animate = page.animations.get(fill)!;
  page.notify();
  vi.advanceTimersByTime(2000);
  expect(fill.style.width).toBe("100%");
  expect(animate).not.toHaveBeenCalled();
  page.values["timer:t1"] = 1;
  page.notify();
  expect(fill.style.width).toBe("25%");
  expect(animate).toHaveBeenCalledOnce();
  expect(animate.mock.lastCall![0]).toMatchObject([{ width: "25%" }, { width: "0%" }]);
  page.values["timer:t1"] = 0;
  page.boot();
  expect(animate.mock.results[0]!.value.cancel).toHaveBeenCalledOnce();
  expect(fill.style.width).toBe("0%");
  expect(vi.getTimerCount()).toBe(0);
  page.values["timer:t1"] = 3;
  page.notify();
  expect(animate.mock.lastCall![0]).toMatchObject([{ width: "75%" }, { width: "50%" }]);
});

it("starts a price-list bar on the tap that starts Values and restarts it on another tap", async () => {
  const page = await prepare([timer("clock")], "@price_list");
  page.boot();
  const fill = page.fill("clock");
  const animate = page.animations.get(fill)!;
  vi.advanceTimersByTime(1000);
  expect(animate).not.toHaveBeenCalled();
  const tap = () => page.browser.dispatchEvent(new CustomEvent("button_tapped", { detail: { action: "price_list" } }));
  tap();
  expect(animate).toHaveBeenCalledOnce();
  expect(animate.mock.lastCall![0]).toMatchObject([{ width: "100%" }, { width: "75%" }]);
  page.values["timer:t1"] = 2;
  page.notify();
  expect(fill.style.width).toBe("50%");
  page.values["timer:t1"] = 4;
  tap();
  page.notify();
  expect(fill.style.width).toBe("100%");
  expect(animate.mock.lastCall![0]).toMatchObject([{ width: "100%" }, { width: "75%" }]);
});
