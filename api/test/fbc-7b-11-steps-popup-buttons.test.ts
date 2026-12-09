import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynComponents } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const looks = ["checklist", "bar_under_label", "ring"] as const;
const steps = ["One", "Two", "Three", "Four"];
const hidden = "hidden_until_their_turn";
const part = (props: Record<string, unknown>) => ({ type: "LoadingSteps", question_id: "plan", props });
let script: string;

beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  script = (await buildDynamicRuntime()).packs["loading-steps"]!.js;
});
beforeEach(() => { vi.useFakeTimers({ now: 0 }); });
afterEach(() => { vi.useRealTimers(); });
afterAll(() => { vi.unstubAllGlobals(); });

function definition() {
  return dynComponents().find(def => def.type === "LoadingSteps")!;
}

it("validates and projects only the settings the operator stored", () => {
  for (const visibility of [undefined, "shown_dimmed", hidden]) {
    for (const tick of [undefined, "pops", "fades", "instantly"]) {
      const props = { steps, ...(visibility && { steps_not_started: visibility }), ...(tick && { tick_appears: tick }) };
      const node = part(props);
      expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
      expect(toPublicComponent(node).props).toStrictEqual(props);
    }
  }
});

it("names the available choices for invalid settings and keeps other valid fields", () => {
  for (const invalid of [null, false, "other"]) {
    const node = part({ steps, steps_not_started: invalid, tick_appears: invalid });
    expect(definition().validate(node)).toEqual([
      expect.objectContaining({ path: "props.steps_not_started", message: expect.stringMatching(/shown.*dimmed.*hidden until their turn/i) }),
      expect.objectContaining({ path: "props.tick_appears", message: expect.stringMatching(/pops in.*fades in.*instantly/i) }),
    ]);
    expect(toPublicComponent(node).props).toStrictEqual({ steps });
    expect(toPublicComponent(part({ steps, steps_not_started: invalid, tick_appears: "pops" })).props)
      .toStrictEqual({ steps, tick_appears: "pops" });
  }
});

// Exact two-row HTML from 5ce78672, with the repeated row text and markers shared.
const trackHtml = {
  checklist: '<span data-lg-step-track aria-hidden="true" style="flex:none;box-sizing:border-box;width:1em;height:1em;border-radius:50%;border:2px solid var(--lg-dyn-role-border,var(--lg-border));background:linear-gradient(to top,var(--lg-step-success) var(--lg-step-fill,0%),transparent 0)"></span>',
  bar_under_label: '<span data-lg-step-track aria-hidden="true" style="display:block;height:.375rem;margin-top:.375rem;background:var(--lg-dyn-role-border,var(--lg-border));border-radius:999px;overflow:hidden"><span style="display:block;height:100%;width:var(--lg-step-fill,0%);border-radius:inherit;background:var(--lg-step-success)"></span></span>',
  ring: '<span data-lg-step-track aria-hidden="true" style="flex:none;width:1.6em;height:1.6em;border-radius:50%;background:conic-gradient(var(--lg-step-success) var(--lg-step-fill,0%),var(--lg-dyn-role-border,var(--lg-border)) 0);mask-image:radial-gradient(farthest-side,transparent 70%,currentColor 72%)"></span>',
};
it.each(looks)("preserves the exact %s HTML when waiting steps are shown", look => {
  const labels = ["One", "Two"];
  const bar = look === "bar_under_label";
  const rows = labels.map((label, index) =>
    `<li><div role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" style="opacity:${index === 0 ? "1" : "0.72"}">` +
    '<div style="display:flex;align-items:center;gap:.5em">' + (bar ? "" : trackHtml[look]) +
    `<span data-lg-step-label style="flex:1;min-width:0;overflow-wrap:anywhere">${label}</span>` +
    '<span data-lg-step-status aria-hidden="true" style="flex:none;width:4ch;line-height:1;text-align:end;font-variant-numeric:tabular-nums">0%</span></div>' +
    (bar ? trackHtml[look] : "") + "</div></li>");
  const html = `<ol data-lg-loading-steps="${look}" role="list" aria-label="Loading steps" style="list-style:none;padding:0;margin:0;display:grid;gap:.875rem;color:var(--lg-dyn-role-text_primary,var(--lg-text));--lg-step-success:var(--lg-dyn-role-success,var(--lg-success))">${rows.join("")}</ol>`;
  for (const settings of [{}, { steps_not_started: "shown_dimmed" }, { tick_appears: "fades" }]) {
    expect(definition().renderServer!(part({ steps: labels, look, ...settings }))).toBe(html);
  }
});

type Section = { section_public_id: string };
type Hooks = {
  boot(): void;
  renderComponent(comp: ReturnType<typeof toPublicComponent>, el: MiniNode): boolean;
  screenEnter(index: number, section: Section, el: MiniNode): void;
  screenLeave(index: number, section: Section): void;
};

function loader(settings: Record<string, unknown>, reduceMotion = false) {
  const node = part({ steps, ...settings });
  const doc = miniDocument(`<section>${renderComponent(node, getFunnelDesign())}</section>`);
  const screen = doc.querySelector("section")!;
  const host = doc.querySelector('[data-lg-dyn="LoadingSteps"]')!;
  const items = host.querySelectorAll("li");
  const hiddenInResponse = items.map(item => item.hidden);
  const rows = host.querySelectorAll('[role="progressbar"]');
  const statuses = host.querySelectorAll("[data-lg-step-status]");
  const effects: { target: MiniNode; frames: Record<string, string | number>[]; cancel: ReturnType<typeof vi.fn> }[] = [];
  for (const el of host.all()) {
    Object.assign(el, {
      offsetHeight: el.getBoundingClientRect().height,
      animate(frames: Record<string, string | number>[]) {
        const effect = { target: el, frames, cancel: vi.fn() };
        effects.push(effect);
        return effect;
      },
    });
    Object.assign(el.style, { setProperty(name: string, value: string) { el.style[name] = value; } });
  }
  const finish = vi.fn();
  Object.assign(host, { dispatchEvent: finish });
  const media = Object.assign(new EventTarget(), { matches: reduceMotion });
  const matchMedia = vi.fn((query: string) => {
    expect(query).toBe("(prefers-reduced-motion: reduce)");
    return media;
  });
  const events = new EventTarget();
  let hooks!: Hooks;
  const runtime = { register(name: string, value: Hooks) { expect(name).toBe("loading-steps"); hooks = value; } };
  runInNewContext(script, {
    window: Object.assign(events, { __LG_DYN__: runtime, matchMedia }), document: doc, CustomEvent,
    matchMedia, getComputedStyle: () => ({ getPropertyValue: () => "" }),
    performance: { now: Date.now }, cancelAnimationFrame: clearTimeout,
    requestAnimationFrame: (frame: (time: number) => void) => setTimeout(() => frame(Date.now()), 16),
  });
  hooks.boot();
  expect(hooks.renderComponent(toPublicComponent(node), host)).toBe(true);
  const section = { section_public_id: "main" };
  return {
    items, rows, statuses, effects, finish, media, hiddenInResponse,
    enter: () => hooks.screenEnter(0, section, screen),
    leave: () => hooks.screenLeave(0, section),
    popup: (name: string) => events.dispatchEvent(new CustomEvent(name, { detail: { popup: "ask" } })),
  };
}

it.each(looks)("hides waiting %s list items in the response and reveals them at their own start", look => {
  const p = loader({ look, steps_not_started: hidden });
  const waiting = () => p.items.map(item => item.hidden);
  expect(p.hiddenInResponse).toEqual([false, true, true, true]);
  expect(waiting()).toEqual([false, true, true, true]);
  p.enter();
  for (let index = 1; index < steps.length; index++) {
    vi.advanceTimersByTime(3984);
    expect(p.items[index]!.hidden).toBe(true);
    vi.advanceTimersByTime(16);
    expect(waiting()).toEqual(steps.map((_, i) => i > index));
    expect(p.statuses[index - 1]!.textContent).toBe("✓");
    expect(p.rows[index]!.getAttribute("aria-valuenow")).toBe("0");
    expect(p.effects.map(effect => effect.target)).toEqual(p.items.slice(1, index + 1));
    expect(p.effects.at(-1)!.frames.map(frame => frame.height)).toEqual(["0px", "20px"]);
  }
  vi.advanceTimersByTime(4000);
  expect(p.finish).toHaveBeenCalledTimes(1);
  p.leave();
  p.enter();
  expect(waiting()).toEqual([false, true, true, true]);
  expect(p.statuses.map(status => status.textContent)).toEqual(steps.map(() => "0%"));
});

it.each(["pops", "fades", "instantly", undefined])("shows the %s tick once per completed row", tick => {
  const p = loader(tick ? { steps_not_started: "shown_dimmed", tick_appears: tick } : {});
  p.enter();
  for (const status of p.statuses) {
    vi.advanceTimersByTime(3984);
    expect(status.textContent).toBe("99%");
    expect(p.effects.filter(effect => effect.target === status)).toHaveLength(0);
    vi.advanceTimersByTime(16);
    expect(status.textContent).toBe("✓");
    expect(status.style.color).toBe("var(--lg-step-success)");
    const ticks = p.effects.filter(effect => effect.target === status);
    if (tick === "pops") {
      expect(ticks).toHaveLength(1);
      expect(ticks[0]!.frames[0]!.transform).toMatch(/^scale\(/);
      expect(ticks[0]!.frames.at(-1)!.transform).toBe("scale(1)");
    } else if (tick === "fades") {
      expect(ticks).toHaveLength(1);
      expect(ticks[0]!.frames.map(frame => Number(frame.opacity))).toEqual([0, 1]);
    } else {
      expect(ticks).toHaveLength(0);
    }
  }
  expect(p.effects).toHaveLength(tick === "pops" || tick === "fades" ? steps.length : 0);
  expect(p.items.every(item => !item.hidden)).toBe(true);
});

it.each(["pops", "fades"])("keeps the fill clock and reveals rows and %s ticks instantly with reduced motion", tick => {
  const p = loader({ steps_not_started: hidden, tick_appears: tick }, true);
  p.enter();
  vi.advanceTimersByTime(3984);
  expect(p.items[1]!.hidden).toBe(true);
  vi.advanceTimersByTime(16);
  expect(p.items.map(item => item.hidden)).toEqual([false, false, true, true]);
  expect(p.statuses[0]!.textContent).toBe("✓");
  vi.advanceTimersByTime(12_000);
  expect(p.effects).toHaveLength(0);
  expect(p.finish).toHaveBeenCalledTimes(1);
});

it("holds the reveal with the fill and settles active motion if the preference changes", () => {
  const p = loader({ steps_not_started: hidden, tick_appears: "fades", pause_for_popup: true });
  p.enter();
  vi.advanceTimersByTime(3984);
  p.popup("popup_shown");
  vi.advanceTimersByTime(8000);
  expect(p.items[1]!.hidden).toBe(true);
  expect(p.statuses[0]!.textContent).toBe("99%");
  p.popup("popup_closed");
  vi.advanceTimersByTime(16);
  expect(p.items[1]!.hidden).toBe(false);
  expect(p.effects).toHaveLength(2);
  p.media.matches = true;
  p.media.dispatchEvent(new Event("change"));
  expect(p.effects.every(effect => effect.cancel.mock.calls.length === 1)).toBe(true);
  vi.advanceTimersByTime(4000);
  expect(p.statuses[1]!.textContent).toBe("✓");
  expect(p.items[2]!.hidden).toBe(false);
  expect(p.effects).toHaveLength(2);
});
