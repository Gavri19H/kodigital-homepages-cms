import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { variablesArea } from "../src/public/leadgen/dynamic/l1/area";
import { dynComponents, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const looks = ["plain", "boxes", "flip_cards", "bar_empties", "banner"] as const;
const part = (props: Record<string, unknown>, id = "countdown") => ({ type: "Timer", question_id: id, props });
const values = [{ id: "t2", label: "Other", start: "other", seconds: 600 },
  { id: "t1", label: "Countdown", start: "screen", seconds: 120 }];
let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;

beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  assets = await buildDynamicRuntime();
});
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
afterAll(() => { vi.unstubAllGlobals(); });

function definition() {
  const timer = dynComponents().find(def => def.type === "Timer");
  expect(timer, "registered Timer part").toBeDefined();
  return timer!;
}

it("adds one neutral Timer tile and loads its pack only on quotes with a Timer part", () => {
  expect(definition().packs).toEqual(["timer"]);
  expect(dynLibraryTiles().filter(tile => tile.defaultType === "Timer")).toEqual([
    expect.objectContaining({ lane: "timer", label: "Timer", defaultProps: {}, svg: expect.stringContaining("<svg") }),
  ]);
  const classic = { components: [{ type: "TextBlock", props: { text: "Hello" } }] };
  const selected = { components: [toPublicComponent(part({ timer_id: "t1" }))] };
  const config = (...sections: object[]) => ({ sections }) as LeadgenPublicConfig;
  expect(usesDynamic(config(classic))).toBe(false);
  expect(packsFor(config(classic))).toEqual({ first: [], later: [] });
  const valuesOnly = { ...config(classic), dyn: { quote: { variables: { timers: values } } } };
  expect(packsFor(valuesOnly).first).not.toContain("timer");
  expect(usesDynamic(config(selected))).toBe(true);
  expect(packsFor(config(selected)).first).toContain("timer");
  const later = packsFor(config(classic, selected));
  expect(later.first).not.toContain("timer");
  expect(later.later).toContain("timer");
});

it("validates picker IDs by shape and projects only the authored look and timer ID", () => {
  const def = definition();
  for (const props of [{ timer_id: "t9999" }, ...looks.map(digits_look => ({ timer_id: "t0", digits_look }))]) {
    const node = part(props);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(toPublicComponent(node).props).toStrictEqual(props);
  }
  for (const timer_id of [undefined, "", 1, "timer:t1", "T1", "t", "t12345", 't1"><b>']) {
    expect(def.validate(part({ timer_id }))).toEqual([
      expect.objectContaining({ path: "props.timer_id", message: expect.stringMatching(/pick.*timer.*values/i) }),
    ]);
    expect(def.project(part({ timer_id }))).toEqual({ props: {} });
  }
  for (const props of [null, false, "t1", []]) {
    expect(def.validate({ type: "Timer", props })).toEqual([expect.objectContaining({ path: "props" })]);
  }
  const misplaced = { seconds: 90, start: "screen", keep_running: true, at_zero: "go_on", words_before: "Ends in" };
  const bad = part({ timer_id: "t1", digits_look: "neon", ...misplaced });
  expect(def.validate(bad).map(issue => issue.path).sort()).toEqual(
    ["digits_look", ...Object.keys(misplaced)].map(key => "props." + key).sort(),
  );
  expect(def.validate(bad).find(issue => issue.path === "props.digits_look")?.message).toMatch(/plain.*boxes.*flip cards.*bar that empties.*banner/i);
  expect(toPublicComponent(bad).props).toEqual({ timer_id: "t1" });
});

it("validates a Timer inside a top-stuck group through the section save validator", () => {
  const timer = part({ timer_id: "t34" });
  const group = { type: "Stack", question_id: "header", props: { dyn: { stick: { to: "top" } } }, children: [timer] };
  expect(validateSectionContent({ components: [group] }).errors).toEqual([]);
  // L6a-37 (3ad2d818, gap L1-G4-17) lets a Timer store the stick setting itself (catalogue part-timer › Style › Position).
  expect(validateSectionContent({ components: [part({ ...timer.props, dyn: group.props.dyn })] }).errors).toEqual([]);
});

it.each(looks)("reserves the %s face on the server and draws only the selected Values definition when supplied", look => {
  const node = part({ timer_id: "t1", ...(look === "plain" ? {} : { digits_look: look }) });
  const selector = `[data-lg-timer="${look}"]`;
  const placeholder = miniDocument(renderComponent(node, getFunnelDesign())).querySelector(selector);
  expect(placeholder, "SSR reserved space").toBeTruthy();
  expect(placeholder!.textContent).toBe("");
  expect(placeholder!.getAttribute("style")).toMatch(/height:\s*[\d.]+rem/);
  const render: (node: Record<string, unknown>, timers?: typeof values) => string = definition().renderServer!;
  const known = miniDocument(render(node, values)).querySelector(selector)!;
  expect(known.textContent).toBe("02:00");
  expect(known.getAttribute("style")).toBe(placeholder!.getAttribute("style"));
  expect(miniDocument(render(node, [values[0]!])).root.textContent).toBe("");
  expect(miniDocument(render(part({ ...node.props, seconds: 120 }))).root.textContent).toBe("");
});

function openPage(nodes: ReturnType<typeof part>[], timers = values, late = false) {
  const pack = assets.packs.timer;
  expect(pack, "built timer pack").toBeDefined();
  const section = { section_public_id: "screen", components: nodes.map(node => toPublicComponent(node)) };
  const variables = variablesArea.project({ v: 1, calcs: [], timers, samples: {} });
  const config = { sections: [section], dyn: { quote: { variables } } };
  const doc = miniDocument("<section>" + nodes.map(node => renderComponent(node, getFunnelDesign())).join("") + "</section>");
  const screen = doc.querySelector("section")!;
  const hosts = screen.querySelectorAll('[data-lg-dyn="Timer"]');
  for (const host of hosts) Object.assign(host, { dataset: { lgDyn: "Timer" } });
  const window = new EventTarget();
  const warn = vi.fn();
  const context = { document: doc, window, HTMLElement: MiniNode, setInterval, clearInterval,
    CSS: { escape: String }, console: { warn } };
  const runtime = runInNewContext(assets.engine.js + "\nwindow.__LG_DYN__", context);
  const remaining: Record<string, unknown> = Object.fromEntries(timers.map(timer => ["timer:" + timer.id, timer.seconds]));
  const read = vi.fn((ref: string) => remaining[ref]);
  runtime.vars = read;
  const boot = () => runtime.c("boot", { config, sectionEl: () => screen, current: () => 0 });
  if (late) boot();
  runInNewContext(pack!.js, context);
  if (!late) boot();
  expect(warn.mock.calls).toEqual([]);
  const change = (...ids: string[]) => window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids } }));
  return { hosts, remaining, read, boot, change };
}

it("draws all five looks from Values, including a proportional bar and individual flip cards", () => {
  const page = openPage(looks.map(look => part({ timer_id: "t1", digits_look: look }, look)), values, true);
  expect(page.hosts.map(host => host.textContent)).toEqual(looks.map(() => "02:00"));
  const [plain, boxes, flip, bar, banner] = page.hosts;
  expect(plain!.querySelector('[role="timer"]')!.getAttribute("style")).toContain("--lg-dyn-role-text_primary");
  expect(boxes!.querySelector("[data-lg-timer-digit]")!.getAttribute("style")).toContain("--lg-dyn-role-card_background");
  expect(flip!.querySelector("[data-lg-timer-digit]")!.getAttribute("style")).toContain("linear-gradient");
  expect(banner!.innerHTML).toContain("--lg-dyn-role-brand_primary");
  const fill = bar!.querySelector("[data-lg-timer-fill]")!;
  page.remaining["timer:t1"] = 30;
  vi.advanceTimersByTime(1000);
  expect(page.hosts.map(host => host.textContent)).toEqual(looks.map(() => "00:30"));
  expect(fill.style.width).toBe("25%");
  page.remaining["timer:t1"] = 0;
  page.change("timer:t1");
  expect(fill.style.width).toBe("0%");
  expect(page.hosts.every(host => host.textContent === "00:00")).toBe(true);
});

it("reads the live seconds each tick and on Values changes, stops at zero and follows an explicit restart", () => {
  const page = openPage([part({ timer_id: "t1" })], [{ ...values[1]!, seconds: 3601 }]);
  const host = page.hosts[0]!;
  expect(host.textContent).toBe("1:00:01");
  page.remaining["timer:t1"] = 3600;
  vi.advanceTimersByTime(1000);
  expect(host.textContent).toBe("1:00:00");
  page.remaining["timer:t1"] = 3599;
  page.change("timer:t1");
  expect(host.textContent).toBe("59:59");
  vi.advanceTimersByTime(2000);
  expect(host.textContent).toBe("59:59");
  page.remaining["timer:t1"] = 0;
  vi.advanceTimersByTime(1000);
  expect(host.textContent).toBe("00:00");
  page.read.mockClear();
  vi.advanceTimersByTime(5000);
  expect(page.read).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  page.remaining["timer:t1"] = 120;
  page.change("timer:t1");
  expect(host.textContent).toBe("02:00");
  page.remaining["timer:t1"] = 119;
  vi.advanceTimersByTime(1000);
  expect(host.textContent).toBe("01:59");
});

it("leaves the reserved box empty and schedules no work for a timer missing from this quote", () => {
  const node = part({ timer_id: "t7", digits_look: "banner" });
  const selector = '[data-lg-timer="banner"]';
  const reserved = miniDocument(renderComponent(node, getFunnelDesign())).querySelector(selector)!;
  const page = openPage([node]);
  page.remaining["timer:t7"] = 90;
  page.change();
  vi.advanceTimersByTime(2000);
  const shell = page.hosts[0]!.querySelector(selector);
  expect(shell?.getAttribute("style")).toBe(reserved.getAttribute("style"));
  expect(shell!.getAttribute("aria-hidden")).toBe("true");
  expect(shell!.querySelector("[data-lg-timer-face]")!.hidden).toBe(true);
  expect(shell!.textContent).toBe("");
  expect(page.read).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("keeps two source timers independent and replaces subscriptions on a boot replay", () => {
  const page = openPage([part({ timer_id: "t1" }), part({ timer_id: "t2" }, "second")]);
  page.boot();
  page.remaining["timer:t1"] = 0;
  page.change("timer:t1");
  page.remaining["timer:t2"] = 9;
  page.read.mockClear();
  vi.advanceTimersByTime(1000);
  expect(page.read.mock.calls).toEqual([["timer:t2"]]);
  expect(page.hosts.map(host => host.textContent)).toEqual(["00:00", "00:09"]);
  page.read.mockClear();
  page.change("timer:t2");
  expect(page.read.mock.calls).toEqual([["timer:t2"]]);
});
