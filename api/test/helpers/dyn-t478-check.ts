import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../../src/admin/router";
import { checkQuoteProblems } from "../../src/admin/leadgen/dynamic/check";
import { checkPanelScript, renderCheckPanel } from "../../src/admin/leadgen/dynamic/check/panel";
import type { CheckFinding } from "../../src/admin/leadgen/dynamic/check/traps";
import { inspectorClientScript, renderInspectorV2 } from "../../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../../src/admin/leadgen/ui-section-studio";
import { __resetDynamicRegistryForTests } from "../../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./mini-dom";
import { addSite, createDb, env as makeEnv, page, type SqliteDb } from "./x06-a2-sqlite";
import { markNewerEngine } from "./dyn-look-engine-marker";

type Id = { id: number; public_id: string };
type Quote = Id & { quote_name: string; funnels: (Id & { variants: Id[] })[] };
type Row = Omit<CheckFinding, "level"> & { level: "ok" | "warning" | "block"; quote: string; quote_name: string; fix_url: string };
const api = "/api/admin/leadgen";
const next = { type: "ContinueButton", question_id: "next" };
const copy = { type: "TextBlock" as const, question_id: "copy", props: { text: "Welcome" } };
/** Another Studio screen with a tab Content of its own. */
const OTHER_SCREEN = "scr-offers-list";
const slot = (s: Id) => ({ kind: "fixed", section_id: s.public_id });
let db: SqliteDb, env: ReturnType<typeof makeEnv>, quote: Quote;

async function save<T = Id>(method: string, path: string, body: unknown) {
  const response = await admin.request(api + path, { method, headers: { "content-type": "application/json" },
    body: JSON.stringify(body) }, env);
  const text = await response.text();
  expect(response.ok, method + " " + path + " " + text.slice(0, 400)).toBe(true);
  return JSON.parse(text) as T;
}
function newQuote(quote_name: string) {
  return save<Quote>("POST", "/quotes", { quote_name, activity: "quote_funnel", verticals: ["finance"] });
}
function section(name: string, ...components: unknown[]) {
  return save("POST", "/sections", { section_name: name, headline_text: name, status: "active",
    activity: "quote_funnel", vertical: "finance", content_json: { components } });
}
function shared(s: Id) {
  return save("PUT", "/quotes/" + quote.public_id + "/shared-page", { slots: [slot(s)] });
}
function place(screens: Id[], owner = quote) {
  return save("PUT", "/variants/" + owner.funnels[0]!.variants[0]!.public_id, {
    pages: screens.map(s => ({ slots: [slot(s)] })),
  });
}
function theme(palette: Record<string, string>) {
  return save("PUT", "/funnels/" + quote.funnels[0]!.public_id + "/theme", { theme_json: { version: 1, palette } });
}
async function rows(s: Id, scope = "?scope=quotes") {
  const res = await admin.request(api + "/dyn/check/section/" + s.public_id + scope, {}, env);
  expect(res.status).toBe(200);
  return ((await res.json()) as { findings: Row[] }).findings;
}
async function publishRows() {
  const res = await admin.request(api + "/quotes/" + quote.public_id + "/activation", {}, env);
  expect(res.status).toBe(200);
  return ((await res.json()) as { activation_preflight: { problems: { path: string; severity: string; message: string }[] } }).activation_preflight.problems;
}
function slice(script: string, start: string, end: string) {
  const i = script.indexOf(start), j = script.indexOf(end, i + start.length);
  if (i < 0 || j < 0) throw new Error("Missing Studio code at " + start);
  return script.slice(i, j);
}
function mount(id: string | null, read = vi.fn((path: string, init: RequestInit) => admin.request(path, init, env)), entries = ["part-text"]) {
  const { ctx, script } = render(id, true);
  const document = miniDocument(renderCheckPanel(ctx) + renderInspectorV2(ctx, { entries }));
  const listeners: Record<string, ((detail?: unknown) => void)[]> = {};
  const local = vi.fn((): { qid: string; message: string }[] => []);
  const select = vi.fn((qid: string) => window.__LG_INSPECTOR__.select(qid === copy.question_id ? copy : null));
  const openSection = vi.fn((_tab: string) => true);
  const window = { __LG_INSPECTOR__: { select: (_part: typeof copy | null) => {} }, __studio: { openSection } };
  // Run the shipped studio.select/openTab adapters and engine tab handler.
  // The canvas selection supplies its picked node; all findings arrive through the admin router.
  runInNewContext([
    inspectorClientScript(), "var inspectorApi = window.__LG_INSPECTOR__;",
    slice(script, "  function visibleInspectorEntry()", "  // Set at boot"),
    slice(script, "  inspectorApi.studio = {", "  var ownerSave;"), checkPanelScript,
  ].join("\n"), { document, window, fetch: read, computeIssues: local, studioListeners: listeners,
    state: {}, studioSectionState: () => ({ public_id: id, content: { components: [copy] } }),
    selectComponent: select, selectedNode: () => null, deleteSelectedWithUndo: vi.fn(), afterModelChange: vi.fn() });
  document.root.fire("DOMContentLoaded");
  return { document, local, read, select, openSection, event: (name: string, detail?: unknown) => listeners[name]!.forEach(fn => fn(detail)),
    // One line per finding, in a fold or not (T119: the folds and heads around them are li too).
    lines: () => document.querySelectorAll("[data-check-rows] li[data-level]"),
    fold: (rule: string) => document.querySelector('[data-check-rule="' + rule + '"]')!.closest("[data-check-fold]")?.querySelector("summary")!.textContent,
    row: (rule: string) => document.querySelector('[data-check-rule="' + rule + '"]')! };
}

async function upload(width: number, padding = 0) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="240"><desc>${"x".repeat(padding)}</desc><rect width="100" height="100"/></svg>`;
  const form = new FormData();
  form.set("file", new File([svg], "picture.svg", { type: "image/svg+xml" }));
  const response = await admin.request("/api/admin/media/upload", { method: "POST", body: form }, {
    ...env, MEDIA: { put: vi.fn().mockResolvedValue({}) } as unknown as R2Bucket,
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { item: { storage_key: string; width: number; size_bytes: number } }).item;
}

export async function pictures(){
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
  db = createDb();
  env = makeEnv(db);
  quote = await newQuote("Health <today>");
  await markNewerEngine(db, quote.funnels[0]!.public_id); // CR-S2-8: answer picture tile sizes (dyn answer_media) are a newer-engine feature
  const small = await upload(380), large = await upload(640, 401 * 1024);
  expect(large.size_bytes).toBeGreaterThan(400 * 1024);
  const gallery = await section("Pictures", { type: "Stack", question_id: "stack", children: [
    { type: "ImageBlock", question_id: "photo", props: { logoMediaId: "/media/" + small.storage_key },
      layout: { width: { custom_px: 560 } } },
    { type: "ImageCardAnswerGrid", question_id: "tiles", internal_field: "place", answer_type: "enum",
      props: { label: "Location", dyn: { answer_media: { tile_size: "large" } } },
      choices: [{ label: "Lake", value: "lake", analytics_id: "lake", imageMediaId: large.storage_key, image_alt: "Lake" }] },
  ] }, next);
  await shared(gallery);
  const later = await section("Later", next);
  await place([later]);
  const feedback = mount(gallery.public_id);
  await vi.waitFor(() => expect(feedback.lines()).toHaveLength(3));
return {gallery, later, feedback, rows, place, shared, section, next, db, quote, publishRows}; }
