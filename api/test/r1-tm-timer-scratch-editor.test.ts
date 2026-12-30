// R1-tm (review 1 MAJOR 1 + MAJOR 2): an author can add a working Timer and make a Scratch card by hand in the
// new editor. Drives the shipped inspector (real SPEC_FILES, real client script) on the walk / walk-fit records
// of the read-only snapshot F/prod-snapshot-3 (quotes 16 and 17) and saves through POST /api/admin/leadgen/sections.
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });

const snapshot = PROD_CONFIG_DIR + "/";
const present = existsSync(snapshot + "leadgen_sections.json");
type Node = { type: string; question_id: string; props?: Record<string, any>; children?: Node[]; [key: string]: unknown };
type Row = { id: number; public_id: string; section_name: string; content_json: string };
function rows<T>(file: string): T[] { return JSON.parse(readFileSync(snapshot + file, "utf8")); }

const timer = "part-timer";
const picker = timer + "/content/timer-from-funnel-values";
const timerButtons = timer + "/content/btns-2";
const scratch = "part-scratch";
const under = scratch + "/content/under-the-cover";
const hidden = scratch + "/content/hidden-text";
const cover = scratch + "/content/cover";

interface Inspector {
  select(node: Node): void;
  collect<T>(record: T): { changed: boolean; record: T };
  changes(): { path: string }[];
}

let db: SqliteDb;
let variables: Record<number, string>;
beforeAll(async () => {
  ensureDynamicRegistered();
  db = createDb();
  variables = {};
  if (!present) return;
  const quotes = rows<{ id: number; public_id: string; quote_name: string }>("leadgen_quotes.json");
  const settings = rows<{ quote_id: number; area: string; json: string }>("leadgen_dyn_quote_settings.json");
  for (const id of [16, 17]) {
    const quote = quotes.find(q => q.id === id)!;
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, 'quote_funnel', '[]')")
      .run(id, quote.public_id, quote.quote_name);
    const area = settings.find(s => s.quote_id === id && s.area === "variables")!;
    db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'variables', ?)").run(id, area.json);
    const reply = await call(db, "GET", "/api/admin/leadgen/dyn/l1/variables?quote_id=" + id);
    expect(reply.status).toBe(200);
    variables[id] = JSON.stringify(reply.json);
  }
});
afterAll(() => { db?.close(); vi.unstubAllGlobals(); });

function editor(entry: string, quoteId: number | null) {
  const document = miniDocument(renderInspectorV2({ live: false, quoteId, sectionPublicId: null }, { entries: [entry] }));
  const fetch = vi.fn(async (url: string) => {
    const id = Number(new URL(url, "https://cms.test").searchParams.get("quote_id"));
    return url.startsWith("/api/admin/leadgen/dyn/l1/variables?") && variables[id]
      ? new Response(variables[id]) : new Response(null, { status: 404 });
  });
  const client: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} }, fetch });
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  const field = (id: string) => panel.querySelector(`[data-insp-control="${id}"]`)!;
  const chip = (id: string, label: string) => field(id).querySelector(`[data-insp-option="${label}"]`)!;
  const pressed = (id: string) => field(id).querySelectorAll('[data-insp-option][aria-pressed="true"]').map(b => b.getAttribute("data-insp-option"));
  return { client, panel, field, chip, pressed, fetch };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
function untouched(client: Inspector, node: Node) {
  const before = JSON.stringify(node);
  const result = client.collect(node);
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(before);
  expect(client.changes()).toEqual([]);
}
async function save(name: string, components: Node[]) {
  return call(db, "POST", "/api/admin/leadgen/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life", content_json: { components },
  });
}
function enabled(field: MiniNode) {
  expect(field.hasAttribute("data-insp-pending")).toBe(false);
  expect(field.querySelector("[data-insp-pending-note]")).toBeNull();
}

describe.skipIf(!present)("Timer: pick a Funnel › Values timer (walk quotes 16 and 17)", () => {
  it.each([16, 17])("adds a new Timer part, picks the quote %i Offer timer and saves it", async quoteId => {
    const tile = dynLibraryTiles().find(t => t.defaultType === "Timer")!;
    const node: Node = { type: "Timer", question_id: "q_timer_by_hand", props: structuredClone(tile.defaultProps ?? {}) };
    // Before a timer is picked the section save refuses the part (the reviewer's 400).
    const refused = await save("Timer before pick", [node]);
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.json)).toContain("Pick a timer from Funnel › Values.");

    const ui = editor(timer, quoteId);
    enabled(ui.field(picker));
    enabled(ui.field(timerButtons));
    ui.client.select(node);
    await settle();
    const select = ui.field(picker).querySelector("select")!;
    expect(select.disabled).toBeFalsy();
    expect(select.querySelectorAll("option").map(o => [o.value, o.textContent])).toEqual([["", "Pick a timer"], ["t1", "Offer timer"]]);
    // Both buttons open this funnel's Values tab.
    const links = ui.field(timerButtons).querySelectorAll("a[data-insp-timer-values]");
    expect(links.map(a => [a.textContent, a.getAttribute("href")])).toEqual([
      ["+ New timer in Funnel › Values", `/admin/leadgen/quotes/${quoteId}/edit#tab=dyn-variables`],
      ["Edit this timer ›", `/admin/leadgen/quotes/${quoteId}/edit#tab=dyn-variables`],
    ]);
    untouched(ui.client, node);

    select.value = "t1";
    select.fire("change");
    expect(ui.client.changes().map(c => c.path)).toEqual(["props.timer_id"]);
    const edited = ui.client.collect(node);
    expect(edited.changed).toBe(true);
    expect(edited.record).toEqual({ ...node, props: { ...node.props, timer_id: "t1" } });
    const saved = await save("Timer after pick", [edited.record]);
    expect(saved.status, JSON.stringify(saved.json)).toBe(201);
    expect((saved.json.content_json as { components: Node[] }).components[0]!.props).toEqual({ timer_id: "t1" });

    // Reopening the saved part shows the picked timer and writes nothing.
    const reopened = (saved.json.content_json as { components: Node[] }).components[0]!;
    const again = editor(timer, quoteId);
    again.client.select(reopened);
    await settle();
    expect(again.field(picker).querySelector("select")!.value).toBe("t1");
    untouched(again.client, reopened);
  });

  it("keeps a stored timer that is not in this quote and never writes the prompt", async () => {
    const node: Node = { type: "Timer", question_id: "q_kept", props: { timer_id: "t9" } };
    const ui = editor(timer, 16);
    ui.client.select(node);
    await settle();
    const select = ui.field(picker).querySelector("select")!;
    expect(select.value).toBe("t9");
    select.value = "";
    select.fire("change");
    untouched(ui.client, node);
  });
});

describe.skipIf(!present)("Scratch card: Under the cover, Hidden text and Cover", () => {
  // Walk-fit (quote 17) section 125 "WF P2 scratch_gift": the CardPanel scratch card.
  function walkFitSection() {
    const row = rows<Row>("leadgen_sections.json").find(r => r.id === 125)!;
    const content = JSON.parse(row.content_json) as { components: Node[] };
    let card: Node | undefined;
    const visit = (nodes: Node[]) => nodes.forEach(n => {
      if (n.props?.dyn?.scratch) card = n;
      if (Array.isArray(n.children)) visit(n.children);
    });
    visit(content.components);
    return { row, content, card: card! };
  }
  function replace(nodes: Node[], from: Node, to: Node): Node[] {
    return nodes.map(n => n === from ? to : Array.isArray(n.children) ? { ...n, children: replace(n.children, from, to) } : n);
  }

  it("opens the walk-fit scratch card with its stored values and writes nothing", () => {
    const { card } = walkFitSection();
    const ui = editor(scratch, 17);
    for (const id of [under, hidden, cover]) enabled(ui.field(id));
    ui.client.select(card);
    expect(ui.pressed(under)).toEqual(["Parts I add"]);
    expect(ui.field(hidden).querySelector("input")!.value).toBe("69 %");
    expect(ui.pressed(cover)).toEqual(["Theme colour"]);
    untouched(ui.client, card);
  });

  it("edits the hidden text and Under the cover of the walk-fit card and saves the section", async () => {
    const { row, content, card } = walkFitSection();
    const ui = editor(scratch, 17);
    ui.client.select(card);
    const input = ui.field(hidden).querySelector("input")!;
    input.value = "75 %";
    input.fire("input");
    expect(ui.client.changes().map(c => c.path)).toEqual(["children"]);
    ui.chip(under, "Text").click();
    expect(ui.client.changes().map(c => c.path).sort()).toEqual(["children", "props.dyn.scratch.under_cover"]);
    const edited = ui.client.collect(card);
    const expected = structuredClone(card);
    expected.children![0]!.props!.text = "75 %";
    expected.props!.dyn.scratch.under_cover = "text";
    expect(edited).toEqual({ changed: true, record: expected });
    // The pop-up this card opens after the scratch: the snapshot's own row.
    const reward = rows<Row>("leadgen_sections.json").find(r => r.public_id === card.props!.dyn.scratch.popup)!;
    db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
      VALUES (?, ?, 'quote_funnel', 'life', 'Reward', ?, 'popup')`).run(reward.public_id, reward.section_name, reward.content_json);
    const saved = await save(row.section_name, replace(content.components, card, edited.record));
    expect(saved.status, JSON.stringify(saved.json)).toBe(201);
    expect(JSON.stringify(saved.json.content_json)).toContain('"under_cover":"text"');
    expect(JSON.stringify(saved.json.content_json)).toContain('"text":"75 %"');
  });

  it("switches the cover to a picture (refused without one) and back to its theme colour", async () => {
    const { card } = walkFitSection();
    const ui = editor(scratch, 17);
    ui.client.select(card);
    ui.chip(cover, "A picture").click();
    expect(ui.client.changes().map(c => c.path)).toEqual(["props.dyn.scratch.cover"]);
    const picture = ui.client.collect(card);
    expect(picture.record.props!.dyn.scratch.cover).toBe("picture");
    const refused = await save("Picture cover", [picture.record]);
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.json)).toContain("Add a picture to this container to use it as the cover.");
    ui.chip(cover, "Theme colour").click();
    untouched(ui.client, card);
  });

  it("makes a new scratch card by hand from the Add part default and saves it", async () => {
    const node: Node = { type: "Stack", question_id: "q_scratch_by_hand", props: { dyn: { scratch: { cover: "brand_primary" } } } };
    const ui = editor(scratch, 16);
    ui.client.select(node);
    expect(ui.pressed(under)).toEqual(["Parts I add"]);
    expect(ui.field(hidden).querySelector("input")!.value).toBe("");
    untouched(ui.client, node);
    const input = ui.field(hidden).querySelector("input")!;
    input.value = "EXTRA 20% OFF";
    input.fire("input");
    ui.chip(under, "Text").click();
    const made = ui.client.collect(node);
    expect(made.changed).toBe(true);
    expect(made.record.props).toEqual({ dyn: { scratch: { cover: "brand_primary", under_cover: "text" } } });
    expect(made.record.children).toHaveLength(1);
    expect(made.record.children![0]).toMatchObject({ type: "TextBlock", props: { text: "EXTRA 20% OFF" } });
    expect(made.record.children![0]!.question_id).toMatch(/^q_[a-z0-9]+_[a-z0-9]+$/);
    const saved = await save("Scratch by hand", [made.record]);
    expect(saved.status, JSON.stringify(saved.json)).toBe(201);
    const stored = (saved.json.content_json as { components: Node[] }).components[0]!;
    expect(stored.props!.dyn.scratch).toMatchObject({ cover: "brand_primary", under_cover: "text" });
    expect(stored.children![0]!.props!.text).toBe("EXTRA 20% OFF");
  });
});
