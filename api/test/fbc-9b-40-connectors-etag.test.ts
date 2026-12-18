import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ROUTES } from "../src/admin/leadgen/dynamic/l11/routes";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import type { ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Quote = { id: number; public_id: string };
const connectorId = "00000000-0000-4000-8000-000000000040";
const otherId = "00000000-0000-4000-8000-000000000041";
const empty: ConnectorsArea = { v: 1, connectors: [], plan: [] };
const putRoute = ROUTES.find(route => route.method === "PUT")!;
let sql: SqliteDb, env: Env, ctx: ExecutionContext, quote: Quote;

function settings(event = "Visited", id = connectorId): ConnectorsArea {
  return {
    v: 1,
    connectors: [{
      id, name: "Visits", kind: "web",
      web: { method: "POST", url: "https://partner.invalid/events", body: "json", headers: [{ name: "X-Partner", vault: "partner_key" }] },
    }],
    plan: [{ moment: "answer", cells: [{ key: "visit", connector_id: id, event, fields: [], rules: {} }] }],
  };
}

function request(method: string, path: string, body?: unknown, ifMatch?: string) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (ifMatch !== undefined) headers.set("If-Match", ifMatch);
  return admin.request("/api/admin/leadgen" + path, { method, headers, body: JSON.stringify(body) }, env, ctx);
}

async function createQuote(name: string): Promise<Quote> {
  const response = await request("POST", "/quotes", { quote_name: name, activity: "quote_funnel", verticals: ["life"] });
  expect(response.status).toBe(201);
  await markNewerEngine(sql); // CR-S2-8: Funnel connections (event plans) are a newer-engine feature
  return response.json();
}

beforeEach(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  sql = createDb();
  env = { ...sqliteEnv(sql), LEADGEN_CONFIG_SIGNING_KEY: "connectors-etag-fixture-key" };
  ctx = ctxCapture().ctx;
  quote = await createQuote("Membership");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
  sql.close();
});

const path = (q: Quote) => "/dyn/l11/quotes/" + q.public_id + "/connectors";
const put = (area: ConnectorsArea, ifMatch?: string, q = quote) => request("PUT", path(q), area, ifMatch);
const tagFor = (area: ConnectorsArea) => '"' + createHash("sha256").update(JSON.stringify(area)).digest("hex") + '"';

async function readTag(expected: ConnectorsArea, q = quote): Promise<string> {
  const response = await request("GET", path(q));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(expected);
  const tag = response.headers.get("ETag");
  expect(tag).toBe(tagFor(expected));
  return tag!;
}

function storedRow() {
  return sql.prepare("SELECT json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'")
    .get(quote.id) as { json: string; updated_at: string } | undefined;
}

const vaultRows = () => sql.prepare("SELECT * FROM leadgen_dyn_vault").all();
async function saveKey() {
  const saved = await request("PUT", "/dyn/vault/connector/" + connectorId + "/partner_key", { value: "fixture-value" });
  expect(saved.status).toBe(204);
  expect(vaultRows()).toHaveLength(1);
}

async function saveWithKey() {
  expect((await put(settings())).status).toBe(200);
  await saveKey();
}

async function expectStale(tag: string, proposed = empty) {
  const handled = vi.spyOn(putRoute, "handler");
  const publicChange = vi.spyOn(putRoute.publicChange!, "quoteId");
  const response = await put(proposed, tag);
  expect(response.status).toBe(412);
  expect(await response.json()).toEqual({ error: "The connector settings changed. Reload and try again." });
  expect(handled.mock.lastCall![0].get("l11SavedQuoteId")).toBeUndefined();
  expect(publicChange).not.toHaveBeenCalled();
}

async function expectRefusedBeforeBatch(tag: string) {
  const row = storedRow(), vault = vaultRows();
  const batch = vi.spyOn(env.DB, "batch");
  await expectStale(tag);
  expect(batch).not.toHaveBeenCalled();
  expect(storedRow()).toEqual(row);
  expect(vaultRows()).toEqual(vault);
}

it("tags the empty default and accepts that tag for the first save, then tags the saved editable area", async () => {
  const first = await readTag(empty);
  expect(await readTag(empty)).toBe(first);
  expect(storedRow()).toBeUndefined();
  const area = settings();
  const saved = await put(area, first);
  expect(saved.status).toBe(200);
  expect(await saved.json()).toEqual(area);
  const current = await readTag(area);
  expect(current).not.toBe(first);
  expect(await readTag(area)).toBe(current);
  expect(JSON.parse(storedRow()!.json)).toEqual({ ...area, secret_answers: [] });
});

it.each([
  ["strong tag", (tag: string) => tag],
  ["weak tag", (tag: string) => "W/" + tag],
  ["matching tag in a list", (tag: string) => '"older", W/' + tag + ', "other"'],
] as const)("saves with a %s exactly as an unconditional PUT, including vault cleanup", async (_, header) => {
  await saveWithKey();
  const next = settings("Subscribed", otherId);
  const matched = await put(next, header(await readTag(settings())));
  expect(matched.status).toBe(200);
  const matchedBody = await matched.text(), matchedJson = storedRow()!.json;
  expect(vaultRows()).toEqual([]);

  await saveWithKey();
  const ordinary = await put(next);
  expect(ordinary.status).toBe(200);
  expect(matchedBody).toBe(await ordinary.text());
  expect(matchedBody).toBe(JSON.stringify(next));
  expect(matchedJson).toBe(storedRow()!.json);
  expect(matchedJson).toBe(JSON.stringify({ ...next, secret_answers: [] }));
  expect(vaultRows()).toEqual([]);
});

it("refuses the old tag after another editor edits just the plan cell", async () => {
  await saveWithKey();
  const old = await readTag(settings());
  expect((await put(settings("Subscribed"))).status).toBe(200);
  await expectRefusedBeforeBatch(old);
});

it("refuses a list containing only a different quote's tag and an unknown tag", async () => {
  await saveWithKey();
  const other = await createQuote("Other membership");
  const area = settings("Joined", otherId);
  expect((await put(area, undefined, other)).status).toBe(200);
  const foreign = await readTag(area, other);
  await expectRefusedBeforeBatch('"other", W/' + foreign);
});

it("leaves an unreadable area untagged and refuses a specific tag for it", async () => {
  await saveWithKey();
  sql.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = ? AND area = 'connectors'").run("{broken", quote.id);
  const response = await request("GET", path(quote));
  expect(response.status).toBe(500);
  expect(response.headers.get("ETag")).toBeNull();
  expect(await response.json()).toEqual({ error: "The saved connector settings could not be read." });
  await expectRefusedBeforeBatch(tagFor(settings()));
});

it("treats * as unconditional on both a missing row and an unreadable row", async () => {
  expect((await put(settings(), "*")).status).toBe(200);
  sql.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = ? AND area = 'connectors'").run("{broken", quote.id);
  const saved = await put(empty, "*");
  expect(saved.status).toBe(200);
  expect(await saved.text()).toBe(JSON.stringify(empty));
  expect(JSON.parse(storedRow()!.json)).toEqual({ ...empty, secret_answers: [] });
});

it.each(["present", "absent"] as const)("guards both batch statements when the previously %s row changes after If-Match", async state => {
  const initial = state === "present" ? settings() : empty;
  if (state === "present") expect((await put(initial)).status).toBe(200);
  await saveKey();
  const vault = vaultRows();
  // On an existing row only the raw formatting changes, so the editable area's tag still matches.
  const winner = JSON.stringify({ ...settings(), secret_answers: [] }, null, 2);
  const wonAt = "2026-01-01 00:00:00";
  const batch = env.DB.batch.bind(env.DB);
  let changes: number[] = [];
  vi.spyOn(env.DB, "batch").mockImplementationOnce(async statements => {
    sql.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at) VALUES (?, 'connectors', ?, ?)")
      .run(quote.id, winner, wonAt);
    const results = await batch(statements);
    changes = results.map(result => result.meta.changes);
    return results;
  });

  await expectStale(tagFor(initial), settings("Replaced", otherId));
  expect(changes).toEqual([0, 0]);
  expect(storedRow()).toEqual({ json: winner, updated_at: wonAt });
  expect(vaultRows()).toEqual(vault);
});
