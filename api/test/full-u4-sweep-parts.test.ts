// FULL-U4 (parts sweep, fresh snapshot-3). The driven proofs are the Chromium runs in
// B/R6/FULL-U4 (b3b.mjs, b5.mjs, b6.mjs, l.mjs: fail-before on the old code, pass-after on both editor paths).
// B3b: Create account › Action › Show when › "+ Add condition" — the half-filled rule is a step, never a page error;
//      its reason leaves the page alert once the field is picked.
// B5:  Exit offer › Action › Claim does = a screen — the claim goes on to ONE next step (screen or pop-up).
// B6:  Amount › Kind of answer → another kind — the Amount-only setting (thousands separators) leaves with the kind.
// L:   Sections list — Edit / Create / pages / Back open the full editor by default. Classic
//      bytes unchanged (test/dyn-x5-flag-off-bytes).
import { existsSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import admin from "../src/admin/router";
import { LEADGEN_FIELD_ACCEPT_TYPE } from "../src/public/leadgen/components/content-schema";
import { inputLook } from "../src/public/leadgen/dynamic/l1/inputs";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

vi.setConfig({ testTimeout: 120_000 });
vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

const src = (path: string) => readFileSync(new URL("../src/admin/leadgen/" + path, import.meta.url), "utf8");
const snapshot = new URL("./fixtures/prod-config-fixture/", import.meta.url);

describe("FULL-U4 B3b — a half-filled Show when is never thrown at the page", () => {
  it("the Studio's Save-button check never throws a half-filled edit at the page; collectOwners and Save still refuse it", async () => {
    const studio = src("ui-section-studio.ts");
    const check = studio.slice(studio.indexOf("function ownersChanged()"), studio.indexOf("function refreshSaveEnabled()"));
    expect(check).toContain("try { return inspectorApi.collectOwners().length > 0; } catch (error) {");
    expect(check).toContain("if (error && error.name === 'InspectorSaveError') { return false; }");
    expect(studio).toContain("(inspectorApi.canSave && inspectorApi.canSave()) ||\n      ownersChanged() || sectionLooksChanged());");
    const pending = studio.slice(studio.indexOf("function pendingSectionEdit()"), studio.indexOf("function pendingSectionEdit()") + 700);
    expect(pending).toContain("if (error && error.name === 'InspectorSaveError') { return undefined; }");
    // FULL-T1: driven, not read. The shipped Studio checks run against (1) a reader that refuses with InspectorSaveError
    // and (2) the real inspector client holding a half-filled Show when ("+ Add condition" before its field).
    const studioChecks = (inspectorApi: unknown) => runInNewContext(check + "\n" +
      studio.slice(studio.indexOf("function pendingSectionEdit()"), studio.indexOf("function inspectorSectionColumns(")) +
      "\n({ ownersChanged: ownersChanged, pendingSectionEdit: pendingSectionEdit })", { inspectorApi, followInputs() {} }) as
      { ownersChanged(): boolean; pendingSectionEdit(): unknown };
    const refusing = (name: string) => studioChecks({ collectOwners() { throw Object.assign(new Error("half-filled"), { name }); } });
    expect(refusing("InspectorSaveError").ownersChanged()).toBe(false);
    expect(refusing("InspectorSaveError").pendingSectionEdit()).toBeUndefined();
    expect(() => refusing("TypeError").ownersChanged()).toThrow("half-filled"); // only the half-filled refusal is quiet
    expect(() => refusing("TypeError").pendingSectionEdit()).toThrow("half-filled");

    const db = createDb();
    try {
      const request = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
        const reply = await call(db, method, "/api/admin/leadgen" + path, body);
        expect(reply.status, method + " " + path + " " + JSON.stringify(reply.json)).toBe(method === "POST" ? 201 : 200);
        return reply.json as T;
      };
      type Section = { public_id: string; activity: string; vertical: string };
      const section = (name: string) => request<Section>("POST", "/sections", {
        section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance",
        content_json: { components: [{ type: "TextBlock", question_id: "intro", props: { text: name } }] },
      });
      const [screen, next] = [await section("Create account"), await section("Next")];
      const quote = await request<{ id: number; funnels: { variants: { public_id: string }[] }[] }>("POST", "/quotes", {
        quote_name: "B3b", activity: "quote_funnel", verticals: ["finance"],
      });
      await request("PUT", "/variants/" + quote.funnels[0]!.variants[0]!.public_id, {
        pages: [screen, next].map(row => ({ slots: [{ kind: "fixed", section_id: row.public_id }] })),
      });
      const flowPath = "/dyn/l12/flow?quote_id=" + quote.id, flow = { v: 1, screens: [{ section: next.public_id, report_name: "Next" }] };
      await markNewerEngine(db); // CR-S2-8: Flow screen settings (Show when) are a newer-engine feature
      await request("PUT", flowPath, flow);
      const found = CATALOGUE.find(item => item.id === "section-settings")!.controls.find(item =>
        item.id === "section-settings/show-when/show-this-section-when")!;
      expect(found.tab).toBe("Show when");
      const document = miniDocument(renderInspectorV2({ sectionPublicId: screen.public_id, quoteId: quote.id, live: true }, { entries: ["section-settings"] }));
      const environment = env(db);
      const client = runInNewContext(inspectorClientScript() + studioRecordsScript() + "\nwindow.__LG_INSPECTOR__", {
        document, URLSearchParams, window: { sessionStorage: { getItem: () => null, setItem: () => undefined } },
        fetch: (url: string, init: RequestInit = {}) => admin.request(url, init, environment),
      }) as { studio: unknown; populate(entry: string, section: Section, target: { owner: "section" }): void;
        collectOwners(): { owner: string }[]; saveOwners(): Promise<unknown> };
      client.studio = { state: () => screen };
      client.populate("section-settings", screen, { owner: "section" });
      const tab = document.querySelectorAll("[data-insp-tab-btn]").find(button => button.getAttribute("data-insp-tab-btn") === found.tab)!;
      expect(tab.textContent).toBe("Show when");
      tab.click();
      const field = document.querySelector(`[data-insp-control="${found.id}"]`)!;
      await vi.waitFor(() => expect(field.querySelector("[data-l12-show-add]")).toBeTruthy());
      field.querySelector("[data-l12-show-add]")!.click();
      expect(field.querySelectorAll("[data-l12-rule]")).toHaveLength(1); // the half-filled rule: no field picked yet
      expect(() => client.collectOwners()).not.toThrow();
      expect(client.collectOwners()).not.toContainEqual(expect.objectContaining({ owner: "quote-area:flow" }));
      const checks = studioChecks(client);
      expect(() => checks.ownersChanged()).not.toThrow();
      expect(checks.ownersChanged()).toBe(false); // nothing is ready to save yet: Save stays off, no page error
      expect(checks.pendingSectionEdit()).toBeUndefined();
      expect(await client.saveOwners()).toEqual({ // Save still refuses it and says why, on the field's own name
        saved: [], failed: [{ owner: "quote-area:flow", message: expect.stringContaining('"Show when"') }],
      });
      expect((await request<{ settings: unknown }>("GET", flowPath)).settings).toEqual(flow); // nothing written
      const pick = field.querySelector('[name="rule_field"]')!;
      pick.value = "dyn:l12:opened_with_back";
      pick.fire("change");
      const value = field.querySelector('[name="rule_value"]')!;
      value.value = value.querySelectorAll("option").find(option => option.textContent === "Yes")!.value;
      value.fire("change");
      expect(checks.ownersChanged()).toBe(true); // once the field is picked the edit is ready and Save turns on
      expect(client.collectOwners()).toContainEqual(expect.objectContaining({ owner: "quote-area:flow" }));
    } finally { db.close(); }
  });
  it("the field's reason leaves the page alert when the field reads again, and is said once", () => {
    const adapter = src("inspector/adapter.ts");
    expect(adapter).toContain("slot.inspectorPageError = message;");
    const collected = adapter.slice(adapter.indexOf("function collectedField(slot)"), adapter.indexOf("function ownedValues("));
    expect(collected).toContain("if (pageAlert && pageAlert.textContent === slot.inspectorPageError) { pageAlert.textContent = ''; pageAlert.hidden = true; }");
    expect(adapter).toContain("if (error && error.name === 'InspectorSaveError') { slot.inspectorPageError = error.message; throw error; }");
  });
});

describe("FULL-U4 B5 — Claim does = a screen replaces the saved next pop-up", () => {
  it("the widget keeps one next step", () => {
    const p13 = src("inspector/widgets/r6/p13.ts");
    expect(p13).toContain("else if (screen) { action.then_screen = screen; delete action.then_popup; }");
    expect(p13).toContain("if (screen.indexOf('popup:') === 0) { action.then_popup = screen.slice(6); delete action.then_screen; }");
    expect(p13).toContain("var current = claim ? (action.then_screen || (nextPopup ? 'popup:' + nextPopup : ''))");
  });
  it.skipIf(!existsSync(snapshot))("on WF P3 reward's stored claim: screen + pop-up is refused (before), screen alone saves (after)", async () => {
    const db = createDb() as SqliteDb & Pick<DatabaseSync, "exec">;
    try {
      db["exec"](snapshotToSql(fileURLToPath(snapshot))); // node:sqlite: the committed snapshot's SQL
      const id = "lgs_01M9AXS6A8W666PJ4N1W8SGTT9", screen = "lgs_01M9AXFRD6FAPK9AQZ8XD05HDT";
      const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(id) as { content_json: string };
      const content = JSON.parse(row.content_json);
      const action = content.components[6].props.dyn.button_action;
      expect(action).toEqual({ do: "price_list", list: "exit_discount", close_popup: true, then_popup: "lgs_01M9AXR9R4EM6F1T7H2ZR5D0WQ" });
      action.then_screen = screen;
      const before = await call(db, "PATCH", "/api/admin/leadgen/sections/" + id, { content_json: content });
      expect(before.status).toBe(400);
      expect(before.json.fields).toEqual({ "content.components[6].props.dyn.button_action.then_popup": "Choose either a screen to go to or a pop-up to open next." });
      delete action.then_popup;
      const after = await call(db, "PATCH", "/api/admin/leadgen/sections/" + id, { content_json: content });
      expect(after.status, JSON.stringify(after.json)).toBe(200);
      const saved = JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(id) as { content_json: string }).content_json);
      expect(saved.components[6].props.dyn.button_action).toEqual({ do: "price_list", list: "exit_discount", close_popup: true, then_screen: screen });
    } finally { db.close(); }
  });
});

describe("FULL-U4 B6 — switching an Amount's kind drops the Amount-only setting", () => {
  it("thousands separators are refused on any other kind, and the kind switch removes them (and the other one-kind box settings)", () => {
    const text = { type: LEADGEN_FIELD_ACCEPT_TYPE.text, question_id: "q_x" };
    expect(inputLook.validate({ format: "thousands" }, text as never).map(issue => issue.message)).toEqual(["Thousands separators while typing are for Amount parts only."]);
    expect(inputLook.validate({ format: "thousands" }, { type: LEADGEN_FIELD_ACCEPT_TYPE.currency, question_id: "q_x" } as never)).toEqual([]);
    const p04 = src("inspector/widgets/r6/p04.ts");
    expect(p04).toContain("if (next.type !== 'CurrencyInputQuestion') delete dyn.input_look.format;");
    expect(p04).toContain("if (next.type !== 'DateQuestion') delete dyn.input_look.clear_button_box;");
    expect(p04).toContain("if (dyn.zip_town && next.type !== 'ZIPInputQuestion') delete dyn.zip_town;");
  });
});

describe("FULL-U4 L — the Sections list keeps the full editor on", () => {
  let db: SqliteDb & Pick<DatabaseSync, "exec">;
  beforeAll(() => { db = createDb() as SqliteDb & Pick<DatabaseSync, "exec">; if (existsSync(snapshot)) db["exec"](snapshotToSql(fileURLToPath(snapshot))); });
  afterAll(() => db?.close());
  it.skipIf(!existsSync(snapshot))("uses clean Edit and Create links on default and bookmarked lists", async () => {
    const list = "/admin/leadgen/sections";
    const edits = (html: string) => html.match(/href="\/admin\/leadgen\/sections\/lgs_[0-9A-Z]+\/edit[^"]*"/g) ?? [];
    const current = await page(db, list);
    const links = edits(current);
    expect(links.length).toBeGreaterThan(0);
    expect(links.every(href => href.endsWith('/edit"'))).toBe(true);
    for (const html of [current, await page(db, list + "?inspector=2")]) {
      expect(edits(html)).toEqual(links);
      expect(html).toContain('href="/admin/leadgen/sections/new"');
      expect(html).not.toContain("inspector=");
    }
    const classic = await page(db, list + "?inspector=1");
    expect(edits(classic)).toEqual(links.map(link => link.replace('/edit"', '/edit?inspector=1"')));
    expect(classic).toContain('href="/admin/leadgen/sections/new?inspector=1"');
  });
  it("serves a clean Back to Sections link from both Studio URLs", async () => {
    for (const suffix of ["", "?inspector=2"]) {
      const studio = await page(db, "/admin/leadgen/sections/new" + suffix);
      expect(studio.includes('<a href="/admin/leadgen/sections" class="studio-back"')).toBe(true);
      expect(studio.includes("inspector=2")).toBe(false);
    }
  });
});
