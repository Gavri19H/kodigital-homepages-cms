import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import liveSections from "./fixtures/fbc-8a-live-sections.json";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Bound = "min" | "max";
const controls = { min: "part-date/content/earliest-date", max: "part-date/content/latest-date" };
// These checked-in content_json strings match the W0 copy, including property order.
const birthDate = liveSections.find(row => row.id === 53)!; // components[4]
const noLimits = liveSections.find(row => row.id === 50)!; // components[5]

function binding(bound: Bound): WidgetBinding {
  return { kind: "widget", widget: "date", covers: [controls[bound]], owns: [`props.${bound}`], config: { use: bound, bound } };
}

beforeAll(() => {
  // L3-28 supplies the two catalogue bindings. Use the shipped bindings when present.
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{
    lane: "3", entries: ["part-date"], pending: [],
    bindings: { [controls.min]: binding("min"), [controls.max]: binding("max") },
  }, ...specs.SPEC_FILES]);
});
afterAll(() => { vi.restoreAllMocks(); });

function datePart(content: LeadgenSectionContent) {
  return content.components.find(part => part.type === "DateQuestion")!;
}

function birthDateWith(bounds: Partial<Record<Bound, string | undefined>>) {
  const content: LeadgenSectionContent = JSON.parse(birthDate.content_json);
  Object.assign(datePart(content).props!, bounds);
  return { ...birthDate, content_json: JSON.stringify(content) };
}

function studioCode(start: string, end: string) {
  const from = SECTION_STUDIO_SCRIPT.indexOf(start);
  const to = SECTION_STUDIO_SCRIPT.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Missing Studio script between ${start} and ${end}`);
  return SECTION_STUDIO_SCRIPT.slice(from, to);
}

function openDate(row: typeof birthDate) {
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: "Birth date", status: "active", activity: "", vertical: "",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
    content: JSON.parse(row.content_json),
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 1, required_mapped_total: 1, required_missing_total: 0,
  }, "", false, 0, false, [], { live: true, sectionPublicId: view.public_id, quoteId: null });
  const document = miniDocument(html + `<script id="lg-section-data" type="application/json">${JSON.stringify(view).replace(/</g, "\\u003c")}</script>`);
  const legacy = document.querySelector("[data-insp-legacy]")!;
  const minRoot = legacy.querySelector('[data-vprop="min"]')!;
  const maxRoot = legacy.querySelector('[data-vprop="max"]')!;
  const afterModelChange = vi.fn();

  // Run the page's bootstrap, date controls, original event listeners and save serializer together.
  const ui = runInNewContext([
    "(function () {",
    studioCode("  var dataEl =", "  var ROLE_VALUES ="),
    studioCode("  function nodeRowId(", "  function setRowPhones("),
    studioCode("  function clearNodeRow(", "  function countRowMembersInList("),
    studioCode("  function cloneJson(", "  function clearChildren("),
    studioCode("  function typeMeta(", "  function typeLabel("),
    studioCode("  function findRefIn(", "  function breadcrumbText("),
    // The Section view reads the shown titles on every selection (P07 M2): the page's own lookup, not a stand-in.
    studioCode("  function findBoundNode(", "  // The FIRST (top-most) unbound node"),
    studioCode("  function walkTree(", "  function findRefIn("),
    studioCode("  function ensureObj(", "  function showRenameWarning("),
    studioCode("  function collectValidationProp(", "  // --- §9 Maps tab:"),
    studioCode("  var vpropEls =", "  // §9 Maps tab controls:"),
    studioCode("  function collectSection()", "  // §8.2 save-time warning"),
    "var selectedQuestionId = dateId;",
    "populateValidation(selectedNode(), typeMeta('DateQuestion'));",
    "inspectorApi.select(selectedNode());",
    "return { collect: function () { return inspectorApi.collect(selectedNode()); }, changes: inspectorApi.changes,",
    "  populate: function () { inspectorApi.populate('part-date', selectedNode()); }, collectSection: collectSection };",
    "}());",
  ].join("\n"), {
    document, window: { addEventListener() {} }, dateId: datePart(view.content).question_id, afterModelChange,
    selectComponent() {}, deleteSelectedWithUndo() {}, computeIssues() {},
  }) as {
    collect(): { changed: boolean; record: LeadgenComponentNode };
    changes(): { control: string; path: string }[];
    populate(): void;
    collectSection(): { content_json: string };
  };

  function editor(bound: Bound, root: MiniNode) {
    const slot = document.querySelector(`[data-insp-control="${controls[bound]}"] [data-insp-widget-slot="date"]`)!;
    expect(root.parentNode === slot, controls[bound]).toBe(true);
    expect(slot.closest('[data-insp-entry="part-date"]')!.hidden).toBe(false);
    expect(root.hidden).toBe(false);
    return {
      select: root.querySelector(`select[data-inspector-vdate="${bound}"]`)!,
      input: root.querySelector(`input[data-inspector-vprop="${bound}"]`)!,
    };
  }
  return { ...ui, min: editor("min", minRoot), max: editor("max", maxRoot), afterModelChange };
}

it("registers the date widget with ownership limited to the two Studio bounds", () => {
  expect(inspectorWidgets().find(widget => widget.id === "date")).toMatchObject({
    lane: "3", owns: ["props.min", "props.max"], source: { kind: "legacy-dom" },
  });
});

it.each([
  ["the saved age limits", birthDate, "-1200m", "-216m"],
  ["set dates", birthDateWith({ min: "1924-02-29", max: "2000-02-29" }), "1924-02-29", "2000-02-29"],
  ["absent limits", noLimits, undefined, undefined],
] as const)("round-trips %s without changing a byte of the part or the section", (_name, row, min, max) => {
  const original = datePart(JSON.parse(row.content_json));
  expect([original.props!.min, original.props!.max]).toEqual([min, max]);
  const ui = openDate(row);
  const result = ui.collect();
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(JSON.stringify(original));
  expect(ui.changes()).toEqual([]);
  expect(ui.collectSection().content_json).toBe(row.content_json);
  expect(ui.afterModelChange).not.toHaveBeenCalled();
});

it("repopulates the set-date input and preset select from their respective bounds", () => {
  const ui = openDate(birthDateWith({ min: "1924-02-29", max: "year_end" }));
  ui.min.select.value = "today";
  ui.min.input.value = "";
  ui.max.select.value = "+2w";
  ui.populate();
  expect([ui.min.select.value, ui.min.input.hidden, ui.min.input.value]).toEqual(["__custom__", false, "1924-02-29"]);
  expect([ui.max.select.value, ui.max.input.hidden]).toEqual(["year_end", true]);
  expect(ui.changes()).toEqual([]);
});

it("saves In 7 days as +7d on max alone and passes section validation", () => {
  const ui = openDate(birthDate);
  const options = ui.max.select.querySelectorAll("option").map(option => [option.textContent, option.value]);
  expect(options).toEqual(expect.arrayContaining([
    ["No date limit", ""], ["Today", "today"], ["In 7 days", "+7d"], ["In 2 weeks", "+2w"],
    ["In 1 month", "+1m"], ["End of this year", "year_end"], ["Custom date…", "__custom__"],
  ]));
  ui.max.select.value = "+7d";
  ui.max.select.fire("change");
  expect(ui.collect().changed).toBe(true);
  expect(ui.changes()).toEqual([expect.objectContaining({ control: controls.max, path: "props.max" })]);
  const saved = ui.collectSection().content_json;
  expect(saved).toBe(birthDateWith({ max: "+7d" }).content_json);
  expect(validateSectionContent(JSON.parse(saved)).errors).toEqual([]);
});

it("saves a literal from the native min input and removes only min on a clear", () => {
  const ui = openDate(birthDate);
  ui.min.select.value = "__custom__";
  ui.min.select.fire("change");
  expect(ui.min.input.hidden).toBe(false);
  expect(ui.collectSection().content_json).toBe(birthDate.content_json);
  ui.min.input.value = "1932-02-29";
  ui.min.input.fire("input");
  expect(ui.collectSection().content_json).toBe(birthDateWith({ min: "1932-02-29" }).content_json);
  ui.min.select.value = "";
  ui.min.select.fire("change");
  expect(ui.min.input.hidden).toBe(true);
  expect(ui.collect().record.props).not.toHaveProperty("min");
  expect(ui.collectSection().content_json).toBe(birthDateWith({ min: undefined }).content_json);
});
