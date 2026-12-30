import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { CONNECTORS_SCRIPT } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { PLAN_SCRIPT } from "../src/admin/leadgen/dynamic/l11/plan-script";
import { renderPlanMount } from "../src/admin/leadgen/dynamic/l11/plan-ui";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const quote = "lgq_00000000000000000000000043";
const path = "/api/admin/leadgen/dyn/l11/quotes/" + quote + "/connectors";
const webId = crypto.randomUUID();
const saved: ConnectorsArea = {
  v: 1,
  connectors: [
    { id: webId, name: "Partner", kind: "web", web: {
      method: "POST", url: "https://partner.invalid/events", body: "json", headers: [
        { name: "X-Empty" }, { value: "", name: "X-Explicit" }, { value: "draft", name: "X-State" },
        { vault: "partner_key", name: "Authorization" },
      ],
    } },
    { id: crypto.randomUUID(), name: "Mail", kind: "web", preset: "loops",
      web: { ...PRESETS.loops.defaults, test_address_pattern: "@old\\.invalid$" } },
  ],
  plan: [{ moment: "part_seen", cells: [{ key: "seen", connector_id: webId, event: "Viewed",
    fields: [{ name: "state", source: { const: "ready" } }],
    rules: { require: ["state", "state"], parts: ["part_email", "part_email"] },
  }] }],
};
let db: SqliteDb;
let bindings: ReturnType<typeof env>;
let context: ReturnType<typeof ctxCapture>;
const request = (init?: RequestInit) => admin.request(path, init, bindings, context.ctx);
const stored = () => db.prepare("SELECT json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id = 1 AND area = 'connectors'").get();

async function putArea(area: ConnectorsArea) {
  const response = await request({ method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(area) });
  expect(response.status).toBe(200);
}

beforeEach(async () => {
  ensureDynamicRegistered();
  db = createDb("0084");
  bindings = env(db);
  context = ctxCapture();
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Survey', 'quote_funnel', '[]')").run(quote);
  db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (1, 'lgs_contact', 'Contact', 'quote_funnel', 'life', '', ?)`)
    .run(JSON.stringify({ components: [{ type: "FreeTextQuestion", question_id: "part_email", props: { label: "Email" } }] }));
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (1, 1, 1)").run();
  await putArea(saved);
});
afterEach(async () => {
  await Promise.all(context.promises);
  db.close();
});

async function mount() {
  const response = await request();
  expect(response.status).toBe(200);
  const loaded = await response.json() as ConnectorsArea;
  const inspector = renderInspectorV2({ live: true, quoteId: 1, sectionPublicId: null }, { entries: ["scr-connections"] });
  const html = await renderConnectorsPanel({ db: bindings.DB, quoteId: 1 }, { planHtml: renderPlanMount() + inspector });
  const document = miniDocument(html);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: {
    populate(entry: string, record: ConnectorsArea, target: { owner: string }): void;
    collect(record: ConnectorsArea): { changed: boolean; record: ConnectorsArea };
  } };
  const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, bindings, context.ctx));
  runInNewContext([CONNECTORS_SCRIPT, PLAN_SCRIPT, inspectorClientScript()].join("\n"), { document, window, crypto, fetch, URL, URLSearchParams });
  window.__LG_INSPECTOR__.populate("scr-connections", loaded, { owner: "quote-area:connectors" });
  const get = (selector: string) => document.querySelector(selector)!;
  const save = get("[data-l11-save]");
  const puts = () => fetch.mock.calls.filter(([url, init]) => url === path && init?.method === "PUT");
  // The list of connections is the one way into a connection.
  function openCard(name: string) {
    document.querySelectorAll("[data-l11-card]").find(card => card.textContent.includes(name))!.querySelector("[data-l11-edit]")!.click();
  }
  function openHeaders() {
    openCard("Partner");
    expect(get("[data-l11-editor]").hasAttribute("open")).toBe(true);
    return get("[data-l11-editor]");
  }
  async function saveEdit(expected: ConnectorsArea) {
    const bytes = JSON.stringify(expected);
    expect(save.disabled).toBe(false);
    save.click();
    await vi.waitFor(() => expect(get("[data-l11-status]").textContent).toBe("Saved"));
    expect(puts().map(([, init]) => init?.body)).toEqual([bytes]);
    expect(await (await request()).text()).toBe(bytes);
  }
  return { get, openCard, openHeaders, save, saveEdit, puts, collect: () => window.__LG_INSPECTOR__.collect(loaded) };
}

function change(input: MiniNode, value: string) {
  input.value = value;
  input.fire("input");
  input.fire("change");
}

it("leaves the stored row byte-identical and sends no PUT after Headers, Done and Save", async () => {
  const ui = await mount();
  const before = stored();
  ui.openHeaders();
  ui.get("[data-l11-done]").click();
  expect(ui.collect()).toEqual({ record: saved, changed: false });
  ui.save.click();
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(stored()).toEqual(before);
  expect(ui.puts()).toHaveLength(0);
});

it.each(["edit a value", "rename the empty header", "remove a header"] as const)(
  "changes only the requested header bytes and preserves the unopened Loops filter on PUT: %s", async edit => {
    const ui = await mount();
    const editor = ui.openHeaders();
    const expected = structuredClone(saved);
    const headers = expected.connectors[0]!.web!.headers;
    if (edit === "edit a value") {
      change(editor.querySelectorAll('[name="header_value"]')[2]!, "published");
      headers[2]!.value = "published";
    } else if (edit === "rename the empty header") {
      change(editor.querySelector('[name="header_name"]')!, "X-Renamed");
      headers[0]!.name = "X-Renamed";
    } else {
      editor.querySelectorAll("button").filter(button => button.textContent === "Remove header")[1]!.click();
      headers.splice(1, 1);
    }
    ui.get("[data-l11-done]").click();
    await ui.saveEdit(expected);
    // The list alone holds and stores it: the inspector claims no change, so its loaded copy is never written over this.
    expect(ui.collect().changed).toBe(false);
  },
);

it("renames an event without rewriting its saved filters or any connector", async () => {
  const ui = await mount();
  const expected = structuredClone(saved);
  expected.plan[0]!.cells[0]!.event = "Opened";
  ui.get('[data-l11-cell-key="seen"]').click();
  change(ui.get('[data-l11-cell] [name="event"]'), "Opened");
  ui.get("[data-l11-apply-cell]").click();
  await ui.saveEdit(expected);
});

it("keeps a profile's stored field filter when only its frequency changes", async () => {
  const expected = structuredClone(saved);
  const account = { id: crypto.randomUUID(), name: "Accounts", kind: "app_account" as const, app_account: { base_url: "https://account.invalid" } };
  expected.connectors.push(account);
  expected.plan.push({ moment: "email_given", cells: [{ key: "profile", connector_id: account.id, event: "", op: "profile",
    fields: [{ name: "name", source: { const: "Guest" } }], rules: { new_accounts_only: true, existing_fields: ["name", "name"] },
  }] });
  await putArea(expected);
  const ui = await mount();
  ui.get('[data-l11-cell-key="profile"]').click();
  change(ui.get('[data-l11-cell] [name="how_often"]'), "session");
  ui.get("[data-l11-apply-cell]").click();
  expected.plan[1]!.cells[0]!.rules.how_often = "session";
  await ui.saveEdit(expected);
});

it("keeps the displayed Loops endings in their stored form when only test mode changes", async () => {
  const ui = await mount();
  ui.openCard("Mail");
  expect(ui.get('[name="test_address_pattern"]').value).toBe("@old.invalid");
  const toggle = ui.get('[name="test_addresses_only"]');
  toggle.checked = true;
  toggle.fire("change");
  ui.get("[data-l11-done]").click();
  const expected = structuredClone(saved);
  expected.connectors[1]!.web!.test_addresses_only = true;
  await ui.saveEdit(expected);
});
