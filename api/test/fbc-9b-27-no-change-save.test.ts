import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ROUTES } from "../src/admin/leadgen/dynamic/l11/routes";
import admin from "../src/admin/router";
import * as areaCache from "../src/public/leadgen/dynamic/l11/server/area-cache";
import type { ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import type { OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import * as invalidation from "../src/public/leadgen/invalidate";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/", import.meta.url);
// local-only proof: production-copy data is not committed
const hasSnapshot = existsSync(snapshot) || process.env.REQUIRE_LIVE_COPY === "1";
const settingsRows: { quote_id: number; area: string }[] = hasSnapshot
  ? JSON.parse(readFileSync(new URL("leadgen_dyn_quote_settings.json", snapshot), "utf8")) : [];
const quoteIds = settingsRows.filter(row => row.area === "connectors").map(row => row.quote_id);
const offerRows: { public_id: string }[] = hasSnapshot
  ? JSON.parse(readFileSync(new URL("leadgen_dyn_product_offers.json", snapshot), "utf8")) : [];
const offerIds = offerRows.map(row => row.public_id);
type Seeder = { writeSnapshotSeedFiles(dir: string, snapshot: string): string[] };
let seedChunks: string[];

describe.skipIf(!hasSnapshot)("connectors and offers on the production snapshot", () => {
beforeAll(() => {
  expect(quoteIds.length).toBeGreaterThan(0);
  expect(offerIds.length).toBeGreaterThan(0);
  const dir = mkdtempSync(join(tmpdir(), "l9b-27-"));
  try {
    const require = createRequire(import.meta.url);
    let seeder = require("../scripts/dyn-guard/seed-sql.ts") as Seeder;
    if (!seeder.writeSnapshotSeedFiles) {
      // INT-F4/F6b is on integration before it reaches this lane. Use its exact seeder in the test directory.
      const file = join(dir, "seed-sql.mts");
      writeFileSync(file, execFileSync("git", ["show", "builder/integration:api/scripts/dyn-guard/seed-sql.ts"],
        { cwd: new URL("..", import.meta.url) }), { mode: 0o600 });
      seeder = require(file) as Seeder;
    }
    seedChunks = seeder.writeSnapshotSeedFiles(dir, fileURLToPath(snapshot)).map(file => readFileSync(file, "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

let db: SqliteDb & Pick<DatabaseSync, "exec">;
let bindings: ReturnType<typeof env>;
let ctx: ExecutionContext;
const connectorPut = ROUTES.find(route => route.method === "PUT")!;
function observeEffects() {
  return {
    batch: vi.spyOn(bindings.DB, "batch"),
    prepare: vi.spyOn(bindings.DB, "prepare"),
    quoteId: vi.spyOn(connectorPut.publicChange!, "quoteId"),
    forget: vi.spyOn(areaCache, "forgetConnectorsArea"),
    purge: vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockImplementation(async (_, site_id) =>
      ({ site_id, cache_keys_deleted: 0 })),
  };
}
let effects: ReturnType<typeof observeEffects>;

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = createDb() as typeof db;
  for (const chunk of seedChunks) {
    db.exec("PRAGMA foreign_keys = ON; BEGIN");
    db.exec(chunk);
    db.exec("COMMIT");
  }
  bindings = env(db);
  ctx = ctxCapture().ctx;
  effects = observeEffects();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
  db.close();
});

type Row = Record<string, unknown>;
function tableRows(): Record<string, Row[]> {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all() as { name: string }[];
  return Object.fromEntries(tables.map(({ name }) => [name,
    db.prepare('SELECT * FROM "' + name.replaceAll('"', '""') + '"').all() as Row[],
  ]));
}
function differentTables(before: ReturnType<typeof tableRows>, after: ReturnType<typeof tableRows>) {
  const bytes = (rows: Row[]) => JSON.stringify(rows.map(row => JSON.stringify(row)).sort());
  return Object.keys(before).filter(name => bytes(before[name]!) !== bytes(after[name]!));
}

async function request(path: string, body?: unknown, ifMatch?: string) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (ifMatch !== undefined) headers.set("If-Match", ifMatch);
  const response = await admin.request("/api/admin/leadgen/dyn/" + path, {
    method: body === undefined ? "GET" : "PUT", headers, body: JSON.stringify(body),
  }, bindings, ctx);
  expect(response.status, path).toBe(200);
  return response;
}

async function withoutWrites<T>(action: () => Promise<T>): Promise<T> {
  const before = tableRows();
  const writes = db.prepare("SELECT total_changes() AS n");
  const count = writes.get();
  vi.clearAllMocks();
  const result = await action();
  expect(differentTables(before, tableRows())).toEqual([]);
  expect(writes.get()).toEqual(count);
  expect(effects.batch).not.toHaveBeenCalled();
  expect(effects.prepare.mock.calls.some(([sql]) => /^\s*(DELETE|INSERT|UPDATE|REPLACE)\b/i.test(sql))).toBe(false);
  expect(effects.quoteId.mock.calls.map(([c]) => c.get("l11SavedQuoteId")).filter(id => id !== undefined)).toEqual([]);
  expect(effects.forget).not.toHaveBeenCalled();
  expect(effects.purge).not.toHaveBeenCalled();
  return result;
}

function quotePublicId(id: number) {
  return (db.prepare("SELECT public_id FROM leadgen_quotes WHERE id = ?").get(id) as { public_id: string }).public_id;
}
const connectorPath = (id: number) => "l11/quotes/" + quotePublicId(id) + "/connectors";
const offerPath = (id: string) => "l8/offers/" + id;
type OpenOffer = OfferDoc & { split: unknown };

it("keeps the empty connectors area absent when a snapshot quote has no saved row", async () => {
  const quote = db.prepare(`SELECT q.id FROM leadgen_quotes q WHERE NOT EXISTS (
    SELECT 1 FROM leadgen_dyn_quote_settings s WHERE s.quote_id = q.id AND s.area = 'connectors'
  ) ORDER BY q.id LIMIT 1`).get() as { id: number };
  const path = connectorPath(quote.id);
  await withoutWrites(async () => {
    const area = await (await request(path)).json();
    expect(area).toEqual({ v: 1, connectors: [], plan: [] });
    expect(await (await request(path, area)).json()).toEqual(area);
  });
});

it.each(quoteIds)("round-trips the connectors for snapshot quote %i, then changes only one connector name", async id => {
  const path = connectorPath(id);
  const area = await withoutWrites(async () => {
    const opened = await request(path);
    const area = await opened.json() as ConnectorsArea;
    for (const tag of [undefined, opened.headers.get("ETag")!]) {
      expect(await (await request(path, area, tag)).text() === JSON.stringify(area)).toBe(true);
    }
    return area;
  });

  const before = tableRows();
  const rowForQuote = (rows: typeof before) => rows.leadgen_dyn_quote_settings!.find(row => row.quote_id === id && row.area === "connectors")!;
  const row = rowForQuote(before);
  const expected = JSON.parse(String(row.json)) as ConnectorsArea;
  area.connectors[0]!.name = "Edited connector";
  expected.connectors[0]!.name = area.connectors[0]!.name;
  row.json = JSON.stringify(expected);
  expect(await (await request(path, area)).text() === JSON.stringify(area)).toBe(true);
  const after = tableRows();
  expect(rowForQuote(after).updated_at).not.toBe(row.updated_at);
  row.updated_at = rowForQuote(after).updated_at;
  expect(differentTables(before, after)).toEqual([]);
  expect(effects.batch).toHaveBeenCalledTimes(1);
  expect(effects.forget).toHaveBeenCalledWith(quotePublicId(id));
  const sites = before.leadgen_site_quotes!.filter(row => row.quote_id === id && row.enabled === 1).map(row => row.site_id);
  expect(sites.length).toBeGreaterThan(0);
  expect(effects.purge.mock.calls.map(([, site]) => site).sort()).toEqual(sites.sort());
});

it.each(offerIds)("round-trips snapshot offer %s, then changes only one product price", async id => {
  const path = offerPath(id);
  const offer = await withoutWrites(async () => {
    const offer = await (await request(path)).json() as OpenOffer;
    const { split, ...doc } = offer;
    expect(Array.isArray(split)).toBe(true);
    expect(await (await request(path, offer)).text() === JSON.stringify(doc)).toBe(true);
    // An editor can reorder named columns. The offer validator writes them in schema order.
    const reordered = Object.fromEntries(Object.entries(offer).reverse());
    await request(path, reordered);
    return offer;
  });

  const before = tableRows();
  const product = offer.products[0]!;
  product.regular_cents++;
  // INT-M19 gate fix (4838fcd8 R2-2 + c00a53be R2-6 ruling): a real edit to an offer saved before the coupon rule
  // (Walk PayPro's Black Friday sale items have no coupon ID) is refused with each item named, and writes nothing.
  const blank = offer.price_lists.flatMap((list, index) => list.kind === "sale" || list.kind === "extra"
    ? list.items.flatMap((item, at) => item.provider_ref.trim() ? [] : [`price_lists[${index}].items[${at}].provider_ref`]) : []);
  if (blank.length) {
    vi.clearAllMocks();
    const refused = await admin.request("/api/admin/leadgen/dyn/" + path, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(offer),
    }, bindings, ctx);
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { issues: { path: string }[] }).issues.map(issue => issue.path)).toEqual(blank);
    expect(differentTables(before, tableRows())).toEqual([]);
    expect(effects.batch).not.toHaveBeenCalled();
    return;
  }
  before.leadgen_dyn_products!.find(row => row.public_id === product.id)!.regular_cents = product.regular_cents;
  const { split, ...doc } = offer;
  expect(await (await request(path, offer)).text() === JSON.stringify(doc)).toBe(true);
  expect(await (await request(path)).json()).toEqual({ ...doc, split });
  const after = tableRows();
  const row = before.leadgen_dyn_product_offers!.find(row => row.public_id === id)!;
  const updated = after.leadgen_dyn_product_offers!.find(row => row.public_id === id)!;
  expect(updated.updated_at).not.toBe(row.updated_at);
  row.updated_at = updated.updated_at;
  // The existing product/list upserts advance SQLite's AUTOINCREMENT counters on a changed save.
  expect(differentTables(before, after).filter(table => table !== "sqlite_sequence")).toEqual([]);
  expect(effects.batch).toHaveBeenCalledTimes(1);
  expect(effects.purge).not.toHaveBeenCalled();
});

it("round-trips register messages and wait_s, and writes a different ordering of stored connector keys", async () => {
  const path = connectorPath(quoteIds[0]!);
  const area = await (await request(path)).json() as ConnectorsArea;
  const cell = area.plan.flatMap(row => row.cells).find(cell => cell.op === "register")!;
  cell.messages = { signup_failed: "Please try again.", taking_too_long: "Sign-up is taking longer." };
  cell.wait_s = 15;
  await request(path, area);
  await withoutWrites(async () => {
    const opened = await (await request(path)).json() as ConnectorsArea;
    expect(opened).toEqual(area);
    await request(path, opened);
  });
  cell.messages = { taking_too_long: cell.messages.taking_too_long, signup_failed: cell.messages.signup_failed };
  await request(path, area);
  expect(effects.batch).toHaveBeenCalledTimes(1);
  const read = await (await request(path)).text();
  expect(read === JSON.stringify(area)).toBe(true);
});

it("writes a new key order when it changes the offer's serialized settings", async () => {
  const id = offerIds[0]!;
  const path = offerPath(id);
  const offer = await (await request(path)).json() as OpenOffer;
  const labels = offer.label_settings!;
  const entries = Object.entries(labels.static);
  expect(entries.length).toBeGreaterThan(1);
  labels.static = Object.fromEntries(entries.reverse());
  const query = db.prepare("SELECT settings_json FROM leadgen_dyn_product_offers WHERE public_id = ?");
  const before = JSON.parse((query.get(id) as { settings_json: string }).settings_json);
  before.label_settings.static = labels.static;
  await request(path, offer);
  expect(effects.batch).toHaveBeenCalledTimes(1);
  expect(query.get(id)).toEqual({ settings_json: JSON.stringify(before) });
  await withoutWrites(async () => { await request(path, await (await request(path)).json()); });
});
});
