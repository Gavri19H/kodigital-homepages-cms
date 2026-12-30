import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { Binding, ScalarBinding, SwapBinding } from "../src/admin/leadgen/inspector/types";
import { miniDocument } from "./helpers/mini-dom";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const show = "part-timer/content/show";
const countUp = "part-text/animation/count-up-when-shown";
const look = "part-slider/style/look";
const kind = "part-free-text/content/kind-of-answer";
const formatPath = "props.format";
const countPath = "props.dyn.count_up";
const sliderPath = "props.slider_type";
const rulerPath = "props.dyn.slider_look.look";

type Part = { type: string; question_id: string; props: Record<string, unknown> };
interface Client {
  populate(entry: string, record: Part): void;
  collect(record: Part): { record: Part; changed: boolean };
  changes(): { control: string; path: string }[];
  collectOwners(): unknown[];
  seedNewPart(type: string): object;
  studio?: { swapType?(record: Part, option: SwapBinding["options"][number]): boolean | void };
}

function part(section: number, component: number): Part {
  const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(copy, "utf8"));
  return JSON.parse(rows.find(row => row.id === section)!.content_json).components[component];
}

function scalar(path: string, options: Partial<ScalarBinding>): ScalarBinding {
  return { kind: "scalar", owner: "part", key: "existing:" + path, path, ...options };
}

function panel(id: string, binding: Binding, node: Part, otherBindings: Record<string, Binding> = {}) {
  const entry = id.split("/")[0]!;
  const bindings = { ...otherBindings, [id]: binding };
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries: [entry], bindings, pending: [] }]);
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{ Timer: "part-timer" }]);
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Client };
  const selected = { node };
  new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => selected.node });
  const client = window.__LG_INSPECTOR__;
  const bytes = JSON.stringify(node);
  client.populate(entry, node);
  const fieldOf = (control: string) => document.querySelector(`[data-insp-control="${control}"]`)!;
  const field = fieldOf(id);
  const input = (control = id) => fieldOf(control).querySelector("[data-insp-input]")!;
  const pressed = () => field.querySelectorAll('[data-insp-option][aria-pressed="true"]').map(el => el.getAttribute("data-insp-option"));
  const pick = (label: string) => field.querySelectorAll("[data-insp-option]").find(el => el.getAttribute("data-insp-option") === label)!.click();
  function unchanged() {
    const result = client.collect(node);
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(bytes);
    expect(JSON.stringify(node)).toBe(bytes);
    expect(client.changes()).toEqual([]);
    expect(client.collectOwners()).toEqual([]);
  }
  function changed(expected: Part, paths: string[]) {
    expect(client.collect(node)).toEqual({ record: expected, changed: true });
    expect(client.changes().map(change => [change.control, change.path]).sort()).toEqual(paths.map(path => [id, path]).sort());
    expect(JSON.stringify(node)).toBe(bytes);
  }
  return { client, selected, field, input, pressed, pick, unchanged, changed };
}

const presence = scalar(countPath, { presence: { on: { from: 3 } } });
const multi = scalar(formatPath, {
  multi: true, absentOption: "", seed: "drawn", valueMap: [
    { option: "Minutes + Seconds", stored: "mmss" },
    { option: "Hours + Minutes + Seconds", stored: "hmmss" },
  ],
});
const slider = scalar(sliderPath, {
  absentOption: "One handle", valueMap: [
    { option: "Two handles (range)", stored: "dual_range" },
    { option: "Ruler", stored: "ruler", path: rulerPath },
  ],
});

afterEach(() => { vi.restoreAllMocks(); });

describe.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("C6 scalar forms on live-copy parts", () => {
  it("keeps a stored count-up object checked and deletes only its path when switched off", () => {
    const node = part(11, 2);
    node.props.dyn = { count_up: {} };
    const ui = panel(countUp, presence, node);
    const toggle = ui.input();
    expect(toggle.checked).toBe(true);
    ui.unchanged();
    toggle.fire("change");
    ui.unchanged();
    toggle.checked = false;
    toggle.fire("change");
    ui.changed({ ...node, props: { ...node.props, dyn: {} } }, [countPath]);
    toggle.checked = true;
    toggle.fire("change");
    ui.unchanged();
  });

  it("writes the configured presence value only when the path is absent", () => {
    const node = part(11, 2);
    const ui = panel(countUp, presence, node);
    const toggle = ui.input();
    expect(toggle.checked).toBe(false);
    ui.unchanged();
    toggle.checked = true;
    toggle.fire("change");
    ui.changed({ ...node, props: { ...node.props, dyn: { count_up: { from: 3 } } } }, [countPath]);
    toggle.checked = false;
    toggle.fire("change");
    ui.unchanged();
  });

  it.each([false, null])("recognizes stored %j as present and keeps it when checked", value => {
    const node = part(11, 2);
    node.props.dyn = { count_up: value };
    const ui = panel(countUp, presence, node);
    expect(ui.input().checked).toBe(true);
    ui.input().fire("change");
    ui.unchanged();
  });

  it("maps Timer Show chips in catalogue order, repopulates all three and clears the empty selection", () => {
    // No Timer is present in the live copy. Use its real panel over an unmodified live TextBlock.
    const node = part(11, 2);
    const ui = panel(show, multi, node);
    expect(ui.pressed()).toEqual([]);
    expect(ui.client.seedNewPart("Timer")).toEqual({ format: "mmss" });
    ui.unchanged();
    ui.pick("Seconds");
    ui.pick("Minutes");
    ui.changed({ ...node, props: { ...node.props, format: "mmss" } }, [formatPath]);
    ui.pick("Hours");
    const timed = { ...node, props: { ...node.props, format: "hmmss" } };
    ui.changed(timed, [formatPath]);

    const reopened = panel(show, multi, timed);
    expect(reopened.pressed()).toEqual(["Hours", "Minutes", "Seconds"]);
    reopened.unchanged();
    reopened.pick("Minutes");
    reopened.pick("Seconds");
    reopened.pick("Hours");
    expect(reopened.pressed()).toEqual([]);
    reopened.changed(node, [formatPath]);
  });

  it("recognizes the catalogue's literal plus sign in both single and joined multi-chip labels", () => {
    const filters = "scr-lead-offer/list/filters";
    const request = "Request + fixed ▾";
    const week = "Last 7 days ▾";
    const binding = scalar("props.filters", { multi: true, valueMap: [
      { option: request, stored: "request" },
      { option: request + " + " + week, stored: "request_week" },
    ] });
    const node = part(11, 2);
    const single = { ...node, props: { ...node.props, filters: "request" } };
    const joined = { ...node, props: { ...node.props, filters: "request_week" } };
    const ui = panel(filters, binding, single);
    expect(ui.pressed()).toEqual([request]);
    ui.unchanged();
    ui.pick(week);
    ui.changed(joined, ["props.filters"]);
    const reopened = panel(filters, binding, joined);
    expect(reopened.pressed()).toEqual([request, week]);
    reopened.unchanged();
  });

  it("moves Slider Look between its two paths in both directions, preserving existing parents", () => {
    const node = part(11, 3);
    const range = { ...node, props: { ...node.props, slider_type: "dual_range" } };
    const ruler = { ...node, props: { ...node.props, dyn: { slider_look: { look: "ruler" } } } };
    const rangeUI = panel(look, slider, range);
    expect(rangeUI.pressed()).toEqual(["Two handles (range)"]);
    rangeUI.unchanged();
    rangeUI.pick("Ruler");
    rangeUI.changed(ruler, [sliderPath, rulerPath]);

    const rulerUI = panel(look, slider, ruler);
    expect(rulerUI.pressed()).toEqual(["Ruler"]);
    rulerUI.unchanged();
    rulerUI.pick("Two handles (range)");
    const cleared = { ...node, props: { ...node.props, dyn: { slider_look: {} } } };
    rulerUI.changed({ ...cleared, props: { ...cleared.props, slider_type: "dual_range" } }, [sliderPath, rulerPath]);
    rulerUI.pick("One handle");
    rulerUI.changed(cleared, [rulerPath]);
  });

  it("shows unmatched alternate values as Custom (kept) and clears each competing leaf on a pick", () => {
    const trackPath = "props.dyn.slider_look.track_thickness";
    const binding = { ...slider, valueMap: [
      ...slider.valueMap!,
      { option: "Dial", stored: "dial", path: rulerPath },
      { option: "Stepper − 3 +", stored: "thin", path: trackPath },
    ] };
    const node = part(11, 3);
    const old = { ...node, props: { ...node.props, dyn: { slider_look: { look: "vintage" } } } };
    const ui = panel(look, binding, old);
    const kept = ui.field.querySelector("[data-insp-custom-kept]")!;
    expect(kept.textContent).toBe("Custom (kept)");
    expect(kept.getAttribute("aria-pressed")).toBe("true");
    expect(kept.getAttribute("title")).toBe("vintage");
    ui.unchanged();

    const mixed = { ...node, props: { ...node.props, slider_type: "dual_range",
      dyn: { slider_look: { look: "vintage", track_thickness: "thin", value_shown: "above" } } } };
    const mixedUI = panel(look, binding, mixed);
    mixedUI.unchanged();
    mixedUI.pick("Ruler");
    mixedUI.changed({ ...node, props: { ...node.props, dyn: { slider_look: { look: "ruler", value_shown: "above" } } } },
      [rulerPath, sliderPath, trackPath]);
  });

  it("keeps the siblings in a loaded binding path when the selected option writes a child", () => {
    const node = part(11, 3);
    const settings = { track_thickness: "thin", value_shown: "above" };
    node.props.dyn = { slider_look: settings };
    const binding = scalar("props.dyn.slider_look", { valueMap: [
      { option: "Dial", stored: "dial" }, { option: "Ruler", path: rulerPath, stored: "ruler" },
    ] });
    const ui = panel(look, binding, node);
    ui.unchanged();
    ui.pick("Ruler");
    ui.changed({ ...node, props: { ...node.props, dyn: { slider_look: { ...settings, look: "ruler" } } } }, [rulerPath]);
  });

  it("requires the question_key unlock when that alternate path would be cleared", () => {
    const original = part(11, 3);
    const node = { ...original, question_key: "income_range" };
    const bytes = JSON.stringify(node);
    const binding = scalar(sliderPath, { lock: { when: "live", fields: ["question_key"] }, valueMap: [
      { option: "Two handles (range)", stored: "dual_range" },
      { option: "Ruler", path: "question_key", stored: "income_range" },
    ] });
    const ui = panel(look, binding, node);
    expect(ui.field.getAttribute("data-insp-lock-path")).toBe("question_key");
    ui.unchanged();
    const state = load(node, { live: true });
    const gather = () => collect(state, { [look]: binding }, () => "Two handles (range)", vi.fn());
    expect(gather()).toEqual({ record: node, changed: false, paths: [] });
    touch(state, look);
    touch(state, "unlock:" + sliderPath);
    const result = gather();
    expect(result).toEqual({ record: node, changed: false, paths: [] });
    expect(JSON.stringify(result.record)).toBe(bytes);
    const confirmed = load(node, { live: true });
    touch(confirmed, look);
    touch(confirmed, "unlock:question_key");
    expect(collect(confirmed, { [look]: binding }, () => "Two handles (range)", vi.fn())).toEqual({
      record: { ...original, props: { ...original.props, slider_type: "dual_range" } },
      changed: true, paths: [sliderPath, "question_key"],
    });
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("matches the first answer type and format and dispatches one Studio swap per select pick", () => {
    const node = part(21, 3);
    const options = [
      { option: "Any text", type: "FreeTextQuestion", format: "text" },
      { option: "Text", type: "FreeTextQuestion" },
      { option: "Number", type: "NumberInputQuestion", format: "number" },
    ];
    const binding: SwapBinding = { kind: "swap", options };
    const ui = panel(kind, binding, node);
    const select = ui.input();
    expect(select.tagName).toBe("SELECT");
    expect(select.querySelectorAll("option").map(el => el.value)).toEqual(options.map(option => option.option));
    expect(select.value).toBe("Text");
    ui.unchanged();
    select.value = "Number";
    select.fire("change");
    expect(select.value).toBe("Text");
    const decline = vi.fn(() => false);
    ui.client.studio = { swapType: decline };
    select.value = "Number";
    select.fire("change");
    expect(decline).toHaveBeenCalledTimes(1);
    expect(select.value).toBe("Text");
    ui.unchanged();
    const swapType = vi.fn();
    ui.client.studio = { swapType };
    select.value = "Number";
    select.fire("input");
    select.fire("change");
    expect(swapType).toHaveBeenCalledTimes(1);
    expect(swapType.mock.calls[0]![0]).toBe(node);
    expect(swapType.mock.calls[0]![1]).toEqual(options[2]);
    ui.unchanged();

    const formatted = panel(kind, binding, { ...node, props: { ...node.props, format: "text" } });
    expect(formatted.input().value).toBe("Any text");
    formatted.unchanged();
  });

  it("passes the Studio-installed collected node to the next swap", () => {
    const node = part(21, 3);
    const placeholder = "part-free-text/content/placeholder";
    const path = "props.placeholder";
    const options = [
      { option: "Any text", type: "FreeTextQuestion" },
      { option: "Number", type: "NumberInputQuestion", format: "number" },
    ];
    const ui = panel(kind, { kind: "swap", options }, node, { [placeholder]: scalar(path, {}) });
    ui.unchanged();
    const input = ui.input(placeholder);
    input.value = "Answer here";
    input.fire("input");
    const saved = ui.client.collect(node);
    expect(saved).toEqual({ record: { ...node, props: { ...node.props, placeholder: "Answer here" } }, changed: true });
    expect(saved.record).not.toBe(node);
    ui.selected.node = saved.record;
    const swapType = vi.fn();
    ui.client.studio = { swapType };
    const select = ui.input();
    select.value = "Number";
    select.fire("change");
    expect(swapType).toHaveBeenCalledTimes(1);
    expect(swapType.mock.calls[0]![0]).toBe(saved.record);
    expect(swapType.mock.calls[0]![1]).toEqual(options[1]);
    expect(ui.client.collect(saved.record)).toEqual({ record: saved.record, changed: false });
    expect(ui.client.changes().map(change => [change.control, change.path])).toEqual([[placeholder, path]]);
  });

  it("preserves a swap chip's record when Studio is absent and calls the hook when available", () => {
    const node = part(21, 3);
    node.props.maxLen = 42;
    const options = [
      { option: "Anything", type: "FreeTextQuestion" },
      { option: "Letters and spaces only", type: "FreeTextQuestion", format: "text" },
      { option: "Numbers only", type: "NumberInputQuestion", format: "number" },
      { option: "Custom rule", type: "FreeTextQuestion", format: "text" },
    ];
    const ui = panel("part-free-text/content/allowed", { kind: "swap", options }, node);
    expect(ui.pressed()).toEqual(["Anything"]);
    ui.unchanged();
    ui.pick("Numbers only");
    expect(ui.pressed()).toEqual(["Anything"]);
    ui.unchanged();
    ui.client.studio = {};
    ui.pick("Numbers only");
    expect(ui.pressed()).toEqual(["Anything"]);
    ui.unchanged();
    const swapType = vi.fn();
    ui.client.studio = { swapType };
    ui.pick("Anything");
    expect(swapType).not.toHaveBeenCalled();
    ui.unchanged();
    ui.pick("Numbers only");
    expect(swapType).toHaveBeenCalledTimes(1);
    expect(swapType.mock.calls[0]![0]).toBe(node);
    expect(swapType.mock.calls[0]![1]).toEqual(options[2]);
    ui.unchanged();
  });
});
