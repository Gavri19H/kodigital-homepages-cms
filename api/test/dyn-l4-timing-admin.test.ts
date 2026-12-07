import { Script } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import { parseTiming, TIMER_DEFAULT_SECONDS } from "../src/public/leadgen/dynamic/l4/shared/timing-plan";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l4]);
});
afterEach(__resetDynamicRegistryForTests);

type ContinueMode = "button" | "auto_advance";
type Section = { public_id?: string; continue_mode?: ContinueMode; continue_timing?: unknown };
type Part = { type: string };
type StudioOptions = { eligible?: boolean; reason?: string; firstPart?: Part; fetchSection?: () => Promise<Response> };

const group = () => dynInspectorGroups().find(item => item.key === "continue_timing")!;
const choices = 'input[type="radio"][name="l4-move-on"][data-l4="move-on"]';
const question = { type: "ButtonAnswerGroup" };
const legacyWriter = new Script(SECTION_STUDIO_SCRIPT.match(/  function setContinueMode\(mode\) \{[\s\S]*?\n  \}/)![0]
  + "\nsetContinueMode");
const legacyButtons = SECTION_STUDIO_SCRIPT.match(/  var contentModeEls = [\s\S]*?\n  \}/)![0];

function visibleText(node: MiniNode): string {
  if (node.hidden) return "";
  if (node.nodeType === 3) return node.textContent;
  return node.childNodes.map(visibleText).join("");
}

// Install the slot dispatcher and existing question-button listeners in the
// studio's order. Both controls use the real writer with the given eligibility.
function studio(state: Section, { eligible = true, reason, firstPart, fetchSection }: StudioOptions = {}) {
  const document = miniDocument(`<body><aside id="lg-studio-inspector"><div data-content-behavior-section>
    <button data-set-continue-mode="button">Wait for Continue</button>
    <button data-set-continue-mode="auto_advance">Go to next</button></div>${studioDynInspectorPanels().content}</aside>
    ${reason === undefined ? "" : "<p data-continue-lock-note></p>"}</body>`);
  if (reason !== undefined) document.querySelector("[data-continue-lock-note]")!.textContent = reason;
  const markDirty = vi.fn();
  const writer = vi.fn(legacyWriter.runInNewContext({
    document, state, markDirty, sectionAutoAdvanceEligibility: () => ({ eligible }), updateCanvasToolbar: vi.fn(),
  }) as (mode: ContinueMode) => void);
  let selected = firstPart ?? null;
  const controls = new Script([studioDynClient()!.script, legacyButtons,
    "({ populateDynGroups, collectDynGroups, rememberDynSection })"].join("\n"))
    .runInNewContext({
      document, window: {}, state, setContinueMode: writer, markDirty, cloneJson: structuredClone, fetch: fetchSection,
      selectedNode: () => selected, currentInspectorTab: "content",
      populateInspector: () => controls.populateDynGroups(selected, "content"),
    }) as {
      populateDynGroups(node: Part | null, tab: string): void;
      collectDynGroups(node: Part | null): { continue_timing?: unknown };
      rememberDynSection(section: Section): void;
    };
  const root = document.querySelector('[data-dyn-group="continue_timing"]')!;
  const radios = root.querySelectorAll(choices);
  controls.populateDynGroups(selected, "content");
  return {
    root, writer,
    seconds: root.querySelector('input[type="number"][data-l4="move-seconds"]')!,
    fill: root.querySelector('input[type="checkbox"][data-l4="move-fill"]')!,
    checked: () => radios.filter(radio => radio.checked).map(radio => radio.value),
    selectTab: (tab: string) => controls.populateDynGroups(selected, tab),
    selectPart(part: Part | null) { selected = part; controls.populateDynGroups(part, "content"); },
    questionChoice: (mode: ContinueMode) => document.querySelector(`[data-set-continue-mode="${mode}"]`)!.click(),
    collect: () => controls.collectDynGroups(selected),
    saved: controls.rememberDynSection,
    choose(mode: string) {
      // A native radio unchecks its siblings before input and change bubble.
      for (const radio of radios) radio.checked = radio.value === mode;
      const target = radios.find(radio => radio.checked)!;
      target.fire("input");
      target.fire("change");
    },
  };
}

it("registers one When to move on group on every section's Content tab", () => {
  expect(dynInspectorGroups().filter(item => item.key === "continue_timing")).toEqual([
    expect.objectContaining({
      lane: "l4", title: "When to move on", target: { kind: "section" }, tab: "content",
    }),
  ]);
});

it("labels the five radio choices and the timer controls and supplies the specified defaults", () => {
  const document = miniDocument(group().html());
  function label(input: MiniNode) {
    return (input.closest("label") ?? document.querySelector(`label[for="${input.id}"]`))!.textContent.trim();
  }
  const radios = document.querySelectorAll(choices);
  expect(radios.map(radio => [radio.value, label(radio)])).toEqual([
    ["tap", "On tap (today)"], ["last_answer", "After the last answer (today's auto-continue)"],
    ["timer", "After a set time"], ["visual", "When a visual finishes"], ["slides", "When the slides finish"],
  ]);
  const help = radios.map(radio => document.getElementById(radio.getAttribute("aria-describedby")!)!.textContent);
  expect(help.every(text => text.trim().length > 0)).toBe(true);
  expect(help.slice(-2)).toEqual([
    "Moves on when the loading bar, ring or chart on this screen finishes.", "Moves on after the last slide.",
  ]);
  const seconds = document.querySelector('input[type="number"][data-l4="move-seconds"]')!;
  expect(label(seconds)).toMatch(/^Move on after\s+s$/);
  expect([seconds.getAttribute("min"), seconds.getAttribute("max"), seconds.getAttribute("step"), seconds.value])
    .toEqual(["0.5", "120", "0.1", "7"]);
  const fill = document.querySelector('input[type="checkbox"][data-l4="move-fill"]')!;
  expect([label(fill), fill.checked]).toEqual(["The button fills while it waits; a tap skips the wait", true]);
});

it("compiles and registers the island script and uses the studio's single writer", () => {
  const register = vi.fn();
  const { script } = group();
  new Script(script).runInNewContext({ window: { __LG_STUDIO_DYN__: { group: register } } });
  expect(register).toHaveBeenCalledExactlyOnceWith("continue_timing", {
    populate: expect.any(Function), collect: expect.any(Function),
  });
  expect(script).toMatch(/\bsetContinueMode\s*\(/);
  expect(script).not.toMatch(/(?:\.continue_mode|\[\s*["']continue_mode["']\s*\])\s*=(?!=)/);
});

it("restores each valid timing ahead of the legacy choice, preserving untouched stored values", () => {
  for (const stored of [
    { mode: "timer", seconds: 0.5, fill: false }, { mode: "timer", seconds: 120 },
    { mode: "visual" }, { mode: "slides" },
  ]) {
    const parsed = parseTiming(stored)!;
    const state: Section = { continue_mode: "auto_advance", continue_timing: stored };
    const ui = studio(state);
    expect(ui.checked()).toEqual([parsed.mode]);
    expect(ui.seconds.closest("[hidden]") === null).toBe(parsed.mode === "timer");
    if (parsed.mode === "timer") {
      expect([Number(ui.seconds.value), ui.fill.checked]).toEqual([parsed.seconds, parsed.fill]);
    }
    ui.selectTab("style");
    expect(ui.collect().continue_timing).toEqual(stored);
    expect(ui.writer).not.toHaveBeenCalled();
  }
});

it.each(["button", "auto_advance"] as const)("uses the existing %s choice when there is no valid stored timing", mode => {
  for (const stored of [
    undefined, null, { mode: "other" }, { mode: "timer", seconds: "7" }, { mode: "timer", seconds: 0 },
    { mode: "timer", seconds: 120.1 }, { mode: "timer", seconds: 2.55 }, { mode: "timer", seconds: 7, fill: 0 },
    { mode: "slides", seconds: 6 }, { mode: "visual", fill: false },
  ]) {
    expect(parseTiming(stored)).toBeNull();
    const state: Section = stored === undefined ? { continue_mode: mode } : { continue_mode: mode, continue_timing: stored };
    const ui = studio(state);
    expect(ui.checked()).toEqual([mode === "auto_advance" ? "last_answer" : "tap"]);
    expect(ui.seconds.closest("[hidden]")).not.toBeNull();
    ui.collect();
    expect(state.continue_timing).toEqual(stored);
    expect(ui.writer).not.toHaveBeenCalled();
  }
});

it("saves one choice at a time and lets the foundation send null when clearing a saved timing", () => {
  const state: Section = { continue_mode: "button" };
  const ui = studio(state);
  expect(ui.collect()).toEqual({});
  ui.choose("last_answer");
  expect(state).toEqual({ continue_mode: "auto_advance" });
  for (const [choice, timing] of [
    ["timer", { mode: "timer", seconds: TIMER_DEFAULT_SECONDS, fill: true }],
    ["visual", { mode: "visual" }], ["slides", { mode: "slides" }],
  ] as const) {
    ui.choose(choice);
    expect(state).toEqual({ continue_mode: "button", continue_timing: timing });
    expect(ui.collect()).toEqual({ continue_timing: timing });
    ui.saved(state);
  }
  ui.choose("tap");
  expect(state).toEqual({ continue_mode: "button" });
  expect(ui.collect()).toEqual({ continue_timing: null });
  ui.choose("slides");
  ui.choose("last_answer");
  expect(state).toEqual({ continue_mode: "auto_advance" });
  expect(ui.collect()).toEqual({ continue_timing: null });
  expect(ui.writer.mock.calls.flat()).toEqual(["auto_advance", "button", "button", "button", "button", "button", "auto_advance"]);
});

it.each([["auto_advance", "last_answer"], ["button", "tap"]] as const)(
  "replaces a saved timer when the existing question control selects %s", (mode, expectedChoice) => {
    const state: Section = { continue_mode: "button" };
    const ui = studio(state);
    ui.choose("timer");
    ui.saved(ui.collect());
    ui.selectPart(question);
    ui.questionChoice(mode);
    expect(ui.collect()).toEqual({ continue_timing: null });
    expect(state).toEqual({ continue_mode: mode });
    ui.selectPart(null);
    expect(ui.checked()).toEqual([expectedChoice]);
    ui.choose("slides");
    expect(ui.collect()).toEqual({ continue_timing: { mode: "slides" } });
    expect(state.continue_mode).toBe("button");
  },
);

it("honors a question choice made before stored timing finishes loading", async () => {
  let finishLoading!: (value: Response) => void;
  const response = new Promise<Response>(resolve => { finishLoading = resolve; });
  const state: Section = { public_id: "section-a", continue_mode: "button" };
  const ui = studio(state, { firstPart: question, fetchSection: () => response });
  ui.questionChoice("auto_advance");
  finishLoading(Response.json({ continue_timing: { mode: "visual" } }));
  await vi.waitFor(() => expect(ui.collect()).toEqual({ continue_timing: null }));
  ui.selectPart(null);
  expect(ui.checked()).toEqual(["last_answer"]);
  expect(state.continue_mode).toBe("auto_advance");
});

it.each([undefined, "Add one choice-style question to use auto-advance."])(
  "restores On tap and shows the refusal, using the current lock note when available (%s)", reason => {
    const state: Section = { continue_mode: "button", continue_timing: { mode: "visual" } };
    const ui = studio(state, { eligible: false, reason });
    ui.choose("last_answer");
    expect(ui.checked()).toEqual(["tap"]);
    expect(ui.writer).toHaveBeenCalledExactlyOnceWith("auto_advance");
    expect(state).toEqual({ continue_mode: "button" });
    ui.collect();
    const prefix = "This screen can't move on by itself after the last answer";
    expect(visibleText(ui.root)).toContain(reason ? prefix + ": " + reason : prefix);
    ui.choose("timer");
    expect(visibleText(ui.root)).not.toContain(prefix);
  },
);

it("rounds valid durations, accepts both endpoints, and saves fill off", () => {
  const state: Section = { continue_mode: "auto_advance" };
  const ui = studio(state);
  ui.choose("timer");
  ui.fill.checked = false;
  ui.fill.fire("change");
  for (const [input, seconds] of [["0.5", 0.5], ["8.86", 8.9], ["120", 120]] as const) {
    ui.seconds.value = input;
    ui.seconds.fire("input");
    ui.seconds.fire("change");
    expect(state).toEqual({ continue_mode: "button", continue_timing: { mode: "timer", seconds, fill: false } });
  }
});

it("keeps the last valid duration during invalid input and clears its inline rule after correction", () => {
  const stored = { mode: "timer", seconds: 4.3, fill: false };
  const state: Section = { continue_mode: "button", continue_timing: stored };
  const ui = studio(state);
  for (const input of ["", "0", "0.49", "120.01", "abc"]) {
    ui.seconds.value = input;
    ui.seconds.fire("input");
    expect(ui.collect().continue_timing).toEqual(stored);
    expect(visibleText(ui.root)).toMatch(/0\.5[^\n]*120/);
  }
  ui.seconds.value = "9.1";
  ui.seconds.fire("change");
  expect(ui.collect().continue_timing).toEqual({ ...stored, seconds: 9.1 });
  expect(visibleText(ui.root)).not.toMatch(/0\.5[^\n]*120/);
});
