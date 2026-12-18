import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { popupsCloneStep } from "../src/public/leadgen/dynamic/l7/clone";
import type { PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { loadVariantPages, sectionsFromPages } from "../src/public/leadgen/resolver";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Quote = { id: number; public_id: string; funnels: { variants: { id: number }[] }[] };
const first = "lgs_screen";
const next = "lgs_screen_extra";
const popup = "lgs_notice";
const rules: [PopupRule, PopupRule] = [
  { id: "delay", popup, where: [first, next], trigger: { kind: "time_on_screen", seconds: 4 }, once: false },
  { id: "exit", popup, where: [next], trigger: { kind: "leave" }, once: true },
];
const originalJson = JSON.stringify({ rules }, null, 2) + "\n";
let sqlite: SqliteDb;
let db: D1Database;

beforeEach(() => {
  sqlite = createDb("0084");
  db = env(sqlite).DB;
});
afterEach(() => {
  vi.restoreAllMocks();
  sqlite.close();
});

async function request<T>(method: string, path: string, body: unknown, status = 200) {
  const result = await call(sqlite, method, "/api/admin/leadgen" + path, body);
  expect(result.status, JSON.stringify(result.json)).toBe(status);
  return result.json as T;
}

async function section(publicId: string, mode: "popup" | "screen" = "screen") {
  const result = await db.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
    VALUES (?, ?, 'quote_funnel', 'life', 'Details', '{"components":[]}', ?)`)
    .bind(publicId, publicId, mode).run();
  return result.meta.last_row_id;
}

async function store(quoteId: number, json: string, area = "popups") {
  await db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
    .bind(quoteId, area, json).run();
}

async function stored(quoteId: number, area = "popups") {
  const row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
    .bind(quoteId, area).first<{ json: string }>();
  expect(row).not.toBeNull();
  return row!.json;
}

async function sourceQuote(json = originalJson) {
  const quote = await request<Quote>("POST", "/quotes", {
    quote_name: "Original", activity: "quote_funnel", verticals: ["life"],
  }, 201);
  await markNewerEngine(sqlite); // CR-S2-8: pop-up screens and pop-up rules are newer-engine features; the quote's one funnel is the only one
  const ids = [await section(first), await section(popup, "popup"), await section(next)];
  await request("PUT", `/variants/${quote.funnels[0]!.variants[0]!.id}`, {
    pages: ids.map(section_id => ({ slots: [{ kind: "fixed", section_id }] })),
  });
  await store(quote.id, json);
  return quote;
}

function duplicate(source: Quote, copySections: boolean) {
  return request<Quote>("POST", `/quotes/${source.public_id}/duplicate`, { copy_sections: copySections }, 201);
}

async function pageSections(quote: Quote) {
  const pages = await loadVariantPages(db, quote.funnels[0]!.variants[0]!.id);
  expect(pages.map(page => sectionsFromPages([page]).length)).toEqual([1, 1, 1]);
  return sectionsFromPages(pages).map(({ section }) => section);
}

it("copies both triggers onto the copy's pop-up and screens and lets the copy be edited independently", async () => {
  const source = await sourceQuote();
  const copy = await duplicate(source, true);
  const sections = await pageSections(copy);
  const [entry, notice, later] = sections.map(s => s.public_id);
  expect(new Set([first, popup, next, entry, notice, later]).size).toBe(6);
  expect(sections[1]).toMatchObject({ display_mode: "popup" });
  const copiedRules = [
    { ...rules[0], popup: notice, where: [entry, later] },
    { ...rules[1], popup: notice, where: [later] },
  ];
  expect(JSON.parse(await stored(copy.id))).toEqual({ rules: copiedRules });
  expect(await stored(source.id)).toBe(originalJson);

  const edited = { rules: [{ ...copiedRules[0], once: true }] };
  await request("PUT", `/dyn/l7/settings?quote=${copy.public_id}`, edited);
  expect(JSON.parse(await stored(copy.id))).toEqual(edited);
  expect(await stored(source.id)).toBe(originalJson);
  expect((await pageSections(source)).map(s => s.public_id)).toEqual([first, popup, next]);
});

it("shares the original sections and copies the exact stored JSON with the option off", async () => {
  const source = await sourceQuote();
  const copy = await duplicate(source, false);
  expect((await pageSections(copy)).map(s => s.public_id)).toEqual([first, popup, next]);
  expect(await stored(copy.id)).toBe(originalJson);
  expect(await stored(source.id)).toBe(originalJson);

  const prepare = vi.spyOn(db, "prepare");
  expect(await popupsCloneStep.onQuoteCopy!(db, {
    fromQuoteId: source.id, toQuoteId: copy.id, sectionIdMap: new Map(),
  })).toEqual([]);
  expect(prepare).not.toHaveBeenCalled();
});

it("copies a rule-only pop-up and preserves the unplaced screen with a shared ID prefix", async () => {
  const unplaced = popup + "_later";
  const extended = first + "_elsewhere";
  await section(unplaced, "popup");
  await section(extended);
  const offPage = { ...rules[1], popup: unplaced, where: [extended, next] };
  const raw = JSON.stringify({ rules: [rules[0], offPage] });
  const source = await sourceQuote(raw);
  await store(source.id, raw, "other");
  const copy = await duplicate(source, true);
  const [entry, notice, later] = (await pageSections(copy)).map(s => s.public_id);
  const { results } = await db.prepare(`SELECT s.public_id, EXISTS (
      SELECT 1 FROM leadgen_funnel_variant_sections p WHERE p.section_id = s.id
    ) AS placed FROM leadgen_sections s WHERE s.section_name = ? AND s.display_mode = ? AND s.status = ?`)
    .bind(unplaced + " (copy)", "popup", "active").all<{ public_id: string; placed: number }>();
  expect(results).toEqual([{ public_id: expect.any(String), placed: 0 }]);
  const copiedPopup = results[0]!.public_id;
  expect(copiedPopup).not.toBe(unplaced);
  expect(later).not.toBe(next);
  expect(JSON.parse(await stored(copy.id))).toEqual({ rules: [
    { ...rules[0], popup: notice, where: [entry, later] },
    { ...offPage, popup: copiedPopup, where: [extended, later] },
  ] });
  expect(await stored(copy.id, "other")).toBe(raw);
  expect(await stored(source.id)).toBe(raw);
});

it.each(["literal", "escaped"])("preserves matching answer criteria with %s section references", async spelling => {
  const trigger = { kind: "after_answer", question: first, value: popup };
  const anywhere = { id: "manual", popup, trigger: { kind: "manual" } };
  const json = JSON.stringify({ rules: [{ ...rules[0], trigger }, anywhere] });
  const raw = spelling === "escaped" ? json.replaceAll('"lgs_', '"\\u006cgs_') : json;
  const source = await sourceQuote(raw);
  const copy = await duplicate(source, true);
  const [entry, notice, later] = (await pageSections(copy)).map(s => s.public_id);
  expect(JSON.parse(await stored(copy.id))).toEqual({ rules: [
    { ...rules[0], popup: notice, where: [entry, later], trigger }, { ...anywhere, popup: notice },
  ] });
  expect(await stored(source.id)).toBe(raw);
});

it("looks up distinct references in groups of at most 80 and picks up a mapped screen in the last group", async () => {
  const screens = Array.from({ length: 82 }, (_, i) => "lgs_screen_" + i);
  const last = await section(screens[81]!);
  const notice = await section(popup, "popup");
  await store(1, JSON.stringify({ rules: [
    { ...rules[0], where: screens }, { ...rules[1], where: [screens[81]] },
  ] }));
  const prepare = vi.spyOn(db, "prepare");
  const updates = await popupsCloneStep.onQuoteCopy!(db, {
    fromQuoteId: 1, toQuoteId: 2, sectionIdMap: new Map([[last, 101], [notice, 102]]),
  });
  const sizes = prepare.mock.calls.filter(([sql]) => /public_id IN \(/i.test(sql))
    .map(([sql]) => (sql.match(/\?/g) ?? []).length);
  expect(sizes.reduce((sum, n) => sum + n, 0)).toBe(83);
  expect(Math.max(...sizes)).toBeLessThanOrEqual(80);
  expect(updates).toHaveLength(2);
});

it("adds no statements when the database predates pop-up settings", async () => {
  const older = createDb("0083");
  try {
    expect(await popupsCloneStep.onQuoteCopy!(env(older).DB, {
      fromQuoteId: 1, toQuoteId: 2, sectionIdMap: new Map([[1, 2]]),
    })).toEqual([]);
  } finally {
    older.close();
  }
});
