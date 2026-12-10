// INT-F11a: the publish check said "Blocked (1 error): Visitors would see
// 'Walk 01 motivation' twice" on the live walk quote, but the public page skips
// a fixed repeat on page 1 (resolver dedupeSharedFirstPage) and a driven
// visitor sees it once. The row now says what the visitor sees, and (INT-F11a
// ruling) it is a warning on every quote, never a block.
import { afterEach, beforeEach, expect, it } from "vitest";
import type { QuoteActivationPreflight } from "../src/admin/leadgen/quotes-handlers";
import { resolveActivatedFunnelByVariant, resolvePagePlan } from "../src/public/leadgen/resolver";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
type Row = { id: number; public_id: string };
let db: SqliteDb;
let quote: Row;
let variantA: Row;
let variantB: Row;
let motivation: Row;
let intro: Row;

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
    quote_name: "Walk challenge", activity: "quote_funnel", verticals: ["life"],
  });
  expect(created.status).toBe(201);
  quote = created.json as Row;
  const funnel = (created.json.funnels as { public_id: string; variants: Row[] }[])[0]!;
  variantA = funnel.variants[0]!;
  motivation = await section("Walk 01 motivation");
  intro = await section("Walk 02 motivation_intro");
  // Quote 16's shape (prod snapshot 3): the shared first page holds Walk 01,
  // variant A starts at Walk 02, variant B (legacy flat rows) repeats Walk 01 on page 1.
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id,section_id,position) VALUES (?,?,0)").run(quote.id, motivation.id);
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id,section_id,position) VALUES (?,?,0)").run(variantA.id, intro.id);
  const experiment = await call(db, "POST", api + "/funnels/" + funnel.public_id + "/experiments", {});
  expect(experiment.status, JSON.stringify(experiment.json)).toBeLessThan(300);
  const started = await call(db, "POST", api + "/experiments/" + (experiment.json as Row).public_id + "/start", {});
  expect(started.status, JSON.stringify(started.json)).toBeLessThan(300);
  const forked = await call(db, "POST", api + "/variants/" + variantA.public_id + "/fork", {});
  expect(forked.status, JSON.stringify(forked.json)).toBeLessThan(300);
  variantB = forked.json as Row;
  db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE variant_id=?").run(variantB.id);
  db.prepare("DELETE FROM leadgen_funnel_pages WHERE variant_id=?").run(variantB.id);
  const place = db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id,section_id,position) VALUES (?,?,?)");
  place.run(variantB.id, motivation.id, 0);
  place.run(variantB.id, intro.id, 1);
  db.prepare("UPDATE leadgen_funnel_variants SET status='active', traffic_allocation_bp=5000 WHERE id IN (?,?)")
    .run(variantA.id, variantB.id);
  addSite(db, "walk-site", "Walk", "health");
});
afterEach(() => db.close());

async function overlapRows() {
  const result = await call(db, "GET", api + "/quotes/" + quote.public_id + "/activation");
  expect(result.status).toBe(200);
  const preflight = result.json.activation_preflight as QuoteActivationPreflight;
  return preflight.problems.filter(p => p.path.startsWith("activation.section_overlap."));
}

it("states that a visitor sees the repeated section once, as a warning even before the funnel is live (INT-F11a ruling)", async () => {
  const rows = await overlapRows();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ path: "activation.section_overlap." + variantB.public_id, severity: "warning" });
  expect(rows[0]!.message).toContain("'Walk 01 motivation' is stored twice");
  expect(rows[0]!.message).toContain("Visitors see it once");
  expect(rows[0]!.message).not.toContain("Visitors would see");
  const enabled = await call(db, "PUT", api + "/quotes/" + quote.public_id + "/activation/walk-site", { enabled: true });
  expect(((enabled.json.problems ?? []) as { path: string; severity: string }[])
    .filter(p => p.path.startsWith("activation.section_overlap.") && p.severity === "error")).toEqual([]);
});

it("on a live funnel the overlap is a warning, never a block, and the public page shows the section once", async () => {
  db.prepare("INSERT INTO leadgen_site_quotes (site_id,quote_id,enabled) VALUES ('walk-site',?,1)").run(quote.id);
  const rows = await overlapRows();
  expect(rows).toHaveLength(1);
  expect(rows[0]!.severity).toBe("warning");
  // Enabling the live quote on another site is not refused for this old finding.
  addSite(db, "walk-site-2", "Walk 2", "health");
  const enabled = await call(db, "PUT", api + "/quotes/" + quote.public_id + "/activation/walk-site-2", { enabled: true });
  expect((enabled.json.problems as { path: string }[] | undefined ?? [])
    .filter(p => p.path.startsWith("activation.section_overlap.") && (p as { severity?: string }).severity === "error")).toEqual([]);
  // What a visitor of variant B sees: Walk 01 once, then Walk 02.
  const bindings = env(db);
  for (const v of [variantA, variantB]) {
    const resolved = await resolveActivatedFunnelByVariant(bindings, "walk-site", v.public_id);
    const plan = resolvePagePlan(resolved!.pages!, { state: "CA", hour: 12, weekday: 1 }, "s-" + v.public_id);
    expect(plan.pages.flatMap(p => p.section_public_ids)).toEqual([motivation.public_id, intro.public_id]);
  }
});

it("a funnel with no repeat gets no overlap row", async () => {
  db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE variant_id=? AND section_id=?").run(variantB.id, motivation.id);
  expect(await overlapRows()).toEqual([]);
});
