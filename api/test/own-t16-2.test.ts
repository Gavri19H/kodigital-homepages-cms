import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { Binding, Owner, ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
type Part = { type: string; question_id: string; children?: Part[] };
type Section = { id: number; public_id: string; content_json: string; continue_mode: string };
type MapRow = { id: number; section_id: number; question_id: string; fallback_value: string | null };
type SectionRecord = Section & { answer_maps: MapRow[] };
type Theme = { button_defaults: { fill?: string }; palette: { accent: string } };
type OwnerEdit = { owner: Owner; record: object; changed: boolean; paths: string[] };
type Provider = { label: string; read(): object | null | Promise<object | null>;
  write(record: object, paths: string[]): void | Promise<void>; why?: string };
type Change = { control: string; label: string; path: string; part: string | null };
type WidgetContext = { owner: Owner; controlId: string };
interface Client {
  records(owner: Owner, provider: Provider): void;
  select(record: Part | null): void;
  populate(entry: string, record: object, target?: { owner?: Owner; row?: number }): void;
  collect<T>(record: T): { record: T; changed: boolean };
  collectOwners(): OwnerEdit[];
  saveOwners(options?: { except: Owner[] }): Promise<{ saved: Owner[]; failed: { owner: Owner; message: string }[] }>;
  changes(): Change[];
  canSave(): boolean;
  on(event: "changes", fn: (changes: Change[]) => void): void;
  onInput(id: string): void;
  widget(id: string, impl: {
    mount(slot: MiniNode, ctx: WidgetContext): void;
    populate(record: SectionRecord, slot: MiniNode, ctx: WidgetContext): void;
    collect(record: SectionRecord, slot: MiniNode, ctx: WidgetContext): void;
  }): void;
}

function fixture<T>(file: string): T {
  return JSON.parse(readFileSync(new URL(file, copy), "utf8"));
}
const entries: Record<string, string> = {
  QuestionHeadline: "part-headline", Subheadline: "part-subheadline", ButtonAnswerGroup: "part-choice",
  TwoButtonYesNo: "part-yes-no", IconCardAnswerGrid: "part-choice", Stack: "part-group",
  FreeTextQuestion: "part-free-text", EmailInputQuestion: "part-email", PhoneInputQuestion: "part-phone",
  DateQuestion: "part-date", ContinueButton: "part-button",
};
const choice = "part-choice";
const mapsId = choice + "/action/where-the-answer-goes";
const themeId = choice + "/content/other-label";
const partId = choice + "/content/help-line-under-the-answers";
const themePath = "button_defaults.fill";
const mapWidget = "test-section-map-row";
const mapControl = (entry: string) => entry === choice ? mapsId : entry + "/content/advanced/raw-part-data";
const themeControl = (entry: string) => entry === choice ? themeId : entry + "/action/name-in-reports";

function scalar(owner: Owner, path: string): ScalarBinding {
  return { kind: "scalar", owner, path, key: "existing:" + path, absentOption: "" };
}
function provider(label: string, record: object | null) {
  return { label, read: vi.fn(() => record), write: vi.fn<Provider["write"]>() };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(accept => { resolve = accept; });
  return { promise, resolve };
}
function* parts(nodes: Part[]): Generator<Part> {
  for (const node of nodes) {
    yield node;
    if (node.children) yield* parts(node.children);
  }
}

function page(extra: Record<string, Binding> = {}) {
  const bindings: Record<string, Binding> = { [partId]: scalar("part", "props.label") };
  for (const entry of new Set(Object.values(entries))) {
    const control = mapControl(entry);
    bindings[control] = { kind: "widget", owner: "section", widget: mapWidget, covers: [control], owns: ["answer_maps"] };
    bindings[themeControl(entry)] = scalar("funnel-theme", themePath);
  }
  Object.assign(bindings, extra);
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries: Object.values(entries), bindings, pending: [] }]);
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([entries]);
  const document = miniDocument(renderInspectorV2({ sectionPublicId: null, quoteId: 17, live: true }));
  const window = {} as { __LG_INSPECTOR__: Client };
  new Script(inspectorClientScript()).runInNewContext({ document, window });
  const client = window.__LG_INSPECTOR__;
  const panels = new Map(document.querySelectorAll("[data-insp-entry]").map(node => [node.getAttribute("data-insp-entry"), node]));
  const field = (id: string) => panels.get(id.split("/")[0]!)!.querySelector(`[data-insp-control="${id}"]`)!;
  const input = (id: string) => field(id).querySelector("[data-insp-input]")!;
  function type(id: string, value: string) {
    input(id).value = value;
    input(id).fire("input");
  }
  const widget = {
    mount: vi.fn((slot: MiniNode, _ctx: WidgetContext) => {
      const editor = document.createElement("input");
      editor.setAttribute("data-map-fallback", "");
      slot.appendChild(editor);
    }),
    populate: vi.fn((record: SectionRecord, slot: MiniNode, _ctx: WidgetContext) => {
      slot.querySelector("input")!.value = record.answer_maps?.[1]?.fallback_value ?? "";
    }),
    collect: vi.fn((scratch: SectionRecord, slot: MiniNode, _ctx: WidgetContext) => {
      scratch.answer_maps[1]!.fallback_value = slot.querySelector("input")!.value;
      scratch.continue_mode = "unowned scratch write";
    }),
  };
  client.widget(mapWidget, widget);
  function setFallback(value: string) {
    const editor = field(mapsId).querySelector("[data-map-fallback]")!;
    editor.value = value;
    editor.fire("change");
  }
  return { client, document, window, field, input, type, setFallback, widget };
}


const tick = () => new Promise(r => setTimeout(r, 0));
function setup(id = "A") {
  const ui = page(), client = ui.client as any;
  const s = { server: { id, button_defaults: { fill: "10" } } as any, tries: [] as string[], refuse: [] as number[], half: false,
    gates: [] as (() => void)[], hold: false, after: null as null | ((n: number) => void) };
  const prov = { label: "T", read: () => s.server, write: async (record: any) => {
    const n = s.tries.push(record.button_defaults.fill);
    if (s.hold) await new Promise<void>(r => s.gates.push(r));
    if (s.refuse.includes(n)) {
      const e = new Error("no") as any;
      if (s.half) { s.server = JSON.parse(JSON.stringify(record)); e.stored = { record: JSON.parse(JSON.stringify(record)), paths: [themePath] }; }
      throw e;
    }
    s.server = JSON.parse(JSON.stringify(record));
    if (s.after) s.after(n);
  } };
  client.records("funnel-theme", prov);
  client.select({ type: "ButtonAnswerGroup", question_id: "q", props: { label: "x" } });
  let open!: () => void; const gate = new Promise<void>(r => { open = r; });
  const runs: Promise<any>[] = [];
  return { ui, client, s, prov, open: () => open(), block: () => { client.enqueue(() => gate); },
    type: (v: string) => ui.type(themeId, v), press: () => { runs.push(client.saveOwners()); }, end: () => Promise.all(runs),
    val: () => s.server.button_defaults.fill, unsaved: () => client.collectOwners().map((x: any) => x.record.button_defaults.fill), field: () => ui.input(themeId).value };
}
async function waitingRun(steps: string, refuse: number[] = [], half = false) {
  const t = setup(); t.s.refuse = refuse; t.s.half = half; t.block();
  for (const step of steps.split(" ")) step === "P" ? t.press() : t.type(step);
  t.open(); await t.end(); return t;
}
describe("own check", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it.each([
    ["12 P 10 P", [], false, "12,10", "10", []],
    ["12 P 10 P 14 P", [], false, "12,10,14", "14", []],
    ["12 P 10 P 14 P", [1], false, "12,14", "14", []],
    ["12 P 10 P 14 P", [2], false, "12,10,14", "14", []],
    ["12 P 10 P", [2], false, "12,10", "12", ["10"]],
    ["12 P 14 P 10 P", [2], false, "12,14,10", "10", []],
    ["12 P 10 P 12", [], false, "12,10", "10", ["12"]],
    ["12 P 10 P", [1], true, "12,10", "10", []],
    ["12 P 10 P", [1], false, "12", "10", []],
  ] as const)("%s refused %j half %s", async (steps, refuse, half, tries, server, unsaved) => {
    const t = await waitingRun(steps, [...refuse], half);
    expect([t.s.tries.join(), t.val(), t.unsaved()]).toEqual([tries, server, [...unsaved]]);
    if (unsaved.length) { t.s.refuse = []; t.press(); await t.end(); expect([t.val(), t.unsaved()]).toEqual([unsaved[0], []]); }
  });
  it.each(["A", "B"])("registered again as %s before the second turn", async id => {
    const t = setup(); t.block(); t.type("12"); t.press(); t.type("10"); t.press(); t.type("12");
    // Between the two presses' turns, as a re-registering page does it.
    (t.client.on as any)("changes", () => {});
    const first = t.s; let done = false;
    first.after = () => { if (!done) { done = true; setTimeout(() => {}, 0); } };
    const p = t.client.saveOwners; void p;
    t.open();
    // write 1 done -> server renewed, registered again at once
    first.after = n => { if (n === 1) { Promise.resolve().then(() => Promise.resolve()).then(() => {}).then(() => {
      if (id === "B") first.server = { id: "B", button_defaults: { fill: "77" } };
      first.tries.push("again"); t.client.records("funnel-theme", { ...t.prov }); }); } };
    await t.end();
    console.log("again " + id, first.tries.join(), JSON.stringify(first.server), t.unsaved(), t.field());
    expect(t.val()).toBe(id === "B" ? "77" : "10");
  });
  it("any order of typing, pressing and answers, some refused", async () => {
    let seed = 7; const rnd = (n: number) => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
    const bad: string[] = []; let lastLog = "";
    for (let run = 0; run < 40; run++) {
      const t = setup(); t.s.hold = true; t.block(); let log = "", pressed = "10", typed = "10", opened = false;
      for (let i = 1; i < 20; i++) if (rnd(4) === 0) t.s.refuse.push(i);
      for (let i = 0; i < 24; i++) {
        const k = rnd(4);
        if (k < 2) { typed = ["10", "12", "14"][rnd(3)]!; t.type(typed); log += typed + " "; }
        else if (k === 2) { t.press(); pressed = typed; log += "P "; }
        else { if (!opened) { t.open(); opened = true; } else t.s.gates.shift()?.(); await tick(); log += "go "; }
      }
      t.open(); let over = false; t.end().then(() => { over = true; });
      for (let i = 0; i < 60 && !over; i++) { await tick(); t.s.gates.shift()?.(); }
      const n = t.s.tries.length, lastRefused = t.s.refuse.includes(n) && t.s.tries[n - 1] === pressed;
      const un = t.unsaved();
      if (!over || (t.val() !== pressed && !lastRefused) || t.field() !== typed || (typed === t.val() ? un.length : un[0] !== typed))
        bad.push(`${log}| refuse ${t.s.refuse} | tries ${t.s.tries} | server ${t.val()} pressed ${pressed} field ${t.field()} typed ${typed} unsaved ${un} over ${over}`);
      lastLog = log; vi.restoreAllMocks();
    }
    console.log("bad", bad.length, "log", lastLog, bad.slice(0, 5).join("\n"));
    expect(bad).toEqual([]);
  }, 120000);
});
