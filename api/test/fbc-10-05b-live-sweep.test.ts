import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { compileFunction, runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { require as requireTypeScript } from "tsx/cjs/api";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import type { LeadgenSectionAnswerMapApi } from "../src/admin/leadgen/db-types";
import { patchSectionHandler } from "../src/admin/leadgen/sections-handlers";
import admin from "../src/admin/router";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.mock("../src/admin/leadgen/sections-handlers", { spy: true });

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
const hasLiveCopy = existsSync(liveCopy);
const skip = !hasLiveCopy && process.env.REQUIRE_LIVE_COPY !== "1";
if (skip) console.warn(`Skipping section save sweep because the live copy is missing at ${fileURLToPath(liveCopy)}`);
type SectionId = { id: number; public_id: string };
const sections: SectionId[] = hasLiveCopy
  ? JSON.parse(readFileSync(new URL("leadgen_sections.json", liveCopy), "utf8")).map(({ id, public_id }: SectionId) => ({ id, public_id }))
  : [];

// Same historical-handler seam as fbc-10-05-no-change-save. Only the PATCH
// export is replaced for the reference request, on the actual mounted route.
function historicalPatch(): typeof patchSectionHandler {
  const file = new URL("../src/admin/leadgen/sections-handlers.ts", import.meta.url);
  const source = execFileSync("git", ["show", "a1019481:api/src/admin/leadgen/sections-handlers.ts"], {
    cwd: new URL(".", file), encoding: "utf8",
  });
  const { code } = transformSync(source, { loader: "ts", format: "cjs", target: "es2022" });
  const baseline = { exports: {} as typeof import("../src/admin/leadgen/sections-handlers") };
  compileFunction(code, ["module", "require"], { filename: fileURLToPath(file) })(
    baseline, (id: string) => requireTypeScript(id, file),
  );
  return baseline.exports.patchSectionHandler;
}

function seed(sql: string) {
  const db = createDb() as SqliteDb & Pick<DatabaseSync, "exec">;
  // D1 imports in a transaction. Its deferred foreign keys admit the
  // quote/funnel cycle and cascade deletes of replaced migration defaults.
  db.exec("PRAGMA foreign_keys = ON; BEGIN");
  db.exec(sql);
  db.exec("COMMIT");
  expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  const bindings = env(db);
  // Like edge-purge-leadgen-content.test.ts, return the rows from D1's batch
  // (the shared adapter uses run(), which discards the consumer IDs).
  bindings.DB.batch = async <T>(statements: D1PreparedStatement[]) => {
    db.exec("SAVEPOINT d1_batch");
    try {
      const results: D1Result<T>[] = [];
      for (const stmt of statements) {
        const result = await stmt.all<T>();
        const meta = db.prepare("SELECT changes() AS changes, last_insert_rowid() AS last_row_id").get() as
          Pick<D1Meta, "changes" | "last_row_id">;
        results.push({ ...result, meta: { ...result.meta, ...meta } });
      }
      db.exec("RELEASE d1_batch");
      return results;
    } catch (error) {
      db.exec("ROLLBACK TO d1_batch; RELEASE d1_batch");
      throw error;
    }
  };
  const purgeTags = vi.fn(async (_tags: string[]) => ({ success: true, errors: [] }));
  async function patch(publicId: string, body: unknown) {
    const background: Promise<unknown>[] = [];
    const result = await admin.request("/api/admin/leadgen/sections/" + publicId, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }, bindings, {
      waitUntil: task => { background.push(task); }, passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags } },
    });
    await Promise.all(background);
    return { status: result.status, json: await result.json() as Record<string, unknown> };
  }
  return { db, bindings, patch, purgeTags };
}
type Fixture = ReturnType<typeof seed>;

type StudioBody = { headline_text: string; answer_maps: LeadgenSectionAnswerMapApi[]; selected_offers: number[] };
async function openStudio(fixture: Fixture, publicId: string, inspector = false) {
  const path = "/admin/leadgen/sections/" + publicId + "/edit" + (inspector ? "?inspector=2" : "?inspector=1");
  const response = await admin.request(path, {}, fixture.bindings);
  expect(response.status, path).toBe(200);
  const offers = await admin.request("/api/admin/leadgen/sections/" + publicId + "/offers", {}, fixture.bindings);
  expect(offers.status).toBe(200);
  const document = miniDocument(await response.text());
  if (inspector) expect(document.querySelector("[data-insp-root]")).not.toBeNull();
  // The registered variable pickers insert their buttons after the SSR fields.
  // Supply the same native field operations as dyn-l1-studio.test.ts.
  function insertAdjacentElement(this: MiniNode, position: string, sibling: MiniNode) {
    expect(position).toBe("afterend");
    const parent = this.parentNode!;
    sibling.parentNode?.removeChild(sibling);
    sibling.parentNode = parent;
    parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, sibling);
    return sibling;
  }
  for (const field of document.querySelectorAll("input,textarea")) {
    Object.assign(field, { insertAdjacentElement,
      getClientRects: () => field.closest("[hidden]") ? [] : [field.getBoundingClientRect()] });
  }
  const createElement = document.createElement;
  document.createElement = tag => Object.assign(createElement(tag), { insertAdjacentElement });
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  // The GET detail goes into the SSR controls and state in ui-sections.ts:626–670, 782–794.
  // As in dyn-g-x2-studio-save.test.ts, run the served island through its bootstrap.
  // Invoke its first-paint selection/eligibility and provider-value snapshot
  // (ui-section-studio.ts:20859–20908), the offers panel's answer-key repair
  // (:19778–19783, :19804–19822), and its save collector (:20351–20468, :20739–20746).
  const start = script.indexOf("(function () {\n  var dataEl = document.getElementById('lg-section-data')");
  // L9b-10 URL at load; select after the island's initialisers (L10-INT3-1)
  const firstPaint = script.indexOf("  // --- first paint", start);
  if (start < 0 || firstPaint < 0) throw new Error("Missing Studio save bootstrap");
  const errors: unknown[][] = [];
  // FULL-X11: the new editor's widget chunk file runs first, as in the browser (it also fills #lg-inspector-bootstrap).
  const chunk = inspector ? await servedWidgetChunk(document, fixture.bindings) + "\n;" : "";
  const studio = runInNewContext(chunk + script.slice(start, firstPaint) + `
    applyContinueModeEligibility();
    selectedQuestionId = findDefaultSelectionId();
    scopeState = selectedQuestionId ? 'component' : 'section';
    if (typeof inspectorApi !== 'undefined' && inspectorApi.select) inspectorApi.select(selectedNode());
    walkTree(state.content.components, 1, snapshotProviderValues);
    offersData = loadedOffers;
    repairStaleAnswerKeys();
    return {
      state: state,
      ready: function () { return !hasSectionGroups || dynSectionReady; },
      collect: function () { fillNewChoicesOnLists(); return collectSection(); }
    };
  }());`, {
    document, loadedOffers: await offers.json(), window: { document, location: new URL(path, "https://studio.test"), addEventListener() {} },
    URL, URLSearchParams, setTimeout() {}, clearTimeout() {},
    Event, MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
    console: { error: (...args: unknown[]) => { errors.push(args.map(String)); } },
    fetch: (url: string, init?: RequestInit) => admin.request(url, init, fixture.bindings),
  }) as { state: StudioBody; ready(): boolean; collect(): StudioBody };
  await vi.waitFor(() => { expect(errors).toEqual([]); expect(studio.ready()).toBe(true); }, { interval: 1 });
  return { document, state: studio.state, collect() {
    const body = studio.collect();
    expect(errors).toEqual([]);
    return body;
  } };
}

// Fingerprint SELECT * in row order for each table. A failure names the table
// without dumping captured config. total_changes() also detects identical UPDATEs
// and any intermediate delete/reinsert that could leave the same final rows.
function storedState(db: SqliteDb) {
  const tables = db.prepare(`SELECT name FROM sqlite_schema WHERE type = 'table'
    AND (name GLOB 'leadgen_*' OR name IN ('sites', 'cache_purge_log')) ORDER BY name`).all() as { name: string }[];
  return Object.fromEntries(tables.map(({ name }) => {
    const rows = db.prepare(`SELECT * FROM "${name.replaceAll('"', '""')}" ORDER BY rowid`).all();
    return [name, createHash("sha256").update(JSON.stringify(rows)).digest("hex")];
  }));
}

function editEffects(db: SqliteDb, id: number) {
  return {
    section: db.prepare(`SELECT content_version, section_mapping_version, headline_text, content_json, content_html
      FROM leadgen_sections WHERE id = ?`).get(id) as { section_mapping_version: number; headline_text: string; content_html: string },
    maps: db.prepare(`SELECT m.id, m.offer_id, m.offer_payload_field_path, m.output_value_map_json, m.payload_schema_id,
      m.payload_schema_public_id, o.active_payload_schema_id FROM leadgen_section_answer_maps m
      JOIN leadgen_offers o ON o.id = m.offer_id WHERE m.section_id = ? ORDER BY m.id`).all(id) as {
      offer_id: number; output_value_map_json: string | null; payload_schema_id: number; active_payload_schema_id: number;
    }[],
    offers: db.prepare("SELECT * FROM leadgen_section_available_offers WHERE section_id = ? ORDER BY offer_id").all(id),
    variants: db.prepare("SELECT id, content_version FROM leadgen_funnel_variants ORDER BY id").all(),
    sites: db.prepare("SELECT id, content_version FROM sites ORDER BY id").all(),
    purges: db.prepare(`SELECT site_id, action, status, dry_run, json_extract(payload, '$.tags') AS tags,
      json_extract(payload, '$.reason') AS reason FROM cache_purge_log ORDER BY id`).all(),
  };
}

describe.skipIf(skip)("contract C22, L10-05b — Studio saves on the W0 live copy", () => {
  let current: Fixture;
  let baseline: Fixture;
  let original: typeof patchSectionHandler;
  let before: ReturnType<typeof storedState>;
  beforeAll(() => {
    if (!hasLiveCopy) throw new Error(`REQUIRE_LIVE_COPY=1 requires the live copy at ${fileURLToPath(liveCopy)}`);
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    const sql = snapshotToSql(fileURLToPath(liveCopy));
    current = seed(sql);
    baseline = seed(sql);
    original = historicalPatch();
    expect(current.db.prepare("SELECT id, public_id FROM leadgen_sections ORDER BY id").all())
      .toEqual([...sections].sort((a, b) => a.id - b.id));
    expect(sections).toHaveLength(64);
    before = storedState(current.db);
  });
  beforeEach(() => {
    for (const fixture of [current, baseline]) {
      fixture.db.exec("SAVEPOINT section_case");
      fixture.purgeTags.mockClear();
    }
  });
  afterEach(() => {
    for (const fixture of [current, baseline]) fixture?.db.exec("ROLLBACK TO section_case; RELEASE section_case");
  });
  afterAll(() => {
    current?.db.close();
    baseline?.db.close();
    vi.unstubAllGlobals();
  });

  it.each(sections)("preserves every row for an untouched save of section $id ($public_id)", async ({ id, public_id }) => {
    const body = (await openStudio(current, public_id)).collect();
    const writes = current.db.prepare("SELECT total_changes() AS writes");
    const initial = writes.get();
    const result = await current.patch(public_id, body);
    expect(storedState(current.db)).toEqual(before);
    expect(writes.get()).toEqual(initial);
    expect(current.purgeTags).not.toHaveBeenCalled();

    const baseWrites = baseline.db.prepare("SELECT total_changes() AS writes");
    const baseInitial = baseWrites.get();
    vi.mocked(patchSectionHandler).mockImplementationOnce(original);
    const atBase = await baseline.patch(public_id, body);
    if ([3, 4, 6, 7, 8, 9, 10].includes(id)) {
      expect(atBase.status).toBe(400);
      expect(baseWrites.get()).toEqual(baseInitial);
      expect(atBase.json).toMatchObject({ error: "Validation failed", fields: { "selected_offers.12": expect.any(String) } });
      // contract R-N4, L10-35: the retained paused mapping now saves with a row warning.
      expect(result.status, JSON.stringify(result.json.fields)).toBe(200);
      const index = body.answer_maps.findIndex(map => map.offer_id === 12);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(result.json.problems).toContainEqual({
        path: `answer_maps[${index}].offer_id`, scope: "mapping", severity: "warning",
        message: "This offer is paused — it receives nothing until you turn it back on.",
      });
    } else {
      expect(atBase.status, JSON.stringify(atBase.json.fields)).toBe(200);
      expect(result.status, JSON.stringify(result.json.fields)).toBe(200);
      expect(atBase.json.section_mapping_version).toBe(Number(result.json.section_mapping_version) + 1);
    }
  });

  it.each(["headline", "answer map", "offer"] as const)("saves a changed %s with the a1019481 version bumps and preserves untouched maps", async kind => {
    // s13 has two placed variants and a stored map pinned to offer 15's older schema.
    const { id, public_id } = sections.find(section => section.id === 13)!;
    const studio = await openStudio(current, public_id);
    const headline = "How long has your company operated?";
    if (kind === "headline") studio.document.getElementById("lg-section-headline")!.value = headline;
    if (kind === "answer map") {
      const map = studio.state.answer_maps.find(row => row.offer_id === 10)!;
      map.output_value_map!["0"] = "Less than six months";
    }
    if (kind === "offer") {
      expect(studio.state.selected_offers).not.toContain(13);
      studio.state.selected_offers.push(13);
    }
    const body = studio.collect();
    const initial = editEffects(current.db, id);
    const oldPin = initial.maps.find(row => row.offer_id === 15)!;
    expect(oldPin.payload_schema_id).not.toBe(oldPin.active_payload_schema_id);
    vi.mocked(patchSectionHandler).mockImplementationOnce(original);
    const atBase = await baseline.patch(public_id, body);
    expect(atBase.status, JSON.stringify(atBase.json.fields)).toBe(200);
    const result = await current.patch(public_id, body);
    expect(result.status, JSON.stringify(result.json.fields)).toBe(200);
    const saved = editEffects(current.db, id);
    // contract C22, L10-05c: compare the original cache and content effects,
    // and compare untouched bindings to their own pre-save rows.
    const { maps: baseMaps, ...baseEffects } = editEffects(baseline.db, id);
    const { maps, ...effects } = saved;
    expect(effects).toEqual(baseEffects);
    expect(maps).toHaveLength(baseMaps.length);
    const untouched = (row: typeof maps[number]) => kind !== "answer map" || row.offer_id !== 10;
    expect(maps.filter(untouched)).toEqual(initial.maps.filter(untouched));
    expect(maps.find(row => row.offer_id === 15)).toEqual(oldPin);
    expect(saved.section.section_mapping_version).toBe(initial.section.section_mapping_version + 1);
    expect(saved.variants).not.toEqual(initial.variants);
    expect(saved.purges.length).toBeGreaterThan(initial.purges.length);
    expect(current.purgeTags.mock.calls).toEqual(baseline.purgeTags.mock.calls);
    if (kind === "headline") expect(saved.section.content_html).toContain(headline);
    if (kind === "answer map") expect(JSON.parse(saved.maps.find(row => row.offer_id === 10)!.output_value_map_json!))
      .toMatchObject({ "0": "Less than six months" });
    if (kind === "offer") expect(saved.offers).toContainEqual(expect.objectContaining({ offer_id: 13, selected: 1 }));
  });

  it("preserves the older pin when the untouched section is opened with inspector=2", async () => {
    const { public_id } = sections.find(section => section.id === 13)!;
    const classicBody = (await openStudio(current, public_id)).collect();
    const inspectorBody = (await openStudio(current, public_id, true)).collect();
    // sameSectionValues treats these defaults as unset. Even on a write, parseDynamicSectionFields
    // stores all three as NULL and the public resolver's omitUnsetDynamicSectionColumns drops them.
    const defaults = { dyn: {}, display_mode: "screen", continue_timing: null };
    for (const key of Object.keys(defaults)) expect(classicBody).not.toHaveProperty(key);
    // Both collectors run in separate VM contexts. Compare their own keys and values in one realm.
    expect(structuredClone(inspectorBody)).toStrictEqual(structuredClone({ ...classicBody, ...defaults }));
    const writes = current.db.prepare("SELECT total_changes() AS writes");
    const initial = writes.get();
    const result = await current.patch(public_id, inspectorBody);
    expect(result.status, JSON.stringify(result.json.fields)).toBe(200);
    expect(writes.get()).toEqual(initial);
    expect(storedState(current.db)).toEqual(before);
    expect(current.purgeTags).not.toHaveBeenCalled();
  }, 30_000); // This case initializes both complete Studio panels in the mini DOM.
});
