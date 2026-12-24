import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { headerPartModule } from "../src/admin/leadgen/looks-header/slot-picker";
import { studioModules } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import { markNewerEngine, markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { miniDocument } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const mount = '[data-studio-module="header-part"]';
const components = [
  { type: "TextBlock", question_id: "intro", props: { text: "Welcome" } },
  { type: "ContinueButton", question_id: "next", props: { label: "Next" } },
];
let db: SqliteDb;
const pending: Promise<Response>[] = [];

beforeEach(() => { db = createDb(); });

async function createEditor(mode: "header" | "screen") {
  const quote = await call(db, "POST", "/api/admin/leadgen/quotes", {
    quote_name: "Test", activity: "quote_funnel", verticals: ["home"],
  });
  expect(quote.status).toBe(201);
  const created = await call(db, "POST", "/api/admin/leadgen/sections", {
    section_name: "Test", headline_text: "Welcome", activity: "quote_funnel", vertical: "home",
    display_mode: mode, content_json: { components },
  });
  expect(created.status).toBe(201);
  const section = created.json.public_id as string;
  const route = `/admin/leadgen/sections/${section}/edit?quote_id=${quote.json.id}`;
  const settings = `/api/admin/leadgen/dyn/header-area/settings?quote=${quote.json.id}`;
  const [{ public_id: funnel }] = quote.json.funnels as [{ public_id: string }];
  return { section, route, settings, funnel };
}

afterEach(async () => {
  // Selecting a part can start other inspector reads, including follow-up requests.
  try {
    while (pending.length) {
      await Promise.all(pending.splice(0));
      await new Promise(resolve => setImmediate(resolve));
    }
  } finally { db.close(); }
});

it("mounts one hidden picker in the newer-engine inspector even before a header is assigned", async () => {
  const { section, route, funnel } = await createEditor("header");
  await markOlderEngine(db, funnel); // the older engine's page comes first here; a new funnel is born on the newer one
  expect(studioModules.filter(mod => mod.key === "header-part")).toHaveLength(1);
  const classic = await page(db, route);
  await markNewerEngine(db);
  const html = await page(db, route);
  const document = miniDocument(html);
  expect(document.querySelectorAll(mount)).toHaveLength(1);
  const root = document.querySelector(".studio-cell-inspector " + mount)!;
  expect(root.hidden).toBe(true);
  expect(root.getAttribute("data-studio-module-region")).toBe("inspector");
  expect(root.querySelectorAll("[data-header-slot-picker] select option").map(option => option.value))
    .toEqual(["left", "centre", "right"]);
  expect(document.querySelector("style[data-studio-modules]")!.textContent.includes(headerPartModule.css)).toBe(true);
  expect(document.querySelectorAll("script").at(-1)!.textContent.split(headerPartModule.script).length).toBe(2);
  for (const other of [classic, await page(db, route + "&inspector=1")]) {
    expect(/data-header-slot-picker|data-studio-module="header-part"|showHeaderPart/.test(other)).toBe(false);
  }

  // Without a funnel, a dynamic part alone determines the canvas engine.
  const standalone = `/admin/leadgen/sections/${section}/edit`;
  expect((await page(db, standalone)).includes('data-studio-module="header-part"')).toBe(false);
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components: [{ type: "InPageProgress", question_id: "steps", props: {} }] }), section);
  expect((await page(db, standalone)).includes('data-studio-module="header-part"')).toBe(true);
}, 30_000);

// Run the served inspector and its own selection events, stopping before the canvas first paint.
async function openStudio(route: string) {
  const document = miniDocument(await page(db, route));
  const root = document.querySelector(mount)!;
  expect(root).not.toBeNull();
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  const start = script.indexOf("(function () {\n  var dataEl =");
  const end = script.indexOf("  // --- first paint", start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  const bindings = env(db);
  const chunk = await servedWidgetChunk(document, bindings);
  const fetch = vi.fn((url: string, init: RequestInit) => {
    const response = Promise.resolve(admin.request(url, init, bindings));
    pending.push(response);
    return response;
  });
  const ui = runInNewContext(chunk + "\n;" + script.slice(start, end) +
    "mountStudioModule('header-part'); return { state: state, select: selectComponent, emit: emitStudioEvent }; }());", {
    document, fetch, URL, URLSearchParams, crypto, TextEncoder, setTimeout() {}, clearTimeout() {},
    window: { document, location: new URL("https://studio.test" + route), addEventListener() {} },
  }) as { state: { display_mode?: string }; select(id: string | null): void; emit(event: "change"): void };
  return { ...ui, root, picker: root.querySelector("select")!, fetch };
}

it("shows the saved slot of the selected header part and follows selection changes", async () => {
  const { section, route, settings } = await createEditor("header");
  await markNewerEngine(db);
  expect((await call(db, "PUT", settings, { section, slots: ["right", "centre"] })).status).toBe(200);
  const ui = await openStudio(route);
  expect(ui.root.hidden).toBe(true);
  ui.select("intro");
  await vi.waitFor(() => expect(ui.picker.disabled).toBe(false));
  expect(ui.root.hidden).toBe(false);
  expect(ui.picker.value).toBe("right");
  ui.select("next");
  expect(ui.picker.value).toBe("centre");
  expect(ui.fetch).toHaveBeenCalledWith(settings, { method: "GET" });
  ui.state.display_mode = "screen";
  ui.emit("change");
  expect(ui.root.hidden).toBe(true);
  ui.state.display_mode = "header";
  ui.emit("change");
  expect(ui.root.hidden).toBe(false);
  ui.select(null);
  expect(ui.root.hidden).toBe(true);
}, 60_000);

it("keeps the picker hidden for a screen, a pop-up or no selection without reading the header", async () => {
  const { route, settings } = await createEditor("screen");
  await markNewerEngine(db);
  const ui = await openStudio(route);
  ui.select("intro");
  expect(ui.root.hidden).toBe(true);
  ui.state.display_mode = "popup";
  ui.select("next");
  expect(ui.root.hidden).toBe(true);
  ui.select(null);
  ui.state.display_mode = "header";
  ui.emit("change");
  expect(ui.root.hidden).toBe(true);
  expect(ui.fetch.mock.calls.some(([url]) => url === settings)).toBe(false);
}, 60_000);
