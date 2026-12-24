import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { preflightKvKey } from "../src/admin/leadgen/quotes-handlers";
import { miniDocument } from "./helpers/mini-dom";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Entity = { id: number; public_id: string };
type Funnel = Entity & { variants: Entity[] };
type Placement = { section: { public_id: string; name: string }; page: number };
type StoredRow = Record<string, number | string | null>;

const api = "/api/admin/leadgen/";
let db: SqliteDb;
let bindings: ReturnType<typeof env>;

function send(method: string, path: string, body: unknown, headers: Record<string, string> = {}) {
  return admin.request(api + path, {
    method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
  }, bindings);
}

async function request<T = Record<string, unknown>>(
  method: string, path: string, body: unknown, status = 200, headers?: Record<string, string>,
): Promise<T> {
  const res = await send(method, path, body, headers);
  const raw = await res.text();
  expect(res.status, method + " " + path + " " + raw).toBe(status);
  return JSON.parse(raw) as T;
}

function section(name: string, vertical = "finance") {
  return request<Entity>("POST", "sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical,
    content_json: { components: [{ type: "QuestionHeadline", question_id: "heading", bind: "section_headline" }, { type: "ContinueButton", question_id: "continue" }] },
  }, 201);
}

async function newFunnel() {
  const quote = await request<Entity & { funnels: Funnel[] }>("POST", "quotes", {
    quote_name: "Coverage", activity: "quote_funnel", verticals: ["finance"],
  }, 201);
  const funnel = quote.funnels[0]!;
  return { quote, funnel, variant: funnel.variants[0]! };
}

const placePath = (funnel: Entity) => `funnels/${funnel.public_id}/place-section`;
const variantPath = (variant: Entity) => `variants/${variant.public_id}`;
const fixed = (section: Entity) => ({ kind: "fixed", section_id: section.public_id });

function rows(table: string) {
  return db.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all() as StoredRow[];
}

function dump() {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name GLOB 'leadgen_*' ORDER BY name")
    .all() as { name: string }[];
  return Object.fromEntries(tables.map(({ name }) => [name, rows(name)]));
}

const writes = () => db.prepare("SELECT total_changes() AS writes").get();

describe.skipIf(!hasSqlite)("L10-14 section library placement through the admin API", () => {
  beforeEach(() => {
    db = createDb();
    bindings = env(db);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    db.close();
  });

  it("copies into page 2 while preserving the raw pages, A/B and ruled slots, candidates and rule", async () => {
    const { funnel, variant } = await newFunnel();
    const a = await section("Standard");
    const b = await section("Extended");
    const existing = await section("Contact");
    const source = await section("Details");
    const conditions = { groups: [{ field: "state", op: "eq", value: "CA" }] };
    await request("PUT", variantPath(variant), { pages: [
      { name: "Coverage", slots: [{ kind: "ab", allocations: [
        { section_id: a.public_id, bp: 3725 }, { section_id: b.public_id, bp: 6275 },
      ] }] },
      { name: "Contact", slots: [fixed(existing)] },
      { name: "Review", slots: [{
        kind: "ruled", cases: [{ conditions, section_id: a.public_id }], default_section_id: b.public_id,
      }] },
    ] });
    await request("POST", variantPath(variant) + "/rules", { rule_type: "eligibility", target_section_id: existing.id }, 201);
    const before = dump();
    expect(before.leadgen_funnel_page_slots!.find(row => row.ab_allocations_json !== null)?.ab_allocations_json)
      .toBe(JSON.stringify([{ section_id: a.id, bp: 3725 }, { section_id: b.id, bp: 6275 }]));
    expect(before.leadgen_funnel_page_slots!.find(row => row.rules_json !== null)?.rules_json)
      .toBe(JSON.stringify({ cases: [{ conditions, section_id: a.id }], default_section_id: b.id }));
    const cachePut = vi.spyOn(bindings.CACHE, "put");

    const placed = await request<Placement>("POST", placePath(funnel), { section_id: source.public_id, page: 2, as: "copy" });
    expect(placed).toEqual({ section: { public_id: expect.any(String), name: "Details (copy)" }, page: 2 });
    expect(placed.section.public_id).not.toBe(source.public_id);

    const after = dump();
    const copy = after.leadgen_sections!.pop()!;
    expect(copy).toMatchObject({
      public_id: placed.section.public_id, section_name: "Details (copy)",
      headline_text: "Details", content_json: before.leadgen_sections!.find(row => row.id === source.id)!.content_json,
    });
    const page2 = before.leadgen_funnel_pages!.find(row => row.variant_id === variant.id && row.position === 1)!;
    const slot = after.leadgen_funnel_page_slots!.pop()!;
    expect(slot).toMatchObject({ page_id: page2.id, position: 1, slot_revision: 0, rules_json: null, ab_allocations_json: null });
    expect(after.leadgen_funnel_variant_sections!.pop()).toMatchObject({
      variant_id: variant.id, section_id: copy.id, page_id: page2.id, slot_id: slot.id,
    });
    const storedVariant = before.leadgen_funnel_variants!.find(row => row.id === variant.id)!;
    const savedVariant = after.leadgen_funnel_variants!.find(row => row.id === variant.id)!;
    storedVariant.content_version = Number(storedVariant.content_version) + 1;
    storedVariant.updated_at = savedVariant.updated_at!;
    expect(after).toEqual(before);
    const verdicts = cachePut.mock.calls.filter(([key]) => key === preflightKvKey(variant.public_id));
    expect(verdicts).toHaveLength(1);
    expect(JSON.parse(String(verdicts[0]![1]))).toMatchObject({ funnel_variant_id: variant.public_id, problems: expect.any(Array) });
  });

  it("places the original on a new last page of the primary active variant and keeps the empty pages", async () => {
    const { funnel, variant } = await newFunnel();
    const source = await section("Questions");
    await request("PUT", variantPath(variant), { pages: [{ name: "Reserved page", slots: [] }] });
    const experiment = await request<Entity>("POST", `funnels/${funnel.public_id}/experiments`, {}, 201);
    await request("POST", `experiments/${experiment.public_id}/start`, {});
    const sibling = await request<Entity>("POST", variantPath(variant) + "/fork", {}, 201);
    const before = dump();

    expect(await request("POST", placePath(funnel), { section_id: source.public_id, page: "new", as: "same" }))
      .toEqual({ section: { public_id: source.public_id, name: "Questions" }, page: 2 });

    const after = dump();
    const page = after.leadgen_funnel_pages!.pop()!;
    expect(page).toMatchObject({ variant_id: variant.id, position: 1, name: null });
    expect(after.leadgen_funnel_pages).toEqual(before.leadgen_funnel_pages);
    expect(after.leadgen_funnel_page_slots).toEqual([expect.objectContaining({ page_id: page.id, position: 0 })]);
    expect(after.leadgen_funnel_variant_sections).toEqual([expect.objectContaining({
      variant_id: variant.id, section_id: source.id, page_id: page.id, slot_id: after.leadgen_funnel_page_slots![0]!.id,
    })]);
    expect(after.leadgen_funnel_variants!.find(row => row.id === sibling.id))
      .toEqual(before.leadgen_funnel_variants!.find(row => row.id === sibling.id));
    expect(after.leadgen_sections).toEqual(before.leadgen_sections);
  });

  it("requires a fresh If-Match tag when the selected page has moved since the library read", async () => {
    const { quote, funnel, variant } = await newFunnel();
    const existing = await section("Contact");
    const source = await section("Details");
    const contact = { name: "Contact", slots: [fixed(existing)] };
    const review = { name: "Review", slots: [] };
    const structurePath = `quotes/${quote.public_id}/structure?placement=1`;
    const readTarget = async () => {
      const structure = await request<{ funnels: Array<{
        public_id: string; pages_tag: string; active_variant_pages: Array<{ name: string }>;
      }> }>("GET", structurePath, undefined);
      return structure.funnels.find(item => item.public_id === funnel.public_id)!;
    };
    await request("PUT", variantPath(variant), { pages: [contact, review] });
    const original = await readTarget();
    expect(original.pages_tag).toEqual(expect.any(String));
    expect(original.active_variant_pages.map(page => page.name)).toEqual(["Contact", "Review"]);

    await request("PUT", variantPath(variant), { pages: [review, contact] });
    const before = dump();
    const beforeWrites = writes();
    const placement = { section_id: source.public_id, page: 1, as: "copy" };
    expect(await request("POST", placePath(funnel), placement, 400, { "If-Match": original.pages_tag })).toEqual({
      error: "Validation failed", fields: { page: expect.stringMatching(/pages changed/i) },
    });
    expect(dump()).toEqual(before);
    expect(writes()).toEqual(beforeWrites);

    const refreshed = await readTarget();
    expect(refreshed.pages_tag).toEqual(expect.any(String));
    expect(refreshed.pages_tag).not.toBe(original.pages_tag);
    expect(refreshed.active_variant_pages.map(page => page.name)).toEqual(["Review", "Contact"]);
    const placed = await request<Placement>(
      "POST", placePath(funnel), { ...placement, page: 2 }, 200, { "If-Match": refreshed.pages_tag },
    );
    expect(placed).toEqual({ section: { public_id: expect.any(String), name: "Details (copy)" }, page: 2 });
    const page2 = rows("leadgen_funnel_pages").find(row => row.variant_id === variant.id && row.position === 1)!;
    const copy = rows("leadgen_sections").find(row => row.public_id === placed.section.public_id)!;
    expect(rows("leadgen_funnel_variant_sections").find(row => row.section_id === copy.id))
      .toMatchObject({ variant_id: variant.id, page_id: page2.id });
  });

  it("asks about a site enabled after selection and sends one placement only after confirmation", async () => {
    const { quote, funnel, variant } = await newFunnel();
    const shared = await section("Start");
    const existing = await section("Contact");
    const source = await section("Details");
    await request("PUT", `quotes/${quote.public_id}/shared-page`, { slots: [fixed(shared)] });
    await request("PUT", variantPath(variant), { pages: [{ name: "Contact", slots: [fixed(existing)] }] });
    await request("PATCH", `funnels/${funnel.public_id}`, { status: "draft" });
    addSite(db, "main", "Main", "finance");

    const response = await admin.request("/admin/leadgen/sections", {}, bindings);
    expect(response.status).toBe(200);
    const document = miniDocument(await response.text());
    const dialog = Object.assign(document.getElementById("lg-section-place")!, {
      open: false,
      showModal() { this.open = true; },
    });
    const form = Object.assign(dialog.querySelector("form")!, { reset() {} });
    const funnelSelect = document.getElementById("lg-section-place-funnel")!;
    const pageSelect = document.getElementById("lg-section-place-page")!;
    const add = document.getElementById("lg-section-place-add")!;
    const status = document.getElementById("lg-section-place-status")!;
    Object.defineProperties(funnelSelect, {
      options: { get: () => funnelSelect.querySelectorAll("option") },
      selectedIndex: { get: () => funnelSelect.querySelectorAll("option").findIndex(option => option.value === funnelSelect.value) },
    });
    const modes = document.getElementById("lg-section-place-mode")!;
    const queryMode = modes.querySelector.bind(modes);
    modes.querySelector = selector => selector === "input:checked"
      ? modes.querySelectorAll("input").find(input => input.checked) ?? null
      : queryMode(selector);

    const opener = "(function () {\n  var dialog = document.getElementById('lg-section-place');";
    const closer = "\n}());";
    const script = document.querySelectorAll("script").find(node => node.textContent.includes(opener))!.textContent;
    const start = script.indexOf(opener);
    const end = script.indexOf(closer, start);
    expect(end).toBeGreaterThan(start);
    const fetch = vi.fn((path: string, init: RequestInit) => admin.request(path, init, bindings));
    const confirm = vi.fn((_message: string) => false).mockReturnValueOnce(false).mockReturnValueOnce(true);
    runInNewContext(script.slice(start, end + closer.length), { document, window: { confirm }, fetch });
    document.querySelector(`[data-section-place="${source.public_id}"]`)!.click();
    funnelSelect.value = funnel.public_id;
    funnelSelect.fire("change");
    await vi.waitFor(() => expect(pageSelect.disabled).toBe(false));
    pageSelect.value = "1";
    pageSelect.fire("change");

    await request("PATCH", `funnels/${funnel.public_id}`, { status: "active" });
    await request("PUT", `quotes/${quote.public_id}/activation/main`, { enabled: true, slug: "coverage" });
    const beforeWrites = writes();
    const placementPosts = () => fetch.mock.calls.filter(([, init]) => init.method === "POST");
    form.fire("submit");
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(confirm).toHaveBeenLastCalledWith("This funnel is live on main.example. Add anyway?");
    expect(add.disabled).toBe(false);
    expect(placementPosts()).toEqual([]);
    expect(writes()).toEqual(beforeWrites);

    form.fire("submit");
    await vi.waitFor(() => expect(status.textContent).toMatch(/^Details \(copy\) added to page 1 of /));
    expect(confirm).toHaveBeenCalledTimes(2);
    const livePath = api + `funnels/${funnel.public_id}?live_sites=1`;
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      api + `quotes/${quote.public_id}/structure?placement=1`, livePath, livePath, api + placePath(funnel),
    ]);
    expect(placementPosts()).toHaveLength(1);
    expect(JSON.parse(String(placementPosts()[0]![1].body))).toEqual({ section_id: source.public_id, page: 1, as: "copy" });
    const copy = rows("leadgen_sections").find(row => row.section_name === "Details (copy)")!;
    expect(rows("leadgen_funnel_variant_sections").find(row => row.section_id === copy.id)).toMatchObject({ variant_id: variant.id });
  });

  it("returns the board's vertical refusal without writing a copy or changing the funnel", async () => {
    const { funnel, variant } = await newFunnel();
    const existing = await section("Questions");
    const source = await section("Life coverage", "life");
    await request("PUT", variantPath(variant), { pages: [{ slots: [fixed(existing)] }] });
    const before = dump();
    const beforeWrites = writes();
    const refusal = await request("PUT", variantPath(variant), { pages: [{ slots: [fixed(existing), fixed(source)] }] }, 400);
    expect(refusal).toEqual({ error: "Validation failed", fields: {
      "pages.0.slots.1.section_id": expect.stringContaining("is in the life Vertical"),
    } });
    expect(await request("POST", placePath(funnel), { section_id: source.public_id, page: 1, as: "copy" }, 400)).toEqual(refusal);
    expect(dump()).toEqual(before);
    expect(writes()).toEqual(beforeWrites);
  });

  it("rejects a shared first-page overlap in same mode and allows a distinct copy", async () => {
    const { quote, funnel, variant } = await newFunnel();
    const source = await section("Shared entry");
    await request("PUT", `quotes/${quote.public_id}/shared-page`, { slots: [fixed(source)] });
    await request("PUT", variantPath(variant), { pages: [{ slots: [] }] });
    const before = dump();
    const beforeWrites = writes();
    const refusal = await request("PUT", variantPath(variant), { pages: [{ slots: [fixed(source)] }] }, 400);
    expect(refusal).toEqual({
      error: "Validation failed", fields: { "sections.overlap.1": expect.stringContaining("Shared first page") },
    });
    expect(await request("POST", placePath(funnel), { section_id: source.public_id, page: 1, as: "same" }, 400)).toEqual(refusal);
    expect(dump()).toEqual(before);
    expect(writes()).toEqual(beforeWrites);

    const copy = await request<Placement>("POST", placePath(funnel), { section_id: source.public_id, page: 1, as: "copy" });
    expect(copy.section.public_id).not.toBe(source.public_id);
    const copyRow = rows("leadgen_sections").find(row => row.public_id === copy.section.public_id);
    const placements = rows("leadgen_funnel_variant_sections");
    expect(placements.find(row => row.quote_id === quote.id)).toEqual(before.leadgen_funnel_variant_sections![0]);
    expect(placements.find(row => row.variant_id === variant.id)).toMatchObject({ section_id: copyRow!.id });
  });

  it("rolls back the cloned section and version bump if SQLite refuses the placement insert", async () => {
    const { funnel, variant } = await newFunnel();
    const source = await section("Questions");
    await request("PUT", variantPath(variant), { pages: [{ slots: [] }] });
    db.prepare(`CREATE TEMP TRIGGER refuse_placement BEFORE INSERT ON leadgen_funnel_variant_sections
      WHEN (SELECT section_name FROM leadgen_sections WHERE id = NEW.section_id) = 'Questions (copy)'
      BEGIN SELECT RAISE(ABORT, 'placement write failed'); END`).run();
    const before = dump();
    const cachePut = vi.spyOn(bindings.CACHE, "put");
    const payload = { section_id: source.public_id, page: "new", as: "copy" };
    const res = await send("POST", placePath(funnel), payload);
    expect(res.status).toBe(500);
    expect(dump()).toEqual(before);
    expect(cachePut).not.toHaveBeenCalled();

    db.prepare("DROP TRIGGER refuse_placement").run();
    expect(await request("POST", placePath(funnel), payload))
      .toEqual({ section: { public_id: expect.any(String), name: "Questions (copy)" }, page: 2 });
  });
});
