// WC-2 (walk-critical): the walk (quote 16) and walk-fit (quote 17) funnels from the production snapshot.
// 1. Progress settings (step names, hide on screens) save through the real progress route with the GET's
//    own ETag, strong or as the edge's weak W/"…" form (B/gaps-found.md WF-A24 reported 412).
// 2. Outline › Section › Section name on a walk screen: open + save writes nothing; one edit writes only
//    section_name, through the real Studio page and its inspector.
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-editor";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); ensureDynamicRegistered(); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/", import.meta.url);
const hasSnapshot = existsSync(new URL("leadgen_sections.json", snapshot));
type Row = Record<string, unknown>;
const table = (name: string): Row[] => JSON.parse(readFileSync(new URL(name + ".json", snapshot), "utf8"));
const quotePublicId = (id: number) => String(table("leadgen_quotes").find(row => row.id === id)!.public_id);

// Copies the snapshot rows into the migrated schema, column by column.
function loadSnapshot(db: SqliteDb): void {
  (db["exec"] as (sql: string) => void)("PRAGMA foreign_keys = OFF");
  for (const name of ["leadgen_quotes", "leadgen_funnels", "leadgen_funnel_variants", "leadgen_funnel_pages",
    "leadgen_funnel_page_slots", "leadgen_funnel_variant_sections", "leadgen_sections", "leadgen_section_answer_maps",
    "leadgen_dyn_quote_settings"]) {
    const columns = new Set((db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map(c => c.name));
    for (const row of table(name)) {
      const keys = Object.keys(row).filter(key => columns.has(key));
      db.prepare(`INSERT INTO ${name} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`)
        .run(...keys.map(key => row[key] as never));
    }
  }
}

describe.skipIf(!hasSnapshot)("progress save on the walk funnels (prod snapshot 3)", () => {
  let db: SqliteDb;
  let bindings: ReturnType<typeof env>;
  beforeEach(() => {
    db = createDb();
    loadSnapshot(db);
    bindings = env(db);
  });
  afterEach(() => db.close());

  const url = (quote: number) => "/api/admin/leadgen/dyn/l6/progress?quote=" + quotePublicId(quote);
  async function get(quote: number) {
    const response = await admin.request(url(quote), {}, bindings);
    expect(response.status).toBe(200);
    const body = await response.json() as { screens: { section_public_id: string }[]; settings: unknown };
    return { body, etag: response.headers.get("ETag")! };
  }
  async function put(quote: number, settings: unknown, ifMatch: string) {
    const response = await admin.request(url(quote), {
      method: "PUT", headers: { "Content-Type": "application/json", "If-Match": ifMatch }, body: JSON.stringify(settings),
    }, bindings);
    return { status: response.status, text: await response.text() };
  }
  const stored = (quote: number) => (db.prepare(
    "SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'progress'").get(quote) as { json: string } | undefined)?.json;

  it.each([16, 17])("quote %i: hide-on-screens then step names save with the GET's weak and strong ETag", async quote => {
    expect(stored(quote)).toBeUndefined();
    let { body, etag } = await get(quote);
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
    const ids = body.screens.map(screen => screen.section_public_id);
    expect(ids.length).toBeGreaterThan(6);
    const hidden = { counter: { hide_on: ids.slice(0, 2) } };
    const weak = await put(quote, hidden, "W/" + etag);
    expect(weak.status, weak.text).toBe(200);
    expect(JSON.parse(stored(quote)!)).toEqual(hidden);

    ({ body, etag } = await get(quote));
    const steps = { counter: hidden.counter, sections: {
      segments: [
        { label: "About You", screens: ids.slice(0, 3) },
        { label: "Your Body", screens: ids.slice(3, 5) },
        { label: "Your Plan", screens: ids.slice(5, 7) },
      ],
      hide_on: [ids[0]], hide_unmapped: false, count_current: false,
    } };
    const strong = await put(quote, steps, etag);
    expect(strong.status, strong.text).toBe(200);
    expect(JSON.parse(stored(quote)!)).toEqual(steps);
    // A tag from before that save is stale and still refused.
    const stale = await put(quote, hidden, "W/" + etag);
    expect(stale.status).toBe(412);
    expect(JSON.parse(stored(quote)!)).toEqual(steps);
  });
});

type Client = { collect<T>(record: T): { changed: boolean; record: T }; collectOwners(): unknown[] };

function field(document: MiniDocument, entry: string, label: string) {
  const id = CATALOGUE.find(e => e.id === entry)!.controls.find(c => c.label === label)!.id;
  const row = document.querySelector(`[data-insp-control="${id}"]`);
  if (!row) throw new Error(`Missing ${id}`);
  return row;
}

describe.skipIf(!hasSnapshot)("Outline › Section › Section name on a walk screen (prod snapshot 3)", () => {
  const id = "fn-outline/section/section-name";

  it("is bound to the section record's section_name, not pending", () => {
    expect(spec.bindings[id]).toMatchObject({ kind: "scalar", owner: "section", path: "section_name" });
    expect(spec.pending).not.toContain(id);
  });

  it("opens and saves without a write, then renames only section_name", async () => {
    const db = createDb();
    try {
      loadSnapshot(db);
      const walkSection = table("leadgen_sections").find(row => row.section_name === "Walk 01 motivation")!;
      const sectionId = String(walkSection.public_id);
      const path = "/api/admin/leadgen/sections/" + sectionId;
      const route = "/admin/leadgen/sections/" + sectionId + "/edit?inspector=2&quote_id=" + quotePublicId(16);
      const document = miniDocument(await page(db, route));
      const root = document.querySelector("[data-insp-root]")!;
      for (const panel of root.querySelectorAll("[data-insp-entry]")) {
        if (panel.getAttribute("data-insp-entry") !== "fn-outline") root.removeChild(panel);
        else Object.assign(panel, { insertBefore(node: MiniNode, before: MiniNode | null) {
          if (!before) return panel.appendChild(node);
          node.parentNode?.removeChild(node);
          panel.childNodes.splice(panel.childNodes.indexOf(before), 0, node);
          node.parentNode = panel;
          return node;
        } });
      }
      const script = document.querySelectorAll("script").at(-1)!.textContent;
      const start = script.indexOf("(function () {\n  var dataEl ="), end = script.indexOf("  // --- first paint", start);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeGreaterThan(start);
      const bindings = env(db);
      const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, bindings));
      // FULL-X11: the page's widget chunk file runs first, as in the browser (it also fills #lg-inspector-bootstrap).
      const chunk = await servedWidgetChunk(document, bindings);
      const ui = runInNewContext(chunk + "\n;" + script.slice(start, end) +
        "mountStudioModule('outline'); return { client: inspectorApi, submit: submitInspectorSection }; }());", {
        document, fetch, URL, URLSearchParams, crypto, TextEncoder, setTimeout() {}, clearTimeout() {},
        window: { document, location: new URL("https://studio.test" + route), addEventListener() {} },
      }) as { client: Client; submit(url: string, init: RequestInit): Promise<Response> };
      const save = () => ui.submit(path, { method: "PATCH", headers: { "Content-Type": "application/json" } });
      const writes = () => fetch.mock.calls.filter(([, init]) => init?.method && init.method !== "GET");
      const row = () => db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(sectionId) as Row;
      const before = row();
      const count = db.prepare("SELECT total_changes() AS writes");
      const writesBefore = count.get();

      document.querySelector("[data-outline-current-section]")!.click();
      document.querySelector("[data-outline-settings]")!.click();
      const input = field(document, "fn-outline", "Section name").querySelector("input")!;
      expect(input.value).toBe("Walk 01 motivation");
      expect(ui.client.collectOwners()).toEqual([]);
      expect((await save()).status).toBe(200);
      expect(writes()).toEqual([]);
      expect(count.get()).toEqual(writesBefore);

      input.value = "Walk 01 motivation (why)";
      input.fire("input");
      input.fire("change");
      expect((await save()).status).toBe(200);
      expect(JSON.parse(String(writes().at(-1)![1].body))).toEqual({ section_name: "Walk 01 motivation (why)" });
      const after = row();
      const changed = Object.keys(before).filter(key => key !== "updated_at" && after[key] !== before[key]);
      expect(changed).toEqual(["section_name"]);
      expect(after.section_name).toBe("Walk 01 motivation (why)");
    } finally { db.close(); }
  }, 30_000);
});
