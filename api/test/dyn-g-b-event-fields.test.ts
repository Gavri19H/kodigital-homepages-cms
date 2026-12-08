// Gap-fix task B: event-plan field rows (rows 21, 22, 23, 26, 28 of the gap-fix plan).
import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { CONNECTORS_SCRIPT, L11_AREA_GLOBAL } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { PLAN_SCRIPT } from "../src/admin/leadgen/dynamic/l11/plan-script";
import { renderPlanMount } from "../src/admin/leadgen/dynamic/l11/plan-ui";
import { readConnectorsArea, ROUTES } from "../src/admin/leadgen/dynamic/l11/routes";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { resolveSource, type EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import { applyTransforms } from "../src/public/leadgen/dynamic/l11/server/transforms";
import type { Cell, CellField, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { projectConnectorsArea, type ProjectedCell, type PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import { validateConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { __resetDynamicRegistryForTests, dynAdminRoutes, registerDynAdminRoute } from "../src/public/leadgen/dynamic/registry";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL, GLOBAL_ACCOUNT } from "../src/public/leadgen/dynamic/shared/actions";
import type { DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Fields = Record<string, unknown>;
const quote = "lgq_00000000000000000000000011";
const picked = (ref: string, format?: string) => ({ template: "{{v:a}}", spans: { a: format ? { var: ref, format } : { var: ref } } });
const appAccount: Connector = { id: randomUUID(), name: "App", kind: "app_account", preset: "app_account", app_account: { base_url: "https://account.example" } };
const loops: Connector = { id: randomUUID(), name: "Loops", kind: "web", preset: "loops", web: { ...PRESETS.loops.defaults, url: "https://partner.example/events" } };
const area = (connectors: Connector[], moment: DynMoment, cells: Cell[]): ConnectorsArea => ({ v: 1, connectors, plan: [{ moment, cells }] });

describe("row 28: First word and After the first word", () => {
  it.each([
    [" Mary  Ann Smith ", ["first_word"], "Mary"], [" Mary  Ann Smith ", ["after_first_word"], "Ann Smith"],
    ["Cher", ["first_word"], "Cher"], ["Cher", ["after_first_word"], ""], ["", ["first_word"], ""],
    [undefined, ["first_word"], undefined], ["mary smith", ["after_first_word", "upper"], "SMITH"],
  ] as const)("server change of %j by %j gives %j", async (input, transforms, expected) => {
    expect(await applyTransforms(input, [...transforms])).toBe(expected);
  });

  it("saves the two changes on any field", () => {
    const cell: Cell = { key: "k", connector_id: loops.id, event: "lead", rules: {}, fields: [
      { name: "firstName", source: picked("answer:full_name"), transforms: ["first_word"] },
      { name: "lastName", source: picked("answer:full_name"), transforms: ["after_first_word"] },
    ] };
    expect(validateConnectorsArea(area([loops], "email_given", [cell]))).toEqual([]);
  });
});

describe("row 28 in the browser pixel", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it("splits one typed name into Facebook first and last name matching", async () => {
    const fbq = vi.fn();
    vi.stubGlobal("window", { location: new URL("https://quote.example/visit"), fbq });
    vi.stubGlobal("document", miniDocument("<html><head></head><body></body></html>"));
    const path = "../src/public/leadgen/dynamic/l11/client/pixels";
    const { runPixelCell } = await import(path) as { runPixelCell(cell: ProjectedCell, ctx: unknown): string[] };
    const name = (n: string, t: "first_word" | "after_first_word") => ({ n, s: picked("answer:full_name"), t: [t], g: "user_data" as const });
    runPixelCell({ k: "fb", c: "fb", e: "Lead", f: [name("fn", "first_word"), name("ln", "after_first_word")] }, {
      plan: { fb: { pixel_ids: ["11111"] }, m: {} }, eventId: "e1", props: {}, test: false,
      values: (ref: string) => ref === "answer:full_name" ? " Mary Ann  Smith " : undefined,
    });
    expect(fbq.mock.calls.find(([op]) => op === "init")).toEqual(["init", "11111", { fn: "mary", ln: "ann smith" }]);
  });
});

describe("row 26: existing accounts and the visitor's unit", () => {
  const profile = (rules: Cell["rules"], fields: CellField[] = [
    { name: "funnelSource", source: { const: "Join-funnel" } }, { name: "weight", source: picked("answer:weight") },
  ]): Cell => ({ key: "p", connector_id: appAccount.id, event: "", op: "profile", fields, rules });

  it("accepts the existing-account field list only on an app account answers save, naming its own fields", () => {
    expect(validateConnectorsArea(area([appAccount], "email_given", [profile({ existing_fields: ["funnelSource"] })]))).toEqual([]);
    expect(validateConnectorsArea(area([appAccount], "email_given", [profile({ existing_fields: ["missing"] })])))
      .toEqual([expect.objectContaining({ code: "unknown_field" })]);
    const register: Cell = { ...profile({ existing_fields: ["funnelSource"] }), op: "register" };
    expect(validateConnectorsArea(area([appAccount], "email_given", [register])).map(i => i.code)).toContain("invalid_existing_rule");
  });

  it("projects the list to the browser profile cell and keeps other projections unchanged", () => {
    const plan = projectConnectorsArea(area([appAccount], "email_given", [profile({ existing_fields: ["funnelSource"] })]))!;
    expect(plan.m.email_given![0]!.r).toEqual({ existing_fields: ["funnelSource"] });
    const plain = projectConnectorsArea(area([appAccount], "email_given", [profile({})]))!;
    expect(plain.m.email_given![0]!.r).toEqual({});
  });

  it("returns a number in the visitor's chosen unit on the server, rounded to one decimal", () => {
    const unit = { base: "kg", alt: "lb", factor: 2.205, chosen: "alt" as "alt" | "base" };
    const ctx: EventContext = {
      envelope: { event_id: "e", moment: "answer", quote_id: "q", variant_id: "v", visitor_id: "x", ts: 0, test: false, props: {} },
      values: { "answer:weight": 70 }, formatContexts: { "answer:weight": { locale: "en-US", unit } }, page: {},
    };
    expect(resolveSource(picked("answer:weight", "unit_value"), ctx)).toBe(154.4);
    expect(resolveSource(picked("answer:weight", "unit_value"), { ...ctx, formatContexts: { "answer:weight": { locale: "en-US", unit: { ...unit, chosen: "base" } } } })).toBe(70);
  });
});

describe("row 26 in the browser: app account answers save", () => {
  class Browser extends EventTarget {
    sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    [GLOBAL_ACCOUNT]?: { accessToken: string; userId: string; email: string; isReturning: boolean };
    [DYN_READY_GLOBAL]: Fields = {};
    [DYN_ADS_GLOBAL]?: unknown;
  }
  afterEach(() => { vi.unstubAllGlobals(); });

  async function run(cell: ProjectedCell, isReturning: boolean, vars: Fields, question?: unknown) {
    const win = new Browser();
    win[GLOBAL_ACCOUNT] = { accessToken: "token", userId: "u1", email: "a@example.com", isReturning };
    const fetch = vi.fn(async (_url: string, _init: { body: string }) => new Response(JSON.stringify({ success: true }), { status: 200 }));
    vi.stubGlobal("window", win);
    const doc = miniDocument('<script type="application/json" id="lg-config"></script>');
    doc.getElementById("lg-config")!.textContent = JSON.stringify({ quote_id: quote, sections: [{ components: question ? [question] : [] }] });
    vi.stubGlobal("document", doc);
    vi.stubGlobal("fetch", fetch);
    const modulePath = "../src/public/leadgen/dynamic/l11/client/account";
    const { runAccountCell } = await import(modulePath) as { runAccountCell(cell: ProjectedCell, ctx: unknown): Promise<void> };
    await runAccountCell(cell, {
      plan: { app: { base_url: "https://account.example" }, m: {} } as PublicConnectorsPlan, quotePublicId: quote, props: {},
      values: (ref: string) => vars[ref], answers: () => ({}), emit: vi.fn(),
    });
    return fetch.mock.calls.map(([url, init]) => [url, JSON.parse(init.body)]);
  }
  const fields: ProjectedCell["f"] = [
    { n: "funnelSource", s: { const: "Join-funnel" } }, { n: "primaryGoal", s: picked("answer:goal") },
    { n: "firstName", s: picked("answer:full_name"), t: ["first_word"] },
    { n: "lastName", s: picked("answer:full_name"), t: ["after_first_word"] },
  ];
  const vars = { "answer:goal": "energy", "answer:full_name": " Mary Ann Smith " };

  it("sends only the chosen fields for an existing account and every field for a new one", async () => {
    const cell: ProjectedCell = { k: "p", c: "app", op: "profile", f: fields, r: { existing_fields: ["funnelSource"] } };
    expect(await run(cell, true, vars)).toEqual([["https://account.example/users/profile", { funnelSource: "Join-funnel" }]]);
    expect(await run(cell, false, vars)).toEqual([["https://account.example/users/profile",
      { funnelSource: "Join-funnel", primaryGoal: "energy", firstName: "Mary", lastName: "Ann Smith" }]]);
  });

  it("sends a weight in the visitor's chosen unit", async () => {
    const cell: ProjectedCell = { k: "p", c: "app", op: "profile", f: [{ n: "weight", s: picked("answer:weight", "unit_value") }], r: {} };
    const question = { type: "NumberQuestion", question_id: "q_weight", question_key: "weight", internal_field: "field_12",
      dyn: { units: { base: "kg", alt: "lb", factor: 2.205 } } };
    expect(await run(cell, false, { "answer:weight": 70, "ready:unit_field_12": "alt" }, question))
      .toEqual([["https://account.example/users/profile", { weight: 154.4 }]]);
    expect(await run(cell, false, { "answer:weight": 70, "ready:unit_field_12": "base" }, question))
      .toEqual([["https://account.example/users/profile", { weight: 70 }]]);
  });
});

describe("row 21: values in the cell picker", () => {
  beforeEach(() => { __resetDynamicRegistryForTests(); ensureDynamicRegistered(); });
  afterEach(() => { __resetDynamicRegistryForTests(); });

  it("lists the full ad record, the Google conversion result, the A/B arm and the checkout values", async () => {
    const db = createDb("0092");
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (11, ?, 'B', 'quote_funnel', '[]')").run(quote);
    try {
      const res = await admin.request("/api/admin/leadgen/dyn/variables?quote_id=" + quote, {}, env(db), ctxCapture().ctx);
      expect(res.status).toBe(200);
      const { groups } = await res.json() as { groups: Array<{ group: string; items: Array<{ id: string; label: string }> }> };
      const ids = (group: string) => groups.find(g => g.group === group)?.items.map(i => i.id) ?? [];
      expect(ids("Visit")).toContain("ready:ad_ids");
      expect(ids("This moment")).toContain("ready:m_google_conversion");
      expect(ids("Ready-made")).toContain("ready:ab_variant");
      expect(ids("Checkout")).toEqual(expect.arrayContaining(["ready:offer_arm", "ready:payment_provider"]));
    } finally { db.close(); }
  });

  it("delivers a picked A/B arm under an operator-named experiment field", () => {
    const cell: Cell = { key: "k", connector_id: loops.id, event: "paywall_view", rules: {}, fields: [
      { name: "exp.walk_paywall", source: picked("ready:ab_variant") },
      { name: "arm_reason", source: picked("ready:offer_arm") },
    ] };
    const value = area([loops], "screen_seen", [cell]);
    expect(validateConnectorsArea(value)).toEqual([]);
    expect(projectConnectorsArea(value)!.m.screen_seen![0]!.v).toEqual(["ready:ab_variant", "ready:offer_arm"]);
  });
});

// ---- Admin editor ----------------------------------------------------------------------------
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
    const target = square.querySelectorAll("button").find(b => label === undefined ? b.textContent === "+" : b.textContent === label)!;
    target.click();
    return editor;
  }
  const cells = (moment: DynMoment) => window[L11_AREA_GLOBAL].get().plan.filter(r => r.moment === moment).flatMap(r => r.cells);
  return { editor, open, cells, apply: () => button(editor, "Save cell").click() };
}

function pickInto(row: MiniNode, ref: string) {
  const input = control(row, "variable");
  input.value = "{{v:s1}}";
  input.setAttribute("data-dyn-spans", JSON.stringify({ s1: { var: ref } }));
  input.fire("input");
  input.fire("change");
}

describe("event-plan editor (rows 21, 22, 23, 26, 28)", () => {
  beforeEach(() => {
    requests = [];
    __resetDynamicRegistryForTests();
    ensureDynamicRegistered();
    for (const route of ROUTES) {
      if (!dynAdminRoutes().some(r => r.path === route.path && r.method === route.method)) registerDynAdminRoute(route);
    }
    db = createDb("0084");
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (11, ?, 'B', 'quote_funnel', '[]')").run(quote);
  });
  afterEach(async () => {
    await Promise.all(requests);
    db.close();
    __resetDynamicRegistryForTests();
  });

  it("picks an event detail as the source and restores it", async () => {
    const ui = await mount([loops]);
    const editor = ui.open("email_given", loops);
    set(control(editor, "event"), "lead");
    button(editor, "Add field").click();
    const row = editor.querySelectorAll("[data-l11-cell-field]").at(-1)!;
    set(control(row, "field_name"), "captureDate");
    const kind = control(row, "source_kind");
    expect(kind.querySelectorAll("option").map(o => o.textContent)).toEqual(["Variable", "Fixed value", "Event detail"]);
    set(kind, "event");
    const detail = control(row, "event_detail");
    expect(row.querySelector("[data-l11-event-detail]")!.hidden).toBe(false);
    expect(detail.querySelectorAll("option").map(o => o.value)).toEqual(
      ["event_id", "event_name", "ts_ms", "ts_s", "ts_iso", "page_url", "referrer", "user_agent", "client_ip", "test"]);
    set(detail, "ts_iso");
    ui.apply();
    expect(ui.cells("email_given")[0]!.fields).toEqual([{ name: "captureDate", source: { event: "ts_iso" }, group: "event" }]);
    const reopened = ui.open("email_given", loops, "lead");
    const again = reopened.querySelectorAll("[data-l11-cell-field]")[0]!;
    expect(control(again, "source_kind").value).toBe("event");
    expect(control(again, "event_detail").value).toBe("ts_iso");
  });

  it("chains several changes with + another change and saves them in order", async () => {
    const ui = await mount([loops]);
    const editor = ui.open("email_given", loops);
    set(control(editor, "event"), "lead");
    button(editor, "Add field").click();
    const row = editor.querySelectorAll("[data-l11-cell-field]").at(-1)!;
    set(control(row, "field_name"), "lastName");
    pickInto(row, "answer:full_name");
    expect(control(row, "change").querySelectorAll("option").map(o => o.textContent))
      .toEqual(expect.arrayContaining(["First word", "After the first word", "In the visitor's unit"]));
    set(control(row, "change"), "after_first_word");
    button(row, "+ another change").click();
    set(row.querySelectorAll('[name="change"]')[1]!, "trim");
    button(row, "+ another change").click();
    set(row.querySelectorAll('[name="change"]')[2]!, "upper");
    ui.apply();
    expect(ui.cells("email_given")[0]!.fields[0]).toMatchObject({ name: "lastName", transforms: ["after_first_word", "trim", "upper"] });
    const reopened = ui.open("email_given", loops, "lead");
    const again = reopened.querySelectorAll("[data-l11-cell-field]")[0]!;
    expect(again.querySelectorAll('[name="change"]').map(s => s.value)).toEqual(["after_first_word", "trim", "upper"]);
    button(again.querySelectorAll("[data-l11-change-step]")[1]!, "Remove change").click();
    ui.apply();
    expect(ui.cells("email_given")[0]!.fields[0]!.transforms).toEqual(["after_first_word", "upper"]);
  });

  it("keeps a picked unit format as the first change and sets the number change after it", async () => {
    const ui = await mount([loops]);
    const editor = ui.open("email_given", loops);
    set(control(editor, "event"), "lead");
    button(editor, "Add field").click();
    const row = editor.querySelectorAll("[data-l11-cell-field]").at(-1)!;
    set(control(row, "field_name"), "weight");
    pickInto(row, "answer:weight");
    set(control(row, "change"), "unit");
    ui.apply();
    expect(ui.cells("email_given")[0]!.fields[0]).toEqual({ name: "weight", group: "event",
      source: { template: "{{v:s1}}", spans: { s1: { var: "answer:weight", format: "unit_value" } } } });
  });

  it("skips the event when a ticked field is empty", async () => {
    const ui = await mount([loops]);
    const editor = ui.open("email_given", loops);
    set(control(editor, "event"), "lead");
    for (const name of ["email", "plan"]) {
      button(editor, "Add field").click();
      const row = editor.querySelectorAll("[data-l11-cell-field]").at(-1)!;
      set(control(row, "field_name"), name);
      pickInto(row, "answer:" + name);
    }
    const rows = editor.querySelectorAll("[data-l11-cell-field]");
    const skip = control(rows[1]!, "skip_if_empty");
    expect(skip.closest("label")!.textContent.trim()).toBe("Skip the event if empty");
    skip.checked = true;
    ui.apply();
    expect(ui.cells("email_given")[0]!.rules).toEqual({ require: ["plan"] });
    const reopened = ui.open("email_given", loops, "lead");
    expect(reopened.querySelectorAll('[name="skip_if_empty"]').map(c => c.checked)).toEqual([false, true]);
  });

  it("chooses what an app account answers save sends for an existing account", async () => {
    const ui = await mount([appAccount]);
    const editor = ui.open("email_given", appAccount);
    set(control(editor, "action"), "profile");
    for (const name of ["funnelSource", "primaryGoal"]) {
      button(editor, "Add field").click();
      const row = editor.querySelectorAll("[data-l11-cell-field]").at(-1)!;
      set(control(row, "field_name"), name);
      pickInto(row, "answer:" + name);
    }
    const existing = control(editor, "existing_accounts");
    expect(existing.querySelectorAll("option").map(o => o.textContent))
      .toEqual(["Send every field", "Send nothing", "Send only these fields"]);
    expect(control(editor, "new_accounts_only").closest("label")!.hidden).toBe(true);
    set(existing, "only");
    const rows = editor.querySelectorAll("[data-l11-cell-field]");
    expect(rows[0]!.querySelector("[data-l11-existing-field]")!.hidden).toBe(false);
    control(rows[0]!, "existing_field").checked = true;
    ui.apply();
    const [cell] = ui.cells("email_given");
    expect(cell).toMatchObject({ op: "profile", rules: { existing_fields: ["funnelSource"] } });
    expect(validateConnectorsArea({ v: 1, connectors: [appAccount], plan: [{ moment: "email_given", cells: [cell!] }] })).toEqual([]);
    const reopened = ui.open("email_given", appAccount, "Save the answers");
    expect(control(reopened, "existing_accounts").value).toBe("only");
    set(control(reopened, "existing_accounts"), "none");
    ui.apply();
    expect(ui.cells("email_given")[0]!.rules).toEqual({ new_accounts_only: true });
  });
});

it("leaves an untouched saved cell byte-identical after the editor round trip", async () => {
  requests = [];
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  db = createDb("0084");
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (11, ?, 'B', 'quote_funnel', '[]')").run(quote);
  try {
    const original: Cell = { key: "c", connector_id: loops.id, event: "lead", rules: { require: ["b", "a"] }, fields: [
      { name: "a", source: picked("answer:x", "words"), transforms: ["trim", { default: "none" }, "upper"] },
      { name: "b", source: { event: "ts_ms" } }, { name: "k", source: { vault: "partner_key" } },
    ] };
    const ui = await mount([loops], [{ moment: "email_given", cells: [original] }]);
    ui.open("email_given", loops, "lead");
    ui.apply();
    expect(ui.cells("email_given")).toEqual([original]);
    expect((await readConnectorsArea(env(db).DB, 11))!.plan[0]!.cells).toEqual([original]);
  } finally {
    await Promise.all(requests);
    db.close();
    __resetDynamicRegistryForTests();
  }
});
