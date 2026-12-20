import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import * as registry from "../src/public/leadgen/dynamic/registry";
import { resolveActivatedFunnel, resolveActivatedFunnelByVariant, resolvePagePlan } from "../src/public/leadgen/resolver";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const site = "header-test";
const variant = mintPublicId("funnel_variant", 1);
const header = { section: "lgs_header", slots: ["centre"] };
const popup = "lgs_popup";
const screens = ["lgs_first", "lgs_second"];
let sql: SqliteDb;
let bindings: Env;

beforeEach(async () => {
  sql = createDb();
  bindings = env(sql);
  addSite(sql, site, "Test", "home");
  sql.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (1, ?, 'Test', 'quote_funnel', '[]', 'active')`).run(mintPublicId("quote", 1));
  sql.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 1, 1)").run(site);
  sql.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status)
    VALUES (1, ?, 1, 'Test', 'active')`).run(mintPublicId("funnel", 1));
  await markNewerEngine(sql);
  sql.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, ?, 1)").run(variant);
  const section = sql.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
    VALUES (?, 'Test', 'quote_funnel', 'home', 'Test', '{"components":[{"type":"TextBlock","props":{"text":"Test"}}]}', ?, ?)`);
  screens.forEach((id, position) => {
    section.run(id, "screen", "active");
    sql.prepare(`INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position)
      SELECT 1, id, ? FROM leadgen_sections WHERE public_id = ?`).run(position, id);
  });
  section.run(header.section, "header", "active");
  section.run(popup, "popup", "active");
  section.run("lgs_archived", "header", "archived");
  section.run("lgs_library", "screen", "active");
});

afterEach(() => {
  vi.restoreAllMocks();
  sql.close();
});

function save(area: string, value: unknown) {
  sql.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, ?, ?)
    ON CONFLICT (quote_id, area) DO UPDATE SET json = excluded.json`).run(area, JSON.stringify(value));
}

async function resolve() {
  const resolved = await resolveActivatedFunnelByVariant(bindings, site, variant);
  if (!resolved) throw new Error("Expected an active variant");
  return resolved;
}

it("resolves a header alone without changing the ordered screens or page plan", async () => {
  const before = await resolve();
  save("header", header);
  const prepare = vi.spyOn(bindings.DB, "prepare");
  const resolved = await resolve();
  expect(prepare).toHaveBeenCalledTimes(2); // Variant bundle and header only.
  expect(resolved.dyn?.quote).toEqual({ header });
  expect(resolved.header).toMatchObject([{ section: { public_id: header.section, display_mode: "header" } }]);
  expect(resolved.header![0]!.section).not.toHaveProperty("continue_timing_json");
  expect(resolved.header![0]!.section).not.toHaveProperty("dyn_json");
  expect(resolved).not.toHaveProperty("popups");
  expect(resolved.sections).toStrictEqual(before.sections);
  expect(resolved.pages).toStrictEqual(before.pages);
  const plan = resolvePagePlan(resolved.pages!, { hour: 12, weekday: 1 }, "test");
  expect(plan.winners.map(winner => winner.section_public_id)).toEqual(screens);
});

it("keeps the pop-up position and applies quote part looks to screens, header and pop-up", async () => {
  save("header", header);
  save("popups", { rules: [{ id: "manual", popup, trigger: { kind: "manual" } }] });
  save("part_looks", { "part-text": { "design_overrides.featureColor": "accent" } });
  const resolved = await resolveActivatedFunnel(bindings, { site_id: site });
  if (!resolved) throw new Error("Expected an active quote");
  expect(resolved.sections.map(row => row.section.public_id)).toEqual(screens);
  expect(resolved.popups).toMatchObject([{ position: screens.length, section: { public_id: popup } }]);
  expect(resolved.header).toMatchObject([{ section: { public_id: header.section } }]);
  for (const { section } of [...resolved.sections, ...resolved.header!, ...resolved.popups!]) {
    expect(JSON.parse(section.content_json).components[0].design_overrides.featureColor).toBe("accent");
  }
});

it("ignores inactive, missing and wrong-mode references without treating them as pop-ups", async () => {
  for (const section of ["lgs_archived", "lgs_missing", "lgs_library", popup]) {
    save("header", { ...header, section });
    const resolved = await resolve();
    expect(resolved, section).not.toHaveProperty("header");
    expect(resolved, section).not.toHaveProperty("popups");
    expect(resolved.sections.map(row => row.section.public_id)).toEqual(screens);
  }
});

it("does no extra lookup and omits header when the area is unset or unregistered", async () => {
  const prepare = vi.spyOn(bindings.DB, "prepare");
  const plain = await resolve();
  expect(plain).not.toHaveProperty("header");
  expect(prepare).toHaveBeenCalledTimes(1);

  save("header", header);
  const otherAreas = registry.dynQuoteAreas().filter(def => def.area !== "header");
  vi.spyOn(registry, "dynQuoteAreas").mockReturnValue(otherAreas);
  prepare.mockClear();
  expect(await resolve()).toStrictEqual(plain);
  expect(prepare).toHaveBeenCalledTimes(1);
});
