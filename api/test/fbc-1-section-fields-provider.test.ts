import { existsSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import * as engine from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { ScalarBinding, SpecFile } from "../src/admin/leadgen/inspector/types";
import admin from "../src/admin/router";
import { validateSection } from "../src/leadgen/sections";
import type { KeyDef } from "../src/public/leadgen/dynamic/keys";
import { sectionVarsField } from "../src/public/leadgen/dynamic/l1/section-vars";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
// L2-19's first five distinct active sections, ordered by placement on the published W0 variants.
const ids = [13, 15, 26, 38, 55];
const outline = "fn-outline", settings = "section-settings";
const name = outline + "/section/section-name";
const activity = outline + "/section/activity";
const vertical = outline + "/section/vertical";
const columns = settings + "/colours/answers-per-row-on-this-section";
const gap = settings + "/colours/gap-between-answers-on-this-section";
function scalar(path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "section", path, key: "existing:" + path, ...options };
}
// The binding lane installs these controls after the provider and rule 4 land.
const bindings = {
  [name]: scalar("section_name", { absentOption: "" }), [activity]: scalar("activity"), [vertical]: scalar("vertical"),
  [columns]: scalar("design_overrides.columnsDefault", { number: { min: 1, max: 5 }, absentOption: "Funnel default" }),
  [gap]: scalar("design_overrides.gapDefault", { seed: { value: "m" }, absentOption: "Funnel default" }),
};
const spec: SpecFile = { lane: "2", entries: [outline, settings], bindings, pending: [] };
const catalogue = CATALOGUE.filter(entry => spec.entries.includes(entry.id)).map(entry =>
  ({ ...entry, controls: entry.controls.filter(control => Object.hasOwn(bindings, control.id)) }));
function problems(row: LeadgenSectionRow, probes = bindings, keys: KeyDef[] = []) {
  return checkConformance({ catalogue, specs: [{ ...spec, bindings: probes }], keys, widgets: [], liveSections: [row] });
}

type Fields = Record<string, unknown>;
interface Island {
  api: {
    populate(entry: string, part: Fields): void;
    collectOwners(): { owner: string; paths: string[] }[];
    studio: { state(): { content: { components: Fields[] } }; draftSection(): Fields };
  };
  provider: { read(): Fields; write(record: Fields, paths: string[]): void };
  submit(url: string, options: RequestInit): Promise<Response>;
}

describe.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("Studio section fields on the five L2-19 W0 rows", () => {
  let rows: LeadgenSectionRow[], db: SqliteDb & Pick<DatabaseSync, "exec">, snapshot: string;
  beforeAll(() => {
    const all: LeadgenSectionRow[] = JSON.parse(readFileSync(copy, "utf8"));
    rows = ids.map(id => all.find(row => row.id === id)!);
    snapshot = snapshotToSql(fileURLToPath(new URL(".", copy)));
  });
  beforeEach(() => {
    db = createDb() as typeof db;
    // Exercise section fields in isolation from the offers assigned to their source funnels.
    const keys = Object.keys(rows[0]!);
    const insert = db.prepare(`INSERT INTO leadgen_sections (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`);
    for (const row of rows) insert.run(...keys.map(key => row[key as keyof LeadgenSectionRow]));
    vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([spec]);
    const render = engine.renderInspectorV2;
    vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => render(ctx, { entries: spec.entries }));
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); db.close(); });

  async function open(row: LeadgenSectionRow) {
    const url = "/api/admin/leadgen/sections/" + row.public_id;
    const document = miniDocument(await page(db, "/admin/leadgen/sections/" + row.public_id + "/edit?inspector=2"));
    const script = document.querySelectorAll("script").at(-1)!.textContent;
    const start = script.indexOf("(function () {\n  var dataEl =");
    const end = script.indexOf("  // --- first paint", start);
    if (start < 0 || end < 0) throw new Error("Missing Studio bootstrap");
    const localEnv = env(db);
    // The W0 vehicle section has no vehicle catalogue in the local media bucket.
    Object.assign(localEnv.MEDIA, { get: async () => null });
    const fetch = vi.fn((path: string, init: RequestInit) => admin.request(path, init, localEnv));
    const ui: Island = runInNewContext(script.slice(start, end) +
      "populateSectionOverrides(); return { api: inspectorApi, provider: sectionProvider, submit: submitInspectorSection }; }());", {
      // L9b-10 build-checklist reads location with URL at Studio load (L1-INT6-1)
      document, fetch, URL, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(),
      window: { location: { search: "?inspector=2", href: "https://admin.test/admin/leadgen/sections/s/edit?inspector=2" }, addEventListener() {} },
    });
    const part = ui.api.studio.state().content.components[0]!;
    const panel = (entry: string) => ui.api.populate(entry, part);
    function input(id: string) {
      return document.querySelector(`[data-insp-control="${id}"] [data-insp-input]`)!;
    }
    function edit(id: string, value: string) {
      const field = input(id);
      // Supply the picker choice for the proposed binding before lane 2 wires its list.
      if (field.tagName === "SELECT" && !field.querySelectorAll("option").some(option => option.value === value)) {
        const option = document.createElement("option");
        option.value = value;
        field.appendChild(option);
      }
      field.value = value;
      field.fire("input");
    }
    const save = () => ui.submit(url, { method: "PATCH", headers: { "Content-Type": "application/json" } });
    const writes = () => fetch.mock.calls.filter(([, init]) => init?.method && init.method !== "GET");
    const patch = () => JSON.parse(String(writes().at(-1)![1].body));
    // The page opens on its Section view a moment after it loads. Wait for that, as a person does.
    await new Promise(resolve => setImmediate(resolve));
    return { ...ui, panel, input, edit, save, patch, writes, document };
  }

  it.each(ids)("opens section %i without a write and persists its Outline and layout edits", async id => {
    // Keep the original offers, answer mappings and linked funnels throughout.
    db.exec(snapshot);
    const row = rows.find(section => section.id === id)!;
    const count = db.prepare("SELECT total_changes() AS writes");
    const before = count.get();
    const ui = await open(row);
    const write = vi.spyOn(ui.provider, "write");
    ui.panel(outline);
    expect([name, activity, vertical].map(key => ui.input(key).value)).toEqual([row.section_name, row.activity, row.vertical]);
    expect(ui.provider.read()).not.toHaveProperty("content_json");
    ui.panel(settings);
    expect(ui.api.collectOwners()).toEqual([]);
    expect((await ui.save()).status).toBe(200);
    expect(write).not.toHaveBeenCalled();
    expect(ui.writes()).toEqual([]);
    expect(count.get()).toEqual(before);

    ui.panel(outline);
    const newName = row.section_name + " edited";
    ui.edit(name, newName);
    expect((await ui.save()).status).toBe(200);
    expect(ui.patch()).toEqual({ section_name: newName });
    ui.panel(settings);
    ui.edit(columns, "3");
    ui.edit(gap, "l");
    expect((await ui.save()).status).toBe(200);
    const overrides = { columnsDefault: 3, gapDefault: "l" };
    expect(ui.patch()).toEqual({ design_overrides: overrides });
    const stored = db.prepare("SELECT section_name, design_overrides_json, section_mapping_version FROM leadgen_sections WHERE id = ?")
      .get(id) as Pick<LeadgenSectionRow, "section_name" | "design_overrides_json" | "section_mapping_version">;
    expect(stored.section_name).toBe(newName);
    expect(JSON.parse(stored.design_overrides_json!)).toEqual(overrides);
    expect(stored.section_mapping_version).toBe(row.section_mapping_version);
  });

  it.each([
    [name, "section_name", "Edited name"], [activity, "activity", "Walking"], [vertical, "vertical", "Fitness"],
  ])("persists only the selected Outline field %s through the real PATCH", async (id, path, value) => {
    const row = rows[0]!;
    const ui = await open(row);
    ui.panel(outline);
    ui.edit(id, value);
    expect(ui.api.collectOwners()).toMatchObject([{ owner: "section", paths: [path] }]);
    const draft = ui.api.studio.draftSection();
    expect((await ui.save()).status).toBe(200);
    expect(ui.patch()).toEqual({ [path]: value });
    expect(db.prepare("SELECT section_name, activity, vertical, content_json, design_overrides_json FROM leadgen_sections WHERE id = ?")
      .get(row.id)).toEqual({ section_name: row.section_name, activity: row.activity, vertical: row.vertical,
      content_json: row.content_json, design_overrides_json: row.design_overrides_json, [path]: value });
    expect(draft[path]).toBe(value);
    expect(ui.api.collectOwners()).toEqual([]);
  });

  it("keeps a concurrent vertical change and includes a headline edited in the same Studio save", async () => {
    const row = rows[1]!;
    const ui = await open(row);
    ui.panel(outline);
    db.prepare("UPDATE leadgen_sections SET vertical = ? WHERE id = ?").run("New vertical", row.id);
    ui.document.getElementById("lg-section-headline")!.value = "Edited headline";
    ui.edit(name, "Edited name");
    expect((await ui.save()).status).toBe(200);
    expect(db.prepare("SELECT section_name, vertical, headline_text FROM leadgen_sections WHERE id = ?").get(row.id))
      .toEqual({ section_name: "Edited name", vertical: "New vertical", headline_text: "Edited headline" });
    expect(ui.patch()).toEqual({ section_name: "Edited name", headline_text: "Edited headline" });
    ui.edit(name, row.section_name);
    expect((await ui.save()).status).toBe(200);
    expect(ui.patch()).toEqual({ section_name: row.section_name });
  });

  it("preserves another Studio edit to a sibling when saving one design override", async () => {
    const row = rows[1]!;
    const palette = { text_primary: "brand_primary" };
    const saved = { columnsDefault: 2, gapDefault: "s", palette };
    db.prepare("UPDATE leadgen_sections SET design_overrides_json = ? WHERE id = ?").run(JSON.stringify(saved), row.id);
    const ui = await open(row);
    ui.panel(settings);
    expect(ui.input(columns).value).toBe("2");
    ui.edit(columns, "3");
    const other = { ...saved, gapDefault: "l" };
    ui.provider.write({ ...ui.provider.read(), design_overrides: other }, ["design_overrides.gapDefault"]);
    const draft = ui.api.studio.draftSection();
    expect((await ui.save()).status).toBe(200);
    const stored = db.prepare("SELECT design_overrides_json FROM leadgen_sections WHERE id = ?").get(row.id);
    expect(stored).toEqual({ design_overrides_json: JSON.stringify({ ...other, columnsDefault: 3 }) });
    expect(draft.design_overrides).toEqual({ ...other, columnsDefault: 3 });

    const drawerGap = ui.document.querySelector("[data-section-gap-default]")!;
    drawerGap.value = "s";
    drawerGap.fire("change");
    expect(ui.provider.read().design_overrides).toEqual({ ...saved, columnsDefault: 3 });
  });

  it.each(["   ", ""])("keeps a refused name %j pending and saves its correction", async value => {
    const row = rows[2]!;
    const ui = await open(row);
    ui.panel(outline);
    ui.edit(name, value);
    expect((await ui.save()).status).toBe(400);
    expect(ui.provider.read().section_name).toBe(row.section_name);
    expect(ui.api.collectOwners()).toMatchObject([{ paths: ["section_name"] }]);
    ui.edit(name, "Corrected");
    expect((await ui.save()).status).toBe(200);
    expect(ui.provider.read().section_name).toBe("Corrected");
    expect(ui.api.collectOwners()).toEqual([]);
  });

  it.each(ids)("runs rule 4 on the five proposed bindings against section %i", id => {
    const row = rows.find(section => section.id === id)!;
    expect(problems(row)).toEqual([]);
  });

  it("uses the save validator's reasons for invalid metadata and overrides and rejects unknown fields", () => {
    const row = { ...rows[0]!, design_overrides_json: '{"columnsDefault":2,"gapDefault":"m"}' };
    for (const [id, path, value] of [[name, "section_name", " "], [activity, "activity", false], [vertical, "vertical", 42],
      [columns, "design_overrides.columnsDefault", 6], [gap, "design_overrides.gapDefault", "url(x)"]] as const) {
      const field = path.split(".")[1];
      const input = field ? { ...row, design_overrides_json: { ...JSON.parse(row.design_overrides_json), [field]: value } }
        : { ...row, [path]: value };
      const reason = validateSection(input).errors[path];
      expect(reason).toBeTruthy();
      const probe = scalar(path, { presence: { on: value } });
      expect(problems(row, { ...bindings, [id]: probe })).toContainEqual(expect.objectContaining({
        check: 4, control: id, message: expect.stringContaining(reason!),
      }));
    }
    expect(problems(row, { ...bindings, [name]: scalar("public_id") })).toContainEqual(expect.objectContaining({
      check: 4, control: name, message: expect.stringContaining("Unknown section field"),
    }));
    const palette = (value: unknown) => ({ ...bindings, [gap]: scalar("design_overrides.palette", { presence: { on: value } }) });
    expect(problems(row, palette({ text_primary: "brand_primary" }))).toEqual([]);
    expect(problems(row, palette({ unknown: "brand_primary" }))).toContainEqual(expect.objectContaining({
      check: 4, control: gap, message: expect.stringContaining("theme colour role"),
    }));
  });

  it("matches the Studio's dyn prefix to the relative section key and runs its registered validator", () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    const row = rows[0]!;
    const key: KeyDef = { id: "section-test-key", record: "section", path: sectionVarsField.key, type: "object",
      owner: "1", status: "new", backs: [] };
    for (const [path, valid, invalid] of [
      ["dyn.vars_section", { spans: {} }, { spans: 1 }], ["dyn.vars_section.spans", {}, 1],
    ] as const) {
      const probe = (value: unknown) => ({ ...bindings, [gap]: scalar(path, { key: key.id, seed: { value } }) });
      expect(problems(row, probe(valid), [key])).toEqual([]);
      expect(problems(row, probe(invalid), [key])).toContainEqual(expect.objectContaining({
        check: 4, control: gap, message: expect.stringContaining("invalid_spans"),
      }));
    }
  });
});
