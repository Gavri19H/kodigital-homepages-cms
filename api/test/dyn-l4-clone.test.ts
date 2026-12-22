import { afterEach, beforeEach, expect, it } from "vitest";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { mintPublicId } from "../src/leadgen/ids";
import { step } from "../src/public/leadgen/dynamic/l4/clone";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Quote = { id: number; funnels: { variants: { id: number }[] }[] };
const api = "/api/admin/leadgen";
const entry = mintPublicId("section");
const next = mintPublicId("section");
const popup = mintPublicId("section");
const outside = next + "0";
let sqlite: SqliteDb;
let original: Quote;

function goTo(screen: string) {
  return { type: "ContinueButton", question_id: "go", props: { dyn: { button_action: { do: "go_to", screen } } } };
}

function entryContent(screen: string, popupId: string) {
  return JSON.stringify({ components: [
    goTo(screen),
    { type: "TwoButtonYesNo", question_id: "q1", question_key: "insured_q", internal_field: "insured",
      answer_type: "boolean", props: { dyn: { after_answer: { then: "popup", popup: popupId } } } },
  ] }, null, 2);
}

function placedSections(quote: Quote) {
  return sqlite.prepare(`SELECT s.* FROM leadgen_funnel_variant_sections p
    JOIN leadgen_sections s ON s.id = p.section_id WHERE p.variant_id = ? ORDER BY p.position`)
    .all(quote.funnels[0]!.variants[0]!.id) as LeadgenSectionRow[];
}

function allSections() {
  return sqlite.prepare("SELECT * FROM leadgen_sections ORDER BY id").all();
}

beforeEach(async () => {
  sqlite = createDb("0084");
  const created = await call(sqlite, "POST", api + "/quotes", {
    quote_name: "Original", activity: "quote_funnel", verticals: ["life"],
  });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  original = created.json as Quote;
  await markNewerEngine(sqlite); // CR-S2-8: button actions, after-answer pop-ups and pop-up screens are newer-engine features; the quote's one funnel is the only one
  const insert = sqlite.prepare(`INSERT INTO leadgen_sections
    (id, public_id, section_name, activity, vertical, headline_text, content_json, dyn_json, continue_timing_json, display_mode)
    VALUES (?, ?, ?, 'quote_funnel', 'life', 'Details', ?, ?, ?, ?)`);
  insert.run(1, entry, "Entry", entryContent(next, popup), null, null, null);
  insert.run(2, next, "Next", '{"components":[]}', JSON.stringify({ popup }), null, null);
  insert.run(3, popup, "Pop-up", JSON.stringify({ components: [goTo(outside)] }), null, JSON.stringify({ screen: next }), "popup");
  insert.run(4, outside, "Outside this quote", entryContent(next, popup), null, null, null);
  const placed = await call(sqlite, "PUT", api + "/variants/" + original.funnels[0]!.variants[0]!.id, {
    pages: [1, 2, 3].map(section_id => ({ slots: [{ kind: "fixed", section_id }] })),
  });
  expect(placed.status, JSON.stringify(placed.json)).toBe(200);
});
afterEach(() => sqlite.close());

async function duplicate(body: { copy_sections?: boolean }) {
  const response = await call(sqlite, "POST", api + "/quotes/" + original.id + "/duplicate", body);
  expect(response.status, JSON.stringify(response.json)).toBe(201);
  return response.json as Quote;
}

it("repoints the button and after-answer pop-up to the copied screens and keeps the originals byte-identical after editing the copy", async () => {
  const before = allSections();
  const copy = await duplicate({ copy_sections: true });
  const copied = placedSections(copy);
  expect(copied.map(s => s.section_name)).toEqual(["Entry (copy)", "Next (copy)", "Pop-up (copy)"]);
  const [a, b, p] = copied;
  expect(new Set([entry, next, popup, a!.public_id, b!.public_id, p!.public_id]).size).toBe(6);
  expect(a!.content_json).toBe(entryContent(b!.public_id, p!.public_id));
  expect(placedSections(original)[0]!.content_json).toBe(entryContent(next, popup));

  const translated = { components: [{ type: "ContinueButton", question_id: "go", props: { label: "Continuar" } }] };
  const edited = await call(sqlite, "PATCH", api + "/sections/" + a!.public_id, { content_json: translated });
  expect(edited.status, JSON.stringify(edited.json)).toBe(200);
  expect(JSON.parse(placedSections(copy)[0]!.content_json)).toEqual(translated);
  expect(allSections().slice(0, before.length)).toEqual(before);
});

it("rewrites references found only in section settings, preserves NULLs and skips a longer screen ID with the same prefix", async () => {
  const copy = await duplicate({ copy_sections: true });
  const copied = placedSections(copy);
  const [a, b, p] = copied;
  expect(a).toMatchObject({ dyn_json: null, continue_timing_json: null });
  expect(b).toMatchObject({ dyn_json: JSON.stringify({ popup: p!.public_id }), continue_timing_json: null });
  expect(p).toMatchObject({ dyn_json: null, continue_timing_json: JSON.stringify({ screen: b!.public_id }),
    content_json: JSON.stringify({ components: [goTo(outside)] }) });

  const db = env(sqlite).DB;
  const sectionIdMap = new Map(placedSections(original).map((s, i) => [s.id, copied[i]!.id]));
  const retry = await step.onQuoteCopy!(db, { fromQuoteId: original.id, toQuoteId: copy.id, sectionIdMap });
  expect(retry).toHaveLength(3);
  const results = await db.batch(retry.reverse());
  expect(results.map(result => result.meta.changes)).toEqual([0, 0, 0]);
  expect(placedSections(copy)).toEqual(copied);
});

it("returns no statements for shared screens and duplicates the quote without changing any section", async () => {
  const before = allSections();
  const copy = await duplicate({});
  expect(placedSections(copy)).toEqual(placedSections(original));
  expect(await step.onQuoteCopy!(env(sqlite).DB, {
    fromQuoteId: original.id, toQuoteId: copy.id, sectionIdMap: new Map(),
  })).toEqual([]);
  expect(allSections()).toEqual(before);
});
