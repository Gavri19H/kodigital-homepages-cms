import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import type { ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { loadVariantPages, sectionsFromPages } from "../src/public/leadgen/resolver";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Quote = { id: number; public_id: string; funnels: { variants: { id: number }[] }[] };

let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;

beforeEach(() => {
  sqlite = createDb("0084");
  bindings = env(sqlite);
});

afterEach(() => {
  vi.restoreAllMocks();
  sqlite.close();
});

async function request<T>(method: string, path: string, body: unknown, status: number): Promise<T> {
  const response = await admin.request(`/api/admin/leadgen${path}`, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, bindings);
  const raw = await response.text();
  expect(response.status, response.status === status ? path : raw).toBe(status);
  return JSON.parse(raw) as T;
}

function insertScreen(publicId: string, name: string): number {
  const result = sqlite.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, ?, 'quote_funnel', 'life', ?, '{"components":[]}')`).run(publicId, name, name);
  return Number(result.lastInsertRowid);
}

async function quoteWithScreens(screenIds: readonly string[]): Promise<Quote> {
  const quote = await request<Quote>("POST", "/quotes", {
    quote_name: "Original", activity: "quote_funnel", verticals: ["life"],
  }, 201);
  const pages = screenIds.map((id, index) => {
    const name = `Screen ${index + 1}`;
    return { name, slots: [{ kind: "fixed", section_id: insertScreen(id, name) }] };
  });
  await request("PUT", `/variants/${quote.funnels[0]!.variants[0]!.id}`, { pages }, 200);
  return quote;
}

function duplicate(quote: Quote, options: { copy_sections?: boolean }) {
  return request<Quote>("POST", `/quotes/${quote.public_id}/duplicate`, options, 201);
}

async function pageScreens(quote: Quote) {
  const pages = await loadVariantPages(bindings.DB, quote.funnels[0]!.variants[0]!.id);
  return sectionsFromPages(pages).map(({ section }) => section.public_id);
}

function storeSettings(quote: Quote, json: string, area = "progress") {
  sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at) VALUES (?, ?, ?, ?)")
    .run(quote.id, area, json, "2026-12-07");
}

function settingsRow(quote: Quote, area = "progress") {
  return sqlite.prepare("SELECT json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
    .get(quote.id, area) as { json: string; updated_at: string } | undefined;
}

function settings(segmentScreen: string, sectionsHiddenScreen: string, counterHiddenScreen: string): ProgressSettings {
  return {
    sections: {
      segments: [{ label: "About you", screens: [segmentScreen] }],
      hide_on: [sectionsHiddenScreen], hide_unmapped: true, count_current: false,
    },
    counter: { hide_on: [counterHiddenScreen] },
  };
}

describe("progress settings on quote copies", () => {
  it("points progress at the copy's three own pages and saves edits independently", async () => {
    const screens = [mintPublicId("section"), mintPublicId("section"), mintPublicId("section")] as const;
    const quote = await quoteWithScreens(screens);
    const raw = JSON.stringify(settings(...screens), null, 2);
    const otherArea = "copy-test";
    const otherRaw = JSON.stringify({ screen: screens[0] }, null, 2);
    storeSettings(quote, raw);
    storeSettings(quote, otherRaw, otherArea);
    const original = settingsRow(quote);

    const copy = await duplicate(quote, { copy_sections: true });
    const copiedScreens = await pageScreens(copy);
    const copiedProgress = JSON.parse(settingsRow(copy)!.json) as ProgressSettings;

    expect(copiedScreens).toHaveLength(3);
    expect(new Set([...screens, ...copiedScreens]).size).toBe(6);
    expect(copiedProgress).toEqual(settings(copiedScreens[0]!, copiedScreens[1]!, copiedScreens[2]!));
    expect(await pageScreens(quote)).toEqual(screens);
    expect(settingsRow(quote)).toEqual(original);
    expect(settingsRow(copy, otherArea)?.json).toBe(otherRaw);

    copiedProgress.sections!.segments[0]!.label = "Your introduction";
    expect(await request<ProgressSettings>("PUT", `/dyn/l6/progress?quote=${copy.public_id}`, copiedProgress, 200))
      .toEqual(copiedProgress);
    expect(JSON.parse(settingsRow(copy)!.json)).toEqual(copiedProgress);
    expect(settingsRow(quote)).toEqual(original);
  });

  it.each([
    ["an existing progress row", true],
    ["the first progress row", false],
  ] as const)("remaps %s saved just before the copy batch starts", async (_scenario, initiallyPresent) => {
    const first = mintPublicId("section");
    const second = mintPublicId("section");
    const quote = await quoteWithScreens([first, second]);
    if (initiallyPresent) storeSettings(quote, JSON.stringify({ counter: { hide_on: [first] } }));

    const latestSettings = (firstId: string, secondId: string): ProgressSettings => ({
      sections: { segments: [{ label: first, screens: [firstId, secondId] }], hide_on: [secondId], hide_unmapped: true },
      counter: { hide_on: [firstId] },
    });
    const latestRaw = JSON.stringify(latestSettings(first, second), null, 2);
    const savedAt = "2026-12-08";
    const batch = bindings.DB.batch.bind(bindings.DB);
    const copyBatch = vi.spyOn(bindings.DB, "batch").mockImplementationOnce(statements => {
      sqlite.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at)
        VALUES (?, 'progress', ?, ?)
        ON CONFLICT (quote_id, area) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`)
        .run(quote.id, latestRaw, savedAt);
      return batch(statements);
    });

    const copy = await duplicate(quote, { copy_sections: true });
    copyBatch.mockRestore();
    const [copiedFirst, copiedSecond] = await pageScreens(copy);

    expect(settingsRow(quote)).toEqual({ json: latestRaw, updated_at: savedAt });
    expect(JSON.parse(settingsRow(copy)!.json)).toEqual(latestSettings(copiedFirst!, copiedSecond!));
  });

  it("copies progress JSON byte for byte without issuing a settings update when sharing screens", async () => {
    const screen = mintPublicId("section");
    const quote = await quoteWithScreens([screen]);
    const raw = JSON.stringify(settings(screen, screen, screen), null, 2) + "\n";
    storeSettings(quote, raw);
    const prepare = vi.spyOn(bindings.DB, "prepare");

    const copy = await duplicate(quote, {});

    expect(await pageScreens(copy)).toEqual([screen]);
    expect(settingsRow(copy)).toEqual({ json: raw, updated_at: "2026-12-07" });
    expect(settingsRow(quote)).toEqual(settingsRow(copy));
    expect(prepare.mock.calls.filter(([sql]) => /\bUPDATE\s+leadgen_dyn_quote_settings\b/i.test(sql))).toEqual([]);
  });

  it("copies screens without a settings update when the settings table is missing", async () => {
    const screen = mintPublicId("section");
    const quote = await quoteWithScreens([screen]);
    sqlite.prepare("DROP TABLE leadgen_dyn_quote_settings").run();
    const prepare = vi.spyOn(bindings.DB, "prepare");

    const copy = await duplicate(quote, { copy_sections: true });
    const copiedScreens = await pageScreens(copy);

    expect(copiedScreens).toHaveLength(1);
    expect(copiedScreens).not.toContain(screen);
    expect(prepare.mock.calls.filter(([sql]) => /\bUPDATE\s+leadgen_dyn_quote_settings\b/i.test(sql))).toEqual([]);
  });

  it("matches full public IDs even when a longer reference has the same prefix", async () => {
    const short = "lgs_prefix";
    const long = `${short}_long`;
    const unplaced = `${short}_unplaced`;
    const quote = await quoteWithScreens([short, long]);
    insertScreen(unplaced, "Unplaced screen");
    storeSettings(quote, JSON.stringify({ counter: { hide_on: [short, long, unplaced] } }));

    const copy = await duplicate(quote, { copy_sections: true });
    const [copiedShort, copiedLong] = await pageScreens(copy);

    expect(JSON.parse(settingsRow(copy)!.json)).toEqual({ counter: { hide_on: [copiedShort, copiedLong, unplaced] } });
  });

  it("uses at most 80 bound IDs per lookup and remaps references beyond the first 80", async () => {
    const first = mintPublicId("section");
    const last = mintPublicId("section");
    const quote = await quoteWithScreens([first, last]);
    const unplaced = Array.from({ length: 79 }, () => mintPublicId("section"));
    storeSettings(quote, JSON.stringify({ counter: { hide_on: [first, ...unplaced, last] } }));
    const prepare = vi.spyOn(bindings.DB, "prepare");

    const copy = await duplicate(quote, { copy_sections: true });
    const [copiedFirst, copiedLast] = await pageScreens(copy);

    const lookupSizes = prepare.mock.calls
      .filter(([sql]) => /\bFROM\s+leadgen_sections\s+WHERE\s+public_id\s+IN\s*\(/i.test(sql))
      .map(([sql]) => (sql.match(/\?/g) ?? []).length);
    expect(lookupSizes.every(size => size > 0 && size <= 80)).toBe(true);
    expect(lookupSizes.reduce((total, size) => total + size, 0)).toBe(81);
    expect(JSON.parse(settingsRow(copy)!.json)).toEqual({ counter: { hide_on: [copiedFirst, ...unplaced, copiedLast] } });
  });

  it("preserves a segment label that happens to equal a referenced screen's public ID", async () => {
    const screen = mintPublicId("section");
    const quote = await quoteWithScreens([screen]);
    storeSettings(quote, JSON.stringify({
      sections: { segments: [{ label: screen, screens: [screen] }], hide_on: [], hide_unmapped: false },
      counter: { hide_on: [screen] },
    }));

    const copy = await duplicate(quote, { copy_sections: true });
    const [copiedScreen] = await pageScreens(copy);

    expect(JSON.parse(settingsRow(copy)!.json)).toEqual({
      sections: { segments: [{ label: screen, screens: [copiedScreen] }], hide_on: [], hide_unmapped: false },
      counter: { hide_on: [copiedScreen] },
    });
  });

  it("keeps a formatted segment span when its token key matches a copied screen ID", async () => {
    const screen = "lgs_route";
    const quote = await quoteWithScreens([screen]);
    const caption = { label: "Keep {{v:lgs_route}}", spans: { lgs_route: { var: "answer:route", format: "words" } } };
    const sections = { segments: [{ ...caption, screens: [screen] }], hide_on: [], hide_unmapped: true };
    storeSettings(quote, JSON.stringify({ sections }));

    const copy = await duplicate(quote, { copy_sections: true });
    const [copiedScreen] = await pageScreens(copy);
    expect(JSON.parse(settingsRow(copy)!.json).sections.segments).toEqual([{ ...caption, screens: [copiedScreen] }]);
  });

  it("remaps a screen reference represented by a Unicode escape in stored JSON", async () => {
    const screen = mintPublicId("section");
    const quote = await quoteWithScreens([screen]);
    const raw = String.raw`{ "counter": { "hide_on": ["\u006c${screen.slice(1)}"] } }`;
    storeSettings(quote, raw);

    const copy = await duplicate(quote, { copy_sections: true });
    const [copiedScreen] = await pageScreens(copy);

    expect(JSON.parse(settingsRow(copy)!.json)).toEqual({ counter: { hide_on: [copiedScreen] } });
    expect(settingsRow(quote)?.json).toBe(raw);
  });
});
