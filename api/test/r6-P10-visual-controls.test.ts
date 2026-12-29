// Walk 38, Walk 26, Walk 03 and WF 12 from F/prod-snapshot-3. The fallback
// records are the exported Visual nodes, so this suite also runs in CI.
import { existsSync, readFileSync } from "node:fs";
import { createContext, runInContext, Script } from "node:vm";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument, miniWindow, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

type Data = Record<string, unknown>;
interface Part { type: string; question_id: string; props: Data; children?: Part[] }
const path = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const snapshot = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as { id: number; content_json: string }[] : undefined;
const samples: Record<string, [number, Part]> = {
  "part-line-chart": [82, {"type": "Visual", "question_id": "q_mxdwyujh_aoe9", "props": {"kind": "line", "fill": {"mode": "time", "seconds": 2, "show": "none"}, "end": {"var": "answer:q_q_mxdwpvrh_6db9"}, "line": {"shape": "ease_out", "points": 4, "labels": "ends", "area": false, "gradient": false, "from_date": {"var": "ready:today"}, "to_date": {"var": "calc:c8"}, "zone": {"after": "end", "label": "Maintain weight"}, "callout": {"point": "end", "text": "Goal"}}, "axis_ticks": {"start_label": "NOW"}, "title": "Weight projection line chart", "start": {"var": "answer:q_q_mxdwpvs3_d4dk"}}}],
  "part-scale": [116, {"type": "Visual", "question_id": "q_mxdz85tv_gi96", "props": {"kind": "scale", "fill": {"mode": "value", "seconds": 1, "show": "none"}, "start": {"var": "calc:c1"}, "scale": {"zones": [{"upto": 18.5, "tone": "mid", "label": "UNDERWEIGHT"}, {"upto": 25, "tone": "good", "label": "NORMAL"}, {"upto": 30, "tone": "mid", "label": "OVERWEIGHT"}, {"upto": 40, "tone": "bad", "label": "HIGH"}], "you_label": "You — {{v:s1}}"}, "min": {"num": 15}, "max": {"num": 40}, "dyn": {"vars": {"spans": {"s1": {"var": "calc:c1"}}}}}}],
  "part-ring-loader": [98, {"type": "Visual", "question_id": "q_mxdxp21s_5nda", "props": {"kind": "ring", "fill": {"mode": "time", "seconds": 0.8, "show": "number"}, "end": {"num": 7500}, "max": {"num": 7500}, "ring": {"emoji": "🚶‍♀️", "word": "STEPS"}}}],
  "weeks": [126, {"type": "Visual", "question_id": "q_mxeqtyyu_l9mo", "props": {"kind": "line", "fill": {"mode": "value", "seconds": 1, "show": "none"}, "start": {"var": "answer:q_q_mxer85rd_4bek"}, "end": {"var": "answer:q_q_mxer8fbm_7lru"}, "line": {"shape": "ease_out", "points": 4, "labels": "words", "area": true, "gradient": true, "start_word": "Now", "end_word": "After 4 weeks"}, "axis_ticks": {"weeks": true, "week_word": "Week"}}}],
};

function realPart(key: string): Part {
  const [id, sample] = samples[key]!;
  if (!snapshot) return structuredClone(sample);
  function find(nodes: Part[]): Part | undefined {
    for (const node of nodes) {
      if (node.question_id === sample.question_id) return node;
      const nested = find(node.children ?? []);
      if (nested) return nested;
    }
  }
  return find(JSON.parse(snapshot.find(row => row.id === id)!.content_json).components)!;
}

const entries = { line: "part-line-chart", scale: "part-scale", ring: "part-ring-loader" } as const;
const chart = "props.dyn.chart.";
type Case = [entry: keyof typeof entries, suffix: string, path: string, before: unknown, shown: string | boolean, pick: string | boolean, after: unknown];
const pull = "style/more-placement/pull-up-over-the-part-above";
const cases: Case[] = [
  ["line", "content/along-the-bottom", chart + "axis_labels", "weeks", "Weeks", "Nothing", "none"],
  ["line", "content/labels-along-the-bottom/label-every-month", "props.axis_ticks.every_month", true, true, false, false],
  ["line", "style/start-colour", chart + "line_start_colour", "accent", "accent", "brand_secondary", "brand_secondary"],
  ["line", "style/end-colour", chart + "line_end_colour", "error", "error", "border", "border"],
  ["line", pull, "props.dyn.pull_up", { step: "sm" }, "Small", "Large", { step: "lg" }],
  ["line", "animation/line-draws", chart + "line_draws", "left_to_right", "Left to right", "Appears at once", "instant"],
  ["line", "action/redraws-at-once-when-an-answer-on-this-screen-changes", chart + "redraw", true, true, false, false],
  ["scale", "content/numbers-under-the-zone-edges", "props.scale.numbers_under_zone", true, true, false, false],
  ["scale", "style/track", "props.scale.track", "blocks", "Blocks", "One colour", "one_colour"],
  ["scale", "style/marker", "props.scale.marker_look", "line", "Line", "Pin", "pin"],
  ["scale", "style/zone-labels", chart + "zone_labels", "under", "Under the scale", "Hidden", "hidden"],
  ["scale", "style/visitor-s-zone-label", "props.scale.your_zone_label", "bold", "Bold", "Same as the others", "same_as_others"],
  ["scale", "style/thickness", chart + "scale_thickness", "thin", "Thin", "Thick", "thick"],
  ["scale", pull, "props.dyn.pull_up", { step: "md" }, "Medium", "Small", { step: "sm" }],
  ["scale", "animation/marker", "props.scale.marker", "slides", "Slides from the lowest end to the value", "Appears at the value", "at_value"],
  ["scale", "animation/bubble", "props.scale.bubble", "with_marker", "With the marker", "Pops in when the marker stops", "after_marker"],
  ["scale", "action/moves-at-once-when-an-answer-on-this-screen-changes", chart + "redraw", true, true, false, false],
  ["ring", "content/line-under-the-ring", chart + "ring_caption", "Building your plan", "Building your plan", "Your plan is ready", "Your plan is ready"],
  ["ring", "style/track-colour", chart + "ring_track_colour", "border", "border", "accent", "accent"],
  ["ring", "style/number-size", chart + "number_size", "medium", "Medium", "Extra large", "extra_large"],
  ["ring", pull, "props.dyn.pull_up", { step: "lg" }, "Large", "Medium", { step: "md" }],
  ["ring", "animation/number-counts", chart + "number_counts", "with_ring", "With the ring", "Off", "off"],
  ["ring", "animation/repeat", chart + "ring_repeat", "once", "Once", "Loop until the screen ends", "loop"],
];

function set(node: Part, path: string, value: unknown) {
  let parent = node as unknown as Data;
  const parts = path.split(".");
  const key = parts.pop()!;
  for (const part of parts) {
    parent[part] ??= {};
    parent = parent[part] as Data;
  }
  parent[key] = value;
}

const code = new Script(inspectorClientScript());
function open(entry: string, node: Part) {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const window = miniWindow() as ReturnType<typeof miniWindow> & { __LG_INSPECTOR__: {
    select(part: Part): void;
    collect(part: Part): { changed: boolean; record: Part };
    changes(): unknown[];
  } };
  code.runInNewContext({ document, window, selectedNode: () => node });
  const client = window.__LG_INSPECTOR__;
  client.select(node);
  return { client, field: (suffix: string) => document.querySelector(`[data-insp-control="${entry}/${suffix}"]`)! };
}

function selected(field: MiniNode) {
  const choice = field.querySelector('[data-insp-option][aria-pressed="true"]');
  if (choice) return choice.getAttribute("data-insp-option");
  const input = field.querySelector("input, select, textarea");
  if (!input) throw new Error("Missing control input");
  return input.getAttribute("type") === "checkbox" ? input.checked : input.value;
}

function edit(field: MiniNode, value: string | boolean) {
  const button = field.querySelectorAll("[data-insp-option]").find(item => item.getAttribute("data-insp-option") === value);
  if (button) { button.click(); return; }
  const input = field.querySelector("input, select, textarea")!;
  if (typeof value === "boolean") input.checked = value;
  else input.value = value;
  input.fire(input.getAttribute("type") === "checkbox" || input.tagName === "SELECT" ? "change" : "input");
}

function bound(entry: string, suffix: string) {
  const id = entry + "/" + suffix;
  expect(spec.bindings[id], id).toBeDefined();
  expect(spec.pending).not.toContain(id);
  expect(PENDING_CONTROLS[id]).toBeUndefined();
}

it.each(cases)("%s %s shows the stored setting, edits only its field, and rejects invalid storage", (kind, suffix, path, before, shown, pick, after) => {
  const entry = entries[kind];
  bound(entry, suffix);
  const part = realPart(entry);
  if (path.startsWith(chart)) {
    expect(part).not.toHaveProperty(path);
    expect(defaultVisualProps(kind)).not.toHaveProperty(path.slice(6));
  }
  set(part, path, before);
  const bytes = JSON.stringify(part);
  const ui = open(entry, part);
  const field = ui.field(suffix);
  expect(selected(field)).toBe(shown);
  expect(ui.client.changes()).toEqual([]);
  expect(ui.client.collect(part)).toEqual({ changed: false, record: part });
  edit(field, pick);
  const saved = ui.client.collect(part);
  const expected = structuredClone(part);
  set(expected, path, after);
  expect(saved).toEqual({ changed: true, record: expected });
  expect(JSON.stringify(part)).toBe(bytes);
  expect(validateSectionContent({ components: [expected] }).errors).toEqual([]);
  const reloaded = open(entry, saved.record);
  expect(selected(reloaded.field(suffix))).toBe(pick);
  set(expected, path, 9000);
  expect(validateSectionContent({ components: [expected] }).errors.length).toBeGreaterThan(0);
});

it("reads the saved weeks axis before its first explicit choice and keeps the time range", () => {
  const node = realPart("weeks");
  const suffix = "content/along-the-bottom";
  bound(entries.line, suffix);
  const ui = open(entries.line, node);
  expect(selected(ui.field(suffix))).toBe("Weeks");
  edit(ui.field(suffix), "Nothing");
  const expected = structuredClone(node);
  set(expected, chart + "axis_labels", "none");
  expect(ui.client.collect(node)).toEqual({ changed: true, record: expected });
});

it("initializes just the required scale fields on an older Walk Visual's first nested edit", () => {
  const node = realPart(entries.scale);
  delete node.props.scale;
  const ui = open(entries.scale, node);
  const suffix = "style/track";
  bound(entries.scale, suffix);
  expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
  edit(ui.field(suffix), "Blocks");
  const expected = structuredClone(node);
  expected.props.scale = { ...defaultVisualProps("scale").scale, track: "blocks" };
  expect(ui.client.collect(node)).toEqual({ changed: true, record: expected });
  expect(validateSectionContent({ components: [expected] }).errors).toEqual([]);
});

it("edits one named zone message, preserves its stored index and rejects duplicate indices", () => {
  const node = realPart(entries.scale);
  const suffix = "content/message-for-the-visitor-s-zone";
  bound(entries.scale, suffix);
  const path = "props.scale.zone_messages";
  const other = { zone: 3, message: "Second saved message" };
  set(node, path, [other, { zone: 1, message: "Normal range" }]);
  const ui = open(entries.scale, node);
  const field = ui.field(suffix);
  expect(field.textContent).toContain("NORMAL");
  const input = field.querySelector('[data-p10-zone="1"]')!;
  expect(input.value).toBe("Normal range");
  expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
  input.value = "Your BMI is in the normal range";
  input.fire("input");
  const expected = structuredClone(node);
  set(expected, path, [other, { zone: 1, message: input.value }]);
  expect(ui.client.collect(node)).toEqual({ changed: true, record: expected });
  expect(validateSectionContent({ components: [expected] }).errors).toEqual([]);
  set(expected, path, [other, other]);
  expect(validateSectionContent({ components: [expected] }).errors.length).toBeGreaterThan(0);
});

it("reads the Walk ring emoji and clears only the centre icon", () => {
  const node = realPart(entries.ring);
  const suffix = "content/above-the-number";
  bound(entries.ring, suffix);
  const ui = open(entries.ring, node);
  const field = ui.field(suffix);
  expect(selected(field)).toBe("Emoji");
  expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
  edit(field, "Nothing");
  const expected = structuredClone(node);
  delete (expected.props.ring as Data).emoji;
  expect(ui.client.collect(node)).toEqual({ changed: true, record: expected });
  set(expected, "props.ring.picture", "../bad");
  expect(validateSectionContent({ components: [expected] }).errors.length).toBeGreaterThan(0);
});

it.each([entries.line, entries.scale])("opens %s Card around it without changing the part", entry => {
  const node = realPart(entry);
  bound(entry, "style/card-around-it");
  expect(open(entry, node).client.collect(node)).toEqual({ changed: false, record: node });
});

interface Hooks {
  renderComponent(component: Data, host: MiniNode): boolean;
  screenEnter(i: number, section: { section_public_id: string }, screen: MiniNode): void;
  screenLeave(i: number, section: { section_public_id: string }): void;
  answer(key: string, value: unknown): void;
}

let packs: Awaited<ReturnType<typeof buildDynamicRuntime>>["packs"];
beforeAll(async () => { packs = (await buildDynamicRuntime()).packs; }, 120000);

function page(node: Part, chart: Data, answers: Data = {}) {
  function project() {
    const comp = toPublicComponent({ ...node });
    const config = { sections: [{ components: [comp] }] } as unknown as LeadgenPublicConfig;
    return { comp, required: packsFor(config).first };
  }
  expect(project().required).not.toContain("r6-p10");
  set(node, "props.dyn.chart", chart);
  const { comp, required } = project();
  expect(required).toContain("r6-p10");
  const id = comp.dyn_id;
  const document = miniDocument(`<html lang="en"><head></head><body><section data-lg-section-id="s">
    <div data-lg-dyn="Visual" data-lg-dyn-id="${id}">${visualDef.renderServer!({ ...node })}</div></section></body></html>`);
  const screen = document.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  const computed = (el: MiniNode) => ({ direction: "ltr", getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.defineProperty(root.style, "getPropertyValue", { value: computed(root).getPropertyValue });
  const events: string[] = [];
  Object.assign(host, { dispatchEvent: (event: Event) => { events.push(event.type); return true; } });
  function element(name: string) {
    const el = document.createElement(name);
    if (name === "text") Object.assign(el, { getComputedTextLength: () => el.textContent.length * 6 });
    if (name === "div") Object.assign(el, { offsetHeight: 32 });
    return el;
  }
  const hooks = new Map<string, Hooks>();
  const runtime = { vars: (ref: string) => answers[ref], emit: vi.fn(),
    register: (name: string, api: Hooks) => hooks.set(name, api) };
  const browser = Object.assign(new EventTarget(), { __LG_DYN__: runtime });
  let now = 0, frameId = 0;
  const frames = new Map<number, (ms: number) => void>();
  const timers = new Map<number, () => void>();
  const context = createContext({
    window: browser, document: { ...document, createElement: element, createElementNS: (_ns: string, name: string) => element(name) },
    getComputedStyle: computed, CustomEvent, performance: { now: () => now }, matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (cb: (ms: number) => void) => { frames.set(++frameId, cb); return frameId; },
    cancelAnimationFrame: (id: number) => frames.delete(id),
    setTimeout: (cb: () => void) => { timers.set(++frameId, cb); return frameId; },
    clearTimeout: (id: number) => timers.delete(id),
  });
  for (const name of required.filter(name => visualDef.packs.includes(name) || name === "r6-p10")) {
    runInContext(packs[name]!.js, context);
  }
  const visual = hooks.get(comp.dyn?.chart ? "r6-p10" : "l6")!;
  expect(visual.renderComponent(comp, host)).toBe(true);
  const section = { section_public_id: "s" };
  visual.screenEnter(0, section, screen);
  return { root, host, events, frames,
    at(ms: number) {
      now = ms;
      for (const [id, cb] of [...frames]) { frames.delete(id); cb(ms); }
    },
    answer(ref: string, value: unknown) { answers[ref] = value; visual.answer(ref.replace(/^answer:/, ""), value); },
    refresh(ref: string, value: unknown) {
      answers[ref] = value;
      browser.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: [ref] } }));
    },
    leave() { visual.screenLeave(0, section); },
  };
}

it("renders independent line endpoint colours and hides only the bottom labels", () => {
  const node = realPart("weeks");
  const p = page(node, { axis_labels: "none", line_start_colour: "accent", line_end_colour: "brand_secondary" });
  const stops = p.root.querySelectorAll("linearGradient")[0]!.querySelectorAll("stop");
  expect(stops.map(stop => stop.getAttribute("stop-color"))).toEqual(["var(--lg-dyn-role-accent)", "var(--lg-dyn-role-brand_secondary)"]);
  expect(p.root.textContent).not.toContain("Week 2");
  expect(p.root.textContent).toContain("After 4 weeks");
  const solid = page(realPart(entries.line), { line_end_colour: "accent" });
  expect(solid.root.querySelectorAll("circle").at(-1)?.getAttribute("fill")).toBe("var(--lg-dyn-role-accent)");
});

it("an instant line is drawn on entry and turning off redraw holds the saved start and end after an answer", () => {
  const node = realPart(entries.line);
  const ref = (node.props.start as { var: string }).var;
  const p = page(node, { line_draws: "instant", redraw: false }, { [ref]: 80 });
  expect(p.root.querySelector("[pathLength]")!.getAttribute("stroke-dashoffset")).toBe("0");
  expect(p.root.textContent).toContain("80");
  p.answer(ref, 60);
  expect(p.root.textContent).toContain("80");
});

it("draws a thick scale with hidden labels and holds its marker when redraw is off", () => {
  const node = realPart(entries.scale);
  const p = page(node, { scale_thickness: "thick", zone_labels: "hidden", redraw: false }, { "calc:c1": 25 });
  p.at(1000);
  expect(p.root.querySelector("[data-lg-dyn-scale-bar]")!.style.height).toBe("16px");
  const labels = p.root.querySelector("[data-lg-dyn-scale-labels]");
  expect(!labels || labels.hidden || labels.style.display === "none").toBe(true);
  expect(p.root.querySelector("[data-lg-dyn-scale-marker]")!.style.left).toBe("40%");
  p.refresh("calc:c1", 35);
  expect(p.root.querySelector("[data-lg-dyn-scale-marker]")!.style.left).toBe("40%");
});

it("keeps a static ring number while its arc fills, with an independently sized number, track and caption", () => {
  const node = realPart(entries.ring);
  const p = page(node, { ring_track_colour: "accent", number_size: "extra_large", number_counts: "off", ring_caption: "Your plan is ready" });
  const count = p.root.querySelector("[data-lg-dyn-count]")!;
  expect(count.textContent.replace(/\D/g, "")).toBe("7500");
  expect(count.style.fontSize).toBeTruthy();
  const [track, arc] = p.root.querySelectorAll("circle");
  expect(track!.getAttribute("stroke")).toBe("var(--lg-dyn-role-accent)");
  const caption = p.host.querySelector("[data-lg-ring-caption]")!;
  expect(caption.textContent).toBe("Your plan is ready");
  expect(caption.closest('[role="img"]') === null).toBe(true);
  const offset = () => Number(arc!.getAttribute("stroke-dashoffset"));
  const first = offset();
  p.at(400);
  expect(offset()).toBeCloseTo(first / 2);
  expect(count.textContent.replace(/\D/g, "")).toBe("7500");
});

it("restarts a repeating ring from its start, emits a single finish and cancels when the screen leaves", () => {
  const p = page(realPart(entries.ring), { ring_repeat: "loop" });
  const count = () => Number(p.root.querySelector("[data-lg-dyn-count]")!.textContent.replace(/\D/g, ""));
  p.at(400);
  expect(count()).toBe(3750);
  p.at(800);
  p.at(1000);
  expect(count()).toBeGreaterThan(0);
  expect(count()).toBeLessThan(3750);
  p.at(1600);
  expect(p.events.filter(event => event.includes("finished"))).toHaveLength(1);
  p.leave();
  expect(p.frames.size).toBe(0);
});

it("animates a value ring's arc and number from the stored start within its authored bounds", () => {
  const node = realPart(entries.ring);
  Object.assign(node.props, { start: { num: 40 }, end: { num: 90 }, min: { num: 20 }, max: { num: 120 } });
  set(node, "props.fill.mode", "value");
  const p = page(node, { number_counts: "with_ring" });
  const arc = p.root.querySelectorAll("circle")[1]!;
  const length = Number(arc.getAttribute("stroke-dasharray"));
  const fraction = () => 1 - Number(arc.getAttribute("stroke-dashoffset")) / length;
  const count = () => Number(p.root.querySelector("[data-lg-dyn-count]")!.textContent);
  expect(fraction()).toBeCloseTo(0.2);
  expect(count()).toBe(40);
  p.at(400);
  expect(fraction()).toBeCloseTo(0.45);
  expect(count()).toBe(65);
  p.at(800);
  expect(fraction()).toBeCloseTo(0.7);
  expect(count()).toBe(90);
});
