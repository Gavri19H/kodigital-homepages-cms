import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { showAsGroup } from "../src/admin/leadgen/dynamic/l7/show-as";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import * as engine from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import "../src/admin/leadgen/inspector/widgets/offer-map";
import admin from "../src/admin/router";
import { miniDocument, type MiniEvent, type MiniNode } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const entry = "part-choice";
const mapping = entry + "/action/where-the-answer-goes";
const raw = entry + "/content/advanced/raw-part-data";
const publicId = "lgs_00000000000000000000000036";
const detail = "/api/admin/leadgen/sections/" + publicId;
const part = { type: "ButtonAnswerGroup", question_id: "q_kind", internal_field: "kind",
  choices: [{ value: "one", label: "One" }, { value: "two", label: "Two" }] };
let db: SqliteDb;

beforeEach(() => {
  db = createDb();
  db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, 'Choice', 'quote_funnel', 'life', 'Choose one', ?)`).run(publicId, JSON.stringify({ components: [part] }));
  // Exercise the L3-21 binding on the served panel before that lane installs it.
  const render = engine.renderInspectorV2;
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => render(ctx, { entries: [entry] }));
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{ ButtonAnswerGroup: entry }]);
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "3", entries: [entry], pending: [], bindings: {
    [mapping]: { kind: "widget", widget: "offer-map", owner: "section", covers: [mapping],
      owns: ["answer_maps"], config: { use: "offer-map" } },
    [raw]: { kind: "widget", widget: "advanced", covers: [raw], owns: ["props", "layout", "conditional"] },
  } }]);
});
afterEach(() => { vi.restoreAllMocks(); db.close(); });

type SectionRecord = { answer_maps: { internal_field: string }[]; display_mode?: string };
interface Island {
  api: {
    studio: { state(): SectionRecord | null; select(id: string): void };
    records(owner: string, provider: object): void;
    collectOwners(): unknown[];
    onInput(id: string): void;
  };
  read(): SectionRecord | null;
}

async function openStudio(classicGroup = false) {
  vi.spyOn(slots, "dynInspectorGroups").mockReturnValue(classicGroup ? [showAsGroup] : []);
  const document = miniDocument(await page(db, "/admin/leadgen/sections/" + publicId + "/edit?inspector=2"));
  const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, env(db)));
  const save = document.getElementById("lg-section-save")!;
  const clicks = new EventTarget();
  save.addEventListener = (type, listener, capture = false) => {
    clicks.addEventListener(type, event => listener.call(save, event as unknown as MiniEvent), capture);
  };
  // Install the real Studio providers, widgets and Save listeners. First paint starts unrelated preview and offer requests.
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  const start = script.indexOf("(function () {\n  var dataEl =");
  const end = script.indexOf("  // --- first paint", start);
  if (start < 0 || end < 0) throw new Error("Missing Studio bootstrap");
  // FULL-FK (ruling C-25): the page's widget chunk file runs first, as in the browser.
  const chunk = await servedWidgetChunk(document, env(db));
  const island: Island = runInNewContext(chunk + "\n" + script.slice(start, end) + "return { api: inspectorApi, read: sectionProvider.read }; }());", {
    // L9b-10 build-checklist reads location with URL at Studio load (L1-INT6-1)
    document, fetch, URL, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(),
    window: { location: { search: "?inspector=2", href: "https://admin.test/admin/leadgen/sections/s/edit?inspector=2" }, addEventListener() {} },
  });
  return { ...island, document, fetch, clickSave: () => clicks.dispatchEvent(new Event("click")) };
}

it.each([false, true])("opens the section-owned widget and blocks an invalid Save without a request (classic section group %s)", async classicGroup => {
  if (classicGroup) db.prepare("UPDATE leadgen_sections SET display_mode = 'popup' WHERE public_id = ?").run(publicId);
  const { api, document, fetch, read, clickSave } = await openStudio(classicGroup);
  const maps = api.studio.state()!.answer_maps;
  maps.push({ internal_field: "unsaved_destination" });
  api.studio.select(part.question_id);
  const slot = document.querySelector(`[data-insp-control="${mapping}"] [data-insp-widget-slot="offer-map"]`)!;
  expect(slot.querySelector("[data-studio-inspector-mapping]")).not.toBeNull();
  expect(read()!.answer_maps).toBe(maps);
  if (classicGroup) expect(read()!.display_mode).toBe("popup");
  else expect(read()).not.toHaveProperty("display_mode");
  expect(api.collectOwners()).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();

  const rawSlot = document.querySelector(`[data-insp-control="${raw}"] [data-insp-widget-slot]`)! as MiniNode & {
    inspectorCollectRaw(): void;
  };
  vi.spyOn(rawSlot, "inspectorCollectRaw").mockImplementation(() => { throw new Error("Incomplete edit."); });
  api.onInput(raw);
  clickSave();
  expect(document.getElementById("lg-section-error")!.textContent).toBe("Could not save “Raw part data”. Incomplete edit.");
  expect(api.studio.state()!.answer_maps).toEqual([{ internal_field: "unsaved_destination" }]);
  expect(fetch).not.toHaveBeenCalled();
});

it("shares one section GET when Studio has no loaded record", async () => {
  db.prepare("UPDATE leadgen_sections SET display_mode = 'popup' WHERE public_id = ?").run(publicId);
  const { api, fetch, read } = await openStudio();
  vi.spyOn(api.studio, "state").mockReturnValue(null);
  const timing = { mode: "timer", seconds: 3 };
  db.prepare("UPDATE leadgen_sections SET display_mode = NULL, continue_timing_json = ? WHERE public_id = ?")
    .run(JSON.stringify(timing), publicId);
  expect(fetch).not.toHaveBeenCalled();
  expect(read()).toBeNull();
  expect(read()).toBeNull();
  await vi.waitFor(() => expect(read()).toMatchObject({ continue_timing: timing }));
  expect(read()).not.toHaveProperty("display_mode");
  expect(fetch.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([[detail, "GET"]]);
});

it("keeps the open Studio record when a fallback GET finishes after Studio becomes available", async () => {
  const { api, fetch, read } = await openStudio();
  db.prepare("UPDATE leadgen_sections SET display_mode = 'popup' WHERE public_id = ?").run(publicId);
  const registered = vi.spyOn(api, "records");
  vi.spyOn(api.studio, "state").mockReturnValueOnce(null);
  expect(read()).toBeNull();
  expect(read()).not.toHaveProperty("display_mode");
  await vi.waitFor(() => expect(registered).toHaveBeenCalledWith("section", expect.any(Object)));
  expect(read()).not.toHaveProperty("display_mode");
  expect(fetch).toHaveBeenCalledOnce();
});
