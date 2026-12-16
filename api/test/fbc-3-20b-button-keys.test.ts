import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-button";
import {
  flattenComponents, validateSectionContent, type LeadgenComponentNode,
} from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { field as timingField } from "../src/public/leadgen/dynamic/l4/continue-timing";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeAll(ensureDynamicRegistered);
afterAll(() => { vi.unstubAllGlobals(); });

const letters = "part-button/style/letters";
const width = "part-button/style/width";
const whichPart = "part-button/action/which-part";
const untilThen = "part-button/action/until-then";
const visual = { mode: "visual", after: "unlock" };

type Section = { continue_timing?: Record<string, unknown> | null };
interface Inspector {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  changes(): { path: string }[];
  collectOwners(): { owner: string; record: Section; paths: string[] }[];
  saveOwners(): Promise<{ saved: string[]; failed: unknown[] }>;
  records(owner: string, provider: {
    label: string; read(): Section | Promise<Section>; write(record: Section, paths: string[]): void;
  }): void;
}

function button(look?: Record<string, string>): LeadgenComponentNode {
  return { type: "ContinueButton", question_id: "next", props: {
    label: "Next", ...(look && { dyn: { button_look: look } }),
  } };
}

const html = renderInspectorV2({ sectionPublicId: "screen", quoteId: null, live: true }, { entries: ["part-button"] });
const script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");

function open(node: LeadgenComponentNode, section: Section | Promise<Section>) {
  const document = miniDocument(html);
  const content = { components: [
    { type: "Visual", question_id: "progress", props: { ...defaultVisualProps("ring"), title: "Progress" } },
    { type: "Stack", question_id: "group", children: [
      { type: "LoadingSteps", question_id: "steps", id: "different_host_id", props: { steps: ["Prepare"] } },
    ] },
    node,
  ] as LeadgenComponentNode[] };
  const inspector: Inspector = script.runInNewContext({
    document, window: {}, selectedNode: () => node,
    walkTree(nodes: LeadgenComponentNode[], _depth: number, visit: (part: LeadgenComponentNode) => void) {
      flattenComponents(nodes).forEach(visit);
    },
    typeLabel: (type: string) => type === "LoadingSteps" ? "Loading steps" : "Visual",
  });
  Object.assign(inspector, { studio: { state: () => ({ content }), selected: () => node } });
  const write = vi.fn<(record: Section, paths: string[]) => void>();
  inspector.records("section", { label: "Section", read: () => section, write });
  inspector.select(node);
  const field = (id: string) => id === width
    ? document.querySelector('[data-insp-control="part-button/style/size"] [data-inline-key="widthPreset"]')!
    : document.querySelector(`[data-insp-control="${id}"]`)!;
  const chip = (id: string, option: string) => field(id).querySelectorAll("[data-insp-option]")
    .find(candidate => candidate.getAttribute("data-insp-option") === option)!;
  return { inspector, write, field, chip, picker: field(whichPart).querySelector("select")! };
}

it("binds each released key to its catalogue control and removes its pending reason", () => {
  for (const [id, key] of [[letters, "K5b-41"], [width, "K5b-42"], [whichPart, "K5b-43"], [untilThen, "K5b-44"]] as const) {
    const def = ALL_KEYS.find(item => item.id === key)!;
    expect(def.backs).toContain(id);
    expect(spec.bindings[id]).toMatchObject({ kind: "scalar", key, owner: def.record, path: def.path });
    expect(spec.pending).not.toContain(id);
    expect(spec.pendingReasons?.[id]).toBeUndefined();
  }
});

it.each([
  [letters, "Aa", "letters", "as_typed"], [letters, "CAPITALS, spaced", "letters", "caps_spaced"],
  [width, "Fits the text", "width", "fit"], [width, "Full width", "width", "full"],
])("saves the %s choice %s on the Button", (id, option, property, stored) => {
  const node = button({ sub_line: "Details", look: "soft" });
  const section = { continue_timing: visual };
  const ui = open(node, section);
  ui.chip(id, option).click();
  const edited = ui.inspector.collect(node);
  expect(edited).toEqual({ changed: true, record: button({ sub_line: "Details", look: "soft", [property]: stored }) });
  expect(ui.inspector.changes().map(change => change.path)).toEqual(["props.dyn.button_look." + property]);
  expect(ui.inspector.collectOwners()).toEqual([]);
  expect(validateSectionContent({ components: [edited.record] }).errors).toEqual([]);
  expect(open(edited.record, section).chip(id, option).getAttribute("aria-pressed")).toBe("true");
});

it.each([
  { node: button(), section: {} },
  { node: button({ letters: "caps_spaced", width: "fit" }), section: { continue_timing: { ...visual, part: "steps", until: "dimmed" } } },
  { node: button({ letters: "legacy", width: "legacy" }), section: { continue_timing: { ...visual, part: "removed", until: "legacy" } } },
])("opening and saving untouched records writes nothing ($node.props)", async ({ node, section }) => {
  const before = JSON.stringify({ node, section });
  const ui = open(node, section);
  expect(ui.inspector.collect(node)).toEqual({ record: node, changed: false });
  expect(ui.inspector.changes()).toEqual([]);
  expect(ui.inspector.collectOwners()).toEqual([]);
  expect(await ui.inspector.saveOwners()).toEqual({ saved: [], failed: [] });
  expect(ui.write).not.toHaveBeenCalled();
  expect(JSON.stringify({ node, section })).toBe(before);
  if (section.continue_timing?.part === "removed") {
    expect(ui.picker.value).toBe("removed");
    for (const id of [letters, width, whichPart, untilThen]) {
      const kept = ui.field(id).querySelector("[data-insp-custom-kept]")!;
      expect(kept.textContent).toBe(id === width || id === letters ? "legacy" : "Custom (kept)");
      expect(kept.disabled).toBe(true);
    }
  }
});

it("saves the chosen finish-event producer and waiting appearance on the section, then clears only the target", async () => {
  const node = button();
  const ui = open(node, Promise.resolve({ continue_timing: visual }));
  expect(ui.picker.disabled).toBe(true);
  await vi.waitFor(() => expect(ui.picker.disabled).toBe(false));
  expect(ui.picker.querySelectorAll("option").map(option => [option.value, option.textContent])).toEqual([
    ["", "Any shown visual"], ["progress", "Progress"], ["steps", "Loading steps"],
  ]);
  ui.picker.value = "steps";
  ui.picker.fire("change");
  ui.chip(untilThen, "Hidden").click();
  const saved = { continue_timing: { ...visual, part: "steps", until: "hidden" } };
  expect(ui.inspector.collect(node)).toEqual({ record: node, changed: false });
  expect(await ui.inspector.saveOwners()).toEqual({ saved: ["section"], failed: [] });
  expect(ui.write.mock.calls).toEqual([[saved, ["continue_timing.part", "continue_timing.until"]]]);
  expect(timingField.validate(saved.continue_timing)).toEqual([]);

  const reopened = open(node, saved);
  expect(reopened.picker.value).toBe("steps");
  expect(reopened.chip(untilThen, "Hidden").getAttribute("aria-pressed")).toBe("true");
  reopened.picker.value = "";
  reopened.picker.fire("change");
  await reopened.inspector.saveOwners();
  expect(reopened.write.mock.calls).toEqual([[{ continue_timing: { ...visual, until: "hidden" } }, ["continue_timing.part"]]]);
  reopened.chip(untilThen, "Dimmed").click();
  await reopened.inspector.saveOwners();
  expect(reopened.write).toHaveBeenLastCalledWith({ continue_timing: { ...visual, until: "dimmed" } }, ["continue_timing.until"]);
});

it.each([null, { mode: "timer", seconds: 7, fill: false }, { mode: "slides" }, { mode: "valid_answers" }])(
  "keeps visual timing controls inactive for %j", async timing => {
    const ui = open(button(), { continue_timing: timing });
    expect(ui.field(whichPart).hidden).toBe(true);
    expect(ui.field(untilThen).hidden).toBe(true);
    ui.chip(untilThen, "Hidden").click();
    expect(await ui.inspector.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(ui.write).not.toHaveBeenCalled();
  },
);
