import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const migrationsDir = fileURLToPath(new URL("../migrations/", import.meta.url));
const migrations = readdirSync(migrationsDir).filter((file) => /^\d{4}_.*\.sql$/.test(file)).sort();
const foundation = "0084_dynfunnel_foundation.sql";
const foundationSql = readFileSync(join(migrationsDir, foundation), "utf8");
const foundationIndex = migrations.indexOf(foundation);

it("0084 forbids DROP and RENAME and creates only the two new tables", () => {
  expect(foundationSql).not.toMatch(/\b(?:DROP|RENAME)\b/i);
  const createdTables = Array.from(
    foundationSql.matchAll(/\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)/gi),
    (match) => match[1],
  );
  expect(createdTables.sort()).toEqual(["leadgen_dyn_quote_settings", "leadgen_dyn_vault"]);
});

it("anchors every migration from 0084 onward and every reserved filename in deploy.yml", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/deploy.yml", import.meta.url), "utf8");
  const lines = workflow.split(/\r?\n/).map((line) => line.trim());
  const required = new Set([
    ...migrations.filter((file) => Number.parseInt(file, 10) >= 84),
    "0085_dynfunnel_l1_variables.sql",
    "0086_dynfunnel_l5_motion.sql",
    "0087_dynfunnel_l7_popups.sql",
    "0088_dynfunnel_l8_product_offers.sql",
    "0089_dynfunnel_l8_auction_members.sql",
    "0090_dynfunnel_l10_payments.sql",
    "0091_dynfunnel_l11_connectors.sql",
    "0092_dynfunnel_l11_delivery.sql",
    "0093_dynfunnel_l12_flow.sql",
    "0094_dynfunnel_spare_a.sql",
    "0095_dynfunnel_spare_b.sql",
  ]);
  for (const file of required) {
    expect(lines.filter((line) => line === `#   - ${file}`), file).toHaveLength(1);
  }
});

const sqlite = process.getBuiltinModule?.("node:sqlite") as typeof import("node:sqlite") | undefined;

describe.skipIf(!sqlite)("0084 dynfunnel foundation on SQLite", () => {
  let db: DatabaseSync;

  function applyMigrations(files: string[]): void {
    for (const file of files) {
      db.exec(readFileSync(join(migrationsDir, file), "utf8"));
    }
  }

  beforeEach(() => {
    db = new sqlite!.DatabaseSync(":memory:");
    expect(foundationIndex).toBeGreaterThan(0);
    applyMigrations(migrations.slice(0, foundationIndex));
  });

  afterEach(() => db.close());

  it("applies every migration in filename order and creates both composite primary keys", () => {
    applyMigrations(migrations.slice(foundationIndex));
    const key = db.prepare("SELECT name FROM pragma_table_info(?) WHERE pk > 0 ORDER BY pk");
    expect(key.all("leadgen_dyn_quote_settings").map((row) => row.name)).toEqual(["quote_id", "area"]);
    expect(key.all("leadgen_dyn_vault").map((row) => row.name)).toEqual(["owner_kind", "owner_id", "key_name"]);
  });

  it.each([
    ["leadgen_sections", "CHECK (continue_mode IN ('button','auto_advance'))"],
    ["leadgen_auctions", "CHECK (winner_logic IN ('highest_bid','average_bid','sum_bids'))"],
  ])("preserves the existing CHECK clause on %s", (table, check) => {
    const tableSql = () => db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)?.sql;
    expect(tableSql()).toContain(check);
    db.exec(foundationSql);
    expect(tableSql()).toContain(check);
  });

  it("preserves seeded sections, auctions, offers and their links with NULL in all five new columns", () => {
    const section = db.prepare(`
      INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, continue_mode)
      VALUES ('lgs_f03', 'Contact', 'quote_funnel', 'life', 'Get a quote', '{"blocks":[]}', 'auto_advance')
    `).run();
    const auction = db.prepare(`
      INSERT INTO leadgen_auctions (public_id, auction_name, auction_type, winner_logic)
      VALUES ('lga_f03', 'Offers', 'dynamic', 'sum_bids')
    `).run();
    const offer = db.prepare(`
      INSERT INTO leadgen_offers (public_id, offer_name, activity, vertical, conversion_tracking_method, offer_type)
      VALUES ('lgo_f03', 'Life cover', 'quote_funnel', 'life', 's2s_postback', 'cpc')
    `).run();
    db.prepare("INSERT INTO leadgen_section_available_offers (section_id, offer_id, selected) VALUES (?, ?, 1)")
      .run(section.lastInsertRowid, offer.lastInsertRowid);
    db.prepare("INSERT INTO leadgen_auction_banners (auction_id, field_map_json) VALUES (?, '{}')")
      .run(auction.lastInsertRowid);

    const readRows = () => ({
      sections: db.prepare("SELECT * FROM leadgen_sections ORDER BY id").all(),
      auctions: db.prepare("SELECT * FROM leadgen_auctions ORDER BY id").all(),
      offers: db.prepare("SELECT * FROM leadgen_offers ORDER BY id").all(),
      sectionOffers: db.prepare("SELECT * FROM leadgen_section_available_offers ORDER BY section_id, offer_id").all(),
      banners: db.prepare("SELECT * FROM leadgen_auction_banners ORDER BY id").all(),
    });
    const before = readRows();
    db.exec(foundationSql);
    expect(readRows()).toEqual({
      ...before,
      sections: before.sections.map((row) => ({ ...row, display_mode: null, continue_timing_json: null, dyn_json: null })),
      auctions: before.auctions.map((row) => ({ ...row, dyn_winner_logic: null, dyn_settings_json: null })),
    });
  });
});
