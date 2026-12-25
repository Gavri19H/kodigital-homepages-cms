// S7-3 (F7): the connector editor shows the last 50 sends of the connection being edited.
// Same harness as dyn-l11-admin-connectors (admin router on node:sqlite, the ES5 editor script on mini-dom).
import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { CONNECTORS_SCRIPT } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { ROUTES } from "../src/admin/leadgen/dynamic/l11/routes";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import type { Env } from "../src/env";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import type { SendOutcome } from "../src/public/leadgen/dynamic/l11/server/send-log";
import { DYN_MOMENT_LABELS } from "../src/public/leadgen/dynamic/shared/moments";
import { __resetDynamicRegistryForTests, dynAdminRoutes, registerDynAdminRoute } from "../src/public/leadgen/dynamic/registry";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const quote = "lgq_00000000000000000000000041";
const other = "lgq_00000000000000000000000042";
const prefix = "/api/admin/leadgen/dyn";
const areaPath = (publicId = quote) => `${prefix}/l11/quotes/${publicId}/connectors`;
const sendsPath = (id: string, publicId = quote) => `${areaPath(publicId)}/${id}/sends`;
const t0 = Date.UTC(2026, 11, 17, 10, 0, 0);
let sql: SqliteDb;
let env: Env;
let ctx: ExecutionContext;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  for (const route of ROUTES) {
    if (!dynAdminRoutes().some(r => r.path === route.path && r.method === route.method)) registerDynAdminRoute(route);
  }
  sql = createDb("0098");
  env = { ...sqliteEnv(sql), LEADGEN_CONFIG_SIGNING_KEY: "connector-admin-test-encryption" };
  ctx = ctxCapture().ctx;
  const add = sql.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, 'quote_funnel', '[]')");
  add.run(41, quote, "First quote");
  add.run(42, other, "Other quote");
});

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.restoreAllMocks();
  sql.close();
});

const area = (...connectors: Connector[]): ConnectorsArea => ({ v: 1, connectors, plan: [] });
const web = (name: string): Connector => ({
  name, id: randomUUID(), kind: "web", web: { method: "POST", url: "https://partner.example/events", body: "json", headers: [] },
});
const ga4 = (name: string): Connector => ({
  name, id: randomUUID(), kind: "web", preset: "ga4_server",
  web: { method: "POST", url: "https://region1.google-analytics.com/g/collect", body: "query", headers: [{ name: "Content-Type", value: "text/plain;charset=UTF-8" }] },
});
const put = (body: unknown) => admin.request(areaPath(), {
  method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
}, env, ctx);

type Row = { quote: number; conn: string; moment: string; event: string; outcome: SendOutcome; status: number | null; reason: string | null; attempt?: number; test?: boolean; at: number };
function seed(row: Row) {
  sql.prepare(`INSERT INTO leadgen_dyn_send_log
    (quote_id, connector_id, moment, event, outcome, http_status, reason, attempt, test, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    row.quote, row.conn, row.moment, row.event, row.outcome, row.status, row.reason, row.attempt ?? 1, row.test ? 1 : 0, row.at,
  );
}

function button(root: MiniNode, name: string): MiniNode {
  const match = root.querySelectorAll("button").find(b => b.textContent.trim() === name);
  if (!match) throw new Error("Missing button " + name);
  return match;
}

async function mount() {
  const document = miniDocument(await renderConnectorsPanel({ db: env.DB, quoteId: 41 }, {}));
  const fetch = vi.fn(async (path: string, init?: RequestInit) => admin.request(path, init, env, ctx));
  const window = Object.assign(new EventTarget(), { document, fetch, crypto, confirm: () => true });
  runInNewContext(CONNECTORS_SCRIPT, { window, document, crypto, fetch, confirm: window.confirm });
  const root = document.querySelector("[data-l11-connectors]")!;
  const editor = root.querySelector("dialog[data-l11-editor]")!;
  function card(id: string) { return root.querySelector(`[data-l11-card="${id}"]`)!; }
  return { root, editor, fetch, card };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
function sendsTable(editor: MiniNode): MiniNode | undefined {
  return editor.querySelectorAll("table").find(t => t.querySelector("caption")?.textContent === "Last 50 sends");
}
// mini-dom's descendant selector also matches the header row here, so pick body rows by their parent.
const bodyRows = (table: MiniNode) => table.querySelectorAll("tr").filter(tr => tr.parentNode?.tagName === "TBODY");
const cells = (tr: MiniNode) => tr.querySelectorAll("td").map(td => td.textContent);

it("lists the last 50 sends of one connection", async () => {
  const a = randomUUID(), b = randomUUID();
  for (let i = 0; i < 60; i++) {
    seed({ quote: 41, conn: a, moment: "quote_completed", event: "Lead " + i, outcome: i % 2 ? "accepted" : "refused",
      status: i % 2 ? 200 : 400, reason: i % 2 ? "HTTP 200" : "HTTP 400 · invalid_param", attempt: 1 + (i % 3), test: i % 5 === 0, at: t0 + i * 1000 });
  }
  for (let i = 0; i < 2; i++) seed({ quote: 41, conn: b, moment: "answer", event: "B", outcome: "accepted", status: 200, reason: null, at: t0 + 99_000 + i });

  const response = await admin.request(sendsPath(a), {}, env, ctx);
  expect(response.status).toBe(200);
  const rows = await response.json() as Array<Record<string, unknown>>;
  expect(rows).toHaveLength(50);
  expect(rows.map(r => r.event)).toEqual(Array.from({ length: 50 }, (_, i) => "Lead " + (59 - i)));
  for (const r of rows) expect(Object.keys(r).sort()).toEqual(["at", "attempt", "event", "http_status", "moment", "outcome", "reason", "test"]);
  expect(rows[0]).toEqual({ at: t0 + 59_000, moment: "quote_completed", event: "Lead 59", outcome: "accepted", http_status: 200, reason: "HTTP 200", attempt: 3, test: false });
  expect(rows[4]).toEqual({ at: t0 + 55_000, moment: "quote_completed", event: "Lead 55", outcome: "accepted", http_status: 200, reason: "HTTP 200", attempt: 2, test: true });
  expect(rows[1]).toMatchObject({ outcome: "refused", http_status: 400, reason: "HTTP 400 · invalid_param", test: false });

  const onlyB = await (await admin.request(sendsPath(b), {}, env, ctx)).json() as unknown[];
  expect(onlyB).toHaveLength(2);
  // Rows are scoped by the quote in the address: the same connection id under another quote shows nothing.
  const crossQuote = await admin.request(sendsPath(a, other), {}, env, ctx);
  expect(crossQuote.status).toBe(200);
  expect(await crossQuote.json()).toEqual([]);
  expect((await admin.request(sendsPath(a, "lgq_00000000000000000000000043"), {}, env, ctx)).status).toBe(404);
  expect((await admin.request(sendsPath("not-a-connection"), {}, env, ctx)).status).toBe(400);
  // Same access rule as the other connector routes.
  const locked = { ...env, DEV_BYPASS_AUTH: "false" };
  expect((await admin.request(sendsPath(a), {}, locked, ctx)).status).toBe(401);
  expect((await admin.request(areaPath(), {}, locked, ctx)).status).toBe(401);
});

it("the editor draws plain labels", async () => {
  const hook = web("Partner"), ga = ga4("Analytics"), quiet = web("Quiet");
  const saved = await put(area(hook, ga, quiet));
  expect(saved.ok, await saved.clone().text()).toBe(true);
  const outcomes: Array<[SendOutcome, number | null, string | null]> = [
    ["accepted", 200, "HTTP 200"], ["refused", 400, "HTTP 400 · invalid_param"], ["retrying", 503, "HTTP 503"],
    ["not_sent", null, "missing key"], ["browser_sent", null, "network answered"], ["browser_failed", null, "network failed"],
  ];
  outcomes.forEach(([outcome, status, reason], i) => seed({
    quote: 41, conn: hook.id, moment: i % 2 ? "answer" : "quote_completed", event: "Lead", outcome, status, reason, test: i === 0, at: t0 + i * 1000,
  }));
  seed({ quote: 41, conn: ga.id, moment: "quote_completed", event: "generate_lead", outcome: "accepted", status: 204, reason: "HTTP 204", at: t0 });

  const ui = await mount();
  button(ui.card(hook.id), "Edit").click();
  await settle();
  const table = sendsTable(ui.editor)!;
  expect(table).toBeTruthy();
  expect(table.className).toBe("table");
  const wrap = table.parentNode!;
  expect(wrap.getAttribute("style")).toMatch(/overflow-x:\s*auto/);
  expect(table.querySelectorAll("thead th").map(th => th.textContent)).toEqual(["Time (UTC)", "Moment", "Event", "Answer", "Reason", "Test"]);
  const body = bodyRows(table);
  expect(body).toHaveLength(6);
  // Newest first.
  expect(body.map(tr => cells(tr)[3])).toEqual(["Browser failed", "Sent from browser", "Not sent", "Will retry", "Refused", "Accepted"]);
  expect(cells(body[5]!)).toEqual(["2026-12-17 10:00:00", DYN_MOMENT_LABELS.quote_completed, "Lead", "Accepted", "HTTP 200", "Test"]);
  expect(cells(body[4]!)).toEqual(["2026-12-17 10:00:01", DYN_MOMENT_LABELS.answer, "Lead", "Refused", "HTTP 400 · invalid_param", ""]);
  expect(cells(body[2]!)[4]).toBe("missing key");
  // No ids anywhere in the table.
  expect(table.textContent).not.toContain(hook.id);
  expect(table.textContent).not.toContain(quote);
  expect(ui.fetch.mock.calls.some(([p]) => p === sendsPath(hook.id))).toBe(true);
  button(ui.editor, "Cancel").click();

  // Google's collection address answers 2xx even for an invalid event, so it reads "Received".
  button(ui.card(ga.id), "Edit").click();
  await settle();
  expect(bodyRows(sendsTable(ui.editor)!).map(tr => cells(tr)[3])).toEqual(["Received"]);
  button(ui.editor, "Cancel").click();

  button(ui.card(quiet.id), "Edit").click();
  await settle();
  const empty = sendsTable(ui.editor)!;
  expect(bodyRows(empty).map(tr => tr.textContent.trim())).toEqual(["No sends yet."]);
  expect(ui.editor.querySelectorAll("table").filter(t => t.querySelector("caption")?.textContent === "Last 50 sends")).toHaveLength(1);
  button(ui.editor, "Cancel").click();

  // A new connection has never been saved: no table and no request.
  const before = ui.fetch.mock.calls.length;
  button(ui.root, "+ Connector").click();
  button(ui.root.querySelector("dialog[data-l11-picker]")!, "Send to a web address").click();
  await settle();
  expect(sendsTable(ui.editor)).toBeUndefined();
  expect(ui.fetch.mock.calls.slice(before).some(([p]) => String(p).endsWith("/sends"))).toBe(false);
});

// R4-14 "Log lists moments that are not connected yet".
it("names the moments this connection has no event for, below its sends", async () => {
  const hook = web("Partner"), other_ = web("Second");
  const cell = (connector_id: string) => ({ key: crypto.randomUUID(), connector_id, event: "Lead", fields: [], rules: {} });
  const saved = await put({ v: 1, connectors: [hook, other_], plan: [
    { moment: "answer", cells: [cell(hook.id)] }, { moment: "checkout_opened", cells: [cell(other_.id)] }] });
  expect(saved.ok, await saved.clone().text()).toBe(true);
  const ui = await mount();
  button(ui.card(hook.id), "Edit").click();
  await settle();
  const box = ui.editor.querySelector("[data-l11-unwired]")!;
  const named = box.querySelectorAll("li").map(li => li.textContent);
  const all = Object.values(DYN_MOMENT_LABELS);
  expect(named).toEqual(all.filter(label => label !== DYN_MOMENT_LABELS.answer).map(label => label + " · not wired"));
  expect(named).toContain("Checkout opened · not wired");
  expect(box.querySelector("summary")!.textContent).toBe(all.length - 1 + " moments are not wired");
});
