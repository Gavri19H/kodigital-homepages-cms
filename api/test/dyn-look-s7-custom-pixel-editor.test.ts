// S7-7 (F4): add, edit and map a Pixel connection in the editor.
// Harnesses follow dyn-l11-admin-connectors (connector editor on mini-dom) and dyn-l11-plan-editor (event grid).
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { CONNECTORS_SCRIPT, V2_CONNECTORS_SCRIPT } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { PLAN_SCRIPT } from "../src/admin/leadgen/dynamic/l11/plan-script";
import { renderPlanMount } from "../src/admin/leadgen/dynamic/l11/plan-ui";
import { readConnectorsArea, ROUTES } from "../src/admin/leadgen/dynamic/l11/routes";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import type { Env } from "../src/env";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { PIXEL_PRESET_KEYS, type Connector, type ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PIXEL_PRESETS } from "../src/public/leadgen/dynamic/l11/shared/pixel-presets";
import { validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { __resetDynamicRegistryForTests, dynAdminRoutes, registerDynAdminRoute } from "../src/public/leadgen/dynamic/registry";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const quote = "lgq_00000000000000000000000041";
const areaPath = `/api/admin/leadgen/dyn/l11/quotes/${quote}/connectors`;
let sql: SqliteDb;
let env: Env;
let requests: Promise<Response>[];

beforeEach(() => {
  requests = [];
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  for (const route of ROUTES) {
    if (!dynAdminRoutes().some(r => r.path === route.path && r.method === route.method)) registerDynAdminRoute(route);
  }
  sql = createDb("0098");
  env = { ...sqliteEnv(sql), LEADGEN_CONFIG_SIGNING_KEY: "connector-admin-test-encryption" };
  sql.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (41, ?, 'Pixel quote', 'quote_funnel', '[]')").run(quote);
});

afterEach(async () => {
  await Promise.all(requests);
  __resetDynamicRegistryForTests();
  vi.restoreAllMocks();
  sql.close();
});

interface AreaAccess { get(): ConnectorsArea }

function button(root: MiniNode, name: string): MiniNode {
  const match = root.querySelectorAll("button").find(b => b.textContent.trim() === name);
  if (!match) throw new Error("Missing button " + name);
  return match;
}
function field(root: MiniNode, name: string): MiniNode {
  const match = root.querySelector(`[name="${name}"]`);
  if (!match) throw new Error("Missing input " + name);
  return match;
}
function fill(node: MiniNode, value: string) {
  node.value = value;
  node.fire("input");
  node.fire("change");
}
function labelOf(root: MiniNode, control: MiniNode): string | undefined {
  return root.querySelectorAll("label").find(l => control.id && l.getAttribute("for") === control.id)?.textContent.trim();
}

async function mount(saved?: ConnectorsArea, withPlan = false) {
  if (saved) sql.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (41, 'connectors', ?)").run(JSON.stringify(saved));
  const panel = await renderConnectorsPanel({ db: env.DB, quoteId: 41 }, withPlan ? { planHtml: renderPlanMount() } : {});
  const document = miniDocument("<html><head></head><body>" + panel + "</body></html>");
  const fetch = vi.fn((path: string, init?: RequestInit) => {
    const response = Promise.resolve(admin.request(path, init, env, ctxCapture().ctx));
    requests.push(response);
    return response;
  });
  const window = Object.assign(new EventTarget(), { document, fetch, crypto, confirm: () => true, __L11_AREA__: undefined as AreaAccess | undefined });
  runInNewContext(withPlan ? CONNECTORS_SCRIPT + "\n" + PLAN_SCRIPT : CONNECTORS_SCRIPT, { window, document, crypto, fetch, confirm: window.confirm, Event });
  const root = document.querySelector("[data-l11-connectors]")!;
  const picker = root.querySelector("dialog[data-l11-picker]")!;
  const editor = root.querySelector("dialog[data-l11-editor]")!;
  return { document, root, picker, editor, access: window.__L11_AREA__!, fetch };
}

const pixel = (id: string, name: string, key: (typeof PIXEL_PRESET_KEYS)[number]): Connector => ({
  id, name, kind: "pixel",
  pixel: { preset: key, script_url: PIXEL_PRESETS[key].script_url, pixel_id: "PX_" + key, call: { ...PIXEL_PRESETS[key].call } },
});

it("the picker offers one Pixel choice", async () => {
  const ui = await mount();
  const pixels = ui.picker.querySelectorAll("[data-l11-choice]").filter(b => b.getAttribute("data-l11-choice") === "pixel");
  expect(pixels).toHaveLength(1);
  expect(pixels[0]!.textContent.trim()).toBe("Pixel");

  // A preset: Platform, Name, Script address, Pixel ID; choosing a platform fills the address and the call.
  button(ui.root, "+ Connector").click();
  pixels[0]!.click();
  expect(ui.editor.hasAttribute("open")).toBe(true);
  const platform = field(ui.editor, "pixel_preset");
  expect(platform.tagName).toBe("SELECT");
  expect(platform.querySelectorAll("option").map(o => [o.value, o.textContent])).toEqual([
    ...PIXEL_PRESET_KEYS.map(key => [key, PIXEL_PRESETS[key].label]), ["", "Custom"],
  ]);
  const labels = ["pixel_preset", "name", "script_url", "pixel_id"].map(name => labelOf(ui.editor, field(ui.editor, name)));
  expect(labels).toEqual(["Platform", "Name", "Script address", "Pixel ID"]);
  const custom = ["pixel_global", "pixel_style", "pixel_init", "pixel_track"];
  for (const name of custom) expect(field(ui.editor, name).closest("[hidden]")).not.toBeNull();
  fill(platform, "reddit");
  expect(field(ui.editor, "script_url").value).toBe(PIXEL_PRESETS.reddit.script_url);
  expect(field(ui.editor, "name").value).toBe("Reddit");
  fill(field(ui.editor, "pixel_id"), "t2_abc123");
  button(ui.editor, "Done").click();
  expect(ui.editor.hasAttribute("open")).toBe(false);

  const [reddit] = ui.access.get().connectors;
  expect(reddit).toMatchObject({ kind: "pixel", name: "Reddit", pixel: {
    preset: "reddit", script_url: PIXEL_PRESETS.reddit.script_url, pixel_id: "t2_abc123", call: PIXEL_PRESETS.reddit.call,
  } });
  expect(reddit!.preset).toBeUndefined();
  // The preset's default cells join the plan, as other presets' defaultCells do.
  const cellsOf = (area: ConnectorsArea, id: string) => area.plan.flatMap(row =>
    row.cells.filter(cell => cell.connector_id === id).map(cell => [row.moment, cell.event, cell.fields]));
  expect(cellsOf(ui.access.get(), reddit!.id)).toEqual(Object.entries(PIXEL_PRESETS.reddit.cells)
    .flatMap(([moment, cells]) => cells!.map(cell => [moment, cell.event, cell.fields ?? []])));

  // Custom: Global name, Call style, Init verb, Track verb.
  button(ui.root, "+ Connector").click();
  button(ui.picker, "Pixel").click();
  fill(field(ui.editor, "pixel_preset"), "");
  for (const name of custom) expect(field(ui.editor, name).closest("[hidden]")).toBeNull();
  expect(custom.map(name => labelOf(ui.editor, field(ui.editor, name)))).toEqual(["Global name", "Call style", "Init verb", "Track verb"]);
  expect(field(ui.editor, "pixel_style").querySelectorAll("option").map(o => o.value)).toEqual(["fn", "method", "push"]);
  fill(field(ui.editor, "name"), "My pixel");
  fill(field(ui.editor, "script_url"), "https://px.example/tag.js?id={id}");
  fill(field(ui.editor, "pixel_id"), "PX-9");
  fill(field(ui.editor, "pixel_global"), "myq");
  fill(field(ui.editor, "pixel_style"), "push");
  fill(field(ui.editor, "pixel_init"), "");
  fill(field(ui.editor, "pixel_track"), "event");
  button(ui.editor, "Done").click();
  const mine = ui.access.get().connectors[1]!;
  expect(mine.pixel!.preset).toBeUndefined();
  expect(mine.pixel).toMatchObject({ script_url: "https://px.example/tag.js?id={id}", pixel_id: "PX-9", call: { global: "myq", style: "push", track: "event" } });
  expect(mine.pixel!.call.init).toBeUndefined();
  expect(cellsOf(ui.access.get(), mine.id)).toEqual([]);

  // Saving produces connectors the save validator accepts, and the server stores them.
  expect(validateConnectorsForSave(ui.access.get())).toEqual([]);
  const local = ui.access.get();
  button(ui.root, "Save").click();
  await vi.waitFor(async () => expect(await readConnectorsArea(env.DB, 41)).toEqual(local));

  // Reopening a saved pixel and pressing Done changes nothing.
  ui.root.querySelector(`[data-l11-card="${reddit!.id}"]`)!.querySelector("[data-l11-edit]")!.click();
  expect(field(ui.editor, "pixel_preset").value).toBe("reddit");
  expect(field(ui.editor, "pixel_id").value).toBe("t2_abc123");
  button(ui.editor, "Done").click();
  expect(ui.access.get()).toBe(local);
});

it("the event grid maps moments to pixel events", async () => {
  const a = pixel(crypto.randomUUID(), "Pixel A", "tiktok"), b = pixel(crypto.randomUUID(), "Pixel B", "snapchat");
  const ui = await mount({ v: 1, connectors: [a, b], plan: [] }, true);
  const heads = ui.document.querySelectorAll("[data-l11-grid] thead th").map(th => th.firstChild?.textContent);
  expect(heads).toEqual(["Moment", "Pixel A", "Pixel B"]);
  const row = ui.document.querySelector('[data-l11-moment="purchase"]')!;
  for (const c of [a, b]) expect(row.querySelector(`[data-l11-connector="${c.id}"]`)).not.toBeNull();

  row.querySelector(`[data-l11-connector="${b.id}"]`)!.querySelector("button")!.click();
  const form = ui.document.querySelector("dialog[data-l11-cell]")!;
  expect(form.hasAttribute("open")).toBe(true);
  form.querySelector('[name="event"]')!.value = "PURCHASE";
  form.querySelector("[data-l11-add-field]")!.click();
  const cellField = form.querySelector("[data-l11-cell-field]")!;
  // Free field names: no fixed partner list for a pixel.
  const name = cellField.querySelector('[name="field_name"]')!;
  expect(name.tagName).toBe("INPUT");
  name.value = "price";
  const source = cellField.querySelector('[name="source_kind"]')!;
  source.value = "fixed";
  source.fire("change");
  cellField.querySelector('[name="fixed"]')!.value = "12";
  form.querySelector("[data-l11-apply-cell]")!.click();
  expect(form.querySelector("[data-l11-cell-status]")!.textContent).toBe("");
  expect(form.hasAttribute("open")).toBe(false);

  const plan = ui.access.get().plan;
  expect(plan).toEqual([{ moment: "purchase", cells: [expect.objectContaining({
    connector_id: b.id, event: "PURCHASE", fields: [{ name: "price", source: { const: "12" } }],
  })] }]);
  expect(validateConnectorsForSave(ui.access.get())).toEqual([]);
  ui.document.querySelector("[data-l11-save]")!.click();
  await vi.waitFor(async () => expect((await readConnectorsArea(env.DB, 41))!.plan).toEqual(plan));
});

it("the list of connections calls a pixel Pixel, and + Connection offers it", () => {
  const [choicesLine, choiceFor, kindName] = [/ {2}var choices = [^\n]*;/, / {2}function choiceFor\(connector\) \{[\s\S]*?\n {2}\}/, / {2}function kindName\(choice\) \{[\s\S]*?\n {2}\}/]
    .map(part => part.exec(V2_CONNECTORS_SCRIPT)?.[0]);
  for (const part of [choicesLine, choiceFor, kindName]) expect(part).toBeDefined();
  const run = (words: string, connector: Partial<Connector> = {}) => runInNewContext([choicesLine, choiceFor, kindName, words].join("\n"), { c: connector });
  const shown = (connector: Partial<Connector>) => run("kindName(choiceFor(c))", connector);
  expect(shown({ kind: "pixel" })).toBe("Pixel");
  expect(shown({ kind: "pixel", pixel: { preset: "tiktok" } as Connector["pixel"] })).toBe("Pixel");
  expect(shown({ kind: "web" })).toBe("Web address");
  expect(run("choices.filter(function (x) { return kindName(x) === 'Pixel'; }).map(function (x) { return x.kind; }).join()")).toBe("pixel");
});
