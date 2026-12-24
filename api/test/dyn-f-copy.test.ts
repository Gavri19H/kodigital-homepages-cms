import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import {
  __resetDynamicRegistryForTests, registerDynCloneStep, registerDynComponent, registerDynContinueTimingValidator,
  registerDynOptionGroup, registerDynQuoteArea, registerDynSectionField,
} from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { loadSharedPages, loadVariantPages, resolveActivatedFunnel, sectionsFromPages } from "../src/public/leadgen/resolver";
import { alreadyLive } from "./helpers/already-live";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

// Supply lane assets with identifiable bytes to verify script selection, order
// and inline escaping even before any production lane ships a client pack.
vi.mock("/src/public/leadgen/dynamic/client/dyn-engine.generated", () => ({ LG_DYN_ENGINE_JS: "/* test engine */" }));
vi.mock("/src/public/leadgen/dynamic/packs.generated", () => ({ LG_DYN_PACKS: {
  copy_test: { js: 'window.testPack = "</script>";' },
  unrelated: { js: "/* unrelated pack */" },
} }));

type Entity = { id: number; public_id: string };
type Funnel = Entity & { variants: Entity[] };
type Quote = Entity & { funnels: Funnel[] };
const content = { components: [
  { type: "TwoButtonYesNo", question_id: "q1", question_key: "insured_q", internal_field: "insured", answer_type: "boolean" },
] };
const authored = { display_mode: "popup", continue_timing: { seconds: 0 }, dyn: { copy_test: 3 } };
const conditions = { groups: [{ field: "state", op: "eq", value: "CA" }] };

describe("dynamic section storage and copy actions", () => {
  let sqlite: SqliteDb;
  let bindings: ReturnType<typeof env>;

  beforeEach(() => {
    sqlite = createDb("0084");
    bindings = env(sqlite);
    __resetDynamicRegistryForTests();
    registerDynSectionField({
      lane: "f", key: "copy_test", packs: ["copy_test"],
      validate: value => typeof value === "number" ? [] : [{ path: "", code: "number", message: "Choose a number." }],
      project: value => ({ number: value }),
    });
    sqlite.prepare("CREATE TABLE clone_calls (kind TEXT, src INTEGER, dst INTEGER, section_map TEXT)").run();
    const record = (db: D1Database, kind: string, src: number, dst: number, map?: Map<number, number>) =>
      [db.prepare("INSERT INTO clone_calls VALUES (?, ?, ?, ?)").bind(kind, src, dst, map ? JSON.stringify([...map]) : null)];
    registerDynCloneStep({
      lane: "f", name: "record the copy",
      onQuoteCopy: async (db, ids) => record(db, "quote", ids.fromQuoteId, ids.toQuoteId, ids.sectionIdMap),
      onSectionDuplicate: async (db, ids) => record(db, "section", ids.fromSectionId, ids.toSectionId),
      onVariantFork: async (db, ids) => record(db, "variant", ids.fromVariantId, ids.toVariantId),
    });
  });
  afterEach(() => {
    __resetDynamicRegistryForTests();
    sqlite.close();
  });

  function request(method: string, path: string, body?: unknown) {
    return admin.request("/api/admin/leadgen" + path, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }, bindings);
  }
  async function json<T = Record<string, unknown>>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
    const res = await request(method, path, body);
    const text = await res.text();
    expect(res.status, res.status === status ? path : text).toBe(status);
    return JSON.parse(text) as T;
  }
  function section(name: string, fields: Record<string, unknown> = {}) {
    return json<Entity>("POST", "/sections", {
      section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name,
      content_json: content, ...fields,
    }, 201);
  }
  function row(id: number) {
    return sqlite.prepare("SELECT * FROM leadgen_sections WHERE id = ?").get(id);
  }
  function settings(quoteId: number) {
    return sqlite.prepare("SELECT area, json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id = ? ORDER BY area").all(quoteId);
  }
  function hooks(kind: string) {
    return sqlite.prepare("SELECT src, dst, section_map FROM clone_calls WHERE kind = ? ORDER BY rowid").all(kind);
  }
  async function quoteWithPages() {
    const quote = await json<Quote>("POST", "/quotes", { quote_name: "Original", activity: "quote_funnel", verticals: ["life"] }, 201);
    await markNewerEngine(sqlite, quote.funnels[0]!.public_id); // CR-S2-8: pop-up screens with timing and lane settings (dyn) are newer-engine features
    const variant = quote.funnels[0]!.variants[0]!;
    const a = await section("First", authored);
    const b = await section("Second");
    const shared = await section("Entry");
    await json("POST", `/quotes/${quote.id}/shared-page`, { name: "Entry", sections: [{ section_id: shared.id }] }, 201);
    await json("PUT", `/variants/${variant.id}`, { pages: [
      { name: "Choice", slots: [{ kind: "ab", allocations: [{ section_id: a.id, bp: 3000 }, { section_id: b.id, bp: 7000 }] }] },
      { name: "Location", slots: [{ kind: "ruled", cases: [{ section_id: b.id, conditions }], default_section_id: a.id }] },
    ] });
    const other = await json<Funnel>("POST", `/quotes/${quote.id}/funnels`, { funnel_name: "Other funnel" }, 201);
    await markNewerEngine(sqlite, other.public_id); // CR-S2-8: the second funnel places the same pop-up screen
    await json("PUT", `/variants/${other.variants[0]!.id}`, { pages: [{ slots: [{ kind: "fixed", section_id: a.id }] }] });
    const put = sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at) VALUES (?, ?, ?, ?)");
    put.run(quote.id, "variables", '{"items":[1]}', "2026-12-01");
    put.run(quote.id, "flow", '{"enabled":false}', "2026-12-02");
    return { quote, variant, a, b, shared };
  }

  it("creates, reads, lists, updates and clears the three settings", async () => {
    const src = await section("Screen", authored);
    expect(src).toMatchObject(authored);
    const path = `/sections/${src.id}`;
    expect(await json("GET", path)).toMatchObject(authored);
    expect((await json("GET", "/sections")).items).toEqual([expect.objectContaining(authored)]);
    expect(await json("PATCH", path, { dyn: { copy_test: 0 } })).toMatchObject({ ...authored, dyn: { copy_test: 0 } });
    const cleared = await json("PATCH", path, { display_mode: "screen", continue_timing: null, dyn: {} });
    expect(row(src.id)).toMatchObject({ display_mode: null, continue_timing_json: null, dyn_json: null, continue_mode: "button" });
    const list = await json<{ items: unknown[] }>("GET", "/sections");
    for (const result of [cleared, await json("GET", path), list.items[0]]) {
      for (const key of ["display_mode", "continue_timing", "dyn", "continue_timing_json", "dyn_json"]) {
        expect(result).not.toHaveProperty(key);
      }
    }
  });

  it("returns field errors for unknown settings, invalid values and invalid storage shapes", async () => {
    const src = await section("Screen", authored);
    const before = row(src.id);
    const errors = await json("PATCH", `/sections/${src.id}`, {
      display_mode: "inline", continue_timing: [], dyn: { invented: true, copy_test: "three" },
    }, 400);
    expect(errors.fields).toMatchObject({
      display_mode: expect.stringContaining("popup"), continue_timing: expect.stringContaining("object"),
      "dyn.invented": expect.stringContaining("Unknown dynamic section setting"), "dyn.copy_test": "Choose a number.",
    });
    expect((await json("PATCH", `/sections/${src.id}`, { dyn: [] }, 400)).fields).toHaveProperty("dyn");
    expect(row(src.id)).toEqual(before);
  });

  it("returns every registered timing issue on create and patch before storing any changes", async () => {
    const src = await section("Existing", authored);
    const before = row(src.id);
    const first = vi.fn(() => [{ path: "seconds", code: "range", message: "Choose zero or more seconds." }]);
    const second = vi.fn(() => [
      { path: "", code: "mode", message: "Choose when to continue." },
      { path: "seconds", code: "whole", message: "Use a whole number of seconds." },
    ]);
    registerDynContinueTimingValidator({ lane: "l4", validate: first });
    registerDynContinueTimingValidator({ lane: "l7", validate: second });
    const invalid = { seconds: -0.5 };
    const path = `/sections/${src.id}`;
    const create = await json("POST", "/sections", {
      section_name: "New", activity: "quote_funnel", vertical: "life", headline_text: "New",
      content_json: content, continue_timing: invalid,
    }, 400);
    const patch = await json("PATCH", path, { section_name: "Changed", continue_timing: invalid }, 400);
    for (const result of [create, patch]) {
      expect(result.fields).toEqual({
        continue_timing: "Choose when to continue.",
        "continue_timing.seconds": "Choose zero or more seconds. Use a whole number of seconds.",
      });
    }
    expect(sqlite.prepare("SELECT id FROM leadgen_sections").all()).toEqual([{ id: src.id }]);
    expect(row(src.id)).toEqual(before);

    expect((await json("PATCH", path, { headline_text: "Updated" })).continue_timing).toEqual(authored.continue_timing);
    expect(await json("PATCH", path, { continue_timing: null })).not.toHaveProperty("continue_timing");
    for (const validator of [first, second]) {
      expect(validator.mock.calls).toEqual([[invalid], [invalid]]);
      validator.mockReturnValue([]);
    }
    expect(await section("Valid", { continue_timing: { seconds: 0 } })).toMatchObject({ continue_timing: { seconds: 0 } });
    expect(await json("PATCH", path, { continue_timing: { seconds: 2 } })).toMatchObject({ continue_timing: { seconds: 2 } });
    for (const validator of [first, second]) {
      expect(validator.mock.calls.slice(2)).toEqual([[{ seconds: 0 }], [{ seconds: 2 }]]);
    }
  });

  it("duplicates a section with fresh identity, verbatim stored settings and lane data", async () => {
    const src = await section("Original", authored);
    sqlite.prepare("UPDATE leadgen_sections SET dyn_json = ? WHERE id = ?").run('{ "copy_test" : 3 }', src.id);
    const copy = await json<Entity>("POST", `/sections/${src.public_id}/duplicate`, {}, 201);
    expect(copy).toMatchObject({ section_name: "Original (copy)", ...authored });
    expect(copy.public_id).not.toBe(src.public_id);
    expect(row(copy.id)).toMatchObject({ display_mode: "popup", continue_timing_json: '{"seconds":0}', dyn_json: '{ "copy_test" : 3 }' });
    expect(hooks("section")).toEqual([{ src: src.id, dst: copy.id, section_map: null }]);
  });

  it("shares screens by default and copies every quote setting before invoking the quote step", async () => {
    const { quote, a, b, shared } = await quoteWithPages();
    const copy = await json<Quote>("POST", `/quotes/${quote.public_id}/duplicate`, {}, 201);
    // R6B-27: the copy keeps the first page every funnel shares, with the same screen on it (6 = the 5 + that one).
    expect(copy).toMatchObject({ quote_name: "Original (copy)", copied: { sections: 6 } });
    expect(sectionsFromPages(await loadSharedPages(bindings.DB, copy.id)).map(s => s.section.id)).toEqual([shared.id]);
    const pages = await loadVariantPages(bindings.DB, copy.funnels[0]!.variants[0]!.id);
    expect(sectionsFromPages(pages).map(s => s.section.id)).toEqual([a.id, b.id, b.id, a.id]);
    expect(settings(copy.id)).toEqual(settings(quote.id));
    expect(hooks("section")).toEqual([]);
    expect(hooks("quote")).toEqual([{ src: quote.id, dst: copy.id, section_map: "[]" }]);
    expect((await json("POST", `/quotes/${quote.id}/duplicate`, { copy_sections: "yes" }, 400)).fields).toHaveProperty("copy_sections");
  });

  // R6B-27: "A copied quote opens without a block".
  it("copies the shared first page with its splits and rules on a plain copy, and the copy is not blocked for it", async () => {
    const { quote, a, shared } = await quoteWithPages();
    await json("PUT", `/quotes/${quote.id}/shared-page`, { slots: [
      { kind: "ab", allocations: [{ section_id: shared.id, bp: 2500 }, { section_id: a.id, bp: 7500 }] },
      { kind: "ruled", cases: [{ section_id: a.id, conditions }], default_section_id: shared.id },
    ] });
    const original = await loadSharedPages(bindings.DB, quote.id);
    const siteId = "copy-site";
    addSite(sqlite, siteId, "Copy site", "finance");
    const copy = await json<Quote>("POST", `/quotes/${quote.public_id}/duplicate`, {}, 201);
    alreadyLive(sqlite, siteId, copy.public_id);
    const activation = await json("PUT", `/quotes/${copy.public_id}/activation/${siteId}`, { enabled: true, slug: "copied" });
    expect(activation).toMatchObject({ enabled: true, activation_preflight: { ok: true, blocks: [] } });
    const [page] = await loadSharedPages(bindings.DB, copy.id);
    expect(page!.public_id).not.toBe(original[0]!.public_id);
    expect(page!.slots.map(({ ab_allocations, rules }) => ({ ab_allocations, rules })))
      .toEqual(original[0]!.slots.map(({ ab_allocations, rules }) => ({ ab_allocations, rules })));
    expect(page!.slots.map(slot => slot.candidates.map(c => c.section.id)))
      .toEqual(original[0]!.slots.map(slot => slot.candidates.map(c => c.section.id)));
    // An edit of the copy's page and a copy of the copy leave the first quote's page as it was.
    const again = await json<Quote>("POST", `/quotes/${copy.public_id}/duplicate`, {}, 201);
    await json("PUT", `/quotes/${copy.id}/shared-page`, { slots: [{ kind: "fixed", section_id: shared.id }] });
    expect(sectionsFromPages(await loadSharedPages(bindings.DB, copy.id)).map(s => s.section.id)).toEqual([shared.id]);
    expect(await loadSharedPages(bindings.DB, quote.id)).toEqual(original);
    expect((await loadSharedPages(bindings.DB, again.id))[0]!.slots).toHaveLength(2);
  });

  it("gives a plain copy of a quote without a shared first page none either", async () => {
    const quote = await json<Quote>("POST", "/quotes", { quote_name: "Bare", activity: "quote_funnel", verticals: ["life"] }, 201);
    const copy = await json<Quote>("POST", `/quotes/${quote.id}/duplicate`, {}, 201);
    expect(copy).toMatchObject({ copied: { sections: 0 } });
    expect(await loadSharedPages(bindings.DB, copy.id)).toEqual([]);
  });

  it("adds a rule-only pop-up to the clone step's map only when copying screens", async () => {
    const { quote, a, b, shared } = await quoteWithPages();
    const popup = await section("Rule-only", { display_mode: "popup" });
    const unused = await section("Unused", { display_mode: "popup" });
    const rules = [popup, a, popup].map(s => ({ popup: s.public_id }));
    const sections = vi.fn((projected: unknown) => (projected as typeof rules).map(rule => rule.popup));
    registerDynQuoteArea({
      lane: "f", area: "copy_popup_rules", packs: [], validate: () => [],
      project: value => (value as { rules: typeof rules }).rules, sections,
    });
    sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
      .run(quote.id, "copy_popup_rules", JSON.stringify({ rules, draft: unused.public_id }));

    const duplicate = `/quotes/${quote.id}/duplicate`;
    const sharing = await json<Quote>("POST", duplicate, { copy_sections: false }, 201);
    expect(sections).not.toHaveBeenCalled();
    expect(hooks("section")).toEqual([]);
    expect(hooks("quote")).toEqual([{ src: quote.id, dst: sharing.id, section_map: "[]" }]);
    expect(settings(sharing.id)).toEqual(settings(quote.id));

    const own = await json<Quote>("POST", duplicate, { copy_sections: true }, 201);
    expect(sections).toHaveBeenCalledWith(rules);
    const hook = sqlite.prepare("SELECT section_map FROM clone_calls WHERE kind = ? AND src = ? AND dst = ?")
      .get("quote", quote.id, own.id) as { section_map: string };
    const map = new Map<number, number>(JSON.parse(hook.section_map));
    expect(new Set(map.keys())).toEqual(new Set([a.id, b.id, shared.id, popup.id]));
    const popupCopy = map.get(popup.id)!;
    expect(popupCopy).not.toBe(popup.id);
    expect(row(popupCopy)).toMatchObject({ section_name: "Rule-only (copy)", display_mode: "popup" });
    expect(hooks("section")).toHaveLength(map.size);
    expect(hooks("section")).toContainEqual({ src: popup.id, dst: popupCopy, section_map: null });
    expect(sqlite.prepare("SELECT id FROM leadgen_funnel_variant_sections WHERE section_id IN (?, ?)")
      .all(popup.id, popupCopy)).toEqual([]);
  });

  it("copies each used screen once across funnels and remaps slot candidates, rule targets and A/B weights", async () => {
    const { quote, variant, a, b, shared } = await quoteWithPages();
    const originals = [a, b, shared].map(s => row(s.id));
    const originalPages = await loadVariantPages(bindings.DB, variant.id);
    const originalShared = await loadSharedPages(bindings.DB, quote.id);
    const copy = await json<Quote>("POST", `/quotes/${quote.id}/duplicate`, { copy_sections: true }, 201);
    expect(copy).toMatchObject({ quote_name: "Original (copy, own screens)", copied: { sections: 6 } });
    const pages = await loadVariantPages(bindings.DB, copy.funnels[0]!.variants[0]!.id);
    const [ab, ruled] = pages.map(p => p.slots[0]!);
    const [first, second] = ab!.candidates.map(c => c.section.id) as [number, number];
    const [entryPage] = await loadSharedPages(bindings.DB, copy.id);
    expect(entryPage).toMatchObject({ name: "Entry", position: 0, slots: [
      { position: 0, candidates: [{ section: { section_name: "Entry (copy)" } }] },
    ] });
    expect(entryPage!.public_id).not.toBe(originalShared[0]!.public_id);
    const entry = entryPage!.slots[0]!.candidates[0]!.section;
    expect(new Set([first, second, entry.id, a.id, b.id, shared.id]).size).toBe(6);
    expect(pages.map(p => p.name)).toEqual(["Choice", "Location"]);
    expect(ab!.ab_allocations).toEqual([{ section_id: first, bp: 3000 }, { section_id: second, bp: 7000 }]);
    expect(ruled!.rules).toEqual({ cases: [{ section_id: second, conditions }], default_section_id: first });
    expect(sectionsFromPages(pages).map(s => s.section.id)).toEqual([first, second, second, first]);
    const otherPages = await loadVariantPages(bindings.DB, copy.funnels[1]!.variants[0]!.id);
    expect(sectionsFromPages(otherPages).map(s => s.section.id)).toEqual([first]);
    expect(row(first)).toMatchObject({ section_name: "First (copy)", display_mode: "popup", continue_timing_json: '{"seconds":0}', dyn_json: '{"copy_test":3}' });
    expect(hooks("section")).toEqual([
      { src: a.id, dst: first, section_map: null }, { src: b.id, dst: second, section_map: null },
      { src: shared.id, dst: entry.id, section_map: null },
    ]);
    expect(hooks("quote")).toEqual([{ src: quote.id, dst: copy.id, section_map: JSON.stringify([
      [a.id, first], [b.id, second], [shared.id, entry.id],
    ]) }]);
    expect(settings(copy.id)).toEqual(settings(quote.id));

    await json("PATCH", `/sections/${first}`, { headline_text: "Translated", display_mode: "screen", dyn: {} });
    await json("PATCH", `/sections/${entry.public_id}`, { headline_text: "Translated entry" });
    expect(row(first)).toMatchObject({ headline_text: "Translated", display_mode: null, dyn_json: null });
    expect(row(entry.id)).toMatchObject({ headline_text: "Translated entry" });
    expect([a, b, shared].map(s => row(s.id))).toEqual(originals);
    expect(await loadSharedPages(bindings.DB, quote.id)).toEqual(originalShared);
    expect(await loadVariantPages(bindings.DB, variant.id)).toEqual(originalPages);
  });

  it("clones shared-page slots with their ordered candidates, A/B weights and rule targets", async () => {
    const { quote, a, shared } = await quoteWithPages();
    await json("PUT", `/quotes/${quote.id}/shared-page`, { slots: [
      { kind: "ab", allocations: [{ section_id: shared.id, bp: 2500 }, { section_id: a.id, bp: 7500 }] },
      { kind: "ruled", cases: [{ section_id: a.id, conditions }], default_section_id: shared.id },
    ] });
    const original = await loadSharedPages(bindings.DB, quote.id);
    const copy = await json<Quote>("POST", `/quotes/${quote.id}/duplicate`, { copy_sections: true }, 201);
    const [page] = await loadSharedPages(bindings.DB, copy.id);
    const [ab, ruled] = page!.slots;
    const entryId = ab!.candidates[0]!.section.id;
    const variantPages = await loadVariantPages(bindings.DB, copy.funnels[0]!.variants[0]!.id);
    const variantSectionId = variantPages[0]!.slots[0]!.candidates[0]!.section.id;
    expect(row(entryId)).toMatchObject({ section_name: "Entry (copy)" });
    expect(new Set([entryId, variantSectionId, shared.id, a.id]).size).toBe(4);
    expect(sectionsFromPages([page!]).map(({ section }) => section.id)).toEqual([entryId, variantSectionId, variantSectionId, entryId]);
    expect(ab).toMatchObject({ position: 0, ab_allocations: [{ section_id: entryId, bp: 2500 }, { section_id: variantSectionId, bp: 7500 }] });
    expect(ruled).toMatchObject({ position: 1, rules: { cases: [{ section_id: variantSectionId, conditions }], default_section_id: entryId } });
    const originalSlotIds = original[0]!.slots.map(slot => slot.id);
    for (const slot of page!.slots) expect(originalSlotIds).not.toContain(slot.id);
    expect(await loadSharedPages(bindings.DB, quote.id)).toEqual(original);
  });

  it("activates the copy at its own slug and resolves its own first screen", async () => {
    const { quote, shared } = await quoteWithPages();
    const siteId = "copy-site";
    addSite(sqlite, siteId, "Copy site", "finance");
    alreadyLive(sqlite, siteId, quote.public_id);
    await json("PUT", `/quotes/${quote.public_id}/activation/${siteId}`, { enabled: true, slug: "original" });
    const copy = await json<Quote>("POST", `/quotes/${quote.public_id}/duplicate`, { copy_sections: true }, 201);
    alreadyLive(sqlite, siteId, copy.public_id);
    const activation = await json("PUT", `/quotes/${copy.public_id}/activation/${siteId}`, { enabled: true, slug: "own-screens" });
    expect(activation).toMatchObject({ enabled: true, slug: "own-screens", activation_preflight: { ok: true, blocks: [] } });

    const resolve = (quote_slug: string) => resolveActivatedFunnel(bindings, { site_id: siteId, quote_slug });
    const original = await resolve("original");
    const published = await resolve("own-screens");
    expect(original?.quote.id).toBe(quote.id);
    expect(original?.sections[0]?.section.public_id).toBe(shared.public_id);
    expect(published?.quote.id).toBe(copy.id);
    expect(published?.sections[0]?.section).toMatchObject({ section_name: "Entry (copy)", headline_text: "Entry" });
    expect(published!.sections[0]!.section.public_id).not.toBe(shared.public_id);
  });

  it("remaps a stored rule target even when the slot has no candidate row for that target", async () => {
    const { quote, variant } = await quoteWithPages();
    const target = await section("Rule fallback");
    const source = (await loadVariantPages(bindings.DB, variant.id))[1]!.slots[0]!;
    sqlite.prepare("UPDATE leadgen_funnel_page_slots SET rules_json = ? WHERE id = ?")
      .run(JSON.stringify({ ...source.rules, default_section_id: target.id }), source.id);
    const copy = await json<Quote>("POST", `/quotes/${quote.id}/duplicate`, { copy_sections: true }, 201);
    const slot = (await loadVariantPages(bindings.DB, copy.funnels[0]!.variants[0]!.id))[1]!.slots[0]!;
    const defaultId = slot.rules!.default_section_id;
    expect(defaultId).not.toBe(target.id);
    expect(row(defaultId)).toMatchObject({ section_name: "Rule fallback (copy)" });
    expect(slot.candidates.map(c => c.section.id)).not.toContain(defaultId);
  });

  it("forks a variant with shared sections and the actual ids in its lane statement", async () => {
    const { variant } = await quoteWithPages();
    sqlite.prepare("UPDATE leadgen_funnel_variants SET status = 'archived' WHERE id = ?").run(variant.id);
    const copy = await json<Entity>("POST", `/variants/${variant.id}/fork`, {}, 201);
    const ids = async (id: number) => sectionsFromPages(await loadVariantPages(bindings.DB, id)).map(s => s.section.id);
    expect(await ids(copy.id)).toEqual(await ids(variant.id));
    expect(hooks("variant")).toEqual([{ src: variant.id, dst: copy.id, section_map: null }]);
    expect(hooks("section")).toEqual([]);
  });

  it("rolls back the quote, its screens, settings and earlier hooks when a lane statement fails", async () => {
    const { quote } = await quoteWithPages();
    registerDynCloneStep({ lane: "f", name: "collide with the already copied area",
      onQuoteCopy: async (db, { toQuoteId }) => [db.prepare(
        "INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)",
      ).bind(toQuoteId, "variables", "{}")],
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await request("POST", `/quotes/${quote.id}/duplicate`, { copy_sections: true });
      expect(response.status).toBe(500);
      expect(String(errors.mock.calls[0]?.[0])).toContain("UNIQUE constraint failed: leadgen_dyn_quote_settings");
    } finally {
      errors.mockRestore();
    }
    expect(sqlite.prepare("SELECT id FROM leadgen_quotes").all()).toEqual([{ id: quote.id }]);
    expect(sqlite.prepare("SELECT id FROM leadgen_sections").all()).toHaveLength(3);
    expect(sqlite.prepare("SELECT quote_id FROM leadgen_funnel_pages WHERE quote_id IS NOT NULL").all()).toEqual([{ quote_id: quote.id }]);
    expect(sqlite.prepare("SELECT quote_id FROM leadgen_funnel_variant_sections WHERE quote_id IS NOT NULL").all()).toEqual([{ quote_id: quote.id }]);
    expect(sqlite.prepare("SELECT quote_id FROM leadgen_dyn_quote_settings").all()).toEqual([{ quote_id: quote.id }, { quote_id: quote.id }]);
    expect(sqlite.prepare("SELECT * FROM clone_calls").all()).toEqual([]);
  });

  it("rebuilds the batch if another writer takes the next section id before the copy commits", async () => {
    const src = await section("Original", authored);
    let interveningId: number | undefined;
    registerDynCloneStep({ lane: "f", name: "concurrent section creation", onSectionDuplicate: async () => {
      if (interveningId === undefined) {
        interveningId = Number(sqlite.prepare(`INSERT INTO leadgen_sections
          (public_id, section_name, activity, vertical, headline_text, content_json)
          SELECT ?, section_name, activity, vertical, headline_text, content_json FROM leadgen_sections WHERE id = ?`)
          .run(mintPublicId("section"), src.id).lastInsertRowid);
      }
      return [];
    } });
    const copy = await json<Entity>("POST", `/sections/${src.id}/duplicate`, {}, 201);
    expect(copy.id).toBeGreaterThan(interveningId!);
    expect(hooks("section")).toEqual([{ src: src.id, dst: copy.id, section_map: null }]);
  });

  it("inlines the classic bundle for a plain preview and the dynamic engine followed by only its packs for dynamic previews", async () => {
    registerDynOptionGroup({ lane: "f", key: "appearance", forTypes: "*", validate: () => [], project: value => value, packs: ["copy_test"] });
    registerDynComponent({ lane: "f", type: "CopyPreview", packs: ["copy_test"],
      catalog: { category: "content", scope: "section", produces: "none", tokenSlots: [] },
      validate: () => [], project: () => ({}), renderServer: () => "",
    });
    const render = async (body: Record<string, unknown>) => (await json<{ preview: { events_html: string } }>(
      "POST", "/sections/preview", { runtime: true, content_json: content, ...body },
    )).preview.events_html;
    expect(await render({ display_mode: "screen", dyn: {} })).toContain(LEADGEN_RUNTIME_JS);
    const popup = await render({ display_mode: "popup" });
    expect(popup).toContain("/* test engine */");
    expect(popup).toContain('"display_mode":"popup"');
    const timed = await render({ continue_timing_json: '{"seconds":1}' });
    expect(timed).toContain("/* test engine */");
    expect(timed).toContain('"continue_timing":{"seconds":1}');
    for (const draft of [
      { dyn_json: '{"copy_test":3}' },
      { content_json: { components: [{ type: "CopyPreview", question_id: "custom" }] } },
      { content_json: { components: [{ type: "Stack", container_id: "layout", props: { dyn: { appearance: true } }, children: content.components }] } },
    ]) {
      const html = await render(draft);
      if ("dyn_json" in draft) expect(html).toContain('"dyn":{"copy_test":{"number":3}}');
      expect(html).toContain('/* test engine */</script><script data-lg-dyn-pack="copy_test">window.testPack = "<\\/script>";</script>');
      expect(html).not.toContain(LEADGEN_RUNTIME_JS);
      expect(html).not.toContain("/* unrelated pack */");
    }
  });
});
