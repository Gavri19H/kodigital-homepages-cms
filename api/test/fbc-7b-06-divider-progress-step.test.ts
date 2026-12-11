import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const design = getFunnelDesign();
const spacer = (id: string, motion?: Record<string, unknown>, variant = "line") => ({
  type: "Spacer", question_id: id, props: { variant, ...(motion && { dyn: { motion } }) },
});
const progress = (id: string, props: Record<string, unknown> = {}) => ({
  type: "InPageProgress", question_id: id, props,
});
const answer = {
  type: "NumberInputQuestion", question_id: "amount", question_key: "chosen_step",
  internal_field: "step_number", answer_type: "number", props: { label: "Choose a step" },
};
const valueProps = { current_step_from: "value", current_step_value: "answer:chosen_step" };
const errors = (node: ReturnType<typeof progress>) => validateSectionContent({ components: [node] }).errors;
// Pack selection reads the public sections and quote settings from this fixture.
const pagePacks = (config: object) => packsFor(config as LeadgenPublicConfig);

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

it("validates the three Divider choices and delivers motion only for a stored override", () => {
  const plain = spacer("line");
  for (const line_draws of ["no", "left", "centre"]) {
    const node = spacer("line", { line_draws });
    expect(errors(node)).toEqual([]);
    const part = toPublicComponent(node);
    const packs = pagePacks({ sections: [{ components: [part] }] });
    if (line_draws === "no") {
      expect(part).toStrictEqual(toPublicComponent(plain));
      expect(renderComponent(node, design)).toBe(renderComponent(plain, design));
      expect(packs.first).not.toContain("l5");
    } else {
      expect(part.dyn?.motion).toStrictEqual({ line_draws });
      expect(packs.first).toContain("l5");
    }
  }
  const delayed = { start: "delay", delay_s: 0.25 };
  expect(toPublicComponent(spacer("line", { ...delayed, line_draws: "no" }))).toStrictEqual(toPublicComponent(spacer("line", delayed)));
  expect(toPublicComponent(spacer("gap", { ...delayed, line_draws: "left" }, "gap"))).toStrictEqual(toPublicComponent(spacer("gap", delayed, "gap")));
  for (const invalid of ["right", "center", true, 2, null, ["left"]]) {
    const node = spacer("line", { line_draws: invalid });
    expect(errors(node)).toMatchObject([{
      path: "components[0].props.dyn.motion.line_draws", message: expect.stringMatching(/no.*left.*centre/i),
    }]);
    expect(toPublicComponent(node).dyn).toBeUndefined();
  }
});

it("projects only the stored progress settings and accepts all four kinds of picked value", () => {
  const choices = [{}, { current_step_from: "screens" }, ...["answer:step", "ready:count", "calc:my-step", "timer:clock"].map(ref => ({
    look: "bar", current_step_from: "value", current_step_value: ref,
  }))];
  for (const props of choices) {
    const node = progress("meter", props);
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).props).toStrictEqual(props);
    expect(renderComponent(node, design)).toBe(renderComponent(progress("meter", "look" in props ? { look: props.look } : {}), design));
  }
});

it("reports an invalid source or missing or malformed value at the field the author must change", () => {
  // Slice P12: "A fixed step" is now a stored source (catalogue part-in-page-progress Current step), so it validates.
  expect(errors(progress("meter", { current_step_from: "fixed" }))).toEqual([]);
  for (const current_step_from of ["", true, 2, {}, null]) {
    const node = progress("meter", { current_step_from });
    expect(errors(node)).toMatchObject([{
      path: "components[0].props.current_step_from", message: expect.stringMatching(/where the visitor is.*value/i),
    }]);
    expect(toPublicComponent(node).props).toStrictEqual({});
  }
  for (const ref of [undefined, null, "step_number", "answer:", "other:step", 1, { var: "answer:step" }, ["answer:step"]]) {
    const node = progress("meter", { current_step_from: "value", ...(ref !== undefined && { current_step_value: ref }) });
    expect(errors(node)).toMatchObject([{
      path: "components[0].props.current_step_value", message: expect.stringMatching(/(?:pick|choose).*value/i),
    }]);
    expect(toPublicComponent(node).props).not.toHaveProperty("current_step_value");
  }
});

type Node = ReturnType<typeof progress> | typeof answer;
type Frame = { transform?: string; transformOrigin?: string };
type Runtime = { c(name: string, ...args: unknown[]): unknown; vars(ref: string): unknown };
const map = progressArea.project({ sections: {
  segments: [{ label: "Start", screens: ["first"] }, { label: "Details", screens: ["second"] }, { label: "Finish", screens: [] }],
  hide_unmapped: false, hide_on: [],
} })!;

async function openPage(nodes: Node[], options: { reduced?: boolean; withMap?: boolean } = {}) {
  const sections = [nodes, []].map((parts, i) => ({
    section_index: i, section_public_id: i === 0 ? "first" : "second", components: parts.map(node => toPublicComponent(node)),
  }));
  const config = { sections, ...(options.withMap && { dyn: { quote: { progress: map } } }) };
  const markup = nodes.map(node => renderComponent(node, design)).join("");
  const doc = miniDocument(`<html><head></head><body><section data-lg-section data-lg-index="0">${markup}</section>
    <section data-lg-section data-lg-index="1" hidden></section></body></html>`);
  const screens = doc.querySelectorAll("section");
  const calls = new Map<MiniNode, ReturnType<typeof recordAnimations>>();
  function recordAnimations() {
    return vi.fn((_frames: Frame[], _timing: { duration: number }) => ({ cancel: vi.fn() }));
  }
  for (const el of screens[0]!.all()) {
    Object.assign(el, {
      dataset: { lgDyn: el.getAttribute("data-lg-dyn") },
      dispatchEvent: (event: Event) => !el.fire(event.type).defaultPrevented,
    });
    Object.assign(el.style, { setProperty: (key: string, value: string) => { el.style[key] = value; } });
    const animate = recordAnimations();
    Object.assign(el, { animate });
    calls.set(el, animate);
  }
  const browser = new EventTarget() as EventTarget & { __LG_DYN__: Runtime };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("getComputedStyle", (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" }));
  const reduced = Object.assign(new EventTarget(), { matches: options.reduced === true });
  vi.stubGlobal("matchMedia", () => reduced);
  vi.spyOn(console, "warn").mockImplementation((...args) => { throw new Error(args.join(" ")); });
  const { showPageSections } = await vi.importActual<{
    showPageSections(root: MiniNode, indices: number[]): void;
  }>("../src/public/leadgen/runtime/render");
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  const delivery = pagePacks(config);
  if (delivery.first.includes("l5")) await vi.importActual("../src/public/leadgen/dynamic/l5/client/pack");
  if (delivery.first.includes("inpage-progress")) await vi.importActual("../src/public/leadgen/dynamic/inpage-progress/client/pack");
  let current = 0;
  const answers: Record<string, unknown> = { step_number: 2 };
  browser.__LG_DYN__.c("boot", { config, current: () => current, sectionEl: (i: number) => screens[i], answers: () => answers });
  await Promise.resolve();
  return {
    calls, reduced, runtime: browser.__LG_DYN__,
    host: (id: string) => screens[0]!.querySelector(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`)!,
    visit(index: number, visible = [index]) { current = index; showPageSections(doc.root, visible); },
    pick(value: unknown) {
      answers.step_number = value;
      browser.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: ["answer:chosen_step"] } }));
    },
  };
}

it.each(["left", "centre"])("draws the existing Divider span from the %s only at its scheduled start, once per visit", async direction => {
  const page = await openPage([spacer("line", { line_draws: direction, start: "delay", delay_s: 0.2, enter: "none" })]);
  const host = page.host("line");
  const line = host.querySelector("span")!;
  const animate = page.calls.get(line)!;
  for (let visit = 1; visit <= 2; visit++) {
    expect(host.getAttribute("data-lg-motion")).toBe("pending");
    vi.advanceTimersByTime(199);
    expect(animate).toHaveBeenCalledTimes(visit - 1);
    vi.advanceTimersByTime(1);
    expect(animate).toHaveBeenCalledTimes(visit);
    const [frames, timing] = animate.mock.lastCall!;
    expect(frames).toMatchObject([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }]);
    const origin = frames[0]!.transformOrigin ?? line.style.transformOrigin;
    expect(origin).toMatch(direction === "left" ? /^(?:left|0%)/ : /^(?:center|50%)/);
    expect(timing.duration).toBeGreaterThan(0);
    expect(page.calls.get(host)).not.toHaveBeenCalled();
    page.visit(0);
    vi.advanceTimersByTime(1000);
    expect(animate).toHaveBeenCalledTimes(visit);
    page.visit(1);
    expect(animate.mock.results[visit - 1]!.value.cancel).toHaveBeenCalledTimes(1);
    page.visit(0);
  }
});

it("cancels a pending draw on leave and leaves other spacers and dividers untouched", async () => {
  const page = await openPage([
    spacer("before", { enter: "fade", start: "delay", delay_s: 0.2 }),
    spacer("later", { line_draws: "left", start: "after_prev", delay_s: 0.3 }),
    spacer("plain"), spacer("off", { line_draws: "no" }), spacer("gap", { line_draws: "centre" }, "gap"),
  ]);
  vi.advanceTimersByTime(100);
  page.visit(1);
  vi.advanceTimersByTime(500);
  expect([...page.calls.values()].every(animate => animate.mock.calls.length === 0)).toBe(true);
  page.visit(0);
  const animate = page.calls.get(page.host("later").querySelector("span")!)!;
  vi.advanceTimersByTime(899);
  expect(animate).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(animate).toHaveBeenCalledTimes(1);
  page.reduced.matches = true;
  page.reduced.dispatchEvent(new Event("change"));
  expect(animate.mock.results[0]!.value.cancel).toHaveBeenCalledTimes(1);
  expect([...page.calls.values()].flatMap(animate => animate.mock.calls)).toHaveLength(1);
  expect(page.host("gap").hasAttribute("data-lg-motion")).toBe(false);
  for (const id of ["plain", "off"]) {
    expect(page.host(id).hasAttribute("data-lg-motion")).toBe(false);
    expect(page.host(id).innerHTML).toBe(miniDocument(renderComponent(spacer(id), design)).querySelector(".lg-spacer")!.innerHTML);
  }
});

it("leaves the full Divider line in place when the visitor requests reduced motion", async () => {
  const page = await openPage([spacer("line", { line_draws: "centre", start: "delay", delay_s: 0.2 })], { reduced: true });
  const line = page.host("line").querySelector("span")!;
  expect(line.getAttribute("style")).toContain("width:100%");
  vi.advanceTimersByTime(1000);
  expect(page.calls.get(line)).not.toHaveBeenCalled();
  expect(line.style.transform).toBeUndefined();
});

const marked = (host: MiniNode) => host.querySelectorAll('[aria-current="step"]')
  .map(item => item.querySelector("[data-lg-inpage-label]")!.textContent);

it("redraws each value-driven part on lg:dyn-vars while mapped parts follow the visitor's screen", async () => {
  const page = await openPage([answer, progress("mapped"), progress("where", { current_step_from: "screens" }),
    progress("chosen", { ...valueProps, look: "down_page" }), progress("calculated", { current_step_from: "value", current_step_value: "calc:other" }),
  ], { withMap: true });
  expect(marked(page.host("chosen"))).toEqual(["Details"]);
  const vertical = page.host("chosen").querySelector("[data-lg-inpage-progress]")!;
  Object.assign(vertical, { clientHeight: 20, scrollHeight: 70, scrollTop: 0 });
  vertical.querySelectorAll("li")[2]!.getBoundingClientRect = () => ({ top: 50, bottom: 70, left: 0, right: 100, width: 100, height: 20 });
  const base = page.runtime.vars;
  page.runtime.vars = ref => ref === "calc:other" ? 1 : base(ref);
  page.pick("3");
  expect(marked(page.host("chosen"))).toEqual(["Finish"]);
  expect(vertical).toHaveProperty("scrollTop", 50);
  expect(marked(page.host("calculated"))).toEqual(["Start"]);
  for (const id of ["mapped", "where"]) expect(marked(page.host(id))).toEqual(["Start"]);
  page.visit(1, [0, 1]);
  for (const id of ["mapped", "where"]) expect(marked(page.host(id))).toEqual(["Details"]);
  expect(marked(page.host("chosen"))).toEqual(["Finish"]);
});

it("shows all labels with no current step for an unusable value and recovers on the next valid answer", async () => {
  const page = await openPage([answer, progress("chosen", { ...valueProps, look: "bar" })], { withMap: true });
  const host = page.host("chosen");
  for (const value of [undefined, null, "", "  ", true, false, [], [2], {}, 0, -1, 4, 1.5, "2.3", "2nd", Infinity, NaN]) {
    page.pick(value);
    expect(marked(host)).toEqual([]);
    expect(host.querySelectorAll("li")).toHaveLength(3);
    expect(host.querySelector("ol")!.closest("[hidden]")).toBeNull();
    expect(host.querySelector("[data-lg-inpage-fill]")!.style.width).toBe("0%");
  }
  page.pick(1);
  expect(marked(host)).toEqual(["Start"]);
});
