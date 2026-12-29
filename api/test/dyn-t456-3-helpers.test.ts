import { runInNewContext } from "node:vm";
import type { Page } from "playwright";
import { describe, expect, it, vi } from "vitest";
import { judge } from "./helpers/cms-design";
import { waitForQuiet } from "./helpers/dyn-t11-rig";
import { AT_TOP, SENTENCE, sentences } from "./helpers/dyn-t271";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

it("T456.3-12 batch returns SELECT, WITH and RETURNING rows in statement order", async () => {
  const sql = createDb("0000");
  try {
    const db = env(sql).DB;
    sql.prepare("CREATE TABLE items(id INTEGER PRIMARY KEY)").run();
    const answer = await db.batch([
      db.prepare("INSERT INTO items VALUES (?)").bind(1),
      db.prepare("INSERT INTO items VALUES (?), (?) RETURNING id").bind(2, 3),
      db.prepare("SELECT id FROM items WHERE id > ? ORDER BY id").bind(1),
      db.prepare("WITH picked AS (SELECT id FROM items WHERE id = ?) SELECT * FROM picked").bind(1),
      db.prepare("SELECT id FROM items WHERE 0"),
    ]);
    const rows = answer.map(a => a.results);
    expect(rows, JSON.stringify(answer)).toEqual([[], [{ id: 2 }, { id: 3 }], [{ id: 2 }, { id: 3 }], [{ id: 1 }], []]);
    expect(answer.slice(0, 2).map(a => [a.meta.changes, a.meta.last_row_id])).toEqual([[1, 1], [2, 3]]);
    expect(answer.slice(2).map(a => a.meta.changes)).toEqual([0, 0, 0]);
  } finally { sql.close(); }
});

it("T456.3-12 a third statement failure rolls back both writes", async () => {
  const sql = createDb("0000");
  try {
    const db = env(sql).DB;
    sql.prepare("CREATE TABLE items(id INTEGER PRIMARY KEY)").run();
    await expect(db.batch([
      db.prepare("INSERT INTO items VALUES (1)"),
      db.prepare("INSERT INTO items VALUES (2) RETURNING id"),
      db.prepare("INSERT INTO items VALUES (1)"),
    ])).rejects.toThrow(/UNIQUE constraint failed/);
    expect(sql.prepare("SELECT id FROM items").all()).toEqual([]);
  } finally { sql.close(); }
});

// As in cms-design.test.ts, run the actual in-page readers against a small DOM.
// A contents wrapper contributes text to its parent but has no box of its own.
function fixture(html: string, width: number, panelWidth = width, scrollWidth = width) {
  const document = miniDocument(`<html><body>${html}</body></html>`);
  const style = (e: MiniNode) => ({ display: e.hidden ? "none" : e.hasAttribute("data-contents") ? "contents" : "block" });
  for (const e of document.querySelectorAll("*")) {
    for (const n of e.childNodes) if (n.nodeType === 3) Object.assign(n, { data: n.text });
    const visible = !e.closest("[hidden], [data-transparent]") && style(e).display !== "contents";
    const w = e.matches(".studio-cell-inspector") ? panelWidth : width;
    Object.assign(e, {
      parentElement: e.parentNode, innerText: e.textContent, checkVisibility: () => visible,
      getBoundingClientRect: () => ({ top: 0, left: 0, right: w, bottom: 20, width: w, height: 20 }),
    });
  }
  Object.assign(document.documentElement, { scrollWidth });
  Object.assign(document, { fonts: [], getAnimations: () => [], head: { appendChild: () => ({ remove() {} }) } });
  const context = { document, innerWidth: width, innerHeight: 844, getComputedStyle: style, scrollX: 0, scrollY: 0, scrollTo() {} };
  const page = { evaluate: (source: string) => runInNewContext(source, context) } as unknown as Page;
  return { page, document };
}

for (const width of [390, 1280]) describe(width + "px", () => {
  it("T456.3-13 missing second row belongs to Funnel editor, inspector tabs to Side panel", async () => {
    const { page, document } = fixture('<div class="lg-qrow"></div><aside class="studio-cell-inspector"></aside>', width);
    const region = { root: ".lg-qrow", tabs: ["Themes", "Templates"] };
    const row = await judge(page, region);
    document.querySelector(region.root)!.remove();
    const missing = await judge(page, region);
    const side = await judge(page, { root: ".studio-cell-inspector", tabs: ["Content", "Style"] });
    expect([...row, ...missing, ...side].map(f => f.rule), JSON.stringify({ row, missing, side }))
      .toEqual(["Funnel editor", "Funnel editor", "Side panel"]);
  });

  it("T456.3-13 inspector width is a Layout finding independent of sideways scrolling", async () => {
    const read = async (w: number, scroll = width) => {
      const { page } = fixture('<aside class="studio-cell-inspector"></aside>', width, w, scroll);
      return judge(page, { root: ".studio-cell-inspector" });
    };
    const narrow = await read(270), both = await read(270, width + 20);
    const expected = width === 390 ? ["Layout"] : [];
    expect(await read(width)).toEqual([]);
    expect(narrow.map(f => f.rule), JSON.stringify(narrow)).toEqual(expected);
    expect(both.map(f => f.rule).sort(), JSON.stringify(both)).toEqual([...expected, "Phone and computer"]);
  });
});

it("T456.3-15 descendant matching retries a farther ancestor without relaxing a child link", () => {
  const doc = miniDocument(`<main><div class="group"><div class="group"><b id="yes"></b></div></div>
    <section><div class="group"><b id="no"></b></div></section></main>`);
  const root = doc.querySelector("main")!;
  const ids = (sel: string) => root.querySelectorAll(sel).map(e => e.id);
  expect(ids(":scope > .group b")).toEqual(["yes"]);
  expect(ids("main > .group > b")).toEqual([]);
  expect(ids("main .group > b")).toEqual(["yes", "no"]);
});

it("T456.3-15 KV list filters a literal prefix and still lists everything without one", async () => {
  const { kv } = makeKvStub();
  const names = ["a.", "a.one", "ab", "other:a.one"];
  for (const name of names) await kv.put(name, "value");
  const listed = async (prefix?: string) => (await kv.list(prefix === undefined ? undefined : { prefix })).keys.map(k => k.name);
  expect(await listed()).toEqual(names);
  expect(await listed("a.")).toEqual(["a.", "a.one"]);
  expect(await listed("missing")).toEqual([]);
});

it("T456.3-25 quiet starts now after a long idle and restarts on a late request", async () => {
  let now = 10_000, last = 0, open = 0;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
  try {
    await waitForQuiet({ async waitForTimeout(ms) {
      now += ms;
      if (now === 11_100) { last = now; open++; }
      if (now === 12_500) { last = now; open--; }
    } }, () => last, () => open);
    expect(now).toBe(13_700);
  } finally { clock.mockRestore(); }
});

describe("390px", () => {
  it("T456.3-26 counts the painted Save sentence once through contents and skips hidden copies", async () => {
    const { page, document } = fixture(`<header><div class="lg-insp-host-save" data-contents>
      <div data-contents><p>Reading the reply: <span>${SENTENCE.split(": ")[1]}</span></p></div></div></header>
      <section><div data-contents><p data-transparent>${AT_TOP}</p></div></section>`, 390);
    const seen = await sentences(page);
    expect(seen.top.map(s => s.words), JSON.stringify(seen)).toEqual([AT_TOP]);
    expect(document.querySelectorAll("[data-t271]").map(e => e.tagName)).toEqual(["P"]);
    expect(seen.reply).toEqual([]);
    document.querySelector("header")!.remove();
    expect(await sentences(page)).toEqual({ top: [], reply: [] });
  });
});
