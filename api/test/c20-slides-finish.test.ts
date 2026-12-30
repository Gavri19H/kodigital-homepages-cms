// Ruling C-20 (P07 H2): the catalogue's part-slides "When the slides finish" note — "One setting, shown in three
// places: this, Section settings › When to move on, and the Continue button's "Can be tapped". Change it in any one
// and the others follow." The setting is the section's l4 continue_timing: Move on = { mode: "slides" }, Turn on
// Continue = { mode: "slides", after: "unlock" }. Real parts: the walk's stepped deck (walk s36 CardPanel, autoplay
// 1.6 s), its Continue (walk s37) and the walk s18 line chart; real stored timings from the live walk page.
import { studioEvents } from "./helpers/mini-dom";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems } from "../src/admin/leadgen/inspector/conformance";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec as layoutSpec } from "../src/admin/leadgen/inspector/spec/parts-layout";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { dynSectionFields } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import screens from "./fixtures/dyn-g-t10-walk-screens.json";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
vi.setConfig({ testTimeout: 30000 });
beforeAll(ensureDynamicRegistered);
afterAll(() => { vi.unstubAllGlobals(); });

const FINISH = "part-slides/action/when-the-slides-finish";
const TAPPED = "part-button/action/can-be-tapped";
const STORY = "part-story/action/when-it-finishes";
const MOVE_ON = { mode: "slides" };
const TURN_ON = { mode: "slides", after: "unlock" };
// Real stored section timings from the live walk page (w2e-can-be-tapped.test.ts).
const walkTimer = { mode: "timer", seconds: 8.5, fill: true };
const walkVisual = { mode: "visual" };

type Node = LeadgenComponentNode & { props: Record<string, any> };
const find = (screen: keyof typeof screens, type: string) =>
  structuredClone(screens[screen].components.find(node => node.type === type && (type !== "CardPanel" ||
    (node.props as { dyn?: { show_as?: unknown } }).dyn?.show_as)) as unknown as Node);
const deck = find("s36", "CardPanel");
const button = find("s37", "ContinueButton");
const chart = find("s18", "Visual");
type Section = { public_id: string; continue_mode: string; continue_timing?: unknown; dyn?: Record<string, unknown> };
const section = (timing?: unknown): Section =>
  ({ public_id: "lgs_01M99E0ZY56BKHT7B44JAP2DJN", continue_mode: "button", ...(timing === undefined ? {} : { continue_timing: structuredClone(timing) }) });

describe("binding (catalogue, keys, conformance)", () => {
  it("binds When the slides finish to the section timing with the catalogue's options, and P07 no longer stores it", () => {
    expect(layoutSpec.pending).not.toContain(FINISH);
    expect(PENDING_CONTROLS[FINISH]).toBeUndefined();
    const binding = layoutSpec.bindings[FINISH]!;
    expect(binding).toMatchObject({ kind: "scalar", owner: "section", path: "continue_timing", absentOption: "Nothing" });
    const control = CATALOGUE.find(entry => entry.id === "part-slides")!.controls
      .flatMap(function all(item): typeof item[] { return item.items ? item.items.flatMap(all) : [item]; })
      .find(item => item.id === FINISH)!;
    const mapped = binding.kind === "scalar" ? binding.valueMap!.map(item => [item.option, item.stored]) : [];
    expect(mapped).toEqual([["Move on to the next screen", MOVE_ON], ["Turn on Continue", TURN_ON]]);
    expect(["Nothing", ...mapped.map(([option]) => option)].sort()).toEqual(control.options!.map(option => option.label).sort());
    const p07 = ALL_KEYS.find(key => key.id === "KR6-P07-02")!;
    expect(p07.backs).not.toContain(FINISH);
    expect(p07.type).not.toContain("finish");
    const entries = new Set(Object.keys(layoutSpec.bindings).map(id => id.split("/")[0]));
    const problems = checkConformance({ catalogue: CATALOGUE.filter(entry => entries.has(entry.id)), specs: [layoutSpec],
      keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections: [] });
    expect(problems, formatProblems(problems)).toEqual([]);
  });
});

describe("binder write (the slides part's own edits)", () => {
  function unexpected(control: string): never { throw new Error(`Unexpected read of ${control}`); }
  function pick(record: Section, option: string) {
    const state = load(record, { live: true });
    touch(state, FINISH);
    const result = collect(state, layoutSpec.bindings, control => control === FINISH ? option : unexpected(control), unexpected);
    return { ...result, record: result.record as Section };
  }

  it("an untouched save writes nothing on every stored timing", () => {
    for (const timing of [undefined, walkTimer, walkVisual, MOVE_ON, TURN_ON]) {
      const record = section(timing);
      const original = JSON.stringify(record);
      expect(collect(load(record, { live: true }), layoutSpec.bindings, unexpected, unexpected)).toEqual({ record, paths: [], changed: false });
      expect(JSON.stringify(record)).toBe(original);
    }
  });

  it("writes the whole slides timing, replacing any other, and the section validator accepts it", () => {
    const field = dynSectionFields().find(item => item.key === "continue_timing")!;
    for (const timing of [undefined, walkTimer, walkVisual, MOVE_ON]) {
      const result = pick(section(timing), "Turn on Continue");
      expect(result.paths).toEqual(["continue_timing"]);
      expect(result.record.continue_timing).toEqual(TURN_ON);
      expect(field.validate(result.record.continue_timing)).toEqual([]);
    }
    const next = pick(section(TURN_ON), "Move on to the next screen");
    expect(next.record.continue_timing).toEqual(MOVE_ON);
    expect(field.validate(next.record.continue_timing)).toEqual([]);
    const nothing = pick(section(TURN_ON), "Nothing");
    expect(nothing.paths).toEqual(["continue_timing"]);
    expect(nothing.record).not.toHaveProperty("continue_timing");
  });
});

// The Studio inspector client: the three places read and edit one stored value.
interface Inspector {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  collectOwners(): { owner: string; record: Section; paths: string[] }[];
  records(owner: string, provider: { label: string; read(): Section; write(record: Section, paths: string[]): void }): void;
}
const html = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: ["part-slides", "part-button", "part-story"] });
const script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
function open(node: LeadgenComponentNode, record: Section, components: LeadgenComponentNode[] = [deck, button]) {
  const document = miniDocument(html);
  const inspector: Inspector = script.runInNewContext({
    document, window: { addEventListener() {} }, selectedNode: () => node, fetch: () => Promise.resolve({ ok: false, json: () => Promise.resolve({}) }),
    location: { pathname: "/admin/leadgen/sections/" + record.public_id + "/edit", search: "" },
    // The Studio's walkTree (ui-section-studio.ts) visits each container and then its children.
    walkTree: function walkTree(nodes: LeadgenComponentNode[], depth: number, visit: (part: LeadgenComponentNode, depth: number) => void) {
      for (const part of nodes) { visit(part, depth); if (part.children) walkTree(part.children, depth + 1, visit); }
    },
  });
  Object.assign(inspector, { studio: { ...studioEvents, state: () => ({ content: { components } }), selected: () => node } });
  const write = vi.fn();
  inspector.records("section", { label: "Section", read: () => record, write });
  inspector.select(node);
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const chip = (id: string, option: string) => field(id).querySelectorAll("[data-insp-option]")
    .find(candidate => candidate.getAttribute("data-insp-option") === option)!;
  const pressed = (id: string) => {
    const row = field(id);
    const on = row.querySelectorAll("[data-insp-option]").filter(b => b.getAttribute("aria-pressed") === "true")
      .map(b => b.getAttribute("data-insp-option"));
    const kept = row.querySelector("[data-insp-custom-kept]");
    return on.length ? on : kept && !kept.hidden ? ["Custom (kept)"] : [];
  };
  return { inspector, field, chip, pressed, write };
}
function saved(ui: ReturnType<typeof open>): Section {
  const owners = ui.inspector.collectOwners();
  expect(owners.map(owner => [owner.owner, owner.paths])).toEqual([["section", ["continue_timing"]]]);
  return owners[0]!.record;
}

describe("three places, one value (inspector client)", () => {
  it.each([
    ["nothing stored", undefined, "Nothing", "Always"],
    ["Move on", MOVE_ON, "Move on to the next screen", "Custom (kept)"],
    ["Turn on Continue", TURN_ON, "Turn on Continue", "When a part finishes"],
    ["a timer", walkTimer, "Custom (kept)", "Custom (kept)"],
  ])("%s: the slides part and the Continue button show the stored value; untouched writes nothing", (_name, timing, slides, tapped) => {
    for (const [node, id, shown] of [[deck, FINISH, slides], [button, TAPPED, tapped]] as const) {
      const record = section(timing);
      const before = JSON.stringify(record);
      const ui = open(node, record);
      expect(ui.field(id).hidden, id).toBe(false);
      expect(ui.pressed(id), id).toEqual([shown]);
      expect(ui.inspector.collectOwners()).toEqual([]);
      expect(ui.inspector.collect(node).changed).toBe(false);
      expect(JSON.stringify(record)).toBe(before);
    }
  });

  it("an edit on the slides part is what the Continue button and Section settings then show", () => {
    const ui = open(deck, section());
    ui.chip(FINISH, "Turn on Continue").click();
    const record = saved(ui);
    expect(record.continue_timing).toEqual(TURN_ON);
    expect(open(button, record).pressed(TAPPED)).toEqual(["When a part finishes"]);
    expect(open(deck, record).pressed(FINISH)).toEqual(["Turn on Continue"]);
  });

  it("the Continue button's When a part finishes writes the slides form on a deck screen and the visual form beside a visual", () => {
    const onDeck = open(button, section());
    onDeck.chip(TAPPED, "When a part finishes").click();
    const record = saved(onDeck);
    expect(record.continue_timing).toEqual(TURN_ON);
    expect(open(deck, record).pressed(FINISH)).toEqual(["Turn on Continue"]);
    const onVisual = open(button, section(), [chart, deck, button]);
    onVisual.chip(TAPPED, "When a part finishes").click();
    expect(saved(onVisual).continue_timing).toEqual({ mode: "visual", after: "unlock" });
  });

  it("the Continue button's Always clears it for the slides part too", () => {
    const ui = open(button, section(TURN_ON));
    ui.chip(TAPPED, "Always").click();
    const record = saved(ui);
    expect(record).not.toHaveProperty("continue_timing");
    expect(open(deck, record).pressed(FINISH)).toEqual(["Nothing"]);
  });

  it("a Story on the screen reads Turn on Continue after the slides as its own Turn on, and Stay on the last slide clears it", () => {
    const tile = dynLibraryTiles().find(item => item.defaultType === "Story")!;
    const story = { type: "Story", question_id: "q_new_story", props: structuredClone(tile.defaultProps ?? {}) } as unknown as LeadgenComponentNode;
    const ui = open(story, section(TURN_ON), [story, button]);
    expect(ui.pressed(STORY)).toEqual(["Turn on the Continue button"]);
    expect(ui.inspector.collectOwners()).toEqual([]);
    expect(open(story, section(MOVE_ON), [story, button]).pressed(STORY)).toEqual(["Move on to the next screen"]);
    ui.chip(STORY, "Stay on the last slide").click();
    expect(saved(ui)).not.toHaveProperty("continue_timing");
  });

  // RULING C-24 (follows C-20): the Story's Turn on the Continue button writes the shared form; the Continue button and
  // a slides part on the screen then show the same setting.
  it("C-24: a Story's Turn on the Continue button writes the shared slides form the other two places show", () => {
    const tile = dynLibraryTiles().find(item => item.defaultType === "Story")!;
    const story = { type: "Story", question_id: "q_new_story", props: structuredClone(tile.defaultProps ?? {}) } as unknown as LeadgenComponentNode;
    const ui = open(story, section(), [story, button]);
    ui.chip(STORY, "Turn on the Continue button").click();
    const record = saved(ui);
    expect(record.continue_timing).toEqual(TURN_ON);
    expect(record).not.toHaveProperty("dyn");
    expect(open(button, record, [story, button]).pressed(TAPPED)).toEqual(["When a part finishes"]);
    expect(open(deck, record).pressed(FINISH)).toEqual(["Turn on Continue"]);
    expect(open(story, record, [story, button]).pressed(STORY)).toEqual(["Turn on the Continue button"]);
  });

  // RULING C-23: a Visual inside a deck finishes with the deck, so the deck wins; only a Visual outside every deck
  // makes "When a part finishes" the visual form.
  it("C-23: the Continue button's When a part finishes writes the slides form when the only Visual sits inside the deck", () => {
    const withChart = structuredClone(deck);
    withChart.children = [...withChart.children!, structuredClone(chart)];
    const inside = open(button, section(), [withChart, button]);
    inside.chip(TAPPED, "When a part finishes").click();
    expect(saved(inside).continue_timing).toEqual(TURN_ON);
    const outside = open(button, section(), [withChart, structuredClone(chart), button]);
    outside.chip(TAPPED, "When a part finishes").click();
    expect(saved(outside).continue_timing).toEqual({ mode: "visual", after: "unlock" });
  });
});

it("keeps the real fixture parts the tests rely on", () => {
  expect(deck.props.dyn.show_as).toEqual({ mode: "slides", autoplay_s: 1.6 });
  expect(deck.children!.length).toBeGreaterThan(1);
  expect(button.type).toBe("ContinueButton");
  expect(chart.type).toBe("Visual");
  expect(JSON.parse(readFileSync(new URL("./fixtures/dyn-g-t10-walk-screens.json", import.meta.url), "utf8")).s36).toBeDefined();
});
