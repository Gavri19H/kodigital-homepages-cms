import { afterEach, beforeEach, expect, it } from "vitest";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { hasSnapshot, loadSellSnapshot } from "./helpers/sell-snapshot";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";

// minor 1: opening a product offer and pressing Save with no edit bumped its updated_at (and rewrote its rows).
// The walk and walk-fit Stripe offers from the snapshot, through the admin offer routes the editor uses.
const api = "/api/admin/leadgen/dyn/l8/offers";
const offers = ["lgpo_01M99DVSW67CJ1G9PV05X9EWEV", "lgpo_01M9AXBBEF5MZ5FDMPPE4WBSBH"];
let sqlite: SqliteDb;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l8]);
  sqlite = createDb();
  loadSellSnapshot(sqlite);
  sqlite.prepare("UPDATE leadgen_dyn_product_offers SET updated_at = '2026-12-08 10:01:40'").run();
});
afterEach(() => { sqlite.close(); __resetDynamicRegistryForTests(); });

const state = (id: string) => ({
  offer: sqlite.prepare("SELECT updated_at, settings_json, name FROM leadgen_dyn_product_offers WHERE public_id = ?").get(id),
  products: sqlite.prepare(`SELECT p.* FROM leadgen_dyn_products p JOIN leadgen_dyn_product_offers o ON o.id = p.product_offer_id
    WHERE o.public_id = ? ORDER BY p.id`).all(id),
  lists: sqlite.prepare(`SELECT l.*, (SELECT json_group_array(json_array(i.product_id, i.price_cents, i.provider_ref))
    FROM leadgen_dyn_price_list_items i WHERE i.price_list_id = l.id) AS items
    FROM leadgen_dyn_price_lists l JOIN leadgen_dyn_product_offers o ON o.id = l.product_offer_id WHERE o.public_id = ? ORDER BY l.id`).all(id),
});

it.skipIf(!hasSnapshot).each(offers)("Save with no edit on %s writes nothing", async id => {
  const opened = await call(sqlite, "GET", `${api}/${id}`);
  expect(opened.status).toBe(200);
  const before = state(id);
  const saved = await call(sqlite, "PUT", `${api}/${id}`, opened.json);
  expect(saved.status).toBe(200);
  expect(state(id)).toEqual(before);
  // The editor reads back the same offer (GET adds its own read-only extras).
  expect(opened.json).toMatchObject(saved.json);
  expect(Object.keys(opened.json).filter(key => !(key in saved.json))).toHaveLength(1);
});

it.skipIf(!hasSnapshot)("one edit still saves and moves updated_at", async () => {
  const id = offers[0]!;
  const opened = await call(sqlite, "GET", `${api}/${id}`);
  const before = state(id);
  const saved = await call(sqlite, "PUT", `${api}/${id}`, { ...opened.json, name: "Walk Stripe (renamed)" });
  expect(saved.status).toBe(200);
  const after = state(id);
  expect(after.offer).toMatchObject({ name: "Walk Stripe (renamed)" });
  expect((after.offer as { updated_at: string }).updated_at).not.toBe((before.offer as { updated_at: string }).updated_at);
});
