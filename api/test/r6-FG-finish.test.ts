// FULL-FG (full-editor finish, M05 items): "Pull up over the part above" = None on the containers' standard form
// (engine.ts std()) must remove the whole props.dyn.pull_up group, or the section Save is refused; the canvas side-edge
// handles for Headline/Subheadline/Text/Picture/Slider/Name ride the full editor's width widget only.
// Real stored shapes: prod-snapshot-3 section 108 (Walk 02 motivation_intro, Stack q_mxdy78c9_b6d7 with its text).
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { std } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { CANVAS_DRAG_TYPES } from "../src/admin/leadgen/inspector/spec/std/M05";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { validateSection } from "../src/leadgen/sections";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { L3_CONTAINER_TYPES } from "../src/public/leadgen/dynamic/l3/options";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { MiniNode, miniDocument } from "./helpers/mini-dom";
afterAll(() => vi.unstubAllGlobals());

const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
type Row = Record<string, any> & { id: number; content_json: string };
const rows: Row[] = JSON.parse(readFileSync(snapshot, "utf8"));
const walk108 = rows.find(row => row.id === 108)!;
const stackQid = "q_mxdy78c9_b6d7";
const bindings = Object.assign({}, ...SPEC_FILES.map(file => file.bindings)) as Record<string, any>;
const unexpected = () => { throw new Error("Unexpected read of an untouched control"); };

function base(row: Row) {
  return {
    section_name: row.section_name, activity: row.activity, vertical: row.vertical, headline_text: row.headline_text,
    subheadline_text: row.subheadline_text || null, continue_mode: row.continue_mode,
    address_validation_enabled: !!row.address_validation_enabled, content_json: row.content_json, answer_maps: [],
    selected_offers: [], design_overrides: null,
  };
}
function withStack(stack: unknown) {
  const content = JSON.parse(walk108.content_json);
  content.components = content.components.map((node: any) => node.question_id === stackQid ? stack : node);
  ensureDynamicRegistered();
  return validateSection({ ...base(walk108), content_json: JSON.stringify(content) }).errors;
}

describe("Pull up over the part above on the containers' standard form", () => {
  const stack = JSON.parse(walk108.content_json).components.find((node: any) => node.question_id === stackQid);
  const id = "part-group/style/more-placement/pull-up-over-the-part-above";

  it("every container entry bound by the standard form removes the whole group on None", () => {
    const standard = std("part-group")[id] as any;
    expect(standard).toMatchObject({ kind: "scalar", path: "props.dyn.pull_up.step", forTypes: L3_CONTAINER_TYPES });
    expect(standard.clears).toEqual({ None: ["props.dyn.pull_up"] });
    const containerRows = Object.entries(bindings).filter(([control, binding]) =>
      control.endsWith("/pull-up-over-the-part-above") && binding.path === "props.dyn.pull_up.step" &&
      JSON.stringify(binding.forTypes) === JSON.stringify(L3_CONTAINER_TYPES));
    expect(containerRows.length).toBeGreaterThan(30);
    for (const [control, binding] of containerRows) expect(binding.clears, control).toEqual({ None: ["props.dyn.pull_up"] });
  });

  it("Medium then None on the real Stack of section 108: the group is gone and the section saves", () => {
    expect(stack.type).toBe("Stack");
    const binding = bindings[id];
    const panel = { [id]: binding };
    const state = load(stack, { live: false });
    touch(state, id);
    const medium = collect(state, panel, () => "Medium", unexpected);
    expect((medium.record as any).props.dyn.pull_up).toEqual({ step: "md" });
    expect(withStack(medium.record)).toEqual({});
    const reopened = load(medium.record, { live: false });
    touch(reopened, id);
    const none = collect(reopened, panel, () => "None", unexpected);
    expect((none.record as any).props?.dyn?.pull_up).toBeUndefined();
    expect(withStack(none.record)).toEqual({});
    // An untouched None writes nothing.
    expect(collect(load(stack, { live: false }), panel, unexpected, unexpected)).toEqual({ record: stack, changed: false, paths: [] });
  });
});

describe("Custom (drag the edge) on Headline, Subheadline, Text, Picture, Slider and Name", () => {
  it("names exactly the parts whose Width presets.ts draws on the part itself", () => {
    const design = getFunnelDesign("default");
    const drawn = (type: string) => renderComponent({ type, question_id: "q_w", props: type === "ImageBlock" ? { src: "/x.png", alt: "" } : {},
      design_overrides: { size: { width: { custom_px: 320 } } } } as any, design).includes("max-width:320px");
    for (const type of CANVAS_DRAG_TYPES) expect(drawn(type), type).toBe(true);
  });

  it("the side-edge handles live in the full editor's width widget; the classic Studio script keeps its list", () => {
    const widget = inspectorWidgets().find(def => def.id === "r6-m05")!;
    const script = widget.source.kind === "script" ? widget.source.script : "";
    expect(script).toContain("decorateFieldSelection = function (el, qid, node)");
    expect(script).toContain("decorateSimpleSelection = function (el, kind)");
    for (const type of CANVAS_DRAG_TYPES) expect(script).toContain(`"${type}":1`);
    for (const type of CANVAS_DRAG_TYPES) expect(SECTION_STUDIO_SCRIPT).not.toMatch(new RegExp(`var SIZE_CONSUMING_TYPES = \\{[^}]*${type}`));
  });
});

// ---- RULING C-15: the older After an answer editor and the M06 / M07 rows on one choice part ----------------------
// The r6-M06-destinations.test.ts harness: the real inspector client with the real After an answer editor beside the
// catalogue rows. The browser's CustomEvent / Event / dispatchEvent are given to the mini DOM (it bubbles with fire()).
// "One control per catalogue row" needs the browser's [attr$=] selector: the Chromium drive (B/R6/FG/c15.mjs) proves it.
describe("C-15: one control per catalogue row, and the Wait row shows the delay a Save stores (section 84 choice)", () => {
  const walk84 = rows.find(row => row.id === 84)!;
  const choiceQid = "q_mxdwxekv_9b73";
  const stored84 = () => JSON.parse(walk84.content_json).components.find((node: any) => node.question_id === choiceQid);
  const WAIT = "part-choice/action/wait-before-moving-on", AFTER = "part-choice/action/after-an-answer";
  let script: Script;
  beforeAll(() => {
    ensureDynamicRegistered();
    const groups = dynInspectorGroups().filter(group => group.key === "after_answer");
    script = new Script(`${groups.map(group => `(function () { ${group.script} }());`).join("\n")}
${engine.inspectorClientScript()}\nwindow.__LG_INSPECTOR__`);
  });
  const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
  class Ev { type: string; detail: unknown; bubbles: boolean; constructor(type: string, init?: { detail?: unknown; bubbles?: boolean }) { this.type = type; this.detail = init?.detail; this.bubbles = !!init?.bubbles; } }
  async function open(node: any) {
    const section = "lgs_01M99E1RJ2A2A406MGG7TPTZ4Z";
    const html = engine.renderInspectorV2({ sectionPublicId: section, quoteId: null, live: false }, { entries: ["part-choice"] });
    const document = miniDocument(`<html><body><div id="lg-section-editor" data-section-public-id="${section}">${html}</div></body></html>`);
    const proto = MiniNode.prototype as any;
    if (!proto.dispatchEvent) proto.dispatchEvent = function (this: MiniNode, ev: Ev) { return this.fire(ev.type, { detail: ev.detail } as any); };
    const state = { public_id: section, content: { components: [node] }, continue_mode: "auto_advance" };
    const groups: Record<string, unknown> = {};
    const reply = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
    const context = {
      document, selectedNode: () => node, state, setContinueMode: (mode: string) => { state.continue_mode = mode; },
      fetch: (url: string) => /usage$/.test(url) ? reply({ usage: { variants: [], rules: [] } }) : reply({ screens: [] }),
      window: { __LG_STUDIO_DYN__: { _groups: groups, group: (key: string, editor: unknown) => { groups[key] = editor; } } },
      setTimeout, clearTimeout, Promise, CustomEvent: Ev, Event: Ev,
      IntersectionObserver: class { constructor(private readonly cb: (e: { isIntersecting: boolean }[]) => void) {} observe() { this.cb([{ isIntersecting: true }]); } },
    };
    const inspector = script.runInNewContext(context);
    inspector.select(node);
    await settle();
    const panel = document.querySelector('[data-insp-entry="part-choice"]')!;
    const row = (id: string) => panel.querySelector(`[data-insp-control="${id}"]`)!;
    const then = row(AFTER).querySelector('[data-l2="after-then"]')!;
    const wait = row(WAIT).querySelector("[data-m06-pick]")!;
    const pick = async (select: MiniNode, value: string) => { select.value = value; select.fire("change"); await settle(); };
    const shownWait = () => wait.value === "" ? undefined : Number(wait.value);
    const after = () => inspector.collect(node).record.props?.dyn?.after_answer;
    return { then, wait, pick, shownWait, after };
  }

  it("a mode picked in After an answer: the Wait row shows the delay that is stored", async () => {
    for (const [mode, delay] of [["move_after", 700], ["message_stay", undefined], ["at_once", undefined], ["message_move", 1700]] as const) {
      const ui = await open(stored84());
      expect(ui.shownWait()).toBe(1700);
      await ui.pick(ui.then, mode);
      expect(ui.after()?.delay_ms, mode).toBe(delay);
      expect(ui.shownWait(), mode).toBe(delay);
    }
  });

  it("each Wait value in the message mode is the stored delay; a wait in 'Show a message and stay' shows the moving-on mode", async () => {
    for (const value of ["100", "500", "700", "1000", "1200", "1500", "2000", "2500", "3000", "10000"]) {
      const ui = await open(stored84());
      await ui.pick(ui.wait, value);
      expect(ui.after()).toMatchObject({ then: "message_move", delay_ms: Number(value) });
      expect(ui.shownWait()).toBe(Number(value));
      expect(ui.then.value).toBe("message_move");
    }
    const stay = stored84();
    stay.props.dyn.after_answer = { then: "message_stay", messages: stay.props.dyn.after_answer.messages };
    const ui = await open(stay);
    expect(ui.shownWait()).toBeUndefined();
    await ui.pick(ui.wait, "2000");
    const result = ui.after();
    expect(result).toMatchObject({ then: "message_move", delay_ms: 2000 });
    expect(ui.then.value).toBe("message_move");
    expect(ui.shownWait()).toBe(2000);
    expect(validateSectionContent({ components: [{ ...stay, props: { ...stay.props, dyn: { ...stay.props.dyn, after_answer: result } } }] }).errors)
      .toEqual([]);
  });

  it("an untouched open writes nothing", async () => {
    const node = stored84();
    const ui = await open(node);
    expect(ui.after()).toEqual(stored84().props.dyn.after_answer);
  });
});
