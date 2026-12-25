// X1 (B2-G4 operator data loss): a board save made before the board had loaded its
// pages emptied every page of the quote. Two guards, both driven on the shipped code:
//   * server: PUT /variants/:id { pages } that would remove EVERY placement from a
//     variant that has placements is refused (409) unless the request says clear_all;
//   * board island: no board save is sent until the board has loaded its pages.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runInNewContext } from "node:vm";
import admin from "../src/admin/router";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const EMPTY_MESSAGE = "This would empty every page. Reload the board and try again.";
type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: Array<Entity & { variants: Entity[] }> };
const content = { components: [
  { type: "TwoButtonYesNo", question_id: "q1", question_key: "insured_q", internal_field: "insured", answer_type: "boolean" },
] };

describe("server: a board save never silently empties every page", () => {
  let sqlite: SqliteDb;
  let bindings: ReturnType<typeof env>;

  beforeEach(() => {
    sqlite = createDb("0084");
    bindings = env(sqlite);
    __resetDynamicRegistryForTests();
  });
  afterEach(() => {
    __resetDynamicRegistryForTests();
    sqlite.close();
  });

  async function send(method: string, path: string, body?: unknown) {
    const res = await admin.request("/api/admin/leadgen" + path, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }, bindings);
    return { status: res.status, body: JSON.parse(await res.text()) as Record<string, unknown> };
  }
  async function setup() {
    const quote = (await send("POST", "/quotes", { quote_name: "Walk", activity: "quote_funnel", verticals: ["life"] })).body as unknown as Quote;
    const variant = quote.funnels[0]!.variants[0]!;
    const make = async (name: string) => (await send("POST", "/sections", {
      section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name, content_json: content,
    })).body as unknown as Entity;
    const a = await make("First");
    const b = await make("Second");
    const first = await send("PUT", `/variants/${variant.id}`, { pages: [
      { slots: [{ kind: "fixed", section_id: a.id }] },
      { slots: [{ kind: "fixed", section_id: b.id }] },
    ] });
    expect(first.status).toBe(200);
    return { variant, a, b };
  }
  function placements(variantId: number): number {
    return (sqlite.prepare("SELECT COUNT(*) AS n FROM leadgen_funnel_variant_sections WHERE variant_id = ?").get(variantId) as { n: number }).n;
  }
  function pageCount(variantId: number): number {
    return (sqlite.prepare("SELECT COUNT(*) AS n FROM leadgen_funnel_pages WHERE variant_id = ?").get(variantId) as { n: number }).n;
  }

  it("refuses a save that keeps the pages but drops every placement (the incident shape)", async () => {
    const { variant } = await setup();
    const res = await send("PUT", `/variants/${variant.id}`, { pages: [{ slots: [] }, { slots: [] }] });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(EMPTY_MESSAGE);
    expect(placements(variant.id), "nothing was removed").toBe(2);
    expect(pageCount(variant.id)).toBe(2);
  });

  it("refuses a save that keeps one empty page of two", async () => {
    const { variant } = await setup();
    const res = await send("PUT", `/variants/${variant.id}`, { pages: [{ slots: [] }] });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(EMPTY_MESSAGE);
    expect(placements(variant.id)).toBe(2);
    expect(pageCount(variant.id)).toBe(2);
  });

  it("accepts the same empty save when the request explicitly says clear_all", async () => {
    const { variant } = await setup();
    const res = await send("PUT", `/variants/${variant.id}`, { pages: [{ slots: [] }], clear_all: true });
    expect(res.status).toBe(200);
    expect(placements(variant.id)).toBe(0);
    expect(pageCount(variant.id)).toBe(1);
  });

  it("leaves normal saves unchanged: removing one placement, and empty saves on an empty variant", async () => {
    const { variant, b } = await setup();
    const one = await send("PUT", `/variants/${variant.id}`, { pages: [{ slots: [] }, { slots: [{ kind: "fixed", section_id: b.id }] }] });
    expect(one.status).toBe(200);
    expect(placements(variant.id)).toBe(1);
    const cleared = await send("PUT", `/variants/${variant.id}`, { pages: [{ slots: [] }], clear_all: true });
    expect(cleared.status).toBe(200);
    // Nothing to lose any more: an empty save on an empty variant is a normal save.
    const again = await send("PUT", `/variants/${variant.id}`, { pages: [{ slots: [] }, { slots: [] }] });
    expect(again.status).toBe(200);
    expect(pageCount(variant.id)).toBe(2);
  });

  // R7-211 (WORK-24DEC): "A person can save a version with rows the board cannot draw, or gets a clear reason."
  // A placement without a page slot is never drawn (resolver.ts loadRealCandidateRows), so reloading can't bring it back.
  describe("with only placements the board cannot draw", () => {
    const rows = (variantId: number) => sqlite.prepare("SELECT id, section_id, slot_id FROM leadgen_funnel_variant_sections WHERE variant_id = ? ORDER BY id").all(variantId);
    async function hidden(keepPage: boolean) {
      const made = await setup();
      sqlite.prepare(`UPDATE leadgen_funnel_variant_sections SET slot_id = NULL${keepPage ? "" : ", page_id = NULL"} WHERE variant_id = ?`).run(made.variant.id);
      return { ...made, before: rows(made.variant.id) };
    }
    it.each([["no page", false], ["a page but no slot", true]])("saves the board's empty pages and keeps the placements (%s)", async (_name, keepPage) => {
      const { variant, a, before } = await hidden(keepPage);
      const empty = await send("PUT", `/variants/${variant.id}`, { pages: [{ slots: [] }, { slots: [] }, { slots: [] }] });
      expect([empty.status, empty.body.error]).toEqual([200, undefined]);
      expect(pageCount(variant.id)).toBe(3);
      expect(rows(variant.id), "nothing was removed without a word").toEqual(before);
      // The next save places a section again; that one is guarded as before.
      expect((await send("PUT", `/variants/${variant.id}`, { pages: [{ slots: [{ kind: "fixed", section_id: a.id }] }] })).status).toBe(200);
      expect(rows(variant.id)).toHaveLength(3);
      const lost = await send("PUT", `/variants/${variant.id}`, { pages: [{ slots: [] }] });
      expect([lost.status, lost.body.error]).toEqual([409, EMPTY_MESSAGE]);
      expect(rows(variant.id)).toHaveLength(3);
    });
    it("a version from before pages: the board draws its sections, so a save replaces them", async () => {
      const { variant, b } = await setup();
      sqlite.prepare("UPDATE leadgen_funnel_variant_sections SET slot_id = NULL, page_id = NULL WHERE variant_id = ?").run(variant.id);
      sqlite.prepare("DELETE FROM leadgen_funnel_pages WHERE variant_id = ?").run(variant.id);
      const before = rows(variant.id);
      const emptied = await send("PUT", `/variants/${variant.id}`, { pages: [{ slots: [] }] });
      expect([emptied.status, emptied.body.error, rows(variant.id)]).toEqual([409, EMPTY_MESSAGE, before]);
      const one = await send("PUT", `/variants/${variant.id}`, { pages: [{ slots: [{ kind: "fixed", section_id: b.id }] }] });
      expect(one.status).toBe(200);
      expect(rows(variant.id)).toEqual([{ id: expect.any(Number), section_id: b.id, slot_id: expect.any(Number) }]);
    });
  });

  it("a clear_all that is not exactly true does not unlock the empty save", async () => {
    const { variant } = await setup();
    const res = await send("PUT", `/variants/${variant.id}`, { pages: [{ slots: [] }], clear_all: "yes" });
    expect(res.status).toBe(409);
    expect(placements(variant.id)).toBe(2);
  });
});

// ---- the board island (the shipped bytes, sliced and run in node:vm) ----------
function sliceIslandFunction(island: string, name: string): string {
  const marker = `function ${name}(`;
  const start = island.indexOf(marker);
  expect(start, `island function ${name}`).toBeGreaterThan(-1);
  let depth = 0;
  let seenBody = false;
  for (let i = start; i < island.length; i += 1) {
    const ch = island[i];
    if (ch === "{") {
      depth += 1;
      seenBody = true;
    } else if (ch === "}") {
      depth -= 1;
      if (seenBody && depth === 0) return island.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced island function ${name}`);
}

type Model = { public_id: string; active_variant_public_id: string; pages: Array<{ page_id: string; slots: unknown[] }> };

// A fake board: `cards` is how many page cards each funnel column has rendered.
function boardSandbox(opts: { readyState: string; blob: string | null; cards: number }) {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const errors: string[] = [];
  const listeners: Record<string, () => void> = {};
  const column = {
    getAttribute: (name: string) => (name === "data-funnel-public-id" ? "lgf_1" : null),
    querySelectorAll: (sel: string) => (sel.indexOf("[data-page-card]") === 0 ? new Array(opts.cards).fill({}) : []),
  };
  const document = {
    readyState: opts.readyState,
    addEventListener: (type: string, fn: () => void) => { listeners[type] = fn; },
    getElementById: (id: string) => (id === "lg-board-data" && opts.blob !== null ? { textContent: opts.blob } : null),
    querySelector: () => null,
    querySelectorAll: (sel: string) => (sel === "[data-funnel-col]" ? [column] : []),
  };
  const island = QUOTE_EDITOR_SCRIPT;
  const src = [
    "var BOARD = {}; var dataEl = null; var board = null; var boardLoaded = false;",
    sliceIslandFunction(island, "readBoardBlob"),
    sliceIslandFunction(island, "boardPagesRendered"),
    sliceIslandFunction(island, "markBoardLoaded"),
    sliceIslandFunction(island, "boardSaveBlocked"),
    sliceIslandFunction(island, "funnelPlacementCount"),
    sliceIslandFunction(island, "saveFunnel"),
    sliceIslandFunction(island, "removeFunnelChip"),
    sliceIslandFunction(island, "deletePage"),
    "dataEl = document.getElementById('lg-board-data'); BOARD = readBoardBlob(dataEl);",
    // the island's own boot line, byte-for-byte
    "if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', markBoardLoaded); } else { markBoardLoaded(); }",
    "this.__save = saveFunnel; this.__remove = removeFunnelChip; this.__deletePage = deletePage;",
    "this.__model = function (pub) { var fs = BOARD.funnels || []; for (var i = 0; i < fs.length; i++) { if (fs[i].public_id === pub) { return fs[i]; } } return null; };",
  ].join("\n");
  const ctx: Record<string, unknown> = {
    JSON, Object, String, Number, Array, encodeURIComponent, document,
    CSS: { escape: (s: string) => s },
    API: "/api/admin/leadgen",
    suppressNextLibClick: false,
    req: (_m: string, url: string, body: Record<string, unknown>) => {
      calls.push({ url, body: JSON.parse(JSON.stringify(body)) as Record<string, unknown> });
      return { then: (fn: (res: { ok: boolean; body: unknown }) => void) => { fn({ ok: true, body: {} }); return { then: () => undefined }; } };
    },
    funnelPagesToPut: (f: Model) => f.pages.map((p) => ({ name: null, slots: p.slots })),
    showInlineErr: (_el: unknown, msg: string) => errors.push(String(msg)),
    firstFieldError: () => "",
    reloadPage: () => undefined,
    ancestorWithAttr: () => null,
    dropProvisional: () => undefined,
    unhideProvisional: () => undefined,
    hideProvisionally: () => undefined,
    funnelOfEl: (el: { model: Model }) => ({ model: el.model }),
    pageIndexOfEl: () => 0,
    funnelByPublic: (pub: string) => (ctx["__model"] as (p: string) => Model | null)(pub),
  };
  runInNewContext(src, ctx);
  return {
    calls, errors,
    fireLoaded: () => listeners["DOMContentLoaded"]?.(),
    model: (pub: string) => (ctx["__model"] as (p: string) => Model | null)(pub),
    save: (m: Model) => (ctx["__save"] as (m: Model, el: unknown, rb?: string) => void)(m, null, JSON.stringify(m.pages)),
    remove: (m: Model, slotId: number) => (ctx["__remove"] as (chip: unknown) => void)({
      model: m, getAttribute: () => String(slotId),
    }),
    deletePage: (m: Model) => (ctx["__deletePage"] as (card: unknown) => void)({ model: m, getAttribute: () => "0" }),
  };
}

const blob = (pages: Model["pages"]) => JSON.stringify({
  funnels: [{ public_id: "lgf_1", active_variant_public_id: "lgn_1", pages }],
});
const twoPages = () => [
  { page_id: "p1", slots: [{ slot_id: 1, kind: "fixed", section_ids: ["lgs_a"] }] },
  { page_id: "p2", slots: [{ slot_id: 2, kind: "fixed", section_ids: ["lgs_b"] }] },
];

describe("board island: no save before the board has loaded its pages", () => {
  it("the island boots the loaded flag exactly as this sandbox does", () => {
    expect(QUOTE_EDITOR_SCRIPT).toContain(
      "if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', markBoardLoaded); } else { markBoardLoaded(); }",
    );
    expect(QUOTE_EDITOR_SCRIPT).toContain("var boardLoaded = false;");
  });

  it("a save while the document is still loading is not sent and the plan is restored", () => {
    const s = boardSandbox({ readyState: "loading", blob: blob(twoPages()), cards: 2 });
    const model = s.model("lgf_1")!;
    const before = JSON.stringify(model.pages);
    model.pages[0]!.slots = [];
    (s.save as (m: Model) => void)({ ...model, pages: model.pages });
    expect(s.calls.length, "no request before the board loaded").toBe(0);
    expect(s.errors[0]).toContain("still loading");
    expect(JSON.stringify(s.model("lgf_1")!.pages), "the SSR plan is back").toBe(before);
  });

  it("after DOMContentLoaded with every page card rendered, the same save is sent", () => {
    const s = boardSandbox({ readyState: "loading", blob: blob(twoPages()), cards: 2 });
    s.fireLoaded();
    s.save(s.model("lgf_1")!);
    expect(s.calls.length).toBe(1);
    expect(s.calls[0]!.body.clear_all, "a normal save carries no clear_all").toBeUndefined();
    expect(Object.keys(s.calls[0]!.body)).toEqual(["pages"]);
  });

  it("a board whose page cards are not all rendered yet does not save", () => {
    const s = boardSandbox({ readyState: "complete", blob: blob(twoPages()), cards: 1 });
    s.save(s.model("lgf_1")!);
    expect(s.calls.length).toBe(0);
  });

  it("a board without its data blob never saves", () => {
    const s = boardSandbox({ readyState: "complete", blob: null, cards: 0 });
    s.save({ public_id: "lgf_1", active_variant_public_id: "lgn_1", pages: [] });
    expect(s.calls.length).toBe(0);
  });

  it("removing the LAST placement is an explicit removal: it sends clear_all", () => {
    const s = boardSandbox({ readyState: "complete", blob: blob([{ page_id: "p1", slots: [{ slot_id: 1, kind: "fixed", section_ids: ["lgs_a"] }] }]), cards: 1 });
    s.remove(s.model("lgf_1")!, 1);
    expect(s.calls.length).toBe(1);
    expect(s.calls[0]!.body.clear_all).toBe(true);
  });

  it("removing one of several placements sends a normal save (no clear_all)", () => {
    const s = boardSandbox({ readyState: "complete", blob: blob(twoPages()), cards: 2 });
    s.remove(s.model("lgf_1")!, 1);
    expect(s.calls.length).toBe(1);
    expect(s.calls[0]!.body.clear_all).toBeUndefined();
  });

  it("deleting the only page that holds placements sends clear_all; an add never does", () => {
    const s = boardSandbox({ readyState: "complete", blob: blob([{ page_id: "p1", slots: [{ slot_id: 1, kind: "fixed", section_ids: ["lgs_a"] }] }]), cards: 1 });
    s.deletePage(s.model("lgf_1")!);
    expect(s.calls[0]!.body.clear_all).toBe(true);
    const t = boardSandbox({ readyState: "complete", blob: blob([{ page_id: "p1", slots: [] }]), cards: 1 });
    t.save(t.model("lgf_1")!);
    expect(t.calls[0]!.body.clear_all).toBeUndefined();
  });
});
