import { afterEach, beforeEach, expect, it } from "vitest";
import admin from "../src/admin/router";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import {
  dedupeSharedFirstPage, loadSharedPages, loadVariantPages, resolveActivatedFunnel,
  resolveActivatedFunnelByVariant, resolvePagePlan, sectionsFromPages,
} from "../src/public/leadgen/resolver";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const site = "overlap-test";
const question = "Where do you live?";
const ctx = { state: "CA", hour: 12, weekday: 1 };
const session = "first-page-test";
type Row = { id: number; public_id: string };
let db: SqliteDb;
let quote: Row;
let variant: Row;
let sharedUrl: string;
let variantUrl: string;
let location: Row;
let other: Row;

async function section(name: string): Promise<Row> {
  const response = await call(db, "POST", api + "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life", status: "active",
    content_json: { components: [{ type: "QuestionHeadline", question_id: "heading", props: { text: name } }] },
  });
  expect(response.status, JSON.stringify(response.json)).toBe(201);
  return response.json as Row;
}

beforeEach(async () => {
  db = createDb();
  const created = await call(db, "POST", api + "/quotes", {
    quote_name: "Shared first page", activity: "quote_funnel", verticals: ["life"],
  });
  expect(created.status).toBe(201);
  quote = created.json as Row;
  variant = (created.json.funnels as { variants: Row[] }[])[0]!.variants[0]!;
  sharedUrl = api + "/quotes/" + quote.public_id + "/shared-page";
  variantUrl = api + "/variants/" + variant.public_id;
  location = await section(question);
  other = await section("Next question");
  addSite(db, site, "First page", "health");
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, ?, 1)").run(site, quote.id);
});
afterEach(() => db.close());

const fixed = (s: Row) => ({ kind: "fixed", section_id: s.public_id });
const flat = (...rows: Row[]) => ({ sections: rows.map(s => ({ section_id: s.id })) });
const page = (...slots: unknown[]) => ({ slots });
const ab = (s: Row) => ({ kind: "ab", allocations: [{ section_id: s.id, bp: 10000 }] });
const ruled = (s: Row) => ({
  kind: "ruled", cases: [{ conditions: { groups: [{ field: "state", op: "eq", value: "CA" }] }, section_id: s.id }],
  default_section_id: s.id,
});

async function save(path: string, body: unknown) {
  const result = await call(db, "PUT", path, body);
  expect(result.status, JSON.stringify(result.json)).toBe(200);
}

async function expectRefusal(method: string, path: string, body: unknown, names = [question]) {
  const changes = () => db.prepare("SELECT total_changes() AS writes").get();
  const before = changes();
  const result = await call(db, method, path, body);
  expect(result.status).toBe(400);
  expect(result.json.error).toBe("Validation failed");
  const fields = result.json.fields as Record<string, string>;
  expect(Object.keys(fields)).toEqual(names.map((_, i) => "sections.overlap." + (i + 1)));
  const messages = Object.values(fields);
  for (const name of names) expect(messages.some(message => message.includes(name))).toBe(true);
  for (const message of messages) expect(message).toMatch(/Shared first page.*page 1/i);
  expect(changes()).toEqual(before);
}

it.each(["create", "update sections", "update slots"])("refuses shared page %s before writing anything", async action => {
  await save(variantUrl, { pages: [page(fixed(location))] });
  if (action !== "create") await save(sharedUrl, { name: "Original name", ...flat(other) });
  const plan = action === "update slots" ? { slots: [fixed(location)] } : flat(location);
  await expectRefusal(action === "create" ? "POST" : "PUT", sharedUrl, { name: "Changed name", ...plan });
});

it.each(["pages", "flat sections"])("refuses a variant page 1 overlap saved as %s", async format => {
  await save(sharedUrl, { slots: [fixed(location)] });
  await save(variantUrl, flat(other));
  const plan = format === "pages" ? { pages: [page(fixed(other), fixed(location))] }
    : { sections: [{ section_id: other.id, position: 1 }, { section_id: location.id, position: 0 }] };
  await expectRefusal("PUT", variantUrl, { variant_label: "Changed label", ...plan });
});

it.each([["A/B", ab], ["ruled", ruled]] as const)("allows a one-candidate %s slot on either side", async (_label, slot) => {
  await save(sharedUrl, flat(location));
  await save(variantUrl, { pages: [page(slot(location))] });
  await save(sharedUrl, { slots: [fixed(location)] });
  await save(sharedUrl, { slots: [slot(location)] });
  await save(variantUrl, flat(location));
  await save(sharedUrl, { slots: [slot(location)] });
  const resolved = await resolveActivatedFunnel(env(db), { site_id: site });
  expect(resolved?.sections.map(row => row.section.id)).toEqual([location.id, location.id]);
});

it.each(["shared", "variant"])("keeps a stored %s slot with multiple candidates outside the fixed rule", async side => {
  if (side === "shared") await save(sharedUrl, { slots: [fixed(location)] });
  else await save(variantUrl, { pages: [page(fixed(location))] });
  db.prepare(`INSERT INTO leadgen_funnel_variant_sections (quote_id, variant_id, section_id, position, page_id, slot_id)
    SELECT quote_id, variant_id, ?, 1, page_id, slot_id FROM leadgen_funnel_variant_sections WHERE section_id = ?`)
    .run(other.id, location.id);
  await save(side === "shared" ? variantUrl : sharedUrl, flat(location));
  const resolved = await resolveActivatedFunnel(env(db), { site_id: site });
  expect(resolved?.sections.map(row => row.section.id)).toEqual(side === "shared"
    ? [location.id, other.id, location.id] : [location.id, location.id, other.id]);
});

it("allows a fixed repeat on page 2, including flat sections submitted out of order", async () => {
  await save(sharedUrl, flat(location));
  await save(variantUrl, { sections: [{ section_id: location.id, position: 1 }, { section_id: other.id, position: 0 }] });
  await save(sharedUrl, flat(location));
  const resolved = await resolveActivatedFunnel(env(db), { site_id: site });
  expect(resolved?.sections.map(row => row.section.id)).toEqual([location.id, other.id, location.id]);
});

it("checks every active variant and reports each overlapping section once", async () => {
  const created = await call(db, "POST", api + "/quotes/" + quote.public_id + "/funnels", { funnel_name: "Second funnel" });
  expect(created.status).toBe(201);
  const second = (created.json.variants as Row[])[0]!;
  await save(variantUrl, { pages: [page(fixed(location))] });
  await save(api + "/variants/" + second.public_id, { pages: [page(fixed(location), fixed(other))] });
  await expectRefusal("PUT", sharedUrl, flat(location, other), [question, "Next question"]);

  db.prepare("UPDATE leadgen_funnel_variants SET status = 'archived' WHERE id = ?").run(second.id);
  await save(sharedUrl, flat(other));
  await save(api + "/variants/" + second.public_id, { pages: [page(fixed(other))] });
});

it.each(["shared", "variant"])("rechecks a %s save if the other side commits after validation", async side => {
  const bindings = env(db);
  const batch = bindings.DB.batch.bind(bindings.DB);
  let intervened = false;
  // D1 serializes batches. Interleave two real router requests at that boundary.
  bindings.DB.batch = async statements => {
    if (!intervened) {
      intervened = true;
      await save(side === "shared" ? variantUrl : sharedUrl, flat(location));
    }
    return batch(statements);
  };
  const path = side === "shared" ? sharedUrl : variantUrl;
  const result = await admin.request(path, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(flat(location)),
  }, bindings);
  expect(intervened).toBe(true);
  expect(result.status).toBe(400);
  expect(await result.json()).toMatchObject({
    error: "Validation failed", fields: { "sections.overlap.1": expect.stringContaining(question) },
  });
  expect(db.prepare("SELECT quote_id, variant_id FROM leadgen_funnel_variant_sections WHERE section_id = ?")
    .all(location.id)).toEqual([side === "shared"
      ? { quote_id: null, variant_id: variant.id } : { quote_id: quote.id, variant_id: null }]);
});

it("keeps the real composed array and its serialized plan byte-identical without a fixed overlap", async () => {
  await save(sharedUrl, flat(location));
  await save(variantUrl, { pages: [page(fixed(other), ab(location)), page(fixed(location))] });
  const bindings = env(db);
  const shared = await loadSharedPages(bindings.DB, quote.id);
  const pages = [...shared, ...await loadVariantPages(bindings.DB, variant.id)];
  const before = JSON.stringify(pages);
  const planBytes = JSON.stringify(resolvePagePlan(pages, ctx, session));
  const design = getFunnelDesign("default");
  const markup = renderVariantSectionsHtml(sectionsFromPages(pages), design, null);
  const checked = dedupeSharedFirstPage(pages, shared.length);
  expect(checked).toBe(pages);
  expect(JSON.stringify(checked)).toBe(before);
  for (const resolved of [
    await resolveActivatedFunnel(bindings, { site_id: site }),
    await resolveActivatedFunnelByVariant(bindings, site, variant.public_id),
  ]) {
    expect(JSON.stringify(resolvePagePlan(resolved!.pages!, ctx, session))).toBe(planBytes);
    expect(renderVariantSectionsHtml(resolved!.sections, design, null)).toBe(markup);
  }
});

it("serves a directly seeded legacy overlap once and drops only the emptied first variant page", async () => {
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, 0)")
    .run(quote.id, location.id);
  const place = db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, ?)");
  place.run(variant.id, location.id, 0);
  place.run(variant.id, other.id, 1);
  const bindings = env(db);
  const stored = await loadVariantPages(bindings.DB, variant.id);
  expect(stored.map(p => p.slots[0]!.candidates[0]!.section.id)).toEqual([location.id, other.id]);
  for (const resolved of [
    await resolveActivatedFunnel(bindings, { site_id: site }),
    await resolveActivatedFunnelByVariant(bindings, site, variant.public_id),
  ]) {
    expect(resolved?.sections.map(row => row.section.id)).toEqual([location.id, other.id]);
    const plan = resolvePagePlan(resolved!.pages!, ctx, session);
    expect(plan.pages.map(p => p.section_public_ids)).toEqual([[location.public_id], [other.public_id]]);
    expect(plan.pages[1]!.page_id).toBe(stored[1]!.public_id);
  }
});

it("removes only duplicate fixed slots from a mixed first variant page", async () => {
  await save(variantUrl, { pages: [
    page(fixed(location), ab(location), fixed(other), ruled(location), fixed(location)), page(fixed(location)),
  ] });
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, 0)")
    .run(quote.id, location.id);
  const bindings = env(db);
  const raw = await loadVariantPages(bindings.DB, variant.id);
  for (const resolved of [
    await resolveActivatedFunnel(bindings, { site_id: site }),
    await resolveActivatedFunnelByVariant(bindings, site, variant.public_id),
  ]) {
    const pages = resolved!.pages!;
    expect(pages[1]!.public_id).toBe(raw[0]!.public_id);
    expect(pages[1]!.slots.map(s => s.id)).toEqual(raw[0]!.slots.slice(1, 4).map(s => s.id));
    expect(resolvePagePlan(pages, ctx, session).pages.map(p => p.section_public_ids)).toEqual([
      [location.public_id], [location.public_id, other.public_id, location.public_id], [location.public_id],
    ]);
  }
});
