import { afterEach, beforeEach, expect, it } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const endpoint = "/api/admin/leadgen/dyn/l7/popups";
let sqlite: SqliteDb;
let db: D1Database;

beforeEach(() => {
  sqlite = createDb("0084");
  db = env(sqlite).DB;
});
afterEach(() => sqlite.close());

async function addSection(id: number, name: string, mode: "screen" | "popup" | null = "popup", status = "active") {
  const publicId = mintPublicId("section");
  await db.prepare(`INSERT INTO leadgen_sections
    (id, public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, publicId, name, "quote_funnel", "life", "Notice", '{"components":[]}', mode, status).run();
  return { section_public_id: publicId, name };
}

async function addQuote(quoteId: number, funnelId: number, variantId: number) {
  const publicId = mintPublicId("quote");
  await db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
    VALUES (?, ?, ?, ?, ?)`).bind(quoteId, publicId, "Quote", "quote_funnel", "[]").run();
  await db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (?, ?, ?, ?)")
    .bind(funnelId, mintPublicId("funnel"), quoteId, "Funnel").run();
  await db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (?, ?, ?)")
    .bind(variantId, mintPublicId("funnel_variant"), funnelId).run();
  return publicId;
}

async function addRules(quoteId: number, popupIds: string[], area = "popups") {
  const rules = popupIds.map((popup, index) => ({ id: `rule-${index}`, popup, trigger: { kind: "manual" } }));
  await db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
    .bind(quoteId, area, JSON.stringify({ rules })).run();
}

it("lists a quote's active rule targets once in first-reference order for either quote ID", async () => {
  const quote = await addQuote(17, 30, 41);
  const otherQuote = await addQuote(18, 31, 42);
  const placed = await addSection(1, "Alpha");
  const archived = await addSection(2, "Archived", "popup", "archived");
  const legacyScreen = await addSection(3, "Legacy screen", null);
  const screen = await addSection(4, "Screen", "screen");
  await addSection(5, "Placed without a rule");
  const other = await addSection(6, "Other quote's pop-up");
  const detached = await addSection(7, "Zulu");
  const place = db.prepare(`INSERT INTO leadgen_funnel_variant_sections
    (section_id, position, quote_id, variant_id) VALUES (?, ?, ?, ?)`);
  await place.bind(1, 0, 17, null).run();
  await place.bind(5, 0, null, 41).run();
  await place.bind(1, 1, null, 41).run();

  await addRules(17, [
    detached.section_public_id, archived.section_public_id, screen.section_public_id, legacyScreen.section_public_id,
    placed.section_public_id, mintPublicId("section"), detached.section_public_id,
  ]);
  await addRules(18, [other.section_public_id]);
  await addRules(17, [other.section_public_id], "variables");
  for (const id of [quote, 17]) {
    expect(await call(sqlite, "GET", endpoint + "?quote=" + id))
      .toEqual({ status: 200, json: { items: [detached, placed] } });
  }
  expect(await call(sqlite, "GET", endpoint + "?quote=" + otherQuote))
    .toEqual({ status: 200, json: { items: [other] } });
});

it("returns an empty list for a quote with no rules even when a pop-up is placed", async () => {
  const quote = await addQuote(17, 30, 41);
  await addSection(1, "Placed without a rule");
  await db.prepare("INSERT INTO leadgen_funnel_variant_sections (section_id, position, quote_id) VALUES (?, ?, ?)")
    .bind(1, 0, 17).run();

  const read = () => call(sqlite, "GET", endpoint + "?quote=" + quote);
  expect(await read()).toEqual({ status: 200, json: { items: [] } });
  await addRules(17, []);
  expect(await read()).toEqual({ status: 200, json: { items: [] } });
});

it("lists up to 200 active pop-ups by name globally, including unplaced sections", async () => {
  const items = [];
  for (let number = 1; number <= 201; number++) {
    const name = "Notice " + String(number).padStart(3, "0");
    items.push(await addSection(202 - number, name));
  }
  await addSection(202, "A screen", null);
  await addSection(203, "Archived notice", "popup", "archived");
  expect(await call(sqlite, "GET", endpoint)).toEqual({ status: 200, json: { items: items.slice(0, 200) } });
});

it("returns Funnel not found for unknown or invalid quote IDs", async () => {
  for (const id of [mintPublicId("quote"), "999", "invalid", ""]) {
    expect(await call(sqlite, "GET", endpoint + "?quote=" + id))
      // contract C28, L10-02
      .toEqual({ status: 404, json: { error: "Funnel not found" } });
  }
});
