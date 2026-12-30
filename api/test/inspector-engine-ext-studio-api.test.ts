import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, page } from "./helpers/x06-a2-sqlite";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
type Row = Omit<StudioSectionView, "content" | "address_validation_enabled"> & {
  id: number; content_json: string; address_validation_enabled: number; design_overrides_json: string | null;
};
const slider = "q_mrugobc6_4oyj"; // section 11, components[3]
const email = "q_msygrr88_5u7q"; // section 43, components[2].children[1]
const date = "q_mwc2i4xi_6ey1"; // section 53, components[4]
const emailLabel = "part-email/content/question-label";
const emailHelp = "part-email/content/help-line-under-the-box";
const dateLabel = "part-date/content/question-label";
const latestDate = "part-date/content/latest-date";

afterEach(() => { vi.restoreAllMocks(); __resetDynamicRegistryForTests(); });

it("serves the complete flag-off Studio byte for byte", async () => {
  const db = createDb();
  try {
    const golden = readFileSync(new URL("./fixtures/dyn-f-studio-golden.html", import.meta.url));
    expect(Buffer.from(await page(db, "/admin/leadgen/sections/new?inspector=1")).equals(golden)).toBe(true);
  } finally { db.close(); }
});

function between(source: string, start: string, end: string) {
  const from = source.indexOf(start), to = source.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Missing Studio script between ${start} and ${end}`);
  return source.slice(from, to);
}

function island(id: number, qid: string, tab?: string) {
  const rows: Row[] = JSON.parse(readFileSync(copy, "utf8"));
  const row = rows.find(item => item.id === id)!;
  const content = JSON.parse(row.content_json) as StudioSectionView["content"];
  const view = { ...row, content, address_validation_enabled: !!row.address_validation_enabled };
  const blob = {
    public_id: row.public_id, content, answer_maps: [], selected_offers: [], continue_mode: row.continue_mode,
    address_validation_enabled: view.address_validation_enabled, offer_values: [],
    design_overrides: row.design_overrides_json && JSON.parse(row.design_overrides_json),
  };
  registerDynamicLanes([]);
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{
    NumberRangeQuestion: "part-slider", EmailInputQuestion: "part-email", DateQuestion: "part-date",
  }]);
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries: ["part-email", "part-date"], pending: [], bindings: {
    [emailLabel]: { kind: "scalar", owner: "part", key: "existing:props.label", path: "props.label", absentOption: "" },
    [emailHelp]: { kind: "widget", widget: "test-helper", covers: [emailHelp], owns: ["props.helper"] },
    [dateLabel]: { kind: "scalar", owner: "part", key: "existing:props.label", path: "props.label" },
    [latestDate]: { kind: "widget", widget: "test-date-bound", covers: [latestDate], owns: ["props.max"] },
  } }]);
  const html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0,
    required_missing_total: 0, required_mapped_total: 0 }, "", false, 0, false, [],
  { live: true, sectionPublicId: row.public_id, quoteId: null });
  const document = miniDocument(html + '<p id="lg-section-error" role="alert" hidden></p>'
    + '<script type="application/json" id="lg-section-data">' + JSON.stringify(blob).replace(/</g, "\\u003c") + "</script>");

  // mini-dom only bubbles. Install capture listeners first on a native target so
  // stopImmediatePropagation also prevents the real adapter and Studio Save listeners.
  const save = document.getElementById("lg-section-save")!, clicks = new EventTarget();
  const bubble: (() => void)[] = [];
  save.addEventListener = (type, listener, capture = false) => {
    const register = () => clicks.addEventListener(type, listener as unknown as EventListener);
    if (capture) register(); else bubble.push(register);
  };
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ problems: [{ message: "Review" }] }));
  const painters = ["applyCanvasDecoration", "renderBreadcrumb", "populateInspector", "renderInspectorMapping",
    "renderScopeHeader", "updateCanvasToolbar", "clearRefusal", "renderIssues", "renderMapsBanner",
    "renderMapsJobRiskBanner", "renderBoundChips", "updatePaletteBindItems", "renderBindBanner", "renderOverrideDecorations",
    "scheduleCanvasRender", "renderSaveProblems", "renderZeroOffersWarning", "loadOffers"];
  const script = SECTION_STUDIO_SCRIPT;
  // As in inspector-engine-studio-hook, run the shipped island's model and event
  // handlers. Here selection, history, the V2 engine, binder and adapter all run.
  const ui = runInNewContext([
    "(function () {",
    between(script, "  var dataEl =", "  function segStyle("),
    between(script, "  function stripInputFor(", "  function bindSectionText("),
    between(script, "  function cloneJson(", "  // --- FIX 4b:"),
    between(script, "  var ACCEPT_FORMAT_TYPE =", "  // --- §6.2 inline text editing"),
    between(script, "  function walkTree(", "  function internalFieldsOf("),
    between(script, "  function moveWithin(", "  // dynfunnel T8 (e):"),
    between(script, "  function regenerateIds(", "  function wrapSelection("),
    between(script, "  function findBoundNode(", "  // The FIRST (top-most) unbound node"),
    between(script, "  function nodeRowId(", "  // A row-id worn by exactly ONE"),
    between(script, "  function afterModelChange(", "  // --- R4a E3-NEW-7"),
    between(script, "  function reopenQuery(", "  // §6.2/§6.4 per-choice selection:"),
    between(script, "  var toolbarEl =", "  // §6.1.4 canvas viewport toggle:"),
    between(script, "  function collectSection()", "  // §8.2 save-time warning"),
    between(script, "  var SAVE_FIELD_CONTROL_IDS =", "  var archiveBtn ="),
    between(script, "  selectComponent(reopenedSelectionId() || findDefaultSelectionId());", "  populateSectionOverrides();"),
    "  historyReset();",
    "  return { state: state, api: inspectorApi, studio: inspectorApi.studio, reopenQuery: reopenQuery };",
    "}());",
  ].join("\n"), {
    document, URLSearchParams, window: { addEventListener() {}, location: { search: "?inspector=2&q=" + qid + (tab ? "&tab=" + tab : "") } },
    fetch, deleteSelectedWithUndo: vi.fn(), computeIssues: vi.fn(), showRefusal: vi.fn(), setInspectorTab: vi.fn(),
    confirmSaveMigrationLoss: () => true, ...Object.fromEntries(painters.map(name => [name, vi.fn()])),
  });
  bubble.forEach(register => register());
  const selected = ui.studio.selected();
  expect(ui.api.collect(selected)).toEqual({ record: selected, changed: false });
  expect(ui.api.changes()).toEqual([]);
  expect(JSON.stringify(ui.state.content)).toBe(row.content_json);
  return { ...ui, document, row, fetch, save: () => clicks.dispatchEvent(new Event("click", { cancelable: true })) };
}

describe.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("V2 Studio API on the live section copy", () => {
  it("reads the complete draft without changing a byte of the stored content or Studio state", () => {
    const ui = island(11, slider), before = JSON.stringify(ui.state);
    const draft = ui.studio.draftSection();
    expect(JSON.stringify(draft.content)).toBe(ui.row.content_json);
    expect(draft).toEqual({
      content: ui.state.content, answer_maps: [], selected_offers: [], continue_mode: ui.row.continue_mode,
      address_validation_enabled: false, design_overrides: null, section_name: ui.row.section_name,
      activity: ui.row.activity, vertical: ui.row.vertical, headline_text: ui.row.headline_text,
      subheadline_text: ui.row.subheadline_text,
    });
    draft.content.components[3].props.min = 0;
    draft.answer_maps.push({ question_id: slider });
    draft.selected_offers.push(1);
    expect(JSON.stringify(ui.state)).toBe(before);
    expect(ui.api.changes()).toEqual([]);
    expect(ui.fetch).not.toHaveBeenCalled();
  });

  it("projects only the pending nested edit and keeps the loaded parent, legacy spelling and section columns", () => {
    const ui = island(43, email);
    Object.assign(ui.state, { dyn: { popup: { enabled: true } }, display_mode: "popup",
      continue_timing: { seconds: 2 }, design_overrides: { size: "large" } });
    ui.state.content.components[3].props.helper_text = "Old spelling";
    const node = ui.studio.selected(), before = JSON.stringify(ui.state);
    const input = ui.document.querySelector(`[data-insp-control="${emailLabel}"] [data-insp-input]`)!;
    const untouchedWidget = vi.fn();
    ui.api.widget("test-helper", { collect: untouchedWidget });
    input.value = "";
    input.fire("input");
    ui.document.getElementById("lg-section-headline")!.value = "Draft headline";
    const draft = ui.studio.draftSection(), expected = JSON.parse(before);
    delete expected.content.components[2].children[1].props.label;
    expect(draft.content).toEqual(expected.content);
    expect(draft.content.components[2].children[1].props).toEqual({});
    expect(draft).toMatchObject({ dyn: ui.state.dyn, display_mode: "popup", continue_timing: { seconds: 2 },
      design_overrides: ui.state.design_overrides, headline_text: "Draft headline", subheadline_text: null });
    draft.dyn.popup.enabled = false;
    draft.continue_timing.seconds = 4;
    draft.design_overrides.size = "small";
    draft.content.components[2].children[1].props.label = "Caller edit";
    expect(ui.studio.selected()).toBe(node);
    expect(JSON.stringify(ui.state)).toBe(before);
    expect(ui.api.changes().map((c: { path: string }) => c.path)).toEqual(["props.label"]);
    expect(ui.studio.draftSection().content).toEqual(expected.content);
    expect(untouchedWidget).not.toHaveBeenCalled();
  });

  it("duplicates the range question with a new id and field and selects the copy", () => {
    const ui = island(11, slider), original = ui.studio.selected();
    const clone = ui.studio.duplicate(slider);
    expect(ui.studio.selected()).toBe(clone);
    expect(original.internal_field).toBe("field_mrugobc6_4oyj");
    expect(clone.question_id).toBeTruthy();
    expect(clone.question_id).not.toBe(slider);
    const copiedField = /^field_mrugobc6_4oyj_c(?=[a-z]*[0-9])[0-9a-z]{6}(?:_[1-9][0-9]*)?$/;
    expect(clone.internal_field).toMatch(copiedField);
    expect(ui.state.content.components[4]).toBe(clone);
    expect(clone.props).toEqual(original.props);
    const second = ui.studio.duplicate(slider).internal_field;
    expect(second).toMatch(copiedField);
    expect(second).not.toBe(clone.internal_field);
    const before = JSON.stringify(ui.state);
    expect(ui.studio.duplicate("missing")).toBeNull();
    expect(JSON.stringify(ui.state)).toBe(before);
  });

  it("undoes and redoes a real toolbar move in the Studio history", () => {
    const ui = island(11, slider), original = ui.row.content_json;
    ui.document.querySelector('[data-studio-act="move-up"]')!.click();
    const moved = JSON.stringify(ui.state.content);
    expect(ui.state.content.components[2].question_id).toBe(slider);
    expect(ui.studio.undo()).toBe(true);
    expect(JSON.stringify(ui.state.content)).toBe(original);
    expect(ui.studio.redo()).toBe(true);
    expect(JSON.stringify(ui.state.content)).toBe(moved);
    expect(ui.studio.selected().internal_field).toBe("field_mrugobc6_4oyj");
  });

  it("cancels before the adapter collects or sends and allows a later Save", async () => {
    const ui = island(43, email);
    const collect = vi.fn((part: LeadgenComponentNode) => { part.props!.helper = "Pending"; });
    ui.api.widget("test-helper", { collect });
    ui.document.querySelector('[data-insp-widget-slot="test-helper"]')!.fire("change");
    await Promise.resolve();
    collect.mockClear();
    const before = JSON.stringify(ui.state), message = "Choose a destination first.";
    let refuse = true;
    ui.studio.on("before-save", (detail: { cancel(message: string): void }) => { if (refuse) detail.cancel(message); });
    ui.save();
    expect(ui.fetch).not.toHaveBeenCalled();
    expect(collect).not.toHaveBeenCalled();
    expect(JSON.stringify(ui.state)).toBe(before);
    const error = ui.document.getElementById("lg-section-error")!;
    expect([error.hidden, error.textContent]).toEqual([false, message]);
    refuse = false;
    ui.save();
    expect(ui.fetch).toHaveBeenCalledTimes(1);
    expect(collect).toHaveBeenCalledTimes(1);
    const request = ui.fetch.mock.calls[0]![1]!;
    expect(request.method).toBe("PATCH");
    const content = JSON.parse(JSON.parse(String(request.body)).content_json);
    expect(content.components[2].children[1].props).toEqual({ label: "E-mail", helper: "Pending" });
  });

  it("opens the linked part and tab, and uses the visible panel for subsequent tab links", () => {
    const ui = island(43, email, "style"), before = JSON.stringify(ui.state);
    const panel = ui.document.querySelector('[data-insp-entry="part-email"]')!;
    const activeTab = () => panel.querySelector('[data-insp-tab-btn][aria-selected="true"]')!.getAttribute("data-insp-tab-btn");
    expect(ui.studio.selected().question_id).toBe(email);
    expect([panel.hidden, activeTab(), panel.querySelector('[data-insp-tab="Style"]')!.hidden]).toEqual([false, "Style", false]);
    for (const name of ["Content", "animation", "SHOW WHEN"]) {
      ui.studio.openTab(name);
      expect(activeTab()!.toLowerCase()).toBe(name.toLowerCase());
    }
    // Links and findings still say "action": its settings are the closed group "After" in Content.
    const after = panel.querySelector('[data-insp-group="part-email/content/after"]')!;
    expect(after.open).toBeFalsy();
    const find = panel.querySelector.bind(panel); // the mini DOM knows no "$="
    panel.querySelector = (query: string) => find(query.replace('[data-insp-group$="/content/after"]', '[data-insp-group="part-email/content/after"]'));
    ui.studio.openTab("ACTION");
    expect([activeTab(), after.open]).toEqual(["Content", true]);
    ui.studio.openTab('style"]');
    expect(activeTab()).toBe("Content");
    expect(new URLSearchParams(ui.reopenQuery()).get("tab")).toBe("content");
    expect(JSON.stringify(ui.state)).toBe(before);
    expect(ui.api.changes()).toEqual([]);
  });

  it("swaps through the Accept rule once, keeps shared fields and reopens the new panel", () => {
    const ui = island(53, date), node = ui.studio.selected();
    const before = JSON.stringify(ui.state), selected = vi.fn(), changed = vi.fn();
    ui.studio.on("select", selected);
    ui.studio.on("change", changed);
    expect(ui.studio.swapType(node, { type: "EmailInputQuestion", format: "text" })).toBe(false);
    expect(ui.studio.swapType(node, { type: "EmailInputQuestion" })).toBe(false);
    expect(ui.studio.swapType(ui.state.content.components[0], { type: "EmailInputQuestion", format: "email" })).toBe(false);
    expect(JSON.stringify(ui.state)).toBe(before);
    expect(selected).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
    expect(ui.studio.swapType(node, { type: "EmailInputQuestion", format: "email" })).toBe(true);
    expect(node).toEqual({ ...JSON.parse(ui.row.content_json).components[4], type: "EmailInputQuestion",
      props: { label: "Date of birth", format: "email" } });
    expect(ui.document.querySelector('[data-insp-entry="part-email"]')!.hidden).toBe(false);
    expect(ui.document.querySelector('[data-insp-entry="part-date"]')!.hidden).toBe(true);
    expect(selected).toHaveBeenCalledExactlyOnceWith({ qid: date });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("keeps a pending shared label through a swap and clears the outgoing date limit", async () => {
    const ui = island(53, date);
    const label = ui.document.querySelector(`[data-insp-control="${dateLabel}"] [data-insp-input]`)!;
    label.value = "Contact details";
    label.fire("input");
    ui.api.widget("test-date-bound", { collect: (part: LeadgenComponentNode) => { part.props!.max = "today"; } });
    ui.document.querySelector('[data-insp-widget-slot="test-date-bound"]')!.fire("change");
    await Promise.resolve();
    expect(ui.studio.swapType(ui.studio.selected(), { type: "EmailInputQuestion", format: "email" })).toBe(true);
    expect(ui.studio.selected().props).toEqual({ label: "Contact details", format: "email" });
    ui.studio.undo();
    expect(ui.studio.selected().props).toEqual({ label: "Contact details", max: "today", min: "-1200m" });
    ui.studio.redo();
    expect(ui.studio.selected().props).toEqual({ label: "Contact details", format: "email" });
  });
});
