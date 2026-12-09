import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { renderTimer } from "../src/public/leadgen/dynamic/timer/render";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const part = (settings: Record<string, unknown>, index = 0) => ({
  type: "Timer", question_id: "clock_" + index, props: { timer_id: "t1", ...settings },
});
let runtimeJs: string;

beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  const { engine, packs } = await buildDynamicRuntime();
  runtimeJs = engine.js + "\n" + packs.timer!.js + "\nwindow.__LG_DYN__";
});
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
afterAll(() => { vi.unstubAllGlobals(); });

it("validates the catalogue choices through section save and projects only stored choices", () => {
  for (const digits_change of [undefined, "tick", "flip", "slide_down"]) {
    for (const last_minute of [undefined, "nothing", "turns_brand_colour", "pulses"]) {
      const node = part({ ...(digits_change && { digits_change }), ...(last_minute && { last_minute }) });
      expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
      expect(toPublicComponent(node).props).toStrictEqual(node.props);
    }
  }
  for (const invalid of ["other", "", false, 1, null]) {
    const node = part({ digits_change: invalid, last_minute: invalid });
    expect(validateSectionContent({ components: [node] }).errors).toMatchObject([
      { path: "components[0].props.digits_change", message: expect.stringMatching(/tick.*flip.*slide down/i) },
      { path: "components[0].props.last_minute", message: expect.stringMatching(/nothing.*turns brand colour.*pulses/i) },
    ]);
    expect(toPublicComponent(node).props).toEqual({ timer_id: "t1" });
  }
});

function openPage(settings: Record<string, unknown>[], total = 61, reduced = false) {
  const nodes = settings.map(part);
  const html = nodes.map(node => renderComponent(node, getFunnelDesign())).join("");
  const doc = miniDocument("<html><head></head><body><section>" + html + "</section></body></html>");
  const screen = doc.querySelector("section")!;
  for (const host of screen.querySelectorAll("[data-lg-dyn]")) Object.assign(host, { dataset: { lgDyn: "Timer" } });
  const matchMedia = (query: string) => ({ matches: reduced && query === "(prefers-reduced-motion: reduce)" });
  const window = Object.assign(new EventTarget(), { matchMedia });
  const warn = vi.fn();
  const runtime = runInNewContext(runtimeJs, { window, document: doc, HTMLElement: MiniNode, CSS: { escape: String },
    setInterval, clearInterval, matchMedia, console: { warn } });
  let remaining = total;
  runtime.vars = (ref: string) => ref === "timer:t1" ? remaining : undefined;
  const section = { section_public_id: "screen", components: nodes.map(node => toPublicComponent(node)) };
  const config = { sections: [section], dyn: { quote: { variables: { timers: [{ id: "t1", start: "screen", seconds: total }] } } } };
  const boot = () => runtime.c("boot", { config, sectionEl: () => screen, current: () => 0 });
  boot();
  expect(warn.mock.calls).toEqual([]);
  const notify = () => window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: ["timer:t1"] } }));
  return {
    doc, section, boot, notify, faces: screen.querySelectorAll("[data-lg-timer-digits]"),
    tick(seconds: number) { remaining = seconds; vi.advanceTimersByTime(1000); },
    jump(seconds: number) { remaining = seconds; notify(); },
  };
}

const changes = (face: MiniNode, mode: string) => face.children.flatMap((slot, index) =>
  slot.getAttribute("data-lg-timer-change") === mode ? [index] : []);
const lastMinute = (face: MiniNode) => face.getAttribute("data-lg-timer-last-minute");

it.each([
  ["flip", "pulses"],
  ["slide_down", "turns_brand_colour"],
])("%s animates just the changed positions and applies %s from 60 through 1", (mode, warning) => {
  const page = openPage([{ digits_change: mode, last_minute: warning, digits_look: "flip_cards" }, {}]);
  const [face, plain] = page.faces as [MiniNode, MiniNode];
  let previous = "01:01";
  expect(face.textContent).toBe(previous);
  expect(lastMinute(face)).toBeNull();
  expect(changes(face, mode)).toEqual([]);
  for (let left = 60; left >= 0; left--) {
    const previousFaces = face.children.map(slot => slot.querySelector("[data-lg-timer-digit]"));
    page.tick(left);
    const clock = left === 60 ? "01:00" : "00:" + String(left).padStart(2, "0");
    const positions = Array.from(clock).flatMap((digit, i) => left && digit !== previous[i] ? [i] : []);
    expect(face.textContent).toBe(clock);
    expect(face.closest('[role="timer"]')!.getAttribute("aria-label")).toBe(clock);
    expect(changes(face, mode)).toEqual(positions);
    expect(face.children.flatMap((slot, i) =>
      slot.querySelector("[data-lg-timer-digit]") === previousFaces[i] ? [] : [i])).toEqual(positions);
    const outgoing = face.querySelectorAll("[data-lg-timer-from]").map(card => card.getAttribute("data-lg-timer-from"));
    expect(outgoing).toEqual(mode === "flip" ? positions.map(i => previous.charAt(i)) : []);
    expect(lastMinute(face)).toBe(left > 0 ? warning : null);
    expect(plain.textContent).toBe(clock);
    expect(plain.querySelector("[data-lg-timer-change]")).toBeNull();
    expect(lastMinute(plain)).toBeNull();
    const digits = face.querySelectorAll("[data-lg-timer-digit]");
    page.notify(); // Polling and Values can report the same second.
    expect(face.querySelectorAll("[data-lg-timer-digit]").every((digit, i) => digit === digits[i])).toBe(true);
    previous = clock;
  }
  expect(vi.getTimerCount()).toBe(0);
  page.jump(75);
  expect(face.textContent).toBe("01:15");
  expect(lastMinute(face)).toBeNull();
  page.jump(60);
  expect(lastMinute(face)).toBe(warning);
});

it("keeps Tick, Nothing and omitted settings on the original markup and installs no styles", () => {
  const page = openPage([{}, { digits_change: "tick", last_minute: "nothing" }]);
  const [original, tick] = page.faces as [MiniNode, MiniNode];
  const cells = tick.children;
  page.tick(60);
  const server = miniDocument(renderTimer(part({}), [{ id: "t1", seconds: 60 }]));
  expect(original.innerHTML).toBe(server.querySelector("[data-lg-timer-digits]")!.innerHTML);
  expect(tick.innerHTML).toBe(original.innerHTML);
  expect(tick.children.every((cell, i) => cell === cells[i])).toBe(true);
  expect(lastMinute(tick)).toBeNull();
  expect(page.doc.head!.children).toHaveLength(0);
});

it("installs only the selected digit keyframes and reuses the theme pulse at one second", () => {
  const flip = openPage([{ digits_change: "flip", last_minute: "pulses" }, { digits_change: "flip" }]);
  const css = flip.doc.head!.textContent;
  expect(css).toMatch(/@keyframes lg-dyn-timer-flip/);
  expect(css.match(/@keyframes lg-dyn-timer-flip-in\b/g)).toHaveLength(1);
  expect(css).toMatch(/rotateX\(/);
  expect(css).not.toMatch(/translateY\(/);
  expect(css).toMatch(/animation:\s*lg-dyn-pulse 1s\b/);
  expect(css).not.toContain("@keyframes lg-dyn-pulse");
  flip.boot();
  expect(flip.doc.head!.textContent).toBe(css);
  const slide = openPage([{ digits_change: "slide_down", last_minute: "turns_brand_colour" }]);
  expect(slide.doc.head!.textContent).toMatch(/translateY\(-100%\)/);
  expect(slide.doc.head!.textContent).toContain("--lg-dyn-role-brand_primary");
  expect(slide.doc.head!.textContent).not.toMatch(/rotateX\(|lg-dyn-pulse/);
});

it("uses plain digit redraws under reduced motion and keeps a colour cue for the last minute", () => {
  const page = openPage([{ digits_change: "flip", last_minute: "pulses" },
    { digits_change: "slide_down", last_minute: "turns_brand_colour" }], 2, true);
  const [pulse, brand] = page.faces as [MiniNode, MiniNode];
  expect([lastMinute(pulse), lastMinute(brand)]).toEqual(["pulses", "turns_brand_colour"]);
  page.tick(1);
  for (const face of page.faces) {
    expect(face.textContent).toBe("00:01");
    expect(face.querySelector("[data-lg-timer-change]")).toBeNull();
  }
  expect(page.doc.head!.textContent).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*pulses[^}]*--lg-dyn-role-brand_primary/);
  page.tick(0);
  expect(page.faces.map(lastMinute)).toEqual([null, null]);
});

it("compares like positions across the hour boundary and clears effects when the part is rebound", () => {
  const page = openPage([{ digits_change: "flip", last_minute: "pulses" }], 3661);
  const face = page.faces[0]!;
  expect(face.textContent).toBe("1:01:01");
  page.jump(60);
  expect(face.textContent).toBe("01:00");
  expect(changes(face, "flip")).toEqual([4]);
  expect(lastMinute(face)).toBe("pulses");
  page.section.components = [toPublicComponent(part({}))];
  page.boot();
  expect(page.doc.head!.children).toHaveLength(0);
  expect(face.querySelector("[data-lg-timer-change]")).toBeNull();
  expect(lastMinute(face)).toBeNull();
  page.tick(59);
  const plain = openPage([{}], 59).faces[0]!;
  expect(face.innerHTML).toBe(plain.innerHTML);
});
