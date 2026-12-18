import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniEvent } from "./helpers/mini-dom";

// B6 (CONTRACT §8): "Loading steps" reports its progress like the other loaders
// (l6/client/core.ts announce()), so pop-up rules on part_percent can fire from it.
const steps = ["One", "Two"];
let script: string | undefined;

beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  script = (await buildDynamicRuntime()).packs["loading-steps"]?.js;
});
beforeEach(() => { vi.useFakeTimers({ now: 0 }); });
afterEach(() => { vi.useRealTimers(); });
afterAll(() => { vi.unstubAllGlobals(); });

function page(props: Record<string, unknown>) {
  const doc = miniDocument("<html><body></body></html>");
  const win = new EventTarget();
  let hooks!: { boot(): void; renderComponent(c: unknown, h: unknown): boolean; screenEnter(i: number, s: unknown, el: unknown): void };
  runInNewContext(script!, {
    window: Object.assign(win, { __LG_DYN__: { register: (_: string, h: typeof hooks) => { hooks = h; } } }), document: doc, CustomEvent,
    performance: { now: Date.now }, requestAnimationFrame: (fn: (t: number) => void) => setTimeout(() => fn(Date.now()), 16),
    cancelAnimationFrame: clearTimeout,
  });
  hooks.boot();
  const percents: Array<{ part: string; section: string; percent: number }> = [];
  win.addEventListener("part_percent", event => percents.push((event as CustomEvent).detail));
  const el = doc.createElement("section");
  doc.body!.appendChild(el);
  const node = { type: "LoadingSteps", id: "loader", question_id: "q_loader", props };
  const host = miniDocument(renderComponent(node, getFunnelDesign())).querySelector("[data-lg-dyn]")!;
  el.appendChild(host);
  Object.assign(host, { dispatchEvent(event: CustomEvent) {
    return !host.fire(event.type, { detail: event.detail, bubbles: event.bubbles } as Partial<MiniEvent>).defaultPrevented;
  } });
  for (const row of host.querySelectorAll('[role="progressbar"]')) {
    Object.assign(row.style, { setProperty(name: string, value: string) { row.style[name] = value; } });
  }
  hooks.renderComponent(toPublicComponent(node), host);
  hooks.screenEnter(0, { section_public_id: "main" }, el);
  const popup = (name: string) => win.dispatchEvent(new CustomEvent(name, { detail: { popup: "ask" } }));
  const bars = () => host.querySelectorAll('[role="progressbar"]').map(row => row.getAttribute("aria-valuenow"));
  return { win, percents, popup, bars, part: host.getAttribute("data-lg-dyn-id") ?? "q_loader" };
}

it("reports 1..100 once each, none while paused, same part/section identity as l6", () => {
  const p = page({ steps, pause_for_popup: true });
  vi.advanceTimersByTime(3200); // 2 steps × 4 s → 40 %
  expect(p.percents.map(d => d.percent)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
  expect(p.percents[0]).toEqual({ part: p.part, section: "main", percent: 1 });
  p.popup("popup_shown");
  vi.advanceTimersByTime(5000);
  expect(p.percents).toHaveLength(40);
  p.popup("popup_closed");
  vi.advanceTimersByTime(10000);
  expect(p.percents.map(d => d.percent)).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
  expect(new Set(p.percents.map(d => `${d.part}|${d.section}`))).toEqual(new Set([`${p.part}|main`]));
});

it("keeps reporting while a pop-up is open when the part does not pause", () => {
  const p = page({ steps });
  vi.advanceTimersByTime(1600);
  p.popup("popup_shown");
  vi.advanceTimersByTime(10000);
  expect(p.percents.map(d => d.percent)).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
});

// Driven finding (M4): a pop-up rule on part_percent opens INSIDE the fill's own frame; the fill must stop there.
it("a pop-up opened by a percent holds the fill at that percent until it closes", () => {
  const p = page({ steps, pause_for_popup: true });
  p.win.addEventListener("part_percent", event => {
    if ((event as CustomEvent).detail.percent === 40) p.popup("popup_shown");
  });
  vi.advanceTimersByTime(3200);
  expect(p.percents.at(-1)!.percent).toBe(40);
  const atOpen = p.bars();
  vi.advanceTimersByTime(2000);
  expect(p.percents.at(-1)!.percent).toBe(40);
  expect(p.bars()).toEqual(atOpen);
  p.popup("popup_closed");
  vi.advanceTimersByTime(100);
  const resumed = p.bars().map(Number);
  atOpen.map(Number).forEach((value, i) => expect(resumed[i]).toBeGreaterThanOrEqual(value));
  vi.advanceTimersByTime(10000);
  expect(p.percents.map(d => d.percent)).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
});
