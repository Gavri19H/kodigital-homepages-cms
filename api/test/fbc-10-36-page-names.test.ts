import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import admin from "../src/admin/router";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
const hasCopy = existsSync(copy);
const api = "/api/admin/leadgen";
const liveNames = Array.from({ length: 12 }, (_, i) => "P" + (i + 1));
type Page = { name: string | null; page_id: string; slots: { slot_id: number; section_ids: string[] }[] };
type Plan = { pages: { name?: string | null; slots: Record<string, unknown>[] }[] };
let db: SqliteDb & Pick<DatabaseSync, "exec">;
let bindings: ReturnType<typeof env>;
let ids: { quote: string; funnel: string; variant: string };
const pages = () => db.prepare("SELECT * FROM leadgen_funnel_pages WHERE variant_id = 39 ORDER BY position")
  .all() as { public_id: string; name: string | null }[];
const writes = () => (db.prepare("SELECT total_changes() AS n").get() as { n: number }).n;

async function openBoard() {
  const path = "/admin/leadgen/quotes/" + ids.quote + "/edit?inspector=1";
  const read = await admin.request(path, {}, bindings);
  expect(read.status).toBe(200);
  const html = await read.text();
  const doc = miniDocument(html);
  // The real load guard counts rendered cards using :not(), outside mini-dom's selectors.
  for (const col of doc.querySelectorAll("[data-funnel-col]")) {
    const query = col.querySelectorAll.bind(col);
    col.querySelectorAll = sel => sel === "[data-page-card]:not([data-provisional])"
      ? query("[data-page-card]").filter(card => !card.hasAttribute("data-provisional")) : query(sel);
  }
  const board = doc.querySelector("[data-board]")!;
  Object.assign(board, { insertBefore: (node: MiniNode) => board.appendChild(node) });
  for (const menu of doc.querySelectorAll("[data-board-menu]")) {
    Object.assign(menu, { contains: (node: MiniNode) => node === menu || menu.all().includes(node) });
  }
  function withSelectOptions(node: MiniNode) {
    if (node.tagName === "SELECT") Object.defineProperties(node, {
      options: { get: () => node.querySelectorAll("option") },
      selectedIndex: { get: () => node.querySelectorAll("option").findIndex(o => o.value === node.value) },
    });
    return node;
  }
  doc.querySelectorAll("select").forEach(withSelectOptions);
  const create = doc.createElement;
  doc.createElement = tag => withSelectOptions(create(tag));

  const fetch = vi.fn(async (url: string, init: RequestInit) => admin.request(url, init, bindings));
  const start = QUOTE_EDITOR_SCRIPT.indexOf("(function () {\n  'use strict';\n  var board = document.querySelector('[data-board]');");
  expect(start).toBeGreaterThan(-1);
  const island = QUOTE_EDITOR_SCRIPT.slice(start).trimEnd();
  expect(html.includes(island)).toBe(true);
  expect(island.endsWith("}());")).toBe(true);
  // Expose the loaded model and its save callback in the VM. Slot dialogs still
  // run through their real controls. All requests go through the mounted router.
  const ui = runInNewContext(island.slice(0, -5) + `
    var model = funnelByPublic(funnelId);
    return { model: model, save: function () { saveFunnel(model, null); } };
  }());`, {
    document: doc, funnelId: ids.funnel, fetch,
    window: { location: { reload() {} }, addEventListener() {}, innerWidth: 1280, innerHeight: 800 },
  }) as { model: { pages: Page[] }; save(): void };
  async function submit(action = ui.save, status = 200) {
    fetch.mockClear();
    action();
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(init.method).toBe("PUT");
    const result = await fetch.mock.results[0]!.value;
    expect(result.status).toBe(status);
    return { url, body: JSON.parse(String(init.body)) };
  }
  return { ...ui, doc, submit };
}

async function put(url: string, body: unknown) {
  const response = await admin.request(url, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, bindings);
  expect(response.status, await response.text()).toBe(200);
}

describe.skipIf(!hasCopy && process.env.REQUIRE_LIVE_COPY !== "1")("L10-36 — board saves on live-copy variant 39", () => {
  let seed: string;
  beforeAll(() => {
    if (!hasCopy) throw new Error("REQUIRE_LIVE_COPY=1 requires " + fileURLToPath(copy));
    seed = snapshotToSql(fileURLToPath(copy));
  });
  beforeEach(() => {
    db = createDb() as typeof db;
    db.exec("PRAGMA foreign_keys = ON; BEGIN");
    db.exec(seed);
    db.exec("COMMIT");
    bindings = env(db);
    ids = db.prepare(`SELECT q.public_id AS quote, f.public_id AS funnel, v.public_id AS variant
      FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
      JOIN leadgen_quotes q ON q.id = f.quote_id WHERE v.id = 39`).get() as typeof ids;
  });
  afterEach(() => { vi.restoreAllMocks(); db.close(); });

  it("sends all 12 stored names and performs zero writes on an untouched save", async () => {
    const board = await openBoard();
    const before = pages();
    expect(before.map(p => p.name)).toEqual(liveNames);
    const n = writes();
    const kvPut = vi.spyOn(bindings.CACHE, "put");
    const kvDelete = vi.spyOn(bindings.CACHE, "delete");
    const request = await board.submit();
    expect(request.url).toBe(api + "/variants/" + ids.variant);
    expect((request.body as Plan).pages.map(p => p.name)).toEqual(liveNames);
    expect(writes()).toBe(n);
    expect(pages()).toEqual(before);
    expect(kvPut).not.toHaveBeenCalled();
    expect(kvDelete).not.toHaveBeenCalled();
  });

  it("changes exactly one stored name, retaining row identities, and refuses an older board's save", async () => {
    const board = await openBoard();
    const older = await openBoard();
    const expected = pages();
    const n = writes();
    expected[6]!.name = board.model.pages[6]!.name = "Coverage details";
    await board.submit();
    expect(writes()).toBe(n + 1);
    expect(pages()).toEqual(expected);
    await older.submit(older.save, 412);
    expect(writes()).toBe(n + 1);
    const fresh = await openBoard();
    expect(fresh.model.pages.map(p => p.name)).toEqual(expected.map(p => p.name));
    await fresh.submit();
    expect(writes()).toBe(n + 1);
  });

  it("keeps a concurrent rename made after a placement edit was validated", async () => {
    const moving = await openBoard();
    const renaming = await openBoard();
    const expected = pages();
    const batch = bindings.DB.batch.bind(bindings.DB);
    let renamed = false;
    bindings.DB.batch = async statements => {
      if (!renamed) {
        renamed = true;
        expected[0]!.name = renaming.model.pages[0]!.name = "Introduction";
        await renaming.submit();
      }
      return batch(statements);
    };
    const n = writes();
    moving.model.pages.reverse();
    await moving.submit(moving.save, 412);
    expect(renamed).toBe(true);
    expect(writes()).toBe(n + 1);
    expect(pages()).toEqual(expected);
  });

  it("keeps an omitted label and distinguishes an explicit clear, including legacy whitespace", async () => {
    db.prepare("UPDATE leadgen_funnel_pages SET name = '  P2  ' WHERE variant_id = 39 AND position = 1").run();
    const board = await openBoard();
    const expected = pages();
    const n = writes();
    const { url, body } = await board.submit();
    delete (body as Plan).pages[1]!.name;
    await put(url, body);
    expect(writes()).toBe(n);
    (body as Plan).pages[3]!.name = expected[3]!.name = null;
    await put(url, body);
    expect(writes()).toBe(n + 1);
    expect(pages()).toEqual(expected);
    const fresh = await openBoard();
    const col = fresh.doc.querySelector('[data-funnel-public-id="' + ids.funnel + '"][data-funnel-col]')!;
    col.querySelector('[data-page-index="1"]')!.querySelector("[data-page-kebab]")!.click();
    await fresh.submit(() => fresh.doc.querySelector('[data-menu-action="page-up"]')!.click());
    expect(pages().map(p => p.name)).toEqual([
      "  P2  ", "P1", "P3", null, ...liveNames.slice(4),
    ]);
  });

  it.each(["funnel", "shared"])("keeps stored conditions and names when saving the %s slot dialog", async scope => {
    const board = await openBoard();
    const { url: variantUrl, body } = await board.submit();
    const [first, second] = board.model.pages.slice(1, 3).map(p => p.slots[0]!.section_ids[0]!);
    const conditions = { groups: [
      { field: "hour", op: "gte", value: 9, or_group: "hours" },
      { field: "device", op: "eq", value: "mobile" },
    ] };
    const rule = { kind: "ruled", cases: [{ conditions, section_id: first }], default_section_id: second };
    const shared = scope === "shared";
    const url = shared ? api + "/quotes/" + ids.quote + "/shared-page" : variantUrl;
    (body as Plan).pages[1]!.slots = [rule];
    await put(url, shared ? { name: "Entry", slots: [rule] } : body);
    const editor = await openBoard();
    const expected = pages();
    const n = writes();
    const owner = shared ? "[data-shared-col]" : '[data-funnel-public-id="' + ids.funnel + '"] [data-page-index="1"]';
    editor.doc.querySelector(owner + " [data-chip-kebab]")!.click();
    editor.doc.querySelector('[data-board-menu="' + (shared ? "shared-chip" : "funnel-chip") + '"] [data-menu-action="slot-rule"]')!.click();
    const save = () => editor.doc.querySelector("[data-shared-ruled-save]")!.click();
    const req = await editor.submit(save);
    expect(req.url).toBe(url);
    expect(shared ? req.body.slots : req.body.pages[1].slots).toEqual([rule]);
    expect(writes()).toBe(n);
    expect(pages()).toEqual(expected);
    editor.doc.querySelector("[data-ruled-value]")!.value = "12";
    const changed = await editor.submit(save);
    expect((shared ? changed.body.slots : changed.body.pages[1].slots)[0].cases[0].conditions.groups).toEqual([
      { ...conditions.groups[0], value: "12" }, conditions.groups[1],
    ]);
    expect(pages().map(p => p.name)).toEqual(liveNames);
    if (shared) expect(db.prepare("SELECT name FROM leadgen_funnel_pages WHERE quote_id = 15").get()).toEqual({ name: "Entry" });
  });

  it("preserves the stored A/B allocation order and weights through both board saves", async () => {
    const board = await openBoard();
    const { url, body } = await board.submit();
    const allocations = board.model.pages.slice(1, 3).map((p, i) =>
      ({ section_id: p.slots[0]!.section_ids[0]!, bp: i === 0 ? 3789 : 6211 }));
    (body as Plan).pages[1]!.slots = [{ kind: "ab", allocations }];
    await put(url, body);
    // The allocation array is authoritative even if candidate rows were inserted in another order.
    db.prepare(`UPDATE leadgen_funnel_page_slots
      SET ab_allocations_json = json_array(json_extract(ab_allocations_json, '$[1]'), json_extract(ab_allocations_json, '$[0]'))
      WHERE page_id = (SELECT id FROM leadgen_funnel_pages WHERE variant_id = 39 AND position = 1)`).run();
    const editor = await openBoard();
    const expected = [...allocations].reverse();
    const n = writes();
    const full = await editor.submit();
    expect(full.body.pages[1].slots).toEqual([{ kind: "ab", allocations: expected }]);
    const col = editor.doc.querySelector('[data-funnel-col][data-funnel-public-id="' + ids.funnel + '"]')!;
    col.querySelector('[data-page-index="1"]')!.querySelector("[data-chip-kebab]")!.click();
    editor.doc.querySelector('[data-board-menu="funnel-chip"] [data-menu-action="ab-slot"]')!.click();
    const dialog = await editor.submit(() => editor.doc.querySelector("[data-shared-ab-save]")!.click());
    expect(dialog.body.pages).toEqual(full.body.pages);
    expect(writes()).toBe(n);
    expect(pages().map(p => p.name)).toEqual(liveNames);
  });
});
