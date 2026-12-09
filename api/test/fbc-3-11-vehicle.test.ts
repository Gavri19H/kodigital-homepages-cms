import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument } from "./helpers/mini-dom";

const sourceControl = "part-car/content/answers-come-from";
const roots = ["[data-vehicle-source-wrap]", "[data-vehicle-choices-wrap]"];
const owns = [
  "props.choice_source", "props.vehicle_asks", "props.vehicle_make_field", "props.vehicle_year_field",
  "props.vehicle_featured_makes", "props.vehicle_year_cards", "props.vehicle_other_label",
];
const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const checkedInCopy = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
type Row = Partial<Omit<StudioSectionView, "content" | "address_validation_enabled">> & {
  id: number; public_id: string; content_json: string; address_validation_enabled?: number;
};
const rows: Row[] = JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : checkedInCopy, "utf8"));

function sectionRow(id: number): Row {
  const row = rows.find(item => item.id === id);
  if (!row) throw new Error(`Missing copied section ${id}`);
  return row;
}

beforeAll(() => {
  const renderInspector = engine.renderInspectorV2;
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => renderInspector(ctx, { entries: ["part-car"] }));
  // L3-06 owns the catalogue binding and routing. Prefer its definitions when present.
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{
    lane: "3", entries: ["part-car"], pending: [], bindings: {
      [sourceControl]: { kind: "widget", widget: "vehicle", config: { use: "vehicle" }, covers: [sourceControl], owns },
    },
  }, ...specs.SPEC_FILES]);
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{
    "ButtonAnswerGroup?props.choice_source=vehicle": "part-car",
    "ImageCardAnswerGrid?props.choice_source=vehicle": "part-car",
    "DropdownQuestion?props.choice_source=vehicle": "part-car",
  }, ...specs.TYPE_MAPS]);
});
afterAll(() => { vi.restoreAllMocks(); });

interface Island {
  api: {
    studio: { select(id: string): void; selected(): LeadgenComponentNode };
    collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
    changes(): { path: string }[];
  };
  prefill: (node: LeadgenComponentNode) => boolean;
  collectSection(): { content_json: string };
}

async function openVehicle(sectionId: number, questionId: string) {
  const row = sectionRow(sectionId);
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const stored = content.components.find(node => node.question_id === questionId)!;
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: row.section_name ?? "Car", activity: row.activity ?? "Insurance",
    vertical: row.vertical ?? "Car", status: row.status ?? "active", headline_text: row.headline_text ?? "Your car",
    subheadline_text: row.subheadline_text ?? null, address_validation_enabled: !!row.address_validation_enabled,
    continue_mode: row.continue_mode ?? "button", content,
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 1, required_mapped_total: 1, required_missing_total: 0,
  }, "", false, 0, false, [], { live: true, quoteId: null, sectionPublicId: row.public_id });
  const document = miniDocument('<html><body>' + html + '<script type="application/json" id="lg-section-data">'
    + JSON.stringify(view).replace(/</g, "\\u003c") + "</script></body></html>");
  const originalRoots = roots.map(selector => document.querySelector("[data-insp-legacy] " + selector)!);
  const vehicleApi = "/api/admin/leadgen/vehicles";
  const linksUrl = "/api/admin/leadgen/sections/" + row.public_id + "/vehicle-fields";
  const routes: Record<string, unknown> = {
    [vehicleApi + "/live"]: { snapshot: "test-list", make_count: 1, default_featured: [448],
      makes: [{ make_id: 448, name: "Toyota", slug: "toyota", logo_url: null }] },
    [vehicleApi + "/makes/448"]: { make_id: 448, name: "Toyota", years: [
      { year: 2023, models: [{ model_id: "m_1111111111", name: "Corolla" }] },
      { year: 2022, models: [{ model_id: "m_0123456789", name: "4Runner" }] },
    ] },
    [linksUrl]: { fields: [
      { asks: "make", field: "car_make", label: "Car make", section_public_id: sectionRow(55).public_id },
      { asks: "make", field: "car2_make", label: "Second car make", section_public_id: sectionRow(58).public_id },
      { asks: "year", field: "car_year", label: "Car year", section_public_id: sectionRow(56).public_id },
      { asks: "year", field: "car2_year", label: "Second car year", section_public_id: sectionRow(58).public_id },
    ] },
  };
  const fetch = vi.fn(async (url: string) => {
    if (!Object.hasOwn(routes, url)) throw new Error("Unexpected Studio request " + url);
    return Response.json(routes[url]);
  });

  // Use the shipped island through its event wiring. Start selection here so the
  // unrelated preview and canvas frame never need to load in the mini DOM.
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  if (firstPaint < 0) throw new Error("Missing Studio first paint");
  const island: Island = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
    prefillFeaturedMakes = spy(prefillFeaturedMakes);
    return { api: inspectorApi, prefill: prefillFeaturedMakes, collectSection: collectSection };
  }());`, { document, window: { location: { search: "?inspector=2" }, addEventListener() {} },
    fetch, URLSearchParams, spy: vi.fn, setTimeout: vi.fn(), clearTimeout: vi.fn() });
  island.api.studio.select(questionId);
  const slot = document.querySelector(`[data-insp-control="${sourceControl}"] [data-insp-widget-slot="vehicle"]`)!;
  const field = (selector: string) => slot.querySelector(selector)!;
  expect(slot.closest('[data-insp-entry="part-car"]')!.hidden).toBe(false);
  for (const root of originalRoots) {
    expect(root.parentNode === slot).toBe(true);
    expect(root.hidden).toBe(false);
  }
  await vi.waitFor(() => expect(field("[data-vehicle-live-line]").textContent).toContain("test-list"));
  return {
    ...island, field, fetch, linksUrl, stored, row,
    collect: () => island.api.collect(island.api.studio.selected()),
    paths: () => island.api.changes().map(edit => edit.path).sort(),
  };
}

it("wraps the Studio source controls and lookup as one direct-write vehicle editor", () => {
  expect(inspectorWidgets().find(def => def.id === "vehicle")).toEqual({
    id: "vehicle", lane: "3", owns,
    source: {
      kind: "legacy-dom", selector: roots[0], populate: "populateVehicleSource", collect: "",
      uses: { vehicle: { roots, populate: "populateVehicleSource", collect: "", direct: true } },
    },
  });
});

it.each([
  [55, "q_make", "ImageCardAnswerGrid", "make"],
  [56, "q_year", "ButtonAnswerGroup", "year"],
  [57, "q_model", "DropdownQuestion", "model"],
  [58, "q_make2", "DropdownQuestion", "make"],
  [58, "q_year2", "DropdownQuestion", "year"],
  [58, "q_model2", "DropdownQuestion", "model"],
] as const)("opens section %i %s (%s, %s) without a stored change", async (sectionId, id, type, asks) => {
  const ui = await openVehicle(sectionId, id);
  const props = ui.stored.props!;
  const cards = type !== "DropdownQuestion";
  expect([ui.stored.type, props.vehicle_asks]).toEqual([type, asks]);
  expect(ui.field('[data-set-choice-source="vehicle"]').getAttribute("aria-pressed")).toBe("true");
  expect(ui.field(`[data-set-vehicle-asks="${asks}"]`).getAttribute("aria-pressed")).toBe("true");
  expect(ui.field('[data-vehicle-link-wrap="make"]').hidden).toBe(asks === "make");
  expect(ui.field('[data-vehicle-link-wrap="year"]').hidden).toBe(asks !== "model");
  expect(ui.field("[data-vehicle-featured-wrap]").hidden).toBe(!(cards && asks === "make"));
  expect(ui.field("[data-vehicle-year-cards-wrap]").hidden).toBe(!(cards && asks === "year"));
  expect(ui.field("[data-vehicle-other-label-wrap]").hidden).toBe(!cards || asks === "model");
  expect(ui.field('[data-inspector-field="vehicle_other_label"]').value).toBe(props.vehicle_other_label);
  if (asks !== "make") {
    expect(ui.fetch.mock.calls.map(([url]) => url)).toContain(ui.linksUrl);
    expect(ui.field('[data-vehicle-link="make"]').value).toBe(props.vehicle_make_field);
  }
  if (asks === "model") expect(ui.field('[data-vehicle-link="year"]').value).toBe(props.vehicle_year_field);
  if (type === "ImageCardAnswerGrid") {
    const featured = ui.field("[data-vehicle-featured-list]").querySelectorAll(".studio-vehicle-id");
    expect(featured.map(el => Number(el.textContent))).toEqual(props.vehicle_featured_makes);
  }
  if (type === "ButtonAnswerGroup") expect(ui.field("[data-vehicle-year-cards]").value).toBe(String(props.vehicle_year_cards));
  expect(ui.prefill).not.toHaveBeenCalled();
  expect(JSON.stringify(ui.api.studio.selected())).toBe(JSON.stringify(ui.stored));
  const result = ui.collect();
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(JSON.stringify(ui.stored));
  expect(ui.paths()).toEqual([]);
  expect(ui.collectSection().content_json).toBe(ui.row.content_json);
});

it("switches Year to Model, clears only the year settings, and saves the chosen Year link", async () => {
  const ui = await openVehicle(56, "q_year");
  const expectedSection: LeadgenSectionContent = JSON.parse(ui.row.content_json);
  const expectedYear = expectedSection.components.find(node => node.question_id === "q_year")!;
  const props = expectedYear.props!;
  ui.field('[data-set-vehicle-asks="model"]').click();
  props.vehicle_asks = "model";
  delete props.vehicle_year_cards;
  delete props.vehicle_other_label;
  expect(ui.collect()).toEqual({ changed: true, record: expectedYear });
  expect(ui.paths()).toEqual(["props.vehicle_asks", "props.vehicle_other_label", "props.vehicle_year_cards"]);

  expect(ui.field('[data-vehicle-link-wrap="year"]').hidden).toBe(false);
  const link = ui.field('[data-vehicle-link="year"]');
  link.value = "car2_year";
  link.fire("change");
  props.vehicle_year_field = "car2_year";
  expect(ui.paths()).toEqual(["props.vehicle_asks", "props.vehicle_other_label", "props.vehicle_year_cards", "props.vehicle_year_field"]);
  const saved = ui.collectSection().content_json;
  expect(saved).toBe(JSON.stringify(expectedSection));
  expect(validateSectionContent(JSON.parse(saved)).errors).toEqual([]);
});

it("keeps the edited featured order and Other label when switching the source away and back", async () => {
  const ui = await openVehicle(55, "q_make");
  const expected = structuredClone(ui.stored);
  const makes = expected.props!.vehicle_featured_makes as number[];
  const label = ui.field('[data-inspector-field="vehicle_other_label"]');
  ui.field('[data-vehicle-featured-index="0"][data-vehicle-featured-action="down"]').click();
  [makes[0], makes[1]] = [makes[1]!, makes[0]!];
  label.value = "See more makes";
  label.fire("input");
  expected.props!.vehicle_other_label = label.value;
  expect(ui.collect()).toEqual({ changed: true, record: expected });
  expect(ui.paths()).toEqual(["props.vehicle_featured_makes", "props.vehicle_other_label"]);

  ui.field('[data-set-choice-source="typed"]').click();
  expect(ui.field("[data-vehicle-settings]").hidden).toBe(true);
  const typed = structuredClone(ui.stored);
  for (const path of owns) delete typed.props![path.slice("props.".length)];
  expect(ui.collect()).toEqual({ changed: true, record: typed });
  ui.field('[data-set-choice-source="vehicle"]').click();
  expect(ui.field("[data-vehicle-settings]").hidden).toBe(false);
  expect(ui.collect().record).toEqual(expected);
  expect(ui.paths()).toEqual(["props.vehicle_featured_makes", "props.vehicle_other_label"]);
});

it("collects the chosen Make link and newest-year count from the Year buttons", async () => {
  const ui = await openVehicle(56, "q_year");
  const link = ui.field('[data-vehicle-link="make"]');
  link.value = "car2_make";
  link.fire("change");
  const years = ui.field("[data-vehicle-year-cards]");
  years.value = "4";
  years.fire("change");
  expect(ui.collect()).toEqual({ changed: true, record: {
    ...ui.stored, props: { ...ui.stored.props, vehicle_make_field: "car2_make", vehicle_year_cards: 4 },
  } });
  expect(ui.paths()).toEqual(["props.vehicle_make_field", "props.vehicle_year_cards"]);
});

it("looks up a make and its model years without saving the lookup as an edit", async () => {
  const ui = await openVehicle(57, "q_model");
  const lookup = ui.field("[data-vehicle-lookup]");
  lookup.value = "448";
  lookup.fire("change");
  await vi.waitFor(() => expect(ui.field("[data-vehicle-lookup-models]").textContent).toBe("Corolla"));
  expect(ui.field("[data-vehicle-lookup-name]").textContent).toBe("Toyota");
  const year = ui.field("[data-vehicle-lookup-year]");
  year.value = "2022";
  year.fire("change");
  expect(ui.field("[data-vehicle-lookup-models]").textContent).toBe("4Runner");
  expect(ui.collect().changed).toBe(false);
  expect(ui.paths()).toEqual([]);
  expect(ui.collectSection().content_json).toBe(ui.row.content_json);
});
