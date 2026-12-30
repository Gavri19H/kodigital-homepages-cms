// FIX-W1 (release blockers from the final review A3). The Chromium drives are in the evidence folder
// (B/R6/W1/scripts/fdrive.mjs, scratch.mjs); these checks drive the shipped code on the committed snapshot rows.
//  M1: Choice › Style › Look on the Walk questions stored with answer-media settings and no answer media
//      (Walk 01, 05, 08, 19, 20, 22, 23, 32) saves; the stored answer_media bytes are kept as they are.
//  M2: Scratch card › Action › Saved as › Unlock… opens "Unlock this field?" like every other locked key.
//  M3: Scratch card › Under the cover › Picture with no picture under the cover opens the picture picker and edits
//      nothing; a chosen picture is added under the cover and the section saves.
import { studioEvents } from "./helpers/mini-dom";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
// Slow by nature: several seconds a case, on the release too (P07 M2).
vi.setConfig({ testTimeout: 60_000 });

type Node = { type: string; question_id: string; props?: Record<string, any>; children?: Node[]; [key: string]: unknown };
type Row = { id: number | string; public_id: string; section_name: string; content_json: string };
const sections = JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8")) as Row[];
function walk(nodes: Node[], visit: (node: Node) => void): void {
  for (const node of nodes) { visit(node); if (Array.isArray(node.children)) walk(node.children, visit); }
}
function stored(id: number): { row: Row; components: Node[] } {
  const row = sections.find(r => Number(r.id) === id)!;
  return { row, components: (JSON.parse(row.content_json) as { components: Node[] }).components };
}
function scratchCard(): Node {
  let found: Node | undefined;
  walk(stored(125).components, node => { if (node.props?.dyn?.scratch) found = node; });
  return found!;
}

let db: SqliteDb;
beforeAll(() => {
  ensureDynamicRegistered();
  db = createDb();
});
afterAll(() => { db?.close(); vi.unstubAllGlobals(); });
async function save(name: string, components: Node[]) {
  return call(db, "POST", "/api/admin/leadgen/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life", content_json: { components },
  });
}

describe("M1: the Choice Look saves on the Walk questions stored with answer-media settings and no media", () => {
  // Section ids of the committed snapshot rows (Walk 01, 05, 08, 19, 20, 22, 23, 32).
  const walks = [[84, "Walk 01"], [74, "Walk 05"], [93, "Walk 08"], [73, "Walk 19"], [77, "Walk 20"], [81, "Walk 22"],
    [83, "Walk 23"], [80, "Walk 32"]] as const;
  it.each(walks)("section %i (%s): Look Buttons keeps answer_media as stored and saves", async (id, name) => {
    const { row, components } = stored(id);
    expect(row.section_name.startsWith(name)).toBe(true);
    let grid: Node | undefined;
    walk(components, node => { if (node.props?.dyn?.answer_media && /CardAnswerGrid$/.test(node.type)) grid = node; });
    const media = grid!.props!.dyn.answer_media;
    // The real stored shape: place + size, no items.
    expect(media.items).toBeUndefined();
    expect(Object.keys(media).sort()).toEqual(["place", "size"]);
    // The Studio swap rule behind Look › Buttons changes the part type only (widgets/r6/p01.ts CHOICE_LOOKS).
    const before = JSON.stringify(media);
    grid!.type = "ButtonAnswerGroup";
    const saved = await save(row.section_name, components);
    expect(saved.status, JSON.stringify(saved.json)).toBe(201);
    let kept: Node | undefined;
    walk((saved.json.content_json as { components: Node[] }).components, node => {
      if (node.question_id === grid!.question_id) kept = node;
    });
    expect(kept!.type).toBe("ButtonAnswerGroup");
    expect(JSON.stringify(kept!.props!.dyn.answer_media)).toBe(before);
  });
});

describe("M3: Under the cover › Picture waits for a picture", () => {
  const entry = "part-scratch";
  const under = entry + "/content/under-the-cover";
  function editor() {
    const document = miniDocument(renderInspectorV2({ live: false, quoteId: 17, sectionPublicId: null }, { entries: [entry] }));
    const fetch = vi.fn(async () => new Response(null, { status: 404 }));
    const client = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} }, fetch }) as {
      select(node: Node): void; collect<T>(record: T): { changed: boolean; record: T }; changes(): { path: string }[];
      studio?: unknown;
    };
    const picks: { input: { value: string }; onpick(): void }[] = [];
    client.studio = { ...studioEvents, openMediaPicker: (target: (typeof picks)[number]) => { picks.push(target); } };
    const field = document.querySelector(`[data-insp-entry="${entry}"] [data-insp-control="${under}"]`)!;
    const pressed = () => field.querySelectorAll('[data-insp-option][aria-pressed="true"]').map(b => b.getAttribute("data-insp-option"));
    return { client, field, pressed, picks };
  }

  it("opens the picker, edits nothing until a picture is chosen, then adds it under the cover and saves", async () => {
    const node = scratchCard();
    const original = JSON.stringify(node);
    const ui = editor();
    ui.client.select(node);
    expect(ui.pressed()).toEqual(["Parts I add"]);
    ui.field.querySelector('[data-insp-option="Picture"]')!.click();
    expect(ui.picks).toHaveLength(1);
    expect(ui.pressed()).toEqual(["Parts I add"]);
    expect(ui.client.changes()).toEqual([]);
    const untouched = ui.client.collect(node);
    expect(untouched.changed).toBe(false);
    expect(JSON.stringify(untouched.record)).toBe(original);

    ui.picks[0]!.input.value = "2026/12/11/prize.png";
    ui.picks[0]!.onpick();
    expect(ui.pressed()).toEqual(["Picture"]);
    expect(ui.client.changes().map(c => c.path).sort()).toEqual(["children", "props.dyn.scratch.under_cover"]);
    const edited = ui.client.collect(node);
    expect(edited.changed).toBe(true);
    expect(edited.record.props!.dyn.scratch.under_cover).toBe("picture");
    expect(edited.record.children).toHaveLength(node.children!.length + 1);
    expect(edited.record.children!.at(-1)).toMatchObject({ type: "ImageBlock", props: { logoMediaId: "2026/12/11/prize.png" } });
    // The pop-up this card opens after the scratch: the snapshot's own row.
    const reward = sections.find(r => r.public_id === node.props!.dyn.scratch.popup)!;
    db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
      VALUES (?, ?, 'quote_funnel', 'life', 'Reward', ?, 'popup')`).run(reward.public_id, reward.section_name, reward.content_json);
    const saved = await save("WF P2 scratch_gift", [edited.record]);
    expect(saved.status, JSON.stringify(saved.json)).toBe(201);
  });
});

describe("M2: Scratch card › Saved as › Unlock… opens the confirmation", () => {
  const sectionId = "lgs_00000000000000000000000125";
  const entry = "part-scratch";
  const savedAs = entry + "/action/saved-as";
  let bindings: ReturnType<typeof env>;
  beforeAll(() => {
    addSite(db, "test", "Test", "finance");
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (125, ?, 'WF P2 scratch_gift', 'quote_funnel', 'finance', 'Scratch to get your gift!', ?)`)
      .run(sectionId, JSON.stringify({ components: [scratchCard()] }));
    for (const sql of [
      `INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
        VALUES (1, 'lgq_00000000000000000000000001', 'Walk-fit', 'quote_funnel', '["finance"]', 'active')`,
      "INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (1, 'f1', 1, 'Main', 'active')",
      "INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, 'lgn_00000000000000000000000001', 1)",
      "INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, position) VALUES (1, 'p', 1, 0)",
      "INSERT INTO leadgen_funnel_variant_sections (quote_id, page_id, section_id, position) VALUES (1, 1, 125, 0)",
      "INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('test', 1, 1)",
    ]) db.prepare(sql).run();
    bindings = env(db);
  });

  it("shows Unlock this field? for Saved as and unlocks it on confirm", async () => {
    const response = await admin.request("/admin/leadgen/sections/" + sectionId + "/edit?inspector=2", {}, bindings);
    expect(response.status).toBe(200);
    const document = miniDocument(await response.text());
    const script = document.querySelectorAll("script").at(-1)!.textContent;
    const start = script.indexOf("  var dataEl =");
    const end = script.indexOf("  var componentSeeds =", start);
    expect(start).toBeGreaterThanOrEqual(0);
    // The Section view reads the shown titles on every selection (P07 M2): the page's own lookup, not a stand-in.
    const own = [["  function typeMeta(", "  // --- §6.1.3 undo/redo"], ["  function findBoundNode(", "  // The FIRST (top-most) unbound node"],
      ["  function walkTree(", "  function findRefIn("]].map(([from, to]) => {
      const at = script.indexOf(from!), stop = script.indexOf(to!, at);
      expect(at, from).toBeGreaterThanOrEqual(0);
      expect(stop, to).toBeGreaterThan(at);
      return script.slice(at, stop);
    }).join("\n");
    const viewport = Object.assign(new EventTarget(), { innerWidth: 1280, innerHeight: 900 });
    const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, bindings));
    const chunk = await servedWidgetChunk(document, bindings);
    runInNewContext(`${chunk}
    (function () {
      ${script.slice(start, end)}
      ${own}
      function selectedNode() { return state.content.components[0]; }
      inspectorApi.select(selectedNode());
    }());`, { document, window: viewport, fetch, setTimeout,
      selectComponent() {}, deleteSelectedWithUndo() {}, afterModelChange() {}, computeIssues() {}, studioMeta: { types: {} },
    });
    const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
    expect(panel.hidden).toBe(false);
    panel.querySelector('[data-insp-tab-btn="Content"]')!.click();
    const field = panel.querySelector(`[data-insp-control="${savedAs}"]`)!;
    expect(field.querySelector("input")!.disabled).toBe(true);
    field.querySelector("[data-insp-lock] button")!.click();
    await vi.waitFor(() => expect(field.querySelector("dialog[open]")).not.toBeNull());
    const dialog = field.querySelector("dialog[open]")!;
    expect(dialog.getAttribute("aria-label")).toBe("Unlock this field?");
    expect(dialog.querySelector("p")!.textContent).toContain("Saved as");
    expect(dialog.querySelector("[data-insp-lock-scope]")!.textContent).toContain("Used in 1 live funnel.");
    dialog.querySelector("[data-insp-lock-confirm]")!.click();
    expect(field.querySelector("input")!.disabled).toBe(false);
  });
});
