// L4-24: part-reviews and part-timer show every catalogue control: std head, the saved-reviews library (L4-09) and
// the Timer keys whose validator exists (L7b-16/14/15). Everything else stays pending with its prerequisite.
import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec, typeMap } from "../src/admin/leadgen/inspector/spec/parts-motion";
import type { Binding, CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const TIMER_FACE_BINDINGS: Record<string, unknown> = {
  // X6 (ruling C-19): the exact R6 P12 bindings, not only "defined".
  "part-timer/content/show": { kind: "widget", owner: "part", widget: "r6-p12-2", covers: ["part-timer/content/show"],
    owns: ["props.dyn.timer_face.format"], config: { mode: "format" } },
  "part-timer/content/words-under-the-digits": { kind: "scalar", owner: "part", forTypes: ["Timer"],
    path: "props.dyn.timer_face.under", key: "KR6-P12-05", absentOption: "" },
};

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Part = { type: string; question_id: string; props: Record<string, unknown> };
interface Inspector {
  select(node: Part): void;
  collect(node: Part): { record: Part; changed: boolean };
  changes(): { path: string }[];
}
const reviewsNode = (): Part => ({ type: "Reviews", question_id: "reviews", props: { reviews: [
  { stars: 5, text: "Something I didn't think I would be able to do", name: "Piper Lauren Clay" },
] } });
const timerNode = (props: Record<string, unknown> = {}): Part =>
  ({ type: "Timer", question_id: "offer_timer", props: { timer_id: "t1", ...props } });
const entries = [
  { entry: "part-reviews", type: "Reviews", node: reviewsNode, count: 43 },
  { entry: "part-timer", type: "Timer", node: timerNode, count: 36 },
];
const timerScalars: Record<string, { key: string; path: string; absent: string; options: Record<string, string> }> = {
  "part-timer/style/digits-look": { key: "K7b-33", path: "props.digits_look", absent: "Plain",
    options: { Plain: "plain", Boxes: "boxes", "Flip cards": "flip_cards", "Bar that empties": "bar_empties", Banner: "banner" } },
  "part-timer/animation/digits-change": { key: "K7b-12", path: "props.digits_change", absent: "Tick",
    options: { Tick: "tick", Flip: "flip", "Slide down": "slide_down" } },
  "part-timer/animation/last-minute": { key: "K7b-13", path: "props.last_minute", absent: "Nothing",
    options: { Nothing: "nothing", "Turns brand colour": "turns_brand_colour", Pulses: "pulses" } },
  "part-timer/animation/bar-that-empties": { key: "K7b-14", path: "props.bar_that_empties", absent: "Smoothly",
    options: { Smoothly: "smoothly", "Each second": "second" } },
};

ensureDynamicRegistered();
// The stored types arrive with L7a-22 (Reviews) and L7b-16 (Timer). The real validator runs once they are registered.
const registered = (node: Part) => !validateSectionContent({ components: [node] }).errors
  .some(error => /isn't a component this build recognizes/.test(error.message));
function valid(node: Part) {
  if (registered(node)) expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
}
function drawn(controls: readonly CatalogueControl[]): string[] {
  return controls.flatMap(c => c.items ? drawn(c.items) : c.t === "note" ? [] : [c.id]);
}
function claims(bindings: Readonly<Record<string, Binding>>, entry: string): string[] {
  return Object.entries(bindings).filter(([id]) => id.startsWith(entry + "/")).flatMap(([id, binding]) =>
    binding.kind === "widget" ? [id, ...binding.covers.filter(other => other !== id)] : [id]);
}
function unexpected(id: string): never { throw new Error("Unexpected binder read of " + id); }

let html: string;
let scripts: Script;
beforeAll(() => {
  html = `<main>${renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null },
    { entries: ["part-reviews", "part-timer"] })}</main>`;
  scripts = new Script(inspectorClientScript());
});
function open(node: Part) {
  const document = miniDocument(html);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Inspector };
  scripts.runInNewContext({ document, window, Event });
  const client = window.__LG_INSPECTOR__;
  Object.assign(client, { studio: { selected: () => node, state: () => ({ content: { components: [node] } }), on() {} } });
  client.select(node);
  return { client, field: (id: string) => document.querySelector(`[data-insp-control="${id}"]`)! };
}
function press(field: MiniNode, label: string) {
  const button = field.querySelectorAll("[data-insp-option]").find(item => item.getAttribute("data-insp-option") === label);
  expect(button, label).toBeDefined();
  button!.click();
}

describe.each(entries)("$entry catalogue bindings", ({ entry, type, node: makeNode, count }) => {
  it("claims each drawing once or names its prerequisite in the owning spec", () => {
    const ids = drawn(CATALOGUE.find(item => item.id === entry)!.controls);
    const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
    expect(ids).toHaveLength(count);
    expect([...claims(spec.bindings, entry), ...pending].sort()).toEqual(ids.sort());
    for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: /);
    for (const [id, binding] of Object.entries(std(entry))) {
      // contract §5, L4-27. Reviews has a valid tile; FULL-INT (P12 hunk 2a): the Timer conformance sample carries a
      // picked timer_id, so the Timer keeps std()'s existing: keys too.
      if (binding.kind === "scalar" && binding.forTypes && !binding.forTypes.includes(type)) {
        // R6-P11 (P11 hunk 2): Reviews binds pull_up itself (forTypes ["Reviews"]); otherwise the control stays pending.
        if (spec.bindings[id]) expect((spec.bindings[id] as { forTypes?: string[] }).forTypes, id).toEqual([type]);
        else expect(pending, id).toContain(id);
      } else expect(spec.bindings[id], id).toEqual(binding);
    }
    for (const [id, b] of Object.entries(spec.bindings)) {
      if (!id.startsWith(entry + "/") || b.kind !== "scalar" || b.key.startsWith("existing:")) continue;
      const key = ALL_KEYS.find(item => item.id === b.key);
      expect(key?.path, id).toBe(b.path);
      expect(["part", "part-type:" + type], id).toContain(key?.record);
    }
    expect(typeMap[type]).toBe(entry);
    expect(entryForNode(makeNode())).toBe(entry);
  });

  it("opens a node without writing and saves it untouched byte-identical", () => {
    const node = makeNode();
    valid(node);
    const before = JSON.stringify(node);
    const { client } = open(node);
    expect(JSON.stringify(node)).toBe(before);
    expect(client.changes()).toEqual([]);
    const result = client.collect(node);
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(before);
    expect(collect(load(node, { live: true }), spec.bindings, unexpected, unexpected))
      .toEqual({ changed: false, paths: [], record: node });
  });
});

describe("part-reviews", () => {
  it("keeps L4-09's saved-reviews library binding verbatim", () => {
    expect(spec.bindings["part-reviews/content/saved-reviews"]).toEqual({ kind: "widget", owner: "part", widget: "list",
      covers: ["part-reviews/content/saved-reviews"], owns: ["props.reviews"],
      config: { mode: "library", path: "props.reviews", partType: "Reviews" } });
  });
});

describe("part-timer keys (K7b-33, K7b-12, K7b-13, K7b-14)", () => {
  it.each(Object.entries(timerScalars))("%s maps every catalogue option and the renderer's absent default", (id, want) => {
    const binding = spec.bindings[id]!;
    expect(binding).toMatchObject({ kind: "scalar", owner: "part", forTypes: ["Timer"], key: want.key, path: want.path,
      absentOption: want.absent });
    const control = drawn(CATALOGUE.find(item => item.id === "part-timer")!.controls).includes(id);
    expect(control).toBe(true);
    for (const [label, stored] of Object.entries(want.options)) {
      const node = timerNode();
      const state = load(node, { live: true });
      touch(state, id);
      const result = collect(state, spec.bindings, control => control === id ? label : unexpected(control), unexpected);
      if (label === want.absent) expect(result).toEqual({ changed: false, paths: [], record: node });
      else expect(result).toEqual({ changed: true, paths: [want.path], record: timerNode({ [want.path.slice(6)]: stored }) });
      valid(result.record as Part);
      // Picking the absent option removes a stored value.
      const storedNode = timerNode({ [want.path.slice(6)]: stored });
      const clear = load(storedNode, { live: true });
      touch(clear, id);
      const cleared = collect(clear, spec.bindings, control => control === id ? want.absent : unexpected(control), unexpected);
      expect(cleared).toEqual({ changed: true, paths: [want.path], record: timerNode() });
    }
  });

  it("drives the real client: Flip changes only props.digits_change; an unknown stored look shows Custom (kept) and is kept", () => {
    const node = timerNode();
    const { client, field } = open(node);
    press(field("part-timer/animation/digits-change"), "Flip");
    expect(client.changes().map(change => change.path)).toEqual(["props.digits_change"]);
    expect(client.collect(node)).toEqual({ changed: true, record: timerNode({ digits_change: "flip" }) });
    const odd = timerNode({ digits_look: "neon" });
    const kept = open(odd);
    const look = kept.field("part-timer/style/digits-look");
    expect(look.querySelector('[data-insp-custom-kept][aria-pressed="true"]')?.textContent).toBe("Custom (kept)");
    expect(kept.client.collect(odd)).toEqual({ changed: false, record: odd });
  });

  it("binds Position, the Values timer picker and the format fields (R6 P12)", () => {
    // contract part-timer Position, L4-27
    expect(spec.bindings["part-timer/style/position"]).toMatchObject({ owns: ["props.dyn.stick"] });
    // R1-tm: review MAJOR 1 — the picker is the required K7b-15 props.timer_id (widgets/timer-pick.ts).
    expect(spec.bindings["part-timer/content/timer-from-funnel-values"]).toMatchObject({
      kind: "widget", widget: "timer-pick", owns: ["props.timer_id"],
      covers: ["part-timer/content/timer-from-funnel-values", "part-timer/content/btns-2"],
    });
    // FULL-INT: R6 P12 binds Show (r6-p12-2 format) and Words under the digits (props.dyn.timer_face.under).
    for (const id of ["part-timer/content/show", "part-timer/content/words-under-the-digits"]) {
      expect(spec.bindings[id], id).toEqual(TIMER_FACE_BINDINGS[id]);
      expect(spec.pendingReasons?.[id], id).toBeUndefined();
    }
  });
});
