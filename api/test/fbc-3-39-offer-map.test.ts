import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import type { LeadgenSectionAnswerMapApi, LeadgenSectionAnswerMapRow } from "../src/admin/leadgen/db-types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import * as engine from "../src/admin/leadgen/inspector/engine";
import "../src/admin/leadgen/inspector/widgets/offer-map";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import admin from "../src/admin/router";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
const publicId = "lgs_01KY29Y5MBGH9SEMM4A93A42H5"; // W0 Business Loans, section 19, Credit Score
const questionId = "q_mrumft0a_kks3";
const route = "/api/admin/leadgen/sections/" + publicId;
const control = "part-choice/action/where-the-answer-goes";
const rowsSelector = "[data-studio-inspector-mapping]";
const buttonSelector = "[data-studio-open-mapping-drawer]";
const renderInspector = engine.renderInspectorV2;

type Edge = Partial<LeadgenSectionAnswerMapApi> & Pick<LeadgenSectionAnswerMapApi,
  "offer_id" | "offer_payload_field_path" | "output_value_map">;
type Body = { answer_maps: Edge[]; selected_offers: number[]; content_json: string };
interface Island {
  select(qid: string): void;
  loadOffers(): void;
  hasOffers(): boolean;
  collectSection(): Body;
  api: {
    studio: { openTab(tab: string): boolean; state(): { answer_maps: Edge[] } };
    collectOwners(): { owner: string; paths: string[]; record: Body }[];
    changes(): { path: string; control: string }[];
  };
}

beforeAll(() => {
  // Exercise the registered Choice binding through the real section record provider.
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => renderInspector(ctx, { entries: ["part-choice"] }));
});
afterAll(() => vi.restoreAllMocks());

async function openStudio(db: SqliteDb, { classic = false, newDraft = false } = {}) {
  const search = classic ? "?inspector=1" : "";
  const path = "/admin/leadgen/sections/" + (newDraft ? "new" : publicId + "/edit") + search;
  const document = miniDocument(await page(db, path));
  const data = document.getElementById("lg-section-data")!;
  const input = JSON.parse(data.textContent) as { answer_maps: Edge[]; selected_offers: number[]; content: LeadgenSectionContent };
  if (newDraft) {
    // An unsaved form with its first question already in the draft.
    input.content.components.push({ type: "ButtonAnswerGroup", question_id: questionId, internal_field: "credit" });
    data.textContent = JSON.stringify(input);
  }
  const legacy = document.querySelector('[data-studio-panel="offers"]')!;
  const rows = legacy.querySelector(rowsSelector)!;
  const button = legacy.querySelector(buttonSelector)!;
  const patches: { body: Partial<Body>; status: number; response: unknown }[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    // Keep Studio's If-Match and the server's ETag for save confirmation.
    const result = await admin.request(url, init, env(db));
    if (init?.method === "PATCH") {
      patches.push({ body: JSON.parse(String(init.body)), status: result.status, response: await result.clone().json() });
    }
    return result;
  });
  // Run the served handlers and bootstrap. Select and load offers without starting the preview frame.
  const served = document.querySelectorAll("script").at(-1)!.textContent;
  const start = served.indexOf("(function () {\n  var dataEl = document.getElementById('lg-section-data')");
  const end = served.indexOf("  // --- first paint", start);
  if (start < 0 || end < 0) throw new Error("Missing Studio bootstrap");
  const ui: Island = runInNewContext(served.slice(start, end) + `
    walkTree(state.content.components, 1, snapshotProviderValues);
    historyReset();
    return { select: selectComponent, loadOffers: loadOffers, hasOffers: function () { return !!offersData; },
      api: window.__LG_INSPECTOR__, collectSection: collectSection };
  }());`, {
    // L9b-10 build-checklist reads location with URL at Studio load (L3-INT3-1)
    document, fetch, URL, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(),
    window: { location: { search, href: "https://admin.test/admin/leadgen/sections/s/edit" + search }, addEventListener() {} },
  });
  ui.select(questionId);
  ui.loadOffers();
  if (!newDraft) {
    await vi.waitFor(() => expect(ui.hasOffers()).toBe(true), { interval: 1 });
    expect(fetch.mock.calls.some(([url]) => url === route + "/offers")).toBe(true);
  }
  if (!classic) {
    const slot = document.querySelector(`[data-insp-control="${control}"] [data-insp-widget-slot="offer-map"]`)!;
    // Give the VM slot the DOM containment check used after a picker redraw.
    Object.assign(slot, { contains: (node: MiniNode) => node === slot || slot.all().includes(node) });
    await vi.waitFor(() => expect(rows.parentNode === slot && button.parentNode === slot).toBe(true), { interval: 1 });
    expect(ui.api.studio.openTab("Action")).toBe(true);
    expect(slot.closest("[hidden]")).toBeNull();
    expect(slot.children.indexOf(rows)).toBeLessThan(slot.children.indexOf(button));
    expect(document.querySelectorAll(rowsSelector)).toHaveLength(1);
    expect(document.querySelectorAll(buttonSelector)).toHaveLength(1);
  }
  async function save() {
    document.getElementById("lg-section-save")!.click();
    // The live-section guard now creates the confirmation button when the dialog opens.
    const saveAll = () => document.querySelector("dialog[open] [data-insp-save-all]");
    await vi.waitFor(() => expect(saveAll()?.hidden).toBe(false), { interval: 1 });
    expect(patches).toEqual([]);
    saveAll()!.click();
    await vi.waitFor(() => expect(patches).toHaveLength(1), { interval: 1 });
    const sent = patches[0]!;
    expect(sent.status, JSON.stringify(sent.response)).toBe(200);
    expect(fetch.mock.calls.filter(([url, init]) => init?.method === "PATCH").map(([url]) => url)).toEqual([route]);
    return sent.body;
  }
  return { ui, input, rows, button, document, fetch, patches, save };
}

function storedMaps(db: SqliteDb) {
  return db.prepare("SELECT * FROM leadgen_section_answer_maps WHERE section_id = 19 ORDER BY id").all() as LeadgenSectionAnswerMapRow[];
}

function pickFunderaField(rows: MiniNode, from: string, to: string) {
  const select = rows.querySelector(`[data-inspector-quickmap="5"][data-quickmap-path="${from}"]`)!;
  select.value = to;
  expect(select.value).toBe(to);
  select.fire("input");
  select.fire("change");
}

it("registers the two Studio roots as one direct section mapping editor", () => {
  expect(inspectorWidgets().filter(widget => widget.id === "offer-map")).toMatchObject([{
    lane: "3", owns: ["answer_maps"], source: {
      kind: "legacy-dom", selector: rowsSelector, populate: "renderInspectorMapping", collect: "",
      uses: { "offer-map": { roots: [rowsSelector, buttonSelector], populate: "renderInspectorMapping",
        fill: [], collect: "", direct: true } },
    },
  }]);
});

it("opens an unsaved question with Studio's save-first message and no map write", async () => {
  const db = createDb();
  try {
    const { ui, rows, fetch } = await openStudio(db, { newDraft: true });
    expect(rows.textContent).toBe("Save the Section first to load matching Offers.");
    expect(ui.api.collectOwners()).toEqual([]);
    expect(ui.collectSection().answer_maps).toEqual([]);
    expect(fetch.mock.calls.some(([url, init]) => url.endsWith("/offers") || init?.method === "PATCH")).toBe(false);
  } finally { db.close(); }
});

describe.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("W0 Credit Score with two mapped offers", () => {
  let sql: string;
  let db: SqliteDb & Pick<DatabaseSync, "exec">;
  beforeAll(() => { sql = snapshotToSql(fileURLToPath(copy)); });
  beforeEach(() => {
    db = createDb() as typeof db;
    db.exec("PRAGMA foreign_keys = ON; BEGIN");
    db.exec(sql);
    db.exec("COMMIT");
  });
  afterEach(() => db.close());

  it("moves the original rows and button, shows the classic fields and values, and saves an untouched map byte for byte", async () => {
    const old = await openStudio(db, { classic: true });
    const studio = await openStudio(db);
    expect(studio.rows.innerHTML).toBe(old.rows.innerHTML);
    const selections = (where: typeof studio.rows) => where.querySelectorAll("[data-inspector-quickmap]").map(el => el.value);
    expect(selections(studio.rows)).toEqual(selections(old.rows));
    expect(selections(studio.rows).filter(Boolean).sort()).toEqual(["company.credit_score", "credit_score", "owners.0.credit_score"]);
    expect(studio.rows.textContent).toContain("Fundera - Tier 1");
    expect(studio.rows.textContent).toContain("CapFront - Tier 2");
    expect(studio.input.answer_maps[0]!.output_value_map).toMatchObject({ excellent_720: "Excellent (700+)" });
    expect(studio.input.answer_maps.at(-1)!.output_value_map).toMatchObject({ excellent_720: "Excellent (720+)" });
    const original = JSON.stringify(studio.input.answer_maps);
    expect(JSON.stringify(old.ui.collectSection().answer_maps)).toBe(original);
    expect(JSON.stringify(studio.ui.collectSection().answer_maps)).toBe(original);
    expect(studio.ui.api.collectOwners()).toEqual([]);
    const writes = db.prepare("SELECT total_changes() AS writes");
    const before = writes.get();
    // R1-b2 ruling: an untouched Save is disabled and sends nothing (the map above is collected byte for byte).
    const saveButton = studio.document.getElementById("lg-section-save")!;
    expect(saveButton.disabled).toBe(true);
    saveButton.click();
    await new Promise(resolve => setImmediate(resolve));
    expect(studio.patches).toEqual([]);
    expect(writes.get()).toEqual(before);
  });

  it("opens the Mapping drawer without admitting a section edit or dropping answer_maps from the PATCH", async () => {
    const { ui, input, button, document, save, patches } = await openStudio(db);
    const before = storedMaps(db);
    button.click();
    expect(document.querySelector('[data-studio-drawer-tab="mapping"]')!.focused).toBe(true);
    expect(document.querySelector('[data-studio-drawer-panel="mapping"]')!.hidden).toBe(false);
    const changes = ui.api.collectOwners();
    // R1-b2 ruling: opening the drawer is not an edit, so Save stays disabled and sends nothing.
    const saveButton = document.getElementById("lg-section-save")!;
    expect(saveButton.disabled).toBe(true);
    saveButton.click();
    await new Promise(resolve => setImmediate(resolve));
    expect(patches).toEqual([]);
    // A real edit sends only its own column, so the stored answer_maps are never dropped or rewritten.
    const name = document.getElementById("lg-section-name")!;
    name.value = "Credit Score renamed";
    name.fire("input");
    const body = await save();
    expect(body).toEqual({ section_name: "Credit Score renamed" });
    expect(ui.collectSection().answer_maps).toEqual(input.answer_maps);
    expect(changes).toEqual([]);
    expect(storedMaps(db)).toEqual(before);
  });

  it.each([
    ["replace", "company.industry"], ["remove", ""],
  ] as const)("%s one Fundera destination through its picker and PATCH exactly that edge", async (_action, path) => {
    const old = await openStudio(db, { classic: true });
    const studio = await openStudio(db);
    const before = storedMaps(db);
    const sectionContent = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?");
    const contentBefore = sectionContent.get(publicId);
    const oldPath = "company.credit_score";
    for (const editor of [old, studio]) pickFunderaField(editor.rows, oldPath, path);
    const expected = old.ui.collectSection().answer_maps;
    expect(expected).toHaveLength(path ? 3 : 2);
    const surviving = studio.input.answer_maps.filter(edge => edge.offer_payload_field_path !== oldPath);
    expect(expected.slice(0, 2)).toEqual(surviving);
    if (path) expect(expected[2]).toMatchObject({ offer_id: 5, offer_payload_field_path: path,
      output_value_map: studio.input.answer_maps[0]!.output_value_map });
    expect(studio.ui.api.studio.state().answer_maps).toEqual(expected);
    const changes = studio.ui.api.collectOwners();
    const body = await studio.save();
    // contract red line 8, L3-INT6-1. Editing a destination submits only the mappings.
    expect(body).toEqual({ answer_maps: expected });
    expect(sectionContent.get(publicId)).toEqual(contentBefore);
    const selectedOffers = db.prepare(
      "SELECT offer_id FROM leadgen_section_available_offers WHERE section_id = 19 AND selected = 1 ORDER BY offer_id",
    ).all();
    expect(selectedOffers).toEqual(studio.input.selected_offers.map(offer_id => ({ offer_id })));
    expect(changes.map(change => [change.owner, change.paths])).toEqual([["section", ["answer_maps"]]]);
    expect(changes[0]!.record.answer_maps).toEqual(expected);
    const stored = storedMaps(db);
    expect(stored.filter(edge => edge.offer_payload_field_path !== path)).toEqual(before.filter(edge => edge.offer_payload_field_path !== oldPath));
    if (path) expect(stored.find(edge => edge.offer_payload_field_path === path)).toMatchObject({
      offer_id: 5, output_value_map_json: before[0]!.output_value_map_json,
    });
    const payload = await call(db, "POST", route + "/validate-payload", {
      offers: [5], answers: { field_mrumft0a_kks3: "excellent_720" },
    });
    expect(payload.status).toBe(200);
    const [offer] = payload.json.offers as { payload: { company?: Record<string, unknown> } }[];
    expect(offer!.payload.company?.credit_score).toBeUndefined();
    if (path) expect(offer!.payload.company?.industry).toBe("Excellent (700+)");
  });

  it("saves a field replacement followed by a sibling removal without another click in the widget", async () => {
    const old = await openStudio(db, { classic: true });
    const studio = await openStudio(db);
    for (const editor of [old, studio]) {
      pickFunderaField(editor.rows, "company.credit_score", "company.industry");
      pickFunderaField(editor.rows, "owners.0.credit_score", "");
    }
    const expected = old.ui.collectSection().answer_maps;
    expect(expected.map(edge => edge.offer_payload_field_path)).toEqual(["credit_score", "company.industry"]);
    expect(studio.ui.api.studio.state().answer_maps).toEqual(expected);
    const changes = studio.ui.api.collectOwners();
    const body = await studio.save();
    expect(body).toEqual({ answer_maps: expected }); // contract red line 8, L3-INT6-1
    expect(changes.map(change => [change.owner, change.paths])).toEqual([["section", ["answer_maps"]]]);
    expect(changes[0]!.record.answer_maps).toEqual(expected);
    expect(storedMaps(db).map(edge => edge.offer_payload_field_path)).toEqual(["credit_score", "company.industry"]);
    const reloaded = await call(db, "GET", route);
    expect(reloaded.status).toBe(200);
    expect(reloaded.json.answer_maps).toMatchObject(expected);
  });

  it("displays the existing missing internal field message without adding or removing any mapping", async () => {
    db.prepare("UPDATE leadgen_sections SET content_json = json_remove(content_json, '$.components[2].internal_field') WHERE id = 19").run();
    const before = storedMaps(db);
    const { ui, input, rows, patches } = await openStudio(db);
    expect(rows.textContent).toBe("Give this component an internal field to map it to Offers.");
    expect(ui.api.collectOwners()).toEqual([]);
    expect(JSON.stringify(ui.collectSection().answer_maps)).toBe(JSON.stringify(input.answer_maps));
    expect(patches).toEqual([]);
    expect(storedMaps(db)).toEqual(before);
  });
});
