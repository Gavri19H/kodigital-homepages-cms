import { existsSync, readFileSync } from "node:fs";
import { createContext, Script } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import type { Owner, ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
const api = "/api/admin/leadgen";
const entry = "part-button";
const themeField = entry + "/content/label";
const frameField = entry + "/content/small-line-under-the-label";
const savedField = entry + "/action/name-in-reports";
const popupField = entry + "/animation/extra-wait-before-it-starts";
const progressField = entry + "/action/settings-for-the-chosen-action/also-close-the-pop-up";
// X3: said only when no funnel of this quote uses the section (ruling C-9 resolves it otherwise).
const contextReason = "No funnel uses this section yet. Add it to a funnel to change this.";

type JsonObject = Record<string, unknown>;
type Provider = {
  label: string; why?: string;
  read(): JsonObject | null | Promise<JsonObject | null>;
  write(record: JsonObject, paths: string[]): void | Promise<void>;
};
type Part = { type: string; question_id: string };
type OwnerEdit = { owner: Owner; paths: string[]; record: JsonObject; changed: boolean };
type Client = {
  records(owner: Owner, provider: Provider): void;
  populate(entry: string, node: Part): void;
  collect(node: Part): { record: Part; changed: boolean };
  collectOwners(): OwnerEdit[];
  saveOwners(): Promise<{ saved: Owner[]; failed: { owner: Owner; message: string }[] }>;
};
type Section = { id: number; public_id: string; content_json: string };
type Funnel = { id: number; public_id: string; quote_id: number; funnel_name: string; status: string;
  theme_json: string | null; frame_config_json: string | null };
type Quote = { id: number; public_id: string; quote_name: string; activity: string; verticals_json: string };
type Exchange = { url: string; method: string; body: unknown; ifMatch: string | null;
  status: number; reply: JsonObject; etag: string | null };

function rows<T>(file: string): T[] {
  return JSON.parse(readFileSync(new URL(file + ".json", copy), "utf8"));
}
function scalar(owner: Owner, path: string): ScalarBinding {
  return { kind: "scalar", owner, path, key: "existing:" + path, absentOption: "" };
}
const bindings = {
  [themeField]: scalar("funnel-theme", "button_defaults.fill"),
  [frameField]: scalar("frame", "progress.align"),
  [savedField]: scalar("theme", "name"),
  [popupField]: scalar("quote-area:popups", "rules.0.trigger.seconds"),
  [progressField]: scalar("quote-area:progress", "sections.hide_unmapped"),
};

describe.skipIf(!hasSqlite || (!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1"))("Studio remote records", () => {
  let db: SqliteDb, environment: ReturnType<typeof env>;
  let sections: Section[], funnels: Funnel[], quotes: Quote[];
  let exchanges: Exchange[];
  const funnel = (id: number) => funnels.find(row => row.id === id)!;
  const writes = () => exchanges.filter(exchange => exchange.method !== "GET");
  const gets = (url: string) => exchanges.filter(exchange => exchange.method === "GET" && exchange.url === api + url);

  beforeAll(() => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    sections = rows<Section>("sections");
    funnels = rows<Funnel>("funnels").filter(row => row.quote_id === 11 || row.quote_id === 13);
    quotes = rows<Quote>("quotes").filter(row => row.id === 11 || row.id === 13);
  });
  afterAll(() => {
    __resetDynamicRegistryForTests();
    vi.unstubAllGlobals();
  });
  beforeEach(() => {
    db = createDb();
    environment = env(db);
    environment.CACHE = makeKvStub().kv;
    exchanges = [];
    for (const row of quotes) {
      db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, ?, ?)")
        .run(row.id, row.public_id, row.quote_name, row.activity, row.verticals_json);
    }
    for (const row of funnels) {
      db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, theme_json, frame_config_json)
                  VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(row.id, row.public_id, row.quote_id, row.funnel_name, row.status, row.theme_json, row.frame_config_json);
    }
  });
  afterEach(() => {
    vi.restoreAllMocks();
    db.close();
  });

  // Fetch stops at the real in-process admin router. Capture the handler's actual
  // body and headers without consuming the Response returned to the client.
  async function fetch(url: string, init: RequestInit = {}) {
    const response = await admin.request(url, init, environment);
    exchanges.push({
      url, method: init.method || "GET", body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      ifMatch: new Headers(init.headers).get("If-Match"), status: response.status,
      reply: await response.clone().json() as JsonObject, etag: response.headers.get("ETag"),
    });
    return response;
  }
  async function page(quoteId: number | null = 11, search = "", rebound: Record<string, ScalarBinding> = {}) {
    const pageBindings = { ...bindings, ...rebound };
    vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries: [entry], bindings: pageBindings, pending: [] }]);
    const changes = () => db.prepare("SELECT total_changes() AS n").get();
    const beforeOpen = changes();
    const section = sections.find(row => row.id === (quoteId === 13 ? 15 : 28))!;
    const node: Part = JSON.parse(section.content_json).components[3];
    expect(node.type).toBe("ContinueButton");
    const original = JSON.stringify(node);
    const document = miniDocument(renderInspectorV2({ quoteId, sectionPublicId: section.public_id, live: true }, { entries: [entry] }));
    const location = { search };
    // C-34: no confirm on a saved-theme edit of a funnel without one (it writes the funnel's own dyn group only).
    const confirm = vi.fn(() => true);
    const window = { addEventListener() {}, location, confirm } as unknown as { location: typeof location; confirm(): boolean; __LG_INSPECTOR__: Client };
    const context = createContext({ document, window, location, URLSearchParams, fetch });
    new Script(inspectorClientScript()).runInContext(context);
    const client = window.__LG_INSPECTOR__;
    const providers = new Map<Owner, Provider>();
    const writeSpies = new Set<Provider["write"]>();
    const register = client.records;
    client.records = (owner, provider) => {
      providers.set(owner, provider);
      // Saved themes wrap write after registration. Watch each version from page open.
      if (!writeSpies.has(provider.write)) {
        let write = vi.fn(provider.write);
        writeSpies.add(write);
        Object.defineProperty(provider, "write", {
          get: () => write,
          set(next: Provider["write"]) {
            write = vi.fn(next);
            writeSpies.add(write);
          },
        });
      }
      register(owner, provider);
    };
    new Script(studioRecordsScript()).runInContext(context);
    client.populate(entry, node);
    await Promise.all(Object.values(pageBindings).map(binding => providers.get(binding.owner)?.read()));
    const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
    const input = (id: string) => field(id).querySelector("[data-insp-input]")!;
    function edit(id: string, value: string | boolean) {
      if (typeof value === "boolean") input(id).checked = value;
      else input(id).value = value;
      input(id).fire("input");
    }
    function expectPartUnchanged() {
      const result = client.collect(node);
      expect(result.changed).toBe(false);
      expect(JSON.stringify(result.record)).toBe(original);
      expect(JSON.stringify(node)).toBe(original);
    }
    async function expectUntouched() {
      expectPartUnchanged();
      expect(client.collectOwners()).toEqual([]);
      expect(await client.saveOwners()).toEqual({ saved: [], failed: [] });
      for (const write of writeSpies) expect(write).not.toHaveBeenCalled();
      expect(writes()).toEqual([]);
      expect(changes()).toEqual(beforeOpen);
    }
    return { client, node, providers, field, input, edit, expectPartUnchanged, expectUntouched, document, confirm };
  }

  it("loads the only funnel's stored theme into the part control and saves nothing on an untouched page", async () => {
    const row = funnel(13);
    const ui = await page();
    expect(ui.field(themeField).getAttribute("data-insp-unavailable")).toBeNull();
    expect(ui.input(themeField).value).toBe("fill");
    // contract screen-settings, L10-29
    // contract account-messages, L9a-39
    expect([...ui.providers.keys()].sort()).toEqual([
      "frame", "funnel-theme", "quote-area:connectors", "quote-area:flow", "quote-area:popups", "quote-area:progress", "theme",
    ]);
    expect(studioRecordsScript()).not.toMatch(/=>|\x60|\b(?:const|let|async|await)\b/);
    const provider = ui.providers.get("funnel-theme")!;
    const loaded = provider.read();
    const reply = gets("/funnels/" + row.public_id + "/theme")[0]!.reply;
    expect(reply).toHaveProperty("effective_tokens");
    expect(loaded).toEqual(reply.theme);
    expect(loaded).toEqual(JSON.parse(row.theme_json!));
    expect(provider.read()).toBe(loaded);
    // X3: no saved theme assigned = the saved-theme rows show their defaults and work (absent = today).
    expect(ui.providers.get("theme")!.read()).toEqual({});
    expect(ui.field(savedField).getAttribute("data-insp-unavailable")).toBeNull();
    ui.client.populate(entry, ui.node);
    expect(gets("/funnels/" + row.public_id + "/theme")).toHaveLength(1);
    expect(gets("/quotes/11/funnels")).toHaveLength(1);
    await ui.expectUntouched();
  });

  it("PUTs precisely one edited inline theme field, then clears it without pruning its loaded parent", async () => {
    const row = funnel(13);
    const original = JSON.parse(row.theme_json!);
    const ui = await page();
    await ui.expectUntouched();
    ui.edit(themeField, "outline");
    const expected = { ...original, button_defaults: { ...original.button_defaults, fill: "outline" } };
    expect(ui.client.collectOwners()).toEqual([{ owner: "funnel-theme", changed: true, paths: ["button_defaults.fill"], record: expected }]);
    expect(await ui.client.saveOwners()).toEqual({ saved: ["funnel-theme"], failed: [] });
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ method: "PUT", url: api + "/funnels/" + row.public_id + "/theme", status: 200 });
    expect(writes()[0]!.body).toEqual({ theme_json: expected });
    expect(db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = ?").get(row.id)).toEqual({ theme_json: JSON.stringify(expected) });
    expect(ui.providers.get("funnel-theme")!.read()).toEqual(expected);
    ui.edit(themeField, "");
    expect(await ui.client.saveOwners()).toEqual({ saved: ["funnel-theme"], failed: [] });
    expect(writes()[1]!.body).toEqual({ theme_json: { ...original, button_defaults: {} } });
    expect(ui.client.collectOwners()).toEqual([]);
    expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(writes()).toHaveLength(2);
    ui.expectPartUnchanged();
  });

  it("offers a Which funnel? pick for quote 13's three funnels and edits the first until another is picked", async () => {
    const ui = await page(13);
    expect(funnels.filter(row => row.quote_id === 13).map(row => row.id)).toEqual([15, 28, 30]);
    // X3 / ruling C-9: several funnels -> a "Which funnel?" pick; no row says to open the section from its funnel.
    const pick = ui.document.querySelector("[data-insp-funnel-pick] select")!;
    expect(pick.querySelectorAll("option").length).toBe(3);
    for (const id of Object.keys(bindings)) expect(ui.field(id).getAttribute("data-insp-unavailable")).toBeNull();
    expect(gets("/funnels/" + funnel(15).public_id + "/theme")).toHaveLength(1);
    await ui.expectUntouched();
  });

  it("uses the public id selected from a multi-funnel quote and keeps its siblings intact", async () => {
    const row = funnel(28); // no stored inline theme
    const ui = await page(13, "?funnel=" + row.public_id);
    await ui.expectUntouched();
    expect(ui.providers.get("funnel-theme")!.read()).toEqual({});
    ui.edit(themeField, "soft");
    expect(await ui.client.saveOwners()).toEqual({ saved: ["funnel-theme"], failed: [] });
    expect(writes().map(call => [call.url, call.body])).toEqual([[api + "/funnels/" + row.public_id + "/theme",
      { theme_json: { button_defaults: { fill: "soft" } } }]]);
    expect(db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id IN (15, 30) ORDER BY id").all()).toEqual(
      [15, 30].map(id => ({ theme_json: funnel(id).theme_json })));
    ui.expectPartUnchanged();
  });

  it("keeps a funnel from a different quote out of every control", async () => {
    const ui = await page(11, "?funnel=" + funnel(28).public_id);
    for (const id of Object.keys(bindings)) expect(ui.field(id).getAttribute("data-insp-unavailable")).toBe(contextReason);
    await ui.expectUntouched();
  });

  it("opens a standalone section without fetching or writing any remote record", async () => {
    const ui = await page(null);
    for (const id of Object.keys(bindings)) expect(ui.field(id).getAttribute("data-insp-unavailable")).toBe(contextReason);
    await ui.expectUntouched();
    expect(exchanges).toEqual([]);
  });

  it("writes a saved-theme style edit of a funnel with no saved theme into the funnel's own dyn group only (C-34)", async () => {
    const row = funnel(13);
    const stored = JSON.parse(row.theme_json!);
    const ui = await page(11, "", { [savedField]: scalar("theme", "dyn.toast.style") });
    await ui.expectUntouched();
    expect(ui.providers.get("theme")!.read()).toEqual({});
    ui.edit(savedField, "solid");
    expect(await ui.client.saveOwners()).toEqual({ saved: ["theme"], failed: [] });
    // No saved theme is created or assigned and nothing is confirmed: one PUT of the edited group.
    expect(ui.confirm).not.toHaveBeenCalled();
    expect(writes().map(call => [call.method, call.url.replace(api, ""), call.status, call.body])).toEqual([
      ["PUT", "/funnels/" + row.public_id + "/theme", 200, { dyn: { toast: { style: "solid" } } }],
    ]);
    const own = { ...stored, dyn: { toast: { style: "solid" } } };
    expect(db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = ?").get(row.id)).toEqual({ theme_json: JSON.stringify(own) });
    expect(ui.providers.get("theme")!.read()).toEqual({ dyn: { toast: { style: "solid" } } });
    expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(writes()).toHaveLength(1);
    // The funnel's inline-theme rows never carry the dyn group, and saving them keeps it.
    expect(ui.providers.get("funnel-theme")!.read()).toEqual(stored);
    ui.edit(themeField, "outline");
    expect(await ui.client.saveOwners()).toEqual({ saved: ["funnel-theme"], failed: [] });
    expect(writes()[1]!.body).toEqual({ theme_json: { ...stored, button_defaults: { ...stored.button_defaults, fill: "outline" } } });
    expect(JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = ?").get(row.id) as { theme_json: string }).theme_json))
      .toEqual({ ...stored, button_defaults: { ...stored.button_defaults, fill: "outline" }, dyn: { toast: { style: "solid" } } });
    // Clearing the only setting removes the group.
    ui.edit(savedField, "");
    expect(await ui.client.saveOwners()).toEqual({ saved: ["theme"], failed: [] });
    expect(writes()[2]!.body).toEqual({ dyn: { toast: null } });
    expect(JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = ?").get(row.id) as { theme_json: string }).theme_json))
      .not.toHaveProperty("dyn");
  });

  it("treats a saved theme deleted after it was assigned as no saved theme: nothing disabled, own look edits (FULL-V2, C-34)", async () => {
    const row = funnel(13);
    // thm_new-theme-2 on the review's snapshot: the funnel still names it, the themes store no longer has it.
    db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?").run(JSON.stringify({ theme_id: "thm_deleted" }), row.id);
    const ui = await page(11, "", { [savedField]: scalar("theme", "dyn.toast.style") });
    expect(ui.field(savedField).getAttribute("data-insp-unavailable")).toBeNull();
    expect(ui.input(savedField).disabled).not.toBe(true);
    expect(ui.providers.get("theme")!.why ?? "").not.toMatch(/Not Found/);
    expect(ui.providers.get("theme")!.read()).toEqual({});
    await ui.expectUntouched();
    ui.edit(savedField, "solid");
    expect(await ui.client.saveOwners()).toEqual({ saved: ["theme"], failed: [] });
    expect(ui.confirm).not.toHaveBeenCalled();
    expect(writes().map(call => [call.method, call.url.replace(api, ""), call.status, call.body])).toEqual([
      ["PUT", "/funnels/" + row.public_id + "/theme", 200, { dyn: { toast: { style: "solid" } } }],
    ]);
    // The dangling reference gives way to the funnel's own look (every render already drew it as no theme).
    expect(db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = ?").get(row.id))
      .toEqual({ theme_json: JSON.stringify({ dyn: { toast: { style: "solid" } } }) });
    expect(ui.providers.get("theme")!.read()).toEqual({ dyn: { toast: { style: "solid" } } });
  });

  it("still refuses a funnel-own setting while the funnel's saved theme exists (FULL-V2)", async () => {
    const row = funnel(13);
    const saved = { id: "thm_kept", name: "Kept",
      roles: { brand_primary: "#123456", accent: "#abcdef", page_bg: "#ffffff", card: "#ffffff", text: "#111111",
        success: "#008800", error: "#880000" },
      typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" } };
    await environment.CACHE.put("lg-funnel-themes", JSON.stringify({ [saved.id]: saved }));
    const ref = JSON.stringify({ theme_id: saved.id });
    db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?").run(ref, row.id);
    const reply = await fetch(api + "/funnels/" + row.public_id + "/theme", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dyn: { toast: { style: "solid" } } }) });
    expect(reply.status).toBe(409);
    expect(db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = ?").get(row.id)).toEqual({ theme_json: ref });
  });

  it("PATCHes the assigned saved theme and PUTs only the stored frame configuration", async () => {
    const row = funnel(13);
    const saved = {
      id: "thm_studio", name: "Studio",
      roles: { brand_primary: "#123456", accent: "#abcdef", page_bg: "#ffffff", card: "#ffffff",
        text: "#111111", success: "#008800", error: "#880000" },
      typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16, headline_weight: 700 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    };
    await environment.CACHE.put("lg-funnel-themes", JSON.stringify({ [saved.id]: saved }));
    db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?").run(JSON.stringify({ theme_id: saved.id }), row.id);
    const ui = await page(null, "?funnel=" + row.public_id);
    await ui.expectUntouched();
    expect(ui.providers.get("theme")!.read()).toEqual(saved);
    expect(ui.input(savedField).value).toBe(saved.name);
    expect(ui.input(frameField).value).toBe("center");
    ui.edit(frameField, "left");
    ui.edit(savedField, "Edited");
    expect(await ui.client.saveOwners()).toEqual({ saved: ["frame", "theme"], failed: [] });
    const frame = JSON.parse(row.frame_config_json!);
    frame.progress.align = "left";
    const { id } = saved;
    expect(writes().map(call => [call.method, call.url, call.body])).toEqual([
      ["PUT", api + "/funnels/" + row.public_id + "/frame", { frame_config_json: frame }],
      // C-37: only the edited setting goes to the saved theme.
      ["PATCH", api + "/themes/" + id, { name: "Edited" }],
    ]);
    expect(writes()[0]!.reply.frame_config).toEqual(frame);
    expect(writes()[1]!.reply.item).toEqual({ ...saved, name: "Edited" });
    expect(gets("/dyn/l6/progress?quote=11")).toHaveLength(1);
    // A merged PATCH needs its explicit clear even when the binder removed the key.
    const cleared = { ...saved, name: "Edited", typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 } };
    await ui.providers.get("theme")!.write(cleared, ["typography.headline_weight"]);
    expect(writes()[2]!.body).toEqual({ typography: { ...saved.typography, headline_weight: null } });
    expect(writes()[2]!.reply.item).toEqual(cleared);
    expect(ui.client.collectOwners()).toEqual([]);
    ui.expectPartUnchanged();
  });

  it("writes only the changed pop-up rule field through the quote route", async () => {
    const popup = "lgs_test_popup";
    db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
                VALUES (?, 'Pop-up', 'quote_funnel', 'life', 'Detail', '{"components":[]}', 'popup')`).run(popup);
    const rule = { id: "reminder", popup, trigger: { kind: "time_on_screen", seconds: 15 }, where: [], once: true };
    db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (11, 'popups', ?)")
      .run(JSON.stringify({ rules: [rule] }));
    const ui = await page();
    await ui.expectUntouched();
    expect(ui.input(popupField).value).toBe("15");
    ui.edit(popupField, "30");
    expect(ui.client.collectOwners()[0]!.paths).toEqual(["rules.0.trigger.seconds"]);
    expect(await ui.client.saveOwners()).toEqual({ saved: ["quote-area:popups"], failed: [] });
    const settings = { rules: [{ ...rule, trigger: { ...rule.trigger, seconds: 30 } }] };
    expect(writes().map(call => [call.method, call.url, call.body])).toEqual([["PUT", api + "/dyn/l7/settings?quote=11", settings]]);
    expect(db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 11 AND area = 'popups'").get())
      .toEqual({ json: JSON.stringify(settings) });
    ui.expectPartUnchanged();
  });

  const progress = { sections: { segments: [{ label: "Start", screens: [] }], hide_on: [], hide_unmapped: false, count_current: false },
    counter: { hide_on: [] } };
  function seedProgress() {
    db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (11, 'progress', ?)").run(JSON.stringify(progress));
  }
  it("carries the progress GET's ETag on each edited save and keeps the inactive counter", async () => {
    seedProgress();
    const url = "/dyn/l6/progress?quote=11";
    const ui = await page();
    await ui.expectUntouched();
    expect(ui.providers.get("quote-area:progress")!.read()).toEqual(progress);
    for (const value of [true, false]) {
      ui.edit(progressField, value);
      expect(ui.client.collectOwners()[0]!.paths).toEqual(["sections.hide_unmapped"]);
      expect(await ui.client.saveOwners()).toEqual({ saved: ["quote-area:progress"], failed: [] });
      const put = writes().at(-1)!;
      const priorGet = exchanges.slice(0, exchanges.indexOf(put)).filter(call => call.url === api + url && call.method === "GET").at(-1)!;
      expect(priorGet.etag).toBeTruthy();
      expect(put).toMatchObject({ url: api + url, method: "PUT", ifMatch: priorGet.etag, status: 200 });
      expect(put.body).toEqual({ ...progress, sections: { ...progress.sections, hide_unmapped: value } });
    }
    expect(writes()).toHaveLength(2);
    expect(writes()[0]!.ifMatch).not.toBe(writes()[1]!.ifMatch);
    expect(ui.client.collectOwners()).toEqual([]);
    ui.expectPartUnchanged();
  });

  it("retains a stale progress edit after the real 412 and preserves the other editor's counter change on retry", async () => {
    seedProgress();
    const ui = await page();
    await ui.expectUntouched();
    const concurrent = { ...progress, counter: undefined };
    db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = 11 AND area = 'progress'").run(JSON.stringify(concurrent));
    ui.edit(progressField, true);
    const report = await ui.client.saveOwners();
    expect(writes()).toHaveLength(1);
    expect(writes()[0]!.status).toBe(412);
    expect(report).toEqual({ saved: [], failed: [{ owner: "quote-area:progress", message: writes()[0]!.reply.error, status: 412 }] });
    expect(ui.client.collectOwners()[0]!.paths).toEqual(["sections.hide_unmapped"]);
    expect(db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 11 AND area = 'progress'").get())
      .toEqual({ json: JSON.stringify(concurrent) });
    expect(await ui.client.saveOwners()).toEqual({ saved: ["quote-area:progress"], failed: [] });
    const retry = writes()[1]!;
    expect(retry.ifMatch).toBe(gets("/dyn/l6/progress?quote=11").at(-1)!.etag);
    expect(retry.ifMatch).not.toBe(writes()[0]!.ifMatch);
    expect(retry.body).toEqual({ sections: { ...progress.sections, hide_unmapped: true } });
    expect(ui.client.collectOwners()).toEqual([]);
    ui.expectPartUnchanged();
  });

  it("keeps conflicting edits to the same progress style pending without overwriting the other edit", async () => {
    seedProgress();
    const ui = await page();
    await ui.expectUntouched();
    ui.edit(progressField, true);
    const concurrent = { ...progress, sections: { ...progress.sections, count_current: true } };
    db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = 11 AND area = 'progress'").run(JSON.stringify(concurrent));
    expect((await ui.client.saveOwners()).failed[0]!.message).toBe(writes()[0]!.reply.error);
    expect((await ui.client.saveOwners()).failed[0]!.message).toMatch(/another editor/i);
    expect(writes()).toHaveLength(1);
    expect(ui.client.collectOwners()[0]!.paths).toEqual(["sections.hide_unmapped"]);
    expect(db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 11 AND area = 'progress'").get())
      .toEqual({ json: JSON.stringify(concurrent) });
    ui.expectPartUnchanged();
  });

  it("filters the supplied record to the reported paths, including when a widget returns unrelated changes", async () => {
    const ui = await page();
    await ui.expectUntouched();
    const source = ui.providers.get("funnel-theme")!;
    const original = JSON.parse(funnel(13).theme_json!);
    const edited = { ...original, palette: {}, button_defaults: { fill: "soft" } };
    await source.write(edited, []);
    await source.write(edited, ["typography.display"]);
    expect(writes()).toEqual([]);
    await source.write(edited, ["button_defaults.fill"]);
    expect(writes()).toHaveLength(1);
    expect(writes()[0]!.body).toEqual({ theme_json: { ...original, button_defaults: { fill: "soft" } } });
    ui.expectPartUnchanged();
  });
});
