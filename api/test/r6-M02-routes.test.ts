// M02: the funnel look store through the REAL admin router on a real SQLite (every migration) seeded with the Walk and
// Walk-fit rows of prod-snapshot-3 (quotes 16/17, funnels 41/42). Reads, both editor paths (funnel / Sections list),
// validation, only-its-key writes, no write for the stored bytes, and the copy with the funnel.
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynCloneSteps } from "../src/public/leadgen/dynamic/registry";
import { call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const SNAP = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/", import.meta.url);
const haveSnapshot = existsSync(new URL("leadgen_sections.json", SNAP));
const read = (name: string): Record<string, unknown>[] => JSON.parse(readFileSync(new URL(name, SNAP), "utf8"));
const url = "/api/admin/leadgen/dyn/r6-m02/part-looks";

function insert(db: SqliteDb, table: string, rows: Record<string, unknown>[]) {
  const columns = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(c => c.name));
  for (const row of rows) {
    const keys = Object.keys(row).filter(key => columns.has(key));
    db.prepare(`INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`)
      .run(...keys.map(key => row[key] as never));
  }
}

let db: SqliteDb;
let walkSectionIds: number[] = [];
const sectionByPublic = new Map<string, Record<string, unknown>>();
beforeEach(() => {
  if (!hasSqlite || !haveSnapshot) return;
  ensureDynamicRegistered();
  db = createDb();
  db.prepare("PRAGMA foreign_keys = OFF").run();
  const quotes = read("leadgen_quotes.json").filter(q => q.id === 16 || q.id === 17);
  const funnels = read("leadgen_funnels.json").filter(f => f.id === 41 || f.id === 42);
  const variants = read("leadgen_funnel_variants.json").filter(v => [41, 42].includes(v.funnel_id as number));
  const variantIds = variants.map(v => v.id);
  const placements = read("leadgen_funnel_variant_sections.json")
    .filter(p => variantIds.includes(p.variant_id) || p.quote_id === 16 || p.quote_id === 17);
  const used = new Set(placements.map(p => p.section_id));
  const sections = read("leadgen_sections.json");
  for (const s of sections) sectionByPublic.set(s.public_id as string, s);
  insert(db, "leadgen_quotes", quotes);
  insert(db, "leadgen_funnels", funnels);
  insert(db, "leadgen_funnel_variants", variants);
  insert(db, "leadgen_funnel_pages", read("leadgen_funnel_pages.json"));
  insert(db, "leadgen_funnel_page_slots", read("leadgen_funnel_page_slots.json"));
  insert(db, "leadgen_sections", sections);
  insert(db, "leadgen_funnel_variant_sections", placements);
  insert(db, "leadgen_dyn_quote_settings", read("leadgen_dyn_quote_settings.json"));
  walkSectionIds = [...used].map(Number).sort((a, b) => a - b);
});

function stored(quote: number): string | null {
  const row = db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'part_looks'").get(quote) as
    { json: string } | undefined;
  return row ? row.json : null;
}
function allSettings(): string {
  return JSON.stringify(db.prepare("SELECT quote_id, area, json, updated_at FROM leadgen_dyn_quote_settings ORDER BY quote_id, area").all());
}

describe.skipIf(!hasSqlite || !haveSnapshot)("M02 funnel look routes on Walk / Walk-fit", () => {
  it("reads nothing stored by default, from the funnel and from the Sections list", async () => {
    const funnel = await call(db, "GET", `${url}?quote=16`);
    expect(funnel.status).toBe(200);
    expect(funnel.json.funnels).toEqual([{ quote_id: 16, quote_public_id: "lgq_01M99DB8M0K7Y53H7NS2S9TE17",
      name: "Walk challenge (CMS build)", looks: {} }]);
    // Walk 13 (section 71) is used by Walk only; the Sections-list path names that funnel.
    const sectionList = await call(db, "GET", `${url}?section=71`);
    expect((sectionList.json.funnels as { quote_id: number }[]).map(f => f.quote_id)).toEqual([16]);
    // Every Walk / Walk-fit screen lists at least one funnel (C-9: never empty while a funnel uses it).
    for (const id of walkSectionIds) {
      const reply = await call(db, "GET", `${url}?section=${id}`);
      expect((reply.json.funnels as unknown[]).length, `section ${id}`).toBeGreaterThan(0);
    }
    // A pop-up section is used through the funnel's pop-up settings.
    const popups = read("leadgen_dyn_quote_settings.json").find(row => row.quote_id === 16 && row.area === "popups")!;
    const popupId = [...sectionByPublic.keys()].find(id => (popups.json as string).includes(JSON.stringify(id)));
    if (popupId) {
      const reply = await call(db, "GET", `${url}?section=${popupId}`);
      expect((reply.json.funnels as { quote_id: number }[]).map(f => f.quote_id)).toContain(16);
    }
    expect((await call(db, "GET", `${url}?section=999999`)).status).toBe(404);
    expect(stored(16)).toBeNull();
  });

  it("stores one kind's look on the chosen funnel only, and writes nothing for the stored bytes again", async () => {
    const before = allSettings();
    const look = { "design_overrides.featureColor": "success" };
    const put = await call(db, "PUT", `${url}?quote=16`, { entry: "part-text", look });
    expect(put.status).toBe(200);
    expect(JSON.parse(stored(16)!)).toEqual({ "part-text": look });
    expect(stored(17)).toBeNull();
    // Only the new row: every other stored setting is byte-identical.
    const after = JSON.parse(allSettings()) as { quote_id: number; area: string }[];
    expect(JSON.stringify(after.filter(row => row.area !== "part_looks"))).toBe(before);
    const read16 = await call(db, "GET", `${url}?quote=16`);
    expect((read16.json.funnels as { looks: unknown }[])[0]!.looks).toEqual({ "part-text": look });

    const second = { "props.show": "stars", "props.colour": "accent" };
    await call(db, "PUT", `${url}?quote=16`, { entry: "part-rating", look: second });
    const bytes = stored(16);
    expect(JSON.parse(bytes!)).toEqual({ "part-text": look, "part-rating": second });
    const stamp = db.prepare("SELECT updated_at FROM leadgen_dyn_quote_settings WHERE quote_id = 16 AND area = 'part_looks'").get();
    db.prepare("UPDATE leadgen_dyn_quote_settings SET updated_at = 'kept' WHERE quote_id = 16 AND area = 'part_looks'").run();
    await call(db, "PUT", `${url}?quote=16`, { entry: "part-rating", look: second });
    expect(stored(16)).toBe(bytes);
    expect(db.prepare("SELECT updated_at FROM leadgen_dyn_quote_settings WHERE quote_id = 16 AND area = 'part_looks'").get())
      .toEqual({ updated_at: "kept" });
    expect(stamp).toBeTruthy();
  });

  it("rejects bad values, kinds and paths without writing", async () => {
    const before = allSettings();
    const bad = [
      { entry: "part-button", look: { "props.dyn.button_look.look": "filled" } },
      { entry: "part-text", look: {} },
      { entry: "part-text", look: { "props.text": "Hello" } },
      { entry: "part-text", look: { "design_overrides.featureColor": "not a colour" } },
      { entry: "part-rating", look: { "props.show": "fireworks" } },
      { entry: "part-rating", look: { "props.size": 7 } },
      { entry: "part-text", look: { "layout.width": "full" } },
    ];
    for (const body of bad) {
      const reply = await call(db, "PUT", `${url}?quote=16`, body);
      expect(reply.status, JSON.stringify(body)).toBe(400);
      expect((reply.json.issues as unknown[]).length, JSON.stringify(body)).toBeGreaterThan(0);
    }
    expect((await call(db, "PUT", `${url}?quote=999`, { entry: "part-text", look: { "design_overrides.featureColor": "success" } })).status)
      .toBe(404);
    expect(allSettings()).toBe(before);
  });

  it("copies the funnel looks with the funnel", async () => {
    await call(db, "PUT", `${url}?quote=16`, { entry: "part-text", look: { "design_overrides.featureColor": "success" } });
    const step = dynCloneSteps().find(def => def.name === "r6-m02-part-looks")!;
    const statements = await step.onQuoteCopy!(env(db).DB, { fromQuoteId: 16, toQuoteId: 17, sectionIdMap: new Map() });
    for (const statement of statements) await statement.run();
    expect(stored(17)).toBe(stored(16));
  });
});
