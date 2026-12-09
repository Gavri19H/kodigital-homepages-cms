// WC-4 (walk-critical): every walk and walk-fit screen headline is the section's headline_text, drawn by a bound
// QuestionHeadline/Subheadline node. Drive the real flag-on Studio island on the saved Walk 13 screen
// (prod-snapshot-3, quote 16) with the real spec files and check the real PATCH body.
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-content";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSection } from "../src/leadgen/sections";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

const headline = "part-headline/content/headline";
const subheadline = "part-subheadline/content/subheadline";
const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
type Row = Omit<StudioSectionView, "content" | "address_validation_enabled"> & {
  id: number; public_id: string; content_json: string; address_validation_enabled: number; design_overrides_json: string | null;
};
// The saved Walk 13 row (id 71) as exported; used where the snapshot is not on disk.
const walk13: Row = {
  id: 71, public_id: "lgs_01M99DK0D4WYCZG2FNCPZHWEQ2", section_name: "Walk 13 height", activity: "Walk challenge", vertical: "Walking",
  headline_text: "What's your height?", subheadline_text: "We'll use this to determine your ideal weight loss pace.",
  continue_mode: "button", design_overrides_json: null, address_validation_enabled: 0,
  content_json: JSON.stringify({ components: [
    { type: "QuestionHeadline", question_id: "q_bound_headline", bind: "section_headline" },
    { type: "Subheadline", question_id: "q_bound_subheadline", bind: "section_subheadline" },
    { type: "NumberInputQuestion", question_id: "q_mxdwn3xs_iijc", internal_field: "heightCm", props: { label: "Height", min: 100, max: 250 } },
    { type: "ContinueButton", question_id: "q_mxdwn572_dfdd", props: { label: "Continue" } },
  ] }),
} as Row;
const row: Row = existsSync(snapshot)
  ? (JSON.parse(readFileSync(snapshot, "utf8")) as Row[]).find(item => item.id === 71)!
  : walk13;

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
const realClient = engine.inspectorClientScript;
afterEach(() => { vi.restoreAllMocks(); __resetDynamicRegistryForTests(); });
// The real section save validator, with every visitor lane registered as on the server.
function saveErrors(body: Record<string, unknown>) {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  return validateSection(body).errors;
}

function between(script: string, start: string, end: string) {
  const from = script.indexOf(start), to = script.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Missing Studio script between ${start} and ${end}`);
  return script.slice(from, to);
}

// The inspector-engine-ext-studio-save.test.ts harness, on the real specs and the walk row.
function studio(select: string) {
  const content: StudioSectionView["content"] = JSON.parse(row.content_json);
  const view = { ...row, content, address_validation_enabled: !!row.address_validation_enabled };
  const blob = { public_id: row.public_id, content, answer_maps: [], selected_offers: [], continue_mode: row.continue_mode,
    address_validation_enabled: view.address_validation_enabled, offer_values: [], design_overrides: null };
  registerDynamicLanes([]);
  vi.spyOn(engine, "inspectorClientScript").mockImplementation(() => realClient() + "\n  observe(window.__LG_INSPECTOR__);");
  const html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0,
    required_missing_total: 0, required_mapped_total: 0 }, "", false, 0, false, [],
  { live: true, sectionPublicId: row.public_id, quoteId: 16 });
  const document = miniDocument(html + '<p id="lg-section-error" hidden></p><script id="lg-section-data" type="application/json">'
    + JSON.stringify(blob).replace(/</g, "\\u003c") + "</script>");
  const sectionUrl = "/api/admin/leadgen/sections/" + row.public_id;
  let loadSection!: (columns: object) => void;
  const sectionLoad = new Promise<Response>(resolve => { loadSection = columns => resolve(Response.json(columns)); });
  const patch = vi.fn<() => Promise<Response>>().mockImplementation(async () => Response.json({ public_id: row.public_id }));
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    if (url === sectionUrl) return init?.method === "PATCH" ? patch() : sectionLoad;
    throw new Error("Unexpected request " + url);
  });
  const location = { search: "?inspector=2", href: "", reload: vi.fn() };
  const providers = new Map<string, { read(): Record<string, unknown> | null; write: ReturnType<typeof vi.fn> }>();
  const painters = ["applyCanvasDecoration", "renderBreadcrumb", "populateInspector", "renderInspectorMapping", "renderScopeHeader",
    "updateCanvasToolbar", "deleteSelectedWithUndo", "computeIssues", "afterModelChange", "renderSaveProblems",
    "renderZeroOffersWarning", "historyReset", "loadOffers", "routeSaveFieldErrors", "showRefusal", "scheduleCanvasRender"];
  const script = SECTION_STUDIO_SCRIPT;
  const ui = runInNewContext([
    "(function () {",
    between(script, "  var dataEl =", "  function segStyle("),
    between(script, "  function cloneJson(", "  // --- FIX 4b:"),
    between(script, "  function bindForType(", "  function internalFieldsOf("),
    between(script, "  function slugify(", "  function moveNodeTo("),
    between(script, "  function removeNode(", "  function wrapSelection("),
    between(script, "  function nodeRowId(", "  // A row-id worn by exactly ONE"),
    between(script, "  function reopenQuery(", "  // Set at boot when the link"),
    between(script, "  function selectComponent(", "  // §6.2/§6.4 per-choice selection:"),
    between(script, "  function showMoveNote(", "  function doMoveToFrame("),
    between(script, "  function addFromLibrary(", "  // --- canvas events:"),
    between(script, "  var LOSSY_LOGOSTRIP_SAVE_CONFIRM =", "  // §8.2 save-time warning"),
    between(script, "  var SAVE_FIELD_CONTROL_IDS =", "  function markSaveFieldControl("),
    between(script, "  var saveBtn =", "  var archiveBtn ="),
    "  selectComponent('" + select + "');",
    "  return { api: window.__LG_INSPECTOR__ }; }());",
  ].join("\n"), { document, window: { location, confirm: () => true }, URLSearchParams, fetch,
    ...Object.fromEntries(painters.map(name => [name, vi.fn()])),
    observe(api: { records(name: string, provider: { read(): Record<string, unknown> | null; write(): void }): void }) {
      const register = api.records;
      api.records = (name, provider) => {
        providers.set(name, { ...provider, write: vi.spyOn(provider, "write") });
        register(name, provider);
      };
    },
  });
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const input = (id: string) => field(id).querySelector("[data-insp-input]")!;
  const writes = () => fetch.mock.calls.filter(([, init]) => init?.method === "PATCH");
  const save = document.getElementById("lg-section-save")!;
  const strip = (id: string) => document.getElementById(id)!;
  return { api: ui.api, document, field, input, writes, save, location, providers, strip, loaded: () => loadSection({}) };
}

const base = () => ({
  section_name: row.section_name, activity: row.activity, vertical: row.vertical, headline_text: row.headline_text,
  subheadline_text: row.subheadline_text || null, continue_mode: row.continue_mode, address_validation_enabled: false,
  content_json: row.content_json, answer_maps: [], selected_offers: [], design_overrides: null,
});

it("binds both section text controls on the section record and keeps no pending reason for them", () => {
  for (const id of [headline, subheadline]) {
    expect(spec.pending).not.toContain(id);
    expect(spec.pendingReasons?.[id]).toBeUndefined();
    expect(PENDING_CONTROLS[id]).toBeUndefined();
    expect(spec.bindings[id]).toMatchObject({ kind: "scalar", owner: "section" });
  }
  expect(saveErrors(base())).toEqual({});
});

it("shows Walk 13's headline from the strip, and open + save without an edit sends the saved text unchanged", async () => {
  const ui = studio("q_bound_headline");
  ui.loaded();
  await vi.waitFor(() => expect(ui.input(headline).value).toBe(row.headline_text));
  expect(ui.input(headline).disabled).toBe(false);
  expect(ui.api.collectOwners()).toEqual([]);
  ui.save.click();
  await vi.waitFor(() => expect(ui.location.href).toContain("/edit"));
  expect(ui.writes()).toHaveLength(1);
  expect(ui.writes()[0]![1]!.body).toBe(JSON.stringify(base()));
  expect(ui.providers.get("section")!.write).not.toHaveBeenCalled();
});

it("edits Walk 13's headline through the Headline control: the PATCH changes only headline_text", async () => {
  const ui = studio("q_bound_headline");
  ui.loaded();
  await vi.waitFor(() => expect(ui.input(headline).value).toBe(row.headline_text));
  const text = "How tall are you, {First name}?";
  ui.input(headline).value = text;
  ui.input(headline).fire("input");
  expect(ui.api.collectOwners()).toMatchObject([{ owner: "section", paths: ["headline_text"] }]);
  ui.save.click();
  await vi.waitFor(() => expect(ui.location.href).toContain("/edit"));
  expect(ui.writes()).toHaveLength(1);
  const body = JSON.parse(String(ui.writes()[0]![1]!.body));
  expect(body).toEqual({ ...base(), headline_text: text });
  expect(ui.strip("lg-section-headline").value).toBe(text);
  expect(saveErrors(body)).toEqual({});
});

it("clears Walk 13's subheadline through the Subheadline control: the PATCH saves it as null", async () => {
  const ui = studio("q_bound_subheadline");
  ui.loaded();
  await vi.waitFor(() => expect(ui.input(subheadline).value).toBe(row.subheadline_text));
  ui.input(subheadline).value = "";
  ui.input(subheadline).fire("input");
  expect(ui.api.collectOwners()).toMatchObject([{ owner: "section", paths: ["subheadline_text"] }]);
  ui.save.click();
  await vi.waitFor(() => expect(ui.location.href).toContain("/edit"));
  const body = JSON.parse(String(ui.writes()[0]![1]!.body));
  expect(body).toEqual({ ...base(), subheadline_text: null });
  expect(saveErrors(body)).toEqual({});
});
