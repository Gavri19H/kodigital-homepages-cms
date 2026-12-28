import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { renderVarPickerButton, VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import type { L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { registerL1Source } from "../src/public/leadgen/dynamic/l1/source";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const pickerUrl = "/api/admin/leadgen/dyn/variables";
let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([foundation, l1]);
  sqlite = createDb("0084");
  bindings = env(sqlite);
});

afterEach(() => {
  sqlite.close();
  __resetDynamicRegistryForTests();
});

function quote(name: string) {
  return Number(sqlite.prepare(`INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json)
    VALUES (?, ?, 'quote_funnel', '[]')`).run(mintPublicId("quote"), name).lastInsertRowid);
}

function section(components: object[]) {
  const publicId = mintPublicId("section");
  const row = sqlite.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, 'Profile', 'quote_funnel', 'life', '', ?)`)
    .run(publicId, JSON.stringify({ components }));
  return { id: Number(row.lastInsertRowid), publicId };
}

function seedValues(id: number, settings: L1Settings) {
  sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'variables', ?)")
    .run(id, JSON.stringify(settings));
}

function storedValues(id: number) {
  return sqlite.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'variables'")
    .get(id) as { json: string } | undefined;
}

function request(url: string, init?: RequestInit) {
  return admin.request(url, init, bindings);
}

function edit(parent: MiniNode, label: string, value: string) {
  const control = parent.querySelectorAll("[aria-label]").find(node => node.getAttribute("aria-label") === label)!;
  control.value = value;
  control.fire(control.tagName === "SELECT" ? "change" : "input");
}

async function openValues(quoteId: number) {
  const tab = dynQuoteTabs().find(tab => tab.key === "variables")!;
  const document = miniDocument(await tab.render({ quoteId, db: bindings.DB }));
  const find = (selector: string) => document.querySelector(selector)!;
  const body = find("[data-l1-calc-body]");
  Object.assign(body, { dispatchEvent: (event: Event) => !body.fire(event.type).defaultPrevented });
  const fetch = vi.fn(request);
  runInNewContext(tab.script!, { document, window: {}, fetch, setTimeout, clearTimeout, Event });
  await vi.waitFor(() => expect(find('[data-l1-row="ready:today"]')).toBeTruthy());
  return {
    find, fetch, calc: find("[data-l1-calc-editor]"), timer: find("[data-l1-timer-editor]"),
    save: find("[data-l1-save]"), status: find("[data-l1-status]"),
    puts: () => fetch.mock.calls.filter(([, init]) => init?.method === "PUT"),
  };
}

it("persists an open calculation with one Save variables PUT and reloads it in Values", async () => {
  const id = quote("Walking");
  const ui = await openValues(id);
  ui.find("[data-l1-new-calc]").click();
  edit(ui.calc, "Calculation name", "  Starting year  ");
  edit(ui.calc, "Value", "ready:current_year");
  ui.save.click();
  await vi.waitFor(() => expect(ui.status.textContent).toBe("Saved"));
  expect(ui.puts().map(([url]) => url)).toEqual(["/api/admin/leadgen/dyn/l1/variables?quote_id=" + id]);
  expect(JSON.parse(storedValues(id)!.json)).toEqual({
    v: 1, calcs: [{ id: "c1", label: "Starting year", tree: { var: "ready:current_year" } }], timers: [], samples: {},
  });
  expect(ui.calc.hidden).toBe(true);
  const reloaded = await openValues(id);
  expect(reloaded.find('[data-l1-row="calc:c1"]').textContent).toContain("Starting year");
});

it.each([
  { name: "", value: "ready:current_year", message: "Enter a calculation name." },
  { name: "Draft", value: "", message: "Complete the calculation before saving." },
])("keeps an incomplete calculation open and sends no PUT for '$message'", async ({ name, value, message }) => {
  const id = quote("Walking");
  const ui = await openValues(id);
  ui.find("[data-l1-new-calc]").click();
  edit(ui.calc, "Calculation name", name);
  edit(ui.calc, "Value", value);
  ui.save.click();
  expect(ui.status.textContent).toBe(message);
  expect(ui.calc.hidden).toBe(false);
  expect(ui.puts()).toHaveLength(0);
  expect(storedValues(id)).toBeUndefined();
  ui.calc.querySelector("[data-l1-cancel]")!.click();
});

it("checks both open editors before applying either and saves both when the timer is complete", async () => {
  const id = quote("Walking");
  const ui = await openValues(id);
  ui.find("[data-l1-new-calc]").click();
  edit(ui.calc, "Calculation name", "Visitors");
  edit(ui.calc, "Value", "number");
  edit(ui.calc, "Number", "0");
  ui.find("[data-l1-new-timer]").click();
  edit(ui.timer, "Timer name", "Offer lasts");
  edit(ui.timer, "Seconds", "30");
  ui.save.click();
  expect(ui.status.textContent).toBe("Choose when the timer starts.");
  expect([ui.calc.hidden, ui.timer.hidden]).toEqual([false, false]);
  expect(ui.puts()).toHaveLength(0);
  expect(storedValues(id)).toBeUndefined();
  edit(ui.timer, "Starts when", "@price_list");
  ui.save.click();
  await vi.waitFor(() => expect(ui.status.textContent).toBe("Saved"));
  expect(ui.puts()).toHaveLength(1);
  expect(JSON.parse(storedValues(id)!.json)).toMatchObject({
    calcs: [{ id: "c1", label: "Visitors", tree: { num: 0 } }],
    timers: [{ id: "t1", label: "Offer lasts", start: "@price_list", seconds: 30 }],
  });
});

it("preserves the stored calculation bytes when an existing editor's changes are reverted", async () => {
  const id = quote("Walking");
  seedValues(id, { v: 1, calcs: [{ id: "c7", label: "  Points  ", tree: { op: "round", args: [{ num: 1.5 }] } }],
    timers: [], samples: {} });
  const original = storedValues(id)!.json;
  const ui = await openValues(id);
  ui.find('[data-l1-row="calc:c7"] button').click();
  edit(ui.calc, "Calculation name", "New label");
  edit(ui.calc, "Calculation name", "  Points  ");
  // INT-F10 ruling: no-op save writes nothing. A reverted edit is no change: Save stays off, nothing is sent.
  expect(ui.save.disabled).toBe(true);
  ui.save.click();
  await Promise.resolve();
  expect(ui.puts()).toEqual([]);
  expect(storedValues(id)!.json).toBe(original);
});

it("keeps a calculation started during a PUT visibly unsaved until its own save finishes", async () => {
  const id = quote("Walking");
  const ui = await openValues(id);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let held = false;
  ui.fetch.mockImplementation(async (url, init) => {
    const response = await request(url, init);
    if (init?.method === "PUT" && !held) {
      held = true;
      await pending;
    }
    return response;
  });
  // INT-F10 ruling: no-op save writes nothing, so the first save carries a real edit.
  ui.find("[data-l1-new-calc]").click();
  edit(ui.calc, "Calculation name", "Base");
  edit(ui.calc, "Value", "ready:current_year");
  ui.save.click();
  ui.find("[data-l1-new-calc]").click();
  edit(ui.calc, "Calculation name", "Year");
  edit(ui.calc, "Value", "ready:current_year");
  release();
  await vi.waitFor(() => expect(storedValues(id)).toBeDefined());
  await vi.waitFor(() => expect(ui.status.textContent).toBe("Unsaved changes"));
  const base = { id: "c1", label: "Base", tree: { var: "ready:current_year" } };
  expect(JSON.parse(storedValues(id)!.json).calcs).toEqual([base]);
  ui.save.click();
  await vi.waitFor(() => expect(ui.status.textContent).toBe("Saved"));
  expect(JSON.parse(storedValues(id)!.json).calcs).toEqual([base, { id: "c2", label: "Year", tree: { var: "ready:current_year" } }]);
});

it("offers eligible answers, ready-made values and each placing funnel's definitions in one picker request", async () => {
  const walk = quote("Walking"), cycle = quote("Cycling"), other = quote("Unrelated");
  for (const [id, name] of [[walk, "Walk"], [cycle, "Ride"], [other, "Other"]] as const) {
    seedValues(id, { v: 1, calcs: [{ id: "c1", label: name + " total", tree: { num: 10 } }],
      timers: [{ id: "t1", label: name + " time", start: "@price_list", seconds: 45 }], samples: {} });
  }
  const question = (key: string) => ({ type: "NumberInputQuestion", question_id: key, question_key: key,
    internal_field: key, props: { label: key } });
  const copy = { type: "TextBlock", question_id: "copy", props: { text: "Plan" } };
  const { id: sectionId, publicId } = section([question("age"), copy, question("later")]);
  sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, 0)").run(walk, sectionId);
  const scope = "section_id=" + publicId + "&before=copy";
  const selectedUrl = pickerUrl + "?quote_id=" + walk + "&" + scope;
  const selectedBytes = await (await request(selectedUrl)).text();
  const funnel = sqlite.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name) VALUES (?, ?, 'Plan')")
    .run(mintPublicId("funnel"), cycle).lastInsertRowid;
  for (const label of ["A", "B"]) {
    const variant = sqlite.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label) VALUES (?, ?, ?)")
      .run(mintPublicId("funnel_variant"), funnel, label).lastInsertRowid;
    sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, 0)").run(variant, sectionId);
  }

  const document = miniDocument(`<html><head></head><body><select data-frame-pick-quote><option value="">No funnel</option>
    <option value="${walk}">Walking</option></select><input id="copy">${renderVarPickerButton("copy")}</body></html>`);
  const field = document.getElementById("copy")!;
  Object.assign(field, { selectionStart: null, selectionEnd: null,
    insertAdjacentElement: (_position: string, node: MiniNode) => field.parentNode!.appendChild(node),
    dispatchEvent: (event: Event) => !field.fire(event.type).defaultPrevented });
  const fetch = vi.fn(request);
  const studio = { state: () => ({ public_id: publicId }), selected: () => copy };
  runInNewContext(VAR_PICKER_SCRIPT, { document, window: { __LG_INSPECTOR__: { studio } }, fetch, Event });
  const dialog = document.querySelector("dialog")!;
  Object.assign(dialog, { showModal: () => dialog.setAttribute("open", ""), close: () => dialog.removeAttribute("open") });
  const open = () => document.querySelector("[data-dyn-var-target]")!.click();
  const rows = (label: string) => dialog.querySelectorAll("fieldset")
    .find(group => group.querySelector("legend")!.textContent === label)!.querySelectorAll("button");
  open();
  await vi.waitFor(() => expect(dialog.querySelector('[role="status"]')!.textContent).toBe(""));
  expect(fetch).toHaveBeenCalledExactlyOnceWith(pickerUrl + "?" + scope);
  expect(dialog.querySelector("[data-dyn-var-note]")!.hidden).toBe(true);
  expect(rows("Earlier answers").map(row => row.firstChild!.textContent)).toEqual(["age"]);
  expect(rows("Ready-made").map(row => row.textContent)).toContain("Today");
  expect(rows("Funnel: Cycling").map(row => row.textContent)).toEqual(["Ride total · 10", "Ride time · 00:45"]);
  expect(rows("Funnel: Walking").map(row => row.textContent)).toEqual(["Walk total · 10", "Walk time · 00:45"]);
  expect(dialog.textContent).not.toContain("Other total");
  rows("Funnel: Cycling")[0]!.click();
  expect(field.getAttribute("data-dyn-spans")).toBe('{"s1":{"var":"calc:c1"}}');
  expect(document.querySelector(".badge")!.textContent).toBe("Ride total / Walk total");

  document.querySelector("[data-frame-pick-quote]")!.value = String(walk);
  open();
  await vi.waitFor(() => expect(document.querySelector(".badge")!.textContent).toBe("Walk total"));
  expect(fetch).toHaveBeenLastCalledWith(selectedUrl);
  expect(await (await request(selectedUrl)).text()).toBe(selectedBytes);
});

it("T38.4: Event plan names each answer on the same screen", async () => {
  const id = quote("Spring");
  const profile = section([
    { type: "NameFieldsGroup", question_id: "name", props: { fields: ["first_name", "last_name"] } },
    { type: "EmailInputQuestion", question_id: "q_email", question_key: "email", internal_field: "email",
      answer_type: "string", props: { label: "Email" } },
  ]);
  sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, 0)").run(id, profile.id);
  const response = await request(pickerUrl + "?quote_id=" + id);
  const { groups } = await response.json() as { groups: { group: string; items: { id: string; label: string }[] }[] };
  const answers = groups.find(g => g.group === "Answers")!.items;
  expect(Object.fromEntries(answers.map(a => [a.id, a.label]))).toEqual({
    "answer:q_name": "First name", "answer:last_name": "Last name", "answer:email": "Email",
  });
});

it("preserves the exact quote_id response bytes for calculations and timers with and without section_id", async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([foundation, { register: registerL1Source }]);
  const id = quote("Walking");
  const profile = section([]);
  sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, 0)").run(id, profile.id);
  seedValues(id, { v: 1, calcs: [{ id: "c2", label: "Score", tree: { num: 0 } }],
    timers: [{ id: "t4", label: "Offer", start: profile.publicId, seconds: 63 }], samples: {} });
  const bytes = '{"groups":[{"group":"Answers","items":[]},' +
    '{"group":"Calculations","items":[{"id":"calc:c2","label":"Score","valueType":"number","example":"0"}]},' +
    '{"group":"Timers","items":[{"id":"timer:t4","label":"Offer","valueType":"number","example":"01:03"}]}]}';
  for (const suffix of ["", "&section_id=" + profile.publicId]) {
    const response = await request(pickerUrl + "?quote_id=" + id + suffix);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(bytes);
  }
});
