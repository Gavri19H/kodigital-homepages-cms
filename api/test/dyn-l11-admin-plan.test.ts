import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { CONNECTORS_SCRIPT, L11_AREA_GLOBAL } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { PLAN_SCRIPT } from "../src/admin/leadgen/dynamic/l11/plan-script";
import { renderPlanMount } from "../src/admin/leadgen/dynamic/l11/plan-ui";
import { readConnectorsArea, ROUTES } from "../src/admin/leadgen/dynamic/l11/routes";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { Cell, Connector, ConnectorsArea, PresetKey } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { validateConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { __resetDynamicRegistryForTests, dynAdminRoutes, registerDynAdminRoute } from "../src/public/leadgen/dynamic/registry";
import { DYN_MOMENTS, DYN_MOMENT_LABELS, type DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const quote = "lgq_00000000000000000000000009";
const firstScreen = "lgs_contact";
const secondScreen = "lgs_goals";
const walkButton = "Use the same as the live walk funnel";
let db: SqliteDb;
let requests: Promise<Response>[];

function partner(key: PresetKey): Connector {
  const preset = PRESETS[key];
  const connector = { id: randomUUID(), name: preset.label, kind: preset.kind, preset: key };
  if (key === "app_account") return { ...connector, app_account: { base_url: "https://account.example" } };
  if (key === "facebook_server") return { ...connector, facebook: { ...preset.facebook!, pixel_ids: ["123456"] } };
  return { ...connector, web: { ...preset.defaults, url: "https://partner.example/g/collect" } };
}

beforeEach(() => {
  requests = [];
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  for (const route of ROUTES) {
    if (!dynAdminRoutes().some(r => r.path === route.path && r.method === route.method)) registerDynAdminRoute(route);
  }
  db = createDb("0084");
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (9, ?, 'Plan test', 'quote_funnel', '[]')").run(quote);
  const sections = [
    { id: 71, publicId: firstScreen, name: "Contact", questions: [["email", "Email"], ["first_name", "First name"]] },
    { id: 72, publicId: secondScreen, name: "Your goals", questions: [["goal", "Main goal"]] },
  ];
  for (const [index, section] of sections.entries()) {
    const components = section.questions.map(([key, label]) => ({
      type: "FreeTextQuestion", question_id: "part_" + key, question_key: key, internal_field: key, props: { label },
    }));
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, ?, ?, 'quote_funnel', 'life', ?, ?)`).run(section.id, section.publicId, section.name, section.name, JSON.stringify({ components }));
    db.prepare("INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, position) VALUES (?, ?, 9, ?)")
      .run(section.id, "lgpg_" + section.id, index + 1);
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (page_id, quote_id, section_id, position) VALUES (?, 9, ?, ?)")
      .run(section.id, section.id, index + 1);
  }
});

afterEach(async () => {
  await Promise.all(requests);
  db.close();
  __resetDynamicRegistryForTests();
});

function field(root: MiniNode, name: string): MiniNode {
  const control = root.querySelector(`[name="${name}"]`);
  if (!control) throw new Error("Missing field " + name);
  return control;
}

function click(root: MiniNode, label: string) {
  const button = root.querySelectorAll("button").find(node => node.textContent.trim() === label);
  if (!button) throw new Error("Missing button " + label);
  button.click();
}

function set(root: MiniNode, name: string, value: string) {
  const input = field(root, name);
  input.value = value;
  input.fire("input");
  input.fire("change");
}

function selectMany(select: MiniNode, ...values: string[]) {
  for (const option of select.querySelectorAll("option")) Object.assign(option, { selected: values.includes(option.value) });
  select.fire("change");
}

function selections(select: MiniNode) {
  return select.querySelectorAll("option").filter(o => (o as MiniNode & { selected: boolean }).selected).map(o => o.value);
}

function addField(editor: MiniNode) {
  click(editor, "Add field");
  return editor.querySelectorAll("[data-l11-cell-field]").at(-1)!;
}

function pick(row: MiniNode, ref: string) {
  const input = field(row, "variable");
  expect(input.hasAttribute("readonly") && input.hasAttribute("data-dyn-pick-only")).toBe(true);
  const picker = row.querySelector("[data-dyn-var-target]")!;
  expect(picker.textContent).toBe("+ Variable");
  expect(picker.getAttribute("data-dyn-var-target")).toBe(input.id);
  expect(picker.getAttribute("data-quote-id")).toBe(quote);
  input.value = "{{v:s1}}";
  input.setAttribute("data-dyn-spans", JSON.stringify({ s1: { var: ref } }));
  input.fire("input");
  input.fire("change");
}

interface Access {
  get(): ConnectorsArea;
  set(area: ConnectorsArea): void;
}

async function mount(connectors?: Connector[], plan: ConnectorsArea["plan"] = []) {
  if (connectors) db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (9, 'connectors', ?)")
    .run(JSON.stringify({ v: 1, connectors, plan }));
  const bindings = env(db);
  const html = await renderConnectorsPanel({ db: bindings.DB, quoteId: 9 }, { planHtml: renderPlanMount() });
  const document = miniDocument(html);
  const window = {} as Record<typeof L11_AREA_GLOBAL, Access>;
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    const response = Promise.resolve(admin.request(url, init, bindings, ctxCapture().ctx));
    requests.push(response);
    return response;
  });
  runInNewContext(CONNECTORS_SCRIPT + "\n" + PLAN_SCRIPT, { document, window, fetch, crypto });
  const access = window[L11_AREA_GLOBAL];
  const grid = document.querySelector("table[data-l11-grid]")!;
  const editor = document.querySelector("dialog[data-l11-cell]")!;
  function square(moment: DynMoment, connector: Connector) {
    const row = grid.querySelector(`[data-l11-moment="${moment}"]`)!;
    return row.querySelector(`[data-l11-connector="${connector.id}"]`)!;
  }
  function open(moment: DynMoment, connector: Connector, name = "+") {
    click(square(moment, connector), name);
    expect(editor.hasAttribute("open")).toBe(true);
    return editor;
  }
  function apply() {
    click(editor, "Save cell");
    expect(editor.querySelector("[data-l11-cell-status]")!.textContent).toBe("");
    expect(editor.hasAttribute("open")).toBe(false);
  }
  function cells(moment: DynMoment) {
    return access.get().plan.filter(row => row.moment === moment).flatMap(row => row.cells);
  }
  return { access, document, editor, grid, square, open, apply, cells, fetch };
}

it("shows every foundation moment in order and follows the connector cards' names, order and membership", async () => {
  const loops = partner("loops"), fb = partner("facebook_server");
  const ui = await mount([loops, fb]);
  expect(ui.grid.querySelector("caption")!.textContent).toBe("Event plan");
  // contract C28, L10-02
  const headers = { ...DYN_MOMENT_LABELS, quote_started: "Funnel started", quote_completed: "Funnel completed" };
  expect(ui.grid.querySelectorAll('th[scope="row"]').map(th => th.textContent)).toEqual(DYN_MOMENTS.map(m => headers[m]));
  expect(ui.grid.querySelectorAll('th[scope="col"]').map(th => th.textContent)).toEqual(["Moment", loops.name, fb.name]);
  for (const row of ui.grid.querySelector("tbody")!.querySelectorAll("tr")) expect(row.querySelectorAll("td")).toHaveLength(2);
  ui.access.set({ ...ui.access.get(), connectors: [{ ...fb, name: "Our <b>pixel</b>" }] });
  expect(ui.grid.querySelectorAll('th[scope="col"]').map(th => th.textContent)).toEqual(["Moment", "Our <b>pixel</b>"]);
  expect(ui.grid.querySelector("b")).toBeNull();
  for (const row of ui.grid.querySelector("tbody")!.querySelectorAll("tr")) expect(row.querySelectorAll("td")).toHaveLength(1);
});

it("builds a valid Loops cell from picks, saves it with the tab, and restores its fields and chips on reload", async () => {
  const loops = partner("loops");
  const ui = await mount([loops]);
  const editor = ui.open("email_given", loops);
  set(editor, "event", "lead");
  for (const [name, key, change] of [
    ["email", "email", "lower"], ["firstName", "first_name", "none"], ["goal", "goal", "words"],
  ] as const) {
    const row = addField(editor);
    set(row, "field_name", name);
    pick(row, "answer:" + key);
    set(row, "change", change);
    set(row, "group", "contact");
  }
  expect(new Set(editor.querySelectorAll("[data-dyn-var-target]").map(b => b.getAttribute("data-dyn-var-target"))).size).toBe(3);
  expect(editor.querySelector('[name="only_if_browser_fired"]')).toBeNull();
  expect(ui.access.get().plan).toEqual([]);
  ui.apply();
  const cell = ui.cells("email_given")[0]!;
  expect(cell.key).toMatch(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i);
  expect(cell).toEqual({
    key: cell.key, connector_id: loops.id, event: "lead", rules: {}, fields: [
      { name: "email", source: { template: "{{v:s1}}", spans: { s1: { var: "answer:email" } } }, group: "contact", transforms: ["lower"] },
      { name: "firstName", source: { template: "{{v:s1}}", spans: { s1: { var: "answer:first_name" } } }, group: "contact" },
      { name: "goal", source: { template: "{{v:s1}}", spans: { s1: { var: "answer:goal", format: "words" } } }, group: "contact" },
    ],
  });
  expect(validateConnectorsArea(ui.access.get())).toEqual([]);
  expect((await readConnectorsArea(env(db).DB, 9))!.plan).toEqual([]);
  ui.document.querySelector("[data-l11-save]")!.click();
  await vi.waitFor(() => expect(ui.document.querySelector("[data-l11-status]")!.textContent).toBe("Saved"));
  expect(await readConnectorsArea(env(db).DB, 9)).toEqual(ui.access.get());
  const reopened = await mount();
  reopened.open("email_given", loops, "lead");
  await vi.waitFor(() => expect(reopened.editor.querySelectorAll('[role="group"] .badge').map(chip => chip.textContent))
    .toEqual(["Email", "First name", "Main goal"]));
  expect(reopened.fetch.mock.calls.map(([url]) => url)).toEqual(["/api/admin/leadgen/dyn/variables?quote_id=" + quote]);
  reopened.apply();
  expect(reopened.cells("email_given")).toEqual([cell]);
});

it("refuses typed text and unmatched slots, and accepts an explicitly chosen fixed value and default text", async () => {
  const loops = partner("loops"), ui = await mount([loops]);
  const editor = ui.open("email_given", loops);
  set(editor, "event", "lead");
  const row = addField(editor);
  set(row, "field_name", "goal");
  const input = field(row, "variable");
  for (const [value, spans] of [
    ["answer:typed_name", "{}"], ["answer:typed_name", '{"old":{"var":"answer:goal"}}'],
    ["{{v:missing}}", '{"old":{"var":"answer:goal"}}'], ["{{v:s1}}", "{"],
  ]) {
    input.setAttribute("data-dyn-spans", spans!);
    set(row, "variable", value!);
    click(editor, "Save cell");
    expect(editor.hasAttribute("open")).toBe(true);
    expect(editor.querySelector("[data-l11-cell-status]")!.textContent).toBe("Choose a variable with + Variable, or choose Fixed value.");
    expect(ui.access.get().plan).toEqual([]);
  }
  set(row, "source_kind", "fixed");
  expect(row.querySelector("[data-l11-fixed]")!.hidden).toBe(false);
  set(row, "fixed", "answer:typed_name");
  set(row, "change", "default");
  set(row, "default_text", "No goal chosen");
  click(editor, "Save cell");
  expect(editor.hasAttribute("open")).toBe(false);
  expect(ui.cells("email_given")[0]!.fields[0]).toMatchObject({
    source: { const: "answer:typed_name" }, transforms: [{ default: "No goal chosen" }],
  });
  expect(validateConnectorsArea(ui.access.get())).toEqual([]);
});

it("round-trips purchase flags, frequency and screen IDs, and shows the pixel rule only on Facebook", async () => {
  const fb = partner("facebook_server"), loops = partner("loops"), ui = await mount([fb, loops]);
  const editor = ui.open("purchase", fb);
  set(editor, "event", "Purchase");
  const flags = editor.querySelectorAll("[data-l11-flag]");
  expect(flags.map(i => i.closest("label")!.textContent.trim())).toEqual([
    "First purchase only", "Plan purchases only", "Only new accounts", "Only when the browser pixel fired",
  ]);
  for (const checkbox of flags) checkbox.checked = true;
  expect(field(editor, "how_often").querySelectorAll("option").map(o => o.textContent))
    .toEqual(["Every time", "Once per page", "Once per visit"]);
  set(editor, "how_often", "session");
  const screens = field(editor, "screens");
  expect(screens.hasAttribute("multiple")).toBe(true);
  expect(screens.querySelectorAll("option").map(o => [o.value, o.textContent]))
    .toEqual([[firstScreen, "Contact"], [secondScreen, "Your goals"]]);
  selectMany(screens, firstScreen, secondScreen);
  expect(editor.querySelector('[name="parts"]')).toBeNull();
  ui.apply();
  expect(ui.square("purchase", fb).querySelectorAll(".badge").map(b => b.textContent))
    .toEqual(["First only", "Plans only", "New accounts only", "Browser pixel fired", "Once per visit", "2 screens"]);
  const [saved] = ui.cells("purchase");
  expect(saved!.rules).toEqual({ first_purchase_only: true, plans_only: true, new_accounts_only: true,
    only_if_browser_fired: true, how_often: "session", screens: [firstScreen, secondScreen] });
  ui.open("purchase", fb, "Purchase");
  expect(editor.querySelectorAll("[data-l11-flag]").every(flag => flag.checked)).toBe(true);
  expect(selections(field(editor, "screens"))).toEqual([firstScreen, secondScreen]);
  expect(field(editor, "how_often").value).toBe("session");
  ui.apply();
  expect(ui.cells("purchase")).toEqual([saved]);
  expect(validateConnectorsArea(ui.access.get())).toEqual([]);
  ui.open("purchase", loops);
  expect(editor.textContent).not.toContain("Only when the browser pixel fired");
  expect(editor.querySelector('[name="only_if_browser_fired"]')).toBeNull();
});

// R7-033: the filter names parts by their report name, with the sent name beside it.
it("offers Part seen filters by report name and removes excluded part IDs when the selected screens change", async () => {
  const loops = partner("loops"), ui = await mount([loops]);
  const editor = ui.open("part_seen", loops);
  set(editor, "event", "viewed");
  const screens = field(editor, "screens"), parts = field(editor, "parts");
  expect(parts.hasAttribute("multiple")).toBe(true);
  expect(parts.querySelectorAll("option").map(o => o.textContent)).toEqual(['email · sent as "Email"', 'first_name · sent as "First name"', 'goal · sent as "Main goal"']);
  selectMany(parts, "part_first_name", "part_goal");
  selectMany(screens, secondScreen);
  expect(parts.querySelectorAll("option").map(o => [o.value, o.textContent])).toEqual([["part_goal", 'goal · sent as "Main goal"']]);
  expect(selections(parts)).toEqual(["part_goal"]);
  ui.apply();
  const [saved] = ui.cells("part_seen");
  expect(saved!.rules).toEqual({ screens: [secondScreen], parts: ["part_goal"] });
  ui.open("part_seen", loops, "viewed");
  expect(selections(field(editor, "parts"))).toEqual(["part_goal"]);
  selectMany(field(editor, "screens"), firstScreen);
  click(editor, "Cancel");
  expect(ui.cells("part_seen")).toEqual([saved]);
});

it("edits app account actions and Amplitude identify, and offers groups only for the configured preset", async () => {
  const app = partner("app_account"), amp = partner("amplitude");
  const hook: Connector = { id: randomUUID(), name: "Partner", kind: "web", web: amp.web };
  const ui = await mount([app, amp, hook]);
  const editor = ui.open("account_made", app);
  expect(editor.querySelector('[name="event"]')).toBeNull();
  expect(field(editor, "action").querySelectorAll("option").map(o => o.textContent)).toEqual([
    "Create the account", "Save the answers", "Log checkout opened", "Set the password",
  ]);
  set(editor, "action", "set_password");
  ui.apply();
  expect(ui.cells("account_made")[0]).toMatchObject({ event: "", op: "set_password" });
  expect(ui.square("account_made", app).textContent).toContain("Set the password");
  ui.open("email_given", amp);
  expect(editor.querySelector('[name="action"]')).toBeNull();
  set(editor, "amplitude_op", "identify");
  const row = addField(editor);
  expect(field(row, "group").querySelectorAll("option").map(o => o.value)).toEqual(PRESETS.amplitude.groups);
  set(row, "field_name", "email");
  pick(row, "answer:email");
  set(row, "group", "set_once");
  ui.apply();
  expect(ui.cells("email_given")[0]).toMatchObject({ event: "$identify", op: "identify", fields: [{ group: "set_once" }] });
  expect(validateConnectorsArea(ui.access.get())).toEqual([]);
  ui.open("screen_seen", hook);
  expect(editor.querySelector('[name="amplitude_op"]')).toBeNull();
  expect(editor.querySelector("[data-l11-walk]")).toBeNull();
  expect(addField(editor).querySelector('[name="group"]')).toBeNull();
});

it("preserves stored sources, transform order and unedited filters when just the partner event name changes", async () => {
  const loops = partner("loops");
  const original: Cell = {
    key: "existing-cell", connector_id: loops.id, event: "before",
    fields: [
      { name: "description", source: { template: "{{v:goal}} ({{v:given}})", spans: {
        goal: { var: "answer:goal", format: "words" }, given: { var: "answer:first_name" },
      } }, transforms: ["trim", "upper"] },
      { name: "occurred", source: { event: "ts_iso" } }, { name: "partnerKey", source: { vault: "partner_key" } },
      { name: "count", source: { const: 0 } }, { name: "subscribed", source: { const: false } },
    ],
    rules: { how_often: "always", new_accounts_only: false, screens: [secondScreen, "old-screen", firstScreen],
      require: ["count", "description"] },
  };
  const ui = await mount([loops], [{ moment: "screen_seen", cells: [original] }]);
  const editor = ui.open("screen_seen", loops, original.event);
  set(editor, "event", "renamed");
  ui.apply();
  expect(ui.cells("screen_seen")).toEqual([{ ...original, event: "renamed" }]);
  expect(validateConnectorsArea(ui.access.get())).toEqual([]);
});

it("keeps a cell removed through the shared area from being reinserted by an open editor", async () => {
  const loops = partner("loops");
  const original: Cell = { key: "original", connector_id: loops.id, event: "lead", fields: [], rules: {} };
  const ui = await mount([loops], [{ moment: "email_given", cells: [original] }]);
  ui.open("email_given", loops, original.event);
  const replacement: Cell = { ...original, key: "replacement", event: "new lead" };
  ui.access.set({ ...ui.access.get(), plan: [{ moment: "email_given", cells: [replacement] }] });
  ui.apply();
  expect(ui.cells("email_given")).toEqual([replacement]);
});

// contract C14, L9b-02
it.each([
  ["loops", "email_given"], ["amplitude", "quote_started"], ["facebook_server", "purchase"], ["app_account", "email_given"],
] as const)("keeps saved %s mappings for %s editable and starts new cells empty", async (key, moment) => {
  const target = partner(key), other = partner("loops");
  const sibling: Cell = { key: "sibling", connector_id: other.id, event: "Other partner", fields: [], rules: {} };
  const otherMoment: Cell = { ...sibling, key: "other-moment", connector_id: target.id, event: "Other moment" };
  const saved = PRESETS[key].defaultCells[moment]!.map(cell => ({ ...cell, key: randomUUID(), connector_id: target.id }));
  const ui = await mount([target, other], [{ moment: "answer", cells: [otherMoment] }, { moment, cells: [sibling, ...saved] }]);
  const editor = ui.open(moment, target);
  expect(editor.textContent).not.toContain(walkButton);
  expect(ui.document.querySelector("[data-l11-open-copy]")?.textContent).toBe("Copy from a saved funnel");
  expect(editor.querySelectorAll("[data-l11-cell-field]")).toHaveLength(0);
  click(editor, "Cancel");
  const label = ui.square(moment, target).querySelector("button")!.textContent;
  ui.open(moment, target, label);
  expect(editor.querySelectorAll("[data-l11-cell-field]")).toHaveLength(saved[0]!.fields.length);
  ui.apply();
  expect(ui.cells(moment)).toEqual([sibling, ...saved]);
  ui.open(moment, target, label);
  click(editor, "Remove cell");
  expect(ui.cells(moment)).toEqual([sibling, ...saved.slice(1)]);
  expect(ui.cells("answer")).toEqual([otherMoment]);
  expect(validateConnectorsArea(ui.access.get())).toEqual([]);
});
