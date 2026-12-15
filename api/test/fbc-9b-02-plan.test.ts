import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { CONNECTORS_SCRIPT, L11_AREA_GLOBAL } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { PLAN_SCRIPT } from "../src/admin/leadgen/dynamic/l11/plan-script";
import { renderPlanMount } from "../src/admin/leadgen/dynamic/l11/plan-ui";
import { readConnectorSections, readConnectorsArea } from "../src/admin/leadgen/dynamic/l11/routes";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { Cell, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const source = "lgq_00000000000000000000000001";
const target = "lgq_00000000000000000000000002";
const shared = "lgs_shared", oldScreen = "lgs_source", ourScreen = "lgs_target";
const from: Connector = { id: crypto.randomUUID(), name: "Our <partner>", kind: "web",
  web: { url: "https://source.invalid/events", method: "POST", headers: [], body: "json" } };
const to: Connector = { ...from, id: crypto.randomUUID(), web: { ...from.web!, url: "https://target.invalid/events" } };
const other: Connector = { ...to, id: crypto.randomUUID(), name: "Other connection" };
const event = (connector: Connector, key: string): Cell => ({ key, event: key, connector_id: connector.id, fields: [], rules: {} });
const area = (connectors: Connector[], plan: ConnectorsArea["plan"] = []): ConnectorsArea => ({ v: 1, connectors, plan });
let db: SqliteDb;
let requests: Promise<Response>[];

function place(quote: number, id: number, sectionId: number) {
  db.prepare("INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, position) VALUES (?, ?, ?, ?)").run(id, "lgpg_" + id, quote, id);
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (page_id, quote_id, section_id, position) VALUES (?, ?, ?, ?)").run(id, quote, sectionId, id);
}

beforeEach(() => {
  // Vitest normally enables the dynamic admin routes only for dyn-* test files.
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  requests = [];
  db = createDb();
  const quote = db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, 'quote_funnel', '[]')");
  quote.run(1, source, "Member signup");
  quote.run(2, target, "New membership");
  const section = db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, ?, ?, 'quote_funnel', 'life', '', ?)`);
  for (const [id, publicId, name, key] of [
    [1, oldScreen, "Your account", "source_key"], [2, ourScreen, "Your account", "target_key"], [3, shared, "Your account details", "common_key"],
  ] as const) {
    section.run(id, publicId, name, JSON.stringify({ components: [{ type: "FreeTextQuestion", question_id: "part_" + key,
      internal_field: key, question_key: key, props: { label: "Chosen phrase" } }] }));
  }
  place(1, 1, 1);
  place(2, 2, 2);
  place(1, 3, 3);
  place(2, 4, 3);
});

afterEach(async () => {
  await Promise.all(requests);
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  db.close();
});

function store(id: number, value: ConnectorsArea) {
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'connectors', ?)").run(id, JSON.stringify(value));
}
function choose(input: MiniNode, value: string) {
  input.value = value;
  expect(input.value).toBe(value);
  input.fire("change");
}
async function mount(value: ConnectorsArea) {
  store(2, value);
  const bindings = env(db);
  const html = await renderConnectorsPanel({ db: bindings.DB, quoteId: 2 }, { planHtml: renderPlanMount() });
  const document = miniDocument(html);
  const confirm = vi.fn(() => true);
  const window = { confirm } as { confirm: typeof confirm; [L11_AREA_GLOBAL]: { get(): ConnectorsArea; set(area: ConnectorsArea): void } };
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    const response = Promise.resolve(admin.request(url, init, bindings, ctxCapture().ctx));
    requests.push(response);
    return response;
  });
  runInNewContext(CONNECTORS_SCRIPT + "\n" + PLAN_SCRIPT, { window, document, crypto, fetch });
  const get = (selector: string) => {
    const node = document.querySelector(selector);
    if (!node) throw new Error("Missing " + selector);
    return node;
  };
  const draft = () => window[L11_AREA_GLOBAL].get();
  const startCopy = async () => {
    get("[data-l11-open-copy]").click();
    const selector = get('[name="source_quote"]');
    await vi.waitFor(() => expect(selector.disabled).toBe(false));
    expect(selector.querySelectorAll("option").map(o => o.value)).not.toContain(target);
    choose(selector, source);
    await vi.waitFor(() => expect(get("[data-l11-copy-status]").textContent).not.toContain("Loading"));
  };
  const match = (ref: string) => get('[data-l11-source-ref="' + ref + '"]');
  const save = async () => {
    get("[data-l11-save]").click();
    await vi.waitFor(() => expect(get("[data-l11-status]").textContent).toBe("Saved"));
    return (await readConnectorsArea(bindings.DB, 2))!;
  };
  return { document, get, draft, startCopy, match, save, confirm, fetch };
}

it("lists every saved cell, waits for explicit matches, and appends the mapped cells in source order", async () => {
  const saved: Cell = { ...event(from, "Viewed <screen>"), rules: { screens: [oldScreen, shared], parts: ["part_source_key"],
    how_often: "session", require: ["phrase"] }, fields: [{ name: "phrase", source: { template: "ID {{v:q}}",
    spans: { q: { var: "answer:source_key", format: "words" } } }, transforms: ["trim"] }] };
  const again = { ...event(from, "Viewed again"), rules: { screens: [oldScreen] } };
  const original = area([from], [{ moment: "part_seen", cells: [saved] }, { moment: "answer", cells: [event(from, "Answered"), again] }]);
  store(1, original);
  const existing = area([to], [{ moment: "answer", cells: [event(to, "Keep me")] }]);
  const ui = await mount(existing);
  await ui.startCopy();
  const rows = ui.get("[data-l11-copy-cells]").querySelectorAll("tr");
  expect(rows.map(r => r.querySelectorAll("td").slice(0, 3).map(td => td.textContent))).toEqual([
    ["Part seen", from.name, saved.event], ["Answer", from.name, "Answered"], ["Answer", from.name, again.event],
  ]);
  expect(ui.document.querySelector("partner")).toBeNull();
  // Equal names, a shared word, and a single compatible connection are all insufficient.
  for (const ref of [oldScreen, from.id, "answer:source_key", "part_source_key"]) expect(ui.match(ref).value).toBe("");
  expect(ui.match(shared).value).toBe(shared);
  expect(ui.match(oldScreen).querySelector('option[value=""]')?.textContent).toBe("Choose a screen");
  choose(ui.match(from.id), to.id);
  choose(ui.match("answer:source_key"), "answer:target_key");
  choose(ui.match("part_source_key"), "part_target_key");
  expect(ui.get("[data-l11-copy-status]").textContent).toContain("2 cells");
  ui.get("[data-l11-apply-copy]").click();
  expect(ui.draft()).toEqual(existing);
  expect(rows).toHaveLength(3);
  choose(ui.match(oldScreen), ourScreen);
  expect(rows[2]!.textContent).toContain("Your account");
  expect(ui.get("[data-l11-apply-copy]").textContent).toBe("Copy these 3 cells");
  // contract C14, L9b-26: copy is checked by the server preview route
  await vi.waitFor(() => expect(ui.get("[data-l11-copy-status]").textContent).not.toContain("Checking"));
  ui.get("[data-l11-apply-copy]").click();
  const result = await ui.save();
  expect(result).toEqual(ui.draft());
  expect(result.connectors).toEqual([to]);
  expect(result.plan[0]).toEqual(existing.plan[0]);
  const copied = result.plan.slice(1).flatMap(row => row.cells);
  expect(copied.map(c => c.event)).toEqual([saved.event, "Answered", again.event]);
  expect(copied.every(c => c.connector_id === to.id)).toBe(true);
  const keys = [...original.plan, ...result.plan].flatMap(row => row.cells.map(c => c.key));
  expect(new Set(keys).size).toBe(keys.length);
  expect(copied[0]!.rules).toEqual({ ...saved.rules, screens: [ourScreen, shared], parts: ["part_target_key"] });
  expect(copied[0]!.fields[0]).toEqual({ name: "phrase", source: { template: "ID {{v:q}}",
    spans: { q: { var: "answer:target_key", format: "words" } } }, transforms: ["trim"] });
  expect(copied[2]!.rules.screens).toEqual([ourScreen]);
  expect(validateConnectorsForSave(result)).toEqual([]);
  expect(await readConnectorsArea(env(db).DB, 1)).toEqual(original);
});

it("keeps a cell with an unavailable screen in the preview and discards only the cancelled proposal", async () => {
  store(1, area([from], [{ moment: "screen_seen", cells: [
    { ...event(from, "Retired screen seen"), rules: { screens: ["retired_screen"] } },
  ] }]));
  const existing = area([to], [{ moment: "screen_seen", cells: [event(to, "Already here")] }]);
  const ui = await mount(existing);
  await ui.startCopy();
  choose(ui.match(from.id), to.id);
  expect(ui.get("[data-l11-copy-cells]").textContent).toContain("Retired screen seen");
  expect(ui.match("retired_screen").value).toBe("");
  expect(ui.get("[data-l11-apply-copy]").disabled).toBe(true);
  ui.get("[data-l11-cancel-copy]").click();
  expect(ui.draft()).toEqual(existing);
  await ui.startCopy();
  expect(ui.match(from.id).value).toBe("");
  expect(ui.get("[data-l11-copy-cells]").querySelectorAll("tr")).toHaveLength(1);
  expect(ui.fetch.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
});

it("reads later pages of saved funnels and distinguishes an empty plan from an unreadable one", async () => {
  const insert = db.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'quote_funnel', '[]')");
  for (let i = 0; i < 102; i++) insert.run("lgq_" + String(i + 10).padStart(26, "0"), "Saved " + i);
  const ui = await mount(area([to]));
  await ui.startCopy();
  expect(ui.fetch.mock.calls.some(([url]) => url.endsWith("&page=2"))).toBe(true);
  expect(ui.get("[data-l11-copy-status]").textContent).toContain("no event cells");
  expect(ui.get("[data-l11-apply-copy]").disabled).toBe(true);
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, 'connectors', '{}')").run();
  const selector = ui.get('[name="source_quote"]');
  choose(selector, "");
  choose(selector, source);
  await vi.waitFor(() => expect(ui.get("[data-l11-copy-status]").textContent).toContain("Could not load"));
  expect(ui.get("[data-l11-apply-copy]").disabled).toBe(true);
  expect(ui.draft().plan).toEqual([]);
});

it("turns whole rows and columns off and on without inventing cells, changing keys, or merging repeated moments", async () => {
  const initial = area([to, other], [
    { moment: "screen_seen", cells: [event(to, "First"), event(other, "Second"), event(to, "Third")] },
    { moment: "answer", cells: [event(other, "Fourth"), event(to, "Fifth")] },
    { moment: "screen_seen", cells: [event(other, "Sixth")] },
  ]);
  const ui = await mount(initial);
  const toggle = (label: string) => ui.get("[data-l11-grid]").querySelectorAll('input[type="button"]')
    .find(input => input.getAttribute("aria-label") === label)!.click();
  ui.confirm.mockReturnValueOnce(false);
  toggle("Row off · Screen seen");
  expect(ui.confirm).toHaveBeenCalledWith("Turn off 4 cells for Screen seen?");
  expect(ui.draft()).toEqual(initial);
  toggle("Column off · " + to.name);
  expect(ui.draft().plan.map(row => row.cells.map(c => c.event))).toEqual([["Second"], ["Fourth"], ["Sixth"]]);
  toggle("Row off · Screen seen");
  expect(ui.draft().plan.map(row => row.cells.map(c => c.event))).toEqual([[], ["Fourth"], []]);
  toggle("Row on · Screen seen");
  toggle("Column on · " + to.name);
  expect(JSON.stringify(ui.draft())).toBe(JSON.stringify(initial));
  toggle("Row on · Account made");
  expect(ui.get("[data-l11-grid-status]").textContent).toContain("no cells to restore");
  expect(ui.draft()).toEqual(initial);
  toggle("Row off · Screen seen");
  const stored = await ui.save();
  expect(stored.plan.map(row => row.cells)).toEqual([[], initial.plan[1]!.cells, []]);
  expect(projectConnectorsArea(initial)?.m.screen_seen).toBeTruthy();
  expect(projectConnectorsArea(stored)?.m.screen_seen ?? []).toHaveLength(0);
  expect(projectConnectorsArea(stored)?.m.answer).toEqual(projectConnectorsArea(initial)?.m.answer);
});

it("opens and saves an unchanged plan without writing or changing its validation or visitor projection", async () => {
  const kept = { ...event(to, "Legacy event"), rules: { screens: ["old-id", shared], first_purchase_only: false } };
  const initial = area([to], [{ moment: "screen_seen", cells: [] }, { moment: "screen_seen", cells: [kept] }]);
  const ui = await mount(initial);
  const row = () => db.prepare("SELECT json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id=2").get();
  const before = row();
  const projected = JSON.stringify(projectConnectorsArea(initial));
  ui.get("[data-l11-cell-key]").click();
  expect(ui.get('[name="screens"]').textContent).toContain("Custom (kept)");
  ui.get("[data-l11-apply-cell]").click();
  ui.get("[data-l11-save]").click();
  expect(ui.fetch).not.toHaveBeenCalled();
  expect(row()).toEqual(before);
  expect(JSON.stringify(ui.draft())).toBe(JSON.stringify(initial));
  expect(validateConnectorsForSave(ui.draft())).toEqual(validateConnectorsForSave(initial));
  expect(JSON.stringify(projectConnectorsArea(ui.draft()))).toBe(projected);
});

it.each([true, false])("runs a copied account action with its chosen target question and screen (save succeeds: %s)", async ok => {
  const app: Connector = { id: crypto.randomUUID(), name: "Accounts", kind: "app_account", app_account: { base_url: "https://source.invalid" } };
  const ours = { ...app, id: crypto.randomUUID(), app_account: { base_url: "https://stand-in.invalid" } };
  store(1, area([app], [
    { moment: "email_given", cells: [{ ...event(app, "Begin"), op: "register", fields: [{ name: "email", source: { const: "member@example.com" } }] }] },
    { moment: "screen_seen", cells: [{ ...event(app, "Finish"), op: "set_password", rules: { screens: [oldScreen] }, fields: [
      { name: "password", source: { template: "{{v:q}}", spans: { q: { var: "answer:source_key" } } } },
    ] }] },
  ]));
  const ui = await mount(area([ours]));
  await ui.startCopy();
  choose(ui.match(app.id), ours.id);
  choose(ui.match(oldScreen), ourScreen);
  choose(ui.match("answer:source_key"), "answer:target_key");
  // contract C14, L9b-26: copy is checked by the server preview route
  await vi.waitFor(() => expect(ui.get("[data-l11-copy-status]").textContent).not.toContain("Checking"));
  ui.get("[data-l11-apply-copy]").click();
  const plan = projectConnectorsArea(await ui.save())!;
  expect(plan.m.screen_seen?.[0]?.r?.screens).toEqual([ourScreen]);
  const document = miniDocument('<script id="lg-config" type="application/json"></script>');
  const sections = await readConnectorSections(env(db).DB, 2);
  document.getElementById("lg-config")!.textContent = JSON.stringify({ quote_id: target, sections: sections.map(s => ({ components: s.nodes })) });
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", new EventTarget());
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url === ours.app_account.base_url + "/auth/register") return Response.json({ success: true,
      data: { accessToken: "fixture", user: { id: "member", email: "member@example.com" } } });
    expect(url).toBe(ours.app_account.base_url + "/users/profile");
    expect(JSON.parse(String(init.body))).toEqual({ password: "fixture-only" });
    return Response.json({ success: ok });
  });
  vi.stubGlobal("fetch", fetch);
  const ctx = { plan, props: {}, quotePublicId: target, values: () => undefined,
    answers: () => ({ target_key: "fixture-only" }), emit: vi.fn() };
  const accountModule = "../src/public/leadgen/dynamic/l11/client/account";
  const { runAccountCell } = await import(accountModule);
  await runAccountCell(plan.m.email_given![0], ctx);
  await runAccountCell(plan.m.screen_seen![0], ctx);
  expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(["/auth/register", "/users/profile"]);
  expect(ctx.emit.mock.calls).toEqual(ok ? [["account_made", { email: "member@example.com", first_name: "" }]] : []);
});
