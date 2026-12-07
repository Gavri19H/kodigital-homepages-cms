import { runInNewContext, Script } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { CONNECTORS_SCRIPT } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { PLAN_SCRIPT } from "../src/admin/leadgen/dynamic/l11/plan-script";
import { renderPlanMount } from "../src/admin/leadgen/dynamic/l11/plan-ui";
import { readConnectorsArea } from "../src/admin/leadgen/dynamic/l11/routes";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import { VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { loadConnectorsArea } from "../src/public/leadgen/dynamic/l11/server/area-cache";
import type { Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { projectConnectorsArea, type ProjectedCell, type PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import type { DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const quote = "lgq_00000000000000000000000087";
const ads: Connector = { id: crypto.randomUUID(), kind: "google_ads", name: "Quote ads", google_ads: { tag_id: "AW-12345" } };
const axon: Connector = { id: crypto.randomUUID(), kind: "applovin", name: "Quote AppLovin", applovin: { event_key: "fixture" } };
const amp: Connector = { id: crypto.randomUUID(), kind: "web", preset: "amplitude", name: "Amplitude",
  web: { ...PRESETS.amplitude.defaults, url: "https://amplitude.invalid/events" } };
const facebook: Connector = { id: crypto.randomUUID(), kind: "facebook", preset: "facebook_server", name: "Facebook",
  facebook: { ...PRESETS.facebook_server.facebook!, pixel_ids: ["123456"] } };
let db: SqliteDb;
let requests: Promise<Response>[];

beforeEach(() => {
  requests = [];
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  db = createDb();
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Editor', 'quote_funnel', '[]')").run(quote);
});
afterEach(async () => {
  await Promise.all(requests);
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
  db.close();
});

async function editorFor(connectors: Connector[], screens: string[] = [], plan: ConnectorsArea["plan"] = []) {
  const bindings = env(db);
  const area: ConnectorsArea = { v: 1, connectors, plan };
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, 'connectors', ?)").run(JSON.stringify(area));
  screens.forEach((name, index) => {
    const id = index + 1;
    db.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, ?, ?, 'quote_funnel', 'life', ?, '{}')")
      .run(id, "lgs_quote_" + id, name, name);
    db.prepare("INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, position) VALUES (?, ?, 1, ?)").run(id, "lgpg_" + id, id);
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (page_id, quote_id, section_id, position) VALUES (?, 1, ?, ?)").run(id, id, id);
  });
  const panel = await renderConnectorsPanel({ db: bindings.DB, quoteId: 1 }, { planHtml: renderPlanMount() });
  const document = miniDocument("<html><head></head><body>" + panel + "</body></html>");
  const fetch = (url: string, init?: RequestInit) => {
    if (!url.startsWith("/api/admin/leadgen/dyn/")) throw new Error("Expected a local admin route.");
    const response = Promise.resolve(admin.request(url, init, bindings, ctxCapture().ctx));
    requests.push(response);
    return response;
  };
  runInNewContext([CONNECTORS_SCRIPT, PLAN_SCRIPT, VAR_PICKER_SCRIPT].join("\n"), { document, window: {}, fetch, crypto, Event });
  const form = document.querySelector("dialog[data-l11-cell]")!;
  const picker = document.getElementById("lg-dyn-var-picker")!;
  Object.assign(picker, { showModal: () => picker.setAttribute("open", ""), close: () => picker.removeAttribute("open") });
  function open(connector: Connector, moment: DynMoment = "purchase") {
    const row = document.querySelector('[data-l11-moment="' + moment + '"]')!;
    row.querySelector('[data-l11-connector="' + connector.id + '"]')!.querySelector("button")!.click();
  }
  function apply() { form.querySelector("[data-l11-apply-cell]")!.click(); }
  async function saveTab() {
    document.querySelector("[data-l11-save]")!.click();
    await vi.waitFor(() => expect(document.querySelector("[data-l11-status]")!.textContent).toBe("Saved"));
    return (await readConnectorsArea(bindings.DB, 1))!;
  }
  async function addPick(partnerField: string, label: string) {
    form.querySelector("[data-l11-add-field]")!.click();
    const row = form.querySelectorAll("[data-l11-cell-field]").at(-1)!;
    const field = row.querySelector('[name="field_name"]')!;
    expect(field.tagName).toBe("SELECT");
    expect(field.querySelectorAll("option").map(o => o.value)).toContain(partnerField);
    field.value = partnerField;
    field.fire("change");
    const input = row.querySelector('[name="variable"]')!;
    Object.assign(input, {
      readOnly: input.hasAttribute("readonly"),
      insertAdjacentElement: (_position: string, chips: MiniNode) => input.parentNode!.appendChild(chips),
      dispatchEvent: (e: Event) => input.fire(e.type),
    });
    const button = row.querySelector("[data-dyn-var-target]")!;
    expect(button.textContent).toBe("+ Variable");
    button.click();
    const option = () => picker.querySelectorAll("button").find(b => b.textContent.split(" · ")[0] === label);
    await vi.waitFor(() => expect(option(), picker.querySelector('[role="status"]')!.textContent).toBeDefined());
    option()!.click();
    expect(input.value).toMatch(/^\{\{v:\w+\}\}$/);
  }
  return { document, form, open, apply, addPick, saveTab };
}

it.each([ads, axon])("refuses an empty $name cell at Save cell and keeps the editor open for repair", async connector => {
  const ui = await editorFor([connector]);
  ui.open(connector);
  ui.form.querySelector('[name="event"]')!.value = connector === ads ? "operator-label" : "purchase";
  ui.apply();
  expect(ui.form.querySelector("[data-l11-cell-status]")!.textContent).toMatch(connector === ads ? /transaction id/i : /value|currency|transaction id|item id/i);
  expect(ui.form.hasAttribute("open")).toBe(true);
  expect((await readConnectorsArea(env(db).DB, 1))!.plan).toEqual([]);
});

it("asks for the transaction ID when its field was picked but its fixed value was left blank", async () => {
  const ui = await editorFor([ads]);
  ui.open(ads);
  ui.form.querySelector('[name="event"]')!.value = "operator-label";
  ui.form.querySelector("[data-l11-add-field]")!.click();
  const field = ui.form.querySelector("[data-l11-cell-field]")!;
  field.querySelector('[name="field_name"]')!.value = "transaction_id";
  const source = field.querySelector('[name="source_kind"]')!;
  source.value = "fixed";
  source.fire("change");
  field.querySelector('[name="fixed"]')!.value = "  ";
  ui.apply();
  expect(ui.form.querySelector("[data-l11-cell-status]")!.textContent).toMatch(/transaction id/i);
  expect(ui.form.hasAttribute("open")).toBe(true);
});

it.each([ads, axon])("opens an older incomplete $name cell for repair, preserves other deliveries, and rejects an incomplete PUT", async connector => {
  const bindings = env(db);
  const saved: ConnectorsArea = {
    v: 1, connectors: [amp, connector], plan: [{ moment: "purchase", cells: [
      { connector_id: amp.id, key: "working", event: "purchase", fields: [], rules: {} },
      { connector_id: connector.id, key: "draft", event: "purchase", fields: [], rules: {} },
    ] }], secret_answers: [],
  };
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, 'connectors', ?)").run(JSON.stringify(saved));
  const path = "/api/admin/leadgen/dyn/l11/quotes/" + quote + "/connectors";
  const response = await admin.request(path, {}, bindings, ctxCapture().ctx);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ plan: saved.plan });
  expect((await loadConnectorsArea(bindings.DB, quote))?.area).toMatchObject({ plan: saved.plan });
  const put = await admin.request(path, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(saved),
  }, bindings, ctxCapture().ctx);
  expect(put.status).toBe(400);
  expect(await put.json()).toMatchObject({ issues: [{ path: "plan[0].cells[1].fields", message: expect.stringMatching(/transaction id/i) }] });
});

it("sends both saved purchase cells using field lists and the quote's + Variable dialog", async () => {
  const ui = await editorFor([ads, axon]);
  for (const connector of [ads, axon]) {
    ui.open(connector);
    ui.form.querySelector('[name="event"]')!.value = connector === ads ? "operator-label" : "purchase";
    await ui.addPick("transaction_id", "This moment: transaction id");
    await ui.addPick("value", "This moment: amount");
    await ui.addPick("currency", "This moment: currency");
    await ui.addPick("items[0].item_id", "This moment: plan id");
    ui.apply();
    expect(ui.form.querySelector("[data-l11-cell-status]")!.textContent).toBe("");
    expect(ui.form.hasAttribute("open")).toBe(false);
  }
  const saved = await ui.saveTab();
  const plan = projectConnectorsArea(saved)!;
  expect(plan.m.purchase).toHaveLength(2);
  const gtag = vi.fn(), axonSdk = vi.fn();
  vi.stubGlobal("window", { gtag, axon: axonSdk });
  vi.stubGlobal("document", ui.document);
  const modulePath = "../src/public/leadgen/dynamic/l11/client/pixels";
  type PixelContext = { plan: PublicConnectorsPlan; eventId: string; props: object; values(ref: string): unknown; test: boolean };
  const { runPixelCell }: { runPixelCell(cell: ProjectedCell, ctx: PixelContext): string[] } = await import(modulePath);
  const values: Record<string, unknown> = {
    "ready:m_transaction_id": "quote-order-9", "ready:m_amount": 0, "ready:m_currency": "eur", "ready:m_plan_id": "sku-44",
  };
  for (const cell of plan.m.purchase!) runPixelCell(cell, { plan, eventId: "quote-order-9", props: {}, values: ref => values[ref], test: false });
  expect(gtag).toHaveBeenCalledWith("event", "conversion", {
    send_to: "AW-12345/operator-label", transaction_id: "quote-order-9", value: 0, currency: "EUR", items: [{ item_id: "sku-44" }],
  });
  expect(axonSdk).toHaveBeenCalledWith("track", "purchase", {
    transaction_id: "quote-order-9", value: 0, currency: "EUR", items: [{ item_id: "sku-44", price: 0, quantity: 1 }],
    shipping: 0, tax: 0, is_new_customer: true,
  });
});

it("offers the live walk mappings on the Google conversion and all four AppLovin moments", async () => {
  const ui = await editorFor([ads, axon]);
  for (const [connector, moment, event] of [
    [ads, "purchase", "DQO-CI2ym_EcEOTsv8NE"], [axon, "paywall_seen", "view_item"], [axon, "plan_picked", "add_to_cart"],
    [axon, "checkout_opened", "begin_checkout"], [axon, "purchase", "purchase"],
  ] as const) {
    ui.open(connector, moment);
    const walk = ui.form.querySelector("[data-l11-walk]");
    expect(walk?.textContent).toBe("Use the same as the live walk funnel");
    walk!.click();
    expect(ui.form.querySelector('[name="event"]')!.value).toBe(event);
    ui.apply();
    expect(ui.form.querySelector("[data-l11-cell-status]")!.textContent).toBe("");
    expect(ui.form.hasAttribute("open")).toBe(false);
  }
  const saved = await ui.saveTab();
  expect(saved.plan.flatMap(row => row.cells)).toHaveLength(5);
  expect(saved.plan.find(row => row.moment === "purchase")!.cells.map(cell => cell.rules)).toEqual([
    expect.objectContaining({ first_purchase_only: true, plans_only: true }), expect.objectContaining({ first_purchase_only: true, plans_only: true }),
  ]);
});

it("offers browser-only delivery on Facebook cells and restores the saved checkbox", async () => {
  const ui = await editorFor([facebook, amp]);
  const checkbox = () => ui.form.querySelector('input[type="checkbox"][name="browser_only"]');
  ui.open(amp, "email_given");
  expect(checkbox()).toBeNull();
  ui.form.querySelector("[data-l11-cancel-cell]")!.click();
  ui.open(facebook, "email_given");
  expect(checkbox()?.checked).toBe(false);
  checkbox()!.checked = true;
  ui.form.querySelector('[name="event"]')!.value = "Lead";
  ui.apply();
  expect((await ui.saveTab()).plan[0]!.cells[0]!.rules).toEqual({ browser_only: true });
  expect(ui.document.querySelector("[data-l11-grid] .badge")?.textContent).toBe("Browser only");
  ui.open(facebook, "email_given");
  expect(checkbox()?.checked).toBe(true);
  checkbox()!.checked = false;
  ui.apply();
  expect((await ui.saveTab()).plan[0]!.cells[0]!.rules).toEqual({ browser_only: false });
  expect(ui.document.querySelector("[data-l11-grid] .badge")).toBeNull();
});

it.each([facebook, { ...facebook, name: "Facebook without a preset", preset: undefined }])(
  "saves the displayed custom group for an older $name field and keeps its picked variable", async connector => {
    const picked = { name: "locale", source: { template: "{{v:s1}}", spans: { s1: { var: "ready:language" } } } };
    const userData = { name: "fbp", source: { const: "browser-id" }, group: "user_data" as const };
    const ui = await editorFor([connector], [], [{ moment: "email_given", cells: [
      { connector_id: connector.id, key: "existing-lead", event: "Lead", fields: [picked, userData], rules: {} },
    ] }]);
    ui.open(connector, "email_given");
    expect(ui.form.querySelectorAll('[name="group"]').map(group => group.value)).toEqual(["custom", "user_data"]);
    ui.apply();
    const saved = await ui.saveTab();
    expect(saved.plan[0]!.cells[0]!.fields).toEqual([{ ...picked, group: "custom" }, userData]);
  },
);

it("keeps matched and selected walk screens and skips the ones marked Not on this quote", async () => {
  const screens = ["Your results", "Metabolism - Interstitial", "Metabolism overview", "Interstitial science A", "Interstitial science B", "Other screen"];
  const ui = await editorFor([amp], screens);
  ui.open(amp, "screen_seen");
  ui.form.querySelector("[data-l11-walk]")!.click();
  const choices = ui.form.querySelectorAll("select[data-l11-walk-screen]");
  const unresolved = choices.map(select => select.getAttribute("data-l11-walk-screen"));
  expect(unresolved).toContain("interstitial_science");
  expect(unresolved).toContain("plan_loading");
  expect(unresolved).not.toContain("interstitial_metabolism");
  expect(unresolved).not.toContain("results");
  for (const select of choices) {
    expect(select.value).toBe("");
    expect(select.querySelector('option[value=""]')?.textContent).toBe("Not on this quote");
  }
  ui.form.querySelector("[data-l11-cancel-cell]")!.click();
  expect(ui.document.querySelectorAll("[data-l11-cell-key]")).toHaveLength(0);
  ui.open(amp, "screen_seen");
  ui.form.querySelector("[data-l11-walk]")!.click();
  const science = ui.form.querySelector('[data-l11-walk-screen="interstitial_science"]')!;
  science.value = "lgs_quote_5";
  science.fire("change");
  ui.apply();
  expect(ui.form.querySelector("[data-l11-cell-status]")!.textContent).toBe("");
  const saved = (await ui.saveTab()).plan[0]!.cells;
  expect(saved.map(c => c.event)).toEqual(["step_viewed", "interstitial_viewed", "interstitial_viewed", "results_viewed"]);
  expect(saved[0]!.rules.screens).toBeUndefined();
  expect(saved.find(c => c.event === "results_viewed")!.rules.screens).toEqual(["lgs_quote_1"]);
  for (const [detail, screen] of [["metabolism", "lgs_quote_2"], ["science", "lgs_quote_5"]]) {
    expect(saved.find(c => c.fields.some(f => f.name === "interstitial_id" && "const" in f.source && f.source.const === detail))!.rules.screens).toEqual([screen]);
  }
});

it("drops a walk cell with no matching screens and keeps a multi-screen cell with one match", async () => {
  const ui = await editorFor([amp], ["Age"]);
  for (const moment of ["collapsible_opened", "answer"] as const) {
    ui.open(amp, moment);
    ui.form.querySelector("[data-l11-walk]")!.click();
    ui.apply();
    expect(ui.form.querySelector("[data-l11-cell-status]")!.textContent).toBe("");
    expect(ui.form.hasAttribute("open")).toBe(false);
  }
  const saved = await ui.saveTab();
  expect(saved.plan).toEqual([{ moment: "answer", cells: [
    expect.objectContaining({ event: "quiz_answer", rules: { screens: ["lgs_quote_1"] } }),
  ] }]);
});

it("serves an ASCII plan editor with ES5 script syntax", () => {
  expect(PLAN_SCRIPT).not.toMatch(/[^\x00-\x7f]/);
  const code = PLAN_SCRIPT.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*/g, "");
  expect(/=>|\b(?:let|const)\s+[a-zA-Z_$[{]|\b(?:async|await)\b|\bcatch\s*\{/.test(code)).toBe(false);
  expect(() => new Script(PLAN_SCRIPT)).not.toThrow();
});
