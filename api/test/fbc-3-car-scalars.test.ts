import { Script } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import sections from "./fixtures/fbc-8a-live-sections.json";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = "part-car";
const reportName = entry + "/action/name-in-reports";
const script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");

interface Inspector {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  changes(): { path: string }[];
}

function openCar(node: LeadgenComponentNode, live: boolean) {
  const document = miniDocument(renderInspectorV2({ live, sectionPublicId: null, quoteId: null }, { entries: [entry] }));
  const client: Inspector = script.runInNewContext({ document, window: { addEventListener() {} } });
  client.select(node);
  const panel = document.querySelector('[data-insp-entry="part-car"]')!;
  expect(panel.hidden).toBe(false);
  panel.querySelector('[data-insp-tab-btn="Content"]')!.click();
  const field = panel.querySelector(`[data-insp-control="${reportName}"]`)!;
  expect(field.closest("[data-insp-tab]")?.hidden).toBe(false);
  const input = field.querySelector("[data-insp-input]")!;
  return { input, collect: () => client.collect(node), paths: () => client.changes().map(change => change.path) };
}

it("validates the shipped car report-name binding using the tile sample without a section copy", () => {
  expect(spec.bindings[reportName]).toEqual({
    kind: "scalar", owner: "part", path: "question_key", key: "existing:question_key",
    absentOption: "", lock: { fields: ["question_key"], when: "live" },
  });
  expect(spec.pending).not.toContain(reportName);
  expect(spec.pendingReasons?.[reportName]).toBeUndefined();
  const problems = checkConformance({
    catalogue: CATALOGUE, specs: SPEC_FILES, keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections: [],
  });
  expect(problems.filter(problem => problem.entry === entry)).toEqual([]);
});

it.each([[55, "make"], [56, "year"], [57, "model"]] as const)(
  "sets and clears only the report name on a draft copy of section %i's %s question", (id, asks) => {
    const row = sections.find(section => section.id === id)!;
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    const index = content.components.findIndex(node => node.props?.vehicle_asks === asks);
    const node = content.components[index]!;
    const draft = openCar(node, false);
    expect(draft.input.disabled).toBe(false);
    expect(draft.input.value).toBe("");
    expect(draft.collect()).toEqual({ record: node, changed: false });

    const name = "insured_car_" + asks;
    draft.input.value = name;
    draft.input.fire("input");
    const saved = draft.collect();
    expect(saved).toEqual({ record: { ...node, question_key: name }, changed: true });
    expect(draft.paths()).toEqual(["question_key"]);
    content.components[index] = saved.record;
    expect(validateSectionContent(content).errors).toEqual([]);

    const reopened = openCar(saved.record, false);
    expect(reopened.input.value).toBe(name);
    reopened.input.value = "";
    reopened.input.fire("input");
    const cleared = reopened.collect();
    expect(cleared.changed).toBe(true);
    expect(reopened.paths()).toEqual(["question_key"]);
    content.components[index] = cleared.record;
    expect(JSON.stringify(content)).toBe(row.content_json);
  },
);

it("keeps a stored report name locked on a live car part", () => {
  const row = sections.find(section => section.id === 56)!;
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const node = content.components.find(part => part.props?.vehicle_asks === "year")!;
  node.question_key = "original_report_name";
  const before = JSON.stringify(node);
  const live = openCar(node, true);
  expect(live.input.value).toBe(node.question_key);
  expect(live.input.disabled).toBe(true);
  live.input.value = "renamed";
  live.input.fire("input");
  const saved = live.collect();
  expect(saved.changed).toBe(false);
  expect(live.paths()).toEqual([]);
  expect(JSON.stringify(saved.record)).toBe(before);
});
