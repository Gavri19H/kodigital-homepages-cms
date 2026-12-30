// Z4: what the editor does when something it needs fails to load.
// 1) The served Studio page reads its inspector bootstrap + widgets from the hashed chunk file; if that file and its
//    synchronous re-read both fail (an older chunk address answers 404 during a deploy), the panel area shows one plain
//    message with a Reload button and the rest of the Studio keeps working — it never stops with a blank panel.
// 2) If the classic/dyn engine check fails, the funnel edits as classic (the safe side): the settings only the dyn
//    engine draws are hidden with the C-37 note, and the failure is logged.
import { existsSync, readFileSync } from "node:fs";
import { createContext, runInNewContext, Script } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { lazyWidgetChunkFile, lazyWidgetChunkUrl } from "../src/admin/leadgen/inspector/adapter";
import * as engine from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import type { Owner, ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { STUDIO_INSPECTOR_ENTRIES } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";
import { createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

ensureDynamicRegistered();
const { LOAD_FAILED_TEXT, inspectorClientScript, inspectorClientScriptLazy, inspectorClientScriptServed, renderInspectorV2 } = engine;

// A 404 for an older chunk address (the router's JSON body), and a request that never answers.
class NotFound {
  status = 0; responseText = "";
  open() {}
  send() { this.status = 404; this.responseText = JSON.stringify({ error: "Not Found" }); }
}
class Offline {
  open() {}
  send() { throw new Error("NetworkError"); }
}

describe("Z4-1: the widget chunk and its re-read both fail (served-page guard)", () => {
  it.each([["a 404", NotFound], ["a network error", Offline]])("on %s shows one message with a Reload button and an inspector that saves nothing", (_name, Xhr) => {
    const document = miniDocument(renderInspectorV2({ quoteId: 16, sectionPublicId: "lgs_x", live: false },
      { entries: STUDIO_INSPECTOR_ENTRIES, served: true }));
    const reload = vi.fn();
    const window = { addEventListener() {}, location: { search: "", reload } } as Record<string, any>;
    const console = { error: vi.fn() };
    const context = createContext({ document, window, location: window.location, URLSearchParams, fetch: vi.fn(), setTimeout, console, XMLHttpRequest: Xhr });
    expect(() => new Script(inspectorClientScriptServed(lazyWidgetChunkUrl())).runInContext(context)).not.toThrow();
    const root = document.querySelector("[data-insp-root]")!;
    expect(root.textContent).toBe(LOAD_FAILED_TEXT + "Reload");
    expect(root.querySelectorAll("[data-insp-entry]")).toHaveLength(0);
    expect(root.querySelector("[data-insp-load-failed]")!.getAttribute("role")).toBe("alert");
    root.querySelector("[data-insp-reload]")!.fire("click");
    expect(reload).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledWith("The editor could not load", expect.anything());
    const api = window.__LG_INSPECTOR__;
    expect(api.failed).toBe(true);
    expect(api.canSave()).toBe(false);
    expect(api.collect({ type: "QuestionHeadline" })).toEqual({ changed: false });
    expect(api.collectOwners()).toEqual([]);
    expect(api.changes()).toEqual([]);
    for (const name of ["select", "populate", "records", "on", "refreshChanges", "seedNewPart", "acceptSavedParts"]) {
      expect(() => api[name]()).not.toThrow();
    }
  });

  it("the guard wraps the served script unchanged; the flag-off inline script has no re-read and no message", () => {
    const url = lazyWidgetChunkUrl();
    expect(inspectorClientScriptServed(url).startsWith("try {" + inspectorClientScriptLazy(url) + "\n} catch (lgError) {")).toBe(true);
    expect(inspectorClientScriptLazy(url)).not.toContain(LOAD_FAILED_TEXT);
    expect(inspectorClientScript()).not.toContain("XMLHttpRequest");
    expect(inspectorClientScript()).not.toContain(LOAD_FAILED_TEXT);
  });

  it("when the chunk did load, the guarded script starts the inspector as before and shows no message", () => {
    const document = miniDocument(renderInspectorV2({ quoteId: 16, sectionPublicId: "lgs_x", live: false },
      { entries: ["part-headline"], served: true }));
    const window = { addEventListener() {}, location: { search: "" } } as Record<string, any>;
    const context = createContext({ document, window, location: window.location, URLSearchParams, fetch: vi.fn(), setTimeout, console });
    new Script(lazyWidgetChunkFile()).runInContext(context);
    new Script(inspectorClientScriptServed(lazyWidgetChunkUrl())).runInContext(context);
    expect(window.__LG_INSPECTOR__.failed).toBeUndefined();
    expect(typeof window.__LG_INSPECTOR__.populate).toBe("function");
    expect(document.querySelector("[data-insp-load-failed]")).toBeNull();
  });
});

const publicId = "lgs_00000000000000000000000036";
const part = { type: "ButtonAnswerGroup", question_id: "q_kind", internal_field: "kind",
  choices: [{ value: "one", label: "One" }, { value: "two", label: "Two" }] };

describe.skipIf(!hasSqlite)("Z4-1 on the served Studio page", () => {
  let db: SqliteDb;
  beforeEach(() => {
    db = createDb();
    db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, 'Choice', 'quote_funnel', 'life', 'Choose one', ?)`).run(publicId, JSON.stringify({ components: [part] }));
  });
  afterEach(() => { vi.restoreAllMocks(); db.close(); });

  it("with the chunk blocked, the Studio still starts: the message shows, parts select, and Save writes nothing", async () => {
    const document = miniDocument(await page(db, "/admin/leadgen/sections/" + publicId + "/edit?inspector=2"));
    const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, env(db)));
    const save = document.getElementById("lg-section-save")!;
    const clicks = new EventTarget();
    save.addEventListener = (type, listener, capture = false) => {
      clicks.addEventListener(type, event => listener.call(save, event as unknown as MiniEvent), capture);
    };
    const script = document.querySelectorAll("script").at(-1)!.textContent;
    const start = script.indexOf("(function () {\n  var dataEl =");
    const end = script.indexOf("  // --- first paint", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    // The chunk file never ran (its <script src> failed) and the re-read answers 404.
    const island = runInNewContext(script.slice(start, end) + "return { api: inspectorApi }; }());", {
      document, fetch, URL, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(), XMLHttpRequest: NotFound,
      console: { error: vi.fn(), warn: vi.fn(), log: vi.fn() },
      window: { location: { search: "?inspector=2", href: "https://admin.test/admin/leadgen/sections/s/edit?inspector=2", reload: vi.fn() },
        addEventListener() {} },
    }) as { api: { failed: boolean; studio: { state(): { content: unknown } | null; select(id: string): void } } };
    expect(island.api.failed).toBe(true);
    expect(document.querySelector("[data-insp-load-failed]")!.textContent).toBe(LOAD_FAILED_TEXT + "Reload");
    expect(island.api.studio.state()).not.toBeNull();
    expect(() => island.api.studio.select(part.question_id)).not.toThrow();
    clicks.dispatchEvent(new Event("click"));
    await new Promise(resolve => setImmediate(resolve));
    expect(fetch.mock.calls.filter(([, init]) => (init?.method ?? "GET") !== "GET")).toEqual([]);
    expect(db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(publicId))
      .toEqual({ content_json: JSON.stringify({ components: [part] }) });
  });
});

// Z4-2: the C-37 harness of inspector-engine-ext-studio-records (live-copy funnels of quote 11), with the engine
// check's answer chosen per test.
const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
const api = "/api/admin/leadgen";
const entry = "part-button";
const dynOnlyField = entry + "/action/name-in-reports";
const themeField = entry + "/content/label";
type Funnel = { id: number; public_id: string; quote_id: number; funnel_name: string; status: string;
  theme_json: string | null; frame_config_json: string | null };
type Quote = { id: number; public_id: string; quote_name: string; activity: string; verticals_json: string };
const rows = <T>(file: string): T[] => JSON.parse(readFileSync(new URL(file + ".json", copy), "utf8"));
const scalar = (owner: Owner, path: string): ScalarBinding => ({ kind: "scalar", owner, path, key: "existing:" + path, absentOption: "" });

describe.skipIf(!hasSqlite || (!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1"))("Z4-2: the engine check fails", () => {
  let db: SqliteDb;
  // The C-37 note goes just before the first hidden row (mini-dom has no insertBefore).
  beforeAll(() => {
    Object.defineProperty(MiniNode.prototype, "insertBefore", { configurable: true, value(this: MiniNode, child: MiniNode, ref: MiniNode) {
      this.appendChild(child);
      this.childNodes.pop();
      this.childNodes.splice(this.childNodes.indexOf(ref), 0, child);
      return child;
    } });
  });
  afterAll(() => { Reflect.deleteProperty(MiniNode.prototype, "insertBefore"); });
  beforeEach(() => {
    db = createDb();
    const environment = env(db);
    for (const row of rows<Quote>("quotes").filter(row => row.id === 11)) {
      db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, ?, ?)")
        .run(row.id, row.public_id, row.quote_name, row.activity, row.verticals_json);
    }
    for (const row of rows<Funnel>("funnels").filter(row => row.quote_id === 11)) {
      db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, theme_json, frame_config_json)
                  VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(row.id, row.public_id, row.quote_id, row.funnel_name, row.status, row.theme_json, row.frame_config_json);
    }
    void environment;
  });
  afterEach(() => { vi.restoreAllMocks(); db.close(); });

  async function open(engineAnswer: () => Promise<Response>) {
    vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries: [entry], pending: [], bindings: {
      [dynOnlyField]: scalar("theme", "dyn.toast.style"),
      [themeField]: scalar("funnel-theme", "button_defaults.fill"),
    } }]);
    const environment = env(db);
    const engineCalls: string[] = [];
    const fetch = vi.fn((url: string, init: RequestInit = {}) => {
      if (/\/funnels\/[^/]+\/engine$/.test(url)) { engineCalls.push(url); return engineAnswer(); }
      return admin.request(url, init, environment);
    });
    const section = rows<{ id: number; public_id: string; content_json: string }>("sections").find(row => row.id === 28)!;
    const node = JSON.parse(section.content_json).components[3];
    const document = miniDocument(renderInspectorV2({ quoteId: 11, sectionPublicId: section.public_id, live: true }, { entries: [entry] }));
    const location = { search: "" };
    const console = { error: vi.fn() };
    const window = { addEventListener() {}, location, confirm: vi.fn(() => true) } as unknown as { __LG_INSPECTOR__: { populate(e: string, n: unknown): void } };
    const context = createContext({ document, window, location, URLSearchParams, fetch, console });
    new Script(inspectorClientScript()).runInContext(context);
    new Script(studioRecordsScript()).runInContext(context);
    window.__LG_INSPECTOR__.populate(entry, node);
    await vi.waitFor(() => expect(engineCalls).toHaveLength(1));
    for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
    const row = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)! as MiniNode;
    const notes = () => document.querySelectorAll("[data-insp-engine-note]").map(note => note.textContent);
    return { row, notes, console, engineCalls };
  }
  const classicNote = "This funnel runs on the classic page engine, which doesn't draw these settings.";
  // FULL-W2: a failed check says so, so the operator knows the rows were hidden without an answer.
  const uncheckedNote = classicNote + " (couldn't check the engine — reload to retry)";

  it.each([
    ["a refused check (500)", () => Promise.resolve(Response.json({ error: "boom" }, { status: 500 }))],
    ["a network error", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["an answer without yes/no", () => Promise.resolve(Response.json({}))],
  ])("on %s edits as classic: hides the dyn-only rows with the note and logs", async (_name, answer) => {
    const ui = await open(answer);
    expect(ui.row(dynOnlyField).hasAttribute("data-insp-engine-only")).toBe(true);
    expect(ui.row(themeField).hasAttribute("data-insp-engine-only")).toBe(false);
    expect(ui.notes()).toEqual([uncheckedNote]);
    expect(ui.console.error).toHaveBeenCalledWith(expect.stringContaining("editing it as classic"), expect.anything());
    expect(ui.engineCalls).toHaveLength(1);
  });

  it("a dyn answer keeps every row; a classic answer hides the dyn-only rows without a log", async () => {
    const dyn = await open(() => Promise.resolve(Response.json({ dyn_engine: true })));
    expect(dyn.row(dynOnlyField).hasAttribute("data-insp-engine-only")).toBe(false);
    expect(dyn.notes()).toEqual([]);
    expect(dyn.console.error).not.toHaveBeenCalled();
    const classic = await open(() => Promise.resolve(Response.json({ dyn_engine: false })));
    expect(classic.row(dynOnlyField).hasAttribute("data-insp-engine-only")).toBe(true);
    expect(classic.notes()).toEqual([classicNote]);
    expect(classic.console.error).not.toHaveBeenCalled();
  });
});
