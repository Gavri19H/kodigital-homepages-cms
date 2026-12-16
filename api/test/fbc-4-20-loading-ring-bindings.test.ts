import { Script, runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { visualKindsInspector } from "../src/admin/leadgen/dynamic/l6/inspector-kinds";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec, typeMap } from "../src/admin/leadgen/inspector/spec/parts-motion";
import type { Binding, CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const loading = "part-loading-steps";
const ring = "part-ring-loader";
const entries = [loading, ring];
type Part = { type: string; question_id: string; props: Record<string, unknown>; design_overrides?: { featureColor: string } };

function loadingPart(): Part {
  return { question_id: "prepare", type: "LoadingSteps", props: {
    steps: ["🔍 Check answers", "Build plan"], step_seconds: [1.5, 4], steps_not_started: "hidden_until_their_turn",
    pause_for_popup: true, bar_ends: "square", look: "checklist", tick_appears: "fades",
  } };
}
function ringPart(): Part {
  return { question_id: "plan", type: "Visual", design_overrides: { featureColor: "#a52c49" }, props: {
    ...defaultVisualProps("ring"), ring: { word: "Ready", ring_ends: "square", emoji: "✓", look: "half" },
    end: { format: "whole", var: "calc:plan" }, title: "Preparing your plan",
    fill: { show: "number", mode: "time", seconds: 12, messages: ["Matching", "Preparing"], pause_for_popup: true },
  } };
}
const fixtures = { LoadingSteps: loadingPart, Visual: ringPart };
function valid(node: unknown) { expect(validateSectionContent({ components: [node] }).errors).toEqual([]); }
function unexpected(id: string): never { throw new Error("Unexpected binder callback for " + id); }
function drawn(controls: readonly CatalogueControl[]): string[] {
  return controls.flatMap(c => [...(c.t === "note" || c.t === "group" ? [] : [c.id]), ...drawn(c.items ?? [])]);
}
function claims(bindings: Readonly<Record<string, Binding>>): string[] {
  return Object.entries(bindings).flatMap(([id, b]) => b.kind === "widget" ? [id, ...b.covers.filter(c => c !== id)] : [id]);
}

interface Inspector {
  select(node: Part): void;
  changes(): { path: string }[];
  collect(node: Part): { changed: boolean; record: Part };
  seedNewPart(type: string): Record<string, unknown>;
}
let html: string;
let script: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  html = renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries });
  script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
});
function open(node: Part) {
  valid(node);
  const before = JSON.stringify(node);
  const document = miniDocument(html);
  const window = {};
  const client: Inspector = script.runInNewContext({ document, window, Event });
  client.select(node);
  expect(JSON.stringify(node)).toBe(before);
  expect(client.changes()).toEqual([]);
  const saved = client.collect(node);
  expect(saved.changed).toBe(false);
  expect(JSON.stringify(saved.record)).toBe(before);
  const panel = document.querySelector(`[data-insp-entry="${entryForNode(node)}"]`)!;
  expect(panel.hidden).toBe(false);
  const field = (suffix: string) => panel.querySelector(`[data-insp-control="${entryForNode(node)}/${suffix}"]`)!;
  return { client, field, document, window };
}
function edit(node: Part, suffix: string, value: unknown) {
  const id = entryForNode(node) + "/" + suffix;
  const state = load(node, { live: true });
  touch(state, id);
  return collect(state, spec.bindings, control => {
    expect(control).toBe(id);
    return value;
  }, unexpected);
}

describe("loader catalogue bindings", () => {
  it.each(entries)("accounts for each drawn control and checks its key against the real index on %s", entry => {
    const ids = drawn(CATALOGUE.find(e => e.id === entry)!.controls);
    const bound = claims(spec.bindings).filter(id => id.startsWith(entry + "/"));
    const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
    expect([...bound, ...pending].sort()).toEqual(ids.sort());
    for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: /);
    const standard = std(entry);
    for (const id of claims(standard)) {
      if (spec.pending.includes(id)) expect(spec.pendingReasons?.[id]).toMatch(/pull_up|L1-G4-11/);
      else if (id.endsWith("/pull-up-over-the-part-above") && standard[id]) {
        // FULL-FG: std's Pull up is the containers' form (forTypes = containers); this part keeps the same field and
        // None clears, for its own stored type.
        // None must remove the whole group: either the step with a None clear, or the whole pull_up object (P10).
        const own = spec.bindings[id] as { path?: string; clears?: unknown; forTypes?: string[] };
        if (own.path === "props.dyn.pull_up.step") expect(own).toMatchObject({ kind: "scalar", clears: { None: ["props.dyn.pull_up"] } });
        else expect(own).toMatchObject({ kind: "scalar", path: "props.dyn.pull_up", absentOption: "None" });
        expect(own.forTypes).toEqual([entry === loading ? "LoadingSteps" : "Visual"]);
      } else if (standard[id]) expect(spec.bindings[id]).toEqual(standard[id]);
    }
    for (const id of bound) {
      const b = spec.bindings[id];
      if (b?.kind !== "scalar" || b.key.startsWith("existing:")) continue;
      const def = ALL_KEYS.find(k => k.id === b.key)!;
      expect(def.path, id).toBe(b.path);
      expect(b.owner).toBe("part");
      if (def.record !== "part") {
        expect(def.record).toBe("part-type:" + (entry === loading ? "LoadingSteps" : "Visual"));
        expect(b.forTypes).toEqual([def.record.slice("part-type:".length)]);
        expect(b.seed).toBe(def.drawnStart === undefined ? undefined : "drawn");
      }
    }
  });

  it("opens LoadingSteps and ring Visuals independently of bars with loader messages", () => {
    expect(typeMap.LoadingSteps).toBe(loading);
    expect(entryForNode(loadingPart())).toBe(loading);
    expect(entryForNode(ringPart())).toBe(ring);
    const bars = defaultVisualProps("bars");
    bars.fill.messages = ["Preparing"];
    expect(entryForNode({ type: "Visual", props: bars })).toBe("part-bars-chart");
  });

  it.each(["LoadingSteps", "Visual"] as const)("populates and collects a live %s without touching a field", type => {
    const node = fixtures[type]();
    const before = JSON.stringify(node);
    open(node);
    const result = collect(load(node, { live: true }), spec.bindings, unexpected, unexpected);
    expect(result).toMatchObject({ changed: false, paths: [] });
    expect(JSON.stringify(result.record)).toBe(before);
  });

  const edits = [
    ["LoadingSteps", "style/look", "Ring", "props.look", "ring"],
    ["LoadingSteps", "style/more-style/bar-ends", "Round", "props.bar_ends", undefined],
    ["LoadingSteps", "style/more-style/steps-not-started-yet", "Shown, dimmed", "props.steps_not_started", undefined],
    ["LoadingSteps", "animation/tick-appears", "Pops in", "props.tick_appears", "pops"],
    ["LoadingSteps", "action/while-a-pop-up-is-open", "Keep filling", "props.pause_for_popup", undefined],
    ["Visual", "content/fills", "To a value", "props.fill.mode", "value"],
    ["Visual", "content/in-the-middle", "Counting %", "props.fill.show", "percent"],
    ["Visual", "content/word-under-the-number", "", "props.ring.word", undefined],
    ["Visual", "content/accessibility/described-for-screen-readers-as", "Plan progress", "props.title", "Plan progress"],
    ["Visual", "style/ring-ends", "Round", "props.ring.ring_ends", undefined],
    ["Visual", "style/fill-colour", "accent", "design_overrides.featureColor", "accent"],
    ["Visual", "animation/takes", "2.5", "props.fill.seconds", 2.5],
    ["Visual", "animation/speed", "Stops and starts like real loading", "props.fill.curve", "stops_starts_like_real"],
    ["Visual", "action/pause-while-any-pop-up-is-open", false, "props.fill.pause_for_popup", false],
  ] as const;
  it.each(edits)("changes only the stored leaf for %s %s", (type, suffix, input, path, stored) => {
    const node = fixtures[type]();
    valid(node);
    const expected = structuredClone(node);
    const keys = path.split(".");
    const leaf = keys.pop()!;
    const parent = keys.reduce<Record<string, unknown>>((target, key) => target[key] as Record<string, unknown>, expected);
    if (stored === undefined) delete parent[leaf]; else parent[leaf] = stored;
    const result = edit(node, suffix, input);
    expect(result).toMatchObject({ changed: true, paths: [path] });
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(expected));
    valid(result.record);
  });

  it.each([
    ["LoadingSteps", "content/steps-one-per-line-an-emoji-at-the-start-becomes-the-icon", "props.steps", "🔍 Check answers"],
    ["Visual", "content/changing-messages-under-it-up-to-8", "props.fill.messages", "Matching"],
  ] as const)("uses the text list to change one label on %s", (type, suffix, path, label) => {
    const node = fixtures[type]();
    const { client, field } = open(node);
    const input = field(suffix).querySelector('li input[type="text"]')!;
    expect(input.value).toBe(label);
    input.value = "Reviewing";
    input.fire("input");
    expect(client.changes().map(change => change.path)).toEqual([path]);
    const result = client.collect(node);
    expect(result.record).toHaveProperty(path, ["Reviewing", node.type === "Visual" ? "Preparing" : "Build plan"]);
    valid(result.record);
  });

  it("keeps the original formatted ValueRef when its variable is unavailable, and accepts a new literal", () => {
    const node = ringPart();
    const { client, field } = open(node);
    const value = field("content/value-it-fills-to-when-to-a-value");
    const kept = value.querySelector("[data-insp-custom-kept]")!;
    expect(kept.textContent).toBe("Custom (kept)");
    expect(kept.disabled).toBe(true);
    const input = value.querySelector('input[type="number"]')!;
    input.value = "65";
    input.fire("input");
    expect(client.changes().map(change => change.path)).toEqual(["props.end"]);
    const result = client.collect(node);
    expect(result.record).toEqual({ ...node, props: { ...node.props, end: { num: 65 } } });
    valid(result.record);
  });

  it("shows a classic hex fill as Custom (kept) alongside the 14 theme roles", () => {
    const node = ringPart();
    const { client, field, document, window } = open(node);
    Object.assign(client, { studio: { selected: () => node, on() {} } });
    runInNewContext(document.querySelector("script[data-insp-display]")!.textContent, { document, window });
    const colour = field("style/fill-colour").querySelector("select")!;
    const kept = colour.querySelector("[data-insp-custom-kept]")!;
    expect(kept.textContent).toBe("Custom (kept)");
    expect(kept.disabled).toBe(true);
    expect(colour.value).toBe(node.design_overrides!.featureColor);
    expect(colour.querySelectorAll("option[data-insp-colour]").filter(o => !o.hasAttribute("data-insp-absent"))).toHaveLength(14);
    expect(client.collect(node)).toEqual({ changed: false, record: node });
  });

  it("reads missing step settings from visitor defaults and seeds the drawn animation only on new parts", () => {
    const node = loadingPart();
    node.props = { steps: ["Check"] };
    const { client, field } = open(node);
    expect(field("animation/tick-appears").querySelector('[aria-pressed="true"]')?.textContent).toBe("Instantly");
    expect(field("action/while-a-pop-up-is-open").querySelector('[aria-pressed="true"]')?.textContent).toBe("Keep filling");
    expect(client.seedNewPart("LoadingSteps")).toMatchObject({ tick_appears: "pops", pause_for_popup: true });
    expect(node.props).toEqual({ steps: ["Check"] });
  });

  it.each(["LoadingSteps", "Visual"] as const)("keeps pop-up triggers and events outside the %s part", type => {
    expect(ALL_KEYS.find(k => k.id === "K7b-10")).toMatchObject({ record: "quote-area:popups", path: "rules[].trigger" });
    const node = fixtures[type]();
    const { client, field } = open(node);
    for (const [suffix, label] of [["action/pause-and-ask", "Pop-up rules"], ["action/events-it-sends", "Event plan"]] as const) {
      expect(field(suffix).querySelector("a")?.textContent).toBe(label);
      const binding = spec.bindings[entryForNode(node) + "/" + suffix];
      expect(binding).toMatchObject({ kind: "widget", widget: "list", owns: [], config: { mode: "link" } });
    }
    expect(client.collect(node)).toEqual({ changed: false, record: node });
  });
});

// Execute the registered classic group with its own markup. No quote is selected.
function classic(node: Part) {
  const document = miniDocument(`<aside><div data-dyn-group="l6_visual_kind">${visualKindsInspector.html()}</div></aside>`);
  const root = document.querySelector("[data-dyn-group]")!;
  type Group = { populate(node: Part, root: MiniNode): void; collect(node: Part, root: MiniNode): void };
  let group!: Group;
  runInNewContext(visualKindsInspector.script, { document, URLSearchParams, Event,
    window: { __LG_STUDIO_DYN__: { group: (_name: string, handlers: Group) => { group = handlers; } } } });
  group.populate(node, root);
  return { root, save: () => group.collect(node, root) };
}

describe("classic Visual detail collection", () => {
  it.each([
    ["cycle", { ...defaultVisualProps("cycle").cycle, word_middle: "Plan", arrows: false }],
    ["ring", { size: "large", word: "Ready", ring_ends: "square" }],
  ] as const)("preserves the bytes of an untouched %s including settings outside the classic group", (kind, stored) => {
    const node = { type: "Visual", question_id: "progress", props: { ...defaultVisualProps(kind), [kind]: stored } };
    const before = JSON.stringify(node);
    const ui = classic(node);
    expect(JSON.stringify(node)).toBe(before);
    ui.save();
    expect(JSON.stringify(node)).toBe(before);
    ui.save();
    expect(JSON.stringify(node)).toBe(before);
  });

  it("changes a ring word while preserving a newly stored size, untouched emoji and their order", () => {
    const stored = { size: "medium", word: "Prepare", emoji: " ✓ ", ring_ends: "square" };
    const node = { type: "Visual", question_id: "plan", props: { ...defaultVisualProps("ring"), ring: stored } };
    const ui = classic(node);
    node.props.ring.size = "large";
    ui.root.querySelector("#lg-l6-detail-word")!.value = "Ready";
    ui.save();
    expect(JSON.stringify(node.props.ring)).toBe(JSON.stringify({ ...stored, size: "large", word: "Ready" }));
    ui.root.querySelector("#lg-l6-detail-word")!.value = "";
    ui.save();
    expect(JSON.stringify(node.props.ring)).toBe(JSON.stringify({ size: "large", emoji: " ✓ ", ring_ends: "square" }));
  });

  it("retains an explicitly empty centre until a switch selects its mutually exclusive picture", () => {
    const node = { type: "Visual", question_id: "ring", props: {
      ...defaultVisualProps("ring"), ring: { emoji: "", ring_ends: "square" as const },
    } };
    valid(node);
    const before = JSON.stringify(node);
    const ui = classic(node);
    ui.save();
    expect(JSON.stringify(node)).toBe(before);
    ui.root.querySelector("#lg-l6-detail-centre")!.value = "picture";
    ui.root.querySelector("#lg-l6-detail-picture")!.value = "plan/ready.webp";
    ui.save();
    expect(node.props.ring).toEqual({ ring_ends: "square", picture: "plan/ready.webp" });
    valid(node);
  });

  it("edits a line without rewriting a hidden word, annotation order, other ring settings or later line fields", () => {
    const stored = { ...defaultVisualProps("line").line!, start_word: "Before", point_labels: "bubble",
      zone: { label: "Goal", after: "end" as const } };
    const node = { type: "Visual", question_id: "forecast", props: { ...defaultVisualProps("line"), line: stored, ring: { word: "Saved" } } };
    const expected = structuredClone(node);
    const ui = classic(node);
    ui.root.querySelector("#lg-l6-detail-zone-text")!.value = "Target";
    expected.props.line.zone.label = "Target";
    ui.save();
    expect(JSON.stringify(node)).toBe(JSON.stringify(expected));
  });

  it.each([
    ["bars", { shares: false, items: [{ icon: "✅", value: { num: 42 }, label: "Walk" }],
      direction: "behind_label", tick: false, value_position: "inside_bar" }, "items", "bar-1-label"],
    ["scale", { zones: [{ label: "Low", tone: "good", upto: 40 }, { label: "High", upto: 100 }], you_label: "You",
      marker_look: "dot" }, "zones", "zone-1-label"],
    ["cycle", { reveal: "all", word_middle: "Plan", nodes: ["One", "Two", "Three"].map(label => ({ label, lit: { never: true } })) },
      "nodes", "node-1-label"],
  ] as const)("keeps whole %s rows and their order on a label edit", (kind, details, list, field) => {
    const node = { type: "Visual", question_id: "progress", props: { ...defaultVisualProps(kind), [kind]: details } };
    const rows = "items" in details ? details.items : "zones" in details ? details.zones : details.nodes;
    const edited = { ...details, [list]: rows.map((row, index) => index === 0 ? { ...row, label: "Changed" } : row) };
    const expected = { ...node, props: { ...node.props, [kind]: edited } };
    const ui = classic(node);
    ui.root.querySelector("#lg-l6-detail-" + field)!.value = "Changed";
    ui.save();
    expect(JSON.stringify(node)).toBe(JSON.stringify(expected));
  });

  it.each(["line", "bars", "cycle", "scale", "ring"] as const)("leaves absent %s detail settings absent", kind => {
    const node = { type: "Visual", question_id: "sparse", props: { kind, fill: defaultVisualProps(kind).fill } };
    valid(node);
    const before = JSON.stringify(node);
    classic(node).save();
    expect(JSON.stringify(node)).toBe(before);
  });
});
