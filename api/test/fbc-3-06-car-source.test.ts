import { existsSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, seededNewSectionContent, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import type { VehicleLinkField } from "../src/admin/leadgen/vehicles-handlers";
import * as vehicleStore from "../src/leadgen/vehicles/store";
import { flattenComponents, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument } from "./helpers/mini-dom";
import { equipPanel } from "./helpers/compact-panel-dom";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";

// contract K5a-01, L3-INT6-1. Studio validates the answer order seeded on new Buttons.
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });

const sourceEntries = ["part-choice", "part-picture-answers", "part-dropdown", "part-car"];
const vehicleList = {
  snapshot: "2026-10-05", makes: [{ make_id: 448, name: "Toyota", slug: "toyota" }], default_featured: [448],
};
const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
type SectionRow = Omit<StudioSectionView, "content" | "address_validation_enabled" | "public_id"> & {
  id: number; public_id: string; content_json: string; address_validation_enabled: number;
};
const sectionsFile = new URL("sections.json", copy);
const rows: SectionRow[] = existsSync(sectionsFile) ? JSON.parse(readFileSync(sectionsFile, "utf8")) : [];
const carParts = rows.flatMap(row => {
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  return flattenComponents(content.components).filter(node => node.props?.choice_source === "vehicle")
    .map(node => ({ section: row.id, question: node.question_id, row, node }));
});

function copiedView(row: SectionRow): StudioSectionView {
  const { public_id, section_name, status, activity, vertical, headline_text, subheadline_text, continue_mode } = row;
  return {
    public_id, section_name, status, activity, vertical, headline_text, subheadline_text, continue_mode,
    address_validation_enabled: !!row.address_validation_enabled, content: JSON.parse(row.content_json),
  };
}

beforeAll(() => {
  // Limit the mini DOM to the four entries under test and the Section view, which holds the title field since P07 M2. Both sides use the shipped bindings and type map.
  const render = engine.renderInspectorV2;
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => render(ctx, { entries: [...sourceEntries, "section-settings"] }));
});
afterAll(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

interface StudioIsland {
  api: {
    studio: {
      insert(type: string, target: { where: "end" }): LeadgenComponentNode;
      select(id: string): void;
      selected(): LeadgenComponentNode;
    };
    collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
    changes(): unknown[];
  };
  collectSection(): { content_json: string };
}

function openStudio(view: StudioSectionView, fields: VehicleLinkField[] = []) {
  const ctx = { live: !!view.public_id, sectionPublicId: view.public_id, quoteId: null };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0, required_missing_total: 0,
  }, "", false, 0, false, [], ctx);
  const data = JSON.stringify(view).replace(/</g, "\\u003c");
  const document = miniDocument(`<html><body>${html}<script type="application/json" id="lg-section-data">${data}</script></body></html>`);
  equipPanel(document);
  const fetch = vi.fn(async (url: string) => {
    if (url === "/api/admin/leadgen/vehicles/live") return Response.json({
      ...vehicleList, make_count: vehicleList.makes.length,
    });
    if (url === `/api/admin/leadgen/sections/${view.public_id}/vehicle-fields`) return Response.json({ fields });
    throw new Error("Unexpected Studio request " + url);
  });
  // Keep Studio's actual selection, events and save collector. Omit the initial canvas/preview paint.
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(firstPaint).toBeGreaterThan(0);
  const island: StudioIsland = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint)
    + "return { api: inspectorApi, collectSection: collectSection }; }());", {
    document, fetch, URLSearchParams, Event, window: { location: { search: "?inspector=2" }, addEventListener() {},
      matchMedia: (media: string) => Object.assign(new EventTarget(), { media, matches: false }) },
    setTimeout() {}, clearTimeout() {},
  });
  function sourceSlot(entry: string) {
    const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
    expect(panel.hidden).toBe(false);
    return panel.querySelector(`[data-insp-control="${entry}/content/answers-come-from"] [data-insp-widget-slot="vehicle"]`)!;
  }
  return { ...island, sourceSlot, document };
}

it("binds the four Answers come from controls and covers all eight car settings with the vehicle widget", () => {
  const widget = inspectorWidgets().find(def => def.id === "vehicle")!;
  // contract part-car Content, L3-INT6-1
  const carSettings = engine.allControlsOf(["part-car"]).filter(id => id.startsWith("part-car/content/")
    && !id.startsWith("part-car/content/advanced/") && id !== "part-car/content/answers-come-from");
  expect(carSettings).toHaveLength(8);
  for (const entry of sourceEntries) {
    const id = entry + "/content/answers-come-from";
    const covers = entry === "part-car" ? [id, ...carSettings] : [id];
    expect(spec.bindings[id]).toMatchObject({ kind: "widget", widget: "vehicle", config: { use: "vehicle" }, owns: widget.owns, covers });
    for (const control of covers) {
      expect(spec.pending).not.toContain(control);
      expect(spec.pendingReasons?.[control]).toBeUndefined();
    }
  }
});

it("routes all five supported vehicle types and preserves their ordinary question entries", () => {
  const ordinary = {
    ButtonAnswerGroup: "part-choice", IconCardAnswerGrid: "part-choice", ImageCardAnswerGrid: "part-picture-answers",
    DropdownQuestion: "part-dropdown", SearchableDropdownQuestion: "part-dropdown",
  };
  for (const [type, entry] of Object.entries(ordinary)) {
    expect(engine.entryForNode({ type, props: { choice_source: "vehicle" } })).toBe("part-car");
    expect(engine.entryForNode({ type })).toBe(entry);
    expect(engine.entryForNode({ type, props: { choice_source: "typed", vehicle_asks: "make" } })).toBe(entry);
  }
  expect(engine.entryForNode({ type: "TwoButtonYesNo", props: { choice_source: "vehicle" } })).toBe("part-yes-no");
});

describe.skipIf(!existsSync(sectionsFile) && process.env.REQUIRE_LIVE_COPY !== "1")("W0 car insurance sections", () => {
  let db: SqliteDb;
  beforeAll(() => {
    const sqlite = createDb() as SqliteDb & Pick<DatabaseSync, "exec">;
    db = sqlite;
    sqlite.exec("BEGIN");
    sqlite.exec(snapshotToSql(fileURLToPath(copy)));
    sqlite.exec("COMMIT");
  });
  afterAll(() => db.close());

  it("finds six vehicle-source parts in the copied sections", () => {
    expect(carParts).toHaveLength(6);
  });

  it.each(carParts)("opens S$section $question with its saved source and collects the original section bytes", async ({ row, node }) => {
    const reply = await call(db, "GET", `/api/admin/leadgen/sections/${row.public_id}/vehicle-fields`);
    expect(reply.status).toBe(200);
    const fields = reply.json.fields as VehicleLinkField[];
    const ui = openStudio(copiedView(row), fields);
    expect(engine.entryForNode(node)).toBe("part-car");
    ui.api.studio.select(node.question_id);
    const slot = ui.sourceSlot("part-car");
    const props = node.props!;
    expect(slot.querySelector('[data-set-choice-source="vehicle"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(slot.querySelector(`[data-set-vehicle-asks="${props.vehicle_asks}"]`)?.getAttribute("aria-pressed")).toBe("true");
    await vi.waitFor(() => expect(slot.querySelector("[data-vehicle-live-line]")?.textContent).toContain(vehicleList.snapshot));
    for (const asks of ["make", "year"] as const) {
      const link = props[`vehicle_${asks}_field`];
      if (link === undefined) continue;
      expect(fields).toContainEqual(expect.objectContaining({ asks, field: link }));
      expect(slot.querySelector(`[data-vehicle-link="${asks}"]`)?.value).toBe(link);
    }
    const edit = ui.api.collect(ui.api.studio.selected());
    expect(edit.changed).toBe(false);
    expect(JSON.stringify(edit.record)).toBe(JSON.stringify(node));
    expect(ui.api.changes()).toEqual([]);
    expect(ui.collectSection().content_json).toBe(row.content_json);
  });

  it("edits S56's year-card count from its catalogue row through the vehicle widget", () => {
    const { row, node } = carParts.find(part => part.section === 56 && part.question === "q_year")!;
    const ui = openStudio(copiedView(row));
    ui.api.studio.select(node.question_id);
    const id = "part-car/content/show-the-newest-years-as-cards";
    // contract part-car Content / Show the newest years as cards, L3-INT6-1
    const rowControl = ui.document.querySelector(`[data-insp-control="${id}"]`)!;
    expect(rowControl.getAttribute("data-insp-covered-by")).toBe("part-car/content/answers-come-from");
    expect(rowControl.hasAttribute("aria-disabled")).toBe(false);
    const input = rowControl.querySelector('input[type="number"]')!;
    expect(input.disabled).toBe(false);
    expect(input.closest("[hidden]")).toBeNull();
    expect(input.value).toBe("12");
    // Deliver the catalogue row's forwarded DOM event to the Studio widget's real listener.
    const widgetInput = ui.sourceSlot("part-car").querySelector("[data-vehicle-year-cards]")!;
    Object.assign(widgetInput, { dispatchEvent: (event: Event) => !widgetInput.fire(event.type).defaultPrevented });
    input.value = "4";
    input.fire("change");
    expect(widgetInput.value).toBe("4");
    const saved: LeadgenSectionContent = JSON.parse(ui.collectSection().content_json);
    const edited = flattenComponents(saved.components).find(part => part.question_id === node.question_id)!;
    expect(edited).toEqual({ ...node, props: { ...node.props, vehicle_year_cards: 4 } });
    expect(validateSectionContent(saved)).toMatchObject({ ok: true, errors: [] });
  });
});

it("picks the car database on new Buttons and saves the collected section", async () => {
  const ui = openStudio({
    public_id: null, section_name: "Vehicle source", activity: "quote_funnel", vertical: "auto", status: "draft",
    headline_text: "Choose a make", subheadline_text: null, continue_mode: "button",
    address_validation_enabled: false, content: seededNewSectionContent(),
  });
  const buttons = ui.api.studio.insert("ButtonAnswerGroup", { where: "end" });
  const original = structuredClone(buttons);
  ui.api.studio.select(buttons.question_id);
  const slot = ui.sourceSlot("part-choice");
  expect(slot.querySelector('[data-set-choice-source="typed"]')?.getAttribute("aria-pressed")).toBe("true");
  slot.querySelector('[data-set-choice-source="vehicle"]')!.click();
  await vi.waitFor(() => expect(ui.api.studio.selected().props?.vehicle_featured_makes).toEqual([448]));
  const body = ui.collectSection();
  const saved: LeadgenSectionContent = JSON.parse(body.content_json);
  const part = saved.components.find(node => node.question_id === buttons.question_id)!;
  expect(part.props?.dyn).toMatchObject({ answer_order: { order: "as_listed" } });
  expect(part).toEqual({
    ...original, props: { ...original.props, choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [448] },
  });
  expect(validateSectionContent(saved)).toMatchObject({ ok: true, errors: [] });
  expect(engine.entryForNode(part)).toBe("part-car");
  const db = createDb();
  try {
    // The save handler renders the stored HTML from the same vehicle list the picker used.
    vi.spyOn(vehicleStore, "loadVehicleRenderData").mockResolvedValueOnce({ ...vehicleList, logos: {}, sample: null });
    const created = await call(db, "POST", "/api/admin/leadgen/sections", body);
    expect(created.status, JSON.stringify(created.json.fields)).toBe(201);
  } finally { db.close(); }
});
