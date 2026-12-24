// R6 M05: Style › Width (Small / Medium / Large / Full / Custom (drag the edge)) on 18 parts, Checkout › Width, and the
// pull-up group on six non-container parts. Real stored shapes: prod-snapshot-3 sections 41 (System Type, a
// ButtonAnswerGroup stored at width "s" + height "small") and 82 (Checkout + Rating); the real flag-on Studio island
// with the real spec files drives the panel and the real PATCH body is checked.
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorWidgets, registerInspectorWidget } from "../src/admin/leadgen/inspector/adapter";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { bind as bindM05, pictureWidthBinding } from "../src/admin/leadgen/inspector/spec/std/M05";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSection } from "../src/leadgen/sections";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
const realClient = engine.inspectorClientScript;
// The registry reset also empties the inspector widget registry (adapter.ts uses createDynRegistry); put the widgets
// registered at import time back so the next Studio drive still has them.
const widgetDefs = [...inspectorWidgets()];
function resetRegistries() {
  __resetDynamicRegistryForTests();
  for (const def of widgetDefs) registerInspectorWidget(def);
}
afterEach(() => { vi.restoreAllMocks(); resetRegistries(); });

const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
type Row = Omit<StudioSectionView, "content" | "address_validation_enabled"> & {
  id: number; public_id: string; content_json: string; address_validation_enabled: number; design_overrides_json: string | null;
};
const rows: Row[] = JSON.parse(readFileSync(snapshot, "utf8"));
const systemType = rows.find(row => row.id === 41)!;
const checkoutRow = rows.find(row => row.id === 82)!;
const choiceQid = "q_msyff0y3_6ee3";
const choiceWidth = "part-choice/style/width";

const bindings = Object.assign({}, ...SPEC_FILES.map(file => file.bindings)) as Record<string, any>;
const pendingIds = new Set(SPEC_FILES.flatMap(file => [...file.pending]));
const reasonOf = (id: string) => SPEC_FILES.map(file => file.pendingReasons?.[id]).find(Boolean) ?? PENDING_CONTROLS[id];
// The 18 Width controls of this slice (slice-ids.json M05, without Picture, whose Width the Picture spec binds).
const widthIds = ["part-address", "part-amount", "part-car", "part-choice", "part-date", "part-dropdown", "part-email",
  "part-free-text", "part-headline", "part-multi-select", "part-name", "part-number", "part-phone", "part-picture-answers",
  "part-slider", "part-subheadline", "part-text", "part-zip"].map(entry => `${entry}/style/width`);

function saveErrors(body: Record<string, unknown>) {
  resetRegistries();
  ensureDynamicRegistered();
  return validateSection(body).errors;
}
function contentErrors(components: unknown[]) {
  return saveErrors({ ...base(systemType), content_json: JSON.stringify({ components }) });
}
function base(row: Row) {
  return {
    section_name: row.section_name, activity: row.activity, vertical: row.vertical, headline_text: row.headline_text,
    subheadline_text: row.subheadline_text || null, continue_mode: row.continue_mode,
    address_validation_enabled: !!row.address_validation_enabled, content_json: row.content_json, answer_maps: [],
    selected_offers: [], design_overrides: null,
  };
}
function between(script: string, start: string, end: string) {
  const from = script.indexOf(start), to = script.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Missing Studio script between ${start} and ${end}`);
  return script.slice(from, to);
}

// The wc-4-walk-headline.test.ts harness: the real Studio island, the real inspector client and the real specs.
function studio(row: Row, select: string) {
  const content: StudioSectionView["content"] = JSON.parse(row.content_json);
  const view = { ...row, content, address_validation_enabled: !!row.address_validation_enabled };
  const blob = { public_id: row.public_id, content, answer_maps: [], selected_offers: [], continue_mode: row.continue_mode,
    address_validation_enabled: view.address_validation_enabled, offer_values: [], design_overrides: null };
  registerDynamicLanes([]);
  vi.spyOn(engine, "inspectorClientScript").mockImplementation(() => realClient());
  // Sections list path: no funnel (quote_id) is open.
  const html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0,
    required_missing_total: 0, required_mapped_total: 0 }, "", false, 0, false, [],
  { live: false, sectionPublicId: row.public_id, quoteId: null });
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
    "  return { api: window.__LG_INSPECTOR__, node: function (qid) { return findRef(qid).node; } }; }());",
  ].join("\n"), { document, window: { location, confirm: () => true }, URLSearchParams, fetch,
    ...Object.fromEntries(painters.map(name => [name, vi.fn()])) });
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const option = (id: string, label: string) => field(id).querySelector(`[data-insp-option="${label}"]`)!;
  const pressed = (id: string) => field(id).querySelectorAll("[data-insp-option]")
    .filter((button: any) => button.getAttribute("aria-pressed") === "true")
    .map((button: any) => button.getAttribute("data-insp-option"));
  const writes = () => fetch.mock.calls.filter(([, init]) => init?.method === "PATCH");
  const save = document.getElementById("lg-section-save")!;
  return { api: ui.api, node: ui.node, document, field, option, pressed, writes, save, location, loaded: () => loadSection({}) };
}
function patchedNode(body: { content_json: string }, qid: string) {
  return (JSON.parse(body.content_json).components as any[]).find(node => node.question_id === qid);
}

describe("bindings", () => {
  it("binds Width on 18 parts to the r6-m05 width widget on design_overrides.size.width, with no pending reason", () => {
    expect(widthIds).toHaveLength(18);
    for (const id of widthIds) {
      expect(pendingIds.has(id), id).toBe(false);
      expect(reasonOf(id), id).toBeUndefined();
      expect(bindings[id], id).toEqual({
        kind: "widget", widget: "r6-m05", covers: [id], owns: ["design_overrides.size.width"],
        config: { use: "width", path: "design_overrides.size.width",
          options: ["Small", "Medium", "Large", "Full", "Custom (drag the edge)"] },
      });
    }
    // Every option the catalogue draws is offered; none is "Not available yet".
    for (const entry of CATALOGUE.filter(item => widthIds.includes(`${item.id}/style/width`))) {
      const control = entry.controls.find(item => item.id === `${entry.id}/style/width`)!;
      expect(bindings[control.id].config.options).toEqual(control.options!.map(item => item.label));
      expect(bindings[control.id].unavailable).toBeUndefined();
    }
  });

  it("offers Picture › Width the same widget with Edge to edge (K6b-13) for the Picture spec (hunk H3)", () => {
    expect(pictureWidthBinding()).toEqual({
      kind: "widget", widget: "r6-m05", covers: ["part-picture/style/width"],
      // R7-175: picking Edge to edge clears a stored column width, which is drawn before it; a widget's save keeps only paths it owns.
      owns: ["design_overrides.size.width", "props.dyn.picture.edge_to_edge", "props.dyn.picture.column_width", "props.dyn.picture.column_inset"],
      config: { use: "width", path: "design_overrides.size.width", edge: "props.dyn.picture.edge_to_edge",
        options: ["Small", "Medium", "Large", "Full", "Edge to edge", "Custom (drag the edge)"] },
    });
  });

  it("binds Checkout › Width to KR6-M05-01 props.dyn.checkout_width, absent = Fits the screen", () => {
    const id = "part-checkout/style/width";
    expect(pendingIds.has(id)).toBe(false);
    expect(reasonOf(id)).toBeUndefined();
    expect(bindings[id]).toEqual({
      kind: "scalar", owner: "part", forTypes: ["Checkout"], key: "KR6-M05-01", path: "props.dyn.checkout_width",
      absentOption: "Fits the screen", valueMap: [{ option: "Narrow card on desktop", stored: "narrow_desktop" }],
    });
    expect(ALL_KEYS.find(key => key.id === "KR6-M05-01")).toMatchObject({
      record: "part-type:Checkout", path: "props.dyn.checkout_width", backs: [id],
    });
  });
});

describe("Width in the editor (section 41, System Type, ButtonAnswerGroup stored at width s + height small)", { timeout: 60_000 }, () => {
  it("shows the stored Small, and open + Save without an edit writes the row unchanged", async () => {
    const ui = studio(systemType, choiceQid);
    ui.loaded();
    await vi.waitFor(() => expect(ui.pressed(choiceWidth)).toEqual(["Small"]), { timeout: 20_000 });
    expect(ui.api.collect(ui.node(choiceQid)).changed).toBe(false);
    ui.save.click();
    await vi.waitFor(() => expect(ui.location.href).toContain("/edit"), { timeout: 20_000 });
    expect(ui.writes()).toHaveLength(1);
    expect(ui.writes()[0]![1]!.body).toBe(JSON.stringify(base(systemType)));
  });

  it("Medium writes only design_overrides.size.width = m and keeps the stored height", async () => {
    const ui = studio(systemType, choiceQid);
    ui.loaded();
    await vi.waitFor(() => expect(ui.pressed(choiceWidth)).toEqual(["Small"]), { timeout: 20_000 });
    ui.option(choiceWidth, "Medium").click();
    expect(ui.pressed(choiceWidth)).toEqual(["Medium"]);
    ui.save.click();
    await vi.waitFor(() => expect(ui.location.href).toContain("/edit"), { timeout: 20_000 });
    const body = JSON.parse(String(ui.writes()[0]![1]!.body));
    const before = JSON.parse(systemType.content_json);
    const expected = JSON.parse(JSON.stringify(before));
    expected.components.find((node: any) => node.question_id === choiceQid).design_overrides.size = { width: "m", height: "small" };
    expect(JSON.parse(body.content_json)).toEqual(expected);
    expect({ ...body, content_json: "" }).toEqual({ ...base(systemType), content_json: "" });
    expect(saveErrors(body)).toEqual({});
  });

  it("Custom (drag the edge) stores the measured width as custom_px (snapped, 200–600) and the validator accepts it", async () => {
    const ui = studio(systemType, choiceQid);
    ui.loaded();
    await vi.waitFor(() => expect(ui.pressed(choiceWidth)).toEqual(["Small"]), { timeout: 20_000 });
    ui.option(choiceWidth, "Custom (drag the edge)").click();
    expect(ui.pressed(choiceWidth)).toEqual(["Custom (drag the edge)"]);
    // No canvas in this harness: Custom starts from the stored Small (300 px, presets.ts WIDTH_PRESET_CSS).
    expect(ui.field(choiceWidth).querySelector("[data-r6-m05-note]")!.textContent).toContain("≈ 300 px");
    ui.save.click();
    await vi.waitFor(() => expect(ui.location.href).toContain("/edit"), { timeout: 20_000 });
    const body = JSON.parse(String(ui.writes()[0]![1]!.body));
    expect(patchedNode(body, choiceQid).design_overrides.size).toEqual({ width: { custom_px: 300 }, height: "small" });
    expect(saveErrors(body)).toEqual({});
  });

  it("a new part has no width key until Width is edited (absent draws Full)", () => {
    const ui = studio(systemType, choiceQid);
    expect(ui.api.seedNewPart("ButtonAnswerGroup")).not.toHaveProperty("design_overrides");
    expect(JSON.stringify(ui.api.seedNewPart("ButtonAnswerGroup"))).not.toContain("size");
  });

  it("the validator refuses a width off the 4 px grid, outside 200–600 px or an unknown preset", () => {
    const node = JSON.parse(systemType.content_json).components.find((item: any) => item.question_id === choiceQid);
    const others = JSON.parse(systemType.content_json).components.filter((item: any) => item.question_id !== choiceQid);
    for (const width of [{ custom_px: 302 }, { custom_px: 196 }, { custom_px: 604 }, "xl", { custom_px: 300, extra: 1 }]) {
      const bad = { ...node, design_overrides: { size: { width } } };
      expect(Object.keys(contentErrors([...others, bad])), JSON.stringify(width)).not.toHaveLength(0);
    }
    expect(contentErrors([...others, { ...node, design_overrides: { size: { width: { custom_px: 300 } } } }])).toEqual({});
  });
});

describe("Width for visitors", () => {
  const design = getFunnelDesign("default");
  const real = JSON.parse(systemType.content_json).components.find((item: any) => item.question_id === choiceQid);
  it("draws Custom at its stored pixels and the presets at 300/384/480 px on the answer group", () => {
    const html = (width: unknown) => renderComponent({ ...real, design_overrides: { size: { width } } } as any, design);
    expect(html({ custom_px: 352 })).toContain("352px");
    expect(html("m")).toContain("384px");
    expect(html("l")).toContain("480px");
  });
});

describe("Checkout › Width (section 82)", () => {
  const checkout = JSON.parse(checkoutRow.content_json).components.find((item: any) => item.type === "Checkout");
  const design = getFunnelDesign("default");
  it("the stored value draws a centred card capped at 440 px; absent draws exactly as before", () => {
    resetRegistries();
    ensureDynamicRegistered();
    const before = renderComponent(checkout, design);
    expect(before).not.toContain("max-width:440px");
    const narrow = { ...checkout, props: { ...checkout.props, dyn: { ...checkout.props?.dyn, checkout_width: "narrow_desktop" } } };
    const html = renderComponent(narrow, design);
    expect(html).toMatch(/<div data-lg-dyn="Checkout"[^>]*style="max-width:440px;margin-inline:auto"/);
    expect(html).toContain('data-lg-checkout-width="narrow_desktop"');
  });
  it("the validator accepts narrow_desktop on Checkout and refuses anything else", () => {
    const components = JSON.parse(checkoutRow.content_json).components;
    const withWidth = (value: unknown) => components.map((item: any) => item === components.find((c: any) => c.type === "Checkout")
      ? { ...item, props: { ...item.props, dyn: { ...item.props?.dyn, checkout_width: value } } } : item);
    expect(saveErrors({ ...base(checkoutRow), content_json: JSON.stringify({ components: withWidth("narrow_desktop") }) })).toEqual({});
    expect(saveErrors({ ...base(checkoutRow), content_json: JSON.stringify({ components: withWidth("wide") }) })).not.toEqual({});
  });
});

describe("pull-up on the six non-container parts (storage + visitor drawing)", () => {
  const design = getFunnelDesign("default");
  // Section 82 nests its Rating parts inside containers.
  function findType(nodes: any[], type: string): any {
    for (const node of nodes) {
      if (node?.type === type) return node;
      const inner = findType([...(node?.children ?? []), ...(node?.props?.children ?? [])], type);
      if (inner) return inner;
    }
    return undefined;
  }
  const rating = findType(JSON.parse(checkoutRow.content_json).components, "Rating");
  it("the section validator accepts props.dyn.pull_up on Rating and refuses a bad step", () => {
    const withPull = (pull: unknown) => {
      const content = JSON.parse(checkoutRow.content_json);
      const node = findType(content.components, "Rating");
      node.props = { ...node.props, dyn: { ...node.props?.dyn, pull_up: pull } };
      return JSON.stringify(content);
    };
    expect(rating).toBeDefined();
    expect(saveErrors({ ...base(checkoutRow), content_json: withPull({ step: "md" }) })).toEqual({});
    expect(saveErrors({ ...base(checkoutRow), content_json: withPull({ step: "xl" }) })).not.toEqual({});
  });
  it("draws the l3 negative top margin on Rating", () => {
    resetRegistries();
    ensureDynamicRegistered();
    const html = renderComponent({ ...rating, props: { ...rating.props, dyn: { pull_up: { step: "lg" } } } }, design);
    expect(html).toContain("margin-block-start:calc(-1 * var(--lg-space-lg))");
  });
});

describe("pull-up binding of spec/std/M05.ts (reached once the engine.ts hunk H1 lands)", () => {
  const entry = CATALOGUE.find(item => item.id === "part-rating")!;
  const walk = (cs: readonly any[]): any[] => cs.flatMap(c => [c, ...walk(c.items ?? [])]);
  const control = walk(entry.controls).find(c => c.id === "part-rating/style/more-placement/pull-up-over-the-part-above");
  const binding = bindM05("part-rating", control)!;
  const rating = { type: "Rating", question_id: "q_mxegq2d3_1uf8", props: { stars: 5, colour: "success", show: "stars" } };
  const content = (node: unknown) => ({ ...base(checkoutRow), content_json: JSON.stringify({ components: [node] }) });
  const unexpected = () => { throw new Error("Unexpected read of an untouched control"); };
  it("Medium writes props.dyn.pull_up.step only; None removes the group so the section still saves", () => {
    expect(binding).toMatchObject({ kind: "scalar", forTypes: ["Rating"], path: "props.dyn.pull_up.step" });
    const bindings = { [control.id]: binding };
    const state = load(rating, { live: false });
    touch(state, control.id);
    const medium = collect(state, bindings, () => "Medium", unexpected);
    expect(medium).toEqual({ record: { ...rating, props: { ...rating.props, dyn: { pull_up: { step: "md" } } } }, changed: true,
      paths: ["props.dyn.pull_up.step"] });
    expect(saveErrors(content(medium.record))).toEqual({});
    const reopened = load(medium.record, { live: false });
    expect(collect(reopened, bindings, unexpected, unexpected)).toEqual({ record: medium.record, changed: false, paths: [] });
    touch(reopened, control.id);
    const none = collect(reopened, bindings, () => "None", unexpected);
    expect((none.record as any).props.dyn?.pull_up).toBeUndefined();
    expect(saveErrors(content(none.record))).toEqual({});
  });
});

