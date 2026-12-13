// F6 MAJOR-1: after the first in-place board save, every board drag (library
// drag, chip drag, the T11 refusal) silently stopped until a reload. The drag
// entry points were bound to .lg-board-shell, which sits inside the builder
// panel that refreshBoard() replaces after every save. The library search box
// and the shared-slot rule dialog were bound the same way.
//
// Driven on the shipped board island: the island source is the exact bytes the
// real editor page serves (asserted), run in node:vm over that page's own HTML.
// Saves go through the real admin router on a real SQLite DB, and the refresh
// fetches the real re-rendered editor page. The only stand-ins are the browser
// parts mini-dom does not model (elementFromPoint, insertBefore, replaceChild,
// the :not() selector), added below.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { MiniNode, miniDocument, type MiniDocument } from "./helpers/mini-dom";
import { call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const content = { components: [
  { type: "TwoButtonYesNo", question_id: "q1", question_key: "insured_q", internal_field: "insured", answer_type: "boolean" },
] };
const T11_REFUSAL = "A page section can’t be moved onto the shared page. To put First there, drag it from the Section library on the left onto the shared page, then remove it from this page.";

// Browser parts the board uses that mini-dom does not model.
const proto = MiniNode.prototype as unknown as Record<string, unknown>;
const plainQuerySelectorAll = MiniNode.prototype.querySelectorAll;
const NOT_PROVISIONAL = ":not([data-provisional])";
const added: Record<string, unknown> = {
  querySelectorAll(this: MiniNode, sel: string): MiniNode[] {
    if (!sel.includes(NOT_PROVISIONAL)) return plainQuerySelectorAll.call(this, sel);
    return plainQuerySelectorAll.call(this, sel.split(NOT_PROVISIONAL).join("")).filter(node => !node.hasAttribute("data-provisional"));
  },
  insertBefore(this: MiniNode, node: MiniNode, ref: MiniNode | null): MiniNode {
    if (node.parentNode) node.parentNode.removeChild(node);
    const at = ref ? this.childNodes.indexOf(ref) : -1;
    if (at < 0) return this.appendChild(node);
    this.childNodes.splice(at, 0, node);
    node.parentNode = this;
    return node;
  },
  replaceChild(this: MiniNode, fresh: MiniNode, old: MiniNode): MiniNode {
    this.childNodes[this.childNodes.indexOf(old)] = fresh;
    fresh.parentNode = this;
    old.parentNode = null;
    return old;
  },
};
const saved: Record<string, unknown> = {};

let sql: SqliteDb;
beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  sql = createDb("0084");
  for (const [name, fn] of Object.entries(added)) { saved[name] = proto[name]; proto[name] = fn; }
});
afterEach(() => {
  for (const name of Object.keys(added)) proto[name] = saved[name];
  sql.close();
  __resetDynamicRegistryForTests();
});

async function openBoard() {
  const made = await call(sql, "POST", "/api/admin/leadgen/quotes", { quote_name: "Walk", activity: "quote_funnel", verticals: ["life"] });
  const quote = made.json as { public_id: string; funnels: Array<{ variants: Array<{ id: number }> }> };
  const section = (await call(sql, "POST", "/api/admin/leadgen/sections", {
    section_name: "First", activity: "quote_funnel", vertical: "life", headline_text: "First", content_json: content,
  })).json as { id: number };
  const placed = await call(sql, "PUT", "/api/admin/leadgen/variants/" + quote.funnels[0]!.variants[0]!.id,
    { pages: [{ slots: [{ kind: "fixed", section_id: section.id }] }] });
  expect(placed.status).toBe(200);
  const path = "/admin/leadgen/quotes/" + quote.public_id + "/edit?inspector=1";
  const html = await page(sql, path);
  const start = QUOTE_EDITOR_SCRIPT.lastIndexOf("(function () {\n  'use strict';\n  var board = document.querySelector('[data-board]');");
  expect(start).toBeGreaterThan(0);
  const island = QUOTE_EDITOR_SCRIPT.slice(start);
  expect(html.includes(island), "the island is the served bytes").toBe(true);

  const doc = miniDocument(html) as MiniDocument & Record<string, unknown>;
  doc.removeEventListener = (type: string, fn: never) => doc.root.removeEventListener(type, fn);
  let pointAt: () => MiniNode | null = () => null;
  doc.elementFromPoint = () => pointAt();
  const later = (fn: () => void) => { fn(); return 0; };
  const win: Record<string, unknown> = {
    location: { href: "http://local" + path, reload: vi.fn() },
    addEventListener: () => undefined,
    requestAnimationFrame: later, setTimeout: later, clearTimeout: () => undefined,
    setInterval: () => 0, clearInterval: () => undefined,
    scrollTo: () => undefined, pageYOffset: 0, innerWidth: 1280, innerHeight: 800,
  };
  const writes: string[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    if ((init.method ?? "GET") === "GET") return new Response(await page(sql, path), { status: 200 });
    writes.push(init.method + " " + url);
    const res = await call(sql, init.method!, url, JSON.parse(String(init.body)));
    return Response.json(res.json, { status: res.status });
  });
  class DOMParser { parseFromString(text: string) { return miniDocument(text); } }
  runInNewContext(island, {
    document: doc, window: win, fetch, DOMParser,
    setTimeout: later, clearTimeout: () => undefined, setInterval: () => 0, clearInterval: () => undefined,
  });

  const panel = () => doc.querySelector('[data-panel="builder"]');
  // A mouse drag: press on the source, carry it 50px, release over `onto`.
  const drag = (from: MiniNode, onto: () => MiniNode | null) => {
    from.fire("mousedown", { clientX: 10, clientY: 10, button: 0 } as never);
    pointAt = onto;
    doc.root.fire("mousemove", { clientX: 60, clientY: 60 } as never);
    doc.root.fire("mouseup", { clientX: 60, clientY: 60 } as never);
  };
  // Waits until the save's in-place refresh has swapped the builder panel.
  const refreshed = async (before: MiniNode | null) => vi.waitFor(() => expect(panel()).not.toBe(before));
  const chips = () => doc.querySelectorAll("[data-funnel-col] [data-sec-chip]").length;
  const alerts = () => doc.querySelectorAll(".lg-board-inline-err").map(node => node.textContent);
  return { doc, panel, drag, refreshed, chips, alerts, writes, reload: win.location as { reload: ReturnType<typeof vi.fn> } };
}

describe("F6 MAJOR-1 board drags keep working after an in-place save", () => {
  it("two library drags in a row, without a reload, both save", async () => {
    const board = await openBoard();
    expect(board.chips()).toBe(1);
    const before = board.panel();
    board.drag(board.doc.querySelector("[data-lib-card]")!, () => board.doc.querySelector("[data-page-card]"));
    await board.refreshed(before);
    expect(board.writes).toHaveLength(1);
    expect(board.chips()).toBe(2);

    const second = board.panel();
    board.drag(board.doc.querySelector("[data-lib-card]")!, () => board.doc.querySelector("[data-page-card]"));
    expect(board.writes, "the second drag reached the server").toHaveLength(2);
    await board.refreshed(second);
    expect(board.chips()).toBe(3);
    expect(board.reload.reload).not.toHaveBeenCalled();
  });

  it("a chip dragged onto the shared page after a save still gets the T11 refusal", async () => {
    const board = await openBoard();
    const before = board.panel();
    board.drag(board.doc.querySelector("[data-lib-card]")!, () => board.doc.querySelector("[data-page-card]"));
    await board.refreshed(before);
    board.drag(board.doc.querySelector("[data-funnel-col] [data-sec-chip] [data-chip-grip]")!, () => board.doc.querySelector("[data-shared-col]"));
    expect(board.alerts()).toEqual([T11_REFUSAL]);
    expect(board.writes, "a refused move saves nothing").toHaveLength(1);
  });

  it("one press starts one drag after several saves (bound once, never twice)", async () => {
    const board = await openBoard();
    for (let i = 0; i < 2; i++) {
      const before = board.panel();
      board.drag(board.doc.querySelector("[data-lib-card]")!, () => board.doc.querySelector("[data-page-card]"));
      await board.refreshed(before);
    }
    board.doc.querySelector("[data-lib-card]")!.fire("mousedown", { clientX: 10, clientY: 10, button: 0 } as never);
    expect(board.doc.root.listeners.get("mousemove") ?? []).toHaveLength(1);
    expect(board.doc.root.listeners.get("mouseup") ?? []).toHaveLength(1);
  });

  it("the library search and the shared-slot rule sentence still respond after a save", async () => {
    const board = await openBoard();
    const before = board.panel();
    board.drag(board.doc.querySelector("[data-lib-card]")!, () => board.doc.querySelector("[data-page-card]"));
    await board.refreshed(before);
    const search = board.doc.querySelector("[data-lib-search]")!;
    search.value = "no such section";
    search.fire("input");
    expect(board.doc.querySelector("[data-lib-card]")!.style.display).toBe("none");
    search.value = "fir";
    search.fire("input");
    expect(board.doc.querySelector("[data-lib-card]")!.style.display).toBe("");
    board.doc.querySelector("[data-ruled-default]")!.fire("change");
    expect(board.doc.querySelector("[data-ruled-sentence]")!.textContent).toBe("Add a case to see what this rule will do.");
  });
});
