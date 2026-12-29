import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import type { LeadgenAuctionRow, LeadgenSectionAnswerMapApi } from "../src/admin/leadgen/db-types";
import admin from "../src/admin/router";
import { loadAuctionBundle } from "../src/public/leadgen/auction/engine";
import type { Problem } from "../src/public/leadgen/designs/theme";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
const sectionsRoute = "/api/admin/leadgen/sections";
const pausedOffer = 12;
const message = "This offer is paused — it receives nothing until you turn it back on.";
const newMapError = "This Offer is paused — a mapping can only send answers to an active Offer. Pick an active Offer, or activate this one.";
const newSelectionError = "offer is paused — only active Offers can be selected";

function warning(path: string): Problem {
  return { path, severity: "warning", scope: "mapping", message };
}

// Run the served Studio's bootstrap and save collector on the SSR form, as in
// the 64-section sweep. Keep its real save-response renderer on the same DOM.
async function openStudio(db: SqliteDb, id: number) {
  const path = "/admin/leadgen/sections/" + id + "/edit?inspector=1";
  const document = miniDocument(await page(db, path));
  const offers = await call(db, "GET", sectionsRoute + "/" + id + "/offers");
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
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  const start = script.indexOf("(function () {\n  var dataEl = document.getElementById('lg-section-data')");
  const marker = "  var ROLE_VALUES =";
  const palette = script.match(/^  var CHOICE_EMOJI_PALETTE = .*;$/m);
  if (start < 0 || !script.includes(marker, start) || !palette) throw new Error("Missing Studio save bootstrap");
  const errors = vi.fn();
  const bindings = env(db);
  const studio = runInNewContext(script.slice(start).replace(marker, `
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
    return {
      ready: function () { return !hasSectionGroups || dynSectionReady; },
      collect: function () { fillNewChoicesOnLists(); return collectSection(); },
      showProblems: renderSaveProblems
    };
  ` + marker), {
    document, loadedOffers: offers.json, window: { document, location: new URL(path, "https://studio.test") },
    URLSearchParams, Event, MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
    console: { error: errors }, fetch: (url: string, init?: RequestInit) => admin.request(url, init, bindings),
  }) as {
    ready(): boolean;
    collect(): { answer_maps: LeadgenSectionAnswerMapApi[] };
    showProblems(problems: Problem[]): void;
  };
  await vi.waitFor(() => { expect(errors).not.toHaveBeenCalled(); expect(studio.ready()).toBe(true); }, { interval: 1 });
  return { document, showProblems: studio.showProblems, collect() {
    const body = studio.collect();
    expect(errors).not.toHaveBeenCalled();
    return body;
  } };
}

describe.skipIf(!existsSync(liveCopy) && process.env.REQUIRE_LIVE_COPY !== "1")("contract R-N4, L10-35 — paused offers", () => {
  let sql: string;
  let db: SqliteDb & Pick<DatabaseSync, "exec">;
  beforeAll(() => {
    if (!existsSync(liveCopy)) throw new Error("REQUIRE_LIVE_COPY=1 requires " + fileURLToPath(liveCopy));
    sql = snapshotToSql(fileURLToPath(liveCopy));
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  });
  beforeEach(() => {
    db = createDb() as typeof db;
    db.exec("PRAGMA foreign_keys = ON; BEGIN");
    db.exec(sql);
    db.exec("COMMIT");
    expect(db.prepare("SELECT status FROM leadgen_offers WHERE id = ?").get(pausedOffer)).toEqual({ status: "paused" });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    db?.close();
  });
  afterAll(() => vi.unstubAllGlobals());

  function section(id: number) {
    return db.prepare("SELECT * FROM leadgen_sections WHERE id = ?").get(id);
  }
  function changes() {
    return db.prepare("SELECT total_changes() AS n").get();
  }
  async function detail(id: number) {
    const response = await call(db, "GET", sectionsRoute + "/" + id);
    expect(response.status).toBe(200);
    return response.json as { public_id: string; answer_maps: LeadgenSectionAnswerMapApi[]; headline_text: string };
  }
  function patch(id: number, body: unknown) {
    return call(db, "PATCH", sectionsRoute + "/" + id, body);
  }

  it.each([3, 4, 6, 7, 8, 9, 10])("saves untouched section %i with a visible mapping warning and zero writes", async id => {
    const studio = await openStudio(db, id);
    const body = studio.collect();
    const expected = body.answer_maps.flatMap((map, index) =>
      map.offer_id === pausedOffer ? [warning(`answer_maps[${index}].offer_id`)] : []);
    expect(expected.length).toBeGreaterThan(0);
    const before = section(id);
    const writes = changes();
    const response = await patch(id, body);
    expect(response.status, JSON.stringify(response.json.fields)).toBe(200);
    expect(section(id)).toEqual(before);
    expect(changes()).toEqual(writes);

    const problems = response.json.problems as Problem[];
    expect(problems.filter(problem => problem.message === message)).toEqual(expected);
    studio.showProblems(problems);
    const box = studio.document.querySelector("[data-studio-save-problems]")!;
    expect(box.hidden).toBe(false);
    expect(box.querySelector("[data-save-problems-summary]")?.textContent).toContain("worth checking:");
    for (const { path } of expected) {
      const row = box.querySelectorAll("button").find(button => button.getAttribute("data-save-problem-path") === path);
      expect(row?.textContent).toBe(message);
    }
  });

  it("saves a Studio headline edit and preserves the paused mapping", async () => {
    const studio = await openStudio(db, 3);
    const headline = "Which option fits your situation?";
    studio.document.getElementById("lg-section-headline")!.value = headline;
    const before = (await detail(3)).answer_maps;
    const response = await patch(3, studio.collect());
    expect(response.status).toBe(200);
    expect(response.json.problems).toContainEqual(warning("answer_maps[0].offer_id"));
    expect(section(3)).toMatchObject({ headline_text: headline, content_html: expect.stringContaining(headline) });
    expect((await detail(3)).answer_maps).toEqual(before);
  });

  it("warns once per retained mapping at its submitted index among active mappings", async () => {
    // Live-copy section 17 has two bindings for offer 15 alongside other offers.
    const maps = (await detail(17)).answer_maps.reverse();
    const expected = maps.flatMap((map, index) => map.offer_id === 15 ? [warning(`answer_maps[${index}].offer_id`)] : []);
    expect(expected).toHaveLength(2);
    db.prepare("UPDATE leadgen_offers SET status = 'paused' WHERE id = 15").run();
    const writes = changes();
    const response = await patch(17, { answer_maps: maps });
    expect(response.status).toBe(200);
    expect((response.json.problems as Problem[]).filter(problem => problem.message === message)).toEqual(expected);
    expect(changes()).toEqual(writes);
  });

  it("accepts an edit to an existing id-less binding and refuses a second copy of the binding", async () => {
    const [stored] = (await detail(3)).answer_maps;
    const { id, public_id, ...binding } = stored!;
    const edited = { ...binding, fallback_value: "Unknown" };
    const response = await patch(3, { answer_maps: [edited] });
    expect(response.status).toBe(200);
    expect(response.json.problems).toContainEqual(warning("answer_maps[0].offer_id"));
    expect((await detail(3)).answer_maps).toMatchObject([{ id, public_id, fallback_value: "Unknown" }]);

    const writes = changes();
    const duplicate = await patch(3, { answer_maps: [edited, edited] });
    expect(duplicate.status).toBe(400);
    expect(duplicate.json.fields).toMatchObject({ "answer_maps[1].offer_id": newMapError });
    expect(changes()).toEqual(writes);
  });

  it("refuses a new destination for a paused mapping even if the submitted row keeps its id", async () => {
    const original = (await detail(3)).answer_maps[0]!;
    const target = (await detail(4)).answer_maps[0]!;
    expect(target.offer_payload_field_path).not.toBe(original.offer_payload_field_path);
    const writes = changes();
    const response = await patch(3, { answer_maps: [{ ...original, offer_payload_field_path: target.offer_payload_field_path }] });
    expect(response.status).toBe(400);
    expect(response.json.fields).toMatchObject({ "answer_maps[0].offer_id": newMapError });
    expect(changes()).toEqual(writes);
  });

  it("warns on a retained unmapped selection, allows its removal and refuses to select it again", async () => {
    const selected = { selected_offers: [pausedOffer] };
    const removedMap = await patch(3, { answer_maps: [], ...selected });
    expect(removedMap.status).toBe(200);
    expect(removedMap.json.problems).toContainEqual(warning("selected_offers.12"));
    const writes = changes();
    for (const body of [selected, { headline_text: removedMap.json.headline_text }]) {
      const saved = await patch(3, body);
      expect(saved.status).toBe(200);
      expect(saved.json.problems).toContainEqual(warning("selected_offers.12"));
    }
    expect(changes()).toEqual(writes);
    const cleared = await patch(3, { selected_offers: [] });
    expect(cleared.status).toBe(200);
    expect(cleared.json.problems).not.toContainEqual(warning("selected_offers.12"));
    const rejected = await patch(3, selected);
    expect(rejected.status).toBe(400);
    expect(rejected.json.fields).toMatchObject({ "selected_offers.12": newSelectionError });
  });

  it("refuses a paused mapping and selection copied onto a new section", async () => {
    // A POST with the source public_id replays its creation. Ask for a fresh section.
    const { public_id: _source, ...body } = await detail(3);
    const writes = changes();
    const response = await call(db, "POST", sectionsRoute, { ...body, selected_offers: [pausedOffer] });
    expect(response.status).toBe(400);
    expect(response.json.fields).toMatchObject({
      "answer_maps[0].offer_id": newMapError, "selected_offers.12": newSelectionError,
    });
    expect(changes()).toEqual(writes);
  });

  it("excludes the mapped paused offer from delivery until it is active again", async () => {
    // serve-auction.ts:385 loads the dispatch candidates through this reader.
    // engine.ts:592 filters by offer status before any provider can be called.
    const auction = db.prepare(`SELECT a.* FROM leadgen_auctions a JOIN leadgen_auction_offers ao ON ao.auction_id = a.id
      WHERE ao.offer_id = ? AND ao.enabled = 1 AND a.status = 'active'`).get(pausedOffer) as LeadgenAuctionRow;
    expect(auction).toBeDefined();
    const bindings = env(db);
    async function candidates() {
      const bundle = await loadAuctionBundle(bindings.DB, auction, null);
      return bundle.offers.map(entry => entry.offer.id);
    }
    const mapping = (await detail(3)).answer_maps[0]!;
    expect(mapping.offer_id).toBe(pausedOffer);
    const saved = await patch(3, { answer_maps: [mapping] });
    expect(saved.status).toBe(200);

    const writes = changes();
    expect(await candidates()).not.toContain(pausedOffer);
    const provider = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(null, { status: 204 }));
    const simulation = await call(db, "POST", `/api/admin/leadgen/auctions/${auction.id}/simulate`, {
      funnel_variant_id: "none", sample_answers: { [mapping.internal_field]: "25-34" },
    });
    expect(simulation.status).toBe(200);
    expect(simulation.json).toMatchObject({ dry_run: true, offers_considered: [], providers_requested: [] });
    expect(provider).not.toHaveBeenCalled();
    expect(changes()).toEqual(writes);

    db.prepare("UPDATE leadgen_offers SET status = 'active' WHERE id = ?").run(pausedOffer);
    expect(await candidates()).toContain(pausedOffer);
  });
});
