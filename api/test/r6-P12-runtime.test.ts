import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
const sources: Record<string, string> = {};
beforeAll(async () => {
  ensureDynamicRegistered();
  for (const name of ["r6-p12", "loading-steps", "inpage-progress", "timer"]) {
    const entry = fileURLToPath(new URL("../src/public/leadgen/dynamic/" + name + "/client/pack.ts", import.meta.url));
    if (existsSync(entry)) sources[name] = (await build({ entryPoints: [entry], bundle: true, write: false, format: "iife",
      platform: "browser", target: "es2019" })).outputFiles[0]!.text;
  }
});
afterAll(() => vi.unstubAllGlobals());
const start = "lgs_01M99E0ZY56BKHT7B44JAP2DJN", next = "lgs_01M99DK0D4WYCZG2FNCPZHWEQ2";
function mount(pack: string, part: { type: string; question_id: string; props: any }, reads: Record<string, unknown> = {}, dyn?: unknown) {
  const doc = miniDocument('<section data-lg-section>' + renderComponent(part, getFunnelDesign()) + '</section>');
  const section = doc.querySelector("section")!, host = doc.querySelector("[data-lg-dyn]")!;
  const state = { ms: 0, raf: undefined as ((time: number) => void) | undefined };
  const window = new EventTarget();
  let hooks: any;
  const restart = vi.fn();
  const runtime = { register: (_id: string, h: any) => { hooks = h; }, actions: { restart_timer: restart }, vars: (ref: string) => reads[ref],
    c: (key: string, first: string) => key === "formatText" ? first.replace("{{v:v1}}", "04:00") : reads[first] };
  Object.assign(window, { __LG_DYN__: runtime });
  expect(sources[pack], "Visitor pack " + pack).toBeTruthy();
  runInNewContext(sources[pack]!, { document: doc, window, performance: { now: () => state.ms }, queueMicrotask, CustomEvent,
    requestAnimationFrame: (cb: (t: number) => void) => { state.raf = cb; return 1; }, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false }), setInterval: () => 1, clearInterval: () => {} });
  const sectionConfig = { section_public_id: start, headline: "Offer", components: [toPublicComponent(part)] };
  const navigate = vi.fn(), config = { dyn, sections: [sectionConfig, { section_public_id: next, headline: "Your plan", components: [] }] };
  hooks.boot?.({ config, current: () => 0, sectionEl: () => section, goTo: navigate });
  const projected = toPublicComponent(part);
  hooks.renderComponent?.(projected, host); hooks.decorateComponent?.(projected, host);
  return { host, section, hooks, reads, window, navigate, restart, sectionConfig, frame(ms: number) { state.ms = ms; state.raf?.(ms); } };
}
it.each(["message", "hide", "go_screen", "restart"])("runs the stored %s ending only when the selected Walk timer expires", async action => {
  const page = mount("r6-p12", { type: "Timer", question_id: "q_timer", props: { timer_id: "t1", dyn: {
    timer_face: { before: "Ends in {{v:v1}}" }, timer_end: { action, message: "Offer ended", screen: next } } } }, { "timer:t1": 1 });
  expect(page.host.querySelector("[data-lg-timer-before]")!.textContent).toBe("Ends in 04:00");
  expect(page.host.querySelector("[data-lg-timer]")!.hidden).toBe(false);
  page.reads["timer:t1"] = 0; page.window.dispatchEvent(new Event("lg-dyn-timer-end"));
  expect(page.host.querySelector("[data-lg-timer]")!.hidden).toBe(false);
  page.reads["dyn:l1:timer_t1_ended"] = true;
  page.window.dispatchEvent(new Event("lg-dyn-timer-end")); page.window.dispatchEvent(new Event("lg-dyn-timer-end"));
  await Promise.resolve();
  const clock = page.host.querySelector("[data-lg-timer]")!;
  expect(clock.hidden).toBe(action === "hide" || action === "message");
  // The root has an inline display:grid; the hidden attribute alone would leave it painted.
  if (clock.hidden) expect(clock.style.display).toBe("none");
  expect(page.host.querySelector("[data-lg-timer-ended]")?.textContent).toBe(action === "message" ? "Offer ended" : undefined);
  expect(page.navigate.mock.calls).toEqual(action === "go_screen" ? [[1]] : []);
  // Start again: the Values clock restarts only the picked timer, once per expiry.
  expect(page.restart.mock.calls).toEqual(action === "restart" ? [["t1"]] : []);
});
it.each(["sequence", "together"])("runs %s fills against the same elapsed clock and formats the changing message", order => {
  const page = mount("loading-steps", { type: "LoadingSteps", question_id: "q_steps", props: {
    steps: ["Analyze", "Finalize"], step_seconds: [.4, .8], bars: { order, tick: false }, fill: { show: "percent",
      messages: ["Starts {{v:v1}}", "Complete"], curve: "slows_end" } } });
  const rows = page.host.querySelectorAll('[role="progressbar"]'), finish = vi.fn();
  for (const row of rows) Object.assign(row.style, { setProperty: vi.fn() });
  Object.assign(page.host, { dispatchEvent: finish });
  page.hooks.screenEnter(0,page.sectionConfig,page.section);
  expect(page.host.querySelector("[data-lg-step-message]")!.textContent).toBe("Starts 04:00");
  page.frame(200);
  expect(rows.map(r=>Number(r.getAttribute("aria-valuenow")))).toEqual([75,order==="sequence" ? 0 : 43]);
  page.frame(order==="sequence" ? 1199 : 799); expect(finish).not.toHaveBeenCalled();
  page.frame(order==="sequence" ? 1200 : 800);
  expect(finish).toHaveBeenCalledTimes(1);
  expect(rows.map(r=>r.querySelector("[data-lg-step-status]")!.textContent)).toEqual(["100%","100%"]);
  expect(page.host.querySelector("[data-lg-step-message]")!.textContent).toBe("Complete");
});
it("draws a fixed step with hidden labels and a real connecting line when Walk has no saved progress map", () => {
  const page = mount("inpage-progress", { type: "InPageProgress", question_id: "q_progress", props: {
    look: "down_page", current_step_from: "fixed", current: 2, size: "small", labels: "hidden", dyn: { steps: { colour: "accent" } } } });
  const rows = page.host.querySelectorAll("li");
  expect(rows.map(r=>r.getAttribute("aria-current"))).toEqual([null,"step"]);
  expect(rows.every(r=>r.querySelector("[data-lg-inpage-label]")!.hidden)).toBe(true);
  expect(rows[1]!.querySelector("[data-lg-inpage-marker]")!.style.width).toBe("1.25rem");
  expect(rows[0]!.querySelectorAll("span").some(s=>s.style.backgroundColor==="var(--lg-dyn-role-accent)")).toBe(true);
});

it.each([[undefined, true], ["message", false]] as const)(
  "Timer pack: stored ending %s -> hides at zero by default (catalogue 'Hide the timer') = %s", (action, hides) => {
    const timers = { quote: { variables: { timers: [{ id: "t1", start, seconds: 60 }] } } };
    const props = { timer_id: "t1", ...(action && { dyn: { timer_end: { action, message: "Over" } } }) };
    const page = mount("timer", { type: "Timer", question_id: "q_timer", props }, { "timer:t1": 5 }, timers);
    const clock = page.host.querySelector("[data-lg-timer]")!;
    expect(clock.hidden).toBe(false);
    page.reads["timer:t1"] = 0; page.window.dispatchEvent(new CustomEvent("lg:dyn-vars", { detail: { ids: ["timer:t1"] } }));
    expect(clock.hidden).toBe(false); // zero before Values reports the end (a timer waiting to start)
    page.reads["dyn:l1:timer_t1_ended"] = true;
    page.window.dispatchEvent(new CustomEvent("lg:dyn-vars", { detail: { ids: ["timer:t1"] } }));
    expect(clock.hidden).toBe(hides);
    expect(clock.style.display).toBe(hides ? "none" : undefined);
    page.reads["timer:t1"] = 60; page.reads["dyn:l1:timer_t1_ended"] = false;
    page.window.dispatchEvent(new CustomEvent("lg:dyn-vars", { detail: { ids: ["timer:t1"] } }));
    expect(clock.hidden).toBe(false);
});
