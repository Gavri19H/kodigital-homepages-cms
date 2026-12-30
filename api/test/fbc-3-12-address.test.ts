import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import {
  flattenComponents, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const boxesId = "part-address/content/address-boxes-drag-to-reorder";
const addressMapsId = "part-address/action/google-maps/check-with-google-maps";
const zipMapsId = "part-zip/action/google-maps/check-with-google-maps";
const address = {
  type: "AddressAutocompleteQuestion", question_id: "q_address", question_key: "shipping_address",
  internal_field: "shipping", required: true, answer_type: "object",
  props: {
    fields: [
      { field: "street", mode: "manual", label: "Street address", required: true },
      { field: "city", mode: "autofill" },
      { field: "state", mode: "autofill", validation: { regex: "^[A-Z]{2}$", message: "Use two letters." } },
      { field: "zip", mode: "manual", validation: "zip5", required: true },
    ],
    maps: { enabled: true, jobs: { validate: true, auction: true, autocomplete: true }, fills: { city: "shipping_city" } },
  },
} satisfies LeadgenComponentNode;
const zip = {
  type: "ZIPInputQuestion", question_id: "q_zip", internal_field: "postal", required: true,
  props: { placeholder: "Postal code", maps: { enabled: true, jobs: { validate: false, auction: true, autocomplete: true } } },
} satisfies LeadgenComponentNode;

beforeAll(() => {
  // L3-32 and L3-33 own the part specs. Use their production bindings when available.
  function binding(control: string, use: "boxes" | "maps"): WidgetBinding {
    return { kind: "widget", widget: "address", config: { use }, covers: [control],
      owns: [use === "boxes" ? "props.fields" : "props.maps"] };
  }
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{
    lane: "3", entries: ["part-address", "part-zip"], pending: [],
    bindings: {
      [boxesId]: binding(boxesId, "boxes"),
      [addressMapsId]: binding(addressMapsId, "maps"),
      [zipMapsId]: binding(zipMapsId, "maps"),
    },
  }, ...specs.SPEC_FILES]);
});
afterAll(() => { vi.restoreAllMocks(); });

function studioCode(start: string, end: string): string {
  const from = SECTION_STUDIO_SCRIPT.indexOf(start);
  const to = SECTION_STUDIO_SCRIPT.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error("Missing Studio code between " + start + " and " + end);
  return SECTION_STUDIO_SCRIPT.slice(from, to);
}

function openStudio(content: LeadgenSectionContent) {
  const view: StudioSectionView = {
    public_id: "lgs_address", section_name: "Address", status: "active", activity: "Insurance", vertical: "Car",
    headline_text: "Where do you live?", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content,
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0, required_missing_total: 0,
  }, "", false, 0, false, [], { sectionPublicId: view.public_id, quoteId: null, live: true });
  const document = miniDocument(html);
  const data = document.createElement("script");
  data.setAttribute("id", "lg-section-data");
  data.textContent = JSON.stringify(view);
  document.root.appendChild(data);

  // The legacy adapter uses a direct-child selector. mini-dom handles descendant selectors.
  const queryAll = document.querySelectorAll;
  document.querySelectorAll = selector => selector.endsWith(" > *")
    ? queryAll(selector.slice(0, -4)).flatMap(parent => parent.children) : queryAll(selector);
  const create = document.createElement;
  document.createElement = tag => {
    const el = create(tag);
    if (tag === "option") Object.defineProperty(el, "selected", {
      set(on: boolean) { if (on) el.setAttribute("selected", ""); else el.removeAttribute("selected"); },
    });
    return el;
  };
  const classicBoxes = document.querySelector("[data-insp-legacy] [data-address-fieldset-block]")!;
  const classicMaps = document.querySelector('[data-insp-legacy] [data-studio-panel="maps"]')!;
  const mapsChildren = classicMaps.children;
  const modelChanged = vi.fn();
  // Like the phone lane, run the served bootstrap, editors, native listeners and section serializer in one Studio scope.
  const editor = runInNewContext([
    "(function () {",
    studioCode("  var dataEl =", "  var ROLE_VALUES ="),
    studioCode("  function cloneJson(", "  function newQuestionId("),
    studioCode("  function typeMeta(", "  // --- §6.1.3 undo/redo"),
    studioCode("  function walkTree(", "  function breadcrumbText("),
    // The Section view reads the shown titles on every selection (P07 M2): the page's own lookup, not a stand-in.
    studioCode("  function findBoundNode(", "  // The FIRST (top-most) unbound node"),
    studioCode("  function internalFieldsOf(", "  function refFieldInfo("),
    studioCode("  function mapsConfigOf(", "  // --- validity-ready node factory"),
    studioCode("  function renderMapsBanner(", "  function renderMapsJobRiskBanner("),
    studioCode("  function ensureObj(", "  function showRenameWarning("),
    studioCode("  function nodeRowId(", "  function countRowMembersInList("), // the save cleans single row marks
    studioCode("  function mapsConfigEnabledOf(", "  // --- §8.5/§8.5b Style tab"),
    studioCode("  var ADDRESS_FIELD_KINDS =", "  function collectChoices("),
    studioCode("  var mapsToggleEl =", "  var mapsJobRiskBtn ="),
    studioCode("  var addressAddEl =", "  var bulkApply ="),
    studioCode("  function collectSection()", "  // §8.2 save-time warning"),
    "var selectedQuestionId = null; renderMapsBanner();",
    "function selectComponent(qid) { selectedQuestionId = qid; inspectorApi.select(selectedNode()); }",
    "return { select: selectComponent, collect: function () { return inspectorApi.collect(selectedNode()); },",
    "  changes: inspectorApi.changes, collectSection: collectSection };",
    "}());",
  ].join("\n"), { document, window: { addEventListener() {} }, afterModelChange: modelChanged, applyCanvasDecoration() {}, deleteSelectedWithUndo() {}, computeIssues() {} }) as {
    select(qid: string): void;
    collect(): { changed: boolean; record: LeadgenComponentNode };
    changes(): { control: string; path: string }[];
    collectSection(): { content_json: string };
  };

  function openSlot(id: string) {
    const slot = document.querySelector('[data-insp-control="' + id + '"] [data-insp-widget-slot="address"]')!;
    const entry = slot.closest("[data-insp-entry]")!;
    const tab = slot.closest("[data-insp-tab]")!.getAttribute("data-insp-tab");
    entry.querySelector('[data-insp-tab-btn="' + tab + '"]')!.click();
    expect(slot.closest("[hidden]") === null).toBe(true);
    return slot;
  }
  return { ...editor, document, classicBoxes, mapsChildren, modelChanged, openSlot };
}

function expectUntouched(ui: ReturnType<typeof openStudio>, node: LeadgenComponentNode, sectionJson: string) {
  const result = ui.collect();
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(JSON.stringify(node));
  expect(ui.collectSection().content_json).toBe(sectionJson);
  expect(ui.changes()).toEqual([]);
  expect(ui.modelChanged).not.toHaveBeenCalled();
}

function expectSaved(ui: ReturnType<typeof openStudio>, expected: LeadgenSectionContent) {
  const saved = ui.collectSection().content_json;
  expect(saved).toBe(JSON.stringify(expected));
  expect(validateSectionContent(JSON.parse(saved)).errors).toEqual([]);
}

function changeCheckbox(root: MiniNode, selector: string, checked: boolean) {
  const input = root.querySelector(selector)!;
  input.checked = checked;
  input.fire("change");
}

function movableRows(ui: ReturnType<typeof openStudio>) {
  const list = ui.openSlot(boxesId).querySelector("[data-address-rows]")!;
  // mini-dom needs the native sibling and insertion operations used by both Studio reorder controls.
  for (const row of list.children) {
    Object.defineProperty(row, "nextElementSibling", { get: () => list.children[list.children.indexOf(row) + 1] ?? null });
  }
  Object.assign(list, { insertBefore(child: MiniNode, before: MiniNode | null) {
    if (!before) return list.appendChild(child);
    child.parentNode!.removeChild(child);
    list.childNodes.splice(list.childNodes.indexOf(before), 0, child);
    child.parentNode = list;
    return child;
  } });
  return list.children;
}

it("registers one address widget for the existing fields and Maps settings", () => {
  expect(inspectorWidgets().filter(widget => widget.id === "address")).toMatchObject([{
    lane: "3", owns: ["props.fields", "props.maps"], source: { kind: "legacy-dom" },
  }]);
});

it("opens the same controls for Address and ZIP and preserves their exact JSON without a touch", () => {
  const content = { components: [address, zip] };
  const ui = openStudio(content);
  ui.select(address.question_id);
  const boxes = ui.openSlot(boxesId);
  expect(ui.classicBoxes.parentNode === boxes).toBe(true);
  expect(ui.classicBoxes.hidden).toBe(false);
  expect(boxes.querySelectorAll("[data-address-field-kind]").map(el => el.value)).toEqual(["street", "city", "state", "zip"]);
  expect(boxes.querySelectorAll("[data-address-field-mode]").map(el => el.value)).toEqual(["manual", "autofill", "autofill", "manual"]);
  expect(boxes.querySelectorAll("[data-address-field-validation]").map(el => el.value)).toEqual(["none", "none", "custom", "zip5"]);
  expect(boxes.querySelectorAll("[data-address-field-required]").map(el => el.checked)).toEqual([true, false, false, true]);
  expect(boxes.querySelector("[data-address-maps-note]")!.textContent).toContain("no Google-Maps key");
  expect(ui.document.querySelector("[data-studio-maps-banner]")!.hidden).toBe(false);
  const maps = ui.openSlot(addressMapsId);
  expect(ui.mapsChildren.every(el => el.parentNode === maps)).toBe(true);
  expect(maps.querySelector('[data-maps-job="auction"]')!.closest("[hidden]")).toBeNull();
  expect(maps.querySelector('[data-maps-fill-slot="city"]')!.value).toBe("shipping_city");
  expect(maps.querySelector("[data-maps-validate-copy]")!.textContent).toContain("street address");
  expectUntouched(ui, address, JSON.stringify(content));

  ui.select(zip.question_id);
  const zipMaps = ui.openSlot(zipMapsId);
  expect(ui.mapsChildren.every(el => el.parentNode === zipMaps)).toBe(true);
  expect(zipMaps.querySelector("[data-maps-validate-copy]")!.textContent).toContain("US ZIP codes");
  expect(zipMaps.querySelectorAll("[data-maps-job]").map(el => el.checked)).toEqual([false, true, true]);
  expect(zipMaps.closest("[data-insp-entry]")!.querySelector("[data-address-rows]")).toBeNull();
  expectUntouched(ui, zip, JSON.stringify(content));
});

it.each([{ node: address, control: addressMapsId }, { node: zip, control: zipMapsId }])(
  "switches off only the stored auction job for $node.type", ({ node, control }) => {
    const ui = openStudio({ components: [node] });
    ui.select(node.question_id);
    const maps = ui.openSlot(control);
    changeCheckbox(maps, '[data-maps-job="auction"]', false);
    const expected = structuredClone(node);
    expected.props.maps.jobs.auction = false;
    expect(ui.changes()).toMatchObject([{ control, path: "props.maps" }]);
    expect(maps.querySelector("[data-maps-degradation-note]")!.hidden).toBe(true);
    expectSaved(ui, { components: [expected] });
    expect(ui.modelChanged).toHaveBeenCalledTimes(1);
  },
);

it("keeps a reverted Maps edit out of a boxes-only save when the operator moves the first box down", () => {
  const ui = openStudio({ components: [address] });
  ui.select(address.question_id);
  const maps = ui.openSlot(addressMapsId);
  changeCheckbox(maps, '[data-maps-job="auction"]', false);
  expect(ui.collect().changed).toBe(true);
  changeCheckbox(maps, '[data-maps-job="auction"]', true);
  expect(ui.changes()).toEqual([]);
  // A checkbox value with no change event must not be picked up by the boxes collector.
  maps.querySelector('[data-maps-job="validate"]')!.checked = false;
  const [first] = movableRows(ui);
  first!.querySelectorAll("button[aria-label]").find(button => button.getAttribute("aria-label") === "Move field down")!.click();
  const expected = structuredClone(address);
  const fields = expected.props.fields;
  [fields[0], fields[1]] = [fields[1]!, fields[0]!];
  expect(ui.changes()).toMatchObject([{ control: boxesId, path: "props.fields" }]);
  expectSaved(ui, { components: [expected] });
});

it("keeps a ZIP Maps edit on the ZIP when dragging two Address boxes into a new order", () => {
  const ui = openStudio({ components: [zip, address] });
  ui.select(zip.question_id);
  changeCheckbox(ui.openSlot(zipMapsId), '[data-maps-job="auction"]', false);
  ui.select(address.question_id);
  expect(ui.collect().record).toEqual(address);
  const [street, city] = movableRows(ui);
  city!.querySelector("[data-address-drag-handle]")!.fire("mousedown");
  expect(city!.getAttribute("draggable")).toBe("true");
  city!.fire("dragstart");
  const aboveStreet = { target: street!, clientY: 0 };
  street!.fire("dragover", aboveStreet);
  street!.fire("drop");
  city!.fire("dragend");
  const reordered = structuredClone(address);
  const fields = reordered.props.fields;
  [fields[0], fields[1]] = [fields[1]!, fields[0]!];
  const editedZip = structuredClone(zip);
  editedZip.props.maps.jobs.auction = false;
  const collected = ui.collect();
  expect(collected.record).toEqual(reordered);
  expectSaved(ui, { components: [editedZip, reordered] });
  expect(collected.changed, "the inspector must recognize the Address reorder when deciding whether to save").toBe(true);
});

it("reports no change when an Address box drag ends in its original position", () => {
  const content = { components: [address] };
  const ui = openStudio(content);
  ui.select(address.question_id);
  const row = ui.openSlot(boxesId).querySelector("[data-address-row]")!;
  row.querySelector("[data-address-drag-handle]")!.fire("mousedown");
  row.fire("dragstart");
  row.fire("dragend");

  expect(ui.modelChanged).not.toHaveBeenCalled(); // contract red line 8, L1-42
  expect(ui.collect().changed).toBe(false);
  expect(ui.changes()).toEqual([]);
  expectSaved(ui, content);
});

it("uses the moved sibling picker and Maps switch with Studio's existing collision and clear rules", () => {
  const subset = structuredClone(address);
  subset.props.fields = subset.props.fields.slice(0, 2);
  const ui = openStudio({ components: [subset, zip] });
  ui.select(subset.question_id);
  const maps = ui.openSlot(addressMapsId);
  const city = maps.querySelector('[data-maps-fill-slot="city"]')!;
  const postal = maps.querySelector('[data-maps-fill-slot="zip"]')!;
  expect(city.querySelector('option[value="postal"]')!.disabled).toBe(true);
  expect(postal.querySelector('option[value="postal"]')!.disabled).toBe(false);
  postal.value = "postal";
  postal.fire("change");
  const expected = structuredClone(subset);
  Object.assign(expected.props.maps.fills, { zip: "postal" });
  expectSaved(ui, { components: [expected, zip] });
  postal.value = "";
  postal.fire("change");
  expectSaved(ui, { components: [subset, zip] });
  changeCheckbox(maps, "[data-maps-enabled-toggle]", false);
  expectSaved(ui, { components: [{ ...subset, props: { fields: subset.props.fields } }, zip] });
  expect(maps.querySelector("[data-maps-jobs-block]")!.hidden).toBe(true);
});

it("keeps absent fields and legacy flat Maps settings until the plain address preset is chosen", () => {
  const legacy = { ...address, props: { maps: { enable_autocomplete: true, autofill_city: "town" } } };
  const content = { components: [legacy] };
  const ui = openStudio(content);
  ui.select(legacy.question_id);
  expectUntouched(ui, legacy, JSON.stringify(content));
  const boxes = ui.openSlot(boxesId);
  expect(boxes.querySelectorAll("[data-address-row]")).toHaveLength(4);
  boxes.querySelector("[data-address-preset-plain]")!.click();
  expectSaved(ui, { components: [{ ...legacy, props: { ...legacy.props, fields: [
    { field: "full_address", mode: "manual", label: "Address" },
  ] } }] });
  expect(ui.changes()).toMatchObject([{ control: boxesId, path: "props.fields" }]);
});

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
it.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("round-trips every copied Address and ZIP in its original section", () => {
  const rows: { content_json: string }[] = JSON.parse(readFileSync(copy, "utf8"));
  const kinds = new Set<string>();
  for (const row of rows) {
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    const parts = flattenComponents(content.components).filter(node =>
      node.type === "AddressAutocompleteQuestion" || node.type === "ZIPInputQuestion");
    if (!parts.length) continue;
    const ui = openStudio(content);
    for (const node of parts) {
      kinds.add(node.type);
      ui.select(node.question_id);
      const maps = ui.openSlot(node.type === "ZIPInputQuestion" ? zipMapsId : addressMapsId);
      expect(maps.querySelector("[data-maps-enabled-toggle]")).toBeTruthy();
      expectUntouched(ui, node, row.content_json);
    }
  }
  expect(kinds).toEqual(new Set(["AddressAutocompleteQuestion", "ZIPInputQuestion"]));
});
