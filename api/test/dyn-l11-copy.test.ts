import { afterEach, beforeEach, expect, it } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { vaultGet, vaultList, vaultPut } from "../src/leadgen/dyn-vault";
import { mintPublicId } from "../src/leadgen/ids";
import { flattenComponents } from "../src/public/leadgen/components/content-schema";
import { dynPartId, parseSectionComponents } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { loadVariantPages, sectionsFromPages } from "../src/public/leadgen/resolver";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: Array<{ variants: Entity[] }> };
type AreaRow = { json: string; updated_at: string };

const web = (name: string): Connector => ({
  name, id: crypto.randomUUID(), kind: "web",
  web: { url: "https://partner.example/events", method: "POST", body: "json", headers: [{ name: "X-API-Key", vault: "api_key" }] },
});
const analytics = web("Analytics");
const notices = web("Notifications");
const vaultEntries = [
  [analytics, "api_key", "fixture-only-analytics-access"],
  [analytics, "signing_key", "fixture-only-analytics-signature"],
  [notices, "api_key", "fixture-only-notifications-access"],
] as const;
const unplacedScreen = mintPublicId("section");
const owner = (connector: Connector) => ({ kind: "connector" as const, id: connector.id });
const variantOf = (quote: Quote) => quote.funnels[0]!.variants[0]!;
const areaPath = (quote: Quote) => `/dyn/l11/quotes/${quote.public_id}/connectors`;

let sql: SqliteDb;
let env: Env;
let ctx: ExecutionContext;
let source: Quote;
let sourceScreens: Awaited<ReturnType<typeof placedScreens>>;
let settings: ConnectorsArea;
let originalRow: AreaRow;
let originalKeys: Awaited<ReturnType<typeof vaultState>>;

async function request<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const response = await admin.request("/api/admin/leadgen" + path, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, env, ctx);
  expect(response.status, method + " " + path).toBe(status);
  return response.json<T>();
}

function duplicate(body: { copy_sections?: boolean } = {}) {
  return request<Quote>("POST", `/quotes/${source.public_id}/duplicate`, body, 201);
}

function createScreen(name: string, ...partIds: string[]) {
  return request<Entity>("POST", "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life",
    content_json: { components: partIds.map((question_id, i) => ({
      type: "TwoButtonYesNo", question_id, question_key: `${name}_${i}`, internal_field: `${name}_${i}`, answer_type: "boolean",
    })) },
  }, 201);
}

async function placedScreens(variant: Entity) {
  const pages = await loadVariantPages(env.DB, variant.id);
  const placed = sectionsFromPages(pages).map(({ section }) => ({
    id: section.public_id, parts: flattenComponents(parseSectionComponents(section.content_json)).map(dynPartId),
  }));
  expect(placed).toHaveLength(2);
  return { first: placed[0]!, second: placed[1]! };
}

function planFor({ first, second }: typeof sourceScreens, literal: string): ConnectorsArea {
  return { v: 1, connectors: [analytics, notices], plan: [
    { moment: "part_seen", cells: [
      {
        key: "view", connector_id: analytics.id, event: "Part shown",
        fields: [{ name: literal, source: { const: literal } }, { name: "signature", source: { vault: "signing_key" } }],
        rules: {
          screens: [second.id, unplacedScreen, first.id, second.id],
          parts: [second.parts[1]!, "imported-\udc09", literal + "-retired", first.parts[0]!],
          require: [literal], how_often: "page",
        },
      },
      {
        key: "notify", connector_id: notices.id, event: "Benefits shown", fields: [],
        rules: { screens: [second.id], parts: [second.parts[0]!] },
      },
    ] },
    { moment: "answer", cells: [{
      key: "answer", connector_id: analytics.id, event: "Answered", fields: [],
      rules: { screens: [first.id, second.id], parts: [first.parts[0]!, second.parts[1]!] },
    }] },
  ] };
}

function areaRow(quote: Quote): AreaRow {
  const row = sql.prepare("SELECT json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'")
    .get(quote.id) as AreaRow | undefined;
  if (!row) throw new Error("Missing connectors area for " + quote.public_id);
  return row;
}

function checkNoPlaintext() {
  const tables = sql.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name GLOB 'leadgen_*' ORDER BY name")
    .all() as Array<{ name: string }>;
  expect(tables.some(({ name }) => name === "leadgen_dyn_vault")).toBe(true);
  function containsKey(column: unknown) {
    const value = ArrayBuffer.isView(column)
      ? Buffer.from(column.buffer, column.byteOffset, column.byteLength).toString("utf8")
      : String(column);
    return vaultEntries.some(([, , plaintext]) => value.includes(plaintext));
  }
  for (const { name } of tables) {
    const identifier = '"' + name.replaceAll('"', '""') + '"';
    const rows = sql.prepare("SELECT * FROM " + identifier).all() as Array<Record<string, unknown>>;
    expect(rows.some(row => Object.values(row).some(containsKey)), name).toBe(false);
  }
}

async function vaultState() {
  return {
    analytics: await vaultList(env.DB, owner(analytics)),
    notices: await vaultList(env.DB, owner(notices)),
    count: (sql.prepare("SELECT COUNT(*) AS n FROM leadgen_dyn_vault").get() as { n: number }).n,
  };
}

async function checkKeysDecrypt() {
  for (const [connector, name, value] of vaultEntries) {
    const matches = await vaultGet(env.DB, env, owner(connector), name) === value;
    expect(matches, connector.name + " " + name).toBe(true);
  }
}

beforeEach(async () => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  sql = createDb("0092");
  env = { ...sqliteEnv(sql), LEADGEN_CONFIG_SIGNING_KEY: "copy-test-encryption-only" };
  ctx = ctxCapture().ctx;
  source = await request<Quote>("POST", "/quotes", { quote_name: "Original", activity: "quote_funnel", verticals: ["life"] }, 201);
  const first = await createScreen("coverage", "coverage-choice");
  // This saved part ID is also a real section reference. The other two part IDs are stable across screen copies.
  const second = await createScreen("benefits", "benefits-choice", first.public_id);
  const variant = variantOf(source);
  await request("PUT", `/variants/${variant.id}`, { pages: [first, second].map(screen => ({
    slots: [{ kind: "fixed", section_id: screen.id }],
  })) });
  sourceScreens = await placedScreens(variant);
  expect(sourceScreens).toEqual({
    first: { id: first.public_id, parts: ["coverage-choice"] },
    second: { id: second.public_id, parts: ["benefits-choice", first.public_id] },
  });
  settings = planFor(sourceScreens, first.public_id);
  await request("PUT", areaPath(source), settings);
  // Preserve a valid noncanonical spelling and a recognizable timestamp to detect reserialization or a spurious write.
  sql.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? || json, updated_at = ? WHERE quote_id = ? AND area = 'connectors'")
    .run("\n ", "2026-01-02 03:04:05", source.id);
  originalRow = areaRow(source);
  expect(JSON.parse(originalRow.json)).toEqual({ ...settings, secret_answers: [] });

  for (const [connector, name, value] of vaultEntries) await vaultPut(env.DB, env, owner(connector), name, value);
  originalKeys = await vaultState();
  expect(originalKeys.analytics.map(entry => entry.name)).toEqual(["api_key", "signing_key"]);
  expect(originalKeys.notices.map(entry => entry.name)).toEqual(["api_key"]);
  expect(originalKeys.count).toBe(3);
});

afterEach(() => {
  __resetDynamicRegistryForTests();
  sql.close();
});

it("copies the entire connectors area byte for byte with shared screens and keys, then saves edits only on the copy", async () => {
  const copy = await duplicate();
  expect(copy.public_id).not.toBe(source.public_id);
  expect(await placedScreens(variantOf(copy))).toEqual(sourceScreens);
  checkNoPlaintext();
  expect(areaRow(copy)).toEqual(originalRow);
  expect(await vaultState()).toEqual(originalKeys);
  await checkKeysDecrypt();

  const edited = await request<ConnectorsArea>("GET", areaPath(copy));
  edited.connectors[0]!.name = "Analítica";
  edited.plan[0]!.cells[0]!.event = "Pregunta mostrada";
  await request("PUT", areaPath(copy), edited);
  checkNoPlaintext();
  expect(JSON.parse(areaRow(copy).json)).toEqual({ ...edited, secret_answers: [] });
  expect(areaRow(source)).toEqual(originalRow);
  expect(await vaultState()).toEqual(originalKeys);
});

it("maps ordered screen and part filters to the copy's actual placements and components, preserving other literals", async () => {
  const copy = await duplicate({ copy_sections: true });
  const copied = await placedScreens(variantOf(copy));
  expect(new Set([sourceScreens.first.id, sourceScreens.second.id, copied.first.id, copied.second.id]).size).toBe(4);
  expect(copied.first.parts).toEqual(["coverage-choice"]);
  expect(copied.second.parts).toEqual(["benefits-choice", copied.first.id]);
  checkNoPlaintext();
  expect(JSON.parse(areaRow(copy).json)).toEqual({ ...planFor(copied, sourceScreens.first.id), secret_answers: [] });
  expect(areaRow(source)).toEqual(originalRow);
  expect(await placedScreens(variantOf(source))).toEqual(sourceScreens);
  expect(await vaultState()).toEqual(originalKeys);
  await checkKeysDecrypt();
});

it("forks a variant with the same screens and leaves the only connectors row byte-identical", async () => {
  const variant = variantOf(source);
  sql.prepare("UPDATE leadgen_funnel_variants SET status = 'archived' WHERE id = ?").run(variant.id);
  const allAreas = () => sql.prepare("SELECT quote_id, json, updated_at FROM leadgen_dyn_quote_settings WHERE area = 'connectors' ORDER BY quote_id").all();
  const before = allAreas();
  expect(before).toEqual([{ quote_id: source.id, ...originalRow }]);
  const fork = await request<Entity>("POST", `/variants/${variant.id}/fork`, {}, 201);
  expect(fork.public_id).not.toBe(variant.public_id);
  expect(await placedScreens(fork)).toEqual(sourceScreens);
  expect(allAreas()).toEqual(before);
  expect(await vaultState()).toEqual(originalKeys);
});

it("keeps both shared keys until the final quote removes their connector and preserves the other connector's key", async () => {
  const copy = await duplicate();
  const remaining = {
    ...settings, connectors: [notices],
    plan: settings.plan.map(row => ({ ...row, cells: row.cells.filter(cell => cell.connector_id === notices.id) })),
  };
  await request("PUT", areaPath(copy), remaining);
  expect(await request<ConnectorsArea>("GET", areaPath(copy))).toEqual(remaining);
  expect(areaRow(source)).toEqual(originalRow);
  expect(await vaultState()).toEqual(originalKeys);
  await checkKeysDecrypt();

  await request("PUT", areaPath(source), remaining);
  expect(await request<ConnectorsArea>("GET", areaPath(source))).toEqual(remaining);
  expect(await vaultState()).toEqual({ analytics: [], notices: originalKeys.notices, count: 1 });
});
