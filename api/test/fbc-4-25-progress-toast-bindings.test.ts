import { Script } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec, toastViewOf } from "../src/admin/leadgen/inspector/spec/parts-motion";
import type { Binding, CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const progress = "part-in-page-progress";
const toast = "part-answer-toast";
const look = progress + "/style/look";
const steps = progress + "/content/steps";
const stepText = progress + "/content/text-under-each-step-steps-down-the-page/step-text";
const clientScript = new Script(inspectorClientScript());

function drawnIds(controls: readonly CatalogueControl[]): string[] {
  return controls.flatMap(control => control.items ? drawnIds(control.items) : control.t === "note" ? [] : [control.id]);
}

function claims(bindings: Readonly<Record<string, Binding>>): string[] {
  return Object.entries(bindings).flatMap(([id, binding]) => binding.kind === "widget"
    ? [...new Set([id, ...binding.covers])] : [id]);
}

function inspector(entries: string[]) {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: "plan" }, { entries }));
  const window = {} as { __LG_INSPECTOR__: {
    select(record: { type: string }): void;
    populate(entry: string, record: object): void;
    collect<T>(record: T): { record: T; changed: boolean };
    changes(): { path: string }[];
    records(owner: string, provider: { label: string; read(): object; write(): void }): void;
    collectOwners(): { owner: string; record: unknown; paths: string[] }[];
    seedNewPart(type: string): Record<string, unknown>;
  } };
  clientScript.runInNewContext({ document, window });
  return {
    client: window.__LG_INSPECTOR__,
    field: (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!,
    panel: (id: string) => document.querySelector(`[data-insp-entry="${id}"]`)!,
  };
}

function progressNode(props: Record<string, unknown>) {
  return { type: "InPageProgress", question_id: "plan", props };
}

function valid(record: unknown) {
  expect(validateSectionContent({ components: [record] }).errors).toEqual([]);
}

it.each([progress, toast])("accounts for each drawn %s control once and resolves every scalar key", entry => {
  const catalogue = CATALOGUE.find(item => item.id === entry)!;
  const bindings = Object.fromEntries(Object.entries(spec.bindings).filter(([id]) => id.startsWith(entry + "/")));
  const bound = claims(bindings);
  const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
  expect([...bound, ...pending].sort()).toEqual(drawnIds(catalogue.controls).sort());
  for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: /);
  if (entry === progress) {
    for (const [id, binding] of Object.entries(std(entry))) {
      if (binding.kind === "scalar" && binding.forTypes && !binding.forTypes.includes("InPageProgress")) {
        expect(pending).toContain(id);
      } else {
        expect(bound).toEqual(expect.arrayContaining(claims({ [id]: binding })));
      }
    }
  } else {
    // R1: the view opens on the question; it binds the question's own after_answer fields.
    expect([...new Set(bound)].sort()).toEqual([
      "action/move-on-after", "action/only-after-these-answers", "action/pop-up-when-open-a-pop-up", "action/then",
      "content/advanced/part-id", "content/after-an-answer-to", "content/message-for-each-answer", "style/icon",
    ].map(suffix => toast + "/" + suffix));
    expect(spec.pendingReasons?.[toast + "/animation/how-it-appears"]).toContain("Rise from the bottom");
  }
  for (const binding of Object.values(bindings)) {
    if (binding.kind !== "scalar" || binding.key.startsWith("existing:")) continue;
    const key = ALL_KEYS.find(item => item.id === binding.key);
    expect(key?.path, binding.key).toBe(binding.path);
    if (key!.record.startsWith("part-type:")) {
      expect(binding.owner).toBe("part");
      expect(binding.forTypes).toEqual([key!.record.slice("part-type:".length)]);
    } else expect(binding.owner).toBe(key!.record);
  }
});

it.each([
  ["style/look", "look", "dots", "Numbered", undefined],
  ["style/look", "look", "bar", "Dots", "dots"],
  ["style/look", "look", "segments", "Bar", "bar"],
  ["style/look", "look", "down_page", "Segments", "segments"],
  ["style/look", "look", "numbered", "Down the page", "down_page"],
  ["style/done-steps", "done_steps", "filled", "Number stays", "number"],
  ["animation/fills-to-the-current-step", "fills_current_step", "at_once", "On open", "on_open"],
  ["animation/fills-to-the-current-step", "fills_current_step", "on_open", "At once", undefined],
  ["animation/takes", "fill_seconds", 0.6, "1.25", 1.25],
  ["animation/current-step", "current_step_motion", "still", "Pulses once", "pulses_once"],
  ["animation/current-step", "current_step_motion", "pulses_once", "Keeps pulsing", "keeps_pulsing"],
  ["animation/current-step", "current_step_motion", "keeps_pulsing", "Still", undefined],
] as const)("maps %s to %s from %s when the operator picks %s", (control, field, previous, pick, expected) => {
  const node = progressNode({ [field]: previous, step_texts: ["First", "", "Last"],
    current_step_from: "value", current_step_value: "answer:stage" });
  valid(node);
  const id = progress + "/" + control;
  const state = load(node, { live: true });
  const before = JSON.stringify(node);
  const read = vi.fn(() => pick);
  const runWidget = vi.fn();
  const untouched = collect(state, spec.bindings, read, runWidget);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(before);
  expect(read).not.toHaveBeenCalled();
  touch(state, id);
  const edited = collect(state, spec.bindings, read, runWidget);
  const props = { ...node.props, [field]: expected };
  if (expected === undefined) delete props[field];
  expect(read).toHaveBeenCalledExactlyOnceWith(id);
  expect(runWidget).not.toHaveBeenCalled();
  expect(edited.paths).toEqual(["props." + field]);
  expect(edited.changed).toBe(true);
  expect(JSON.stringify(edited.record)).toBe(JSON.stringify({ ...node, props }));
  valid(edited.record);
  expect(JSON.stringify(node)).toBe(before);
});

it("keeps a custom width through populate and a picture edit, and applies drawn motion only to new parts", () => {
  const node = { ...progressNode({}), layout: { width: { custom_px: 320 } } };
  valid(node);
  const before = JSON.stringify(node);
  const { client, field, panel } = inspector([progress]);
  expect(entryForNode(node)).toBe(progress);
  client.select(node);
  expect(panel(progress).hidden).toBe(false);
  expect(client.changes()).toEqual([]);
  const untouched = client.collect(node);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(before);
  expect(JSON.stringify(node)).toBe(before);
  expect(field(progress + "/style/more-placement/pull-up-over-the-part-above").hidden).toBe(false);
  const custom = field(progress + "/style/more-placement/width-in-its-row").querySelector("[data-insp-custom-kept]")!;
  expect(custom.textContent).toBe("Custom (kept)");
  expect(custom.disabled).toBe(true);
  expect(custom.getAttribute("aria-pressed")).toBe("true");
  expect(field(look).querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("Numbered");
  expect(field(progress + "/animation/fills-to-the-current-step").querySelector('[aria-pressed="true"]')?.textContent).toBe("At once");
  expect(field(progress + "/animation/current-step").querySelector('[aria-pressed="true"]')?.textContent).toBe("Still");
  panel(progress).querySelector('[data-insp-tab-btn="Style"]')!.click();
  field(look).querySelectorAll("button[data-insp-option]")
    .find(button => button.getAttribute("data-insp-option") === "Down the page")!.click();
  expect(client.changes().map(change => change.path)).toEqual(["props.look"]);
  const edited = client.collect(node);
  expect(edited.changed).toBe(true);
  expect(edited.record).toEqual({ ...node, props: { look: "down_page" } });
  valid(edited.record);
  const seeded = client.seedNewPart(node.type);
  expect(seeded).toMatchObject({ fills_current_step: "on_open", current_step_motion: "pulses_once" });
  expect(seeded).not.toHaveProperty("fill_seconds");
  valid(progressNode(seeded));
});

it("shows explicit stored defaults as their named choices and retains them on save", () => {
  const node = progressNode({ current_step_motion: "still", fills_current_step: "at_once", done_steps: "tick", look: "numbered" });
  valid(node);
  const before = JSON.stringify(node);
  const { client, field } = inspector([progress]);
  client.select(node);
  for (const [suffix, selected] of [
    ["style/look", "Numbered"], ["style/done-steps", "Tick"],
    ["animation/fills-to-the-current-step", "At once"], ["animation/current-step", "Still"],
  ]) {
    expect(field(progress + "/" + suffix).querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe(selected);
  }
  const saved = client.collect(node);
  expect(saved.changed).toBe(false);
  expect(JSON.stringify(saved.record)).toBe(before);
});

it("edits step descriptions on the part and segment labels on the quote, preserving screens, spans and empty descriptions", () => {
  const node = progressNode({ look: "down_page", step_texts: ["", "Last step"] });
  const first = { label: "Hello {{v:name}}", screens: ["hello"], spans: { name: { var: "answer:name" } } };
  const last = { label: "Finish", screens: ["review", "done"] };
  const quote = { sections: { segments: [first, last], hide_on: [], hide_unmapped: true } };
  valid(node);
  expect(progressArea.validate(quote)).toEqual([]);
  const beforePart = JSON.stringify(node);
  const beforeQuote = JSON.stringify(quote);
  const { client, field } = inspector([progress]);
  client.records("quote-area:progress", { label: "Progress", read: () => quote, write: vi.fn() });
  client.select(node);
  expect(client.collectOwners()).toEqual([]);
  expect(client.collect(node).changed).toBe(false);
  const textKey = ALL_KEYS.find(key => key.id === "K7b-36")!;
  expect(spec.bindings[stepText]).toMatchObject({ widget: "list", owns: [textKey.path], config: { path: textKey.path, max: 8 } });
  const label = field(steps).querySelector("input")!;
  expect(label.value).toBe(first.label);
  label.value = "Welcome {{v:name}}";
  label.fire("input");
  expect(client.collect(node).changed).toBe(false);
  const owners = client.collectOwners();
  expect(owners).toHaveLength(1);
  expect(owners[0]).toMatchObject({ owner: "quote-area:progress", paths: ["sections.segments"] });
  const expected = { ...quote, sections: { ...quote.sections, segments: [{ ...first, label: label.value }, last] } };
  expect(owners[0]!.record).toEqual(expected);
  expect(progressArea.validate(owners[0]!.record)).toEqual([]);
  const description = field(stepText).querySelectorAll("input")[1]!;
  expect(description.value).toBe("Last step");
  description.value = "Review";
  description.fire("input");
  expect(client.changes().map(change => change.path).sort()).toEqual([textKey.path, "sections.segments"]);
  const edited = client.collect(node);
  expect(edited.record).toEqual({ ...node, props: { ...node.props, step_texts: ["", "Review"] } });
  valid(edited.record);
  expect(JSON.stringify(node)).toBe(beforePart);
  expect(JSON.stringify(quote)).toBe(beforeQuote);
});

it.each([
  "ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "MultiChoiceCardGroup", "TwoButtonYesNo",
  "DropdownQuestion", "SearchableDropdownQuestion",
] as const)(
  "keeps the live %s question and its after-answer settings byte-identical on open and save", type => {
    const yesNo = type === "TwoButtonYesNo";
    const node: LeadgenComponentNode = {
      type, question_id: "q_ready", question_key: "stage", internal_field: "ready",
      answer_type: yesNo ? "boolean" : type === "MultiChoiceCardGroup" ? "array" : "enum",
      ...(!yesNo && { choices: [
        { value: true, label: "Ready", analytics_id: "ready", icon: "sun", imageMediaId: "sun", image_alt: "Sun" },
        { value: false, label: "Later", analytics_id: "later", icon: "clock", imageMediaId: "clock", image_alt: "Clock" },
      ] }),
      props: { ...(yesNo ? { yesLabel: "Ready", noLabel: "Later" } : { label: "Ready?" }), dyn: { after_answer: {
        then: "message_stay", messages: { false: { text: "Later, {{v:who}}", spans: { who: { var: "answer:name" } } } },
        delay_ms: 1700, icon: "tick",
      } } },
    };
    valid(node);
    const before = JSON.stringify(node);
    const questionEntry = entryForNode(node)!;
    expect(questionEntry).not.toBe(toast);
    const { client, panel } = inspector([questionEntry, toast]);
    client.select(node);
    expect(panel(questionEntry).hidden).toBe(false);
    // Dropdowns can store messages; the existing after-answer editor targets the other five types.
    if (type !== "DropdownQuestion" && type !== "SearchableDropdownQuestion") {
      expect(toastViewOf(node)).toEqual({ questionId: node.question_id, answers: ["true", "false"] });
      // Populate the view directly until the Studio outline can open it (L2-20).
      client.populate(toast, node);
      expect(panel(toast).hidden).toBe(false);
    }
    expect(client.changes()).toEqual([]);
    const result = client.collect(node);
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(before);
    expect(JSON.stringify(node)).toBe(before);
    expect(client.collectOwners()).toEqual([]);
  },
);
