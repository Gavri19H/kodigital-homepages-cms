import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { LeadgenSectionApi, LeadgenSectionAnswerMapApi } from "../src/admin/leadgen/db-types";
import { renderAbPanel } from "../src/admin/leadgen/quotes-tabs/ab";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import type { StructureBody } from "../src/admin/leadgen/quotes-tabs/shared";
import { leadgenPublicChange } from "../src/edge/leadgen-change";
import { loadSharedPages, loadVariantPages, resolvePagePlan } from "../src/public/leadgen/resolver";
import { miniDocument } from "./helpers/mini-dom";
import { addSite, call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

vi.mock("../src/edge/leadgen-change", () => ({ leadgenPublicChange: vi.fn() }));

type Entity = { id: number; public_id: string };
type Funnel = Entity & { variants: Entity[] };
type Section = LeadgenSectionApi & { answer_maps: LeadgenSectionAnswerMapApi[] };
type Copy = Section & { swapped: { variant_public_id: string; placements: number; rules: number } };
type StoredRow = Record<string, string | number | null>;
const api = "/api/admin/leadgen/";
let db: SqliteDb;

async function request<T = Record<string, unknown>>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const res = await call(db, method, api + path, body);
  expect(res.status, method + " " + path + " " + JSON.stringify(res.json)).toBe(status);
  return res.json as T;
}

function section(name: string, fields: Record<string, unknown> = {}) {
  return request<Section>("POST", "sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance",
    content_json: { components: [{ type: "QuestionHeadline", question_id: "heading", bind: "section_headline" }, { type: "ContinueButton", question_id: "continue" }] },
    ...fields,
  }, 201);
}

async function mappedSection() {
  const offer = await request<Entity>("POST", "offers", {
    offer_name: "Coverage", activity: "quote_funnel", vertical: "finance", placements: ["default"],
    offer_type: "cpl", conversion_tracking_method: "s2s_postback", calls_provider_api: false,
    bid_source: "static", cap_enabled: false,
  }, 201);
  const field = { path: "data.coverage", name: "coverage", type: "string", source: "answer", internal_field: "coverage", required: true };
  await request("POST", `offers/${offer.id}/payload-schemas`, {
    schema_json: { version: 1, root: { type: "object", children: [field] } },
  }, 201);
  return section("Coverage", {
    content_json: { components: [{ type: "ButtonAnswerGroup", question_id: "coverage", question_key: "coverage",
      internal_field: "coverage", answer_type: "enum", choices: [
        { label: "Individual", value: "one", analytics_id: "individual" },
        { label: "Family", value: "many", analytics_id: "family" },
      ],
    }, { type: "ContinueButton", question_id: "continue" }] },
    continue_timing: { seconds: 2 }, selected_offers: [offer.id],
    answer_maps: [{ question_id: "coverage", offer_id: offer.id, offer_payload_field_path: field.path,
      provider_expected_type: "string", required_for_offer: true, output_value_map: { one: "I", many: "F" } }],
  });
}

async function newFunnel(name: string) {
  const quote = await request<Entity & { funnels: Funnel[] }>("POST", "quotes", {
    quote_name: name, activity: "quote_funnel", verticals: ["finance"],
  }, 201);
  const funnel = quote.funnels[0]!;
  return { quote, funnel, variant: funnel.variants[0]! };
}

const fixedPage = (s: Entity) => ({ slots: [{ kind: "fixed", section_id: s.id }] });
const copyPath = (s: Entity) => `sections/${s.public_id}/duplicate`;

async function pagePlan(owner: Awaited<ReturnType<typeof newFunnel>>) {
  const binding = env(db).DB;
  const pages = [...await loadSharedPages(binding, owner.quote.id), ...await loadVariantPages(binding, owner.variant.id)];
  return resolvePagePlan(pages, { hour: 12, weekday: 1 }, "visitor");
}

function dump(): Record<string, StoredRow[]> {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name GLOB 'leadgen_*' ORDER BY name")
    .all() as { name: string }[];
  return Object.fromEntries(tables.map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all() as StoredRow[]]));
}

describe.skipIf(!hasSqlite)("L10-10 version-scoped section copies and the A/B split", () => {
  beforeEach(() => { db = createDb(); vi.clearAllMocks(); });
  afterEach(() => db.close());

  it("swaps every placement and target in one live version and isolates every other stored row", async () => {
    const source = await mappedSection();
    const entry = await section("Entry");
    const a = await newFunnel("Home");
    const b = await newFunnel("Car");
    for (const { funnel } of [a, b]) await markNewerEngine(db, funnel.public_id); // CR-S2-8: the copied section's timing (continue_timing) is a newer-engine feature
    await request("PUT", `variants/${a.variant.id}`, { pages: [fixedPage(source), fixedPage(entry), fixedPage(source)] });
    await request("PUT", `variants/${b.variant.id}`, { pages: [fixedPage(entry), fixedPage(source)] });
    await request("PUT", `quotes/${a.quote.id}/shared-page`, { sections: [{ section_id: entry.id }] });
    await request("PUT", `quotes/${b.quote.id}/shared-page`, { sections: [{ section_id: source.id }] });
    for (const [variant, target] of [[a.variant, source], [a.variant, entry], [b.variant, source]] as const) {
      await request("POST", `variants/${variant.id}/rules`, { rule_type: "eligibility", target_section_id: target.id }, 201);
    }
    addSite(db, "main", "Main", "finance");
    for (const { quote } of [a, b]) {
      await request("PUT", `quotes/${quote.id}/activation/main`, { enabled: true, slug: "quote-" + quote.id });
    }
    const usage = (s: Entity) => request("GET", `sections/${s.public_id}/usage`);
    expect(await usage(source)).toMatchObject({ live_funnels: 2 });
    const otherPlan = await pagePlan(b);
    const expected = dump();
    vi.mocked(leadgenPublicChange).mockClear();

    const copy = await request<Copy>("POST", copyPath(source), { for_variant: a.variant.public_id, name: "Home coverage" }, 201);
    expect(copy.swapped).toEqual({ variant_public_id: a.variant.public_id, placements: 2, rules: 1 });
    expect(copy).toMatchObject({ copied: { available_offers: 1, answer_maps: 1 }, not_copied: ["analytics"] });
    expect(copy.public_id).not.toBe(source.public_id);
    expect(copy.answer_maps[0]!.public_id).not.toBe(source.answer_maps[0]!.public_id);
    expect(leadgenPublicChange).toHaveBeenCalledTimes(1);
    expect(vi.mocked(leadgenPublicChange).mock.calls[0]![2]).toMatchObject({ variantIds: [a.variant.id] });

    const sections = expected.leadgen_sections!;
    sections.push({ ...sections.find(s => s.id === source.id)!, id: copy.id, public_id: copy.public_id,
      section_name: "Home coverage", created_at: copy.created_at, updated_at: copy.updated_at });
    const maps = expected.leadgen_section_answer_maps!;
    const newMap = copy.answer_maps[0]!;
    maps.push({ ...maps.find(m => m.section_id === source.id)!, section_id: copy.id, id: newMap.id,
      public_id: newMap.public_id, created_at: newMap.created_at });
    const offers = expected.leadgen_section_available_offers!;
    offers.push({ ...offers.find(o => o.section_id === source.id)!, section_id: copy.id });
    const version = expected.leadgen_funnel_variants!.find(v => v.id === a.variant.id)!;
    version.content_version = Number(version.content_version) + 1;
    for (const p of expected.leadgen_funnel_variant_sections!) {
      if (p.variant_id === a.variant.id && p.section_id === source.id) p.section_id = copy.id;
    }
    for (const r of expected.leadgen_funnel_rules!) {
      if (r.variant_id === a.variant.id && r.target_section_id === source.id) r.target_section_id = copy.id;
    }
    expect(dump()).toEqual(expected);
    expect((await pagePlan(a)).winners.map(w => w.section_public_id)).toEqual([entry.public_id, copy.public_id, entry.public_id, copy.public_id]);
    expect(await pagePlan(b)).toEqual(otherPlan);
    expect(await usage(source)).toMatchObject({ live_funnels: 1 });
    expect(await usage(copy)).toMatchObject({ live_funnels: 1 });
  });

  it("repoints conditional and A/B slot targets in the selected arm, including a non-first winner", async () => {
    const source = await section("Coverage");
    const other = await section("Location");
    const { quote, funnel, variant } = await newFunnel("Home");
    const when = (state: string) => ({ groups: [{ field: "state", op: "eq", value: state }] });
    await request("PUT", `variants/${variant.id}`, { pages: [
      { slots: [{ kind: "ab", allocations: [{ section_id: other.id, bp: 0 }, { section_id: source.id, bp: 10000 }] }] },
      { slots: [{ kind: "ruled", cases: [
        { conditions: when("CA"), section_id: other.id }, { conditions: when("TX"), section_id: source.id },
      ], default_section_id: source.id }] },
    ] });
    await request("PUT", `quotes/${quote.id}/shared-page`, { sections: [{ section_id: source.id }] });
    const test = await request<Entity>("POST", `funnels/${funnel.id}/experiments`, {}, 201);
    await request("POST", `experiments/${test.id}/start`, {});
    const sibling = await request<Entity>("POST", `variants/${variant.id}/fork`, {}, 201);
    const binding = env(db).DB;
    const siblingPages = await loadVariantPages(binding, sibling.id);
    const sharedPages = await loadSharedPages(binding, quote.id);
    const copy = await request<Copy>("POST", copyPath(source), { for_variant: variant.public_id }, 201);
    expect(copy.swapped).toEqual({ variant_public_id: variant.public_id, placements: 2, rules: 0 });
    const pages = await loadVariantPages(binding, variant.id);
    expect(pages[0]!.slots[0]).toMatchObject({ slot_revision: 1, ab_allocations: [{ section_id: other.id, bp: 0 }, { section_id: copy.id, bp: 10000 }] });
    expect(pages[1]!.slots[0]).toMatchObject({ slot_revision: 1, rules: { default_section_id: copy.id, cases: [
      { conditions: when("CA"), section_id: other.id }, { conditions: when("TX"), section_id: copy.id },
    ] } });
    for (const state of ["TX", "CA", "NY"]) {
      const winners = resolvePagePlan(pages, { state, hour: 12, weekday: 1 }, "visitor").winners;
      expect(winners.map(w => w.section_public_id)).toEqual([copy.public_id, state === "CA" ? other.public_id : copy.public_id]);
    }
    expect(await loadVariantPages(binding, sibling.id)).toEqual(siblingPages);
    expect(await loadSharedPages(binding, quote.id)).toEqual(sharedPages);
  });

  it("preserves the ordinary 201 duplicate body when for_variant is absent", async () => {
    const source = await section("Entry");
    const { variant } = await newFunnel("Home");
    await request("PUT", `variants/${variant.id}`, { pages: [fixedPage(source)] });
    const before = dump();
    vi.mocked(leadgenPublicChange).mockClear();
    const copy = await request<Section>("POST", copyPath(source), undefined, 201);
    const detail = await request("GET", `sections/${copy.public_id}`);
    expect(copy.section_name).toBe("Entry (copy)");
    expect(JSON.stringify(copy)).toBe(JSON.stringify({
      ...detail, duplicated_from: { id: source.id, public_id: source.public_id, name: source.section_name },
      copied: { available_offers: 0, answer_maps: 0 }, not_copied: ["analytics"],
    }));
    const after = dump();
    after.leadgen_sections = after.leadgen_sections!.filter(s => s.id !== copy.id);
    expect(after).toEqual(before);
    expect(leadgenPublicChange).not.toHaveBeenCalled();
  });

  it("refuses a missing version or a section used only by a shared page and a rule without writing", async () => {
    const source = await section("Shared entry");
    const { quote, variant } = await newFunnel("Home");
    await request("PUT", `quotes/${quote.id}/shared-page`, { sections: [{ section_id: source.id }] });
    await request("POST", `variants/${variant.id}/rules`, { rule_type: "eligibility", target_section_id: source.id }, 201);
    const before = dump();
    vi.mocked(leadgenPublicChange).mockClear();
    for (const missing of ["lgn_00000000000000000000000000", null, ""]) {
      expect(await request("POST", copyPath(source), { for_variant: missing }, 404)).toEqual({ error: expect.any(String) });
    }
    expect(await request("POST", copyPath(source), { for_variant: variant.public_id }, 409)).toEqual({ error: expect.stringMatching(/own pages/i) });
    expect(dump()).toEqual(before);
    expect(leadgenPublicChange).not.toHaveBeenCalled();
  });

  it("rolls back the copy if the version loses the source placement before the batch commits", async () => {
    const source = await section("Coverage");
    const other = await section("Replacement");
    const { variant } = await newFunnel("Home");
    const path = `variants/${variant.id}`;
    await request("PUT", path, { pages: [fixedPage(source)] });
    const bindings = env(db);
    const batch = bindings.DB.batch.bind(bindings.DB);
    let afterRemoval: ReturnType<typeof dump> | undefined;
    bindings.DB.batch = async statements => {
      if (!afterRemoval) {
        await request("PUT", path, { pages: [fixedPage(other)] });
        afterRemoval = dump();
        vi.mocked(leadgenPublicChange).mockClear();
      }
      return batch(statements);
    };
    const res = await admin.request(api + copyPath(source), {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ for_variant: variant.public_id }),
    }, bindings);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: expect.stringMatching(/own pages/i) });
    expect(dump()).toEqual(afterRemoval);
    expect(leadgenPublicChange).not.toHaveBeenCalled();
  });

  it("rolls back the copy, version bump and placement when the final rule write fails", async () => {
    const source = await section("Coverage");
    const { variant } = await newFunnel("Home");
    await request("PUT", `variants/${variant.id}`, { pages: [fixedPage(source)] });
    await request("POST", `variants/${variant.id}/rules`, { rule_type: "eligibility", target_section_id: source.id }, 201);
    db.prepare(`CREATE TEMP TRIGGER reject_rule_swap BEFORE UPDATE OF target_section_id ON leadgen_funnel_rules
      BEGIN SELECT RAISE(ABORT, 'rule write failed'); END`).run();
    const before = dump();
    vi.mocked(leadgenPublicChange).mockClear();
    const res = await admin.request(api + copyPath(source), {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ for_variant: variant.public_id }),
    }, env(db));
    expect(res.status).toBe(500);
    expect(dump()).toEqual(before);
    expect(leadgenPublicChange).not.toHaveBeenCalled();
  });

  it("draws persisted version shares and redraws their widths, labels and total on input", async () => {
    const { quote, funnel, variant } = await newFunnel("Home");
    const test = await request<Entity>("POST", `funnels/${funnel.id}/experiments`, {}, 201);
    await request("POST", `experiments/${test.id}/start`, {});
    const second = await request<Entity>("POST", `variants/${variant.id}/fork`, {}, 201);
    await request("POST", `experiments/${test.id}/stop`, {});
    await request("PUT", `variants/${variant.id}`, { traffic_allocation_bp: 3725 });
    await request("PUT", `variants/${second.id}`, { traffic_allocation_bp: 6275, variant_label: "B <new>" });
    const structure = await request<StructureBody>("GET", `quotes/${quote.public_id}/structure`);
    const versions = structure.funnels[0]!.variants;
    const html = renderAbPanel(structure, versions[0]!);
    const doc = miniDocument(html);
    const bar = doc.querySelector("[data-alloc-bar]")!;
    expect(doc.querySelector("[data-alloc-bar], #lg-ab-variant-list")).toBe(bar);
    const segments = bar.querySelectorAll("[data-alloc-segment]");
    expect(segments.map(s => s.getAttribute("data-alloc-segment"))).toEqual(versions.map(v => v.public_id));
    for (const [i, v] of versions.entries()) {
      const pct = v.traffic_allocation_bp / 100;
      expect(segments[i]!.getAttribute("style")).toContain(`width:${pct}%`);
      expect(segments[i]!.textContent).toBe(`${v.variant_label} · ${pct} %`);
    }
    expect(new Set(segments.map(s => s.getAttribute("style")!.split("background:")[1])).size).toBe(2);
    const total = doc.querySelector(".lg-alloc-summary")!;
    expect(total.textContent).toBe("Total 100 % ✓");

    const start = QUOTE_EDITOR_SCRIPT.indexOf("  function allocInputs()");
    const end = QUOTE_EDITOR_SCRIPT.indexOf("  var saveAllocBtn", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    runInNewContext(QUOTE_EDITOR_SCRIPT.slice(start, end), { root: doc.root, byId: doc.getElementById });
    const inputs = doc.querySelectorAll("[data-alloc-input]");
    inputs[0]!.value = "50";
    inputs[0]!.fire("input");
    expect(segments.map(s => s.style.width)).toEqual(["50%", "62.75%"]);
    expect(total.textContent).toMatch(/Total 112\.75 %.*must equal/);
    inputs[1]!.value = "";
    inputs[1]!.fire("input");
    expect(segments[1]!.style.width).toBe("0%");
    inputs[1]!.value = "50";
    inputs[1]!.fire("input");
    expect(segments.map(s => s.style.width)).toEqual(["50%", "50%"]);
    expect(segments.map(s => s.textContent)).toEqual(["A · 50 %", "B <new> · 50 %"]);
    expect(total.textContent).toBe("Total 100 % ✓");
  });
});
