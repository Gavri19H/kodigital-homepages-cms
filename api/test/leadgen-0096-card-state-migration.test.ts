// #27 migration 0096: stored 'incomplete' card-offer rows are recomputed from the
// card's OWN mapping rows (same rule as rebuildDerivedIndexes), behind a guard.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

type Statement = { run(...values: unknown[]): unknown; all(...values: unknown[]): unknown[] };
type Sqlite = { exec(sql: string): void; prepare(sql: string): Statement };
type DatabaseCtor = new (path: string, options?: { enableForeignKeyConstraints?: boolean }) => Sqlite;

function databaseCtor(): DatabaseCtor | undefined {
  try {
    return (createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: DatabaseCtor }).DatabaseSync;
  } catch {
    return undefined;
  }
}

const DatabaseSync = databaseCtor();
const migration = (name: string) => readFileSync(resolve(import.meta.dirname, `../migrations/${name}`), "utf8");
const M0096 = migration("0096_leadgen_card_state_own_rows.sql");

function migrated(): Sqlite {
  const db = new DatabaseSync!(":memory:", { enableForeignKeyConstraints: false });
  db.exec(migration("0036_leadgen_core.sql"));
  return db;
}
function cardOffer(db: Sqlite, section: number, offer: number, state: string): void {
  db.prepare(`INSERT INTO leadgen_section_available_offers(section_id,offer_id,selected,mapping_state,required_fields_total,required_fields_mapped)
    VALUES(?,?,1,?,2,1)`).run(section, offer, state);
}
let mapSeq = 0;
function ownRow(db: Sqlite, section: number, offer: number, status: string): void {
  mapSeq += 1;
  db.prepare(`INSERT INTO leadgen_section_answer_maps(public_id,section_id,question_id,question_key,internal_field,answer_type,
    offer_id,payload_schema_id,payload_schema_public_id,offer_payload_field_path,provider_expected_type,mapping_status)
    VALUES(?,?,'q1','q1','f1','string',?,1,'lgp_x',?,'string',?)`).run(`lgm_${mapSeq}`, section, offer, `lead.f${mapSeq}`, status);
}
const states = (db: Sqlite) =>
  db.prepare("SELECT * FROM leadgen_section_available_offers ORDER BY section_id, offer_id").all() as Array<Record<string, unknown>>;
const stateOf = (db: Sqlite, section: number, offer: number) =>
  states(db).find((r) => r["section_id"] === section && r["offer_id"] === offer)?.["mapping_state"];

describe("migration 0096 — card offer state from the card's own rows", () => {
  it("node:sqlite is available (these tests never skip)", () => {
    expect(DatabaseSync).not.toBe(undefined);
  });

  it("allow: an 'incomplete' row whose own rows are all complete becomes 'complete' (counts and selected unchanged)", () => {
    const db = migrated();
    cardOffer(db, 1, 1, "incomplete");
    ownRow(db, 1, 1, "complete");
    ownRow(db, 1, 1, "complete");
    db.exec(M0096);
    expect(states(db)).toEqual([
      { section_id: 1, offer_id: 1, selected: 1, mapping_state: "complete", required_fields_total: 2, required_fields_mapped: 1 },
    ]);
  });

  it("refuse: an 'incomplete' row with one own row not complete stays 'incomplete'", () => {
    const db = migrated();
    cardOffer(db, 1, 1, "incomplete");
    ownRow(db, 1, 1, "complete");
    ownRow(db, 1, 1, "incomplete");
    // another partner's rows on the same card do not count as this partner's own rows
    cardOffer(db, 1, 2, "incomplete");
    ownRow(db, 1, 2, "complete");
    ownRow(db, 2, 1, "incomplete");
    db.exec(M0096);
    expect(stateOf(db, 1, 1)).toBe("incomplete");
    expect(stateOf(db, 1, 2)).toBe("complete");
  });

  it("refuse: 'invalid', 'selected' and 'complete' rows are never touched", () => {
    const db = migrated();
    cardOffer(db, 1, 1, "invalid");
    ownRow(db, 1, 1, "complete");
    cardOffer(db, 2, 1, "selected");
    ownRow(db, 2, 1, "complete");
    cardOffer(db, 3, 1, "complete");
    ownRow(db, 3, 1, "incomplete");
    const before = states(db);
    db.exec(M0096);
    expect(states(db)).toEqual(before);
  });

  it("refuse (guard): one 'incomplete' row with no own rows → nothing in the table changes", () => {
    const db = migrated();
    cardOffer(db, 1, 1, "incomplete");
    ownRow(db, 1, 1, "complete"); // would become 'complete' without the guard
    cardOffer(db, 2, 1, "incomplete"); // no own rows: unexpected data
    const before = states(db);
    db.exec(M0096);
    expect(states(db)).toEqual(before);
    expect(stateOf(db, 1, 1)).toBe("incomplete");
  });

  it("refuse (re-run): applying 0096 twice changes nothing more", () => {
    const db = migrated();
    cardOffer(db, 1, 1, "incomplete");
    ownRow(db, 1, 1, "complete");
    cardOffer(db, 2, 1, "incomplete");
    ownRow(db, 2, 1, "incomplete");
    const changes = () => (db.prepare("SELECT changes() AS n").all()[0] as { n: number }).n;
    db.exec(M0096);
    expect(changes(), "first run touches only the row that becomes complete").toBe(1);
    const once = states(db);
    expect(once.map((r) => r["mapping_state"])).toEqual(["complete", "incomplete"]);
    db.exec(M0096);
    expect(changes(), "a re-run writes no row, not even the one that stays incomplete").toBe(0);
    expect(states(db)).toEqual(once);
  });
});
