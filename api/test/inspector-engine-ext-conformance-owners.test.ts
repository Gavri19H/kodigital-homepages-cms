import { existsSync, readFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import * as binder from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems, type ConformanceInput } from "../src/admin/leadgen/inspector/conformance";
import * as shipped from "../src/admin/leadgen/inspector/spec";
import type { Binding, ScalarBinding, SwapBinding } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import * as frames from "../src/public/leadgen/designs/frames";
import * as themes from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { dynQuoteAreas, dynSectionFields } from "../src/public/leadgen/dynamic/registry";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => { vi.unstubAllGlobals(); });

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
const sections = new URL("sections.json", copy);
const funnels = new URL("funnels.json", copy);
const skipCopy = (!existsSync(sections) || !existsSync(funnels)) && process.env.REQUIRE_LIVE_COPY !== "1";
type Section = { id: number; content_json: string };
type Funnel = { id: number; frame_config_json: string | null; theme_json: string | null };
function rows<T>(file: URL): T[] { return JSON.parse(readFileSync(file, "utf8")); }

function scalar(owner: ScalarBinding["owner"], path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner, path, key: "existing:" + path, ...options };
}

// Use the actual catalogue control and replace just its binding in an isolated entry.
function input(id: string, binding: Binding, liveSections: readonly Section[] = []): ConformanceInput {
  const entry = CATALOGUE.find(e => id.startsWith(e.id + "/"))!;
  const control = entry.controls.find(c => c.id === id)!;
  const spec = shipped.SPEC_FILES.find(s => s.entries.includes(entry.id))!;
  const { lane } = spec;
  const members = Object.fromEntries((control.items ?? []).map(item => [item.id, spec.bindings[item.id]!]));
  return {
    catalogue: [{ ...entry, controls: [control] }], keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections,
    specs: [{ lane, entries: [entry.id], bindings: { [id]: binding, ...members }, pending: [] }],
  };
}

function green(data: ConformanceInput): void {
  const problems = checkConformance(data);
  expect(problems, formatProblems(problems)).toEqual([]);
}

function issue(data: ConformanceInput, check: number, ...details: string[]): void {
  const problems = checkConformance(data);
  for (const detail of details) expect(problems).toContainEqual(expect.objectContaining({
    check, control: Object.keys(data.specs[0]!.bindings)[0], message: expect.stringContaining(detail),
  }));
}

const frameAlign = "theme-progress/look/alignment";
const bodySize = "theme-fonts/sizes/body-text-size";
const timing = "section-settings/order-and-timing/when-the-visual-finishes";
const gap = "section-settings/order-and-timing/gap-between-parts";
const counter = "theme-progress/style/count-the-current-screen-as-done";
const multiId = "part-text/style/alignment";
const presenceId = "part-text/animation/count-up-when-shown";
const pathsId = "part-yes-no/style/picked-answer-looks";
const swapId = "part-free-text/content/allowed";
// The synthetic multi-pick uses all four Text alignment labels. An empty selection still clears the path.
const multi = scalar("part", "layout.align", { forTypes: ["TextBlock"], multi: true, absentOption: "", valueMap: [
  { option: "Left + Centre", stored: "start" }, { option: "Inherit + Centre", stored: "center" },
  { option: "Centre + Right", stored: "end" },
] });
const presence = scalar("part", "props.dyn.count_up", { presence: { on: { from: 3 } } });
const twoPaths = scalar("part", "props.selected_marker", { absentOption: "Outline", valueMap: [
  { option: "Filled", stored: "wash" }, { option: "Tick mark", path: "props.yesLabel", stored: "✓" },
] });
const swap: SwapBinding = { kind: "swap", options: [
  { option: "Anything", type: "FreeTextQuestion" }, { option: "Letters and spaces only", type: "FreeTextQuestion", format: "text" },
  { option: "Numbers only", type: "NumberInputQuestion" }, { option: "Custom rule", type: "BigNumber" },
] };

describe("owner validators without a stored sample", () => {
  it("uses the registered section fields for dynamic settings and continue timing", () => {
    ensureDynamicRegistered();
    const vars = vi.spyOn(dynSectionFields().find(def => def.key === "vars_section")!, "validate");
    const spans = (value: unknown) => input(gap, scalar("section", "dyn.vars_section.spans", { seed: { value } }));
    green(spans({}));
    expect(vars).toHaveBeenCalledWith({ spans: {} });
    issue(spans("invalid"), 4, "invalid_spans", "spans");
    const after = (value: unknown) => input(timing, scalar("section", "continue_timing", { valueMap: [
      { option: "Move on", stored: { mode: "visual" } }, { option: "Turn on Continue", stored: value },
    ] }));
    green(after({ mode: "visual", after: "unlock" }));
    issue(after({ mode: "timer", seconds: -1 }), 4, "invalid_continue_timing", "seconds");
  });

  it("validates the complete quote-area document with the definition for that area", () => {
    ensureDynamicRegistered();
    const validate = vi.spyOn(dynQuoteAreas().find(def => def.area === "progress")!, "validate");
    const hideOn = (on: unknown) => input("theme-progress/style/hide-on-screens-that-are-in-no-step",
      scalar("quote-area:progress", "counter.hide_on", { presence: { on } }));
    green(hideOn([]));
    expect(validate).toHaveBeenCalledWith({ counter: { hide_on: [] } });
    issue(hideOn(true), 4, "invalid_progress_setting", "counter.hide_on");
    const settings = { sections: { segments: [{ label: "Start", screens: [] }], hide_on: [], hide_unmapped: false } };
    const populated = { ...input(counter, scalar("quote-area:progress", "sections.count_current")),
      liveQuoteAreas: [{ area: "progress", json: JSON.stringify(settings) }] };
    green(populated);
    expect(validate).toHaveBeenCalledWith({ sections: { ...settings.sections, count_current: true } });
  });
});

describe.skipIf(skipCopy)("conformance on the copied records", () => {
  it.each(["frame", "funnel-theme"] as const)("validates every %s option on the stored document from funnel 12", owner => {
    const row = rows<Funnel>(funnels).find(f => f.id === 12)!;
    const frame = owner === "frame";
    const raw = JSON.parse((frame ? row.frame_config_json : row.theme_json)!);
    const group = frame ? "progress" : "typography";
    const field = frame ? "align" : "size";
    const path = group + "." + field;
    const id = frame ? frameAlign : bodySize;
    const labels = frame ? ["Left", "Centre", "Right"] : ["Small", "Medium", "Large"];
    const values = frame ? ["left", "center", "right"] : ["s", "m", "l"];
    const record = (value: string) => ({ ...raw, [group]: { ...raw[group], [field]: value } });
    const validate = frame ? vi.spyOn(frames, "validateFrameConfig") : vi.spyOn(themes, "validateTheme");
    const data = (picks: string[]) => ({ ...input(id, scalar(owner, path, {
      valueMap: picks.map((stored, i) => ({ option: labels[i]!, stored })),
    })), liveFunnels: [row] });
    const valid = data(values);
    green(valid);
    for (const value of values) expect(validate).toHaveBeenCalledWith(record(value));
    const refused = validate(record("invalid")).problems.find(problem => problem.severity === "error")!;
    issue(data([...values.slice(0, -1), "invalid"]), 4, refused.path, refused.message, refused.severity);
    const untouched = () => { throw new Error("Untouched owner control was read"); };
    const saved = binder.collect(binder.load(raw, { live: true }), valid.specs[0]!.bindings, untouched, untouched);
    expect(saved).toMatchObject({ changed: false, paths: [] });
    expect(JSON.stringify(saved.record)).toBe(frame ? row.frame_config_json : row.theme_json);
    validate.mockClear();
    green({ ...valid, liveFunnels: [{ frame_config_json: null, theme_json: null }] });
    expect(validate).toHaveBeenCalledWith({ [group]: { [field]: values[0] } });
  });

  it("preserves the section column's sibling settings when validating a timing edit", () => {
    ensureDynamicRegistered();
    const row = rows<Section>(sections).find(s => s.id === 11)!;
    const sample = { ...row, continue_timing_json: JSON.stringify({ mode: "timer", seconds: 4, fill: false }) };
    const validate = vi.spyOn(dynSectionFields().find(def => def.key === "continue_timing")!, "validate");
    green(input(timing, scalar("section", "continue_timing.seconds", { valueMap: [
      { option: "Move on", stored: 2 }, { option: "Turn on Continue", stored: 8 },
    ] }), [sample]));
    expect(validate).toHaveBeenCalledWith({ mode: "timer", seconds: 8, fill: false });
  });

  it.each([
    { id: multiId, binding: multi, section: 11, index: 2, type: "TextBlock" },
    { id: presenceId, binding: presence, section: 11, index: 2, type: "TextBlock" },
    { id: pathsId, binding: twoPaths, section: 4, index: 2, type: "TwoButtonYesNo" },
    { id: swapId, binding: swap, section: 21, index: 3, type: "FreeTextQuestion" },
  ])("checks $id on section $section components[$index]", ({ id, binding, section, index, type }) => {
    const row = rows<Section>(sections).find(s => s.id === section)!;
    const node = JSON.parse(row.content_json).components[index];
    expect(node.type).toBe(type);
    vi.spyOn(shipped, "TYPE_MAPS", "get").mockReturnValue([{ [type]: id.split("/")[0]! }]);
    const calls = vi.spyOn(binder, "collect");
    green(input(id, binding, [row]));
    const results = calls.mock.calls.flatMap(([state], i) =>
      (state.snapshot as { question_id: string }).question_id === node.question_id ? [calls.mock.results[i]!.value] : []);
    expect(results[0]).toEqual({ changed: false, paths: [], record: node });
    expect(JSON.stringify(results[0].record)).toBe(JSON.stringify(node));
    if (id === swapId) {
      expect(results).toHaveLength(1); // Only the untouched round trip. A type swap owns no binder path.
    } else if (id === multiId) {
      for (const align of ["start", "center", "end"]) expect(results).toContainEqual({
        changed: true, paths: ["layout.align"], record: { ...node, layout: { align } },
      });
      expect(results).toContainEqual({ changed: true, paths: ["layout.align"], record: { ...node, layout: {} } });
    } else if (id === presenceId) {
      for (const dyn of [{ count_up: { from: 3 } }, {}]) expect(results).toContainEqual({
        changed: true, paths: [presence.path], record: { ...node, props: { ...node.props, dyn } },
      });
    } else {
      expect(results).toContainEqual({ changed: true, paths: ["props.selected_marker", "props.yesLabel"],
        record: { ...node, props: { yesLabel: "✓" } } });
      expect(results).toContainEqual({ changed: true, paths: [twoPaths.path], record: { ...node, props: {} } });
    }
  });

  it("attributes an extra reported path to the edited option and live node", () => {
    const row = rows<Section>(sections).find(s => s.id === 4)!;
    vi.spyOn(shipped, "TYPE_MAPS", "get").mockReturnValue([{ TwoButtonYesNo: "part-yes-no" }]);
    const collect = binder.collect;
    vi.spyOn(binder, "collect").mockImplementation((...args) => {
      const result = collect(...args);
      return result.paths.includes("props.yesLabel") ? { ...result, paths: [...result.paths, "question_key"] } : result;
    });
    issue(input(pathsId, twoPaths, [row]), 7, "Section 4 components[2]", "Tick mark", "question_key");
  });

  it("reports only net edits when a mapped option shares its loaded parent with another option", () => {
    const row = rows<Section>(sections).find(s => s.id === 11)!;
    const content = JSON.parse(row.content_json);
    const node = content.components[2];
    const countUp = { seconds: 2, from: 3 };
    node.props.dyn = { count_up: countUp };
    const data = input(multiId, scalar("part", presence.path, { absentOption: "Inherit", valueMap: [
      { option: "Left", stored: countUp }, { option: "Centre", path: presence.path + ".seconds", stored: 4 },
      { option: "Right", path: presence.path + ".seconds", stored: 6 },
    ] }), [{ ...row, content_json: JSON.stringify(content) }]);
    vi.spyOn(shipped, "TYPE_MAPS", "get").mockReturnValue([{ TextBlock: "part-text" }]);
    const calls = vi.spyOn(binder, "collect");
    green(data);
    // Exclude the untouched round trip so it cannot satisfy the loaded parent's no-op assertion.
    const results = calls.mock.calls.flatMap(([state], i) => state.touched.has(multiId) ? [calls.mock.results[i]!.value] : []);
    expect(results).toContainEqual({ changed: false, paths: [], record: node });
    for (const seconds of [4, 6]) expect(results).toContainEqual({ changed: true, paths: [presence.path + ".seconds"],
      record: { ...node, props: { ...node.props, dyn: { count_up: { ...countUp, seconds } } } } });
    expect(results).toContainEqual({ changed: true, paths: [presence.path + ".seconds"],
      record: { ...node, props: { ...node.props, dyn: { count_up: { from: 3 } } } } });
  });

  it("validates an alternate path on the selected answer and probes only that answer's stored paths", () => {
    const row = rows<Section>(sections).find(s => s.id === 3)!;
    const node = JSON.parse(row.content_json).components[2];
    expect(node.type).toBe("ButtonAnswerGroup");
    const id = "part-choice/style/picked-answer-looks";
    vi.spyOn(shipped, "TYPE_MAPS", "get").mockReturnValue([{ ButtonAnswerGroup: "part-choice" }]);
    const data = (emphasis: string) => input(id, scalar("part", "choices.$row.style.selected_marker", {
      row: 1, absentOption: "Funnel default", valueMap: [
        { option: "Filled", stored: "wash" }, { option: "Tick mark", stored: "mark" },
        { option: "Outline", path: "choices.$row.style.emphasis", stored: emphasis },
      ],
    }), [row]);
    const calls = vi.spyOn(binder, "collect");
    green(data("normal"));
    expect(calls.mock.results.map(call => call.value)).toContainEqual(expect.objectContaining({
      changed: true, paths: ["choices.1.style.emphasis", "choices.1.style.selected_marker"],
    }));
    issue(data("unknown"), 4, "invalid_choice_style", "choices[1].style.emphasis");
  });

  it("accepts every shipped spec with the copied sections and funnels", () => {
    green({ catalogue: CATALOGUE, specs: shipped.SPEC_FILES, keys: ALL_KEYS, widgets: inspectorWidgets(),
      liveSections: rows<Section>(sections), liveFunnels: rows<Funnel>(funnels),
      // contract ENGINE §8 rule 4, L10-25 (ab594a71). The Flow validator needs v: 1 and the audience picker needs a saved link.
      liveQuoteAreas: [{ area: "flow", json: { v: 1, links: [{ id: "intro", section: "welcome", who: "returning" }] } }] });
  });
});

describe("catalogue option coverage", () => {
  it("rejects an unknown joined label and identifies the uncovered catalogue choice", () => {
    const data = input(multiId, { ...multi, valueMap: multi.valueMap!.map(item =>
      ({ ...item, option: item.option.replace("Right", "Rightward") })) });
    issue(data, 5, '"Rightward"', '"Right"');
  });

  it("recognises a literal plus sign in a catalogue label within a multi-pick", () => {
    const id = "scr-lead-offer/list/filters";
    const labels = CATALOGUE.find(e => e.id === "scr-lead-offer")!.controls.find(c => c.id === id)!.options!;
    const binding = scalar("part", "props.label", { forTypes: ["ContinueButton"], multi: true, absentOption: "",
      valueMap: [{ option: labels.map(o => o.label).join(" + "), stored: "Filters" }] });
    green(input(id, binding));
  });

  it("rejects missing, extra and duplicate swap labels and an unregistered target type", () => {
    const [first, second, third] = swap.options;
    const data = input(swapId, { kind: "swap", options: [
      first!, second!, { ...third!, type: "UnknownQuestion" }, first!, { option: "Custom", type: "FreeTextQuestion" },
    ] });
    issue(data, 5, '"Custom rule"', '"Custom"', '"Anything"', "UnknownQuestion");
  });
});
