// Connections and event plan: nothing is lost or sent empty without a word.
// R6B-28 "A hand-made quote maps its own answers, or the editor warns" · OL-07 "A pixel name that cannot work is refused or warned about"
// R7-246 "A hidden answer named in a web cell is refused or warned about" · R7-336 "Error goes away once the field is filled"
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
import { PIXEL_PRESET_KEYS, type Cell, type CellField, type Connector, type ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode } from "../src/admin/leadgen/inspector/engine";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { leadgenComponentName } from "../src/public/leadgen/components/content-schema";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { COMPONENT_CATALOG } from "../src/public/leadgen/components/registry";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { PIXEL_PRESETS } from "../src/public/leadgen/dynamic/l11/shared/pixel-presets";
import { validateConnectorsArea, validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { __resetDynamicRegistryForTests, dynAdminRoutes, registerDynAdminRoute } from "../src/public/leadgen/dynamic/registry";
import type { DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const quote = "lgq_00000000000000000000000009";
const path = `/api/admin/leadgen/dyn/l11/quotes/${quote}/connectors`;
let db: SqliteDb;
let requests: Promise<Response>[];

const question = (key: string, stored: string, dyn?: object) => ({
  type: "FreeTextQuestion", question_id: "part_" + key, question_key: key, internal_field: stored, answer_type: "string",
  props: { label: key, ...(dyn && { dyn }) },
});
function section(id: number, components: object[], placed = true, mode: string | null = null) {
  db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
    VALUES (?, ?, ?, 'quote_funnel', 'life', 'Screen', ?, COALESCE(?, 'inline'))`).run(id, "lgs_" + id, "Screen " + id, JSON.stringify({ components }), mode);
  if (!placed) return;
  db.prepare("INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, position) VALUES (?, ?, 9, ?)").run(id, "lgpg_" + id, id);
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (page_id, quote_id, section_id, position) VALUES (?, 9, ?, ?)").run(id, id, id);
}

beforeEach(async () => {
  requests = [];
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  for (const route of ROUTES) {
    if (!dynAdminRoutes().some(r => r.path === route.path && r.method === route.method)) registerDynAdminRoute(route);
  }
  db = createDb("0098");
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (9, ?, 'Hand-built', 'quote_funnel', '[]')").run(quote);
  db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (51, 'lgf_00000000000000000000000051', 9, 'Funnel')").run();
  // A hand-built quote: its own report names, not the walk's first_name and primary_goal.
  section(71, [question("your_name", "stored_name"), question("your_goal", "stored_goal")]);
  section(72, [question("private_pin", "stored_pin", { hidden_typing: { min_length: 4 } })]);
  await markNewerEngine(db, 51);
});
afterEach(async () => {
  await Promise.all(requests);
  db.close();
  __resetDynamicRegistryForTests();
});

const hook = (): Connector => ({ id: randomUUID(), name: "Partner", kind: "web", web: { method: "POST", url: "https://partner.example/events", body: "json", headers: [] } });
const ads = (): Connector => ({ id: randomUUID(), name: "Ads", kind: "google_ads", google_ads: { tag_id: "AW-123" } });
const answer = (name: string, key: string, extra: Partial<CellField> = {}): CellField =>
  ({ name, source: { template: "{{v:x}}", spans: { x: { var: `answer:${key}` } } }, ...extra });
const cell = (connector: Connector, event: string, fields: CellField[], rules: Cell["rules"] = {}): Cell =>
  ({ key: randomUUID(), connector_id: connector.id, event, fields, rules });
const save = (body: unknown) => admin.request(path, {
  method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
}, env(db), ctxCapture().ctx);
const store = (area: ConnectorsArea) => db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (9, 'connectors', ?)").run(JSON.stringify(area));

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
function pick(row: MiniNode, ref: string) {
  const input = field(row, "variable");
  input.value = "{{v:s1}}";
  input.setAttribute("data-dyn-spans", JSON.stringify({ s1: { var: ref } }));
  input.fire("input");
  input.fire("change");
}
async function mount() {
  const bindings = env(db);
  const document = miniDocument(await renderConnectorsPanel({ db: bindings.DB, quoteId: 9 }, { planHtml: renderPlanMount() }));
  const window = {} as Record<typeof L11_AREA_GLOBAL, { get(): ConnectorsArea; set(area: ConnectorsArea): void }>;
  const fetch = (url: string, init?: RequestInit) => {
    const response = Promise.resolve(admin.request(url, init, bindings, ctxCapture().ctx));
    requests.push(response);
    return response;
  };
  runInNewContext(CONNECTORS_SCRIPT + "\n" + PLAN_SCRIPT, { document, window, fetch, crypto });
  const square = (moment: DynMoment, connector: Connector) => document.querySelector("table[data-l11-grid]")!
    .querySelector(`[data-l11-moment="${moment}"]`)!.querySelector(`[data-l11-connector="${connector.id}"]`)!;
  const editor = document.querySelector("dialog[data-l11-cell]")!;
  return {
    document, editor, square, access: window[L11_AREA_GLOBAL],
    status: () => editor.querySelector("[data-l11-cell-status]")!.textContent,
    summary: () => document.querySelector("[data-l11-answer-warning]")?.textContent ?? "",
    open(moment: DynMoment, connector: Connector, name = "+") { click(square(moment, connector), name); },
  };
}

describe("R6B-28 a cell that reads an answer this funnel does not have says so", () => {
  it("names the fields in the cell and above the plan, on load and after a repair, and stays quiet for the funnel's own answers", async () => {
    const partner = hook();
    const lead = cell(partner, "lead", [answer("firstName", "first_name"), answer("goal", "primary_goal"), answer("nick", "your_name")]);
    const own = cell(partner, "signup", [answer("firstName", "your_name"), answer("byId", "q_part_your_goal"), answer("byField", "stored_goal")]);
    store({ v: 1, connectors: [partner], plan: [{ moment: "email_given", cells: [lead] }, { moment: "purchase", cells: [own] }] });
    const ui = await mount();
    expect(ui.square("email_given", partner).textContent).toContain("Sends no value for firstName, goal: this funnel has no such question.");
    expect(ui.square("purchase", partner).textContent).not.toContain("no such question");
    expect(ui.summary()).toBe("1 event uses answers this funnel does not have. Open the marked cell and choose a question of this funnel.");

    ui.open("email_given", partner, "lead");
    const rows = ui.editor.querySelectorAll("[data-l11-cell-field]");
    pick(rows[0]!, "answer:your_name");
    pick(rows[1]!, "answer:your_goal");
    click(ui.editor, "Save cell");
    expect(ui.square("email_given", partner).textContent).not.toContain("no such question");
    expect(ui.summary()).toBe("");
    // The warning never blocks a save, and the repaired plan reloads without it.
    ui.document.querySelector("[data-l11-save]")!.click();
    await vi.waitFor(() => expect(ui.document.querySelector("[data-l11-status]")!.textContent).toBe("Saved"));
    expect((await mount()).summary()).toBe("");
  });

  it("says the event is never sent when the empty field must be filled, and accepts a default text", async () => {
    const partner = hook();
    const skipped = cell(partner, "lead", [answer("firstName", "first_name")], { require: ["firstName"] });
    const filled = cell(partner, "signup", [answer("firstName", "first_name", { transforms: [{ default: "Friend" }] })], { require: ["firstName"] });
    store({ v: 1, connectors: [partner], plan: [{ moment: "email_given", cells: [skipped] }, { moment: "purchase", cells: [filled] }] });
    const ui = await mount();
    expect(ui.square("email_given", partner).textContent).toContain("Never sent: firstName must be filled, and this funnel has no such question.");
    expect(ui.square("purchase", partner).textContent).not.toContain("no such question");
  });

  it("knows both names of a name question and the answers of a pop-up that a rule opens", async () => {
    section(73, [{ type: "NameFieldsGroup", question_id: "both", question_key: "first_name", props: {} }]);
    section(74, [question("offer_code", "stored_code")], false, "popup");
    db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (9, 'popups', ?)").run(JSON.stringify({ rules: [
      { id: "r1", popup: "lgs_74", trigger: { kind: "leave" }, once: true },
    ] }));
    const partner = hook();
    store({ v: 1, connectors: [partner], plan: [{ moment: "purchase", cells: [
      cell(partner, "signup", [answer("first", "first_name"), answer("last", "last_name"), answer("code", "offer_code")]),
    ] }] });
    expect((await mount()).summary()).toBe("");
  });
});

describe("OL-07 a pixel name or address that can never work is refused", () => {
  const custom = (change: { global?: string; script_url?: string; name_var?: string; style?: "fn" | "method" | "push"; init?: string }): Connector => {
    const { script_url = "https://px.example/tag.js?id={id}", ...call } = change;
    return { id: randomUUID(), name: "My pixel", kind: "pixel", pixel: { script_url, pixel_id: "PX-9", call: { global: "myq", style: "fn", track: "track", ...call } } };
  };
  const area = (connector: Connector): ConnectorsArea => ({ v: 1, connectors: [connector], plan: [] });

  // client/pixels.ts customPixel never takes a name the page already has.
  it.each(["fetch", "name", "event", "status", "history", "crypto", "onload", "when", "JSON", "Image", "Map", "toString", "undefined", "__LG_DYN__"])(
    "refuses the taken name %s with the connection and the name in the message, and stores nothing", async global => {
      const response = await save(area(custom({ global })));
      expect(response.status).toBe(400);
      const { issues } = await response.json() as { issues: Array<{ path: string; message: string }> };
      expect(issues).toEqual([{ path: "connectors[0].pixel.call.global", code: "pixel_name_taken",
        message: `My pixel: the browser or the page already uses the name "${global}", so this pixel never sends. Enter the name from the pixel's own code.` }]);
      expect(await readConnectorsArea(env(db).DB, 9)).toEqual({ v: 1, connectors: [], plan: [] });
    });

  it("refuses a taken second name and a queue class the browser already has", () => {
    expect(validateConnectorsForSave(area(custom({ name_var: "location2" })))).toEqual([]);
    expect(validateConnectorsForSave(area(custom({ name_var: "screen" }))).map(i => i.code)).toEqual(["pixel_name_taken"]);
    expect(validateConnectorsForSave(area(custom({ name_var: "myq" }))).map(i => i.code)).toEqual(["pixel_name_taken"]);
    expect(validateConnectorsForSave(area(custom({ style: "push", init: "Map" }))).map(i => i.code)).toEqual(["pixel_name_taken"]);
    // A verb of a function pixel is only text for the vendor.
    expect(validateConnectorsForSave(area(custom({ init: "open" })))).toEqual([]);
  });

  // A quote mark breaks the runner's own look-up of the script; Chrome loads no script from an address with a sign-in; "https://pixel" is no public host.
  it.each(['https://px.example/tag.js?a="b"', "https://user:word" + "@px.example/tag.js", "https://pixel"])(
    "refuses the address %s, which can't load for visitors", async script_url => {
      const response = await save(area(custom({ script_url })));
      expect(response.status).toBe(400);
      const { issues } = await response.json() as { issues: Array<{ path: string; message: string }> };
      expect(issues.map(i => i.path)).toEqual(["connectors[0].pixel.script_url"]);
      expect(issues[0]!.message).toContain("My pixel: ");
    });

  it("keeps every ready-made pixel, own names and a local test address, and still reads a stored one for repair", () => {
    for (const key of PIXEL_PRESET_KEYS) {
      expect(validateConnectorsForSave(area({ id: randomUUID(), name: key, kind: "pixel",
        pixel: { preset: key, script_url: PIXEL_PRESETS[key].script_url, pixel_id: "PX_1", call: PIXEL_PRESETS[key].call } })), key).toEqual([]);
    }
    for (const global of ["myq", "_hsq", "Intercom", "$zopim", "onesignal", "Report"]) expect(validateConnectorsForSave(area(custom({ global }))), global).toEqual([]);
    expect(validateConnectorsForSave(area(custom({ script_url: "http://localhost:8787/tag.js" })))).toEqual([]);
    expect(validateConnectorsArea(area(custom({ global: "fetch" })))).toEqual([]);
  });

  it("shows the reason in the editor and keeps what was typed", async () => {
    const ui = await mount();
    click(ui.document.querySelector("[data-l11-connectors]")!, "+ Connector");
    click(ui.document.querySelector("dialog[data-l11-picker]")!, "Pixel");
    const editor = ui.document.querySelector("dialog[data-l11-editor]")!;
    set(editor, "pixel_preset", "");
    for (const [name, value] of [["name", "My pixel"], ["script_url", "https://px.example/tag.js"], ["pixel_id", "PX-9"], ["pixel_global", "fetch"]]) set(editor, name!, value!);
    click(editor, "Done");
    ui.document.querySelector("[data-l11-save]")!.click();
    await vi.waitFor(() => expect(ui.document.querySelector("[data-l11-status]")!.textContent).toContain('already uses the name "fetch"'));
    expect(ui.access.get().connectors[0]!.pixel!.call.global).toBe("fetch");
  });
});

describe("R7-246 a hidden answer under its stored field name", () => {
  it.each(["private_pin", "q_part_private_pin", "stored_pin"])("is refused in a web cell as answer:%s", async key => {
    const partner = hook();
    const response = await save({ v: 1, connectors: [partner], plan: [{ moment: "email_given", cells: [cell(partner, "lead", [answer("pin", key)])] }] });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ issues: [{ code: "secret_answer", path: "plan[0].cells[0].fields[0].source.spans.x.var" }] });
    expect((await readConnectorsArea(env(db).DB, 9))!.plan).toEqual([]);
  });

  it("does not take the name from a visible question, and stores the same list of hidden answers as before", async () => {
    section(73, [question("stored_pin", "shown_code")]);
    const partner = hook();
    const area = { v: 1, connectors: [partner], plan: [{ moment: "email_given", cells: [cell(partner, "lead", [answer("code", "stored_pin")])] }] };
    expect((await save(area)).status).toBe(200);
    const row = db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 9 AND area = 'connectors'").get() as { json: string };
    expect(JSON.parse(row.json).secret_answers).toEqual(["private_pin", "q_part_private_pin"]);
  });
});

describe("R7-336 the cell error goes away once the field is filled", () => {
  const message = "For Google Ads, choose a transaction ID.";
  it("clears without a second Save cell, and stays while the field is still missing", async () => {
    const target = ads();
    store({ v: 1, connectors: [target], plan: [] });
    const ui = await mount();
    ui.open("purchase", target);
    set(ui.editor, "event", "label");
    click(ui.editor, "Save cell");
    expect(ui.status()).toBe(message);
    set(ui.editor, "how_often", "page");
    expect(ui.status()).toBe(message);
    click(ui.editor, "Add field");
    const row = ui.editor.querySelector("[data-l11-cell-field]")!;
    expect(ui.status()).toBe(message);
    set(row, "field_name", "transaction_id");
    pick(row, "ready:m_transaction_id");
    expect(ui.status()).toBe("");
    expect(ui.editor.hasAttribute("open")).toBe(true);
    click(ui.editor, "Save cell");
    expect(ui.editor.hasAttribute("open")).toBe(false);
    expect(ui.access.get().plan[0]!.cells[0]!.fields.map(f => f.name)).toEqual(["transaction_id"]);
  });

  it("clears an event name error, names only what is still missing, and never shows an error before Save cell", async () => {
    const target: Connector = { id: randomUUID(), name: "AppLovin", kind: "applovin", applovin: { event_key: "key" } };
    store({ v: 1, connectors: [target], plan: [] });
    const ui = await mount();
    ui.open("screen_seen", target);
    click(ui.editor, "Add field");
    set(ui.editor, "how_often", "page");
    expect(ui.status()).toBe("");
    click(ui.editor, "Remove field");
    click(ui.editor, "Save cell");
    expect(ui.status()).toBe("Enter an event name of 1 to 60 characters.");
    set(ui.editor, "event", "page_view");
    expect(ui.status()).toBe("");
    click(ui.editor, "Save cell");
    expect(ui.status()).toBe("For AppLovin, choose a value, a currency.");
    click(ui.editor, "Add field");
    const row = ui.editor.querySelector("[data-l11-cell-field]")!;
    set(row, "field_name", "value");
    pick(row, "ready:m_amount");
    expect(ui.status()).toBe("For AppLovin, choose a currency.");
  });
});

// Coordinator, 24 December: what was stored that way before stays savable; only adding or changing it is refused.
describe("OL-07 and R7-246 on data that is already stored", () => {
  const bad = (call = {}, script_url = "https://px.example/tag.js"): Connector => ({
    id: randomUUID(), name: "My pixel", kind: "pixel", pixel: { script_url, pixel_id: "PX-9", call: { global: "fetch", style: "fn", track: "track", ...call } },
  });
  const stored = async () => (await readConnectorsArea(env(db).DB, 9))!;
  const codes = async (response: Response) => (await response.json() as { issues: Array<{ code: string }> }).issues.map(i => i.code);

  it.each([["name", () => bad()], ["second name", () => bad({ global: "myq", name_var: "screen" })], ["queue class", () => bad({ global: "myq", style: "push", init: "Map" })],
    ["address", () => bad({ global: "myq" }, "https://pixel")]] as const)("(a) saves another connection beside a stored bad %s, which stays byte for byte", async (_, make) => {
    const pixel = make(), partner = hook();
    store({ v: 1, connectors: [pixel, partner], plan: [] });
    expect((await save({ v: 1, connectors: [pixel, { ...partner, name: "Renamed" }], plan: [] })).status).toBe(200);
    const after = await stored();
    expect(after.connectors[1]!.name).toBe("Renamed");
    expect(JSON.stringify(after.connectors[0])).toBe(JSON.stringify(pixel));
    // Its own other settings are unrelated too, and a second save still works.
    expect((await save({ v: 1, connectors: [{ ...pixel, name: "Old pixel", pixel: { ...pixel.pixel!, pixel_id: "PX-10" } }, partner], plan: [] })).status).toBe(200);
    expect((await stored()).connectors[0]!.pixel!.pixel_id).toBe("PX-10");
  });

  it("(b) saves another cell beside a stored hidden-answer cell, which stays byte for byte", async () => {
    const partner = hook();
    const old = cell(partner, "lead", [answer("pin", "stored_pin"), answer("code", "private_pin")]);
    store({ v: 1, connectors: [partner], plan: [{ moment: "email_given", cells: [old] }] });
    const next = cell(partner, "signup", [answer("name", "your_name")]);
    expect((await save({ v: 1, connectors: [partner], plan: [{ moment: "email_given", cells: [old, next] }] })).status).toBe(200);
    expect((await stored()).plan[0]!.cells.map(c => JSON.stringify(c))).toEqual([old, next].map(c => JSON.stringify(c)));
  });

  it("(c) refuses another bad value, the bad value on a new connection, and a copy of the hidden answer", async () => {
    const pixel = bad(), partner = hook();
    const old = cell(partner, "lead", [answer("pin", "stored_pin")]);
    const area: ConnectorsArea = { v: 1, connectors: [pixel, partner], plan: [{ moment: "email_given", cells: [old] }] };
    store(area);
    const pixels = (...list: Connector[]) => save({ ...area, connectors: [...list, partner] });
    expect(await codes(await pixels({ ...pixel, pixel: { ...pixel.pixel!, call: { ...pixel.pixel!.call, global: "name" } } }))).toEqual(["pixel_name_taken"]);
    expect(await codes(await pixels({ ...pixel, pixel: { ...pixel.pixel!, script_url: "https://pixel" } }))).toEqual(["unusable_address"]);
    expect(await codes(await pixels(pixel, bad()))).toEqual(["pixel_name_taken"]);
    const cells = (...list: Cell[]) => save({ ...area, plan: [{ moment: "email_given", cells: list }] });
    expect(await codes(await cells({ ...old, fields: [answer("pin", "private_pin")] }))).toEqual(["secret_answer"]);
    expect(await codes(await cells({ ...old, fields: [...old.fields, answer("again", "stored_pin")] }))).toEqual(["secret_answer"]);
    expect(await codes(await cells(old, { ...old, key: randomUUID() }))).toEqual(["secret_answer"]);
    expect(JSON.stringify(await stored())).toBe(JSON.stringify(area));
  });

  it("(c) does not take over a cell that was allowed before because it set a password", async () => {
    const account: Connector = { id: randomUUID(), name: "Accounts", kind: "app_account", preset: "app_account", app_account: { base_url: "https://account.example" } };
    const old: Cell = { ...cell(account, "", [answer("password", "private_pin")]), op: "set_password" };
    store({ v: 1, connectors: [account], plan: [{ moment: "email_given", cells: [old] }] });
    expect(await codes(await save({ v: 1, connectors: [account], plan: [{ moment: "email_given", cells: [{ ...old, op: "profile" }] }] }))).toEqual(["secret_answer"]);
  });

  it("(d) shows the warning at the pixel's field on opening, until the value is changed", async () => {
    const pixel = bad({}, "https://pixel");
    store({ v: 1, connectors: [pixel], plan: [] });
    const ui = await mount();
    ui.document.querySelector(`[data-l11-card="${pixel.id}"]`)!.querySelector("[data-l11-edit]")!.click();
    const editor = ui.document.querySelector("dialog[data-l11-editor]")!;
    const note = (name: string) => field(editor, name).parentNode!.querySelectorAll(".form-help").filter(n => !n.hidden).map(n => n.textContent).join("");
    expect(note("pixel_global")).toBe('The browser or the page already uses the name "fetch", so this pixel never sends. Enter the name from the pixel\'s own code.');
    expect(note("script_url")).toBe("Visitors' browsers can't load a script from this address, so this pixel never sends. Enter the public script address from the pixel's own code.");
    expect(note("pixel_id")).toBe("");
    set(editor, "pixel_global", "myq");
    expect(note("pixel_global")).toBe("");
    set(editor, "pixel_global", "fetch");
    expect(note("pixel_global")).toContain('the name "fetch"');
  });

  it("(d) shows the warning in the plan and at the cell's field on opening, until another answer is picked", async () => {
    const partner = hook();
    store({ v: 1, connectors: [partner], plan: [{ moment: "email_given", cells: [cell(partner, "lead", [answer("pin", "stored_pin"), answer("name", "your_name")])] }] });
    const ui = await mount();
    expect(ui.square("email_given", partner).textContent).toContain("Sends no value for pin: a hidden-typing answer never leaves the funnel.");
    ui.open("email_given", partner, "lead");
    const rows = ui.editor.querySelectorAll("[data-l11-cell-field]");
    const note = (row: MiniNode) => { const n = row.querySelector("[data-l11-hidden-answer]"); return n && !n.hidden ? n.textContent : ""; };
    expect(rows.map(note)).toEqual(["Always empty: a hidden-typing answer can only be used to set an app account password. Choose another answer.", ""]);
    pick(rows[0]!, "answer:your_goal");
    expect(rows.map(note)).toEqual(["", ""]);
    click(ui.editor, "Save cell");
    expect(ui.square("email_given", partner).textContent).not.toContain("hidden-typing");
  });
});

// R7-033 "Parts filter lists part names". Decision: the report name with the sent name beside it; the sent name stays (client/parts.ts partName).
describe("R7-033 the Parts filter names parts", () => {
  it("shows the report name and, where it differs, the text that is sent, and saves the same part", async () => {
    const long = "By tapping the button you agree that we may use the answers you gave to make your plan";
    section(73, [
      question("primary_goal", "goal"), { ...question("goal_note", "note"), props: { label: "What is your goal?" } },
      { type: "QuestionHeadline", dyn_id: "d1", props: { text: long } }, { type: "QuestionHeadline", dyn_id: "d2", props: { text: "Hi {{v:s1}}" } },
      { type: "QuestionHeadline", dyn_id: "d3", props: {} },
    ]);
    const partner = hook();
    store({ v: 1, connectors: [partner], plan: [] });
    const ui = await mount();
    ui.open("part_seen", partner);
    const parts = field(ui.editor, "parts");
    const names = parts.querySelectorAll("option").map(node => node.textContent);
    expect(names).toContain("primary_goal");
    expect(names).toContain('goal_note · sent as "What is your goal?"');
    const [first, second, third] = names.slice(-3);
    expect(first).toMatch(/^[A-Z][a-z ]+ · sent as "By tapping the button you agree .*…"$/);
    expect(first!.length).toBeLessThan(95);
    expect(second).toMatch(/^[A-Z][a-z ]+ · sent as its text on the page$/);
    expect(third).toMatch(/^[A-Z][a-z ]+ · sent as "p4"$/);
    const picked = parts.querySelectorAll("option").find(node => node.textContent.startsWith("goal_note"))!;
    Object.assign(picked, { selected: true });
    set(ui.editor, "event", "seen");
    click(ui.editor, "Save cell");
    expect(ui.access.get().plan[0]!.cells[0]!.rules.parts).toEqual(["part_goal_note"]);
  });
});

// R6B-30 "Connection messages are true and name the field"
describe("R6B-30 the save message says where", () => {
  const saveArea = async (ui: Awaited<ReturnType<typeof mount>>) => {
    ui.document.querySelector("[data-l11-save]")!.click();
    await vi.waitFor(() => expect(ui.document.querySelector("[data-l11-save]")!.disabled).toBe(false));
    return ui.document.querySelector("[data-l11-status]")!.textContent;
  };
  it("names moment, connection, event and field of a refused cell, one line for each, and keeps the typed work", async () => {
    const partner = hook();
    const ui = await mount();
    ui.access.set({ v: 1, connectors: [partner], plan: [
      { moment: "email_given", cells: [cell(partner, "lead", [answer("ok", "your_name"), answer("pin", "private_pin")])] },
      { moment: "purchase", cells: [cell(partner, "", [answer("goal", "your_goal")])] },
    ] });
    expect((await saveArea(ui)).split("\n")).toEqual([
      'Email given › Partner, event "lead", field "pin": A hidden-typing answer can only be used to set an app account password.',
      "Purchase › Partner: Enter an event name of 1 to 60 characters.",
    ]);
    expect(ui.access.get().plan[0]!.cells[0]!.fields).toHaveLength(2);
    // Repaired: the same button saves and no message is left.
    ui.access.set({ v: 1, connectors: [partner], plan: [] });
    expect(await saveArea(ui)).toBe("Saved");
  });
  it("names the connection once, and says how many more there are", async () => {
    const ui = await mount();
    const bad = (name: string): Connector => ({ ...hook(), name, web: { method: "POST", url: "http://partner.example/", body: "json", headers: [] } });
    ui.access.set({ v: 1, connectors: [bad("One"), bad("Two"), bad("Three"), bad("Four"), bad("Five"), bad("Six"), bad("Seven")], plan: [] });
    const lines = (await saveArea(ui)).split("\n");
    expect(lines[0]).toMatch(/^One: Enter an HTTPS address\./);
    expect(lines).toHaveLength(6);
    expect(lines[5]).toBe("And 2 more.");
  });
});

// R7-078 "Set up GA4 from nothing: fill a whole plan, find the id field"
describe("R7-078 a whole column at once", () => {
  const google = (): Connector => ({ id: randomUUID(), name: "Google", kind: "web", preset: "ga4_server",
    web: { ...structuredClone(PRESETS.ga4_server.defaults), url: "https://partner.example/g/collect" } });
  const fill = (ui: Awaited<ReturnType<typeof mount>>, connector: Connector) => ui.document.querySelectorAll("table[data-l11-grid] input")
    .find(node => node.getAttribute("aria-label") === "Add the usual events · " + connector.name);
  it("adds the usual Google events in one press, with the measurement ID and without another funnel's answers and labels, and they save", async () => {
    const ga = google(), partner = { ...hook(), name: "Partner" };
    const other = cell(partner, "lead", [answer("goal", "your_goal")]);
    store({ v: 1, connectors: [ga, partner], plan: [{ moment: "purchase", cells: [other] }] });
    const ui = await mount();
    expect(ui.document.querySelector("[data-l11-measurement-ids]")!.content!.textContent).toContain("Measurement ID");
    expect(fill(ui, partner), "no ready-made events for a plain web address").toBeUndefined();
    fill(ui, ga)!.click();
    const cells = ui.access.get().plan.flatMap(row => row.cells.filter(item => item.connector_id === ga.id).map(item => ({ ...item, moment: row.moment })));
    expect(cells.map(item => item.moment + " " + item.event)).toEqual(expect.arrayContaining(["checkout_opened begin_checkout", "purchase purchase"]));
    expect(new Set(cells.map(item => item.key)).size).toBe(cells.length);
    for (const item of cells) {
      expect(item.fields.find(entry => entry.name === "tid")!.source).toEqual({ template: "{{v:x}}", spans: { x: { var: "ready:ga4_measurement_id" } } });
      expect(item.rules.screens).toBeUndefined();
    }
    expect(JSON.stringify(cells)).not.toMatch(/funnel_version|join_b_flat|predicted_value|answer:last_name/);
    // Review: nothing written for the one saved funnel these cells come from.
    expect(JSON.stringify(cells)).not.toMatch(/google_conversion|not_eligible|Join-funnel|"paywall"|paypro_arm_reason/);
    expect(cells.flatMap(item => item.fields.filter(entry => "const" in (entry.source as object)))).toEqual([]);
    const bought = cells.find(item => item.event === "purchase")!.fields;
    expect(bought.find(entry => entry.name === "value")!.source).toEqual(bought.find(entry => entry.name === "amount")!.source);
    expect(ui.access.get().plan.find(row => row.moment === "purchase")!.cells[0]).toEqual(other);
    expect(ui.document.querySelector("[data-l11-grid-status]")!.textContent).toBe(cells.length + " cells added for Google. Check them, then choose Save.");
    expect(fill(ui, ga), "only an empty column offers it").toBeUndefined();
    ui.document.querySelector("[data-l11-save]")!.click();
    await vi.waitFor(() => expect(ui.document.querySelector("[data-l11-status]")!.textContent).toBe("Saved"));
    expect((await mount()).access.get().plan).toEqual(ui.access.get().plan);
  });
  // Google Analytics' terms forbid personal data, hashed or not; a person can still add a field by hand.
  it("adds no field that reads a name, a mail address, a phone or an address, though the funnel asks for them", async () => {
    section(82, ["first_name", "last_name", "email", "phone", "address"].map(name => question(name, name)));
    const ga = google();
    store({ v: 1, connectors: [ga], plan: [] });
    const ui = await mount();
    fill(ui, ga)!.click();
    const read = ui.access.get().plan.flatMap(row => row.cells.flatMap(item => item.fields.map(entry => {
      const source = entry.source as { spans?: Record<string, { var: string }>; event?: string };
      return [row.moment, entry.name, ...Object.values(source.spans ?? {}).map(span => span.var), source.event ?? ""].join(" ");
    })));
    expect(read.length).toBeGreaterThan(20);
    expect(read.filter(line => /mail|\bem\b|\bfn\b|\bln\b|first_?name|last_?name|phone|address|answer:/i.test(line))).toEqual([]);
  });
});

// S0-0145: the server leaves personal values out of Google Analytics; the editor never keeps quiet about it.
describe("S0-0145 a Google Analytics field that reads personal data says it is not sent", () => {
  const google = (): Connector => ({ id: randomUUID(), kind: "web", name: "Google", preset: "ga4_server",
    web: { ...structuredClone(PRESETS.ga4_server.defaults), url: "https://partner.example/g/collect" } });
  const note = (row: MiniNode) => { const n = row.querySelector("[data-l11-google-personal]"); return n && !n.hidden ? n.textContent : ""; };
  const why = "Google forbids personal data in Google Analytics, so this field is not sent.";
  const mail = { ...question("reach", "reach"), type: "EmailInputQuestion" };
  const variable = (name: string, ref: string, more = {}) => ({ name, source: { template: "{{v:s1}}", spans: { s1: { var: ref } } }, ...more });
  it("in the plan, at the field, and when the cell is saved", async () => {
    section(83, [mail]);
    const ga = google();
    store({ v: 1, connectors: [ga], plan: [{ moment: "purchase", cells: [cell(ga, "bought", [
      variable("visitor", "answer:reach"), variable("account", "ready:account_email"), variable("em", "answer:reach", { transforms: ["trim", "lower", "sha256"] }), answer("goal", "your_goal"),
    ])] }] });
    const ui = await mount();
    expect(ui.square("purchase", ga).textContent).toContain("Sends no value for visitor, account: Google forbids personal data in Google Analytics.");
    ui.open("purchase", ga, "bought");
    const rows = ui.editor.querySelectorAll("[data-l11-cell-field]");
    expect(rows.map(note)).toEqual([why, why, "", ""]);
    pick(rows[0]!, "answer:your_goal");
    pick(rows[3]!, "answer:reach");
    expect(rows.map(note)).toEqual(["", why, "", why]);
    click(ui.editor, "Save cell");
    expect(ui.document.querySelector("[data-l11-grid-status]")!.textContent).toBe("Sends no value for account, goal: Google forbids personal data in Google Analytics.");
  });
  it("and stays quiet for another partner", async () => {
    section(83, [mail]);
    const partner = hook();
    store({ v: 1, connectors: [partner], plan: [{ moment: "purchase", cells: [cell(partner, "bought", [variable("visitor", "answer:reach")])] }] });
    const ui = await mount();
    expect(ui.square("purchase", partner).textContent).not.toContain("Google");
    ui.open("purchase", partner, "bought");
    expect(ui.editor.querySelectorAll("[data-l11-cell-field]").map(note)).toEqual([""]);
  });
  it("names a field that is sent only for some questions", async () => {
    section(83, [mail]);
    const ga = google();
    store({ v: 1, connectors: [ga], plan: [{ moment: "answer", cells: [cell(ga, "answered", [variable("said", "ready:m_answer")])] }] });
    expect((await mount()).square("answer", ga).textContent).toContain("Sends said only for questions that ask no personal data: Google forbids it in Google Analytics.");
  });
});

// Review of R7-033: the filter names a part as the editor does, and a name belongs to its screen.
describe("R7-033 part names after review", () => {
  const partOptions = async (screens?: string[]) => {
    const partner = hook(), ui = await mount();
    ui.access.set({ v: 1, connectors: [partner], plan: [] });
    ui.open("part_seen", partner);
    if (screens) {
      const list = field(ui.editor, "screens");
      for (const option of list.querySelectorAll("option")) Object.assign(option, { selected: screens.includes(option.value) });
      list.fire("change");
    }
    return field(ui.editor, "parts").querySelectorAll("option").map(node => [node.value, node.textContent]);
  };
  // The editor's own heading of each part (inspector/engine.ts partName: the catalogue entry; an older type by its own name).
  it("names every part type as the editor does", async () => {
    const types = [...new Set([...Object.keys(COMPONENT_CATALOG), ...dynLibraryTiles().map(tile => tile.defaultType)])];
    expect(types).toEqual(expect.arrayContaining(["TextBlock", "Rating", "Story", "BigNumber"]));
    section(74, types.map((type, i) => ({ type, question_id: "t" + i, props: {} })));
    const names = new Map((await partOptions(["lgs_74"])).map(([id, name]) => [id, name]));
    // A container is no part of its own: its children are listed.
    expect(types.filter((_, i) => !names.has("t" + i))).toEqual(["QuestionGrid", "Stack", "GridContainer", "Columns", "CardPanel", "BackgroundPanel"]);
    const wrong = types.flatMap((type, i) => {
      if (!names.has("t" + i)) return [];
      const entry = CATALOGUE.find(item => item.id === entryForNode({ type }));
      const expected = !entry || entry.id === "part-older" ? leadgenComponentName(type) : entry.name;
      const shown = names.get("t" + i)?.split(" · ")[0];
      return shown === expected ? [] : [`${type}: ${shown}, not ${expected}`];
    });
    expect(wrong).toEqual([]);
    expect(names.get("t" + types.indexOf("TextBlock"))).toMatch(/^Text · /);
  });
  it("names every Add-part tile, placed with its own settings, as the editor does", async () => {
    const tiles = Object.entries(ADD_PART_TYPES).map(([id, tile]) => ({ id, node: { type: tile.type, props: tile.defaultProps ?? {},
      ...(tile.childTypes && { children: tile.childTypes.map(type => ({ type })) }) } }));
    expect(tiles.length).toBeGreaterThanOrEqual(45);
    tiles.forEach(({ node }, i) => section(300 + i, [{ ...node, question_id: "t" + i }]));
    const partner = hook(), ui = await mount();
    ui.access.set({ v: 1, connectors: [partner], plan: [] });
    ui.open("part_seen", partner);
    const names = new Map(field(ui.editor, "parts").querySelectorAll("option").map(option => [option.value, option.textContent.split(" · ")[0]]));
    const listed = tiles.filter((_, i) => names.has("t" + i));
    // A container is no part of its own: its children are listed.
    expect(tiles.filter(tile => !listed.includes(tile)).map(tile => tile.node.type).filter(type => !["Stack", "GridContainer", "Columns", "CardPanel", "QuestionGrid"].includes(type))).toEqual([]);
    const name = (id: string | null) => CATALOGUE.find(item => item.id === id)?.name;
    expect(tiles.flatMap(({ id, node }, i) => {
      if (!names.has("t" + i)) return [];
      expect(entryForNode(node)).toBe(id);
      return names.get("t" + i) === name(id) ? [] : [`${id}: ${names.get("t" + i)}, not ${name(id)}`];
    })).toEqual([]);
  });
  it("shows the name from the chosen screen when two screens use the same part id, and both names when both are shown", async () => {
    section(80, [{ type: "TextBlock", dyn_id: "p0", props: { text: "Welcome" } }]);
    section(81, [{ type: "TextBlock", dyn_id: "p0", props: { text: "Goodbye" } }]);
    const name = async (screens?: string[]) => (await partOptions(screens)).filter(([id]) => id === "p0").map(([, text]) => text);
    expect(await name(["lgs_80"])).toEqual(['Text · sent as "Welcome"']);
    expect(await name(["lgs_81"])).toEqual(['Text · sent as "Goodbye"']);
    expect(await name()).toEqual(['Text · sent as "Welcome" / Text · sent as "Goodbye"']);
  });
});
