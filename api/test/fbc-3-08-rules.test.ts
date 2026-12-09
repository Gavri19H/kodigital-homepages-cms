import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { Binding } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const fixture = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
type SectionRow = { id: number; public_id: string; content_json: string };
const sections: SectionRow[] = JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : fixture, "utf8"));
const alwaysRow = "[data-rules-always-row]";
const showFields = "[data-rules-condition-fields]";
const requiredFields = "[data-reqcond-wrap]";
const renderInspector = engine.renderInspectorV2;

function copiedSection(id: number): SectionRow {
  const row = sections.find(section => section.id === id);
  if (!row) throw new Error(`Missing copied section ${id}`);
  return row;
}

beforeAll(() => {
  // Exercise the question specs' pending uses. Use the actual std() binding for Show when.
  const entries = ["part-choice", "part-dropdown", "part-car"];
  const bindings: Record<string, Binding> = {};
  for (const entry of entries) {
    const show = entry + "/action/show-when";
    const required = entry + "/action/must-be-answered-only-when";
    bindings[show] = engine.std(entry)[show]!;
    bindings[required] = {
      kind: "widget", widget: "rules", covers: [required], owns: ["props.requiredWhen"], config: { use: "required-when" },
    };
  }
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "3", entries, bindings, pending: [] }, ...specs.SPEC_FILES]);
});
afterAll(() => { vi.restoreAllMocks(); });

type RuleSpy = ReturnType<typeof vi.fn>;
interface Studio {
  api: {
    studio: { select(id: string): void; selected(): LeadgenComponentNode; openTab(name: string): boolean };
    collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
    populate(entry: string, node: LeadgenComponentNode): void;
    changes(): { path: string }[];
  };
  collectSection(): { content_json: string };
  show: { populate: RuleSpy; collect: RuleSpy };
  required: { populate: RuleSpy; collect: RuleSpy };
}

function openRules(row: SectionRow, id: string) {
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const stored = content.components.find(node => node.question_id === id)!;
  const entry = engine.entryForNode(stored)!;
  vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => renderInspector(ctx, { entries: [entry] }));
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: "Questions", status: "active", activity: "Insurance", vertical: "Car",
    headline_text: "Your answers", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content,
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0, required_missing_total: 0,
  }, "", false, 0, false, [], { live: true, quoteId: null, sectionPublicId: row.public_id });
  const document = miniDocument(html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + "</script>");
  const legacy = document.querySelector('[data-insp-legacy] [data-studio-panel="rules"]')!;
  const summary = legacy.querySelector(alwaysRow)!;
  const fields = legacy.querySelector(showFields)!;
  const requirement = legacy.querySelector(requiredFields)!;
  // The group editor inserts its additional rows before its Add button.
  for (const host of [fields, requirement]) {
    Object.assign(host, { insertBefore(child: MiniNode, before: MiniNode) {
      child.parentNode?.removeChild(child);
      host.childNodes.splice(host.childNodes.indexOf(before), 0, child);
      child.parentNode = host;
      return child;
    } });
  }

  // Observe the actual island functions before the adapter and Studio listeners capture them.
  // Run the served bootstrap and event wiring, then select through the normal Studio API.
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  const start = "  var dataEl =";
  if (firstPaint < 0 || !SECTION_STUDIO_SCRIPT.includes(start)) throw new Error("Missing Studio bootstrap");
  const script = SECTION_STUDIO_SCRIPT.slice(0, firstPaint).replace(start, `
    populateConditional = spy(populateConditional);
    collectConditional = spy(collectConditional);
    populateRequiredWhen = spy(populateRequiredWhen);
    collectRequiredWhen = spy(collectRequiredWhen);
    ` + start);
  const ui: Studio = runInNewContext(script + `
    return { api: inspectorApi, collectSection: collectSection,
      show: { populate: populateConditional, collect: collectConditional },
      required: { populate: populateRequiredWhen, collect: collectRequiredWhen } };
  }());`, {
    document, window: { location: { search: "?inspector=2" }, addEventListener() {} }, URLSearchParams, spy: vi.fn,
    fetch: async () => Response.json({}), setTimeout: vi.fn(), clearTimeout: vi.fn(),
  });
  ui.api.studio.select(id);
  expect(ui.api.studio.openTab("Action")).toBe(true);
  const slot = (label: string) => document.querySelector(`[data-insp-control="${entry}/action/${label}"] [data-insp-widget-slot="rules"]`)!;
  const showSlot = slot("show-when");
  const requiredSlot = slot("must-be-answered-only-when");
  expect(summary.parentNode === showSlot && fields.parentNode === showSlot).toBe(true);
  expect(showSlot.children.indexOf(summary)).toBeLessThan(showSlot.children.indexOf(fields));
  expect(requirement.parentNode === requiredSlot).toBe(true);
  expect(showSlot.querySelector(requiredFields)).toBeNull();
  return { ...ui, stored, entry, showSlot, requiredSlot, collect: () => ui.api.collect(ui.api.studio.selected()) };
}

function expectUntouched(ui: ReturnType<typeof openRules>, row: SectionRow) {
  expect(JSON.stringify(ui.api.studio.selected())).toBe(JSON.stringify(ui.stored));
  const result = ui.collect();
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(JSON.stringify(ui.stored));
  expect(ui.api.changes()).toEqual([]);
  expect(ui.collectSection().content_json).toBe(row.content_json);
  expect(ui.show.collect).not.toHaveBeenCalled();
  expect(ui.required.collect).not.toHaveBeenCalled();
}

function expectSaved(ui: Studio, expectedJson: string) {
  const saved = ui.collectSection().content_json;
  expect(saved).toBe(expectedJson);
  expect(validateSectionContent(JSON.parse(saved)).errors).toEqual([]);
}

it("registers one rules widget and keeps the Show when function pair as its fallback", () => {
  expect(inspectorWidgets().filter(widget => widget.id === "rules")).toMatchObject([{
    lane: "3", owns: ["conditional", "props.requiredWhen"],
    source: { kind: "legacy-dom", populate: "populateConditional", collect: "collectConditional", uses: {
      "show-when": { roots: [alwaysRow, showFields], populate: "populateConditional", collect: "collectConditional" },
      "required-when": { roots: [requiredFields], populate: "populateRequiredWhen", collect: "collectRequiredWhen" },
    } },
  }]);
});

it.each([
  [58, "q_make2", "car_second"], [58, "q_year2", "car_second"], [58, "q_model2", "car_second"],
  [59, "q_insurer", "car_insured"],
] as const)("opens section %i, %s with its saved rule on %s and preserves the full section", (section, id, when) => {
  const row = copiedSection(section);
  const ui = openRules(row, id);
  expect(ui.showSlot.querySelector(showFields)!.hidden).toBe(false);
  expect(ui.showSlot.querySelector('[data-inspector-cond="when"]')!.value).toBe(when);
  expect(ui.showSlot.querySelector('[data-inspector-cond="op"]')!.value).toBe("eq");
  expect(ui.showSlot.querySelector('[data-inspector-cond="value-enum"]')!.value).toBe("yes");
  expectUntouched(ui, row);
});

it("saves and reopens a copied second-car question after changing only its operator", () => {
  const row = copiedSection(58);
  const ui = openRules(row, "q_make2");
  const op = ui.showSlot.querySelector('[data-inspector-cond="op"]')!;
  op.value = "neq";
  op.fire("change");
  const expected: LeadgenSectionContent = JSON.parse(row.content_json);
  expected.components.find(node => node.question_id === "q_make2")!.conditional!.op = "neq";
  const saved = ui.collectSection().content_json;
  expect(saved).toBe(JSON.stringify(expected));
  expect(validateSectionContent(JSON.parse(saved)).errors).toEqual([]);
  const reopenedRow = { ...row, content_json: saved };
  const reopened = openRules(reopenedRow, "q_make2");
  expect(reopened.showSlot.querySelector('[data-inspector-cond="op"]')!.value).toBe("neq");
  expectUntouched(reopened, reopenedRow);
});

it("opens the saved Industry requirement with its empty comparison value and preserves the full section", () => {
  const row = copiedSection(17);
  const ui = openRules(row, "q_mrulh4c7_6g4v");
  expect(ui.requiredSlot.querySelector(requiredFields)!.hidden).toBe(false);
  expect(ui.requiredSlot.querySelector('[data-inspector-reqcond="when"]')!.value).toBe("field_mruowmxs_2wim");
  expect(ui.requiredSlot.querySelector('[data-inspector-reqcond="op"]')!.value).toBe("eq");
  expect(ui.requiredSlot.querySelector('[data-inspector-reqcond="value-enum"]')!.value).toBe("");
  expectUntouched(ui, row);
});

// The copy has single conditions. Compose a match-all list using two earlier answers in the same car section.
function bothRules(showOp = "eq", requiredOp = "neq"): SectionRow {
  const row = copiedSection(58);
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const components = content.components.map(node => node.question_id === "q_model2" ? {
    ...node,
    conditional: { match: "all", conditions: [node.conditional!, { when: "car2_make", op: showOp, value: "Ford" }] },
    props: { ...node.props, requiredWhen: { when: "car_second", op: requiredOp, value: "no" } },
  } : node);
  return { ...row, content_json: JSON.stringify({ ...content, components }) };
}

it("populates the match-all list and the separate requirement without touching either", () => {
  const row = bothRules();
  const ui = openRules(row, "q_model2");
  ui.show.populate.mockClear();
  ui.required.populate.mockClear();
  ui.api.populate(ui.entry, ui.api.studio.selected());
  expect(ui.show.populate).toHaveBeenCalledOnce();
  expect(ui.required.populate).toHaveBeenCalledOnce();
  expect(ui.showSlot.querySelector("[data-rules-match-group]")!.hidden).toBe(false);
  expect(ui.showSlot.querySelector(".active[data-set-rules-match]")!.getAttribute("data-set-rules-match")).toBe("all");
  const extra = ui.showSlot.querySelector("[data-cond-extra-row]")!;
  expect(extra.querySelector('[data-inspector-cond="when"]')!.value).toBe("car2_make");
  expect(extra.querySelector('[data-inspector-cond="value"]')!.value).toBe("Ford");
  expect(ui.requiredSlot.querySelector('[data-inspector-reqcond="op"]')!.value).toBe("neq");
  expectUntouched(ui, row);
});

it.each(["show", "required"] as const)("edits only the %s operator using its own Studio collector", use => {
  const ui = openRules(bothRules(), "q_model2");
  const op = use === "show" ? ui.showSlot.querySelector("[data-cond-extra-row]")!.querySelector('[data-inspector-cond="op"]')!
    : ui.requiredSlot.querySelector('[data-inspector-reqcond="op"]')!;
  op.value = use === "show" ? "neq" : "eq";
  op.fire("change");
  // Count the binder's save separately from the Studio listener invoked by the DOM change.
  ui[use].collect.mockClear();
  expect(ui.collect().changed).toBe(true);
  expect(ui[use].collect).toHaveBeenCalledWith();
  expect(ui[use === "show" ? "required" : "show"].collect).not.toHaveBeenCalled();
  expect(ui.api.changes().map(change => change.path)).toEqual([use === "show" ? "conditional" : "props.requiredWhen"]);
  expectSaved(ui, (use === "show" ? bothRules("neq") : bothRules("eq", "eq")).content_json);
});

it.each(["Remove rule", "always visible"])("deletes just conditional when the operator chooses %s", action => {
  const row = copiedSection(58);
  const ui = openRules(row, "q_year2");
  if (action === "Remove rule") {
    ui.showSlot.querySelector("[data-rules-remove-condition]")!.click();
    expect(ui.showSlot.querySelector(showFields)!.hidden).toBe(true);
  } else {
    const when = ui.showSlot.querySelector('[data-inspector-cond="when"]')!;
    when.value = "";
    when.fire("change");
    expect(ui.show.collect).toHaveBeenCalledWith();
  }
  const expected: LeadgenSectionContent = JSON.parse(row.content_json);
  delete expected.components.find(node => node.question_id === "q_year2")!.conditional;
  expectSaved(ui, JSON.stringify(expected));
  expect(ui.required.collect).not.toHaveBeenCalled();
});
