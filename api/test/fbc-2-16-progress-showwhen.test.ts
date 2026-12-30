import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-editor";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import admin from "../src/admin/router";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const api = "/api/admin/leadgen";
const liveSections = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
type Section = Pick<LeadgenSectionRow, "public_id" | "activity" | "vertical">;
type Quote = { id: number; funnels: { variants: { public_id: string }[] }[] };
type Client = {
  studio: { state(): Section };
  populate(entry: string, section: Section, target: { owner: "section" }): void;
  collect(section: Section): { record: unknown; changed: boolean };
  collectOwners(): unknown[];
  saveOwners(): Promise<unknown>;
};
type Exchange = { url: string; method: string; status: number; etag: string | null; ifMatch: string | null };
let db: SqliteDb;
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeEach(() => { db = createDb(); });
afterEach(() => db.close());
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

function control(entry: string, label: string) {
  const found = CATALOGUE.find(item => item.id === entry)!.controls.find(item => item.label === label)!;
  return { entry, id: found.id, type: found.t, tab: found.tab, label: found.label };
}
const countScreen = control("screen-settings", "Count this screen in the progress (same as this screen being in a progress step)");
const showSection = control("section-settings", "Show this section when");

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const reply = await call(db, method, api + path, body);
  expect(reply.status, method + " " + path + " " + JSON.stringify(reply.json)).toBe(method === "POST" ? 201 : 200);
  return reply.json as T;
}

function createSection(name: string, activity: string, vertical: string) {
  return request<Section>("POST", "/sections", {
    section_name: name, headline_text: name, activity, vertical,
    content_json: { components: [{ type: "TextBlock", question_id: "intro", props: { text: name } }] },
  });
}

async function sectionUnderEdit(): Promise<Section> {
  if (!existsSync(liveSections) && process.env.REQUIRE_LIVE_COPY !== "1") {
    return createSection("Details", "quote_funnel", "finance");
  }
  const rows: LeadgenSectionRow[] = JSON.parse(readFileSync(liveSections, "utf8"));
  const row = rows.find(item => item.status === "active" && item.display_mode !== "popup")!;
  // Place the copied section by its original public ID. The inspector receives the full, untouched row.
  db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(row.id, row.public_id, row.section_name, row.activity, row.vertical,
    row.headline_text, row.content_json, row.status);
  return row;
}

async function fixture() {
  const section = await sectionUnderEdit();
  const next = await createSection("Next", section.activity, section.vertical);
  const last = await createSection("Results", section.activity, section.vertical);
  const quote = await request<Quote>("POST", "/quotes", {
    quote_name: "Screen settings", activity: section.activity, verticals: [section.vertical],
  });
  await request("PUT", "/variants/" + quote.funnels[0]!.variants[0]!.public_id, {
    pages: [section, next, last].map(row => ({ slots: [{ kind: "fixed", section_id: row.public_id }] })),
  });
  const progressPath = "/dyn/l6/progress?quote=" + quote.id;
  const progress = {
    sections: {
      segments: [{ label: "Questions", screens: [section.public_id, next.public_id] }, { label: "Results", screens: [last.public_id] }],
      hide_on: [last.public_id], hide_unmapped: true, count_current: false,
    },
    counter: { hide_on: [section.public_id] }, fill: { fills: "steps_passed" },
  };
  await markNewerEngine(db); // CR-S2-8: progress steps and the step counter (quote progress settings) are newer-engine features; the fixture's one funnel is the only one
  await request("PUT", progressPath, progress);
  return { section, next, quote, progress, progressPath, flowPath: "/dyn/l12/flow?quote_id=" + quote.id };
}

// Exercise the shipped bindings, binder and record providers with an in-process admin router.
async function open(setting: typeof countScreen, section: Section, quoteId: number, tab = new Map<string, string>()) {
  const ctx = { sectionPublicId: section.public_id, quoteId, live: true };
  const document = miniDocument(renderInspectorV2(ctx, { entries: [setting.entry] }));
  const sessionStorage = {
    getItem: (key: string) => tab.get(key) ?? null,
    setItem: (key: string, value: string) => { tab.set(key, value); },
  };
  const requests: Exchange[] = [];
  const environment = env(db);
  async function fetch(url: string, init: RequestInit = {}) {
    const response = await admin.request(url, init, environment);
    requests.push({ url, method: init.method ?? "GET", status: response.status,
      etag: response.headers.get("ETag"), ifMatch: new Headers(init.headers).get("If-Match") });
    return response;
  }
  const client: Client = runInNewContext(inspectorClientScript() + studioRecordsScript() + "\nwindow.__LG_INSPECTOR__",
    { document, window: { addEventListener() {}, sessionStorage }, fetch, URLSearchParams });
  client.studio = { state: () => section, on: () => {} } as Client["studio"];
  client.populate(setting.entry, section, { owner: "section" });
  document.querySelectorAll("[data-insp-tab-btn]").find(button => button.getAttribute("data-insp-tab-btn") === setting.tab)!.click();
  const field = document.querySelector(`[data-insp-control="${setting.id}"]`)!;
  const readySelector = setting.type === "toggle" ? "[data-insp-input]" : "[data-l12-show-add]";
  await vi.waitFor(() => expect(field.querySelector(readySelector)).toBeTruthy());
  expect(field.closest("[data-insp-tab]")!.hidden).toBe(false);
  expect(field.querySelectorAll(".form-label").filter(label => !label.hidden).map(label => label.textContent)).toContain(setting === countScreen ? "Include in progress" : "Show when");
  return { client, field, requests };
}

it("binds each catalogue control to the field and owned paths of its registered widget", () => {
  for (const [control, widget, owner, field] of [
    [countScreen, "progress-steps", "quote-area:progress", "in_steps"],
    [showSection, "flow-screen", "quote-area:flow", "show_when"],
  ] as const) {
    const registered = inspectorWidgets().find(item => item.id === widget)!;
    expect(spec.bindings[control.id]).toEqual({
      kind: "widget", widget, owner, owns: registered.owns, covers: [control.id], config: { field },
    });
    expect(spec.pending).not.toContain(control.id);
  }
});

it("opens and collects both settings on the copied section without changing JSON, sending a save or writing a row", async () => {
  const { section, quote } = await fixture();
  const original = JSON.stringify(section);
  const writes = db.prepare("SELECT total_changes() AS n");
  const before = writes.get();
  for (const setting of [countScreen, showSection]) {
    const { client, requests } = await open(setting, section, quote.id);
    const collected = client.collect(section);
    expect(collected.changed).toBe(false);
    expect(JSON.stringify(collected.record)).toBe(original);
    expect(JSON.stringify(section)).toBe(original);
    expect(client.collectOwners()).toEqual([]);
    const reads = requests.length;
    expect(await client.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(requests).toHaveLength(reads);
    expect(requests.every(request => request.method === "GET" && request.status === 200)).toBe(true);
    expect(writes.get()).toEqual(before);
  }
});

it("removes just this screen and restores its original step and position after reopening the editor", async () => {
  const { section, next, quote, progress, progressPath } = await fixture();
  const without = structuredClone(progress);
  without.sections.segments[0]!.screens = [next.public_id];
  const tab = new Map<string, string>();
  for (const [checked, expected] of [[false, without], [true, progress]] as const) {
    const { client, field, requests } = await open(countScreen, section, quote.id, tab);
    const toggle = field.querySelector("[data-insp-input]")!;
    expect(toggle.checked).toBe(!checked);
    toggle.checked = checked;
    toggle.fire("change");
    expect(client.collectOwners()).toEqual([
      { owner: "quote-area:progress", record: expected, changed: true, paths: ["sections.segments"] },
    ]);
    expect(await client.saveOwners()).toEqual({ saved: ["quote-area:progress"], failed: [] });
    const url = api + progressPath;
    const tag = requests.find(call => call.url === url && call.method === "GET")?.etag;
    expect(tag).toBeTruthy();
    expect(requests.filter(call => call.method !== "GET")).toEqual([
      expect.objectContaining({ url, method: "PUT", status: 200, ifMatch: tag }),
    ]);
    expect((await request<{ settings: unknown }>("GET", progressPath)).settings).toEqual(expected);
  }
});

it("adds and clears the section's rule through the flow editor while preserving the other screen's settings", async () => {
  const { section, next, quote, flowPath } = await fixture();
  const other = { section: next.public_id, report_name: "Next" };
  const flow = { v: 1, screens: [other] };
  await request("PUT", flowPath, flow);
  const ui = await open(showSection, section, quote.id);
  expect(ui.field.querySelectorAll("[data-l12-rule]")).toHaveLength(0);
  ui.field.querySelector("[data-l12-show-add]")!.click();
  // SB-7 (FULL-U3 ruling (a)): a half-filled rule never throws out of a "what changed" read (the Studio's Save state and
  // canvas draft call collectOwners on every input); it is skipped there, and Save fails visibly with the same error.
  expect(() => ui.client.collectOwners()).not.toThrow();
  expect(ui.client.collectOwners()).not.toContainEqual(expect.objectContaining({ owner: "quote-area:flow" }));
  expect(await ui.client.saveOwners()).toEqual({
    saved: [], failed: [{ owner: "quote-area:flow", message: expect.stringContaining('"Show when"') }],
  });
  expect((await request<{ settings: unknown }>("GET", flowPath)).settings).toEqual(flow);
  const field = ui.field.querySelector('[name="rule_field"]')!;
  field.value = "dyn:l12:opened_with_back";
  field.fire("change");
  const value = ui.field.querySelector('[name="rule_value"]')!;
  value.value = value.querySelectorAll("option").find(option => option.textContent === "Yes")!.value;
  value.fire("change");
  const show_when = { match: "all", conditions: [{ when: field.value, op: "eq", value: "yes" }] };
  expect(await ui.client.saveOwners()).toEqual({ saved: ["quote-area:flow"], failed: [] });
  expect((await request<{ settings: unknown }>("GET", flowPath)).settings).toEqual({
    v: 1, screens: [other, { section: section.public_id, show_when }],
  });

  const reopened = await open(showSection, section, quote.id);
  expect(reopened.field.querySelector('[name="rule_field"]')!.value).toBe("dyn:l12:opened_with_back");
  reopened.field.querySelector("[data-l12-rule-remove]")!.click();
  expect(await reopened.client.saveOwners()).toEqual({ saved: ["quote-area:flow"], failed: [] });
  expect((await request<{ settings: unknown }>("GET", flowPath)).settings).toEqual(flow);
});
