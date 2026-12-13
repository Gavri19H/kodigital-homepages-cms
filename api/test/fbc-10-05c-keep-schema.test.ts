import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import type { LeadgenSectionAnswerMapApi, LeadgenSectionAnswerMapRow } from "../src/admin/leadgen/db-types";
import admin from "../src/admin/router";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
const hasCopy = existsSync(liveCopy);
const publicId = "lgs_01KY2977W4KZ5C88DZ6G7ZGHVM";
const route = "/api/admin/leadgen/sections/" + publicId;
type MapRow = LeadgenSectionAnswerMapRow & { send_as: string | null };
type StudioMap = Omit<LeadgenSectionAnswerMapApi, "id" | "public_id"> & {
  id?: number; public_id?: string; send_as?: string | null;
};
type Studio = {
  state: {
    answer_maps: StudioMap[]; selected_offers: number[];
    content: { components: { type: string; props: Record<string, unknown> }[] };
  };
  collect(): { answer_maps: StudioMap[]; selected_offers: number[] };
  ready(): boolean;
};

// Run the real page's bootstrap, offer data and save collector, as in the
// L10-05b sweep. All page and API requests go to the in-process admin router.
async function openStudio(db: SqliteDb) {
  const path = "/admin/leadgen/sections/" + publicId + "/edit?inspector=1";
  const document = miniDocument(await page(db, path));
  const offers = await call(db, "GET", route + "/offers");
  expect(offers.status).toBe(200);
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
  const served = document.querySelectorAll("script").at(-1)!.textContent;
  const start = served.indexOf("(function () {\n  var dataEl = document.getElementById('lg-section-data')");
  const marker = "  var ROLE_VALUES =";
  const palette = served.match(/^  var CHOICE_EMOJI_PALETTE = .*;$/m);
  if (start < 0 || !served.includes(marker, start) || !palette) throw new Error("Missing Studio bootstrap");
  const errors = vi.fn();
  const bindings = env(db);
  const studio = runInNewContext(served.slice(start).replace(marker, `
    ${palette[0]}
    currentInspectorTab = 'content';
    applyContinueModeEligibility();
    selectedQuestionId = findDefaultSelectionId();
    scopeState = selectedQuestionId ? 'component' : 'section';
    providerBaseline = {};
    walkTree(state.content.components, 1, snapshotProviderValues);
    undoStack = []; redoStack = []; answerKeyRepairs = {};
    offersData = loadedOffers;
    repairStaleAnswerKeys();
    return { state: state, ready: function () { return !hasSectionGroups || dynSectionReady; },
      collect: function () { fillNewChoicesOnLists(); return collectSection(); } };
  ` + marker), {
    document, loadedOffers: offers.json, window: { document, location: new URL(path, "https://studio.test") }, URLSearchParams,
    Event, MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
    console: { error: errors }, fetch: (url: string, init?: RequestInit) => admin.request(url, init, bindings),
  }) as Studio;
  await vi.waitFor(() => { expect(errors).not.toHaveBeenCalled(); expect(studio.ready()).toBe(true); }, { interval: 1 });
  return { document, state: studio.state, collect() {
    const body = studio.collect();
    expect(errors).not.toHaveBeenCalled();
    return body;
  } };
}

function rows(db: SqliteDb) {
  return {
    maps: db.prepare("SELECT * FROM leadgen_section_answer_maps WHERE section_id = 17 ORDER BY id").all() as MapRow[],
    offers: db.prepare("SELECT rowid, * FROM leadgen_section_available_offers WHERE section_id = 17 ORDER BY offer_id").all(),
    section: db.prepare(`SELECT headline_text, content_json, content_html, content_version, section_mapping_version
      FROM leadgen_sections WHERE id = 17 AND public_id = ?`).get(publicId) as {
      headline_text: string; content_json: string; content_html: string; content_version: number; section_mapping_version: number;
    },
    variants: db.prepare("SELECT id, content_version FROM leadgen_funnel_variants ORDER BY id").all() as
      { id: number; content_version: number }[],
  };
}

describe.skipIf(!hasCopy && process.env.REQUIRE_LIVE_COPY !== "1")("contract C22, L10-05c — edit live-copy section 17", () => {
  let sql: string;
  let db: SqliteDb & Pick<DatabaseSync, "exec" | "function">;
  let before: ReturnType<typeof rows>;
  let writes: string[];
  beforeAll(() => {
    if (!hasCopy) throw new Error("REQUIRE_LIVE_COPY=1 requires " + fileURLToPath(liveCopy));
    sql = snapshotToSql(fileURLToPath(liveCopy));
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  });
  beforeEach(() => {
    db = createDb() as typeof db;
    db.exec("PRAGMA foreign_keys = ON; BEGIN");
    db.exec(sql);
    db.exec("COMMIT");
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    before = rows(db);
    expect(before.maps).toHaveLength(5);
    expect(before.maps.filter(row => row.offer_id === 15).map(row => row.payload_schema_id)).toEqual([226, 226]);

    // Observe physical writes too. Re-inserting an identical available-offer
    // row could otherwise pass a snapshot of its composite primary key.
    writes = [];
    db.function("record_index_write", (table, operation, id) => {
      writes.push(`${table} ${operation} ${id}`);
      return null;
    });
    for (const [table, key] of [["answer_maps", "id"], ["available_offers", "offer_id"]]) {
      for (const op of ["INSERT", "UPDATE", "DELETE"]) {
        const row = op === "DELETE" ? "OLD" : "NEW";
        db.exec(`CREATE TEMP TRIGGER watch_${table}_${op} AFTER ${op} ON leadgen_section_${table}
          BEGIN SELECT record_index_write('${table}', '${op}', ${row}.${key}); END`);
      }
    }
  });
  afterEach(() => db?.close());
  afterAll(() => vi.unstubAllGlobals());

  async function save(body: unknown, sectionContentBump = 0) {
    const res = await call(db, "PATCH", route, body);
    expect(res.status, JSON.stringify(res.json.fields)).toBe(200);
    const after = rows(db);
    expect(after.section.content_version).toBe(before.section.content_version + sectionContentBump);
    expect(after.section.section_mapping_version).toBe(before.section.section_mapping_version + 1);
    const placements = db.prepare("SELECT variant_id FROM leadgen_funnel_variant_sections WHERE section_id = 17")
      .all() as { variant_id: number }[];
    const consumers = new Set(placements.map(row => row.variant_id));
    expect(consumers.size).toBe(3);
    expect(after.variants).toEqual(before.variants.map(row => ({
      ...row, content_version: row.content_version + Number(consumers.has(row.id)),
    })));
    return after;
  }

  it("saves just the headline and renders it without writing any map or available offer", async () => {
    const studio = await openStudio(db);
    const headline = "Which industry best describes your company?";
    studio.document.getElementById("lg-section-headline")!.value = headline;
    const body = studio.collect();
    const after = await save(body);
    expect(after.section.headline_text).toBe(headline);
    expect(after.section.content_html).toContain(headline);
    expect(after.section.content_json).toBe(before.section.content_json);
    expect(after.maps).toEqual(before.maps);
    expect(after.offers).toEqual(before.offers);
    expect(writes).toEqual([]);

    const changes = db.prepare("SELECT total_changes() AS n");
    const once = changes.get();
    expect((await call(db, "PATCH", route, body)).status).toBe(200);
    expect(changes.get()).toEqual(once);
  });

  it("writes only the reviewed send_as edit on offer 10", async () => {
    const studio = await openStudio(db);
    const map = studio.state.answer_maps.find(row => row.offer_id === 10)!;
    map.send_as = "id";
    const after = await save(studio.collect());
    expect(after.maps).toEqual(before.maps.map(row => row.id === map.id ? { ...row, send_as: "id" } : row));
    expect(after.offers).toEqual(before.offers);
    expect(writes).toEqual([`answer_maps UPDATE ${map.id}`]);
  });

  it.each(["fallback_value", "send_as"] as const)("rebinds only the edited %s map on offer 15 and keeps its priority", async key => {
    const studio = await openStudio(db);
    const map = studio.state.answer_maps.find(row => row.offer_id === 15)!;
    const value = key === "send_as" ? "id" : "Other industry";
    map[key] = value;
    const current = db.prepare(`SELECT s.id, s.public_id FROM leadgen_offer_payload_schemas s
      JOIN leadgen_offers o ON o.active_payload_schema_id = s.id WHERE o.id = 15`).get() as { id: number; public_id: string };
    expect(current.id).toBe(233);
    const after = await save(studio.collect());
    expect(after.maps).toEqual(before.maps.map(row => row.id === map.id ? {
      ...row, [key]: value, payload_schema_id: current.id, payload_schema_public_id: current.public_id,
    } : row));
    expect(after.offers).toEqual(before.offers);
    expect(writes).toEqual([`answer_maps UPDATE ${map.id}`]);
  });

  it("bumps the section content version once for an edited button label", async () => {
    const studio = await openStudio(db);
    const label = "Continue to the next question";
    studio.state.content.components.find(node => node.type === "ContinueButton")!.props.label = label;
    const after = await save(studio.collect(), 1);
    expect(after.section.content_json).toContain(label);
    expect(after.section.content_html).toContain(label);
    expect(after.maps).toEqual(before.maps);
    expect(after.offers).toEqual(before.offers);
    expect(writes).toEqual([]);
  });

  it("matches id-less Studio maps by their authored inputs across a change in list order", async () => {
    const studio = await openStudio(db);
    const target = before.maps.find(row => row.offer_id === 10)!;
    for (const map of studio.state.answer_maps) {
      if (map.id === target.id) map.fallback_value = "Other industry";
      delete map.id;
      delete map.public_id;
    }
    studio.state.answer_maps.reverse();
    const after = await save(studio.collect());
    expect(after.maps).toEqual(before.maps.map(row => row.id === target.id ? { ...row, fallback_value: "Other industry" } : row));
    expect(after.offers).toEqual(before.offers);
    expect(writes).toEqual([`answer_maps UPDATE ${target.id}`]);
  });

  it("keeps every surviving row when one competing map is removed and an unmapped offer is added", async () => {
    const studio = await openStudio(db);
    const index = studio.state.answer_maps.findIndex(row => row.offer_id === 15);
    const [removed] = studio.state.answer_maps.splice(index, 1);
    studio.state.selected_offers.push(13);
    const after = await save(studio.collect());
    expect(after.maps).toEqual(before.maps.filter(row => row.id !== removed!.id));
    expect(after.offers).toHaveLength(before.offers.length + 1);
    expect(after.offers).toEqual(expect.arrayContaining([
      ...before.offers, expect.objectContaining({ offer_id: 13, selected: 1, mapping_state: "selected" }),
    ]));
    expect(writes.sort()).toEqual([`answer_maps DELETE ${removed!.id}`, "available_offers INSERT 13"]);
  });
});
