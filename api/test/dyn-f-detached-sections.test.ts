import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { loadPreparedFunnelBundle } from "../src/public/leadgen/bundle";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynQuoteArea, type DynQuoteAreaDef,
} from "../src/public/leadgen/dynamic/registry";
import { resolveActivatedFunnel, resolveActivatedFunnelByVariant, resolvePagePlan } from "../src/public/leadgen/resolver";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { parseHtml } from "./helpers/mini-dom";
import { addSite, createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const siteId = "detached";
const host = siteId + ".example";
const variant = mintPublicId("funnel_variant");
const screen1 = mintPublicId("section", 1);
const screen2 = mintPublicId("section", 2);
const popupA = mintPublicId("section", 3);
const popupB = mintPublicId("section", 4);
const libraryScreen = mintPublicId("section", 5);
const archived = mintPublicId("section", 6);

// Stored settings are IDs. The hook consumes the projected rules.
const area: DynQuoteAreaDef = {
  lane: "f", area: "test-popups", packs: [], validate: () => [],
  project: ids => Array.isArray(ids) && ids.length > 0 ? { rules: ids.map(popup => ({ popup })) } : undefined,
  sections: projected => (projected as { rules: { popup: string }[] }).rules.map(rule => rule.popup),
};

let sql: SqliteDb;
let env: Env;

beforeEach(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  sql = createDb();
  addSite(sql, siteId, "Detached", "health");
  // Render cold responses on both sides of byte and query-count comparisons.
  env = { ...sqliteEnv(sql), CACHE: makeKvStub().kv, EDGE_INNER: "1" };
  const db = env.DB;
  await db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").bind(siteId, host).run();
  await db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (1, ?, 'Life', 'quote_funnel', '["life"]', 'active')`).bind(mintPublicId("quote")).run();
  await db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, 1, 1, 'life')")
    .bind(siteId).run();
  await db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, frame_config_json)
    VALUES (1, ?, 1, 'Life', 'active', ?)`).bind(mintPublicId("funnel"),
      JSON.stringify({ version: 1, template: "centered", progress: { style: "numbered" } })).run();
  await db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, ?, 1)").bind(variant).run();
  const section = db.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
    VALUES (?1, ?2, 'quote_funnel', 'life', ?2, '{"components":[]}', ?3, ?4)`);
  for (const [id, name, mode, status] of [
    [screen1, "S1", null, "active"], [screen2, "S2", null, "active"],
    [popupA, "A", "popup", "active"], [popupB, "B", "popup", "active"],
    [libraryScreen, "Library screen", "screen", "active"], [archived, "Archived", "popup", "archived"],
  ] as const) {
    await section.bind(id, name, mode, status).run();
  }
  const place = db.prepare(`INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position)
    SELECT 1, id, ? FROM leadgen_sections WHERE public_id = ?`);
  await place.bind(0, screen1).run();
  await place.bind(1, screen2).run();
});

afterEach(() => {
  sql.close();
  __resetDynamicRegistryForTests();
  vi.restoreAllMocks();
});

async function saveRules(...ids: string[]) {
  await env.DB.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, ?, ?)
    ON CONFLICT (quote_id, area) DO UPDATE SET json = excluded.json`).bind(area.area, JSON.stringify(ids)).run();
}

async function resolve(entry: "quote" | "variant" = "variant") {
  const resolved = entry === "quote"
    ? await resolveActivatedFunnel(env, { site_id: siteId, quote_slug: "life" })
    : await resolveActivatedFunnelByVariant(env, siteId, variant);
  if (!resolved) throw new Error("Expected an active funnel");
  return resolved;
}

async function getBody(path: string) {
  const response = await leadgenPublicRouter.request("https://" + host + path, { headers: { Cookie: "ko_sid=test" } }, env);
  expect(response.status).toBe(200);
  return response.text();
}

describe("detached pop-ups", () => {
  beforeEach(() => registerDynQuoteArea(area));

  it.each(["quote", "variant"] as const)("keeps first-reference order outside the %s page plan and hash", async entry => {
    const prepare = vi.spyOn(env.DB, "prepare");
    const plain = await resolve(entry);
    const plainReads = prepare.mock.calls.length;
    await saveRules(popupB, popupA, popupB);
    prepare.mockClear();
    const resolved = await resolve(entry);
    expect(prepare).toHaveBeenCalledTimes(plainReads + 1);
    expect(resolved.sections).toStrictEqual(plain.sections);
    expect(resolved.pages).toStrictEqual(plain.pages);
    expect(resolved.popups?.map(({ position, section }) => [position, section.public_id])).toEqual([[2, popupB], [3, popupA]]);
    for (const { section } of resolved.popups!) {
      expect(section).not.toHaveProperty("continue_timing_json");
      expect(section).not.toHaveProperty("dyn_json");
    }
    const plan = resolvePagePlan(resolved.pages!, { hour: 12, weekday: 1 }, "test");
    expect(plan.winners.map(winner => winner.section_public_id)).toEqual([screen1, screen2]);
    const design = getFunnelDesign(resolved.variant.funnel_design_id);
    const config = buildPublicConfig(resolved, design);
    expect(config.section_order_hash).toBe(buildPublicConfig(plain, design).section_order_hash);
    expect(config.sections.map(s => [s.section_public_id, s.section_index, s.display_mode])).toEqual([
      [screen1, 0, undefined], [screen2, 1, undefined], [popupB, 2, "popup"], [popupA, 3, "popup"],
    ]);
  });

  it("skips screen-mode, archived, missing and already-placed pop-ups", async () => {
    await env.DB.prepare("UPDATE leadgen_sections SET display_mode = 'popup' WHERE public_id = ?").bind(screen2).run();
    const excluded = [libraryScreen, archived, mintPublicId("section"), screen2];
    await saveRules(...excluded, popupA);
    expect((await resolve()).popups?.map(row => row.section.public_id)).toEqual([popupA]);
    await saveRules(...excluded);
    const resolved = await resolve();
    expect(resolved).not.toHaveProperty("popups");
    expect(resolved.sections.map(row => row.section.public_id)).toEqual([screen1, screen2]);
  });

  it("skips the lookup when there are no placed screens", async () => {
    await env.DB.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE variant_id = ?").bind(1).run();
    const prepare = vi.spyOn(env.DB, "prepare");
    await resolve();
    const plainReads = prepare.mock.calls.length;
    await saveRules(popupA);
    prepare.mockClear();
    const resolved = await resolve();
    expect(prepare).toHaveBeenCalledTimes(plainReads);
    expect(resolved.sections).toEqual([]);
    expect(resolved).not.toHaveProperty("popups");
  });

  it("serves the placed screens if the pop-up lookup fails", async () => {
    await saveRules(popupA);
    const prepare = env.DB.prepare.bind(env.DB);
    const lookup = vi.spyOn(env.DB, "prepare").mockImplementation(query => {
      if (query.includes("s.display_mode = 'popup'")) throw new Error("Pop-up lookup unavailable");
      return prepare(query);
    });
    const resolved = await resolve("quote");
    expect(lookup.mock.results.filter(result => result.type === "throw")).toHaveLength(1);
    expect(resolved.sections.map(row => row.section.public_id)).toEqual([screen1, screen2]);
    expect(resolved).not.toHaveProperty("popups");
  });

  it("renders pop-ups hidden after the screens and counts two steps on first paint", async () => {
    await saveRules(popupB, popupA, popupB);
    const doc = parseHtml(await getBody("/lg/life"));
    expect(doc.querySelectorAll("section[data-lg-section]").map(el =>
      [el.getAttribute("data-lg-section-id"), el.getAttribute("data-lg-index"), el.hidden])).toEqual([
      [screen1, "0", false], [screen2, "1", true], [popupB, "2", true], [popupA, "3", true],
    ]);
    expect(doc.querySelector("[data-lg-progress-label]")?.textContent).toBe("Step 1 of 2");
    expect(doc.querySelector("#lg-config")?.textContent).toBe(await getBody("/lg/config/" + variant));
  });

  it("restores detached pop-ups from KV alongside the sections rebuilt from pages", async () => {
    await saveRules(popupB, popupA, popupB);
    const headers = new Headers({ "x-cms-snap-version": "a".repeat(64) });
    const cold = await loadPreparedFunnelBundle(env, headers, siteId, variant);
    expect(cold?.resolved.popups?.map(row => row.section.public_id)).toEqual([popupB, popupA]);
    const prepare = vi.spyOn(env.DB, "prepare");
    const warm = await loadPreparedFunnelBundle(env, headers, siteId, variant);
    expect(prepare).not.toHaveBeenCalled();
    expect(JSON.stringify(warm?.resolved.popups)).toBe(JSON.stringify(cold!.resolved.popups));
    expect(warm?.resolved.sections.map(row => row.section.public_id)).toEqual([screen1, screen2]);
  });
});

it("preserves config JSON, shell HTML and D1 counts with no saved settings or no rules", async () => {
  const prepare = vi.spyOn(env.DB, "prepare");
  const batch = vi.spyOn(env.DB, "batch");
  async function measure(path: string) {
    prepare.mockClear();
    batch.mockClear();
    const body = await getBody(path);
    return { body, prepares: prepare.mock.calls.length, batches: batch.mock.calls.length };
  }
  const configPath = "/lg/config/" + variant;
  const config = await measure(configPath);
  const shell = await measure("/lg/life");
  registerDynQuoteArea(area);
  expect(await measure(configPath)).toStrictEqual(config);
  expect(await measure("/lg/life")).toStrictEqual(shell);
  await saveRules();
  expect(await measure(configPath)).toStrictEqual(config);
  expect(await measure("/lg/life")).toStrictEqual(shell);
  expect(await resolve()).not.toHaveProperty("popups");
});
