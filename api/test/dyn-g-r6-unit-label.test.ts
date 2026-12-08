// Round 3 R6: the event-plan field Change offers R1's "Unit name, your spelling" format, so an
// App or Loops weightUnit field can send "lb" exactly as live (live stores 'kg' / 'lbs' and the
// partner field is spelled by the operator; B2-plan.md A3, R1 open concern N-16).
import { randomUUID } from "node:crypto";
import { runInNewContext, Script } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { CONNECTORS_SCRIPT, L11_AREA_GLOBAL } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { PLAN_SCRIPT } from "../src/admin/leadgen/dynamic/l11/plan-script";
import { renderPlanMount } from "../src/admin/leadgen/dynamic/l11/plan-ui";
import { ROUTES } from "../src/admin/leadgen/dynamic/l11/routes";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { resolveSource } from "../src/public/leadgen/dynamic/l11/server/build";
import type { Cell, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { validateConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { __resetDynamicRegistryForTests, dynAdminRoutes, registerDynAdminRoute } from "../src/public/leadgen/dynamic/registry";
import type { DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const quote = "lgq_00000000000000000000000061";
const unitRef = "ready:unitlabel_currentWeightKg";
const appAccount: Connector = { id: randomUUID(), name: "App", kind: "app_account", preset: "app_account", app_account: { base_url: "https://account.example" } };
const loops: Connector = { id: randomUUID(), name: "Loops", kind: "web", preset: "loops", web: { ...PRESETS.loops.defaults, url: "https://partner.example/events" } };

let db: SqliteDb;
let requests: Promise<Response>[];

function control(root: MiniNode, name: string): MiniNode {
  const node = root.querySelector(`[name="${name}"]`);
  if (!node) throw new Error("Missing " + name);
  return node;
}
function set(input: MiniNode, value: string) {
  input.value = value;
  input.fire("input");
  input.fire("change");
}
function button(root: MiniNode, label: string) {
  const node = root.querySelectorAll("button").find(b => b.textContent.trim() === label);
  if (!node) throw new Error("Missing button " + label);
  return node;
}
function pickInto(row: MiniNode, ref: string) {
  const input = control(row, "variable");
  input.value = "{{v:s1}}";
  input.setAttribute("data-dyn-spans", JSON.stringify({ s1: { var: ref } }));
  input.fire("input");
  input.fire("change");
}

async function mount(connectors: Connector[], plan: ConnectorsArea["plan"] = []) {
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (11, 'connectors', ?)")
    .run(JSON.stringify({ v: 1, connectors, plan }));
  const bindings = env(db);
  const html = await renderConnectorsPanel({ db: bindings.DB, quoteId: 11 }, { planHtml: renderPlanMount() });
  const document = miniDocument(html);
  const window = {} as Record<typeof L11_AREA_GLOBAL, { get(): ConnectorsArea }>;
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    const response = Promise.resolve(admin.request(url, init, bindings, ctxCapture().ctx));
    requests.push(response);
    return response;
  });
  runInNewContext(CONNECTORS_SCRIPT + "\n" + PLAN_SCRIPT, { document, window, fetch, crypto });
  const editor = document.querySelector("dialog[data-l11-cell]")!;
  function open(moment: DynMoment, connector: Connector, label?: string) {
    const square = document.querySelector(`[data-l11-moment="${moment}"]`)!.querySelector(`[data-l11-connector="${connector.id}"]`)!;
    square.querySelectorAll("button").find(b => label === undefined ? b.textContent === "+" : b.textContent === label)!.click();
    return editor;
  }
  const cells = (moment: DynMoment) => window[L11_AREA_GLOBAL].get().plan.filter(r => r.moment === moment).flatMap(r => r.cells);
  return { editor, open, cells, apply: () => button(editor, "Save cell").click(), fetch };
}

function spellings(row: MiniNode) {
  return row.querySelectorAll("[data-l11-unit]").map(input => [input.getAttribute("data-l11-unit"), input.value]);
}

beforeEach(() => {
  requests = [];
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  for (const route of ROUTES) {
    if (!dynAdminRoutes().some(r => r.path === route.path && r.method === route.method)) registerDynAdminRoute(route);
  }
  db = createDb("0084");
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (11, ?, 'Walk', 'quote_funnel', '[]')").run(quote);
  const content = JSON.stringify({ components: [{ type: "NumberInputQuestion", question_key: "weight", internal_field: "currentWeightKg",
    props: { label: "Current weight", dyn: { units: { pair: "kg_lbs", start: "a" } } } }] });
  db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (8, ?, 'Weight', 'quote_funnel', 'life', 'Weight', ?)`).run(mintPublicId("section"), content);
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (section_id, quote_id, variant_id, position) VALUES (8, 11, NULL, 0)").run();
});
afterEach(async () => {
  await Promise.all(requests);
  db.close();
  __resetDynamicRegistryForTests();
});

describe.each([
  ["App", appAccount],
  ["Loops", loops],
] as const)("%s weightUnit", (_name, connector) => {
  const moment: DynMoment = "email_given";
  it("picks the unit chosen, spells lbs as lb, saves the format, and sends lb", async () => {
    const ui = await mount([connector]);
    const editor = ui.open(moment, connector);
    if (connector === loops) set(control(editor, "event"), "lead");
    else set(control(editor, "action"), "profile");
    button(editor, "Add field").click();
    const row = editor.querySelectorAll("[data-l11-cell-field]").at(-1)!;
    set(control(row, "field_name"), "weightUnit");
    const change = control(row, "change");
    const option = change.querySelectorAll("option").find(o => o.value === "unit_label")!;
    expect(option.textContent).toBe("Unit name, your spelling");
    // Only a unit the visitor chose has unit names to spell.
    pickInto(row, "answer:currentWeightKg");
    expect(option.disabled).toBe(true);
    pickInto(row, unitRef);
    expect(option.disabled).toBe(false);
    set(change, "unit_label");
    await vi.waitFor(() => expect(spellings(row)).toEqual([["kg", "kg"], ["lbs", "lbs"]]));
    expect(row.querySelectorAll("[data-l11-unit]").map(input => input.closest("label")!.textContent.trim()))
      .toEqual(["Write kg as", "Write lbs as"]);
    expect(row.querySelector("[data-l11-unit-words]")!.hidden).toBe(false);
    row.querySelectorAll("[data-l11-unit]")[1]!.value = "lb";
    ui.apply();
    expect(editor.querySelector("[data-l11-cell-status]")!.textContent).toBe("");
    const field = ui.cells(moment)[0]!.fields.find(f => f.name === "weightUnit")!;
    expect(field.source).toEqual({ template: "{{v:s1}}", spans: { s1: { var: unitRef, format: "unit_label:lbs=lb" } } });
    expect(field.transforms).toBeUndefined();

    const ctx = (unit: string) => ({ envelope: { event_id: "e1", moment, ts: 0, test: false } as never, values: { [unitRef]: unit }, page: {} });
    expect(resolveSource(field.source, ctx("lbs"))).toBe("lb");
    expect(resolveSource(field.source, ctx("kg"))).toBe("kg");
  });
});

it("restores the saved spellings, keeps an untouched cell byte-identical, and saves an edited spelling", async () => {
  const original: Cell = { key: "c", connector_id: loops.id, event: "lead", rules: {}, fields: [
    { name: "weightUnit", source: { template: "{{v:s1}}", spans: { s1: { var: unitRef, format: "unit_label:lbs=lb" } } } },
  ] };
  expect(validateConnectorsArea({ v: 1, connectors: [loops], plan: [{ moment: "email_given", cells: [original] }] })).toEqual([]);
  const ui = await mount([loops], [{ moment: "email_given", cells: [original] }]);
  let editor = ui.open("email_given", loops, "lead");
  let row = editor.querySelectorAll("[data-l11-cell-field]")[0]!;
  expect(control(row, "change").value).toBe("unit_label");
  await vi.waitFor(() => expect(spellings(row)).toEqual([["kg", "kg"], ["lbs", "lb"]]));
  ui.apply();
  expect(ui.cells("email_given")).toEqual([original]);

  editor = ui.open("email_given", loops, "lead");
  row = editor.querySelectorAll("[data-l11-cell-field]")[0]!;
  await vi.waitFor(() => expect(spellings(row)).toEqual([["kg", "kg"], ["lbs", "lb"]]));
  row.querySelectorAll("[data-l11-unit]")[0]!.value = "kilograms";
  ui.apply();
  expect(ui.cells("email_given")[0]!.fields[0]!.source).toEqual(
    { template: "{{v:s1}}", spans: { s1: { var: unitRef, format: "unit_label:kg=kilograms/lbs=lb" } } });

  editor = ui.open("email_given", loops, "lead");
  row = editor.querySelectorAll("[data-l11-cell-field]")[0]!;
  set(control(row, "change"), "none");
  expect(row.querySelector("[data-l11-unit-words]")!.hidden).toBe(true);
  ui.apply();
  expect(ui.cells("email_given")[0]!.fields[0]!.source).toEqual({ template: "{{v:s1}}", spans: { s1: { var: unitRef } } });
});

it("serves the plan editor as ASCII ES5", () => {
  expect(PLAN_SCRIPT).not.toMatch(/[^\x00-\x7f]/);
  const code = PLAN_SCRIPT.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*/g, "");
  expect(/=>|\b(?:let|const)\s+[a-zA-Z_$[{]|\b(?:async|await)\b|\bcatch\s*\{/.test(code)).toBe(false);
  expect(() => new Script(PLAN_SCRIPT)).not.toThrow();
});
