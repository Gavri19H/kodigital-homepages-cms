import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const activity = "First section activity";
const verticals = ["life", "auto"];
let sql: SqliteDb;
let quoteId: string;
let variantId: string;

beforeEach(async () => {
  sql = createDb();
  const quote = await call(sql, "POST", api + "/quotes", { quote_name: "C1", activity, verticals });
  expect(quote.status).toBe(201);
  quoteId = quote.json.public_id as string;
  variantId = (quote.json.funnels as { variants: { public_id: string }[] }[])[0]!.variants[0]!.public_id;
});
afterEach(() => sql.close());

async function openBoard() {
  const path = "/admin/leadgen/quotes/" + quoteId + "/edit?inspector=1";
  const html = await page(sql, path);
  const doc = miniDocument(html);
  // mini-dom handles attribute selectors but not :not(), used by the board's load guard.
  for (const col of doc.querySelectorAll("[data-funnel-col]")) {
    const query = col.querySelectorAll.bind(col);
    col.querySelectorAll = sel => sel === "[data-page-card]:not([data-provisional])"
      ? query("[data-page-card]").filter(card => !card.hasAttribute("data-provisional"))
      : query(sel);
  }
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const res = await call(sql, init.method!, url, JSON.parse(String(init.body)));
    return Response.json(res.json, { status: res.status });
  });
  const reload = vi.fn();
  const window = { location: { reload }, addEventListener: () => {}, innerWidth: 1280, innerHeight: 800 };
  const start = QUOTE_EDITOR_SCRIPT.indexOf("(function () {\n  'use strict';\n  var board = document.querySelector('[data-board]');");
  expect(start).toBeGreaterThan(-1);
  const island = QUOTE_EDITOR_SCRIPT.slice(start);
  expect(html.includes(island)).toBe(true);
  runInNewContext(island, { document: doc, window, fetch });

  const menu = doc.querySelector("[data-template-menu]")!;
  const items = () => menu.querySelectorAll('[role="menuitem"]');
  const writes = () => fetch.mock.calls.map(([url, init]) => ({ method: init.method, url, body: JSON.parse(String(init.body)) }));
  return { doc, menu, items, writes, fetch, reload, path };
}

it.each(["funnel page", "shared page", "shared publish fix"])(
  "%s creates and places exactly one section in an empty library",
  async entry => {
    const funnelPage = entry === "funnel page";
    const variantUrl = api + "/variants/" + variantId;
    const sharedUrl = api + "/quotes/" + quoteId + "/shared-page";
    const target = funnelPage ? '[data-page-index="1"]' : "[data-shared-col]";
    if (funnelPage) {
      const saved = await call(sql, "PUT", variantUrl, { pages: [{ slots: [] }, { slots: [] }] });
      expect(saved.status).toBe(200);
    }
    const board = await openBoard();
    expect(JSON.parse(board.doc.getElementById("lg-board-data")!.textContent).sections).toEqual([]);
    const opener = entry === "shared publish fix"
      ? board.doc.querySelectorAll("[data-publish-fix-sel]").find(el => el.textContent === "Add the shared page's first section")
      : board.doc.querySelector(funnelPage ? target + " [data-add-section]" : "[data-add-shared-section]");
    expect(opener).toBeTruthy();
    opener!.click();
    expect(board.menu.classList.contains("lg-hidden")).toBe(false);
    expect(board.menu.children.map(item => item.textContent)).toEqual(["+ New section"]);
    expect(board.writes()).toEqual([]);
    const create = board.items()[0]!;
    expect(create.focused).toBe(true);
    create.click();
    create.click(); // A second activation while the same POST is pending.
    await vi.waitFor(() => expect(board.reload).toHaveBeenCalledOnce());

    const sections = (await call(sql, "GET", api + "/sections?activity=" + encodeURIComponent(activity))).json.items as { public_id: string }[];
    expect(sections).toHaveLength(1);
    const id = sections[0]!.public_id;
    const slot = { kind: "fixed", section_id: id };
    expect(board.writes()).toEqual([
      { method: "POST", url: api + "/sections", body: expect.objectContaining({ section_name: "New section", activity, vertical: verticals[0] }) },
      { method: "PUT", url: funnelPage ? variantUrl : sharedUrl, body: funnelPage
        ? { pages: [{ name: null, slots: [] }, { name: null, slots: [slot] }] }
        : { slots: [slot] } },
    ]);
    const saved = miniDocument(await page(sql, board.path));
    expect(saved.querySelectorAll(target + " [data-sec-chip]").map(chip => chip.getAttribute("data-section-public-id"))).toEqual([id]);
  },
);

it("keeps the library order and places an existing pick without creating a section", async () => {
  for (const [name, vertical] of [["An existing section", "life"], ["+ New section", "auto"]]) {
    const saved = await call(sql, "POST", api + "/sections", {
      section_name: name, activity, vertical, headline_text: "Continue",
      content_json: { components: [{ type: "ContinueButton", question_id: "next" }] },
    });
    expect(saved.status).toBe(201);
  }
  const board = await openBoard();
  const sections = JSON.parse(board.doc.getElementById("lg-board-data")!.textContent).sections as { public_id: string; name: string }[];
  expect(sections).toHaveLength(2);
  board.doc.querySelector("[data-add-shared-section]")!.click();
  expect(board.items().map(item => item.textContent)).toEqual(["+ New section", ...sections.map(s => s.name)]);
  const index = sections.findIndex(s => s.name === "+ New section");
  expect(index).toBeGreaterThanOrEqual(0);
  board.items()[index + 1]!.click();
  await vi.waitFor(() => expect(board.reload).toHaveBeenCalledOnce());
  expect(board.writes()).toEqual([{
    method: "PUT", url: api + "/quotes/" + quoteId + "/shared-page",
    body: { slots: [{ kind: "fixed", section_id: sections[index]!.public_id }] },
  }]);
});

it("can retry a refused placement by picking the created section", async () => {
  const board = await openBoard();
  const anchor = board.doc.querySelector("[data-add-shared-section]")!;
  // The inline alert inserts next to the anchor. mini-dom has appendChild only.
  const host = anchor.parentNode!;
  Object.assign(host, { insertBefore: (node: MiniNode) => host.appendChild(node) });
  board.fetch.mockImplementationOnce(board.fetch.getMockImplementation()!)
    .mockResolvedValueOnce(Response.json({ error: "Placement refused" }, { status: 409 }));
  anchor.click();
  board.items()[0]!.click();
  await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toBe("Placement refused"));
  anchor.click();
  expect(board.items().map(item => item.textContent)).toEqual(["+ New section", "New section"]);
  board.items()[1]!.click();
  await vi.waitFor(() => expect(board.reload).toHaveBeenCalledOnce());
  const writes = board.writes();
  expect(writes.map(w => w.method)).toEqual(["POST", "PUT", "PUT"]);
  expect(writes[2]).toEqual(writes[1]);
});
