// R6 M01 — Content › Advanced › Saved looks ("Apply a saved look" / "Save this look", catalogue 0-shared.js:43) on
// all 42 part entries of the slice. The looks are today's named style presets (KV lg-component-presets, the real
// GET/POST /component-presets handlers). Drives the real flag-on Studio island on saved Walk screens (prod-snapshot-3:
// Walk 35 referral_rewards id 105 and Walk 37 results id 111, funnel 41 / quote 16) with the real spec files, the real
// preset handlers behind fetch, and the real section save validator on the PATCH body.
import { saveInStudio, studioPatchReply } from "./helpers/studio-patch-reply";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { Hono } from "hono";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import {
  createComponentPresetHandler, listComponentPresetsHandler, PRESET_LAYOUT_PROP_KEYS,
} from "../src/admin/leadgen/sections-handlers";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import * as pendingM01 from "../src/admin/leadgen/inspector/spec/pending/M01";
import { ENTRIES, LOOK_OVERRIDE_KEYS, LOOK_PATHS, LOOK_PROP_KEYS } from "../src/admin/leadgen/inspector/spec/std/M01";
import { IDS } from "../src/admin/leadgen/inspector/widgets/r6/m01-ids";
import { WIDGET_IDS } from "../src/admin/leadgen/inspector/widgets";
import { inspectorWidgets, registerInspectorWidget } from "../src/admin/leadgen/inspector/adapter";
import { renderSectionStudio, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { validateSection } from "../src/leadgen/sections";
import { CURATED_DESIGN_OVERRIDE_KEYS } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { KEYS_R6_M01 } from "../src/public/leadgen/dynamic/keys/r6-m01";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

const ids = ENTRIES.map(entry => `${entry}/content/advanced/saved-looks`);
const PRESETS = "/api/admin/leadgen/component-presets";
const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
type Row = Omit<StudioSectionView, "content" | "address_validation_enabled"> & {
  id: number; public_id: string; content_json: string; address_validation_enabled: number; design_overrides_json: string | null;
};
// Where the snapshot is not on disk (CI): the same rows cut down to the parts these tests select, nodes verbatim.
const fallback: Record<number, Row> = {
  105: {
    id: 105, public_id: "lgs_01M99FNNQVS9XX0C19HGV1NCDZ", section_name: "Walk 35 referral_rewards", activity: "Walk challenge",
    vertical: "Walking", headline_text: "Start with 2×$15 Amazon gift cards", subheadline_text: null, continue_mode: "button",
    design_overrides_json: null, address_validation_enabled: 0,
    content_json: JSON.stringify({ components: [
      { type: "ContinueButton", question_id: "q_mxdxxwgo_15bn", props: { label: "Claim my rewards", dyn: { stick: { to: "bottom" } } } },
      { type: "GridContainer", question_id: "q_mxeg1t7h_bils", props: { columnsDesktop: 4, columnsTablet: 4, columnsMobile: 2, gap: "s" },
        children: [{ type: "Rating", question_id: "q_mxefvkqu_drrx", props: { stars: 5, colour: "success", show: "avatar", avatar: { letter: "S" } } }] },
    ] }),
  } as Row,
  111: {
    id: 111, public_id: "lgs_01M99GJM85RSJC6EFV4NJC6RTW", section_name: "Walk 37 results", activity: "Walk challenge",
    vertical: "Walking", headline_text: "results", subheadline_text: null, continue_mode: "button",
    design_overrides_json: null, address_validation_enabled: 0,
    content_json: JSON.stringify({ components: [
      { type: "Stack", question_id: "q_mxegaopk_coy5", children: [{ type: "TextBlock", question_id: "q_mxegamya_ky02",
        props: { role: "helper", text: "Your pattern: Full cortisol loop — all stages active" }, design_overrides: { featureColor: "error" } }] },
      { type: "Stack", question_id: "q_mxegatho_hth1", children: [{ type: "TextBlock", question_id: "q_mxegarkc_2ihe",
        props: { role: "helper", text: "Your pattern: Partial cortisol loop — key stages active" }, design_overrides: { featureColor: "#D48A4A" } }] },
      { type: "Visual", question_id: "q_mxdyqrbz_bch4", props: { kind: "cycle", fill: { mode: "value", seconds: 1, show: "none" },
        cycle: { nodes: [{ lit: { never: true }, label: "Stress" }, { lit: { always: true }, label: "↑ Cortisol" },
          { lit: { always: true }, label: "Poor Sleep" },
          { lit: { var: "answer:q_q_mxdxjicx_k7om", op: "has_any", value: ["night_cravings"] }, label: "Cravings" },
          { lit: { var: "answer:q_q_mxdwq1c5_6cvd", op: "in", value: ["gain_fast_lose_slow"] }, label: "Weight Gain" }], reveal: "all" },
        title: "Your cortisol pattern" } },
      { type: "GridContainer", question_id: "q_mxdynriq_dpaz", props: { dyn: { limit: { max: 6, min: 4 } }, columnsMobile: 2 },
        children: [{ type: "CardPanel", question_id: "q_mxdyofw0_388s", children: [
          { type: "TextBlock", question_id: "q_mxdyogog_kn97", props: { role: "body", text: "🧠 Craving Control" } }] }] },
      { type: "ContinueButton", question_id: "q_mxdypjj4_ai3k", props: { label: "See My Plan Options", dyn: { stick: { to: "bottom_after_first" } } } },
    ] }),
  } as Row,
};
const rows: Record<number, Row> = existsSync(snapshot)
  ? Object.fromEntries((JSON.parse(readFileSync(snapshot, "utf8")) as Row[]).filter(r => r.id === 105 || r.id === 111).map(r => [r.id, r]))
  : fallback;

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
const realClient = engine.inspectorClientScript;
// The dyn registry reset also empties the inspector widget registry (adapter.ts uses createDynRegistry); put the
// import-time widget registrations back after each reset.
const widgetDefs = [...inspectorWidgets()];
function resetRegistries() {
  __resetDynamicRegistryForTests();
  widgetDefs.forEach(registerInspectorWidget);
}
afterEach(() => { vi.restoreAllMocks(); resetRegistries(); });

function saveErrors(body: Record<string, unknown>) {
  resetRegistries();
  ensureDynamicRegistered();
  return validateSection(body).errors;
}

// The real preset store: the router's own handlers over an in-memory KV.
function presetStore() {
  const kv = new Map<string, string>();
  const CACHE = { get: async (key: string) => kv.get(key) ?? null, put: async (key: string, value: string) => { kv.set(key, value); } };
  const app = new Hono();
  app.get(PRESETS, c => listComponentPresetsHandler(c as never));
  app.post(PRESETS, c => createComponentPresetHandler(c as never));
  return { kv, request: (init?: RequestInit) => app.request(PRESETS, init, { CACHE }) };
}

function between(script: string, start: string, end: string) {
  const from = script.indexOf(start), to = script.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Missing Studio script between ${start} and ${end}`);
  return script.slice(from, to);
}

// The wc-4-walk-headline.test.ts harness on the real specs, plus the preset routes.
function studio(row: Row, select: string, store: ReturnType<typeof presetStore>) {
  const content: StudioSectionView["content"] = JSON.parse(row.content_json);
  const view = { ...row, content, address_validation_enabled: !!row.address_validation_enabled };
  const blob = { public_id: row.public_id, content, answer_maps: [], selected_offers: [], continue_mode: row.continue_mode,
    address_validation_enabled: view.address_validation_enabled, offer_values: [], design_overrides: null };
  registerDynamicLanes([]);
  vi.spyOn(engine, "inspectorClientScript").mockImplementation(() => realClient());
  const render = engine.renderInspectorV2;
  vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => render(ctx, {
    entries: ["section-settings", "part-grid", "part-text", "part-cycle"],
  }));
  const html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0,
    required_missing_total: 0, required_mapped_total: 0 }, "", false, 0, false, [],
  { live: true, sectionPublicId: row.public_id, quoteId: 16 });
  const document = miniDocument('<html><body>' + html + '<p id="lg-section-error" hidden></p><script id="lg-section-data" type="application/json">'
    + JSON.stringify(blob).replace(/</g, "\\u003c") + "</script></body></html>");
  const sectionUrl = "/api/admin/leadgen/sections/" + row.public_id;
  let loadSection!: (columns: object) => void;
  const sectionLoad = new Promise<Response>(resolve => { loadSection = columns => resolve(Response.json(columns)); });
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    if (url === sectionUrl) return init?.method === "PATCH" ? Promise.resolve(studioPatchReply(row.public_id, init)) : sectionLoad;
    if (url === PRESETS) return store.request(init);
    // FULL-INT: other merged mechanisms read in the background on the same panel (M02 funnel looks, M08 funnel links).
    if (/^\/api\/admin\/leadgen\/(quotes\/\d+|dyn\/r6-m02\/part-looks\?)/.test(url)) return Promise.resolve(Response.json({ funnels: [] }));
    throw new Error("Unexpected request " + url);
  });
  const location = { search: "?inspector=2", href: "", reload: vi.fn() };
  const painters = ["applyCanvasDecoration", "renderBreadcrumb", "populateInspector", "renderInspectorMapping", "renderScopeHeader",
    "updateCanvasToolbar", "deleteSelectedWithUndo", "computeIssues", "afterModelChange", "renderSaveProblems",
    "renderZeroOffersWarning", "historyReset", "loadOffers", "routeSaveFieldErrors", "showRefusal", "scheduleCanvasRender"];
  const script = SECTION_STUDIO_SCRIPT;
  const confirm = vi.fn(() => true);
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
    // T361.1 After 2: Save starts disabled. Include Studio's change listener and the current confirmation dialog.
    "  savedSectionBody = cloneJson(collectSection());",
    between(script, "  function sectionLooksChanged()", "  // --- first paint"),
    "  window.__studio.messages.confirmStep = function () { return Promise.resolve(window.confirm()); };",
    "  selectComponent('" + select + "');",
    "  return { api: window.__LG_INSPECTOR__, collectSection: collectSection, select: function (id) { selectComponent(id); } }; }());",
  ].join("\n"), { document, window: { addEventListener() {}, location, confirm, AbortSignal }, URLSearchParams, fetch, setTimeout, clearTimeout,
    ...Object.fromEntries(painters.map(name => [name, vi.fn()])),
  });
  const entryOf = (id: string) => id.split("/")[0]!;
  const slot = (entry: string) => document.querySelector(`[data-insp-control="${entry}/content/advanced/saved-looks"] [data-insp-widget-slot]`)!;
  const writes = () => fetch.mock.calls.filter(([url, init]) => url === sectionUrl && init?.method === "PATCH");
  const presetCalls = () => fetch.mock.calls.filter(([url]) => url === PRESETS);
  const save = document.getElementById("lg-section-save")!;
  return { ui, document, slot, entryOf, writes, presetCalls, save, location, confirm, loaded: () => loadSection({}) };
}

const base = (row: Row) => ({
  section_name: row.section_name, activity: row.activity, vertical: row.vertical, headline_text: row.headline_text,
  subheadline_text: row.subheadline_text || null, continue_mode: row.continue_mode, address_validation_enabled: false,
  content_json: row.content_json, answer_maps: [], selected_offers: [], design_overrides: null,
});

type Node = { type: string; question_id?: string; props?: Record<string, unknown>; design_overrides?: Record<string, unknown>; children?: Node[] };
function nodes(contentJson: string): Map<string, Node> {
  const out = new Map<string, Node>();
  const walk = (list: Node[] | undefined) => (list ?? []).forEach(node => { if (node.question_id) out.set(node.question_id, node); walk(node.children); });
  walk((JSON.parse(contentJson) as { components: Node[] }).components);
  return out;
}
// Every leaf path that differs between two part nodes.
function diff(a: unknown, b: unknown, path = ""): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].flatMap(key => diff((a as never)[key], (b as never)[key], path ? `${path}.${key}` : key));
  }
  return [path];
}
function changedParts(before: string, after: string): Record<string, string[]> {
  const a = nodes(before), b = nodes(after);
  const out: Record<string, string[]> = {};
  for (const [qid, node] of b) {
    // Each part on its own: a parent's children are compared as their own parts.
    const own = (part: Node | undefined) => part && { ...part, children: undefined };
    const paths = diff(own(a.get(qid)), own(node));
    if (paths.length) out[qid] = paths.sort();
  }
  expect([...a.keys()].sort()).toEqual([...b.keys()].sort());
  return out;
}

// T361.1 After 2: no selection or no change means no PATCH, even on a Save press.
function unchanged(s: ReturnType<typeof studio>, row: Row) {
  expect(s.ui.collectSection()).toEqual(base(row));
  expect(s.save.disabled).toBe(true);
  s.save.click();
  expect(s.writes()).toHaveLength(0);
}

async function savedBody(s: ReturnType<typeof studio>) {
  await saveInStudio(s.ui.api.studio, s.save);
  expect(s.writes()).toHaveLength(1);
  return JSON.parse(String(s.writes()[0]![1]!.body)) as Record<string, unknown> & { content_json: string };
}
const button = (slot: ReturnType<ReturnType<typeof studio>["slot"]>, attr: string) => slot.querySelector(`[${attr}]`)!;
const status = (slot: ReturnType<ReturnType<typeof studio>["slot"]>) => button(slot, "data-m01-status").textContent;
async function saveLook(s: ReturnType<typeof studio>, entry: string, name: string) {
  const slot = s.slot(entry);
  button(slot, "data-m01-save").click();
  expect(button(slot, "data-m01-save-panel").hidden).toBe(false);
  const input = button(slot, "data-m01-name");
  input.value = name;
  input.fire("input");
  button(slot, "data-m01-save-confirm").click();
  await vi.waitFor(() => expect(status(slot)).toContain(`Saved “${name}”`));
}
async function openApply(s: ReturnType<typeof studio>, entry: string) {
  const slot = s.slot(entry);
  button(slot, "data-m01-apply").click();
  await vi.waitFor(() => expect(status(slot)).not.toBe("Loading saved looks…"));
  return slot;
}
function pick(slot: ReturnType<ReturnType<typeof studio>["slot"]>, name: string) {
  const select = button(slot, "data-m01-looks");
  select.value = name;
  select.fire("change");
}
const options = (slot: ReturnType<ReturnType<typeof studio>["slot"]>) =>
  slot.querySelectorAll("[data-m01-looks] option").map(option => option.textContent);

describe("binding", () => {
  it("binds all 42 Saved looks controls to the r6-m01 widget through std() and keeps no reason row", () => {
    expect(ids).toHaveLength(42);
    const bindings = Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings));
    for (const id of ids) {
      expect(bindings[id], id).toEqual({ kind: "widget", widget: "r6-m01", covers: [id], owns: LOOK_PATHS });
      expect(SPEC_FILES.some(file => file.pending.includes(id)), id).toBe(false);
      expect(SPEC_FILES.some(file => file.pendingReasons?.[id] !== undefined), id).toBe(false);
      expect(PENDING_CONTROLS[id], id).toBeUndefined();
    }
    expect(pendingM01.INLINE).toEqual({});
    expect(pendingM01.SHARED).toEqual({});
    expect(IDS).toEqual(["r6-m01"]);
    expect(WIDGET_IDS).toContain("r6-m01");
    expect(inspectorWidgets().find(def => def.id === "r6-m01")?.owns).toEqual(LOOK_PATHS);
  });

  it("a look owns the store's curated overrides, layout props and the Title and Button style fields", () => {
    expect(LOOK_OVERRIDE_KEYS).toEqual([...CURATED_DESIGN_OVERRIDE_KEYS]);
    expect(LOOK_PROP_KEYS).toEqual([...PRESET_LAYOUT_PROP_KEYS]);
    // T361.1 After 1: the earlier two lists alone cannot carry Large or Outline.
    expect(LOOK_PATHS).toEqual([
      ...LOOK_OVERRIDE_KEYS.map(key => "design_overrides." + key),
      ...LOOK_PROP_KEYS.map(key => "props." + key),
      "props.dyn.title_appearance.size", "props.dyn.title_appearance.size_px", "props.dyn.button_look.look",
    ]);
  });

  it("adds no storage: no new key, so nothing is written on a new part", () => {
    expect(KEYS_R6_M01).toEqual([]);
  });

  it("draws both catalogue actions on every one of the 42 panels, never 'Not available yet'", () => {
    const html = engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, { entries: [...ENTRIES] });
    const document = miniDocument(html);
    for (const id of ids) {
      const field = document.querySelector(`[data-insp-control="${id}"]`)!;
      expect(field, id).toBeTruthy();
      expect(field.hasAttribute("data-insp-pending"), id).toBe(false);
      expect(field.textContent, id).not.toContain("Not available yet");
      expect(field.querySelector("[data-m01-apply]")!.textContent).toBe("Apply a saved look");
      expect(field.querySelector("[data-m01-save]")!.textContent).toBe("Save this look");
    }
  });
});

describe("the preset store validates a look server-side", () => {
  it("rejects a missing name, a non-scalar override, a content key and an unknown type", async () => {
    const store = presetStore();
    const post = (body: object) => store.request({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    for (const body of [
      { component_type: "GridContainer", props_subset: { gap: "s" } },
      { name: "Sized", component_type: "GridContainer", overrides: { size: { width: "m" } } },
      { name: "Text", component_type: "TextBlock", props_subset: { text: "smuggled" } },
      { name: "Bad", component_type: "NotAType" },
    ]) expect((await post(body)).status, JSON.stringify(body)).toBe(400);
    expect(store.kv.size).toBe(0);
    expect((await post({ name: "Ok", component_type: "GridContainer", props_subset: { gap: "s" } })).status).toBe(201);
  });
});

describe("Walk screens (funnel 41)", () => {
  const grid105 = "q_mxeg1t7h_bils", grid111 = "q_mxdynriq_dpaz";
  const fullLoop = "q_mxegamya_ky02", partialLoop = "q_mxegarkc_2ihe";

  it("untouched: opening both menus and picking nothing leaves the screen unchanged and stores nothing", async () => {
    const store = presetStore();
    const s = studio(rows[111]!, grid111, store);
    s.loaded();
    const slot = await openApply(s, "part-grid");
    expect(status(slot)).toContain("No saved looks for this kind of part yet");
    pick(slot, "");
    button(slot, "data-m01-save").click();
    button(slot, "data-m01-save").click();
    expect(s.ui.api.collectOwners()).toEqual([]);
    unchanged(s, rows[111]!);
    expect(s.presetCalls().every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
    expect(store.kv.size).toBe(0);
  });

  it("Save this look stores the grid's look under its name and writes nothing to the part", async () => {
    const store = presetStore();
    const s = studio(rows[105]!, grid105, store);
    s.loaded();
    await saveLook(s, "part-grid", "Walk 4-up grid");
    const posted = s.presetCalls().filter(([, init]) => init?.method === "POST");
    expect(posted).toHaveLength(1);
    expect(JSON.parse(String(posted[0]![1]!.body))).toEqual({ component_type: "GridContainer", overrides: {},
      props_subset: { columnsDesktop: 4, columnsTablet: 4, columnsMobile: 2, gap: "s" }, name: "Walk 4-up grid" });
    const stored = JSON.parse(store.kv.get("lg-component-presets")!) as { name: string; component_type: string }[];
    expect(stored.map(look => [look.name, look.component_type])).toEqual([["Walk 4-up grid", "GridContainer"]]);
    unchanged(s, rows[105]!);
  });

  it("Apply a saved look writes exactly the look's keys that differ onto another Walk grid, and the save validates", async () => {
    const store = presetStore();
    await store.request({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      name: "Walk 4-up grid", component_type: "GridContainer", overrides: {},
      props_subset: { columnsDesktop: 4, columnsTablet: 4, columnsMobile: 2, gap: "s" } }) });
    await store.request({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      name: "Error helper", component_type: "TextBlock", overrides: { featureColor: "error" }, props_subset: {} }) });
    const s = studio(rows[111]!, grid111, store);
    s.loaded();
    const slot = await openApply(s, "part-grid");
    // Only looks of this part's type are offered; the TextBlock look is not.
    expect(options(slot)).toEqual(["Pick a saved look…", "Walk 4-up grid (4 settings)"]);
    pick(slot, "Walk 4-up grid");
    expect(status(slot)).toBe("Applied “Walk 4-up grid”: 3 settings changed. Save to keep it.");
    const body = await savedBody(s);
    expect(changedParts(rows[111]!.content_json, body.content_json)).toEqual({
      [grid111]: ["props.columnsDesktop", "props.columnsTablet", "props.gap"],
    });
    expect(nodes(body.content_json).get(grid111)!.props).toEqual({
      ...nodes(rows[111]!.content_json).get(grid111)!.props, columnsDesktop: 4, columnsTablet: 4, gap: "s",
    });
    expect({ ...body, content_json: rows[111]!.content_json }).toEqual(base(rows[111]!));
    expect(saveErrors(body)).toEqual({});
  });

  it("two Applies in a row merge like the classic preset merge: the second look's keys win, the first's others stay", async () => {
    const store = presetStore();
    const post = (body: object) => store.request({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    await post({ name: "Walk 4-up grid", component_type: "GridContainer", overrides: {},
      props_subset: { columnsDesktop: 4, columnsTablet: 4, columnsMobile: 2, gap: "s" } });
    await post({ name: "Roomy", component_type: "GridContainer", overrides: {}, props_subset: { gap: "l" } });
    const s = studio(rows[111]!, grid111, store);
    s.loaded();
    const slot = await openApply(s, "part-grid");
    pick(slot, "Walk 4-up grid");
    button(slot, "data-m01-apply").click();
    await vi.waitFor(() => expect(options(slot)).toHaveLength(3));
    pick(slot, "Roomy");
    expect(status(slot)).toBe("Applied “Roomy”: 1 setting changed. Save to keep it.");
    const body = await savedBody(s);
    expect(changedParts(rows[111]!.content_json, body.content_json)).toEqual({
      [grid111]: ["props.columnsDesktop", "props.columnsTablet", "props.gap"],
    });
    expect(nodes(body.content_json).get(grid111)!.props).toMatchObject({ columnsDesktop: 4, columnsTablet: 4, columnsMobile: 2, gap: "l" });
    expect(saveErrors(body)).toEqual({});
  });

  it("round trip on a text part: save the full-loop helper's colour, apply it to the partial-loop helper", async () => {
    const store = presetStore();
    const s = studio(rows[111]!, fullLoop, store);
    s.loaded();
    await saveLook(s, "part-text", "Error helper");
    s.ui.select(partialLoop);
    const slot = await openApply(s, "part-text");
    expect(options(slot)).toEqual(["Pick a saved look…", "Error helper (1 setting)"]);
    pick(slot, "Error helper");
    const body = await savedBody(s);
    expect(changedParts(rows[111]!.content_json, body.content_json)).toEqual({ [partialLoop]: ["design_overrides.featureColor"] });
    expect(nodes(body.content_json).get(partialLoop)!.design_overrides).toEqual({ featureColor: "error" });
    expect(saveErrors(body)).toEqual({});
  });

  it("shows the look a part already wears, and applying it again writes nothing", async () => {
    const store = presetStore();
    await store.request({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      name: "Error helper", component_type: "TextBlock", overrides: { featureColor: "error" }, props_subset: {} }) });
    const s = studio(rows[111]!, fullLoop, store);
    s.loaded();
    const slot = await openApply(s, "part-text");
    expect(options(slot)).toEqual(["Pick a saved look…", "Error helper (1 setting) · in use"]);
    pick(slot, "Error helper");
    expect(status(slot)).toBe("This part already has the look “Error helper”.");
    expect(s.ui.api.collectOwners()).toEqual([]);
    unchanged(s, rows[111]!);
  });

  it("re-saving a taken name asks first; declining stores nothing", async () => {
    const store = presetStore();
    await store.request({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      name: "Walk 4-up grid", component_type: "GridContainer", overrides: {}, props_subset: { gap: "m" } }) });
    const before = store.kv.get("lg-component-presets");
    const s = studio(rows[105]!, grid105, store);
    s.loaded();
    s.confirm.mockReturnValueOnce(false);
    const slot = s.slot("part-grid");
    button(slot, "data-m01-save").click();
    const input = button(slot, "data-m01-name");
    input.value = "Walk 4-up grid";
    button(slot, "data-m01-save-confirm").click();
    await vi.waitFor(() => expect(status(slot)).toBe("Not saved."));
    expect(s.confirm).toHaveBeenCalledTimes(1);
    expect(store.kv.get("lg-component-presets")).toBe(before);
  });

  // Visual (and the other dyn part types) are outside COMPONENT_CATALOG, which the store's handler checks
  // (sections-handlers.ts:3791; hunk in full-editor-plan/run/M01/integrator-hunks.md). Whatever the store answers,
  // Save shows it plainly and the screen itself is never written.
  it("dyn part types: Save this look on the Walk cortisol cycle shows the store's answer and never writes the screen", async () => {
    const store = presetStore();
    const probe = presetStore();
    const accepted = (await probe.request({ method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Cycle", component_type: "Visual", overrides: {}, props_subset: {} }) })).status === 201;
    const s = studio(rows[111]!, "q_mxdyqrbz_bch4", store);
    s.loaded();
    const slot = s.slot("part-cycle");
    button(slot, "data-m01-save").click();
    const input = button(slot, "data-m01-name");
    input.value = "Cortisol cycle";
    button(slot, "data-m01-save-confirm").click();
    await vi.waitFor(() => expect(status(slot)).not.toBe("Saving…"));
    if (accepted) {
      expect(status(slot)).toContain("Saved “Cortisol cycle”");
      expect(JSON.parse(store.kv.get("lg-component-presets")!)[0]).toMatchObject({ name: "Cortisol cycle", component_type: "Visual" });
    } else {
      expect(status(slot)).toBe("The look was not saved. Component type must be a known component type");
      expect(store.kv.size).toBe(0);
    }
    unchanged(s, rows[111]!);
  });
});
