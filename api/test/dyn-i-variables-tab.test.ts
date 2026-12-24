import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { renderVarPickerButton, VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { L11_READY } from "../src/public/leadgen/dynamic/l11/server/ready";
import {
  __resetDynamicRegistryForTests, registerDynReadyVariable, type DynReadyVariable,
} from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import setupAdmin from "./helpers/variables-tab-admin";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const quoteId = 17;
const endpoint = "/api/admin/leadgen/dyn/l1/variables";
const query = "?quote_id=" + quoteId;
let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;

beforeEach(async () => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  sqlite = createDb();
  bindings = env(sqlite);
  await bindings.DB.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Walk', 'quote_funnel', '[]')")
    .bind(quoteId, mintPublicId("quote")).run();
});
afterEach(() => {
  sqlite.close();
  __resetDynamicRegistryForTests();
});

function request(url: string, init?: RequestInit) {
  return admin.request(url, init, bindings);
}

async function tabData() {
  const response = await request(endpoint + query);
  expect(response.status).toBe(200);
  return await response.json() as {
    ready: Array<{ id: string; group: string; defaultSample: string | number | boolean; example: string }>;
    rule_fields: Array<{ internal_field: string }>;
  };
}

async function openTab(send = request, change = (script: string) => script) {
  const tab = dynQuoteTabs().find(entry => entry.key === "variables")!;
  const document = miniDocument(await tab.render({ db: bindings.DB, quoteId }));
  runInNewContext(change(tab.script!), { document, window: {}, fetch: send, setTimeout, clearTimeout, Event });
  await vi.waitFor(() => expect(document.querySelector('[data-l1-row="ready:today"]')).not.toBeNull());
  return document;
}

it("uses registered examples as typed samples, including zero, boolean words and ISO dates", async () => {
  const examples: Array<[string, DynReadyVariable["valueType"], string]> = [
    ["visits", "number", "0"], ["cost", "money", "37.25"], ["member", "bool", "Yes"],
    ["start", "date", "2027-03-01"], ["goal", "text", "More energy"],
  ];
  for (const [name, valueType, example] of examples) {
    const variable = { lane: "l1" as const, id: "ready:" + name, label: name, group: "Visit", valueType, example };
    registerDynReadyVariable(variable);
  }
  const { ready } = await tabData();
  expect(Object.fromEntries(ready.map(row => [row.id, row.defaultSample]))).toMatchObject({
    "ready:visits": 0, "ready:cost": 37.25, "ready:member": true, "ready:start": "2027-03-01",
    "ready:goal": "More energy", "ready:has_purchased": false,
  });
  expect(ready.find(row => row.id === "ready:start")!.example).toBe("Mar 1");
  const preview = (samples: Record<string, number>) => request(endpoint + "/example" + query, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ tree: { var: "ready:cost" }, settings: { v: 1, calcs: [], timers: [], samples } }),
  });
  expect(await (await preview({})).json()).toMatchObject({ value: 37.25 });
  expect(await (await preview({ "ready:cost": 0 })).json()).toMatchObject({ value: 0 });
});

it("gives checkout, account and visitor rows meaningful examples when a lane omits one", async () => {
  const { ready } = await tabData();
  const rows = ready.filter(row => ["Checkout", "App account", "Visitor"].includes(row.group));
  expect(rows.map(row => row.id)).toContain("ready:charged_amount");
  expect(rows.filter(row => ["Example", "1", ""].includes(row.example)).map(row => row.id)).toEqual([]);
  expect(rows.find(row => row.id === "ready:offer_status")!.defaultSample).toBe("available");
});

it("supplies examples for every registered moment pick with the live answer, purchase and timing values", async () => {
  const response = await request("/api/admin/leadgen/dyn/variables" + query);
  expect(response.status).toBe(200);
  const { groups } = await response.json() as { groups: Array<{ group: string; items: Array<{ id: string; example?: string }> }> };
  const items = groups.find(group => group.group === "This moment")!.items;
  expect(items.map(item => item.id)).toEqual(L11_READY.filter(row => row.group === "This moment").map(row => row.id));
  for (const item of items) {
    expect(item.example, item.id).toMatch(/\S/);
    expect(item.example, item.id).not.toBe("Example");
  }
  expect(Object.fromEntries(items.map(item => [item.id, item.example]))).toMatchObject({
    "ready:m_question_key": "primary_goal", "ready:m_answer": "health_energy", "ready:m_answer_words": "More energy",
    "ready:m_amount": "37.25", "ready:m_predicted_value": "93", "ready:m_total_time_ms": "46123",
  });
});

it("omits moment values from the Variables tab and its calculation choices", async () => {
  const document = await openTab();
  expect(document.querySelector('[data-l1-row="ready:plan_id"]')).not.toBeNull();
  expect(document.querySelectorAll("strong").map(heading => heading.textContent)).not.toContain("This moment");
  expect(document.querySelector('[data-l1-row="ready:m_amount"]') === null).toBe(true);
  document.querySelector("[data-l1-new-calc]")!.click();
  for (const kind of ["arith", "ifelse"]) {
    document.querySelector('[data-l1-kind="' + kind + '"]')!.click();
    const picker = document.querySelector('select[aria-label="Value"]')!;
    const ids = picker.querySelectorAll("option").map(option => option.value);
    expect(ids).toContain("ready:price");
    expect(ids.filter(id => id.startsWith("ready:m_"))).toEqual([]);
  }
});

it("uses the admin card, table and form styles for variable examples and editors", async () => {
  const document = await openTab();
  const sample = document.querySelector('[data-l1-row="ready:price"] input')!;
  expect(sample.closest(".card")).not.toBeNull();
  expect(sample.closest(".table")).not.toBeNull();
  expect(sample.classList.contains("form-input")).toBe(true);
  expect(document.querySelector("[data-l1-timer-editor] input")!.classList.contains("form-input")).toBe(true);
});

it("offers moment fields only when the shared picker opens inside the connector plan", async () => {
  const document = miniDocument('<body data-lg-quote-id="17"><input id="copy">' + renderVarPickerButton("copy") +
    '<div data-l11-plan><input id="source">' + renderVarPickerButton("source") + "</div></body>");
  for (const input of document.querySelectorAll("input")) {
    Object.assign(input, { insertAdjacentElement: (_position: string, node: MiniNode) => input.parentNode!.appendChild(node) });
  }
  runInNewContext(VAR_PICKER_SCRIPT, { document, fetch: request, Event });
  const dialog = document.querySelector("dialog")!;
  Object.assign(dialog, { showModal: () => dialog.setAttribute("open", ""), close: () => dialog.removeAttribute("open") });
  const list = dialog.querySelector("[data-dyn-var-list]")!;
  const search = dialog.querySelector("input")!;
  for (const target of ["source", "copy"]) {
    document.querySelector('[data-dyn-var-target="' + target + '"]')!.click();
    await vi.waitFor(() => expect(list.textContent).toContain("Checkout"));
    const legends = list.querySelectorAll("legend").map(legend => legend.textContent);
    expect(legends.includes("This moment")).toBe(target === "source");
    search.value = "This moment";
    search.fire("input");
    expect(list.textContent.includes("This moment: amount")).toBe(target === "source");
    dialog.querySelector("[data-dyn-var-close]")!.click();
  }
});

it("keeps the shared Studio and Variables tab scripts in ASCII and ES5 syntax", () => {
  const tab = dynQuoteTabs().find(entry => entry.key === "variables")!;
  const scripts = VAR_PICKER_SCRIPT + tab.script;
  expect(scripts.match(/[^\x00-\x7f]/g) ?? []).toEqual([]);
  expect(scripts).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
});

it("omits hidden-typing rule fields and shared storage aliases while retaining public conditions", async () => {
  const question = (label: string, key: string, field: string, dyn?: object) => ({
    type: "FreeTextQuestion", question_key: key, internal_field: field, props: { label, dyn },
  });
  const screens = [
    [question("First name", "first", "first_name"), question("Earlier use", "earlier", "shared")],
    [question("Password", "password", "shared", { hidden_typing: {} }),
      question("Confirmation", "confirmation", "confirm_field", { secret: true })],
  ];
  for (const [position, components] of screens.entries()) {
    const section = await bindings.DB.prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, ?, 'quote_funnel', 'life', 'Profile', ?)")
      .bind(mintPublicId("section"), "Profile " + position, JSON.stringify({ components })).run();
    await bindings.DB.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, ?)")
      .bind(quoteId, section.meta.last_row_id, position).run();
  }
  expect((await tabData()).rule_fields.map(field => field.internal_field)).toEqual(["first_name"]);
});

// Item 15 (WORK-24DEC): the server refuses a save that doesn't say what it was made from. This tab is the one script that saves
// variables. Its saves go to the real route; a copy that forgets the header is refused, also through the tests' setup helper.
const savedTimers = () => (sqlite.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'variables'")
  .all(quoteId) as { json: string }[]).flatMap(row => JSON.parse(row.json).timers.map((timer: { label: string }) => timer.label));
async function saveTimer(document: Awaited<ReturnType<typeof openTab>>, name: string) {
  document.querySelector("[data-l1-new-timer]")!.click();
  const set = (label: string, value: string) => {
    const field = document.querySelector(`[data-l1-timer-editor] [aria-label="${label}"]`)!;
    field.value = value;
    field.fire("input");
  };
  set("Timer name", name);
  set("Starts when", "@price_list");
  set("Minutes", "10");
  document.querySelector("[data-l1-save]")!.click();
}
it("the tab's saves say what they were made from, the second one too", async () => {
  const document = await openTab();
  await saveTimer(document, "First");
  await vi.waitFor(() => expect(savedTimers()).toEqual(["First"]));
  await vi.waitFor(() => expect(document.querySelector("[data-l1-status]")!.textContent).toBe("Saved"));
  await saveTimer(document, "Second");
  await vi.waitFor(() => expect(savedTimers()).toEqual(["First", "Second"]));
});
it.each([["the route", admin], ["the setup helper", setupAdmin]])("a tab that forgets the header is refused and says so (%s)", async (_name, router) => {
  const document = await openTab((url, init) => router.request(url, init, bindings), script => {
    const without = script.replace(/if \(method === 'PUT' && savedRevision\)[^\n]*/, "");
    expect(without).not.toBe(script);
    return without;
  });
  await saveTimer(document, "First");
  await vi.waitFor(() => expect(document.querySelector("[data-l1-status]")!.textContent).toBe("This page changed, reload to see the latest"));
  expect(savedTimers()).toEqual([]);
});
